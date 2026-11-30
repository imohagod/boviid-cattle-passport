import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { DEMO_ROLES, requireRole } from '../middleware/demoRole.js';
import { buildTasksPayload } from '../services/tasksService.js';

export const tasksRouter = Router();

const VALID_ROLES = new Set(DEMO_ROLES.map((r) => r.label));
const VALID_MANUAL_STATUSES = new Set(['open', 'in_progress', 'done']);
const MANUAL_STATUS_LABELS: Record<string, string> = {
  open: 'Открыта',
  in_progress: 'В работе',
  done: 'Выполнена',
};

function isValidIsoDate(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val.trim());
  if (!m) return false;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return (
    dt.getUTCFullYear() === Number(m[1]) &&
    dt.getUTCMonth() === Number(m[2]) - 1 &&
    dt.getUTCDate() === Number(m[3])
  );
}

tasksRouter.get('/', (req, res) => {
  const db = getDb();
  const asOf = typeof req.query.asOf === 'string' ? req.query.asOf.trim() : undefined;
  const includeFinished = req.query.includeFinished === 'true' || req.query.includeFinished === '1';

  if (asOf && !isValidIsoDate(asOf)) {
    res.status(400).json({ ok: false, error: 'Некорректная опорная дата (ожидается ГГГГ-ММ-ДД).' });
    return;
  }

  const payload = buildTasksPayload(db, {
    asOfDate: asOf,
    includeFinishedWithdrawals: includeFinished,
  });

  const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : 'all';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
  const assigneeFilter = typeof req.query.assignee === 'string' ? req.query.assignee.trim() : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 25));

  const filteredTasks = payload.tasks.filter((t) => {
    if (typeFilter !== 'all' && t.type !== typeFilter) return false;
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (assigneeFilter !== 'all' && t.assignedRole !== assigneeFilter) return false;
    if (search) {
      const hay = [
        t.title,
        t.reason,
        t.animalInv ?? '',
        t.animalInzh ?? '',
        t.animalNickname ?? '',
        t.animalRaw ?? '',
        t.assignedRole,
        t.sourceLabel,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const totalTasksFiltered = filteredTasks.length;
  const totalPages = Math.max(1, Math.ceil(totalTasksFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;

  res.json({
    ok: true,
    formulaText: payload.formulaText,
    disclaimer: payload.disclaimer,
    summary: payload.summary,
    milkWithdrawals: payload.milkWithdrawals,
    tasksPage: {
      total: totalTasksFiltered,
      page: safePage,
      pageSize,
      totalPages,
      items: filteredTasks.slice(offset, offset + pageSize),
    },
  });
});

tasksRouter.post(
  '/manual',
  requireRole(['zootechnician', 'veterinarian', 'operator'], 'Создание ручной задачи'),
  (req, res) => {
    const body = req.body as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const assignedRole = typeof body.assignedRole === 'string' ? body.assignedRole.trim() : '';
    const assignedUser = typeof body.assignedUser === 'string' && body.assignedUser.trim() ? body.assignedUser.trim() : null;
    const dueDate = typeof body.dueDate === 'string' && body.dueDate.trim() ? body.dueDate.trim() : null;

    if (!title) {
      res.status(400).json({ ok: false, error: 'Укажите заголовок задачи.' });
      return;
    }
    if (!reason) {
      res.status(400).json({ ok: false, error: 'Укажите причину / описание задачи.' });
      return;
    }
    if (!VALID_ROLES.has(assignedRole)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную ответственную роль.' });
      return;
    }
    if (dueDate && !isValidIsoDate(dueDate)) {
      res.status(400).json({ ok: false, error: 'Срок должен быть в формате ГГГГ-ММ-ДД.' });
      return;
    }

    const db = getDb();
    let animalId: number | null = null;
    let animalLabel = 'общее поручение по ферме';
    if (body.animalId !== undefined && body.animalId !== null && body.animalId !== '') {
      const aid = Number(body.animalId);
      if (!Number.isInteger(aid) || aid <= 0) {
        res.status(400).json({ ok: false, error: 'Некорректный ID животного.' });
        return;
      }
      const animal = db
        .prepare('SELECT id, inv_number_raw, inzh_raw FROM animals WHERE id = ?')
        .get(aid) as { id: number; inv_number_raw: string | null; inzh_raw: string | null } | undefined;
      if (!animal) {
        res.status(404).json({ ok: false, error: 'Выбранное животное не найдено.' });
        return;
      }
      animalId = animal.id;
      animalLabel = `инв. № ${animal.inv_number_raw ?? '—'}`;
    }

    const actor = req.demoActor!;
    const nowIso = new Date().toISOString();
    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO manual_tasks (
             animal_id, title, reason, task_type, due_date,
             assigned_role, assigned_user, status,
             created_by_role, created_by_user, created_at, updated_at
           ) VALUES (?, ?, ?, 'manual', ?, ?, ?, 'open', ?, ?, ?, ?)`
        )
        .run(
          animalId,
          title,
          reason,
          dueDate,
          assignedRole,
          assignedUser,
          actor.roleLabel,
          actor.userName,
          nowIso,
          nowIso
        );

      const newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        nowIso,
        actor.userName,
        actor.roleLabel,
        animalId,
        'create_manual_task',
        'manual_task',
        `Создана задача «${title}» (отв.: ${assignedRole}, ${animalLabel})`,
        JSON.stringify({ id: newId, title, reason, assignedRole, dueDate, animalId })
      );

      db.exec('COMMIT');
      inTx = false;
      res.status(201).json({ ok: true, id: newId });
    } catch (err) {
      if (inTx) db.exec('ROLLBACK');
      throw err;
    }
  }
);

tasksRouter.patch(
  '/manual/:id/status',
  requireRole(['zootechnician', 'veterinarian', 'operator'], 'Изменение статуса задачи'),
  (req, res) => {
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const taskId = Number(rawId);
    if (!Number.isInteger(taskId) || taskId <= 0) {
      res.status(400).json({ ok: false, error: 'Некорректный ID задачи.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const nextStatus = typeof body.status === 'string' ? body.status.trim() : '';
    if (!VALID_MANUAL_STATUSES.has(nextStatus)) {
      res.status(400).json({ ok: false, error: 'Недопустимый статус задачи.' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id, animal_id, title, status FROM manual_tasks WHERE id = ?')
      .get(taskId) as
      | { id: number; animal_id: number | null; title: string; status: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Задача не найдена.' });
      return;
    }

    const actor = req.demoActor!;
    const nowIso = new Date().toISOString();
    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      db.prepare('UPDATE manual_tasks SET status = ?, updated_at = ? WHERE id = ?').run(
        nextStatus,
        nowIso,
        taskId
      );

      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        nowIso,
        actor.userName,
        actor.roleLabel,
        existing.animal_id,
        'update_manual_task_status',
        'manual_task',
        `Статус задачи «${existing.title}»: ${MANUAL_STATUS_LABELS[existing.status] ?? existing.status} → ${MANUAL_STATUS_LABELS[nextStatus] ?? nextStatus}`,
        JSON.stringify({ id: taskId, beforeStatus: existing.status, afterStatus: nextStatus })
      );

      db.exec('COMMIT');
      inTx = false;
      res.json({ ok: true });
    } catch (err) {
      if (inTx) db.exec('ROLLBACK');
      throw err;
    }
  }
);
