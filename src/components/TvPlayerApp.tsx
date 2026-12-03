import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Film,
  Home,
  Play,
  Search,
  Settings,
  Smile,
  Tv,
  User,
} from 'lucide-react';
import {
  apiFetch,
  type CastMemberDto,
  type EpisodeDto,
  type MediaFileDto,
  type MediaItemDto,
  type SeasonDto,
} from '../types/api.ts';
import {
  detectInitialLocale,
  saveLocale,
  TV_TRANSLATIONS,
  type AppLocale,
} from '../i18n/translations.ts';
import { MediaPoster } from './MediaPoster.tsx';
import { VideoPlayerOverlay } from './VideoPlayerOverlay.tsx';

type TvSection = 'HOME' | 'MOVIES' | 'SERIES' | 'CARTOONS' | 'SEARCH' | 'SETTINGS';

const BROWSER_CAPABILITY = {
  supportedContainers: ['mp4', 'mov', 'webm', 'm4v'],
  supportedVideoCodecs: ['h264', 'avc', 'vp8', 'vp9'],
  maxVideoBitDepth: 8,
  maxWidth: 1920,
  maxHeight: 1080,
  supportedAudioCodecs: ['aac', 'mp3', 'opus', 'vorbis'],
  maxAudioChannels: 2,
  supportedTextSubtitles: ['srt', 'subrip', 'vtt', 'webvtt', 'tx3g'],
  supportsBitmapSubtitles: false,
  supportsHls: true,
};

const ANDROID_TV_CAPABILITY = {
  supportedContainers: ['mp4', 'mkv', 'matroska', 'mov', 'webm', 'ts'],
  supportedVideoCodecs: ['h264', 'avc', 'hevc', 'h265', 'vp9'],
  maxVideoBitDepth: 10,
  maxWidth: 3840,
  maxHeight: 2160,
  supportedAudioCodecs: ['aac', 'mp3', 'ac3', 'eac3', 'flac', 'opus'],
  maxAudioChannels: 6,
  supportedTextSubtitles: ['srt', 'subrip', 'ass', 'ssa', 'tx3g', 'webvtt'],
  supportsBitmapSubtitles: true,
  supportsHls: true,
};

interface TvPlayerAppProps {
  locale?: AppLocale;
  onChangeLocale?: (next: AppLocale) => void;
  onOpenAdmin: () => void;
}

export const TvPlayerApp: React.FC<TvPlayerAppProps> = ({
  locale: externalLocale,
  onChangeLocale,
  onOpenAdmin,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [internalLocale, setInternalLocale] = useState<AppLocale>(() => detectInitialLocale());
  const locale = externalLocale ?? internalLocale;
  const strings = TV_TRANSLATIONS[locale];

  const [section, setSection] = useState<TvSection>('HOME');
  const [clientId, setClientId] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState<string>(() => localStorage.getItem('lms_tv_name') || 'Living Room TV');
  const [profileMode, setProfileMode] = useState<'BROWSER' | 'ANDROID_TV'>('BROWSER');

  const [movies, setMovies] = useState<MediaItemDto[]>([]);
  const [series, setSeries] = useState<MediaItemDto[]>([]);
  const [cartoons, setCartoons] = useState<MediaItemDto[]>([]);
  const [continueWatching, setContinueWatching] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MediaItemDto[]>([]);

  // Detail state
  const [detailItem, setDetailItem] = useState<MediaItemDto | null>(null);
  const [detailFiles, setDetailFiles] = useState<MediaFileDto[]>([]);
  const [detailCast, setDetailCast] = useState<CastMemberDto[]>([]);
  const [selectedMovieFileId, setSelectedMovieFileId] = useState<string | null>(null);
  const [seasons, setSeasons] = useState<SeasonDto[]>([]);
  const [activeSeasonId, setActiveSeasonId] = useState<string | null>(null);
  const [episodes, setEpisodes] = useState<EpisodeDto[]>([]);
  const [nextEpisode, setNextEpisode] = useState<EpisodeDto | null>(null);

  // Settings track preferences
  const [prefAudioLang, setPrefAudioLang] = useState<string>('');
  const [prefSubLang, setPrefSubLang] = useState<string>('en');
  const [prefSdh, setPrefSdh] = useState<boolean>(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Active video player
  const [activePlayback, setActivePlayback] = useState<{
    file: MediaFileDto;
    mediaItemId: string;
    episodeId: string | null;
    title: string;
    seriesTitle?: string;
    subtitleLabel?: string;
    startPositionMs: number;
  } | null>(null);

  const activeCapability = useMemo(
    () => (profileMode === 'ANDROID_TV' ? ANDROID_TV_CAPABILITY : BROWSER_CAPABILITY),
    [profileMode],
  );

  // Register stable client device on first mount
  useEffect(() => {
    let instId = localStorage.getItem('lms_tv_installation_id');
    if (!instId) {
      instId = `tv-${crypto.randomUUID()}`;
      localStorage.setItem('lms_tv_installation_id', instId);
    }

    apiFetch<{ client: { id: string; friendly_name: string } }>('/api/v1/clients/register', {
      method: 'POST',
      body: JSON.stringify({
        installationId: instId,
        friendlyName: deviceName,
        clientType: profileMode === 'ANDROID_TV' ? 'ANDROID_TV' : 'WEB_TV',
        appVersion: '1.0.0',
        capabilityProfile: activeCapability,
      }),
    })
      .then((res) => {
        setClientId(res.client.id);
        setDeviceName(res.client.friendly_name);
      })
      .catch(() => {});
  }, []);

  const loadCatalog = async (cId: string | null, lang: AppLocale = locale) => {
    const [mRes, sRes, cRes, prefRes] = await Promise.all([
      apiFetch<{ items: MediaItemDto[] }>(`/api/v1/catalog/movies?lang=${lang}`),
      apiFetch<{ items: MediaItemDto[] }>(`/api/v1/catalog/series?lang=${lang}`),
      apiFetch<{ items: MediaItemDto[] }>(`/api/v1/catalog/cartoons?lang=${lang}`),
      apiFetch<{ preferences: any[] }>('/api/v1/track-preferences'),
    ]);
    setMovies(mRes.items);
    setSeries(sRes.items);
    setCartoons(cRes.items);

    const gAudio = prefRes.preferences.find((p) => p.scopeType === 'GLOBAL' && p.streamType === 'AUDIO');
    const gSub = prefRes.preferences.find((p) => p.scopeType === 'GLOBAL' && p.streamType === 'SUBTITLE');
    if (gAudio) setPrefAudioLang(gAudio.preferredLanguages?.[0] || '');
    if (gSub) {
      setPrefSubLang(gSub.preferredLanguages?.[0] || '');
      setPrefSdh(Boolean(gSub.preferSdh));
    }

    if (cId) {
      const cwRes = await apiFetch<{ items: any[] }>(
        `/api/v1/clients/${cId}/continue-watching?lang=${lang}`,
      );
      setContinueWatching(cwRes.items);
    }
  };

  useEffect(() => {
    loadCatalog(clientId, locale);
    if (detailItem) {
      void openItemDetail(detailItem, locale);
    }
  }, [clientId, locale]);

  // Spatial D-pad / keyboard navigation for TV remote ergonomics
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activePlayback) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape' || e.key === 'Backspace') {
        if (detailItem) {
          e.preventDefault();
          setDetailItem(null);
        }
        return;
      }

      if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
      const root = containerRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>('button.tv-focusable:not(:disabled)'),
      );
      if (focusables.length === 0) return;

      const currentIdx = focusables.indexOf(document.activeElement as HTMLElement);
      if (currentIdx === -1) {
        e.preventDefault();
        focusables[0].focus();
        return;
      }

      e.preventDefault();
      const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = (currentIdx + delta + focusables.length) % focusables.length;
      focusables[nextIdx].focus();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailItem, activePlayback]);

  const handleLocaleChange = (next: AppLocale) => {
    setInternalLocale(next);
    saveLocale(next);
    onChangeLocale?.(next);
  };

  const openItemDetail = async (item: MediaItemDto, lang: AppLocale = locale) => {
    setDetailItem(item);
    setDetailCast([]);
    const res = await apiFetch<{
      item: MediaItemDto;
      files: MediaFileDto[];
      seasons: SeasonDto[];
      cast?: CastMemberDto[];
    }>(`/api/v1/media-items/${item.id}?lang=${lang}`);

    setDetailItem(res.item);
    setDetailFiles(res.files);
    setDetailCast(res.cast || []);
    setSelectedMovieFileId(res.files.find((f) => f.availability === 'AVAILABLE')?.id || res.files[0]?.id || null);
    setSeasons(res.seasons);

    if (item.type === 'SERIES' && res.seasons.length > 0) {
      const nextRes = await apiFetch<{ nextEpisode: EpisodeDto | null }>(
        `/api/v1/series/${item.id}/next-episode${clientId ? `?clientId=${clientId}` : ''}`,
      );
      const targetSeason =
        (nextRes.nextEpisode?.season_number
          ? res.seasons.find((s) => s.season_number === nextRes.nextEpisode?.season_number)
          : null) || res.seasons[0];
      setActiveSeasonId(targetSeason.id);
      const epRes = await apiFetch<{ episodes: EpisodeDto[] }>(
        `/api/v1/seasons/${targetSeason.id}/episodes${clientId ? `?clientId=${clientId}` : ''}`,
      );
      setEpisodes(epRes.episodes);
      setNextEpisode(nextRes.nextEpisode);
    } else {
      setEpisodes([]);
      setNextEpisode(null);
    }
  };

  const selectSeason = async (seasonId: string) => {
    setActiveSeasonId(seasonId);
    const epRes = await apiFetch<{ episodes: EpisodeDto[] }>(
      `/api/v1/seasons/${seasonId}/episodes${clientId ? `?clientId=${clientId}` : ''}`,
    );
    setEpisodes(epRes.episodes);
  };

  const toggleEpisodeWatched = async (ep: EpisodeDto) => {
    if (!clientId || !detailItem) return;
    const nextWatched = !(ep.progress?.is_completed === 1);
    await apiFetch('/api/v1/progress/mark-watched', {
      method: 'POST',
      body: JSON.stringify({
        clientId,
        mediaItemId: detailItem.id,
        episodeId: ep.id,
        watched: nextWatched,
      }),
    });
    const seasonToReload = activeSeasonId || ep.season_id;
    const [epRes, nextRes, cwRes] = await Promise.all([
      apiFetch<{ episodes: EpisodeDto[] }>(
        `/api/v1/seasons/${seasonToReload}/episodes?clientId=${clientId}`,
      ),
      apiFetch<{ nextEpisode: EpisodeDto | null }>(
        `/api/v1/series/${detailItem.id}/next-episode?clientId=${clientId}`,
      ),
      apiFetch<{ items: any[] }>(`/api/v1/clients/${clientId}/continue-watching`),
    ]);
    setEpisodes(epRes.episodes);
    setNextEpisode(nextRes.nextEpisode);
    setContinueWatching(cwRes.items);
  };

  const handleSearch = async (q: string) => {
    setSearchQuery(q);
    if (!q.trim()) {
      setSearchResults([]);
      return;
    }
    const res = await apiFetch<{ items: MediaItemDto[] }>(
      `/api/v1/search?q=${encodeURIComponent(q)}&lang=${locale}`,
    );
    setSearchResults(res.items);
  };

  const handleSaveClientSettings = async () => {
    if (clientId) {
      localStorage.setItem('lms_tv_name', deviceName);
      await apiFetch(`/api/v1/clients/${clientId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          friendlyName: deviceName,
          capabilityProfile: activeCapability,
        }),
      });
    }
    await apiFetch('/api/v1/track-preferences', {
      method: 'PUT',
      body: JSON.stringify({
        scopeType: 'GLOBAL',
        scopeId: '',
        streamType: 'AUDIO',
        preferredLanguages: prefAudioLang ? [prefAudioLang] : [],
      }),
    });
    await apiFetch('/api/v1/track-preferences', {
      method: 'PUT',
      body: JSON.stringify({
        scopeType: 'GLOBAL',
        scopeId: '',
        streamType: 'SUBTITLE',
        preferredLanguages: prefSubLang ? [prefSubLang] : [],
        preferSdh: prefSdh,
      }),
    });
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 3000);
  };

  const allCatalog = useMemo(() => [...movies, ...series], [movies, series]);

  const renderPosterGrid = (items: MediaItemDto[]) => (
    <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {items.map((item) => (
        <button
          key={item.id}
          onClick={() => openItemDetail(item)}
          className="tv-focusable group flex flex-col text-left rounded-xl border border-slate-800/80 bg-[#111827] overflow-hidden transition-transform hover:scale-[1.02]"
        >
          <MediaPoster
            src={item.posterUrl}
            title={item.title}
            year={item.year}
            type={item.type}
            className="aspect-[3/4] w-full"
          />
          <div className="p-3">
            <p className="font-display truncate text-sm font-semibold text-white group-hover:text-blue-400">
              {item.title}
            </p>
            <p className="mt-0.5 text-xs text-slate-400 truncate">
              {[
                item.year,
                item.type === 'SERIES' ? strings.nav.series : strings.nav.movies,
                item.optimizedFileCount > 0 ? strings.browse.optimizedBadge : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </button>
      ))}
    </div>
  );

  return (
    <div ref={containerRef} className="min-h-[calc(100vh-65px)] bg-[#090D16] text-slate-100">
      {/* TV Section Bar */}
      <div className="border-b border-slate-800/80 bg-[#0D1320] px-6 py-3">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['HOME', strings.nav.home, Home],
                ['MOVIES', strings.nav.movies, Film],
                ['SERIES', strings.nav.series, Tv],
                ['CARTOONS', strings.nav.cartoons, Smile],
                ['SEARCH', strings.nav.search, Search],
                ['SETTINGS', strings.nav.settings, Settings],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                onClick={() => {
                  setDetailItem(null);
                  setSection(key);
                }}
                className={`tv-focusable inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  section === key && !detailItem
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {(['en', 'ru', 'uk'] as const).map((langCode) => (
              <button
                key={langCode}
                onClick={() => handleLocaleChange(langCode)}
                className={`tv-focusable rounded-md px-2.5 py-1 text-xs font-mono uppercase ${
                  locale === langCode
                    ? 'bg-slate-200 text-slate-950 font-semibold'
                    : 'bg-slate-900 text-slate-400 hover:text-white'
                }`}
              >
                {langCode}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        className={`mx-auto max-w-7xl px-6 ${
          detailItem && detailItem.type === 'SERIES' && seasons.length > 0
            ? 'flex h-[calc(100vh-125px)] flex-col gap-4 overflow-hidden py-4'
            : 'py-8'
        }`}
      >
        {/* ==================== DETAIL VIEW ==================== */}
        {detailItem ? (
          <div
            className={
              detailItem.type === 'SERIES' && seasons.length > 0
                ? 'flex min-h-0 flex-1 flex-col gap-4'
                : 'space-y-6'
            }
          >
            {/* Pinned Top Section: Back + Hero Info */}
            <div className="shrink-0 space-y-3">
              <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#111827] p-5 md:p-6">
                <div className="flex flex-col gap-5 md:flex-row">
                  <MediaPoster
                    src={detailItem.posterUrl}
                    title={detailItem.title}
                    year={detailItem.year}
                    type={detailItem.type}
                    className={
                      detailItem.type === 'SERIES' && seasons.length > 0
                        ? 'h-48 w-32 shrink-0 rounded-xl'
                        : 'h-64 w-44 shrink-0 rounded-xl'
                    }
                  />

                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <h1 className="font-display text-2xl font-bold text-white md:text-3xl">
                          {detailItem.title}
                        </h1>
                        <p className="mt-1 text-sm text-slate-400">
                          {[detailItem.year, ...detailItem.genres].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <button
                        onClick={() => setDetailItem(null)}
                        className="tv-focusable inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        <span>{strings.details.back}</span>
                      </button>
                    </div>
                    <p
                      className={`max-w-3xl text-sm leading-relaxed text-slate-300 ${
                        detailItem.type === 'SERIES' && seasons.length > 0 ? 'line-clamp-3' : ''
                      }`}
                    >
                      {detailItem.overview || detailItem.original_title || ''}
                    </p>

                    {/* Movie Play & Version Selector */}
                    {detailItem.type === 'MOVIE' ? (
                      <div className="space-y-4 pt-1">
                        {detailFiles.length > 1 ? (
                          <div>
                            <p className="mb-1.5 text-xs text-slate-400">{strings.details.versionSelect}</p>
                            <div className="flex flex-wrap gap-2">
                              {detailFiles.map((f) => (
                                <button
                                  key={f.id}
                                  onClick={() => setSelectedMovieFileId(f.id)}
                                  className={`tv-focusable rounded-lg border px-3 py-1.5 text-xs font-medium ${
                                    selectedMovieFileId === f.id
                                      ? 'border-blue-500 bg-blue-600/20 text-white'
                                      : 'border-slate-700 bg-slate-900 text-slate-300'
                                  }`}
                                >
                                  {f.file_kind === 'OPTIMIZED'
                                    ? strings.details.optimizedFile
                                    : strings.details.originalFile}{' '}
                                  · {f.container?.split(',')[0]}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        {(() => {
                          const file = detailFiles.find((f) => f.id === selectedMovieFileId) || detailFiles[0];
                          if (!file || file.availability !== 'AVAILABLE') {
                            return (
                              <p className="text-sm text-amber-400">{strings.details.missingFile}</p>
                            );
                          }
                          return (
                            <button
                              onClick={() =>
                                setActivePlayback({
                                  file,
                                  mediaItemId: detailItem.id,
                                  episodeId: null,
                                  title: detailItem.title,
                                  startPositionMs: 0,
                                })
                              }
                              className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                            >
                              <Play className="h-4 w-4" />
                              <span>{strings.details.play}</span>
                            </button>
                          );
                        })()}
                      </div>
                    ) : null}

                    {/* Series Next Episode CTA */}
                    {detailItem.type === 'SERIES' && nextEpisode && nextEpisode.files?.[0] ? (
                      <div className="pt-1">
                        <button
                          onClick={() =>
                            setActivePlayback({
                              file: nextEpisode.files[0],
                              mediaItemId: detailItem.id,
                              episodeId: nextEpisode.id,
                              title: `${detailItem.title} · S${String(nextEpisode.season_number || 1).padStart(2, '0')}E${String(nextEpisode.episode_number).padStart(2, '0')}`,
                              seriesTitle: detailItem.title,
                              subtitleLabel: nextEpisode.title,
                              startPositionMs: nextEpisode.progress?.position_ms || 0,
                            })
                          }
                          className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                        >
                          <Play className="h-4 w-4" />
                          <span>
                            {strings.details.nextEpisode} · E{String(nextEpisode.episode_number).padStart(2, '0')}
                          </span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {/* Middle Scrollable Section: Seasons & Episodes List */}
            {detailItem.type === 'SERIES' && seasons.length > 0 ? (
              <div className="flex min-h-0 flex-1 flex-col gap-3">
                <div className="flex shrink-0 flex-wrap gap-2">
                  {seasons.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => selectSeason(s.id)}
                      className={`tv-focusable rounded-lg border px-4 py-1.5 text-sm font-medium ${
                        activeSeasonId === s.id
                          ? 'border-blue-500 bg-blue-600 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>

                <div className="episodes-scrollbar min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-2">
                  {episodes.map((ep) => {
                    const playableFile = ep.files.find((f) => f.availability === 'AVAILABLE') || ep.files[0];
                    const pct =
                      ep.progress && ep.progress.duration_ms > 0
                        ? Math.min(100, Math.round((ep.progress.position_ms / ep.progress.duration_ms) * 100))
                        : 0;
                    return (
                      <div
                        key={ep.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#111827] px-4 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-display text-sm font-semibold text-white">
                            E{String(ep.episode_number).padStart(2, '0')} · {ep.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {playableFile ? playableFile.file_name : strings.details.missingFile}
                            {ep.progress?.is_completed ? ` · ${strings.details.watched}` : ''}
                          </p>
                          {pct > 0 ? (
                            <div className="mt-2 h-1 w-48 overflow-hidden rounded-full bg-slate-800">
                              <div className="h-full bg-blue-500" style={{ width: `${pct}%` }} />
                            </div>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {playableFile && playableFile.availability === 'AVAILABLE' ? (
                            <button
                              onClick={() =>
                                setActivePlayback({
                                  file: playableFile,
                                  mediaItemId: detailItem.id,
                                  episodeId: ep.id,
                                  title: `${detailItem.title} · E${String(ep.episode_number).padStart(2, '0')}`,
                                  seriesTitle: detailItem.title,
                                  subtitleLabel: ep.title,
                                  startPositionMs: ep.progress && !ep.progress.is_completed ? ep.progress.position_ms : 0,
                                })
                              }
                              className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                            >
                              <Play className="h-3.5 w-3.5" />
                              <span>
                                {ep.progress && ep.progress.position_ms > 0 && !ep.progress.is_completed
                                  ? strings.details.resume
                                  : strings.details.play}
                              </span>
                            </button>
                          ) : null}

                          {clientId ? (
                            <button
                              onClick={() => {
                                void toggleEpisodeWatched(ep);
                              }}
                              className={`tv-focusable inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium ${
                                ep.progress?.is_completed
                                  ? 'border-emerald-500/50 bg-emerald-600/20 text-emerald-300'
                                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>
                                {ep.progress?.is_completed
                                  ? strings.details.watched
                                  : strings.details.markWatched}
                              </span>
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Pinned Bottom Section: Compact Cast Strip (localized name + photo only) */}
            {detailCast.length > 0 ? (
              <div className="shrink-0 space-y-2">
                <h2 className="font-display text-base font-semibold text-white">
                  {strings.details.cast}
                </h2>
                <div className="flex gap-3 overflow-x-auto pb-1">
                  {detailCast.map((actor) => (
                    <div
                      key={actor.id}
                      className="w-20 shrink-0 overflow-hidden rounded-xl border border-slate-800 bg-[#111827]"
                    >
                      <div className="flex h-24 w-20 items-center justify-center bg-slate-900">
                        {actor.profileUrl ? (
                          <img
                            src={actor.profileUrl}
                            alt={actor.name}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <User className="h-7 w-7 text-slate-600" />
                        )}
                      </div>
                      <p className="line-clamp-2 px-1.5 py-1.5 text-center text-[11px] font-medium leading-tight text-slate-200">
                        {actor.name}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ==================== SECTION: HOME ==================== */}
        {!detailItem && section === 'HOME' ? (
          <div className="space-y-8">
            {allCatalog.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#111827] p-8 text-center">
                <h2 className="font-display text-xl font-semibold text-white">{strings.home.emptyTitle}</h2>
                <p className="mt-2 text-sm text-slate-400">{strings.home.emptySubtitle}</p>
                <button
                  onClick={onOpenAdmin}
                  className="tv-focusable mt-5 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-500"
                >
                  {strings.home.goToAdmin}
                </button>
              </div>
            ) : (
              <>
                {continueWatching.length > 0 ? (
                  <section className="space-y-4">
                    <h2 className="font-display text-xl font-semibold text-white">
                      {strings.home.continueWatching}
                    </h2>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {continueWatching.map((cw) => (
                        <button
                          key={cw.id}
                          onClick={() => {
                            if (cw.file) {
                              const epTag = cw.episode_number
                                ? `S${String(cw.season_number || 1).padStart(2, '0')}E${String(cw.episode_number).padStart(2, '0')}`
                                : '';
                              setActivePlayback({
                                file: cw.file,
                                mediaItemId: cw.media_item_id,
                                episodeId: cw.episode_id || null,
                                title: epTag ? `${cw.title} · ${epTag}` : cw.title,
                                seriesTitle: cw.episode_id ? cw.title : undefined,
                                subtitleLabel: cw.episode_title || undefined,
                                startPositionMs: cw.position_ms || 0,
                              });
                              return;
                            }
                            const found = allCatalog.find((i) => i.id === cw.media_item_id);
                            if (found) openItemDetail(found);
                          }}
                          className="tv-focusable flex items-center gap-4 rounded-xl border border-slate-800 bg-[#111827] p-3 text-left hover:bg-slate-800/70"
                        >
                          <MediaPoster
                            src={cw.posterUrl}
                            title={cw.title}
                            year={cw.year}
                            type={cw.type}
                            className="h-20 w-14 shrink-0 rounded-lg"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-display truncate text-sm font-semibold text-white">{cw.title}</p>
                            {cw.episode_number ? (
                              <p className="text-xs text-blue-300 truncate">
                                {cw.is_up_next ? strings.details.continueEpisode : strings.details.resume} · S{String(cw.season_number || 1).padStart(2, '0')}E
                                {String(cw.episode_number).padStart(2, '0')} {cw.episode_title ? `· ${cw.episode_title}` : ''}
                              </p>
                            ) : (
                              <p className="text-xs text-blue-300 truncate">{strings.details.resume}</p>
                            )}
                            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                              <div
                                className="h-full bg-blue-500"
                                style={{
                                  width: `${Math.min(100, Math.round((cw.position_ms / Math.max(1, cw.duration_ms)) * 100))}%`,
                                }}
                              />
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}

                <section className="space-y-4">
                  <h2 className="font-display text-xl font-semibold text-white">
                    {strings.home.recentlyAdded}
                  </h2>
                  {renderPosterGrid(allCatalog)}
                </section>
              </>
            )}
          </div>
        ) : null}

        {/* ==================== SECTION: MOVIES / SERIES / CARTOONS ==================== */}
        {!detailItem && section === 'MOVIES' ? (
          <div className="space-y-4">
            <h1 className="font-display text-2xl font-semibold text-white">{strings.browse.moviesTitle}</h1>
            {movies.length === 0 ? (
              <p className="text-sm text-slate-400">{strings.browse.noResults}</p>
            ) : (
              renderPosterGrid(movies)
            )}
          </div>
        ) : null}

        {!detailItem && section === 'SERIES' ? (
          <div className="space-y-4">
            <h1 className="font-display text-2xl font-semibold text-white">{strings.browse.seriesTitle}</h1>
            {series.length === 0 ? (
              <p className="text-sm text-slate-400">{strings.browse.noResults}</p>
            ) : (
              renderPosterGrid(series)
            )}
          </div>
        ) : null}

        {!detailItem && section === 'CARTOONS' ? (
          <div className="space-y-4">
            <h1 className="font-display text-2xl font-semibold text-white">{strings.browse.cartoonsTitle}</h1>
            {cartoons.length === 0 ? (
              <p className="text-sm text-slate-400">{strings.browse.noResults}</p>
            ) : (
              renderPosterGrid(cartoons)
            )}
          </div>
        ) : null}

        {/* ==================== SECTION: SEARCH ==================== */}
        {!detailItem && section === 'SEARCH' ? (
          <div className="space-y-6">
            <div className="relative max-w-xl">
              <Search className="absolute left-3.5 top-3 h-5 w-5 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => handleSearch(e.target.value)}
                placeholder={strings.browse.searchPlaceholder}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-11 pr-4 py-3 text-base text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
            {searchQuery.trim() && searchResults.length === 0 ? (
              <p className="text-sm text-slate-400">{strings.browse.noResults}</p>
            ) : (
              renderPosterGrid(searchResults)
            )}
          </div>
        ) : null}

        {/* ==================== SECTION: SETTINGS ==================== */}
        {!detailItem && section === 'SETTINGS' ? (
          <div className="max-w-2xl space-y-6">
            <h1 className="font-display text-2xl font-semibold text-white">{strings.settings.title}</h1>

            <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-6">
              {/* UI Language Selection (APP-005..APP-008) */}
              <div>
                <label className="block text-sm font-medium text-white mb-2">
                  {strings.settings.uiLanguage}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['en', 'English'],
                      ['ru', 'Русский'],
                      ['uk', 'Українська'],
                    ] as const
                  ).map(([code, label]) => (
                    <button
                      key={code}
                      onClick={() => handleLocaleChange(code)}
                      className={`tv-focusable rounded-lg border px-4 py-2.5 text-sm font-medium ${
                        locale === code
                          ? 'border-blue-500 bg-blue-600 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-slate-400">{strings.settings.uiLanguageNote}</p>
              </div>

              {/* Client Device Name & Capability Profile */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {strings.settings.deviceName}
                  </label>
                  <input
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {strings.settings.capabilityProfile}
                  </label>
                  <select
                    value={profileMode}
                    onChange={(e) => setProfileMode(e.target.value as 'BROWSER' | 'ANDROID_TV')}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="BROWSER">{strings.settings.profileBrowser}</option>
                    <option value="ANDROID_TV">{strings.settings.profileAndroidTv}</option>
                  </select>
                </div>
              </div>

              {/* Independent Semantic Audio & Subtitle Preferences */}
              <div className="border-t border-slate-800 pt-5 space-y-4">
                <h2 className="font-display text-base font-semibold text-white">
                  {strings.settings.trackPrefsTitle}
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      {strings.settings.preferredAudioLang}
                    </label>
                    <select
                      value={prefAudioLang}
                      onChange={(e) => setPrefAudioLang(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                    >
                      <option value="">{strings.settings.langAny}</option>
                      <option value="en">{strings.settings.langEn}</option>
                      <option value="ru">{strings.settings.langRu}</option>
                      <option value="uk">{strings.settings.langUk}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      {strings.settings.preferredSubLang}
                    </label>
                    <select
                      value={prefSubLang}
                      onChange={(e) => setPrefSubLang(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                    >
                      <option value="">{strings.settings.langNone}</option>
                      <option value="en">{strings.settings.langEn}</option>
                      <option value="ru">{strings.settings.langRu}</option>
                      <option value="uk">{strings.settings.langUk}</option>
                    </select>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={prefSdh}
                    onChange={(e) => setPrefSdh(e.target.checked)}
                  />
                  <span>{strings.settings.preferSdh}</span>
                </label>
              </div>

              <div className="flex items-center justify-between pt-2">
                {settingsSaved ? (
                  <span className="text-sm text-emerald-400">{strings.settings.savedConfirmation}</span>
                ) : (
                  <span />
                )}
                <button
                  onClick={handleSaveClientSettings}
                  className="tv-focusable rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-500"
                >
                  {strings.settings.savePreferences}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Video Player Overlay */}
      {activePlayback && clientId ? (
        <VideoPlayerOverlay
          key={`${activePlayback.mediaItemId}:${activePlayback.episodeId || ''}:${activePlayback.file.id}`}
          clientId={clientId}
          mediaItemId={activePlayback.mediaItemId}
          episodeId={activePlayback.episodeId}
          title={activePlayback.title}
          subtitleLabel={activePlayback.subtitleLabel}
          file={activePlayback.file}
          initialPositionMs={activePlayback.startPositionMs}
          capabilityProfile={activeCapability}
          strings={strings}
          hasNextEpisode={Boolean(activePlayback.episodeId)}
          onNextEpisode={
            activePlayback.episodeId
              ? async () => {
                  const res = await apiFetch<{ nextEpisode: EpisodeDto | null }>(
                    `/api/v1/series/${activePlayback.mediaItemId}/next-episode?clientId=${clientId}`,
                  ).catch(() => ({ nextEpisode: null }));
                  const nextEp = res.nextEpisode;
                  const nextFile = nextEp?.files?.find((f) => f.availability === 'AVAILABLE') || nextEp?.files?.[0];
                  if (nextEp && nextFile) {
                    const baseTitle = activePlayback.seriesTitle || activePlayback.title.split(' · ')[0];
                    setActivePlayback({
                      file: nextFile,
                      mediaItemId: activePlayback.mediaItemId,
                      episodeId: nextEp.id,
                      title: `${baseTitle} · S${String(nextEp.season_number || 1).padStart(2, '0')}E${String(nextEp.episode_number).padStart(2, '0')}`,
                      seriesTitle: baseTitle,
                      subtitleLabel: nextEp.title,
                      startPositionMs: nextEp.progress && !nextEp.progress.is_completed ? nextEp.progress.position_ms : 0,
                    });
                  } else {
                    setActivePlayback(null);
                    loadCatalog(clientId);
                    if (detailItem) openItemDetail(detailItem);
                  }
                }
              : undefined
          }
          onClose={() => {
            setActivePlayback(null);
            loadCatalog(clientId);
            if (detailItem) openItemDetail(detailItem);
          }}
        />
      ) : null}
    </div>
  );
};
