import React, { useState } from 'react';
import { Film, Tv } from 'lucide-react';

interface MediaPosterProps {
  src: string | null;
  title: string;
  year?: number | null;
  type?: 'MOVIE' | 'SERIES';
  className?: string;
}

export const MediaPoster: React.FC<MediaPosterProps> = ({
  src,
  title,
  year,
  type = 'MOVIE',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <div className={`relative overflow-hidden bg-slate-900 ${className}`}>
        <img
          src={src}
          alt={title}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex flex-col justify-between overflow-hidden bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 p-4 border border-slate-800 ${className}`}
    >
      <div className="flex items-center justify-between text-slate-400">
        {type === 'SERIES' ? <Tv className="h-5 w-5" /> : <Film className="h-5 w-5" />}
        {year ? <span className="font-mono text-xs tabular-nums">{year}</span> : null}
      </div>
      <div>
        <p className="font-display text-sm font-semibold leading-snug text-slate-100 line-clamp-3">
          {title}
        </p>
      </div>
    </div>
  );
};
