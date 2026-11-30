import { Router } from 'express';
import { getDb } from '../db/connection.js';
import {
  addDaysToIso,
  canonicalizeGroup,
  canonicalizeVetResult,
  canonicalizeDiagnosis,
  normalizeInzh,
} from '../import/normalizers.js';
import { DEMO_ROLES, requireRole } from '../middleware/demoRole.js';

export const eventsRouter = Router();

const CANONICAL_GROUPS = [
  'Профилакторий',
  'Телята до 3 мес',
  'Тёлки 3-6 мес.',
  'Тёлки 6-12 мес.',
  'Тёлки случного возраста',
  'Нетели',
  'Родильное',
  'Новотельные',
  'Раздой',
  'Дойное 1',
  'Дойное 2',
  'Сухостой',
  'Госпиталь',
  'Карантин',
];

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

function optionalNumber(
  value: unknown,
  fieldLabel: string,
  min: number,
  max: number,
  integerOnly = false
): { value: number | null; error?: string } {
  if (value === undefined || value === null || value === '') {
    return { value: null };
  }
  const normalized = typeof value === 'string' ? value.trim().replace(',', '.') : value;
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { value: null, error: `Поле «${fieldLabel}» должно быть числом.` };
  }
  if (integerOnly && !Number.isInteger(num)) {
    return { value: null, error: `Поле «${fieldLabel}» должно быть целым числом.` };
  }
  if (num < min || num > max) {
    return { value: null, error: `Поле «${fieldLabel}» должно быть в диапазоне от ${min} до ${max}.` };
  }
  return { value: num };
}

function parseAnimalId(raw: string | string[] | undefined): number | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const id = Number(val);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function isVaccinationName(name: string | null): boolean {
  return Boolean(name && /вакцин/i.test(name));
}

function getAnimalBrief(animalId: number) {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, inv_number_raw, inzh_raw, nickname, status_canonical, group_raw, group_canonical,
              origin, origin_country_number, arrival_date, mother_animal_id, mother_raw, father_bull_id, father_raw, note
       FROM animals WHERE id = ?`
    )
    .get(animalId) as
    | {
        id: number;
        inv_number_raw: string | null;
        inzh_raw: string | null;
        nickname: string | null;
        status_canonical: string | null;
        group_raw: string | null;
        group_canonical: string | null;
        origin: string | null;
        origin_country_number: string | null;
        arrival_date: string | null;
        mother_animal_id: number | null;
        mother_raw: string | null;
        father_bull_id: number | null;
        father_raw: string | null;
        note: string | null;
      }
    | undefined;
}

function animalLabel(a: { inv_number_raw: string | null; inzh_raw: string | null; nickname: string | null }): string {
  const parts: string[] = [];
  if (a.inv_number_raw) parts.push(`инв. № ${a.inv_number_raw}`);
  if (a.inzh_raw) parts.push(a.inzh_raw);
  if (a.nickname) parts.push(a.nickname);
  return parts.join(' / ') || 'животное';
}

eventsRouter.get('/meta', (_req, res) => {
  const db = getDb();
  const bulls = db
    .prepare('SELECT id, code, nickname, breed, supplier, country FROM bulls ORDER BY nickname')
    .all();

  res.json({
    ok: true,
    roles: DEMO_ROLES,
    bulls,
    groups: CANONICAL_GROUPS,
  });
});

// 1. Зоотехник: уточнение происхождения
eventsRouter.patch(
  '/animals/:id/origin',
  requireRole(['zootechnician'], 'Уточнение сведений о происхождении'),
  (req, res) => {
    const animalId = parseAnimalId(req.params.id);
    if (!animalId) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного.' });
      return;
    }

    const db = getDb();
    const existing = getAnimalBrief(animalId);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Животное не найдено.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const origin = optionalText(body.origin);
    const originCountryNumber = optionalText(body.originCountryNumber);
    const arrivalDateRaw = optionalText(body.arrivalDate);
    const motherRawInput = optionalText(body.motherRaw);
    const fatherBullIdRaw = body.fatherBullId;
    const fatherRawInput = optionalText(body.fatherRaw);
    const note = optionalText(body.note);
    const changeReason = optionalText(body.changeReason);

    if (arrivalDateRaw && !isValidIsoDate(arrivalDateRaw)) {
      res.status(400).json({ ok: false, error: 'Дата поступления должна быть в формате ГГГГ-ММ-ДД.' });
      return;
    }

    let fatherBullId: number | null = existing.father_bull_id;
    let fatherRaw: string | null = existing.father_raw;
    if (fatherBullIdRaw !== undefined && fatherBullIdRaw !== null && fatherBullIdRaw !== '') {
      const bid = Number(fatherBullIdRaw);
      const bull = db
        .prepare('SELECT id, code, nickname FROM bulls WHERE id = ?')
        .get(bid) as { id: number; code: string; nickname: string } | undefined;
      if (!bull) {
        res.status(400).json({ ok: false, error: 'Выбранный бык-отец не найден в справочнике.' });
        return;
      }
      fatherBullId = bull.id;
      fatherRaw = `${bull.nickname} (${bull.code})`;
    } else if (fatherRawInput !== null) {
      fatherRaw = fatherRawInput;
    }

    let motherAnimalId: number | null = existing.mother_animal_id;
    let motherRaw: string | null = existing.mother_raw;
    if (motherRawInput !== null) {
      motherRaw = motherRawInput;
      const inzhNorm = normalizeInzh(motherRawInput).norm;
      const byInzh = inzhNorm
        ? (db
            .prepare('SELECT id FROM animals WHERE inzh_norm = ? AND id != ?')
            .all(inzhNorm, animalId) as Array<{ id: number }>)
        : [];
      if (byInzh.length === 1) {
        motherAnimalId = byInzh[0].id;
      } else {
        const byInv = db
          .prepare('SELECT id FROM animals WHERE inv_number_raw = ? AND id != ?')
          .all(motherRawInput, animalId) as Array<{ id: number }>;
        motherAnimalId = byInv.length === 1 ? byInv[0].id : null;
      }
    }

    const before = {
      origin: existing.origin,
      originCountryNumber: existing.origin_country_number,
      arrivalDate: existing.arrival_date,
      motherAnimalId: existing.mother_animal_id,
      motherRaw: existing.mother_raw,
      fatherBullId: existing.father_bull_id,
      fatherRaw: existing.father_raw,
      note: existing.note,
    };
    const after = {
      origin: origin ?? existing.origin,
      originCountryNumber: originCountryNumber ?? existing.origin_country_number,
      arrivalDate: arrivalDateRaw ?? existing.arrival_date,
      motherAnimalId,
      motherRaw,
      fatherBullId,
      fatherRaw,
      note: note ?? existing.note,
    };

    const actor = req.demoActor!;
    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      db.prepare(
        `UPDATE animals
         SET origin = ?, origin_country_number = ?, arrival_date = ?,
             mother_animal_id = ?, mother_raw = ?,
             father_bull_id = ?, father_raw = ?, note = ?
         WHERE id = ?`
      ).run(
        after.origin,
        after.originCountryNumber,
        after.arrivalDate,
        after.motherAnimalId,
        after.motherRaw,
        after.fatherBullId,
        after.fatherRaw,
        after.note,
        animalId
      );

      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        actor.userName,
        actor.roleLabel,
        animalId,
        'update_origin',
        'origin',
        `Уточнено происхождение для ${animalLabel(existing)}${changeReason ? ` (${changeReason})` : ''}`,
        JSON.stringify({ before, after, changeReason })
      );

      db.exec('COMMIT');
      inTx = false;
      res.json({ ok: true });
    } catch (err) {
      if (inTx) db.exec('ROLLBACK');
      throw err;
    }
  }
);

// 2. Зоотехник: осеменение
eventsRouter.post(
  '/animals/:id/inseminations',
  requireRole(['zootechnician'], 'Добавление осеменения'),
  (req, res) => {
    const animalId = parseAnimalId(req.params.id);
    if (!animalId) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного.' });
      return;
    }
    const db = getDb();
    const animal = getAnimalBrief(animalId);
    if (!animal) {
      res.status(404).json({ ok: false, error: 'Животное не найдено.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const eventDate = optionalText(body.eventDate);
    if (!isValidIsoDate(eventDate)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату осеменения (ГГГГ-ММ-ДД).' });
      return;
    }

    const detectionMethod = optionalText(body.detectionMethod);
    if (!detectionMethod) {
      res.status(400).json({ ok: false, error: 'Укажите способ выявления готовности.' });
      return;
    }

    const bullIdNum = Number(body.bullId);
    let bullId: number | null = null;
    let bullRaw: string | null = optionalText(body.bullRaw);
    if (Number.isInteger(bullIdNum) && bullIdNum > 0) {
      const bull = db
        .prepare('SELECT id, code, nickname FROM bulls WHERE id = ?')
        .get(bullIdNum) as { id: number; code: string; nickname: string } | undefined;
      if (!bull) {
        res.status(400).json({ ok: false, error: 'Выбранный бык не найден в справочнике.' });
        return;
      }
      bullId = bull.id;
      bullRaw = `${bull.nickname} ${bull.code}`;
    }
    if (!bullRaw) {
      res.status(400).json({ ok: false, error: 'Выберите быка-производителя.' });
      return;
    }

    const ultrasoundDate = optionalText(body.ultrasoundDate);
    const ultrasoundResult = optionalText(body.ultrasoundResult);
    if (ultrasoundDate && !isValidIsoDate(ultrasoundDate)) {
      res.status(400).json({ ok: false, error: 'Некорректная дата УЗИ (ГГГГ-ММ-ДД).' });
      return;
    }
    if (ultrasoundDate && ultrasoundDate < eventDate) {
      res.status(400).json({ ok: false, error: 'Дата УЗИ не может быть раньше даты осеменения.' });
      return;
    }

    const sexedSemen = body.sexedSemen === true || body.sexedSemen === 'да' ? 'да' : null;
    const actor = req.demoActor!;
    const technician = optionalText(body.technician) ?? actor.userName;

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO inseminations (
             animal_id, inv_number_raw, event_date, event_date_raw,
             bull_id, bull_raw, sexed_semen, technician, detection_method,
             ultrasound_date, ultrasound_date_raw, ultrasound_result,
             match_status, source_row
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', NULL)`
        )
        .run(
          animalId,
          animal.inv_number_raw,
          eventDate,
          eventDate,
          bullId,
          bullRaw,
          sexedSemen,
          technician,
          detectionMethod,
          ultrasoundDate,
          ultrasoundDate,
          ultrasoundResult
        );

      const newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        actor.userName,
        actor.roleLabel,
        animalId,
        'create_insemination',
        'insemination',
        `Добавлено осеменение от ${eventDate} (бык: ${bullRaw}) для ${animalLabel(animal)}`,
        JSON.stringify({ id: newId, eventDate, bullRaw, detectionMethod, sexedSemen, ultrasoundDate, ultrasoundResult })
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

// 3. Зоотехник: перемещение между группами
eventsRouter.post(
  '/animals/:id/movements',
  requireRole(['zootechnician'], 'Добавление перемещения'),
  (req, res) => {
    const animalId = parseAnimalId(req.params.id);
    if (!animalId) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного.' });
      return;
    }
    const db = getDb();
    const animal = getAnimalBrief(animalId);
    if (!animal) {
      res.status(404).json({ ok: false, error: 'Животное не найдено.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const eventDate = optionalText(body.eventDate);
    if (!isValidIsoDate(eventDate)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату перемещения (ГГГГ-ММ-ДД).' });
      return;
    }

    const toGroupRaw = optionalText(body.toGroup);
    if (!toGroupRaw) {
      res.status(400).json({ ok: false, error: 'Укажите целевую группу («Куда»).' });
      return;
    }

    const fromGroupRaw = optionalText(body.fromGroup) ?? animal.group_raw;
    const fromGroupCanonical = fromGroupRaw ? canonicalizeGroup(fromGroupRaw) : null;
    const toGroupCanonical = canonicalizeGroup(toGroupRaw);
    const reason = optionalText(body.reason);
    const actor = req.demoActor!;

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO movements (
             animal_id, inv_number_raw, event_date, event_date_raw,
             from_group_raw, from_group_canonical,
             to_group_raw, to_group_canonical, reason,
             match_status, source_row
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', NULL)`
        )
        .run(
          animalId,
          animal.inv_number_raw,
          eventDate,
          eventDate,
          fromGroupRaw,
          fromGroupCanonical,
          toGroupRaw,
          toGroupCanonical,
          reason
        );

      const newId = Number(ins.lastInsertRowid);
      const latestMove = db
        .prepare(
          `SELECT MAX(event_date) as max_date FROM movements WHERE animal_id = ?`
        )
        .get(animalId) as { max_date: string | null };

      let registryGroupUpdated = false;
      if (animal.status_canonical === 'в стаде' && (!latestMove.max_date || eventDate >= latestMove.max_date)) {
        db.prepare(`UPDATE animals SET group_raw = ?, group_canonical = ? WHERE id = ?`).run(
          toGroupRaw,
          toGroupCanonical,
          animalId
        );
        registryGroupUpdated = true;
      }

      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        actor.userName,
        actor.roleLabel,
        animalId,
        'create_movement',
        'movement',
        `Перемещение ${fromGroupRaw ?? '—'} → ${toGroupRaw} (${eventDate}) для ${animalLabel(animal)}`,
        JSON.stringify({
          id: newId,
          eventDate,
          beforeGroup: animal.group_raw,
          afterGroup: toGroupRaw,
          reason,
          registryGroupUpdated,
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

// 4. Ветеринар: заболевание и лечение
eventsRouter.post(
  '/animals/:id/vet-treatments',
  requireRole(['veterinarian'], 'Внесение диагноза и лечения'),
  (req, res) => {
    const animalId = parseAnimalId(req.params.id);
    if (!animalId) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного.' });
      return;
    }
    const db = getDb();
    const animal = getAnimalBrief(animalId);
    if (!animal) {
      res.status(404).json({ ok: false, error: 'Животное не найдено.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const eventDate = optionalText(body.eventDate);
    if (!isValidIsoDate(eventDate)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату лечения (ГГГГ-ММ-ДД).' });
      return;
    }

    const diagnosisRaw = optionalText(body.diagnosis);
    if (!diagnosisRaw) {
      res.status(400).json({ ok: false, error: 'Поле «Диагноз» обязательно.' });
      return;
    }
    const drug = optionalText(body.drug);
    if (!drug) {
      res.status(400).json({ ok: false, error: 'Поле «Препарат» обязательно.' });
      return;
    }

    const courseCheck = optionalNumber(body.courseDays, 'Курс, дн.', 1, 60, true);
    if (courseCheck.error) {
      res.status(400).json({ ok: false, error: courseCheck.error });
      return;
    }
    const waitCheck = optionalNumber(body.milkWithdrawalDays, 'Ожидание по молоку, дн.', 0, 60, true);
    if (waitCheck.error) {
      res.status(400).json({ ok: false, error: waitCheck.error });
      return;
    }

    const dose = optionalText(body.dose);
    const route = optionalText(body.route);
    const actor = req.demoActor!;
    const vetName = optionalText(body.vetName) ?? actor.userName;

    let withdrawalUntil: string | null = null;
    if (
      waitCheck.value !== null &&
      waitCheck.value > 0 &&
      courseCheck.value !== null &&
      courseCheck.value >= 1
    ) {
      withdrawalUntil = addDaysToIso(eventDate, (courseCheck.value - 1) + waitCheck.value);
    }

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO vet_treatments (
             animal_id, animal_raw, event_date, event_date_raw,
             diagnosis_raw, diagnosis_canonical, drug, dose, route,
             course_days, milk_withdrawal_days, milk_withdrawal_until,
             vet_name, match_status, source_row
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', NULL)`
        )
        .run(
          animalId,
          animal.inv_number_raw ?? animal.inzh_raw,
          eventDate,
          eventDate,
          diagnosisRaw,
          canonicalizeDiagnosis(diagnosisRaw),
          drug,
          dose,
          route,
          courseCheck.value,
          waitCheck.value,
          withdrawalUntil,
          vetName
        );

      const newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        actor.userName,
        actor.roleLabel,
        animalId,
        'create_vet_treatment',
        'vet_treatment',
        `Запись лечения от ${eventDate}: ${diagnosisRaw} (${drug}) для ${animalLabel(animal)}`,
        JSON.stringify({
          id: newId,
          eventDate,
          diagnosisRaw,
          drug,
          dose,
          route,
          courseDays: courseCheck.value,
          milkWithdrawalDays: waitCheck.value,
          withdrawalUntil,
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

// 5. Ветеринар: вакцинация / плановое ветмероприятие
eventsRouter.post(
  '/animals/:id/vet-events',
  requireRole(['veterinarian'], 'Внесение вакцинации / ветмероприятия'),
  (req, res) => {
    const animalId = parseAnimalId(req.params.id);
    if (!animalId) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного.' });
      return;
    }
    const db = getDb();
    const animal = getAnimalBrief(animalId);
    if (!animal) {
      res.status(404).json({ ok: false, error: 'Животное не найдено.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const eventDate = optionalText(body.eventDate);
    if (!isValidIsoDate(eventDate)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату мероприятия (ГГГГ-ММ-ДД).' });
      return;
    }

    const eventName = optionalText(body.eventName);
    if (!eventName) {
      res.status(400).json({ ok: false, error: 'Поле «Мероприятие» обязательно.' });
      return;
    }
    const methodOrDrug = optionalText(body.methodOrDrug);
    if (!methodOrDrug) {
      res.status(400).json({ ok: false, error: 'Поле «Препарат / метод» обязательно.' });
      return;
    }

    const batchSeries = optionalText(body.batchSeries);
    const resultRaw = optionalText(body.result);
    const resultCanonical = resultRaw ? canonicalizeVetResult(resultRaw) : null;
    const inzhNorm = animal.inzh_raw ? normalizeInzh(animal.inzh_raw).norm : null;
    const actor = req.demoActor!;
    const performedBy = optionalText(body.performedBy) ?? actor.userName;
    const eventKind = isVaccinationName(eventName) ? 'vaccination' : 'diagnostic';

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO vet_events (
             animal_id, inzh_raw, inzh_norm, event_date, event_date_raw,
             event_name, method_or_drug, batch_series, result_raw,
             result_canonical, event_kind, performed_by, match_status, source_row
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', NULL)`
        )
        .run(
          animalId,
          animal.inzh_raw,
          inzhNorm,
          eventDate,
          eventDate,
          eventName,
          methodOrDrug,
          batchSeries,
          resultRaw,
          resultCanonical,
          eventKind,
          performedBy
        );

      const newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        actor.userName,
        actor.roleLabel,
        animalId,
        'create_vet_event',
        'vet_event',
        `Ветмероприятие от ${eventDate}: ${eventName} (${methodOrDrug}) для ${animalLabel(animal)}`,
        JSON.stringify({ id: newId, eventDate, eventName, methodOrDrug, batchSeries, resultRaw, performedBy })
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

// 5б. Ветеринар: регистрация вакцинации (с датой следующей вакцинации и наблюдением)
eventsRouter.post(
  '/animals/:id/vaccinations',
  requireRole(['veterinarian'], 'Регистрация вакцинации'),
  (req, res) => {
    const animalId = parseAnimalId(req.params.id);
    if (!animalId) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного.' });
      return;
    }
    const db = getDb();
    const animal = getAnimalBrief(animalId);
    if (!animal) {
      res.status(404).json({ ok: false, error: 'Животное не найдено.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const eventDate = optionalText(body.eventDate);
    if (!isValidIsoDate(eventDate)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату вакцинации (ГГГГ-ММ-ДД).' });
      return;
    }

    const vaccineName = optionalText(body.vaccineName);
    if (!vaccineName) {
      res.status(400).json({ ok: false, error: 'Поле «Название вакцины» обязательно.' });
      return;
    }

    const performedBy = optionalText(body.performedBy);
    if (!performedBy) {
      res.status(400).json({ ok: false, error: 'Поле «Кто провёл» обязательно.' });
      return;
    }

    const customEventName = optionalText(body.eventName);
    const resolvedEventName = customEventName
      ? isVaccinationName(customEventName)
        ? customEventName
        : `Вакцинация: ${customEventName}`
      : `Вакцинация: ${vaccineName}`;

    const batchSeries = optionalText(body.batchSeries);
    const notes = optionalText(body.notes);

    const nextVaccinationDate = optionalText(body.nextVaccinationDate);
    if (nextVaccinationDate && !isValidIsoDate(nextVaccinationDate)) {
      res.status(400).json({
        ok: false,
        error: 'Дата следующей вакцинации должна быть в формате ГГГГ-ММ-ДД.',
      });
      return;
    }
    if (nextVaccinationDate && nextVaccinationDate < eventDate) {
      res.status(400).json({
        ok: false,
        error: 'Дата следующей вакцинации не может быть раньше даты проведения вакцинации.',
      });
      return;
    }

    const reactionObservation = optionalText(body.reactionObservation);
    const reactionObservedDate = optionalText(body.reactionObservedDate);
    if (reactionObservation && !reactionObservedDate) {
      res.status(400).json({
        ok: false,
        error: 'Укажите дату наблюдения за реакцией животного.',
      });
      return;
    }
    if (reactionObservedDate && !reactionObservation) {
      res.status(400).json({
        ok: false,
        error: 'Укажите описание наблюдаемого состояния животного.',
      });
      return;
    }
    if (reactionObservedDate && !isValidIsoDate(reactionObservedDate)) {
      res.status(400).json({
        ok: false,
        error: 'Дата наблюдения должна быть в формате ГГГГ-ММ-ДД.',
      });
      return;
    }
    if (reactionObservedDate && reactionObservedDate < eventDate) {
      res.status(400).json({
        ok: false,
        error: 'Дата наблюдения не может быть раньше даты вакцинации.',
      });
      return;
    }

    const inzhNorm = animal.inzh_raw ? normalizeInzh(animal.inzh_raw).norm : null;
    const actor = req.demoActor!;

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO vet_events (
             animal_id, inzh_raw, inzh_norm, event_date, event_date_raw,
             event_name, method_or_drug, batch_series, result_raw, result_canonical,
             event_kind, performed_by, next_vaccination_date, notes,
             reaction_observation, reaction_observed_date, match_status, source_row
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'vaccination', ?, ?, ?, ?, ?, 'manual', NULL)`
        )
        .run(
          animalId,
          animal.inzh_raw,
          inzhNorm,
          eventDate,
          eventDate,
          resolvedEventName,
          vaccineName,
          batchSeries,
          performedBy,
          nextVaccinationDate,
          notes,
          reactionObservation,
          reactionObservedDate
        );

      const newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        actor.userName,
        actor.roleLabel,
        animalId,
        'create_vaccination',
        'vaccination',
        `Вакцинация от ${eventDate}: ${vaccineName} (провёл: ${performedBy}) для ${animalLabel(animal)}`,
        JSON.stringify({
          id: newId,
          eventDate,
          vaccineName,
          eventName: resolvedEventName,
          performedBy,
          batchSeries,
          nextVaccinationDate,
          notes,
          reactionObservation,
          reactionObservedDate,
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

// 5в. Ветеринар: запись или обновление наблюдения после вакцинации
eventsRouter.patch(
  '/animals/:id/vaccinations/:eventId/observation',
  requireRole(['veterinarian'], 'Фиксация наблюдения после вакцинации'),
  (req, res) => {
    const animalId = parseAnimalId(req.params.id);
    const eventId = parseAnimalId(req.params.eventId);
    if (!animalId || !eventId) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного или записи.' });
      return;
    }

    const db = getDb();
    const animal = getAnimalBrief(animalId);
    if (!animal) {
      res.status(404).json({ ok: false, error: 'Животное не найдено.' });
      return;
    }

    const existing = db
      .prepare(
        `SELECT id, animal_id, event_date, event_name, method_or_drug, event_kind,
                reaction_observation, reaction_observed_date
         FROM vet_events
         WHERE id = ? AND animal_id = ?`
      )
      .get(eventId, animalId) as
      | {
          id: number;
          animal_id: number;
          event_date: string | null;
          event_name: string | null;
          method_or_drug: string | null;
          event_kind: string | null;
          reaction_observation: string | null;
          reaction_observed_date: string | null;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ ok: false, error: 'Запись о вакцинации не найдена.' });
      return;
    }

    if (existing.event_kind !== 'vaccination' && !isVaccinationName(existing.event_name)) {
      res.status(400).json({
        ok: false,
        error: 'Наблюдение после вакцинации можно прикрепить только к записи о вакцинации.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const reactionObservation = optionalText(body.reactionObservation);
    if (!reactionObservation) {
      res.status(400).json({ ok: false, error: 'Укажите описание наблюдения после вакцинации.' });
      return;
    }

    const reactionObservedDate = optionalText(body.reactionObservedDate);
    if (!isValidIsoDate(reactionObservedDate)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату наблюдения (ГГГГ-ММ-ДД).' });
      return;
    }

    if (existing.event_date && isValidIsoDate(existing.event_date) && reactionObservedDate < existing.event_date) {
      res.status(400).json({
        ok: false,
        error: `Дата наблюдения (${reactionObservedDate}) не может быть раньше даты вакцинации (${existing.event_date}).`,
      });
      return;
    }

    const actor = req.demoActor!;
    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      db.prepare(
        `UPDATE vet_events
         SET reaction_observation = ?, reaction_observed_date = ?
         WHERE id = ? AND animal_id = ?`
      ).run(reactionObservation, reactionObservedDate, eventId, animalId);

      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        actor.userName,
        actor.roleLabel,
        animalId,
        'update_vaccination_observation',
        'vaccination',
        `Зафиксировано наблюдение от ${reactionObservedDate} после вакцинации (${existing.method_or_drug ?? existing.event_name ?? 'вакцинация'}) для ${animalLabel(animal)}`,
        JSON.stringify({
          id: eventId,
          before: {
            reactionObservation: existing.reaction_observation,
            reactionObservedDate: existing.reaction_observed_date,
          },
          after: {
            reactionObservation,
            reactionObservedDate,
          },
        })
      );

      db.exec('COMMIT');
      inTx = false;
      res.json({ ok: true, id: eventId });
    } catch (err) {
      if (inTx) db.exec('ROLLBACK');
      throw err;
    }
  }
);

// 6. Оператор: регистрация отёла
eventsRouter.post(
  '/animals/:id/calvings',
  requireRole(['operator'], 'Регистрация отёла'),
  (req, res) => {
    const animalId = parseAnimalId(req.params.id);
    if (!animalId) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного.' });
      return;
    }
    const db = getDb();
    const animal = getAnimalBrief(animalId);
    if (!animal) {
      res.status(404).json({ ok: false, error: 'Животное не найдено.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const calvingDate = optionalText(body.calvingDate);
    if (!isValidIsoDate(calvingDate)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату отёла (ГГГГ-ММ-ДД).' });
      return;
    }

    const lactCheck = optionalNumber(body.lactationNumber, '№ лактации', 1, 15, true);
    if (lactCheck.error || lactCheck.value === null) {
      res.status(400).json({
        ok: false,
        error: lactCheck.error ?? 'Укажите корректный № лактации (целое число от 1).',
      });
      return;
    }

    const calvingEase = optionalText(body.calvingEase);
    if (!calvingEase) {
      res.status(400).json({ ok: false, error: 'Укажите ход отёла.' });
      return;
    }

    const calfSex = optionalText(body.calfSex);
    if (!calfSex) {
      res.status(400).json({ ok: false, error: 'Укажите пол телёнка.' });
      return;
    }

    const weightCheck = optionalNumber(body.calfWeightKg, 'Вес телёнка, кг', 5, 100, false);
    if (weightCheck.error) {
      res.status(400).json({ ok: false, error: weightCheck.error });
      return;
    }

    const calfInvRaw = optionalText(body.calfInvRaw);
    const note = optionalText(body.note);
    const actor = req.demoActor!;

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO calvings (
             cow_animal_id, cow_inv_raw, calving_date, calving_date_raw,
             lactation_number, calving_ease, calf_sex_raw,
             calf_weight_kg, calf_weight_raw, calf_animal_id, calf_inv_raw, note,
             match_status, source_row
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'manual', NULL)`
        )
        .run(
          animalId,
          animal.inv_number_raw,
          calvingDate,
          calvingDate,
          lactCheck.value,
          calvingEase,
          calfSex,
          weightCheck.value,
          weightCheck.value !== null ? String(weightCheck.value) : null,
          calfInvRaw,
          note
        );

      const newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        actor.userName,
        actor.roleLabel,
        animalId,
        'create_calving',
        'calving',
        `Зарегистрирован отёл от ${calvingDate} (лакт. № ${lactCheck.value}, ${calfSex}) для ${animalLabel(animal)}`,
        JSON.stringify({
          id: newId,
          calvingDate,
          lactationNumber: lactCheck.value,
          calvingEase,
          calfSex,
          calfWeightKg: weightCheck.value,
          calfInvRaw,
          note,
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

// 7. Оператор: контрольная дойка
eventsRouter.post(
  '/animals/:id/milk-tests',
  requireRole(['operator'], 'Внесение контрольной дойки'),
  (req, res) => {
    const animalId = parseAnimalId(req.params.id);
    if (!animalId) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного.' });
      return;
    }
    const db = getDb();
    const animal = getAnimalBrief(animalId);
    if (!animal) {
      res.status(404).json({ ok: false, error: 'Животное не найдено.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const testDate = optionalText(body.testDate);
    if (!isValidIsoDate(testDate)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату контрольной дойки (ГГГГ-ММ-ДД).' });
      return;
    }

    const milkCheck = optionalNumber(body.milkKg, 'Удой, кг', 0.1, 120, false);
    if (milkCheck.error || milkCheck.value === null) {
      res.status(400).json({ ok: false, error: milkCheck.error ?? 'Укажите суточный удой (кг).' });
      return;
    }

    const fatCheck = optionalNumber(body.fatPct, 'Жир, %', 1, 12, false);
    if (fatCheck.error) {
      res.status(400).json({ ok: false, error: fatCheck.error });
      return;
    }

    const proteinCheck = optionalNumber(body.proteinPct, 'Белок, %', 1, 10, false);
    if (proteinCheck.error) {
      res.status(400).json({ ok: false, error: proteinCheck.error });
      return;
    }

    const sccCheck = optionalNumber(body.scc, 'SCC (тыс./мл)', 0, 20000, true);
    if (sccCheck.error) {
      res.status(400).json({ ok: false, error: sccCheck.error });
      return;
    }

    const dimCheck = optionalNumber(body.dim, 'DIM (дней доения)', 0, 1500, true);
    if (dimCheck.error) {
      res.status(400).json({ ok: false, error: dimCheck.error });
      return;
    }

    const lastCalving = db
      .prepare(
        `SELECT lactation_number FROM calvings
         WHERE cow_animal_id = ? AND calving_date <= ?
         ORDER BY calving_date DESC, id DESC LIMIT 1`
      )
      .get(animalId, testDate) as { lactation_number: number | null } | undefined;

    const actor = req.demoActor!;
    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO milk_tests (
             animal_id, animal_inv_raw, test_date, test_date_raw,
             milk_kg, milk_raw, fat_pct, protein_pct, scc, dim,
             lactation_number, match_status, source_row
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', NULL)`
        )
        .run(
          animalId,
          animal.inv_number_raw,
          testDate,
          testDate,
          milkCheck.value,
          String(milkCheck.value),
          fatCheck.value,
          proteinCheck.value,
          sccCheck.value,
          dimCheck.value,
          lastCalving?.lactation_number ?? null
        );

      const newId = Number(ins.lastInsertRowid);
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        actor.userName,
        actor.roleLabel,
        animalId,
        'create_milk_test',
        'milk_test',
        `Контрольная дойка от ${testDate}: ${milkCheck.value} кг для ${animalLabel(animal)}`,
        JSON.stringify({
          id: newId,
          testDate,
          milkKg: milkCheck.value,
          fatPct: fatCheck.value,
          proteinPct: proteinCheck.value,
          scc: sccCheck.value,
          dim: dimCheck.value,
          lactationNumber: lastCalving?.lactation_number ?? null,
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
