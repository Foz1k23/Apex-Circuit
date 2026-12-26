import * as THREE from 'three';
import { BuiltTrack, terrainHeightAt } from './track';
import { ProceduralTexturePack } from './textures';
import {
  applyLeafTranslucencyShader,
  applyParallaxOcclusionShader,
  createGodRaysGroup,
  createRippleWaterMaterial,
  LeafShaderUniforms,
} from './shaders';

export interface BuiltWorld {
  group: THREE.Group;
  boostPadMeshes: THREE.Mesh[];
  waterMesh: THREE.Mesh | null;
  waterMat: THREE.ShaderMaterial | null;
  godRaysMat: THREE.ShaderMaterial;
  leafUniforms: LeafShaderUniforms | null;
  roadMat: THREE.MeshStandardMaterial;
  terrainMat: THREE.MeshStandardMaterial;
  rockMat: THREE.MeshStandardMaterial;
  sunDir: THREE.Vector3;
  csmMaterials: THREE.Material[];
  dispose: () => void;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Counter-clockwise upward-facing ribbon BufferGeometry (+Y normals) */
function buildRibbonGeometry(
  track: BuiltTrack,
  leftOffset: number,
  rightOffset: number,
  yOffset: number,
  uvRepeatPerMeter: number,
  onlyCurbs = false,
  curbSide: -1 | 1 | 0 = 0
): THREE.BufferGeometry {
  const { samples, totalLength } = track;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const vCoord = (i === n ? totalLength : s.s) * uvRepeatPerMeter;
    const lx = s.position.x + s.right.x * leftOffset;
    const ly = s.position.y + yOffset;
    const lz = s.position.z + s.right.z * leftOffset;
    const rx = s.position.x + s.right.x * rightOffset;
    const ry = s.position.y + yOffset;
    const rz = s.position.z + s.right.z * rightOffset;

    positions.push(lx, ly, lz, rx, ry, rz);
    uvs.push(0, vCoord, 1, vCoord);
  }

  for (let i = 0; i < n; i++) {
    if (onlyCurbs) {
      const a = samples[i];
      const b = samples[(i + 1) % n];
      const active =
        a.isCurbZone &&
        b.isCurbZone &&
        (curbSide === 0 || Math.sign(a.curvature) === -curbSide || Math.abs(a.curvature) > 0.015);
      if (!active) continue;
    }
    const base = i * 2;
    indices.push(base, base + 1, base + 2);
    indices.push(base + 1, base + 3, base + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildBarrierWallGeometry(
  track: BuiltTrack,
  offset: number,
  height: number,
  faceInward: boolean
): THREE.BufferGeometry {
  const { samples, totalLength } = track;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const x = s.position.x + s.right.x * offset;
    const z = s.position.z + s.right.z * offset;
    const yBottom = s.position.y - 0.1;
    const yTop = s.position.y + height;
    const vCoord = (i === n ? totalLength : s.s) * 0.1;

    positions.push(x, yBottom, z, x, yTop, z);
    uvs.push(vCoord, 0, vCoord, 1);
  }

  for (let i = 0; i < n; i++) {
    const base = i * 2;
    if (faceInward) {
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    } else {
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildWorldScene(
  track: BuiltTrack,
  textures: ProceduralTexturePack
): BuiltWorld {
  const group = new THREE.Group();
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const csmMaterials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T, useCsm = false): T => {
    ownedMats.push(m);
    if (useCsm) csmMaterials.push(m);
    return m;
  };

  const rand = mulberry32(track.config.id === 'riviera' ? 104729 : 882377);
  const { config } = track;
  const halfRoad = config.roadWidth * 0.5;
  const barrierOffset = halfRoad + config.runoffWidth;

  const sunDir = new THREE.Vector3(
    Math.cos(THREE.MathUtils.degToRad(config.sunElevation)) *
      Math.cos(THREE.MathUtils.degToRad(config.sunAzimuth)),
    Math.sin(THREE.MathUtils.degToRad(config.sunElevation)),
    Math.cos(THREE.MathUtils.degToRad(config.sunElevation)) *
      Math.sin(THREE.MathUtils.degToRad(config.sunAzimuth))
  ).normalize();

  // 1. Procedural Gradient Sky Dome matching horizon fog
  const skyGeo = trackGeo(new THREE.SphereGeometry(520, 32, 20));
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(config.skyTopColor) },
        horizonColor: { value: new THREE.Color(config.skyHorizonColor) },
        sunColor: { value: new THREE.Color('#fff2cf') },
        sunDir: { value: sunDir.clone() },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.55));
          float sunDot = max(dot(dir, sunDir), 0.0);
          col += sunColor * pow(sunDot, 680.0) * 1.1;
          col += sunColor * pow(sunDot, 18.0) * 0.14;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  group.add(new THREE.Mesh(skyGeo, skyMat));

  // 2. Photoscanned Asphalt Road Ribbon + Parallax Occlusion Mapping (POM)
  const roadGeo = trackGeo(buildRibbonGeometry(track, -halfRoad, halfRoad, 0.0, 0.055));
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltPhotoMap ?? textures.asphaltMap,
      bumpMap: textures.asphaltBumpMap,
      bumpScale: 0.09,
      roughnessMap: textures.asphaltRoughnessMap,
      roughness: 0.86,
      metalness: 0.06,
    }),
    true
  );
  applyParallaxOcclusionShader(roadMat, textures.asphaltHeightMap, 0.036);
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Crisp lane markings decal ribbon layered just above POM asphalt
  const markingsGeo = trackGeo(buildRibbonGeometry(track, -halfRoad, halfRoad, 0.014, 0.045));
  const markingsMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.laneMarkingsMap,
      transparent: true,
      roughness: 0.72,
      metalness: 0.02,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const markingsMesh = new THREE.Mesh(markingsGeo, markingsMat);
  markingsMesh.receiveShadow = true;
  group.add(markingsMesh);

  // 3. Gravel / Grass Runoff Shoulders flanking road
  const runoffMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: config.id === 'riviera' ? 0xb5aa92 : 0x8f9694,
      roughness: 0.94,
      metalness: 0.02,
    }),
    true
  );
  const leftRunoff = new THREE.Mesh(
    trackGeo(buildRibbonGeometry(track, -barrierOffset, -halfRoad, -0.04, 0.05)),
    runoffMat
  );
  const rightRunoff = new THREE.Mesh(
    trackGeo(buildRibbonGeometry(track, halfRoad, barrierOffset, -0.04, 0.05)),
    runoffMat
  );
  leftRunoff.receiveShadow = true;
  rightRunoff.receiveShadow = true;
  group.add(leftRunoff, rightRunoff);

  // 4. Red & White FIA Apex Curbs
  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.curbMap,
      roughness: 0.72,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    true
  );
  const leftCurb = new THREE.Mesh(
    trackGeo(buildRibbonGeometry(track, -halfRoad - 1.25, -halfRoad + 0.15, 0.03, 0.22, true, -1)),
    curbMat
  );
  const rightCurb = new THREE.Mesh(
    trackGeo(buildRibbonGeometry(track, halfRoad - 0.15, halfRoad + 1.25, 0.03, 0.22, true, 1)),
    curbMat
  );
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  group.add(leftCurb, rightCurb);

  // 5. Metallic Armco Guardrails
  const railMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd0d7de,
      metalness: 0.78,
      roughness: 0.32,
      side: THREE.DoubleSide,
    }),
    true
  );
  const railBaseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c646d,
      metalness: 0.2,
      roughness: 0.85,
      side: THREE.DoubleSide,
    }),
    true
  );
  group.add(
    new THREE.Mesh(trackGeo(buildBarrierWallGeometry(track, -barrierOffset, 0.52, true)), railBaseMat),
    new THREE.Mesh(trackGeo(buildBarrierWallGeometry(track, barrierOffset, 0.52, false)), railBaseMat),
    new THREE.Mesh(
      trackGeo(buildBarrierWallGeometry(track, -barrierOffset + 0.08, 1.05, true)),
      railMat
    ),
    new THREE.Mesh(
      trackGeo(buildBarrierWallGeometry(track, barrierOffset - 0.08, 1.05, false)),
      railMat
    )
  );

  // Instanced guardrail posts
  const postStep = 4;
  const postCount = Math.floor(track.samples.length / postStep) * 2;
  const postGeo = trackGeo(new THREE.BoxGeometry(0.18, 1.15, 0.18));
  const postMesh = new THREE.InstancedMesh(postGeo, railBaseMat, postCount);
  const dummy = new THREE.Object3D();
  let pIdx = 0;
  for (let i = 0; i < track.samples.length; i += postStep) {
    const s = track.samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      if (pIdx >= postCount) break;
      dummy.position.set(
        s.position.x + s.right.x * side * (barrierOffset + 0.08),
        s.position.y + 0.5,
        s.position.z + s.right.z * side * (barrierOffset + 0.08)
      );
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMesh.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  postMesh.computeBoundingSphere();
  group.add(postMesh);

  // 6. Start / Finish Line Decal & Starting Grid Boxes
  const startSmp = track.samples[0];
  const startYaw = Math.atan2(startSmp.tangent.x, startSmp.tangent.z);
  const startLineGeo = trackGeo(new THREE.PlaneGeometry(config.roadWidth - 0.6, 3.6));
  startLineGeo.rotateX(-Math.PI / 2);
  const startLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.startLineMap,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const startLineMesh = new THREE.Mesh(startLineGeo, startLineMat);
  startLineMesh.position.set(startSmp.position.x, startSmp.position.y + 0.035, startSmp.position.z);
  startLineMesh.rotation.y = startYaw;
  group.add(startLineMesh);

  const gridBoxMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf1f5f9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const boxBarGeo = trackGeo(new THREE.PlaneGeometry(2.6, 0.24));
  boxBarGeo.rotateX(-Math.PI / 2);
  for (let slot = 0; slot < 4; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    const dist = 12 + row * 10 - 2.6;
    const s = ((track.totalLength - dist) % track.totalLength + track.totalLength) % track.totalLength;
    const smp = track.samples[Math.floor((s / track.totalLength) * track.samples.length) % track.samples.length];
    const lat = col === 0 ? -3.1 : 3.1;
    const bar = new THREE.Mesh(boxBarGeo, gridBoxMat);
    bar.position.set(smp.position.x + smp.right.x * lat, smp.position.y + 0.032, smp.position.z + smp.right.z * lat);
    bar.rotation.y = Math.atan2(smp.tangent.x, smp.tangent.z);
    group.add(bar);
  }

  // 7. Start/Finish Gantry Arch
  const gantry = new THREE.Group();
  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2f3a47, metalness: 0.84, roughness: 0.28 }),
    true
  );
  const bannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.gantryBannerMap,
      roughness: 0.45,
      metalness: 0.15,
    })
  );
  const span = config.roadWidth + 7.4;
  const pylonGeo = trackGeo(new THREE.BoxGeometry(1.1, 10.6, 1.3));
  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(pylonGeo, steelMat);
    pylon.position.set(side * (span * 0.5), 5.3, 0);
    pylon.castShadow = true;
    gantry.add(pylon);
  }
  const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(span + 1.2, 2.3, 1.5)), steelMat);
  beam.position.set(0, 9.4, 0);
  beam.castShadow = true;
  gantry.add(beam);

  const bannerGeo = trackGeo(new THREE.PlaneGeometry(span - 0.8, 2.0));
  const bannerFront = new THREE.Mesh(bannerGeo, bannerMat);
  bannerFront.position.set(0, 9.4, 0.78);
  const bannerBack = new THREE.Mesh(bannerGeo, bannerMat);
  bannerBack.position.set(0, 9.4, -0.78);
  bannerBack.rotation.y = Math.PI;
  gantry.add(bannerFront, bannerBack);

  const podBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.8, 0.65, 0.42)), steelMat);
  podBox.position.set(0, 7.65, -0.5);
  gantry.add(podBox);
  const lensGeo = trackGeo(new THREE.CircleGeometry(0.18, 12));
  const lensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b0f0f,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    })
  );
  for (let i = -2; i <= 2; i++) {
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(i * 1.1, 7.65, -0.73);
    lens.rotation.y = Math.PI;
    gantry.add(lens);
  }
  gantry.position.set(startSmp.position.x, startSmp.position.y, startSmp.position.z);
  gantry.rotation.y = startYaw;
  group.add(gantry);

  // 8. Grandstand & Pit Garage Buildings
  const grandstand = new THREE.Group();
  const standBaseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd2da, roughness: 0.78, metalness: 0.08 }),
    true
  );
  const roofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.42, metalness: 0.35 }),
    true
  );
  const seatColors = [0xd93025, 0xf59e0b, 0x1d4ed8, 0xf1f5f9];
  const standLength = 52;
  for (let tier = 0; tier < 5; tier++) {
    const seatMat = trackMat(
      new THREE.MeshStandardMaterial({ color: seatColors[tier % seatColors.length], roughness: 0.65 })
    );
    const stepMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.0, 0.9, standLength)),
      tier === 0 ? standBaseMat : seatMat
    );
    stepMesh.position.set(tier * 1.9, 0.5 + tier * 1.05, 0);
    stepMesh.castShadow = true;
    stepMesh.receiveShadow = true;
    grandstand.add(stepMesh);
  }
  const backWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.8, 9.2, standLength)), standBaseMat);
  backWall.position.set(9.4, 4.6, 0);
  grandstand.add(backWall);
  const canopyRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.2, 0.45, standLength + 2)), roofMat);
  canopyRoof.position.set(4.0, 9.4, 0);
  canopyRoof.rotation.z = 0.09;
  canopyRoof.castShadow = true;
  grandstand.add(canopyRoof);

  const standSmp = track.samples[Math.floor(track.samples.length * 0.045)];
  const standYaw = Math.atan2(standSmp.tangent.x, standSmp.tangent.z);
  grandstand.position.set(
    standSmp.position.x + standSmp.right.x * (barrierOffset + 5.5),
    standSmp.position.y - 0.15,
    standSmp.position.z + standSmp.right.z * (barrierOffset + 5.5)
  );
  grandstand.rotation.y = standYaw + Math.PI;
  group.add(grandstand);

  const pitBuilding = new THREE.Group();
  const pitBayMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 }));
  const pitStripeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe85d04, roughness: 0.45 }));
  const pitMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.2, 4.4, 42)), standBaseMat);
  pitMain.position.y = 2.2;
  pitMain.castShadow = true;
  pitMain.receiveShadow = true;
  pitBuilding.add(pitMain);
  const pitTrimBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.36, 0.42, 42.16)), pitBayMat);
  pitTrimBand.position.y = 3.2;
  pitBuilding.add(pitTrimBand);
  const pitOverhang = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.6, 0.55, 44)), roofMat);
  pitOverhang.position.set(1.0, 4.5, 0);
  pitOverhang.castShadow = true;
  pitBuilding.add(pitOverhang);
  const pitFascia = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.45, 44)), pitStripeMat);
  pitFascia.position.set(5.82, 4.5, 0);
  pitBuilding.add(pitFascia);
  const bayGeo = trackGeo(new THREE.BoxGeometry(0.25, 2.7, 5.2));
  for (let b = -2; b <= 2; b++) {
    const bay = new THREE.Mesh(bayGeo, pitBayMat);
    bay.position.set(3.62, 1.35, b * 7.6);
    pitBuilding.add(bay);
  }
  pitBuilding.position.set(
    standSmp.position.x - standSmp.right.x * (barrierOffset + 8.5),
    standSmp.position.y - 0.1,
    standSmp.position.z - standSmp.right.z * (barrierOffset + 8.5)
  );
  pitBuilding.rotation.y = standYaw + Math.PI;
  group.add(pitBuilding);

  // 9. Boost Pads embedded flush along straights
  const boostPadMeshes: THREE.Mesh[] = [];
  const boostGeo = trackGeo(new THREE.PlaneGeometry(4.4, 7.6));
  boostGeo.rotateX(-Math.PI / 2);
  const boostMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: textures.boostPadMap,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  for (const pad of track.boostPads) {
    const mesh = new THREE.Mesh(boostGeo, boostMat);
    mesh.position.set(pad.position.x, pad.position.y + 0.04, pad.position.z);
    mesh.rotation.y = Math.atan2(pad.tangent.x, pad.tangent.z);
    group.add(mesh);
    boostPadMeshes.push(mesh);
  }

  // 10. Corner Chevron Warning Signs
  const chevronGeo = trackGeo(new THREE.PlaneGeometry(3.4, 1.7));
  const chevronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.chevronSignMap,
      roughness: 0.45,
      emissive: 0x3b2300,
      emissiveIntensity: 0.3,
    })
  );
  const signPostGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 2.2, 6));
  for (let i = 0; i < track.samples.length; i += 6) {
    const s = track.samples[i];
    if (Math.abs(s.curvature) > 0.0155) {
      const outsideSide = s.curvature > 0 ? -1 : 1;
      const sx = s.position.x + s.right.x * outsideSide * (barrierOffset + 1.0);
      const sz = s.position.z + s.right.z * outsideSide * (barrierOffset + 1.0);
      const signGroup = new THREE.Group();
      const post = new THREE.Mesh(signPostGeo, railBaseMat);
      post.position.y = 1.1;
      const board = new THREE.Mesh(chevronGeo, chevronMat);
      board.position.y = 2.15;
      board.rotation.y = Math.PI;
      signGroup.add(post, board);
      signGroup.position.set(sx, s.position.y, sz);
      signGroup.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
      group.add(signGroup);
    }
  }

  // 11. Rolling Terrain with Photoscanned Grass Texture
  const terrainSize = 760;
  const segs = 76;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs));
  terrainGeo.rotateX(-Math.PI / 2);
  const cx = (track.bounds.minX + track.bounds.maxX) * 0.5;
  const cz = (track.bounds.minZ + track.bounds.maxZ) * 0.5;
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + cx;
    const wz = posAttr.getZ(i) + cz;
    const wy = terrainHeightAt(track, wx, wz);
    posAttr.setXYZ(i, wx, wy, wz);
    if (config.id === 'riviera' && wy < -1.8) {
      cTmp.setHex(0xdfd0b4);
    } else if (wy > 16) {
      cTmp.setHex(config.id === 'alpine' ? 0xa3aab2 : 0xb0aa9d);
    } else {
      cTmp.setHex(0xeaf0e6);
    }
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures.groundPhotoMap ?? textures.groundMap,
      roughness: 0.96,
      metalness: 0.0,
    }),
    true
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 12. Ripple Simulation Water Shader (full coastal bay on Riviera + reflecting paddock pool on Alpine)
  const waterMat = trackMat(
    createRippleWaterMaterial(
      sunDir,
      config.fogColor,
      config.hasWater ? '#1b89b2' : '#247fa6',
      config.hasWater ? '#0a3a63' : '#0f4968'
    )
  );
  let waterMesh: THREE.Mesh;
  if (config.hasWater) {
    const waterGeo = trackGeo(new THREE.PlaneGeometry(980, 980, 64, 64));
    waterGeo.rotateX(-Math.PI / 2);
    waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(cx, config.waterLevel, cz);
    group.add(waterMesh);
  } else {
    // Scenic Alpine reflecting pool right alongside the start straightaway
    const poolGeo = trackGeo(new THREE.PlaneGeometry(24, 34, 24, 24));
    poolGeo.rotateX(-Math.PI / 2);
    waterMesh = new THREE.Mesh(poolGeo, waterMat);
    waterMesh.position.set(
      startSmp.position.x - startSmp.right.x * (barrierOffset + 22),
      startSmp.position.y + 0.08,
      startSmp.position.z - startSmp.right.z * (barrierOffset + 22) - 24
    );
    group.add(waterMesh);
  }

  // 13. Instanced Composite Trees with Leaf Translucency + Wind Sway Shader
  const treeCandidates: { x: number; y: number; z: number; scale: number }[] = [];
  for (let i = 0; i < 240; i++) {
    const wx = cx + (rand() - 0.5) * 440;
    const wz = cz + (rand() - 0.5) * 440;
    const wy = terrainHeightAt(track, wx, wz);
    if (config.hasWater && wy < config.waterLevel + 1.5) continue;

    let tooClose = false;
    for (let j = 0; j < track.samples.length; j += 3) {
      const sp = track.samples[j].position;
      if (Math.hypot(wx - sp.x, wz - sp.z) < barrierOffset + 12) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    treeCandidates.push({ x: wx, y: wy, z: wz, scale: 0.85 + rand() * 0.45 });
  }

  let leafUniforms: LeafShaderUniforms | null = null;
  if (treeCandidates.length > 0) {
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 3.0, 6));
    trunkGeo.translate(0, 1.5, 0);
    const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.92 }), true);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCandidates.length);

    const isRiviera = config.id === 'riviera';
    const foliageLowerGeo = trackGeo(
      isRiviera ? new THREE.ConeGeometry(1.7, 7.6, 7) : new THREE.ConeGeometry(2.8, 5.4, 7)
    );
    foliageLowerGeo.translate(0, isRiviera ? 5.6 : 4.2, 0);
    const foliageUpperGeo = trackGeo(
      isRiviera ? new THREE.ConeGeometry(1.15, 5.2, 7) : new THREE.ConeGeometry(2.0, 4.6, 7)
    );
    foliageUpperGeo.translate(0, isRiviera ? 8.2 : 6.6, 0);

    const foliageMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.0 }),
      true
    );
    leafUniforms = applyLeafTranslucencyShader(foliageMat, sunDir);

    const foliageLower = new THREE.InstancedMesh(foliageLowerGeo, foliageMat, treeCandidates.length);
    const foliageUpper = new THREE.InstancedMesh(foliageUpperGeo, foliageMat, treeCandidates.length);

    const color = new THREE.Color();
    treeCandidates.forEach((tc, idx) => {
      dummy.position.set(tc.x, tc.y - 0.15, tc.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(tc.scale, tc.scale * (0.9 + rand() * 0.25), tc.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);
      foliageLower.setMatrixAt(idx, dummy.matrix);
      foliageUpper.setMatrixAt(idx, dummy.matrix);

      const tintShift = (rand() - 0.5) * 0.06;
      if (isRiviera) {
        color.setHSL(0.28 + tintShift * 0.45, 0.44, 0.18 + tintShift * 0.4);
      } else {
        color.setHSL(0.35 + tintShift * 0.35, 0.42, 0.15 + tintShift * 0.4);
      }
      foliageLower.setColorAt(idx, color);
      foliageUpper.setColorAt(idx, color.clone().multiplyScalar(1.12));
    });
    trunks.computeBoundingSphere();
    foliageLower.computeBoundingSphere();
    foliageUpper.computeBoundingSphere();
    group.add(trunks, foliageLower, foliageUpper);
  }

  // 14. Instanced Limestone/Granite Boulders using Photoscanned Rock Texture
  const rockCount = 52;
  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(2.6, 1));
  const rockMatParams: THREE.MeshStandardMaterialParameters = {
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  };
  if (textures.rockPhotoMap) {
    rockMatParams.map = textures.rockPhotoMap;
  }
  const rockMat = trackMat(new THREE.MeshStandardMaterial(rockMatParams), true);
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  let rPlaced = 0;
  for (let attempt = 0; attempt < 240 && rPlaced < rockCount; attempt++) {
    const wx = cx + (rand() - 0.5) * 420;
    const wz = cz + (rand() - 0.5) * 420;
    const wy = terrainHeightAt(track, wx, wz);
    if (config.hasWater && wy < config.waterLevel + 0.5) continue;
    let clear = true;
    for (let j = 0; j < track.samples.length; j += 4) {
      const sp = track.samples[j].position;
      if (Math.hypot(wx - sp.x, wz - sp.z) < barrierOffset + 14) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;
    const sc = 0.7 + rand() * 1.65;
    dummy.position.set(wx, wy + sc * 0.45, wz);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    dummy.scale.set(sc * (0.9 + rand() * 0.35), sc * (0.65 + rand() * 0.3), sc);
    dummy.updateMatrix();
    rocks.setMatrixAt(rPlaced, dummy.matrix);
    const shade = 0.78 + rand() * 0.22;
    rocks.setColorAt(rPlaced, new THREE.Color(shade, shade * 0.98, shade * 0.95));
    rPlaced++;
  }
  rocks.count = rPlaced;
  rocks.computeBoundingSphere();
  group.add(rocks);

  // 15. Volumetric Crepuscular God Rays streaming across the start gantry & hills
  const { group: godRaysGroup, material: godRaysMat } = createGodRaysGroup(
    new THREE.Vector3(startSmp.position.x, startSmp.position.y, startSmp.position.z),
    sunDir
  );
  group.add(godRaysGroup);

  return {
    group,
    boostPadMeshes,
    waterMesh,
    waterMat,
    godRaysMat,
    leafUniforms,
    roadMat,
    terrainMat,
    rockMat,
    sunDir,
    csmMaterials,
    dispose: () => {
      ownedGeos.forEach((g) => g.dispose());
      ownedMats.forEach((m) => m.dispose());
    },
  };
}
