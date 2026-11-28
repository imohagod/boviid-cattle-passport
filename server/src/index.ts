import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { CLIENT_DIST_DIR, PORT } from './config.js';
import { getDb } from './db/connection.js';
import { initDatabase } from './db/schema.js';
import { attachDemoActor } from './middleware/demoRole.js';
import { animalsRouter } from './routes/animals.js';
import { auditRouter } from './routes/audit.js';
import { eventsRouter } from './routes/events.js';
import { healthRouter } from './routes/health.js';
import { importRouter } from './routes/import.js';
import { overviewRouter } from './routes/overview.js';
import { tasksRouter } from './routes/tasks.js';

const db = getDb();
initDatabase(db);

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());
app.use(attachDemoActor);

app.use('/api', healthRouter);
app.use('/api/import', importRouter);
app.use('/api/overview', overviewRouter);
app.use('/api/events', eventsRouter);
app.use('/api/animals', animalsRouter);
app.use('/api', eventsRouter);
app.use('/api/audit', auditRouter);
app.use('/api/tasks', tasksRouter);

// API 404 always returns JSON (never falls back to SPA index.html)
app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, error: 'Маршрут API не найден' });
});

const clientIndexPath = path.join(CLIENT_DIST_DIR, 'index.html');
const hasBuiltClient = fs.existsSync(clientIndexPath);
if (hasBuiltClient) {
  app.use(express.static(CLIENT_DIST_DIR, { dotfiles: 'ignore' }));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
      res.sendFile(clientIndexPath);
      return;
    }
    next();
  });
}

app.use((_req, res) => {
  res.status(404).json({ ok: false, error: 'Маршрут не найден' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Ошибка сервера:', err);
  res.status(500).json({
    ok: false,
    error: err instanceof Error ? err.message : 'Внутренняя ошибка сервера',
  });
});

app.listen(PORT, () => {
  console.log(`Сервер «Цифровой паспорт КРС» запущен: http://localhost:${PORT}`);
  console.log(`Проверка состояния и SQLite: http://localhost:${PORT}/api/health`);
  if (hasBuiltClient) {
    console.log(`Собранный сайт и API доступны по одному адресу: http://localhost:${PORT}`);
  } else {
    console.log('Собранный клиент (client/dist) не найден — используется режим API (или запустите npm run build).');
  }
});
