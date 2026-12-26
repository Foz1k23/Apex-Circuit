import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltPhotoMap: THREE.Texture | null;
  asphaltBumpMap: THREE.CanvasTexture;
  asphaltHeightMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  laneMarkingsMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  groundMap: THREE.CanvasTexture;
  groundPhotoMap: THREE.Texture | null;
  rockPhotoMap: THREE.Texture | null;
  startLineMap: THREE.CanvasTexture;
  boostPadMap: THREE.CanvasTexture;
  chevronSignMap: THREE.CanvasTexture;
  gantryBannerMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  onPhotoLoaded?: (kind: 'asphalt' | 'ground' | 'rock', tex: THREE.Texture) => void;
  dispose: () => void;
}

const PHOTO_ASPHALT_URL = '/src/assets/images/tex_asphalt_scan_1798294088254.jpg';
const PHOTO_ROCK_URL = '/src/assets/images/tex_rock_scan_1798294087524.jpg';
const PHOTO_GRASS_URL = '/src/assets/images/tex_grass_scan_1798294088373.jpg';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  wrap: THREE.Wrapping = THREE.RepeatWrapping
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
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

export function createProceduralTexturePack(
  renderer: THREE.WebGLRenderer,
  onPhotoLoaded?: (kind: 'asphalt' | 'ground' | 'rock', tex: THREE.Texture) => void
): ProceduralTexturePack {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const rand = mulberry32(20261226);

  // 1. Instant procedural Asphalt base + Heightmap (for POM) + Bump + Roughness
  const [ac, actx] = makeCanvas(512, 512);
  const [abc, abctx] = makeCanvas(512, 512);
  const [ahc, ahctx] = makeCanvas(512, 512);
  const [arc, arctx] = makeCanvas(512, 512);

  actx.fillStyle = '#383d44';
  actx.fillRect(0, 0, 512, 512);
  abctx.fillStyle = '#808080';
  abctx.fillRect(0, 0, 512, 512);
  ahctx.fillStyle = '#8c8c8c';
  ahctx.fillRect(0, 0, 512, 512);
  arctx.fillStyle = '#cfcfcf';
  arctx.fillRect(0, 0, 512, 512);

  // Darker tire-rubber racing lines + smoother roughness along lanes
  const wearGrad = actx.createLinearGradient(0, 0, 512, 0);
  wearGrad.addColorStop(0, 'rgba(20,24,28,0.0)');
  wearGrad.addColorStop(0.24, 'rgba(20,22,26,0.28)');
  wearGrad.addColorStop(0.5, 'rgba(28,32,38,0.08)');
  wearGrad.addColorStop(0.76, 'rgba(20,22,26,0.28)');
  wearGrad.addColorStop(1, 'rgba(20,24,28,0.0)');
  actx.fillStyle = wearGrad;
  actx.fillRect(0, 0, 512, 512);

  const roughGrad = arctx.createLinearGradient(0, 0, 512, 0);
  roughGrad.addColorStop(0, 'rgba(220,220,220,1)');
  roughGrad.addColorStop(0.28, 'rgba(150,150,150,1)');
  roughGrad.addColorStop(0.5, 'rgba(215,215,215,1)');
  roughGrad.addColorStop(0.72, 'rgba(150,150,150,1)');
  roughGrad.addColorStop(1, 'rgba(220,220,220,1)');
  arctx.fillStyle = roughGrad;
  arctx.fillRect(0, 0, 512, 512);

  // Deep aggregate mineral stones & pores for sharp POM relief
  for (let i = 0; i < 18000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const shade = 38 + Math.floor(rand() * 44);
    const sz = rand() < 0.72 ? 1.8 : 3.2;
    actx.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
    actx.fillRect(x, y, sz, sz);
    const bVal = 70 + Math.floor(rand() * 140);
    abctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    abctx.fillRect(x, y, sz, sz);
    const hVal = 95 + Math.floor(rand() * 155);
    ahctx.fillStyle = `rgb(${hVal},${hVal},${hVal})`;
    ahctx.fillRect(x, y, sz, sz);
  }
  // Micro-cracks carved deeper into heightmap so POM reveals real recess shadows
  ahctx.strokeStyle = 'rgba(20, 20, 20, 0.85)';
  ahctx.lineWidth = 2.0;
  for (let c = 0; c < 14; c++) {
    let cx = rand() * 512;
    let cy = rand() * 512;
    ahctx.beginPath();
    ahctx.moveTo(cx, cy);
    for (let s = 0; s < 6; s++) {
      cx += (rand() - 0.5) * 44;
      cy += (rand() - 0.5) * 44;
      ahctx.lineTo(cx, cy);
    }
    ahctx.stroke();
  }

  // Transparent crisp lane markings decal ribbon layered over photoscanned asphalt
  const [lmc, lmctx] = makeCanvas(512, 512);
  lmctx.clearRect(0, 0, 512, 512);
  lmctx.fillStyle = 'rgba(241, 245, 249, 0.94)';
  lmctx.fillRect(16, 0, 12, 512);
  lmctx.fillRect(484, 0, 12, 512);
  lmctx.fillStyle = 'rgba(235, 240, 246, 0.88)';
  lmctx.fillRect(252, 24, 8, 128);
  lmctx.fillRect(252, 280, 8, 128);
  // Subtle rubber wear stripes
  const laneWear = lmctx.createLinearGradient(0, 0, 512, 0);
  laneWear.addColorStop(0, 'rgba(12,15,20,0)');
  laneWear.addColorStop(0.24, 'rgba(12,15,20,0.22)');
  laneWear.addColorStop(0.5, 'rgba(12,15,20,0)');
  laneWear.addColorStop(0.76, 'rgba(12,15,20,0.22)');
  laneWear.addColorStop(1, 'rgba(12,15,20,0)');
  lmctx.fillStyle = laneWear;
  lmctx.fillRect(0, 0, 512, 512);

  // Also paint fallback lane lines onto procedural asphalt base
  actx.fillStyle = '#e9edf2';
  actx.fillRect(16, 0, 12, 512);
  actx.fillRect(484, 0, 12, 512);
  actx.fillRect(252, 24, 8, 120);
  actx.fillRect(252, 280, 8, 120);

  const asphaltMap = finalizeTexture(ac, true, maxAniso, 1, 1);
  const asphaltBumpMap = finalizeTexture(abc, false, maxAniso, 1, 1);
  const asphaltHeightMap = finalizeTexture(ahc, false, maxAniso, 1, 1);
  const asphaltRoughnessMap = finalizeTexture(arc, false, maxAniso, 1, 1);
  const laneMarkingsMap = finalizeTexture(lmc, true, maxAniso, 1, 1);

  // 2. Red & white alternating FIA apex curb
  const [cc, cctx] = makeCanvas(128, 256);
  cctx.fillStyle = '#d93025';
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillStyle = '#f1f3f5';
  cctx.fillRect(0, 128, 128, 128);
  for (let y = 0; y < 256; y += 16) {
    cctx.fillStyle = 'rgba(0,0,0,0.09)';
    cctx.fillRect(0, y, 128, 3);
  }
  const curbMap = finalizeTexture(cc, true, maxAniso, 1, 1);

  // 3. Soft procedural meadow ground fallback
  const [gc, gctx] = makeCanvas(512, 512);
  gctx.fillStyle = '#5c7a49';
  gctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const g = 104 + Math.floor(rand() * 34);
    const r = Math.floor(g * 0.72 + rand() * 12);
    const b = Math.floor(g * 0.54);
    gctx.fillStyle = `rgba(${r},${g},${b},0.35)`;
    gctx.beginPath();
    gctx.ellipse(x, y, 3 + rand() * 8, 2 + rand() * 5, rand() * Math.PI, 0, Math.PI * 2);
    gctx.fill();
  }
  const groundMap = finalizeTexture(gc, true, maxAniso, 16, 16);

  // 4. Checkered Start/Finish line decal
  const [sc, sctx] = makeCanvas(512, 128);
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      sctx.fillStyle = (r + col) % 2 === 0 ? '#f4f6f8' : '#181c22';
      sctx.fillRect(col * cw, r * ch, cw, ch);
    }
  }
  const startLineMap = finalizeTexture(sc, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);

  // 5. Boost Pad glowing chevron texture
  const [bc, bctx] = makeCanvas(256, 512);
  bctx.fillStyle = '#0e2230';
  bctx.fillRect(0, 0, 256, 512);
  bctx.strokeStyle = '#38bdf8';
  bctx.lineWidth = 10;
  bctx.strokeRect(8, 8, 240, 496);
  for (let i = 0; i < 4; i++) {
    const cy = 96 + i * 110;
    const grad = bctx.createLinearGradient(0, cy - 45, 0, cy + 45);
    grad.addColorStop(0, '#f59e0b');
    grad.addColorStop(0.55, '#38bdf8');
    grad.addColorStop(1, '#0284c7');
    bctx.fillStyle = grad;
    bctx.beginPath();
    bctx.moveTo(128, cy - 46);
    bctx.lineTo(222, cy + 28);
    bctx.lineTo(188, cy + 44);
    bctx.lineTo(128, cy - 6);
    bctx.lineTo(68, cy + 44);
    bctx.lineTo(34, cy + 28);
    bctx.closePath();
    bctx.fill();
  }
  const boostPadMap = finalizeTexture(bc, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);

  // 6. Corner chevron marker sign
  const [chc, chctx] = makeCanvas(256, 128);
  chctx.fillStyle = '#181c22';
  chctx.fillRect(0, 0, 256, 128);
  chctx.strokeStyle = '#f59e0b';
  chctx.lineWidth = 6;
  chctx.strokeRect(6, 6, 244, 116);
  chctx.fillStyle = '#f59e0b';
  for (let x = 28; x <= 148; x += 68) {
    chctx.beginPath();
    chctx.moveTo(x, 22);
    chctx.lineTo(x + 42, 22);
    chctx.lineTo(x + 76, 64);
    chctx.lineTo(x + 42, 106);
    chctx.lineTo(x, 106);
    chctx.lineTo(x + 34, 64);
    chctx.closePath();
    chctx.fill();
  }
  const chevronSignMap = finalizeTexture(chc, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);

  // 7. Start/Finish overhead gantry banner
  const [gnc, gnctx] = makeCanvas(1024, 192);
  gnctx.fillStyle = '#141a24';
  gnctx.fillRect(0, 0, 1024, 192);
  for (let r = 0; r < 6; r++) {
    for (let col = 0; col < 5; col++) {
      const sq = 32;
      gnctx.fillStyle = (r + col) % 2 === 0 ? '#f4f6f8' : '#141a24';
      gnctx.fillRect(col * sq, r * sq, sq, sq);
      gnctx.fillRect(1024 - 160 + col * sq, r * sq, sq, sq);
    }
  }
  gnctx.fillStyle = '#e85d04';
  gnctx.fillRect(160, 0, 704, 12);
  gnctx.fillRect(160, 180, 704, 12);
  gnctx.fillStyle = '#f8fafc';
  gnctx.font = '800 88px "Barlow Condensed", "Arial Narrow", sans-serif';
  gnctx.textAlign = 'center';
  gnctx.textBaseline = 'middle';
  gnctx.fillText('APEX CIRCUIT', 512, 98);
  const gantryBannerMap = finalizeTexture(gnc, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);

  // 8. Soft radial contact shadow beneath cars
  const [shc, shctx] = makeCanvas(256, 256);
  const sg = shctx.createRadialGradient(128, 128, 18, 128, 128, 124);
  sg.addColorStop(0, 'rgba(6, 10, 16, 0.78)');
  sg.addColorStop(0.55, 'rgba(6, 10, 16, 0.42)');
  sg.addColorStop(1, 'rgba(6, 10, 16, 0.0)');
  shctx.fillStyle = sg;
  shctx.fillRect(0, 0, 256, 256);
  const contactShadowMap = finalizeTexture(shc, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);

  const pack: ProceduralTexturePack = {
    asphaltMap,
    asphaltPhotoMap: null,
    asphaltBumpMap,
    asphaltHeightMap,
    asphaltRoughnessMap,
    laneMarkingsMap,
    curbMap,
    groundMap,
    groundPhotoMap: null,
    rockPhotoMap: null,
    startLineMap,
    boostPadMap,
    chevronSignMap,
    gantryBannerMap,
    contactShadowMap,
    onPhotoLoaded,
    dispose: () => {
      asphaltMap.dispose();
      pack.asphaltPhotoMap?.dispose();
      asphaltBumpMap.dispose();
      asphaltHeightMap.dispose();
      asphaltRoughnessMap.dispose();
      laneMarkingsMap.dispose();
      curbMap.dispose();
      groundMap.dispose();
      pack.groundPhotoMap?.dispose();
      pack.rockPhotoMap?.dispose();
      startLineMap.dispose();
      boostPadMap.dispose();
      chevronSignMap.dispose();
      gantryBannerMap.dispose();
      contactShadowMap.dispose();
    },
  };

  // Load high-resolution seamless photoscanned PBR albedo tiles asynchronously
  const loader = new THREE.TextureLoader();
  let disposed = false;
  const origDispose = pack.dispose;
  pack.dispose = () => {
    disposed = true;
    origDispose();
  };

  const configureLoaded = (tex: THREE.Texture, repeatX: number, repeatY: number) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAniso;
    tex.needsUpdate = true;
  };

  loader.load(PHOTO_ASPHALT_URL, (tex) => {
    if (disposed) { tex.dispose(); return; }
    configureLoaded(tex, 1, 1);
    pack.asphaltPhotoMap = tex;
    onPhotoLoaded?.('asphalt', tex);
  }, undefined, () => {});

  loader.load(PHOTO_GRASS_URL, (tex) => {
    if (disposed) { tex.dispose(); return; }
    configureLoaded(tex, 26, 26);
    pack.groundPhotoMap = tex;
    onPhotoLoaded?.('ground', tex);
  }, undefined, () => {});

  loader.load(PHOTO_ROCK_URL, (tex) => {
    if (disposed) { tex.dispose(); return; }
    configureLoaded(tex, 1.8, 1.8);
    pack.rockPhotoMap = tex;
    onPhotoLoaded?.('rock', tex);
  }, undefined, () => {});

  return pack;
}
