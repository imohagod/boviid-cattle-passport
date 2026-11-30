import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { REFERENCE_DIR } from '../config.js';
import { getDb } from '../db/connection.js';
import { ISSUE_LABELS, runExcelImport, type ImportSummary } from '../import/excelImporter.js';
import { requireRole } from '../middleware/demoRole.js';

export const importRouter = Router();

const REFERENCE_EXCEL_NAME = 'Кейс 1. Набор данных.xlsx';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
});

function parseReplaceFlag(value: unknown): boolean {
  return value === 'true' || value === '1';
}

importRouter.post(
  '/reference',
  requireRole(['zootechnician'], 'Импорт исходной книги Excel'),
  (req, res, next) => {
    try {
      const filePath = path.join(REFERENCE_DIR, REFERENCE_EXCEL_NAME);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({
          ok: false,
          error: `Исходный файл не найден по пути: reference/${REFERENCE_EXCEL_NAME}`,
        });
        return;
      }

      const buffer = fs.readFileSync(filePath);
      const result = runExcelImport(getDb(), buffer, {
        filename: REFERENCE_EXCEL_NAME,
        sourceType: 'reference',
        replace: parseReplaceFlag(req.query.replace),
        actor: req.demoActor,
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

importRouter.post(
  '/upload',
  requireRole(['zootechnician'], 'Загрузка и импорт книги Excel'),
  upload.single('file'),
  (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ ok: false, error: 'Файл не передан. Выберите файл .xlsx.' });
        return;
      }

      const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      const safeName = originalName.includes('\uFFFD') ? req.file.originalname : originalName;

      if (!safeName.toLowerCase().endsWith('.xlsx')) {
        res.status(400).json({
          ok: false,
          error: 'Поддерживаются только файлы Excel в формате .xlsx.',
        });
        return;
      }

      const result = runExcelImport(getDb(), req.file.buffer, {
        filename: safeName,
        sourceType: 'upload',
        replace: parseReplaceFlag(req.query.replace),
        actor: req.demoActor,
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('В файле отсутствуют')) {
        res.status(400).json({ ok: false, error: err.message });
        return;
      }
      if (err instanceof Error && err.message.startsWith('Не удалось прочитать Excel')) {
        res.status(400).json({ ok: false, error: err.message });
        return;
      }
      next(err);
    }
  }
);

importRouter.get('/latest', (_req, res) => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, filename, file_hash, source_type, started_at, finished_at, status, summary_json
       FROM import_runs
       WHERE status = 'completed'
       ORDER BY id DESC
       LIMIT 1`
    )
    .get() as
    | {
        id: number;
        filename: string;
        file_hash: string | null;
        source_type: string | null;
        started_at: string;
        finished_at: string | null;
        status: string;
        summary_json: string | null;
      }
    | undefined;

  if (!row || !row.summary_json) {
    res.json({ ok: true, run: null });
    return;
  }

  res.json({
    ok: true,
    run: {
      runId: row.id,
      filename: row.filename,
      sourceType: row.source_type,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      status: row.status,
      summary: JSON.parse(row.summary_json) as ImportSummary,
    },
  });
});

importRouter.get('/runs', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, filename, source_type, started_at, finished_at, status
       FROM import_runs
       ORDER BY id DESC
       LIMIT 20`
    )
    .all();

  res.json({ ok: true, runs: rows });
});

importRouter.get('/runs/:id/issues', (req, res) => {
  const runId = Number(req.params.id);
  if (!Number.isInteger(runId) || runId <= 0) {
    res.status(400).json({ ok: false, error: 'Некорректный идентификатор импорта' });
    return;
  }

  const sheet = typeof req.query.sheet === 'string' ? req.query.sheet.trim() : '';
  const issueType = typeof req.query.issueType === 'string' ? req.query.issueType.trim() : '';
  const severity = typeof req.query.severity === 'string' ? req.query.severity.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(req.query.pageSize) || 20));
  const offset = (page - 1) * pageSize;

  const whereClauses: string[] = ['import_run_id = ?'];
  const params: Array<string | number> = [runId];

  if (sheet && sheet !== 'all') {
    whereClauses.push('sheet_name = ?');
    params.push(sheet);
  }
  if (issueType && issueType !== 'all') {
    whereClauses.push('issue_type = ?');
    params.push(issueType);
  }
  if (severity && severity !== 'all') {
    whereClauses.push('severity = ?');
    params.push(severity);
  }
  if (search) {
    whereClauses.push(
      '(raw_identifier LIKE ? OR raw_value LIKE ? OR message LIKE ? OR raw_row_json LIKE ?)'
    );
    const pattern = `%${search}%`;
    params.push(pattern, pattern, pattern, pattern);
  }

  const whereSql = whereClauses.join(' AND ');
  const db = getDb();

  const totalRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM import_issues WHERE ${whereSql}`)
    .get(...params) as { cnt: number };

  const items = db
    .prepare(
      `SELECT id, sheet_name, row_number, issue_type, severity, raw_identifier, raw_value, message, raw_row_json
       FROM import_issues
       WHERE ${whereSql}
       ORDER BY CASE severity WHEN 'error' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, sheet_name, row_number
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as Array<{
    id: number;
    sheet_name: string;
    row_number: number | null;
    issue_type: string;
    severity: string;
    raw_identifier: string | null;
    raw_value: string | null;
    message: string;
    raw_row_json: string | null;
  }>;

  const issueTypesRaw = db
    .prepare(
      `SELECT issue_type, MIN(severity) as severity, COUNT(*) as count
       FROM import_issues
       WHERE import_run_id = ?
       ${sheet && sheet !== 'all' ? 'AND sheet_name = ?' : ''}
       GROUP BY issue_type
       ORDER BY count DESC`
    )
    .all(...(sheet && sheet !== 'all' ? [runId, sheet] : [runId])) as Array<{
    issue_type: string;
    severity: string;
    count: number;
  }>;

  const issueTypes = issueTypesRaw.map((row) => ({
    ...row,
    label: ISSUE_LABELS[row.issue_type] ?? row.issue_type,
  }));

  res.json({
    ok: true,
    total: totalRow.cnt,
    page,
    pageSize,
    issueTypes,
    items: items.map((item) => ({
      id: item.id,
      sheetName: item.sheet_name,
      rowNumber: item.row_number,
      issueType: item.issue_type,
      severity: item.severity,
      rawIdentifier: item.raw_identifier,
      rawValue: item.raw_value,
      message: item.message,
      rawRow: item.raw_row_json ? (JSON.parse(item.raw_row_json) as Record<string, string>) : null,
    })),
  });
});
