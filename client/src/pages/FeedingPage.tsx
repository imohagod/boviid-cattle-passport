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
  createFeedingRecord,
  fetchFeeding,
  updateFeedingRecord,
  type FeedingRecordItem,
  type FeedingResponse,
} from '../api/feeding.ts';
import { useDemoRole } from '../context/RoleContext.tsx';

interface FeedingPageProps {
  onMutated?: () => void;
}

function validatePositiveKgInput(raw: string): { value?: number; error?: string } {
  const trimmed = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!trimmed) {
    return { error: 'Укажите количество корма в килограммах.' };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { error: 'Количество корма должно быть корректным числом.' };
  }
  if (num <= 0) {
    return { error: 'Количество корма должно быть больше 0 кг.' };
  }
  if (num > 10_000_000) {
    return { error: 'Количество корма не должно превышать 10 000 000 кг.' };
  }
  return { value: Math.round(num * 100) / 100 };
}

function formatPeriodDisplay(start: string, end: string): string {
  return start === end ? start : `${start} .. ${end}`;
}

function getMonthRangeFromIso(isoDate: string): { from: string; to: string } {
  const [yStr, mStr] = isoDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month)) {
    return { from: isoDate, to: isoDate };
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${yStr}-${mStr}-01`,
    to: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

function shiftMonthsRange(endIso: string, monthsBack: number): { from: string; to: string } {
  const [yStr, mStr, dStr] = endIso.split('-');
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
  dt.setUTCMonth(dt.getUTCMonth() - monthsBack);
  const from = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-01`;
  return { from, to: endIso };
}

export function FeedingPage({ onMutated }: FeedingPageProps) {
  const { role, roleMeta, userName, getHeaders, hasAccounts, authenticated } = useDemoRole();
  const canManageFeeding =
    (role === 'zootechnician' || role === 'manager') && (!hasAccounts || authenticated);

  const [filterGroup, setFilterGroup] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [filterAnimalId, setFilterAnimalId] = useState<number | ''>('');

  const [data, setData] = useState<FeedingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [formGroup, setFormGroup] = useState('');
  const [formFeedType, setFormFeedType] = useState('');
  const [formQuantityKg, setFormQuantityKg] = useState('');
  const [formPeriodStart, setFormPeriodStart] = useState('');
  const [formPeriodEnd, setFormPeriodEnd] = useState('');
  const [formComment, setFormComment] = useState('');
  const [saving, setSaving] = useState(false);

  const [editingRecord, setEditingRecord] = useState<FeedingRecordItem | null>(null);
  const [editGroup, setEditGroup] = useState('');
  const [editFeedType, setEditFeedType] = useState('');
  const [editQuantityKg, setEditQuantityKg] = useState('');
  const [editPeriodStart, setEditPeriodStart] = useState('');
  const [editPeriodEnd, setEditPeriodEnd] = useState('');
  const [editComment, setEditComment] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const loadFeeding = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchFeeding(
        {
          group: filterGroup || undefined,
          from: filterFrom || undefined,
          to: filterTo || undefined,
          animalId: filterAnimalId || undefined,
        },
        getHeaders()
      );
      setData(res);
      setFormGroup((prev) => {
        if (prev && res.groups.some((g) => g.groupName === prev)) return prev;
        if (filterGroup && res.groups.some((g) => g.groupName === filterGroup)) return filterGroup;
        const firstMilkingGroup = res.groups.find((g) => g.milkTestsCount > 0);
        return firstMilkingGroup?.groupName ?? res.groups[0]?.groupName ?? '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить данные о кормлении');
    } finally {
      setLoading(false);
    }
  }, [filterGroup, filterFrom, filterTo, filterAnimalId, getHeaders]);

  useEffect(() => {
    void loadFeeding();
  }, [loadFeeding]);

  useEffect(() => {
    if (!canManageFeeding) {
      setShowCreateForm(false);
      setEditingRecord(null);
    }
  }, [canManageFeeding]);

  const handleGroupFilterChange = (nextGroup: string) => {
    setFilterGroup(nextGroup);
    setFilterAnimalId('');
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    if (!formGroup) {
      setActionError('Выберите группу животных.');
      return;
    }
    if (formFeedType.trim().length < 2) {
      setActionError('Укажите вид корма (минимум 2 символа).');
      return;
    }
    const kgCheck = validatePositiveKgInput(formQuantityKg);
    if (kgCheck.error || !kgCheck.value) {
      setActionError(kgCheck.error ?? 'Некорректное количество корма.');
      return;
    }
    if (!formPeriodStart) {
      setActionError('Укажите дату или начало периода кормления.');
      return;
    }
    if (formPeriodEnd && formPeriodEnd < formPeriodStart) {
      setActionError('Дата окончания периода не может быть раньше даты начала.');
      return;
    }

    setSaving(true);
    try {
      await createFeedingRecord(
        {
          groupName: formGroup,
          feedType: formFeedType.trim(),
          quantityKg: kgCheck.value,
          periodStart: formPeriodStart,
          periodEnd: formPeriodEnd || null,
          comment: formComment.trim(),
        },
        getHeaders()
      );
      setFormFeedType('');
      setFormQuantityKg('');
      setFormPeriodEnd('');
      setFormComment('');
      setShowCreateForm(false);
      setActionSuccess(
        `Запись о кормлении для группы «${formGroup}» сохранена (зафиксировано в журнале изменений).`
      );
      void loadFeeding();
      onMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось сохранить запись');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (rec: FeedingRecordItem) => {
    setEditingRecord(rec);
    setEditGroup(rec.groupName);
    setEditFeedType(rec.feedType);
    setEditQuantityKg(String(rec.quantityKg));
    setEditPeriodStart(rec.periodStart);
    setEditPeriodEnd(rec.periodEnd);
    setEditComment(rec.comment ?? '');
    setEditError(null);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    setEditError(null);
    setActionSuccess(null);

    if (!editGroup) {
      setEditError('Выберите группу животных.');
      return;
    }
    if (editFeedType.trim().length < 2) {
      setEditError('Укажите вид корма (минимум 2 символа).');
      return;
    }
    const kgCheck = validatePositiveKgInput(editQuantityKg);
    if (kgCheck.error || !kgCheck.value) {
      setEditError(kgCheck.error ?? 'Некорректное количество корма.');
      return;
    }
    if (!editPeriodStart) {
      setEditError('Укажите дату начала периода.');
      return;
    }
    if (editPeriodEnd && editPeriodEnd < editPeriodStart) {
      setEditError('Дата окончания периода не может быть раньше даты начала.');
      return;
    }

    setEditSaving(true);
    try {
      await updateFeedingRecord(
        editingRecord.id,
        {
          groupName: editGroup,
          feedType: editFeedType.trim(),
          quantityKg: kgCheck.value,
          periodStart: editPeriodStart,
          periodEnd: editPeriodEnd || null,
          comment: editComment.trim(),
        },
        getHeaders()
      );
      setEditingRecord(null);
      setActionSuccess(`Запись кормления #${editingRecord.id} обновлена (отражено в журнале изменений).`);
      void loadFeeding();
      onMutated?.();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Не удалось обновить запись');
    } finally {
      setEditSaving(false);
    }
  };

  const latestMilkDate = data?.availableMilkRange.maxDate ?? null;

  return (
    <>
      <div className="demo-banner" style={{ marginBottom: 14 }}>
        <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>Первая безопасная версия на честных данных:</strong> в исходной книге Excel{' '}
          <strong>нет сведений о видах, количестве и стоимости кормов</strong>, поэтому данные о
          кормлении не вычисляются автоматически и не придумываются — их вручную вносит специалист.
          Рядом отображаются только <strong>фактические контрольные дойки</strong> (разовые
          контрольные измерения, а не валовой удой и не объём проданного молока). Сервис не выбирает
          «лучший рацион», не прогнозирует экономию и не даёт ветеринарных или зоотехнических
          рекомендаций.
        </div>
      </div>

      {actionError && (
        <div className="info-banner banner-error" role="alert" style={{ marginBottom: 14 }}>
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>{actionError}</div>
        </div>
      )}

      {actionSuccess && (
        <div className="info-banner banner-success" role="status" style={{ marginBottom: 14 }}>
          <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>{actionSuccess}</div>
        </div>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Сравнение кормления и контрольных доек</h2>
            <p className="card-desc">
              {data?.availableMilkRange.maxDate
                ? `В базе загружено ${data.availableMilkRange.totalTests.toLocaleString('ru-RU')} контрольных доек (с ${data.availableMilkRange.minDate} по ${data.availableMilkRange.maxDate}).`
                : 'Сопоставление ручных записей о кормах с фактическими контрольными дойками по группе и периоду.'}
            </p>
          </div>
          <div className="toolbar">
            {canManageFeeding ? (
              <button
                type="button"
                className="btn"
                onClick={() => setShowCreateForm((prev) => !prev)}
              >
                <PlusCircle size={15} />
                {showCreateForm ? 'Скрыть форму ввода' : 'Добавить кормление'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-outline btn-locked"
                disabled
                title="Доступно для ролей «Зоотехник» и «Руководитель»"
              >
                <Lock size={14} />
                Добавить кормление
              </button>
            )}
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => void loadFeeding()}
              disabled={loading}
            >
              <RefreshCw size={14} />
              Обновить
            </button>
          </div>
        </div>

        {!canManageFeeding && (
          <div className="info-banner" style={{ marginBottom: 14 }}>
            <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              {hasAccounts && !authenticated ? (
                <>
                  <strong>Для добавления и редактирования записей о кормлении требуется вход:</strong>{' '}
                  перейдите во вкладку «Посещения» и войдите под ролью «Зоотехник» или «Руководитель».
                </>
              ) : (
                <>
                  <strong>Просмотр без редактирования:</strong> текущая роль «{roleMeta.label}» (
                  {userName}) может просматривать сравнение, а вносить и изменять записи о кормлении
                  могут только роли <strong>«Зоотехник»</strong> и <strong>«Руководитель»</strong>{' '}
                  (сервер отклоняет остальные роли с кодом <span className="mono">403</span>).
                </>
              )}
            </div>
          </div>
        )}

        {showCreateForm && canManageFeeding && data && (
          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              padding: 16,
              marginBottom: 16,
              background: 'var(--surface-muted)',
            }}
          >
            <h3 className="card-title" style={{ marginBottom: 4 }}>
              Новая запись о кормлении группы
            </h3>
            <p className="card-desc" style={{ marginBottom: 12 }}>
              Укажите группу, вид корма, массу в килограммах и дату (или период). Для удобства
              сопоставления с имеющимися в базе дойками можно выбрать период последних контрольных
              доек (например, октябрь 2026).
            </p>

            <form onSubmit={handleCreateSubmit} className="form-grid" style={{ gap: 12 }}>
              <label className="form-field" htmlFor="feed-group">
                <span>Группа животных *</span>
                <select
                  id="feed-group"
                  className="select"
                  value={formGroup}
                  onChange={(e) => setFormGroup(e.target.value)}
                  required
                >
                  {data.groups.map((g) => (
                    <option key={g.groupName} value={g.groupName}>
                      {g.groupName} (в стаде: {g.inHerdCount}, доек: {g.milkTestsCount})
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field" htmlFor="feed-type">
                <span>Вид корма *</span>
                <input
                  id="feed-type"
                  className="input"
                  list="suggested-feed-types"
                  value={formFeedType}
                  onChange={(e) => setFormFeedType(e.target.value)}
                  placeholder="Например: Силос кукурузный"
                  required
                />
                <datalist id="suggested-feed-types">
                  {data.suggestedFeedTypes.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </label>

              <label className="form-field" htmlFor="feed-kg">
                <span>Количество корма, кг *</span>
                <input
                  id="feed-kg"
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="input"
                  value={formQuantityKg}
                  onChange={(e) => setFormQuantityKg(e.target.value)}
                  placeholder="Например: 3500"
                  required
                />
              </label>

              <label className="form-field" htmlFor="feed-start">
                <span>Дата / начало периода *</span>
                <input
                  id="feed-start"
                  type="date"
                  className="input"
                  value={formPeriodStart}
                  onChange={(e) => setFormPeriodStart(e.target.value)}
                  required
                />
              </label>

              <label className="form-field" htmlFor="feed-end">
                <span>Конец периода (если за несколько дней)</span>
                <input
                  id="feed-end"
                  type="date"
                  className="input"
                  value={formPeriodEnd}
                  onChange={(e) => setFormPeriodEnd(e.target.value)}
                />
              </label>

              <label className="form-field" htmlFor="feed-comment">
                <span>Комментарий (необязательно)</span>
                <input
                  id="feed-comment"
                  className="input"
                  value={formComment}
                  onChange={(e) => setFormComment(e.target.value)}
                  placeholder="Рацион, партия или пояснение"
                />
              </label>

              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="submit" className="btn" disabled={saving}>
                  {saving ? <Loader2 size={15} className="spin" /> : <PlusCircle size={15} />}
                  Сохранить запись о кормлении
                </button>
                {latestMilkDate && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      const monthRange = getMonthRangeFromIso(latestMilkDate);
                      setFormPeriodStart(monthRange.from);
                      setFormPeriodEnd(monthRange.to);
                    }}
                  >
                    Подставить месяц последних доек ({latestMilkDate.slice(0, 7)})
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        <div className="filter-panel" style={{ marginBottom: 14 }}>
          <div className="toolbar">
            <select
              className="select"
              aria-label="Фильтр по группе животных"
              value={filterGroup}
              onChange={(e) => handleGroupFilterChange(e.target.value)}
            >
              <option value="">Все группы</option>
              {data?.groups.map((g) => (
                <option key={g.groupName} value={g.groupName}>
                  {g.groupName} (в стаде: {g.inHerdCount})
                </option>
              ))}
            </select>

            {filterGroup && (
              <select
                className="select"
                aria-label="Выбор животного в группе"
                value={filterAnimalId}
                onChange={(e) =>
                  setFilterAnimalId(e.target.value ? Number(e.target.value) : '')
                }
              >
                <option value="">Вся группа (выбрать животное)</option>
                {data?.groupAnimals.map((a) => (
                  <option key={a.id} value={a.id}>
                    Инв. № {a.invNumber || 'б/н'}
                    {a.nickname ? ` • ${a.nickname}` : ''}
                    {a.inzh ? ` (${a.inzh})` : ''}
                  </option>
                ))}
              </select>
            )}

            <input
              type="date"
              className="input"
              aria-label="Период с"
              value={filterFrom}
              onChange={(e) => setFilterFrom(e.target.value)}
            />
            <input
              type="date"
              className="input"
              aria-label="Период по"
              value={filterTo}
              onChange={(e) => setFilterTo(e.target.value)}
            />

            {latestMilkDate && (
              <>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    const r = getMonthRangeFromIso(latestMilkDate);
                    setFilterFrom(r.from);
                    setFilterTo(r.to);
                  }}
                >
                  Месяц последних доек ({latestMilkDate.slice(0, 7)})
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    const r = shiftMonthsRange(latestMilkDate, 2);
                    setFilterFrom(r.from);
                    setFilterTo(r.to);
                  }}
                >
                  Последние 3 мес.
                </button>
              </>
            )}

            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setFilterGroup('');
                setFilterFrom('');
                setFilterTo('');
                setFilterAnimalId('');
              }}
            >
              Сбросить
            </button>
          </div>
        </div>

        {error && (
          <div className="info-banner banner-error" style={{ marginBottom: 14 }}>
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>{error}</div>
          </div>
        )}

        {loading && !data ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Loader2 size={18} className="spin" />
            <span>Загрузка данных о кормлении и контрольных дойках...</span>
          </div>
        ) : (
          data && (
            <div className="grid-4">
              <div className="kpi-card">
                <div className="kpi-label">Записей кормления</div>
                <div className="kpi-value">{data.summary.feedingRecordsCount}</div>
                <div className="kpi-sub">Внесённых вручную по выбранным фильтрам</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Внесено корма</div>
                <div className="kpi-value">
                  {data.summary.totalFeedKg.toLocaleString('ru-RU')} кг
                </div>
                <div className="kpi-sub">Сумма указанной массы по отфильтрованным записям</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Контрольных доек</div>
                <div className="kpi-value">
                  {data.summary.periodControlTestsCount.toLocaleString('ru-RU')}
                </div>
                <div className="kpi-sub">
                  По животным с указанной группой ({data.summary.periodCowsTestedCount} коров; разовые замеры)
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Средний контрольный удой</div>
                <div className="kpi-value">
                  {data.summary.periodAvgControlMilkKg !== null
                    ? `${data.summary.periodAvgControlMilkKg} кг`
                    : '—'}
                </div>
                <div className="kpi-sub">
                  {data.summary.periodAvgFatPct !== null || data.summary.periodAvgProteinPct !== null
                    ? `Жир: ${data.summary.periodAvgFatPct ?? '—'}% • Белок: ${data.summary.periodAvgProteinPct ?? '—'}%`
                    : 'Среднее за одно контрольное измерение'}
                </div>
              </div>
            </div>
          )
        )}
      </section>

      {data && (
        <>
          {data.selectedAnimalComparison && (
            <section className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">
                    Выбранное животное: Инв. №{' '}
                    {data.selectedAnimalComparison.animal.invNumber || 'б/н'}
                    {data.selectedAnimalComparison.animal.nickname
                      ? ` • ${data.selectedAnimalComparison.animal.nickname}`
                      : ''}
                  </h3>
                  <p className="card-desc">
                    ИНЖ: <span className="mono">{data.selectedAnimalComparison.animal.inzh || '—'}</span>{' '}
                    • Группа: <strong>{data.selectedAnimalComparison.animal.groupName || 'не указана'}</strong>{' '}
                    • Контрольных доек в периоде: <strong>{data.selectedAnimalComparison.milkTestsCount}</strong>
                    {data.selectedAnimalComparison.avgMilkKg !== null &&
                      ` (средний контрольный удой: ${data.selectedAnimalComparison.avgMilkKg} кг)`}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setFilterAnimalId('')}
                >
                  Убрать выбор животного
                </button>
              </div>

              <div className="info-banner" style={{ marginBottom: 14 }}>
                <Info size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>{data.selectedAnimalComparison.note}</div>
              </div>

              <div className="grid-2" style={{ gap: 14 }}>
                <div>
                  <h4 style={{ margin: '0 0 8px', color: 'var(--navy)' }}>
                    Кормление группы «{data.selectedAnimalComparison.animal.groupName || '—'}»
                  </h4>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Период</th>
                          <th>Вид корма</th>
                          <th>Масса</th>
                          <th>В среднем / день</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.selectedAnimalComparison.groupFeedingRecords.length === 0 ? (
                          <tr>
                            <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                              Для группы этой коровы за период пока нет записей о кормлении.
                            </td>
                          </tr>
                        ) : (
                          data.selectedAnimalComparison.groupFeedingRecords.map((fr) => (
                            <tr key={fr.id}>
                              <td>{formatPeriodDisplay(fr.periodStart, fr.periodEnd)}</td>
                              <td>{fr.feedType}</td>
                              <td>{fr.quantityKg.toLocaleString('ru-RU')} кг</td>
                              <td>{fr.avgKgPerDay.toLocaleString('ru-RU')} кг/дн.</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h4 style={{ margin: '0 0 8px', color: 'var(--navy)' }}>
                    Контрольные дойки животного
                  </h4>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Дата контроля</th>
                          <th>Удой, кг</th>
                          <th>Жир / Белок</th>
                          <th>DIM / Лакт.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.selectedAnimalComparison.milkTests.length === 0 ? (
                          <tr>
                            <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                              В выбранном периоде нет контрольных доек у этого животного.
                            </td>
                          </tr>
                        ) : (
                          data.selectedAnimalComparison.milkTests.map((mt) => (
                            <tr key={mt.id}>
                              <td>{mt.testDate || '—'}</td>
                              <td>
                                <strong>{mt.milkKg ?? '—'} кг</strong>
                              </td>
                              <td>
                                {mt.fatPct ?? '—'}% / {mt.proteinPct ?? '—'}%
                              </td>
                              <td>
                                {mt.dim ?? '—'} дн. / лакт. {mt.lactationNumber ?? '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </section>
          )}

          <section className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Сравнение по группам: внесённое кормление и контрольные дойки</h3>
                <p className="card-desc">
                  Показывает сопоставимые данные по каждой группе за выбранный период фильтров.
                </p>
              </div>
              <span className="badge">Групп: {data.groupComparison.length}</span>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Группа</th>
                    <th>В стаде</th>
                    <th>Записей корма</th>
                    <th>Внесено корма (виды)</th>
                    <th>Контрольных доек</th>
                    <th>Коров в контроле</th>
                    <th>Ср. контрольный удой</th>
                    <th>Ср. жир / белок</th>
                    <th>Последний контроль</th>
                  </tr>
                </thead>
                <tbody>
                  {data.groupComparison.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                        Нет данных за выбранный период.
                      </td>
                    </tr>
                  ) : (
                    data.groupComparison.map((row) => (
                      <tr key={row.groupName}>
                        <td>
                          <strong>{row.groupName}</strong>
                        </td>
                        <td>{row.inHerdCount}</td>
                        <td>
                          {row.feedingRecordsCount > 0 ? (
                            <span className="tag green">{row.feedingRecordsCount}</span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>0</span>
                          )}
                        </td>
                        <td>
                          {row.feedingRecordsCount > 0 ? (
                            <div>
                              <strong>{row.totalFeedKg.toLocaleString('ru-RU')} кг</strong>
                              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                {row.feedTypes.join(', ')}
                              </div>
                            </div>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>Не вводилось</span>
                          )}
                        </td>
                        <td>{row.controlTestsCount.toLocaleString('ru-RU')}</td>
                        <td>{row.cowsTestedCount}</td>
                        <td>
                          {row.avgControlMilkKg !== null ? (
                            <strong>{row.avgControlMilkKg} кг</strong>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          {row.avgFatPct !== null || row.avgProteinPct !== null
                            ? `${row.avgFatPct ?? '—'}% / ${row.avgProteinPct ?? '—'}%`
                            : '—'}
                        </td>
                        <td>{row.latestTestDate || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Журнал внесённых записей о кормлении</h3>
                <p className="card-desc">
                  Для каждой записи показаны фактические контрольные дойки этой группы за те же даты
                  (начало — конец периода).
                </p>
              </div>
              <span className="badge">Записей: {data.records.length}</span>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Период (дней)</th>
                    <th>Группа (голов)</th>
                    <th>Вид корма</th>
                    <th>Масса / в день</th>
                    <th>Контрольные дойки в том же периоде</th>
                    <th>Кто внёс / комментарий</th>
                    <th>Действие</th>
                  </tr>
                </thead>
                <tbody>
                  {data.records.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                        Пока нет внесённых записей о кормлении. Нажмите «Добавить кормление», чтобы
                        внести вид корма, количество и период.
                      </td>
                    </tr>
                  ) : (
                    data.records.map((rec) => (
                      <tr key={rec.id}>
                        <td>
                          <strong>{formatPeriodDisplay(rec.periodStart, rec.periodEnd)}</strong>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            Дней: {rec.daysCount}
                          </div>
                        </td>
                        <td>
                          <strong>{rec.groupName}</strong>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            В стаде: {rec.groupInHerdCount}
                          </div>
                        </td>
                        <td>{rec.feedType}</td>
                        <td>
                          <strong>{rec.quantityKg.toLocaleString('ru-RU')} кг</strong>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {rec.avgKgPerDay.toLocaleString('ru-RU')} кг/день
                          </div>
                        </td>
                        <td>
                          {rec.controlMilking.testsCount > 0 ? (
                            <div>
                              <strong>Ср. {rec.controlMilking.avgMilkKg} кг</strong>{' '}
                              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                (от {rec.controlMilking.minMilkKg} до {rec.controlMilking.maxMilkKg} кг)
                              </span>
                              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                Измерений: {rec.controlMilking.testsCount} ({rec.controlMilking.cowsTestedCount} коров) • Даты:{' '}
                                {rec.controlMilking.testDates.slice(0, 3).join(', ')}
                                {rec.controlMilking.testDates.length > 3 ? '…' : ''}
                              </div>
                            </div>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>
                              В эти даты контрольных доек нет
                            </span>
                          )}
                        </td>
                        <td>
                          <div>{rec.createdByUser}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {rec.createdByRole}
                            {rec.comment ? ` • ${rec.comment}` : ''}
                          </div>
                        </td>
                        <td>
                          {canManageFeeding ? (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openEditModal(rec)}
                            >
                              <Edit3 size={13} />
                              Изменить
                            </button>
                          ) : (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Только просмотр</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Откуда взяты показатели и как считается сравнение</h3>
                <p className="card-desc">Прозрачное описание источников без скрытых допущений.</p>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14 }}>
              <div>
                <strong>1. Источники данных:</strong> {data.methodology.sourceNote}
              </div>
              <div>
                <strong>2. Как выполняется расчёт:</strong> {data.methodology.calculationNote}
              </div>
              <div>
                <strong>3. Важные ограничения:</strong> {data.methodology.limitationsNote}
              </div>
            </div>
          </section>
        </>
      )}

      {editingRecord && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Редактировать запись кормления">
          <div className="modal-card" style={{ maxWidth: 560 }}>
            <div className="card-header">
              <h3 className="card-title">Изменить запись о кормлении #{editingRecord.id}</h3>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setEditingRecord(null)}
                aria-label="Закрыть окно"
              >
                <X size={14} />
              </button>
            </div>

            {editError && (
              <div className="info-banner banner-error" style={{ marginBottom: 12 }}>
                <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>{editError}</div>
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="form-grid" style={{ gap: 12 }}>
              <label className="form-field" htmlFor="edit-feed-group">
                <span>Группа животных *</span>
                <select
                  id="edit-feed-group"
                  className="select"
                  value={editGroup}
                  onChange={(e) => setEditGroup(e.target.value)}
                  required
                >
                  {data?.groups.map((g) => (
                    <option key={g.groupName} value={g.groupName}>
                      {g.groupName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field" htmlFor="edit-feed-type">
                <span>Вид корма *</span>
                <input
                  id="edit-feed-type"
                  className="input"
                  list="suggested-feed-types"
                  value={editFeedType}
                  onChange={(e) => setEditFeedType(e.target.value)}
                  required
                />
              </label>

              <label className="form-field" htmlFor="edit-feed-kg">
                <span>Количество, кг *</span>
                <input
                  id="edit-feed-kg"
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="input"
                  value={editQuantityKg}
                  onChange={(e) => setEditQuantityKg(e.target.value)}
                  required
                />
              </label>

              <label className="form-field" htmlFor="edit-feed-start">
                <span>Начало периода *</span>
                <input
                  id="edit-feed-start"
                  type="date"
                  className="input"
                  value={editPeriodStart}
                  onChange={(e) => setEditPeriodStart(e.target.value)}
                  required
                />
              </label>

              <label className="form-field" htmlFor="edit-feed-end">
                <span>Конец периода</span>
                <input
                  id="edit-feed-end"
                  type="date"
                  className="input"
                  value={editPeriodEnd}
                  onChange={(e) => setEditPeriodEnd(e.target.value)}
                />
              </label>

              <label className="form-field" htmlFor="edit-feed-comment">
                <span>Комментарий</span>
                <input
                  id="edit-feed-comment"
                  className="input"
                  value={editComment}
                  onChange={(e) => setEditComment(e.target.value)}
                />
              </label>

              <div
                style={{
                  gridColumn: '1 / -1',
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 10,
                  marginTop: 4,
                }}
              >
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setEditingRecord(null)}
                >
                  Отмена
                </button>
                <button type="submit" className="btn" disabled={editSaving}>
                  {editSaving ? <Loader2 size={14} className="spin" /> : null}
                  Сохранить изменения
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
