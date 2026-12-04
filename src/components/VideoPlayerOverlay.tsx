import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  AudioLines,
  Captions,
  Loader2,
  Pause,
  Play,
  SkipForward,
  SlidersHorizontal,
  AlertTriangle,
} from 'lucide-react';
import {
  apiFetch,
  type MediaFileDto,
  type PlaybackMode,
  type PlaybackSessionDto,
} from '../types/api.ts';
import type { TvStrings } from '../i18n/translations.ts';

/** Case-insensitive exact-match pattern for a track title, so tracks in the same language can be told apart. */
function exactTitlePattern(title: string | null | undefined): string | null {
  const clean = (title || '').trim();
  if (!clean) return null;
  return `^\\s*${clean.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&')}\\s*$`;
}

interface VideoPlayerOverlayProps {
  clientId: string;
  mediaItemId: string;
  episodeId: string | null;
  title: string;
  subtitleLabel?: string;
  file: MediaFileDto;
  initialPositionMs: number;
  capabilityProfile: Record<string, unknown>;
  strings: TvStrings;
  hasNextEpisode?: boolean;
  onNextEpisode?: () => void;
  onClose: () => void;
}

export const VideoPlayerOverlay: React.FC<VideoPlayerOverlayProps> = ({
  clientId,
  mediaItemId,
  episodeId,
  title,
  subtitleLabel,
  file,
  initialPositionMs,
  capabilityProfile,
  strings,
  hasNextEpisode = false,
  onNextEpisode,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const lastProgressSentRef = useRef<number>(0);

  const [session, setSession] = useState<PlaybackSessionDto | null>(null);
  const [requestedMode, setRequestedMode] = useState<PlaybackMode>('AUTO');
  const [switching, setSwitching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(initialPositionMs / 1000);
  const [duration, setDuration] = useState(file.duration_seconds || 0);
  const [openMenu, setOpenMenu] = useState<'NONE' | 'MODE' | 'AUDIO' | 'SUBS'>('NONE');
  const [saveScope, setSaveScope] = useState<'ONCE' | 'SERIES' | 'GLOBAL'>('SERIES');
  const [activeAudioIdx, setActiveAudioIdx] = useState<number | null>(null);
  const [activeSubRef, setActiveSubRef] = useState<string | null>(null);

  const audioStreams = useMemo(
    () => file.streams.filter((s) => s.stream_type === 'AUDIO'),
    [file.streams],
  );

  const subtitleOptions = useMemo(() => {
    const opts: Array<{
      ref: string;
      label: string;
      isBitmap: boolean;
      isExternal: boolean;
      language: string | null;
      isSdh: boolean;
      title: string | null;
      ordinal: number | null;
    }> = [];

    for (const sc of file.sidecars) {
      if (sc.availability !== 'AVAILABLE') continue;
      opts.push({
        ref: `sidecar:${sc.id}`,
        label: `${(sc.language || 'und').toUpperCase()} · ${strings.player.externalSrt}${sc.is_sdh ? ' · SDH' : ''}`,
        isBitmap: false,
        isExternal: true,
        language: sc.language,
        isSdh: sc.is_sdh === 1,
        // Sidecar file names differ per episode, so they are not used for matching
        title: null,
        ordinal: null,
      });
    }

    // Position among all embedded subtitle streams (same order the server uses), counted before filtering
    let subtitleOrdinal = -1;
    for (const s of file.streams) {
      if (s.stream_type !== 'SUBTITLE') continue;
      subtitleOrdinal += 1;
      const t = (s.title || '').trim().toLowerCase();
      if (
        t === 'no subtitles' ||
        t === 'no subtitle' ||
        t === 'none' ||
        t === 'без субтитров' ||
        t === 'без субтитрів'
      ) {
        continue;
      }
      const lang = (s.language || 'und').toUpperCase();
      const extra = [s.title, s.is_sdh ? 'SDH' : '', s.is_forced ? 'Forced' : '']
        .filter(Boolean)
        .join(' · ');
      opts.push({
        ref: `stream:${s.stream_index}`,
        label: `${lang}${extra ? ` · ${extra}` : ''}${s.is_bitmap_subtitle ? ` · ${strings.player.bitmapUnsupported}` : ''}`,
        isBitmap: s.is_bitmap_subtitle === 1,
        isExternal: false,
        language: s.language,
        isSdh: s.is_sdh === 1,
        title: s.title,
        ordinal: subtitleOrdinal,
      });
    }
    return opts;
  }, [file, strings.player]);

  // Create initial playback session
  useEffect(() => {
    let active = true;
    let createdSessionId: string | null = null;

    const start = async () => {
      try {
        setErrorMsg(null);
        setSwitching(true);
        const res = await apiFetch<PlaybackSessionDto>('/api/v1/playback/sessions', {
          method: 'POST',
          body: JSON.stringify({
            clientId,
            mediaFileId: file.id,
            requestedMode: 'AUTO',
            startPositionMs: initialPositionMs,
            capabilityProfile,
          }),
        });
        if (!active) {
          await apiFetch(`/api/v1/playback/sessions/${res.sessionId}`, { method: 'DELETE' }).catch(() => {});
          return;
        }
        createdSessionId = res.sessionId;
        setSession(res);
        setActiveAudioIdx(res.selectedAudioStreamIndex);
        setActiveSubRef(res.selectedSubtitleRef);
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : strings.player.errorBanner);
        }
      } finally {
        if (active) setSwitching(false);
      }
    };

    start();

    return () => {
      active = false;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (createdSessionId) {
        apiFetch(`/api/v1/playback/sessions/${createdSessionId}`, { method: 'DELETE' }).catch(() => {});
      }
    };
  }, [clientId, file.id]);

  // Attach media source to <video> when session changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !session) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const seekTargetSec = session.positionMs / 1000;

    if (session.protocol === 'HLS') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
        });
        hlsRef.current = hls;
        hls.loadSource(session.playbackUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          video.play().catch(() => {});
        });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            setErrorMsg(`${strings.player.errorBanner} (${data.details})`);
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = session.playbackUrl;
        video.play().catch(() => {});
      }
    } else {
      video.src = session.playbackUrl;
      const onLoadedMeta = () => {
        if (seekTargetSec > 1 && video.duration > seekTargetSec) {
          video.currentTime = seekTargetSec;
        }
        video.play().catch(() => {});
      };
      video.addEventListener('loadedmetadata', onLoadedMeta, { once: true });
    }
  }, [session?.sessionId]);

  // Periodic heartbeat & progress reporting
  const pushProgress = async (posMs: number, durMs: number) => {
    if (!session) return;
    await apiFetch('/api/v1/progress', {
      method: 'PUT',
      body: JSON.stringify({
        clientId,
        mediaItemId,
        episodeId,
        positionMs: Math.round(posMs),
        durationMs: Math.max(1000, Math.round(durMs)),
      }),
    }).catch(() => {});
    await apiFetch(`/api/v1/playback/sessions/${session.sessionId}/heartbeat`, {
      method: 'POST',
      body: JSON.stringify({
        positionMs: Math.round(posMs),
        state: isPlaying ? 'PLAYING' : 'PAUSED',
      }),
    }).catch(() => {});
  };

  const handleModeSwitch = async (nextMode: PlaybackMode) => {
    if (!session || switching) return;
    const video = videoRef.current;
    // For HLS transcodes started at offset, video.currentTime is relative to transcode start if -ss was used;
    // keep accurate approximate position
    const baseOffsetMs = session.protocol === 'HLS' ? session.positionMs : 0;
    const posMs = video ? baseOffsetMs + video.currentTime * 1000 : currentTime * 1000;

    setRequestedMode(nextMode);
    setSwitching(true);
    setErrorMsg(null);
    setOpenMenu('NONE');

    try {
      const nextSession = await apiFetch<PlaybackSessionDto>(
        `/api/v1/playback/sessions/${session.sessionId}/switch-mode`,
        {
          method: 'POST',
          body: JSON.stringify({
            requestedMode: nextMode,
            currentPositionMs: Math.round(posMs),
            selectedAudioStreamIndex: activeAudioIdx,
            selectedSubtitleRef: activeSubRef,
            capabilityProfile,
          }),
        },
      );
      setSession(nextSession);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : strings.player.errorBanner);
    } finally {
      setSwitching(false);
    }
  };

  const handleAudioSelect = async (streamIndex: number) => {
    setActiveAudioIdx(streamIndex);
    setOpenMenu('NONE');

    const stream = audioStreams.find((s) => s.stream_index === streamIndex);
    // A track without a language tag is remembered by title and position, but only per series/movie:
    // a position means nothing across different files, so it is never saved globally.
    const canSaveAudio = !!stream && (!!stream.language || saveScope === 'SERIES');
    if (saveScope !== 'ONCE' && stream && canSaveAudio) {
      await apiFetch('/api/v1/track-preferences', {
        method: 'PUT',
        body: JSON.stringify({
          scopeType: saveScope === 'GLOBAL' ? 'GLOBAL' : episodeId ? 'SERIES' : 'MOVIE',
          scopeId: saveScope === 'GLOBAL' ? '' : mediaItemId,
          streamType: 'AUDIO',
          preferredLanguages: stream.language ? [stream.language] : [],
          preferredTitlePattern: exactTitlePattern(stream.title),
          preferredChannels: stream.channels ?? null,
          preferredTrackOrdinal: stream.language ? null : audioStreams.indexOf(stream),
        }),
      }).catch(() => {});
    }

    // Switching audio track requires stream remux/transcode in browser
    if (session && !switching) {
      const video = videoRef.current;
      const baseOffsetMs = session.protocol === 'HLS' ? session.positionMs : 0;
      const posMs = video ? baseOffsetMs + video.currentTime * 1000 : 0;
      setSwitching(true);
      try {
        const nextSession = await apiFetch<PlaybackSessionDto>(
          `/api/v1/playback/sessions/${session.sessionId}/switch-mode`,
          {
            method: 'POST',
            body: JSON.stringify({
              requestedMode: 'TRANSCODE',
              currentPositionMs: Math.round(posMs),
              selectedAudioStreamIndex: streamIndex,
              selectedSubtitleRef: activeSubRef,
              capabilityProfile,
            }),
          },
        );
        setSession(nextSession);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : strings.player.errorBanner);
      } finally {
        setSwitching(false);
      }
    }
  };

  const handleSubtitleSelect = async (subRef: string | null) => {
    setActiveSubRef(subRef);
    setOpenMenu('NONE');

    const chosen = subtitleOptions.find((o) => o.ref === subRef);
    // "Off" is saved as an empty language list. A subtitle without a language tag is remembered by
    // title and position (embedded only, per series/movie); otherwise it would be saved as "Off".
    const unlabeled = !!chosen && !chosen.language;
    const canSaveSub = !unlabeled || (chosen?.ordinal !== null && saveScope === 'SERIES');
    if (saveScope !== 'ONCE' && canSaveSub) {
      await apiFetch('/api/v1/track-preferences', {
        method: 'PUT',
        body: JSON.stringify({
          scopeType: saveScope === 'GLOBAL' ? 'GLOBAL' : episodeId ? 'SERIES' : 'MOVIE',
          scopeId: saveScope === 'GLOBAL' ? '' : mediaItemId,
          streamType: 'SUBTITLE',
          preferredLanguages: chosen?.language ? [chosen.language] : [],
          preferSdh: chosen?.isSdh || false,
          preferredTitlePattern: exactTitlePattern(chosen?.title),
          preferredTrackOrdinal: unlabeled ? chosen?.ordinal ?? null : null,
        }),
      }).catch(() => {});
    }
  };

  const handleClose = async () => {
    const video = videoRef.current;
    if (video && session) {
      const baseOffsetMs = session.protocol === 'HLS' ? session.positionMs : 0;
      await pushProgress(baseOffsetMs + video.currentTime * 1000, (duration || video.duration || 10) * 1000);
      await apiFetch(`/api/v1/playback/sessions/${session.sessionId}`, { method: 'DELETE' }).catch(() => {});
    }
    onClose();
  };

  const handleCompleteAndNext = async () => {
    await apiFetch('/api/v1/progress/mark-watched', {
      method: 'POST',
      body: JSON.stringify({
        clientId,
        mediaItemId,
        episodeId,
        watched: true,
      }),
    }).catch(() => {});
    if (session) {
      await apiFetch(`/api/v1/playback/sessions/${session.sessionId}`, { method: 'DELETE' }).catch(() => {});
    }
    if (onNextEpisode) {
      onNextEpisode();
    } else {
      onClose();
    }
  };

  const formatTime = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, '0')}`;
  };

  const activeVttUrl =
    session && activeSubRef && !subtitleOptions.find((o) => o.ref === activeSubRef)?.isBitmap
      ? `/api/v1/media/subtitles/${session.sessionId}/${encodeURIComponent(activeSubRef)}`
      : null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-slate-100">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-6 border-b border-slate-800/80 bg-slate-950/90 px-6 py-4">
        <button
          onClick={handleClose}
          className="tv-focusable inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{strings.player.closePlayer}</span>
        </button>

        <div className="min-w-0 flex-1">
          <h2 className="font-display truncate text-lg font-semibold text-white">{title}</h2>
          <p className="truncate text-xs text-slate-400">
            {[subtitleLabel, session ? `${session.selectedMode} · ${session.protocol}` : '']
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setOpenMenu(openMenu === 'AUDIO' ? 'NONE' : 'AUDIO')}
            className={`tv-focusable inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium whitespace-nowrap ${
              openMenu === 'AUDIO'
                ? 'border-blue-500 bg-blue-600/20 text-white'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <AudioLines className="h-4 w-4" />
            <span>{strings.player.audioTrack}</span>
          </button>

          <button
            onClick={() => setOpenMenu(openMenu === 'SUBS' ? 'NONE' : 'SUBS')}
            className={`tv-focusable inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium whitespace-nowrap ${
              openMenu === 'SUBS'
                ? 'border-blue-500 bg-blue-600/20 text-white'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Captions className="h-4 w-4" />
            <span>{strings.player.subtitleTrack}</span>
          </button>

          <button
            onClick={() => setOpenMenu(openMenu === 'MODE' ? 'NONE' : 'MODE')}
            className={`tv-focusable inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium whitespace-nowrap ${
              openMenu === 'MODE'
                ? 'border-blue-500 bg-blue-600/20 text-white'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>{strings.player.modeLabel}</span>
          </button>

          {hasNextEpisode && onNextEpisode ? (
            <button
              onClick={handleCompleteAndNext}
              className="tv-focusable inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500 whitespace-nowrap"
            >
              <SkipForward className="h-4 w-4" />
              <span>{strings.details.nextEpisode}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Main Video Stage */}
      <div className="relative flex flex-1 items-center justify-center bg-black overflow-hidden">
        <video
          ref={videoRef}
          className="h-full w-full max-h-[calc(100vh-148px)] object-contain"
          controls
          playsInline
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            const offsetSec = session?.protocol === 'HLS' ? session.positionMs / 1000 : 0;
            const absoluteSec = offsetSec + v.currentTime;
            setCurrentTime(absoluteSec);
            if (v.duration && Number.isFinite(v.duration)) {
              setDuration(Math.max(duration, v.duration + offsetSec));
            }
            const now = Date.now();
            if (now - lastProgressSentRef.current > 5000) {
              lastProgressSentRef.current = now;
              pushProgress(absoluteSec * 1000, (duration || v.duration || 10) * 1000);
            }
          }}
          onError={() => {
            setErrorMsg(strings.player.errorBanner);
          }}
          onEnded={() => {
            void handleCompleteAndNext();
          }}
        >
          {activeVttUrl ? (
            <track
              key={activeVttUrl}
              kind="subtitles"
              src={activeVttUrl}
              default
              label={strings.player.subtitleTrack}
            />
          ) : null}
        </video>

        {switching ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/85">
            <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
            <p className="text-sm font-medium text-slate-200">{strings.player.switchingMode}</p>
          </div>
        ) : null}

        {errorMsg ? (
          <div className="absolute bottom-6 left-6 right-6 mx-auto max-w-2xl rounded-xl border border-red-500/40 bg-slate-950/95 p-4 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-red-200">{errorMsg}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => handleModeSwitch('TRANSCODE')}
                className="tv-focusable rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap"
              >
                {strings.player.switchToTranscodeHint}
              </button>
              <button
                onClick={() => handleModeSwitch('DIRECT_PLAY')}
                className="tv-focusable rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
              >
                {strings.player.retryDirectPlay}
              </button>
            </div>
          </div>
        ) : null}

        {/* Side Menu Drawer for Mode / Audio / Subtitles */}
        {openMenu !== 'NONE' ? (
          <div className="absolute right-6 top-6 w-80 rounded-xl border border-slate-800 bg-slate-950/95 p-4 shadow-2xl">
            {openMenu === 'MODE' ? (
              <div className="space-y-2">
                <h3 className="font-display text-sm font-semibold text-white">
                  {strings.player.modeLabel}
                </h3>
                {(
                  [
                    ['AUTO', strings.player.modeAuto],
                    ['DIRECT_PLAY', strings.player.modeDirectPlay],
                    ['DIRECT_STREAM', strings.player.modeDirectStream],
                    ['TRANSCODE', strings.player.modeTranscode],
                  ] as const
                ).map(([modeKey, label]) => (
                  <button
                    key={modeKey}
                    onClick={() => handleModeSwitch(modeKey)}
                    className={`tv-focusable flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-sm ${
                      requestedMode === modeKey
                        ? 'border-blue-500 bg-blue-600/20 text-white'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <span>{label}</span>
                    {session?.selectedMode === modeKey ? (
                      <span className="font-mono text-xs text-blue-400">Active</span>
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}

            {(openMenu === 'AUDIO' || openMenu === 'SUBS') && (
              <div className="mb-4 border-b border-slate-800 pb-3">
                <p className="mb-1.5 text-xs text-slate-400">{strings.player.saveScopeLabel}</p>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-900 p-1">
                  {(
                    [
                      ['ONCE', strings.player.scopeOnce],
                      ['SERIES', strings.player.scopeSeries],
                      ['GLOBAL', strings.player.scopeGlobal],
                    ] as const
                  ).map(([scopeKey, label]) => (
                    <button
                      key={scopeKey}
                      onClick={() => setSaveScope(scopeKey)}
                      className={`rounded-md px-2 py-1 text-xs font-medium truncate ${
                        saveScope === scopeKey
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {openMenu === 'AUDIO' ? (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                <h3 className="font-display text-sm font-semibold text-white">
                  {strings.player.audioTrack}
                </h3>
                {audioStreams.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => handleAudioSelect(a.stream_index)}
                    className={`tv-focusable flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-sm ${
                      activeAudioIdx === a.stream_index
                        ? 'border-blue-500 bg-blue-600/20 text-white'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate">
                      {(a.language || 'und').toUpperCase()} · {a.title || a.codec.toUpperCase()} ·{' '}
                      {a.channels ? `${a.channels}ch` : ''}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            {openMenu === 'SUBS' ? (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                <h3 className="font-display text-sm font-semibold text-white">
                  {strings.player.subtitleTrack}
                </h3>
                <button
                  onClick={() => handleSubtitleSelect(null)}
                  className={`tv-focusable flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-sm ${
                    activeSubRef === null
                      ? 'border-blue-500 bg-blue-600/20 text-white'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span>{strings.player.subtitlesOff}</span>
                </button>
                {subtitleOptions.map((sub) => (
                  <button
                    key={sub.ref}
                    disabled={sub.isBitmap}
                    onClick={() => handleSubtitleSelect(sub.ref)}
                    className={`tv-focusable flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-sm ${
                      sub.isBitmap
                        ? 'border-slate-800 bg-slate-900/40 text-slate-500 cursor-not-allowed'
                        : activeSubRef === sub.ref
                          ? 'border-blue-500 bg-blue-600/20 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate">{sub.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Footer Playback Status Bar */}
      <div className="flex items-center justify-between border-t border-slate-800/80 bg-slate-950 px-6 py-3 text-xs text-slate-400">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              const v = videoRef.current;
              if (!v) return;
              if (v.paused) v.play().catch(() => {});
              else v.pause();
            }}
            className="tv-focusable inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isPlaying ? strings.player.pause : strings.player.play}</span>
          </button>
          <span className="font-mono tabular-nums">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        </div>
        <div className="font-mono truncate max-w-md">{file.file_name}</div>
      </div>
    </div>
  );
};
