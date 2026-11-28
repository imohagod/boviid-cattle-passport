import { createContext, useContext, useState, type ReactNode } from 'react';

export type DemoRole = 'zootechnician' | 'veterinarian' | 'operator' | 'manager';

export interface DemoRoleDefinition {
  id: DemoRole;
  label: string;
  defaultUserName: string;
  permissions: string[];
  description: string;
}

export const DEMO_ROLE_DEFINITIONS: DemoRoleDefinition[] = [
  {
    id: 'zootechnician',
    label: 'Зоотехник',
    defaultUserName: 'Серикбаева А.М.',
    permissions: [
      'Просмотр обзора стада, реестра и паспортов',
      'Уточнение происхождения (родители, поступление, примечание)',
      'Внесение осеменений и результатов УЗИ',
      'Внесение перемещений между группами',
    ],
    description: 'Племенной учёт, происхождение, осеменения и переводы.',
  },
  {
    id: 'veterinarian',
    label: 'Ветеринар',
    defaultUserName: 'Жумабаев Е.К.',
    permissions: [
      'Просмотр паспортов, обзора и ветеринарной истории',
      'Внесение диагнозов и лечения (ожидание по молоку)',
      'Внесение вакцинаций и ветмероприятий',
    ],
    description: 'Заболевания, лечение, вакцинации и исследования.',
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
    description: 'Родильное отделение и контрольные дойки.',
  },
  {
    id: 'manager',
    label: 'Руководитель',
    defaultUserName: 'Ким В.С.',
    permissions: [
      'Просмотр обзора стада и численности по группам',
      'Просмотр всех паспортов и качества данных',
      'Просмотр полного журнала изменений',
    ],
    description: 'Только контроль и аналитика (без внесения событий).',
  },
];

interface RoleContextValue {
  role: DemoRole;
  roleMeta: DemoRoleDefinition;
  userName: string;
  setRole: (role: DemoRole) => void;
  setUserName: (name: string) => void;
  getHeaders: () => Record<string, string>;
}

const RoleContext = createContext<RoleContextValue | null>(null);

const STORAGE_ROLE_KEY = 'cattle_demo_role';
const STORAGE_USER_KEY = 'cattle_demo_user';

export function RoleProvider({ children }: { children: ReactNode }) {
  const [role, setRoleState] = useState<DemoRole>(() => {
    const saved = localStorage.getItem(STORAGE_ROLE_KEY) as DemoRole | null;
    if (saved && DEMO_ROLE_DEFINITIONS.some((r) => r.id === saved)) {
      return saved;
    }
    return 'zootechnician';
  });

  const roleMeta =
    DEMO_ROLE_DEFINITIONS.find((r) => r.id === role) ?? DEMO_ROLE_DEFINITIONS[0];

  const [userName, setUserNameState] = useState<string>(() => {
    return localStorage.getItem(STORAGE_USER_KEY) || roleMeta.defaultUserName;
  });

  const setRole = (nextRole: DemoRole) => {
    const nextMeta =
      DEMO_ROLE_DEFINITIONS.find((r) => r.id === nextRole) ?? DEMO_ROLE_DEFINITIONS[0];
    setRoleState(nextRole);
    localStorage.setItem(STORAGE_ROLE_KEY, nextRole);
    setUserNameState(nextMeta.defaultUserName);
    localStorage.setItem(STORAGE_USER_KEY, nextMeta.defaultUserName);
  };

  const setUserName = (name: string) => {
    setUserNameState(name);
    localStorage.setItem(STORAGE_USER_KEY, name);
  };

  const getHeaders = (): Record<string, string> => ({
    'X-Demo-Role': role,
    'X-Demo-User': encodeURIComponent(userName.trim() || roleMeta.defaultUserName),
  });

  return (
    <RoleContext.Provider
      value={{ role, roleMeta, userName, setRole, setUserName, getHeaders }}
    >
      {children}
    </RoleContext.Provider>
  );
}

export function useDemoRole(): RoleContextValue {
  const ctx = useContext(RoleContext);
  if (!ctx) {
    throw new Error('useDemoRole должен вызываться внутри RoleProvider');
  }
  return ctx;
}
