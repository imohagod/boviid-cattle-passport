import { useCallback, useEffect, useState } from 'react';
import type { AnimalsQuery } from './api/animals.ts';
import { fetchHealth, type HealthResponse } from './api/health.ts';
import { Layout, type NavSection } from './components/Layout.tsx';
import { RoleProvider, useDemoRole } from './context/RoleContext.tsx';
import { AnimalPassportPage } from './pages/AnimalPassportPage.tsx';
import { AnimalsPage } from './pages/AnimalsPage.tsx';
import { AuditLogPage } from './pages/AuditLogPage.tsx';
import { FeedingPage } from './pages/FeedingPage.tsx';
import { FinancePage } from './pages/FinancePage.tsx';
import { HerdOverviewPage } from './pages/HerdOverviewPage.tsx';
import { ImportPage } from './pages/ImportPage.tsx';
import { TasksPage } from './pages/TasksPage.tsx';
import { VisitsPage } from './pages/VisitsPage.tsx';

const VALID_SECTIONS = new Set<NavSection>([
  'overview',
  'animals',
  'import',
  'audit',
  'tasks',
  'finance',
  'feeding',
  'visits',
]);

function parseHashRoute(): { section: NavSection; animalId: number | null } {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) {
    return { section: 'overview', animalId: null };
  }
  const parts = raw.split('/').filter(Boolean);
  const candidate = parts[0] as NavSection | undefined;
  if (!candidate || !VALID_SECTIONS.has(candidate)) {
    return { section: 'overview', animalId: null };
  }
  if (candidate === 'animals' && parts[1]) {
    const id = Number(parts[1]);
    if (Number.isInteger(id) && id > 0) {
      return { section: 'animals', animalId: id };
    }
  }
  return { section: candidate, animalId: null };
}

function buildHash(section: NavSection, animalId: number | null): string {
  if (section === 'animals' && animalId !== null) {
    return `#/animals/${animalId}`;
  }
  return `#/${section}`;
}

function AppShell() {
  const { authLoading, hasAccounts, authenticated } = useDemoRole();
  const initialRoute = parseHashRoute();
  const [activeSection, setActiveSection] = useState<NavSection>(initialRoute.section);
  const [selectedAnimalId, setSelectedAnimalId] = useState<number | null>(initialRoute.animalId);
  const [animalFilters, setAnimalFilters] = useState<AnimalsQuery>({ page: 1, pageSize: 25 });

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    try {
      const data = await fetchHealth();
      setHealth(data);
      setHealthError(null);
    } catch (err) {
      setHealth(null);
      setHealthError(err instanceof Error ? err.message : 'Не удалось подключиться к серверу');
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth, authenticated, hasAccounts]);

  useEffect(() => {
    if (!window.location.hash) {
      window.history.replaceState(null, '', '#/overview');
    }
    const onHashChange = () => {
      const next = parseHashRoute();
      setActiveSection(next.section);
      setSelectedAnimalId(next.animalId);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigateTo = useCallback((section: NavSection, animalId: number | null = null) => {
    setActiveSection(section);
    setSelectedAnimalId(animalId);
    const nextHash = buildHash(section, animalId);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }, []);

  const handleSelectSection = (section: NavSection) => {
    navigateTo(section, null);
  };

  const handleNavigateAnimals = (filter: AnimalsQuery) => {
    setAnimalFilters({ page: 1, pageSize: 25, ...filter });
    navigateTo('animals', null);
  };

  const handleOpenPassport = (animalId: number) => {
    navigateTo('animals', animalId);
  };

  return (
    <Layout
      activeSection={activeSection}
      onSelectSection={handleSelectSection}
      health={health}
      healthError={healthError}
      loadingHealth={loadingHealth}
      onRefreshHealth={() => void loadHealth()}
    >
      {authLoading && activeSection !== 'visits' ? (
        <section className="card">
          <div>Проверка режима доступа...</div>
        </section>
      ) : hasAccounts && !authenticated ? (
        <VisitsPage onMutated={() => void loadHealth()} />
      ) : (
        <>
          {activeSection === 'overview' && (
            <HerdOverviewPage
              health={health}
              healthError={healthError}
              onNavigateAnimals={handleNavigateAnimals}
              onOpenPassport={handleOpenPassport}
              onOpenImport={() => handleSelectSection('import')}
            />
          )}

          {activeSection === 'animals' &&
            (selectedAnimalId !== null ? (
              <AnimalPassportPage
                animalId={selectedAnimalId}
                onBack={() => navigateTo('animals', null)}
                onOpenPassport={handleOpenPassport}
                onMutated={() => void loadHealth()}
              />
            ) : (
              <AnimalsPage
                filters={animalFilters}
                onChangeFilters={setAnimalFilters}
                onOpenPassport={handleOpenPassport}
              />
            ))}

          {activeSection === 'import' && (
            <ImportPage health={health} onRefreshHealth={() => void loadHealth()} />
          )}

          {activeSection === 'audit' && <AuditLogPage onOpenPassport={handleOpenPassport} />}

          {activeSection === 'tasks' && (
            <TasksPage onOpenPassport={handleOpenPassport} onMutated={() => void loadHealth()} />
          )}

          {activeSection === 'finance' && <FinancePage onMutated={() => void loadHealth()} />}

          {activeSection === 'feeding' && <FeedingPage onMutated={() => void loadHealth()} />}

          {activeSection === 'visits' && <VisitsPage onMutated={() => void loadHealth()} />}
        </>
      )}
    </Layout>
  );
}

export function App() {
  return (
    <RoleProvider>
      <AppShell />
    </RoleProvider>
  );
}
