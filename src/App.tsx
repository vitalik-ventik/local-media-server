import React, { useEffect, useState } from 'react';
import { Globe, MonitorPlay, Server, Smartphone } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { TvPlayerApp } from './components/TvPlayerApp.tsx';
import { AndroidPlayerPreview } from './components/AndroidPlayerPreview.tsx';
import { apiFetch } from './types/api.ts';
import {
  detectInitialLocale,
  HEADER_TRANSLATIONS,
  saveLocale,
  type AppLocale,
} from './i18n/translations.ts';

export function App() {
  const [workspace, setWorkspace] = useState<'ADMIN' | 'TV' | 'ANDROID_PREVIEW'>('ADMIN');
  const [locale, setLocale] = useState<AppLocale>(() => detectInitialLocale());

  const handleLocaleChange = (next: AppLocale) => {
    setLocale(next);
    saveLocale(next);
  };

  // Sync default server UI language if user hasn't picked one locally yet
  useEffect(() => {
    const hasLocal =
      Boolean(localStorage.getItem('lms_locale')) || Boolean(localStorage.getItem('lms_tv_locale'));
    if (!hasLocal) {
      apiFetch<{ uiLanguage?: AppLocale }>('/api/v1/server/info')
        .then((info) => {
          if (info.uiLanguage === 'en' || info.uiLanguage === 'ru' || info.uiLanguage === 'uk') {
            setLocale(info.uiLanguage);
          }
        })
        .catch(() => {});
    }
  }, []);

  const header = HEADER_TRANSLATIONS[locale];

  return (
    // The header stays put: each workspace scrolls inside the space below it
    <div className="flex h-dvh flex-col overflow-hidden bg-[#090D16] text-slate-100">
      {/* 3-Zone Top Bar Contract */}
      <header className="flex shrink-0 items-center justify-between gap-6 border-b border-slate-800/90 bg-[#0D1320] px-6 py-3.5">
        <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          {header.brand}
        </span>

        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            onClick={() => setWorkspace('ADMIN')}
            className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              workspace === 'ADMIN'
                ? 'text-white underline underline-offset-8 decoration-blue-500 decoration-2'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Server className="h-4 w-4" />
            <span>{header.serverAdmin}</span>
          </button>
          <button
            onClick={() => setWorkspace('TV')}
            className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              workspace === 'TV'
                ? 'text-white underline underline-offset-8 decoration-blue-500 decoration-2'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <MonitorPlay className="h-4 w-4" />
            <span>{header.tvClient}</span>
          </button>
          <button
            onClick={() => setWorkspace('ANDROID_PREVIEW')}
            className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              workspace === 'ANDROID_PREVIEW'
                ? 'text-white underline underline-offset-8 decoration-blue-500 decoration-2'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Smartphone className="h-4 w-4" />
            <span>{header.androidPreview}</span>
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {/* Server & TV UI Language Selector (EN / RU / UK) */}
          <div
            className="inline-flex items-center rounded-lg border border-slate-700/80 bg-slate-900/90 p-0.5 text-xs"
            aria-label={header.languageLabel}
          >
            <Globe className="mx-1.5 h-3.5 w-3.5 text-slate-400 shrink-0" />
            {(
              [
                ['en', 'EN'],
                ['ru', 'RU'],
                ['uk', 'UK'],
              ] as const
            ).map(([code, shortLabel]) => (
              <button
                key={code}
                onClick={() => handleLocaleChange(code)}
                className={`rounded-md px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                  locale === code
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {shortLabel}
              </button>
            ))}
          </div>

          <button
            onClick={() => setWorkspace(workspace === 'ADMIN' ? 'TV' : 'ADMIN')}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            {workspace === 'ADMIN' ? header.launchTvMode : header.openAdmin}
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {workspace === 'ADMIN' ? (
          <AdminDashboard
            locale={locale}
            onChangeLocale={handleLocaleChange}
            onOpenTvClient={() => setWorkspace('TV')}
          />
        ) : workspace === 'TV' ? (
          <TvPlayerApp
            locale={locale}
            onChangeLocale={handleLocaleChange}
            onOpenAdmin={() => setWorkspace('ADMIN')}
          />
        ) : (
          <AndroidPlayerPreview locale={locale} />
        )}
      </div>
    </div>
  );
}

export default App;
