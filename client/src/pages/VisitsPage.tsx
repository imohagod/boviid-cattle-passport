import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import {
  bootstrapManagerAccount,
  createEmployeeAccount,
  fetchVisits,
  loginWithAccount,
  updateEmployeeStatus,
  type EmployeeAccountSummary,
  type VisitsResponse,
} from '../api/auth.ts';
import { DEMO_ROLE_DEFINITIONS, useDemoRole, type DemoRole } from '../context/RoleContext.tsx';
import { formatLocalDateTime } from '../utils/formatters.ts';

interface VisitsPageProps {
  onMutated?: () => void;
}

function formatSessionStatus(log: VisitsResponse['logs'][number]): {
  label: string;
  tone: 'green' | 'amber' | 'red' | 'neutral';
} {
  if (log.sessionIsActive) {
    return { label: 'Активна сейчас', tone: 'green' };
  }
  if (log.logoutReason === 'account_disabled') {
    return { label: 'Отключена руководителем', tone: 'red' };
  }
  if (log.logoutReason === 'replaced_login') {
    return { label: 'Закрыта новым входом', tone: 'amber' };
  }
  if (log.sessionExpired) {
    return { label: 'Истекла (12 ч)', tone: 'amber' };
  }
  return { label: 'Выход выполнен', tone: 'neutral' };
}

export function VisitsPage({ onMutated }: VisitsPageProps) {
  const {
    authLoading,
    hasAccounts,
    authenticated,
    bootstrapMode,
    authUser,
    applyAuthenticatedSession,
    logout,
  } = useDemoRole();

  // Bootstrap manager form state
  const [bootSecret, setBootSecret] = useState('');
  const [bootLogin, setBootLogin] = useState('');
  const [bootName, setBootName] = useState('');
  const [bootPassword, setBootPassword] = useState('');
  const [bootPasswordRepeat, setBootPasswordRepeat] = useState('');
  const [bootSubmitting, setBootSubmitting] = useState(false);

  // Employee login form state
  const [loginInput, setLoginInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [loginSubmitting, setLoginSubmitting] = useState(false);

  // Manager dashboard state
  const [visitsData, setVisitsData] = useState<VisitsResponse | null>(null);
  const [loadingVisits, setLoadingVisits] = useState(false);
  const [visitsError, setVisitsError] = useState<string | null>(null);

  // Filters
  const [filterUserId, setFilterUserId] = useState<number | ''>('');
  const [filterRole, setFilterRole] = useState<string>('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');

  // Create employee form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newLogin, setNewLogin] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<DemoRole>('zootechnician');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordRepeat, setNewPasswordRepeat] = useState('');
  const [creatingEmployee, setCreatingEmployee] = useState(false);

  // Status toggle confirmation modal
  const [pendingDisableTarget, setPendingDisableTarget] = useState<EmployeeAccountSummary | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<number | null>(null);

  // Page notices
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const isManager = authenticated && authUser?.role === 'manager';

  const loadVisits = useCallback(async () => {
    if (!isManager) {
      setVisitsData(null);
      return;
    }
    setLoadingVisits(true);
    setVisitsError(null);
    try {
      const res = await fetchVisits({
        role: filterRole || undefined,
        userId: filterUserId || undefined,
        from: filterFrom || undefined,
        to: filterTo || undefined,
        limit: 120,
      });
      setVisitsData(res);
    } catch (err) {
      setVisitsError(err instanceof Error ? err.message : 'Не удалось загрузить журнал посещений');
    } finally {
      setLoadingVisits(false);
    }
  }, [isManager, filterRole, filterUserId, filterFrom, filterTo]);

  useEffect(() => {
    if (isManager) {
      void loadVisits();
    } else {
      setVisitsData(null);
      setVisitsError(null);
      setShowCreateForm(false);
      setPendingDisableTarget(null);
    }
  }, [isManager, loadVisits]);

  const handleBootstrapSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    if (bootPassword !== bootPasswordRepeat) {
      setActionError('Пароли не совпадают.');
      return;
    }

    setBootSubmitting(true);
    try {
      const res = await bootstrapManagerAccount({
        bootstrapSecret: bootSecret,
        login: bootLogin,
        fullName: bootName,
        password: bootPassword,
      });
      setBootSecret('');
      setBootPassword('');
      setBootPasswordRepeat('');
      applyAuthenticatedSession(res.user);
      setActionSuccess(
        `Создана первая учётная запись руководителя «${res.user.fullName}». Демо-переключатель отключён, одноразовый секретный код больше не действует.`
      );
      onMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ошибка первичной настройки');
    } finally {
      setBootSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    setLoginSubmitting(true);
    try {
      const res = await loginWithAccount({
        login: loginInput,
        password: passwordInput,
      });
      setPasswordInput('');
      applyAuthenticatedSession(res.user);
      setActionSuccess(
        `Вход выполнен: ${res.user.fullName} (${res.user.roleLabel}). Время входа зафиксировано.`
      );
      onMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось выполнить вход');
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleLogoutClick = async () => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await logout();
      setActionSuccess('Выход из учётной записи выполнен. Время выхода записано в журнал посещений.');
      onMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось выполнить выход');
    }
  };

  const handleCreateEmployeeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    if (newPassword !== newPasswordRepeat) {
      setActionError('Пароли нового сотрудника не совпадают.');
      return;
    }

    setCreatingEmployee(true);
    try {
      const res = await createEmployeeAccount({
        login: newLogin,
        fullName: newFullName,
        role: newRole,
        password: newPassword,
      });
      setNewLogin('');
      setNewFullName('');
      setNewRole('zootechnician');
      setNewPassword('');
      setNewPasswordRepeat('');
      setShowCreateForm(false);
      setActionSuccess(
        `Учётная запись создана: ${res.user.fullName} (@${res.user.login}, роль «${res.user.roleLabel}»). Передайте логин и пароль сотруднику для личного входа.`
      );
      void loadVisits();
      onMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ошибка создания сотрудника');
    } finally {
      setCreatingEmployee(false);
    }
  };

  const handleToggleEmployeeStatus = async (emp: EmployeeAccountSummary, nextActive: boolean) => {
    setActionError(null);
    setActionSuccess(null);
    setUpdatingStatusId(emp.id);
    try {
      await updateEmployeeStatus(emp.id, nextActive);
      setPendingDisableTarget(null);
      setActionSuccess(
        nextActive
          ? `Учётная запись «${emp.fullName}» (@${emp.login}) снова включена.`
          : `Учётная запись «${emp.fullName}» (@${emp.login}) отключена. Активные сессии завершены.`
      );
      void loadVisits();
      onMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Не удалось изменить статус учётной записи');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  if (authLoading) {
    return (
      <section className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Loader2 size={18} className="spin" />
          <span>Проверка состояния учётных записей...</span>
        </div>
      </section>
    );
  }

  return (
    <>
      {actionError && (
        <div className="info-banner banner-error" role="alert" style={{ marginBottom: 14 }}>
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>{actionError}</div>
        </div>
      )}

      {actionSuccess && (
        <div className="info-banner banner-success" role="status" style={{ marginBottom: 14 }}>
          <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>{actionSuccess}</div>
        </div>
      )}

      {/* Case 1: No accounts exist yet -> safe bootstrap manager setup */}
      {!hasAccounts && (
        <>
          <div className="demo-banner" style={{ marginBottom: 14 }}>
            <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Почему журнал посещений не строится по демо-переключателю:</strong>{' '}
              переключатель роли в боковой панели работает без пароля и служит только для
              демонстрации интерфейса. Чтобы руководитель видел достоверные входы и выходы
              сотрудников, создайте первую учётную запись руководителя. После этого
              демо-переключатель будет отключён.
            </div>
          </div>

          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Первичная настройка: создать руководителя</h2>
                <p className="card-desc">
                  Однократная инициализация доступа. Для защиты от посторонних на публичном сайте
                  требуется одноразовый секретный код с сервера (переменная{' '}
                  <span className="mono">BOOTSTRAP_SECRET</span>).
                </p>
              </div>
              <span className="demo-badge">Шаг 1 из 1</span>
            </div>

            {bootstrapMode !== 'secret_required' ? (
              <div className="info-banner">
                <Lock size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Создание руководителя через сайт сейчас отключено для защиты от посторонних.</strong>
                  <div style={{ marginTop: 6 }}>
                    Чтобы разрешить однократное создание первого руководителя на сайте, добавьте
                    секретный код в переменную среды <span className="mono">BOOTSTRAP_SECRET</span>{' '}
                    в панели хостинга (или в локальном окружении), перезапустите сервер и обновите
                    эту страницу. Сразу после создания первого руководителя код автоматически
                    перестанет действовать.
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleBootstrapSubmit} className="form-grid" style={{ gap: 14 }}>
                <label
                  className="form-field"
                  htmlFor="boot-secret"
                  style={{ gridColumn: '1 / -1' }}
                >
                  <span>Одноразовый секретный код из настроек хостинга (BOOTSTRAP_SECRET) *</span>
                  <input
                    id="boot-secret"
                    type="password"
                    className="input"
                    value={bootSecret}
                    onChange={(e) => setBootSecret(e.target.value)}
                    placeholder="Введите секретный код, заданный в переменной BOOTSTRAP_SECRET"
                    autoComplete="off"
                    required
                  />
                </label>

                <label className="form-field" htmlFor="boot-login">
                  <span>Логин руководителя (латиница/цифры, 3–40 знаков)</span>
                  <input
                    id="boot-login"
                    className="input"
                    value={bootLogin}
                    onChange={(e) => setBootLogin(e.target.value)}
                    placeholder="Например: manager.kim"
                    autoComplete="username"
                    required
                  />
                </label>

                <label className="form-field" htmlFor="boot-name">
                  <span>ФИО руководителя</span>
                  <input
                    id="boot-name"
                    className="input"
                    value={bootName}
                    onChange={(e) => setBootName(e.target.value)}
                    placeholder="Например: Ким В.С."
                    autoComplete="name"
                    required
                  />
                </label>

                <label className="form-field" htmlFor="boot-pass">
                  <span>Личный пароль (не менее 8 символов)</span>
                  <input
                    id="boot-pass"
                    type="password"
                    className="input"
                    value={bootPassword}
                    onChange={(e) => setBootPassword(e.target.value)}
                    placeholder="Минимум 8 символов"
                    autoComplete="new-password"
                    required
                  />
                </label>

                <label className="form-field" htmlFor="boot-pass-repeat">
                  <span>Повторите пароль</span>
                  <input
                    id="boot-pass-repeat"
                    type="password"
                    className="input"
                    value={bootPasswordRepeat}
                    onChange={(e) => setBootPasswordRepeat(e.target.value)}
                    placeholder="Повторите пароль"
                    autoComplete="new-password"
                    required
                  />
                </label>

                <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 10, alignItems: 'center' }}>
                  <button type="submit" className="btn" disabled={bootSubmitting}>
                    {bootSubmitting ? <Loader2 size={15} className="spin" /> : <KeyRound size={15} />}
                    Создать руководителя и войти
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Альтернативный способ через консоль сервера</h3>
                <p className="card-desc">
                  Если первичную учётную запись удобнее задать администратору на сервере:
                </p>
              </div>
            </div>
            <div className="info-banner">
              <Info size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                Выполните в корне проекта команду <span className="mono">npm run create-admin</span>{' '}
                и введите логин, ФИО и личный пароль руководителя в интерактивном запросе.
                Предустановленных «общих» паролей в коде проекта нет.
              </div>
            </div>
          </section>
        </>
      )}

      {/* Case 2: Accounts exist, user is not signed in */}
      {hasAccounts && !authenticated && (
        <section className="card" style={{ maxWidth: 540 }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">Личный вход сотрудника</h2>
              <p className="card-desc">
                Введите свой логин и пароль. Система определит вашу роль и зафиксирует время входа
                в журнале посещений.
              </p>
            </div>
            <span className="status-pill info">
              <Lock size={13} />
              Сессия 12 ч
            </span>
          </div>

          <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="form-field" htmlFor="login-username">
              <span>Логин сотрудника</span>
              <input
                id="login-username"
                className="input"
                value={loginInput}
                onChange={(e) => setLoginInput(e.target.value)}
                placeholder="Например: manager.kim"
                autoComplete="username"
                required
              />
            </label>

            <label className="form-field" htmlFor="login-password">
              <span>Личный пароль</span>
              <input
                id="login-password"
                type="password"
                className="input"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Введите пароль"
                autoComplete="current-password"
                required
              />
            </label>

            <div className="toolbar" style={{ marginTop: 4 }}>
              <button type="submit" className="btn" disabled={loginSubmitting}>
                {loginSubmitting ? <Loader2 size={15} className="spin" /> : <LogIn size={15} />}
                Войти в систему
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Case 3: Signed in as non-manager */}
      {authenticated && authUser && !isManager && (
        <>
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Текущая личная сессия</h2>
                <p className="card-desc">
                  Вы работаете под собственной учётной записью. При выходе время завершения работы
                  будет записано в журнал руководителя.
                </p>
              </div>
              <span className="tag green">Активная сессия</span>
            </div>

            <div className="grid-3" style={{ marginBottom: 14 }}>
              <div className="kpi-card">
                <div className="kpi-label">Сотрудник</div>
                <div className="kpi-value" style={{ fontSize: 18 }}>{authUser.fullName}</div>
                <div className="kpi-sub">Логин: @{authUser.login}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Назначенная роль</div>
                <div className="kpi-value" style={{ fontSize: 18 }}>{authUser.roleLabel}</div>
                <div className="kpi-sub">Определяется учётной записью</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Завершение работы</div>
                <div style={{ marginTop: 8 }}>
                  <button type="button" className="btn btn-outline" onClick={() => void handleLogoutClick()}>
                    <LogOut size={15} />
                    Выйти из учётной записи
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="demo-banner">
              <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Доступ к журналу посещений ограничен:</strong> просмотр списка сотрудников,
                журнала входов/выходов и создание учётных записей доступны только роли{' '}
                <strong>«Руководитель»</strong> (сервер отклоняет запросы других ролей с кодом{' '}
                <span className="mono">403</span>).
              </div>
            </div>
          </section>
        </>
      )}

      {/* Case 4: Signed in as Manager -> Full Visits & Employee Accounts Workspace */}
      {isManager && authUser && (
        <>
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Управление сотрудниками и посещениями</h2>
                <p className="card-desc">
                  Текущий руководитель: <strong>{authUser.fullName}</strong> (
                  <span className="mono">@{authUser.login}</span>)
                </p>
              </div>
              <div className="toolbar">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setShowCreateForm((prev) => !prev)}
                >
                  <UserPlus size={15} />
                  {showCreateForm ? 'Скрыть форму' : 'Добавить сотрудника'}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => void loadVisits()}
                  disabled={loadingVisits}
                >
                  <RefreshCw size={15} />
                  Обновить
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => void handleLogoutClick()}
                >
                  <LogOut size={15} />
                  Выйти
                </button>
              </div>
            </div>

            {showCreateForm && (
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  padding: 16,
                  marginBottom: 16,
                  background: 'var(--surface-muted)',
                }}
              >
                <h3 className="card-title" style={{ marginBottom: 4 }}>
                  Новая учётная запись сотрудника
                </h3>
                <p className="card-desc" style={{ marginBottom: 12 }}>
                  У каждого сотрудника свой логин, своя роль и свой личный пароль (сохраняется как
                  хеш <span className="mono">scrypt</span>).
                </p>

                <form onSubmit={handleCreateEmployeeSubmit} className="grid-3" style={{ gap: 12 }}>
                  <label className="form-field" htmlFor="emp-login">
                    <span>Логин (латиница/цифры)</span>
                    <input
                      id="emp-login"
                      className="input"
                      value={newLogin}
                      onChange={(e) => setNewLogin(e.target.value)}
                      placeholder="Например: vet.zhumabaev"
                      required
                    />
                  </label>

                  <label className="form-field" htmlFor="emp-fullname">
                    <span>ФИО сотрудника</span>
                    <input
                      id="emp-fullname"
                      className="input"
                      value={newFullName}
                      onChange={(e) => setNewFullName(e.target.value)}
                      placeholder="Например: Жумабаев Е.К."
                      required
                    />
                  </label>

                  <label className="form-field" htmlFor="emp-role">
                    <span>Роль на ферме</span>
                    <select
                      id="emp-role"
                      className="select"
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as DemoRole)}
                    >
                      {DEMO_ROLE_DEFINITIONS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="form-field" htmlFor="emp-password">
                    <span>Личный пароль (от 8 знаков)</span>
                    <input
                      id="emp-password"
                      type="password"
                      className="input"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Минимум 8 символов"
                      autoComplete="new-password"
                      required
                    />
                  </label>

                  <label className="form-field" htmlFor="emp-password-repeat">
                    <span>Повторите пароль</span>
                    <input
                      id="emp-password-repeat"
                      type="password"
                      className="input"
                      value={newPasswordRepeat}
                      onChange={(e) => setNewPasswordRepeat(e.target.value)}
                      placeholder="Повторите пароль"
                      autoComplete="new-password"
                      required
                    />
                  </label>

                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
                    <button type="submit" className="btn" disabled={creatingEmployee}>
                      {creatingEmployee ? <Loader2 size={15} className="spin" /> : <UserPlus size={15} />}
                      Создать аккаунт
                    </button>
                  </div>
                </form>
              </div>
            )}

            {visitsError && (
              <div className="info-banner banner-error" style={{ marginBottom: 14 }}>
                <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>{visitsError}</div>
              </div>
            )}

            {visitsData && (
              <>
                <div className="grid-4" style={{ marginBottom: 14 }}>
                  <div className="kpi-card">
                    <div className="kpi-label">Активных сотрудников</div>
                    <div className="kpi-value">{visitsData.summary.activeEmployees}</div>
                    <div className="kpi-sub">
                      Всего учётных записей: {visitsData.summary.totalEmployees} (отключено:{' '}
                      {visitsData.summary.disabledEmployees})
                    </div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Активные сессии сейчас</div>
                    <div className="kpi-value">{visitsData.summary.activeSessionsNow}</div>
                    <div className="kpi-sub">Открытых входов без выхода и не истекших</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Входов за 7 дней</div>
                    <div className="kpi-value">{visitsData.summary.loginsLast7Days}</div>
                    <div className="kpi-sub">Только зафиксированные события входа</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Активных без входов</div>
                    <div className="kpi-value">{visitsData.summary.employeesWithoutLogins}</div>
                    <div className="kpi-sub">Созданы, но ещё ни разу не входили</div>
                  </div>
                </div>

                <div className="info-banner">
                  <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <div>
                      <strong>Как считается сводка:</strong> {visitsData.summary.methodologyNote}
                    </div>
                    <div style={{ marginTop: 4 }}>
                      <strong>Что сводка НЕ означает:</strong> {visitsData.summary.limitationNote}
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>

          {visitsData && (
            <>
              <section className="card">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">Список сотрудников и последнее посещение</h3>
                    <p className="card-desc">
                      Учётные записи с назначенными ролями и фактическими отметками последнего
                      входа и выхода.
                    </p>
                  </div>
                  <span className="badge">Сотрудников: {visitsData.employees.length}</span>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Сотрудник</th>
                        <th>Роль</th>
                        <th>Учётная запись</th>
                        <th>Сессия сейчас</th>
                        <th>Последний вход</th>
                        <th>Последний выход</th>
                        <th>Входов (7 дн. / всего)</th>
                        <th>Управление</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visitsData.employees.map((emp) => {
                        const isSelf = emp.id === authUser.id;
                        const isUpdating = updatingStatusId === emp.id;
                        return (
                          <tr key={emp.id}>
                            <td>
                              <strong>{emp.fullName}</strong>
                              <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                @{emp.login}
                              </div>
                            </td>
                            <td>{emp.roleLabel}</td>
                            <td>
                              {emp.isActive ? (
                                <span className="tag green">Активен</span>
                              ) : (
                                <span className="tag red">Отключён</span>
                              )}
                            </td>
                            <td>
                              {emp.hasActiveSession ? (
                                <span className="tag green">В системе</span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>Не в сети</span>
                              )}
                            </td>
                            <td>{formatLocalDateTime(emp.lastLoginAt)}</td>
                            <td>{formatLocalDateTime(emp.lastLogoutAt)}</td>
                            <td>
                              {emp.loginsLast7Days} / {emp.totalLogins}
                            </td>
                            <td>
                              {isSelf ? (
                                <span className="tag">Текущий руководитель</span>
                              ) : emp.isActive ? (
                                <button
                                  type="button"
                                  className="btn btn-warning-outline btn-sm"
                                  disabled={isUpdating}
                                  onClick={() => setPendingDisableTarget(emp)}
                                >
                                  <UserX size={13} />
                                  Отключить
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  disabled={isUpdating}
                                  onClick={() => void handleToggleEmployeeStatus(emp, true)}
                                >
                                  <UserCheck size={13} />
                                  Включить
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="card">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">Журнал входов и выходов</h3>
                    <p className="card-desc">
                      Хронология посещений системы (последние записи сверху). Фиксация только факта
                      входа и выхода без скрытой слежки за экранами.
                    </p>
                  </div>
                  <span className="badge">
                    Показано {visitsData.logs.length} из {visitsData.summary.filteredLoginsCount}
                  </span>
                </div>

                <div className="toolbar" style={{ marginBottom: 14 }}>
                  <select
                    className="select"
                    aria-label="Фильтр по сотруднику"
                    value={filterUserId}
                    onChange={(e) =>
                      setFilterUserId(e.target.value ? Number(e.target.value) : '')
                    }
                  >
                    <option value="">Все сотрудники</option>
                    {visitsData.employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} (@{emp.login})
                      </option>
                    ))}
                  </select>

                  <select
                    className="select"
                    aria-label="Фильтр по роли"
                    value={filterRole}
                    onChange={(e) => setFilterRole(e.target.value)}
                  >
                    <option value="">Все роли</option>
                    {DEMO_ROLE_DEFINITIONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>

                  <input
                    type="date"
                    className="input"
                    aria-label="Дата входа с"
                    value={filterFrom}
                    onChange={(e) => setFilterFrom(e.target.value)}
                  />
                  <input
                    type="date"
                    className="input"
                    aria-label="Дата входа по"
                    value={filterTo}
                    onChange={(e) => setFilterTo(e.target.value)}
                  />

                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      setFilterUserId('');
                      setFilterRole('');
                      setFilterFrom('');
                      setFilterTo('');
                    }}
                  >
                    Сбросить фильтры
                  </button>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Время входа</th>
                        <th>Время выхода</th>
                        <th>Состояние сессии</th>
                        <th>Сотрудник</th>
                        <th>Роль</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visitsData.logs.length === 0 ? (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                            По выбранным фильтрам записей входа не найдено.
                          </td>
                        </tr>
                      ) : (
                        visitsData.logs.map((log) => {
                          const statusInfo = formatSessionStatus(log);
                          const tagClass =
                            statusInfo.tone === 'green'
                              ? 'tag green'
                              : statusInfo.tone === 'amber'
                                ? 'tag amber'
                                : statusInfo.tone === 'red'
                                  ? 'tag red'
                                  : 'tag';
                          return (
                            <tr key={log.id}>
                              <td>{formatLocalDateTime(log.loginAt)}</td>
                              <td>{formatLocalDateTime(log.logoutAt)}</td>
                              <td>
                                <span className={tagClass}>{statusInfo.label}</span>
                              </td>
                              <td>
                                <strong>{log.fullName}</strong>{' '}
                                <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                  (@{log.login})
                                </span>
                              </td>
                              <td>{log.roleLabel}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* Confirmation Modal for Disabling Employee Account */}
      {pendingDisableTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Подтверждение отключения сотрудника">
          <div className="modal-card" style={{ maxWidth: 480 }}>
            <div className="card-header">
              <h3 className="card-title">Отключить учётную запись?</h3>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setPendingDisableTarget(null)}
                aria-label="Закрыть окно"
              >
                <X size={14} />
              </button>
            </div>
            <p style={{ margin: '0 0 12px' }}>
              Вы собираетесь отключить доступ сотрудника{' '}
              <strong>{pendingDisableTarget.fullName}</strong> (
              <span className="mono">@{pendingDisableTarget.login}</span>,{' '}
              {pendingDisableTarget.roleLabel}).
            </p>
            <div className="demo-banner" style={{ marginBottom: 16 }}>
              <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                Все текущие сессии этого сотрудника будут немедленно завершены, в открытой записи
                посещения проставится время отключения, а новые попытки входа будут отклоняться
                сервером (код <span className="mono">403</span>), пока вы не включите учётную запись
                обратно.
              </div>
            </div>
            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setPendingDisableTarget(null)}
              >
                Отмена
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={updatingStatusId === pendingDisableTarget.id}
                onClick={() => void handleToggleEmployeeStatus(pendingDisableTarget, false)}
              >
                {updatingStatusId === pendingDisableTarget.id ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <UserX size={14} />
                )}
                Подтвердить отключение
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
