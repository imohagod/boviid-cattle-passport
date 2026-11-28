import type { DatabaseSync } from 'node:sqlite';

export const APP_TABLES = [
  'bulls',
  'animals',
  'inseminations',
  'calvings',
  'milk_tests',
  'vet_treatments',
  'vet_events',
  'movements',
  'disposals',
  'import_runs',
  'import_issues',
  'audit_logs',
  'manual_tasks',
] as const;

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/**
 * Initializes the local SQLite schema for the cattle passport prototype
 * and applies additive column migrations for existing databases.
 */
export function initDatabase(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bulls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      nickname TEXT NOT NULL,
      breed TEXT,
      supplier TEXT,
      country TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS animals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inv_number_raw TEXT,
      inzh_raw TEXT,
      inzh_norm TEXT,
      nickname TEXT,
      sex TEXT,
      breed_raw TEXT,
      breed_canonical TEXT,
      birth_date TEXT,
      birth_date_raw TEXT,
      mother_animal_id INTEGER REFERENCES animals(id),
      mother_raw TEXT,
      father_bull_id INTEGER REFERENCES bulls(id),
      father_raw TEXT,
      origin TEXT,
      origin_country_number TEXT,
      arrival_date TEXT,
      arrival_date_raw TEXT,
      group_raw TEXT,
      group_canonical TEXT,
      status_raw TEXT,
      status_canonical TEXT,
      note TEXT,
      completeness_score INTEGER,
      completeness_flags_json TEXT,
      source_row INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS inseminations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      animal_id INTEGER REFERENCES animals(id),
      inv_number_raw TEXT,
      event_date TEXT,
      event_date_raw TEXT,
      bull_id INTEGER REFERENCES bulls(id),
      bull_raw TEXT,
      sexed_semen TEXT,
      technician TEXT,
      detection_method TEXT,
      ultrasound_date TEXT,
      ultrasound_date_raw TEXT,
      ultrasound_result TEXT,
      match_status TEXT NOT NULL DEFAULT 'pending',
      source_row INTEGER
    );

    CREATE TABLE IF NOT EXISTS calvings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cow_animal_id INTEGER REFERENCES animals(id),
      cow_inv_raw TEXT,
      calving_date TEXT,
      calving_date_raw TEXT,
      lactation_number INTEGER,
      calving_ease TEXT,
      calf_sex_raw TEXT,
      calf_weight_kg REAL,
      calf_weight_raw TEXT,
      calf_animal_id INTEGER REFERENCES animals(id),
      calf_inv_raw TEXT,
      note TEXT,
      match_status TEXT NOT NULL DEFAULT 'pending',
      source_row INTEGER
    );

    CREATE TABLE IF NOT EXISTS milk_tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      animal_id INTEGER REFERENCES animals(id),
      animal_inv_raw TEXT,
      test_date TEXT,
      test_date_raw TEXT,
      milk_kg REAL,
      milk_raw TEXT,
      fat_pct REAL,
      protein_pct REAL,
      scc INTEGER,
      dim INTEGER,
      lactation_number INTEGER,
      match_status TEXT NOT NULL DEFAULT 'pending',
      source_row INTEGER
    );

    CREATE TABLE IF NOT EXISTS vet_treatments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      animal_id INTEGER REFERENCES animals(id),
      animal_raw TEXT,
      event_date TEXT,
      event_date_raw TEXT,
      diagnosis_raw TEXT,
      diagnosis_canonical TEXT,
      drug TEXT,
      dose TEXT,
      route TEXT,
      course_days INTEGER,
      milk_withdrawal_days INTEGER,
      milk_withdrawal_until TEXT,
      vet_name TEXT,
      match_status TEXT NOT NULL DEFAULT 'pending',
      source_row INTEGER
    );

    CREATE TABLE IF NOT EXISTS vet_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      animal_id INTEGER REFERENCES animals(id),
      inzh_raw TEXT,
      inzh_norm TEXT,
      event_date TEXT,
      event_date_raw TEXT,
      event_name TEXT,
      method_or_drug TEXT,
      batch_series TEXT,
      result_raw TEXT,
      result_canonical TEXT,
      match_status TEXT NOT NULL DEFAULT 'pending',
      source_row INTEGER
    );

    CREATE TABLE IF NOT EXISTS movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      animal_id INTEGER REFERENCES animals(id),
      inv_number_raw TEXT,
      event_date TEXT,
      event_date_raw TEXT,
      from_group_raw TEXT,
      from_group_canonical TEXT,
      to_group_raw TEXT,
      to_group_canonical TEXT,
      reason TEXT,
      match_status TEXT NOT NULL DEFAULT 'pending',
      source_row INTEGER
    );

    CREATE TABLE IF NOT EXISTS disposals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      animal_id INTEGER REFERENCES animals(id),
      inzh_raw TEXT,
      inzh_norm TEXT,
      inv_number_raw TEXT,
      event_date TEXT,
      event_date_raw TEXT,
      disposal_type TEXT,
      reason TEXT,
      live_weight_kg REAL,
      live_weight_raw TEXT,
      act_number TEXT,
      match_status TEXT NOT NULL DEFAULT 'pending',
      source_row INTEGER
    );

    CREATE TABLE IF NOT EXISTS import_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      file_hash TEXT,
      source_type TEXT,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      finished_at TEXT,
      status TEXT NOT NULL,
      summary_json TEXT
    );

    CREATE TABLE IF NOT EXISTS import_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      import_run_id INTEGER REFERENCES import_runs(id),
      sheet_name TEXT NOT NULL,
      row_number INTEGER,
      issue_type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'warning',
      raw_identifier TEXT,
      raw_value TEXT,
      message TEXT NOT NULL,
      raw_row_json TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      animal_id INTEGER REFERENCES animals(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      payload_json TEXT
    );

    CREATE TABLE IF NOT EXISTS manual_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      animal_id INTEGER REFERENCES animals(id),
      title TEXT NOT NULL,
      reason TEXT NOT NULL,
      task_type TEXT NOT NULL DEFAULT 'manual',
      due_date TEXT,
      assigned_role TEXT NOT NULL,
      assigned_user TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      created_by_role TEXT NOT NULL,
      created_by_user TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  ensureColumn(db, 'animals', 'birth_date_raw', 'TEXT');
  ensureColumn(db, 'animals', 'arrival_date_raw', 'TEXT');
  ensureColumn(db, 'animals', 'source_row', 'INTEGER');
  ensureColumn(db, 'inseminations', 'event_date_raw', 'TEXT');
  ensureColumn(db, 'inseminations', 'ultrasound_date_raw', 'TEXT');
  ensureColumn(db, 'calvings', 'calving_date_raw', 'TEXT');
  ensureColumn(db, 'calvings', 'calf_weight_raw', 'TEXT');
  ensureColumn(db, 'milk_tests', 'test_date_raw', 'TEXT');
  ensureColumn(db, 'vet_treatments', 'event_date_raw', 'TEXT');
  ensureColumn(db, 'vet_events', 'event_date_raw', 'TEXT');
  ensureColumn(db, 'movements', 'event_date_raw', 'TEXT');
  ensureColumn(db, 'disposals', 'event_date_raw', 'TEXT');
  ensureColumn(db, 'disposals', 'live_weight_raw', 'TEXT');
  ensureColumn(db, 'import_runs', 'file_hash', 'TEXT');
  ensureColumn(db, 'import_runs', 'source_type', 'TEXT');
  ensureColumn(db, 'import_issues', 'raw_row_json', 'TEXT');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_animals_inzh_norm ON animals(inzh_norm);
    CREATE INDEX IF NOT EXISTS idx_animals_inv_raw ON animals(inv_number_raw);
    CREATE INDEX IF NOT EXISTS idx_inseminations_animal ON inseminations(animal_id);
    CREATE INDEX IF NOT EXISTS idx_calvings_cow ON calvings(cow_animal_id);
    CREATE INDEX IF NOT EXISTS idx_milk_tests_animal ON milk_tests(animal_id);
    CREATE INDEX IF NOT EXISTS idx_vet_treatments_animal ON vet_treatments(animal_id);
    CREATE INDEX IF NOT EXISTS idx_vet_events_animal ON vet_events(animal_id);
    CREATE INDEX IF NOT EXISTS idx_vet_events_inzh_norm ON vet_events(inzh_norm);
    CREATE INDEX IF NOT EXISTS idx_movements_animal ON movements(animal_id);
    CREATE INDEX IF NOT EXISTS idx_disposals_animal ON disposals(animal_id);
    CREATE INDEX IF NOT EXISTS idx_import_issues_run ON import_issues(import_run_id);
    CREATE INDEX IF NOT EXISTS idx_import_issues_sheet_type ON import_issues(import_run_id, sheet_name, issue_type);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_animal ON audit_logs(animal_id);
    CREATE INDEX IF NOT EXISTS idx_manual_tasks_animal ON manual_tasks(animal_id);
    CREATE INDEX IF NOT EXISTS idx_manual_tasks_status ON manual_tasks(status);
  `);
}
