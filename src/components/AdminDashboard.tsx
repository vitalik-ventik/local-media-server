import React, { useEffect, useRef, useState } from 'react';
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
  X,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react';
import {
  apiFetch,
  type BackgroundJobDto,
  type ClientDeviceDto,
  type LibraryDto,
  type MediaFileDto,
  type MediaItemDto,
  type MissingItemDto,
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

/** Originals of a catalog item that will likely play poorly on the TV, and how many have an optimized copy */
interface PlaybackHealth {
  problemFiles: number;
  optimizedProblemFiles: number;
  reasons: Array<'TRANSCODE_VIDEO' | 'TRANSCODE_AUDIO' | 'VIDEO_10BIT' | 'HEAVY_BITRATE'>;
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
  const [mediaKind, setMediaKind] = useState<'ALL' | 'MOVIES' | 'SERIES' | 'CARTOONS'>('ALL');
  // Catalog item dialog in Media & Metadata: its files and the ones ticked for optimization
  const [openItem, setOpenItem] = useState<MediaItemDto | null>(null);
  // Season groups folded in the item dialog (by group key)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [itemFiles, setItemFiles] = useState<MediaFileDto[] | null>(null);
  const [checkedFileIds, setCheckedFileIds] = useState<Set<string>>(new Set());
  // Cleanup of titles deleted from disk: the list shown for confirmation, null when the dialog is closed
  const [cleanupItems, setCleanupItems] = useState<MissingItemDto[] | null>(null);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [playbackHealth, setPlaybackHealth] = useState<Record<string, PlaybackHealth>>({});
  const [tmdbKeyDraft, setTmdbKeyDraft] = useState('');
  const [adminPinDraft, setAdminPinDraft] = useState('');

  const loadAll = async () => {
    try {
      const [infoRes, libsRes, jobsRes, clientsRes, sessRes, diagRes, moviesRes, seriesRes, cartoonsRes, filesRes, healthRes] =
        await Promise.all([
          apiFetch<ServerInfo>('/api/v1/server/info'),
          apiFetch<{ libraries: LibraryDto[] }>('/api/v1/libraries'),
          apiFetch<{ jobs: BackgroundJobDto[] }>('/api/v1/admin/jobs'),
          apiFetch<{ clients: ClientDeviceDto[] }>('/api/v1/clients'),
          apiFetch<{ sessions: any[] }>('/api/v1/admin/playback/sessions'),
          apiFetch<{ recentLogs: any[] }>('/api/v1/admin/diagnostics'),
          // The admin also sees titles whose files were deleted from disk
          apiFetch<{ items: MediaItemDto[] }>('/api/v1/catalog/movies?includeMissing=1&limit=100'),
          apiFetch<{ items: MediaItemDto[] }>('/api/v1/catalog/series?includeMissing=1&limit=100'),
          // Movies and Series leave cartoons out (they have their own section), so ask for them too
          apiFetch<{ items: MediaItemDto[] }>('/api/v1/catalog/cartoons?includeMissing=1&limit=100'),
          apiFetch<{ files: MediaFileDto[] }>('/api/v1/admin/media-files'),
          apiFetch<{ items: Record<string, PlaybackHealth> }>('/api/v1/admin/media-items/playback-health'),
        ]);
      setServerInfo(infoRes);
      setLibraries(libsRes.libraries);
      setJobs(jobsRes.jobs);
      setClients(clientsRes.clients);
      setSessions(sessRes.sessions);
      setLogs(diagRes.recentLogs || []);
      setMediaItems([...moviesRes.items, ...seriesRes.items, ...cartoonsRes.items]);
      setMediaFiles(filesRes.files);
      setPlaybackHealth(healthRes.items);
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

  // Ticks once a second while a job runs, so its elapsed time counts up between polls
  const [nowMs, setNowMs] = useState(() => Date.now());
  const hasRunningJob = jobs.some((j) => j.status === 'RUNNING' || j.status === 'CANCELLING');
  useEffect(() => {
    if (!hasRunningJob) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasRunningJob]);

  // One timer for the success toast, so a new message gets its full 5 seconds
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashStatus = (msg: string) => {
    setErrorBanner(null);
    setStatusMessage(msg);
    if (statusTimer.current) clearTimeout(statusTimer.current);
    statusTimer.current = setTimeout(() => setStatusMessage(null), 5000);
  };
  useEffect(() => () => {
    if (statusTimer.current) clearTimeout(statusTimer.current);
  }, []);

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

  const openCleanupDialog = async () => {
    try {
      const res = await apiFetch<{ items: MissingItemDto[] }>('/api/v1/admin/cleanup/missing-items');
      setCleanupItems(res.items);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to list missing titles.');
    }
  };

  const handleCleanupConfirm = async () => {
    if (!cleanupItems || cleanupItems.length === 0) return;
    setCleanupBusy(true);
    try {
      // Only what the dialog showed is removed, even if a scan marked more titles missing meanwhile
      const res = await apiFetch<{
        removedItems: number;
        removedOptimizedCopies: number;
        freedOptimizedBytes: number;
        removedArtwork: number;
        errors: string[];
      }>('/api/v1/admin/cleanup/missing-items', {
        method: 'POST',
        body: JSON.stringify({ mediaItemIds: cleanupItems.map((i) => i.id) }),
      });
      setCleanupItems(null);
      const summary = t.media.cleanupDone
        .replace('{items}', String(res.removedItems))
        .replace('{copies}', String(res.removedOptimizedCopies))
        .replace('{size}', formatBytes(res.freedOptimizedBytes))
        .replace('{artwork}', String(res.removedArtwork));
      if (res.errors.length > 0) setErrorBanner(`${summary} ${res.errors.join('; ')}`);
      else flashStatus(summary);
      await loadAll();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Cleanup failed.');
    } finally {
      setCleanupBusy(false);
    }
  };

  const loadItemFiles = async (itemId: string) => {
    try {
      const res = await apiFetch<{ files: MediaFileDto[] }>(`/api/v1/admin/media-items/${itemId}/files`);
      setItemFiles(res.files);
    } catch (err) {
      setItemFiles([]);
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load files.');
    }
  };

  const openItemDialog = (item: MediaItemDto) => {
    setOpenItem(item);
    setItemFiles(null);
    setCheckedFileIds(new Set());
    setCollapsedGroups(new Set());
    loadItemFiles(item.id);
  };

  const closeItemDialog = () => {
    setOpenItem(null);
    setItemFiles(null);
    setCheckedFileIds(new Set());
  };

  /** Only originals that are on disk can be optimized */
  const isOptimizable = (f: MediaFileDto) => f.file_kind === 'ORIGINAL' && f.availability === 'AVAILABLE';

  const toggleGroupCollapsed = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleChecked = (ids: string[], checked: boolean) => {
    setCheckedFileIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const handleOptimizeChecked = async () => {
    if (!openItem || checkedFileIds.size === 0) return;
    try {
      const res = await apiFetch<{ queued: unknown[]; failed: Array<{ error: string }> }>('/api/v1/admin/optimize', {
        method: 'POST',
        body: JSON.stringify({ mediaFileIds: [...checkedFileIds] }),
      });
      if (res.failed.length > 0) {
        setErrorBanner(res.failed.map((f) => f.error).join('; '));
      } else {
        flashStatus(`${t.messages.optimizeQueued} (${res.queued.length})`);
      }
      setCheckedFileIds(new Set());
      await loadAll();
      await loadItemFiles(openItem.id);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to queue optimization.');
    }
  };

  /**
   * Series files are grouped by season (files without an episode by folder); a movie's files are one
   * group without a heading.
   */
  const groupItemFiles = (item: MediaItemDto, files: MediaFileDto[]) => {
    const dirOf = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
    if (item.type !== 'SERIES') {
      return [{ key: 'all', label: null as string | null, folders: [] as string[], files }];
    }
    const groups = new Map<string, { key: string; label: string | null; folders: string[]; files: MediaFileDto[] }>();
    for (const f of files) {
      const hasSeason = f.season_number !== null && f.season_number !== undefined;
      const key = hasSeason ? `season:${f.season_number}` : `dir:${dirOf(f.file_path)}`;
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          label: hasSeason ? `${t.media.seasonLabel} ${f.season_number}` : dirOf(f.file_path).split(/[\\/]/).pop() || t.media.otherFiles,
          folders: [],
          files: [],
        };
        groups.set(key, g);
      }
      g.files.push(f);
      // The folder line shows where the season's originals live, not the optimized copies folder
      const dir = dirOf(f.file_path);
      if (f.file_kind === 'ORIGINAL' && !g.folders.includes(dir)) g.folders.push(dir);
    }
    return [...groups.values()];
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
        `/api/v1/admin/metadata/search?q=${encodeURIComponent(rematchQuery)}`,
      );
      setRematchResults(res.results);
      if (!res.configured) {
        setErrorBanner(t.messages.tmdbMissing);
      } else if (res.results.length === 0) {
        flashStatus(t.messages.tmdbNoResults);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'TMDB search failed.');
    }
  };

  const handleApplyRematch = async (tmdbId: number, mediaType: 'MOVIE' | 'SERIES') => {
    if (!editingItem) return;
    try {
      await apiFetch(`/api/v1/admin/media-items/${editingItem.id}/rematch`, {
        method: 'POST',
        body: JSON.stringify({ tmdbId, type: mediaType }),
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

  const formatDuration = (ms: number) => {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
    if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
    return `${s}s`;
  };

  /** "running 5m 12s" for a job in progress, "took 5m 12s" for a finished one; null when it never started. */
  const jobDurationLabel = (job: BackgroundJobDto): string | null => {
    if (!job.started_at) return null;
    const started = Date.parse(job.started_at);
    if (!Number.isFinite(started)) return null;
    if (job.finished_at) {
      const finished = Date.parse(job.finished_at);
      return Number.isFinite(finished) ? `${t.dashboard.jobTook} ${formatDuration(finished - started)}` : null;
    }
    if (job.status === 'RUNNING' || job.status === 'CANCELLING') {
      const elapsed = `${t.dashboard.jobRunningFor} ${formatDuration(nowMs - started)}`;
      const leftMs = job.status === 'RUNNING' ? jobTimeLeftMs(job, nowMs - started) : null;
      return leftMs === null
        ? elapsed
        : `${elapsed} · ${t.dashboard.jobTimeLeft.replace('{time}', formatDuration(leftMs))}`;
    }
    return null;
  };

  /**
   * Estimated time left of a running job. Optimization reports its own estimate from FFmpeg's speed, which
   * is counted down between polls; other jobs are extrapolated from progress over elapsed time.
   */
  const jobTimeLeftMs = (job: BackgroundJobDto, elapsedMs: number): number | null => {
    const r = job.result as { etaSeconds?: unknown; etaAt?: unknown };
    if (typeof r?.etaSeconds === 'number' && typeof r.etaAt === 'string') {
      const at = Date.parse(r.etaAt);
      if (!Number.isFinite(at)) return null;
      const left = r.etaSeconds * 1000 - Math.max(0, nowMs - at);
      return left > 0 ? left : null;
    }
    // An optimization sets 10% before encoding starts, so its progress says nothing until FFmpeg reports
    if (job.job_type === 'OPTIMIZE') return null;
    const p = job.progress;
    if (!(p >= 0.02 && p < 1) || elapsedMs < 3000) return null;
    return (elapsedMs * (1 - p)) / p;
  };

  // Same sections as the TV client: cartoons are counted only under Cartoons
  const mediaKindOf = (item: MediaItemDto): 'MOVIES' | 'SERIES' | 'CARTOONS' =>
    item.is_animation ? 'CARTOONS' : item.type === 'SERIES' ? 'SERIES' : 'MOVIES';
  const mediaKindCounts = mediaItems.reduce(
    (acc, item) => {
      acc[mediaKindOf(item)] += 1;
      return acc;
    },
    { ALL: mediaItems.length, MOVIES: 0, SERIES: 0, CARTOONS: 0 },
  );
  const mediaQuery = mediaSearch.trim().toLowerCase();
  const filteredMediaItems = mediaItems
    .filter((item) => mediaKind === 'ALL' || mediaKindOf(item) === mediaKind)
    .filter(
      (item) =>
        !mediaQuery ||
        [item.title, item.original_title, item.year ? String(item.year) : ''].some(
          (v) => v && v.toLowerCase().includes(mediaQuery),
        ),
    )
    .sort((a, b) => a.title.localeCompare(b.title));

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
    <div className="flex h-full bg-[#090D16] text-slate-100">
      {/* Left Sidebar Navigation */}
      <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-slate-800/80 bg-[#0D1320] p-4 md:flex md:flex-col md:justify-between">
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

          {/* Alerts: toasts in the top-right corner, over the page instead of pushing it down.
              Success disappears by itself; an error stays until closed. */}
          <div
            className="pointer-events-none fixed right-4 top-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
            aria-live="polite"
          >
            {statusMessage ? (
              <div
                role="status"
                className="pointer-events-auto flex items-start gap-3 rounded-lg border border-emerald-500/40 bg-emerald-950/95 px-4 py-3 text-sm text-emerald-100 shadow-xl shadow-black/40 backdrop-blur"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span className="flex-1 break-words">{statusMessage}</span>
                <button
                  type="button"
                  onClick={() => setStatusMessage(null)}
                  aria-label={t.modals.close}
                  className="shrink-0 rounded p-0.5 text-emerald-300 hover:bg-emerald-900 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : null}
            {errorBanner ? (
              <div
                role="alert"
                className="pointer-events-auto flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-950/95 px-4 py-3 text-sm text-red-100 shadow-xl shadow-black/40 backdrop-blur"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span className="flex-1 break-words">{errorBanner}</span>
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  aria-label={t.modals.close}
                  className="shrink-0 rounded p-0.5 text-red-300 hover:bg-red-900 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : null}
          </div>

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
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {[
                  [t.dashboard.kpiMovies, serverInfo?.counts.movies ?? 0],
                  [t.dashboard.kpiSeries, serverInfo?.counts.series ?? 0],
                  [t.dashboard.kpiCartoons, serverInfo?.counts.cartoons ?? 0],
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
                            <span className="min-w-0">
                              <span className="font-medium text-slate-200">
                                {job.job_type} · {job.status}
                              </span>
                              {jobDurationLabel(job) ? (
                                <span className="ml-2 font-mono text-xs tabular-nums text-slate-400">
                                  {jobDurationLabel(job)}
                                </span>
                              ) : null}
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
                      placeholder={t.media.filterPlaceholder}
                      className="rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <button
                    onClick={openCleanupDialog}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>{t.media.cleanupMissingBtn}</span>
                  </button>
                </div>
              </div>

              {/* Logical Items Grid */}
              <div>
                <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t.media.logicalItems}>
                  {(
                    [
                      ['ALL', t.media.kindAll],
                      ['MOVIES', t.media.kindMovies],
                      ['SERIES', t.media.kindSeries],
                      ['CARTOONS', t.media.kindCartoons],
                    ] as const
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setMediaKind(kind)}
                      aria-pressed={mediaKind === kind}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                        mediaKind === kind
                          ? 'bg-blue-600 text-white'
                          : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {label} ({mediaKindCounts[kind]})
                    </button>
                  ))}
                </div>
                <h2 className="font-display text-base font-semibold text-white mb-3">
                  {t.media.logicalItems} ({filteredMediaItems.length})
                </h2>
                {filteredMediaItems.length === 0 && mediaItems.length > 0 ? (
                  <p className="text-sm text-slate-400">{t.media.noItemsFound}</p>
                ) : null}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {filteredMediaItems.map((item) => {
                    const health = playbackHealth[item.id];
                    const fullyOptimized = health ? health.optimizedProblemFiles >= health.problemFiles : false;
                    const reasonText = health
                      ? health.reasons
                          .map((r) =>
                            r === 'TRANSCODE_VIDEO'
                              ? t.media.reasonTranscodeVideo
                              : r === 'TRANSCODE_AUDIO'
                                ? t.media.reasonTranscodeAudio
                                : r === 'VIDEO_10BIT'
                                  ? t.media.reasonVideo10bit
                                  : t.media.reasonHeavyBitrate,
                          )
                          .join('; ')
                      : '';
                    const healthHint = !health
                      ? ''
                      : fullyOptimized
                        ? t.media.playbackOptimized
                        : t.media.playbackWarning
                            .replace('{reasons}', reasonText)
                            .replace('{done}', String(health.optimizedProblemFiles))
                            .replace('{total}', String(health.problemFiles));
                    return (
                      <div
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openItemDialog(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openItemDialog(item);
                          }
                        }}
                        className="flex cursor-pointer gap-3.5 rounded-xl border border-slate-800 bg-[#111827] p-3.5 transition-colors hover:border-slate-600 hover:bg-slate-900 focus:border-blue-500 focus:outline-none"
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
                            <div className="flex items-start gap-1.5">
                              <p className="font-display min-w-0 flex-1 truncate text-sm font-semibold text-white">
                                {item.title}
                              </p>
                              {health ? (
                                <span title={healthHint} aria-label={healthHint} role="img" className="shrink-0">
                                  {fullyOptimized ? (
                                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                                  ) : (
                                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                                  )}
                                </span>
                              ) : null}
                            </div>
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
                              onClick={(e) => {
                                e.stopPropagation();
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
                    );
                  })}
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
                            {jobDurationLabel(j) ? ` · ${jobDurationLabel(j)}` : ''}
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
                autoComplete="off"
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
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">{t.settings.optimizedDir}</label>
                  <input
                    autoComplete="off"
                    value={settings.optimizedDir ?? ''}
                    onChange={(e) => setSettings({ ...settings, optimizedDir: e.target.value })}
                    placeholder={pathsInfo?.dataDir ? `${pathsInfo.dataDir}${pathsInfo.dataDir.includes('\\') ? '\\' : '/'}optimized` : ''}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white placeholder:text-slate-600"
                  />
                  <p className="mt-1 text-xs text-slate-500">{t.settings.optimizedDirHint}</p>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {t.settings.tmdbApiKey} ({settings.tmdbConfigured ? t.settings.configured : t.settings.notConfigured})
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    data-1p-ignore
                    data-lpignore="true"
                    value={tmdbKeyDraft}
                    onChange={(e) => setTmdbKeyDraft(e.target.value)}
                    placeholder={t.settings.tmdbPlaceholder}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                  {settings.tmdbConfigured && settings.tmdbKeyFormatValid === false ? (
                    <p className="mt-1 text-xs text-amber-400">{t.settings.tmdbKeyMalformed}</p>
                  ) : null}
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
                    autoComplete="new-password"
                    data-1p-ignore
                    data-lpignore="true"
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

      {/* Modal: Cleanup of titles deleted from disk */}
      {cleanupItems ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !cleanupBusy) setCleanupItems(null);
          }}
        >
          <div className="flex h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#111827]">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 p-5">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">{t.media.cleanupTitle}</h3>
                {cleanupItems.length > 0 ? (
                  <p className="mt-1 text-sm text-slate-400">{t.media.cleanupDesc}</p>
                ) : null}
              </div>
              <button
                onClick={() => setCleanupItems(null)}
                disabled={cleanupBusy}
                className="rounded bg-slate-800 px-3 py-1 text-xs text-white hover:bg-slate-700 disabled:opacity-40"
              >
                {t.modals.close}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-3">
              {cleanupItems.length === 0 ? (
                <p className="py-2 text-sm text-slate-400">{t.media.cleanupNone}</p>
              ) : (
                <div className="divide-y divide-slate-800/60">
                  {cleanupItems.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-100">{item.title}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {item.type}
                          {item.year ? ` · ${item.year}` : ''}
                          {' · '}
                          {item.missingFileCount} {t.media.cleanupDeletedFiles}
                        </p>
                      </div>
                      {item.optimizedCopyCount > 0 ? (
                        <span className="shrink-0 font-mono text-xs text-blue-300">
                          {item.optimizedCopyCount} {t.media.cleanupCopies} · {formatBytes(item.optimizedCopyBytes)}
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
            {cleanupItems.length > 0 ? (
              <div className="flex justify-end border-t border-slate-800 p-4">
                <button
                  onClick={handleCleanupConfirm}
                  disabled={cleanupBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>
                    {t.media.cleanupConfirm} ({cleanupItems.length})
                  </span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Modal: Catalog item files (Media & Metadata) */}
      {openItem ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeItemDialog();
          }}
        >
          <div className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#111827]">
            <div className="flex items-start gap-4 border-b border-slate-800 p-5">
              <MediaPoster
                src={openItem.posterUrl}
                title={openItem.title}
                year={openItem.year}
                type={openItem.type}
                className="h-24 w-16 shrink-0 rounded-lg"
              />
              <div className="min-w-0 flex-1">
                <h3 className="font-display truncate text-lg font-semibold text-white">{openItem.title}</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  {openItem.type}
                  {openItem.is_animation ? ` · ${t.media.animationTag}` : ''}
                  {openItem.year ? ` · ${openItem.year}` : ''}
                  {' · '}
                  {openItem.match_status}
                </p>
                <button
                  onClick={() => {
                    setEditingItem(openItem);
                    setRematchQuery(openItem.title);
                    setRematchResults([]);
                  }}
                  className="mt-2 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Wrench className="h-3 w-3" />
                  <span>{t.media.editRematch}</span>
                </button>
              </div>
              <button
                onClick={closeItemDialog}
                className="rounded bg-slate-800 px-3 py-1 text-xs text-white hover:bg-slate-700"
              >
                {t.modals.close}
              </button>
            </div>

            {(() => {
              const files = itemFiles ?? [];
              const optimizableIds = files.filter(isOptimizable).map((f) => f.id);
              const foldableKeys = groupItemFiles(openItem, files)
                .filter((g) => g.label)
                .map((g) => g.key);
              const allCollapsed = foldableKeys.length > 0 && foldableKeys.every((k) => collapsedGroups.has(k));
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3">
                  <h4 className="font-display text-sm font-semibold text-white">
                    {t.media.itemFilesTitle} ({files.length})
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">
                    {foldableKeys.length > 1 ? (
                      <button
                        onClick={() => setCollapsedGroups(allCollapsed ? new Set() : new Set(foldableKeys))}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                      >
                        {allCollapsed ? <ChevronsUpDown className="h-3.5 w-3.5" /> : <ChevronsDownUp className="h-3.5 w-3.5" />}
                        <span>{allCollapsed ? t.media.expandAll : t.media.collapseAll}</span>
                      </button>
                    ) : null}
                    <button
                      onClick={() => setCheckedFileIds(new Set(optimizableIds))}
                      disabled={optimizableIds.length === 0}
                      className="rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                    >
                      {t.media.selectAll}
                    </button>
                    <button
                      onClick={() => setCheckedFileIds(new Set())}
                      disabled={checkedFileIds.size === 0}
                      className="rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                    >
                      {t.media.clearSelection}
                    </button>
                    <button
                      onClick={handleOptimizeChecked}
                      disabled={checkedFileIds.size === 0}
                      className="rounded border border-blue-500/30 bg-blue-600/20 px-2.5 py-1 text-xs font-medium text-blue-300 hover:bg-blue-600/30 disabled:opacity-40"
                    >
                      {t.media.optimizeSelected}
                      {checkedFileIds.size > 0 ? ` (${checkedFileIds.size})` : ''}
                    </button>
                  </div>
                </div>
              );
            })()}

            <div className="flex-1 overflow-y-auto p-5">
              {itemFiles === null ? (
                <p className="text-sm text-slate-400">{t.media.loadingFiles}</p>
              ) : itemFiles.length === 0 ? (
                <p className="text-sm text-slate-400">{t.media.noFiles}</p>
              ) : (
                <div className="space-y-5">
                  {groupItemFiles(openItem, itemFiles).map((group) => {
                    const groupIds = group.files.filter(isOptimizable).map((f) => f.id);
                    const checkedInGroup = groupIds.filter((id) => checkedFileIds.has(id)).length;
                    const collapsed = !!group.label && collapsedGroups.has(group.key);
                    return (
                      <div key={group.key}>
                        {group.label ? (
                          <div className={`flex items-start gap-2.5 border-b border-slate-800 pb-2 ${collapsed ? '' : 'mb-2'}`}>
                            <button
                              type="button"
                              onClick={() => toggleGroupCollapsed(group.key)}
                              aria-expanded={!collapsed}
                              aria-label={collapsed ? t.media.expandGroup : t.media.collapseGroup}
                              className="-ml-1 rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                            >
                              <ChevronDown className={`h-4 w-4 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
                            </button>
                            <input
                              type="checkbox"
                              className="mt-0.5 h-4 w-4 accent-blue-500"
                              disabled={groupIds.length === 0}
                              checked={groupIds.length > 0 && checkedInGroup === groupIds.length}
                              ref={(el) => {
                                if (el) el.indeterminate = checkedInGroup > 0 && checkedInGroup < groupIds.length;
                              }}
                              onChange={(e) => toggleChecked(groupIds, e.target.checked)}
                              aria-label={group.label}
                            />
                            <span
                              className="min-w-0 flex-1 cursor-pointer select-none"
                              onClick={() => toggleGroupCollapsed(group.key)}
                            >
                              <span className="block text-sm font-semibold text-white">
                                {group.label}
                                <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                                  {group.files.length}
                                </span>
                              </span>
                              {group.folders.map((dir) => (
                                <span key={dir} className="block truncate font-mono text-[11px] text-slate-500">
                                  {dir}
                                </span>
                              ))}
                            </span>
                          </div>
                        ) : null}
                        <div className={`divide-y divide-slate-800/60 ${collapsed ? 'hidden' : ''}`}>
                          {group.files.map((f) => (
                            <div key={f.id} className="flex items-center gap-3 py-2 text-xs">
                              <input
                                type="checkbox"
                                className="h-4 w-4 shrink-0 accent-blue-500"
                                disabled={!isOptimizable(f)}
                                checked={checkedFileIds.has(f.id)}
                                onChange={(e) => toggleChecked([f.id], e.target.checked)}
                                aria-label={f.file_name}
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium text-slate-100">
                                  {f.episode_number !== null && f.episode_number !== undefined ? (
                                    <span className="mr-1.5 font-mono text-slate-400">
                                      E{String(f.episode_number).padStart(2, '0')}
                                    </span>
                                  ) : null}
                                  {f.file_name}
                                </p>
                                <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                                  <span className={f.file_kind === 'OPTIMIZED' ? 'text-blue-400' : ''}>{f.file_kind}</span>
                                  {' · '}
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
                                  {' · '}
                                  {formatBytes(f.file_size)}
                                  {' · '}
                                  {f.streams.length} emb · {f.sidecars.length} srt
                                  {f.has_optimized_copy ? (
                                    <span className="text-blue-400"> · {t.media.hasOptimizedCopy}</span>
                                  ) : null}
                                </p>
                              </div>
                              <button
                                onClick={() => setSelectedFile(f)}
                                className="shrink-0 rounded border border-slate-700 px-2 py-1 text-slate-200 hover:bg-slate-800"
                              >
                                {t.media.inspectFfprobe}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal: FFprobe Stream Inspector */}
      {selectedFile ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-4">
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
          <div className="h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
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
                      key={`${r.mediaType}-${r.tmdbId}`}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs"
                    >
                      <div>
                        <p className="font-medium text-white">
                          {r.title} {r.year ? `(${r.year})` : ''}
                        </p>
                        <p className="text-slate-500">
                          {r.mediaType === 'SERIES' ? t.modals.typeSeries : t.modals.typeMovie}
                          {r.isAnimation ? ` · ${t.media.animationTag}` : ''}
                        </p>
                        <p className="text-slate-400 line-clamp-1">{r.overview}</p>
                      </div>
                      <button
                        onClick={() => handleApplyRematch(r.tmdbId, r.mediaType)}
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
