import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { getDb } from '../db/connection.js';
import { initDatabase } from '../db/schema.js';
import { addDaysToIso } from '../import/normalizers.js';

export function seedDemoDatabase(
  db: DatabaseSync,
  options: { force?: boolean } = {}
): boolean {
  const force = Boolean(options.force);
  initDatabase(db);

  const existingRealRun = db
    .prepare(
      `SELECT id, filename, source_type FROM import_runs
       WHERE status = 'completed' AND source_type IN ('reference', 'upload')
       ORDER BY id DESC LIMIT 1`
    )
    .get() as { id: number; filename: string; source_type: string } | undefined;

  const existingAnimals = (
    db.prepare('SELECT COUNT(*) as cnt FROM animals').get() as { cnt: number }
  ).cnt;

  if (existingRealRun && existingAnimals > 0 && !force) {
    console.log(
      `[seed:demo] Отмена: в базе уже загружены реальные данные («${existingRealRun.filename}», животных: ${existingAnimals}).`
    );
    console.log(
      '[seed:demo] Демо-данные не смешиваются с реальным импортом. Для принудительной замены запустите с флагом --force.'
    );
    return false;
  }

  const today = new Date().toISOString().slice(0, 10);
  const withdrawalEnd = addDaysToIso(today, 3 + 5)!; // курс 4 дн. (начало + 3) + ожидание 5 дн.

  let inTx = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    inTx = true;

    db.exec(`
      DELETE FROM disposals;
      DELETE FROM movements;
      DELETE FROM vet_events;
      DELETE FROM vet_treatments;
      DELETE FROM milk_tests;
      DELETE FROM calvings;
      DELETE FROM inseminations;
      UPDATE audit_logs SET animal_id = NULL;
      UPDATE manual_tasks SET animal_id = NULL;
      UPDATE animals SET mother_animal_id = NULL;
      DELETE FROM animals;
      DELETE FROM bulls;
      DELETE FROM import_issues;
      DELETE FROM import_runs;
    `);

    const bullRes = db
      .prepare(
        `INSERT INTO bulls (code, nickname, breed, supplier, country)
         VALUES ('DEMO-HO-0001', '[ДЕМО] Бык-Тест', 'Голштинская', '[ДЕМО] Поставщик', 'Демо-пример')`
      )
      .run();
    const bullId = Number(bullRes.lastInsertRowid);

    const insAnimal = db.prepare(`
      INSERT INTO animals (
        inv_number_raw, inzh_raw, inzh_norm, nickname, sex,
        breed_raw, breed_canonical, birth_date, birth_date_raw,
        mother_animal_id, mother_raw, father_bull_id, father_raw,
        origin, origin_country_number, arrival_date, arrival_date_raw,
        group_raw, group_canonical, status_raw, status_canonical, note, source_row
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, NULL)
    `);

    // 1. Буренка-Тест (дойная, с лечением и ожиданием по молоку на сегодня + УЗИ без результата)
    const a1 = Number(
      insAnimal.run(
        'DEMO-101',
        'KZTDEMO000001',
        'KZTDEMO000001',
        '[ДЕМО] Буренка-Тест',
        'тёлка',
        'Голштинская',
        'Голштинская',
        '2022-04-10',
        '2022-04-10',
        bullId,
        '[ДЕМО] Бык-Тест (DEMO-HO-0001)',
        'собственного воспроизводства',
        'Дойное 1',
        'Дойное 1',
        'в стаде',
        'в стаде',
        '[ДЕМО] Вымышленная запись для ознакомления без Excel'
      ).lastInsertRowid
    );

    // 2. Звёздочка-Тест (расхождение группы между Реестром и последним перемещением)
    const a2 = Number(
      insAnimal.run(
        'DEMO-102',
        'KZTDEMO000002',
        'KZTDEMO000002',
        '[ДЕМО] Звёздочка-Тест',
        'тёлка',
        'Чёрно-пёстрая',
        'Чёрно-пёстрая',
        '2023-02-14',
        '2023-02-14',
        bullId,
        '[ДЕМО] Бык-Тест (DEMO-HO-0001)',
        'собственного воспроизводства',
        'Раздой',
        'Раздой',
        'в стаде',
        'в стаде',
        '[ДЕМО] Пример расхождения группы'
      ).lastInsertRowid
    );

    // 3. Неполная-Тест (без ИНЖ и без доек)
    insAnimal.run(
      'DEMO-103',
      null,
      null,
      '[ДЕМО] Неполная-Тест',
      'тёлка',
      'Голштинская',
      'Голштинская',
      '2023-05-20',
      '2023-05-20',
      null,
      null,
      'собственного воспроизводства',
      'Дойное 2',
      'Дойное 2',
      'в стаде',
      'в стаде',
      '[ДЕМО] Пример неполной истории (нет ИНЖ, нет родителей, нет доек)'
    );

    // 4-5. Повторный инв. № DEMO-104 (архивная и новая)
    const a4 = Number(
      insAnimal.run(
        'DEMO-104',
        'KZTDEMO000004',
        'KZTDEMO000004',
        '[ДЕМО] Повтор-Архив',
        'тёлка',
        'Голштинская',
        'Голштинская',
        '2021-03-10',
        '2021-03-10',
        null,
        null,
        'покупка, Казахстан',
        null,
        null,
        'выбыла',
        'выбыло',
        '[ДЕМО] Выбывшее животное со старым ошейником DEMO-104'
      ).lastInsertRowid
    );

    insAnimal.run(
      'DEMO-104',
      'KZTDEMO000005',
      'KZTDEMO000005',
      '[ДЕМО] Повтор-Активная',
      'тёлка',
      'Голштинская',
      'Голштинская',
      '2025-05-12',
      '2025-05-12',
      bullId,
      '[ДЕМО] Бык-Тест (DEMO-HO-0001)',
      'собственного воспроизводства',
      'Тёлки 6-12 мес.',
      'Тёлки 6-12 мес.',
      'в стаде',
      'в стаде',
      '[ДЕМО] Молодое животное с повторно использованным номером DEMO-104'
    );

    // Связанные события для Буренки-Тест (a1)
    db.prepare(
      `INSERT INTO calvings (cow_animal_id, cow_inv_raw, calving_date, calving_date_raw, lactation_number, calving_ease, calf_sex_raw, calf_weight_kg, match_status)
       VALUES (?, 'DEMO-101', '2026-08-01', '2026-08-01', 2, 'лёгкий', 'тёлочка', 36, 'matched')`
    ).run(a1);

    db.prepare(
      `INSERT INTO milk_tests (animal_id, animal_inv_raw, test_date, test_date_raw, milk_kg, milk_raw, fat_pct, protein_pct, scc, dim, lactation_number, match_status)
       VALUES (?, 'DEMO-101', '2026-10-15', '2026-10-15', 29.4, '29.4', 3.85, 3.28, 110, 75, 2, 'matched')`
    ).run(a1);

    db.prepare(
      `INSERT INTO inseminations (animal_id, inv_number_raw, event_date, event_date_raw, bull_id, bull_raw, technician, detection_method, match_status)
       VALUES (?, 'DEMO-101', ?, ?, ?, 'DEMO-HO-0001', '[ДЕМО] Техник', 'наблюдение', 'matched')`
    ).run(a1, addDaysToIso(today, -35), addDaysToIso(today, -35), bullId);

    db.prepare(
      `INSERT INTO vet_treatments (animal_id, animal_raw, event_date, event_date_raw, diagnosis_raw, diagnosis_canonical, drug, dose, route, course_days, milk_withdrawal_days, milk_withdrawal_until, vet_name, match_status)
       VALUES (?, 'DEMO-101', ?, ?, '[ДЕМО] Мастит (пример)', 'Мастит', '[ДЕМО] Тест-препарат', '1 шприц', 'интрацистернально', 4, 5, ?, '[ДЕМО] Ветврач', 'matched')`
    ).run(a1, today, today, withdrawalEnd);

    db.prepare(
      `INSERT INTO vet_events (animal_id, inzh_raw, inzh_norm, event_date, event_date_raw, event_name, method_or_drug, batch_series, result_raw, result_canonical, match_status)
       VALUES (?, 'KZTDEMO000001', 'KZTDEMO000001', '2026-09-10', '2026-09-10', '[ДЕМО] Исследование на бруцеллёз', 'РБП, РА', 'DEMO-26', 'отрицательно', 'отрицательно', 'matched')`
    ).run(a1);

    // Несопоставленная запись Ветжурнала только по кличке
    db.prepare(
      `INSERT INTO vet_treatments (animal_id, animal_raw, event_date, event_date_raw, diagnosis_raw, diagnosis_canonical, drug, course_days, milk_withdrawal_days, milk_withdrawal_until, vet_name, match_status)
       VALUES (NULL, '[ДЕМО] Буренка-Тест', ?, ?, '[ДЕМО] Кетоз (пример)', 'Кетоз', '[ДЕМО] Раствор', 3, 3, ?, '[ДЕМО] Ветврач', 'unmatched_nickname')`
    ).run(today, today, addDaysToIso(today, 2 + 3));

    // Перемещение с расхождением группы у Звёздочки-Тест (a2)
    db.prepare(
      `INSERT INTO movements (animal_id, inv_number_raw, event_date, event_date_raw, from_group_raw, from_group_canonical, to_group_raw, to_group_canonical, reason, match_status)
       VALUES (?, 'DEMO-102', '2026-10-01', '2026-10-01', 'Раздой', 'Раздой', 'Дойное 1', 'Дойное 1', '[ДЕМО] перевод по удою', 'matched')`
    ).run(a2);

    // Выбытие у архивного животного a4
    db.prepare(
      `INSERT INTO disposals (animal_id, inzh_raw, inzh_norm, inv_number_raw, event_date, event_date_raw, disposal_type, reason, live_weight_kg, live_weight_raw, act_number, match_status)
       VALUES (?, 'KZTDEMO000004', 'KZTDEMO000004', 'DEMO-104', '2024-06-01', '2024-06-01', 'выбраковка', '[ДЕМО] тестовое выбытие', 540, '540', 'DEMO-1/24', 'matched')`
    ).run(a4);

    const demoSummary = {
      filename: '[ДЕМО] Вымышленный тестовый набор (не из Excel)',
      sourceType: 'demo_seed',
      fileHash: 'demo-seed',
      durationMs: 1,
      totalRows: 13,
      totalInserted: 13,
      totalMatched: 12,
      totalUnmatchedOrAmbiguous: 1,
      totalSkipped: 0,
      totalIssues: 1,
      sheets: [
        {
          sheetName: 'Демо-набор',
          tableName: 'animals',
          totalRows: 5,
          insertedRows: 5,
          matchedRows: 4,
          unmatchedOrAmbiguousRows: 1,
          skippedRows: 0,
          normalizedFormatsCount: 0,
          issuesCount: 1,
          topReasons: [
            {
              type: 'nickname_only_not_linked',
              label: '[ДЕМО] Несопоставленная запись по одной кличке',
              count: 1,
              severity: 'error',
            },
          ],
        },
      ],
    };

    const runRes = db
      .prepare(
        `INSERT INTO import_runs (filename, file_hash, source_type, status, finished_at, summary_json)
         VALUES ('[ДЕМО] Вымышленный тестовый набор (не из Excel)', 'demo-seed', 'demo_seed', 'completed', datetime('now'), ?)`
      )
      .run(JSON.stringify(demoSummary));
    const runId = Number(runRes.lastInsertRowid);

    db.prepare(
      `INSERT INTO import_issues (import_run_id, sheet_name, row_number, issue_type, severity, raw_identifier, raw_value, message, raw_row_json)
       VALUES (?, 'Ветжурнал', NULL, 'nickname_only_not_linked', 'error', '[ДЕМО] Буренка-Тест', ?, '[ДЕМО] Пример несопоставленной записи по кличке (не привязана автоматически).', ?)`
    ).run(
      runId,
      today,
      JSON.stringify({
        Дата: today,
        Животное: '[ДЕМО] Буренка-Тест',
        Диагноз: '[ДЕМО] Кетоз (пример)',
        Препарат: '[ДЕМО] Раствор',
        'Ожидание по молоку, дн.': '3',
      })
    );

    db.prepare(
      `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary)
       VALUES (?, 'Команда seed:demo', 'Система', NULL, 'demo_seed', 'import_runs', 'Загружен вымышленный демонстрационный набор (5 животных [ДЕМО])')`
    ).run(new Date().toISOString());

    db.exec('COMMIT');
    inTx = false;
    console.log('[seed:demo] Загружены вымышленные [ДЕМО] данные (5 животных, 1 бык, примеры событий).');
    return true;
  } catch (err) {
    if (inTx) db.exec('ROLLBACK');
    throw err;
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  seedDemoDatabase(getDb(), { force: process.argv.includes('--force') });
}
