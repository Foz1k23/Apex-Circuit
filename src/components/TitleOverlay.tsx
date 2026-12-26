import React from 'react';
import { LIVERIES, LiveryId, TrackId } from '../game/types';
import { TRACK_CONFIGS } from '../game/track';
import { formatRaceTime } from '../game/physics';

interface TitleOverlayProps {
  trackId: TrackId;
  liveryId: LiveryId;
  bestRecordTime: number | null;
  onSelectTrack: (id: TrackId) => void;
  onSelectLivery: (id: LiveryId) => void;
  onStart: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  trackId,
  liveryId,
  bestRecordTime,
  onSelectTrack,
  onSelectLivery,
  onStart,
}) => {
  const trackOrder: TrackId[] = ['riviera', 'alpine'];
  const liveryOrder: LiveryId[] = ['rosso', 'silver', 'verde'];

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
      {/* Subtle left-side scrim so display typography has strong contrast while keeping the 3D track bright */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(105deg, rgba(10,16,26,0.78) 0%, rgba(10,16,26,0.42) 38%, rgba(10,16,26,0.06) 68%, rgba(10,16,26,0.0) 100%)',
        }}
      />

      {/* Main Left-Anchored Motorsport Lockup */}
      <div className="flex flex-1 items-center px-6 sm:px-12 lg:px-16">
        <div className="pointer-events-auto flex max-w-md flex-col gap-6">
          {/* Bespoke inline SVG Title Emblem */}
          <div className="flex flex-col gap-2">
            <svg
              viewBox="0 0 360 112"
              className="h-auto w-[280px] sm:w-[340px]"
              role="img"
              aria-label="Apex Circuit"
            >
              {/* Stylized twin checkered speed slash crest */}
              <polygon points="0,12 22,12 12,48 0,48" fill="#e85d04" />
              <polygon points="28,12 42,12 32,48 18,48" fill="#f8fafc" />
              <rect x="0" y="54" width="320" height="3" fill="#e85d04" />
              <text
                x="50"
                y="45"
                fill="#f8fafc"
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 800,
                  fontStyle: 'italic',
                  fontSize: '46px',
                  letterSpacing: '0.03em',
                }}
              >
                APEX
              </text>
              <text
                x="0"
                y="102"
                fill="#f8fafc"
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 800,
                  fontStyle: 'italic',
                  fontSize: '56px',
                  letterSpacing: '0.04em',
                }}
              >
                CIRCUIT
              </text>
              {/* Subtle horizon finish accent */}
              <polygon points="292,70 318,70 312,92 286,92" fill="#f8fafc" opacity="0.92" />
              <polygon points="322,70 342,70 336,92 316,92" fill="#e85d04" />
            </svg>
            <p className="hud-text-shadow text-sm font-medium tracking-wide text-slate-200/95">
              Grand Prix · 3 Laps · 4 Drivers
            </p>
          </div>

          {/* Track Selector (clean segmented buttons) */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-widest text-slate-300/90">
              Circuit
            </span>
            <div
              className="grid grid-cols-2 gap-1.5 rounded-md border border-white/15 p-1"
              style={{ backgroundColor: 'rgba(11, 17, 26, 0.72)' }}
            >
              {trackOrder.map((id) => {
                const active = trackId === id;
                const cfg = TRACK_CONFIGS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectTrack(id)}
                    aria-pressed={active}
                    className={`rounded px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                      active
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="block whitespace-nowrap text-sm font-bold leading-tight">
                      {cfg.name}
                    </span>
                    <span
                      className={`block whitespace-nowrap text-xs ${
                        active ? 'text-slate-900/80' : 'text-slate-300/80'
                      }`}
                    >
                      {cfg.location}
                    </span>
                  </button>
                );
              })}
            </div>
            {bestRecordTime !== null && (
              <div className="text-xs font-medium text-amber-300/95 tabular-nums">
                Best Record: {formatRaceTime(bestRecordTime)}
              </div>
            )}
          </div>

          {/* Car Livery Selector */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-widest text-slate-300/90">
              Car Livery
            </span>
            <div className="flex items-center gap-2">
              {liveryOrder.map((id) => {
                const liv = LIVERIES[id];
                const active = liveryId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectLivery(id)}
                    aria-pressed={active}
                    className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
                      active
                        ? 'border-amber-400 bg-slate-900/90 text-white'
                        : 'border-white/15 bg-slate-950/60 text-slate-200 hover:border-white/35'
                    }`}
                  >
                    <span
                      className="inline-block h-3.5 w-3.5 rounded-sm border border-white/40"
                      style={{ backgroundColor: liv.bodyHex }}
                    />
                    <span>{liv.id === 'rosso' ? 'Rosso' : liv.id === 'silver' ? 'Silver' : 'Verde'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Start CTA */}
          <div className="pt-1">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="group inline-flex items-center gap-3 rounded-md bg-amber-500 px-8 py-3.5 text-lg font-extrabold uppercase tracking-wider text-slate-950 shadow-lg transition-transform hover:bg-amber-400 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              <span>Start Race</span>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14" />
                <path d="m13 6 6 6-6 6" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Flat borderless bottom control hint */}
      <div className="px-6 pb-5 sm:px-12 lg:px-16">
        <p className="hud-text-shadow text-xs font-medium tracking-wide text-slate-200/90">
          WASD / Arrows Drive · Shift Drift · Space Boost · C Camera · M Audio · Esc Pause
        </p>
      </div>
    </div>
  );
};
