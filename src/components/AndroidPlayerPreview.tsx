import React, { useEffect, useState } from 'react';
import { ArrowLeft, Captions, Pause, Play, Settings, Volume2 } from 'lucide-react';
import backdropImg from '../assets/images/backdrop_orbital_horizon_1796224968732.jpg';
import { TV_TRANSLATIONS, type AppLocale } from '../i18n/translations.ts';

interface AndroidPlayerPreviewProps {
  locale: AppLocale;
}

const PREVIEW_DURATION_SEC = 6490; // 1:48:10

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

  // Exact 5-second auto-hide behavior matching PlayerScreen.kt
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
      bumpTimer(next ? strings.player.play : strings.player.pause);
      return next;
    });
  };

  const handleBackAction = () => {
    if (activePanel !== 'NONE') {
      setActivePanel('NONE');
      bumpTimer('Closed sub-panel');
    } else if (showOverlay) {
      setShowOverlay(false);
      setLastActionNote('OSD hidden (next Back exits player)');
    } else {
      setLastActionNote('Exit Player (onClose)');
    }
  };

  const handleDirection = (dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'CENTER') => {
    if (!showOverlay) {
      setFocusedRow(1);
      if (dir === 'LEFT') handleSeek(-10);
      else if (dir === 'RIGHT') handleSeek(10);
      else bumpTimer('OSD shown');
      return;
    }

    bumpTimer();

    if (activePanel !== 'NONE') return;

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

      if (e.code === 'Space' || e.key.toLowerCase() === 'p' || e.key === 'MediaPlayPause') {
        e.preventDefault();
        handleTogglePlay();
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

  return (
    <div className="mx-auto max-w-6xl px-6 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-white">
            Android TV Player Controls — Interactive Preview
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Test keyboard/remote behavior here: Space / P (Play/Pause), Up / Down (switch rows), Left / Right
            (seek ±10s on Row 1, switch buttons on Row 2), Esc / Backspace (hide panel first, then exit). Auto-hides
            after 5s while playing.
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

      {/* 16:9 Android TV Screen Simulation */}
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-slate-800 bg-black shadow-2xl">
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

        {/* OSD Overlay (Fades after 5s timeout) */}
        <div
          className={`absolute inset-0 flex flex-col justify-between p-6 transition-opacity duration-300 ${
            showOverlay ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Top Header Bar */}
          <div className="flex items-center justify-between rounded-xl bg-black/65 px-5 py-3 backdrop-blur-sm">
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
          <div className="rounded-2xl bg-black/80 p-5 backdrop-blur-md space-y-3">
            {/* Sub-panel chips (Mode / Audio / Subtitles) */}
            {activePanel === 'MODE' ? (
              <div className="pb-2">
                <p className="text-sm font-medium text-white mb-2">{strings.player.modeLabel}</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['AUTO', strings.player.modeAuto],
                      ['DIRECT_PLAY', strings.player.modeDirectPlay],
                      ['DIRECT_STREAM', strings.player.modeDirectStream],
                      ['TRANSCODE', strings.player.modeTranscode],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => {
                        setSelectedMode(key);
                        setActivePanel('NONE');
                        bumpTimer(`Mode: ${key}`);
                      }}
                      className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium ${
                        selectedMode === key
                          ? 'border-emerald-400 bg-emerald-950/70 text-white'
                          : 'border-slate-600 bg-slate-900 text-slate-200 hover:border-sky-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {activePanel === 'AUDIO' ? (
              <div className="pb-2">
                <p className="text-sm font-medium text-white mb-2">{strings.player.audioTrack}</p>
                <div className="flex flex-wrap gap-2">
                  {['EN · EAC3 · 5.1', 'RU · AC3 · Dubbing', 'UK · AAC · Studio'].map((a) => (
                    <button
                      key={a}
                      onClick={() => {
                        setSelectedAudio(a);
                        setActivePanel('NONE');
                        bumpTimer(`Audio: ${a}`);
                      }}
                      className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium ${
                        selectedAudio === a
                          ? 'border-emerald-400 bg-emerald-950/70 text-white'
                          : 'border-slate-600 bg-slate-900 text-slate-200 hover:border-sky-400'
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {activePanel === 'SUB' ? (
              <div className="pb-2">
                <p className="text-sm font-medium text-white mb-2">{strings.player.subtitleTrack}</p>
                <div className="flex flex-wrap gap-2">
                  {[null, 'EN · English', 'RU · Russian', 'UK · Ukrainian'].map((sub) => (
                    <button
                      key={sub || 'off'}
                      onClick={() => {
                        setSelectedSub(sub);
                        setActivePanel('NONE');
                        bumpTimer(`Subs: ${sub || 'Off'}`);
                      }}
                      className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium ${
                        selectedSub === sub
                          ? 'border-emerald-400 bg-emerald-950/70 text-white'
                          : 'border-slate-600 bg-slate-900 text-slate-200 hover:border-sky-400'
                      }`}
                    >
                      {sub || strings.player.subtitlesOff}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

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
      </div>
    </div>
  );
};
