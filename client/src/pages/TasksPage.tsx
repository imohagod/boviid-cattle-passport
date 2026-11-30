import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
  Loader2,
  Lock,
  PlusCircle,
  RefreshCw,
  Search,
} from 'lucide-react';
import { fetchAnimals, type AnimalListItem } from '../api/animals.ts';
import {
  createManualTask,
  fetchTasks,
  updateManualTaskStatus,
  type MilkWithdrawalItem,
  type TasksResponse,
} from '../api/tasks.ts';
import { DEMO_ROLE_DEFINITIONS, useDemoRole } from '../context/RoleContext.tsx';

interface TasksPageProps {
  onOpenPassport: (animalId: number) => void;
  onMutated: () => void;
}

const WITHDRAWAL_BADGE: Record<string, { label: string; cls: string }> = {
  active: { label: 'Действует на дату', cls: 'red' },
  upcoming: { label: 'Предстоит', cls: 'amber' },
  needs_clarification: { label: 'Требует уточнения', cls: 'amber' },
  finished: { label: 'Завершён', cls: '' },
};

const ROLE_FOCUS_HINTS: Record<string, string> = {
  veterinarian:
    'Фокус для Ветеринара: проверка назначений со сроком ожидания по молоку, уточнение курсов лечения и несвязанных записей Ветжурнала.',
  operator:
    'Фокус для Оператора: предупреждающий список животных со сроком ожидания по молоку (для визуальной сверки перед доением; автоматическая блокировка доильного зала не подключена).',
  zootechnician:
    'Фокус для Зоотехника: осеменения без записи о результате УЗИ и животные с неполной историей.',
  manager:
    'Фокус для Руководителя: общая сводка по всем службам (режим контроля и просмотра, без ручного создания задач).',
};

export function TasksPage({ onOpenPassport, onMutated }: TasksPageProps) {
  const { role, roleMeta, getHeaders } = useDemoRole();

  const [asOfDate, setAsOfDate] = useState<string>('');
  const [includeFinished, setIncludeFinished] = useState(false);
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<TasksResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Manual task creation form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskReason, setTaskReason] = useState('');
  const [taskAssignedRole, setTaskAssignedRole] = useState('Зоотехник');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [animalSearch, setAnimalSearch] = useState('');
  const [animalOptions, setAnimalOptions] = useState<AnimalListItem[]>([]);
  const [selectedAnimalId, setSelectedAnimalId] = useState<string>('');
  const [savingTask, setSavingTask] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTasks({
        asOf: asOfDate || undefined,
        includeFinished,
        type: typeFilter,
        status: statusFilter,
        assignee: assigneeFilter,
        search: search.trim(),
        page,
        pageSize: 20,
      });
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки задач');
    } finally {
      setLoading(false);
    }
  }, [asOfDate, includeFinished, typeFilter, statusFilter, assigneeFilter, search, page]);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep role focus convenient when switching demo role
  useEffect(() => {
    if (role === 'manager') {
      setShowCreateForm(false);
    }
  }, [role]);

  useEffect(() => {
    if (!showCreateForm) return;
    const timer = setTimeout(() => {
      void fetchAnimals({ search: animalSearch.trim() || undefined, page: 1, pageSize: 15 })
        .then((res) => setAnimalOptions(res.items))
        .catch(() => setAnimalOptions([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [showCreateForm, animalSearch]);

  const handleCreateTask = async (e: FormEvent) => {
    e.preventDefault();
    setSavingTask(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await createManualTask(
        {
          title: taskTitle,
          reason: taskReason,
          assignedRole: taskAssignedRole,
          dueDate: taskDueDate || undefined,
          animalId: selectedAnimalId ? Number(selectedAnimalId) : null,
        },
        getHeaders()
      );
      setTaskTitle('');
      setTaskReason('');
      setTaskDueDate('');
      setSelectedAnimalId('');
      setShowCreateForm(false);
      setActionMessage('Задача создана и зафиксирована в журнале изменений.');
      onMutated();
      void load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось создать задачу');
    } finally {
      setSavingTask(false);
    }
  };

  const handleStatusChange = async (
    manualTaskId: number,
    nextStatus: 'open' | 'in_progress' | 'done'
  ) => {
    setActionError(null);
    setActionMessage(null);
    try {
      await updateManualTaskStatus(manualTaskId, nextStatus, getHeaders());
      setActionMessage('Статус задачи обновлён и записан в журнал изменений.');
      onMutated();
      void load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось изменить статус');
    }
  };

  const applyRolePreset = () => {
    if (role === 'veterinarian') {
      setTypeFilter('milk_withdrawal');
      setAssigneeFilter('all');
    } else if (role === 'operator') {
      setTypeFilter('milk_withdrawal');
      setAssigneeFilter('all');
    } else if (role === 'zootechnician') {
      setTypeFilter('ultrasound');
      setAssigneeFilter('Зоотехник');
    } else {
      setTypeFilter('all');
      setAssigneeFilter('all');
    }
    setStatusFilter('all');
    setPage(1);
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const canCreate = role !== 'manager';
  const withdrawalsList = data?.milkWithdrawals.slice(0, includeFinished ? 100 : 80) ?? [];

  return (
    <>
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Задачи и напоминания (демо-роль: {roleMeta.label})
            </h2>
            <p className="card-desc">{ROLE_FOCUS_HINTS[role]}</p>
          </div>
          <div className="toolbar">
            <span className="demo-badge">Демо-режим ролей (без авторизации)</span>
            <button type="button" className="btn btn-outline" onClick={applyRolePreset}>
              Фильтр моей роли
            </button>
            <button type="button" className="btn btn-outline" onClick={() => void load()}>
              <RefreshCw size={14} />
              Обновить
            </button>
          </div>
        </div>

        <div className="filter-panel" style={{ marginTop: 6 }}>
          <div className="toolbar">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <span>Опорная дата для расчёта срока ожидания:</span>
              <input
                type="date"
                className="input"
                style={{ padding: '6px 10px' }}
                value={asOfDate || data?.summary.asOfDate || ''}
                onChange={(e) => {
                  setAsOfDate(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setAsOfDate('');
                setPage(1);
              }}
            >
              Срез базы ({data?.summary.dataReferenceDate ?? '2026-10-31'})
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setAsOfDate(todayIso);
                setPage(1);
              }}
            >
              Сегодня ({todayIso})
            </button>
          </div>
        </div>
      </section>

      {data && (
        <section className="grid-4">
          <button
            type="button"
            className="kpi-card kpi-clickable accent-gold"
            onClick={() => {
              setTypeFilter('milk_withdrawal');
              setStatusFilter('all');
              setPage(1);
            }}
          >
            <div className="kpi-label">Ожидание по молоку</div>
            <div className="kpi-value">
              {data.summary.withdrawals.activeCount + data.summary.withdrawals.upcomingCount}
            </div>
            <div className="kpi-note">
              На {data.summary.asOfDate}: действуют {data.summary.withdrawals.activeCount}, уточнить:{' '}
              {data.summary.withdrawals.unresolvedCount} (всего с полем &gt;0:{' '}
              {data.summary.withdrawals.totalWithWithdrawal})
            </div>
          </button>

          <button
            type="button"
            className="kpi-card kpi-clickable accent-navy"
            onClick={() => {
              setTypeFilter('ultrasound');
              setStatusFilter('all');
              setPage(1);
            }}
          >
            <div className="kpi-label">Осеменения без УЗИ</div>
            <div className="kpi-value">{data.summary.tasksByType.ultrasound}</div>
            <div className="kpi-note">Нет записи о дате или результате УЗИ (в стаде)</div>
          </button>

          <button
            type="button"
            className="kpi-card kpi-clickable accent-gold"
            onClick={() => {
              setTypeFilter('incomplete_history');
              setStatusFilter('all');
              setPage(1);
            }}
          >
            <div className="kpi-label">Неполная история</div>
            <div className="kpi-value">{data.summary.tasksByType.incomplete_history}</div>
            <div className="kpi-note">Животные в стаде с применимыми пропусками</div>
          </button>

          <button
            type="button"
            className="kpi-card kpi-clickable accent-green"
            onClick={() => {
              setTypeFilter('manual');
              setStatusFilter('all');
              setPage(1);
            }}
          >
            <div className="kpi-label">Задачи вручную</div>
            <div className="kpi-value">{data.summary.tasksByType.manual}</div>
            <div className="kpi-note">Созданы сотрудниками в системе</div>
          </button>
        </section>
      )}

      {/* Дополнительная функция: список животных со сроком ожидания по молоку */}
      <section className={role === 'operator' || role === 'veterinarian' ? 'card card-highlight-warning' : 'card'}>
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Предупреждающий список: срок ожидания по молоку после лечения
            </h2>
            <p className="card-desc">
              Сформирован только по полю «Ожидание по молоку, дн.» из Ветжурнала или ручного ввода
              ветврача. Импорт и ручной ввод разделены.
            </p>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={includeFinished}
              onChange={(e) => setIncludeFinished(e.target.checked)}
            />
            Показать завершённые исторические записи (все {data?.summary.withdrawals.totalWithWithdrawal ?? 0})
          </label>
        </div>

        <div className="demo-banner" style={{ marginBottom: 14 }}>
          <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Правило ориентировочного расчёта:</strong> {data?.formulaText}.{' '}
            <span>{data?.disclaimer}</span>
          </div>
        </div>

        <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
        <div className="table-wrap table-sticky-first">
          <table>
            <thead>
              <tr>
                <th>Животное</th>
                <th>Дата лечения</th>
                <th>Препарат</th>
                <th>Курс / ожидание</th>
                <th>Ориентировочное окончание</th>
                <th>Источник записи</th>
                <th>Статус на {data?.summary.asOfDate ?? '—'}</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 20, color: '#64748b' }}>
                    <Loader2 size={16} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
                    Загрузка...
                  </td>
                </tr>
              )}
              {!loading &&
                withdrawalsList.map((w: MilkWithdrawalItem) => {
                  const st = WITHDRAWAL_BADGE[w.withdrawalStatus] ?? {
                    label: w.withdrawalStatus,
                    cls: '',
                  };
                  return (
                    <tr key={w.treatmentId}>
                      <td>
                        {w.animalId ? (
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => onOpenPassport(w.animalId!)}
                          >
                            № {w.animalInv ?? '—'}
                            {w.animalNickname ? ` (${w.animalNickname})` : ''}
                          </button>
                        ) : (
                          <div>
                            <span className="tag red">Не определено</span>
                            <div style={{ fontSize: 12, color: 'var(--danger-text)', marginTop: 3 }}>
                              {w.unresolvedReason}
                            </div>
                          </div>
                        )}
                        {w.animalGroup && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{w.animalGroup}</div>
                        )}
                      </td>
                      <td className="mono">{w.eventDate ?? w.eventDateRaw ?? '—'}</td>
                      <td>
                        <div>{w.drug ?? '—'}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{w.diagnosisRaw ?? '—'}</div>
                      </td>
                      <td className="mono">
                        курс: {w.courseDays ?? '—'} дн.
                        <br />
                        ожид.: <strong>{w.milkWithdrawalDays ?? '—'} дн.</strong>
                      </td>
                      <td>
                        {w.estimatedEndDate ? (
                          <div>
                            <strong className="mono">{w.estimatedEndDate}</strong>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>ориентировочно</div>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--gold-text)' }}>
                            Не рассчитано: {w.cannotCalculateReason}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`tag ${w.sourceKind === 'manual' ? 'green' : 'blue'}`}>
                          {w.sourceLabel}
                        </span>
                      </td>
                      <td>
                        <span className={`tag ${st.cls}`}>{st.label}</span>
                      </td>
                    </tr>
                  );
                })}
              {!loading && withdrawalsList.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 20, color: '#64748b' }}>
                    На выбранную дату действующих или требующих уточнения сроков ожидания нет.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {data && data.milkWithdrawals.length > withdrawalsList.length && (
          <p style={{ fontSize: 12, color: '#64748b', margin: '10px 0 0' }}>
            Показаны первые {withdrawalsList.length} из {data.milkWithdrawals.length} записей.
          </p>
        )}
      </section>

      {/* Единый список задач + ручное создание */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Общий список задач и напоминаний</h2>
            <p className="card-desc">
              Срок ожидания по молоку, осеменения без УЗИ, неполная история и ручные задачи.
            </p>
          </div>
          {canCreate ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setActionError(null);
                setActionMessage(null);
                setShowCreateForm((v) => !v);
              }}
            >
              <PlusCircle size={15} />
              Создать задачу вручную
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-outline btn-locked"
              disabled
              title="Роль «Руководитель» работает в режиме просмотра"
            >
              <Lock size={14} />
              Создание недоступно для роли «Руководитель»
            </button>
          )}
        </div>

        {actionMessage && (
          <div className="info-banner banner-success" style={{ marginBottom: 12 }}>
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <div>{actionMessage}</div>
          </div>
        )}

        {actionError && (
          <div className="info-banner banner-error" style={{ marginBottom: 12 }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>{actionError}</div>
          </div>
        )}

        {showCreateForm && canCreate && (
          <form onSubmit={(e) => void handleCreateTask(e)} className="subcard" style={{ marginBottom: 16 }}>
            <h3 className="card-title" style={{ marginBottom: 10 }}>
              Новая задача вручную
            </h3>
            <div className="form-grid">
              <label className="form-field">
                <span>Заголовок задачи *</span>
                <input
                  className="input"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Например: Проверить ушную бирку / провести повторное УЗИ"
                />
              </label>
              <label className="form-field">
                <span>Ответственная роль *</span>
                <select
                  className="select"
                  value={taskAssignedRole}
                  onChange={(e) => setTaskAssignedRole(e.target.value)}
                >
                  {DEMO_ROLE_DEFINITIONS.map((r) => (
                    <option key={r.id} value={r.label}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Срок (ГГГГ-ММ-ДД)</span>
                <input
                  type="date"
                  className="input"
                  value={taskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Поиск животного для привязки (инв. № / ИНЖ)</span>
                <input
                  className="input"
                  value={animalSearch}
                  onChange={(e) => setAnimalSearch(e.target.value)}
                  placeholder="Введите инв. № или ИНЖ..."
                />
              </label>
              <label className="form-field" style={{ gridColumn: '1 / -1' }}>
                <span>Выбранное животное (необязательно)</span>
                <select
                  className="select"
                  value={selectedAnimalId}
                  onChange={(e) => setSelectedAnimalId(e.target.value)}
                >
                  <option value="">Без привязки к конкретному животному</option>
                  {animalOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      Инв. № {a.invNumberRaw ?? '—'} • {a.inzhRaw ?? 'без ИНЖ'} •{' '}
                      {a.nickname ?? 'без клички'} ({a.statusCanonical ?? '—'})
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field" style={{ gridColumn: '1 / -1' }}>
                <span>Причина / что нужно сделать *</span>
                <input
                  className="input"
                  required
                  value={taskReason}
                  onChange={(e) => setTaskReason(e.target.value)}
                  placeholder="Опишите задачу и основание..."
                />
              </label>
            </div>
            <div className="toolbar" style={{ marginTop: 12 }}>
              <button type="submit" className="btn" disabled={savingTask}>
                {savingTask ? 'Сохранение...' : 'Сохранить задачу'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowCreateForm(false)}
              >
                Отмена
              </button>
            </div>
          </form>
        )}

        <div className="filter-panel" style={{ marginBottom: 14 }}>
          <div className="toolbar">
            <select
              className="select"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Фильтр по типу задачи"
            >
              <option value="all">Все типы ({data?.summary.totalTasks ?? 0})</option>
              <option value="milk_withdrawal">
                Срок ожидания по молоку ({data?.summary.tasksByType.milk_withdrawal ?? 0})
              </option>
              <option value="ultrasound">
                Осеменения без УЗИ ({data?.summary.tasksByType.ultrasound ?? 0})
              </option>
              <option value="incomplete_history">
                Неполная история ({data?.summary.tasksByType.incomplete_history ?? 0})
              </option>
              <option value="manual">
                Созданные вручную ({data?.summary.tasksByType.manual ?? 0})
              </option>
            </select>

            <select
              className="select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Фильтр по статусу"
            >
              <option value="all">Все статусы</option>
              <option value="active">Действует / ожидает</option>
              <option value="upcoming">Предстоит</option>
              <option value="needs_clarification">Требует уточнения</option>
              <option value="open">Открыта (ручная)</option>
              <option value="in_progress">В работе (ручная)</option>
              <option value="done">Выполнена (ручная)</option>
            </select>

            <select
              className="select"
              value={assigneeFilter}
              onChange={(e) => {
                setAssigneeFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Фильтр по ответственному"
            >
              <option value="all">Любой ответственный</option>
              {DEMO_ROLE_DEFINITIONS.map((r) => (
                <option key={r.id} value={r.label}>
                  {r.label}
                </option>
              ))}
            </select>

            <div style={{ position: 'relative', flex: 1, minWidth: 210 }}>
              <Search
                size={15}
                color="var(--text-muted)"
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                type="search"
                className="input"
                style={{ width: '100%', paddingLeft: 32 }}
                placeholder="Поиск по животному, причине или препарату..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="info-banner banner-error" style={{ marginBottom: 14 }}>
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <div>{error}</div>
          </div>
        )}

        <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
        <div className="table-wrap table-sticky-first">
          <table>
            <thead>
              <tr>
                <th>Животное</th>
                <th>Тип и источник</th>
                <th>Причина и правило формирования</th>
                <th>Срок / ориентир</th>
                <th>Ответственный</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {data?.tasksPage.items.map((t) => (
                <tr key={t.id}>
                  <td>
                    {t.animalId ? (
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: '4px 8px', fontSize: 12 }}
                        onClick={() => onOpenPassport(t.animalId!)}
                      >
                        <ExternalLink size={12} />
                        № {t.animalInv ?? '—'}
                        {t.animalNickname ? ` (${t.animalNickname})` : ''}
                      </button>
                    ) : (
                      <span className="tag amber">{t.animalRaw ?? 'Общая задача'}</span>
                    )}
                    {t.animalGroup && (
                      <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>
                        {t.animalGroup}
                      </div>
                    )}
                  </td>
                  <td>
                    <div>
                      <span className="tag blue">{t.typeLabel}</span>
                    </div>
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>{t.sourceLabel}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{t.title}</div>
                    <div style={{ fontSize: 13, color: '#334155', marginTop: 2 }}>{t.reason}</div>
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                      <em>Правило:</em> {t.ruleExplanation}
                    </div>
                  </td>
                  <td className="mono">{t.dueDate ?? '—'}</td>
                  <td>
                    <div>
                      <strong>{t.assignedRole}</strong>
                    </div>
                    {t.assignedUser && (
                      <div style={{ fontSize: 12, color: '#475569' }}>{t.assignedUser}</div>
                    )}
                  </td>
                  <td>
                    <span
                      className={`tag ${
                        t.status === 'active' || t.status === 'open'
                          ? 'red'
                          : t.status === 'done'
                            ? 'green'
                            : 'amber'
                      }`}
                    >
                      {t.statusLabel}
                    </span>
                    {t.isManual && t.manualTaskId && canCreate && (
                      <div style={{ marginTop: 6 }}>
                        <select
                          className="select"
                          style={{ padding: '4px 6px', fontSize: 12 }}
                          value={t.status}
                          onChange={(e) =>
                            void handleStatusChange(
                              t.manualTaskId!,
                              e.target.value as 'open' | 'in_progress' | 'done'
                            )
                          }
                          aria-label="Сменить статус ручной задачи"
                        >
                          <option value="open">Открыта</option>
                          <option value="in_progress">В работе</option>
                          <option value="done">Выполнена</option>
                        </select>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && data && data.tasksPage.items.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                    По выбранным фильтрам задач не найдено.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {data && data.tasksPage.total > 0 && (
          <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: 14 }}>
            <div style={{ fontSize: 13, color: '#475569' }}>
              Страница {data.tasksPage.page} из {data.tasksPage.totalPages} • задач:{' '}
              {data.tasksPage.total.toLocaleString('ru-RU')}
            </div>
            <div className="toolbar">
              <button
                type="button"
                className="btn btn-outline"
                disabled={data.tasksPage.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Назад
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={data.tasksPage.page >= data.tasksPage.totalPages}
                onClick={() => setPage((p) => Math.min(data.tasksPage.totalPages, p + 1))}
              >
                Вперёд
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
