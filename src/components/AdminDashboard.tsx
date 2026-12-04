import React, { useEffect, useState } from 'react';
import {
  Activity,
  Database,
  Download,
  Film,
  FolderPlus,
  HardDrive,
  Layers,
  Play,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  apiFetch,
  type BackgroundJobDto,
  type ClientDeviceDto,
  type LibraryDto,
  type MediaFileDto,
  type MediaItemDto,
} from '../types/api.ts';
import {
  ADMIN_TRANSLATIONS,
  type AppLocale,
} from '../i18n/translations.ts';
import { MediaPoster } from './MediaPoster.tsx';

type AdminTab = 'DASHBOARD' | 'LIBRARIES' | 'MEDIA' | 'OPTIMIZATION' | 'SETTINGS';

interface ServerInfo {
  serverName: string;
  version: string;
  apiVersion: string;
  host: string;
  port: number;
  activeTranscodes: number;
  maxLiveTranscodes: number;
  tmdbConfigured: boolean;
  uiLanguage?: AppLocale;
  counts: {
    libraries: number;
    movies: number;
    series: number;
    cartoons: number;
    files: number;
    clients: number;
  };
}

interface AdminDashboardProps {
  locale: AppLocale;
  onChangeLocale?: (next: AppLocale) => void;
  onOpenTvClient: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  locale,
  onChangeLocale,
  onOpenTvClient,
}) => {
  const t = ADMIN_TRANSLATIONS[locale];

  const [activeTab, setActiveTab] = useState<AdminTab>('DASHBOARD');
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [libraries, setLibraries] = useState<LibraryDto[]>([]);
  const [jobs, setJobs] = useState<BackgroundJobDto[]>([]);
  const [clients, setClients] = useState<ClientDeviceDto[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItemDto[]>([]);
  const [mediaFiles, setMediaFiles] = useState<MediaFileDto[]>([]);
  const [selectedFile, setSelectedFile] = useState<MediaFileDto | null>(null);
  const [editingItem, setEditingItem] = useState<MediaItemDto | null>(null);
  const [rematchQuery, setRematchQuery] = useState('');
  const [rematchResults, setRematchResults] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>(null);
  const [pathsInfo, setPathsInfo] = useState<any>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [busySample, setBusySample] = useState(false);

  // Forms
  const [newLibName, setNewLibName] = useState('');
  const [newLibDesc, setNewLibDesc] = useState('');
  const [rootFormLibId, setRootFormLibId] = useState<string | null>(null);
  const [newRootPath, setNewRootPath] = useState('');
  const [newRootHint, setNewRootHint] = useState<'AUTO' | 'MOVIES' | 'SERIES' | 'ANIMATION'>('AUTO');
  const [newRootDepth, setNewRootDepth] = useState(6);
  const [newRootExcludes, setNewRootExcludes] = useState('');
  const [mediaSearch, setMediaSearch] = useState('');
  const [tmdbKeyDraft, setTmdbKeyDraft] = useState('');
  const [adminPinDraft, setAdminPinDraft] = useState('');

  const loadAll = async () => {
    try {
      const [infoRes, libsRes, jobsRes, clientsRes, sessRes, diagRes, moviesRes, seriesRes, filesRes] =
        await Promise.all([
          apiFetch<ServerInfo>('/api/v1/server/info'),
          apiFetch<{ libraries: LibraryDto[] }>('/api/v1/libraries'),
          apiFetch<{ jobs: BackgroundJobDto[] }>('/api/v1/admin/jobs'),
          apiFetch<{ clients: ClientDeviceDto[] }>('/api/v1/clients'),
          apiFetch<{ sessions: any[] }>('/api/v1/admin/playback/sessions'),
          apiFetch<{ recentLogs: any[] }>('/api/v1/admin/diagnostics'),
          apiFetch<{ items: MediaItemDto[] }>('/api/v1/catalog/movies'),
          apiFetch<{ items: MediaItemDto[] }>('/api/v1/catalog/series'),
          apiFetch<{ files: MediaFileDto[] }>(`/api/v1/admin/media-files?q=${encodeURIComponent(mediaSearch)}`),
        ]);
      setServerInfo(infoRes);
      setLibraries(libsRes.libraries);
      setJobs(jobsRes.jobs);
      setClients(clientsRes.clients);
      setSessions(sessRes.sessions);
      setLogs(diagRes.recentLogs || []);
      setMediaItems([...moviesRes.items, ...seriesRes.items]);
      setMediaFiles(filesRes.files);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load server state.');
    }
  };

  const loadSettings = async () => {
    try {
      const res = await apiFetch<{ settings: any; paths: any }>('/api/v1/admin/settings');
      setSettings(res.settings);
      setPathsInfo(res.paths);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load settings.');
    }
  };

  useEffect(() => {
    loadAll();
    loadSettings();
    const timer = setInterval(loadAll, 4000);
    return () => clearInterval(timer);
  }, []);

  const flashStatus = (msg: string) => {
    setErrorBanner(null);
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 5000);
  };

  const handleGenerateSample = async () => {
    setBusySample(true);
    setErrorBanner(null);
    try {
      await apiFetch('/api/v1/admin/sample-library', { method: 'POST' });
      flashStatus(t.messages.sampleCreated);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Sample generation failed.');
    } finally {
      setBusySample(false);
    }
  };

  const handleCreateLibrary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLibName.trim()) return;
    try {
      await apiFetch('/api/v1/admin/libraries', {
        method: 'POST',
        body: JSON.stringify({ name: newLibName.trim(), description: newLibDesc.trim() }),
      });
      setNewLibName('');
      setNewLibDesc('');
      flashStatus(t.messages.libraryCreated);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to create library.');
    }
  };

  const handleDeleteLibrary = async (libraryId: string) => {
    try {
      await apiFetch(`/api/v1/admin/libraries/${libraryId}`, { method: 'DELETE' });
      flashStatus(t.messages.libraryRemoved);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete library.');
    }
  };

  const handleAddRoot = async (e: React.FormEvent, libraryId: string) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/v1/admin/libraries/${libraryId}/roots`, {
        method: 'POST',
        body: JSON.stringify({
          path: newRootPath,
          contentHint: newRootHint,
          maxDepth: newRootDepth,
          excludePatterns: newRootExcludes
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setNewRootPath('');
      setNewRootExcludes('');
      setRootFormLibId(null);
      flashStatus(t.messages.rootAdded);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to add root.');
    }
  };

  const handleDeleteRoot = async (rootId: string) => {
    try {
      await apiFetch(`/api/v1/admin/roots/${rootId}`, { method: 'DELETE' });
      flashStatus(t.messages.rootRemoved);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to remove root.');
    }
  };

  const handleStartScan = async (libraryId?: string) => {
    try {
      await apiFetch('/api/v1/admin/scans', {
        method: 'POST',
        body: JSON.stringify({ libraryId }),
      });
      flashStatus(t.messages.scanStarted);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to start scan.');
    }
  };

  const handleRefreshMetadata = async (mode: 'missing' | 'all') => {
    if (mode === 'all' && !window.confirm(t.libraries.refreshAllConfirm)) return;
    try {
      await apiFetch('/api/v1/admin/metadata/refresh', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      flashStatus(t.messages.metadataRefreshStarted);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to start metadata refresh.');
    }
  };

  const handleCancelJob = async (jobId: string) => {
    try {
      await apiFetch(`/api/v1/admin/jobs/${jobId}/cancel`, { method: 'POST' });
      flashStatus(t.messages.cancelRequested);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to cancel job.');
    }
  };

  const handleReanalyzeFile = async (fileId: string) => {
    try {
      const res = await apiFetch<{ file: MediaFileDto }>(`/api/v1/admin/media-files/${fileId}/reanalyze`, {
        method: 'POST',
      });
      setSelectedFile(res.file);
      flashStatus(t.messages.reprobeDone);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Re-analysis failed.');
    }
  };

  const handleOptimizeFile = async (fileId: string) => {
    try {
      await apiFetch('/api/v1/admin/optimize', {
        method: 'POST',
        body: JSON.stringify({ mediaFileId: fileId }),
      });
      flashStatus(t.messages.optimizeQueued);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to queue optimization.');
    }
  };

  const handleDeleteOptimized = async (fileId: string) => {
    try {
      await apiFetch(`/api/v1/admin/optimized-files/${fileId}`, { method: 'DELETE' });
      flashStatus(t.messages.optimizedDeleted);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete optimized file.');
    }
  };

  const handleTmdbSearch = async () => {
    if (!editingItem || !rematchQuery.trim()) return;
    try {
      const res = await apiFetch<{ configured: boolean; results: any[] }>(
        `/api/v1/admin/metadata/search?q=${encodeURIComponent(rematchQuery)}&type=${editingItem.type}`,
      );
      setRematchResults(res.results);
      if (!res.configured) {
        setErrorBanner(t.messages.tmdbMissing);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'TMDB search failed.');
    }
  };

  const handleApplyRematch = async (tmdbId: number) => {
    if (!editingItem) return;
    try {
      await apiFetch(`/api/v1/admin/media-items/${editingItem.id}/rematch`, {
        method: 'POST',
        body: JSON.stringify({ tmdbId, type: editingItem.type }),
      });
      setEditingItem(null);
      setRematchResults([]);
      flashStatus(t.messages.rematched);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Rematch failed.');
    }
  };

  const handleSaveManualItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    try {
      await apiFetch(`/api/v1/admin/media-items/${editingItem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editingItem.title,
          year: editingItem.year,
          type: editingItem.type,
          overview: editingItem.overview,
          isAnimation: editingItem.is_animation,
          manualLock: true,
        }),
      });
      setEditingItem(null);
      flashStatus(t.messages.manualSaved);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save item metadata.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    try {
      const payload: any = { ...settings };
      if (tmdbKeyDraft.trim()) payload.tmdbApiKey = tmdbKeyDraft.trim();
      if (adminPinDraft.trim()) payload.adminPin = adminPinDraft.trim();
      await apiFetch('/api/v1/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (adminPinDraft.trim()) {
        localStorage.setItem('lms_admin_pin', adminPinDraft.trim());
      }
      if (payload.uiLanguage === 'en' || payload.uiLanguage === 'ru' || payload.uiLanguage === 'uk') {
        onChangeLocale?.(payload.uiLanguage);
      }
      setTmdbKeyDraft('');
      setAdminPinDraft('');
      flashStatus(t.messages.settingsSaved);
      await loadSettings();
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  };

  const handleDownloadDiagnostics = async () => {
    try {
      const diag = await apiFetch<any>('/api/v1/admin/diagnostics');
      const blob = new Blob([JSON.stringify(diag, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `media-server-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to export diagnostics.');
    }
  };

  const handleBackupDb = async () => {
    try {
      const res = await apiFetch<{ backupFileName: string }>('/api/v1/admin/backup', { method: 'POST' });
      flashStatus(`${t.messages.backupCreated} ${res.backupFileName}`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Backup failed.');
    }
  };

  const formatBytes = (bytes: number) => {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let val = bytes;
    let i = 0;
    while (val >= 1024 && i < units.length - 1) {
      val /= 1024;
      i++;
    }
    return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  };

  const activeJobs = jobs.filter((j) => j.status === 'RUNNING' || j.status === 'QUEUED' || j.status === 'CANCELLING');
  const optimizeJobs = jobs.filter((j) => j.job_type === 'OPTIMIZE');
  const optimizedFiles = mediaFiles.filter((f) => f.file_kind === 'OPTIMIZED');

  const navItems = [
    ['DASHBOARD', t.tabs.dashboard, Activity],
    ['LIBRARIES', t.tabs.libraries, HardDrive],
    ['MEDIA', t.tabs.media, Film],
    ['OPTIMIZATION', t.tabs.optimization, Layers],
    ['SETTINGS', t.tabs.settings, SettingsIcon],
  ] as const;

  return (
    <div className="flex min-h-[calc(100vh-65px)] bg-[#090D16] text-slate-100">
      {/* Left Sidebar Navigation */}
      <aside className="hidden w-60 shrink-0 border-r border-slate-800/80 bg-[#0D1320] p-4 md:flex md:flex-col md:justify-between">
        <nav className="space-y-1">
          {navItems.map(([tabKey, label, Icon]) => (
            <button
              key={tabKey}
              onClick={() => setActiveTab(tabKey)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === tabKey
                  ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100 border border-transparent'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </nav>

        <div className="border-t border-slate-800 pt-4 text-xs text-slate-400 space-y-2">
          <div className="flex justify-between">
            <span>{t.sidebar.activeTranscodes}</span>
            <span className="font-mono tabular-nums text-slate-200">
              {serverInfo?.activeTranscodes ?? 0} / {serverInfo?.maxLiveTranscodes ?? 2}
            </span>
          </div>
          <div className="flex justify-between">
            <span>{t.sidebar.connectedClients}</span>
            <span className="font-mono tabular-nums text-slate-200">{clients.length}</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto p-6 lg:p-8">
        <div className="mx-auto max-w-6xl space-y-6">
          {/* Mobile Tab Bar */}
          <div className="flex gap-2 overflow-x-auto pb-2 md:hidden">
            {navItems.map(([tabKey, label]) => (
              <button
                key={tabKey}
                onClick={() => setActiveTab(tabKey)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  activeTab === tabKey ? 'bg-blue-600 text-white' : 'bg-slate-900 text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Alerts */}
          {statusMessage ? (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">
              {statusMessage}
            </div>
          ) : null}
          {errorBanner ? (
            <div className="rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200">
              {errorBanner}
            </div>
          ) : null}

          {/* ==================== TAB: DASHBOARD ==================== */}
          {activeTab === 'DASHBOARD' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-white">
                    {serverInfo?.serverName || 'Local Media Server'}
                  </h1>
                  <p className="mt-1 text-sm text-slate-400">
                    {t.dashboard.lanEndpoint} {serverInfo?.host}:{serverInfo?.port} · {t.dashboard.apiLabel} v
                    {serverInfo?.apiVersion || '1.0'} ·{' '}
                    {serverInfo?.tmdbConfigured ? t.dashboard.tmdbConnected : t.dashboard.offlineMetadata}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => handleStartScan()}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>{t.dashboard.scanAllLibraries}</span>
                  </button>
                  <button
                    onClick={onOpenTvClient}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 whitespace-nowrap"
                  >
                    <Play className="h-4 w-4" />
                    <span>{t.dashboard.openTvClient}</span>
                  </button>
                </div>
              </div>

              {/* Onboarding Empty State */}
              {libraries.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-6">
                  <h2 className="font-display text-lg font-semibold text-white">
                    {t.dashboard.onboardingTitle}
                  </h2>
                  <p className="mt-1.5 max-w-2xl text-sm text-slate-400">
                    {t.dashboard.onboardingDesc}
                  </p>
                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <button
                      onClick={handleGenerateSample}
                      disabled={busySample}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>{busySample ? t.dashboard.creatingSampleBtn : t.dashboard.createSampleBtn}</span>
                    </button>
                    <button
                      onClick={() => setActiveTab('LIBRARIES')}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
                    >
                      <FolderPlus className="h-4 w-4" />
                      <span>{t.dashboard.addCustomFolderBtn}</span>
                    </button>
                  </div>
                </div>
              ) : null}

              {/* KPI Strip */}
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {[
                  [t.dashboard.kpiMovies, serverInfo?.counts.movies ?? 0],
                  [t.dashboard.kpiSeries, serverInfo?.counts.series ?? 0],
                  [t.dashboard.kpiFiles, serverInfo?.counts.files ?? 0],
                  [t.dashboard.kpiSessions, sessions.length],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-xl border border-slate-800 bg-[#111827] p-4">
                    <p className="text-xs text-slate-400">{label}</p>
                    <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">{val}</p>
                  </div>
                ))}
              </div>

              {/* Active Jobs + Active Playback Sessions */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-5">
                  <h2 className="font-display text-base font-semibold text-white">{t.dashboard.backgroundJobs}</h2>
                  {jobs.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-400">{t.dashboard.noJobs}</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {jobs.slice(0, 6).map((job) => (
                        <div key={job.id} className="border-b border-slate-800/70 pb-3 last:border-0 last:pb-0">
                          <div className="flex items-center justify-between text-sm">
                            <span className="font-medium text-slate-200">
                              {job.job_type} · {job.status}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs tabular-nums text-slate-400">
                                {Math.round(job.progress * 100)}%
                              </span>
                              {(job.status === 'RUNNING' || job.status === 'QUEUED') && (
                                <button
                                  onClick={() => handleCancelJob(job.id)}
                                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-xs text-slate-300 hover:bg-slate-800"
                                >
                                  <Square className="h-3 w-3" />
                                  <span>{t.dashboard.stopBtn}</span>
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 truncate text-xs text-slate-400">{job.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#111827] p-5">
                  <h2 className="font-display text-base font-semibold text-white">
                    {t.dashboard.activeClients}
                  </h2>
                  {sessions.length === 0 && clients.length === 0 ? (
                    <p className="mt-3 text-sm text-slate-400">{t.dashboard.noClients}</p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {sessions.map((s) => (
                        <div key={s.id} className="border-b border-slate-800/70 pb-3 last:border-0">
                          <p className="text-sm font-medium text-white">
                            {s.client_name || 'Client'} · {s.playback_mode}
                          </p>
                          <p className="text-xs text-slate-400 truncate">
                            {s.file_name} · {s.state}
                          </p>
                        </div>
                      ))}
                      {clients.map((c) => (
                        <div key={c.id} className="flex items-center justify-between text-xs text-slate-400">
                          <span className="font-medium text-slate-200">{c.friendly_name}</span>
                          <span className="font-mono tabular-nums">{c.client_type}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Recent Structured Logs */}
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-5">
                <h2 className="font-display text-base font-semibold text-white">{t.dashboard.recentEvents}</h2>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 pr-4 font-medium">{t.dashboard.colTime}</th>
                        <th className="py-2 pr-4 font-medium">{t.dashboard.colLevel}</th>
                        <th className="py-2 pr-4 font-medium">{t.dashboard.colComponent}</th>
                        <th className="py-2 pr-4 font-medium">{t.dashboard.colCode}</th>
                        <th className="py-2 font-medium">{t.dashboard.colMessage}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {logs.slice(0, 10).map((log, i) => (
                        <tr key={i} className="hover:bg-slate-900/50">
                          <td className="py-2 pr-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                            {String(log.timestamp).slice(11, 19)}
                          </td>
                          <td
                            className={`py-2 pr-4 font-mono ${
                              log.level === 'error'
                                ? 'text-red-400'
                                : log.level === 'warn'
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                            }`}
                          >
                            {log.level}
                          </td>
                          <td className="py-2 pr-4 text-slate-300">{log.component}</td>
                          <td className="py-2 pr-4 font-mono text-slate-400">{log.eventCode}</td>
                          <td className="py-2 text-slate-200">{log.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}

          {/* ==================== TAB: LIBRARIES & ROOTS ==================== */}
          {activeTab === 'LIBRARIES' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-white">{t.libraries.title}</h1>
                  <p className="mt-1 text-sm text-slate-400">{t.libraries.subtitle}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handleGenerateSample}
                    disabled={busySample}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>{busySample ? t.libraries.generating : t.libraries.generateSample}</span>
                  </button>
                  <button
                    onClick={() => handleRefreshMetadata('missing')}
                    disabled={!serverInfo?.tmdbConfigured}
                    title={serverInfo?.tmdbConfigured ? t.libraries.fetchMissingHint : t.messages.tmdbMissing}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    <span>{t.libraries.fetchMissingMetadata}</span>
                  </button>
                  <button
                    onClick={() => handleRefreshMetadata('all')}
                    disabled={!serverInfo?.tmdbConfigured}
                    title={serverInfo?.tmdbConfigured ? t.libraries.refreshAllHint : t.messages.tmdbMissing}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>{t.libraries.refreshAllMetadata}</span>
                  </button>
                  <button
                    onClick={() => handleStartScan()}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>{t.libraries.scanAll}</span>
                  </button>
                </div>
              </div>

              {/* Create Library Form */}
              <form
                onSubmit={handleCreateLibrary}
                className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-800 bg-[#111827] p-4"
              >
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs text-slate-400 mb-1">{t.libraries.newLibName}</label>
                  <input
                    value={newLibName}
                    onChange={(e) => setNewLibName(e.target.value)}
                    placeholder={t.libraries.newLibPlaceholder}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs text-slate-400 mb-1">{t.libraries.description}</label>
                  <input
                    value={newLibDesc}
                    onChange={(e) => setNewLibDesc(e.target.value)}
                    placeholder={t.libraries.descPlaceholder}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 whitespace-nowrap"
                >
                  {t.libraries.createLibrary}
                </button>
              </form>

              {/* Active Scan Progress Banner */}
              {activeJobs.length > 0 ? (
                <div className="rounded-xl border border-blue-500/30 bg-blue-950/30 p-4 space-y-2">
                  {activeJobs.map((j) => (
                    <div key={j.id} className="flex items-center justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white">
                          {j.job_type} · {j.message}
                        </p>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full bg-blue-500 transition-all"
                            style={{ width: `${Math.round(j.progress * 100)}%` }}
                          />
                        </div>
                      </div>
                      <button
                        onClick={() => handleCancelJob(j.id)}
                        className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        {t.libraries.cancel}
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Library List */}
              <div className="space-y-4">
                {libraries.map((lib) => (
                  <div key={lib.id} className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h3 className="font-display text-lg font-semibold text-white">{lib.name}</h3>
                        {lib.description ? <p className="text-xs text-slate-400">{lib.description}</p> : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setRootFormLibId(rootFormLibId === lib.id ? null : lib.id)}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                        >
                          {t.libraries.addRootFolder}
                        </button>
                        <button
                          onClick={() => handleStartScan(lib.id)}
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                        >
                          {t.libraries.scanLibrary}
                        </button>
                        <button
                          onClick={() => handleDeleteLibrary(lib.id)}
                          className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/50"
                        >
                          {t.libraries.remove}
                        </button>
                      </div>
                    </div>

                    {rootFormLibId === lib.id ? (
                      <form
                        onSubmit={(e) => handleAddRoot(e, lib.id)}
                        className="grid grid-cols-1 gap-3 border-t border-slate-800 pt-4 md:grid-cols-4"
                      >
                        <input
                          value={newRootPath}
                          onChange={(e) => setNewRootPath(e.target.value)}
                          placeholder={t.libraries.rootPathPlaceholder}
                          className="md:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                          required
                        />
                        <select
                          value={newRootHint}
                          onChange={(e) => setNewRootHint(e.target.value as any)}
                          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                        >
                          <option value="AUTO">{t.libraries.hintAuto}</option>
                          <option value="MOVIES">{t.libraries.hintMovies}</option>
                          <option value="SERIES">{t.libraries.hintSeries}</option>
                          <option value="ANIMATION">{t.libraries.hintAnimation}</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={newRootDepth}
                          onChange={(e) => setNewRootDepth(Number(e.target.value))}
                          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono"
                          title={t.libraries.maxDepthLabel}
                        />
                        <input
                          value={newRootExcludes}
                          onChange={(e) => setNewRootExcludes(e.target.value)}
                          placeholder={t.libraries.excludesPlaceholder}
                          className="md:col-span-3 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
                        >
                          {t.libraries.saveRoot}
                        </button>
                      </form>
                    ) : null}

                    {/* Roots Table */}
                    {lib.roots.length === 0 ? (
                      <p className="text-xs text-slate-400">{t.libraries.noRoots}</p>
                    ) : (
                      <div className="divide-y divide-slate-800/70 border-t border-slate-800 pt-2">
                        {lib.roots.map((root) => (
                          <div key={root.id} className="flex flex-wrap items-center justify-between gap-4 py-2.5 text-sm">
                            <div className="min-w-0">
                              <p className="font-mono text-xs text-slate-200 break-all">{root.path}</p>
                              <p className="mt-0.5 text-xs text-slate-400">
                                {t.libraries.hintLabel}: {root.content_hint} · {t.libraries.maxDepthLabel}: {root.max_depth} ·{' '}
                                {root.existsOnDisk ? (
                                  <span className="text-emerald-400">{t.libraries.accessible}</span>
                                ) : (
                                  <span className="text-amber-400">{t.libraries.unavailable}</span>
                                )}
                              </p>
                            </div>
                            <button
                              onClick={() => handleDeleteRoot(root.id)}
                              className="text-xs text-red-400 hover:text-red-300"
                            >
                              {t.libraries.removeRoot}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* ==================== TAB: MEDIA & METADATA ==================== */}
          {activeTab === 'MEDIA' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-white">{t.media.title}</h1>
                  <p className="mt-1 text-sm text-slate-400">{t.media.subtitle}</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      value={mediaSearch}
                      onChange={(e) => setMediaSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') loadAll();
                      }}
                      placeholder={t.media.filterPlaceholder}
                      className="rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <button
                    onClick={loadAll}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
                  >
                    {t.media.filterBtn}
                  </button>
                </div>
              </div>

              {/* Logical Items Grid */}
              <div>
                <h2 className="font-display text-base font-semibold text-white mb-3">
                  {t.media.logicalItems} ({mediaItems.length})
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {mediaItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex gap-3.5 rounded-xl border border-slate-800 bg-[#111827] p-3.5"
                    >
                      <MediaPoster
                        src={item.posterUrl}
                        title={item.title}
                        year={item.year}
                        type={item.type}
                        className="h-28 w-20 shrink-0 rounded-lg"
                      />
                      <div className="flex min-w-0 flex-1 flex-col justify-between">
                        <div>
                          <p className="font-display truncate text-sm font-semibold text-white">{item.title}</p>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {item.type}
                            {item.is_animation ? ` · ${t.media.animationTag}` : ''}
                            {item.year ? ` · ${item.year}` : ''}
                            {' · '}
                            {item.match_status}
                          </p>
                          <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
                            {item.fileCount} {t.media.filesWord} · {item.optimizedFileCount} {t.media.optimizedWord}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 pt-2">
                          <button
                            onClick={() => {
                              setEditingItem(item);
                              setRematchQuery(item.title);
                              setRematchResults([]);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                          >
                            <Wrench className="h-3 w-3" />
                            <span>{t.media.editRematch}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Physical Files Table */}
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-5">
                <h2 className="font-display text-base font-semibold text-white mb-3">
                  {t.media.physicalFiles} ({mediaFiles.length})
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 pr-4 font-medium">{t.media.colFile}</th>
                        <th className="py-2 pr-4 font-medium">{t.media.colKind}</th>
                        <th className="py-2 pr-4 font-medium">{t.media.colStatus}</th>
                        <th className="py-2 pr-4 font-medium">{t.media.colSize}</th>
                        <th className="py-2 pr-4 font-medium">{t.media.colStreams}</th>
                        <th className="py-2 font-medium text-right">{t.media.colActions}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {mediaFiles.map((f) => (
                        <tr key={f.id} className="hover:bg-slate-900/50">
                          <td className="py-2.5 pr-4">
                            <p className="font-medium text-slate-100">{f.file_name}</p>
                            <p className="font-mono text-[11px] text-slate-500 truncate max-w-xs">{f.file_path}</p>
                          </td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={
                                f.file_kind === 'OPTIMIZED' ? 'text-blue-400 font-medium' : 'text-slate-300'
                              }
                            >
                              {f.file_kind}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={
                                f.availability === 'AVAILABLE'
                                  ? 'text-emerald-400'
                                  : f.availability === 'MISSING'
                                    ? 'text-red-400'
                                    : 'text-amber-400'
                              }
                            >
                              {f.availability}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-300">
                            {formatBytes(f.file_size)}
                          </td>
                          <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">
                            {f.streams.length} emb · {f.sidecars.length} srt
                          </td>
                          <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                            <button
                              onClick={() => setSelectedFile(f)}
                              className="rounded border border-slate-700 px-2 py-1 text-slate-200 hover:bg-slate-800"
                            >
                              {t.media.inspectFfprobe}
                            </button>
                            {f.file_kind === 'ORIGINAL' && f.availability === 'AVAILABLE' ? (
                              <button
                                onClick={() => handleOptimizeFile(f.id)}
                                className="rounded bg-blue-600/20 border border-blue-500/30 px-2 py-1 text-blue-300 hover:bg-blue-600/30"
                              >
                                {t.media.optimizeCopy}
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}

          {/* ==================== TAB: OPTIMIZATION QUEUE ==================== */}
          {activeTab === 'OPTIMIZATION' ? (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">{t.optimization.title}</h1>
                <p className="mt-1 text-sm text-slate-400">{t.optimization.subtitle}</p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-white">{t.optimization.jobsTitle}</h2>
                {optimizeJobs.length === 0 ? (
                  <p className="text-sm text-slate-400">{t.optimization.noJobs}</p>
                ) : (
                  <div className="divide-y divide-slate-800/70">
                    {optimizeJobs.map((j) => (
                      <div key={j.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                        <div>
                          <p className="font-medium text-white">
                            {j.status} · {j.message}
                          </p>
                          <p className="font-mono text-xs text-slate-400">
                            {t.optimization.progressLabel}: {Math.round(j.progress * 100)}%
                            {j.result?.optimizedSizeBytes
                              ? ` · ${t.optimization.outputLabel} ${formatBytes(Number(j.result.optimizedSizeBytes))}`
                              : ''}
                          </p>
                        </div>
                        {(j.status === 'RUNNING' || j.status === 'QUEUED') && (
                          <button
                            onClick={() => handleCancelJob(j.id)}
                            className="rounded border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800"
                          >
                            {t.optimization.cancel}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-white">
                  {t.optimization.copiesTitle} ({optimizedFiles.length})
                </h2>
                {optimizedFiles.length === 0 ? (
                  <p className="text-sm text-slate-400">{t.optimization.noCopies}</p>
                ) : (
                  <div className="divide-y divide-slate-800/70">
                    {optimizedFiles.map((f) => (
                      <div key={f.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-white truncate">{f.file_name}</p>
                          <p className="font-mono text-xs text-slate-400 truncate">
                            {formatBytes(f.file_size)} · {t.optimization.derivedFrom} {f.derived_from_media_file_id?.slice(0, 8)} ·{' '}
                            {f.file_path}
                          </p>
                        </div>
                        <button
                          onClick={() => handleDeleteOptimized(f.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/50 whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{t.optimization.deleteCopy}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* ==================== TAB: SETTINGS & DIAGNOSTICS ==================== */}
          {activeTab === 'SETTINGS' && settings ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-white">{t.settings.title}</h1>
                  <p className="mt-1 text-sm text-slate-400">{t.settings.subtitle}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleBackupDb}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Database className="h-4 w-4" />
                    <span>{t.settings.backupSqlite}</span>
                  </button>
                  <button
                    onClick={handleDownloadDiagnostics}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-4 w-4" />
                    <span>{t.settings.exportDiagnostics}</span>
                  </button>
                </div>
              </div>

              <form
                onSubmit={handleSaveSettings}
                className="grid grid-cols-1 gap-5 rounded-xl border border-slate-800 bg-[#111827] p-6 md:grid-cols-2"
              >
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t.settings.uiLanguageLabel}</label>
                  <select
                    value={settings.uiLanguage || locale}
                    onChange={(e) => {
                      const next = e.target.value as AppLocale;
                      setSettings({ ...settings, uiLanguage: next });
                      onChangeLocale?.(next);
                    }}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="en">English</option>
                    <option value="ru">Русский</option>
                    <option value="uk">Українська</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t.settings.serverDisplayName}</label>
                  <input
                    value={settings.serverName}
                    onChange={(e) => setSettings({ ...settings, serverName: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t.settings.maxLiveTranscodes}</label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    value={settings.maxLiveTranscodes}
                    onChange={(e) => setSettings({ ...settings, maxLiveTranscodes: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t.settings.completionThreshold}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.5"
                    max="0.99"
                    value={settings.completionThreshold}
                    onChange={(e) => setSettings({ ...settings, completionThreshold: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t.settings.ffmpegPath}</label>
                  <input
                    value={settings.ffmpegPath}
                    onChange={(e) => setSettings({ ...settings, ffmpegPath: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t.settings.ffprobePath}</label>
                  <input
                    value={settings.ffprobePath}
                    onChange={(e) => setSettings({ ...settings, ffprobePath: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {t.settings.tmdbApiKey} ({settings.tmdbConfigured ? t.settings.configured : t.settings.notConfigured})
                  </label>
                  <input
                    type="password"
                    value={tmdbKeyDraft}
                    onChange={(e) => setTmdbKeyDraft(e.target.value)}
                    placeholder={t.settings.tmdbPlaceholder}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t.settings.optimizationMode}</label>
                  <select
                    value={settings.optimizationMode}
                    onChange={(e) => setSettings({ ...settings, optimizationMode: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="OFF">{t.settings.optOff}</option>
                    <option value="MANUAL">{t.settings.optManual}</option>
                    <option value="AUTO_IF_NEEDED">{t.settings.optAuto}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {t.settings.adminPin} ({settings.adminPinConfigured ? t.settings.pinProtected : t.settings.pinDisabled})
                  </label>
                  <input
                    type="password"
                    value={adminPinDraft}
                    onChange={(e) => setAdminPinDraft(e.target.value)}
                    placeholder={t.settings.pinPlaceholder}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>

                {pathsInfo ? (
                  <div className="md:col-span-2 border-t border-slate-800 pt-4 text-xs text-slate-400 space-y-1 font-mono">
                    <p>{t.settings.dbLabel}: {pathsInfo.databaseFile}</p>
                    <p>{t.settings.optCacheLabel}: {pathsInfo.optimizedDir}</p>
                    <p>{t.settings.tempLabel}: {pathsInfo.transcodeSessionsDir}</p>
                    <p>{t.settings.backupsLabel}: {pathsInfo.backupsDir}</p>
                  </div>
                ) : null}

                <div className="md:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-500"
                  >
                    <Sliders className="h-4 w-4" />
                    <span>{t.settings.saveSettings}</span>
                  </button>
                </div>
              </form>
            </div>
          ) : null}
        </div>
      </main>

      {/* Modal: FFprobe Stream Inspector */}
      {selectedFile ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">{selectedFile.file_name}</h3>
                <p className="font-mono text-xs text-slate-400 break-all">{selectedFile.file_path}</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleReanalyzeFile(selectedFile.id)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  {t.modals.reprobe}
                </button>
                <button
                  onClick={() => setSelectedFile(null)}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                >
                  {t.modals.close}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs border-y border-slate-800 py-3">
              <div>
                <span className="text-slate-400">{t.modals.container}: </span>
                <span className="font-mono text-white">{selectedFile.container || 'unknown'}</span>
              </div>
              <div>
                <span className="text-slate-400">{t.modals.duration}: </span>
                <span className="font-mono tabular-nums text-white">
                  {selectedFile.duration_seconds ? `${selectedFile.duration_seconds.toFixed(1)}s` : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">{t.modals.kind}: </span>
                <span className="font-mono text-white">{selectedFile.file_kind}</span>
              </div>
            </div>

            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">{t.modals.colType}</th>
                  <th className="py-2 pr-3">{t.modals.colCodec}</th>
                  <th className="py-2 pr-3">{t.modals.colLang}</th>
                  <th className="py-2 pr-3">{t.modals.colDetails}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {selectedFile.streams.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-3 font-mono tabular-nums text-slate-400">{s.stream_index}</td>
                    <td className="py-2 pr-3 font-mono text-slate-200">{s.stream_type}</td>
                    <td className="py-2 pr-3 font-mono text-blue-300">
                      {s.codec}
                      {s.profile ? ` (${s.profile})` : ''}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-300">{s.language || '—'}</td>
                    <td className="py-2 pr-3 text-slate-300">
                      {s.stream_type === 'VIDEO'
                        ? `${s.width}x${s.height} · ${s.bit_depth || 8}-bit · ${s.pixel_format || ''} ${s.is_hdr ? '· HDR' : ''}`
                        : s.stream_type === 'AUDIO'
                          ? `${s.channels || '?'}ch · ${s.sample_rate || '?'} Hz${s.title ? ` · ${s.title}` : ''}`
                          : `${s.is_bitmap_subtitle ? 'Bitmap' : 'Text'}${s.is_sdh ? ' · SDH' : ''}${s.title ? ` · ${s.title}` : ''}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {selectedFile.sidecars.length > 0 ? (
              <div className="pt-2">
                <p className="text-xs font-medium text-slate-300 mb-1">{t.modals.sidecarsTitle}</p>
                <ul className="space-y-1 text-xs font-mono text-slate-400">
                  {selectedFile.sidecars.map((sc) => (
                    <li key={sc.id}>
                      {sc.file_name} · lang={sc.language || 'und'} · {sc.format}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Modal: Manual Metadata Edit & TMDB Rematch */}
      {editingItem ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-white">{t.modals.editTitle}</h3>
              <button
                onClick={() => setEditingItem(null)}
                className="rounded bg-slate-800 px-3 py-1 text-xs text-white hover:bg-slate-700"
              >
                {t.modals.close}
              </button>
            </div>

            <form onSubmit={handleSaveManualItem} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">{t.modals.fieldTitle}</label>
                  <input
                    value={editingItem.title}
                    onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{t.modals.fieldYear}</label>
                  <input
                    type="number"
                    value={editingItem.year || ''}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, year: e.target.value ? Number(e.target.value) : null })
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">{t.modals.fieldOverview}</label>
                <textarea
                  rows={3}
                  value={editingItem.overview}
                  onChange={(e) => setEditingItem({ ...editingItem, overview: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={editingItem.is_animation}
                  onChange={(e) => setEditingItem({ ...editingItem, is_animation: e.target.checked })}
                />
                <span>{t.modals.includeCartoons}</span>
              </label>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
                >
                  {t.modals.saveManual}
                </button>
              </div>
            </form>

            <div className="border-t border-slate-800 pt-4 space-y-3">
              <p className="text-xs font-medium text-slate-300">{t.modals.searchTmdbProvider}</p>
              <div className="flex gap-2">
                <input
                  value={rematchQuery}
                  onChange={(e) => setRematchQuery(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
                <button
                  onClick={handleTmdbSearch}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-800"
                >
                  {t.modals.searchTmdbBtn}
                </button>
              </div>
              {rematchResults.length > 0 ? (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {rematchResults.map((r) => (
                    <div
                      key={r.tmdbId}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs"
                    >
                      <div>
                        <p className="font-medium text-white">
                          {r.title} {r.year ? `(${r.year})` : ''}
                        </p>
                        <p className="text-slate-400 line-clamp-1">{r.overview}</p>
                      </div>
                      <button
                        onClick={() => handleApplyRematch(r.tmdbId)}
                        className="rounded bg-blue-600 px-2.5 py-1 text-white hover:bg-blue-500 shrink-0 ml-3"
                      >
                        {t.modals.selectBtn}
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
