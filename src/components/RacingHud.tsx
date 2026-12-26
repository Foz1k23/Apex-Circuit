import React from 'react';
import { HudSnapshot, InputState } from '../game/types';
import { formatOrdinal, formatRaceTime } from '../game/physics';
import { TrackMinimap } from './TrackMinimap';

interface RacingHudProps {
  hud: HudSnapshot;
  minimapPoints: { x: number; z: number }[];
  minimapBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onRestart: () => void;
  onTogglePause: () => void;
  onTouchControl: (key: keyof InputState, active: boolean) => void;
}

export const RacingHud: React.FC<RacingHudProps> = ({
  hud,
  minimapPoints,
  minimapBounds,
  onToggleCamera,
  onToggleMute,
  onRestart,
  onTogglePause,
  onTouchControl,
}) => {
  // SVG RPM arc math (0..220 degrees arc)
  const rpmClamped = Math.max(0, Math.min(1, hud.rpmNormalized));
  const arcLen = 188;
  const arcDashOffset = arcLen * (1 - rpmClamped);
  const rpmColor = rpmClamped > 0.86 ? '#ef4444' : rpmClamped > 0.65 ? '#f59e0b' : '#38bdf8';

  const posLabel = formatOrdinal(hud.position);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row: Left Position/Lap/Timer Cluster & Right Minimap + Square Utility Icons */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Race Cluster */}
        <div
          className="flex items-stretch gap-4 rounded-md border border-white/15 px-4 py-2.5"
          style={{ backgroundColor: 'rgba(11, 17, 26, 0.72)' }}
        >
          <div className="flex flex-col">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-300">
              Pos
            </span>
            <div className="flex items-baseline gap-1">
              <span
                className="tabular-nums text-3xl font-extrabold leading-none text-amber-400"
                style={{ fontFamily: 'var(--font-display)' }}
                aria-label={`Position ${hud.position} of ${hud.totalCars}`}
              >
                {posLabel}
              </span>
              <span className="tabular-nums text-xs font-semibold text-slate-300">
                /{hud.totalCars}
              </span>
            </div>
          </div>

          <div className="w-px self-stretch bg-white/15" />

          <div className="flex flex-col">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-300">
              Lap
            </span>
            <div className="flex items-baseline gap-1">
              <span
                className="tabular-nums text-3xl font-extrabold leading-none text-white"
                style={{ fontFamily: 'var(--font-display)' }}
                aria-label={`Lap ${hud.lap} of ${hud.totalLaps}`}
              >
                {hud.lap}
              </span>
              <span className="tabular-nums text-xs font-semibold text-slate-300">
                /{hud.totalLaps}
              </span>
            </div>
          </div>

          <div className="hidden w-px self-stretch bg-white/15 sm:block" />

          <div className="hidden flex-col sm:flex">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-300">
              Time
            </span>
            <span
              className="tabular-nums text-2xl font-bold leading-none text-white pt-1"
              style={{ fontFamily: 'var(--font-mono)' }}
              aria-label={`Race time ${formatRaceTime(hud.raceTime)}`}
            >
              {formatRaceTime(hud.raceTime)}
            </span>
          </div>
        </div>

        {/* Top-Right Utility Buttons + Minimap */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleCamera();
              }}
              title={`Camera (${hud.cameraMode === 'chase' ? 'Chase' : 'Hood'}) [C]`}
              aria-label="Toggle camera view"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-white/15 text-slate-100 transition-colors hover:bg-white/15"
              style={{ backgroundColor: 'rgba(11, 17, 26, 0.72)' }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                <circle cx="12" cy="13" r="3" />
              </svg>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              title="Mute [M]"
              aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-white/15 text-slate-100 transition-colors hover:bg-white/15"
              style={{ backgroundColor: 'rgba(11, 17, 26, 0.72)' }}
            >
              {hud.muted ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 5 6 9H2v6h4l5 4V5z" />
                  <line x1="22" y1="9" x2="16" y2="15" />
                  <line x1="16" y1="9" x2="22" y2="15" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 5 6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              )}
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              title="Restart [R]"
              aria-label="Restart race"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-white/15 text-slate-100 transition-colors hover:bg-white/15"
              style={{ backgroundColor: 'rgba(11, 17, 26, 0.72)' }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onTogglePause();
              }}
              title="Pause [P / Esc]"
              aria-label="Pause race"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-white/15 text-slate-100 transition-colors hover:bg-white/15"
              style={{ backgroundColor: 'rgba(11, 17, 26, 0.72)' }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <line x1="8" y1="5" x2="8" y2="19" />
                <line x1="16" y1="5" x2="16" y2="19" />
              </svg>
            </button>
          </div>

          <div className="hidden sm:block">
            <TrackMinimap
              points={minimapPoints}
              bounds={minimapBounds}
              markers={hud.markers}
            />
          </div>
        </div>
      </div>

      {/* Upper-Center Dynamic Countdown / Lap Toast / Wrong-Way Cue */}
      <div className="pointer-events-none fixed left-1/2 top-[34%] -translate-x-1/2 flex flex-col items-center gap-2">
        {hud.countdownValue >= 0 && (
          <div className="flex flex-col items-center gap-2">
            {/* Starting Gantry Signal Lights */}
            <div
              className="flex items-center gap-2.5 rounded-md border border-white/15 px-4 py-2"
              style={{ backgroundColor: 'rgba(11, 17, 26, 0.85)' }}
            >
              {[3, 2, 1].map((light) => {
                const isLit = hud.countdownValue > 0 && hud.countdownValue <= light;
                const isGo = hud.countdownValue === 0;
                return (
                  <span
                    key={light}
                    className="block h-5 w-5 rounded-full border border-white/20"
                    style={{
                      backgroundColor: isGo ? '#22c55e' : isLit ? '#ef4444' : '#1e293b',
                    }}
                  />
                );
              })}
            </div>
            <span
              className="hud-numeral-stroke text-6xl font-extrabold italic tracking-wider text-white sm:text-7xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {hud.countdownValue === 0 ? 'GO!' : hud.countdownValue}
            </span>
          </div>
        )}

        {hud.toastText && hud.countdownValue < 0 && (
          <div
            className="rounded-md border border-amber-400/50 px-5 py-1.5 text-xl font-extrabold uppercase italic tracking-wider text-amber-300"
            style={{ backgroundColor: 'rgba(11, 17, 26, 0.82)', fontFamily: 'var(--font-display)' }}
          >
            {hud.toastText}
          </div>
        )}

        {hud.wrongWay && (
          <div
            className="rounded-md border border-red-500/70 px-5 py-1.5 text-lg font-extrabold uppercase tracking-widest text-red-400"
            style={{ backgroundColor: 'rgba(11, 17, 26, 0.88)', fontFamily: 'var(--font-display)' }}
          >
            Wrong Way
          </div>
        )}
      </div>

      {/* Bottom Row: Mobile Touch Controls (Left/Right) + Speedometer / Tachometer / Boost Cluster */}
      <div className="flex items-end justify-between gap-4">
        {/* Touch Steering Controls (visible on touch/small screens only) */}
        <div className="pointer-events-auto flex items-center gap-2 sm:hidden">
          <button
            type="button"
            aria-label="Steer left"
            onPointerDown={() => onTouchControl('left', true)}
            onPointerUp={() => onTouchControl('left', false)}
            onPointerLeave={() => onTouchControl('left', false)}
            onPointerCancel={() => onTouchControl('left', false)}
            className="touch-control-btn flex h-12 w-12 items-center justify-center rounded-md border border-white/20 text-white"
            style={{ backgroundColor: 'rgba(11, 17, 26, 0.72)' }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Steer right"
            onPointerDown={() => onTouchControl('right', true)}
            onPointerUp={() => onTouchControl('right', false)}
            onPointerLeave={() => onTouchControl('right', false)}
            onPointerCancel={() => onTouchControl('right', false)}
            className="touch-control-btn flex h-12 w-12 items-center justify-center rounded-md border border-white/20 text-white"
            style={{ backgroundColor: 'rgba(11, 17, 26, 0.72)' }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        </div>

        {/* Desktop spacer on bottom-left */}
        <div className="hidden items-center gap-2 sm:flex">
          {hud.offTrack && (
            <span
              className="hud-text-shadow rounded px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-amber-300"
              style={{ backgroundColor: 'rgba(11, 17, 26, 0.66)' }}
            >
              Off Track
            </span>
          )}
        </div>

        {/* Touch Gas / Boost Controls on small screens */}
        <div className="flex items-end gap-2">
          <div className="pointer-events-auto flex items-center gap-2 sm:hidden">
            <button
              type="button"
              aria-label="Boost"
              onPointerDown={() => onTouchControl('boost', true)}
              onPointerUp={() => onTouchControl('boost', false)}
              onPointerLeave={() => onTouchControl('boost', false)}
              onPointerCancel={() => onTouchControl('boost', false)}
              className="touch-control-btn flex h-12 px-3 items-center justify-center rounded-md border border-sky-400/50 text-xs font-bold uppercase text-sky-300"
              style={{ backgroundColor: 'rgba(11, 17, 26, 0.76)' }}
            >
              Nitro
            </button>
            <button
              type="button"
              aria-label="Accelerate"
              onPointerDown={() => onTouchControl('forward', true)}
              onPointerUp={() => onTouchControl('forward', false)}
              onPointerLeave={() => onTouchControl('forward', false)}
              onPointerCancel={() => onTouchControl('forward', false)}
              className="touch-control-btn flex h-12 px-3.5 items-center justify-center rounded-md border border-amber-400/70 text-xs font-bold uppercase text-slate-950 bg-amber-500"
            >
              Gas
            </button>
          </div>

          {/* Bottom-Right Speedometer + RPM Arc + Boost Meter */}
          <div
            className="flex flex-col gap-2 rounded-md border border-white/15 px-3.5 py-2.5 sm:px-4 sm:py-3"
            style={{ backgroundColor: 'rgba(11, 17, 26, 0.78)' }}
          >
            <div className="relative flex items-end gap-3">
              {/* Curved SVG RPM Gauge */}
              <svg width="118" height="62" viewBox="0 0 118 62" className="hidden overflow-visible sm:block">
                <path
                  d="M 10 56 A 50 50 0 0 1 108 56"
                  fill="none"
                  stroke="rgba(255,255,255,0.14)"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
                <path
                  d="M 10 56 A 50 50 0 0 1 108 56"
                  fill="none"
                  stroke={rpmColor}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={arcLen}
                  strokeDashoffset={arcDashOffset}
                />
                {/* Gear center badge */}
                <text
                  x="59"
                  y="44"
                  textAnchor="middle"
                  fill="#94a3b8"
                  style={{ fontSize: '9px', fontWeight: 700, letterSpacing: '0.12em' }}
                >
                  GEAR
                </text>
                <text
                  x="59"
                  y="60"
                  textAnchor="middle"
                  fill="#f8fafc"
                  style={{ fontFamily: 'var(--font-display)', fontSize: '20px', fontWeight: 800 }}
                >
                  {hud.gear}
                </text>
              </svg>

              {/* Speed Hero Numeral */}
              <div className="flex flex-col items-end">
                <span
                  className="tabular-nums text-4xl font-extrabold leading-none text-white sm:text-5xl"
                  style={{ fontFamily: 'var(--font-mono)' }}
                  aria-label={`Speed ${hud.speedKmh} kilometers per hour`}
                >
                  {hud.speedKmh}
                </span>
                <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-widest text-slate-300">
                  KM/H · G{hud.gear}
                </span>
              </div>
            </div>

            {/* Boost Energy Bar */}
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-sky-300">
                Boost
              </span>
              <div className="relative h-2 flex-1 overflow-hidden rounded-sm bg-white/15">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${hud.boostEnergy}%`,
                    backgroundColor: hud.isBoosting ? '#38bdf8' : '#0ea5e9',
                  }}
                />
              </div>
              <span className="w-7 text-right tabular-nums text-[10px] font-semibold text-slate-200">
                {hud.boostEnergy}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
