import { useCallback, useEffect, useRef, useState } from 'react';
import { RacingGameEngine } from './game/engine';
import { HudSnapshot, InputState, LiveryId, TrackId } from './game/types';
import { TRACK_CONFIGS } from './game/track';
import { TitleOverlay } from './components/TitleOverlay';
import { RacingHud } from './components/RacingHud';
import { PauseModal, ResultsModal } from './components/StatusModal';

const INITIAL_HUD: HudSnapshot = {
  screen: 'title',
  trackId: 'riviera',
  liveryId: 'rosso',
  cameraMode: 'chase',
  muted: false,
  countdownValue: -1,
  raceTime: 0,
  position: 4,
  totalCars: 4,
  lap: 1,
  totalLaps: 3,
  speedKmh: 0,
  gear: 1,
  rpmNormalized: 0.14,
  boostEnergy: 100,
  isBoosting: false,
  isDrifting: false,
  wrongWay: false,
  offTrack: false,
  bestLapTime: null,
  lastLapTime: null,
  bestRecordTime: null,
  toastText: null,
  markers: [],
  standings: [],
  playerFinishTime: null,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingGameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [minimapData, setMinimapData] = useState<{
    points: { x: number; z: number }[];
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  }>({
    points: [],
    bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
  });

  const refreshMinimap = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setMinimapData({
      points: engine.getTrackSamplesForMinimap(),
      bounds: engine.getTrackBounds(),
    });
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';
    const trackParam = params.get('track');
    const initialTrack: TrackId = trackParam === 'alpine' ? 'alpine' : 'riviera';

    const engine = new RacingGameEngine(
      container,
      initialTrack,
      'rosso',
      autostart,
      (snapshot) => {
        setHud(snapshot);
      }
    );
    engineRef.current = engine;
    refreshMinimap();

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [refreshMinimap]);

  const handleSelectTrack = useCallback(
    (id: TrackId) => {
      engineRef.current?.selectTrack(id);
      refreshMinimap();
    },
    [refreshMinimap]
  );

  const handleSelectLivery = useCallback((id: LiveryId) => {
    engineRef.current?.selectLivery(id);
  }, []);

  const handleStart = useCallback(() => {
    engineRef.current?.startRace();
    refreshMinimap();
  }, [refreshMinimap]);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleReturnTitle = useCallback(() => {
    engineRef.current?.returnToTitle();
    refreshMinimap();
  }, [refreshMinimap]);

  const handleToggleCamera = useCallback(() => {
    engineRef.current?.toggleCameraMode();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleTouchControl = useCallback((key: keyof InputState, active: boolean) => {
    engineRef.current?.setTouchControl(key, active);
  }, []);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#162230]">
      {/* Dedicated isolated WebGL canvas container (never re-mounted on HUD updates) */}
      <div ref={mountRef} className="fixed inset-0 h-full w-full" />

      {hud.screen === 'title' && (
        <TitleOverlay
          trackId={hud.trackId}
          liveryId={hud.liveryId}
          bestRecordTime={hud.bestRecordTime}
          onSelectTrack={handleSelectTrack}
          onSelectLivery={handleSelectLivery}
          onStart={handleStart}
        />
      )}

      {(hud.screen === 'playing' || hud.screen === 'paused') && (
        <RacingHud
          hud={hud}
          minimapPoints={minimapData.points}
          minimapBounds={minimapData.bounds}
          onToggleCamera={handleToggleCamera}
          onToggleMute={handleToggleMute}
          onRestart={handleStart}
          onTogglePause={handleTogglePause}
          onTouchControl={handleTouchControl}
        />
      )}

      {hud.screen === 'paused' && (
        <PauseModal
          trackName={TRACK_CONFIGS[hud.trackId].name}
          onResume={handleTogglePause}
          onRestart={handleStart}
          onTitle={handleReturnTitle}
        />
      )}

      {hud.screen === 'gameover' && (
        <ResultsModal
          hud={hud}
          onRaceAgain={handleStart}
          onTitle={handleReturnTitle}
        />
      )}
    </main>
  );
}
