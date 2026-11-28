import cors from 'cors';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { PORT } from './config.js';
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
});
