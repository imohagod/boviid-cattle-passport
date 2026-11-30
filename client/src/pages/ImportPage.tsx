import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import type { HealthResponse } from '../api/health.ts';
import {
  fetchImportIssues,
  fetchLatestImport,
  importReferenceExcel,
  uploadExcelFile,
  type ImportIssueItem,
  type ImportSummary,
} from '../api/import.ts';
import { useDemoRole } from '../context/RoleContext.tsx';
import { ISSUE_TYPE_LABELS } from '../utils/formatters.ts';

interface ImportPageProps {
  health: HealthResponse | null;
  onRefreshHealth: () => void;
}

const EXCEL_SHEETS_INFO = [
  { sheet: 'Реестр', table: 'animals', role: 'Зоотехник' },
  { sheet: 'Осеменения', table: 'inseminations', role: 'Техник-осеменатор' },
  { sheet: 'Отёлы', table: 'calvings', role: 'Оператор родильного' },
  { sheet: 'Контрольные дойки', table: 'milk_tests', role: 'Система доения + лаб.' },
  { sheet: 'Ветжурнал', table: 'vet_treatments', role: 'Ветврач' },
  { sheet: 'Ветмероприятия', table: 'vet_events', role: 'Ветслужба' },
  { sheet: 'Перемещения', table: 'movements', role: 'Бригадир' },
  { sheet: 'Выбытие', table: 'disposals', role: 'Бухгалтерия' },
  { sheet: 'Быки', table: 'bulls', role: 'Зоотехник' },
];

const SEVERITY_LABELS: Record<string, { label: string; cls: string }> = {
  error: { label: 'Ошибка / конфликт', cls: 'red' },
  warning: { label: 'Предупреждение', cls: 'amber' },
  info: { label: 'Пропуск поля', cls: 'blue' },
};

export function ImportPage({ health, onRefreshHealth }: ImportPageProps) {
  const { role, roleMeta, getHeaders } = useDemoRole();
  const canImport = role === 'zootechnician';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [progressStage, setProgressStage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [alreadyImportedNotice, setAlreadyImportedNotice] = useState(false);
  const [confirmReimportOpen, setConfirmReimportOpen] = useState(false);

  const [runId, setRunId] = useState<number | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  // Issues browser state
  const [sheetFilter, setSheetFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [issueTypeFilter, setIssueTypeFilter] = useState('all');
  const [searchFilter, setSearchFilter] = useState('');
  const [page, setPage] = useState(1);
  const [issuesTotal, setIssuesTotal] = useState(0);
  const [issues, setIssues] = useState<ImportIssueItem[]>([]);
  const [issueTypes, setIssueTypes] = useState<
    Array<{ issue_type: string; label?: string; severity: string; count: number }>
  >([]);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [inspectedIssue, setInspectedIssue] = useState<ImportIssueItem | null>(null);

  const loadLatest = useCallback(async () => {
    try {
      const res = await fetchLatestImport();
      if (res.run) {
        setRunId(res.run.runId);
        setSummary(res.run.summary);
      }
    } catch {
      // Health banner already reports server unavailability
    }
  }, []);

  useEffect(() => {
    void loadLatest();
  }, [loadLatest]);

  const loadIssues = useCallback(async () => {
    if (!runId) return;
    setLoadingIssues(true);
    try {
      const res = await fetchImportIssues(runId, {
        sheet: sheetFilter,
        severity: severityFilter,
        issueType: issueTypeFilter,
        search: searchFilter.trim(),
        page,
        pageSize: 15,
      });
      setIssues(res.items);
      setIssuesTotal(res.total);
      setIssueTypes(res.issueTypes);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Ошибка загрузки списка проблем');
    } finally {
      setLoadingIssues(false);
    }
  }, [runId, sheetFilter, severityFilter, issueTypeFilter, searchFilter, page]);

  useEffect(() => {
    void loadIssues();
  }, [loadIssues]);

  const handleImportReference = async (replace: boolean) => {
    setImporting(true);
    setImportError(null);
    setAlreadyImportedNotice(false);
    setProgressStage(
      'Чтение reference/Кейс 1. Набор данных.xlsx, разбор 9 листов, нормализация дат и ИНЖ, транзакционная запись в SQLite...'
    );
    try {
      const res = await importReferenceExcel(replace, getHeaders());
      setRunId(res.runId);
      setSummary(res.summary);
      setAlreadyImportedNotice(Boolean(res.alreadyImported));
      setPage(1);
      onRefreshHealth();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Не удалось выполнить импорт');
    } finally {
      setImporting(false);
      setProgressStage(null);
    }
  };

  const handleUploadFile = async (replace: boolean) => {
    if (!selectedFile) return;
    setImporting(true);
    setImportError(null);
    setAlreadyImportedNotice(false);
    setProgressStage(
      `Загрузка и разбор файла «${selectedFile.name}» (9 листов, проверка связей и запись в SQLite)...`
    );
    try {
      const res = await uploadExcelFile(selectedFile, replace, getHeaders());
      setRunId(res.runId);
      setSummary(res.summary);
      setAlreadyImportedNotice(Boolean(res.alreadyImported));
      setPage(1);
      onRefreshHealth();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Не удалось загрузить файл');
    } finally {
      setImporting(false);
      setProgressStage(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(issuesTotal / 15));

  return (
    <>
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Загрузка книги Excel (9 листов)</h2>
            <p className="card-desc">
              Исходный файл никогда не изменяется. Запись идёт в одной транзакции SQLite: при сбое
              изменения откатываются, а при повторной загрузке того же файла дубли не создаются.
            </p>
          </div>
          <span className="demo-badge">Демо-роль: {roleMeta.label}</span>
        </div>

        <div className="toolbar" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn"
            disabled={!canImport || importing || health?.referenceExcelExists === false}
            title={
              !canImport
                ? `Недоступно для роли «${roleMeta.label}». Импорт разрешён только роли «Зоотехник».`
                : health?.referenceExcelExists === false
                  ? 'Файл reference/Кейс 1. Набор данных.xlsx не найден в папке проекта'
                  : undefined
            }
            onClick={() => void handleImportReference(false)}
          >
            {importing ? (
              <Loader2 size={16} className="spin" />
            ) : !canImport ? (
              <Lock size={16} />
            ) : (
              <FileSpreadsheet size={16} />
            )}
            Импортировать reference/Кейс 1. Набор данных.xlsx
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setSelectedFile(f);
              setImportError(null);
            }}
          />

          <button
            type="button"
            className="btn btn-outline"
            disabled={!canImport || importing}
            title={!canImport ? 'Импорт разрешён только роли «Зоотехник»' : undefined}
            onClick={() => fileInputRef.current?.click()}
          >
            {!canImport ? <Lock size={16} /> : <Upload size={16} />}
            {selectedFile ? `Выбран: ${selectedFile.name}` : 'Выбрать другой .xlsx файл'}
          </button>

          {selectedFile && (
            <button
              type="button"
              className="btn"
              disabled={!canImport || importing}
              onClick={() => void handleUploadFile(false)}
            >
              Загрузить выбранный файл
            </button>
          )}

          {summary && summary.sourceType !== 'demo_seed' && (
            <button
              type="button"
              className="btn btn-warning-outline"
              disabled={
                !canImport ||
                importing ||
                (summary.sourceType === 'reference' && health?.referenceExcelExists === false)
              }
              title={!canImport ? 'Переимпорт разрешён только роли «Зоотехник»' : undefined}
              onClick={() => setConfirmReimportOpen(true)}
            >
              {!canImport ? <Lock size={15} /> : <RefreshCw size={15} />}
              Переимпортировать заново
            </button>
          )}
        </div>

        <div className="info-banner" style={{ marginTop: 14 }}>
          <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            {canImport ? (
              <>
                Для текущей роли <strong>«Зоотехник»</strong> импорт разрешён (на сервере
                проверяется заголовок <span className="mono">X-Demo-Role</span>).
              </>
            ) : (
              <>
                <strong>Импорт заблокирован для роли «{roleMeta.label}»:</strong> загрузка и
                обновление книги Excel доступны только роли <strong>«Зоотехник»</strong> (сервер
                отклонит запрос с кодом 403).
              </>
            )}{' '}
            Демонстрационные заголовки ролей без пароля не являются настоящей защитой и не
            заменяют вход в систему.
          </div>
        </div>

        {health?.referenceExcelExists === false && (
          <div className="info-banner" style={{ marginTop: 14 }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Локальный файл исходных данных не найден:</strong> папка{' '}
              <span className="mono">reference/</span> и файлы <span className="mono">.xlsx</span>{' '}
              не включаются в репозиторий GitHub. Загрузите свой файл через кнопку{' '}
              <strong>«Выбрать другой .xlsx файл»</strong> (или положите файл кейса в{' '}
              <span className="mono">reference/Кейс 1. Набор данных.xlsx</span>). Если книги Excel
              нет, вы можете загрузить вымышленный ознакомительный набор командой{' '}
              <span className="mono">npm run seed:demo</span>.
            </div>
          </div>
        )}

        {summary?.sourceType === 'demo_seed' && (
          <div className="demo-banner" style={{ marginTop: 14 }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Сейчас в базе вымышленный демонстрационный набор</strong> (загружен через{' '}
              <span className="mono">npm run seed:demo</span>). Импорт реальной книги{' '}
              <span className="mono">.xlsx</span> полностью заменит эти тестовые строки.
            </div>
          </div>
        )}

        {progressStage && (
          <div className="info-banner" style={{ marginTop: 14 }}>
            <Loader2 size={18} className="spin" style={{ flexShrink: 0 }} />
            <div>
              <strong>Идёт обработка...</strong> {progressStage}
            </div>
          </div>
        )}

        {alreadyImportedNotice && summary && (
          <div className="info-banner banner-success" style={{ marginTop: 14 }}>
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Файл уже был импортирован ранее ({summary.filename}).</strong> Повторные копии
              записей не созданы — показан сохранённый отчёт. При необходимости нажмите
              «Переимпортировать заново».
            </div>
          </div>
        )}

        {importError && (
          <div className="info-banner banner-error" style={{ marginTop: 14 }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>
              <strong>Ошибка импорта:</strong> {importError}
            </div>
          </div>
        )}
      </section>

      {summary && (
        <>
          <section className="grid-4">
            <div className="kpi-card">
              <div className="kpi-label">Обработано строк</div>
              <div className="kpi-value">{summary.totalRows.toLocaleString('ru-RU')}</div>
              <div className="kpi-note">
                Файл: {summary.filename} ({summary.durationMs} мс)
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Добавлено в SQLite</div>
              <div className="kpi-value">{summary.totalInserted.toLocaleString('ru-RU')}</div>
              <div className="kpi-note">Пропущено строк молча: {summary.totalSkipped}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Связано однозначно</div>
              <div className="kpi-value">{summary.totalMatched.toLocaleString('ru-RU')}</div>
              <div className="kpi-note">Не связано / спорных: {summary.totalUnmatchedOrAmbiguous.toLocaleString('ru-RU')}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Зафиксировано замечаний</div>
              <div className="kpi-value">{summary.totalIssues.toLocaleString('ru-RU')}</div>
              <div className="kpi-note">Ошибки связывания, дубли и пропуски полей</div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Отчёт по девяти листам Excel</h2>
                <p className="card-desc">
                  Нажмите на любой лист, чтобы отфильтровать проблемные строки ниже.
                </p>
              </div>
            </div>

            <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
            <div className="table-wrap table-sticky-first">
              <table>
                <thead>
                  <tr>
                    <th>Лист</th>
                    <th>Таблица БД</th>
                    <th>Обработано</th>
                    <th>Добавлено</th>
                    <th>Связано</th>
                    <th>Не связано / спорных</th>
                    <th>Нормализ. форматов</th>
                    <th>Причины проблем</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.sheets.map((sh) => (
                    <tr
                      key={sh.sheetName}
                      className={sheetFilter === sh.sheetName ? 'row-clickable row-selected' : 'row-clickable'}
                      onClick={() => {
                        setSheetFilter(sh.sheetName);
                        setIssueTypeFilter('all');
                        setPage(1);
                      }}
                    >
                      <td>
                        <strong>{sh.sheetName}</strong>
                      </td>
                      <td className="mono">{sh.tableName}</td>
                      <td className="mono">{sh.totalRows.toLocaleString('ru-RU')}</td>
                      <td className="mono">{sh.insertedRows.toLocaleString('ru-RU')}</td>
                      <td className="mono">{sh.matchedRows.toLocaleString('ru-RU')}</td>
                      <td className="mono">
                        {sh.unmatchedOrAmbiguousRows > 0 ? (
                          <span className="tag amber">
                            {sh.unmatchedOrAmbiguousRows.toLocaleString('ru-RU')}
                          </span>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td className="mono">{sh.normalizedFormatsCount.toLocaleString('ru-RU')}</td>
                      <td>
                        {sh.topReasons.length === 0 ? (
                          <span className="tag green">Без замечаний</span>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {sh.topReasons.map((r) => (
                              <span
                                key={r.type}
                                className={`tag ${SEVERITY_LABELS[r.severity]?.cls ?? ''}`}
                              >
                                {r.label}: {r.count}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Проблемные, неоднозначные и пропущенные строки</h2>
                <p className="card-desc">
                  Найдено записей по фильтру: {issuesTotal.toLocaleString('ru-RU')}. Нажмите
                  «Посмотреть строку», чтобы увидеть исходные значения всех столбцов Excel.
                </p>
              </div>
              {sheetFilter !== 'all' && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setSheetFilter('all');
                    setIssueTypeFilter('all');
                    setPage(1);
                  }}
                >
                  Сбросить лист ({sheetFilter})
                </button>
              )}
            </div>

            <div className="filter-panel" style={{ marginBottom: 14 }}>
              <div className="toolbar">
                <select
                  className="select"
                  value={sheetFilter}
                  onChange={(e) => {
                    setSheetFilter(e.target.value);
                    setIssueTypeFilter('all');
                    setPage(1);
                  }}
                  aria-label="Фильтр по листу"
                >
                  <option value="all">Все листы</option>
                  {summary.sheets.map((s) => (
                    <option key={s.sheetName} value={s.sheetName}>
                      {s.sheetName} ({s.issuesCount})
                    </option>
                  ))}
                </select>

                <select
                  className="select"
                  value={severityFilter}
                  onChange={(e) => {
                    setSeverityFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Фильтр по важности"
                >
                  <option value="all">Любая важность</option>
                  <option value="error">Ошибки и конфликты</option>
                  <option value="warning">Предупреждения (не связано)</option>
                  <option value="info">Инфо / пропуски полей</option>
                </select>

                <select
                  className="select"
                  value={issueTypeFilter}
                  onChange={(e) => {
                    setIssueTypeFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Фильтр по типу проблемы"
                >
                  <option value="all">Все типы проблем</option>
                  {issueTypes.map((it) => (
                    <option key={it.issue_type} value={it.issue_type}>
                      {it.label ?? ISSUE_TYPE_LABELS[it.issue_type] ?? it.issue_type} ({it.count})
                    </option>
                  ))}
                </select>

                <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
                  <Search
                    size={15}
                    color="var(--text-muted)"
                    style={{
                      position: 'absolute',
                      left: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                    }}
                  />
                  <input
                    type="search"
                    className="input"
                    style={{ width: '100%', paddingLeft: 32 }}
                    placeholder="Поиск по ИНЖ, инв. №, кличке или сообщению..."
                    value={searchFilter}
                    onChange={(e) => {
                      setSearchFilter(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="mobile-scroll-hint">Листайте таблицу вправо для просмотра всех столбцов →</div>
            <div className="table-wrap table-sticky-first">
              <table>
                <thead>
                  <tr>
                    <th>Лист</th>
                    <th>Строка Excel</th>
                    <th>Важность</th>
                    <th>Идентификатор</th>
                    <th>Описание проблемы</th>
                    <th>Исходные данные</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingIssues && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: 20, color: '#64748b' }}>
                        Загрузка списка проблем...
                      </td>
                    </tr>
                  )}
                  {!loadingIssues &&
                    issues.map((issue) => {
                      const sev = SEVERITY_LABELS[issue.severity] ?? {
                        label: issue.severity,
                        cls: '',
                      };
                      return (
                        <tr key={issue.id}>
                          <td>
                            <strong>{issue.sheetName}</strong>
                          </td>
                          <td className="mono">{issue.rowNumber ?? '—'}</td>
                          <td>
                            <span className={`tag ${sev.cls}`}>{sev.label}</span>
                          </td>
                          <td className="mono">{issue.rawIdentifier || '—'}</td>
                          <td>{issue.message}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: '6px 10px', fontSize: 12 }}
                              onClick={() => setInspectedIssue(issue)}
                            >
                              <Eye size={14} />
                              Посмотреть строку
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  {!loadingIssues && issues.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                        По выбранным фильтрам проблемных строк не найдено.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: 14 }}>
              <div style={{ fontSize: 13, color: '#475569' }}>
                Страница {page} из {totalPages}
              </div>
              <div className="toolbar">
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={page <= 1 || loadingIssues}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Назад
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={page >= totalPages || loadingIssues}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Вперёд
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Фактическое количество записей в SQLite</h2>
            <p className="card-desc">
              Данные из локального файла{' '}
              <span className="mono">{health?.dbFile ?? 'data/cattle_passport.db'}</span>.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Лист Excel</th>
                <th>Таблица SQLite</th>
                <th>Кто ведёт</th>
                <th>Записей в базе</th>
              </tr>
            </thead>
            <tbody>
              {EXCEL_SHEETS_INFO.map((item) => (
                <tr key={item.sheet}>
                  <td>
                    <strong>{item.sheet}</strong>
                  </td>
                  <td className="mono">{item.table}</td>
                  <td>{item.role}</td>
                  <td className="mono">
                    {health ? (health.counts[item.table] ?? 0).toLocaleString('ru-RU') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {inspectedIssue && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setInspectedIssue(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <div>
                <h3 className="card-title">
                  Лист «{inspectedIssue.sheetName}», строка Excel № {inspectedIssue.rowNumber}
                </h3>
                <p className="card-desc">{inspectedIssue.message}</p>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '6px 10px' }}
                onClick={() => setInspectedIssue(null)}
                aria-label="Закрыть окно"
              >
                <X size={16} />
              </button>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Столбец Excel</th>
                    <th>Исходное значение (как в файле)</th>
                  </tr>
                </thead>
                <tbody>
                  {inspectedIssue.rawRow ? (
                    Object.entries(inspectedIssue.rawRow).map(([col, val]) => (
                      <tr key={col}>
                        <td>
                          <strong>{col}</strong>
                        </td>
                        <td className="mono">
                          {val !== '' ? val : <span style={{ color: '#94a3b8' }}>(пусто)</span>}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={2}>Исходные поля строки не сохранены.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {confirmReimportOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => !importing && setConfirmReimportOpen(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <div>
                <h3 className="card-title">Подтверждение переимпорта базы данных</h3>
                <p className="card-desc">
                  Вы собираетесь выполнить принудительный переимпорт файла{' '}
                  <strong>
                    {selectedFile ? selectedFile.name : 'reference/Кейс 1. Набор данных.xlsx'}
                  </strong>
                  .
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '6px 10px' }}
                onClick={() => setConfirmReimportOpen(false)}
                aria-label="Закрыть окно подтверждения"
              >
                <X size={16} />
              </button>
            </div>

            <div className="demo-banner" style={{ marginBottom: 14 }}>
              <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Внимание! Будут полностью очищены и заменены данные из Excel:</strong>
                <ul style={{ margin: '6px 0 6px', paddingLeft: 18 }}>
                  <li>
                    Реестр животных и быки-производители (включая ручные уточнения происхождения);
                  </li>
                  <li>
                    Осеменения, отёлы, контрольные дойки, ветжурнал, ветмероприятия, перемещения и
                    выбытие (включая все события, внесённые вручную через паспорта).
                  </li>
                </ul>
                <div>
                  Записи в «Журнале изменений» и «Задачи вручную» сохранятся, но потеряют привязку
                  к карточкам животных. При обычной повторной загрузке без переимпорта база не
                  перезаписывается и дубли не создаются.
                </div>
              </div>
            </div>

            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setConfirmReimportOpen(false)}
              >
                Отмена
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmReimportOpen(false);
                  if (selectedFile) {
                    void handleUploadFile(true);
                  } else {
                    void handleImportReference(true);
                  }
                }}
              >
                Подтвердить переимпорт
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
