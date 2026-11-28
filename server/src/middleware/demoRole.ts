import type { NextFunction, Request, Response } from 'express';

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
      'Внесение вакцинаций и плановых ветмероприятий',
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
    ],
    description: 'Контроль и аналитика (только просмотр, без ручного ввода событий).',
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

declare global {
  namespace Express {
    interface Request {
      demoActor?: DemoActor;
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

  next();
}

export function requireRole(allowed: DemoRole[], actionLabel: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const actor = req.demoActor;
    if (!actor) {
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
