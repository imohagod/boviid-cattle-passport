import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ExternalLink,
  Loader2,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  fetchAnimals,
  type AnimalListItem,
  type AnimalsListResponse,
  type AnimalsQuery,
} from '../api/animals.ts';

interface AnimalsPageProps {
  filters: AnimalsQuery;
  onChangeFilters: (next: AnimalsQuery) => void;
  onOpenPassport: (animalId: number) => void;
}

export function AnimalsPage({
  filters,
  onChangeFilters,
  onOpenPassport,
}: AnimalsPageProps) {
  const [searchInput, setSearchInput] = useState(filters.search ?? '');
  const [data, setData] = useState<AnimalsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSearchInput(filters.search ?? '');
  }, [filters.search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const normalized = searchInput.trim();
      if ((filters.search ?? '') !== normalized) {
        onChangeFilters({ ...filters, search: normalized || undefined, page: 1 });
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput, filters, onChangeFilters]);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAnimals(filters);
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки списка животных');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const resetFilters = () => {
    setSearchInput('');
    onChangeFilters({ page: 1, pageSize: 25 });
  };

  const renderBadges = (animal: AnimalListItem) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
      {animal.isDuplicateInzh && <span className="tag red">Дубль ИНЖ</span>}
      {animal.isReusedInv && <span className="tag blue">Повторный инв. №</span>}
      {animal.warnings.slice(0, 2).map((w) => (
        <span
          key={w.code}
          className={`tag ${w.severity === 'error' ? 'red' : w.severity === 'warning' ? 'amber' : 'blue'}`}
        >
          {w.label}
        </span>
      ))}
      {animal.warnings.length > 2 && (
        <span className="tag">+{animal.warnings.length - 2}</span>
      )}
      {!animal.isDuplicateInzh && !animal.isReusedInv && animal.warnings.length === 0 && (
        <span className="tag green">История полная</span>
      )}
    </div>
  );

  return (
    <>
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Реестр животных (из локальной SQLite-базы)</h2>
            <p className="card-desc">
              {data
                ? `Найдено записей: ${data.total.toLocaleString('ru-RU')}. Повторно использованные инв. номера и дубли ИНЖ показаны отдельными строками.`
                : 'Загрузка реестра...'}
            </p>
          </div>
          <button type="button" className="btn btn-outline" onClick={resetFilters}>
            <RotateCcw size={14} />
            Сбросить фильтры
          </button>
        </div>

        <div className="filter-panel" style={{ marginBottom: 14 }}>
          <div className="toolbar">
            <div style={{ position: 'relative', flex: 1, minWidth: 230 }}>
              <Search
                size={16}
                color="var(--text-muted)"
                style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                type="search"
                className="input"
                style={{ width: '100%', paddingLeft: 34 }}
                placeholder="Поиск по ИНЖ, инв. номеру или кличке..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>

            <select
              className="select"
              value={filters.status ?? 'all'}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  status: e.target.value === 'all' ? undefined : e.target.value,
                  page: 1,
                })
              }
              aria-label="Фильтр по статусу"
            >
              <option value="all">Все статусы</option>
              {data?.facets.statuses.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              className="select"
              value={filters.group ?? 'all'}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  group: e.target.value === 'all' ? undefined : e.target.value,
                  page: 1,
                })
              }
              aria-label="Фильтр по группе"
            >
              <option value="all">Все группы</option>
              {data?.facets.groups.map((grp) => (
                <option key={grp} value={grp}>
                  {grp}
                </option>
              ))}
              <option value="__none__">Без группы (выбывшие)</option>
            </select>

            <select
              className="select"
              value={filters.sex ?? 'all'}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  sex: e.target.value === 'all' ? undefined : e.target.value,
                  page: 1,
                })
              }
              aria-label="Фильтр по полу"
            >
              <option value="all">Любой пол</option>
              {data?.facets.sexes.map((sx) => (
                <option key={sx} value={sx}>
                  {sx}
                </option>
              ))}
            </select>

            <select
              className="select"
              value={filters.issue ?? 'all'}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  issue: e.target.value === 'all' ? undefined : e.target.value,
                  page: 1,
                })
              }
              aria-label="Фильтр по полноте истории"
            >
              <option value="all">Любая полнота</option>
              <option value="any_incomplete">Только с неполной историей</option>
              {data?.facets.issues.map((iss) => (
                <option key={iss.code} value={iss.code}>
                  {iss.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {data?.disambiguation?.ambiguous && (
          <div className="demo-banner" style={{ marginBottom: 14 }}>
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Неоднозначный результат поиска:</strong> {data.disambiguation.message}
            </div>
          </div>
        )}

        {error && (
          <div className="info-banner banner-error" style={{ marginBottom: 14 }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Ошибка:</strong> {error}
            </div>
          </div>
        )}

        <div className="mobile-scroll-hint">
          Нажмите на номер или кличку слева для открытия паспорта; прокрутите вправо для деталей →
        </div>
        <div className="table-wrap table-sticky-first">
          <table>
            <thead>
              <tr>
                <th>Инв. №</th>
                <th>ИНЖ</th>
                <th>Кличка</th>
                <th>Пол / Порода</th>
                <th>Дата рождения</th>
                <th>Группа</th>
                <th>Статус</th>
                <th>Особенности и полнота</th>
                <th>Паспорт</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                    <Loader2 size={18} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
                    Загрузка животных...
                  </td>
                </tr>
              )}

              {!loading &&
                data?.items.map((animal) => (
                  <tr
                    key={animal.id}
                    className="row-clickable"
                    onClick={() => onOpenPassport(animal.id)}
                  >
                    <td className="mono">
                      <button
                        type="button"
                        className="link-btn mono"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenPassport(animal.id);
                        }}
                        title="Открыть цифровой паспорт животного"
                      >
                        <strong>{animal.invNumberRaw ?? `Карточка #${animal.id}`}</strong>
                      </button>
                    </td>
                    <td className="mono">
                      {animal.inzhRaw ? (
                        <>
                          <div>{animal.inzhRaw}</div>
                          {animal.inzhNorm && animal.inzhNorm !== animal.inzhRaw && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              норм: {animal.inzhNorm}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="tag amber">нет ИНЖ</span>
                      )}
                    </td>
                    <td>
                      {animal.nickname ? (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPassport(animal.id);
                          }}
                        >
                          {animal.nickname}
                        </button>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>—</span>
                      )}
                    </td>
                    <td>
                      <div>{animal.sex ?? '—'}</div>
                      <div style={{ fontSize: 12, color: '#475569' }}>
                        {animal.breedCanonical ?? animal.breedRaw ?? '—'}
                      </div>
                    </td>
                    <td className="mono">
                      <div>{animal.birthDate ?? animal.birthDateRaw ?? '—'}</div>
                      {animal.disposalDate && (
                        <div style={{ fontSize: 11, color: '#64748b' }}>
                          выб: {animal.disposalDate}
                        </div>
                      )}
                    </td>
                    <td>
                      {animal.groupCanonical ? (
                        <>
                          <div>{animal.groupCanonical}</div>
                          {animal.groupRaw && animal.groupRaw !== animal.groupCanonical && (
                            <div style={{ fontSize: 11, color: '#64748b' }}>
                              исх: {animal.groupRaw}
                            </div>
                          )}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <span
                        className={`tag ${animal.statusCanonical === 'в стаде' ? 'green' : ''}`}
                      >
                        {animal.statusRaw ?? animal.statusCanonical ?? '—'}
                      </span>
                    </td>
                    <td>{renderBadges(animal)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenPassport(animal.id);
                        }}
                      >
                        <ExternalLink size={13} />
                        Паспорт
                      </button>
                    </td>
                  </tr>
                ))}

              {!loading && data && data.items.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                    {data.facets.statuses.length === 0
                      ? 'В базе данных пока нет животных. Загрузите Excel во вкладке «Импорт данных».'
                      : 'По заданным фильтрам животные не найдены.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {data && data.total > 0 && (
          <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: 14 }}>
            <div style={{ fontSize: 13, color: '#475569' }}>
              Страница {data.page} из {data.totalPages} • всего {data.total.toLocaleString('ru-RU')}{' '}
              записей
            </div>
            <div className="toolbar">
              <button
                type="button"
                className="btn btn-outline"
                disabled={data.page <= 1 || loading}
                onClick={() => onChangeFilters({ ...filters, page: Math.max(1, data.page - 1) })}
              >
                Назад
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={data.page >= data.totalPages || loading}
                onClick={() =>
                  onChangeFilters({ ...filters, page: Math.min(data.totalPages, data.page + 1) })
                }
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
