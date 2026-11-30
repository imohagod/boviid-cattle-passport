import { Router } from 'express';
import { getDb } from '../db/connection.js';
import {
  COMPLETENESS_REASONS,
  loadAnimalSummaries,
  matchesAnimalSearch,
  type AnimalSummaryItem,
} from '../services/herdAnalytics.js';

export const animalsRouter = Router();

interface TimelineEvent {
  id: string;
  date: string | null;
  dateRaw: string | null;
  category:
    | 'birth'
    | 'arrival'
    | 'insemination'
    | 'ultrasound'
    | 'calving'
    | 'milk_test'
    | 'vet_treatment'
    | 'vet_event'
    | 'vaccination'
    | 'movement'
    | 'disposal';
  categoryLabel: string;
  title: string;
  details: string;
  sourceSheet: string;
  sourceAuthor: string | null;
  sourceRow: number | null;
}

function buildDisambiguation(
  search: string,
  matches: AnimalSummaryItem[]
): {
  ambiguous: boolean;
  reason: string;
  message: string;
} | null {
  const q = search.trim();
  if (!q || matches.length <= 1) {
    return null;
  }

  const distinctInv = new Set(matches.map((m) => m.invNumberRaw ?? ''));
  const distinctInzh = new Set(matches.map((m) => m.inzhNorm ?? `NONE_${m.id}`));

  if (distinctInv.size === 1 && distinctInzh.size > 1) {
    return {
      ambiguous: true,
      reason: 'reused_inv',
      message: `Инвентарный № «${matches[0].invNumberRaw}» использовался повторно у ${matches.length} разных животных. Выберите нужную карточку по ИНЖ, дате рождения и статусу.`,
    };
  }

  if (distinctInzh.size === 1 && matches.some((m) => m.isDuplicateInzh)) {
    return {
      ambiguous: true,
      reason: 'duplicate_inzh',
      message: `Обнаружены дублирующиеся записи с ИНЖ «${matches[0].inzhRaw}» (${matches.length} строки в Реестре). Они не объединялись автоматически — выберите нужную строку.`,
    };
  }

  const qLower = q.toLowerCase();
  if (matches.some((m) => m.nickname && m.nickname.toLowerCase().includes(qLower))) {
    return {
      ambiguous: true,
      reason: 'shared_nickname',
      message: `По запросу «${q}» найдено ${matches.length} животных (клички на ферме повторяются). Уточните выбор по ИНЖ или инвентарному номеру.`,
    };
  }

  return {
    ambiguous: true,
    reason: 'multiple_matches',
    message: `По запросу «${q}» найдено ${matches.length} записей. Выберите конкретное животное из списка ниже.`,
  };
}

animalsRouter.get('/', (req, res) => {
  const db = getDb();
  const { animals } = loadAnimalSummaries(db);

  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const group = typeof req.query.group === 'string' ? req.query.group.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const sex = typeof req.query.sex === 'string' ? req.query.sex.trim() : '';
  const issue = typeof req.query.issue === 'string' ? req.query.issue.trim() : '';

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 25));

  // Build filter facets from all animals in DB
  const groupSet = new Set<string>();
  const statusSet = new Set<string>();
  const sexSet = new Set<string>();
  for (const a of animals) {
    if (a.groupCanonical) groupSet.add(a.groupCanonical);
    if (a.statusCanonical) statusSet.add(a.statusCanonical);
    if (a.sex) sexSet.add(a.sex);
  }

  const filtered = animals.filter((a) => {
    if (search && !matchesAnimalSearch(a, search)) return false;
    if (group && group !== 'all') {
      if (group === '__none__') {
        if (a.groupCanonical) return false;
      } else if (a.groupCanonical !== group) {
        return false;
      }
    }
    if (status && status !== 'all' && a.statusCanonical !== status) return false;
    if (sex && sex !== 'all' && a.sex !== sex) return false;
    if (issue && issue !== 'all') {
      if (issue === 'any_incomplete') {
        if (!a.hasIncompleteHistory) return false;
      } else if (!a.issueCodes.includes(issue)) {
        return false;
      }
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;
  const items = filtered.slice(offset, offset + pageSize);

  res.json({
    ok: true,
    total,
    page: safePage,
    pageSize,
    totalPages,
    disambiguation: buildDisambiguation(search, filtered),
    facets: {
      groups: Array.from(groupSet).sort((a, b) => a.localeCompare(b, 'ru')),
      statuses: Array.from(statusSet).sort((a, b) => a.localeCompare(b, 'ru')),
      sexes: Array.from(sexSet).sort((a, b) => a.localeCompare(b, 'ru')),
      issues: COMPLETENESS_REASONS.map((r) => ({ code: r.code, label: r.label })),
    },
    items,
  });
});

animalsRouter.get('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ ok: false, error: 'Некорректный идентификатор животного' });
    return;
  }

  const db = getDb();
  const { animals } = loadAnimalSummaries(db);
  const summary = animals.find((a) => a.id === id);

  if (!summary) {
    res.status(404).json({ ok: false, error: 'Животное с таким идентификатором не найдено' });
    return;
  }

  const fullRow = db
    .prepare(
      `SELECT a.*,
              m.id as mother_id, m.inv_number_raw as mother_inv, m.inzh_raw as mother_inzh, m.nickname as mother_nickname, m.status_canonical as mother_status,
              b.id as bull_id, b.code as bull_code, b.nickname as bull_nickname, b.breed as bull_breed, b.supplier as bull_supplier, b.country as bull_country
       FROM animals a
       LEFT JOIN animals m ON m.id = a.mother_animal_id
       LEFT JOIN bulls b ON b.id = a.father_bull_id
       WHERE a.id = ?`
    )
    .get(id) as Record<string, unknown>;

  const offspring = db
    .prepare(
      `SELECT id, inv_number_raw, inzh_raw, nickname, sex, birth_date, status_canonical, group_canonical
       FROM animals
       WHERE mother_animal_id = ?
       ORDER BY birth_date DESC, id DESC`
    )
    .all(id);

  const sameInvAnimals = summary.invNumberRaw
    ? animals
        .filter((a) => a.invNumberRaw === summary.invNumberRaw && a.id !== id)
        .map((a) => ({
          id: a.id,
          invNumberRaw: a.invNumberRaw,
          inzhRaw: a.inzhRaw,
          nickname: a.nickname,
          birthDate: a.birthDate,
          disposalDate: a.disposalDate,
          statusCanonical: a.statusCanonical,
        }))
    : [];

  const sameInzhAnimals = summary.inzhNorm
    ? animals
        .filter((a) => a.inzhNorm === summary.inzhNorm && a.id !== id)
        .map((a) => ({
          id: a.id,
          invNumberRaw: a.invNumberRaw,
          inzhRaw: a.inzhRaw,
          nickname: a.nickname,
          birthDate: a.birthDate,
          statusCanonical: a.statusCanonical,
          note: a.note,
        }))
    : [];

  const inseminations = db
    .prepare(
      `SELECT i.*, b.code as bull_code, b.nickname as bull_nickname
       FROM inseminations i
       LEFT JOIN bulls b ON b.id = i.bull_id
       WHERE i.animal_id = ?
       ORDER BY i.event_date DESC, i.id DESC`
    )
    .all(id) as Array<Record<string, unknown>>;

  const calvings = db
    .prepare(
      `SELECT c.*, calf.inv_number_raw as linked_calf_inv, calf.inzh_raw as linked_calf_inzh, calf.nickname as linked_calf_nickname, calf.status_canonical as linked_calf_status
       FROM calvings c
       LEFT JOIN animals calf ON calf.id = c.calf_animal_id
       WHERE c.cow_animal_id = ?
       ORDER BY c.calving_date DESC, c.id DESC`
    )
    .all(id) as Array<Record<string, unknown>>;

  const asCalfRow = db
    .prepare(
      `SELECT c.id, c.calving_date, c.calving_date_raw, c.cow_animal_id, c.cow_inv_raw, c.calving_ease, c.calf_weight_kg, c.note, c.source_row,
              cow.inzh_raw as cow_inzh, cow.nickname as cow_nickname
       FROM calvings c
       LEFT JOIN animals cow ON cow.id = c.cow_animal_id
       WHERE c.calf_animal_id = ?
       LIMIT 1`
    )
    .get(id) as Record<string, unknown> | undefined;

  const milkTests = db
    .prepare(
      `SELECT * FROM milk_tests
       WHERE animal_id = ?
       ORDER BY test_date DESC, id DESC`
    )
    .all(id) as Array<Record<string, unknown>>;

  const lactationSummary = db
    .prepare(
      `SELECT lactation_number,
              COUNT(*) as tests_count,
              MIN(test_date) as first_test_date,
              MAX(test_date) as last_test_date,
              ROUND(AVG(milk_kg), 2) as avg_milk_kg,
              ROUND(MAX(milk_kg), 2) as max_milk_kg,
              ROUND(AVG(fat_pct), 2) as avg_fat_pct,
              ROUND(AVG(protein_pct), 2) as avg_protein_pct,
              ROUND(AVG(scc), 0) as avg_scc,
              MAX(scc) as max_scc
       FROM milk_tests
       WHERE animal_id = ?
       GROUP BY lactation_number
       ORDER BY CASE WHEN lactation_number IS NULL THEN 999 ELSE lactation_number END ASC`
    )
    .all(id);

  const vetTreatments = db
    .prepare(
      `SELECT * FROM vet_treatments
       WHERE animal_id = ?
       ORDER BY event_date DESC, id DESC`
    )
    .all(id) as Array<Record<string, unknown>>;

  const vetEvents = db
    .prepare(
      `SELECT * FROM vet_events
       WHERE animal_id = ?
       ORDER BY event_date DESC, id DESC`
    )
    .all(id) as Array<Record<string, unknown>>;

  const movements = db
    .prepare(
      `SELECT * FROM movements
       WHERE animal_id = ?
       ORDER BY event_date DESC, id DESC`
    )
    .all(id) as Array<Record<string, unknown>>;

  const disposals = db
    .prepare(
      `SELECT * FROM disposals
       WHERE animal_id = ?
       ORDER BY event_date DESC, id DESC`
    )
    .all(id) as Array<Record<string, unknown>>;

  // Unlinked / ambiguous candidates — NEVER merged into the reliable timeline or tables
  const vetNicknameOnly =
    summary.nickname && summary.nickname.trim() !== ''
      ? db
          .prepare(
            `SELECT id, animal_raw, event_date, event_date_raw, diagnosis_raw, drug, dose, route, course_days, milk_withdrawal_days, vet_name, match_status, source_row
             FROM vet_treatments
             WHERE animal_id IS NULL
               AND match_status = 'unmatched_nickname'
               AND LOWER(TRIM(animal_raw)) = LOWER(TRIM(?))
             ORDER BY event_date DESC, id DESC`
          )
          .all(summary.nickname)
      : [];

  const ambiguousEvents: Array<Record<string, unknown>> = [];
  if (summary.invNumberRaw) {
    const pushAmbig = (sheetName: string, rows: Array<Record<string, unknown>>) => {
      for (const r of rows) {
        ambiguousEvents.push({ sheetName, ...r });
      }
    };
    pushAmbig(
      'Осеменения',
      db
        .prepare(
          `SELECT id, event_date, event_date_raw, inv_number_raw as raw_identifier, bull_raw as summary, match_status, source_row
           FROM inseminations WHERE animal_id IS NULL AND inv_number_raw = ?`
        )
        .all(summary.invNumberRaw) as Array<Record<string, unknown>>
    );
    pushAmbig(
      'Отёлы',
      db
        .prepare(
          `SELECT id, calving_date as event_date, calving_date_raw as event_date_raw, cow_inv_raw as raw_identifier,
                  ('Лактация ' || COALESCE(lactation_number, '?') || ', телёнок ' || COALESCE(calf_inv_raw, '—')) as summary,
                  match_status, source_row
           FROM calvings WHERE cow_animal_id IS NULL AND cow_inv_raw = ?`
        )
        .all(summary.invNumberRaw) as Array<Record<string, unknown>>
    );
    pushAmbig(
      'Контрольные дойки',
      db
        .prepare(
          `SELECT id, test_date as event_date, test_date_raw as event_date_raw, animal_inv_raw as raw_identifier,
                  ('Удой ' || COALESCE(milk_raw, '—') || ' кг') as summary, match_status, source_row
           FROM milk_tests WHERE animal_id IS NULL AND animal_inv_raw = ?`
        )
        .all(summary.invNumberRaw) as Array<Record<string, unknown>>
    );
    pushAmbig(
      'Ветжурнал',
      db
        .prepare(
          `SELECT id, event_date, event_date_raw, animal_raw as raw_identifier,
                  (COALESCE(diagnosis_raw, '') || ' — ' || COALESCE(drug, '')) as summary, match_status, source_row
           FROM vet_treatments
           WHERE animal_id IS NULL AND match_status != 'unmatched_nickname'
             AND (animal_raw = ? OR animal_raw LIKE ?)`
        )
        .all(summary.invNumberRaw, `${summary.invNumberRaw} %`) as Array<Record<string, unknown>>
    );
    pushAmbig(
      'Перемещения',
      db
        .prepare(
          `SELECT id, event_date, event_date_raw, inv_number_raw as raw_identifier,
                  (COALESCE(from_group_raw, '—') || ' → ' || COALESCE(to_group_raw, '—')) as summary,
                  match_status, source_row
           FROM movements WHERE animal_id IS NULL AND inv_number_raw = ?`
        )
        .all(summary.invNumberRaw) as Array<Record<string, unknown>>
    );
  }
  if (summary.inzhNorm) {
    const pushInzhAmbig = (sheetName: string, rows: Array<Record<string, unknown>>) => {
      for (const r of rows) {
        ambiguousEvents.push({ sheetName, ...r });
      }
    };
    pushInzhAmbig(
      'Ветмероприятия',
      db
        .prepare(
          `SELECT id, event_date, event_date_raw, inzh_raw as raw_identifier, event_name as summary, match_status, source_row
           FROM vet_events WHERE animal_id IS NULL AND inzh_norm = ?`
        )
        .all(summary.inzhNorm) as Array<Record<string, unknown>>
    );
    pushInzhAmbig(
      'Выбытие',
      db
        .prepare(
          `SELECT id, event_date, event_date_raw, inzh_raw as raw_identifier,
                  (COALESCE(disposal_type, '') || ': ' || COALESCE(reason, '')) as summary,
                  match_status, source_row
           FROM disposals WHERE animal_id IS NULL AND inzh_norm = ?`
        )
        .all(summary.inzhNorm) as Array<Record<string, unknown>>
    );
  }

  const auditLogs = db
    .prepare(
      `SELECT id, created_at, user_name, user_role, action, entity_type, summary, payload_json
       FROM audit_logs
       WHERE animal_id = ?
       ORDER BY id DESC`
    )
    .all(id) as Array<{
    id: number;
    created_at: string;
    user_name: string;
    user_role: string;
    action: string;
    entity_type: string;
    summary: string;
    payload_json: string | null;
  }>;

  const manualAuthorMap = new Map<string, string>();
  for (const log of auditLogs) {
    if (!log.payload_json) continue;
    try {
      const payload = JSON.parse(log.payload_json) as { id?: unknown };
      if (payload && payload.id !== undefined && payload.id !== null) {
        const key = `${log.entity_type}:${String(payload.id)}`;
        if (!manualAuthorMap.has(key)) {
          manualAuthorMap.set(key, `${log.user_name} (${log.user_role})`);
        }
      }
    } catch {
      // Ignore invalid JSON payloads in historical logs
    }
  }

  function resolveManualAuthor(entityType: string, rowId: unknown, explicitName?: unknown): string {
    const fromAudit = manualAuthorMap.get(`${entityType}:${String(rowId)}`);
    if (fromAudit) {
      return `Ручной ввод: ${fromAudit}`;
    }
    if (typeof explicitName === 'string' && explicitName.trim()) {
      return `Ручной ввод: ${explicitName.trim()}`;
    }
    return 'Ручной ввод';
  }

  // Build unified chronological timeline strictly from reliably linked events
  const timeline: TimelineEvent[] = [];

  if (summary.birthDate || summary.birthDateRaw) {
    timeline.push({
      id: `birth-${id}`,
      date: summary.birthDate,
      dateRaw: summary.birthDateRaw,
      category: 'birth',
      categoryLabel: 'Рождение',
      title: 'Дата рождения',
      details: `${summary.sex ?? 'Пол не указан'}, ${summary.breedCanonical ?? summary.breedRaw ?? 'порода не указана'}${summary.origin ? ` (${summary.origin})` : ''}`,
      sourceSheet: 'Реестр',
      sourceAuthor: 'Зоотехник',
      sourceRow: summary.sourceRow,
    });
  }

  const arrivalDate = (fullRow.arrival_date as string | null) ?? null;
  const arrivalDateRaw = (fullRow.arrival_date_raw as string | null) ?? null;
  if (arrivalDate || arrivalDateRaw) {
    timeline.push({
      id: `arrival-${id}`,
      date: arrivalDate,
      dateRaw: arrivalDateRaw,
      category: 'arrival',
      categoryLabel: 'Поступление',
      title: 'Поступление в хозяйство',
      details: `${summary.origin ?? 'Источник не указан'}${fullRow.origin_country_number ? `, номер страны: ${String(fullRow.origin_country_number)}` : ''}`,
      sourceSheet: 'Реестр',
      sourceAuthor: 'Зоотехник',
      sourceRow: summary.sourceRow,
    });
  }

  for (const ins of inseminations) {
    const bullLabel = ins.bull_nickname
      ? `${String(ins.bull_nickname)} (${String(ins.bull_code ?? '')})`
      : String(ins.bull_raw ?? 'не указан');
    timeline.push({
      id: `insem-${String(ins.id)}`,
      date: (ins.event_date as string | null) ?? null,
      dateRaw: (ins.event_date_raw as string | null) ?? null,
      category: 'insemination',
      categoryLabel: 'Осеменение',
      title: `Осеменение (бык: ${bullLabel})`,
      details: `Выявление: ${String(ins.detection_method ?? '—')}${ins.sexed_semen ? ', сексированное семя' : ''}${ins.ultrasound_result ? `. УЗИ (${String(ins.ultrasound_date ?? ins.ultrasound_date_raw ?? '—')}): ${String(ins.ultrasound_result)}` : '. УЗИ: не внесено'}`,
      sourceSheet: ins.match_status === 'manual' ? 'Ручной ввод (Осеменения)' : 'Осеменения',
      sourceAuthor:
        ins.match_status === 'manual'
          ? resolveManualAuthor('insemination', ins.id, ins.technician)
          : ins.technician
            ? `Техник: ${String(ins.technician)}`
            : 'Техник-осеменатор',
      sourceRow: (ins.source_row as number | null) ?? null,
    });
  }

  for (const c of calvings) {
    timeline.push({
      id: `calv-${String(c.id)}`,
      date: (c.calving_date as string | null) ?? null,
      dateRaw: (c.calving_date_raw as string | null) ?? null,
      category: 'calving',
      categoryLabel: 'Отёл',
      title: `Отёл (лактация № ${c.lactation_number ?? '—'})`,
      details: `Ход: ${String(c.calving_ease ?? '—')}, телёнок: ${String(c.calf_sex_raw ?? '—')}${c.calf_weight_kg !== null ? `, вес ${String(c.calf_weight_kg)} кг` : ''}${c.calf_inv_raw ? `, инв. № ${String(c.calf_inv_raw)}` : ''}${c.note ? ` (${String(c.note)})` : ''}`,
      sourceSheet: c.match_status === 'manual' ? 'Ручной ввод (Отёлы)' : 'Отёлы',
      sourceAuthor:
        c.match_status === 'manual'
          ? resolveManualAuthor('calving', c.id)
          : 'Оператор родильного отделения',
      sourceRow: (c.source_row as number | null) ?? null,
    });
  }

  for (const m of milkTests) {
    timeline.push({
      id: `milk-${String(m.id)}`,
      date: (m.test_date as string | null) ?? null,
      dateRaw: (m.test_date_raw as string | null) ?? null,
      category: 'milk_test',
      categoryLabel: 'Контрольная дойка',
      title: `Контрольная дойка: ${m.milk_kg !== null ? `${String(m.milk_kg)} кг` : String(m.milk_raw ?? '—')}`,
      details: `Лактация: ${m.lactation_number ?? '—'}, дней доения (DIM): ${m.dim ?? '—'}${m.fat_pct !== null ? `, жир ${String(m.fat_pct)}%` : ''}${m.protein_pct !== null ? `, белок ${String(m.protein_pct)}%` : ''}${m.scc !== null ? `, сомат. клетки (SCC) ${String(m.scc)} тыс./мл` : ' (без лабораторных данных)'}`,
      sourceSheet: m.match_status === 'manual' ? 'Ручной ввод (Контрольные дойки)' : 'Контрольные дойки',
      sourceAuthor:
        m.match_status === 'manual'
          ? resolveManualAuthor('milk_test', m.id)
          : 'Система доения + лаборатория',
      sourceRow: (m.source_row as number | null) ?? null,
    });
  }

  for (const vt of vetTreatments) {
    const waitDays = Number(vt.milk_withdrawal_days ?? 0);
    timeline.push({
      id: `vt-${String(vt.id)}`,
      date: (vt.event_date as string | null) ?? null,
      dateRaw: (vt.event_date_raw as string | null) ?? null,
      category: 'vet_treatment',
      categoryLabel: 'Лечение',
      title: `Лечение: ${String(vt.diagnosis_raw ?? 'Диагноз не указан')}`,
      details: `${String(vt.drug ?? '—')} (${String(vt.dose ?? '—')}, ${String(vt.route ?? '—')}, курс ${String(vt.course_days ?? '—')} дн.)${waitDays > 0 ? `. Ожидание по молоку: ${waitDays} дн. (до ${String(vt.milk_withdrawal_until ?? '—')})` : ''}`,
      sourceSheet: vt.match_status === 'manual' ? 'Ручной ввод (Ветжурнал)' : 'Ветжурнал',
      sourceAuthor:
        vt.match_status === 'manual'
          ? resolveManualAuthor('vet_treatment', vt.id, vt.vet_name)
          : vt.vet_name
            ? `Ветврач: ${String(vt.vet_name)}`
            : 'Ветеринарный врач',
      sourceRow: (vt.source_row as number | null) ?? null,
    });
  }

  const isVaccinationRow = (ve: Record<string, unknown>): boolean =>
    ve.event_kind === 'vaccination' || /вакцин/i.test(String(ve.event_name ?? ''));

  const vaccinations = vetEvents.filter(isVaccinationRow);
  const diagnosticVetEvents = vetEvents.filter((ve) => !isVaccinationRow(ve));

  for (const ve of vetEvents) {
    if (isVaccinationRow(ve)) {
      const detailParts: string[] = [
        `Вакцина: ${String(ve.method_or_drug ?? 'не указана')}`,
      ];
      if (ve.batch_series) detailParts.push(`серия ${String(ve.batch_series)}`);
      if (ve.next_vaccination_date) {
        detailParts.push(`след. вакцинация (указана ветеринаром): ${String(ve.next_vaccination_date)}`);
      }
      if (ve.notes) detailParts.push(`заметки: ${String(ve.notes)}`);
      if (ve.reaction_observation) {
        detailParts.push(
          `наблюдение от ${String(ve.reaction_observed_date ?? '—')} (для оценки ветеринаром): ${String(ve.reaction_observation)}`
        );
      }

      timeline.push({
        id: `ve-${String(ve.id)}`,
        date: (ve.event_date as string | null) ?? null,
        dateRaw: (ve.event_date_raw as string | null) ?? null,
        category: 'vaccination',
        categoryLabel: 'Вакцинация',
        title: String(ve.event_name ?? 'Вакцинация'),
        details: detailParts.join(' • '),
        sourceSheet: ve.match_status === 'manual' ? 'Ручной ввод (Вакцинации)' : 'Ветмероприятия',
        sourceAuthor:
          ve.match_status === 'manual'
            ? manualAuthorMap.has(`vaccination:${String(ve.id)}`)
              ? resolveManualAuthor('vaccination', ve.id, ve.performed_by)
              : resolveManualAuthor('vet_event', ve.id, ve.performed_by)
            : ve.performed_by
              ? String(ve.performed_by)
              : 'Ветеринарная служба (по актам)',
        sourceRow: (ve.source_row as number | null) ?? null,
      });
    } else {
      timeline.push({
        id: `ve-${String(ve.id)}`,
        date: (ve.event_date as string | null) ?? null,
        dateRaw: (ve.event_date_raw as string | null) ?? null,
        category: 'vet_event',
        categoryLabel: 'Ветмероприятие',
        title: String(ve.event_name ?? 'Ветмероприятие'),
        details: `${String(ve.method_or_drug ?? '—')}${ve.batch_series ? `, серия ${String(ve.batch_series)}` : ''}${ve.result_raw ? `, результат: ${String(ve.result_raw)}` : ''}`,
        sourceSheet: ve.match_status === 'manual' ? 'Ручной ввод (Ветмероприятия)' : 'Ветмероприятия',
        sourceAuthor:
          ve.match_status === 'manual'
            ? resolveManualAuthor('vet_event', ve.id, ve.performed_by)
            : 'Ветеринарная служба (по актам)',
        sourceRow: (ve.source_row as number | null) ?? null,
      });
    }
  }

  for (const mv of movements) {
    timeline.push({
      id: `mv-${String(mv.id)}`,
      date: (mv.event_date as string | null) ?? null,
      dateRaw: (mv.event_date_raw as string | null) ?? null,
      category: 'movement',
      categoryLabel: 'Перемещение',
      title: `Перемещение: ${String(mv.from_group_raw ?? '—')} → ${String(mv.to_group_raw ?? '(не указано)')}`,
      details: mv.reason ? `Основание: ${String(mv.reason)}` : 'Основание не указано',
      sourceSheet: mv.match_status === 'manual' ? 'Ручной ввод (Перемещения)' : 'Перемещения',
      sourceAuthor:
        mv.match_status === 'manual'
          ? resolveManualAuthor('movement', mv.id)
          : 'Бригадир',
      sourceRow: (mv.source_row as number | null) ?? null,
    });
  }

  for (const d of disposals) {
    timeline.push({
      id: `disp-${String(d.id)}`,
      date: (d.event_date as string | null) ?? null,
      dateRaw: (d.event_date_raw as string | null) ?? null,
      category: 'disposal',
      categoryLabel: 'Выбытие',
      title: `Выбытие: ${String(d.disposal_type ?? '—')}`,
      details: `${String(d.reason ?? 'Причина не указана')}${d.live_weight_kg !== null ? `, вес ${String(d.live_weight_kg)} кг` : ''}${d.act_number ? `, акт № ${String(d.act_number)}` : ''}`,
      sourceSheet: 'Выбытие',
      sourceAuthor: 'Бухгалтерия (по актам)',
      sourceRow: (d.source_row as number | null) ?? null,
    });
  }

  timeline.sort((a, b) => {
    const da = a.date ?? '0000-00-00';
    const dbDate = b.date ?? '0000-00-00';
    if (da !== dbDate) return dbDate.localeCompare(da);
    return a.id.localeCompare(b.id);
  });

  res.json({
    ok: true,
    animal: {
      ...summary,
      originCountryNumber: (fullRow.origin_country_number as string | null) ?? null,
      arrivalDate,
      arrivalDateRaw,
      motherRaw: (fullRow.mother_raw as string | null) ?? null,
      fatherRaw: (fullRow.father_raw as string | null) ?? null,
    },
    originLinks: {
      mother: fullRow.mother_id
        ? {
            id: Number(fullRow.mother_id),
            invNumberRaw: fullRow.mother_inv as string | null,
            inzhRaw: fullRow.mother_inzh as string | null,
            nickname: fullRow.mother_nickname as string | null,
            statusCanonical: fullRow.mother_status as string | null,
          }
        : null,
      father: fullRow.bull_id
        ? {
            id: Number(fullRow.bull_id),
            code: fullRow.bull_code as string,
            nickname: fullRow.bull_nickname as string,
            breed: fullRow.bull_breed as string | null,
            supplier: fullRow.bull_supplier as string | null,
            country: fullRow.bull_country as string | null,
          }
        : null,
      offspring,
      birthCalvingRecord: asCalfRow ?? null,
    },
    sameInvAnimals,
    sameInzhAnimals,
    inseminations,
    calvings,
    milkTests,
    lactationSummary,
    vetTreatments,
    vetEvents,
    vaccinations,
    diagnosticVetEvents,
    movements,
    disposals,
    timeline,
    unlinkedCandidates: {
      vetNicknameOnly,
      ambiguousEvents,
    },
    auditLogs,
  });
});
