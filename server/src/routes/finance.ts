import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireRole } from '../middleware/demoRole.js';

export const financeRouter = Router();

export const EXPENSE_CATEGORIES = [
  { id: 'feed', label: 'Корм' },
  { id: 'veterinary', label: 'Ветеринария' },
  { id: 'medicines', label: 'Лекарства' },
  { id: 'other', label: 'Другое' },
] as const;

export type ExpenseCategoryId = (typeof EXPENSE_CATEGORIES)[number]['id'];

const CATEGORY_MAP = new Map<string, string>(
  EXPENSE_CATEGORIES.map((c) => [c.id, c.label])
);

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function optionalText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function parsePositiveNumber(
  value: unknown,
  fieldLabel: string,
  max: number
): { value: number | null; error?: string } {
  if (value === undefined || value === null || String(value).trim() === '') {
    return { value: null, error: `Поле «${fieldLabel}» обязательно для заполнения.` };
  }
  const normalized = typeof value === 'string' ? value.trim().replace(/\s+/g, '').replace(',', '.') : value;
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { value: null, error: `Поле «${fieldLabel}» должно быть корректным числом.` };
  }
  if (num <= 0) {
    return { value: null, error: `Поле «${fieldLabel}» должно быть больше 0.` };
  }
  if (num > max) {
    return { value: null, error: `Поле «${fieldLabel}» не должно превышать ${max.toLocaleString('ru-RU')}.` };
  }
  return { value: round2(num) };
}

function parseRecordId(raw: string | string[] | undefined): number | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const id = Number(val);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatTengeServer(n: number): string {
  return `${n.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₸`;
}

function formatPeriodText(start: string, end: string): string {
  return start === end ? start : `${start}..${end}`;
}

financeRouter.get(
  '/',
  requireRole(['manager'], 'Просмотр раздела «Доходы и расходы»'),
  (req, res) => {
    const fromRaw = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const toRaw = typeof req.query.to === 'string' ? req.query.to.trim() : '';

    if (fromRaw && !isValidIsoDate(fromRaw)) {
      res.status(400).json({ ok: false, error: 'Некорректная дата начала периода (ожидается ГГГГ-ММ-ДД).' });
      return;
    }
    if (toRaw && !isValidIsoDate(toRaw)) {
      res.status(400).json({ ok: false, error: 'Некорректная дата окончания периода (ожидается ГГГГ-ММ-ДД).' });
      return;
    }
    if (fromRaw && toRaw && toRaw < fromRaw) {
      res.status(400).json({ ok: false, error: 'Дата окончания периода не может быть раньше даты начала.' });
      return;
    }

    const whereClauses: string[] = [];
    const params: string[] = [];
    if (fromRaw) {
      whereClauses.push('period_end >= ?');
      params.push(fromRaw);
    }
    if (toRaw) {
      whereClauses.push('period_start <= ?');
      params.push(toRaw);
    }
    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const db = getDb();
    const incomesRaw = db
      .prepare(
        `SELECT id, period_start, period_end, milk_kg, price_per_kg, total_amount,
                comment, created_by_role, created_by_user, created_at, updated_at
         FROM finance_incomes
         ${whereSql}
         ORDER BY period_start DESC, id DESC`
      )
      .all(...params) as Array<{
      id: number;
      period_start: string;
      period_end: string;
      milk_kg: number;
      price_per_kg: number;
      total_amount: number;
      comment: string | null;
      created_by_role: string;
      created_by_user: string;
      created_at: string;
      updated_at: string;
    }>;

    const expensesRaw = db
      .prepare(
        `SELECT id, period_start, period_end, category, amount,
                comment, created_by_role, created_by_user, created_at, updated_at
         FROM finance_expenses
         ${whereSql}
         ORDER BY period_start DESC, id DESC`
      )
      .all(...params) as Array<{
      id: number;
      period_start: string;
      period_end: string;
      category: string;
      amount: number;
      comment: string | null;
      created_by_role: string;
      created_by_user: string;
      created_at: string;
      updated_at: string;
    }>;

    const totalIncome = round2(incomesRaw.reduce((sum, item) => sum + Number(item.total_amount || 0), 0));
    const totalMilkKg = round2(incomesRaw.reduce((sum, item) => sum + Number(item.milk_kg || 0), 0));
    const totalExpenses = round2(expensesRaw.reduce((sum, item) => sum + Number(item.amount || 0), 0));
    const balance = round2(totalIncome - totalExpenses);
    const avgPricePerKg = totalMilkKg > 0 ? round2(totalIncome / totalMilkKg) : null;

    const categoryTotals = new Map<string, { totalAmount: number; count: number }>();
    for (const c of EXPENSE_CATEGORIES) {
      categoryTotals.set(c.id, { totalAmount: 0, count: 0 });
    }
    for (const exp of expensesRaw) {
      const bucket = categoryTotals.get(exp.category) ?? { totalAmount: 0, count: 0 };
      bucket.totalAmount = round2(bucket.totalAmount + Number(exp.amount || 0));
      bucket.count += 1;
      categoryTotals.set(exp.category, bucket);
    }

    const expensesByCategory = EXPENSE_CATEGORIES.map((c) => {
      const stat = categoryTotals.get(c.id) ?? { totalAmount: 0, count: 0 };
      const sharePct =
        totalExpenses > 0 ? Math.round((stat.totalAmount / totalExpenses) * 1000) / 10 : 0;
      return {
        category: c.id,
        label: c.label,
        totalAmount: stat.totalAmount,
        count: stat.count,
        sharePct,
      };
    });

    res.json({
      ok: true,
      currency: 'KZT',
      currencySymbol: '₸',
      period: {
        from: fromRaw || null,
        to: toRaw || null,
      },
      categories: EXPENSE_CATEGORIES,
      summary: {
        totalIncome,
        totalMilkKg,
        incomesCount: incomesRaw.length,
        totalExpenses,
        expensesCount: expensesRaw.length,
        balance,
        avgPricePerKg,
        expensesByCategory,
      },
      incomes: incomesRaw.map((r) => ({
        id: r.id,
        periodStart: r.period_start,
        periodEnd: r.period_end,
        milkKg: r.milk_kg,
        pricePerKg: r.price_per_kg,
        totalAmount: r.total_amount,
        comment: r.comment,
        createdByRole: r.created_by_role,
        createdByUser: r.created_by_user,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      expenses: expensesRaw.map((r) => ({
        id: r.id,
        periodStart: r.period_start,
        periodEnd: r.period_end,
        category: r.category,
        categoryLabel: CATEGORY_MAP.get(r.category) ?? r.category,
        amount: r.amount,
        comment: r.comment,
        createdByRole: r.created_by_role,
        createdByUser: r.created_by_user,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    });
  }
);

financeRouter.post(
  '/incomes',
  requireRole(['manager'], 'Внесение дохода от продажи молока'),
  (req, res) => {
    const body = req.body as Record<string, unknown>;
    const periodStart = optionalText(body.periodStart);
    if (!isValidIsoDate(periodStart)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату продажи / начала периода (ГГГГ-ММ-ДД).' });
      return;
    }

    const periodEndRaw = optionalText(body.periodEnd);
    const periodEnd = periodEndRaw ?? periodStart;
    if (!isValidIsoDate(periodEnd)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату окончания периода (ГГГГ-ММ-ДД).' });
      return;
    }
    if (periodEnd < periodStart) {
      res.status(400).json({ ok: false, error: 'Дата окончания периода не может быть раньше даты начала.' });
      return;
    }

    const milkCheck = parsePositiveNumber(body.milkKg, 'Количество проданного молока, кг', 10_000_000);
    if (milkCheck.error || milkCheck.value === null) {
      res.status(400).json({ ok: false, error: milkCheck.error });
      return;
    }

    const priceCheck = parsePositiveNumber(body.pricePerKg, 'Цена за кг, ₸', 1_000_000);
    if (priceCheck.error || priceCheck.value === null) {
      res.status(400).json({ ok: false, error: priceCheck.error });
      return;
    }

    const totalAmount = round2(milkCheck.value * priceCheck.value);
    const comment = optionalText(body.comment);
    const actor = req.demoActor!;
    const nowIso = new Date().toISOString();
    const db = getDb();

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO finance_incomes (
             period_start, period_end, milk_kg, price_per_kg, total_amount,
             comment, created_by_role, created_by_user, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          periodStart,
          periodEnd,
          milkCheck.value,
          priceCheck.value,
          totalAmount,
          comment,
          actor.roleLabel,
          actor.userName,
          nowIso,
          nowIso
        );

      const newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run(
        nowIso,
        actor.userName,
        actor.roleLabel,
        'create_finance_income',
        'finance_income',
        `Доход от продажи молока за ${formatPeriodText(periodStart, periodEnd)}: ${milkCheck.value} кг × ${formatTengeServer(priceCheck.value)} = ${formatTengeServer(totalAmount)}`,
        JSON.stringify({
          id: newId,
          periodStart,
          periodEnd,
          milkKg: milkCheck.value,
          pricePerKg: priceCheck.value,
          totalAmount,
          comment,
        })
      );

      db.exec('COMMIT');
      inTx = false;
      res.status(201).json({ ok: true, id: newId, totalAmount });
    } catch (err) {
      if (inTx) db.exec('ROLLBACK');
      throw err;
    }
  }
);

financeRouter.patch(
  '/incomes/:id',
  requireRole(['manager'], 'Исправление записи о доходе'),
  (req, res) => {
    const id = parseRecordId(req.params.id);
    if (!id) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор записи дохода.' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare(
        `SELECT id, period_start, period_end, milk_kg, price_per_kg, total_amount, comment
         FROM finance_incomes WHERE id = ?`
      )
      .get(id) as
      | {
          id: number;
          period_start: string;
          period_end: string;
          milk_kg: number;
          price_per_kg: number;
          total_amount: number;
          comment: string | null;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ ok: false, error: 'Запись о доходе не найдена.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const periodStart = optionalText(body.periodStart);
    if (!isValidIsoDate(periodStart)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату продажи / начала периода (ГГГГ-ММ-ДД).' });
      return;
    }

    const periodEnd = optionalText(body.periodEnd) ?? periodStart;
    if (!isValidIsoDate(periodEnd)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату окончания периода (ГГГГ-ММ-ДД).' });
      return;
    }
    if (periodEnd < periodStart) {
      res.status(400).json({ ok: false, error: 'Дата окончания периода не может быть раньше даты начала.' });
      return;
    }

    const milkCheck = parsePositiveNumber(body.milkKg, 'Количество проданного молока, кг', 10_000_000);
    if (milkCheck.error || milkCheck.value === null) {
      res.status(400).json({ ok: false, error: milkCheck.error });
      return;
    }

    const priceCheck = parsePositiveNumber(body.pricePerKg, 'Цена за кг, ₸', 1_000_000);
    if (priceCheck.error || priceCheck.value === null) {
      res.status(400).json({ ok: false, error: priceCheck.error });
      return;
    }

    const totalAmount = round2(milkCheck.value * priceCheck.value);
    const comment = optionalText(body.comment);
    const correctionReason = optionalText(body.correctionReason);
    const actor = req.demoActor!;
    const nowIso = new Date().toISOString();

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      db.prepare(
        `UPDATE finance_incomes
         SET period_start = ?, period_end = ?, milk_kg = ?, price_per_kg = ?,
             total_amount = ?, comment = ?, updated_at = ?
         WHERE id = ?`
      ).run(periodStart, periodEnd, milkCheck.value, priceCheck.value, totalAmount, comment, nowIso, id);

      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run(
        nowIso,
        actor.userName,
        actor.roleLabel,
        'update_finance_income',
        'finance_income',
        `Исправлен доход №${id} (${formatPeriodText(periodStart, periodEnd)}): ${formatTengeServer(existing.total_amount)} → ${formatTengeServer(totalAmount)}${correctionReason ? ` (${correctionReason})` : ''}`,
        JSON.stringify({
          id,
          before: {
            periodStart: existing.period_start,
            periodEnd: existing.period_end,
            milkKg: existing.milk_kg,
            pricePerKg: existing.price_per_kg,
            totalAmount: existing.total_amount,
            comment: existing.comment,
          },
          after: {
            periodStart,
            periodEnd,
            milkKg: milkCheck.value,
            pricePerKg: priceCheck.value,
            totalAmount,
            comment,
          },
          correctionReason,
        })
      );

      db.exec('COMMIT');
      inTx = false;
      res.json({ ok: true, id, totalAmount });
    } catch (err) {
      if (inTx) db.exec('ROLLBACK');
      throw err;
    }
  }
);

financeRouter.post(
  '/expenses',
  requireRole(['manager'], 'Внесение расхода'),
  (req, res) => {
    const body = req.body as Record<string, unknown>;
    const periodStart = optionalText(body.periodStart);
    if (!isValidIsoDate(periodStart)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату расхода / начала периода (ГГГГ-ММ-ДД).' });
      return;
    }

    const periodEnd = optionalText(body.periodEnd) ?? periodStart;
    if (!isValidIsoDate(periodEnd)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату окончания периода (ГГГГ-ММ-ДД).' });
      return;
    }
    if (periodEnd < periodStart) {
      res.status(400).json({ ok: false, error: 'Дата окончания периода не может быть раньше даты начала.' });
      return;
    }

    const category = optionalText(body.category);
    if (!category || !CATEGORY_MAP.has(category)) {
      res.status(400).json({ ok: false, error: 'Выберите категорию расхода: корм, ветеринария, лекарства или другое.' });
      return;
    }

    const amountCheck = parsePositiveNumber(body.amount, 'Сумма расхода, ₸', 1_000_000_000);
    if (amountCheck.error || amountCheck.value === null) {
      res.status(400).json({ ok: false, error: amountCheck.error });
      return;
    }

    const comment = optionalText(body.comment);
    const categoryLabel = CATEGORY_MAP.get(category)!;
    const actor = req.demoActor!;
    const nowIso = new Date().toISOString();
    const db = getDb();

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO finance_expenses (
             period_start, period_end, category, amount, comment,
             created_by_role, created_by_user, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          periodStart,
          periodEnd,
          category,
          amountCheck.value,
          comment,
          actor.roleLabel,
          actor.userName,
          nowIso,
          nowIso
        );

      const newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run(
        nowIso,
        actor.userName,
        actor.roleLabel,
        'create_finance_expense',
        'finance_expense',
        `Расход (${categoryLabel}) за ${formatPeriodText(periodStart, periodEnd)}: ${formatTengeServer(amountCheck.value)}`,
        JSON.stringify({
          id: newId,
          periodStart,
          periodEnd,
          category,
          categoryLabel,
          amount: amountCheck.value,
          comment,
        })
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

financeRouter.patch(
  '/expenses/:id',
  requireRole(['manager'], 'Исправление записи о расходе'),
  (req, res) => {
    const id = parseRecordId(req.params.id);
    if (!id) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор записи расхода.' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare(
        `SELECT id, period_start, period_end, category, amount, comment
         FROM finance_expenses WHERE id = ?`
      )
      .get(id) as
      | {
          id: number;
          period_start: string;
          period_end: string;
          category: string;
          amount: number;
          comment: string | null;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ ok: false, error: 'Запись о расходе не найдена.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const periodStart = optionalText(body.periodStart);
    if (!isValidIsoDate(periodStart)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату расхода / начала периода (ГГГГ-ММ-ДД).' });
      return;
    }

    const periodEnd = optionalText(body.periodEnd) ?? periodStart;
    if (!isValidIsoDate(periodEnd)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату окончания периода (ГГГГ-ММ-ДД).' });
      return;
    }
    if (periodEnd < periodStart) {
      res.status(400).json({ ok: false, error: 'Дата окончания периода не может быть раньше даты начала.' });
      return;
    }

    const category = optionalText(body.category);
    if (!category || !CATEGORY_MAP.has(category)) {
      res.status(400).json({ ok: false, error: 'Выберите категорию расхода: корм, ветеринария, лекарства или другое.' });
      return;
    }

    const amountCheck = parsePositiveNumber(body.amount, 'Сумма расхода, ₸', 1_000_000_000);
    if (amountCheck.error || amountCheck.value === null) {
      res.status(400).json({ ok: false, error: amountCheck.error });
      return;
    }

    const comment = optionalText(body.comment);
    const correctionReason = optionalText(body.correctionReason);
    const categoryLabel = CATEGORY_MAP.get(category)!;
    const prevCategoryLabel = CATEGORY_MAP.get(existing.category) ?? existing.category;
    const actor = req.demoActor!;
    const nowIso = new Date().toISOString();

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      db.prepare(
        `UPDATE finance_expenses
         SET period_start = ?, period_end = ?, category = ?, amount = ?, comment = ?, updated_at = ?
         WHERE id = ?`
      ).run(periodStart, periodEnd, category, amountCheck.value, comment, nowIso, id);

      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run(
        nowIso,
        actor.userName,
        actor.roleLabel,
        'update_finance_expense',
        'finance_expense',
        `Исправлен расход №${id} (${categoryLabel}, ${formatPeriodText(periodStart, periodEnd)}): ${formatTengeServer(existing.amount)} → ${formatTengeServer(amountCheck.value)}${correctionReason ? ` (${correctionReason})` : ''}`,
        JSON.stringify({
          id,
          before: {
            periodStart: existing.period_start,
            periodEnd: existing.period_end,
            category: existing.category,
            categoryLabel: prevCategoryLabel,
            amount: existing.amount,
            comment: existing.comment,
          },
          after: {
            periodStart,
            periodEnd,
            category,
            categoryLabel,
            amount: amountCheck.value,
            comment,
          },
          correctionReason,
        })
      );

      db.exec('COMMIT');
      inTx = false;
      res.json({ ok: true, id });
    } catch (err) {
      if (inTx) db.exec('ROLLBACK');
      throw err;
    }
  }
);
