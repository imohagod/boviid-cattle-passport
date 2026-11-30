import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireRole } from '../middleware/demoRole.js';

export const feedingRouter = Router();

export const SUGGESTED_FEED_TYPES = [
  'Силос кукурузный',
  'Сенаж люцерновый',
  'Сено разнотравное',
  'Комбикорм',
  'Полнорационная кормосмесь (ПРК)',
  'Шрот / жмых',
  'Минерально-витаминная добавка',
] as const;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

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

function inclusiveDaysBetween(startIso: string, endIso: string): number {
  const startMs = Date.parse(`${startIso}T00:00:00Z`);
  const endMs = Date.parse(`${endIso}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return 1;
  }
  return Math.round((endMs - startMs) / 86_400_000) + 1;
}

function optionalComment(value: unknown): { value: string | null; error?: string } {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== 'string') {
    return { value: null, error: 'Комментарий должен быть текстом.' };
  }
  const trimmed = value.trim();
  if (!trimmed) return { value: null };
  if (trimmed.length > 500) {
    return { value: null, error: 'Комментарий не должен превышать 500 символов.' };
  }
  return { value: trimmed };
}

function parsePositiveKg(value: unknown): { value: number | null; error?: string } {
  if (value === undefined || value === null || String(value).trim() === '') {
    return { value: null, error: 'Укажите количество корма в килограммах.' };
  }
  const normalized =
    typeof value === 'string' ? value.trim().replace(/\s+/g, '').replace(',', '.') : value;
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { value: null, error: 'Количество корма должно быть корректным числом.' };
  }
  if (num <= 0) {
    return { value: null, error: 'Количество корма должно быть больше 0 кг.' };
  }
  if (num > 10_000_000) {
    return { value: null, error: 'Количество корма не должно превышать 10 000 000 кг.' };
  }
  return { value: round2(num) };
}

function parseRecordId(raw: string | string[] | undefined): number | null {
  const single = Array.isArray(raw) ? raw[0] : raw;
  const num = Number(single);
  if (!Number.isInteger(num) || num <= 0) {
    return null;
  }
  return num;
}

feedingRouter.get('/', (req, res) => {
  const rawGroup = typeof req.query.group === 'string' ? req.query.group.trim() : '';
  const rawFrom = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const rawTo = typeof req.query.to === 'string' ? req.query.to.trim() : '';
  const rawAnimalId = typeof req.query.animalId === 'string' ? req.query.animalId.trim() : '';

  if (rawFrom && !isValidIsoDate(rawFrom)) {
    res.status(400).json({ ok: false, error: 'Дата начала периода должна быть в формате ГГГГ-ММ-ДД.' });
    return;
  }
  if (rawTo && !isValidIsoDate(rawTo)) {
    res.status(400).json({ ok: false, error: 'Дата окончания периода должна быть в формате ГГГГ-ММ-ДД.' });
    return;
  }
  if (rawFrom && rawTo && rawFrom > rawTo) {
    res.status(400).json({ ok: false, error: 'Дата начала периода не может быть позже даты окончания.' });
    return;
  }

  let selectedAnimalId: number | null = null;
  if (rawAnimalId) {
    const parsed = Number(rawAnimalId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      res.status(400).json({ ok: false, error: 'Некорректный ID животного.' });
      return;
    }
    selectedAnimalId = parsed;
  }

  const db = getDb();

  // Active registry groups + milk_tests summaries per group (without fan-out)
  const groupAnimalCounts = db
    .prepare(
      `SELECT
         group_canonical AS group_name,
         COUNT(*) AS total_count,
         SUM(CASE WHEN status_canonical = 'в стаде' THEN 1 ELSE 0 END) AS in_herd_count
       FROM animals
       WHERE group_canonical IS NOT NULL AND TRIM(group_canonical) != ''
       GROUP BY group_canonical`
    )
    .all() as Array<{ group_name: string; total_count: number; in_herd_count: number }>;

  const groupMilkCounts = db
    .prepare(
      `SELECT
         a.group_canonical AS group_name,
         COUNT(m.id) AS milk_tests_count,
         MAX(m.test_date) AS latest_milk_date
       FROM milk_tests m
       INNER JOIN animals a ON a.id = m.animal_id
       WHERE a.group_canonical IS NOT NULL
         AND TRIM(a.group_canonical) != ''
         AND m.milk_kg IS NOT NULL
       GROUP BY a.group_canonical`
    )
    .all() as Array<{ group_name: string; milk_tests_count: number; latest_milk_date: string | null }>;

  const milkCountByGroup = new Map(groupMilkCounts.map((g) => [g.group_name, g]));
  const inHerdByGroup = new Map(groupAnimalCounts.map((g) => [g.group_name, g.in_herd_count]));

  const groups = groupAnimalCounts
    .map((g) => {
      const m = milkCountByGroup.get(g.group_name);
      return {
        groupName: g.group_name,
        inHerdCount: g.in_herd_count,
        totalRegistryCount: g.total_count,
        milkTestsCount: m?.milk_tests_count ?? 0,
        latestMilkDate: m?.latest_milk_date ?? null,
      };
    })
    .filter((g) => g.inHerdCount > 0 || g.milkTestsCount > 0)
    .sort((a, b) => b.inHerdCount - a.inHerdCount || a.groupName.localeCompare(b.groupName, 'ru'));

  const availableMilkRange = db
    .prepare(
      `SELECT
         COUNT(*) AS total_tests,
         MIN(test_date) AS min_date,
         MAX(test_date) AS max_date
       FROM milk_tests
       WHERE milk_kg IS NOT NULL AND test_date IS NOT NULL`
    )
    .get() as { total_tests: number; min_date: string | null; max_date: string | null };

  // Filter feeding records (overlapping period_start..period_end with [rawFrom..rawTo])
  const feedWhere: string[] = [];
  const feedParams: string[] = [];
  if (rawGroup) {
    feedWhere.push('group_name = ?');
    feedParams.push(rawGroup);
  }
  if (rawFrom) {
    feedWhere.push('period_end >= ?');
    feedParams.push(rawFrom);
  }
  if (rawTo) {
    feedWhere.push('period_start <= ?');
    feedParams.push(rawTo);
  }
  const feedWhereSql = feedWhere.length > 0 ? `WHERE ${feedWhere.join(' AND ')}` : '';

  const feedRows = db
    .prepare(
      `SELECT
         id,
         group_name,
         feed_type,
         quantity_kg,
         period_start,
         period_end,
         comment,
         created_by_role,
         created_by_user,
         created_at,
         updated_at
       FROM feeding_records
       ${feedWhereSql}
       ORDER BY period_start DESC, id DESC
       LIMIT 200`
    )
    .all(...feedParams) as Array<{
    id: number;
    group_name: string;
    feed_type: string;
    quantity_kg: number;
    period_start: string;
    period_end: string;
    comment: string | null;
    created_by_role: string;
    created_by_user: string;
    created_at: string;
    updated_at: string;
  }>;

  const milkStatsForRecordStmt = db.prepare(
    `SELECT
       COUNT(*) AS tests_count,
       COUNT(DISTINCT m.animal_id) AS cows_tested_count,
       ROUND(AVG(m.milk_kg), 2) AS avg_milk_kg,
       ROUND(MIN(m.milk_kg), 2) AS min_milk_kg,
       ROUND(MAX(m.milk_kg), 2) AS max_milk_kg,
       ROUND(AVG(m.fat_pct), 2) AS avg_fat_pct,
       ROUND(AVG(m.protein_pct), 2) AS avg_protein_pct,
       GROUP_CONCAT(DISTINCT m.test_date) AS test_dates_raw
     FROM milk_tests m
     INNER JOIN animals a ON a.id = m.animal_id
     WHERE a.group_canonical = ?
       AND m.milk_kg IS NOT NULL
       AND m.test_date >= ?
       AND m.test_date <= ?`
  );

  const records = feedRows.map((row) => {
    const daysCount = inclusiveDaysBetween(row.period_start, row.period_end);
    const avgKgPerDay = round2(row.quantity_kg / daysCount);
    const milkAgg = milkStatsForRecordStmt.get(row.group_name, row.period_start, row.period_end) as {
      tests_count: number;
      cows_tested_count: number;
      avg_milk_kg: number | null;
      min_milk_kg: number | null;
      max_milk_kg: number | null;
      avg_fat_pct: number | null;
      avg_protein_pct: number | null;
      test_dates_raw: string | null;
    };

    const testDates = milkAgg.test_dates_raw
      ? milkAgg.test_dates_raw.split(',').filter(Boolean).sort()
      : [];

    return {
      id: row.id,
      groupName: row.group_name,
      groupInHerdCount: inHerdByGroup.get(row.group_name) ?? 0,
      feedType: row.feed_type,
      quantityKg: row.quantity_kg,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      daysCount,
      avgKgPerDay,
      comment: row.comment,
      createdByRole: row.created_by_role,
      createdByUser: row.created_by_user,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      controlMilking: {
        testsCount: milkAgg.tests_count,
        cowsTestedCount: milkAgg.cows_tested_count,
        avgMilkKg: milkAgg.avg_milk_kg,
        minMilkKg: milkAgg.min_milk_kg,
        maxMilkKg: milkAgg.max_milk_kg,
        avgFatPct: milkAgg.avg_fat_pct,
        avgProteinPct: milkAgg.avg_protein_pct,
        testDates,
      },
    };
  });

  // Period control milking aggregates across filtered period/group
  const milkWhere: string[] = ['m.milk_kg IS NOT NULL', 'a.group_canonical IS NOT NULL'];
  const milkParams: string[] = [];
  if (rawGroup) {
    milkWhere.push('a.group_canonical = ?');
    milkParams.push(rawGroup);
  }
  if (rawFrom) {
    milkWhere.push('m.test_date >= ?');
    milkParams.push(rawFrom);
  }
  if (rawTo) {
    milkWhere.push('m.test_date <= ?');
    milkParams.push(rawTo);
  }
  const milkWhereSql = `WHERE ${milkWhere.join(' AND ')}`;

  const periodMilkOverall = db
    .prepare(
      `SELECT
         COUNT(*) AS tests_count,
         COUNT(DISTINCT m.animal_id) AS cows_tested_count,
         ROUND(AVG(m.milk_kg), 2) AS avg_milk_kg,
         ROUND(AVG(m.fat_pct), 2) AS avg_fat_pct,
         ROUND(AVG(m.protein_pct), 2) AS avg_protein_pct
       FROM milk_tests m
       INNER JOIN animals a ON a.id = m.animal_id
       ${milkWhereSql}`
    )
    .get(...milkParams) as {
    tests_count: number;
    cows_tested_count: number;
    avg_milk_kg: number | null;
    avg_fat_pct: number | null;
    avg_protein_pct: number | null;
  };

  const periodMilkByGroupRows = db
    .prepare(
      `SELECT
         a.group_canonical AS group_name,
         COUNT(*) AS tests_count,
         COUNT(DISTINCT m.animal_id) AS cows_tested_count,
         ROUND(AVG(m.milk_kg), 2) AS avg_milk_kg,
         ROUND(AVG(m.fat_pct), 2) AS avg_fat_pct,
         ROUND(AVG(m.protein_pct), 2) AS avg_protein_pct,
         MAX(m.test_date) AS latest_test_date
       FROM milk_tests m
       INNER JOIN animals a ON a.id = m.animal_id
       ${milkWhereSql}
       GROUP BY a.group_canonical`
    )
    .all(...milkParams) as Array<{
    group_name: string;
    tests_count: number;
    cows_tested_count: number;
    avg_milk_kg: number | null;
    avg_fat_pct: number | null;
    avg_protein_pct: number | null;
    latest_test_date: string | null;
  }>;

  const milkByGroupMap = new Map(periodMilkByGroupRows.map((r) => [r.group_name, r]));

  const feedByGroupMap = new Map<
    string,
    {
      feedingRecordsCount: number;
      totalFeedKg: number;
      feedTypes: Set<string>;
      minPeriodStart: string;
      maxPeriodEnd: string;
    }
  >();

  for (const rec of records) {
    const existing = feedByGroupMap.get(rec.groupName);
    if (!existing) {
      feedByGroupMap.set(rec.groupName, {
        feedingRecordsCount: 1,
        totalFeedKg: rec.quantityKg,
        feedTypes: new Set([rec.feedType]),
        minPeriodStart: rec.periodStart,
        maxPeriodEnd: rec.periodEnd,
      });
    } else {
      existing.feedingRecordsCount += 1;
      existing.totalFeedKg = round2(existing.totalFeedKg + rec.quantityKg);
      existing.feedTypes.add(rec.feedType);
      if (rec.periodStart < existing.minPeriodStart) existing.minPeriodStart = rec.periodStart;
      if (rec.periodEnd > existing.maxPeriodEnd) existing.maxPeriodEnd = rec.periodEnd;
    }
  }

  const comparisonGroupNames = new Set<string>([
    ...feedByGroupMap.keys(),
    ...milkByGroupMap.keys(),
  ]);

  const groupComparison = Array.from(comparisonGroupNames)
    .map((groupName) => {
      const f = feedByGroupMap.get(groupName);
      const m = milkByGroupMap.get(groupName);
      return {
        groupName,
        inHerdCount: inHerdByGroup.get(groupName) ?? 0,
        feedingRecordsCount: f?.feedingRecordsCount ?? 0,
        totalFeedKg: f?.totalFeedKg ?? 0,
        feedTypes: f ? Array.from(f.feedTypes) : [],
        feedingPeriodStart: f?.minPeriodStart ?? null,
        feedingPeriodEnd: f?.maxPeriodEnd ?? null,
        controlTestsCount: m?.tests_count ?? 0,
        cowsTestedCount: m?.cows_tested_count ?? 0,
        avgControlMilkKg: m?.avg_milk_kg ?? null,
        avgFatPct: m?.avg_fat_pct ?? null,
        avgProteinPct: m?.avg_protein_pct ?? null,
        latestTestDate: m?.latest_test_date ?? null,
      };
    })
    .sort((a, b) => {
      if (b.feedingRecordsCount !== a.feedingRecordsCount) {
        return b.feedingRecordsCount - a.feedingRecordsCount;
      }
      return b.controlTestsCount - a.controlTestsCount || a.groupName.localeCompare(b.groupName, 'ru');
    });

  // Group animal picker list when a group is selected
  const groupAnimals = rawGroup
    ? (db
        .prepare(
          `SELECT id, inv_number_raw, inzh_raw, nickname, status_canonical
           FROM animals
           WHERE group_canonical = ?
           ORDER BY CASE WHEN status_canonical = 'в стаде' THEN 0 ELSE 1 END,
                    CAST(inv_number_raw AS INTEGER) ASC,
                    inv_number_raw ASC
           LIMIT 300`
        )
        .all(rawGroup) as Array<{
        id: number;
        inv_number_raw: string | null;
        inzh_raw: string | null;
        nickname: string | null;
        status_canonical: string | null;
      }>).map((a) => ({
        id: a.id,
        invNumber: a.inv_number_raw,
        inzh: a.inzh_raw,
        nickname: a.nickname,
        status: a.status_canonical,
      }))
    : [];

  // Optional single-animal comparison view
  let selectedAnimalComparison: null | {
    animal: {
      id: number;
      invNumber: string | null;
      inzh: string | null;
      nickname: string | null;
      groupName: string | null;
      status: string | null;
    };
    milkTestsCount: number;
    avgMilkKg: number | null;
    avgFatPct: number | null;
    avgProteinPct: number | null;
    milkTests: Array<{
      id: number;
      testDate: string | null;
      milkKg: number | null;
      fatPct: number | null;
      proteinPct: number | null;
      scc: number | null;
      dim: number | null;
      lactationNumber: number | null;
    }>;
    groupFeedingRecords: Array<{
      id: number;
      feedType: string;
      quantityKg: number;
      periodStart: string;
      periodEnd: string;
      daysCount: number;
      avgKgPerDay: number;
      comment: string | null;
    }>;
    note: string;
  } = null;

  if (selectedAnimalId !== null) {
    const animalRow = db
      .prepare(
        `SELECT id, inv_number_raw, inzh_raw, nickname, group_canonical, status_canonical
         FROM animals
         WHERE id = ?`
      )
      .get(selectedAnimalId) as
      | {
          id: number;
          inv_number_raw: string | null;
          inzh_raw: string | null;
          nickname: string | null;
          group_canonical: string | null;
          status_canonical: string | null;
        }
      | undefined;

    if (animalRow) {
      const aMilkWhere = ['animal_id = ?', 'milk_kg IS NOT NULL'];
      const aMilkParams: Array<number | string> = [animalRow.id];
      if (rawFrom) {
        aMilkWhere.push('test_date >= ?');
        aMilkParams.push(rawFrom);
      }
      if (rawTo) {
        aMilkWhere.push('test_date <= ?');
        aMilkParams.push(rawTo);
      }

      const animalMilkRows = db
        .prepare(
          `SELECT id, test_date, milk_kg, fat_pct, protein_pct, scc, dim, lactation_number
           FROM milk_tests
           WHERE ${aMilkWhere.join(' AND ')}
           ORDER BY test_date DESC, id DESC
           LIMIT 60`
        )
        .all(...aMilkParams) as Array<{
        id: number;
        test_date: string | null;
        milk_kg: number | null;
        fat_pct: number | null;
        protein_pct: number | null;
        scc: number | null;
        dim: number | null;
        lactation_number: number | null;
      }>;

      const animalMilkAgg = db
        .prepare(
          `SELECT
             COUNT(*) AS cnt,
             ROUND(AVG(milk_kg), 2) AS avg_milk,
             ROUND(AVG(fat_pct), 2) AS avg_fat,
             ROUND(AVG(protein_pct), 2) AS avg_protein
           FROM milk_tests
           WHERE ${aMilkWhere.join(' AND ')}`
        )
        .get(...aMilkParams) as {
        cnt: number;
        avg_milk: number | null;
        avg_fat: number | null;
        avg_protein: number | null;
      };

      let groupFeedingForAnimal: Array<{
        id: number;
        feedType: string;
        quantityKg: number;
        periodStart: string;
        periodEnd: string;
        daysCount: number;
        avgKgPerDay: number;
        comment: string | null;
      }> = [];

      if (animalRow.group_canonical) {
        const gfWhere = ['group_name = ?'];
        const gfParams: string[] = [animalRow.group_canonical];
        if (rawFrom) {
          gfWhere.push('period_end >= ?');
          gfParams.push(rawFrom);
        }
        if (rawTo) {
          gfWhere.push('period_start <= ?');
          gfParams.push(rawTo);
        }
        const gfRows = db
          .prepare(
            `SELECT id, feed_type, quantity_kg, period_start, period_end, comment
             FROM feeding_records
             WHERE ${gfWhere.join(' AND ')}
             ORDER BY period_start DESC, id DESC
             LIMIT 50`
          )
          .all(...gfParams) as Array<{
          id: number;
          feed_type: string;
          quantity_kg: number;
          period_start: string;
          period_end: string;
          comment: string | null;
        }>;
        groupFeedingForAnimal = gfRows.map((r) => {
          const daysCount = inclusiveDaysBetween(r.period_start, r.period_end);
          return {
            id: r.id,
            feedType: r.feed_type,
            quantityKg: r.quantity_kg,
            periodStart: r.period_start,
            periodEnd: r.period_end,
            daysCount,
            avgKgPerDay: round2(r.quantity_kg / daysCount),
            comment: r.comment,
          };
        });
      }

      selectedAnimalComparison = {
        animal: {
          id: animalRow.id,
          invNumber: animalRow.inv_number_raw,
          inzh: animalRow.inzh_raw,
          nickname: animalRow.nickname,
          groupName: animalRow.group_canonical,
          status: animalRow.status_canonical,
        },
        milkTestsCount: animalMilkAgg.cnt,
        avgMilkKg: animalMilkAgg.avg_milk,
        avgFatPct: animalMilkAgg.avg_fat,
        avgProteinPct: animalMilkAgg.avg_protein,
        milkTests: animalMilkRows.map((m) => ({
          id: m.id,
          testDate: m.test_date,
          milkKg: m.milk_kg,
          fatPct: m.fat_pct,
          proteinPct: m.protein_pct,
          scc: m.scc,
          dim: m.dim,
          lactationNumber: m.lactation_number,
        })),
        groupFeedingRecords: groupFeedingForAnimal,
        note: 'Кормление в этой версии вносится на группу целиком, без индивидуального взвешивания на одну корову. Поэтому рядом с контрольными дойками выбранного животного показаны записи кормления его текущей группы.',
      };
    }
  }

  const totalFeedKg = round2(records.reduce((sum, r) => sum + r.quantityKg, 0));

  res.json({
    ok: true,
    filters: {
      group: rawGroup || null,
      from: rawFrom || null,
      to: rawTo || null,
      animalId: selectedAnimalId,
    },
    suggestedFeedTypes: SUGGESTED_FEED_TYPES,
    availableMilkRange: {
      totalTests: availableMilkRange.total_tests,
      minDate: availableMilkRange.min_date,
      maxDate: availableMilkRange.max_date,
    },
    groups,
    groupAnimals,
    summary: {
      feedingRecordsCount: records.length,
      totalFeedKg,
      periodControlTestsCount: periodMilkOverall.tests_count,
      periodCowsTestedCount: periodMilkOverall.cows_tested_count,
      periodAvgControlMilkKg: periodMilkOverall.avg_milk_kg,
      periodAvgFatPct: periodMilkOverall.avg_fat_pct,
      periodAvgProteinPct: periodMilkOverall.avg_protein_pct,
    },
    groupComparison,
    records,
    selectedAnimalComparison,
    methodology: {
      sourceNote:
        'В исходной книге Excel отсутствуют сведения о рационах, видах и количестве кормов. Поэтому записи о кормлении вводятся специалистами вручную в этом разделе, а показатели удоя берутся только из фактических записей таблицы контрольных доек (milk_tests).',
      calculationNote:
        'Для каждой записи о кормлении вычисляется число календарных дней периода и средний ввод корма в кг/день (количество корма / число дней). Рядом выводятся только те контрольные дойки коров выбранной группы, даты которых попадают в тот же период (средний, минимальный и максимальный контрольный удой за дойку, а также средние жир и белок).',
      limitationsNote:
        'Контрольные дойки — это периодические разовые измерения, а не валовой удой и не объём проданного молока за весь период. Привязка к группе идёт по текущей группе животного в реестре. Система не подбирает «лучший рацион», не рассчитывает экономию корма и не даёт зоотехнических или ветеринарных рекомендаций — окончательную оценку делает специалист.',
    },
  });
});

feedingRouter.post(
  '/',
  requireRole(['zootechnician', 'manager'], 'добавление записи о кормлении'),
  (req, res) => {
    const body = req.body ?? {};
    const groupName = typeof body.groupName === 'string' ? body.groupName.trim() : '';
    const feedType = typeof body.feedType === 'string' ? body.feedType.trim().replace(/\s+/g, ' ') : '';
    const periodStart = typeof body.periodStart === 'string' ? body.periodStart.trim() : '';
    const rawPeriodEnd = typeof body.periodEnd === 'string' ? body.periodEnd.trim() : '';
    const periodEnd = rawPeriodEnd || periodStart;

    if (!groupName || groupName.length > 80) {
      res.status(400).json({ ok: false, error: 'Выберите группу животных из списка.' });
      return;
    }
    if (feedType.length < 2 || feedType.length > 120) {
      res.status(400).json({ ok: false, error: 'Укажите вид корма (от 2 до 120 символов).' });
      return;
    }

    const kgCheck = parsePositiveKg(body.quantityKg);
    if (kgCheck.error || kgCheck.value === null) {
      res.status(400).json({ ok: false, error: kgCheck.error });
      return;
    }

    if (!isValidIsoDate(periodStart)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату начала периода (ГГГГ-ММ-ДД).' });
      return;
    }
    if (!isValidIsoDate(periodEnd)) {
      res.status(400).json({ ok: false, error: 'Дата окончания периода должна быть в формате ГГГГ-ММ-ДД.' });
      return;
    }
    if (periodEnd < periodStart) {
      res.status(400).json({ ok: false, error: 'Дата окончания периода не может быть раньше даты начала.' });
      return;
    }

    const commentCheck = optionalComment(body.comment);
    if (commentCheck.error) {
      res.status(400).json({ ok: false, error: commentCheck.error });
      return;
    }

    const db = getDb();
    const knownGroup = db
      .prepare('SELECT 1 FROM animals WHERE group_canonical = ? LIMIT 1')
      .get(groupName);
    if (!knownGroup) {
      res.status(400).json({ ok: false, error: `Группа «${groupName}» не найдена в реестре животных.` });
      return;
    }

    const actor = req.demoActor!;
    const nowIso = new Date().toISOString();

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const ins = db
        .prepare(
          `INSERT INTO feeding_records (
             group_name, feed_type, quantity_kg, period_start, period_end,
             comment, created_by_role, created_by_user, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          groupName,
          feedType,
          kgCheck.value,
          periodStart,
          periodEnd,
          commentCheck.value,
          actor.roleLabel,
          actor.userName,
          nowIso,
          nowIso
        );

      const newId = Number(ins.lastInsertRowid);
      const periodText = periodStart === periodEnd ? periodStart : `${periodStart}..${periodEnd}`;
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run(
        nowIso,
        actor.userName,
        actor.roleLabel,
        'create_feeding_record',
        'feeding_record',
        `Кормление группы «${groupName}» за ${periodText}: ${feedType} — ${kgCheck.value} кг`,
        JSON.stringify({
          id: newId,
          groupName,
          feedType,
          quantityKg: kgCheck.value,
          periodStart,
          periodEnd,
          comment: commentCheck.value,
        })
      );

      db.exec('COMMIT');
      inTx = false;

      res.status(201).json({
        ok: true,
        id: newId,
        groupName,
        feedType,
        quantityKg: kgCheck.value,
        periodStart,
        periodEnd,
      });
    } catch (err) {
      if (inTx) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
      }
      const message = err instanceof Error ? err.message : 'Не удалось сохранить запись о кормлении';
      res.status(500).json({ ok: false, error: message });
    }
  }
);

feedingRouter.patch(
  '/:id',
  requireRole(['zootechnician', 'manager'], 'редактирование записи о кормлении'),
  (req, res) => {
    const id = parseRecordId(req.params.id);
    if (!id) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор записи кормления.' });
      return;
    }

    const body = req.body ?? {};
    const groupName = typeof body.groupName === 'string' ? body.groupName.trim() : '';
    const feedType = typeof body.feedType === 'string' ? body.feedType.trim().replace(/\s+/g, ' ') : '';
    const periodStart = typeof body.periodStart === 'string' ? body.periodStart.trim() : '';
    const rawPeriodEnd = typeof body.periodEnd === 'string' ? body.periodEnd.trim() : '';
    const periodEnd = rawPeriodEnd || periodStart;

    if (!groupName || groupName.length > 80) {
      res.status(400).json({ ok: false, error: 'Выберите группу животных из списка.' });
      return;
    }
    if (feedType.length < 2 || feedType.length > 120) {
      res.status(400).json({ ok: false, error: 'Укажите вид корма (от 2 до 120 символов).' });
      return;
    }

    const kgCheck = parsePositiveKg(body.quantityKg);
    if (kgCheck.error || kgCheck.value === null) {
      res.status(400).json({ ok: false, error: kgCheck.error });
      return;
    }

    if (!isValidIsoDate(periodStart)) {
      res.status(400).json({ ok: false, error: 'Укажите корректную дату начала периода (ГГГГ-ММ-ДД).' });
      return;
    }
    if (!isValidIsoDate(periodEnd)) {
      res.status(400).json({ ok: false, error: 'Дата окончания периода должна быть в формате ГГГГ-ММ-ДД.' });
      return;
    }
    if (periodEnd < periodStart) {
      res.status(400).json({ ok: false, error: 'Дата окончания периода не может быть раньше даты начала.' });
      return;
    }

    const commentCheck = optionalComment(body.comment);
    if (commentCheck.error) {
      res.status(400).json({ ok: false, error: commentCheck.error });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM feeding_records WHERE id = ?')
      .get(id) as
      | {
          id: number;
          group_name: string;
          feed_type: string;
          quantity_kg: number;
          period_start: string;
          period_end: string;
          comment: string | null;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ ok: false, error: 'Запись о кормлении не найдена.' });
      return;
    }

    const knownGroup = db
      .prepare('SELECT 1 FROM animals WHERE group_canonical = ? LIMIT 1')
      .get(groupName);
    if (!knownGroup) {
      res.status(400).json({ ok: false, error: `Группа «${groupName}» не найдена в реестре животных.` });
      return;
    }

    const actor = req.demoActor!;
    const nowIso = new Date().toISOString();

    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      db.prepare(
        `UPDATE feeding_records
         SET group_name = ?,
             feed_type = ?,
             quantity_kg = ?,
             period_start = ?,
             period_end = ?,
             comment = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(groupName, feedType, kgCheck.value, periodStart, periodEnd, commentCheck.value, nowIso, id);

      const periodText = periodStart === periodEnd ? periodStart : `${periodStart}..${periodEnd}`;
      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run(
        nowIso,
        actor.userName,
        actor.roleLabel,
        'update_feeding_record',
        'feeding_record',
        `Изменено кормление #${id} группы «${groupName}» за ${periodText}: ${feedType} — ${kgCheck.value} кг`,
        JSON.stringify({
          id,
          before: {
            groupName: existing.group_name,
            feedType: existing.feed_type,
            quantityKg: existing.quantity_kg,
            periodStart: existing.period_start,
            periodEnd: existing.period_end,
            comment: existing.comment,
          },
          after: {
            groupName,
            feedType,
            quantityKg: kgCheck.value,
            periodStart,
            periodEnd,
            comment: commentCheck.value,
          },
        })
      );

      db.exec('COMMIT');
      inTx = false;

      res.json({ ok: true, id });
    } catch (err) {
      if (inTx) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
      }
      const message = err instanceof Error ? err.message : 'Не удалось обновить запись о кормлении';
      res.status(500).json({ ok: false, error: message });
    }
  }
);
