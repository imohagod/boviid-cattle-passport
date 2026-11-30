import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  fetchAuthMe,
  logoutAccount,
  type AuthenticatedUser,
} from '../api/auth.ts';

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
      'Импорт и обновление данных из Excel',
      'Учёт кормления и сравнение с контрольными дойками',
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
      'Внесение вакцинаций (с датой следующей и наблюдениями) и анализов',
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
      'Ведение раздела «Доходы и расходы» (в тенге ₸)',
      'Журнал посещений и учётные записи сотрудников',
      'Учёт кормления и сравнение с контрольными дойками',
    ],
    description: 'Контроль, аналитика, посещения сотрудников и финансы (без внесения событий по животным).',
  },
];

interface RoleContextValue {
  role: DemoRole;
  roleMeta: DemoRoleDefinition;
  userName: string;
  setRole: (role: DemoRole) => void;
  setUserName: (name: string) => void;
  getHeaders: () => Record<string, string>;
  authLoading: boolean;
  hasAccounts: boolean;
  authenticated: boolean;
  bootstrapMode: 'completed' | 'secret_required' | 'disabled_no_secret';
  authUser: AuthenticatedUser | null;
  refreshAuth: () => Promise<void>;
  applyAuthenticatedSession: (user: AuthenticatedUser) => void;
  logout: () => Promise<void>;
}

const RoleContext = createContext<RoleContextValue | null>(null);

const STORAGE_ROLE_KEY = 'cattle_demo_role';
const STORAGE_USER_KEY = 'cattle_demo_user';

export function RoleProvider({ children }: { children: ReactNode }) {
  const [demoRole, setDemoRoleState] = useState<DemoRole>(() => {
    const saved = localStorage.getItem(STORAGE_ROLE_KEY) as DemoRole | null;
    if (saved && DEMO_ROLE_DEFINITIONS.some((r) => r.id === saved)) {
      return saved;
    }
    return 'zootechnician';
  });

  const demoRoleMeta =
    DEMO_ROLE_DEFINITIONS.find((r) => r.id === demoRole) ?? DEMO_ROLE_DEFINITIONS[0];

  const [demoUserName, setDemoUserNameState] = useState<string>(() => {
    return localStorage.getItem(STORAGE_USER_KEY) || demoRoleMeta.defaultUserName;
  });

  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [hasAccounts, setHasAccounts] = useState<boolean>(false);
  const [bootstrapMode, setBootstrapMode] = useState<
    'completed' | 'secret_required' | 'disabled_no_secret'
  >('disabled_no_secret');
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);

  const refreshAuth = useCallback(async () => {
    setAuthLoading(true);
    try {
      const me = await fetchAuthMe();
      setHasAccounts(me.hasAccounts);
      setBootstrapMode(
        me.bootstrapMode ?? (me.hasAccounts ? 'completed' : 'disabled_no_secret')
      );
      setAuthUser(me.user);
    } catch {
      // Keep prior state if health/auth check fails temporarily
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const setRole = (nextRole: DemoRole) => {
    if (hasAccounts) return;
    const nextMeta =
      DEMO_ROLE_DEFINITIONS.find((r) => r.id === nextRole) ?? DEMO_ROLE_DEFINITIONS[0];
    setDemoRoleState(nextRole);
    localStorage.setItem(STORAGE_ROLE_KEY, nextRole);
    setDemoUserNameState(nextMeta.defaultUserName);
    localStorage.setItem(STORAGE_USER_KEY, nextMeta.defaultUserName);
  };

  const setUserName = (name: string) => {
    if (hasAccounts) return;
    setDemoUserNameState(name);
    localStorage.setItem(STORAGE_USER_KEY, name);
  };

  const applyAuthenticatedSession = useCallback((user: AuthenticatedUser) => {
    setHasAccounts(true);
    setBootstrapMode('completed');
    setAuthUser(user);
    setAuthLoading(false);
  }, []);

  const logout = useCallback(async () => {
    await logoutAccount();
    setAuthUser(null);
    await refreshAuth();
  }, [refreshAuth]);

  const authenticated = Boolean(authUser);
  const role: DemoRole = authUser ? authUser.role : demoRole;
  const roleMeta =
    DEMO_ROLE_DEFINITIONS.find((r) => r.id === role) ?? DEMO_ROLE_DEFINITIONS[0];
  const userName = authUser
    ? authUser.fullName
    : hasAccounts
      ? 'Вход не выполнен'
      : demoUserName;

  const getHeaders = (): Record<string, string> => {
    if (hasAccounts || authUser) {
      return {};
    }
    return {
      'X-Demo-Role': demoRole,
      'X-Demo-User': encodeURIComponent(demoUserName.trim() || demoRoleMeta.defaultUserName),
    };
  };

  return (
    <RoleContext.Provider
      value={{
        role,
        roleMeta,
        userName,
        setRole,
        setUserName,
        getHeaders,
        authLoading,
        hasAccounts,
        authenticated,
        bootstrapMode,
        authUser,
        refreshAuth,
        applyAuthenticatedSession,
        logout,
      }}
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
