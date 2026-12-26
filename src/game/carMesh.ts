import * as THREE from 'three';
import { CarState, LiveryConfig } from './types';
import { applyClearcoatFlakeShader, createHeatHazeMaterial, FlakeShaderUniforms } from './shaders';

export interface CarMeshRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontWheelPivots: THREE.Group[];
  wheelMeshes: THREE.Group[];
  brakeLightMat: THREE.MeshStandardMaterial;
  caliperMat: THREE.MeshStandardMaterial;
  flameMeshes: THREE.Mesh[];
  heatHazeMat: THREE.ShaderMaterial;
  heatHazeMeshes: THREE.Mesh[];
  motionBlurStreaks: THREE.Mesh[];
  wheelBlurMats: THREE.MeshBasicMaterial[];
  flakeUniforms: FlakeShaderUniforms;
  reflectiveMaterials: THREE.MeshStandardMaterial[];
  dispose: () => void;
}

/**
 * Detailed deep-dish 10-spoke forged alloy racing wheel with cross-drilled
 * carbon-ceramic brake disc, 6-piston brake caliper, and radial motion-blur ring.
 */
function buildDetailedWheelGroup(
  tireMat: THREE.Material,
  sidewallMat: THREE.Material,
  rimMat: THREE.Material,
  rotorMat: THREE.Material,
  caliperMat: THREE.Material,
  blurMat: THREE.MeshBasicMaterial,
  isRear: boolean
): { wheel: THREE.Group; caliper: THREE.Mesh } {
  const wheel = new THREE.Group();
  const radius = isRear ? 0.41 : 0.37;
  const width = isRear ? 0.48 : 0.36;

  // Outer slick tire tread cylinder
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  wheel.add(tire);

  // Subtle tire shoulder rings (classic P-Zero sidewall banding!)
  const ringGeo = new THREE.TorusGeometry(radius * 0.8, 0.022, 8, 24);
  ringGeo.rotateY(Math.PI / 2);
  for (const side of [-1, 1]) {
    const ring = new THREE.Mesh(ringGeo, sidewallMat);
    ring.position.x = side * (width * 0.49);
    wheel.add(ring);
  }

  // Deep-dish inner rim barrel
  const barrelGeo = new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width + 0.015, 20);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, rimMat);
  wheel.add(barrel);

  // 10 forged alloy spokes (5 intersecting bars)
  const spokeGeo = new THREE.BoxGeometry(width + 0.036, radius * 1.24, 0.045);
  for (let s = 0; s < 5; s++) {
    const sp = new THREE.Mesh(spokeGeo, rimMat);
    sp.rotation.x = (s * Math.PI) / 5;
    wheel.add(sp);
  }

  // High-speed translucent radial wheel motion-blur disc overlay
  const blurGeo = new THREE.RingGeometry(radius * 0.25, radius * 0.64, 24);
  blurGeo.rotateY(Math.PI / 2);
  for (const side of [-1, 1]) {
    const blurDisc = new THREE.Mesh(blurGeo, blurMat);
    blurDisc.position.x = side * (width * 0.515);
    wheel.add(blurDisc);
  }

  // Center-lock wheel nut
  const nutGeo = new THREE.CylinderGeometry(radius * 0.14, radius * 0.16, width + 0.06, 8);
  nutGeo.rotateZ(Math.PI / 2);
  const nut = new THREE.Mesh(nutGeo, caliperMat);
  wheel.add(nut);

  // Carbon-ceramic brake rotor hidden slightly inward
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, 0.06, 18);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = 0;
  wheel.add(rotor);

  // Stationary caliper returned separately so it doesn't spin with wheel
  const caliperGeo = new THREE.BoxGeometry(0.16, radius * 0.34, radius * 0.24);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(0, radius * 0.22, -radius * 0.28);

  return { wheel, caliper };
}

/**
 * 1. Detailed New Car (24+ Part LMP1 / Hypercar GT Hybrid):
 * Sculpted extruded monocoque, raised wheel fenders, front splitter + twin canards,
 * sidepod undercut tunnels + louvers, roof snorkel + dorsal shark fin, swan-neck dual-element
 * rear wing, rear aero diffuser strakes, wing mirrors, steering wheel + driver helmet w/ visor,
 * quad-LED headlights, 10-spoke wheels w/ brakes & wishbones, burnt titanium exhausts,
 * Clearcoat Flake Shader, Heat Haze shimmer cones, and Per-Object Motion Blur ghost streaks.
 */
export function createCarMesh(
  livery: LiveryConfig,
  contactShadowMap: THREE.Texture
): CarMeshRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const ownedMaterials: THREE.Material[] = [];
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const reflectiveMaterials: THREE.MeshStandardMaterial[] = [];

  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g);
    return g;
  };

  // Clearcoat Flake Shader car paint (high metalness + clearcoat + micro-flake sparkle!)
  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.bodyHex),
      metalness: 0.72,
      roughness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.35,
    })
  );
  const flakeUniforms = applyClearcoatFlakeShader(paintMat, livery.accentHex);
  reflectiveMaterials.push(paintMat);

  const stripeMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.stripeHex),
      metalness: 0.35,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    })
  );
  reflectiveMaterials.push(stripeMat);

  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(livery.accentHex),
      metalness: 0.45,
      roughness: 0.3,
    })
  );
  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161b22,
      metalness: 0.28,
      roughness: 0.54,
    })
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0a1420,
      metalness: 0.35,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.6,
    })
  );
  reflectiveMaterials.push(glassMat);

  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x17191c, metalness: 0.04, roughness: 0.9 })
  );
  const sidewallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: new THREE.Color(livery.accentHex), roughness: 0.65 })
  );
  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4dbe3,
      metalness: 0.94,
      roughness: 0.16,
      envMapIntensity: 1.45,
    })
  );
  reflectiveMaterials.push(rimMat);

  const rotorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.72, roughness: 0.42 })
  );
  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(livery.caliperHex),
      emissive: 0x330a00,
      emissiveIntensity: 0.15,
      metalness: 0.45,
      roughness: 0.3,
    })
  );
  const helmetMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(livery.helmetHex),
      metalness: 0.42,
      roughness: 0.14,
      clearcoat: 1.0,
    })
  );
  const visorMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      metalness: 0.95,
      roughness: 0.06,
      iridescence: 1.0,
    })
  );
  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff5d6,
      emissiveIntensity: 2.2,
      roughness: 0.12,
    })
  );
  const brakeLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8b1515,
      emissive: 0xff1e12,
      emissiveIntensity: 0.95,
      roughness: 0.22,
    })
  );
  const exhaustMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b7280,
      metalness: 0.95,
      roughness: 0.2,
    })
  );
  const burntTipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      metalness: 0.9,
      roughness: 0.22,
    })
  );
  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const heatHazeMat = trackMat(createHeatHazeMaterial());

  // Soft radial contact shadow plane grounded beneath chassis
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(3.45, 5.75));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    })
  );
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.y = 0.04;
  root.add(shadowDisc);

  // 1. Sculpted Central Monocoque Tub (sleeker LMP1 nose-to-tail profile)
  const monoShape = new THREE.Shape();
  monoShape.moveTo(-2.22, 0.26);
  monoShape.lineTo(-2.34, 0.68);
  monoShape.lineTo(-1.72, 0.86);
  monoShape.lineTo(-0.92, 1.02);
  monoShape.lineTo(-0.18, 1.05);
  monoShape.lineTo(0.88, 0.72);
  monoShape.lineTo(2.08, 0.42);
  monoShape.lineTo(2.28, 0.24);
  monoShape.lineTo(-2.22, 0.24);
  monoShape.closePath();

  const monoGeo = trackGeo(
    new THREE.ExtrudeGeometry(monoShape, {
      depth: 1.08,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.08,
      bevelSegments: 3,
    })
  );
  monoGeo.translate(0, 0, -0.54);
  monoGeo.rotateY(-Math.PI / 2);
  const monoMesh = new THREE.Mesh(monoGeo, paintMat);
  monoMesh.castShadow = true;
  monoMesh.receiveShadow = true;
  bodyGroup.add(monoMesh);

  // 2. Sculpted Raised Wheel Arch Fenders (front & rear aero blisters!)
  const frontFenderShape = new THREE.Shape();
  frontFenderShape.moveTo(0.65, 0.26);
  frontFenderShape.quadraticCurveTo(1.42, 1.06, 2.15, 0.46);
  frontFenderShape.lineTo(2.18, 0.26);
  frontFenderShape.closePath();
  const frontFenderGeo = trackGeo(
    new THREE.ExtrudeGeometry(frontFenderShape, {
      depth: 0.44,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.06,
      bevelSegments: 3,
    })
  );
  frontFenderGeo.translate(0, 0, -0.22);
  frontFenderGeo.rotateY(-Math.PI / 2);

  const rearFenderShape = new THREE.Shape();
  rearFenderShape.moveTo(-2.24, 0.28);
  rearFenderShape.quadraticCurveTo(-1.38, 1.12, -0.58, 0.72);
  rearFenderShape.lineTo(-0.58, 0.26);
  rearFenderShape.closePath();
  const rearFenderGeo = trackGeo(
    new THREE.ExtrudeGeometry(rearFenderShape, {
      depth: 0.48,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 3,
    })
  );
  rearFenderGeo.translate(0, 0, -0.24);
  rearFenderGeo.rotateY(-Math.PI / 2);

  for (const side of [-1, 1]) {
    const fFend = new THREE.Mesh(frontFenderGeo, paintMat);
    fFend.position.x = side * 0.9;
    fFend.castShadow = true;
    bodyGroup.add(fFend);

    const rFend = new THREE.Mesh(rearFenderGeo, paintMat);
    rFend.position.x = side * 0.94;
    rFend.castShadow = true;
    bodyGroup.add(rFend);

    // Slatted louver cooling vents atop front fenders
    for (let lv = 0; lv < 3; lv++) {
      const vent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.035, 0.09)), carbonMat);
      vent.position.set(side * 0.9, 0.78 - lv * 0.025, 1.54 - lv * 0.16);
      vent.rotation.x = 0.28;
      bodyGroup.add(vent);
    }
  }

  // 3. Center Racing Livery Stripe
  const stripeGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.04, 3.6));
  const stripeMesh = new THREE.Mesh(stripeGeo, stripeMat);
  stripeMesh.position.set(0, 0.85, 0.35);
  stripeMesh.rotation.x = 0.14;
  bodyGroup.add(stripeMesh);

  // 4. Lower Carbon Venturi Underbody Floor & Side Skirts
  const floorGeo = trackGeo(new THREE.BoxGeometry(2.14, 0.1, 4.66));
  const floorMesh = new THREE.Mesh(floorGeo, carbonMat);
  floorMesh.position.set(0, 0.22, 0.04);
  floorMesh.castShadow = true;
  bodyGroup.add(floorMesh);

  // Front Splitter & Twin Dive-Plane Canards
  const splitter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.3, 0.07, 0.56)), carbonMat);
  splitter.position.set(0, 0.2, 2.34);
  bodyGroup.add(splitter);
  const splitterLip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.32, 0.035, 0.12)), accentMat);
  splitterLip.position.set(0, 0.23, 2.58);
  bodyGroup.add(splitterLip);

  const canardGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.04, 0.34));
  for (const side of [-1, 1]) {
    const canard = new THREE.Mesh(canardGeo, carbonMat);
    canard.position.set(side * 1.16, 0.36, 2.08);
    canard.rotation.set(0.26, side * 0.22, side * 0.38);
    bodyGroup.add(canard);
  }

  // 5. Undercut Sidepods & Dark Radiator Intakes
  const podGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.36, 1.8));
  const intakeGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.24, 0.16));
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(podGeo, paintMat);
    pod.position.set(side * 0.94, 0.48, -0.15);
    pod.castShadow = true;
    bodyGroup.add(pod);

    const intake = new THREE.Mesh(intakeGeo, carbonMat);
    intake.position.set(side * 0.94, 0.48, 0.72);
    bodyGroup.add(intake);

    // Side aero wing mirror on stalk
    const stalk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.045, 0.08)), carbonMat);
    stalk.position.set(side * 0.72, 0.88, 0.42);
    stalk.rotation.z = side * 0.25;
    bodyGroup.add(stalk);

    const mirror = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.1, 0.14)), paintMat);
    mirror.position.set(side * 0.88, 0.92, 0.42);
    bodyGroup.add(mirror);
  }

  // 6. Teardrop Bubble Cockpit Canopy + Interior Driver Helmet & Visor
  const canopyGeo = trackGeo(new THREE.SphereGeometry(0.64, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56));
  canopyGeo.scale(0.92, 0.72, 1.65);
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.position.set(0, 0.92, -0.08);
  canopy.castShadow = true;
  bodyGroup.add(canopy);

  const helmet = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.18, 12, 12)), helmetMat);
  helmet.position.set(0, 1.06, -0.08);
  bodyGroup.add(helmet);

  const visor = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.185, 12, 10, -0.9, 1.8, 1.05, 0.6)),
    visorMat
  );
  visor.position.set(0, 1.06, -0.08);
  bodyGroup.add(visor);

  // 7. Overhead Roof Air-Scoop Snorkel & Central Dorsal Shark Fin!
  const scoop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.28, 0.72)), paintMat);
  scoop.position.set(0, 1.32, -0.62);
  bodyGroup.add(scoop);
  const scoopMouth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 0.18, 0.12)), carbonMat);
  scoopMouth.position.set(0, 1.34, -0.25);
  bodyGroup.add(scoopMouth);

  const finShape = new THREE.Shape();
  finShape.moveTo(-0.55, 1.24);
  finShape.lineTo(-1.82, 1.18);
  finShape.lineTo(-1.92, 0.88);
  finShape.lineTo(-0.55, 0.92);
  finShape.closePath();
  const finGeo = trackGeo(new THREE.ExtrudeGeometry(finShape, { depth: 0.05, bevelEnabled: false }));
  finGeo.translate(0, 0, -0.025);
  finGeo.rotateY(-Math.PI / 2);
  const sharkFin = new THREE.Mesh(finGeo, accentMat);
  sharkFin.castShadow = true;
  bodyGroup.add(sharkFin);

  // 8. Swan-Neck Dual-Element Carbon Rear Wing & Sculpted Endplates
  const mainPlane = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.26, 0.075, 0.48)), carbonMat);
  mainPlane.position.set(0, 1.28, -2.14);
  mainPlane.rotation.x = 0.2;
  mainPlane.castShadow = true;
  bodyGroup.add(mainPlane);

  const drsFlap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.24, 0.05, 0.24)), accentMat);
  drsFlap.position.set(0, 1.38, -2.34);
  drsFlap.rotation.x = 0.36;
  bodyGroup.add(drsFlap);

  const swanGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.56, 0.26));
  const endplateGeo = trackGeo(new THREE.BoxGeometry(0.065, 0.56, 0.72));
  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(swanGeo, carbonMat);
    pylon.position.set(side * 0.34, 1.05, -2.02);
    bodyGroup.add(pylon);

    const endplate = new THREE.Mesh(endplateGeo, paintMat);
    endplate.position.set(side * 1.14, 1.22, -2.16);
    bodyGroup.add(endplate);
  }

  // 9. Rear Venturi Diffuser with 4 Vertical Aero Strakes
  const diffBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.76, 0.14, 0.48)), carbonMat);
  diffBase.position.set(0, 0.26, -2.26);
  diffBase.rotation.x = -0.22;
  bodyGroup.add(diffBase);
  const strakeGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.24, 0.48));
  for (const sx of [-0.66, -0.24, 0.24, 0.66]) {
    const strake = new THREE.Mesh(strakeGeo, carbonMat);
    strake.position.set(sx, 0.32, -2.28);
    bodyGroup.add(strake);
  }

  // 10. Quad-LED Projector Headlights & Full-Width Rear Blade Tail Light + Rain Light
  const hlGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.08, 0.12));
  for (const side of [-1, 1]) {
    for (const dx of [-0.12, 0.1]) {
      const hl = new THREE.Mesh(hlGeo, headlightMat);
      hl.position.set(side * 0.88 + dx * side, 0.64, 2.04);
      hl.rotation.y = side * -0.18;
      bodyGroup.add(hl);
    }
  }

  const tailStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.92, 0.08, 0.08)), brakeLightMat);
  tailStrip.position.set(0, 0.68, -2.38);
  bodyGroup.add(tailStrip);
  const rainLight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.2, 0.09)), brakeLightMat);
  rainLight.position.set(0, 0.38, -2.39);
  bodyGroup.add(rainLight);

  // 11. Burnt-Tip Titanium Dual Exhausts, Boost Flames & Heat Haze Distortion Cones
  const exGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 0.32, 14));
  exGeo.rotateX(Math.PI / 2);
  const tipGeo = trackGeo(new THREE.TorusGeometry(0.085, 0.014, 8, 16));
  const flameGeo = trackGeo(new THREE.ConeGeometry(0.12, 1.15, 10));
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.58);
  const hazeGeo = trackGeo(new THREE.PlaneGeometry(0.55, 1.85, 4, 8));
  hazeGeo.rotateX(Math.PI / 2);
  hazeGeo.translate(0, 0, -0.92);

  const flameMeshes: THREE.Mesh[] = [];
  const heatHazeMeshes: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const ex = new THREE.Mesh(exGeo, exhaustMat);
    ex.position.set(side * 0.38, 0.48, -2.32);
    bodyGroup.add(ex);

    const tip = new THREE.Mesh(tipGeo, burntTipMat);
    tip.position.set(side * 0.38, 0.48, -2.48);
    bodyGroup.add(tip);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(side * 0.38, 0.48, -2.46);
    flame.visible = false;
    bodyGroup.add(flame);
    flameMeshes.push(flame);

    // Volumetric Heat Haze shimmer trailing exhausts
    const haze = new THREE.Mesh(hazeGeo, heatHazeMat);
    haze.position.set(side * 0.38, 0.5, -2.52);
    bodyGroup.add(haze);
    heatHazeMeshes.push(haze);
  }

  // 12. Per-Object Motion Blur Streak Echo Fins (visible trailing wings/flanks at high speed)
  const streakMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(livery.bodyHex).lerp(new THREE.Color(0xffffff), 0.35),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const streakGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.06, 2.2));
  streakGeo.translate(0, 0, -1.1);
  const motionBlurStreaks: THREE.Mesh[] = [];
  for (const sx of [-1.14, 1.14]) {
    const streak = new THREE.Mesh(streakGeo, streakMat);
    streak.position.set(sx, 1.24, -2.32);
    bodyGroup.add(streak);
    motionBlurStreaks.push(streak);
  }

  // 13. Four Detailed 10-Spoke Wheels + Wishbone Suspension Arms + Stationary Brake Calipers
  const frontWheelPivots: THREE.Group[] = [];
  const wheelMeshes: THREE.Group[] = [];
  const wheelBlurMats: THREE.MeshBasicMaterial[] = [];

  const wheelSpecs = [
    { x: -1.06, y: 0.37, z: 1.44, isFront: true, isRear: false },
    { x: 1.06, y: 0.37, z: 1.44, isFront: true, isRear: false },
    { x: -1.1, y: 0.41, z: -1.4, isFront: false, isRear: true },
    { x: 1.1, y: 0.41, z: -1.4, isFront: false, isRear: true },
  ];

  const wishboneGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.05, 0.14));
  for (const spec of wheelSpecs) {
    const bMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    wheelBlurMats.push(bMat);

    const { wheel, caliper } = buildDetailedWheelGroup(
      tireMat,
      sidewallMat,
      rimMat,
      rotorMat,
      caliperMat,
      bMat,
      spec.isRear
    );
    wheelMeshes.push(wheel);

    // Suspension wishbone arm linking chassis to wheel hub
    const arm = new THREE.Mesh(wishboneGeo, carbonMat);
    arm.position.set(spec.x * 0.65, spec.y + 0.02, spec.z);
    root.add(arm);

    if (spec.isFront) {
      const pivot = new THREE.Group();
      pivot.position.set(spec.x, spec.y, spec.z);
      pivot.add(wheel, caliper);
      frontWheelPivots.push(pivot);
      root.add(pivot);
    } else {
      const mount = new THREE.Group();
      mount.position.set(spec.x, spec.y, spec.z);
      mount.add(wheel, caliper);
      root.add(mount);
    }
  }

  return {
    root,
    bodyGroup,
    frontWheelPivots,
    wheelMeshes,
    brakeLightMat,
    caliperMat,
    flameMeshes,
    heatHazeMat,
    heatHazeMeshes,
    motionBlurStreaks,
    wheelBlurMats,
    flakeUniforms,
    reflectiveMaterials,
    dispose: () => {
      ownedGeometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.geometry && !ownedGeometries.includes(obj.geometry)) {
          obj.geometry.dispose();
        }
      });
    },
  };
}

/** Sync detailed CarMeshRig to physics state + update dynamic shader uniforms */
export function syncCarMesh(rig: CarMeshRig, state: CarState, elapsed: number) {
  rig.root.position.set(state.x, state.y, state.z);
  rig.root.rotation.set(0, state.yaw - state.slipAngle * 0.25, 0);
  rig.bodyGroup.rotation.set(state.pitchTilt, 0, state.rollTilt);

  for (let i = 0; i < rig.frontWheelPivots.length; i++) {
    rig.frontWheelPivots[i].rotation.y = state.visualSteer;
  }
  for (let i = 0; i < rig.wheelMeshes.length; i++) {
    rig.wheelMeshes[i].rotation.x = state.wheelSpin;
  }

  rig.brakeLightMat.emissiveIntensity = state.isBraking ? 3.8 : 0.95;
  // Subtle brake caliper glow when hard braking from high speed
  const hotGlow = state.isBraking && state.speed > 18 ? 1.4 : 0.15;
  rig.caliperMat.emissiveIntensity = hotGlow;

  const speedNorm = Math.min(1, Math.abs(state.speed) / 66);

  // Flake shader sparkle time
  rig.flakeUniforms.uFlakeTime.value = elapsed;

  // Heat haze shimmer intensity behind exhausts
  rig.heatHazeMat.uniforms.uTime.value = elapsed;
  rig.heatHazeMat.uniforms.uIntensity.value = state.isBoosting ? 1.15 : 0.35 + speedNorm * 0.45;
  for (let i = 0; i < rig.heatHazeMeshes.length; i++) {
    rig.heatHazeMeshes[i].scale.set(1, 1, 0.75 + speedNorm * 0.85 + (state.isBoosting ? 0.5 : 0));
  }

  // Per-object velocity motion blur wing streaks & wheel blur discs
  const blurOpacity = Math.max(0, (speedNorm - 0.35) * 0.42 + (state.isBoosting ? 0.28 : 0));
  for (let i = 0; i < rig.motionBlurStreaks.length; i++) {
    const s = rig.motionBlurStreaks[i];
    const m = s.material as THREE.MeshBasicMaterial;
    m.opacity = blurOpacity;
    s.scale.set(1, 1, 0.45 + speedNorm * 1.4 + (state.isBoosting ? 0.75 : 0));
  }
  const wheelBlurAlpha = Math.max(0, (speedNorm - 0.22) * 0.46);
  for (let i = 0; i < rig.wheelBlurMats.length; i++) {
    rig.wheelBlurMats[i].opacity = wheelBlurAlpha;
  }

  // Nitro boost exhaust flame cones
  const showFlame = state.isBoosting && state.speed > 5;
  for (let i = 0; i < rig.flameMeshes.length; i++) {
    const fl = rig.flameMeshes[i];
    fl.visible = showFlame;
    if (showFlame) {
      const flicker = 0.82 + Math.sin(elapsed * 58 + i * 2.1) * 0.32;
      fl.scale.set(0.95, 0.95, flicker * 1.35);
    }
  }
}
