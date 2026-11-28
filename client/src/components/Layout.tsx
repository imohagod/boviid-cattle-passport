import type { ReactNode } from 'react';
import {
  AlertTriangle,
  BellRing,
  Database,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  RefreshCw,
  ShieldCheck,
  Tag,
  UserCheck,
} from 'lucide-react';
import type { HealthResponse } from '../api/health.ts';
import { DEMO_ROLE_DEFINITIONS, useDemoRole, type DemoRole } from '../context/RoleContext.tsx';

export type NavSection = 'overview' | 'animals' | 'import' | 'audit' | 'tasks';

export const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'overview',
    label: 'Обзор стада',
    shortLabel: 'Обзор',
    subtitle: 'Численность по группам, статусы и выявление неполной истории',
    icon: LayoutDashboard,
  },
  {
    id: 'animals',
    label: 'Животные',
    shortLabel: 'Животные',
    subtitle: 'Реестр КРС, цифровой паспорт и внесение событий по роли',
    icon: Tag,
  },
  {
    id: 'import',
    label: 'Импорт данных',
    shortLabel: 'Импорт',
    subtitle: 'Загрузка девяти листов Excel в SQLite и разбор ошибок сопоставления',
    icon: FileSpreadsheet,
  },
  {
    id: 'audit',
    label: 'Журнал изменений',
    shortLabel: 'Журнал',
    subtitle: 'История всех ручных записей и уточнений по сотрудникам и ролям',
    icon: History,
  },
  {
    id: 'tasks',
    label: 'Задачи и напоминания',
    shortLabel: 'Задачи',
    subtitle: 'Срок ожидания по молоку, осеменения без УЗИ, неполная история и ручные задачи',
    icon: BellRing,
  },
];

interface LayoutProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  health: HealthResponse | null;
  healthError: string | null;
  loadingHealth: boolean;
  onRefreshHealth: () => void;
  children: ReactNode;
}

export function Layout({
  activeSection,
  onSelectSection,
  health,
  healthError,
  loadingHealth,
  onRefreshHealth,
  children,
}: LayoutProps) {
  const { role, roleMeta, userName, setRole, setUserName } = useDemoRole();
  const current = NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];
  const totalRows = health
    ? Object.values(health.counts).reduce((sum, val) => sum + val, 0)
    : 0;

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Боковая навигация">
        <div className="brand">
          <div className="brand-icon">
            <ShieldCheck size={22} />
          </div>
          <div>
            <div className="brand-title">Цифровой паспорт КРС</div>
            <div className="brand-sub">Прототип • Этап 5 (готово к демо)</div>
          </div>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeSection;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-btn ${isActive ? 'active' : ''}`}
                onClick={() => onSelectSection(item.id)}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="role-box">
          <div className="role-box-title">
            <UserCheck size={14} />
            <span>Демо-роль (без пароля)</span>
          </div>
          <select
            className="role-select"
            value={role}
            onChange={(e) => setRole(e.target.value as DemoRole)}
            aria-label="Выбор демонстрационной роли"
          >
            {DEMO_ROLE_DEFINITIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="role-input"
            value={userName}
            onChange={(e) => setUserName(e.target.value)}
            placeholder="ФИО сотрудника"
            aria-label="Имя сотрудника"
          />
          <div className="role-hint">
            Демонстрационный режим без авторизации (не защита реальных данных).
          </div>
          <ul className="role-perms">
            {roleMeta.permissions.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>

        <div className="sidebar-footer">
          <div className="status-pill dark">
            <Database size={14} />
            <span>
              {health
                ? `SQLite: ${health.tablesCount} табл. • ${totalRows.toLocaleString('ru-RU')} зап.`
                : healthError
                  ? 'Сервер не отвечает'
                  : 'Проверка SQLite...'}
            </span>
          </div>
          <div>База: {health?.dbFile ?? 'data/cattle_passport.db'}</div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-title-wrap">
            <h1 className="topbar-title">{current.label}</h1>
            <p className="topbar-subtitle">{current.subtitle}</p>
          </div>

          <div className="topbar-badges">
            <div className="topbar-role-switch">
              <span className="demo-badge">Демо-роль (без пароля):</span>
              <select
                className="select"
                style={{ padding: '5px 8px', fontSize: 13 }}
                value={role}
                onChange={(e) => setRole(e.target.value as DemoRole)}
                aria-label="Переключатель роли в шапке"
              >
                {DEMO_ROLE_DEFINITIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            {health ? (
              <span className="status-pill ok">
                <Database size={14} />
                SQLite: {health.counts.animals?.toLocaleString('ru-RU') ?? 0} живт.
              </span>
            ) : (
              <span className="status-pill err">
                {healthError ? 'Сервер недоступен' : 'Подключение...'}
              </span>
            )}
            <button
              type="button"
              className="btn btn-outline"
              onClick={onRefreshHealth}
              disabled={loadingHealth}
              style={{ padding: '6px 10px', fontSize: 12 }}
            >
              <RefreshCw size={14} />
              Обновить
            </button>
          </div>
        </header>

        <main className="page-content">
          {health?.isDemoSeed && (
            <div className="demo-banner" role="status">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Демонстрационные данные (вымышленный набор [ДЕМО]).</strong> Загружены
                отдельной командой <span className="mono">npm run seed:demo</span> для ознакомления
                без Excel. При импорте реальной книги <span className="mono">.xlsx</span> эти
                записи будут полностью заменены и не смешаются с реальными данными.
              </div>
            </div>
          )}
          {children}
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Нижняя навигация">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === activeSection;
          return (
            <button
              key={item.id}
              type="button"
              className={`mobile-nav-btn ${isActive ? 'active' : ''}`}
              onClick={() => onSelectSection(item.id)}
            >
              <Icon size={17} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
