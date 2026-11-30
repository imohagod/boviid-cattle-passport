import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PORT = Number(process.env.PORT) || 3001;
export const HOST = process.env.HOST || '0.0.0.0';
export const AUTO_SEED_DEMO = process.env.AUTO_SEED_DEMO === 'true';
export const BOOTSTRAP_SECRET = (process.env.BOOTSTRAP_SECRET ?? '').trim();
export const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT_DIR, 'data');
export const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(DATA_DIR, 'cattle_passport.db');
export const REFERENCE_DIR = process.env.REFERENCE_DIR
  ? path.resolve(process.env.REFERENCE_DIR)
  : path.join(ROOT_DIR, 'reference');
export const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');
export const REFERENCE_EXCEL_NAME = 'Кейс 1. Набор данных.xlsx';
