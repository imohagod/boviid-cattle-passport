import { useCallback, useEffect, useState } from 'react';
import type { AnimalsQuery } from './api/animals.ts';
import { fetchHealth, type HealthResponse } from './api/health.ts';
import { Layout, type NavSection } from './components/Layout.tsx';
import { RoleProvider } from './context/RoleContext.tsx';
import { AnimalPassportPage } from './pages/AnimalPassportPage.tsx';
import { AnimalsPage } from './pages/AnimalsPage.tsx';
import { AuditLogPage } from './pages/AuditLogPage.tsx';
import { HerdOverviewPage } from './pages/HerdOverviewPage.tsx';
import { ImportPage } from './pages/ImportPage.tsx';
import { TasksPage } from './pages/TasksPage.tsx';

function AppShell() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [selectedAnimalId, setSelectedAnimalId] = useState<number | null>(null);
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
  }, [loadHealth]);

  const handleSelectSection = (section: NavSection) => {
    setActiveSection(section);
    setSelectedAnimalId(null);
  };

  const handleNavigateAnimals = (filter: AnimalsQuery) => {
    setAnimalFilters({ page: 1, pageSize: 25, ...filter });
    setSelectedAnimalId(null);
    setActiveSection('animals');
  };

  const handleOpenPassport = (animalId: number) => {
    setSelectedAnimalId(animalId);
    setActiveSection('animals');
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
            onBack={() => setSelectedAnimalId(null)}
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
