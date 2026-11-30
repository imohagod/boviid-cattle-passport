import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Info,
  Loader2,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  createFinanceExpense,
  createFinanceIncome,
  fetchFinance,
  updateFinanceExpense,
  updateFinanceIncome,
  type ExpenseCategoryId,
  type FinanceExpenseItem,
  type FinanceIncomeItem,
  type FinanceResponse,
} from '../api/finance.ts';
import { useDemoRole } from '../context/RoleContext.tsx';
import { formatTenge } from '../utils/formatters.ts';

interface FinancePageProps {
  onMutated?: () => void;
}

const CATEGORY_OPTIONS: Array<{ id: ExpenseCategoryId; label: string }> = [
  { id: 'feed', label: 'Корм' },
  { id: 'veterinary', label: 'Ветеринария' },
  { id: 'medicines', label: 'Лекарства' },
  { id: 'other', label: 'Другое' },
];

function validatePositiveInput(raw: string, label: string, max: number): { value?: number; error?: string } {
  const trimmed = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!trimmed) {
    return { error: `Поле «${label}» обязательно для заполнения.` };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { error: `Поле «${label}» должно быть корректным числом.` };
  }
  if (num <= 0) {
    return { error: `Поле «${label}» должно быть больше 0 (отрицательные и нулевые значения не допускаются).` };
  }
  if (num > max) {
    return { error: `Поле «${label}» не должно превышать ${max.toLocaleString('ru-RU')}.` };
  }
  return { value: Math.round(num * 100) / 100 };
}

function formatPeriodDisplay(start: string, end: string): string {
  return start === end ? start : `${start} .. ${end}`;
}

function getCurrentMonthRange(): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` };
}

function getLast30DaysRange(): { from: string; to: string } {
  const now = new Date();
  const prev = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  const fmt = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return { from: fmt(prev), to: fmt(now) };
}

export function FinancePage({ onMutated }: FinancePageProps) {
  const { role, roleMeta, userName, getHeaders, hasAccounts, authenticated } = useDemoRole();
  const isManager = role === 'manager' && (!hasAccounts || authenticated);

  const todayIso = new Date().toISOString().slice(0, 10);

  // Period filter state
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filterError, setFilterError] = useState<string | null>(null);

  // Data state
  const [data, setData] = useState<FinanceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Create form toggle & feedback
  const [openCreateKind, setOpenCreateKind] = useState<'income' | 'expense' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Income creation fields
  const [incStart, setIncStart] = useState(todayIso);
  const [incEnd, setIncEnd] = useState('');
  const [incMilkKg, setIncMilkKg] = useState('');
  const [incPricePerKg, setIncPricePerKg] = useState('');
  const [incComment, setIncComment] = useState('');

  // Expense creation fields
  const [expStart, setExpStart] = useState(todayIso);
  const [expEnd, setExpEnd] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategoryId>('feed');
  const [expAmount, setExpAmount] = useState('');
  const [expComment, setExpComment] = useState('');

  // Edit modal state (income or expense) with explicit confirmation step
  const [editingIncome, setEditingIncome] = useState<FinanceIncomeItem | null>(null);
  const [editingExpense, setEditingExpense] = useState<FinanceExpenseItem | null>(null);
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editMilkKg, setEditMilkKg] = useState('');
  const [editPricePerKg, setEditPricePerKg] = useState('');
  const [editCategory, setEditCategory] = useState<ExpenseCategoryId>('feed');
  const [editAmount, setEditAmount] = useState('');
  const [editComment, setEditComment] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editConfirmStep, setEditConfirmStep] = useState(false);
  const [editSaving, setEditSaving] = useState(false);

  const loadFinance = useCallback(async () => {
    if (!isManager) {
      setData(null);
      setLoadError(null);
      return;
    }
    if (fromDate && toDate && toDate < fromDate) {
      setFilterError('Дата окончания периода не может быть раньше даты начала.');
      return;
    }
    setFilterError(null);
    setLoading(true);
    try {
      const res = await fetchFinance(
        { from: fromDate || undefined, to: toDate || undefined },
        getHeaders()
      );
      setData(res);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Не удалось загрузить данные раздела');
    } finally {
      setLoading(false);
    }
  }, [isManager, fromDate, toDate, getHeaders]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  useEffect(() => {
    if (!isManager) {
      setOpenCreateKind(null);
      setEditingIncome(null);
      setEditingExpense(null);
      setEditConfirmStep(false);
    }
  }, [isManager]);

  const handleCreateIncomeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    if (!incStart) {
      setActionError('Укажите дату продажи молока или начало периода.');
      return;
    }
    if (incEnd && incEnd < incStart) {
      setActionError('Дата окончания периода не может быть раньше даты начала.');
      return;
    }
    const kgCheck = validatePositiveInput(incMilkKg, 'Количество проданного молока, кг', 10_000_000);
    if (kgCheck.error) {
      setActionError(kgCheck.error);
      return;
    }
    const priceCheck = validatePositiveInput(incPricePerKg, 'Цена за кг, ₸', 1_000_000);
    if (priceCheck.error) {
      setActionError(priceCheck.error);
      return;
    }

    setSaving(true);
    try {
      const res = await createFinanceIncome(
        {
          periodStart: incStart,
          periodEnd: incEnd || null,
          milkKg: kgCheck.value,
          pricePerKg: priceCheck.value,
          comment: incComment.trim(),
        },
        getHeaders()
      );
      setIncEnd('');
      setIncMilkKg('');
      setIncPricePerKg('');
      setIncComment('');
      setOpenCreateKind(null);
      setActionSuccess(
        `Доход от продажи молока сохранён: ${formatTenge(res.totalAmount)} (зафиксировано в журнале изменений).`
      );
      void loadFinance();
      onMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось сохранить доход');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateExpenseSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    if (!expStart) {
      setActionError('Укажите дату расхода или начало периода.');
      return;
    }
    if (expEnd && expEnd < expStart) {
      setActionError('Дата окончания периода не может быть раньше даты начала.');
      return;
    }
    const amountCheck = validatePositiveInput(expAmount, 'Сумма расхода, ₸', 1_000_000_000);
    if (amountCheck.error) {
      setActionError(amountCheck.error);
      return;
    }

    setSaving(true);
    try {
      await createFinanceExpense(
        {
          periodStart: expStart,
          periodEnd: expEnd || null,
          category: expCategory,
          amount: amountCheck.value,
          comment: expComment.trim(),
        },
        getHeaders()
      );
      setExpEnd('');
      setExpAmount('');
      setExpComment('');
      setOpenCreateKind(null);
      setActionSuccess('Расход сохранён и учтён в предварительной сводке и журнале изменений.');
      void loadFinance();
      onMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось сохранить расход');
    } finally {
      setSaving(false);
    }
  };

  const openEditIncomeModal = (item: FinanceIncomeItem) => {
    setEditingExpense(null);
    setEditingIncome(item);
    setEditStart(item.periodStart);
    setEditEnd(item.periodEnd === item.periodStart ? '' : item.periodEnd);
    setEditMilkKg(String(item.milkKg));
    setEditPricePerKg(String(item.pricePerKg));
    setEditComment(item.comment ?? '');
    setEditReason('');
    setEditError(null);
    setEditConfirmStep(false);
  };

  const openEditExpenseModal = (item: FinanceExpenseItem) => {
    setEditingIncome(null);
    setEditingExpense(item);
    setEditStart(item.periodStart);
    setEditEnd(item.periodEnd === item.periodStart ? '' : item.periodEnd);
    setEditCategory(item.category);
    setEditAmount(String(item.amount));
    setEditComment(item.comment ?? '');
    setEditReason('');
    setEditError(null);
    setEditConfirmStep(false);
  };

  const closeEditModal = () => {
    if (editSaving) return;
    setEditingIncome(null);
    setEditingExpense(null);
    setEditConfirmStep(false);
    setEditError(null);
  };

  const handleEditValidateSubmit = (e: FormEvent) => {
    e.preventDefault();
    setEditError(null);

    if (!editStart) {
      setEditError('Укажите дату / начало периода.');
      return;
    }
    if (editEnd && editEnd < editStart) {
      setEditError('Дата окончания периода не может быть раньше даты начала.');
      return;
    }

    if (editingIncome) {
      const kgCheck = validatePositiveInput(editMilkKg, 'Количество проданного молока, кг', 10_000_000);
      if (kgCheck.error) {
        setEditError(kgCheck.error);
        return;
      }
      const priceCheck = validatePositiveInput(editPricePerKg, 'Цена за кг, ₸', 1_000_000);
      if (priceCheck.error) {
        setEditError(priceCheck.error);
        return;
      }
    } else if (editingExpense) {
      const amountCheck = validatePositiveInput(editAmount, 'Сумма расхода, ₸', 1_000_000_000);
      if (amountCheck.error) {
        setEditError(amountCheck.error);
        return;
      }
    }

    setEditConfirmStep(true);
  };

  const handleConfirmEditSave = async () => {
    setEditSaving(true);
    setEditError(null);
    setActionSuccess(null);

    try {
      if (editingIncome) {
        const kg = validatePositiveInput(editMilkKg, 'Количество проданного молока, кг', 10_000_000).value!;
        const price = validatePositiveInput(editPricePerKg, 'Цена за кг, ₸', 1_000_000).value!;
        const res = await updateFinanceIncome(
          editingIncome.id,
          {
            periodStart: editStart,
            periodEnd: editEnd || null,
            milkKg: kg,
            pricePerKg: price,
            comment: editComment.trim(),
            correctionReason: editReason.trim(),
          },
          getHeaders()
        );
        setActionSuccess(
          `Запись о доходе №${editingIncome.id} исправлена (${formatTenge(res.totalAmount)}). Изменение зафиксировано в журнале.`
        );
      } else if (editingExpense) {
        const amount = validatePositiveInput(editAmount, 'Сумма расхода, ₸', 1_000_000_000).value!;
        await updateFinanceExpense(
          editingExpense.id,
          {
            periodStart: editStart,
            periodEnd: editEnd || null,
            category: editCategory,
            amount,
            comment: editComment.trim(),
            correctionReason: editReason.trim(),
          },
          getHeaders()
        );
        setActionSuccess(
          `Запись о расходе №${editingExpense.id} исправлена (${formatTenge(amount)}). Изменение зафиксировано в журнале.`
        );
      }
      setEditingIncome(null);
      setEditingExpense(null);
      setEditConfirmStep(false);
      void loadFinance();
      onMutated?.();
    } catch (err) {
      setEditConfirmStep(false);
      setEditError(err instanceof Error ? err.message : 'Не удалось сохранить исправление');
    } finally {
      setEditSaving(false);
    }
  };

  const previewMilkTotal = (() => {
    const kg = validatePositiveInput(incMilkKg, 'Количество', 10_000_000).value;
    const price = validatePositiveInput(incPricePerKg, 'Цена', 1_000_000).value;
    if (!kg || !price) return null;
    return Math.round(kg * price * 100) / 100;
  })();

  const editPreviewIncomeTotal = (() => {
    const kg = validatePositiveInput(editMilkKg, 'Количество', 10_000_000).value;
    const price = validatePositiveInput(editPricePerKg, 'Цена', 1_000_000).value;
    if (!kg || !price) return null;
    return Math.round(kg * price * 100) / 100;
  })();

  if (!isManager) {
    return (
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Доходы и расходы (только для руководителя)</h2>
            <p className="card-desc">
              {hasAccounts && !authenticated ? (
                <>Вход в личную учётную запись не выполнен.</>
              ) : (
                <>
                  Текущая {authenticated ? 'учётная запись' : 'демонстрационная роль'}:{' '}
                  <strong>{roleMeta.label}</strong> ({userName}).
                </>
              )}
            </p>
          </div>
          <span className="demo-badge">
            {authenticated ? 'Личная авторизация' : hasAccounts ? 'Требуется вход' : 'Демо-режим ролей'}
          </span>
        </div>

        <div className="demo-banner" style={{ marginBottom: 14 }}>
          <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Доступ к разделу ограничен:</strong> просмотр и ведение доходов и расходов
            доступны только для роли <strong>«Руководитель»</strong> (сервер отклоняет запросы
            без подтверждённой роли с кодом <span className="mono">{hasAccounts && !authenticated ? '401' : '403'}</span>).{' '}
            {hasAccounts && !authenticated
              ? 'Перейдите в раздел «Посещения» и войдите под учётной записью руководителя.'
              : !hasAccounts
                ? 'Переключатель роли в боковой панели работает в демонстрационном режиме (пока не созданы личные учётные записи).'
                : 'У вашей учётной записи другая роль.'}
          </div>
        </div>

        <div className="toolbar">
          {hasAccounts && !authenticated && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                window.location.hash = '#/visits';
              }}
            >
              Перейти ко входу («Посещения»)
            </button>
          )}
          <button
            type="button"
            className="btn btn-outline btn-locked"
            disabled
            title="Доступно только для роли «Руководитель»"
          >
            <Lock size={14} />
            Добавить продажу молока (Руководитель)
          </button>
          <button
            type="button"
            className="btn btn-outline btn-locked"
            disabled
            title="Доступно только для роли «Руководитель»"
          >
            <Lock size={14} />
            Добавить расход (Руководитель)
          </button>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Доходы и расходы фермы (тенге, ₸)</h2>
            <p className="card-desc">
              Руководитель: <strong>{userName}</strong>. Все суммы и цены вводятся вручную; данные
              контрольных доек не считаются продажей молока.
            </p>
          </div>
          <div className="toolbar">
            {authenticated ? (
              <span className="status-pill ok">Личный вход: {userName}</span>
            ) : (
              <span className="demo-badge">Демо-роль: Руководитель (без пароля)</span>
            )}
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void loadFinance()}>
              <RefreshCw size={14} />
              Обновить
            </button>
          </div>
        </div>

        <div className="info-banner" style={{ marginBottom: 14 }}>
          <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Предварительный расчёт по введённым пользователем цифрам:</strong> раздел не
            является полным бухгалтерским или налоговым отчётом. Контрольные дойки из паспортов
            животных не используются как фактический доход.{' '}
            {!authenticated &&
              'Переключатель ролей носит демонстрационный характер и не заменяет полноценную авторизацию.'}
          </div>
        </div>

        <div className="filter-panel" style={{ marginBottom: 14 }}>
          <div className="toolbar">
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <span>Период с:</span>
              <input
                type="date"
                className="input"
                style={{ padding: '6px 10px' }}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="Начало периода"
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <span>по:</span>
              <input
                type="date"
                className="input"
                style={{ padding: '6px 10px' }}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="Конец периода"
              />
            </label>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                const m = getCurrentMonthRange();
                setFromDate(m.from);
                setToDate(m.to);
              }}
            >
              Текущий месяц
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                const r = getLast30DaysRange();
                setFromDate(r.from);
                setToDate(r.to);
              }}
            >
              Последние 30 дней
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
            >
              Весь период
            </button>
          </div>
        </div>

        {filterError && (
          <div className="info-banner banner-error" style={{ marginBottom: 12 }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>{filterError}</div>
          </div>
        )}

        <div className="toolbar">
          <button
            type="button"
            className={openCreateKind === 'income' ? 'btn' : 'btn btn-outline'}
            onClick={() => {
              setActionError(null);
              setActionSuccess(null);
              setOpenCreateKind(openCreateKind === 'income' ? null : 'income');
            }}
          >
            <PlusCircle size={15} />
            Добавить продажу молока
          </button>
          <button
            type="button"
            className={openCreateKind === 'expense' ? 'btn' : 'btn btn-outline'}
            onClick={() => {
              setActionError(null);
              setActionSuccess(null);
              setOpenCreateKind(openCreateKind === 'expense' ? null : 'expense');
            }}
          >
            <PlusCircle size={15} />
            Добавить расход
          </button>
        </div>

        {actionSuccess && (
          <div className="info-banner banner-success" style={{ marginTop: 12 }}>
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <div>{actionSuccess}</div>
          </div>
        )}

        {actionError && (
          <div className="info-banner banner-error" style={{ marginTop: 12 }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>{actionError}</div>
          </div>
        )}

        {openCreateKind === 'income' && (
          <form onSubmit={(e) => void handleCreateIncomeSubmit(e)} noValidate className="subcard" style={{ marginTop: 14 }}>
            <h3 className="card-title" style={{ marginBottom: 10 }}>
              Внесение дохода от продажи молока
            </h3>
            <div className="form-grid">
              <label className="form-field">
                <span>Дата продажи / начало периода *</span>
                <input
                  type="date"
                  className="input"
                  value={incStart}
                  onChange={(e) => setIncStart(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Конец периода (необязательно, если за 1 день)</span>
                <input
                  type="date"
                  className="input"
                  value={incEnd}
                  onChange={(e) => setIncEnd(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Продано молока, кг *</span>
                <input
                  type="number"
                  step="0.1"
                  className="input"
                  value={incMilkKg}
                  onChange={(e) => setIncMilkKg(e.target.value)}
                  placeholder="Например: 1250"
                />
              </label>
              <label className="form-field">
                <span>Цена за 1 кг, ₸ *</span>
                <input
                  type="number"
                  step="0.01"
                  className="input"
                  value={incPricePerKg}
                  onChange={(e) => setIncPricePerKg(e.target.value)}
                  placeholder="Например: 210"
                />
              </label>
              <label className="form-field" style={{ gridColumn: '1 / -1' }}>
                <span>Комментарий</span>
                <input
                  className="input"
                  value={incComment}
                  onChange={(e) => setIncComment(e.target.value)}
                  placeholder="Покупатель, накладная или пояснение (необязательно)"
                />
              </label>
            </div>

            {previewMilkTotal !== null && (
              <div className="info-banner banner-success" style={{ marginTop: 12 }}>
                <Info size={16} style={{ flexShrink: 0 }} />
                <div>
                  Предварительная сумма дохода: <strong>{formatTenge(previewMilkTotal)}</strong>
                </div>
              </div>
            )}

            <div className="toolbar" style={{ marginTop: 14 }}>
              <button type="submit" className="btn" disabled={saving}>
                {saving ? 'Сохранение...' : 'Сохранить доход'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={saving}
                onClick={() => {
                  setOpenCreateKind(null);
                  setActionError(null);
                }}
              >
                Отмена
              </button>
            </div>
          </form>
        )}

        {openCreateKind === 'expense' && (
          <form onSubmit={(e) => void handleCreateExpenseSubmit(e)} noValidate className="subcard" style={{ marginTop: 14 }}>
            <h3 className="card-title" style={{ marginBottom: 10 }}>
              Внесение расхода
            </h3>
            <div className="form-grid">
              <label className="form-field">
                <span>Дата расхода / начало периода *</span>
                <input
                  type="date"
                  className="input"
                  value={expStart}
                  onChange={(e) => setExpStart(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Конец периода (необязательно, если за 1 день)</span>
                <input
                  type="date"
                  className="input"
                  value={expEnd}
                  onChange={(e) => setExpEnd(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Категория расхода *</span>
                <select
                  className="select"
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategoryId)}
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Сумма, ₸ *</span>
                <input
                  type="number"
                  step="0.01"
                  className="input"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="Например: 85000"
                />
              </label>
              <label className="form-field" style={{ gridColumn: '1 / -1' }}>
                <span>Комментарий</span>
                <input
                  className="input"
                  value={expComment}
                  onChange={(e) => setExpComment(e.target.value)}
                  placeholder="Назначение расхода, поставщик или документ (необязательно)"
                />
              </label>
            </div>

            <div className="toolbar" style={{ marginTop: 14 }}>
              <button type="submit" className="btn" disabled={saving}>
                {saving ? 'Сохранение...' : 'Сохранить расход'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={saving}
                onClick={() => {
                  setOpenCreateKind(null);
                  setActionError(null);
                }}
              >
                Отмена
              </button>
            </div>
          </form>
        )}
      </section>

      {loading && !data && (
        <section className="card">
          <div className="state-box">
            <Loader2 size={24} className="spin" />
            <p style={{ margin: '10px 0 0' }}>Загрузка сводки доходов и расходов...</p>
          </div>
        </section>
      )}

      {loadError && (
        <section className="card">
          <div className="info-banner banner-error">
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>{loadError}</div>
          </div>
        </section>
      )}

      {data && (
        <>
          <section className="grid-4">
            <div className="kpi-card accent-green">
              <div className="kpi-label">Доходы (продажа молока)</div>
              <div className="kpi-value">{formatTenge(data.summary.totalIncome)}</div>
              <div className="kpi-note">
                Продано: {data.summary.totalMilkKg.toLocaleString('ru-RU')} кг • записей:{' '}
                {data.summary.incomesCount}
              </div>
            </div>

            <div className="kpi-card accent-gold">
              <div className="kpi-label">Расходы за период</div>
              <div className="kpi-value">{formatTenge(data.summary.totalExpenses)}</div>
              <div className="kpi-note">Записей расхода: {data.summary.expensesCount}</div>
            </div>

            <div
              className={`kpi-card ${data.summary.balance >= 0 ? 'accent-green' : 'accent-gold'}`}
            >
              <div className="kpi-label">Доходы минус расходы</div>
              <div className="kpi-value">
                {data.summary.balance > 0 ? '+' : ''}
                {formatTenge(data.summary.balance)}
              </div>
              <div className="kpi-note">Предварительная разница по введённым цифрам</div>
            </div>

            <div className="kpi-card accent-navy">
              <div className="kpi-label">Средняя цена реализации</div>
              <div className="kpi-value">
                {data.summary.avgPricePerKg !== null
                  ? `${formatTenge(data.summary.avgPricePerKg)}/кг`
                  : '—'}
              </div>
              <div className="kpi-note">
                {fromDate || toDate
                  ? `Период: ${fromDate || '...'} — ${toDate || '...'}`
                  : 'За всё время учёта'}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Расходы по категориям</h3>
                <p className="card-desc">
                  Сводка по введённым расходам за выбранный период.
                </p>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Категория</th>
                    <th>Записей</th>
                    <th>Сумма, ₸</th>
                    <th>Доля в расходах</th>
                  </tr>
                </thead>
                <tbody>
                  {data.summary.expensesByCategory.map((cat) => (
                    <tr key={cat.category}>
                      <td>
                        <strong>{cat.label}</strong>
                      </td>
                      <td className="mono">{cat.count}</td>
                      <td className="mono">{formatTenge(cat.totalAmount)}</td>
                      <td style={{ minWidth: 160 }}>
                        <div className="mono">{cat.sharePct}%</div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${cat.sharePct}%` }} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">
                  Записи доходов от продажи молока ({data.incomes.length})
                </h3>
                <p className="card-desc">
                  При ошибке нажмите «Исправить» — перед сохранением откроется сверка «Было → Стало».
                </p>
              </div>
            </div>

            {data.incomes.length === 0 ? (
              <div className="state-box">
                За выбранный период записей о продаже молока пока нет. Нажмите «Добавить продажу
                молока», чтобы внести фактические данные вручную.
              </div>
            ) : (
              <>
                <div className="mobile-scroll-hint">
                  Листайте таблицу вправо для просмотра всех столбцов →
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Дата / период</th>
                        <th>Молоко, кг</th>
                        <th>Цена за кг, ₸</th>
                        <th>Сумма, ₸</th>
                        <th>Комментарий</th>
                        <th>Кто внёс</th>
                        <th>Действие</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.incomes.map((inc) => (
                        <tr key={inc.id}>
                          <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                            {formatPeriodDisplay(inc.periodStart, inc.periodEnd)}
                          </td>
                          <td className="mono">{inc.milkKg.toLocaleString('ru-RU')}</td>
                          <td className="mono">{formatTenge(inc.pricePerKg)}</td>
                          <td className="mono">
                            <strong>{formatTenge(inc.totalAmount)}</strong>
                          </td>
                          <td>{inc.comment ?? <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                          <td style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                            {inc.createdByUser}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openEditIncomeModal(inc)}
                            >
                              <Edit3 size={13} />
                              Исправить
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Записи расходов ({data.expenses.length})</h3>
                <p className="card-desc">
                  При ошибке в сумме, дате или категории нажмите «Исправить» и подтвердите правку.
                </p>
              </div>
            </div>

            {data.expenses.length === 0 ? (
              <div className="state-box">
                За выбранный период расходов пока нет. Нажмите «Добавить расход», чтобы внести
                затраты по категориям вручную.
              </div>
            ) : (
              <>
                <div className="mobile-scroll-hint">
                  Листайте таблицу вправо для просмотра всех столбцов →
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Дата / период</th>
                        <th>Категория</th>
                        <th>Сумма, ₸</th>
                        <th>Комментарий</th>
                        <th>Кто внёс</th>
                        <th>Действие</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.expenses.map((exp) => (
                        <tr key={exp.id}>
                          <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                            {formatPeriodDisplay(exp.periodStart, exp.periodEnd)}
                          </td>
                          <td>
                            <span className="tag blue">{exp.categoryLabel}</span>
                          </td>
                          <td className="mono">
                            <strong>{formatTenge(exp.amount)}</strong>
                          </td>
                          <td>{exp.comment ?? <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                          <td style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                            {exp.createdByUser}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openEditExpenseModal(exp)}
                            >
                              <Edit3 size={13} />
                              Исправить
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}

      {(editingIncome || editingExpense) && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={closeEditModal}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <div>
                <h3 className="card-title">
                  {editingIncome
                    ? `Исправление записи дохода №${editingIncome.id}`
                    : `Исправление записи расхода №${editingExpense!.id}`}
                </h3>
                <p className="card-desc">
                  После проверки данных потребуется подтвердить изменение. Правка запишется в журнал
                  изменений.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={editSaving}
                onClick={closeEditModal}
                aria-label="Закрыть окно исправления"
              >
                <X size={16} />
              </button>
            </div>

            {editError && (
              <div className="info-banner banner-error" style={{ marginBottom: 14 }}>
                <AlertCircle size={18} style={{ flexShrink: 0 }} />
                <div>{editError}</div>
              </div>
            )}

            {!editConfirmStep ? (
              <form onSubmit={handleEditValidateSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Дата / начало периода *</span>
                    <input
                      type="date"
                      className="input"
                      value={editStart}
                      onChange={(e) => setEditStart(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Конец периода (необязательно)</span>
                    <input
                      type="date"
                      className="input"
                      value={editEnd}
                      onChange={(e) => setEditEnd(e.target.value)}
                    />
                  </label>

                  {editingIncome && (
                    <>
                      <label className="form-field">
                        <span>Продано молока, кг *</span>
                        <input
                          type="number"
                          step="0.1"
                          className="input"
                          value={editMilkKg}
                          onChange={(e) => setEditMilkKg(e.target.value)}
                        />
                      </label>
                      <label className="form-field">
                        <span>Цена за 1 кг, ₸ *</span>
                        <input
                          type="number"
                          step="0.01"
                          className="input"
                          value={editPricePerKg}
                          onChange={(e) => setEditPricePerKg(e.target.value)}
                        />
                      </label>
                    </>
                  )}

                  {editingExpense && (
                    <>
                      <label className="form-field">
                        <span>Категория *</span>
                        <select
                          className="select"
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value as ExpenseCategoryId)}
                        >
                          {CATEGORY_OPTIONS.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="form-field">
                        <span>Сумма, ₸ *</span>
                        <input
                          type="number"
                          step="0.01"
                          className="input"
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                        />
                      </label>
                    </>
                  )}

                  <label className="form-field" style={{ gridColumn: '1 / -1' }}>
                    <span>Комментарий</span>
                    <input
                      className="input"
                      value={editComment}
                      onChange={(e) => setEditComment(e.target.value)}
                    />
                  </label>
                  <label className="form-field" style={{ gridColumn: '1 / -1' }}>
                    <span>Причина исправления (запишется в журнал)</span>
                    <input
                      className="input"
                      value={editReason}
                      onChange={(e) => setEditReason(e.target.value)}
                      placeholder="Например: уточнена цена по накладной"
                    />
                  </label>
                </div>

                <div className="toolbar" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
                  <button type="button" className="btn btn-outline" onClick={closeEditModal}>
                    Отмена
                  </button>
                  <button type="submit" className="btn">
                    Проверить и подтвердить
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <div className="demo-banner" style={{ marginBottom: 14 }}>
                  <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Подтверждение исправления:</strong> проверьте старые и новые значения
                    перед сохранением.
                  </div>
                </div>

                {editingIncome && (
                  <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
                    <div>
                      <strong>Было:</strong>{' '}
                      <span className="mono">
                        {formatPeriodDisplay(editingIncome.periodStart, editingIncome.periodEnd)}
                      </span>{' '}
                      • {editingIncome.milkKg} кг × {formatTenge(editingIncome.pricePerKg)} ={' '}
                      <strong>{formatTenge(editingIncome.totalAmount)}</strong>
                    </div>
                    <div>
                      <strong>Станет:</strong>{' '}
                      <span className="mono">{formatPeriodDisplay(editStart, editEnd || editStart)}</span>{' '}
                      • {editMilkKg} кг × {editPricePerKg} ₸ ={' '}
                      <strong>{formatTenge(editPreviewIncomeTotal)}</strong>
                    </div>
                    {editReason.trim() && (
                      <div>
                        <strong>Причина:</strong> {editReason.trim()}
                      </div>
                    )}
                  </div>
                )}

                {editingExpense && (
                  <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
                    <div>
                      <strong>Было:</strong>{' '}
                      <span className="mono">
                        {formatPeriodDisplay(editingExpense.periodStart, editingExpense.periodEnd)}
                      </span>{' '}
                      • {editingExpense.categoryLabel} •{' '}
                      <strong>{formatTenge(editingExpense.amount)}</strong>
                    </div>
                    <div>
                      <strong>Станет:</strong>{' '}
                      <span className="mono">{formatPeriodDisplay(editStart, editEnd || editStart)}</span>{' '}
                      • {CATEGORY_OPTIONS.find((c) => c.id === editCategory)?.label ?? editCategory} •{' '}
                      <strong>{formatTenge(Number(editAmount.replace(',', '.')))}</strong>
                    </div>
                    {editReason.trim() && (
                      <div>
                        <strong>Причина:</strong> {editReason.trim()}
                      </div>
                    )}
                  </div>
                )}

                <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={editSaving}
                    onClick={() => setEditConfirmStep(false)}
                  >
                    Вернуться к правке
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={editSaving}
                    onClick={() => void handleConfirmEditSave()}
                  >
                    {editSaving ? 'Сохранение...' : 'Подтвердить исправление'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
