import { Router, type Request, type Response } from 'express';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  validateFullName,
  validateLogin,
  validatePassword,
  verifyConstantTimeSecret,
  verifyPassword,
} from '../auth/password.js';
import { BOOTSTRAP_SECRET } from '../config.js';
import { getDb } from '../db/connection.js';
import {
  ROLE_META_MAP,
  requireAuthenticatedRole,
  type AuthenticatedUser,
  type DemoRole,
} from '../middleware/demoRole.js';

export const authRouter = Router();

interface UserRow {
  id: number;
  login: string;
  login_norm: string;
  full_name: string;
  role: string;
  password_hash: string;
  is_active: number;
  created_at: string;
  updated_at: string;
  disabled_at: string | null;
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

function serializeSessionCookie(req: Request, token: string, maxAgeSeconds: number): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (req.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  res.setHeader('Set-Cookie', serializeSessionCookie(req, token, SESSION_TTL_SECONDS));
}

function clearSessionCookie(req: Request, res: Response): void {
  res.setHeader('Set-Cookie', serializeSessionCookie(req, '', 0));
}

function toAuthenticatedUser(row: {
  id: number;
  login: string;
  full_name: string;
  role: string;
  is_active: number;
}): AuthenticatedUser {
  const meta = ROLE_META_MAP.get(row.role as DemoRole);
  return {
    id: row.id,
    login: row.login,
    fullName: row.full_name,
    role: row.role as DemoRole,
    roleLabel: meta?.label ?? row.role,
    isActive: row.is_active === 1,
  };
}

function createSessionAndVisitLog(
  user: AuthenticatedUser
): { token: string; sessionId: number; loginAt: string } {
  const db = getDb();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);

  const sessionInsert = db
    .prepare(
      `INSERT INTO user_sessions (user_id, token_hash, expires_at)
       VALUES (?, ?, datetime('now', ?))`
    )
    .run(user.id, tokenHash, `+${SESSION_TTL_SECONDS} seconds`);
  const sessionId = Number(sessionInsert.lastInsertRowid);

  const logInsert = db
    .prepare(
      `INSERT INTO login_logs (user_id, session_id, login_snapshot, full_name_snapshot, role_snapshot)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(user.id, sessionId, user.login, user.fullName, user.role);

  const logRow = db
    .prepare('SELECT login_at FROM login_logs WHERE id = ?')
    .get(Number(logInsert.lastInsertRowid)) as { login_at: string } | undefined;

  return {
    token,
    sessionId,
    loginAt: logRow?.login_at ?? new Date().toISOString(),
  };
}

function revokeSession(sessionId: number, reason: string): void {
  const db = getDb();
  db.prepare(
    `UPDATE user_sessions
     SET revoked_at = datetime('now')
     WHERE id = ? AND revoked_at IS NULL`
  ).run(sessionId);
  db.prepare(
    `UPDATE login_logs
     SET logout_at = datetime('now'), logout_reason = ?
     WHERE session_id = ? AND logout_at IS NULL`
  ).run(reason, sessionId);
}

authRouter.get('/me', (req, res) => {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number };
  const hasAccounts = countRow.total > 0;
  const authUser = req.authSession?.user ?? null;
  const bootstrapMode = hasAccounts
    ? 'completed'
    : BOOTSTRAP_SECRET
      ? 'secret_required'
      : 'disabled_no_secret';

  res.json({
    ok: true,
    hasAccounts,
    authenticated: Boolean(authUser),
    authMode: authUser ? 'authenticated' : hasAccounts ? 'login_required' : 'demo_fallback',
    bootstrapMode,
    user: authUser,
  });
});

authRouter.post('/bootstrap-manager', (req, res) => {
  const db = getDb();
  const preCountRow = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number };
  if (preCountRow.total > 0) {
    res.status(403).json({
      ok: false,
      code: 'BOOTSTRAP_ALREADY_COMPLETED',
      error:
        'Первичная настройка уже выполнена: в системе есть учётные записи. Одноразовый код больше не действует.',
    });
    return;
  }

  if (!BOOTSTRAP_SECRET) {
    res.status(403).json({
      ok: false,
      code: 'BOOTSTRAP_DISABLED',
      error:
        'Создание первого руководителя через сайт отключено: на сервере не задана переменная BOOTSTRAP_SECRET. Добавьте её в настройках хостинга или создайте руководителя через npm run create-admin.',
    });
    return;
  }

  const providedSecret =
    typeof req.body?.bootstrapSecret === 'string' ? req.body.bootstrapSecret.trim() : '';
  if (!verifyConstantTimeSecret(providedSecret, BOOTSTRAP_SECRET)) {
    res.status(403).json({
      ok: false,
      code: 'INVALID_BOOTSTRAP_SECRET',
      error: 'Неверный одноразовый секретный код первичной настройки.',
    });
    return;
  }

  const loginCheck = validateLogin(req.body?.login);
  if (loginCheck.error || !loginCheck.login || !loginCheck.loginNorm) {
    res.status(400).json({ ok: false, error: loginCheck.error });
    return;
  }
  const nameCheck = validateFullName(req.body?.fullName);
  if (nameCheck.error || !nameCheck.fullName) {
    res.status(400).json({ ok: false, error: nameCheck.error });
    return;
  }
  const passwordCheck = validatePassword(req.body?.password);
  if (passwordCheck.error || !passwordCheck.password) {
    res.status(400).json({ ok: false, error: passwordCheck.error });
    return;
  }

  const passwordHash = hashPassword(passwordCheck.password);

  db.exec('BEGIN IMMEDIATE');
  try {
    const countRow = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number };
    if (countRow.total > 0) {
      db.exec('ROLLBACK');
      res.status(403).json({
        ok: false,
        code: 'BOOTSTRAP_ALREADY_COMPLETED',
        error: 'Первичная настройка уже выполнена: в системе есть учётные записи. Войдите под руководителем.',
      });
      return;
    }

    const insertUser = db
      .prepare(
        `INSERT INTO users (login, login_norm, full_name, role, password_hash, is_active)
         VALUES (?, ?, ?, 'manager', ?, 1)`
      )
      .run(loginCheck.login, loginCheck.loginNorm, nameCheck.fullName, passwordHash);
    const userId = Number(insertUser.lastInsertRowid);

    const authUser: AuthenticatedUser = {
      id: userId,
      login: loginCheck.login,
      fullName: nameCheck.fullName,
      role: 'manager',
      roleLabel: ROLE_META_MAP.get('manager')?.label ?? 'Руководитель',
      isActive: true,
    };

    const { token, loginAt } = createSessionAndVisitLog(authUser);

    db.prepare(
      `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
    ).run(
      new Date().toISOString(),
      nameCheck.fullName,
      authUser.roleLabel,
      'create_bootstrap_manager',
      'user_account',
      `Создана первая учётная запись руководителя: ${nameCheck.fullName} (@${authUser.login})`,
      JSON.stringify({ id: userId, login: authUser.login, fullName: authUser.fullName, role: authUser.role })
    );

    db.exec('COMMIT');
    setSessionCookie(req, res, token);

    res.status(201).json({
      ok: true,
      hasAccounts: true,
      user: authUser,
      loginAt,
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    const message = err instanceof Error ? err.message : 'Ошибка создания учётной записи руководителя';
    res.status(500).json({ ok: false, error: message });
  }
});

authRouter.post('/login', (req, res) => {
  const rawLogin = typeof req.body?.login === 'string' ? req.body.login.trim() : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!rawLogin || !rawPassword) {
    res.status(400).json({ ok: false, error: 'Введите логин и пароль.' });
    return;
  }

  const db = getDb();
  const userRow = db
    .prepare(
      `SELECT id, login, login_norm, full_name, role, password_hash, is_active, created_at, updated_at, disabled_at
       FROM users
       WHERE login_norm = ?`
    )
    .get(rawLogin.toLowerCase()) as UserRow | undefined;

  if (!userRow || !verifyPassword(rawPassword, userRow.password_hash)) {
    res.status(401).json({
      ok: false,
      code: 'INVALID_CREDENTIALS',
      error: 'Неверный логин или пароль.',
    });
    return;
  }

  if (userRow.is_active !== 1) {
    clearSessionCookie(req, res);
    res.status(403).json({
      ok: false,
      code: 'ACCOUNT_DISABLED',
      error: 'Учётная запись отключена руководителем. Обратитесь к руководителю фермы.',
    });
    return;
  }

  if (!ROLE_META_MAP.has(userRow.role as DemoRole)) {
    res.status(403).json({
      ok: false,
      error: 'Роль учётной записи не поддерживается системой.',
    });
    return;
  }

  const authUser = toAuthenticatedUser(userRow);

  db.exec('BEGIN IMMEDIATE');
  try {
    if (req.authSession) {
      revokeSession(req.authSession.sessionId, 'replaced_login');
    }
    const { token, loginAt } = createSessionAndVisitLog(authUser);
    db.exec('COMMIT');

    setSessionCookie(req, res, token);
    res.json({
      ok: true,
      hasAccounts: true,
      user: authUser,
      loginAt,
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    const message = err instanceof Error ? err.message : 'Ошибка входа в систему';
    res.status(500).json({ ok: false, error: message });
  }
});

authRouter.post('/logout', (req, res) => {
  if (req.authSession) {
    revokeSession(req.authSession.sessionId, 'user_logout');
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

authRouter.post(
  '/users',
  requireAuthenticatedRole(['manager'], 'создание учётной записи сотрудника'),
  (req, res) => {
    const loginCheck = validateLogin(req.body?.login);
    if (loginCheck.error || !loginCheck.login || !loginCheck.loginNorm) {
      res.status(400).json({ ok: false, error: loginCheck.error });
      return;
    }

    const nameCheck = validateFullName(req.body?.fullName);
    if (nameCheck.error || !nameCheck.fullName) {
      res.status(400).json({ ok: false, error: nameCheck.error });
      return;
    }

    const rawRole = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
    if (!ROLE_META_MAP.has(rawRole as DemoRole)) {
      res.status(400).json({
        ok: false,
        error: 'Выберите корректную роль: зоотехник, ветеринар, оператор или руководитель.',
      });
      return;
    }

    const passwordCheck = validatePassword(req.body?.password);
    if (passwordCheck.error || !passwordCheck.password) {
      res.status(400).json({ ok: false, error: passwordCheck.error });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM users WHERE login_norm = ?')
      .get(loginCheck.loginNorm) as { id: number } | undefined;

    if (existing) {
      res.status(409).json({
        ok: false,
        code: 'LOGIN_ALREADY_EXISTS',
        error: `Логин «${loginCheck.login}» уже используется другим сотрудником.`,
      });
      return;
    }

    const passwordHash = hashPassword(passwordCheck.password);
    const manager = req.authSession!.user;

    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db
        .prepare(
          `INSERT INTO users (login, login_norm, full_name, role, password_hash, is_active, created_by_user_id)
           VALUES (?, ?, ?, ?, ?, 1, ?)`
        )
        .run(loginCheck.login, loginCheck.loginNorm, nameCheck.fullName, rawRole, passwordHash, manager.id);
      const userId = Number(result.lastInsertRowid);

      const createdUser: AuthenticatedUser = {
        id: userId,
        login: loginCheck.login,
        fullName: nameCheck.fullName,
        role: rawRole as DemoRole,
        roleLabel: ROLE_META_MAP.get(rawRole as DemoRole)?.label ?? rawRole,
        isActive: true,
      };

      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        manager.fullName,
        manager.roleLabel,
        'create_user',
        'user_account',
        `Создана учётная запись сотрудника: ${createdUser.fullName} (@${createdUser.login}, роль «${createdUser.roleLabel}»)`,
        JSON.stringify({
          id: userId,
          login: createdUser.login,
          fullName: createdUser.fullName,
          role: createdUser.role,
        })
      );

      db.exec('COMMIT');
      res.status(201).json({ ok: true, user: createdUser });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      const message = err instanceof Error ? err.message : 'Ошибка создания сотрудника';
      res.status(500).json({ ok: false, error: message });
    }
  }
);

authRouter.patch(
  '/users/:id/status',
  requireAuthenticatedRole(['manager'], 'изменение статуса учётной записи'),
  (req, res) => {
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const targetId = Number(rawId);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ ok: false, error: 'Некорректный идентификатор сотрудника.' });
      return;
    }

    if (typeof req.body?.isActive !== 'boolean') {
      res.status(400).json({ ok: false, error: 'Укажите булево значение isActive.' });
      return;
    }
    const nextActive = req.body.isActive;
    const manager = req.authSession!.user;

    if (targetId === manager.id && !nextActive) {
      res.status(400).json({
        ok: false,
        error: 'Нельзя отключить собственную активную учётную запись руководителя.',
      });
      return;
    }

    const db = getDb();
    const targetRow = db
      .prepare(
        `SELECT id, login, full_name, role, is_active
         FROM users
         WHERE id = ?`
      )
      .get(targetId) as
      | { id: number; login: string; full_name: string; role: string; is_active: number }
      | undefined;

    if (!targetRow) {
      res.status(404).json({ ok: false, error: 'Учётная запись сотрудника не найдена.' });
      return;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE users
         SET is_active = ?,
             disabled_at = CASE WHEN ? = 1 THEN NULL ELSE datetime('now') END,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(nextActive ? 1 : 0, nextActive ? 1 : 0, targetId);

      if (!nextActive) {
        db.prepare(
          `UPDATE user_sessions
           SET revoked_at = datetime('now')
           WHERE user_id = ? AND revoked_at IS NULL`
        ).run(targetId);
        db.prepare(
          `UPDATE login_logs
           SET logout_at = datetime('now'), logout_reason = 'account_disabled'
           WHERE user_id = ? AND logout_at IS NULL`
        ).run(targetId);
      }

      db.prepare(
        `INSERT INTO audit_logs (created_at, user_name, user_role, animal_id, action, entity_type, summary, payload_json)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run(
        new Date().toISOString(),
        manager.fullName,
        manager.roleLabel,
        nextActive ? 'enable_user' : 'disable_user',
        'user_account',
        nextActive
          ? `Учётная запись сотрудника «${targetRow.full_name}» (@${targetRow.login}) снова включена`
          : `Учётная запись сотрудника «${targetRow.full_name}» (@${targetRow.login}) отключена руководителем`,
        JSON.stringify({
          id: targetId,
          login: targetRow.login,
          beforeActive: targetRow.is_active === 1,
          afterActive: nextActive,
        })
      );

      db.exec('COMMIT');

      res.json({
        ok: true,
        user: {
          id: targetRow.id,
          login: targetRow.login,
          fullName: targetRow.full_name,
          role: targetRow.role,
          roleLabel: ROLE_META_MAP.get(targetRow.role as DemoRole)?.label ?? targetRow.role,
          isActive: nextActive,
        },
      });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      const message = err instanceof Error ? err.message : 'Ошибка обновления статуса учётной записи';
      res.status(500).json({ ok: false, error: message });
    }
  }
);

authRouter.get(
  '/visits',
  requireAuthenticatedRole(['manager'], 'просмотр журнала посещений'),
  (req, res) => {
    const rawRole = typeof req.query.role === 'string' ? req.query.role.trim() : '';
    const rawUserId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const rawFrom = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const rawTo = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;

    if (rawRole && !ROLE_META_MAP.has(rawRole as DemoRole)) {
      res.status(400).json({ ok: false, error: 'Некорректная роль в фильтре.' });
      return;
    }

    let filterUserId: number | null = null;
    if (rawUserId) {
      const parsed = Number(rawUserId);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        res.status(400).json({ ok: false, error: 'Некорректный ID сотрудника в фильтре.' });
        return;
      }
      filterUserId = parsed;
    }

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

    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 300) : 100;
    const db = getDb();

    const employeeRows = db
      .prepare(
        `SELECT
           u.id,
           u.login,
           u.full_name,
           u.role,
           u.is_active,
           u.created_at,
           u.disabled_at,
           (SELECT MAX(l.login_at) FROM login_logs l WHERE l.user_id = u.id) AS last_login_at,
           (SELECT MAX(l.logout_at) FROM login_logs l WHERE l.user_id = u.id) AS last_logout_at,
           (SELECT COUNT(*) FROM login_logs l WHERE l.user_id = u.id) AS total_logins,
           (SELECT COUNT(*) FROM login_logs l WHERE l.user_id = u.id AND l.login_at >= datetime('now', '-7 days')) AS logins_last_7_days,
           (SELECT COUNT(*) FROM user_sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now')) AS active_sessions_count
         FROM users u
         ORDER BY u.is_active DESC, COALESCE(last_login_at, '') DESC, u.full_name ASC`
      )
      .all() as Array<{
      id: number;
      login: string;
      full_name: string;
      role: string;
      is_active: number;
      created_at: string;
      disabled_at: string | null;
      last_login_at: string | null;
      last_logout_at: string | null;
      total_logins: number;
      logins_last_7_days: number;
      active_sessions_count: number;
    }>;

    const employees = employeeRows.map((row) => ({
      id: row.id,
      login: row.login,
      fullName: row.full_name,
      role: row.role as DemoRole,
      roleLabel: ROLE_META_MAP.get(row.role as DemoRole)?.label ?? row.role,
      isActive: row.is_active === 1,
      createdAt: row.created_at,
      disabledAt: row.disabled_at,
      lastLoginAt: row.last_login_at,
      lastLogoutAt: row.last_logout_at,
      totalLogins: row.total_logins,
      loginsLast7Days: row.logins_last_7_days,
      hasActiveSession: row.active_sessions_count > 0,
      activeSessionsCount: row.active_sessions_count,
    }));

    const whereClauses: string[] = [];
    const params: Array<string | number> = [];

    if (rawRole) {
      whereClauses.push('l.role_snapshot = ?');
      params.push(rawRole);
    }
    if (filterUserId !== null) {
      whereClauses.push('l.user_id = ?');
      params.push(filterUserId);
    }
    if (rawFrom) {
      whereClauses.push("date(l.login_at, 'localtime') >= ?");
      params.push(rawFrom);
    }
    if (rawTo) {
      whereClauses.push("date(l.login_at, 'localtime') <= ?");
      params.push(rawTo);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const countFiltered = db
      .prepare(`SELECT COUNT(*) as total FROM login_logs l ${whereSql}`)
      .get(...params) as { total: number };

    const logRows = db
      .prepare(
        `SELECT
           l.id,
           l.user_id,
           l.session_id,
           l.login_snapshot,
           l.full_name_snapshot,
           l.role_snapshot,
           l.login_at,
           l.logout_at,
           l.logout_reason,
           u.is_active AS current_is_active,
           s.revoked_at AS session_revoked_at,
           s.expires_at AS session_expires_at,
           CASE
             WHEN l.logout_at IS NULL AND s.revoked_at IS NULL AND datetime(s.expires_at) > datetime('now')
             THEN 1 ELSE 0
           END AS session_is_active
         FROM login_logs l
         LEFT JOIN users u ON u.id = l.user_id
         LEFT JOIN user_sessions s ON s.id = l.session_id
         ${whereSql}
         ORDER BY l.login_at DESC, l.id DESC
         LIMIT ?`
      )
      .all(...params, limit) as Array<{
      id: number;
      user_id: number;
      session_id: number | null;
      login_snapshot: string;
      full_name_snapshot: string;
      role_snapshot: string;
      login_at: string;
      logout_at: string | null;
      logout_reason: string | null;
      current_is_active: number | null;
      session_revoked_at: string | null;
      session_expires_at: string | null;
      session_is_active: number;
    }>;

    const logs = logRows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      sessionId: row.session_id,
      login: row.login_snapshot,
      fullName: row.full_name_snapshot,
      role: row.role_snapshot as DemoRole,
      roleLabel: ROLE_META_MAP.get(row.role_snapshot as DemoRole)?.label ?? row.role_snapshot,
      loginAt: row.login_at,
      logoutAt: row.logout_at,
      logoutReason: row.logout_reason,
      accountIsActive: row.current_is_active === 1,
      sessionIsActive: row.session_is_active === 1,
      sessionExpired:
        row.logout_at === null &&
        row.session_revoked_at === null &&
        row.session_is_active === 0,
    }));

    const totalEmployees = employees.length;
    const activeEmployees = employees.filter((e) => e.isActive).length;
    const disabledEmployees = totalEmployees - activeEmployees;
    const activeSessionsNow = employees.filter((e) => e.hasActiveSession).length;
    const employeesWithoutLogins = employees.filter((e) => e.isActive && e.totalLogins === 0).length;

    const total7DaysRow = db
      .prepare("SELECT COUNT(*) as total FROM login_logs WHERE login_at >= datetime('now', '-7 days')")
      .get() as { total: number };

    res.json({
      ok: true,
      summary: {
        totalEmployees,
        activeEmployees,
        disabledEmployees,
        activeSessionsNow,
        employeesWithoutLogins,
        loginsLast7Days: total7DaysRow.total,
        filteredLoginsCount: countFiltered.total,
        methodologyNote:
          'Сводка строится только по фактическим записям входа (POST /api/auth/login или первичная настройка) и выхода (POST /api/auth/logout, отключение учётной записи или истечение 12-часовой сессии). «Активная сессия» означает наличие действующей cookie-сессии.',
        limitationNote:
          'Факт входа и выхода не оценивает качество, объём или добросовестность работы сотрудника: сотрудник может работать в коровнике без компьютера, забыть нажать «Выйти» или пользоваться общим терминалом.',
      },
      employees,
      logs,
    });
  }
);
