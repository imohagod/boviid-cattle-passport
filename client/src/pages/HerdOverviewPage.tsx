import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Database,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { AnimalsQuery } from '../api/animals.ts';
import type { HealthResponse } from '../api/health.ts';
import { fetchOverview, type OverviewResponse } from '../api/overview.ts';

interface HerdOverviewPageProps {
  health: HealthResponse | null;
  healthError: string | null;
  onNavigateAnimals: (filter: AnimalsQuery) => void;
  onOpenPassport: (animalId: number) => void;
  onOpenImport: () => void;
}

const SEVERITY_BADGE: Record<string, string> = {
  error: 'red',
  warning: 'amber',
  info: 'blue',
};

export function HerdOverviewPage({
  health,
  healthError,
  onNavigateAnimals,
  onOpenPassport,
  onOpenImport,
}: HerdOverviewPageProps) {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchOverview();
      setOverview(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить сводку стада');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !overview) {
    return (
      <section className="card">
        <div className="state-box">
          <Loader2 size={24} className="spin" />
          <p style={{ margin: '10px 0 0' }}>
            Расчёт показателей стада по данным локальной SQLite...
          </p>
        </div>
      </section>
    );
  }

  if (error || healthError) {
    return (
      <section className="card">
        <div className="info-banner banner-error">
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <div>
            <strong>Ошибка загрузки обзора стада:</strong> {error ?? healthError}
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-outline" onClick={() => void load()}>
            <RefreshCw size={15} />
            Повторить
          </button>
        </div>
      </section>
    );
  }

  if (!overview || !overview.hasData) {
    return (
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">База данных пока не заполнена</h2>
            <p className="card-desc">
              В локальной базе <span className="mono">{health?.dbFile ?? 'data/cattle_passport.db'}</span>{' '}
              пока 0 животных. Загрузите книгу Excel, чтобы увидеть реальную картину стада.
            </p>
          </div>
        </div>
        <button type="button" className="btn" onClick={onOpenImport}>
          <FileSpreadsheet size={16} />
          Перейти в «Импорт данных»
        </button>
      </section>
    );
  }

  const { totals, milkSummary } = overview;

  return (
    <>
      <section className="grid-4">
        <button
          type="button"
          className="kpi-card kpi-clickable accent-green"
          onClick={() => onNavigateAnimals({ status: 'в стаде' })}
        >
          <div className="kpi-label">
            <span>В стаде сейчас</span>
            <ArrowRight size={15} color="var(--green)" />
          </div>
          <div className="kpi-value">{totals.activeAnimals.toLocaleString('ru-RU')}</div>
          <div className="kpi-note">
            Всего в реестре: {totals.totalAnimals.toLocaleString('ru-RU')} (выбыло:{' '}
            {totals.disposedAnimals.toLocaleString('ru-RU')})
          </div>
        </button>

        <button
          type="button"
          className="kpi-card kpi-clickable accent-gold"
          onClick={() => onNavigateAnimals({ status: 'в стаде', issue: 'any_incomplete' })}
        >
          <div className="kpi-label">
            <span>Неполная история (в стаде)</span>
            <ArrowRight size={15} color="var(--gold)" />
          </div>
          <div className="kpi-value">{totals.activeIncomplete.toLocaleString('ru-RU')}</div>
          <div className="kpi-note">
            С учётом применимости к группе/возрасту
          </div>
        </button>

        <button
          type="button"
          className="kpi-card kpi-clickable accent-gold"
          onClick={() => onNavigateAnimals({ status: 'в стаде', issue: 'group_mismatch' })}
        >
          <div className="kpi-label">
            <span>Расхождение группы</span>
            <ArrowRight size={15} color="var(--gold)" />
          </div>
          <div className="kpi-value">{totals.groupMismatches.toLocaleString('ru-RU')}</div>
          <div className="kpi-note">
            Реестр ≠ последнее перемещение (не исправлено молча)
          </div>
        </button>

        <div className="kpi-card accent-navy">
          <div className="kpi-label">
            <span>Последняя контрольная дойка</span>
            <Database size={15} color="var(--green)" />
          </div>
          <div className="kpi-value">
            {milkSummary?.avgMilkKg !== null && milkSummary?.avgMilkKg !== undefined
              ? `${milkSummary.avgMilkKg} кг`
              : '—'}
          </div>
          <div className="kpi-note">
            {milkSummary
              ? `${milkSummary.latestTestDate} • ${milkSummary.cowsTested} коров • сомат. клетки (SCC ≥ 400): ${milkSummary.highSccCount}${
                  (milkSummary.newerSingleTestsCount ?? 0) > 0
                    ? ` • +${milkSummary.newerSingleTestsCount} одиночн./ручн. позже`
                    : ''
                }`
              : 'Нет данных контрольных доек'}
          </div>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Статусы животных (весь реестр)</h2>
              <p className="card-desc">Нажмите на статус, чтобы открыть список этих животных.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Статус</th>
                  <th>Голов</th>
                  <th>Доля</th>
                </tr>
              </thead>
              <tbody>
                {overview.byStatus.map((row) => (
                  <tr
                    key={row.status}
                    className="row-clickable"
                    onClick={() => onNavigateAnimals({ status: row.status })}
                  >
                    <td>
                      <span className={`tag ${row.status === 'в стаде' ? 'green' : ''}`}>
                        {row.status}
                      </span>
                    </td>
                    <td className="mono">{row.count.toLocaleString('ru-RU')}</td>
                    <td className="mono">{row.sharePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Половозрастной состав (в стаде) и ключи</h2>
              <p className="card-desc">
                Расчётная дата выгрузки данных: <span className="mono">{overview.referenceDate}</span>
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            {overview.bySexActive.map((s) => (
              <button
                key={s.sex}
                type="button"
                className="btn btn-outline"
                onClick={() => onNavigateAnimals({ status: 'в стаде', sex: s.sex })}
              >
                {s.sex}: <strong>{s.count.toLocaleString('ru-RU')}</strong>
              </button>
            ))}
          </div>

          <div className="info-banner">
            <div>
              <strong>Контроль идентификаторов в базе:</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                <li>
                  Повторно использованные инв. номера (разные ИНЖ):{' '}
                  <strong>{totals.reusedInvRecords}</strong> записей
                </li>
                <li>
                  Записи с повторяющимся ИНЖ (не объединены):{' '}
                  <strong>{totals.duplicateInzhRecords}</strong> записей
                </li>
                <li>
                  Несопоставленных событий в журналах (включая бычков вне Реестра и 94 записи по
                  кличке): <strong>{totals.unmatchedEventsCount.toLocaleString('ru-RU')}</strong> —
                  подробно в{' '}
                  <button type="button" className="link-btn" onClick={onOpenImport}>
                    отчёте импорта
                  </button>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Численность по группам (статус «в стаде»)</h2>
            <p className="card-desc">
              Синонимы названий приведены к каноническим группам. Нажмите на строку для перехода к
              животным группы.
            </p>
          </div>
        </div>

        <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
        <div className="table-wrap table-sticky-first">
          <table>
            <thead>
              <tr>
                <th>Группа</th>
                <th>Голов</th>
                <th>Доля в стаде</th>
                <th>С неполной историей</th>
                <th>Расхождение с перемещениями</th>
              </tr>
            </thead>
            <tbody>
              {overview.byGroupActive.map((row) => (
                <tr
                  key={row.group}
                  className="row-clickable"
                  onClick={() => onNavigateAnimals({ status: 'в стаде', group: row.group })}
                >
                  <td>
                    <strong>{row.group}</strong>
                  </td>
                  <td className="mono">{row.count.toLocaleString('ru-RU')}</td>
                  <td style={{ minWidth: 160 }}>
                    <div className="mono">{row.sharePct}%</div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${row.sharePct}%` }} />
                    </div>
                  </td>
                  <td>
                    {row.incompleteCount > 0 ? (
                      <span className="tag amber">{row.incompleteCount}</span>
                    ) : (
                      <span className="tag green">0</span>
                    )}
                  </td>
                  <td>
                    {row.mismatchCount > 0 ? (
                      <span className="tag amber">{row.mismatchCount}</span>
                    ) : (
                      '0'
                    )}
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
            <h2 className="card-title">Выявление животных с неполной историей и точными причинами</h2>
            <p className="card-desc">
              Правила учитывают применимость: например, удои не требуются от телят, а родители не
              требуются для импортного скота.
            </p>
          </div>
        </div>

        <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
        <div className="table-wrap table-sticky-first">
          <table>
            <thead>
              <tr>
                <th>Причина</th>
                <th>Условие применимости</th>
                <th>В стаде</th>
                <th>Во всём реестре</th>
                <th>Переход</th>
              </tr>
            </thead>
            <tbody>
              {overview.incompleteReasons.map((r) => (
                <tr key={r.code}>
                  <td>
                    <span className={`tag ${SEVERITY_BADGE[r.severity] ?? ''}`}>{r.label}</span>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                      {r.description}
                    </div>
                  </td>
                  <td style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{r.applicabilityNote}</td>
                  <td className="mono">
                    <strong>{r.activeCount}</strong>
                  </td>
                  <td className="mono">{r.allCount}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() =>
                        onNavigateAnimals({
                          status: r.activeCount > 0 ? 'в стаде' : 'all',
                          issue: r.code,
                        })
                      }
                    >
                      Показать
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {overview.groupMismatchPreview.length > 0 && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Предупреждения: группа в Реестре отличается от последнего перемещения
              </h2>
              <p className="card-desc">
                Показаны первые {overview.groupMismatchPreview.length} из {totals.groupMismatches}{' '}
                расхождений. Оба исходных значения сохранены без молчаливого исправления.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => onNavigateAnimals({ status: 'в стаде', issue: 'group_mismatch' })}
            >
              Все {totals.groupMismatches} расхождений
            </button>
          </div>

          <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
          <div className="table-wrap table-sticky-first">
            <table>
              <thead>
                <tr>
                  <th>Инв. №</th>
                  <th>ИНЖ</th>
                  <th>Кличка</th>
                  <th>Группа в Реестре</th>
                  <th>Последнее перемещение («Куда»)</th>
                  <th>Дата перемещения</th>
                  <th>Паспорт</th>
                </tr>
              </thead>
              <tbody>
                {overview.groupMismatchPreview.map((item) => (
                  <tr key={item.id}>
                    <td className="mono">{item.invNumberRaw ?? '—'}</td>
                    <td className="mono">{item.inzhRaw ?? '—'}</td>
                    <td>{item.nickname ?? '—'}</td>
                    <td>
                      <span className="tag">{item.registryGroupRaw ?? '—'}</span>
                    </td>
                    <td>
                      <span className="tag amber">{item.lastMoveGroupRaw ?? '—'}</span>
                    </td>
                    <td className="mono">{item.lastMoveDate ?? '—'}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: '5px 10px', fontSize: 12 }}
                        onClick={() => onOpenPassport(item.id)}
                      >
                        Открыть
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
