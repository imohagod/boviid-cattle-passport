import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import * as XLSX from 'xlsx';
import {
  addDaysToIso,
  canonicalizeBreed,
  canonicalizeDiagnosis,
  canonicalizeGroup,
  canonicalizeStatus,
  canonicalizeVetResult,
  cellToIdentifierRaw,
  cellToRawString,
  normalizeInzh,
  parseDecimal,
  parseExcelDate,
  parseIntValue,
  resolveBullId,
  type BullRecord,
} from './normalizers.js';

export const REQUIRED_SHEETS = [
  'Реестр',
  'Осеменения',
  'Отёлы',
  'Контрольные дойки',
  'Ветжурнал',
  'Ветмероприятия',
  'Перемещения',
  'Выбытие',
  'Быки',
] as const;

export type RequiredSheetName = (typeof REQUIRED_SHEETS)[number];

export interface IssueReasonSummary {
  type: string;
  label: string;
  count: number;
  severity: 'error' | 'warning' | 'info';
}

export interface SheetImportReport {
  sheetName: string;
  tableName: string;
  totalRows: number;
  insertedRows: number;
  matchedRows: number;
  unmatchedOrAmbiguousRows: number;
  skippedRows: number;
  normalizedFormatsCount: number;
  issuesCount: number;
  topReasons: IssueReasonSummary[];
}

export interface ImportSummary {
  filename: string;
  sourceType: 'reference' | 'upload';
  fileHash: string;
  durationMs: number;
  totalRows: number;
  totalInserted: number;
  totalMatched: number;
  totalUnmatchedOrAmbiguous: number;
  totalSkipped: number;
  totalIssues: number;
  sheets: SheetImportReport[];
}

export interface ImportResult {
  runId: number;
  alreadyImported: boolean;
  summary: ImportSummary;
}

interface ParsedSheetRow {
  rowNumber: number;
  cells: Array<XLSX.CellObject | undefined>;
  rawRow: Record<string, string>;
}

interface AnimalIndexEntry {
  id: number;
  invRaw: string;
  inzhRaw: string;
  inzhNorm: string | null;
  nickname: string;
  sex: string;
  startDate: string;
  endDate: string;
  hasDuplicateInzh: boolean;
  sourceRow: number;
}

interface MatchResult {
  animalId: number | null;
  matchStatus: string;
  issueType?: string;
  issueSeverity?: 'error' | 'warning' | 'info';
  issueMessage?: string;
}

interface PendingIssue {
  sheetName: string;
  rowNumber: number;
  issueType: string;
  severity: 'error' | 'warning' | 'info';
  rawIdentifier: string;
  rawValue: string;
  message: string;
  rawRowJson: string;
}

export const ISSUE_LABELS: Record<string, string> = {
  missing_inzh: 'Отсутствует ИНЖ',
  duplicate_inzh: 'Повторяющийся ИНЖ в Реестре (не объединены автоматически)',
  duplicate_inzh_conflict: 'Конфликт с дублирующимся ИНЖ (не привязано автоматически)',
  reused_inv_number: 'Повторное использование инв. № разными животными',
  ambiguous_inv_period: 'Неоднозначный инв. № на дату события',
  inv_not_in_registry: 'Инв. № отсутствует в Реестре',
  inzh_not_in_registry: 'ИНЖ отсутствует в Реестре',
  calf_not_in_registry: 'Инв. № телёнка отсутствует в Реестре (бычок не внесён в Реестр)',
  nickname_only_not_linked: 'Указана только кличка — не связано автоматически',
  inv_nickname_mismatch: 'Кличка в строке не совпадает с Реестром',
  ambiguous_mother: 'Не удалось однозначно определить мать',
  unmatched_mother: 'Мать не найдена в Реестре',
  unmatched_bull: 'Бык не найден в справочнике «Быки»',
  missing_ultrasound: 'Не заполнены дата/результат УЗИ',
  zero_lactation: 'Указана нулевая лактация (0)',
  missing_calf_inv: 'Отсутствует инв. № телёнка',
  missing_calf_weight: 'Не указан вес телёнка',
  missing_lab_metrics: 'Отсутствуют лабораторные показатели (жир, белок, SCC)',
  missing_to_group: 'Не указана целевая группа («Куда»)',
  missing_live_weight: 'Не указан живой вес при выбытии',
  invalid_date: 'Нераспознанный формат даты',
  invalid_number: 'Некорректное числовое значение',
};

function readSheetRows(sheet: XLSX.WorkSheet): {
  headers: string[];
  rows: ParsedSheetRow[];
} {
  const ref = sheet['!ref'];
  if (!ref) {
    return { headers: [], rows: [] };
  }
  const range = XLSX.utils.decode_range(ref);
  const headers: string[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const addr = XLSX.utils.encode_cell({ r: range.s.r, c });
    const h = cellToRawString(sheet[addr]);
    headers.push(h || `Колонка_${c + 1}`);
  }

  const rows: ParsedSheetRow[] = [];
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    const cells: Array<XLSX.CellObject | undefined> = [];
    const rawRow: Record<string, string> = {};
    let hasValue = false;

    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr] as XLSX.CellObject | undefined;
      cells.push(cell);
      const raw = cellToRawString(cell);
      const headerName = headers[c - range.s.c];
      rawRow[headerName] = raw;
      if (raw !== '') {
        hasValue = true;
      }
    }

    if (hasValue) {
      rows.push({
        rowNumber: r + 1,
        cells,
        rawRow,
      });
    }
  }

  return { headers, rows };
}

function summarizeSheetIssues(
  issues: PendingIssue[],
  sheetName: string
): { issuesCount: number; topReasons: IssueReasonSummary[] } {
  const sheetIssues = issues.filter((i) => i.sheetName === sheetName);
  const grouped = new Map<string, IssueReasonSummary>();

  for (const issue of sheetIssues) {
    const existing = grouped.get(issue.issueType);
    if (existing) {
      existing.count++;
    } else {
      grouped.set(issue.issueType, {
        type: issue.issueType,
        label: ISSUE_LABELS[issue.issueType] ?? issue.issueType,
        count: 1,
        severity: issue.severity,
      });
    }
  }

  const severityOrder: Record<string, number> = { error: 0, warning: 1, info: 2 };
  const topReasons = Array.from(grouped.values()).sort((a, b) => {
    const sDiff = severityOrder[a.severity] - severityOrder[b.severity];
    return sDiff !== 0 ? sDiff : b.count - a.count;
  });

  return {
    issuesCount: sheetIssues.length,
    topReasons,
  };
}

export function runExcelImport(
  db: DatabaseSync,
  fileBuffer: Buffer,
  options: {
    filename: string;
    sourceType: 'reference' | 'upload';
    replace?: boolean;
    actor?: {
      userName: string;
      roleLabel: string;
    };
  }
): ImportResult {
  const startedAtMs = Date.now();
  const fileHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

  if (!options.replace) {
    const existingRun = db
      .prepare(
        `SELECT id, summary_json FROM import_runs
         WHERE status = 'completed' AND file_hash = ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(fileHash) as { id: number; summary_json: string | null } | undefined;

    const currentAnimalsCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM animals').get() as { cnt: number }
    ).cnt;

    if (existingRun && existingRun.summary_json && currentAnimalsCount > 0) {
      return {
        runId: existingRun.id,
        alreadyImported: true,
        summary: JSON.parse(existingRun.summary_json) as ImportSummary,
      };
    }
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(fileBuffer, {
      type: 'buffer',
      cellDates: false,
      cellNF: true,
      raw: true,
    });
  } catch (err) {
    throw new Error(
      `Не удалось прочитать Excel-файл: ${err instanceof Error ? err.message : 'повреждённый формат .xlsx'}`
    );
  }

  const missingSheets = REQUIRED_SHEETS.filter((name) => !workbook.SheetNames.includes(name));
  if (missingSheets.length > 0) {
    throw new Error(
      `В файле отсутствуют обязательные листы: ${missingSheets.join(', ')}. Ожидаются все 9 рабочих листов кейса.`
    );
  }

  const parsedSheets = new Map<RequiredSheetName, ParsedSheetRow[]>();
  for (const sheetName of REQUIRED_SHEETS) {
    const { rows } = readSheetRows(workbook.Sheets[sheetName]);
    parsedSheets.set(sheetName, rows);
  }

  const issues: PendingIssue[] = [];
  const addIssue = (
    sheetName: string,
    row: ParsedSheetRow,
    issueType: string,
    severity: 'error' | 'warning' | 'info',
    rawIdentifier: string,
    rawValue: string,
    message: string
  ) => {
    issues.push({
      sheetName,
      rowNumber: row.rowNumber,
      issueType,
      severity,
      rawIdentifier,
      rawValue,
      message,
      rawRowJson: JSON.stringify(row.rawRow),
    });
  };

  let inTransaction = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    inTransaction = true;

    // Clear operational tables inside the same transaction so aborted imports leave zero half-state
    db.exec(`
      DELETE FROM disposals;
      DELETE FROM movements;
      DELETE FROM vet_events;
      DELETE FROM vet_treatments;
      DELETE FROM milk_tests;
      DELETE FROM calvings;
      DELETE FROM inseminations;
      UPDATE audit_logs SET animal_id = NULL;
      UPDATE manual_tasks SET animal_id = NULL;
      UPDATE animals SET mother_animal_id = NULL;
      DELETE FROM animals;
      DELETE FROM bulls;
    `);

    const runInsert = db
      .prepare(
        `INSERT INTO import_runs (filename, file_hash, source_type, status)
         VALUES (?, ?, ?, 'running')`
      )
      .run(options.filename, fileHash, options.sourceType);
    const runId = Number(runInsert.lastInsertRowid);

    // ------------------------------------------------------------------
    // 1. Быки
    // ------------------------------------------------------------------
    const bullRows = parsedSheets.get('Быки') ?? [];
    const insertBull = db.prepare(
      `INSERT INTO bulls (code, nickname, breed, supplier, country) VALUES (?, ?, ?, ?, ?)`
    );
    const bulls: BullRecord[] = [];
    for (const row of bullRows) {
      const code = cellToIdentifierRaw(row.cells[0]);
      const nickname = cellToRawString(row.cells[1]);
      const breed = cellToRawString(row.cells[2]);
      const supplier = cellToRawString(row.cells[3]);
      const country = cellToRawString(row.cells[4]);
      const res = insertBull.run(code, nickname, breed, supplier, country);
      bulls.push({ id: Number(res.lastInsertRowid), code, nickname });
    }

    // ------------------------------------------------------------------
    // 2. Реестр (все строки сохраняются без слияния)
    // ------------------------------------------------------------------
    const regRows = parsedSheets.get('Реестр') ?? [];
    const insertAnimal = db.prepare(`
      INSERT INTO animals (
        inv_number_raw, inzh_raw, inzh_norm, nickname, sex,
        breed_raw, breed_canonical, birth_date, birth_date_raw,
        mother_animal_id, mother_raw, father_bull_id, father_raw,
        origin, origin_country_number, arrival_date, arrival_date_raw,
        group_raw, group_canonical, status_raw, status_canonical,
        note, source_row
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const animalsList: AnimalIndexEntry[] = [];
    const animalsByInzh = new Map<string, AnimalIndexEntry[]>();
    const animalsByInv = new Map<string, AnimalIndexEntry[]>();
    const nickCounts = new Map<string, number>();

    let regNormalized = 0;
    let regMatchedLinks = 0;
    let regUnmatchedOrAmbig = 0;
    const regRowMeta: Array<{
      entry: AnimalIndexEntry;
      row: ParsedSheetRow;
      motherRaw: string;
      birthDateIso: string | null;
    }> = [];

    for (const row of regRows) {
      const invRaw = cellToIdentifierRaw(row.cells[0]);
      const inzhRaw = cellToRawString(row.cells[1]);
      const inzhNormRes = normalizeInzh(inzhRaw);
      if (inzhNormRes.wasNormalized) regNormalized++;

      const nickname = cellToRawString(row.cells[2]);
      const sex = cellToRawString(row.cells[3]);
      const breedRaw = cellToRawString(row.cells[4]);
      const breedCanonical = canonicalizeBreed(breedRaw);

      const birthRes = parseExcelDate(row.cells[5]);
      if (birthRes.wasNormalized) regNormalized++;
      if (birthRes.invalid) {
        addIssue('Реестр', row, 'invalid_date', 'error', invRaw || inzhRaw, birthRes.raw, `Некорректная дата рождения: ${birthRes.raw}`);
      }

      const motherRaw = cellToIdentifierRaw(row.cells[6]);
      const fatherRaw = cellToRawString(row.cells[7]);
      const fatherBullId = fatherRaw ? resolveBullId(fatherRaw, bulls) : null;
      if (fatherRaw && fatherBullId === null) {
        addIssue('Реестр', row, 'unmatched_bull', 'warning', invRaw || inzhRaw, fatherRaw, `Отец «${fatherRaw}» не найден в справочнике «Быки»`);
      }

      const origin = cellToRawString(row.cells[8]);
      const originCountryNum = cellToRawString(row.cells[9]);
      const arrivalRes = parseExcelDate(row.cells[10]);
      if (arrivalRes.wasNormalized) regNormalized++;
      if (arrivalRes.invalid) {
        addIssue('Реестр', row, 'invalid_date', 'error', invRaw || inzhRaw, arrivalRes.raw, `Некорректная дата поступления: ${arrivalRes.raw}`);
      }

      const groupRaw = cellToRawString(row.cells[11]);
      const groupCanonical = canonicalizeGroup(groupRaw);
      const statusRaw = cellToRawString(row.cells[12]);
      const statusCanonical = canonicalizeStatus(statusRaw);
      const note = cellToRawString(row.cells[13]);

      const insRes = insertAnimal.run(
        invRaw || null,
        inzhRaw || null,
        inzhNormRes.norm,
        nickname || null,
        sex || null,
        breedRaw || null,
        breedCanonical || null,
        birthRes.iso,
        birthRes.raw || null,
        motherRaw || null,
        fatherBullId,
        fatherRaw || null,
        origin || null,
        originCountryNum || null,
        arrivalRes.iso,
        arrivalRes.raw || null,
        groupRaw || null,
        groupCanonical || null,
        statusRaw || null,
        statusCanonical || null,
        note || null,
        row.rowNumber
      );

      const animalId = Number(insRes.lastInsertRowid);
      const startDate = birthRes.iso ?? arrivalRes.iso ?? '1900-01-01';
      const entry: AnimalIndexEntry = {
        id: animalId,
        invRaw,
        inzhRaw,
        inzhNorm: inzhNormRes.norm,
        nickname,
        sex,
        startDate,
        endDate: '9999-12-31',
        hasDuplicateInzh: false,
        sourceRow: row.rowNumber,
      };
      animalsList.push(entry);
      regRowMeta.push({ entry, row, motherRaw, birthDateIso: birthRes.iso });

      if (inzhNormRes.norm) {
        const list = animalsByInzh.get(inzhNormRes.norm) ?? [];
        list.push(entry);
        animalsByInzh.set(inzhNormRes.norm, list);
      } else {
        addIssue('Реестр', row, 'missing_inzh', 'warning', invRaw, '', `У животного с инв. № ${invRaw} отсутствует ИНЖ`);
      }

      if (invRaw) {
        const list = animalsByInv.get(invRaw) ?? [];
        list.push(entry);
        animalsByInv.set(invRaw, list);
      }

      if (nickname) {
        const key = nickname.toLowerCase();
        nickCounts.set(key, (nickCounts.get(key) ?? 0) + 1);
      }
    }

    // Mark duplicate INZH & reused Inv numbers in Реестр
    for (const [inzhNorm, group] of animalsByInzh.entries()) {
      if (group.length > 1) {
        for (const item of group) {
          item.hasDuplicateInzh = true;
          const meta = regRowMeta.find((m) => m.entry.id === item.id)!;
          addIssue(
            'Реестр',
            meta.row,
            'duplicate_inzh',
            'error',
            `${item.invRaw} / ${item.inzhRaw}`,
            inzhNorm,
            `Повторяющийся ИНЖ ${inzhNorm} (встречается в Реестре ${group.length} раза, строки: ${group.map((g) => g.sourceRow).join(', ')}). Записи сохранены раздельно.`
          );
        }
      }
    }

    for (const [invRaw, group] of animalsByInv.entries()) {
      if (group.length > 1) {
        const distinctInzh = new Set(group.map((g) => g.inzhNorm ?? `NO_INZH_${g.id}`));
        if (distinctInzh.size > 1) {
          for (const item of group) {
            const meta = regRowMeta.find((m) => m.entry.id === item.id)!;
            addIssue(
              'Реестр',
              meta.row,
              'reused_inv_number',
              'info',
              invRaw,
              item.inzhRaw || 'без ИНЖ',
              `Инвентарный № ${invRaw} использован повторно у ${group.length} разных животных (${group.map((g) => g.inzhRaw || `строка ${g.sourceRow}`).join('; ')}).`
            );
          }
        }
      }
    }

    // Pre-scan Выбытие to populate animal endDate windows for reused Inv resolution
    const dispRows = parsedSheets.get('Выбытие') ?? [];
    for (const row of dispRows) {
      const dispDateRes = parseExcelDate(row.cells[0]);
      if (!dispDateRes.iso) continue;
      const inzhNorm = normalizeInzh(cellToRawString(row.cells[1])).norm;
      const invRaw = cellToIdentifierRaw(row.cells[2]);

      if (inzhNorm) {
        const matches = animalsByInzh.get(inzhNorm) ?? [];
        if (matches.length === 1) {
          matches[0].endDate = dispDateRes.iso;
        } else if (matches.length > 1 && invRaw) {
          const exactPair = matches.filter((m) => m.invRaw === invRaw);
          if (exactPair.length === 1) {
            exactPair[0].endDate = dispDateRes.iso;
          }
        }
      } else if (invRaw) {
        const matches = animalsByInv.get(invRaw) ?? [];
        if (matches.length === 1) {
          matches[0].endDate = dispDateRes.iso;
        }
      }
    }

    // Resolve Реестр.Мать
    const updateMotherStmt = db.prepare(`UPDATE animals SET mother_animal_id = ? WHERE id = ?`);
    for (const meta of regRowMeta) {
      const { entry, row, motherRaw, birthDateIso } = meta;
      if (!motherRaw) {
        if (!entry.hasDuplicateInzh && entry.inzhNorm) {
          regMatchedLinks++;
        } else {
          regUnmatchedOrAmbig++;
        }
        continue;
      }

      const motherInzh = normalizeInzh(motherRaw);
      let resolvedMotherId: number | null = null;
      if (motherInzh.norm && /^KZT\d{9}$/.test(motherInzh.norm)) {
        const candidates = animalsByInzh.get(motherInzh.norm) ?? [];
        if (candidates.length === 1) {
          resolvedMotherId = candidates[0].id;
        } else if (candidates.length > 1) {
          addIssue('Реестр', row, 'ambiguous_mother', 'warning', entry.invRaw, motherRaw, `Мать по ИНЖ ${motherRaw} имеет дубли в Реестре`);
        } else {
          addIssue('Реестр', row, 'unmatched_mother', 'warning', entry.invRaw, motherRaw, `Мать с ИНЖ ${motherRaw} не найдена в Реестре`);
        }
      } else {
        const candidates = (animalsByInv.get(motherRaw) ?? []).filter((c) => c.id !== entry.id);
        if (candidates.length === 1) {
          resolvedMotherId = candidates[0].id;
        } else if (candidates.length > 1 && birthDateIso) {
          const validMothers = candidates.filter(
            (c) =>
              c.sex.toLowerCase().includes('тёлк') &&
              c.startDate < birthDateIso &&
              birthDateIso <= c.endDate
          );
          if (validMothers.length === 1) {
            resolvedMotherId = validMothers[0].id;
          } else {
            addIssue(
              'Реестр',
              row,
              'ambiguous_mother',
              'warning',
              entry.invRaw,
              motherRaw,
              `Неоднозначная ссылка на мать по инв. № ${motherRaw} на дату рождения ${birthDateIso}`
            );
          }
        } else if (candidates.length === 0) {
          addIssue('Реестр', row, 'unmatched_mother', 'warning', entry.invRaw, motherRaw, `Мать с инв. № ${motherRaw} не найдена в Реестре`);
        } else {
          addIssue('Реестр', row, 'ambiguous_mother', 'warning', entry.invRaw, motherRaw, `Неоднозначный инв. № матери ${motherRaw}`);
        }
      }

      if (resolvedMotherId !== null) {
        updateMotherStmt.run(resolvedMotherId, entry.id);
        if (!entry.hasDuplicateInzh && entry.inzhNorm) {
          regMatchedLinks++;
        } else {
          regUnmatchedOrAmbig++;
        }
      } else {
        regUnmatchedOrAmbig++;
      }
    }

    // Helper: resolve animal by Inv + event date (disambiguates reused collar numbers safely)
    const resolveAnimalByInvAndDate = (
      invRaw: string,
      eventDateIso: string | null,
      allowPreBirthDays = 0
    ): MatchResult => {
      if (!invRaw) {
        return { animalId: null, matchStatus: 'unmatched' };
      }
      const candidates = animalsByInv.get(invRaw) ?? [];
      if (candidates.length === 0) {
        return {
          animalId: null,
          matchStatus: 'unmatched',
          issueType: 'inv_not_in_registry',
          issueSeverity: 'warning',
          issueMessage: `Инвентарный № ${invRaw} не найден в листе «Реестр»`,
        };
      }
      if (candidates.length === 1) {
        if (candidates[0].hasDuplicateInzh) {
          return {
            animalId: null,
            matchStatus: 'ambiguous',
            issueType: 'duplicate_inzh_conflict',
            issueSeverity: 'error',
            issueMessage: `Животное с инв. № ${invRaw} связано с дублирующимся ИНЖ ${candidates[0].inzhRaw} — не объединено автоматически`,
          };
        }
        return { animalId: candidates[0].id, matchStatus: 'matched' };
      }

      if (!eventDateIso) {
        return {
          animalId: null,
          matchStatus: 'ambiguous',
          issueType: 'ambiguous_inv_period',
          issueSeverity: 'error',
          issueMessage: `Инв. № ${invRaw} принадлежит ${candidates.length} животным, а дата события отсутствует`,
        };
      }

      const activeOnDate = candidates.filter((c) => {
        const minStart = allowPreBirthDays > 0 ? addDaysToIso(c.startDate, -allowPreBirthDays) ?? c.startDate : c.startDate;
        return minStart <= eventDateIso && eventDateIso <= c.endDate;
      });

      if (activeOnDate.length === 1) {
        if (activeOnDate[0].hasDuplicateInzh) {
          return {
            animalId: null,
            matchStatus: 'ambiguous',
            issueType: 'duplicate_inzh_conflict',
            issueSeverity: 'error',
            issueMessage: `Кандидат с инв. № ${invRaw} на ${eventDateIso} имеет дублирующийся ИНЖ ${activeOnDate[0].inzhRaw}`,
          };
        }
        return { animalId: activeOnDate[0].id, matchStatus: 'matched_by_period' };
      }

      return {
        animalId: null,
        matchStatus: 'ambiguous',
        issueType: 'ambiguous_inv_period',
        issueSeverity: 'error',
        issueMessage: `Инв. № ${invRaw} на дату ${eventDateIso} неоднозначен (подходящих записей в Реестре: ${activeOnDate.length} из ${candidates.length})`,
      };
    };

    // ------------------------------------------------------------------
    // 3. Осеменения
    // ------------------------------------------------------------------
    const insemRows = parsedSheets.get('Осеменения') ?? [];
    const insertInsem = db.prepare(`
      INSERT INTO inseminations (
        animal_id, inv_number_raw, event_date, event_date_raw,
        bull_id, bull_raw, sexed_semen, technician, detection_method,
        ultrasound_date, ultrasound_date_raw, ultrasound_result,
        match_status, source_row
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let insemMatched = 0;
    let insemUnmatched = 0;
    let insemNorm = 0;

    for (const row of insemRows) {
      const dtRes = parseExcelDate(row.cells[0]);
      if (dtRes.wasNormalized) insemNorm++;
      if (dtRes.invalid) {
        addIssue('Осеменения', row, 'invalid_date', 'error', cellToIdentifierRaw(row.cells[1]), dtRes.raw, `Некорректная дата осеменения: ${dtRes.raw}`);
      }

      const invRaw = cellToIdentifierRaw(row.cells[1]);
      const bullRaw = cellToRawString(row.cells[2]);
      const bullId = bullRaw ? resolveBullId(bullRaw, bulls) : null;
      if (bullRaw && bullId === null) {
        addIssue('Осеменения', row, 'unmatched_bull', 'warning', invRaw, bullRaw, `Бык «${bullRaw}» не найден в справочнике «Быки»`);
      }

      const sexedSemen = cellToRawString(row.cells[3]);
      const technician = cellToRawString(row.cells[4]);
      const detection = cellToRawString(row.cells[5]);

      const uziDateRes = parseExcelDate(row.cells[6]);
      if (uziDateRes.wasNormalized) insemNorm++;
      if (uziDateRes.invalid) {
        addIssue('Осеменения', row, 'invalid_date', 'error', invRaw, uziDateRes.raw, `Некорректная дата УЗИ: ${uziDateRes.raw}`);
      }
      const uziResult = cellToRawString(row.cells[7]);

      if (!uziDateRes.raw && !uziResult) {
        addIssue('Осеменения', row, 'missing_ultrasound', 'info', invRaw, dtRes.raw, 'Отсутствуют дата и результат УЗИ');
      }

      const match = resolveAnimalByInvAndDate(invRaw, dtRes.iso);
      if (match.animalId !== null) insemMatched++;
      else insemUnmatched++;
      if (match.issueType) {
        addIssue('Осеменения', row, match.issueType, match.issueSeverity ?? 'warning', invRaw, dtRes.raw, match.issueMessage ?? 'Не сопоставлено');
      }

      insertInsem.run(
        match.animalId,
        invRaw || null,
        dtRes.iso,
        dtRes.raw || null,
        bullId,
        bullRaw || null,
        sexedSemen || null,
        technician || null,
        detection || null,
        uziDateRes.iso,
        uziDateRes.raw || null,
        uziResult || null,
        match.matchStatus,
        row.rowNumber
      );
    }

    // ------------------------------------------------------------------
    // 4. Отёлы
    // ------------------------------------------------------------------
    const calvRows = parsedSheets.get('Отёлы') ?? [];
    const insertCalv = db.prepare(`
      INSERT INTO calvings (
        cow_animal_id, cow_inv_raw, calving_date, calving_date_raw,
        lactation_number, calving_ease, calf_sex_raw, calf_weight_kg,
        calf_weight_raw, calf_animal_id, calf_inv_raw, note,
        match_status, source_row
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let calvMatched = 0;
    let calvUnmatched = 0;
    let calvNorm = 0;
    const calvingsByCowId = new Map<number, Array<{ date: string; lact: number }>>();

    for (const row of calvRows) {
      const dtRes = parseExcelDate(row.cells[0]);
      if (dtRes.wasNormalized) calvNorm++;
      if (dtRes.invalid) {
        addIssue('Отёлы', row, 'invalid_date', 'error', cellToIdentifierRaw(row.cells[1]), dtRes.raw, `Некорректная дата отёла: ${dtRes.raw}`);
      }

      const cowInvRaw = cellToIdentifierRaw(row.cells[1]);
      const lactRes = parseIntValue(row.cells[2]);
      if (lactRes.invalid) {
        addIssue('Отёлы', row, 'invalid_number', 'error', cowInvRaw, lactRes.raw, `Некорректный № лактации: ${lactRes.raw}`);
      }
      if (lactRes.value === 0) {
        addIssue('Отёлы', row, 'zero_lactation', 'warning', cowInvRaw, lactRes.raw, `Указан № лактации = 0 (возможен сбой нумерации или аборт)`);
      }

      const ease = cellToRawString(row.cells[3]);
      const calfSexRaw = cellToRawString(row.cells[4]);
      const weightRes = parseDecimal(row.cells[5]);
      if (weightRes.wasNormalized) calvNorm++;
      if (weightRes.invalid) {
        addIssue('Отёлы', row, 'invalid_number', 'warning', cowInvRaw, weightRes.raw, `Некорректный вес телёнка: ${weightRes.raw}`);
      }

      const calfInvRaw = cellToIdentifierRaw(row.cells[6]);
      const note = cellToRawString(row.cells[7]);

      if (!calfInvRaw) {
        addIssue('Отёлы', row, 'missing_calf_inv', 'info', cowInvRaw, note, `Не указан инв. № телёнка (${note || 'причина не указана'})`);
      }
      if (!weightRes.raw) {
        addIssue('Отёлы', row, 'missing_calf_weight', 'info', cowInvRaw, calfInvRaw, 'Не указан вес телёнка при рождении');
      }

      const cowMatch = resolveAnimalByInvAndDate(cowInvRaw, dtRes.iso);
      let calfAnimalId: number | null = null;
      if (calfInvRaw) {
        const calfMatch = resolveAnimalByInvAndDate(calfInvRaw, dtRes.iso, 7);
        calfAnimalId = calfMatch.animalId;
        if (calfMatch.animalId === null) {
          addIssue(
            'Отёлы',
            row,
            calfMatch.issueType === 'inv_not_in_registry' ? 'calf_not_in_registry' : (calfMatch.issueType ?? 'calf_not_in_registry'),
            'warning',
            calfInvRaw,
            calfSexRaw,
            `Инв. № телёнка ${calfInvRaw} (${calfSexRaw}) не связан с Реестром: ${calfMatch.issueMessage ?? 'отсутствует в Реестре'}`
          );
        }
      }

      if (cowMatch.animalId !== null) {
        calvMatched++;
        if (dtRes.iso && lactRes.value !== null) {
          const arr = calvingsByCowId.get(cowMatch.animalId) ?? [];
          arr.push({ date: dtRes.iso, lact: lactRes.value });
          calvingsByCowId.set(cowMatch.animalId, arr);
        }
      } else {
        calvUnmatched++;
      }

      if (cowMatch.issueType) {
        addIssue('Отёлы', row, cowMatch.issueType, cowMatch.issueSeverity ?? 'warning', cowInvRaw, dtRes.raw, cowMatch.issueMessage ?? 'Корова не сопоставлена');
      }

      insertCalv.run(
        cowMatch.animalId,
        cowInvRaw || null,
        dtRes.iso,
        dtRes.raw || null,
        lactRes.value,
        ease || null,
        calfSexRaw || null,
        weightRes.value,
        weightRes.raw || null,
        calfAnimalId,
        calfInvRaw || null,
        note || null,
        cowMatch.matchStatus,
        row.rowNumber
      );
    }

    for (const arr of calvingsByCowId.values()) {
      arr.sort((a, b) => a.date.localeCompare(b.date));
    }

    // ------------------------------------------------------------------
    // 5. Контрольные дойки
    // ------------------------------------------------------------------
    const milkRows = parsedSheets.get('Контрольные дойки') ?? [];
    const insertMilk = db.prepare(`
      INSERT INTO milk_tests (
        animal_id, animal_inv_raw, test_date, test_date_raw,
        milk_kg, milk_raw, fat_pct, protein_pct, scc, dim,
        lactation_number, match_status, source_row
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let milkMatched = 0;
    let milkUnmatched = 0;
    let milkNorm = 0;

    for (const row of milkRows) {
      const invRaw = cellToIdentifierRaw(row.cells[0]);
      const dtRes = parseExcelDate(row.cells[1]);
      if (dtRes.wasNormalized) milkNorm++;
      if (dtRes.invalid) {
        addIssue('Контрольные дойки', row, 'invalid_date', 'error', invRaw, dtRes.raw, `Некорректная дата контрольной дойки: ${dtRes.raw}`);
      }

      const milkRes = parseDecimal(row.cells[2]);
      if (milkRes.wasNormalized) milkNorm++;
      if (milkRes.invalid) {
        addIssue('Контрольные дойки', row, 'invalid_number', 'error', invRaw, milkRes.raw, `Некорректное значение удоя: ${milkRes.raw}`);
      }

      const fatRes = parseDecimal(row.cells[3]);
      if (fatRes.wasNormalized) milkNorm++;
      const proteinRes = parseDecimal(row.cells[4]);
      if (proteinRes.wasNormalized) milkNorm++;
      const sccRes = parseIntValue(row.cells[5]);
      const dimRes = parseIntValue(row.cells[6]);

      if (fatRes.value === null && proteinRes.value === null && sccRes.value === null) {
        addIssue(
          'Контрольные дойки',
          row,
          'missing_lab_metrics',
          'info',
          invRaw,
          dtRes.raw,
          'Отсутствуют лабораторные данные (жир %, белок %, SCC)'
        );
      }

      const match = resolveAnimalByInvAndDate(invRaw, dtRes.iso);
      let lactNumber: number | null = null;
      if (match.animalId !== null) {
        milkMatched++;
        if (dtRes.iso) {
          const cowCalvings = calvingsByCowId.get(match.animalId);
          if (cowCalvings) {
            for (const c of cowCalvings) {
              if (c.date <= dtRes.iso) {
                lactNumber = c.lact;
              } else {
                break;
              }
            }
          }
        }
      } else {
        milkUnmatched++;
      }

      if (match.issueType) {
        addIssue('Контрольные дойки', row, match.issueType, match.issueSeverity ?? 'warning', invRaw, dtRes.raw, match.issueMessage ?? 'Не сопоставлено');
      }

      insertMilk.run(
        match.animalId,
        invRaw || null,
        dtRes.iso,
        dtRes.raw || null,
        milkRes.value,
        milkRes.raw || null,
        fatRes.value,
        proteinRes.value,
        sccRes.value,
        dimRes.value,
        lactNumber,
        match.matchStatus,
        row.rowNumber
      );
    }

    // ------------------------------------------------------------------
    // 6. Ветжурнал (строго не объединять по кличке!)
    // ------------------------------------------------------------------
    const vjRows = parsedSheets.get('Ветжурнал') ?? [];
    const insertVetTreatment = db.prepare(`
      INSERT INTO vet_treatments (
        animal_id, animal_raw, event_date, event_date_raw,
        diagnosis_raw, diagnosis_canonical, drug, dose, route,
        course_days, milk_withdrawal_days, milk_withdrawal_until,
        vet_name, match_status, source_row
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let vjMatched = 0;
    let vjUnmatched = 0;
    let vjNorm = 0;

    for (const row of vjRows) {
      const dtRes = parseExcelDate(row.cells[0]);
      if (dtRes.wasNormalized) vjNorm++;
      if (dtRes.invalid) {
        addIssue('Ветжурнал', row, 'invalid_date', 'error', cellToRawString(row.cells[1]), dtRes.raw, `Некорректная дата лечения: ${dtRes.raw}`);
      }

      const animalRaw = cellToIdentifierRaw(row.cells[1]);
      const diagnosisRaw = cellToRawString(row.cells[2]);
      const diagnosisCanonical = canonicalizeDiagnosis(diagnosisRaw);
      const drug = cellToRawString(row.cells[3]);
      const dose = cellToRawString(row.cells[4]);
      const route = cellToRawString(row.cells[5]);
      const courseRes = parseIntValue(row.cells[6]);
      const withdrawalRes = parseIntValue(row.cells[7]);
      const vetName = cellToRawString(row.cells[8]);

      let withdrawalUntil: string | null = null;
      if (dtRes.iso && withdrawalRes.value !== null && withdrawalRes.value > 0) {
        const courseDays = courseRes.value ?? 0;
        withdrawalUntil = addDaysToIso(dtRes.iso, Math.max(0, courseDays - 1) + withdrawalRes.value);
      }

      let match: MatchResult;
      const pureInvMatch = /^(\d+)$/.exec(animalRaw);
      const invNickMatch = /^(\d+)\s+(.+)$/.exec(animalRaw);

      if (pureInvMatch) {
        match = resolveAnimalByInvAndDate(pureInvMatch[1], dtRes.iso);
      } else if (invNickMatch) {
        const invPart = invNickMatch[1];
        const nickPart = invNickMatch[2].trim();
        match = resolveAnimalByInvAndDate(invPart, dtRes.iso);
        if (match.animalId !== null) {
          const matchedAnimal = animalsList.find((a) => a.id === match.animalId);
          if (
            matchedAnimal &&
            matchedAnimal.nickname &&
            matchedAnimal.nickname.toLowerCase() !== nickPart.toLowerCase()
          ) {
            addIssue(
              'Ветжурнал',
              row,
              'inv_nickname_mismatch',
              'warning',
              animalRaw,
              matchedAnimal.nickname,
              `Кличка в Ветжурнале «${nickPart}» не совпадает с кличкой в Реестре «${matchedAnimal.nickname}» для инв. № ${invPart}`
            );
          }
        }
      } else {
        const inzhCheck = normalizeInzh(animalRaw);
        if (inzhCheck.norm && /^(?:KZ)?T\d{9}$/.test(inzhCheck.norm)) {
          const candidates = animalsByInzh.get(inzhCheck.norm) ?? [];
          if (candidates.length === 1) {
            match = { animalId: candidates[0].id, matchStatus: 'matched' };
          } else {
            match = {
              animalId: null,
              matchStatus: candidates.length > 1 ? 'ambiguous' : 'unmatched',
              issueType: candidates.length > 1 ? 'duplicate_inzh_conflict' : 'inzh_not_in_registry',
              issueSeverity: 'error',
              issueMessage: `ИНЖ ${animalRaw} не связан однозначно с Реестром`,
            };
          }
        } else {
          // Only nickname (or non-ID text): strictly DO NOT auto-link by nickname!
          const sameNickCount = nickCounts.get(animalRaw.toLowerCase()) ?? 0;
          match = {
            animalId: null,
            matchStatus: 'unmatched_nickname',
            issueType: 'nickname_only_not_linked',
            issueSeverity: 'error',
            issueMessage:
              sameNickCount > 0
                ? `Указана только кличка «${animalRaw}» (в Реестре животных с такой кличкой: ${sameNickCount}). Автоматическое объединение запрещено.`
                : `Указана только кличка «${animalRaw}», в Реестре совпадений не найдено. Не связано автоматически.`,
          };
        }
      }

      if (match.animalId !== null) vjMatched++;
      else vjUnmatched++;

      if (match.issueType) {
        addIssue('Ветжурнал', row, match.issueType, match.issueSeverity ?? 'warning', animalRaw, dtRes.raw, match.issueMessage ?? 'Не сопоставлено');
      }

      insertVetTreatment.run(
        match.animalId,
        animalRaw || null,
        dtRes.iso,
        dtRes.raw || null,
        diagnosisRaw || null,
        diagnosisCanonical || null,
        drug || null,
        dose || null,
        route || null,
        courseRes.value,
        withdrawalRes.value,
        withdrawalUntil,
        vetName || null,
        match.matchStatus,
        row.rowNumber
      );
    }

    // ------------------------------------------------------------------
    // 7. Ветмероприятия (связь только по ИНЖ)
    // ------------------------------------------------------------------
    const veRows = parsedSheets.get('Ветмероприятия') ?? [];
    const insertVetEvent = db.prepare(`
      INSERT INTO vet_events (
        animal_id, inzh_raw, inzh_norm, event_date, event_date_raw,
        event_name, method_or_drug, batch_series, result_raw,
        result_canonical, match_status, source_row
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let veMatched = 0;
    let veUnmatched = 0;
    let veNorm = 0;

    for (const row of veRows) {
      const dtRes = parseExcelDate(row.cells[0]);
      if (dtRes.wasNormalized) veNorm++;
      if (dtRes.invalid) {
        addIssue('Ветмероприятия', row, 'invalid_date', 'error', cellToRawString(row.cells[1]), dtRes.raw, `Некорректная дата ветмероприятия: ${dtRes.raw}`);
      }

      const inzhRaw = cellToRawString(row.cells[1]);
      const inzhNormRes = normalizeInzh(inzhRaw);
      if (inzhNormRes.wasNormalized) veNorm++;

      const eventName = cellToRawString(row.cells[2]);
      const methodOrDrug = cellToRawString(row.cells[3]);
      const batchSeries = cellToRawString(row.cells[4]);
      const resultRaw = cellToRawString(row.cells[5]);
      const resultCanonical = canonicalizeVetResult(resultRaw);

      let animalId: number | null = null;
      let matchStatus = 'unmatched';

      if (!inzhNormRes.norm) {
        addIssue('Ветмероприятия', row, 'missing_inzh', 'error', '', dtRes.raw, 'Отсутствует ИНЖ в строке ветмероприятия');
      } else {
        const candidates = animalsByInzh.get(inzhNormRes.norm) ?? [];
        if (candidates.length === 1) {
          animalId = candidates[0].id;
          matchStatus = 'matched';
          veMatched++;
        } else if (candidates.length > 1) {
          matchStatus = 'ambiguous';
          veUnmatched++;
          addIssue(
            'Ветмероприятия',
            row,
            'duplicate_inzh_conflict',
            'error',
            inzhRaw,
            inzhNormRes.norm,
            `ИНЖ ${inzhNormRes.norm} дублируется в Реестре (${candidates.length} строки), ветмероприятие не привязано автоматически`
          );
        } else {
          veUnmatched++;
          addIssue(
            'Ветмероприятия',
            row,
            'inzh_not_in_registry',
            'warning',
            inzhRaw,
            inzhNormRes.norm,
            `ИНЖ ${inzhRaw} (норм. ${inzhNormRes.norm}) не найден в Реестре`
          );
        }
      }

      if (animalId === null && !inzhNormRes.norm) {
        veUnmatched++;
      }

      insertVetEvent.run(
        animalId,
        inzhRaw || null,
        inzhNormRes.norm,
        dtRes.iso,
        dtRes.raw || null,
        eventName || null,
        methodOrDrug || null,
        batchSeries || null,
        resultRaw || null,
        resultCanonical || null,
        matchStatus,
        row.rowNumber
      );
    }

    // ------------------------------------------------------------------
    // 8. Перемещения
    // ------------------------------------------------------------------
    const moveRows = parsedSheets.get('Перемещения') ?? [];
    const insertMove = db.prepare(`
      INSERT INTO movements (
        animal_id, inv_number_raw, event_date, event_date_raw,
        from_group_raw, from_group_canonical,
        to_group_raw, to_group_canonical, reason,
        match_status, source_row
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let moveMatched = 0;
    let moveUnmatched = 0;
    let moveNorm = 0;

    for (const row of moveRows) {
      const dtRes = parseExcelDate(row.cells[0]);
      if (dtRes.wasNormalized) moveNorm++;
      if (dtRes.invalid) {
        addIssue('Перемещения', row, 'invalid_date', 'error', cellToIdentifierRaw(row.cells[1]), dtRes.raw, `Некорректная дата перемещения: ${dtRes.raw}`);
      }

      const invRaw = cellToIdentifierRaw(row.cells[1]);
      const fromRaw = cellToRawString(row.cells[2]);
      const toRaw = cellToRawString(row.cells[3]);
      const reason = cellToRawString(row.cells[4]);

      if (!toRaw) {
        addIssue(
          'Перемещения',
          row,
          'missing_to_group',
          'warning',
          invRaw,
          reason || fromRaw,
          `Не указана целевая группа («Куда»), откуда: «${fromRaw || '—'}», основание: «${reason || '—'}»`
        );
      }

      const match = resolveAnimalByInvAndDate(invRaw, dtRes.iso, 1);
      if (match.animalId !== null) moveMatched++;
      else moveUnmatched++;

      if (match.issueType) {
        addIssue('Перемещения', row, match.issueType, match.issueSeverity ?? 'warning', invRaw, dtRes.raw, match.issueMessage ?? 'Не сопоставлено');
      }

      insertMove.run(
        match.animalId,
        invRaw || null,
        dtRes.iso,
        dtRes.raw || null,
        fromRaw || null,
        canonicalizeGroup(fromRaw) || null,
        toRaw || null,
        canonicalizeGroup(toRaw) || null,
        reason || null,
        match.matchStatus,
        row.rowNumber
      );
    }

    // ------------------------------------------------------------------
    // 9. Выбытие
    // ------------------------------------------------------------------
    const insertDisp = db.prepare(`
      INSERT INTO disposals (
        animal_id, inzh_raw, inzh_norm, inv_number_raw,
        event_date, event_date_raw, disposal_type, reason,
        live_weight_kg, live_weight_raw, act_number,
        match_status, source_row
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let dispMatched = 0;
    let dispUnmatched = 0;
    let dispNorm = 0;

    for (const row of dispRows) {
      const dtRes = parseExcelDate(row.cells[0]);
      if (dtRes.wasNormalized) dispNorm++;
      if (dtRes.invalid) {
        addIssue('Выбытие', row, 'invalid_date', 'error', cellToIdentifierRaw(row.cells[2]), dtRes.raw, `Некорректная дата выбытия: ${dtRes.raw}`);
      }

      const inzhRaw = cellToRawString(row.cells[1]);
      const inzhNormRes = normalizeInzh(inzhRaw);
      if (inzhNormRes.wasNormalized) dispNorm++;

      const invRaw = cellToIdentifierRaw(row.cells[2]);
      const disposalType = cellToRawString(row.cells[3]);
      const reason = cellToRawString(row.cells[4]);
      const weightRes = parseDecimal(row.cells[5]);
      if (weightRes.wasNormalized) dispNorm++;
      const actNumber = cellToRawString(row.cells[6]);

      if (!inzhRaw) {
        addIssue('Выбытие', row, 'missing_inzh', 'warning', invRaw, actNumber, `В акте выбытия № ${actNumber} отсутствует ИНЖ (инв. № ${invRaw})`);
      }
      if (!weightRes.raw) {
        addIssue('Выбытие', row, 'missing_live_weight', 'info', invRaw || inzhRaw, disposalType, `Не указан живой вес при выбытии (${disposalType})`);
      }

      let animalId: number | null = null;
      let matchStatus = 'unmatched';

      if (inzhNormRes.norm) {
        const byInzh = animalsByInzh.get(inzhNormRes.norm) ?? [];
        if (byInzh.length === 1) {
          animalId = byInzh[0].id;
          matchStatus = 'matched';
        } else if (byInzh.length > 1) {
          const exactPair = invRaw ? byInzh.filter((a) => a.invRaw === invRaw) : [];
          if (exactPair.length === 1) {
            animalId = exactPair[0].id;
            matchStatus = 'matched';
          } else {
            matchStatus = 'ambiguous';
            addIssue(
              'Выбытие',
              row,
              'duplicate_inzh_conflict',
              'error',
              `${invRaw} / ${inzhRaw}`,
              inzhNormRes.norm,
              `Не удалось однозначно связать акт выбытия № ${actNumber} из-за дубля ИНЖ ${inzhNormRes.norm}`
            );
          }
        } else {
          addIssue(
            'Выбытие',
            row,
            'inzh_not_in_registry',
            'warning',
            `${invRaw} / ${inzhRaw}`,
            reason,
            `Запись выбытия (инв. № ${invRaw}, ИНЖ ${inzhRaw}) не найдена в Реестре`
          );
        }
      } else {
        const invFallback = resolveAnimalByInvAndDate(invRaw, dtRes.iso);
        animalId = invFallback.animalId;
        matchStatus = invFallback.matchStatus;
        if (invFallback.issueType) {
          addIssue('Выбытие', row, invFallback.issueType, invFallback.issueSeverity ?? 'warning', invRaw, actNumber, invFallback.issueMessage ?? 'Не сопоставлено');
        }
      }

      if (animalId !== null) dispMatched++;
      else dispUnmatched++;

      insertDisp.run(
        animalId,
        inzhRaw || null,
        inzhNormRes.norm,
        invRaw || null,
        dtRes.iso,
        dtRes.raw || null,
        disposalType || null,
        reason || null,
        weightRes.value,
        weightRes.raw || null,
        actNumber || null,
        matchStatus,
        row.rowNumber
      );
    }

    // ------------------------------------------------------------------
    // Save all collected issues & run summary
    // ------------------------------------------------------------------
    const insertIssue = db.prepare(`
      INSERT INTO import_issues (
        import_run_id, sheet_name, row_number, issue_type, severity,
        raw_identifier, raw_value, message, raw_row_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const issue of issues) {
      insertIssue.run(
        runId,
        issue.sheetName,
        issue.rowNumber,
        issue.issueType,
        issue.severity,
        issue.rawIdentifier || null,
        issue.rawValue || null,
        issue.message,
        issue.rawRowJson
      );
    }

    const sheetsSummary: SheetImportReport[] = [
      {
        sheetName: 'Быки',
        tableName: 'bulls',
        totalRows: bullRows.length,
        insertedRows: bullRows.length,
        matchedRows: bullRows.length,
        unmatchedOrAmbiguousRows: 0,
        skippedRows: 0,
        normalizedFormatsCount: 0,
        ...summarizeSheetIssues(issues, 'Быки'),
      },
      {
        sheetName: 'Реестр',
        tableName: 'animals',
        totalRows: regRows.length,
        insertedRows: regRows.length,
        matchedRows: regMatchedLinks,
        unmatchedOrAmbiguousRows: regUnmatchedOrAmbig,
        skippedRows: 0,
        normalizedFormatsCount: regNormalized,
        ...summarizeSheetIssues(issues, 'Реестр'),
      },
      {
        sheetName: 'Осеменения',
        tableName: 'inseminations',
        totalRows: insemRows.length,
        insertedRows: insemRows.length,
        matchedRows: insemMatched,
        unmatchedOrAmbiguousRows: insemUnmatched,
        skippedRows: 0,
        normalizedFormatsCount: insemNorm,
        ...summarizeSheetIssues(issues, 'Осеменения'),
      },
      {
        sheetName: 'Отёлы',
        tableName: 'calvings',
        totalRows: calvRows.length,
        insertedRows: calvRows.length,
        matchedRows: calvMatched,
        unmatchedOrAmbiguousRows: calvUnmatched,
        skippedRows: 0,
        normalizedFormatsCount: calvNorm,
        ...summarizeSheetIssues(issues, 'Отёлы'),
      },
      {
        sheetName: 'Контрольные дойки',
        tableName: 'milk_tests',
        totalRows: milkRows.length,
        insertedRows: milkRows.length,
        matchedRows: milkMatched,
        unmatchedOrAmbiguousRows: milkUnmatched,
        skippedRows: 0,
        normalizedFormatsCount: milkNorm,
        ...summarizeSheetIssues(issues, 'Контрольные дойки'),
      },
      {
        sheetName: 'Ветжурнал',
        tableName: 'vet_treatments',
        totalRows: vjRows.length,
        insertedRows: vjRows.length,
        matchedRows: vjMatched,
        unmatchedOrAmbiguousRows: vjUnmatched,
        skippedRows: 0,
        normalizedFormatsCount: vjNorm,
        ...summarizeSheetIssues(issues, 'Ветжурнал'),
      },
      {
        sheetName: 'Ветмероприятия',
        tableName: 'vet_events',
        totalRows: veRows.length,
        insertedRows: veRows.length,
        matchedRows: veMatched,
        unmatchedOrAmbiguousRows: veUnmatched,
        skippedRows: 0,
        normalizedFormatsCount: veNorm,
        ...summarizeSheetIssues(issues, 'Ветмероприятия'),
      },
      {
        sheetName: 'Перемещения',
        tableName: 'movements',
        totalRows: moveRows.length,
        insertedRows: moveRows.length,
        matchedRows: moveMatched,
        unmatchedOrAmbiguousRows: moveUnmatched,
        skippedRows: 0,
        normalizedFormatsCount: moveNorm,
        ...summarizeSheetIssues(issues, 'Перемещения'),
      },
      {
        sheetName: 'Выбытие',
        tableName: 'disposals',
        totalRows: dispRows.length,
        insertedRows: dispRows.length,
        matchedRows: dispMatched,
        unmatchedOrAmbiguousRows: dispUnmatched,
        skippedRows: 0,
        normalizedFormatsCount: dispNorm,
        ...summarizeSheetIssues(issues, 'Выбытие'),
      },
    ];

    const summary: ImportSummary = {
      filename: options.filename,
      sourceType: options.sourceType,
      fileHash,
      durationMs: Date.now() - startedAtMs,
      totalRows: sheetsSummary.reduce((s, sh) => s + sh.totalRows, 0),
      totalInserted: sheetsSummary.reduce((s, sh) => s + sh.insertedRows, 0),
      totalMatched: sheetsSummary.reduce((s, sh) => s + sh.matchedRows, 0),
      totalUnmatchedOrAmbiguous: sheetsSummary.reduce(
        (s, sh) => s + sh.unmatchedOrAmbiguousRows,
        0
      ),
      totalSkipped: 0,
      totalIssues: issues.length,
      sheets: sheetsSummary,
    };

    db.prepare(
      `UPDATE import_runs
       SET status = 'completed', finished_at = datetime('now'), summary_json = ?
       WHERE id = ?`
    ).run(JSON.stringify(summary), runId);

    db.prepare(
      `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
    ).run(
      new Date().toISOString(),
      options.actor?.userName ?? 'Система импорта',
      options.actor?.roleLabel ?? 'Зоотехник',
      'excel_import',
      'import_runs',
      `Импортирован файл ${options.filename}: ${summary.totalInserted} строк из 9 листов`,
      JSON.stringify({ runId, totalRows: summary.totalRows, totalIssues: summary.totalIssues })
    );

    db.exec('COMMIT');
    inTransaction = false;

    return {
      runId,
      alreadyImported: false,
      summary,
    };
  } catch (err) {
    if (inTransaction) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback secondary errors
      }
    }
    throw err;
  }
}
