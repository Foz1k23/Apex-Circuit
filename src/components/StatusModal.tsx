import React from 'react';
import { HudSnapshot } from '../game/types';
import { TRACK_CONFIGS } from '../game/track';
import { formatOrdinal, formatRaceTime } from '../game/physics';

interface PauseModalProps {
  trackName: string;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  trackName,
  onResume,
  onRestart,
  onTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(8, 13, 22, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-title"
    >
      <div
        className="w-full max-w-sm rounded-md border border-white/15 p-6 text-slate-100 shadow-2xl"
        style={{ backgroundColor: 'rgba(15, 23, 35, 0.96)' }}
      >
        <div className="mb-5 border-b border-white/10 pb-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
            {trackName}
          </p>
          <h2
            id="pause-title"
            className="mt-1 text-3xl font-extrabold uppercase italic tracking-wide text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Race Paused
          </h2>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full rounded-md bg-amber-500 px-4 py-2.5 text-sm font-bold uppercase tracking-wider text-slate-950 transition-colors hover:bg-amber-400"
          >
            Resume Race
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-full rounded-md border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/15"
          >
            Restart Race
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="w-full rounded-md border border-white/10 px-4 py-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            Back to Title
          </button>
        </div>
      </div>
    </div>
  );
};

interface ResultsModalProps {
  hud: HudSnapshot;
  onRaceAgain: () => void;
  onTitle: () => void;
}

export const ResultsModal: React.FC<ResultsModalProps> = ({ hud, onRaceAgain, onTitle }) => {
  const trackName = TRACK_CONFIGS[hud.trackId].name;
  const isWinner = hud.position === 1;
  const isPodium = hud.position <= 3;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(8, 13, 22, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="results-title"
    >
      <div
        className="w-full max-w-lg rounded-md border border-white/15 p-6 text-slate-100 shadow-2xl"
        style={{ backgroundColor: 'rgba(15, 23, 35, 0.97)' }}
      >
        {/* Header */}
        <div className="mb-5 flex items-end justify-between border-b border-white/10 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
              {trackName} · Race Complete
            </p>
            <h2
              id="results-title"
              className="mt-1 text-4xl font-extrabold uppercase italic tracking-wide text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {isWinner ? 'Victory' : isPodium ? 'Podium Finish' : 'Checkered Flag'}
            </h2>
          </div>
          <div className="text-right">
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-slate-400">
              Finish
            </span>
            <span
              className="tabular-nums text-4xl font-extrabold leading-none text-amber-400"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {formatOrdinal(hud.position)}
            </span>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        <div className="mb-5 grid grid-cols-3 gap-3 border-b border-white/10 pb-4">
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-slate-400">
              Total Time
            </span>
            <span className="tabular-nums text-lg font-bold text-white" style={{ fontFamily: 'var(--font-mono)' }}>
              {formatRaceTime(hud.playerFinishTime ?? hud.raceTime)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-slate-400">
              Best Lap
            </span>
            <span className="tabular-nums text-lg font-bold text-white" style={{ fontFamily: 'var(--font-mono)' }}>
              {formatRaceTime(hud.bestLapTime)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-slate-400">
              Track Record
            </span>
            <span className="tabular-nums text-lg font-bold text-amber-300" style={{ fontFamily: 'var(--font-mono)' }}>
              {formatRaceTime(hud.bestRecordTime)}
            </span>
          </div>
        </div>

        {/* Classification Standings Table */}
        <div className="mb-6 flex flex-col gap-1.5">
          {hud.standings.map((entry) => (
            <div
              key={entry.id}
              className={`flex items-center justify-between rounded px-3 py-2 text-sm ${
                entry.isPlayer
                  ? 'bg-amber-500/20 text-white font-semibold border border-amber-400/40'
                  : 'bg-white/5 text-slate-200'
              }`}
            >
              <div className="flex items-center gap-3">
                <span className="w-6 tabular-nums font-bold text-slate-400">
                  {entry.position}.
                </span>
                <span
                  className="inline-block h-3 w-3 rounded-sm"
                  style={{ backgroundColor: entry.color }}
                />
                <span>{entry.name}</span>
              </div>
              <span className="tabular-nums text-xs text-slate-300" style={{ fontFamily: 'var(--font-mono)' }}>
                {entry.position === 1
                  ? formatRaceTime(entry.finishTime ?? hud.raceTime)
                  : `+${entry.gapSeconds.toFixed(1)}s`}
              </span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onRaceAgain}
            className="flex-1 rounded-md bg-amber-500 px-5 py-3 text-sm font-extrabold uppercase tracking-wider text-slate-950 transition-colors hover:bg-amber-400"
          >
            Race Again
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="rounded-md border border-white/20 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/15"
          >
            Track Select
          </button>
        </div>
      </div>
    </div>
  );
};
