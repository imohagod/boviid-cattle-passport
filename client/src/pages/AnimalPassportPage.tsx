import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  fetchAnimalPassport,
  type AnimalPassportResponse,
} from '../api/animals.ts';
import { updateVaccinationObservation } from '../api/events.ts';
import { AnimalEventForms } from '../components/AnimalEventForms.tsx';
import { useDemoRole } from '../context/RoleContext.tsx';
import {
  ENTITY_TYPE_LABELS,
  MATCH_STATUS_LABELS,
  formatLocalDateTime,
} from '../utils/formatters.ts';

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
  const { role, getHeaders } = useDemoRole();
  const [data, setData] = useState<AnimalPassportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PassportTab>('timeline');
  const [timelineFilter, setTimelineFilter] = useState('all');
  const requestIdRef = useRef(0);

  // Vaccination observation modal state
  const [obsTarget, setObsTarget] = useState<Record<string, unknown> | null>(null);
  const [obsDate, setObsDate] = useState('');
  const [obsText, setObsText] = useState('');
  const [obsError, setObsError] = useState<string | null>(null);
  const [obsConfirmStep, setObsConfirmStep] = useState(false);
  const [obsSubmitting, setObsSubmitting] = useState(false);
  const [vetBannerMsg, setVetBannerMsg] = useState<string | null>(null);

  const load = useCallback(async (preserveTab = false) => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    try {
      const res = await fetchAnimalPassport(animalId);
      if (reqId !== requestIdRef.current) return;
      setData(res);
      setError(null);
      if (!preserveTab) {
        setActiveTab('timeline');
        setTimelineFilter('all');
      }
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Не удалось загрузить паспорт животного');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [animalId]);

  useEffect(() => {
    setData(null);
    setError(null);
    setObsTarget(null);
    setObsError(null);
    setObsConfirmStep(false);
    setVetBannerMsg(null);
    void load();
  }, [load]);

  useEffect(() => {
    if (role !== 'veterinarian') {
      setObsTarget(null);
      setObsConfirmStep(false);
    }
  }, [role]);

  const openObservationModal = (vaccRow: Record<string, unknown>) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    setObsTarget(vaccRow);
    setObsDate(String(vaccRow.reaction_observed_date ?? '') || todayIso);
    setObsText(String(vaccRow.reaction_observation ?? ''));
    setObsError(null);
    setObsConfirmStep(false);
    setVetBannerMsg(null);
  };

  const handleObservationSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!obsTarget) return;
    setObsError(null);
    if (!obsDate.trim()) {
      setObsError('Укажите дату наблюдения после вакцинации.');
      return;
    }
    if (!obsText.trim()) {
      setObsError('Укажите описание наблюдаемого состояния животного.');
      return;
    }
    const vaccEventDate = typeof obsTarget.event_date === 'string' ? obsTarget.event_date : '';
    if (vaccEventDate && /^\d{4}-\d{2}-\d{2}$/.test(vaccEventDate) && obsDate < vaccEventDate) {
      setObsError(
        `Дата наблюдения (${obsDate}) не может быть раньше даты вакцинации (${vaccEventDate}).`
      );
      return;
    }
    setObsConfirmStep(true);
  };

  const handleConfirmSaveObservation = async () => {
    if (!obsTarget || !data) return;
    setObsSubmitting(true);
    setObsError(null);
    try {
      await updateVaccinationObservation(
        data.animal.id,
        Number(obsTarget.id),
        {
          reactionObservedDate: obsDate,
          reactionObservation: obsText.trim(),
        },
        getHeaders()
      );
      setObsTarget(null);
      setObsConfirmStep(false);
      setVetBannerMsg('Наблюдение после вакцинации сохранено для оценки ветеринаром.');
      void load(true);
      onMutated?.();
    } catch (err) {
      setObsConfirmStep(false);
      setObsError(err instanceof Error ? err.message : 'Не удалось сохранить наблюдение');
    } finally {
      setObsSubmitting(false);
    }
  };

  const filteredTimeline = useMemo(() => {
    if (!data) return [];
    if (timelineFilter === 'all') return data.timeline;
    return data.timeline.filter((ev) => ev.category === timelineFilter);
  }, [data, timelineFilter]);

  if ((loading && !data) || (data && data.animal.id !== animalId)) {
    return (
      <section className="card">
        <div className="state-box">
          <Loader2 size={24} className="spin" />
          <p style={{ margin: '10px 0 0' }}>Загрузка цифрового паспорта...</p>
        </div>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="card">
        <div className="info-banner banner-error">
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
        <section className="card card-warning">
          <div className="card-header" style={{ marginBottom: 8 }}>
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={18} color="var(--gold)" />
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
        key={animal.id}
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
              <option value="vaccination">Вакцинации</option>
              <option value="vet_event">Плановые исследования</option>
              <option value="movement">Перемещения</option>
              <option value="disposal">Выбытие</option>
            </select>
          </div>

          <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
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
            <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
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
            <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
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
            <h3 className="card-title" style={{ marginBottom: 4 }}>
              Сводка по лактациям ({data.lactationSummary.length})
            </h3>
            <p className="card-desc" style={{ marginBottom: 12 }}>
              DIM — дней доения после отёла; SCC — соматические клетки в молоке, тыс./мл (повышенный уровень ≥ 400).
            </p>
            <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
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
                    <th>Макс. SCC (сомат. кл.)</th>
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
            <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Лактация</th>
                    <th>DIM (дн. доения)</th>
                    <th>Удой, кг</th>
                    <th>Жир, %</th>
                    <th>Белок, %</th>
                    <th>SCC (сомат. кл., тыс./мл)</th>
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

      {activeTab === 'vet' && (() => {
        const isVacc = (ve: Record<string, unknown>) =>
          ve.event_kind === 'vaccination' || /вакцин/i.test(String(ve.event_name ?? ''));
        const vaccinations = data.vaccinations ?? data.vetEvents.filter(isVacc);
        const diagnosticEvents = data.diagnosticVetEvents ?? data.vetEvents.filter((ve) => !isVacc(ve));

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <section className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">История вакцинаций ({vaccinations.length})</h3>
                  <p className="card-desc">
                    Импортированные и внесённые вручную вакцинации. Записи о реакциях фиксируются
                    как наблюдения для оценки ветеринаром — система не делает выводов о причине и
                    не назначает сроки ревакцинации автоматически.
                  </p>
                </div>
              </div>

              {vetBannerMsg && (
                <div className="info-banner banner-success" style={{ marginBottom: 12 }}>
                  <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
                  <div>{vetBannerMsg}</div>
                </div>
              )}

              <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Дата</th>
                      <th>Вакцина и мероприятие</th>
                      <th>Кто провёл</th>
                      <th>Следующая вакцинация</th>
                      <th>Наблюдение после вакцинации</th>
                      <th>Заметки</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vaccinations.map((ve) => {
                      const hasObs = Boolean(ve.reaction_observation);
                      return (
                        <tr key={String(ve.id)}>
                          <td className="mono">{String(ve.event_date ?? ve.event_date_raw ?? '—')}</td>
                          <td>
                            <div style={{ fontWeight: 600 }}>
                              {String(ve.method_or_drug ?? ve.event_name ?? '—')}
                            </div>
                            {Boolean(ve.event_name) && (
                              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                {String(ve.event_name)}
                              </div>
                            )}
                            {Boolean(ve.batch_series) && (
                              <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                серия: {String(ve.batch_series)}
                              </div>
                            )}
                          </td>
                          <td>
                            {ve.performed_by
                              ? String(ve.performed_by)
                              : ve.match_status === 'manual'
                                ? 'Ветеринар (ручной ввод)'
                                : 'Ветеринарная служба (по актам)'}
                          </td>
                          <td className="mono">
                            {ve.next_vaccination_date ? (
                              <span className="tag blue">
                                Указана: {String(ve.next_vaccination_date)}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>
                            {hasObs ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                <span className="tag amber">
                                  Наблюдение ({String(ve.reaction_observed_date ?? '—')}) — оценка ветеринара
                                </span>
                                <div style={{ fontSize: 13 }}>{String(ve.reaction_observation)}</div>
                              </div>
                            ) : (
                              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                                Наблюдений не записано
                              </span>
                            )}
                            <div style={{ marginTop: 6 }}>
                              {role === 'veterinarian' ? (
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  onClick={() => openObservationModal(ve)}
                                >
                                  {hasObs ? 'Обновить наблюдение' : 'Записать наблюдение'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm btn-locked"
                                  disabled
                                  title="Фиксация наблюдения после вакцинации доступна только роли «Ветеринар»"
                                >
                                  <Lock size={12} />
                                  Наблюдение (Ветеринар)
                                </button>
                              )}
                            </div>
                          </td>
                          <td style={{ fontSize: 13 }}>{ve.notes ? String(ve.notes) : '—'}</td>
                        </tr>
                      );
                    })}
                    {vaccinations.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                          Записей о вакцинациях нет.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card">
              <h3 className="card-title" style={{ marginBottom: 12 }}>
                Заболевания и лечение ({data.vetTreatments.length})
              </h3>
              <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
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
                        <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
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
                Плановые исследования и анализы ({diagnosticEvents.length})
              </h3>
              <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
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
                    {diagnosticEvents.map((ve) => (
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
                    {diagnosticEvents.length === 0 && (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                          Записей о плановых исследованиях нет.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        );
      })()}

      {activeTab === 'movements' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Перемещения между группами ({data.movements.length})
            </h3>
            <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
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
                              <span className="tag amber">
                                {MATCH_STATUS_LABELS[String(ev.match_status)] ?? String(ev.match_status)}
                              </span>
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
            <>
              <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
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
                          {formatLocalDateTime(log.created_at)}
                        </td>
                        <td>
                          <span className="tag blue">{log.user_role}</span>
                        </td>
                        <td>{log.user_name}</td>
                        <td>
                          <span className="tag">{ENTITY_TYPE_LABELS[log.entity_type] ?? log.entity_type}</span>
                        </td>
                        <td>{log.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
      {obsTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => !obsSubmitting && setObsTarget(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <div>
                <h3 className="card-title">Наблюдение после вакцинации</h3>
                <p className="card-desc">
                  Вакцинация: <strong>{String(obsTarget.method_or_drug ?? obsTarget.event_name ?? '—')}</strong>{' '}
                  от <span className="mono">{String(obsTarget.event_date ?? '—')}</span>
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={obsSubmitting}
                onClick={() => setObsTarget(null)}
                aria-label="Закрыть окно наблюдения"
              >
                <X size={16} />
              </button>
            </div>

            <div className="info-banner" style={{ marginBottom: 14 }}>
              <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                Запись фиксируется как наблюдение после вакцинации, которое должен оценить
                ветеринар. Система не делает вывод, что причиной реакции стала вакцина, и не
                выдаёт медицинских рекомендаций.
              </div>
            </div>

            {obsError && (
              <div className="info-banner banner-error" style={{ marginBottom: 14 }}>
                <AlertCircle size={18} style={{ flexShrink: 0 }} />
                <div>{obsError}</div>
              </div>
            )}

            {!obsConfirmStep ? (
              <form onSubmit={handleObservationSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Дата наблюдения *</span>
                    <input
                      type="date"
                      className="input"
                      required
                      value={obsDate}
                      onChange={(e) => setObsDate(e.target.value)}
                    />
                  </label>
                  <label className="form-field" style={{ gridColumn: '1 / -1' }}>
                    <span>Наблюдаемое состояние / реакция животного *</span>
                    <input
                      className="input"
                      required
                      value={obsText}
                      onChange={(e) => setObsText(e.target.value)}
                      placeholder="Опишите наблюдаемое состояние животного для оценки ветеринаром..."
                    />
                  </label>
                </div>

                <div className="toolbar" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setObsTarget(null)}
                  >
                    Отмена
                  </button>
                  <button type="submit" className="btn">
                    Проверить и подтвердить
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <div className="subcard" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                  <div>
                    <strong>Дата наблюдения:</strong> <span className="mono">{obsDate}</span>
                  </div>
                  <div>
                    <strong>Наблюдаемое состояние:</strong> {obsText.trim()}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Статус: наблюдение после вакцинации для оценки ветеринаром (без вывода о
                    причинной связи).
                  </div>
                </div>
                <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={obsSubmitting}
                    onClick={() => setObsConfirmStep(false)}
                  >
                    Вернуться к правке
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={obsSubmitting}
                    onClick={() => void handleConfirmSaveObservation()}
                  >
                    {obsSubmitting ? 'Сохранение...' : 'Подтвердить и сохранить'}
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
