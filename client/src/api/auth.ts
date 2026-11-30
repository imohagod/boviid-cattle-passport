import type { DemoRole } from '../context/RoleContext.tsx';

export interface AuthenticatedUser {
  id: number;
  login: string;
  fullName: string;
  role: DemoRole;
  roleLabel: string;
  isActive: boolean;
}

export interface AuthMeResponse {
  ok: boolean;
  hasAccounts: boolean;
  authenticated: boolean;
  authMode: 'authenticated' | 'login_required' | 'demo_fallback';
  bootstrapMode?: 'completed' | 'secret_required' | 'disabled_no_secret';
  user: AuthenticatedUser | null;
}

export interface EmployeeAccountSummary {
  id: number;
  login: string;
  fullName: string;
  role: DemoRole;
  roleLabel: string;
  isActive: boolean;
  createdAt: string;
  disabledAt: string | null;
  lastLoginAt: string | null;
  lastLogoutAt: string | null;
  totalLogins: number;
  loginsLast7Days: number;
  hasActiveSession: boolean;
  activeSessionsCount: number;
}

export interface VisitLogItem {
  id: number;
  userId: number;
  sessionId: number | null;
  login: string;
  fullName: string;
  role: DemoRole;
  roleLabel: string;
  loginAt: string;
  logoutAt: string | null;
  logoutReason: string | null;
  accountIsActive: boolean;
  sessionIsActive: boolean;
  sessionExpired: boolean;
}

export interface VisitsResponse {
  ok: boolean;
  summary: {
    totalEmployees: number;
    activeEmployees: number;
    disabledEmployees: number;
    activeSessionsNow: number;
    employeesWithoutLogins: number;
    loginsLast7Days: number;
    filteredLoginsCount: number;
    methodologyNote: string;
    limitationNote: string;
  };
  employees: EmployeeAccountSummary[];
  logs: VisitLogItem[];
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  let payload: (T & { ok?: boolean; error?: string }) | null = null;
  try {
    payload = (await response.json()) as T & { ok?: boolean; error?: string };
  } catch {
    throw new Error(`Сервер вернул некорректный ответ (${response.status})`);
  }
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.error || `Ошибка запроса (${response.status})`);
  }
  return payload;
}

export async function fetchAuthMe(): Promise<AuthMeResponse> {
  const response = await fetch('/api/auth/me', {
    credentials: 'same-origin',
  });
  return parseJsonOrThrow<AuthMeResponse>(response);
}

export async function bootstrapManagerAccount(input: {
  bootstrapSecret: string;
  login: string;
  fullName: string;
  password: string;
}): Promise<{ ok: boolean; hasAccounts: boolean; user: AuthenticatedUser; loginAt: string }> {
  const response = await fetch('/api/auth/bootstrap-manager', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(response);
}

export async function loginWithAccount(input: {
  login: string;
  password: string;
}): Promise<{ ok: boolean; hasAccounts: boolean; user: AuthenticatedUser; loginAt: string }> {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(response);
}

export async function logoutAccount(): Promise<{ ok: boolean }> {
  const response = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
  });
  return parseJsonOrThrow(response);
}

export async function createEmployeeAccount(input: {
  login: string;
  fullName: string;
  role: DemoRole;
  password: string;
}): Promise<{ ok: boolean; user: AuthenticatedUser }> {
  const response = await fetch('/api/auth/users', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(response);
}

export async function updateEmployeeStatus(
  userId: number,
  isActive: boolean
): Promise<{ ok: boolean; user: AuthenticatedUser }> {
  const response = await fetch(`/api/auth/users/${userId}/status`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isActive }),
  });
  return parseJsonOrThrow(response);
}

export async function fetchVisits(filters?: {
  role?: string;
  userId?: number | '';
  from?: string;
  to?: string;
  limit?: number;
}): Promise<VisitsResponse> {
  const params = new URLSearchParams();
  if (filters?.role) params.set('role', filters.role);
  if (filters?.userId) params.set('userId', String(filters.userId));
  if (filters?.from) params.set('from', filters.from);
  if (filters?.to) params.set('to', filters.to);
  if (filters?.limit) params.set('limit', String(filters.limit));
  const qs = params.toString();
  const response = await fetch(`/api/auth/visits${qs ? `?${qs}` : ''}`, {
    credentials: 'same-origin',
  });
  return parseJsonOrThrow<VisitsResponse>(response);
}
