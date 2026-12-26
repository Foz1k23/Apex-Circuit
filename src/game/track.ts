import { TrackConfig, TrackId, TrackProjection, TrackSample, Vec3 } from './types';

export const TOTAL_LAPS = 3;
export const CHECKPOINT_COUNT = 8;

export const TRACK_CONFIGS: Record<TrackId, TrackConfig> = {
  riviera: {
    id: 'riviera',
    name: 'Riviera Bay',
    location: 'Coastal Grand Prix',
    laps: TOTAL_LAPS,
    roadWidth: 16,
    runoffWidth: 4.5,
    sampleCount: 320,
    fogColor: '#bfd7ea',
    fogNear: 110,
    fogFar: 380,
    skyTopColor: '#2c6fb3',
    skyHorizonColor: '#cfe2f0',
    groundColor: '#567848',
    sunElevation: 26,
    sunAzimuth: 132,
    hasWater: true,
    waterLevel: -4.2,
    // Flowing coastal Grand Prix loop (~1020m perimeter) with straightaway, S-curves, hairpin, and coastal sweepers
    controlPoints: [
      { x: 0, y: 0, z: -90 },
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0.4, z: 92 },
      { x: 30, y: 2.2, z: 148 },
      { x: 96, y: 4.2, z: 158 },
      { x: 146, y: 3.0, z: 118 },
      { x: 138, y: 1.5, z: 54 },
      { x: 108, y: 1.2, z: 4 },
      { x: 142, y: 3.2, z: -48 },
      { x: 168, y: 5.0, z: -112 },
      { x: 120, y: 4.0, z: -168 },
      { x: 46, y: 1.4, z: -162 },
    ],
    boostPadT: [0.09, 0.34, 0.62, 0.86],
  },
  alpine: {
    id: 'alpine',
    name: 'Alpine Pass',
    location: 'Highland Circuit',
    laps: TOTAL_LAPS,
    roadWidth: 14.5,
    runoffWidth: 4.0,
    sampleCount: 340,
    fogColor: '#c9d9e6',
    fogNear: 100,
    fogFar: 360,
    skyTopColor: '#315c94',
    skyHorizonColor: '#d7e3ec',
    groundColor: '#4e6945',
    sunElevation: 20,
    sunAzimuth: 58,
    hasWater: false,
    waterLevel: -20,
    // Dramatic mountain circuit with climbing sweepers, fast ridge crest, and tight switchbacks
    controlPoints: [
      { x: 0, y: 0, z: -86 },
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 1.5, z: 86 },
      { x: 24, y: 6.5, z: 152 },
      { x: 88, y: 12.5, z: 172 },
      { x: 152, y: 15.0, z: 136 },
      { x: 176, y: 11.0, z: 68 },
      { x: 112, y: 7.5, z: 22 },
      { x: 158, y: 10.5, z: -38 },
      { x: 168, y: 13.0, z: -110 },
      { x: 110, y: 7.0, z: -166 },
      { x: 38, y: 1.8, z: -154 },
    ],
    boostPadT: [0.08, 0.30, 0.56, 0.84],
  },
};

function vecAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function vecSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vecScale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function vecDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function vecCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vecLen(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function vecNormalize(v: Vec3): Vec3 {
  const l = vecLen(v);
  if (l < 1e-8) return { x: 0, y: 0, z: 1 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/** Closed uniform Catmull-Rom interpolation in 3D */
function evalCatmullRom(points: Vec3[], tNormalized: number): Vec3 {
  const n = points.length;
  const wrapped = ((tNormalized % 1) + 1) % 1;
  const p = wrapped * n;
  const i1 = Math.floor(p) % n;
  const u = p - Math.floor(p);

  const p0 = points[(i1 - 1 + n) % n];
  const p1 = points[i1];
  const p2 = points[(i1 + 1) % n];
  const p3 = points[(i1 + 2) % n];

  const u2 = u * u;
  const u3 = u2 * u;

  const interp = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);

  return {
    x: interp(p0.x, p1.x, p2.x, p3.x),
    y: interp(p0.y, p1.y, p2.y, p3.y),
    z: interp(p0.z, p1.z, p2.z, p3.z),
  };
}

export interface BuiltTrack {
  config: TrackConfig;
  samples: TrackSample[];
  totalLength: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  boostPads: { sampleIndex: number; t: number; s: number; position: Vec3; tangent: Vec3; right: Vec3 }[];
}

export function buildTrack(config: TrackConfig): BuiltTrack {
  const count = config.sampleCount;
  const rawPositions: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    rawPositions.push(evalCatmullRom(config.controlPoints, i / count));
  }

  // Arc-length accumulation
  const cumLen: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i <= count; i++) {
    const prev = rawPositions[i - 1];
    const curr = rawPositions[i % count];
    totalLength += vecLen(vecSub(curr, prev));
    cumLen.push(totalLength);
  }

  // Re-sample uniformly by arc-length for smooth speed & minimap consistency
  const uniformPositions: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const targetS = (i / count) * totalLength;
    let seg = 0;
    while (seg < count - 1 && cumLen[seg + 1] < targetS) {
      seg++;
    }
    const segStart = cumLen[seg];
    const segEnd = cumLen[seg + 1];
    const frac = segEnd > segStart ? (targetS - segStart) / (segEnd - segStart) : 0;
    const pA = rawPositions[seg];
    const pB = rawPositions[(seg + 1) % count];
    uniformPositions.push(vecAdd(pA, vecScale(vecSub(pB, pA), frac)));
  }

  // Compute tangents, rights, ups, and curvature
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const samples: TrackSample[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < count; i++) {
    const prev = uniformPositions[(i - 1 + count) % count];
    const curr = uniformPositions[i];
    const next = uniformPositions[(i + 1) % count];

    const tPrev = vecNormalize(vecSub(curr, prev));
    const tNext = vecNormalize(vecSub(next, curr));
    const tangent = vecNormalize(vecSub(next, prev));
    const right = vecNormalize(vecCross(tangent, worldUp));
    const up = vecNormalize(vecCross(right, tangent));

    // Signed horizontal curvature: positive = turning right, negative = turning left
    const crossY = tPrev.x * tNext.z - tPrev.z * tNext.x;
    const segLen = Math.max(0.1, vecLen(vecSub(next, prev)) * 0.5);
    const curvature = crossY / segLen;
    const isCurbZone = Math.abs(curvature) > 0.011;

    minX = Math.min(minX, curr.x);
    maxX = Math.max(maxX, curr.x);
    minZ = Math.min(minZ, curr.z);
    maxZ = Math.max(maxZ, curr.z);

    samples.push({
      t: i / count,
      s: (i / count) * totalLength,
      position: curr,
      tangent,
      right,
      up,
      curvature,
      isCurbZone,
    });
  }

  // Smooth curb flags slightly so curbs form continuous sweeping strips
  const curbSmoothed = samples.map((_, i) => {
    for (let offset = -3; offset <= 3; offset++) {
      if (Math.abs(samples[(i + offset + count) % count].curvature) > 0.0125) return true;
    }
    return false;
  });
  for (let i = 0; i < count; i++) {
    samples[i].isCurbZone = curbSmoothed[i];
  }

  const boostPads = config.boostPadT.map((t) => {
    const idx = Math.floor((((t % 1) + 1) % 1) * count) % count;
    const smp = samples[idx];
    return {
      sampleIndex: idx,
      t: smp.t,
      s: smp.s,
      position: { ...smp.position },
      tangent: { ...smp.tangent },
      right: { ...smp.right },
    };
  });

  return {
    config,
    samples,
    totalLength,
    bounds: {
      minX: minX - config.roadWidth * 1.4,
      maxX: maxX + config.roadWidth * 1.4,
      minZ: minZ - config.roadWidth * 1.4,
      maxZ: maxZ + config.roadWidth * 1.4,
    },
    boostPads,
  };
}

/**
 * Project a world (x, z) point onto the nearest track centerline sample.
 * Uses local window search around `hintIndex` for O(1) speed, falling back to full scan if far.
 */
export function projectPointToTrack(
  track: BuiltTrack,
  x: number,
  z: number,
  hintIndex?: number
): TrackProjection {
  const { samples, config } = track;
  const n = samples.length;

  let bestIdx = 0;
  let bestDistSq = Infinity;

  const searchRange = hintIndex !== undefined ? 28 : n;
  if (hintIndex !== undefined) {
    const base = ((hintIndex % n) + n) % n;
    for (let offset = -searchRange; offset <= searchRange; offset++) {
      const idx = (base + offset + n) % n;
      const p = samples[idx].position;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
  }

  // Fallback to full scan if vehicle drifted far from hint
  if (bestDistSq > 45 * 45) {
    for (let idx = 0; idx < n; idx++) {
      const p = samples[idx].position;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
  }

  const smp = samples[bestIdx];
  const dx = x - smp.position.x;
  const dz = z - smp.position.z;

  // Interpolate forward along tangent for sub-sample precision
  const horizTanLen = Math.hypot(smp.tangent.x, smp.tangent.z) || 1;
  const tx = smp.tangent.x / horizTanLen;
  const tz = smp.tangent.z / horizTanLen;
  const forwardProj = dx * tx + dz * tz;

  const nearestX = smp.position.x + tx * forwardProj;
  const nearestZ = smp.position.z + tz * forwardProj;
  const s = ((smp.s + forwardProj) % track.totalLength + track.totalLength) % track.totalLength;
  const t = s / track.totalLength;

  // Interpolate elevation along segment
  const stepLen = track.totalLength / n;
  const elevSlope = smp.tangent.y / Math.max(0.001, horizTanLen);
  const clampedForward = Math.max(-stepLen, Math.min(stepLen, forwardProj));
  const elevation = smp.position.y + elevSlope * clampedForward;

  const rx = smp.right.x;
  const rz = smp.right.z;
  const rLen = Math.hypot(rx, rz) || 1;
  const lateralOffset = (x - nearestX) * (rx / rLen) + (z - nearestZ) * (rz / rLen);

  const halfRoad = config.roadWidth * 0.5;
  const absLat = Math.abs(lateralOffset);
  const onRoad = absLat <= halfRoad;
  const onCurb = !onRoad && absLat <= halfRoad + 1.35 && smp.isCurbZone;
  const offTrack = absLat > halfRoad + 0.4;

  return {
    sampleIndex: bestIdx,
    t,
    s,
    nearest: { x: nearestX, y: elevation, z: nearestZ },
    tangent: smp.tangent,
    right: smp.right,
    up: smp.up,
    lateralOffset,
    distanceSq: bestDistSq,
    elevation,
    curvature: smp.curvature,
    onRoad,
    onCurb,
    offTrack,
  };
}

/**
 * Compute starting grid transform for car slot index (0 = pole front-left, 1 = front-right, 2 = row2-left, 3 = row2-right).
 * Player spawns at P4 (index 3) facing straight down the clear start straight for exciting overtakes.
 */
export function getStartGridSlot(track: BuiltTrack, slotIndex: number): {
  position: Vec3;
  yaw: number;
  sampleIndex: number;
  s: number;
  lateralOffset: number;
} {
  const row = Math.floor(slotIndex / 2);
  const col = slotIndex % 2; // 0 = left, 1 = right
  const backDistance = 12 + row * 10; // behind start/finish line (s = 0)
  const s = ((track.totalLength - backDistance) % track.totalLength + track.totalLength) % track.totalLength;
  const sampleIndex = Math.floor((s / track.totalLength) * track.samples.length) % track.samples.length;
  const smp = track.samples[sampleIndex];
  const lateralOffset = col === 0 ? -3.1 : 3.1;

  return {
    position: {
      x: smp.position.x + smp.right.x * lateralOffset,
      y: smp.position.y,
      z: smp.position.z + smp.right.z * lateralOffset,
    },
    yaw: Math.atan2(smp.tangent.x, smp.tangent.z),
    sampleIndex,
    s,
    lateralOffset,
  };
}

/**
 * Approximate ground terrain height outside the track so hills flow naturally
 * beneath and around the road without cutting through the asphalt.
 */
export function terrainHeightAt(track: BuiltTrack, x: number, z: number): number {
  const proj = projectPointToTrack(track, x, z);
  const distFromCenter = Math.abs(proj.lateralOffset);
  const roadEdge = track.config.roadWidth * 0.5 + track.config.runoffWidth + 2.4;

  // Keep terrain snugly below the track surface across the road and runoff area
  const baseRoadBed = proj.elevation - 0.38;
  if (distFromCenter <= roadEdge) {
    return baseRoadBed;
  }

  const blend = Math.min(1, (distFromCenter - roadEdge) / 28);
  const smoothBlend = blend * blend * (3 - 2 * blend);

  if (track.config.id === 'riviera') {
    // Gentle Mediterranean hills inland, sloping gently toward coastal bay on the south-west
    const wave =
      Math.sin(x * 0.018 + 0.6) * Math.cos(z * 0.016 - 0.3) * 14 +
      Math.sin(x * 0.042 - z * 0.031) * 4.5 +
      Math.cos(x * 0.009 + z * 0.011) * 10;
    const coastalSlope = z > 175 ? -(z - 175) * 0.24 : 0;
    const westSeaSlope = x < -26 ? -Math.min(18, (-26 - x) * 0.22) : 0;
    const rawHill = Math.max(-9, wave * 0.65 + coastalSlope + westSeaSlope + 2.0);
    return baseRoadBed * (1 - smoothBlend) + rawHill * smoothBlend;
  } else {
    // Alpine Pass dramatic highland ridges framing the track
    const mountain =
      Math.abs(Math.sin(x * 0.016 + 0.4) * Math.cos(z * 0.015 + 0.9)) * 34 +
      Math.sin(x * 0.038 + z * 0.029) * 8 +
      Math.max(0, (Math.hypot(x - 85, z) - 185) * 0.26);
    const rawHill = mountain - 3.5;
    return baseRoadBed * (1 - smoothBlend) + rawHill * smoothBlend;
  }
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function getBoostPadAt(track: BuiltTrack, carX: number, carZ: number): boolean {
  const padHalfWidth = 2.6;
  const padHalfLength = 4.2;
  for (let i = 0; i < track.boostPads.length; i++) {
    const pad = track.boostPads[i];
    const dx = carX - pad.position.x;
    const dz = carZ - pad.position.z;
    const fwd = dx * pad.tangent.x + dz * pad.tangent.z;
    const lat = dx * pad.right.x + dz * pad.right.z;
    if (Math.abs(fwd) <= padHalfLength && Math.abs(lat) <= padHalfWidth) {
      return true;
    }
  }
  return false;
}
