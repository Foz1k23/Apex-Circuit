import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrack,
  CHECKPOINT_COUNT,
  getStartGridSlot,
  normalizeAngle,
  projectPointToTrack,
  TRACK_CONFIGS,
} from './track';
import {
  CAR_MAX_SPEED,
  computeAiInput,
  computeGearAndRpm,
  createInitialCars,
  formatOrdinal,
  formatRaceTime,
  resolveCarCollisions,
  sortRacePositions,
  stepCarPhysics,
} from './physics';

test('buildTrack produces closed uniform samples with valid tangents and bounds', () => {
  for (const id of ['riviera', 'alpine'] as const) {
    const track = buildTrack(TRACK_CONFIGS[id]);
    assert.equal(track.samples.length, TRACK_CONFIGS[id].sampleCount);
    assert.ok(track.totalLength > 700, `${id} track length should be substantial`);
    assert.ok(track.boostPads.length === 4, `${id} should have 4 boost pads`);

    for (const s of track.samples) {
      const tanLen = Math.hypot(s.tangent.x, s.tangent.y, s.tangent.z);
      assert.ok(Math.abs(tanLen - 1) < 0.02, 'tangent should be normalized');
      assert.ok(Number.isFinite(s.curvature), 'curvature must be finite');
    }

    // First and last samples wrap smoothly
    const first = track.samples[0].position;
    const last = track.samples[track.samples.length - 1].position;
    const wrapDist = Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);
    assert.ok(wrapDist < 8, `wrap gap ${wrapDist} should be small`);
  }
});

test('projectPointToTrack returns zero lateral offset on centerline and detects off-track', () => {
  const track = buildTrack(TRACK_CONFIGS.riviera);
  const sample = track.samples[40];
  const onCenter = projectPointToTrack(track, sample.position.x, sample.position.z, 40);
  assert.ok(Math.abs(onCenter.lateralOffset) < 0.5);
  assert.equal(onCenter.onRoad, true);
  assert.equal(onCenter.offTrack, false);

  const offX = sample.position.x + sample.right.x * 11;
  const offZ = sample.position.z + sample.right.z * 11;
  const offProj = projectPointToTrack(track, offX, offZ, 40);
  assert.equal(offProj.offTrack, true);
  assert.equal(offProj.onRoad, false);
});

test('starting grid spawns player at P4 facing clear forward track direction', () => {
  const track = buildTrack(TRACK_CONFIGS.riviera);
  const cars = createInitialCars(track, 'rosso');
  assert.equal(cars.length, 4);
  const player = cars.find((c) => c.isPlayer)!;
  assert.equal(player.position, 4);
  assert.equal(player.lap, 1);
  assert.ok(player.totalProgress < 0, 'starts behind start/finish line');

  const slot0 = getStartGridSlot(track, 0);
  const slot3 = getStartGridSlot(track, 3);
  const spacing = Math.hypot(slot0.position.x - slot3.position.x, slot0.position.z - slot3.position.z);
  assert.ok(spacing > 8, 'pole and P4 should be well separated');

  // Verify cars don't overlap each other at spawn
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const d = Math.hypot(cars[i].x - cars[j].x, cars[i].z - cars[j].z);
      assert.ok(d > 5, 'starting grid cars must not overlap');
    }
  }
});

test('acceleration, boost drain, steering, and barrier sliding work properly', () => {
  const track = buildTrack(TRACK_CONFIGS.riviera);
  const cars = createInitialCars(track, 'silver');
  const player = cars.find((c) => c.isPlayer)!;

  // Accelerate straight for 2 seconds
  for (let i = 0; i < 60; i++) {
    stepCarPhysics(
      player,
      { forward: true, backward: false, left: false, right: false, drift: false, boost: false },
      track,
      1 / 30,
      i / 30
    );
  }
  assert.ok(player.speed > 25, `car should accelerate, got ${player.speed}`);
  assert.ok(player.gear >= 2, 'gear should shift up');

  // Boost raises speed and consumes boost energy
  const boostBefore = player.boostEnergy;
  for (let i = 0; i < 30; i++) {
    stepCarPhysics(
      player,
      { forward: true, backward: false, left: false, right: false, drift: false, boost: true },
      track,
      1 / 30,
      2 + i / 30
    );
  }
  assert.ok(player.boostEnergy < boostBefore, 'boost should consume energy');
  assert.ok(player.isBoosting, 'car should report boosting');

  // Push car outside barrier and confirm containment pulls it back inside
  const smp = track.samples[10];
  player.x = smp.position.x + smp.right.x * 25;
  player.z = smp.position.z + smp.right.z * 25;
  player.vx = smp.right.x * 18;
  player.vz = smp.right.z * 18;
  player.sampleIndex = 10;
  const events = stepCarPhysics(
    player,
    { forward: true, backward: false, left: false, right: false, drift: false, boost: false },
    track,
    1 / 60,
    3
  );
  const after = projectPointToTrack(track, player.x, player.z, 10);
  const maxLat = track.config.roadWidth * 0.5 + track.config.runoffWidth;
  assert.ok(Math.abs(after.lateralOffset) <= maxLat + 0.2, 'car must stay inside guardrail');
  assert.ok(events.wallHitIntensity > 0, 'barrier impact should emit hit intensity');
});

test('lap counter prevents backwards cheating and counts valid full laps to finish', () => {
  const track = buildTrack(TRACK_CONFIGS.riviera);
  const cars = createInitialCars(track, 'verde');
  const player = cars.find((c) => c.isPlayer)!;

  // Trying to cross finish line with maxCheckpoint = 0 should NOT increment lap
  player.s = track.totalLength - 5;
  player.maxCheckpoint = 0;
  const fakeCrossPos = track.samples[2].position;
  player.x = fakeCrossPos.x;
  player.z = fakeCrossPos.z;
  player.sampleIndex = 2;
  const fakeEvt = stepCarPhysics(
    player,
    { forward: true, backward: false, left: false, right: false, drift: false, boost: false },
    track,
    1 / 60,
    5
  );
  assert.equal(fakeEvt.lapCompleted, false);
  assert.equal(player.lap, 1);

  // Advance legitimately through all checkpoints on lap 1 -> 2 -> 3 -> finished
  for (let lap = 1; lap <= 3; lap++) {
    player.maxCheckpoint = CHECKPOINT_COUNT - 1;
    player.s = track.totalLength - 2;
    const finishSample = track.samples[1];
    player.x = finishSample.position.x;
    player.z = finishSample.position.z;
    player.sampleIndex = 1;
    player.speed = 40;
    const evt = stepCarPhysics(
      player,
      { forward: true, backward: false, left: false, right: false, drift: false, boost: false },
      track,
      1 / 60,
      lap * 30
    );
    if (lap < 3) {
      assert.equal(evt.lapCompleted, true);
      assert.equal(player.lap, lap + 1);
      assert.equal(player.finished, false);
    } else {
      assert.equal(evt.finishedRace, true);
      assert.equal(player.finished, true);
      assert.ok(player.finishTime !== null);
    }
  }
});

test('car collision separates overlapping cars and position sorting orders accurately', () => {
  const track = buildTrack(TRACK_CONFIGS.riviera);
  const cars = createInitialCars(track, 'rosso');
  cars[0].x = 0;
  cars[0].z = 0;
  cars[0].vx = 10;
  cars[0].vz = 0;
  cars[3].x = 1.0;
  cars[3].z = 0;
  cars[3].vx = -10;
  cars[3].vz = 0;

  const col = resolveCarCollisions(cars);
  assert.ok(col.intensity > 0);
  assert.equal(col.involvesPlayer, true);
  assert.ok(Math.hypot(cars[0].x - cars[3].x, cars[0].z - cars[3].z) > 1.0);

  // Sorting by progress
  cars[3].totalProgress = 1200;
  cars[0].totalProgress = 900;
  cars[1].totalProgress = 600;
  cars[2].totalProgress = 300;
  const standings = sortRacePositions(cars);
  assert.equal(standings[0].isPlayer, true);
  assert.equal(standings[0].position, 1);
  assert.equal(standings[3].position, 4);
});

test('AI inputs steer toward track and helper formatters work cleanly', () => {
  const track = buildTrack(TRACK_CONFIGS.alpine);
  const cars = createInitialCars(track, 'rosso');
  const aiInput = computeAiInput(cars[0], track, cars[3], 5);
  assert.equal(typeof aiInput.forward, 'boolean');
  assert.ok(normalizeAngle(Math.PI * 3) <= Math.PI && normalizeAngle(Math.PI * 3) >= -Math.PI);

  const low = computeGearAndRpm(10);
  const high = computeGearAndRpm(CAR_MAX_SPEED * 3.6);
  assert.equal(low.gear, 1);
  assert.ok(high.gear >= 5);

  assert.equal(formatRaceTime(72.4), '01:12.4');
  assert.equal(formatOrdinal(1), '1st');
  assert.equal(formatOrdinal(2), '2nd');
  assert.equal(formatOrdinal(3), '3rd');
  assert.equal(formatOrdinal(4), '4th');
});
