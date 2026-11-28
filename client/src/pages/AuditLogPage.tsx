import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ExternalLink, Loader2, RefreshCw, Search } from 'lucide-react';
import { fetchAuditLogs, type AuditLogItem, type AuditLogsResponse } from '../api/events.ts';

interface AuditLogPageProps {
  onOpenPassport: (animalId: number) => void;
}

const ENTITY_LABELS: Record<string, string> = {
  origin: 'Происхождение',
  insemination: 'Осеменение',
  movement: 'Перемещение',
  vet_treatment: 'Лечение',
  vet_event: 'Ветмероприятие',
  calving: 'Отёл',
  milk_test: 'Контрольная дойка',
  import_runs: 'Импорт Excel',
};

export function AuditLogPage({ onOpenPassport }: AuditLogPageProps) {
  const [data, setData] = useState<AuditLogsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [roleFilter, setRoleFilter] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAuditLogs({
        role: roleFilter,
        entityType: entityFilter,
        search: search.trim(),
        page,
        pageSize: 25,
      });
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить журнал изменений');
    } finally {
      setLoading(false);
    }
  }, [roleFilter, entityFilter, search, page]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">Журнал изменений</h2>
          <p className="card-desc">
            Фиксирует все внесённые события и уточнения: дату/время, демонстрационную роль, имя
            сотрудника, животное, тип и суть изменения.
          </p>
        </div>
        <button type="button" className="btn btn-outline" onClick={() => void load()}>
          <RefreshCw size={14} />
          Обновить
        </button>
      </div>

      <div className="toolbar" style={{ marginBottom: 14 }}>
        <select
          className="select"
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Фильтр по роли"
        >
          <option value="all">Все роли</option>
          {data?.facets.roles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <select
          className="select"
          value={entityFilter}
          onChange={(e) => {
            setEntityFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Фильтр по типу события"
        >
          <option value="all">Все типы событий</option>
          {data?.facets.entityTypes.map((et) => (
            <option key={et} value={et}>
              {ENTITY_LABELS[et] ?? et}
            </option>
          ))}
        </select>

        <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
          <Search
            size={15}
            color="#64748b"
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
          />
          <input
            type="search"
            className="input"
            style={{ width: '100%', paddingLeft: 32 }}
            placeholder="Поиск по сотруднику, инв. №, ИНЖ или описанию..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      {error && (
        <div
          className="info-banner"
          style={{ marginBottom: 14, background: '#fee2e2', borderColor: '#fecaca', color: '#991b1b' }}
        >
          <AlertCircle size={18} style={{ flexShrink: 0 }} />
          <div>{error}</div>
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Дата и время</th>
              <th>Роль и сотрудник</th>
              <th>Животное</th>
              <th>Тип события</th>
              <th>Действие и описание</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                  <Loader2 size={16} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
                  Загрузка журнала...
                </td>
              </tr>
            )}
            {!loading &&
              data?.items.map((item: AuditLogItem) => (
                <tr key={item.id}>
                  <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                    {item.createdAt.replace('T', ' ').slice(0, 19)}
                  </td>
                  <td>
                    <span className="tag blue">{item.userRole}</span>
                    <div style={{ fontSize: 13, fontWeight: 600, marginTop: 3 }}>
                      {item.userName}
                    </div>
                  </td>
                  <td>
                    {item.animalId ? (
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: '4px 9px', fontSize: 12 }}
                        onClick={() => onOpenPassport(item.animalId!)}
                      >
                        <ExternalLink size={12} />
                        № {item.animalInv ?? '—'}
                        {item.animalNickname ? ` (${item.animalNickname})` : ''}
                      </button>
                    ) : (
                      <span style={{ color: '#64748b', fontSize: 12 }}>Общее действие</span>
                    )}
                  </td>
                  <td>
                    <span className="tag">{ENTITY_LABELS[item.entityType] ?? item.entityType}</span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{item.summary}</div>
                    {item.payload && (
                      <details style={{ marginTop: 4, fontSize: 12, color: '#475569' }}>
                        <summary style={{ cursor: 'pointer' }}>Подробности записи</summary>
                        <pre style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap', fontSize: 11 }}>
                          {JSON.stringify(item.payload, null, 2)}
                        </pre>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            {!loading && data && data.items.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                  Записей в журнале изменений пока нет.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data && data.total > 0 && (
        <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: 14 }}>
          <div style={{ fontSize: 13, color: '#475569' }}>
            Страница {data.page} из {data.totalPages} • записей: {data.total}
          </div>
          <div className="toolbar">
            <button
              type="button"
              className="btn btn-outline"
              disabled={data.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Назад
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={data.page >= data.totalPages}
              onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            >
              Вперёд
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
