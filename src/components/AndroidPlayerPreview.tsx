import React, { useEffect, useState } from 'react';
import { ArrowLeft, Captions, Check, Pause, Play, Settings, Volume2, X } from 'lucide-react';
import backdropImg from '../assets/images/backdrop_orbital_horizon_1796224968732.jpg';
import { TV_TRANSLATIONS, type AppLocale } from '../i18n/translations.ts';

interface AndroidPlayerPreviewProps {
  locale: AppLocale;
}

const PREVIEW_DURATION_SEC = 6490; // 1:48:10

const SAMPLE_SUBTITLE_LINES: Record<string, string> = {
  'EN · English': 'Telemetry link confirmed — entering orbital corridor.',
  'RU · Russian': 'Телеметрия подтверждена — входим в орбитальный коридор.',
  'UK · Ukrainian': 'Телеметрію підтверджено — входимо в орбітальний коридор.',
};

export const AndroidPlayerPreview: React.FC<AndroidPlayerPreviewProps> = ({ locale }) => {
  const strings = TV_TRANSLATIONS[locale];

  const [isPlaying, setIsPlaying] = useState(true);
  const [showOverlay, setShowOverlay] = useState(true);
  const [interactionNonce, setInteractionNonce] = useState(0);
  const [focusedRow, setFocusedRow] = useState<1 | 2>(1);
  const [configBtnIndex, setConfigBtnIndex] = useState<0 | 1 | 2>(0); // 0=Mode, 1=Audio, 2=Subtitles
  const [activePanel, setActivePanel] = useState<'NONE' | 'MODE' | 'AUDIO' | 'SUB'>('NONE');
  const [currentTimeSec, setCurrentTimeSec] = useState(865); // 14:25
  const [selectedMode, setSelectedMode] = useState<'AUTO' | 'DIRECT_PLAY' | 'DIRECT_STREAM' | 'TRANSCODE'>(
    'DIRECT_PLAY',
  );
  const [selectedAudio, setSelectedAudio] = useState('EN · EAC3 · 5.1');
  const [selectedSub, setSelectedSub] = useState<string | null>('UK · Ukrainian');
  const [lastActionNote, setLastActionNote] = useState<string>('');

  const bumpTimer = (note?: string) => {
    setShowOverlay(true);
    setInteractionNonce((n) => n + 1);
    if (note) setLastActionNote(note);
  };

  // Simulated video playback clock
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setCurrentTimeSec((t) => (t + 1 < PREVIEW_DURATION_SEC ? t + 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [isPlaying]);

  // Auto-hide ONLY while playing; keep controls visible continuously while paused
  useEffect(() => {
    if (!showOverlay || !isPlaying || activePanel !== 'NONE') return;
    const timeout = setTimeout(() => {
      setShowOverlay(false);
    }, 5000);
    return () => clearTimeout(timeout);
  }, [showOverlay, isPlaying, activePanel, interactionNonce]);

  const handleSeek = (deltaSec: number) => {
    setCurrentTimeSec((prev) => Math.max(0, Math.min(PREVIEW_DURATION_SEC, prev + deltaSec)));
    bumpTimer(deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`);
  };

  const handleTogglePlay = () => {
    setIsPlaying((p) => {
      const next = !p;
      bumpTimer(next ? strings.player.play : `${strings.player.pause} (OSD stays open)`);
      return next;
    });
  };

  const handleBackAction = () => {
    if (activePanel !== 'NONE') {
      setActivePanel('NONE');
      bumpTimer('Closed popup');
    } else if (showOverlay) {
      setShowOverlay(false);
      setLastActionNote('OSD hidden (next Back exits player)');
    } else {
      setLastActionNote('Exit Player (onClose)');
    }
  };

  const handleDirection = (dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'CENTER') => {
    if (activePanel !== 'NONE') return;

    if (!showOverlay) {
      setFocusedRow(1);
      if (dir === 'LEFT') handleSeek(-10);
      else if (dir === 'RIGHT') handleSeek(10);
      else bumpTimer('OSD shown');
      return;
    }

    bumpTimer();

    if (focusedRow === 1) {
      if (dir === 'LEFT') handleSeek(-10);
      else if (dir === 'RIGHT') handleSeek(10);
      else if (dir === 'DOWN') setFocusedRow(2);
      else if (dir === 'CENTER') handleTogglePlay();
    } else {
      if (dir === 'UP') setFocusedRow(1);
      else if (dir === 'LEFT') setConfigBtnIndex((i) => ((i + 2) % 3) as 0 | 1 | 2);
      else if (dir === 'RIGHT') setConfigBtnIndex((i) => ((i + 1) % 3) as 0 | 1 | 2);
      else if (dir === 'CENTER') {
        const panels = ['MODE', 'AUDIO', 'SUB'] as const;
        setActivePanel(panels[configBtnIndex]);
      }
    }
  };

  // Real keyboard + media transport keys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      const k = e.key.toLowerCase();
      if (e.code === 'Space' || k === 'p' || k === 'k' || e.key === 'MediaPlayPause') {
        if (activePanel === 'NONE') {
          e.preventDefault();
          handleTogglePlay();
        }
      } else if (k === 's' || k === 'c') {
        e.preventDefault();
        setActivePanel((cur) => (cur === 'SUB' ? 'NONE' : 'SUB'));
        bumpTimer('Subtitles popup (S / C)');
      } else if (k === 'a') {
        e.preventDefault();
        setActivePanel((cur) => (cur === 'AUDIO' ? 'NONE' : 'AUDIO'));
        bumpTimer('Audio popup (A)');
      } else if (k === 'm') {
        e.preventDefault();
        setActivePanel((cur) => (cur === 'MODE' ? 'NONE' : 'MODE'));
        bumpTimer('Mode popup (M)');
      } else if (k === 'j') {
        e.preventDefault();
        handleSeek(-10);
      } else if (k === 'l') {
        e.preventDefault();
        handleSeek(10);
      } else if (e.key === 'MediaTrackNext') {
        e.preventDefault();
        handleSeek(30);
      } else if (e.key === 'MediaTrackPrevious') {
        e.preventDefault();
        handleSeek(-30);
      } else if (e.key === 'MediaStop') {
        e.preventDefault();
        setLastActionNote('Exit Player (MediaStop)');
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        handleBackAction();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleDirection('UP');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleDirection('DOWN');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleDirection('LEFT');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleDirection('RIGHT');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleDirection('CENTER');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const formatTime = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const progressPct = (currentTimeSec / PREVIEW_DURATION_SEC) * 100;

  const popupItems: { id: string; label: string; badge?: string; selected: boolean; onClick: () => void }[] =
    activePanel === 'MODE'
      ? (
          [
            ['AUTO', strings.player.modeAuto],
            ['DIRECT_PLAY', strings.player.modeDirectPlay],
            ['DIRECT_STREAM', strings.player.modeDirectStream],
            ['TRANSCODE', strings.player.modeTranscode],
          ] as const
        ).map(([key, label]) => ({
          id: key,
          label,
          badge: key,
          selected: selectedMode === key,
          onClick: () => {
            setSelectedMode(key);
            setActivePanel('NONE');
            bumpTimer(`Mode: ${key}`);
          },
        }))
      : activePanel === 'AUDIO'
        ? [
            { label: 'EN · EAC3 · English Original', badge: '6ch' },
            { label: 'RU · AC3 · Dubbing Studio', badge: '6ch' },
            { label: 'UK · AAC · Ukrainian Studio', badge: '2ch' },
          ].map((item) => {
            const key = item.label.split(' · ').slice(0, 2).join(' · ') + (item.label.includes('5.1') ? '' : '');
            return {
              id: item.label,
              label: item.label,
              badge: item.badge,
              selected: selectedAudio.startsWith(key.slice(0, 8)),
              onClick: () => {
                setSelectedAudio(item.label);
                setActivePanel('NONE');
                bumpTimer(`Audio: ${item.label}`);
              },
            };
          })
        : activePanel === 'SUB'
          ? [
              { id: 'off', label: strings.player.subtitlesOff, badge: undefined, val: null as string | null },
              { id: 'en', label: 'EN · English', badge: 'SRT', val: 'EN · English' },
              { id: 'ru', label: 'RU · Russian', badge: 'WEBVTT', val: 'RU · Russian' },
              { id: 'uk', label: 'UK · Ukrainian', badge: 'Sidecar', val: 'UK · Ukrainian' },
            ].map((item) => ({
              id: item.id,
              label: item.label,
              badge: item.badge,
              selected: selectedSub === item.val,
              onClick: () => {
                setSelectedSub(item.val);
                setActivePanel('NONE');
                bumpTimer(`Subtitles: ${item.val || 'Off'}`);
              },
            }))
          : [];

  const popupHeading =
    activePanel === 'AUDIO'
      ? strings.player.audioTrack
      : activePanel === 'SUB'
        ? strings.player.subtitleTrack
        : strings.player.modeLabel;

  return (
    <div className="mx-auto max-w-6xl px-6 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-white">
            Android TV Player Controls — Interactive Preview
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Shortcuts: <strong>S</strong> / <strong>C</strong> (Subtitles), <strong>A</strong> (Audio),{' '}
            <strong>M</strong> (Mode), <strong>Space</strong> / <strong>P</strong> / <strong>K</strong> (Play/Pause),{' '}
            <strong>←/→</strong> or <strong>J/L</strong> (±10s), tap video to Play/Pause.
          </p>
        </div>

        {/* Clickable Remote Simulator Strip */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-[#0D1320] p-1.5 text-xs">
          <button
            onClick={() => handleDirection('UP')}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            ↑ Up
          </button>
          <button
            onClick={() => handleDirection('DOWN')}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            ↓ Down
          </button>
          <button
            onClick={() => handleDirection('LEFT')}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            ← Left
          </button>
          <button
            onClick={() => handleDirection('RIGHT')}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            → Right
          </button>
          <button
            onClick={handleTogglePlay}
            className="rounded-lg bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-500"
          >
            ⏯ Play/Pause
          </button>
          <button
            onClick={handleBackAction}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            Back / Esc
          </button>
        </div>
      </div>

      {/* 16:9 Android TV Screen Simulation (click/tap anywhere on video toggles Play/Pause) */}
      <div
        onClick={() => {
          if (activePanel === 'NONE') handleTogglePlay();
        }}
        className="relative aspect-video w-full cursor-pointer overflow-hidden rounded-2xl border border-slate-800 bg-black shadow-2xl select-none"
      >
        <img
          src={backdropImg}
          alt="Orbital Horizon"
          className={`h-full w-full object-cover transition-opacity duration-300 ${
            isPlaying ? 'opacity-95' : 'opacity-70'
          }`}
        />

        {lastActionNote ? (
          <div className="pointer-events-none absolute right-6 top-20 rounded-full bg-black/70 px-3 py-1 font-mono text-[11px] text-sky-300 border border-sky-500/30">
            {lastActionNote}
          </div>
        ) : null}

        {/* Live Subtitle Preview Overlay */}
        {selectedSub ? (
          <div
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 transition-all duration-300 ${
              showOverlay ? 'bottom-44' : 'bottom-10'
            }`}
          >
            <div className="rounded bg-black/75 px-4 py-1.5 text-center text-base font-medium text-white shadow-lg">
              {SAMPLE_SUBTITLE_LINES[selectedSub] || SAMPLE_SUBTITLE_LINES['EN · English']}
            </div>
          </div>
        ) : null}

        {/* OSD Overlay (stays open while paused; fades 5s after play) */}
        <div
          className={`absolute inset-0 flex flex-col justify-between p-6 transition-opacity duration-300 ${
            showOverlay ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Top Header Bar */}
          <div
            onClick={(e) => {
              e.stopPropagation();
              bumpTimer();
            }}
            className="flex cursor-default items-center justify-between rounded-xl bg-black/65 px-5 py-3 backdrop-blur-sm"
          >
            <div className="flex items-center gap-4">
              <button
                onClick={handleBackAction}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-white/10"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>{strings.details.back}</span>
              </button>
              <span className="font-display text-xl font-semibold text-white">Orbital Horizon</span>
            </div>
            <span className="font-mono text-sm font-bold text-sky-400">{selectedMode}</span>
          </div>

          {/* Bottom 2-Row Controls */}
          <div
            onClick={(e) => {
              e.stopPropagation();
              bumpTimer();
            }}
            className="cursor-default rounded-2xl bg-black/80 p-5 backdrop-blur-md space-y-3"
          >
            {/* ROW 1: Play/Pause + Timeline Tracker Slider + Time Labels */}
            <div className="flex items-center gap-3.5">
              <button
                onClick={() => {
                  setFocusedRow(1);
                  handleTogglePlay();
                }}
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white transition-all ${
                  focusedRow === 1
                    ? 'bg-sky-600 ring-2 ring-sky-300'
                    : 'bg-slate-800 hover:bg-slate-700'
                }`}
              >
                {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
              </button>

              <span className="font-mono text-sm font-medium text-white tabular-nums">
                {formatTime(currentTimeSec)}
              </span>

              <div className="relative flex-1 flex items-center">
                <input
                  type="range"
                  min={0}
                  max={PREVIEW_DURATION_SEC}
                  value={currentTimeSec}
                  onChange={(e) => {
                    setFocusedRow(1);
                    setCurrentTimeSec(Number(e.target.value));
                    bumpTimer('Seek');
                  }}
                  className="w-full h-1.5 cursor-pointer appearance-none rounded-full bg-slate-700 accent-sky-400"
                  style={{
                    background: `linear-gradient(to right, #38bdf8 ${progressPct}%, #334155 ${progressPct}%)`,
                  }}
                />
              </div>

              <span className="font-mono text-sm text-slate-400 tabular-nums">
                {formatTime(PREVIEW_DURATION_SEC)}
              </span>
            </div>

            {/* ROW 2: Configuration Buttons (Mode, Audio, Subtitles) */}
            <div className="flex items-center gap-3 pt-1">
              <button
                onClick={() => {
                  setFocusedRow(2);
                  setConfigBtnIndex(0);
                  setActivePanel(activePanel === 'MODE' ? 'NONE' : 'MODE');
                  bumpTimer();
                }}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-white transition-all ${
                  focusedRow === 2 && configBtnIndex === 0
                    ? 'bg-blue-900 border-2 border-sky-400'
                    : 'bg-slate-800 border-2 border-transparent hover:bg-slate-700'
                }`}
              >
                <Settings className="h-4 w-4" />
                <span>{strings.player.modeLabel}</span>
              </button>

              <button
                onClick={() => {
                  setFocusedRow(2);
                  setConfigBtnIndex(1);
                  setActivePanel(activePanel === 'AUDIO' ? 'NONE' : 'AUDIO');
                  bumpTimer();
                }}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-white transition-all ${
                  focusedRow === 2 && configBtnIndex === 1
                    ? 'bg-blue-900 border-2 border-sky-400'
                    : 'bg-slate-800 border-2 border-transparent hover:bg-slate-700'
                }`}
              >
                <Volume2 className="h-4 w-4" />
                <span>{strings.player.audioTrack}</span>
              </button>

              <button
                onClick={() => {
                  setFocusedRow(2);
                  setConfigBtnIndex(2);
                  setActivePanel(activePanel === 'SUB' ? 'NONE' : 'SUB');
                  bumpTimer();
                }}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-white transition-all ${
                  focusedRow === 2 && configBtnIndex === 2
                    ? 'bg-blue-900 border-2 border-sky-400'
                    : 'bg-slate-800 border-2 border-transparent hover:bg-slate-700'
                }`}
              >
                <Captions className="h-4 w-4" />
                <span>{strings.player.subtitleTrack}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Centered Vertical List Popup Form (Mode / Audio / Subtitles) */}
        {activePanel !== 'NONE' ? (
          <div
            onClick={(e) => {
              e.stopPropagation();
              setActivePanel('NONE');
              bumpTimer();
            }}
            className="absolute inset-0 z-20 flex items-center justify-center bg-black/65 p-6 backdrop-blur-xs"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md cursor-default rounded-2xl border border-slate-700 bg-[#0F172A] p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
                <h3 className="font-display text-lg font-semibold text-white">{popupHeading}</h3>
                <button
                  onClick={() => {
                    setActivePanel('NONE');
                    bumpTimer();
                  }}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {popupItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={item.onClick}
                    className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition-colors ${
                      item.selected
                        ? 'border-emerald-400 bg-emerald-950/50 text-white font-medium'
                        : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-sky-400 hover:bg-blue-950/60'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                          item.selected ? 'border-emerald-400 bg-emerald-500/20 text-emerald-400' : 'border-slate-500'
                        }`}
                      >
                        {item.selected ? <Check className="h-3 w-3" /> : null}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge ? (
                      <span className="ml-3 shrink-0 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-400">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
