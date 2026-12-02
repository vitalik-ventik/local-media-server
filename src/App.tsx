import React, { useState } from 'react';
import { MonitorPlay, Server } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { TvPlayerApp } from './components/TvPlayerApp.tsx';

export function App() {
  const [workspace, setWorkspace] = useState<'ADMIN' | 'TV'>('ADMIN');

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100">
      {/* 3-Zone Top Bar Contract */}
      <header className="flex items-center justify-between gap-8 border-b border-slate-800/90 bg-[#0D1320] px-6 py-3.5">
        <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          Local Media Server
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
            <span>Server Admin</span>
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
            <span>TV Client</span>
          </button>
        </nav>

        <div className="shrink-0">
          <button
            onClick={() => setWorkspace(workspace === 'ADMIN' ? 'TV' : 'ADMIN')}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            {workspace === 'ADMIN' ? 'Launch TV Mode' : 'Open Admin'}
          </button>
        </div>
      </header>

      {workspace === 'ADMIN' ? (
        <AdminDashboard onOpenTvClient={() => setWorkspace('TV')} />
      ) : (
        <TvPlayerApp onOpenAdmin={() => setWorkspace('ADMIN')} />
      )}
    </div>
  );
}

export default App;
