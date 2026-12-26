import {
  AI_ROSTER,
  CarState,
  InputState,
  LIVERIES,
  LiveryId,
  StandingsEntry,
  TrackRecords,
} from './types';
import {
  BuiltTrack,
  CHECKPOINT_COUNT,
  getBoostPadAt,
  getStartGridSlot,
  normalizeAngle,
  projectPointToTrack,
} from './track';

export const CAR_MAX_SPEED = 66; // ~238 km/h displayed
export const CAR_BOOST_BONUS = 20; // ~310 km/h displayed with boost
export const CAR_REVERSE_MAX = -18;
export const CAR_ACCEL = 31;
export const CAR_BRAKE = 48;
export const CAR_COAST_DRAG = 11;
export const CAR_STEER_MAX = 0.62;
export const CAR_COLLISION_RADIUS = 1.65;
export const SPEED_TO_KMH = 3.6;

const RECORDS_STORAGE_KEY = 'apex_circuit_records_v1';

export function createInitialCars(track: BuiltTrack, playerLiveryId: LiveryId): CarState[] {
  const playerLivery = LIVERIES[playerLiveryId];
  const cars: CarState[] = [];

  // AI cars on grid slots 0, 1, 2
  AI_ROSTER.forEach((entry, idx) => {
    const slot = getStartGridSlot(track, idx);
    cars.push({
      id: entry.id,
      name: entry.name,
      shortCode: entry.shortCode,
      isPlayer: false,
      policy: entry.policy,
      basePace: entry.basePace,
      livery: entry.livery,
      x: slot.position.x,
      y: slot.position.y,
      z: slot.position.z,
      vx: 0,
      vz: 0,
      yaw: slot.yaw,
      speed: 0,
      steerAngle: 0,
      visualSteer: 0,
      wheelSpin: 0,
      pitchTilt: 0,
      rollTilt: 0,
      slipAngle: 0,
      isDrifting: false,
      isBraking: false,
      isBoosting: false,
      boostPadTimer: 0,
      boostEnergy: 100,
      rpmNormalized: 0.14,
      gear: 1,
      offTrack: false,
      onCurb: false,
      wrongWay: false,
      wallHitCooldown: 0,
      sampleIndex: slot.sampleIndex,
      s: slot.s,
      totalProgress: slot.s - track.totalLength, // starts just behind s=0
      lap: 1,
      maxCheckpoint: 0,
      lapStartTime: 0,
      bestLapTime: null,
      lastLapTime: null,
      finished: false,
      finishTime: null,
      position: idx + 1,
      targetLaneOffset: slot.lateralOffset,
    });
  });

  // Player starts on slot 3 (P4) facing straight down the start straightaway
  const playerSlot = getStartGridSlot(track, 3);
  cars.push({
    id: 'player',
    name: 'You',
    shortCode: 'YOU',
    isPlayer: true,
    basePace: 1,
    livery: playerLivery,
    x: playerSlot.position.x,
    y: playerSlot.position.y,
    z: playerSlot.position.z,
    vx: 0,
    vz: 0,
    yaw: playerSlot.yaw,
    speed: 0,
    steerAngle: 0,
    visualSteer: 0,
    wheelSpin: 0,
    pitchTilt: 0,
    rollTilt: 0,
    slipAngle: 0,
    isDrifting: false,
    isBraking: false,
    isBoosting: false,
    boostPadTimer: 0,
    boostEnergy: 100,
    rpmNormalized: 0.14,
    gear: 1,
    offTrack: false,
    onCurb: false,
    wrongWay: false,
    wallHitCooldown: 0,
    sampleIndex: playerSlot.sampleIndex,
    s: playerSlot.s,
    totalProgress: playerSlot.s - track.totalLength,
    lap: 1,
    maxCheckpoint: 0,
    lapStartTime: 0,
    bestLapTime: null,
    lastLapTime: null,
    finished: false,
    finishTime: null,
    position: 4,
    targetLaneOffset: playerSlot.lateralOffset,
  });

  return cars;
}

export function computeGearAndRpm(speedKmh: number): { gear: number; rpmNormalized: number } {
  const absKmh = Math.max(0, Math.abs(speedKmh));
  const gearTops = [58, 98, 142, 186, 232, 325];
  const gearStarts = [0, 42, 78, 120, 165, 208];
  let gear = 1;
  for (let i = 0; i < gearTops.length; i++) {
    if (absKmh <= gearTops[i] || i === gearTops.length - 1) {
      gear = i + 1;
      break;
    }
  }
  const minK = gearStarts[gear - 1];
  const maxK = gearTops[gear - 1];
  const ratio = Math.max(0, Math.min(1, (absKmh - minK) / Math.max(1, maxK - minK)));
  const rpmNormalized = Math.min(1, 0.16 + ratio * 0.82);
  return { gear, rpmNormalized };
}

export function computeAiInput(
  car: CarState,
  track: BuiltTrack,
  playerCar: CarState,
  raceTime: number
): InputState {
  const n = track.samples.length;
  const lookAheadSteps =
    car.policy === 'late-braker' ? 11 : car.policy === 'apex' ? 10 : 12;
  const targetIdx = (car.sampleIndex + lookAheadSteps) % n;
  const targetSample = track.samples[targetIdx];

  // Dynamic curvature inspection ahead for corner braking & apex hugging
  let maxUpcomingCurv = 0;
  let signedCurv = 0;
  for (let k = 2; k <= 16; k++) {
    const c = track.samples[(car.sampleIndex + k) % n].curvature;
    if (Math.abs(c) > maxUpcomingCurv) {
      maxUpcomingCurv = Math.abs(c);
      signedCurv = c;
    }
  }

  let desiredOffset = 0;
  if (car.policy === 'apex') {
    desiredOffset = signedCurv > 0.008 ? 3.2 : signedCurv < -0.008 ? -3.2 : Math.sin(raceTime * 0.4) * 1.4;
  } else if (car.policy === 'late-braker') {
    desiredOffset = Math.sin(raceTime * 0.35 + 1.4) * 2.6;
  } else {
    desiredOffset = signedCurv > 0.01 ? 1.5 : signedCurv < -0.01 ? -1.5 : -1.8;
  }

  car.targetLaneOffset += (desiredOffset - car.targetLaneOffset) * 0.04;

  const targetX = targetSample.position.x + targetSample.right.x * car.targetLaneOffset;
  const targetZ = targetSample.position.z + targetSample.right.z * car.targetLaneOffset;

  const desiredYaw = Math.atan2(targetX - car.x, targetZ - car.z);
  const angleErr = normalizeAngle(desiredYaw - car.yaw);

  // Corner target speed modulated by gentle fair rubber-banding against player
  const gapMeters = playerCar.totalProgress - car.totalProgress;
  const rubberBand = Math.max(-0.08, Math.min(0.11, gapMeters * 0.00075));
  const paceFactor = Math.max(0.76, Math.min(1.03, car.basePace + rubberBand));

  const cornerSpeedLimit =
    maxUpcomingCurv > 0.022
      ? 33
      : maxUpcomingCurv > 0.016
      ? 43
      : maxUpcomingCurv > 0.011
      ? 52
      : CAR_MAX_SPEED;
  const targetSpeed = Math.min(CAR_MAX_SPEED, cornerSpeedLimit) * paceFactor;

  // Brake later if late-braker policy
  const shouldBrake =
    car.speed > targetSpeed + (car.policy === 'late-braker' ? 8 : 3.5) && maxUpcomingCurv > 0.012;
  const shouldBoost =
    !shouldBrake &&
    maxUpcomingCurv < 0.007 &&
    car.boostEnergy > 65 &&
    gapMeters > 35 &&
    raceTime > 6;

  return {
    forward: !shouldBrake && car.speed < targetSpeed + 2,
    backward: shouldBrake,
    left: angleErr > 0.045,
    right: angleErr < -0.045,
    drift: Math.abs(angleErr) > 0.42 && car.speed > 34,
    boost: shouldBoost,
  };
}

export interface StepEvents {
  wallHitIntensity: number; // 0..1
  lapCompleted: boolean;
  finishedRace: boolean;
  hitBoostPad: boolean;
  isFinalLap: boolean;
}

export function stepCarPhysics(
  car: CarState,
  input: InputState,
  track: BuiltTrack,
  dt: number,
  raceTime: number
): StepEvents {
  const events: StepEvents = {
    wallHitIntensity: 0,
    lapCompleted: false,
    finishedRace: false,
    hitBoostPad: false,
    isFinalLap: false,
  };

  const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);
  car.wallHitCooldown = Math.max(0, car.wallHitCooldown - clampedDt);
  car.boostPadTimer = Math.max(0, car.boostPadTimer - clampedDt);

  const projBefore = projectPointToTrack(track, car.x, car.z, car.sampleIndex);

  // Boost pad detection
  if (getBoostPadAt(track, car.x, car.z) && car.boostPadTimer < 0.35) {
    car.boostPadTimer = 0.85;
    car.boostEnergy = Math.min(100, car.boostEnergy + 30);
    events.hitBoostPad = true;
  }

  const wantsBoost = (input.boost && car.boostEnergy > 1.5 && car.speed > 6) || car.boostPadTimer > 0;
  car.isBoosting = wantsBoost;
  if (input.boost && car.boostPadTimer <= 0 && car.speed > 6 && car.boostEnergy > 1.5) {
    car.boostEnergy = Math.max(0, car.boostEnergy - 28 * clampedDt);
  } else if (car.isDrifting && car.speed > 20) {
    // Reward drifting with fast boost recharge
    car.boostEnergy = Math.min(100, car.boostEnergy + 20 * clampedDt);
  } else {
    // Passive gentle recharge
    car.boostEnergy = Math.min(100, car.boostEnergy + 5.5 * clampedDt);
  }

  // Forward / braking / reverse acceleration
  const surfaceMaxMult = projBefore.offTrack ? 0.72 : projBefore.onCurb ? 0.94 : 1.0;
  const maxSpeed =
    (car.isBoosting ? CAR_MAX_SPEED + CAR_BOOST_BONUS : CAR_MAX_SPEED) *
    surfaceMaxMult *
    (car.isPlayer ? 1.0 : Math.max(0.84, Math.min(1.02, car.basePace)));

  const accelMult = car.isBoosting ? 1.58 : 1.0;
  car.isBraking = false;

  if (input.forward) {
    if (car.speed < 0) {
      car.speed += CAR_BRAKE * 1.15 * clampedDt;
      car.isBraking = true;
    } else if (car.speed < maxSpeed) {
      // Stronger low-end launch torque
      const torqueCurve = 1.0 - 0.35 * Math.min(1, car.speed / maxSpeed);
      car.speed += CAR_ACCEL * accelMult * torqueCurve * clampedDt;
    } else {
      // Softly decay above max speed (e.g. after boost ends or going off-track)
      car.speed = Math.max(maxSpeed, car.speed - 24 * clampedDt);
    }
  } else if (input.backward) {
    if (car.speed > 1.5) {
      car.speed = Math.max(0, car.speed - CAR_BRAKE * clampedDt);
      car.isBraking = true;
    } else {
      car.speed = Math.max(CAR_REVERSE_MAX, car.speed - 19 * clampedDt);
    }
  } else {
    const drag = projBefore.offTrack ? CAR_COAST_DRAG * 1.9 : CAR_COAST_DRAG;
    if (car.speed > 0) car.speed = Math.max(0, car.speed - drag * clampedDt);
    if (car.speed < 0) car.speed = Math.min(0, car.speed + drag * clampedDt);
  }

  // Steering input (positive left, negative right in right-handed +Y up where yaw = atan2(dx, dz))
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const steerRate = steerInput !== 0 ? 7.5 : 10.5;
  car.visualSteer += (steerInput * 0.42 - car.visualSteer) * Math.min(1, steerRate * clampedDt);

  const absSpeed = Math.abs(car.speed);
  const speedRatio = Math.min(1, absSpeed / 48);
  const steerSensitivity = 1.0 - speedRatio * 0.36;
  const targetSteer = steerInput * CAR_STEER_MAX * steerSensitivity;
  car.steerAngle += (targetSteer - car.steerAngle) * Math.min(1, 9.5 * clampedDt);

  // Drift dynamics
  car.isDrifting = input.drift && absSpeed > 18 && Math.abs(steerInput) > 0;
  const driftTurnBonus = car.isDrifting ? 1.42 : 1.0;

  if (absSpeed > 0.3) {
    const direction = car.speed >= 0 ? 1 : -1;
    const lowSpeedFactor = Math.min(1, absSpeed / 8.5);
    const angularVel = car.steerAngle * 2.95 * driftTurnBonus * lowSpeedFactor * direction;
    car.yaw = normalizeAngle(car.yaw + angularVel * clampedDt);
  }

  // Blend velocity vector toward heading (lateral grip)
  const headingX = Math.sin(car.yaw);
  const headingZ = Math.cos(car.yaw);
  const desiredVx = headingX * car.speed;
  const desiredVz = headingZ * car.speed;

  const grip = car.isDrifting ? 2.6 : projBefore.offTrack ? 4.2 : 8.8;
  const gripAlpha = 1 - Math.exp(-grip * clampedDt);
  car.vx += (desiredVx - car.vx) * gripAlpha;
  car.vz += (desiredVz - car.vz) * gripAlpha;

  // Slip angle for visual rear-kick & tire smoke/audio
  const rightX = Math.cos(car.yaw);
  const rightZ = -Math.sin(car.yaw);
  const lateralVel = car.vx * rightX + car.vz * rightZ;
  car.slipAngle = absSpeed > 3 ? Math.atan2(lateralVel, Math.max(1, absSpeed)) : 0;

  // Advance position
  car.x += car.vx * clampedDt;
  car.z += car.vz * clampedDt;

  // Project onto track after move
  const projAfter = projectPointToTrack(track, car.x, car.z, projBefore.sampleIndex);

  // Soft outer barrier guardrail containment with wall-sliding bounce
  const maxLateral = track.config.roadWidth * 0.5 + track.config.runoffWidth - 1.1;
  if (Math.abs(projAfter.lateralOffset) > maxLateral) {
    const sign = Math.sign(projAfter.lateralOffset);
    const rLen = Math.hypot(projAfter.right.x, projAfter.right.z) || 1;
    const rx = projAfter.right.x / rLen;
    const rz = projAfter.right.z / rLen;

    const pushBack = Math.abs(projAfter.lateralOffset) - maxLateral;
    car.x -= rx * sign * pushBack;
    car.z -= rz * sign * pushBack;

    // Reflect outward velocity component gently so car slides along the barrier instead of sticking
    const vn = car.vx * rx + car.vz * rz;
    if (vn * sign > 0) {
      const impact = Math.abs(vn);
      car.vx -= rx * vn * 1.32;
      car.vz -= rz * vn * 1.32;
      car.speed *= 0.88;
      if (car.wallHitCooldown <= 0 && impact > 2.2) {
        events.wallHitIntensity = Math.min(1, impact / 22);
        car.wallHitCooldown = 0.25;
      }
    }
  }

  // Ground elevation & suspension tilts
  car.y = projAfter.elevation;
  car.offTrack = projAfter.offTrack;
  car.onCurb = projAfter.onCurb;

  const targetPitch = input.forward && !car.isBraking ? -0.025 : car.isBraking ? 0.04 : 0;
  const targetRoll = -steerInput * Math.min(1, absSpeed / 40) * (car.isDrifting ? 0.09 : 0.055);
  car.pitchTilt += (targetPitch - car.pitchTilt) * Math.min(1, 8 * clampedDt);
  car.rollTilt += (targetRoll - car.rollTilt) * Math.min(1, 8 * clampedDt);

  // Spin wheels proportional to distance traveled
  const wheelRadius = 0.38;
  car.wheelSpin += (car.speed * clampedDt) / wheelRadius;

  // Engine RPM / Gear readout
  const { gear, rpmNormalized } = computeGearAndRpm(car.speed * SPEED_TO_KMH);
  car.gear = gear;
  car.rpmNormalized += (rpmNormalized - car.rpmNormalized) * Math.min(1, 14 * clampedDt);

  // Wrong-way detection
  const headingDotTrack =
    headingX * projAfter.tangent.x + headingZ * projAfter.tangent.z;
  car.wrongWay = car.speed > 5 && headingDotTrack < -0.35;

  // Lap & checkpoint anti-cheat progression
  const prevS = car.s;
  car.sampleIndex = projAfter.sampleIndex;
  car.s = projAfter.s;

  const cpIndex = Math.floor((car.s / track.totalLength) * CHECKPOINT_COUNT);
  if (cpIndex === car.maxCheckpoint + 1 || (cpIndex > car.maxCheckpoint && cpIndex - car.maxCheckpoint <= 2)) {
    car.maxCheckpoint = cpIndex;
  }

  // Detect crossing start/finish line forward
  const crossedFinish = prevS > track.totalLength * 0.78 && car.s < track.totalLength * 0.22;
  if (crossedFinish && car.maxCheckpoint >= CHECKPOINT_COUNT - 2) {
    const lapTime = Math.max(1, raceTime - car.lapStartTime);
    car.lastLapTime = lapTime;
    if (car.bestLapTime === null || lapTime < car.bestLapTime) {
      car.bestLapTime = lapTime;
    }
    car.lapStartTime = raceTime;
    car.maxCheckpoint = 0;

    if (car.lap >= track.config.laps) {
      if (!car.finished) {
        car.finished = true;
        car.finishTime = raceTime;
        events.finishedRace = true;
      }
    } else {
      car.lap += 1;
      events.lapCompleted = true;
      if (car.lap === track.config.laps) {
        events.isFinalLap = true;
      }
    }
  }

  // Monotonic race progress for sorting positions
  if (car.finished) {
    car.totalProgress = track.totalLength * (track.config.laps + 2) - (car.finishTime ?? 0);
  } else if (car.lap === 1 && car.maxCheckpoint === 0 && car.s > track.totalLength * 0.7) {
    // Still behind start/finish line right after launch
    car.totalProgress = car.s - track.totalLength;
  } else {
    car.totalProgress = (car.lap - 1) * track.totalLength + car.s;
  }

  return events;
}

/** Resolve elastic car-to-car bump collisions. Returns peak collision intensity (0..1). */
export function resolveCarCollisions(cars: CarState[]): {
  intensity: number;
  contactX: number;
  contactY: number;
  contactZ: number;
  involvesPlayer: boolean;
} {
  let maxIntensity = 0;
  let contactX = 0;
  let contactY = 0;
  let contactZ = 0;
  let involvesPlayer = false;

  const minDist = CAR_COLLISION_RADIUS * 2;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.001 && dist < minDist) {
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = (minDist - dist) * 0.52;

        a.x -= nx * overlap;
        a.z -= nz * overlap;
        b.x += nx * overlap;
        b.z += nz * overlap;

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvz * nz;

        if (velAlongNormal < 0) {
          const restitution = 0.45;
          const jImpulse = -(1 + restitution) * velAlongNormal * 0.5;
          a.vx -= nx * jImpulse;
          a.vz -= nz * jImpulse;
          b.vx += nx * jImpulse;
          b.vz += nz * jImpulse;

          const impact = Math.min(1, Math.abs(velAlongNormal) / 18);
          if (impact > maxIntensity) {
            maxIntensity = impact;
            contactX = (a.x + b.x) * 0.5;
            contactY = (a.y + b.y) * 0.5 + 0.6;
            contactZ = (a.z + b.z) * 0.5;
            involvesPlayer = a.isPlayer || b.isPlayer;
          }
        }
      }
    }
  }

  return { intensity: maxIntensity, contactX, contactY, contactZ, involvesPlayer };
}

export function sortRacePositions(cars: CarState[]): StandingsEntry[] {
  const sorted = [...cars].sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity);
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });

  const leaderProgress = sorted[0]?.totalProgress ?? 0;
  const leaderFinish = sorted[0]?.finishTime ?? null;

  return sorted.map((car, index) => {
    car.position = index + 1;
    const gapSeconds =
      car.finished && leaderFinish !== null && car.finishTime !== null
        ? Math.max(0, car.finishTime - leaderFinish)
        : Math.max(0, (leaderProgress - car.totalProgress) / 48);

    return {
      id: car.id,
      name: car.name,
      shortCode: car.shortCode,
      isPlayer: car.isPlayer,
      position: index + 1,
      finishTime: car.finishTime,
      bestLapTime: car.bestLapTime,
      gapSeconds,
      color: car.livery.bodyHex,
      finished: car.finished,
    };
  });
}

export function formatRaceTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '--:--.-';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatOrdinal(pos: number): string {
  if (pos === 1) return '1st';
  if (pos === 2) return '2nd';
  if (pos === 3) return '3rd';
  return `${pos}th`;
}

export function loadTrackRecords(): TrackRecords {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as TrackRecords;
  } catch {
    return {};
  }
}

export function saveTrackRecord(
  trackId: string,
  raceTime: number,
  bestLap: number | null
): TrackRecords {
  const records = loadTrackRecords();
  const existing = records[trackId];
  const nextRace = existing ? Math.min(existing.bestRaceTime, raceTime) : raceTime;
  const candidateLap = bestLap ?? existing?.bestLapTime ?? raceTime / 3;
  const nextLap = existing ? Math.min(existing.bestLapTime, candidateLap) : candidateLap;

  records[trackId] = { bestRaceTime: nextRace, bestLapTime: nextLap };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(records));
    }
  } catch {
    // Ignore storage quota errors
  }
  return records;
}
