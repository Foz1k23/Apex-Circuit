export type GameScreen = 'title' | 'playing' | 'paused' | 'gameover';

export type TrackId = 'riviera' | 'alpine';

export type LiveryId = 'rosso' | 'silver' | 'verde';

export type CameraMode = 'chase' | 'hood';

export type AiPolicy = 'apex' | 'late-braker' | 'cruiser';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface LiveryConfig {
  id: LiveryId;
  name: string;
  bodyHex: string;
  stripeHex: string;
  accentHex: string;
  helmetHex: string;
  caliperHex: string;
}

export const LIVERIES: Record<LiveryId, LiveryConfig> = {
  rosso: {
    id: 'rosso',
    name: 'Scuderia Rosso',
    bodyHex: '#c92a2a',
    stripeHex: '#f8f9fa',
    accentHex: '#f59f00',
    helmetHex: '#f8f9fa',
    caliperHex: '#fab005',
  },
  silver: {
    id: 'silver',
    name: 'Silver Arrow',
    bodyHex: '#d0d7de',
    stripeHex: '#0ca678',
    accentHex: '#1864ab',
    helmetHex: '#0ca678',
    caliperHex: '#e03131',
  },
  verde: {
    id: 'verde',
    name: 'Verde British',
    bodyHex: '#145a3c',
    stripeHex: '#e9c46a',
    accentHex: '#f4a261',
    helmetHex: '#e9c46a',
    caliperHex: '#e9c46a',
  },
};

export interface AiRosterEntry {
  id: string;
  name: string;
  shortCode: string;
  livery: LiveryConfig;
  policy: AiPolicy;
  basePace: number;
}

export const AI_ROSTER: AiRosterEntry[] = [
  {
    id: 'ai-1',
    name: 'M. Bellini',
    shortCode: 'BEL',
    livery: {
      id: 'rosso',
      name: 'Cobalt Corsa',
      bodyHex: '#1d4ed8',
      stripeHex: '#e2e8f0',
      accentHex: '#f59e0b',
      helmetHex: '#38bdf8',
      caliperHex: '#f59e0b',
    },
    policy: 'apex',
    basePace: 0.96,
  },
  {
    id: 'ai-2',
    name: 'K. Lindqvist',
    shortCode: 'LIN',
    livery: {
      id: 'silver',
      name: 'Papaya GP',
      bodyHex: '#ea580c',
      stripeHex: '#1e293b',
      accentHex: '#0ea5e9',
      helmetHex: '#f8fafc',
      caliperHex: '#0ea5e9',
    },
    policy: 'late-braker',
    basePace: 0.92,
  },
  {
    id: 'ai-3',
    name: 'T. Takahashi',
    shortCode: 'TAK',
    livery: {
      id: 'verde',
      name: 'Pearl Weiss',
      bodyHex: '#e5e7eb',
      stripeHex: '#dc2626',
      accentHex: '#111827',
      helmetHex: '#dc2626',
      caliperHex: '#dc2626',
    },
    policy: 'cruiser',
    basePace: 0.87,
  },
];

export interface TrackConfig {
  id: TrackId;
  name: string;
  location: string;
  laps: number;
  roadWidth: number;
  runoffWidth: number;
  sampleCount: number;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  skyTopColor: string;
  skyHorizonColor: string;
  groundColor: string;
  sunElevation: number;
  sunAzimuth: number;
  hasWater: boolean;
  waterLevel: number;
  controlPoints: Vec3[];
  boostPadT: number[];
}

export interface TrackSample {
  t: number;
  s: number;
  position: Vec3;
  tangent: Vec3;
  right: Vec3;
  up: Vec3;
  curvature: number;
  isCurbZone: boolean;
}

export interface TrackProjection {
  sampleIndex: number;
  t: number;
  s: number;
  nearest: Vec3;
  tangent: Vec3;
  right: Vec3;
  up: Vec3;
  lateralOffset: number;
  distanceSq: number;
  elevation: number;
  curvature: number;
  onRoad: boolean;
  onCurb: boolean;
  offTrack: boolean;
}

export interface CarState {
  id: string;
  name: string;
  shortCode: string;
  isPlayer: boolean;
  policy?: AiPolicy;
  basePace: number;
  livery: LiveryConfig;

  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  steerAngle: number;
  visualSteer: number;
  wheelSpin: number;
  pitchTilt: number;
  rollTilt: number;
  slipAngle: number;
  isDrifting: boolean;
  isBraking: boolean;
  isBoosting: boolean;
  boostPadTimer: number;
  boostEnergy: number; // 0..100
  rpmNormalized: number; // 0..1
  gear: number; // 1..6
  offTrack: boolean;
  onCurb: boolean;
  wrongWay: boolean;
  wallHitCooldown: number;

  // Progress & timing
  sampleIndex: number;
  s: number;
  totalProgress: number;
  lap: number; // 1-indexed during race
  maxCheckpoint: number; // 0..CHECKPOINT_COUNT-1
  lapStartTime: number;
  bestLapTime: number | null;
  lastLapTime: number | null;
  finished: boolean;
  finishTime: number | null;
  position: number; // 1..4
  targetLaneOffset: number;
}

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  boost: boolean;
}

export interface MinimapMarker {
  id: string;
  x: number;
  z: number;
  yaw: number;
  isPlayer: boolean;
  color: string;
}

export interface StandingsEntry {
  id: string;
  name: string;
  shortCode: string;
  isPlayer: boolean;
  position: number;
  finishTime: number | null;
  bestLapTime: number | null;
  gapSeconds: number;
  color: string;
  finished: boolean;
}

export interface HudSnapshot {
  screen: GameScreen;
  trackId: TrackId;
  liveryId: LiveryId;
  cameraMode: CameraMode;
  muted: boolean;
  countdownValue: number; // 3, 2, 1, 0 (GO), -1 (racing)
  raceTime: number;
  position: number;
  totalCars: number;
  lap: number;
  totalLaps: number;
  speedKmh: number;
  gear: number;
  rpmNormalized: number;
  boostEnergy: number;
  isBoosting: boolean;
  isDrifting: boolean;
  wrongWay: boolean;
  offTrack: boolean;
  bestLapTime: number | null;
  lastLapTime: number | null;
  bestRecordTime: number | null;
  toastText: string | null;
  markers: MinimapMarker[];
  standings: StandingsEntry[];
  playerFinishTime: number | null;
}

export interface TrackRecords {
  [trackId: string]: {
    bestRaceTime: number;
    bestLapTime: number;
  };
}
