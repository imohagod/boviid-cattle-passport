import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { REFERENCE_DIR, REFERENCE_EXCEL_NAME } from '../config.js';
import { getDb } from '../db/connection.js';
import { APP_TABLES } from '../db/schema.js';

export const healthRouter = Router();

healthRouter.get('/health', (req, res) => {
  const db = getDb();

  const tablesResult = db
    .prepare(
      "SELECT COUNT(*) as total FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    )
    .get() as { total: number };

  if (req.hasAccounts && !req.authSession) {
    res.json({
      ok: true,
      service: 'cattle-passport-server',
      dbReady: true,
      dbFile: 'data/cattle_passport.db',
      tablesCount: tablesResult.total,
      counts: {},
      referenceExcelExists: false,
      isDemoSeed: false,
      authRequired: true,
      implementedStage: 5,
      features: {
        sqlite: true,
        excelImport: true,
        realAnimalsRegistry: true,
        animalPassport: true,
        rolePermissions: true,
        tasksEngine: true,
      },
      timestamp: new Date().toISOString(),
    });
    return;
  }

  const counts: Record<string, number> = {};
  for (const table of APP_TABLES) {
    const row = db.prepare(`SELECT COUNT(*) as cnt FROM ${table}`).get() as { cnt: number };
    counts[table] = row.cnt;
  }

  const latestRun = db
    .prepare(
      `SELECT source_type FROM import_runs
       WHERE status = 'completed'
       ORDER BY id DESC LIMIT 1`
    )
    .get() as { source_type: string | null } | undefined;

  const referenceExcelExists = fs.existsSync(path.join(REFERENCE_DIR, REFERENCE_EXCEL_NAME));
  const isDemoSeed = (counts.animals ?? 0) > 0 && latestRun?.source_type === 'demo_seed';

  res.json({
    ok: true,
    service: 'cattle-passport-server',
    dbReady: true,
    dbFile: 'data/cattle_passport.db',
    tablesCount: tablesResult.total,
    counts,
    referenceExcelExists,
    isDemoSeed,
    implementedStage: 5,
    features: {
      sqlite: true,
      excelImport: true,
      realAnimalsRegistry: true,
      animalPassport: true,
      rolePermissions: true,
      tasksEngine: true,
    },
    timestamp: new Date().toISOString(),
  });
});
