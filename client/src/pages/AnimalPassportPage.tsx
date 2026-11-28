import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  fetchAnimalPassport,
  type AnimalPassportResponse,
} from '../api/animals.ts';
import { AnimalEventForms } from '../components/AnimalEventForms.tsx';

interface AnimalPassportPageProps {
  animalId: number;
  onBack: () => void;
  onOpenPassport: (animalId: number) => void;
  onMutated?: () => void;
}

type PassportTab =
  | 'timeline'
  | 'origin'
  | 'repro'
  | 'milk'
  | 'vet'
  | 'movements'
  | 'unlinked'
  | 'audit';

export function AnimalPassportPage({
  animalId,
  onBack,
  onOpenPassport,
  onMutated,
}: AnimalPassportPageProps) {
  const [data, setData] = useState<AnimalPassportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PassportTab>('timeline');
  const [timelineFilter, setTimelineFilter] = useState('all');

  const load = useCallback(async (preserveTab = false) => {
    setLoading(true);
    try {
      const res = await fetchAnimalPassport(animalId);
      setData(res);
      setError(null);
      if (!preserveTab) {
        setActiveTab('timeline');
        setTimelineFilter('all');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить паспорт животного');
    } finally {
      setLoading(false);
    }
  }, [animalId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredTimeline = useMemo(() => {
    if (!data) return [];
    if (timelineFilter === 'all') return data.timeline;
    return data.timeline.filter((ev) => ev.category === timelineFilter);
  }, [data, timelineFilter]);

  if (loading && !data) {
    return (
      <section className="card" style={{ textAlign: 'center', padding: 36 }}>
        <Loader2 size={24} className="spin" />
        <p style={{ margin: '10px 0 0', color: '#475569' }}>Загрузка цифрового паспорта...</p>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="card">
        <div className="info-banner" style={{ background: '#fee2e2', borderColor: '#fecaca', color: '#991b1b' }}>
          <AlertCircle size={18} style={{ flexShrink: 0 }} />
          <div>{error ?? 'Животное не найдено'}</div>
        </div>
        <div className="toolbar" style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-outline" onClick={onBack}>
            <ArrowLeft size={15} />
            К списку животных
          </button>
          <button type="button" className="btn btn-outline" onClick={() => void load()}>
            <RefreshCw size={15} />
            Повторить
          </button>
        </div>
      </section>
    );
  }

  const { animal, originLinks } = data;
  const unlinkedCount =
    data.unlinkedCandidates.vetNicknameOnly.length + data.unlinkedCandidates.ambiguousEvents.length;

  return (
    <>
      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="btn btn-outline" onClick={onBack}>
          <ArrowLeft size={16} />
          Назад к списку животных
        </button>
        <div style={{ fontSize: 13, color: '#475569' }}>
          Запись БД #{animal.id} • строка Реестра Excel № {animal.sourceRow ?? '—'}
        </div>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 className="card-title" style={{ fontSize: 22 }}>
                Инв. № {animal.invNumberRaw ?? '—'}
                {animal.nickname ? ` • ${animal.nickname}` : ''}
              </h2>
              <span className={`tag ${animal.statusCanonical === 'в стаде' ? 'green' : ''}`}>
                {animal.statusRaw ?? animal.statusCanonical ?? 'Статус не указан'}
              </span>
              {animal.isReusedInv && <span className="tag blue">Инв. № использовался повторно</span>}
              {animal.isDuplicateInzh && <span className="tag red">Дубль ИНЖ в Реестре</span>}
            </div>
            <p className="card-desc mono" style={{ marginTop: 6 }}>
              ИНЖ: {animal.inzhRaw ?? 'не указан'}
              {animal.inzhNorm && animal.inzhNorm !== animal.inzhRaw
                ? ` (нормализованный: ${animal.inzhNorm})`
                : ''}
            </p>
          </div>
        </div>

        <div className="passport-grid">
          <div className="passport-field">
            <span className="passport-label">Пол</span>
            <span>{animal.sex ?? '—'}</span>
          </div>
          <div className="passport-field">
            <span className="passport-label">Порода</span>
            <span>
              {animal.breedCanonical ?? animal.breedRaw ?? '—'}
              {animal.breedRaw && animal.breedRaw !== animal.breedCanonical && (
                <span style={{ color: '#64748b', fontSize: 12 }}> (исх: {animal.breedRaw})</span>
              )}
            </span>
          </div>
          <div className="passport-field">
            <span className="passport-label">Дата рождения</span>
            <span className="mono">
              {animal.birthDate ?? '—'}
              {animal.birthDateRaw && animal.birthDateRaw !== animal.birthDate && (
                <span style={{ color: '#64748b', fontSize: 12 }}> (исх: {animal.birthDateRaw})</span>
              )}
            </span>
          </div>
          <div className="passport-field">
            <span className="passport-label">Группа (Реестр)</span>
            <span>
              {animal.groupCanonical ?? '—'}
              {animal.groupRaw && animal.groupRaw !== animal.groupCanonical && (
                <span style={{ color: '#64748b', fontSize: 12 }}> (исх: {animal.groupRaw})</span>
              )}
            </span>
          </div>
          <div className="passport-field">
            <span className="passport-label">Происхождение</span>
            <span>{animal.origin ?? '—'}</span>
          </div>
          <div className="passport-field">
            <span className="passport-label">№ страны / поступление</span>
            <span className="mono">
              {animal.originCountryNumber ?? '—'}
              {animal.arrivalDate ? ` • ${animal.arrivalDate}` : ''}
            </span>
          </div>
          {animal.note && (
            <div className="passport-field">
              <span className="passport-label">Примечание в Реестре</span>
              <span className="tag amber">{animal.note}</span>
            </div>
          )}
        </div>
      </section>

      {animal.warnings.length > 0 && (
        <section className="card" style={{ borderColor: '#fcd34d', background: '#fffbeb' }}>
          <div className="card-header" style={{ marginBottom: 8 }}>
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={18} color="#d97706" />
              Предупреждения о неполных или противоречивых данных ({animal.warnings.length})
            </h3>
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>
            {animal.warnings.map((w, idx) => (
              <li key={`${w.code}-${idx}`} style={{ marginBottom: 4 }}>
                <strong>{w.label}:</strong> {w.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(data.sameInvAnimals.length > 0 || data.sameInzhAnimals.length > 0) && (
        <section className="card">
          <h3 className="card-title" style={{ marginBottom: 10 }}>
            Другие карточки с таким же номером (не объединены)
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {data.sameInvAnimals.map((other) => (
              <button
                key={`inv-${other.id}`}
                type="button"
                className="btn btn-outline"
                onClick={() => onOpenPassport(other.id)}
              >
                Повторный инв. № {other.invNumberRaw}: {other.inzhRaw ?? 'без ИНЖ'} •{' '}
                {other.birthDate ?? '—'} ({other.statusCanonical ?? '—'})
              </button>
            ))}
            {data.sameInzhAnimals.map((other) => (
              <button
                key={`inzh-${other.id}`}
                type="button"
                className="btn btn-outline"
                onClick={() => onOpenPassport(other.id)}
              >
                Дубль ИНЖ {other.inzhRaw}: инв. № {other.invNumberRaw ?? '—'} ({other.note ?? other.statusCanonical ?? '—'})
              </button>
            ))}
          </div>
        </section>
      )}

      <AnimalEventForms
        passport={data}
        onSaved={() => {
          void load(true);
          onMutated?.();
        }}
      />

      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'timeline' ? 'active' : ''}`}
          onClick={() => setActiveTab('timeline')}
        >
          Хронология ({data.timeline.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'origin' ? 'active' : ''}`}
          onClick={() => setActiveTab('origin')}
        >
          Происхождение ({originLinks.offspring.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'repro' ? 'active' : ''}`}
          onClick={() => setActiveTab('repro')}
        >
          Воспроизводство ({data.inseminations.length + data.calvings.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'milk' ? 'active' : ''}`}
          onClick={() => setActiveTab('milk')}
        >
          Удои ({data.milkTests.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'vet' ? 'active' : ''}`}
          onClick={() => setActiveTab('vet')}
        >
          Ветеринария ({data.vetTreatments.length + data.vetEvents.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'movements' ? 'active' : ''}`}
          onClick={() => setActiveTab('movements')}
        >
          Перемещения и выбытие ({data.movements.length + data.disposals.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'unlinked' ? 'active' : ''}`}
          onClick={() => setActiveTab('unlinked')}
        >
          Несопоставленные ({unlinkedCount})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'audit' ? 'active' : ''}`}
          onClick={() => setActiveTab('audit')}
        >
          Журнал изменений ({data.auditLogs.length})
        </button>
      </div>

      {activeTab === 'timeline' && (
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Единая хронология событий</h3>
              <p className="card-desc">
                Только достоверно привязанные события с датой и указанием источника.
              </p>
            </div>
            <select
              className="select"
              value={timelineFilter}
              onChange={(e) => setTimelineFilter(e.target.value)}
              aria-label="Фильтр хронологии"
            >
              <option value="all">Все события ({data.timeline.length})</option>
              <option value="insemination">Осеменения</option>
              <option value="calving">Отёлы</option>
              <option value="milk_test">Контрольные дойки</option>
              <option value="vet_treatment">Лечение (Ветжурнал)</option>
              <option value="vet_event">Ветмероприятия</option>
              <option value="movement">Перемещения</option>
              <option value="disposal">Выбытие</option>
            </select>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Раздел</th>
                  <th>Событие и детали</th>
                  <th>Источник и автор</th>
                </tr>
              </thead>
              <tbody>
                {filteredTimeline.map((ev) => (
                  <tr key={ev.id}>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                      <div>{ev.date ?? '—'}</div>
                      {ev.dateRaw && ev.dateRaw !== ev.date && (
                        <div style={{ fontSize: 11, color: '#64748b' }}>исх: {ev.dateRaw}</div>
                      )}
                    </td>
                    <td>
                      <span className="tag blue">{ev.categoryLabel}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{ev.title}</div>
                      <div style={{ fontSize: 13, color: '#475569' }}>{ev.details}</div>
                    </td>
                    <td style={{ fontSize: 12, color: '#475569' }}>
                      <div>
                        <strong>{ev.sourceSheet}</strong>
                        {ev.sourceRow ? ` (стр. ${ev.sourceRow})` : ''}
                      </div>
                      {ev.sourceAuthor && <div>{ev.sourceAuthor}</div>}
                    </td>
                  </tr>
                ))}
                {filteredTimeline.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                      Событий выбранного типа нет.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'origin' && (
        <div className="grid-2">
          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Родители и происхождение
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="subcard">
                <div className="passport-label">Мать (исходное значение: {animal.motherRaw ?? 'не указано'})</div>
                {originLinks.mother ? (
                  <div style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div>
                      <strong>Инв. № {originLinks.mother.invNumberRaw ?? '—'}</strong> •{' '}
                      <span className="mono">{originLinks.mother.inzhRaw ?? 'без ИНЖ'}</span>
                      {originLinks.mother.nickname ? ` (${originLinks.mother.nickname})` : ''}
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: '5px 10px', fontSize: 12 }}
                      onClick={() => onOpenPassport(originLinks.mother!.id)}
                    >
                      Открыть паспорт матери
                    </button>
                  </div>
                ) : (
                  <div style={{ marginTop: 4, color: '#64748b', fontSize: 13 }}>
                    Связанная карточка матери в Реестре отсутствует.
                  </div>
                )}
              </div>

              <div className="subcard">
                <div className="passport-label">Отец (исходное значение: {animal.fatherRaw ?? 'не указано'})</div>
                {originLinks.father ? (
                  <div style={{ marginTop: 6 }}>
                    <strong>{originLinks.father.nickname}</strong> (код:{' '}
                    <span className="mono">{originLinks.father.code}</span>) —{' '}
                    {originLinks.father.breed ?? '—'}, {originLinks.father.supplier ?? '—'} (
                    {originLinks.father.country ?? '—'})
                  </div>
                ) : (
                  <div style={{ marginTop: 4, color: '#64748b', fontSize: 13 }}>
                    Бык-производитель не указан или не связан.
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Потомство в Реестре ({originLinks.offspring.length})
            </h3>
            {originLinks.offspring.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0 }}>Потомство в Реестре не зарегистрировано.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Инв. №</th>
                      <th>ИНЖ</th>
                      <th>Пол</th>
                      <th>Дата рожд.</th>
                      <th>Статус</th>
                    </tr>
                  </thead>
                  <tbody>
                    {originLinks.offspring.map((child) => (
                      <tr
                        key={child.id}
                        className="row-clickable"
                        onClick={() => onOpenPassport(child.id)}
                      >
                        <td className="mono">{child.inv_number_raw ?? '—'}</td>
                        <td className="mono">{child.inzh_raw ?? '—'}</td>
                        <td>{child.sex ?? '—'}</td>
                        <td className="mono">{child.birth_date ?? '—'}</td>
                        <td>{child.status_canonical ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'repro' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Осеменения и УЗИ ({data.inseminations.length})
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Бык</th>
                    <th>Сексир.</th>
                    <th>Выявление</th>
                    <th>Техник</th>
                    <th>Дата УЗИ</th>
                    <th>Результат УЗИ</th>
                  </tr>
                </thead>
                <tbody>
                  {data.inseminations.map((ins) => (
                    <tr key={String(ins.id)}>
                      <td className="mono">{String(ins.event_date ?? ins.event_date_raw ?? '—')}</td>
                      <td>
                        {ins.bull_nickname
                          ? `${String(ins.bull_nickname)} (${String(ins.bull_code ?? '')})`
                          : String(ins.bull_raw ?? '—')}
                      </td>
                      <td>{ins.sexed_semen ? String(ins.sexed_semen) : 'нет'}</td>
                      <td>{String(ins.detection_method ?? '—')}</td>
                      <td>{String(ins.technician ?? '—')}</td>
                      <td className="mono">
                        {String(ins.ultrasound_date ?? ins.ultrasound_date_raw ?? '—')}
                      </td>
                      <td>
                        {ins.ultrasound_result ? (
                          <span
                            className={`tag ${String(ins.ultrasound_result) === 'стельная' ? 'green' : ''}`}
                          >
                            {String(ins.ultrasound_result)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                  {data.inseminations.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', color: '#64748b' }}>
                        Записей об осеменении нет.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Отёлы и телята ({data.calvings.length})
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата отёла</th>
                    <th>Лактация</th>
                    <th>Ход отёла</th>
                    <th>Пол телёнка</th>
                    <th>Вес, кг</th>
                    <th>Телёнок (инв. №)</th>
                    <th>Примечание</th>
                  </tr>
                </thead>
                <tbody>
                  {data.calvings.map((c) => (
                    <tr key={String(c.id)}>
                      <td className="mono">{String(c.calving_date ?? c.calving_date_raw ?? '—')}</td>
                      <td className="mono">{String(c.lactation_number ?? '—')}</td>
                      <td>{String(c.calving_ease ?? '—')}</td>
                      <td>{String(c.calf_sex_raw ?? '—')}</td>
                      <td className="mono">{String(c.calf_weight_kg ?? c.calf_weight_raw ?? '—')}</td>
                      <td>
                        {c.calf_animal_id ? (
                          <button
                            type="button"
                            className="link-btn mono"
                            onClick={() => onOpenPassport(Number(c.calf_animal_id))}
                          >
                            {String(c.linked_calf_inv ?? c.calf_inv_raw)} (открыть)
                          </button>
                        ) : (
                          <span className="mono">
                            {c.calf_inv_raw ? `${String(c.calf_inv_raw)} (вне Реестра)` : '—'}
                          </span>
                        )}
                      </td>
                      <td>{String(c.note ?? '—')}</td>
                    </tr>
                  ))}
                  {data.calvings.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', color: '#64748b' }}>
                        Записей об отёлах нет.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'milk' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Сводка по лактациям ({data.lactationSummary.length})
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Лактация</th>
                    <th>Доек</th>
                    <th>Период</th>
                    <th>Ср. удой, кг</th>
                    <th>Макс. удой, кг</th>
                    <th>Ср. жир, %</th>
                    <th>Ср. белок, %</th>
                    <th>Макс. SCC</th>
                  </tr>
                </thead>
                <tbody>
                  {data.lactationSummary.map((ls, idx) => (
                    <tr key={idx}>
                      <td className="mono">
                        {ls.lactation_number !== null ? `№ ${ls.lactation_number}` : 'Не определена'}
                      </td>
                      <td className="mono">{ls.tests_count}</td>
                      <td className="mono">
                        {ls.first_test_date ?? '—'} .. {ls.last_test_date ?? '—'}
                      </td>
                      <td className="mono">{ls.avg_milk_kg ?? '—'}</td>
                      <td className="mono">{ls.max_milk_kg ?? '—'}</td>
                      <td className="mono">{ls.avg_fat_pct ?? '—'}</td>
                      <td className="mono">{ls.avg_protein_pct ?? '—'}</td>
                      <td className="mono">
                        {ls.max_scc !== null ? (
                          <span className={`tag ${ls.max_scc >= 400 ? 'red' : 'green'}`}>
                            {ls.max_scc}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                  {data.lactationSummary.length === 0 && (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', color: '#64748b' }}>
                        Контрольных доек нет.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Журнал контрольных доек ({data.milkTests.length})
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Лактация</th>
                    <th>DIM</th>
                    <th>Удой, кг</th>
                    <th>Жир, %</th>
                    <th>Белок, %</th>
                    <th>SCC (тыс./мл)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.milkTests.map((mt) => (
                    <tr key={String(mt.id)}>
                      <td className="mono">{String(mt.test_date ?? mt.test_date_raw ?? '—')}</td>
                      <td className="mono">{String(mt.lactation_number ?? '—')}</td>
                      <td className="mono">{String(mt.dim ?? '—')}</td>
                      <td className="mono">{String(mt.milk_kg ?? mt.milk_raw ?? '—')}</td>
                      <td className="mono">{String(mt.fat_pct ?? '—')}</td>
                      <td className="mono">{String(mt.protein_pct ?? '—')}</td>
                      <td className="mono">
                        {mt.scc !== null ? (
                          <span className={`tag ${Number(mt.scc) >= 400 ? 'red' : ''}`}>
                            {String(mt.scc)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'vet' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Заболевания и лечение ({data.vetTreatments.length})
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Диагноз</th>
                    <th>Препарат</th>
                    <th>Доза / способ</th>
                    <th>Курс, дн.</th>
                    <th>Ожидание по молоку</th>
                    <th>Ветврач</th>
                  </tr>
                </thead>
                <tbody>
                  {data.vetTreatments.map((vt) => (
                    <tr key={String(vt.id)}>
                      <td className="mono">{String(vt.event_date ?? vt.event_date_raw ?? '—')}</td>
                      <td>{String(vt.diagnosis_raw ?? '—')}</td>
                      <td>{String(vt.drug ?? '—')}</td>
                      <td>
                        {String(vt.dose ?? '—')} ({String(vt.route ?? '—')})
                      </td>
                      <td className="mono">{String(vt.course_days ?? '—')}</td>
                      <td className="mono">
                        {Number(vt.milk_withdrawal_days ?? 0) > 0 ? (
                          <span className="tag amber">
                            {String(vt.milk_withdrawal_days)} дн. (до{' '}
                            {String(vt.milk_withdrawal_until ?? '—')})
                          </span>
                        ) : (
                          '0 дн.'
                        )}
                      </td>
                      <td>{String(vt.vet_name ?? '—')}</td>
                    </tr>
                  ))}
                  {data.vetTreatments.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', color: '#64748b' }}>
                        Записей о лечении нет.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Вакцинации и плановые исследования ({data.vetEvents.length})
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Мероприятие</th>
                    <th>Препарат / метод</th>
                    <th>Серия</th>
                    <th>Результат</th>
                  </tr>
                </thead>
                <tbody>
                  {data.vetEvents.map((ve) => (
                    <tr key={String(ve.id)}>
                      <td className="mono">{String(ve.event_date ?? ve.event_date_raw ?? '—')}</td>
                      <td>{String(ve.event_name ?? '—')}</td>
                      <td>{String(ve.method_or_drug ?? '—')}</td>
                      <td className="mono">{String(ve.batch_series ?? '—')}</td>
                      <td>
                        {ve.result_raw ? (
                          <span
                            className={`tag ${ve.result_canonical === 'положительно' ? 'red' : 'green'}`}
                          >
                            {String(ve.result_canonical ?? ve.result_raw)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                  {data.vetEvents.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: '#64748b' }}>
                        Записей о плановых ветмероприятиях нет.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'movements' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Перемещения между группами ({data.movements.length})
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Откуда</th>
                    <th>Куда</th>
                    <th>Основание</th>
                  </tr>
                </thead>
                <tbody>
                  {data.movements.map((mv) => (
                    <tr key={String(mv.id)}>
                      <td className="mono">{String(mv.event_date ?? mv.event_date_raw ?? '—')}</td>
                      <td>{String(mv.from_group_raw ?? '—')}</td>
                      <td>{String(mv.to_group_raw ?? '(не указано)')}</td>
                      <td>{String(mv.reason ?? '—')}</td>
                    </tr>
                  ))}
                  {data.movements.length === 0 && (
                    <tr>
                      <td colSpan={4} style={{ textAlign: 'center', color: '#64748b' }}>
                        Перемещений не зафиксировано.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Выбытие ({data.disposals.length})
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Вид выбытия</th>
                    <th>Причина</th>
                    <th>Живой вес, кг</th>
                    <th>Акт №</th>
                  </tr>
                </thead>
                <tbody>
                  {data.disposals.map((d) => (
                    <tr key={String(d.id)}>
                      <td className="mono">{String(d.event_date ?? d.event_date_raw ?? '—')}</td>
                      <td>{String(d.disposal_type ?? '—')}</td>
                      <td>{String(d.reason ?? '—')}</td>
                      <td className="mono">{String(d.live_weight_kg ?? d.live_weight_raw ?? '—')}</td>
                      <td className="mono">{String(d.act_number ?? '—')}</td>
                    </tr>
                  ))}
                  {data.disposals.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: '#64748b' }}>
                        Записей о выбытии нет.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'unlinked' && (
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Несопоставленные и спорные записи</h3>
              <p className="card-desc">
                Эти записи НЕ включены в достоверную историю животного, так как привязаны только по
                кличке или относятся к неоднозначному номеру.
              </p>
            </div>
          </div>

          {unlinkedCount === 0 ? (
            <p style={{ color: '#64748b', margin: 0 }}>
              Потенциальных несопоставленных записей по этому животному не обнаружено.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {data.unlinkedCandidates.vetNicknameOnly.length > 0 && (
                <div>
                  <h4 style={{ margin: '0 0 8px' }}>
                    Ветжурнал: указана только кличка «{animal.nickname}» (не связано автоматически)
                  </h4>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Дата</th>
                          <th>Животное в журнале</th>
                          <th>Диагноз</th>
                          <th>Препарат</th>
                          <th>Ветврач</th>
                          <th>Строка Excel</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.unlinkedCandidates.vetNicknameOnly.map((vt) => (
                          <tr key={String(vt.id)}>
                            <td className="mono">{String(vt.event_date ?? vt.event_date_raw ?? '—')}</td>
                            <td>{String(vt.animal_raw ?? '—')}</td>
                            <td>{String(vt.diagnosis_raw ?? '—')}</td>
                            <td>{String(vt.drug ?? '—')}</td>
                            <td>{String(vt.vet_name ?? '—')}</td>
                            <td className="mono">{String(vt.source_row ?? '—')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {data.unlinkedCandidates.ambiguousEvents.length > 0 && (
                <div>
                  <h4 style={{ margin: '0 0 8px' }}>
                    События с неоднозначным инв. № или дублем ИНЖ ({data.unlinkedCandidates.ambiguousEvents.length})
                  </h4>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Лист</th>
                          <th>Дата</th>
                          <th>Идентификатор</th>
                          <th>Описание</th>
                          <th>Статус</th>
                          <th>Строка Excel</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.unlinkedCandidates.ambiguousEvents.map((ev, i) => (
                          <tr key={`${String(ev.sheetName)}-${String(ev.id)}-${i}`}>
                            <td>
                              <strong>{String(ev.sheetName)}</strong>
                            </td>
                            <td className="mono">{String(ev.event_date ?? ev.event_date_raw ?? '—')}</td>
                            <td className="mono">{String(ev.raw_identifier ?? '—')}</td>
                            <td>{String(ev.summary ?? '—')}</td>
                            <td>
                              <span className="tag amber">{String(ev.match_status)}</span>
                            </td>
                            <td className="mono">{String(ev.source_row ?? '—')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {activeTab === 'audit' && (
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Журнал изменений по животному</h3>
              <p className="card-desc">
                История ручных добавлений и уточнений по этой карточке.
              </p>
            </div>
          </div>
          {data.auditLogs.length === 0 ? (
            <p style={{ color: '#64748b', margin: 0 }}>
              По этому животному ещё не вносились ручные изменения.
            </p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата и время</th>
                    <th>Роль</th>
                    <th>Сотрудник</th>
                    <th>Тип</th>
                    <th>Описание</th>
                  </tr>
                </thead>
                <tbody>
                  {data.auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {log.created_at.replace('T', ' ').slice(0, 19)}
                      </td>
                      <td>
                        <span className="tag blue">{log.user_role}</span>
                      </td>
                      <td>{log.user_name}</td>
                      <td>
                        <span className="tag">{log.entity_type}</span>
                      </td>
                      <td>{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
