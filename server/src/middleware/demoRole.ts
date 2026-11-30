import type { NextFunction, Request, Response } from 'express';
import { SESSION_COOKIE_NAME, hashSessionToken, parseCookie } from '../auth/password.js';
import { getDb } from '../db/connection.js';

export type DemoRole = 'zootechnician' | 'veterinarian' | 'operator' | 'manager';

export interface DemoRoleMeta {
  id: DemoRole;
  label: string;
  defaultUserName: string;
  permissions: string[];
  description: string;
}

export const DEMO_ROLES: DemoRoleMeta[] = [
  {
    id: 'zootechnician',
    label: 'Зоотехник',
    defaultUserName: 'Серикбаева А.М.',
    permissions: [
      'Просмотр обзора стада, реестра и паспортов',
      'Уточнение происхождения (родители, поступление, примечание)',
      'Регистрация осеменений и результатов УЗИ',
      'Регистрация перемещений между группами',
      'Импорт и обновление данных из Excel',
      'Учёт кормления и сравнение с контрольными дойками',
    ],
    description: 'Племенной учёт, происхождение, осеменения и переводы по группам.',
  },
  {
    id: 'veterinarian',
    label: 'Ветеринар',
    defaultUserName: 'Жумабаев Е.К.',
    permissions: [
      'Просмотр паспортов, обзора и ветеринарной истории',
      'Внесение диагнозов и лечения (с ожиданием по молоку)',
      'Внесение вакцинаций (с датой следующей и наблюдениями) и плановых анализов',
    ],
    description: 'Заболевания, схемы лечения, вакцинации и исследования.',
  },
  {
    id: 'operator',
    label: 'Оператор',
    defaultUserName: 'Иванова Т.П.',
    permissions: [
      'Просмотр паспортов и обзора стада',
      'Регистрация отёлов и сведений о телёнке',
      'Внесение контрольных доек (удой, жир, белок, SCC)',
    ],
    description: 'Работа в родильном отделении и контрольные дойки.',
  },
  {
    id: 'manager',
    label: 'Руководитель',
    defaultUserName: 'Ким В.С.',
    permissions: [
      'Просмотр обзора стада и численности по группам',
      'Просмотр всех цифровых паспортов и качества данных',
      'Просмотр полного журнала изменений по всем службам',
      'Ведение раздела «Доходы и расходы» (в тенге ₸)',
      'Просмотр журнала посещений и управление учётными записями сотрудников',
      'Учёт кормления и сравнение с контрольными дойками',
    ],
    description: 'Контроль, аналитика, посещения сотрудников и финансы (без внесения событий по животным).',
  },
];

export const ROLE_META_MAP = new Map<DemoRole, DemoRoleMeta>(
  DEMO_ROLES.map((r) => [r.id, r])
);

export interface DemoActor {
  role: DemoRole;
  roleLabel: string;
  userName: string;
}

export interface AuthenticatedUser {
  id: number;
  login: string;
  fullName: string;
  role: DemoRole;
  roleLabel: string;
  isActive: boolean;
}

export interface AuthSessionContext {
  sessionId: number;
  user: AuthenticatedUser;
}

declare global {
  namespace Express {
    interface Request {
      demoActor?: DemoActor;
      authSession?: AuthSessionContext;
      hasAccounts?: boolean;
    }
  }
}

function safeDecodeHeader(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

export function attachDemoActor(req: Request, _res: Response, next: NextFunction): void {
  const db = getDb();
  const countRow = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number };
  const hasAccounts = countRow.total > 0;
  req.hasAccounts = hasAccounts;

  const sessionToken = parseCookie(req.headers.cookie, SESSION_COOKIE_NAME);
  if (sessionToken) {
    const tokenHash = hashSessionToken(sessionToken);
    const sessionRow = db
      .prepare(
        `SELECT
           s.id AS session_id,
           u.id AS user_id,
           u.login,
           u.full_name,
           u.role,
           u.is_active
         FROM user_sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?
           AND s.revoked_at IS NULL
           AND datetime(s.expires_at) > datetime('now')`
      )
      .get(tokenHash) as
      | {
          session_id: number;
          user_id: number;
          login: string;
          full_name: string;
          role: string;
          is_active: number;
        }
      | undefined;

    if (sessionRow && sessionRow.is_active === 1) {
      const roleMeta = ROLE_META_MAP.get(sessionRow.role as DemoRole);
      if (roleMeta) {
        req.authSession = {
          sessionId: sessionRow.session_id,
          user: {
            id: sessionRow.user_id,
            login: sessionRow.login,
            fullName: sessionRow.full_name,
            role: roleMeta.id,
            roleLabel: roleMeta.label,
            isActive: true,
          },
        };
        req.demoActor = {
          role: roleMeta.id,
          roleLabel: roleMeta.label,
          userName: sessionRow.full_name,
        };
        next();
        return;
      }
    }
  }

  // Once real accounts exist, demo headers cannot impersonate any role.
  if (!hasAccounts) {
    const rawRole = typeof req.headers['x-demo-role'] === 'string' ? req.headers['x-demo-role'].trim() : '';
    const roleMeta = ROLE_META_MAP.get(rawRole as DemoRole);

    if (roleMeta) {
      const decodedUser = safeDecodeHeader(req.headers['x-demo-user']);
      req.demoActor = {
        role: roleMeta.id,
        roleLabel: roleMeta.label,
        userName: decodedUser || roleMeta.defaultUserName,
      };
    }
  }

  next();
}

export function requireRole(allowed: DemoRole[], actionLabel: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const actor = req.demoActor;
    if (!actor) {
      if (req.hasAccounts) {
        res.status(401).json({
          ok: false,
          code: 'AUTH_REQUIRED',
          error: `Для действия «${actionLabel}» необходимо войти в личную учётную запись сотрудника.`,
        });
        return;
      }
      res.status(403).json({
        ok: false,
        code: 'FORBIDDEN_ROLE',
        error: `Для действия «${actionLabel}» не передана демонстрационная роль (заголовок X-Demo-Role).`,
      });
      return;
    }

    if (!allowed.includes(actor.role)) {
      const requiredLabels = allowed.map((r) => ROLE_META_MAP.get(r)?.label ?? r).join(', ');
      res.status(403).json({
        ok: false,
        code: 'FORBIDDEN_ROLE',
        error: `Действие «${actionLabel}» недоступно для роли «${actor.roleLabel}». Требуется роль: ${requiredLabels}.`,
      });
      return;
    }

    next();
  };
}

export function requireAuthenticatedRole(allowed: DemoRole[], actionLabel: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const session = req.authSession;
    if (!session) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: `Для действия «${actionLabel}» требуется личный вход по логину и паролю.`,
      });
      return;
    }

    if (!allowed.includes(session.user.role)) {
      const requiredLabels = allowed.map((r) => ROLE_META_MAP.get(r)?.label ?? r).join(', ');
      res.status(403).json({
        ok: false,
        code: 'FORBIDDEN_ROLE',
        error: `Действие «${actionLabel}» недоступно для роли «${session.user.roleLabel}». Требуется роль: ${requiredLabels}.`,
      });
      return;
    }

    next();
  };
}

export function requireAuthWhenAccountsExist(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.hasAccounts && !req.authSession) {
    res.status(401).json({
      ok: false,
      code: 'AUTH_REQUIRED',
      error:
        'В системе включён личный вход сотрудников. Войдите в личную учётную запись для просмотра и работы с данными.',
    });
    return;
  }

  next();
}
