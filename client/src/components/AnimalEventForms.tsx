import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Lock, PlusCircle, ShieldAlert } from 'lucide-react';
import type { AnimalPassportResponse } from '../api/animals.ts';
import {
  createCalving,
  createInsemination,
  createMilkTest,
  createMovement,
  createVetEvent,
  createVetTreatment,
  fetchEventsMeta,
  updateAnimalOrigin,
  type EventsMetaResponse,
} from '../api/events.ts';
import { DEMO_ROLE_DEFINITIONS, useDemoRole, type DemoRole } from '../context/RoleContext.tsx';

interface AnimalEventFormsProps {
  passport: AnimalPassportResponse;
  onSaved: () => void;
}

type FormKind =
  | 'origin'
  | 'insemination'
  | 'movement'
  | 'vet_treatment'
  | 'vet_event'
  | 'calving'
  | 'milk_test';

const ACTION_DEFINITIONS: Array<{
  kind: FormKind;
  title: string;
  allowedRoles: DemoRole[];
}> = [
  { kind: 'origin', title: 'Уточнить происхождение', allowedRoles: ['zootechnician'] },
  { kind: 'insemination', title: '+ Осеменение', allowedRoles: ['zootechnician'] },
  { kind: 'movement', title: '+ Перемещение', allowedRoles: ['zootechnician'] },
  { kind: 'vet_treatment', title: '+ Лечение / диагноз', allowedRoles: ['veterinarian'] },
  { kind: 'vet_event', title: '+ Вакцинация / анализ', allowedRoles: ['veterinarian'] },
  { kind: 'calving', title: '+ Отёл', allowedRoles: ['operator'] },
  { kind: 'milk_test', title: '+ Контрольная дойка', allowedRoles: ['operator'] },
];

function roleNames(roles: DemoRole[]): string {
  return roles
    .map((r) => DEMO_ROLE_DEFINITIONS.find((d) => d.id === r)?.label ?? r)
    .join(', ');
}

export function AnimalEventForms({ passport, onSaved }: AnimalEventFormsProps) {
  const { role, roleMeta, userName, getHeaders } = useDemoRole();
  const [meta, setMeta] = useState<EventsMetaResponse | null>(null);
  const [activeForm, setActiveForm] = useState<FormKind | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  // Origin state
  const [originText, setOriginText] = useState(passport.animal.origin ?? '');
  const [originCountryNumber, setOriginCountryNumber] = useState(
    passport.animal.originCountryNumber ?? ''
  );
  const [arrivalDate, setArrivalDate] = useState(passport.animal.arrivalDate ?? '');
  const [motherRaw, setMotherRaw] = useState(passport.animal.motherRaw ?? '');
  const [fatherBullId, setFatherBullId] = useState(
    passport.originLinks.father ? String(passport.originLinks.father.id) : ''
  );
  const [note, setNote] = useState(passport.animal.note ?? '');
  const [changeReason, setChangeReason] = useState('');

  // Insemination state
  const [insemDate, setInsemDate] = useState(today);
  const [insemBullId, setInsemBullId] = useState('');
  const [detectionMethod, setDetectionMethod] = useState('наблюдение');
  const [sexedSemen, setSexedSemen] = useState(false);
  const [technician, setTechnician] = useState(userName);
  const [uziDate, setUziDate] = useState('');
  const [uziResult, setUziResult] = useState('');

  // Movement state
  const [moveDate, setMoveDate] = useState(today);
  const [fromGroup, setFromGroup] = useState(
    passport.animal.groupCanonical ?? passport.animal.groupRaw ?? ''
  );
  const [toGroup, setToGroup] = useState('');
  const [moveReason, setMoveReason] = useState('');

  // Vet treatment state
  const [vtDate, setVtDate] = useState(today);
  const [diagnosis, setDiagnosis] = useState('');
  const [drug, setDrug] = useState('');
  const [dose, setDose] = useState('');
  const [route, setRoute] = useState('в/м');
  const [courseDays, setCourseDays] = useState('3');
  const [withdrawalDays, setWithdrawalDays] = useState('0');
  const [vetName, setVetName] = useState(userName);

  // Vet event state
  const [veDate, setVeDate] = useState(today);
  const [eventName, setEventName] = useState('');
  const [methodOrDrug, setMethodOrDrug] = useState('');
  const [batchSeries, setBatchSeries] = useState('');
  const [veResult, setVeResult] = useState('');

  // Calving state
  const [calvDate, setCalvDate] = useState(today);
  const [lactationNumber, setLactationNumber] = useState('1');
  const [calvingEase, setCalvingEase] = useState('лёгкий');
  const [calfSex, setCalfSex] = useState('тёлочка');
  const [calfWeight, setCalfWeight] = useState('');
  const [calfInvRaw, setCalfInvRaw] = useState('');
  const [calvNote, setCalvNote] = useState('');

  // Milk test state
  const [milkDate, setMilkDate] = useState(today);
  const [milkKg, setMilkKg] = useState('');
  const [fatPct, setFatPct] = useState('');
  const [proteinPct, setProteinPct] = useState('');
  const [scc, setScc] = useState('');
  const [dim, setDim] = useState('');

  useEffect(() => {
    void fetchEventsMeta()
      .then(setMeta)
      .catch(() => {
        // Handled on submit if needed
      });
  }, []);

  useEffect(() => {
    setTechnician(userName);
    setVetName(userName);
  }, [userName]);

  // Close form if role changes to one that cannot perform this action
  useEffect(() => {
    if (!activeForm) return;
    const def = ACTION_DEFINITIONS.find((a) => a.kind === activeForm);
    if (def && !def.allowedRoles.includes(role)) {
      setActiveForm(null);
      setFormError(null);
    }
  }, [role, activeForm]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeForm) return;
    setSubmitting(true);
    setFormError(null);
    setSuccessMsg(null);

    try {
      const headers = getHeaders();
      const animalId = passport.animal.id;

      if (activeForm === 'origin') {
        await updateAnimalOrigin(
          animalId,
          {
            origin: originText,
            originCountryNumber,
            arrivalDate,
            motherRaw,
            fatherBullId: fatherBullId || null,
            note,
            changeReason,
          },
          headers
        );
        setSuccessMsg('Сведения о происхождении уточнены и записаны в журнал изменений.');
      } else if (activeForm === 'insemination') {
        await createInsemination(
          animalId,
          {
            eventDate: insemDate,
            bullId: insemBullId,
            detectionMethod,
            sexedSemen,
            technician,
            ultrasoundDate: uziDate,
            ultrasoundResult: uziResult,
          },
          headers
        );
        setSuccessMsg('Осеменение сохранено в базу данных и добавлено в хронологию.');
      } else if (activeForm === 'movement') {
        await createMovement(
          animalId,
          {
            eventDate: moveDate,
            fromGroup,
            toGroup,
            reason: moveReason,
          },
          headers
        );
        setSuccessMsg('Перемещение сохранено и зафиксировано в журнале изменений.');
      } else if (activeForm === 'vet_treatment') {
        await createVetTreatment(
          animalId,
          {
            eventDate: vtDate,
            diagnosis,
            drug,
            dose,
            route,
            courseDays,
            milkWithdrawalDays: withdrawalDays,
            vetName,
          },
          headers
        );
        setSuccessMsg('Запись лечения добавлена в ветжурнал и хронологию паспорта.');
        setDiagnosis('');
        setDrug('');
      } else if (activeForm === 'vet_event') {
        await createVetEvent(
          animalId,
          {
            eventDate: veDate,
            eventName,
            methodOrDrug,
            batchSeries,
            result: veResult,
          },
          headers
        );
        setSuccessMsg('Ветмероприятие сохранено в базу данных.');
        setEventName('');
        setMethodOrDrug('');
      } else if (activeForm === 'calving') {
        await createCalving(
          animalId,
          {
            calvingDate: calvDate,
            lactationNumber,
            calvingEase,
            calfSex,
            calfWeightKg: calfWeight,
            calfInvRaw,
            note: calvNote,
          },
          headers
        );
        setSuccessMsg('Отёл зарегистрирован и добавлен в паспорт животного.');
      } else if (activeForm === 'milk_test') {
        await createMilkTest(
          animalId,
          {
            testDate: milkDate,
            milkKg,
            fatPct,
            proteinPct,
            scc,
            dim,
          },
          headers
        );
        setSuccessMsg('Контрольная дойка сохранена в базу данных.');
        setMilkKg('');
      }

      setActiveForm(null);
      onSaved();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Ошибка при сохранении события');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Внесение событий и уточнений (демо-роль: {roleMeta.label})</h3>
          <p className="card-desc">
            Сотрудник: <strong>{userName}</strong>. Ограничения проверяются на сервере; исходные
            импортированные строки не удаляются.
          </p>
        </div>
        <span className="demo-badge">Демонстрационный режим ролей</span>
      </div>

      <div className="toolbar">
        {ACTION_DEFINITIONS.map((action) => {
          const allowed = action.allowedRoles.includes(role);
          const isOpen = activeForm === action.kind;
          if (allowed) {
            return (
              <button
                key={action.kind}
                type="button"
                className={isOpen ? 'btn' : 'btn btn-outline'}
                onClick={() => {
                  setFormError(null);
                  setSuccessMsg(null);
                  setActiveForm(isOpen ? null : action.kind);
                }}
              >
                <PlusCircle size={15} />
                {action.title}
              </button>
            );
          }

          return (
            <button
              key={action.kind}
              type="button"
              className="btn btn-outline"
              disabled
              title={`Недоступно для роли «${roleMeta.label}». Требуется роль: ${roleNames(action.allowedRoles)}`}
            >
              <Lock size={14} />
              {action.title} ({roleNames(action.allowedRoles)})
            </button>
          );
        })}
      </div>

      {role === 'manager' && (
        <div className="info-banner" style={{ marginTop: 12 }}>
          <ShieldAlert size={18} style={{ flexShrink: 0 }} />
          <div>
            Роль <strong>«Руководитель»</strong> работает в режиме контроля: доступен просмотр
            обзора, паспортов, качества данных и журнала изменений, но внесение новых событий
            заблокировано (сервер вернёт 403). Переключите роль на Зоотехника, Ветеринара или
            Оператора для ввода записей.
          </div>
        </div>
      )}

      {successMsg && (
        <div
          className="info-banner"
          style={{ marginTop: 12, background: '#ecfdf5', borderColor: '#a7f3d0', color: '#065f46' }}
        >
          <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
          <div>{successMsg}</div>
        </div>
      )}

      {formError && (
        <div
          className="info-banner"
          style={{ marginTop: 12, background: '#fee2e2', borderColor: '#fecaca', color: '#991b1b' }}
        >
          <ShieldAlert size={18} style={{ flexShrink: 0 }} />
          <div>
            <strong>Не удалось сохранить:</strong> {formError}
          </div>
        </div>
      )}

      {activeForm && (
        <form onSubmit={(e) => void handleSubmit(e)} className="subcard" style={{ marginTop: 14 }}>
          {activeForm === 'origin' && (
            <div className="form-grid">
              <label className="form-field">
                <span>Происхождение (источник)</span>
                <input
                  className="input"
                  value={originText}
                  onChange={(e) => setOriginText(e.target.value)}
                  placeholder="собственного воспроизводства / импорт..."
                />
              </label>
              <label className="form-field">
                <span>Номер страны происхождения</span>
                <input
                  className="input"
                  value={originCountryNumber}
                  onChange={(e) => setOriginCountryNumber(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Дата поступления (ГГГГ-ММ-ДД)</span>
                <input
                  type="date"
                  className="input"
                  value={arrivalDate}
                  onChange={(e) => setArrivalDate(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Мать (ИНЖ или инв. №)</span>
                <input
                  className="input"
                  value={motherRaw}
                  onChange={(e) => setMotherRaw(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Отец (бык из справочника)</span>
                <select
                  className="select"
                  value={fatherBullId}
                  onChange={(e) => setFatherBullId(e.target.value)}
                >
                  <option value="">Не менять / не выбран</option>
                  {meta?.bulls.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nickname} ({b.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Примечание</span>
                <input
                  className="input"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <label className="form-field" style={{ gridColumn: '1 / -1' }}>
                <span>Причина уточнения (запишется в журнал изменений)</span>
                <input
                  className="input"
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                  placeholder="Например: сверка с племенным свидетельством"
                />
              </label>
            </div>
          )}

          {activeForm === 'insemination' && (
            <div className="form-grid">
              <label className="form-field">
                <span>Дата осеменения *</span>
                <input
                  type="date"
                  className="input"
                  required
                  value={insemDate}
                  onChange={(e) => setInsemDate(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Бык-производитель *</span>
                <select
                  className="select"
                  required
                  value={insemBullId}
                  onChange={(e) => setInsemBullId(e.target.value)}
                >
                  <option value="">Выберите быка...</option>
                  {meta?.bulls.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nickname} ({b.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Как выявили готовность *</span>
                <select
                  className="select"
                  value={detectionMethod}
                  onChange={(e) => setDetectionMethod(e.target.value)}
                >
                  <option value="наблюдение">наблюдение</option>
                  <option value="синхронизация">синхронизация</option>
                </select>
              </label>
              <label className="form-field">
                <span>Техник</span>
                <input
                  className="input"
                  value={technician}
                  onChange={(e) => setTechnician(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Дата УЗИ (если проведено)</span>
                <input
                  type="date"
                  className="input"
                  value={uziDate}
                  onChange={(e) => setUziDate(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Результат УЗИ</span>
                <select
                  className="select"
                  value={uziResult}
                  onChange={(e) => setUziResult(e.target.value)}
                >
                  <option value="">Не внесено</option>
                  <option value="стельная">стельная</option>
                  <option value="яловая">яловая</option>
                </select>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                <input
                  type="checkbox"
                  checked={sexedSemen}
                  onChange={(e) => setSexedSemen(e.target.checked)}
                />
                Семя с заданным полом
              </label>
            </div>
          )}

          {activeForm === 'movement' && (
            <div className="form-grid">
              <label className="form-field">
                <span>Дата перемещения *</span>
                <input
                  type="date"
                  className="input"
                  required
                  value={moveDate}
                  onChange={(e) => setMoveDate(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Откуда</span>
                <input
                  className="input"
                  value={fromGroup}
                  onChange={(e) => setFromGroup(e.target.value)}
                  placeholder="Текущая группа"
                />
              </label>
              <label className="form-field">
                <span>Куда (новая группа) *</span>
                <select
                  className="select"
                  required
                  value={toGroup}
                  onChange={(e) => setToGroup(e.target.value)}
                >
                  <option value="">Выберите группу...</option>
                  {meta?.groups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>Основание</span>
                <input
                  className="input"
                  value={moveReason}
                  onChange={(e) => setMoveReason(e.target.value)}
                  placeholder="по удою / запуск / лечение / перевод..."
                />
              </label>
            </div>
          )}

          {activeForm === 'vet_treatment' && (
            <div className="form-grid">
              <label className="form-field">
                <span>Дата осмотра / лечения *</span>
                <input
                  type="date"
                  className="input"
                  required
                  value={vtDate}
                  onChange={(e) => setVtDate(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Диагноз (вводит ветврач) *</span>
                <input
                  className="input"
                  required
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  placeholder="Например: Мастит клинический"
                />
              </label>
              <label className="form-field">
                <span>Препарат *</span>
                <input
                  className="input"
                  required
                  value={drug}
                  onChange={(e) => setDrug(e.target.value)}
                  placeholder="Например: Мастиет форте"
                />
              </label>
              <label className="form-field">
                <span>Доза</span>
                <input
                  className="input"
                  value={dose}
                  onChange={(e) => setDose(e.target.value)}
                  placeholder="1 шприц / 40 мл"
                />
              </label>
              <label className="form-field">
                <span>Способ введения</span>
                <select className="select" value={route} onChange={(e) => setRoute(e.target.value)}>
                  <option value="в/м">в/м</option>
                  <option value="в/в">в/в</option>
                  <option value="интрацистернально">интрацистернально</option>
                  <option value="перорально">перорально</option>
                  <option value="местно">местно</option>
                </select>
              </label>
              <label className="form-field">
                <span>Курс, дн.</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  className="input"
                  value={courseDays}
                  onChange={(e) => setCourseDays(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Ожидание по молоку, дн.</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  className="input"
                  value={withdrawalDays}
                  onChange={(e) => setWithdrawalDays(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Ветврач</span>
                <input
                  className="input"
                  value={vetName}
                  onChange={(e) => setVetName(e.target.value)}
                />
              </label>
            </div>
          )}

          {activeForm === 'vet_event' && (
            <div className="form-grid">
              <label className="form-field">
                <span>Дата мероприятия *</span>
                <input
                  type="date"
                  className="input"
                  required
                  value={veDate}
                  onChange={(e) => setVeDate(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Мероприятие *</span>
                <input
                  className="input"
                  required
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  placeholder="Вакцинация против ящура / Исследование на бруцеллёз"
                />
              </label>
              <label className="form-field">
                <span>Препарат / метод *</span>
                <input
                  className="input"
                  required
                  value={methodOrDrug}
                  onChange={(e) => setMethodOrDrug(e.target.value)}
                  placeholder="Вакцина / ППД-туберкулин / РБП..."
                />
              </label>
              <label className="form-field">
                <span>Серия</span>
                <input
                  className="input"
                  value={batchSeries}
                  onChange={(e) => setBatchSeries(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Результат (для исследований)</span>
                <select
                  className="select"
                  value={veResult}
                  onChange={(e) => setVeResult(e.target.value)}
                >
                  <option value="">Не применимо / не указан</option>
                  <option value="отрицательно">отрицательно</option>
                  <option value="положительно">положительно</option>
                </select>
              </label>
            </div>
          )}

          {activeForm === 'calving' && (
            <div className="form-grid">
              <label className="form-field">
                <span>Дата отёла *</span>
                <input
                  type="date"
                  className="input"
                  required
                  value={calvDate}
                  onChange={(e) => setCalvDate(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>№ лактации *</span>
                <input
                  type="number"
                  min={1}
                  max={15}
                  required
                  className="input"
                  value={lactationNumber}
                  onChange={(e) => setLactationNumber(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Ход отёла *</span>
                <select
                  className="select"
                  value={calvingEase}
                  onChange={(e) => setCalvingEase(e.target.value)}
                >
                  <option value="лёгкий">лёгкий</option>
                  <option value="с помощью">с помощью</option>
                  <option value="тяжёлый">тяжёлый</option>
                </select>
              </label>
              <label className="form-field">
                <span>Пол телёнка *</span>
                <select
                  className="select"
                  value={calfSex}
                  onChange={(e) => setCalfSex(e.target.value)}
                >
                  <option value="тёлочка">тёлочка</option>
                  <option value="бычок">бычок</option>
                </select>
              </label>
              <label className="form-field">
                <span>Вес телёнка, кг</span>
                <input
                  type="number"
                  step="0.1"
                  min={5}
                  max={100}
                  className="input"
                  value={calfWeight}
                  onChange={(e) => setCalfWeight(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Инв. № телёнка</span>
                <input
                  className="input"
                  value={calfInvRaw}
                  onChange={(e) => setCalfInvRaw(e.target.value)}
                />
              </label>
              <label className="form-field" style={{ gridColumn: '1 / -1' }}>
                <span>Примечание</span>
                <input
                  className="input"
                  value={calvNote}
                  onChange={(e) => setCalvNote(e.target.value)}
                />
              </label>
            </div>
          )}

          {activeForm === 'milk_test' && (
            <div className="form-grid">
              <label className="form-field">
                <span>Дата контрольной дойки *</span>
                <input
                  type="date"
                  className="input"
                  required
                  value={milkDate}
                  onChange={(e) => setMilkDate(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Удой за сутки, кг *</span>
                <input
                  type="number"
                  step="0.1"
                  min={0.1}
                  max={120}
                  required
                  className="input"
                  value={milkKg}
                  onChange={(e) => setMilkKg(e.target.value)}
                  placeholder="Например: 28.5"
                />
              </label>
              <label className="form-field">
                <span>Жир, %</span>
                <input
                  type="number"
                  step="0.01"
                  min={1}
                  max={12}
                  className="input"
                  value={fatPct}
                  onChange={(e) => setFatPct(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Белок, %</span>
                <input
                  type="number"
                  step="0.01"
                  min={1}
                  max={10}
                  className="input"
                  value={proteinPct}
                  onChange={(e) => setProteinPct(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>SCC (тыс./мл)</span>
                <input
                  type="number"
                  min={0}
                  max={20000}
                  className="input"
                  value={scc}
                  onChange={(e) => setScc(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>DIM (дней доения)</span>
                <input
                  type="number"
                  min={0}
                  max={1500}
                  className="input"
                  value={dim}
                  onChange={(e) => setDim(e.target.value)}
                />
              </label>
            </div>
          )}

          <div className="toolbar" style={{ marginTop: 14 }}>
            <button type="submit" className="btn" disabled={submitting}>
              {submitting ? 'Сохранение...' : 'Сохранить запись'}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={submitting}
              onClick={() => {
                setActiveForm(null);
                setFormError(null);
              }}
            >
              Отмена
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
