import type { DatabaseSync } from 'node:sqlite';
import { addDaysToIso, normalizeInzh } from '../import/normalizers.js';

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface CompletenessReasonMeta {
  code: string;
  label: string;
  description: string;
  applicabilityNote: string;
  severity: IssueSeverity;
}

export const COMPLETENESS_REASONS: CompletenessReasonMeta[] = [
  {
    code: 'missing_inzh',
    label: 'Отсутствует ИНЖ',
    description: 'В Реестре не заполнена ушная бирка (ИНЖ), невозможна точная сверка с ветмероприятиями.',
    applicabilityNote: 'Применимо ко всем животным.',
    severity: 'warning',
  },
  {
    code: 'duplicate_inzh',
    label: 'Повторяющийся ИНЖ',
    description: 'Этот ИНЖ встречается в Реестре более одного раза; записи сохранены раздельно.',
    applicabilityNote: 'Применимо ко всем животным.',
    severity: 'error',
  },
  {
    code: 'group_mismatch',
    label: 'Группа в Реестре расходится с перемещениями',
    description: 'Текущая группа в Реестре отличается от группы «Куда» последнего привязанного перемещения.',
    applicabilityNote: 'Только для животных в статусе «в стаде» (синонимы групп учтены).',
    severity: 'warning',
  },
  {
    code: 'last_move_empty_to',
    label: 'В последнем перемещении не указано «Куда»',
    description: 'Последняя запись в журнале перемещений не содержит целевую группу.',
    applicabilityNote: 'Только для животных в статусе «в стаде».',
    severity: 'warning',
  },
  {
    code: 'milking_no_milk',
    label: 'Дойная корова без контрольных доек',
    description: 'Животное числится в дойной или раздойной группе, но не имеет ни одной контрольной дойки.',
    applicabilityNote: 'Применимо только к группам Дойное 1, Дойное 2, Раздой (не применяется к телятам, тёлкам, нетелям и сухостою).',
    severity: 'warning',
  },
  {
    code: 'cow_no_calving',
    label: 'Взрослая группа без записи об отёле',
    description: 'Животное находится в группе коров (дойная/новотельная/сухостой), но в журнале нет отёлов.',
    applicabilityNote: 'Применимо только к коровьим группам в стаде (не применяется к молодняку и нетелям).',
    severity: 'warning',
  },
  {
    code: 'local_missing_parents',
    label: 'Нет матери или отца (собственное воспроизводство)',
    description: 'У животного собственного воспроизводства не связаны мать или отец-бык.',
    applicabilityNote: 'Применимо только к собственному воспроизводству (для импортных и покупных пропуск родителей ожидаем).',
    severity: 'warning',
  },
  {
    code: 'older_6m_no_vet',
    label: 'Нет ветмероприятий старше 6 месяцев',
    description: 'У животного старше 6 месяцев отсутствуют привязанные плановые вакцинации или исследования.',
    applicabilityNote: 'Только для животных в стаде старше 6 месяцев на дату выгрузки.',
    severity: 'info',
  },
  {
    code: 'zero_lactation',
    label: 'Нулевая лактация в отёлах',
    description: 'В одном из отёлов указан номер лактации «0».',
    applicabilityNote: 'Применимо только к животным с записями отёлов.',
    severity: 'warning',
  },
  {
    code: 'missing_ultrasound',
    label: 'Осеменение без результата УЗИ (>35 дн.)',
    description: 'Последнее осеменение выполнено более 35 дней назад, но результат УЗИ не внесён.',
    applicabilityNote: 'Только для животных в стаде с осеменениями.',
    severity: 'info',
  },
];

export const REASON_MAP = new Map(COMPLETENESS_REASONS.map((r) => [r.code, r]));

export interface AnimalWarning {
  code: string;
  label: string;
  message: string;
  severity: IssueSeverity;
}

export interface AnimalSummaryItem {
  id: number;
  invNumberRaw: string | null;
  inzhRaw: string | null;
  inzhNorm: string | null;
  nickname: string | null;
  sex: string | null;
  breedRaw: string | null;
  breedCanonical: string | null;
  birthDate: string | null;
  birthDateRaw: string | null;
  origin: string | null;
  groupRaw: string | null;
  groupCanonical: string | null;
  statusRaw: string | null;
  statusCanonical: string | null;
  note: string | null;
  sourceRow: number | null;
  disposalDate: string | null;
  disposalType: string | null;
  lastMoveDate: string | null;
  lastMoveGroupRaw: string | null;
  lastMoveGroupCanonical: string | null;
  lastMoveEmptyTo: boolean;
  isReusedInv: boolean;
  reusedInvCount: number;
  isDuplicateInzh: boolean;
  duplicateInzhCount: number;
  warnings: AnimalWarning[];
  issueCodes: string[];
  hasIncompleteHistory: boolean;
}

export function getDataReferenceDate(db: DatabaseSync): string {
  const importedRow = db
    .prepare(
      `SELECT MAX(d) as max_date FROM (
         SELECT MAX(event_date) as d FROM movements WHERE match_status != 'manual'
         UNION ALL SELECT MAX(test_date) FROM milk_tests WHERE match_status != 'manual'
         UNION ALL SELECT MAX(event_date) FROM inseminations WHERE match_status != 'manual'
         UNION ALL SELECT MAX(calving_date) FROM calvings WHERE match_status != 'manual'
         UNION ALL SELECT MAX(event_date) FROM vet_events WHERE match_status != 'manual'
         UNION ALL SELECT MAX(event_date) FROM vet_treatments WHERE match_status != 'manual'
         UNION ALL SELECT MAX(birth_date) FROM animals WHERE source_row IS NOT NULL
       )`
    )
    .get() as { max_date: string | null } | undefined;

  if (importedRow?.max_date) {
    return importedRow.max_date;
  }

  const fallbackRow = db
    .prepare(
      `SELECT MAX(d) as max_date FROM (
         SELECT MAX(event_date) as d FROM movements
         UNION ALL SELECT MAX(test_date) FROM milk_tests
         UNION ALL SELECT MAX(event_date) FROM inseminations
         UNION ALL SELECT MAX(calving_date) FROM calvings
         UNION ALL SELECT MAX(event_date) FROM vet_events
         UNION ALL SELECT MAX(event_date) FROM vet_treatments
         UNION ALL SELECT MAX(birth_date) FROM animals
       )`
    )
    .get() as { max_date: string | null } | undefined;

  return fallbackRow?.max_date ?? new Date().toISOString().slice(0, 10);
}

export function loadAnimalSummaries(db: DatabaseSync): {
  referenceDate: string;
  animals: AnimalSummaryItem[];
} {
  const referenceDate = getDataReferenceDate(db);
  const sixMonthsAgo = addDaysToIso(referenceDate, -183) ?? '2026-04-30';
  const ultrasoundCutoff = addDaysToIso(referenceDate, -35) ?? '2026-09-25';

  const rows = db
    .prepare(
      `WITH dup_inzh AS (
         SELECT inzh_norm, COUNT(*) as cnt
         FROM animals
         WHERE inzh_norm IS NOT NULL AND inzh_norm != ''
         GROUP BY inzh_norm
       ),
       inv_counts AS (
         SELECT inv_number_raw, COUNT(*) as cnt
         FROM animals
         WHERE inv_number_raw IS NOT NULL AND inv_number_raw != ''
         GROUP BY inv_number_raw
       ),
       latest_move AS (
         SELECT animal_id, event_date, to_group_raw, to_group_canonical,
                ROW_NUMBER() OVER (PARTITION BY animal_id ORDER BY event_date DESC, id DESC) as rn
         FROM movements
         WHERE animal_id IS NOT NULL
       ),
       latest_disp AS (
         SELECT animal_id, event_date, disposal_type,
                ROW_NUMBER() OVER (PARTITION BY animal_id ORDER BY event_date DESC, id DESC) as rn
         FROM disposals
         WHERE animal_id IS NOT NULL
       ),
       latest_insem AS (
         SELECT animal_id, event_date, ultrasound_result,
                ROW_NUMBER() OVER (PARTITION BY animal_id ORDER BY event_date DESC, id DESC) as rn
         FROM inseminations
         WHERE animal_id IS NOT NULL
       ),
       calv_stats AS (
         SELECT cow_animal_id as animal_id,
                COUNT(*) as calv_cnt,
                MAX(CASE WHEN lactation_number = 0 THEN 1 ELSE 0 END) as has_zero_lact
         FROM calvings
         WHERE cow_animal_id IS NOT NULL
         GROUP BY cow_animal_id
       ),
       milk_stats AS (
         SELECT animal_id, COUNT(*) as milk_cnt
         FROM milk_tests
         WHERE animal_id IS NOT NULL
         GROUP BY animal_id
       ),
       vet_stats AS (
         SELECT animal_id, COUNT(*) as vet_cnt
         FROM vet_events
         WHERE animal_id IS NOT NULL
         GROUP BY animal_id
       )
       SELECT
         a.id, a.inv_number_raw, a.inzh_raw, a.inzh_norm, a.nickname, a.sex,
         a.breed_raw, a.breed_canonical, a.birth_date, a.birth_date_raw,
         a.mother_animal_id, a.father_bull_id, a.origin,
         a.group_raw, a.group_canonical, a.status_raw, a.status_canonical,
         a.note, a.source_row,
         COALESCE(ic.cnt, 0) as inv_count,
         COALESCE(di.cnt, 0) as inzh_count,
         ld.event_date as disposal_date,
         ld.disposal_type as disposal_type,
         lm.event_date as last_move_date,
         lm.to_group_raw as last_move_group_raw,
         lm.to_group_canonical as last_move_group_canonical,
         CASE WHEN lm.animal_id IS NOT NULL THEN 1 ELSE 0 END as has_any_move,
         li.event_date as last_insem_date,
         li.ultrasound_result as last_uzi_result,
         COALESCE(cs.calv_cnt, 0) as calv_cnt,
         COALESCE(cs.has_zero_lact, 0) as has_zero_lact,
         COALESCE(ms.milk_cnt, 0) as milk_cnt,
         COALESCE(vs.vet_cnt, 0) as vet_cnt
       FROM animals a
       LEFT JOIN inv_counts ic ON ic.inv_number_raw = a.inv_number_raw
       LEFT JOIN dup_inzh di ON di.inzh_norm = a.inzh_norm
       LEFT JOIN latest_disp ld ON ld.animal_id = a.id AND ld.rn = 1
       LEFT JOIN latest_move lm ON lm.animal_id = a.id AND lm.rn = 1
       LEFT JOIN latest_insem li ON li.animal_id = a.id AND li.rn = 1
       LEFT JOIN calv_stats cs ON cs.animal_id = a.id
       LEFT JOIN milk_stats ms ON ms.animal_id = a.id
       LEFT JOIN vet_stats vs ON vs.animal_id = a.id
       ORDER BY CAST(a.inv_number_raw AS INTEGER), a.id`
    )
    .all() as Array<{
    id: number;
    inv_number_raw: string | null;
    inzh_raw: string | null;
    inzh_norm: string | null;
    nickname: string | null;
    sex: string | null;
    breed_raw: string | null;
    breed_canonical: string | null;
    birth_date: string | null;
    birth_date_raw: string | null;
    mother_animal_id: number | null;
    father_bull_id: number | null;
    origin: string | null;
    group_raw: string | null;
    group_canonical: string | null;
    status_raw: string | null;
    status_canonical: string | null;
    note: string | null;
    source_row: number | null;
    inv_count: number;
    inzh_count: number;
    disposal_date: string | null;
    disposal_type: string | null;
    last_move_date: string | null;
    last_move_group_raw: string | null;
    last_move_group_canonical: string | null;
    has_any_move: number;
    last_insem_date: string | null;
    last_uzi_result: string | null;
    calv_cnt: number;
    has_zero_lact: number;
    milk_cnt: number;
    vet_cnt: number;
  }>;

  const MILKING_GROUPS = new Set(['Дойное 1', 'Дойное 2', 'Раздой']);
  const COW_GROUPS = new Set(['Дойное 1', 'Дойное 2', 'Раздой', 'Новотельные', 'Сухостой']);

  const animals: AnimalSummaryItem[] = rows.map((r) => {
    const warnings: AnimalWarning[] = [];
    const isActive = r.status_canonical === 'в стаде';
    const isReusedInv = r.inv_count > 1;
    const isDuplicateInzh = r.inzh_count > 1;
    const lastMoveEmptyTo =
      r.has_any_move === 1 && (!r.last_move_group_canonical || r.last_move_group_canonical === '');

    if (!r.inzh_raw || r.inzh_raw.trim() === '') {
      warnings.push({
        code: 'missing_inzh',
        label: REASON_MAP.get('missing_inzh')!.label,
        message: 'В Реестре не указан ИНЖ.',
        severity: 'warning',
      });
    }

    if (isDuplicateInzh) {
      warnings.push({
        code: 'duplicate_inzh',
        label: REASON_MAP.get('duplicate_inzh')!.label,
        message: `ИНЖ ${r.inzh_norm} встречается в Реестре ${r.inzh_count} раза и не объединён автоматически.`,
        severity: 'error',
      });
    }

    if (
      isActive &&
      r.last_move_group_canonical &&
      r.last_move_group_canonical !== '' &&
      r.last_move_group_canonical !== r.group_canonical
    ) {
      warnings.push({
        code: 'group_mismatch',
        label: REASON_MAP.get('group_mismatch')!.label,
        message: `В Реестре указана группа «${r.group_raw ?? '—'}», а по последнему перемещению от ${r.last_move_date ?? '—'} — «${r.last_move_group_raw ?? '—'}».`,
        severity: 'warning',
      });
    }

    if (isActive && lastMoveEmptyTo) {
      warnings.push({
        code: 'last_move_empty_to',
        label: REASON_MAP.get('last_move_empty_to')!.label,
        message: `В последнем перемещении от ${r.last_move_date ?? '—'} не заполнено поле «Куда».`,
        severity: 'warning',
      });
    }

    if (isActive && r.group_canonical && MILKING_GROUPS.has(r.group_canonical) && r.milk_cnt === 0) {
      warnings.push({
        code: 'milking_no_milk',
        label: REASON_MAP.get('milking_no_milk')!.label,
        message: `Корова в группе «${r.group_canonical}», но нет ни одной контрольной дойки.`,
        severity: 'warning',
      });
    }

    if (isActive && r.group_canonical && COW_GROUPS.has(r.group_canonical) && r.calv_cnt === 0) {
      warnings.push({
        code: 'cow_no_calving',
        label: REASON_MAP.get('cow_no_calving')!.label,
        message: `Животное в группе «${r.group_canonical}», но в журнале отёлов нет записей.`,
        severity: 'warning',
      });
    }

    if (
      r.origin === 'собственного воспроизводства' &&
      (r.mother_animal_id === null || r.father_bull_id === null)
    ) {
      warnings.push({
        code: 'local_missing_parents',
        label: REASON_MAP.get('local_missing_parents')!.label,
        message: 'Для животного собственного воспроизводства не связаны мать или отец.',
        severity: 'warning',
      });
    }

    if (isActive && r.birth_date && r.birth_date <= sixMonthsAgo && r.vet_cnt === 0) {
      warnings.push({
        code: 'older_6m_no_vet',
        label: REASON_MAP.get('older_6m_no_vet')!.label,
        message: 'Животное старше 6 месяцев не имеет привязанных ветмероприятий.',
        severity: 'info',
      });
    }

    if (r.has_zero_lact === 1) {
      warnings.push({
        code: 'zero_lactation',
        label: REASON_MAP.get('zero_lactation')!.label,
        message: 'В журнале отёлов указана нулевая лактация (0).',
        severity: 'warning',
      });
    }

    if (
      isActive &&
      r.last_insem_date &&
      r.last_insem_date <= ultrasoundCutoff &&
      (!r.last_uzi_result || r.last_uzi_result.trim() === '')
    ) {
      warnings.push({
        code: 'missing_ultrasound',
        label: REASON_MAP.get('missing_ultrasound')!.label,
        message: `Осеменение от ${r.last_insem_date} без результата УЗИ.`,
        severity: 'info',
      });
    }

    return {
      id: r.id,
      invNumberRaw: r.inv_number_raw,
      inzhRaw: r.inzh_raw,
      inzhNorm: r.inzh_norm,
      nickname: r.nickname,
      sex: r.sex,
      breedRaw: r.breed_raw,
      breedCanonical: r.breed_canonical,
      birthDate: r.birth_date,
      birthDateRaw: r.birth_date_raw,
      origin: r.origin,
      groupRaw: r.group_raw,
      groupCanonical: r.group_canonical,
      statusRaw: r.status_raw,
      statusCanonical: r.status_canonical,
      note: r.note,
      sourceRow: r.source_row,
      disposalDate: r.disposal_date,
      disposalType: r.disposal_type,
      lastMoveDate: r.last_move_date,
      lastMoveGroupRaw: r.last_move_group_raw,
      lastMoveGroupCanonical: r.last_move_group_canonical,
      lastMoveEmptyTo,
      isReusedInv,
      reusedInvCount: r.inv_count,
      isDuplicateInzh,
      duplicateInzhCount: r.inzh_count,
      warnings,
      issueCodes: warnings.map((w) => w.code),
      hasIncompleteHistory: warnings.length > 0,
    };
  });

  return { referenceDate, animals };
}

export function matchesAnimalSearch(item: AnimalSummaryItem, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const qNormInzh = normalizeInzh(rawQuery).norm?.toLowerCase() ?? '';

  if (item.invNumberRaw && item.invNumberRaw.toLowerCase().includes(q)) return true;
  if (item.inzhRaw && item.inzhRaw.toLowerCase().includes(q)) return true;
  if (item.inzhNorm && item.inzhNorm.toLowerCase().includes(q)) return true;
  if (qNormInzh && item.inzhNorm && item.inzhNorm.toLowerCase().includes(qNormInzh)) return true;
  if (item.nickname && item.nickname.toLowerCase().includes(q)) return true;

  return false;
}

export function buildOverview(db: DatabaseSync) {
  const { referenceDate, animals } = loadAnimalSummaries(db);
  const totalAnimals = animals.length;

  if (totalAnimals === 0) {
    return {
      hasData: false,
      referenceDate,
      totals: {
        totalAnimals: 0,
        activeAnimals: 0,
        disposedAnimals: 0,
        activeIncomplete: 0,
        allIncomplete: 0,
        groupMismatches: 0,
        reusedInvRecords: 0,
        duplicateInzhRecords: 0,
        unmatchedEventsCount: 0,
      },
      milkSummary: null,
      byStatus: [],
      byGroupActive: [],
      bySexActive: [],
      incompleteReasons: [],
      groupMismatchPreview: [],
      incompleteAnimalsPreview: [],
    };
  }

  const active = animals.filter((a) => a.statusCanonical === 'в стаде');
  const disposed = animals.filter((a) => a.statusCanonical !== 'в стаде');

  const statusMap = new Map<string, number>();
  for (const a of animals) {
    const key = a.statusCanonical || 'Не указан';
    statusMap.set(key, (statusMap.get(key) ?? 0) + 1);
  }
  const byStatus = Array.from(statusMap.entries())
    .map(([status, count]) => ({
      status,
      count,
      sharePct: Math.round((count / totalAnimals) * 1000) / 10,
    }))
    .sort((a, b) => b.count - a.count);

  const groupMap = new Map<string, { count: number; incompleteCount: number; mismatchCount: number }>();
  for (const a of active) {
    const key = a.groupCanonical || 'Без группы';
    const cur = groupMap.get(key) ?? { count: 0, incompleteCount: 0, mismatchCount: 0 };
    cur.count++;
    if (a.hasIncompleteHistory) cur.incompleteCount++;
    if (a.issueCodes.includes('group_mismatch')) cur.mismatchCount++;
    groupMap.set(key, cur);
  }
  const byGroupActive = Array.from(groupMap.entries())
    .map(([group, stats]) => ({
      group,
      count: stats.count,
      sharePct: Math.round((stats.count / Math.max(1, active.length)) * 1000) / 10,
      incompleteCount: stats.incompleteCount,
      mismatchCount: stats.mismatchCount,
    }))
    .sort((a, b) => b.count - a.count);

  const sexMap = new Map<string, number>();
  for (const a of active) {
    const key = a.sex || 'Не указан';
    sexMap.set(key, (sexMap.get(key) ?? 0) + 1);
  }
  const bySexActive = Array.from(sexMap.entries())
    .map(([sex, count]) => ({ sex, count }))
    .sort((a, b) => b.count - a.count);

  // Completeness reasons count (over active herd for active-applicable rules, or all animals as noted)
  const incompleteReasons = COMPLETENESS_REASONS.map((meta) => {
    const matchingActive = active.filter((a) => a.issueCodes.includes(meta.code)).length;
    const matchingAll = animals.filter((a) => a.issueCodes.includes(meta.code)).length;
    return {
      ...meta,
      activeCount: matchingActive,
      allCount: matchingAll,
    };
  }).filter((r) => r.allCount > 0);

  const groupMismatches = active.filter((a) => a.issueCodes.includes('group_mismatch'));

  const milkDateCounts = db
    .prepare(
      `SELECT test_date, COUNT(*) as cnt
       FROM milk_tests
       WHERE milk_kg IS NOT NULL AND test_date IS NOT NULL
       GROUP BY test_date
       ORDER BY test_date DESC`
    )
    .all() as Array<{ test_date: string; cnt: number }>;

  let selectedMilkDate: string | null = null;
  if (milkDateCounts.length > 0) {
    const maxDailyCount = milkDateCounts.reduce((m, r) => (r.cnt > m ? r.cnt : m), 0);
    if (maxDailyCount >= 20) {
      const massThreshold = Math.max(10, Math.round(maxDailyCount * 0.1));
      selectedMilkDate =
        milkDateCounts.find((r) => r.cnt >= massThreshold)?.test_date ??
        milkDateCounts[0].test_date;
    } else {
      const latestImportedMilk = db
        .prepare(
          `SELECT MAX(test_date) as d
           FROM milk_tests
           WHERE milk_kg IS NOT NULL AND test_date IS NOT NULL AND match_status != 'manual'`
        )
        .get() as { d: string | null } | undefined;
      selectedMilkDate = latestImportedMilk?.d ?? milkDateCounts[0].test_date;
    }
  }

  const milkRow = selectedMilkDate
    ? (db
        .prepare(
          `SELECT test_date,
                  COUNT(*) as cows_tested,
                  ROUND(AVG(milk_kg), 2) as avg_milk_kg,
                  ROUND(SUM(milk_kg), 1) as total_milk_kg,
                  SUM(CASE WHEN scc >= 400 THEN 1 ELSE 0 END) as high_scc_count
           FROM milk_tests
           WHERE test_date = ? AND milk_kg IS NOT NULL`
        )
        .get(selectedMilkDate) as
        | {
            test_date: string | null;
            cows_tested: number;
            avg_milk_kg: number | null;
            total_milk_kg: number | null;
            high_scc_count: number;
          }
        | undefined)
    : undefined;

  const newerSingleTestsCount = selectedMilkDate
    ? ((
        db
          .prepare(
            `SELECT COUNT(*) as cnt
             FROM milk_tests
             WHERE milk_kg IS NOT NULL AND test_date > ?`
          )
          .get(selectedMilkDate) as { cnt: number }
      ).cnt ?? 0)
    : 0;

  const unmatchedRow = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM inseminations WHERE animal_id IS NULL) +
        (SELECT COUNT(*) FROM calvings WHERE cow_animal_id IS NULL) +
        (SELECT COUNT(*) FROM milk_tests WHERE animal_id IS NULL) +
        (SELECT COUNT(*) FROM vet_treatments WHERE animal_id IS NULL) +
        (SELECT COUNT(*) FROM vet_events WHERE animal_id IS NULL) +
        (SELECT COUNT(*) FROM movements WHERE animal_id IS NULL) +
        (SELECT COUNT(*) FROM disposals WHERE animal_id IS NULL) as total`
    )
    .get() as { total: number };

  return {
    hasData: true,
    referenceDate,
    totals: {
      totalAnimals,
      activeAnimals: active.length,
      disposedAnimals: disposed.length,
      activeIncomplete: active.filter((a) => a.hasIncompleteHistory).length,
      allIncomplete: animals.filter((a) => a.hasIncompleteHistory).length,
      groupMismatches: groupMismatches.length,
      reusedInvRecords: animals.filter((a) => a.isReusedInv).length,
      duplicateInzhRecords: animals.filter((a) => a.isDuplicateInzh).length,
      unmatchedEventsCount: unmatchedRow.total,
    },
    milkSummary: milkRow?.test_date
      ? {
          latestTestDate: milkRow.test_date,
          cowsTested: milkRow.cows_tested,
          avgMilkKg: milkRow.avg_milk_kg,
          totalMilkKg: milkRow.total_milk_kg,
          highSccCount: milkRow.high_scc_count,
          newerSingleTestsCount,
        }
      : null,
    byStatus,
    byGroupActive,
    bySexActive,
    incompleteReasons,
    groupMismatchPreview: groupMismatches.slice(0, 12).map((a) => ({
      id: a.id,
      invNumberRaw: a.invNumberRaw,
      inzhRaw: a.inzhRaw,
      nickname: a.nickname,
      registryGroupRaw: a.groupRaw,
      registryGroupCanonical: a.groupCanonical,
      lastMoveGroupRaw: a.lastMoveGroupRaw,
      lastMoveGroupCanonical: a.lastMoveGroupCanonical,
      lastMoveDate: a.lastMoveDate,
    })),
    incompleteAnimalsPreview: active
      .filter((a) => a.hasIncompleteHistory)
      .sort((a, b) => b.warnings.length - a.warnings.length)
      .slice(0, 15)
      .map((a) => ({
        id: a.id,
        invNumberRaw: a.invNumberRaw,
        inzhRaw: a.inzhRaw,
        nickname: a.nickname,
        groupCanonical: a.groupCanonical,
        warnings: a.warnings,
      })),
  };
}
