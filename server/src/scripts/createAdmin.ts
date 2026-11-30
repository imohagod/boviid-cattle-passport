import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  hashPassword,
  validateFullName,
  validateLogin,
  validatePassword,
} from '../auth/password.js';
import { getDb } from '../db/connection.js';
import { initDatabase } from '../db/schema.js';

async function main(): Promise<void> {
  const db = getDb();
  initDatabase(db);

  let rawLogin = process.env.ADMIN_LOGIN ?? '';
  let rawName = process.env.ADMIN_NAME ?? '';
  let rawPassword = process.env.ADMIN_PASSWORD ?? '';

  if (!rawLogin || !rawName || !rawPassword) {
    const rl = readline.createInterface({ input, output });
    try {
      console.log('Создание учётной записи руководителя (роль: Руководитель):');
      if (!rawLogin) {
        rawLogin = await rl.question('Логин (латиница/цифры, 3-40 символов): ');
      }
      if (!rawName) {
        rawName = await rl.question('ФИО руководителя: ');
      }
      if (!rawPassword) {
        rawPassword = await rl.question('Пароль (не менее 8 символов): ');
      }
    } finally {
      rl.close();
    }
  }

  const loginCheck = validateLogin(rawLogin);
  if (loginCheck.error || !loginCheck.login || !loginCheck.loginNorm) {
    console.error(`Ошибка: ${loginCheck.error}`);
    process.exitCode = 1;
    db.close();
    return;
  }

  const nameCheck = validateFullName(rawName);
  if (nameCheck.error || !nameCheck.fullName) {
    console.error(`Ошибка: ${nameCheck.error}`);
    process.exitCode = 1;
    db.close();
    return;
  }

  const passwordCheck = validatePassword(rawPassword);
  if (passwordCheck.error || !passwordCheck.password) {
    console.error(`Ошибка: ${passwordCheck.error}`);
    process.exitCode = 1;
    db.close();
    return;
  }

  const existing = db
    .prepare('SELECT id, role FROM users WHERE login_norm = ?')
    .get(loginCheck.loginNorm) as { id: number; role: string } | undefined;

  if (existing) {
    console.error(`Ошибка: пользователь с логином «${loginCheck.login}» уже существует (ID ${existing.id}).`);
    process.exitCode = 1;
    db.close();
    return;
  }

  const passwordHash = hashPassword(passwordCheck.password);

  db.exec('BEGIN IMMEDIATE');
  try {
    const insertResult = db
      .prepare(
        `INSERT INTO users (login, login_norm, full_name, role, password_hash, is_active)
         VALUES (?, ?, ?, 'manager', ?, 1)`
      )
      .run(loginCheck.login, loginCheck.loginNorm, nameCheck.fullName, passwordHash);

    const userId = Number(insertResult.lastInsertRowid);

    db.prepare(
      `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
    ).run(
      new Date().toISOString(),
      nameCheck.fullName,
      'Руководитель',
      'create_cli_manager',
      'user_account',
      `Создана учётная запись руководителя через CLI: ${nameCheck.fullName} (@${loginCheck.login})`,
      JSON.stringify({ id: userId, login: loginCheck.login, fullName: nameCheck.fullName, role: 'manager' })
    );

    db.exec('COMMIT');
    console.log(`Готово! Создан руководитель «${nameCheck.fullName}» (логин: ${loginCheck.login}, ID ${userId}).`);
    console.log('Теперь откройте раздел «Посещения» на сайте и войдите под этой учётной записью.');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('Ошибка сохранения в SQLite:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

void main();
