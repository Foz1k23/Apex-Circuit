import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  CameraMode,
  CarState,
  GameScreen,
  HudSnapshot,
  InputState,
  LiveryId,
  TrackId,
} from './types';
import { buildTrack, BuiltTrack, TRACK_CONFIGS } from './track';
import {
  CAR_MAX_SPEED,
  computeAiInput,
  createInitialCars,
  loadTrackRecords,
  resolveCarCollisions,
  saveTrackRecord,
  sortRacePositions,
  SPEED_TO_KMH,
  stepCarPhysics,
} from './physics';
import { createProceduralTexturePack, ProceduralTexturePack } from './textures';
import { BuiltWorld, buildWorldScene } from './worldBuilder';
import { CarMeshRig, createCarMesh, syncCarMesh } from './carMesh';
import { RacingAudio } from './audio';
import { CinematicPostShader, createVolumetricSmokeTexture } from './shaders';

const PARTICLE_COUNT = 120;

interface ParticleData {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  r: number;
  g: number;
  b: number;
  rot: number;
}

export class RacingGameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private csm: CSM | null = null;
  private composer: EffectComposer | null = null;
  private postPass: ShaderPass | null = null;
  private cubeRenderTarget: THREE.WebGLCubeRenderTarget;
  private cubeCamera: THREE.CubeCamera;
  private reflectionTick = 0;

  private textures: ProceduralTexturePack;
  private smokeTexture: THREE.CanvasTexture;
  private audio: RacingAudio;
  private envRT: THREE.WebGLRenderTarget;

  private trackId: TrackId = 'riviera';
  private liveryId: LiveryId = 'rosso';
  private cameraMode: CameraMode = 'chase';
  private screen: GameScreen = 'title';

  private track!: BuiltTrack;
  private world: BuiltWorld | null = null;
  private cars: CarState[] = [];
  private carRigs: CarMeshRig[] = [];

  // Volumetric Smoke camera-facing billboard pool (zero-GC)
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleData[] = [];
  private particleCursor = 0;

  // Timing & simulation
  private frameId = 0;
  private isTimerFrame = false;
  private disposed = false;
  private lastTimestamp = 0;
  private elapsed = 0;
  private raceTime = 0;
  private countdownTimer = 3.2;
  private lastCountdownBeep = 4;
  private hitstopTimer = 0;
  private trauma = 0;
  private hudEmitAccum = 0;
  private toastText: string | null = null;
  private toastTimer = 0;
  private bestRecordTime: number | null = null;
  private records = loadTrackRecords();

  // Camera smoothing state
  private camPos = new THREE.Vector3(0, 12, -135);
  private camLook = new THREE.Vector3(0, 1, -80);
  private camFov = 58;
  private camRoll = 0;

  // Pre-allocated scratch helpers (zero GC inside render loop)
  private readonly _dummy = new THREE.Object3D();
  private readonly _color = new THREE.Color();
  private readonly _desiredCamPos = new THREE.Vector3();
  private readonly _desiredCamLook = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _forward = new THREE.Vector3();
  private readonly _sunProj = new THREE.Vector3();

  private keys = new Set<string>();
  private touchInput: InputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    drift: false,
    boost: false,
  };
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialTrack: TrackId,
    initialLivery: LiveryId,
    autostart: boolean,
    onHudUpdate: (snapshot: HudSnapshot) => void
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.trackId = initialTrack;
    this.liveryId = initialLivery;
    this.audio = new RacingAudio();

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.25, 650);

    // Zero-dependency procedural studio fallback reflection map
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    // 3. Dynamic CubeCamera reflection probe (live scene reflections on cars & glass!)
    this.cubeRenderTarget = new THREE.WebGLCubeRenderTarget(this.isSoftwareGl ? 128 : 256, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      type: THREE.HalfFloatType,
    });
    this.cubeCamera = new THREE.CubeCamera(0.6, 560, this.cubeRenderTarget);
    this.scene.add(this.cubeCamera);

    // Warm/cool outdoor hemisphere fill + rim backlight
    this.hemiLight = new THREE.HemisphereLight(0x8ec5ff, 0x4b5540, 0.85);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffe5b8, this.isSoftwareGl ? 2.1 : 0.4);
    this.keyLight.position.set(80, 95, 45);
    this.keyLight.castShadow = false;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0x7cc4ff, 0.55);
    this.rimLight.position.set(-70, 35, -80);
    this.scene.add(this.rimLight);

    // 6. Cascaded Shadow Maps (CSM) — 3 crisp cascades on hardware GPU
    if (!this.isSoftwareGl) {
      this.csm = new CSM({
        maxFar: 185,
        cascades: 3,
        mode: 'practical',
        parent: this.scene,
        shadowMapSize: 1024,
        lightDirection: new THREE.Vector3(-0.62, -0.7, -0.35).normalize(),
        lightIntensity: 1.95,
        camera: this.camera,
        lightMargin: 40,
      });
      this.csm.fade = true;
    }

    // 9 + 10 + 11. Cinematic Screen-Space Post-Processing Pass (God Rays, Heat Haze, Motion Blur)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.postPass = new ShaderPass(CinematicPostShader);
      this.composer.addPass(this.postPass);
    }

    // Load photoscanned assets asynchronously with zero-blank procedural fallback
    this.textures = createProceduralTexturePack(this.renderer, (kind, tex) => {
      if (!this.world || this.disposed) return;
      if (kind === 'asphalt') {
        this.world.roadMat.map = tex;
        this.world.roadMat.color.setHex(0xffffff);
        this.world.roadMat.needsUpdate = true;
      } else if (kind === 'ground') {
        this.world.terrainMat.map = tex;
        this.world.terrainMat.color.setHex(0xffffff);
        this.world.terrainMat.needsUpdate = true;
      } else if (kind === 'rock') {
        this.world.rockMat.map = tex;
        this.world.rockMat.color.setHex(0xffffff);
        this.world.rockMat.needsUpdate = true;
      }
    });

    // 8. Volumetric Smoke soft billowing camera-facing billboard pool
    this.smokeTexture = createVolumetricSmokeTexture();
    const pGeo = new THREE.PlaneGeometry(1.5, 1.5);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.smokeTexture,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_COUNT);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 1,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 0,
        r: 1,
        g: 1,
        b: 1,
        rot: 0,
      });
      this._dummy.position.set(0, -999, 0);
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
      this.particleMesh.setColorAt(i, this._color.setRGB(1, 1, 1));
    }
    this.scene.add(this.particleMesh);

    this.loadTrackAndCars(this.trackId, this.liveryId);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearInputs);
    document.addEventListener('visibilitychange', this.clearInputs);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    if (autostart) {
      this.startRace(false);
    } else {
      document.body.dataset.state = 'title';
      this.emitHud(true);
    }

    this.lastTimestamp = performance.now();
    this.scheduleNextFrame();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  private handleResize() {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.csm) {
      this.csm.updateFrustums();
    }
  }

  private updateDynamicReflections(player: CarState) {
    const playerRig = this.carRigs[this.cars.indexOf(player)];
    if (!playerRig) return;
    playerRig.root.visible = false;
    this.cubeCamera.position.set(player.x, player.y + 1.4, player.z);
    this.cubeCamera.update(this.renderer, this.scene);
    playerRig.root.visible = true;
  }

  private loadTrackAndCars(trackId: TrackId, liveryId: LiveryId) {
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
      this.world = null;
    }
    for (const rig of this.carRigs) {
      this.scene.remove(rig.root);
      rig.dispose();
    }
    this.carRigs = [];

    this.trackId = trackId;
    this.liveryId = liveryId;
    this.bestRecordTime = this.records[trackId]?.bestRaceTime ?? null;

    const cfg = TRACK_CONFIGS[trackId];
    this.track = buildTrack(cfg);
    this.scene.fog = new THREE.Fog(cfg.fogColor, cfg.fogNear, cfg.fogFar);
    this.scene.background = new THREE.Color(cfg.fogColor);

    this.world = buildWorldScene(this.track, this.textures);
    this.scene.add(this.world.group);

    // Sync CSM light direction to match track sun vector
    if (this.csm) {
      this.csm.lightDirection.copy(this.world.sunDir).negate();
      for (const m of this.world.csmMaterials) {
        this.csm.setupMaterial(m);
      }
    }

    this.cars = createInitialCars(this.track, liveryId);
    for (const car of this.cars) {
      const rig = createCarMesh(car.livery, this.textures.contactShadowMap);
      // Bind live CubeCamera reflection texture to metallic paint, stripes, canopy glass, and rims
      for (const rm of rig.reflectiveMaterials) {
        rm.envMap = this.cubeRenderTarget.texture;
        if (this.csm) {
          this.csm.setupMaterial(rm);
        }
      }
      syncCarMesh(rig, car, this.elapsed);
      this.carRigs.push(rig);
      this.scene.add(rig.root);
    }

    // Capture initial live CubeCamera environment reflection of the actual track
    const player = this.cars.find((c) => c.isPlayer)!;
    this.updateDynamicReflections(player);

    const startSmp = this.track.samples[0];
    this.camPos.set(startSmp.position.x + 22, startSmp.position.y + 11, startSmp.position.z - 36);
    this.camLook.set(startSmp.position.x, startSmp.position.y + 1.5, startSmp.position.z - 14);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles[i].active = false;
      this._dummy.position.set(0, -999, 0);
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
  }

  public getTrackSamplesForMinimap(): { x: number; z: number }[] {
    return this.track.samples.filter((_, i) => i % 2 === 0).map((s) => ({
      x: s.position.x,
      z: s.position.z,
    }));
  }

  public getTrackBounds() {
    return this.track.bounds;
  }

  public selectTrack(trackId: TrackId) {
    if (trackId === this.trackId) return;
    this.loadTrackAndCars(trackId, this.liveryId);
    this.emitHud(true);
  }

  public selectLivery(liveryId: LiveryId) {
    if (liveryId === this.liveryId) return;
    this.loadTrackAndCars(this.trackId, liveryId);
    this.emitHud(true);
  }

  public startRace(fromUserGesture = true) {
    if (fromUserGesture) {
      this.audio.unlock();
    }
    this.keys.clear();
    this.resetTouchInput();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    this.loadTrackAndCars(this.trackId, this.liveryId);
    this.screen = 'playing';
    document.body.dataset.state = 'playing';
    this.raceTime = 0;
    this.countdownTimer = 2.6;
    this.lastCountdownBeep = 4;
    this.hitstopTimer = 0;
    this.trauma = 0;
    this.toastText = null;
    this.toastTimer = 0;

    const player = this.cars.find((c) => c.isPlayer)!;
    this._forward.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    this.camPos.set(
      player.x - this._forward.x * 8.4,
      player.y + 3.7,
      player.z - this._forward.z * 8.4
    );
    this.camLook.set(
      player.x + this._forward.x * 12,
      player.y + 1.25,
      player.z + this._forward.z * 12
    );
    this.camFov = 58;
    this.camRoll = 0;
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();

    this.emitHud(true);
  }

  public togglePause() {
    if (this.screen === 'playing') {
      this.screen = 'paused';
      document.body.dataset.state = 'paused';
      this.clearInputs();
      this.audio.updateTelemetry(false, 0, false, false, 0);
      this.emitHud(true);
    } else if (this.screen === 'paused') {
      this.screen = 'playing';
      document.body.dataset.state = 'playing';
      this.lastTimestamp = performance.now();
      this.emitHud(true);
    }
  }

  public returnToTitle() {
    this.screen = 'title';
    document.body.dataset.state = 'title';
    this.clearInputs();
    this.audio.updateTelemetry(false, 0, false, false, 0);
    this.loadTrackAndCars(this.trackId, this.liveryId);
    this.emitHud(true);
  }

  public toggleCameraMode() {
    this.cameraMode = this.cameraMode === 'chase' ? 'hood' : 'chase';
    this.emitHud(true);
  }

  public toggleMute() {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud(true);
  }

  public setTouchControl(key: keyof InputState, active: boolean) {
    this.touchInput[key] = active;
    if (active) this.audio.unlock();
  }

  private resetTouchInput() {
    this.touchInput.forward = false;
    this.touchInput.backward = false;
    this.touchInput.left = false;
    this.touchInput.right = false;
    this.touchInput.drift = false;
    this.touchInput.boost = false;
  }

  private clearInputs = () => {
    this.keys.clear();
    this.resetTouchInput();
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }

    if (this.screen === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
      this.startRace();
      return;
    }

    if (!e.repeat) {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.screen === 'playing' || this.screen === 'paused') {
          this.togglePause();
        }
        return;
      }
      if (e.code === 'KeyC' && (this.screen === 'playing' || this.screen === 'title')) {
        this.toggleCameraMode();
        return;
      }
      if (e.code === 'KeyM') {
        this.toggleMute();
        return;
      }
      if (e.code === 'KeyR' && (this.screen === 'playing' || this.screen === 'paused')) {
        this.startRace();
        return;
      }
    }

    this.keys.add(e.code);
    if (this.screen === 'playing') {
      this.audio.unlock();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private getPlayerInput(): InputState {
    return {
      forward: this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchInput.forward,
      backward: this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchInput.backward,
      left: this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchInput.left,
      right: this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchInput.right,
      drift: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchInput.drift,
      boost: this.keys.has('Space') || this.keys.has('KeyB') || this.touchInput.boost,
    };
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    maxLife: number,
    r: number,
    g: number,
    b: number
  ) {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_COUNT;
    p.active = true;
    p.life = 0;
    p.maxLife = maxLife;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.size = size;
    p.r = r;
    p.g = g;
    p.b = b;
    p.rot = Math.random() * Math.PI * 2;
  }

  private updateParticles(dt: number) {
    let anyChanged = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.93;
      p.vz *= 0.93;
      p.rot += dt * 0.85;

      const t = p.life / p.maxLife;
      // Expanding billowing volumetric puff fade
      const scale = p.size * (0.75 + t * 1.45) * (1 - t * 0.55);
      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.quaternion.copy(this.camera.quaternion);
      this._dummy.rotateZ(p.rot);
      this._dummy.scale.setScalar(Math.max(0.01, scale));
      this._dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this._dummy.matrix);

      // Sunlit top fade
      const dim = 1 - t * 0.45;
      this._color.setRGB(p.r * dim, p.g * dim, p.b * dim);
      this.particleMesh.setColorAt(i, this._color);
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private emitCarParticles(car: CarState) {
    const sinY = Math.sin(car.yaw);
    const cosY = Math.cos(car.yaw);
    const rightX = cosY;
    const rightZ = -sinY;

    if ((car.isDrifting || car.offTrack) && Math.abs(car.speed) > 12) {
      const isDirt = car.offTrack;
      for (const side of [-0.95, 0.95]) {
        if (Math.random() < 0.78) {
          this.spawnParticle(
            car.x - sinY * 1.45 + rightX * side,
            car.y + 0.34,
            car.z - cosY * 1.45 + rightZ * side,
            (Math.random() - 0.5) * 1.8,
            0.8 + Math.random() * 1.2,
            (Math.random() - 0.5) * 1.8,
            isDirt ? 1.1 : 1.35,
            isDirt ? 0.58 : 0.72,
            isDirt ? 0.74 : 0.92,
            isDirt ? 0.65 : 0.93,
            isDirt ? 0.46 : 0.96
          );
        }
      }
    }

    if (car.isBoosting && car.speed > 8) {
      this.spawnParticle(
        car.x - sinY * 2.65 + (Math.random() - 0.5) * 0.45,
        car.y + 0.48,
        car.z - cosY * 2.65 + (Math.random() - 0.5) * 0.45,
        -sinY * 6 + (Math.random() - 0.5) * 1.4,
        0.2 + Math.random() * 0.6,
        -cosY * 6 + (Math.random() - 0.5) * 1.4,
        0.72,
        0.28,
        0.48,
        0.84,
        1.0
      );
    }
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => {
        this.isTimerFrame = false;
        this.tick();
      });
    } else {
      this.isTimerFrame = false;
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void) {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.isTimerFrame = true;
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.isTimerFrame = true;
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.isTimerFrame = true;
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.isTimerFrame = true;
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick() {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.004), 0.05);
    this.elapsed += dt;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastText = null;
      }
    }

    // Update live world shader uniforms (Ripple simulation, Leaf sway, God rays)
    if (this.world) {
      if (this.world.waterMat) this.world.waterMat.uniforms.uTime.value = this.elapsed;
      if (this.world.leafUniforms) this.world.leafUniforms.uTime.value = this.elapsed;
      this.world.godRaysMat.uniforms.uTime.value = this.elapsed;
    }

    const player = this.cars.find((c) => c.isPlayer)!;

    if (this.screen === 'title') {
      const startSmp = this.track.samples[0];
      const angle = this.elapsed * 0.18 + 0.58;
      const radius = 32;
      this.camera.position.set(
        startSmp.position.x + Math.sin(angle) * radius * 0.85,
        startSmp.position.y + 7.2 + Math.sin(this.elapsed * 0.32) * 1.4,
        startSmp.position.z - 22 + Math.cos(angle) * radius * 0.9
      );
      this.camera.lookAt(startSmp.position.x + 5, startSmp.position.y + 1.8, startSmp.position.z - 12);
      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();

      for (let i = 0; i < this.cars.length; i++) {
        syncCarMesh(this.carRigs[i], this.cars[i], this.elapsed);
      }
      this.keyLight.target.position.set(startSmp.position.x, startSmp.position.y, startSmp.position.z - 10);
      this.keyLight.position.set(startSmp.position.x + 65, startSmp.position.y + 80, startSmp.position.z + 35);
    } else if (this.screen === 'playing') {
      if (this.countdownTimer > 0) {
        this.countdownTimer -= dt;
        const ceilVal = Math.ceil(this.countdownTimer);
        if (ceilVal < this.lastCountdownBeep && ceilVal >= 1 && ceilVal <= 3) {
          this.lastCountdownBeep = ceilVal;
          this.audio.playCountdownBeep(false);
          this.emitHud(true);
        } else if (this.countdownTimer <= 0 && this.lastCountdownBeep > 0) {
          this.lastCountdownBeep = 0;
          this.audio.playCountdownBeep(true);
          this.showToast('GO!');
          this.emitHud(true);
        }
        this.audio.updateTelemetry(true, 0.25 + Math.sin(this.elapsed * 14) * 0.05, false, false, 0);
      } else {
        if (this.hitstopTimer > 0) {
          this.hitstopTimer -= dt;
        } else {
          this.raceTime += dt;
          for (let i = 0; i < this.cars.length; i++) {
            const car = this.cars[i];
            const input = car.isPlayer
              ? car.finished
                ? computeAiInput(car, this.track, car, this.raceTime)
                : this.getPlayerInput()
              : computeAiInput(car, this.track, player, this.raceTime);

            const evt = stepCarPhysics(car, input, this.track, dt, this.raceTime);
            this.emitCarParticles(car);

            if (car.isPlayer) {
              if (evt.wallHitIntensity > 0) {
                this.trauma = Math.min(1, this.trauma + evt.wallHitIntensity * 0.55);
                this.audio.playImpact(evt.wallHitIntensity);
              }
              if (evt.hitBoostPad) {
                this.audio.playCountdownBeep(true);
                this.showToast('Boost Pad');
              }
              if (evt.lapCompleted) {
                this.audio.playLapChime(evt.isFinalLap);
                this.showToast(evt.isFinalLap ? 'Final Lap' : `Lap ${car.lap}`);
                this.emitHud(true);
              }
              if (evt.finishedRace) {
                this.audio.playLapChime(true);
                this.records = saveTrackRecord(
                  this.trackId,
                  car.finishTime ?? this.raceTime,
                  car.bestLapTime
                );
                this.bestRecordTime = this.records[this.trackId]?.bestRaceTime ?? null;
                this.screen = 'gameover';
                document.body.dataset.state = 'gameover';
                this.audio.updateTelemetry(false, 0, false, false, 0);
                this.emitHud(true);
              }
            }
          }

          const col = resolveCarCollisions(this.cars);
          if (col.intensity > 0.12) {
            for (let k = 0; k < 10; k++) {
              this.spawnParticle(
                col.contactX,
                col.contactY,
                col.contactZ,
                (Math.random() - 0.5) * 14,
                2 + Math.random() * 6,
                (Math.random() - 0.5) * 14,
                0.55,
                0.28,
                1.0,
                0.78,
                0.28
              );
            }
            if (col.involvesPlayer) {
              this.trauma = Math.min(1, this.trauma + col.intensity * 0.65);
              this.hitstopTimer = col.intensity > 0.45 ? 0.035 : 0;
              this.audio.playImpact(col.intensity);
            }
          }

          sortRacePositions(this.cars);
        }

        this.audio.updateTelemetry(
          true,
          player.rpmNormalized,
          player.isDrifting,
          player.isBoosting,
          Math.abs(player.speed) / CAR_MAX_SPEED
        );
      }

      for (let i = 0; i < this.cars.length; i++) {
        syncCarMesh(this.carRigs[i], this.cars[i], this.elapsed);
      }

      // Live CubeCamera dynamic reflection updates on hardware GPU
      if (!this.isSoftwareGl && ++this.reflectionTick % 4 === 0) {
        this.updateDynamicReflections(player);
      }

      this.keyLight.target.position.set(player.x, player.y, player.z);
      this.keyLight.position.set(player.x + 62, player.y + 82, player.z + 36);

      this.updateRaceCamera(player, dt);
      this.updateParticles(dt);

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.08) {
        this.hudEmitAccum = 0;
        this.emitHud(false);
      }
    } else {
      for (let i = 0; i < this.cars.length; i++) {
        syncCarMesh(this.carRigs[i], this.cars[i], this.elapsed);
      }
    }

    // Update Cascaded Shadow Maps & Post-Processing uniforms on hardware GPU
    if (this.csm) {
      this.csm.update();
    }

    if (this.postPass && this.world) {
      const u = this.postPass.uniforms;
      u.uTime.value = this.elapsed;
      const speedNorm = Math.min(1, Math.abs(player.speed) / CAR_MAX_SPEED);
      u.uMotionBlurStrength.value =
        this.screen === 'playing'
          ? Math.max(0, (speedNorm - 0.32) * 0.028 + (player.isBoosting ? 0.018 : 0))
          : 0.0;
      u.uBlurDir.value.set(-player.visualSteer * 0.65, 0);
      u.uHeatHazeStrength.value = this.screen === 'playing' ? 0.002 + speedNorm * 0.0014 : 0.0012;

      // Project sun direction into screen coordinates for crepuscular god rays
      this._sunProj.copy(this.camera.position).addScaledVector(this.world.sunDir, 220);
      this._sunProj.project(this.camera);
      u.uSunScreenPos.value.set(this._sunProj.x * 0.5 + 0.5, this._sunProj.y * 0.5 + 0.5);
      u.uGodRayStrength.value = this._sunProj.z < 1 ? 0.24 : 0.0;
    }

    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.scheduleNextFrame();
  }

  private updateRaceCamera(player: CarState, dt: number) {
    this._forward.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    this._right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));

    if (this.cameraMode === 'hood') {
      this._desiredCamPos.set(
        player.x + this._forward.x * 0.55,
        player.y + 1.48,
        player.z + this._forward.z * 0.55
      );
      this._desiredCamLook.set(
        player.x + this._forward.x * 24,
        player.y + 1.15,
        player.z + this._forward.z * 24
      );
      this.camPos.lerp(this._desiredCamPos, 1 - Math.exp(-22 * dt));
      this.camLook.lerp(this._desiredCamLook, 1 - Math.exp(-24 * dt));
    } else {
      const speedNorm = Math.min(1, Math.abs(player.speed) / CAR_MAX_SPEED);
      const dist = 7.8 + speedNorm * 1.4 + (player.isBoosting ? 1.0 : 0);
      const height = 3.55 + speedNorm * 0.35;
      const sideSwing = player.slipAngle * 1.4;

      this._desiredCamPos.set(
        player.x - this._forward.x * dist + this._right.x * sideSwing,
        player.y + height,
        player.z - this._forward.z * dist + this._right.z * sideSwing
      );
      this._desiredCamLook.set(
        player.x + this._forward.x * 11,
        player.y + 1.25,
        player.z + this._forward.z * 11
      );

      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, this._desiredCamPos.x, 8.5, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, this._desiredCamPos.y, 7.5, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, this._desiredCamPos.z, 8.5, dt);

      this.camLook.x = THREE.MathUtils.damp(this.camLook.x, this._desiredCamLook.x, 12, dt);
      this.camLook.y = THREE.MathUtils.damp(this.camLook.y, this._desiredCamLook.y, 12, dt);
      this.camLook.z = THREE.MathUtils.damp(this.camLook.z, this._desiredCamLook.z, 12, dt);
    }

    const targetFov =
      58 +
      Math.min(1, Math.abs(player.speed) / CAR_MAX_SPEED) * 10 +
      (player.isBoosting ? 7.5 : 0);
    this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 6, dt);

    const targetRoll = -player.visualSteer * Math.min(1, Math.abs(player.speed) / 45) * 0.045;
    this.camRoll = THREE.MathUtils.damp(this.camRoll, targetRoll, 7, dt);

    this.trauma = Math.max(0, this.trauma - dt * 2.4);
    const shakeAmt = this.trauma * this.trauma * 0.45;
    const shakeX = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;
    const shakeY = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook);
    this.camera.rotateZ(this.camRoll);
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private showToast(text: string) {
    this.toastText = text;
    this.toastTimer = 1.65;
  }

  private emitHud(force: boolean) {
    if (!force && this.disposed) return;
    const player = this.cars.find((c) => c.isPlayer)!;
    const standings = sortRacePositions(this.cars);

    const countdownValue =
      this.screen === 'playing' && this.countdownTimer > 0
        ? Math.ceil(this.countdownTimer)
        : this.toastText === 'GO!'
        ? 0
        : -1;

    this.onHudUpdate({
      screen: this.screen,
      trackId: this.trackId,
      liveryId: this.liveryId,
      cameraMode: this.cameraMode,
      muted: this.audio.isMuted(),
      countdownValue,
      raceTime: this.raceTime,
      position: player.position,
      totalCars: this.cars.length,
      lap: player.lap,
      totalLaps: this.track.config.laps,
      speedKmh: Math.round(Math.abs(player.speed) * SPEED_TO_KMH),
      gear: player.gear,
      rpmNormalized: player.rpmNormalized,
      boostEnergy: Math.round(player.boostEnergy),
      isBoosting: player.isBoosting,
      isDrifting: player.isDrifting,
      wrongWay: player.wrongWay,
      offTrack: player.offTrack,
      bestLapTime: player.bestLapTime,
      lastLapTime: player.lastLapTime,
      bestRecordTime: this.bestRecordTime,
      toastText: this.toastText === 'GO!' ? null : this.toastText,
      markers: this.cars.map((c) => ({
        id: c.id,
        x: c.x,
        z: c.z,
        yaw: c.yaw,
        isPlayer: c.isPlayer,
        color: c.livery.bodyHex,
      })),
      standings,
      playerFinishTime: player.finishTime,
    });
  }

  public dispose() {
    this.disposed = true;
    if (this.isTimerFrame) {
      window.clearTimeout(this.frameId);
    } else {
      cancelAnimationFrame(this.frameId);
    }
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearInputs);
    document.removeEventListener('visibilitychange', this.clearInputs);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    if (this.csm) {
      this.csm.dispose();
    }
    if (this.world) this.world.dispose();
    for (const rig of this.carRigs) rig.dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.smokeTexture.dispose();
    this.textures.dispose();
    this.cubeRenderTarget.dispose();
    this.envRT.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
