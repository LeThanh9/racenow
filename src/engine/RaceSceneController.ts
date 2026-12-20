import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type {
  CameraView,
  CarPalette,
  DifficultyLevel,
  FinishStanding,
  GameMode,
  GraphicsQuality,
  HudSnapshot,
  MinimapMarker,
  RacerTelemetry,
  RemotePeer,
  TrackDefinition,
} from '../types/game';
import { CAR_PALETTES, DIFFICULTY_TUNING } from '../data/tracks';
import { RaceAudioSynth } from './audioSynth';
import { createF1CarRig, type F1CarRig } from './carModel';
import { GTA7CinematicShader } from './cinematicShader';
import { createContactShadowTexture } from './proceduralTextures';
import { buildTrackWorld, type BuiltTrackWorld, type TrackFrame } from './trackBuilder';

export interface ControlInputs {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  nitro: boolean;
  joyX: number;
  joyY: number;
  touchGas: boolean;
  touchBrake: boolean;
  touchNitro: boolean;
}

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

interface RemoteCarEntry {
  peerId: string;
  rig: F1CarRig;
  paletteId: string;
  smoothProgress: number;
  smoothLateral: number;
  wheelAngle: number;
}

// Pre-allocated scratch math helpers (Zero GC inside render loop)
const _framePlayer: TrackFrame = {
  pos: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  right: new THREE.Vector3(),
  up: new THREE.Vector3(),
  curvature: 0,
};
const _frameRemote: TrackFrame = {
  pos: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  right: new THREE.Vector3(),
  up: new THREE.Vector3(),
  curvature: 0,
};
const _carPos = new THREE.Vector3();
const _camDesiredPos = new THREE.Vector3();
const _camDesiredLook = new THREE.Vector3();
const _carForward = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _carUp = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();
const _dummyParticle = new THREE.Object3D();

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RaceSceneController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private quality: GraphicsQuality;
  private cameraView: CameraView = 'chase';
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private cinemaPass: ShaderPass | null = null;
  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private smoothBoostShader = 0;
  private smoothSpeedShader = 0;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private sunLightOffset = new THREE.Vector3(38, 60, 32);
  private contactShadowTex: THREE.CanvasTexture;

  private trackDef: TrackDefinition;
  private trackWorld: BuiltTrackWorld | null = null;
  private playerRig: F1CarRig;
  private playerPalette: CarPalette;
  private remoteCars = new Map<string, RemoteCarEntry>();

  private particleInst: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

  private audio: RaceAudioSynth;
  private inputs: ControlInputs = {
    left: false,
    right: false,
    up: false,
    down: false,
    nitro: false,
    joyX: 0,
    joyY: 0,
    touchGas: false,
    touchBrake: false,
    touchNitro: false,
  };

  private raceState: 'idle' | 'countdown' | 'racing' | 'finished' = 'idle';
  private mode: GameMode = 'solo';
  private difficulty: DifficultyLevel = 'hard';
  private playerName = 'RACER-01';
  private countdownTimer = 0;
  private lastCountdownBeep = 4;
  private raceElapsedMs = 0;
  private showcaseAngle = 0;
  private cameraShake = 0;
  private wheelSpinAngle = 0;

  private playerState: RacerTelemetry = {
    progress: 0,
    lateral: 0,
    speed: 0,
    steer: 0,
    lap: 1,
    nitro: 100,
    boosting: false,
    finished: false,
    finishTimeMs: 0,
  };
  private crossedStartOnce = false;
  private sector1Passed = false;
  private sector2Passed = false;
  private boostCooldown = 0;
  private boostPadTimer = 0;
  private jumpCooldown = 0;
  private airHeight = 0;
  private airVelY = 0;
  private coneCooldown = 0;
  private wallCooldown = 0;
  private finalLapTimer = 0;
  private impactAlert: string | null = null;
  private impactTimer = 0;
  private driftCharging = false;

  private celebrationTimer = 0;
  private fireworkTimer = 0;
  private finishModalTimeout: number | null = null;

  private remotePeers: RemotePeer[] = [];
  private camCurrentPos = new THREE.Vector3(0, 5, -10);
  private camCurrentLook = new THREE.Vector3(0, 1.5, 8);

  private frameId = 0;
  private lastNow = performance.now();
  private hudEmitAccum = 0;
  private telemetryEmitAccum = 0;
  private disposed = false;

  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onFinishCallback: (standings: FinishStanding[], playerTimeMs: number) => void;
  private onSendTelemetry: (telemetry: RacerTelemetry) => void;
  private onContextLostChange?: (lost: boolean) => void;

  constructor(options: {
    container: HTMLElement;
    initialTrack: TrackDefinition;
    initialPalette: CarPalette;
    initialDifficulty?: DifficultyLevel;
    initialQuality?: GraphicsQuality;
    audio: RaceAudioSynth;
    onHudUpdate: (snapshot: HudSnapshot) => void;
    onFinish: (standings: FinishStanding[], playerTimeMs: number) => void;
    onSendTelemetry: (telemetry: RacerTelemetry) => void;
    onContextLostChange?: (lost: boolean) => void;
  }) {
    this.container = options.container;
    this.trackDef = options.initialTrack;
    this.playerPalette = options.initialPalette;
    this.difficulty = options.initialDifficulty || 'hard';
    this.quality = options.initialQuality || 'ultra4k';
    this.audio = options.audio;
    this.onHudUpdate = options.onHudUpdate;
    this.onFinishCallback = options.onFinish;
    this.onSendTelemetry = options.onSendTelemetry;
    this.onContextLostChange = options.onContextLostChange;

    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.trackDef.theme.night ? 1.02 : 0.88;
    this.renderer.setPixelRatio(this.computeTargetPixelRatio());
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.3, 1250);
    this.scene.environmentIntensity = this.trackDef.theme.night ? 0.92 : 0.78;

    // 3-point warm/cool lighting rig
    this.hemiLight = new THREE.HemisphereLight(0x87ceeb, 0x166534, 0.9);
    this.scene.add(this.hemiLight);

    const shadowRes = !this.isSoftwareGl && this.quality === 'ultra4k' ? 2048 : 1024;
    this.keyLight = new THREE.DirectionalLight(0xfff5d6, 2.25);
    this.keyLight.position.set(40, 65, 35);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.keyLight.shadow.radius = this.quality === 'ultra4k' ? 2.5 : 1.5;
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 160;
    const d = 34;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.72);
    this.rimLight.position.set(-40, 30, -45);
    this.scene.add(this.rimLight);

    this.contactShadowTex = createContactShadowTexture();
    this.playerRig = createF1CarRig(this.playerPalette, this.contactShadowTex, !this.isSoftwareGl);
    this.scene.add(this.playerRig.group);

    // Pooled 3D particle system (drift smoke, debris sparks, boost, finish fireworks)
    const PARTICLE_COUNT = 240;
    const pGeo = new THREE.SphereGeometry(0.24, 6, 6);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
    this.particleInst = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_COUNT);
    this.particleInst.frustumCulled = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.4,
        color: new THREE.Color(0xffffff),
      });
      _dummyParticle.scale.setScalar(0);
      _dummyParticle.updateMatrix();
      this.particleInst.setMatrixAt(i, _dummyParticle.matrix);
      this.particleInst.setColorAt(i, this.particles[i].color);
    }
    this.particleInst.instanceMatrix.needsUpdate = true;
    this.scene.add(this.particleInst);

    this.loadTrack(this.trackDef);
    this.rebuildComposer(w, h);
    this.syncBloomForTrack();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);
    window.addEventListener('resize', this.handleResize);

    this.lastNow = performance.now();
    this.scheduleNextTick();
  }

  private computeTargetPixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const dpr = window.devicePixelRatio || 1;
    if (this.quality === 'ultra4k') {
      return Math.min(Math.max(dpr, 2), 3);
    }
    return Math.min(dpr, 1.5);
  }

  private disposeComposer(): void {
    this.bloomPass?.dispose();
    this.bloomPass = null;
    this.cinemaPass?.dispose();
    this.cinemaPass = null;
    this.composer?.dispose();
    this.composer = null;
    this.renderTarget?.dispose();
    this.renderTarget = null;
  }

  private rebuildComposer(w: number, h: number): void {
    this.disposeComposer();
    if (this.isSoftwareGl || this.quality !== 'ultra4k') return;

    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    const composer = new EffectComposer(this.renderer, this.renderTarget);
    composer.setPixelRatio(this.renderer.getPixelRatio());
    composer.setSize(w, h);

    composer.addPass(new RenderPass(this.scene, this.camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.28, 0.34, 1.02);
    composer.addPass(bloom);
    const cinema = new ShaderPass(GTA7CinematicShader);
    composer.addPass(cinema);
    composer.addPass(new OutputPass());

    this.composer = composer;
    this.bloomPass = bloom;
    this.cinemaPass = cinema;
    this.syncBloomForTrack();
  }

  private syncBloomForTrack(): void {
    const isNight = this.trackDef.theme.night;
    this.renderer.toneMappingExposure = isNight ? 1.04 : 0.92;
    this.scene.environmentIntensity = isNight ? 0.98 : 0.86;
    if (this.cinemaPass) {
      this.cinemaPass.uniforms['uNight'].value = isNight ? 1 : 0;
      this.cinemaPass.uniforms['uWarmth'].value =
        this.trackDef.id === 'desert' ? 0.14 : isNight ? -0.04 : 0.06;
    }
    if (!this.bloomPass) return;
    // Keep daytime 4K tracks completely haze-free and razor-sharp; apply tight selective neon bloom only at night
    this.bloomPass.enabled = isNight;
    if (isNight) {
      this.bloomPass.threshold = 1.65;
      this.bloomPass.strength = 0.18;
      this.bloomPass.radius = 0.18;
    }
  }

  private updateEnvironmentForTrack(track: TrackDefinition): void {
    this.scene.environment?.dispose();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    if (!track.theme.night) {
      const envScene = new THREE.Scene();
      const envSky = new Sky();
      envSky.scale.setScalar(100);
      const isCanyon = track.id === 'desert';
      const u = envSky.material.uniforms;
      u['turbidity'].value = isCanyon ? 7.6 : 3.2;
      u['rayleigh'].value = isCanyon ? 2.85 : 1.55;
      u['mieCoefficient'].value = isCanyon ? 0.0075 : 0.0038;
      u['mieDirectionalG'].value = isCanyon ? 0.86 : 0.82;
      u['cloudCoverage'].value = 0.38;
      u['showSunDisc'].value = 0;

      const phi = THREE.MathUtils.degToRad(90 - (isCanyon ? 18 : 26));
      const theta = THREE.MathUtils.degToRad(isCanyon ? 152 : 148);
      const sunVec = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
      u['sunPosition'].value.copy(sunVec);
      this.sunLightOffset.copy(sunVec).multiplyScalar(75);
      this.sunLightOffset.y = Math.max(28, this.sunLightOffset.y);

      // Add ground-bounce disc & horizon reflection ring so car clearcoat + glass reflect realistic tarmac & terrain below
      const groundGeo = new THREE.CircleGeometry(95, 32);
      groundGeo.rotateX(-Math.PI / 2);
      const groundMat = new THREE.MeshBasicMaterial({
        color: isCanyon ? 0x612b16 : 0x1e3545,
      });
      const groundDisc = new THREE.Mesh(groundGeo, groundMat);
      groundDisc.position.y = -0.8;

      envScene.add(envSky, groundDisc);
      this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
      envSky.geometry.dispose();
      envSky.material.dispose();
      groundGeo.dispose();
      groundMat.dispose();
    } else {
      // Custom dark neon night reflection rig (sky indigo + cyan/magenta skyline strips + dark wet ground)
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x090b1a);
      const cyanStripGeo = new THREE.BoxGeometry(14, 1.8, 0.5);
      const cyanStripMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
      const pinkStripMat = new THREE.MeshBasicMaterial({ color: 0xf472b6 });
      const groundGeo = new THREE.CircleGeometry(60, 24);
      groundGeo.rotateX(-Math.PI / 2);
      const groundMat = new THREE.MeshBasicMaterial({ color: 0x0b101d });
      const groundDisc = new THREE.Mesh(groundGeo, groundMat);
      groundDisc.position.y = -4;
      envScene.add(groundDisc);

      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const bar = new THREE.Mesh(cyanStripGeo, i % 2 === 0 ? cyanStripMat : pinkStripMat);
        bar.position.set(Math.cos(ang) * 24, 3 + (i % 3) * 3, Math.sin(ang) * 24);
        bar.lookAt(0, bar.position.y, 0);
        envScene.add(bar);
      }

      this.sunLightOffset.set(35, 58, -42);
      this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
      cyanStripGeo.dispose();
      cyanStripMat.dispose();
      pinkStripMat.dispose();
      groundGeo.dispose();
      groundMat.dispose();
    }
    pmrem.dispose();
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.onContextLostChange?.(true);
  };

  private handleContextRestored = (): void => {
    this.onContextLostChange?.(false);
  };

  public handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    const dpr = this.computeTargetPixelRatio();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      this.bloomPass?.resolution.set(w, h);
    }
  };

  public setGraphicsQuality(quality: GraphicsQuality): void {
    if (this.quality === quality) return;
    this.quality = quality;
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    const dpr = this.computeTargetPixelRatio();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);

    if (!this.isSoftwareGl) {
      const shadowRes = quality === 'ultra4k' ? 2048 : 1024;
      this.keyLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.keyLight.shadow.radius = quality === 'ultra4k' ? 2.5 : 1.5;
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }

    this.rebuildComposer(w, h);
  }

  public loadTrack(track: TrackDefinition): void {
    this.trackDef = track;
    if (this.trackWorld) {
      this.scene.remove(this.trackWorld.root);
      this.trackWorld.dispose();
    }

    this.trackWorld = buildTrackWorld(track, this.difficulty, this.renderer, !this.isSoftwareGl);
    this.scene.add(this.trackWorld.root);

    this.scene.background = new THREE.Color(track.theme.fogColor);
    this.scene.fog = new THREE.FogExp2(track.theme.fogColor, track.theme.fogDensity);

    this.keyLight.color.set(track.theme.sunColor);
    this.keyLight.intensity = track.theme.sunIntensity;
    this.hemiLight.color.set(track.theme.hemiSky);
    this.hemiLight.groundColor.set(track.theme.hemiGround);
    this.hemiLight.intensity = track.theme.hemiIntensity;

    this.playerRig.setNightHeadlights(track.theme.night);
    for (const entry of this.remoteCars.values()) {
      entry.rig.setNightHeadlights(track.theme.night);
    }

    this.updateEnvironmentForTrack(track);
    this.syncBloomForTrack();
    this.resetPlayerToGrid();
  }

  public setDifficulty(difficulty: DifficultyLevel): void {
    if (this.difficulty === difficulty) return;
    this.difficulty = difficulty;
    if (this.raceState === 'idle') {
      this.loadTrack(this.trackDef);
    }
  }

  public setPlayerPalette(palette: CarPalette): void {
    this.playerPalette = palette;
    this.playerRig.setPalette(palette);
  }

  public setPlayerName(name: string): void {
    this.playerName = name || 'RACER-01';
  }

  public setInputs(patch: Partial<ControlInputs>): void {
    Object.assign(this.inputs, patch);
  }

  public cycleCameraView(): CameraView {
    const order: CameraView[] = ['chase', 'bumper', 'cockpit'];
    const idx = order.indexOf(this.cameraView);
    this.cameraView = order[(idx + 1) % order.length];
    this.emitHud();
    return this.cameraView;
  }

  public setRemotePeers(peers: RemotePeer[]): void {
    this.remotePeers = peers;

    // Remove disconnected peers
    const activeIds = new Set(peers.map((p) => p.id));
    for (const [id, entry] of this.remoteCars.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.group);
        entry.rig.dispose();
        this.remoteCars.delete(id);
      }
    }

    // Create or update connected peers
    peers.forEach((peer, index) => {
      const existing = this.remoteCars.get(peer.id);
      if (!existing) {
        const pal = peer.palette || CAR_PALETTES[(index + 1) % CAR_PALETTES.length];
        const rig = createF1CarRig(pal, this.contactShadowTex, !this.isSoftwareGl);
        rig.setNightHeadlights(this.trackDef.theme.night);
        this.scene.add(rig.group);
        this.remoteCars.set(peer.id, {
          peerId: peer.id,
          rig,
          paletteId: pal.id,
          smoothProgress: peer.telemetry.progress,
          smoothLateral: peer.telemetry.lateral,
          wheelAngle: 0,
        });
      } else if (existing.paletteId !== peer.palette.id) {
        existing.rig.setPalette(peer.palette);
        existing.paletteId = peer.palette.id;
      }
    });
  }

  private clearFinishTimeout(): void {
    if (this.finishModalTimeout !== null) {
      window.clearTimeout(this.finishModalTimeout);
      this.finishModalTimeout = null;
    }
  }

  private resetPlayerToGrid(): void {
    this.clearFinishTimeout();
    this.playerState = {
      progress: 0.991,
      lateral: 0,
      speed: 0,
      steer: 0,
      lap: 1,
      nitro: 100,
      boosting: false,
      finished: false,
      finishTimeMs: 0,
    };
    this.crossedStartOnce = false;
    this.sector1Passed = false;
    this.sector2Passed = false;
    this.boostCooldown = 0;
    this.boostPadTimer = 0;
    this.jumpCooldown = 0;
    this.airHeight = 0;
    this.airVelY = 0;
    this.coneCooldown = 0;
    this.wallCooldown = 0;
    this.finalLapTimer = 0;
    this.impactAlert = null;
    this.impactTimer = 0;
    this.driftCharging = false;
    this.celebrationTimer = 0;
    this.fireworkTimer = 0;

    this.placeCarOnTrack(this.playerRig, this.playerState.progress, this.playerState.lateral, 0, false, false, 0.016, 0, 0, 0);
    if (this.trackWorld) {
      this.trackWorld.sampleFrame(this.playerState.progress, _framePlayer);
      this.camCurrentPos
        .copy(_framePlayer.pos)
        .addScaledVector(_framePlayer.tangent, -10.5)
        .addScaledVector(_framePlayer.up, 4.4);
      this.camCurrentLook
        .copy(_framePlayer.pos)
        .addScaledVector(_framePlayer.tangent, 12)
        .addScaledVector(_framePlayer.up, 1.2);
    }
  }

  public startRace(mode: GameMode, playerName: string): void {
    this.mode = mode;
    this.playerName = playerName || 'RACER-01';
    // Rebuild track so obstacle layout matches current difficulty
    this.loadTrack(this.trackDef);

    if (mode === 'multi' && this.remotePeers.length > 0) {
      this.playerState.lateral = -0.35;
    }

    this.countdownTimer = 3.2;
    this.lastCountdownBeep = 4;
    this.raceElapsedMs = 0;
    this.raceState = 'countdown';
    this.audio.startEngineLoop();
    this.emitHud();
  }

  public returnToMenu(): void {
    this.clearFinishTimeout();
    this.raceState = 'idle';
    this.audio.updateEngine(0, false, false);
    this.resetPlayerToGrid();
    this.emitHud();
  }

  private spawnParticle(pos: THREE.Vector3, vx: number, vy: number, vz: number, colorHex: string, life = 0.4): void {
    const idx = this.particleCursor;
    const slot = this.particles[idx];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    slot.active = true;
    slot.pos.copy(pos);
    slot.vel.set(vx, vy, vz);
    slot.life = life;
    slot.maxLife = life;
    slot.color.set(colorHex);
    this.particleInst.setColorAt(idx, slot.color);
    if (this.particleInst.instanceColor) this.particleInst.instanceColor.needsUpdate = true;
  }

  private spawnFireworkBurst(origin: THREE.Vector3): void {
    const palette = ['#fde047', '#22d3ee', '#f43f5e', '#34d399', '#c084fc', '#fb923c'];
    const baseCol = palette[Math.floor(Math.random() * palette.length)];
    for (let i = 0; i < 24; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.72;
      const spd = 7 + Math.random() * 11;
      const col = i % 3 === 0 ? '#ffffff' : baseCol;
      this.spawnParticle(
        origin,
        Math.cos(theta) * Math.sin(phi) * spd,
        Math.cos(phi) * spd + 3.5,
        Math.sin(theta) * Math.sin(phi) * spd,
        col,
        0.95 + Math.random() * 0.55
      );
    }
  }

  private placeCarOnTrack(
    rig: F1CarRig,
    progress: number,
    lateral: number,
    steer: number,
    boosting: boolean,
    braking: boolean,
    dt: number,
    spinDelta = 0,
    airHeight = 0,
    airVelY = 0
  ): void {
    if (!this.trackWorld) return;
    this.trackWorld.sampleFrame(progress, _framePlayer);
    const halfW = this.trackWorld.roadWidth * 0.5;
    _carPos.copy(_framePlayer.pos).addScaledVector(_framePlayer.right, lateral * halfW);
    _carPos.addScaledVector(_framePlayer.up, 0.06 + airHeight);

    // Orient car along track tangent + slight drift yaw from steering
    _carForward.copy(_framePlayer.tangent).addScaledVector(_framePlayer.right, steer * 0.16).normalize();
    _carRight.crossVectors(_carForward, _framePlayer.up).normalize();
    _carUp.crossVectors(_carRight, _carForward).normalize();

    _basisMat.makeBasis(_carRight.negate(), _carUp, _carForward);
    rig.group.position.copy(_carPos);
    rig.group.quaternion.setFromRotationMatrix(_basisMat);

    // Keep contact shadow projected down onto road/skydeck while flying
    rig.shadowPlane.position.y = 0.035 - airHeight;
    rig.shadowMat.opacity = Math.max(0.18, 0.65 - airHeight * 0.075);
    const shadowScale = Math.max(0.58, 1 - airHeight * 0.055);
    rig.shadowPlane.scale.set(shadowScale, shadowScale, 1);

    // Body roll on corners + pitch on boost/brake or aerial launch arc
    const targetRoll = -steer * 0.095;
    const airPitch = airHeight > 0.05 ? THREE.MathUtils.clamp(-airVelY * 0.022, -0.26, 0.22) : 0;
    const targetPitch = airHeight > 0.05 ? airPitch : boosting ? -0.04 : braking ? 0.045 : 0;
    rig.bodyTiltGroup.rotation.z = THREE.MathUtils.damp(rig.bodyTiltGroup.rotation.z, targetRoll, 10, dt);
    rig.bodyTiltGroup.rotation.x = THREE.MathUtils.damp(rig.bodyTiltGroup.rotation.x, targetPitch, 10, dt);

    // Front wheel steering angle & all-wheel spin
    const wheelSteer = -steer * 0.38;
    rig.frontWheelPivots[0].rotation.y = THREE.MathUtils.damp(rig.frontWheelPivots[0].rotation.y, wheelSteer, 14, dt);
    rig.frontWheelPivots[1].rotation.y = THREE.MathUtils.damp(rig.frontWheelPivots[1].rotation.y, wheelSteer, 14, dt);
    rig.wheelSpinMeshes.forEach((w) => {
      w.rotation.x += spinDelta;
    });

    // Dual-layer Nitro flames, brake LED, & glowing brake discs
    const flicker = 0.8 + Math.random() * 0.55;
    rig.nitroFlames.forEach((f) => {
      f.visible = boosting;
      if (boosting) f.scale.set(1, 1, flicker);
    });
    rig.nitroCoreFlames.forEach((f) => {
      f.visible = boosting;
      if (boosting) f.scale.set(1, 1, flicker * 0.9);
    });
    rig.brakeLightMat.emissiveIntensity = braking ? 3.2 : 1.1;
    rig.brakeDiscMat.emissiveIntensity = THREE.MathUtils.damp(
      rig.brakeDiscMat.emissiveIntensity,
      braking ? 2.4 : 0,
      10,
      dt
    );
  }

  private updateSimulation(dt: number): void {
    if (!this.trackWorld) return;
    this.trackWorld.updateAtmosphere(dt);

    // Update gantry countdown lamps
    if (this.raceState === 'countdown') {
      this.countdownTimer -= dt;
      const sec = Math.ceil(this.countdownTimer);
      if (sec < this.lastCountdownBeep && sec >= 1) {
        this.lastCountdownBeep = sec;
        this.audio.playBeep(440, 0.14);
      }
      const litCount = Math.max(0, 4 - sec);
      this.trackWorld.countdownLamps.forEach((mat, i) => {
        if (this.countdownTimer <= 0.25) {
          mat.color.set(0x22c55e);
          mat.emissive.set(0x16a34a);
          mat.emissiveIntensity = 3.2;
        } else if (i < litCount) {
          mat.color.set(0xef4444);
          mat.emissive.set(0xe10600);
          mat.emissiveIntensity = 2.8;
        } else {
          mat.color.set(0x334155);
          mat.emissive.set(0x111827);
          mat.emissiveIntensity = 0.3;
        }
      });

      if (this.countdownTimer <= 0) {
        this.raceState = 'racing';
        this.audio.playBeep(880, 0.28);
      }
    } else if (this.raceState === 'racing') {
      this.raceElapsedMs += dt * 1000;
      const fadeDone = this.raceElapsedMs > 1600;
      this.trackWorld.countdownLamps.forEach((mat) => {
        mat.emissiveIntensity = fadeDone ? 0.25 : 2.5;
      });
    }

    // Idle showcase orbit camera on Title/Menu screens
    if (this.raceState === 'idle') {
      this.showcaseAngle += dt * 0.28;
      this.placeCarOnTrack(this.playerRig, 0.991, 0, Math.sin(this.showcaseAngle) * 0.15, false, false, dt, 0);
      this.trackWorld.sampleFrame(0.991, _framePlayer);
      const radius = 8.4;
      _camDesiredPos.set(
        _framePlayer.pos.x + Math.cos(this.showcaseAngle) * radius,
        _framePlayer.pos.y + 3.2,
        _framePlayer.pos.z + Math.sin(this.showcaseAngle) * radius
      );
      _camDesiredLook.copy(_framePlayer.pos).addScaledVector(_framePlayer.up, 0.8);
      this.camCurrentPos.lerp(_camDesiredPos, 1 - Math.exp(-5 * dt));
      this.camCurrentLook.lerp(_camDesiredLook, 1 - Math.exp(-6 * dt));
      this.camera.position.copy(this.camCurrentPos);
      this.camera.lookAt(this.camCurrentLook);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 54, 6, dt);
      this.camera.updateProjectionMatrix();
      this.keyLight.target.position.copy(_framePlayer.pos);
      this.keyLight.position.copy(_framePlayer.pos).add(new THREE.Vector3(35, 55, 30));
      return;
    }

    const tuning = DIFFICULTY_TUNING[this.difficulty];

    if (this.finalLapTimer > 0) this.finalLapTimer = Math.max(0, this.finalLapTimer - dt);
    if (this.impactTimer > 0) {
      this.impactTimer = Math.max(0, this.impactTimer - dt);
      if (this.impactTimer === 0) this.impactAlert = null;
    }

    if (this.raceState === 'racing') {
      const steerInput =
        (this.inputs.right ? 1 : 0) -
        (this.inputs.left ? 1 : 0) +
        (Math.abs(this.inputs.joyX) > 0.12 ? this.inputs.joyX : 0);
      const steer = Math.max(-1, Math.min(1, steerInput));
      const gas = this.inputs.up || this.inputs.touchGas || this.inputs.joyY < -0.22;
      const brake = this.inputs.down || this.inputs.touchBrake || this.inputs.joyY > 0.3;
      const wantNitro = this.inputs.nitro || this.inputs.touchNitro;

      if (this.boostCooldown > 0) this.boostCooldown = Math.max(0, this.boostCooldown - dt);
      if (this.boostPadTimer > 0) this.boostPadTimer = Math.max(0, this.boostPadTimer - dt);
      if (this.jumpCooldown > 0) this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
      if (this.coneCooldown > 0) this.coneCooldown = Math.max(0, this.coneCooldown - dt);
      if (this.wallCooldown > 0) this.wallCooldown = Math.max(0, this.wallCooldown - dt);

      const offRoad = Math.abs(this.playerState.lateral) > 1.02 && this.airHeight <= 0.1;
      const nitroEngaged = wantNitro && this.playerState.nitro > 3 && this.playerState.speed > 12;
      const isDriftCharging =
        this.airHeight <= 0.1 &&
        !nitroEngaged &&
        !offRoad &&
        Math.abs(this.playerState.steer) > 0.52 &&
        this.playerState.speed > 26;
      this.driftCharging = isDriftCharging;

      if (nitroEngaged) {
        this.playerState.nitro = Math.max(0, this.playerState.nitro - 34 * dt);
      } else {
        const regenRate = tuning.passiveNitroRegen + (isDriftCharging ? tuning.driftNitroBonus : 0);
        this.playerState.nitro = Math.min(100, this.playerState.nitro + regenRate * dt);
      }

      // Check 3D Boost Pads on track
      for (const bp of this.trackWorld.boostPoints) {
        const distP = Math.min(Math.abs(this.playerState.progress - bp), 1 - Math.abs(this.playerState.progress - bp));
        if (distP < 0.012 && Math.abs(this.playerState.lateral) < 0.5 && this.boostCooldown <= 0 && this.airHeight <= 0.3) {
          this.boostPadTimer = 0.9;
          this.boostCooldown = 1.4;
          this.playerState.nitro = Math.min(100, this.playerState.nitro + 22);
          this.cameraShake = 0.22;
          this.audio.playBoostChime();
          for (let i = 0; i < 14; i++) {
            this.spawnParticle(
              this.playerRig.group.position,
              (Math.random() - 0.5) * 8,
              2 + Math.random() * 4,
              (Math.random() - 0.5) * 8,
              i % 2 === 0 ? '#22d3ee' : '#fde047',
              0.45
            );
          }
        }
      }

      // Check 3D Sky-Jump Launch Ramps (launches F1 car into mid-air flight!)
      for (const jp of this.trackWorld.skyJumpPoints) {
        const distP = Math.min(Math.abs(this.playerState.progress - jp), 1 - Math.abs(this.playerState.progress - jp));
        if (
          distP < 0.011 &&
          Math.abs(this.playerState.lateral) < 0.54 &&
          this.jumpCooldown <= 0 &&
          this.playerState.speed > 24 &&
          this.airHeight <= 0.2
        ) {
          this.jumpCooldown = 1.8;
          this.boostPadTimer = Math.max(this.boostPadTimer, 1.05);
          this.playerState.nitro = Math.min(100, this.playerState.nitro + 20);
          this.airVelY = 12.2 + (this.playerState.speed / tuning.boostSpeed) * 5.2;
          this.airHeight = 0.25;
          this.cameraShake = 0.25;
          this.audio.playBoostChime();
          for (let i = 0; i < 18; i++) {
            this.spawnParticle(
              this.playerRig.group.position,
              (Math.random() - 0.5) * 9,
              3 + Math.random() * 5,
              (Math.random() - 0.5) * 9,
              i % 2 === 0 ? '#facc15' : '#38bdf8',
              0.6
            );
          }
        }
      }

      // Airborne arc physics
      if (this.airHeight > 0 || this.airVelY > 0) {
        this.airVelY -= 25.5 * dt;
        this.airHeight += this.airVelY * dt;
        if (Math.random() < 0.65) {
          this.spawnParticle(
            this.playerRig.group.position,
            (Math.random() - 0.5) * 3,
            -0.5,
            (Math.random() - 0.5) * 3,
            '#38bdf8',
            0.28
          );
        }
        if (this.airHeight <= 0) {
          this.airHeight = 0;
          this.airVelY = 0;
          this.cameraShake = Math.max(this.cameraShake, 0.24);
          this.audio.playCollisionThud();
          for (let i = 0; i < 12; i++) {
            this.spawnParticle(
              this.playerRig.group.position,
              (Math.random() - 0.5) * 8,
              1.5 + Math.random() * 3,
              (Math.random() - 0.5) * 8,
              '#fde047',
              0.38
            );
          }
        }
      }

      // Check 3D Chicane Traffic Cones (Obstacles)
      for (const obs of this.trackWorld.obstacles) {
        const distP = Math.min(
          Math.abs(this.playerState.progress - obs.progress),
          1 - Math.abs(this.playerState.progress - obs.progress)
        );
        if (distP < 0.0058 && Math.abs(this.playerState.lateral - obs.lateral) < 0.2 && this.coneCooldown <= 0 && this.airHeight < 0.9) {
          this.coneCooldown = 0.7;
          this.boostPadTimer = 0;
          this.playerState.speed *= tuning.conePenaltyKeep;
          this.cameraShake = Math.max(this.cameraShake, 0.36);
          this.impactAlert = 'ĐỤNG CHƯỚNG NGẠI!';
          this.impactTimer = 1.1;
          this.audio.playCollisionThud();
          for (let i = 0; i < 16; i++) {
            this.spawnParticle(
              this.playerRig.group.position,
              (Math.random() - 0.5) * 10,
              3 + Math.random() * 5,
              (Math.random() - 0.5) * 10,
              i % 2 === 0 ? '#f97316' : '#f8fafc',
              0.55
            );
          }
          break;
        }
      }

      const boosting = nitroEngaged || this.boostPadTimer > 0;
      this.playerState.boosting = boosting;

      const maxSpeed = boosting ? tuning.boostSpeed : offRoad ? tuning.offRoadMax : tuning.maxSpeed;
      if (boosting) {
        this.playerState.speed += (tuning.accel + 28) * dt;
      } else if (gas) {
        this.playerState.speed += tuning.accel * dt;
      } else if (brake) {
        this.playerState.speed -= 78 * dt;
      } else {
        this.playerState.speed -= 20 * dt;
      }

      if (offRoad && this.playerState.speed > maxSpeed) {
        this.playerState.speed -= 62 * dt;
      }
      this.playerState.speed = Math.max(0, Math.min(maxSpeed, this.playerState.speed));

      this.trackWorld.sampleFrame(this.playerState.progress, _framePlayer);
      const speedRatio = this.playerState.speed / tuning.maxSpeed;
      this.playerState.steer = THREE.MathUtils.damp(this.playerState.steer, steer, 11, dt);

      // Lateral steering + realistic high-speed centrifugal drift force on corners
      const clampedCurv = Math.max(-3.2, Math.min(3.2, _framePlayer.curvature));
      this.playerState.lateral += this.playerState.steer * 1.48 * Math.max(0.25, speedRatio) * dt;
      this.playerState.lateral -=
        clampedCurv * tuning.centrifugalPush * Math.pow(Math.max(0.1, speedRatio), 1.32) * dt;

      // Barrier collision bounce & speed loss
      if (Math.abs(this.playerState.lateral) >= 1.25) {
        this.playerState.lateral = Math.sign(this.playerState.lateral) * 1.12;
        if (this.wallCooldown <= 0 && this.playerState.speed > 14) {
          this.wallCooldown = 0.55;
          this.playerState.speed *= tuning.wallBounceSpeedKeep;
          this.cameraShake = Math.max(this.cameraShake, 0.34);
          this.impactAlert = 'VA TƯỜNG RÀO!';
          this.impactTimer = 1.0;
          this.audio.playWallScrape();
          for (let i = 0; i < 12; i++) {
            this.spawnParticle(
              this.playerRig.group.position,
              (Math.random() - 0.5) * 8,
              2 + Math.random() * 4,
              (Math.random() - 0.5) * 8,
              i % 2 === 0 ? '#fde047' : '#ef4444',
              0.42
            );
          }
        }
      }

      // Advance along closed 3D spline
      const prevProg = this.playerState.progress;
      const deltaProg = (this.playerState.speed * dt) / this.trackWorld.totalLength;
      this.playerState.progress = (prevProg + deltaProg) % 1;

      // Track sector checkpoints cleanly so starting at 0.991 NEVER falsely counts Lap 2
      if (!this.crossedStartOnce && this.playerState.progress >= 0.01 && this.playerState.progress < 0.25) {
        this.crossedStartOnce = true;
      }
      if (this.crossedStartOnce && this.playerState.progress >= 0.28 && this.playerState.progress <= 0.56) {
        this.sector1Passed = true;
      }
      if (this.sector1Passed && this.playerState.progress >= 0.62 && this.playerState.progress <= 0.92) {
        this.sector2Passed = true;
      }

      // Valid Finish/Lap Crossing only after clearing Sector 1 & Sector 2
      if (prevProg > 0.85 && this.playerState.progress < 0.18 && this.sector1Passed && this.sector2Passed) {
        this.sector1Passed = false;
        this.sector2Passed = false;
        this.playerState.lap += 1;

        if (this.playerState.lap > this.trackDef.laps) {
          this.playerState.finished = true;
          this.playerState.finishTimeMs = this.raceElapsedMs;
          this.raceState = 'finished';
          this.celebrationTimer = 0;
          this.fireworkTimer = 0;
          this.audio.updateEngine(0, false, false);
          this.audio.playVictoryFanfare();
          this.onSendTelemetry(this.playerState);

          // Launch immediate celebration firework burst around the finish gantry!
          const gPos = this.trackWorld.gantryOrigin.pos;
          this.spawnFireworkBurst(gPos.clone().add(new THREE.Vector3(-6, 9.5, 0)));
          this.spawnFireworkBurst(gPos.clone().add(new THREE.Vector3(6, 10.5, 0)));

          this.emitHud();
          this.clearFinishTimeout();
          this.finishModalTimeout = window.setTimeout(() => {
            if (!this.disposed) this.triggerFinish();
          }, 950);
        } else {
          this.audio.playLapFanfare();
          if (this.playerState.lap === this.trackDef.laps) {
            this.finalLapTimer = 2.6;
          }
        }
      }

      // Drift smoke / Off-road dust particles
      if ((offRoad || isDriftCharging) && this.playerState.speed > 24 && Math.random() < 0.72) {
        this.spawnParticle(
          this.playerRig.group.position,
          (Math.random() - 0.5) * 4,
          1.2 + Math.random() * 2,
          (Math.random() - 0.5) * 4,
          offRoad ? this.trackDef.theme.groundColor : '#e2e8f0',
          0.35
        );
      }

      // Check collision with remote real peers
      for (const peer of this.remotePeers) {
        const dp = Math.abs(peer.telemetry.progress - this.playerState.progress);
        const dl = Math.abs(peer.telemetry.lateral - this.playerState.lateral);
        if (dp < 0.008 && dl < 0.25) {
          this.playerState.speed *= 0.86;
          this.cameraShake = Math.max(this.cameraShake, 0.25);
          this.audio.playCollisionThud();
        }
      }

      this.audio.updateEngine(speedRatio, boosting, true);
      this.wheelSpinAngle = (this.playerState.speed * dt) / 0.4;
      this.placeCarOnTrack(
        this.playerRig,
        this.playerState.progress,
        this.playerState.lateral,
        this.playerState.steer,
        boosting,
        brake && this.playerState.speed > 3 && this.airHeight <= 0.1,
        dt,
        this.wheelSpinAngle,
        this.airHeight,
        this.airVelY
      );
    } else if (this.raceState === 'finished') {
      // Victory Celebration Coast + 3D Fireworks + Gantry Light Show
      this.celebrationTimer += dt;
      this.fireworkTimer -= dt;
      if (this.fireworkTimer <= 0) {
        this.fireworkTimer = 0.55;
        const burstCenter = this.playerRig.group.position
          .clone()
          .add(new THREE.Vector3((Math.random() - 0.5) * 18, 6.5 + Math.random() * 5, (Math.random() - 0.5) * 18));
        this.spawnFireworkBurst(burstCenter);
      }

      // Flash gantry lights in celebratory gold/cyan/emerald alternation
      const flashIdx = Math.floor(this.celebrationTimer * 6) % 3;
      const celebCols = [0xfacc15, 0x22d3ee, 0x22c55e];
      this.trackWorld.countdownLamps.forEach((mat, idx) => {
        const c = celebCols[(idx + flashIdx) % 3];
        mat.color.setHex(c);
        mat.emissive.setHex(c);
        mat.emissiveIntensity = 3.4;
      });

      this.playerState.speed *= Math.exp(-0.95 * dt);
      const deltaProg = (this.playerState.speed * dt) / this.trackWorld.totalLength;
      this.playerState.progress = (this.playerState.progress + deltaProg) % 1;
      const spin = (this.playerState.speed * dt) / 0.4;
      this.placeCarOnTrack(this.playerRig, this.playerState.progress, this.playerState.lateral, 0, false, false, dt, spin);
    } else {
      // Countdown: car sits idle on starting grid
      this.placeCarOnTrack(this.playerRig, this.playerState.progress, this.playerState.lateral, 0, false, false, dt, 0);
    }

    // Update Remote Real Bluetooth / Offline P2P Cars
    for (const peer of this.remotePeers) {
      const entry = this.remoteCars.get(peer.id);
      if (!entry) continue;
      let diff = peer.telemetry.progress - entry.smoothProgress;
      if (diff > 0.5) diff -= 1;
      if (diff < -0.5) diff += 1;
      entry.smoothProgress = (entry.smoothProgress + diff * Math.min(1, 12 * dt) + 1) % 1;
      entry.smoothLateral = THREE.MathUtils.damp(entry.smoothLateral, peer.telemetry.lateral, 10, dt);

      const spin = (peer.telemetry.speed * dt) / 0.4;
      this.placeCarOnTrack(
        entry.rig,
        entry.smoothProgress,
        entry.smoothLateral,
        peer.telemetry.steer,
        peer.telemetry.boosting,
        false,
        dt,
        spin
      );
    }

    // Update Pooled 3D Particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummyParticle.scale.setScalar(0);
      } else {
        p.pos.addScaledVector(p.vel, dt);
        p.vel.y -= 9.5 * dt;
        const s = (p.life / p.maxLife) * 1.45;
        _dummyParticle.position.copy(p.pos);
        _dummyParticle.scale.setScalar(s);
      }
      _dummyParticle.updateMatrix();
      this.particleInst.setMatrixAt(i, _dummyParticle.matrix);
    }
    this.particleInst.instanceMatrix.needsUpdate = true;

    // Camera: Victory Orbit during finish celebration OR Chase Camera during race
    this.trackWorld.sampleFrame(this.playerState.progress, _framePlayer);
    const halfW = this.trackWorld.roadWidth * 0.5;
    _carPos
      .copy(_framePlayer.pos)
      .addScaledVector(_framePlayer.right, this.playerState.lateral * halfW)
      .addScaledVector(_framePlayer.up, this.airHeight);

    if (this.raceState === 'finished') {
      const orbitAng = this.celebrationTimer * 0.72 + 0.6;
      const rad = 9.5;
      _camDesiredPos.set(
        _carPos.x + Math.cos(orbitAng) * rad,
        _carPos.y + 3.4,
        _carPos.z + Math.sin(orbitAng) * rad
      );
      _camDesiredLook.copy(_carPos).add(new THREE.Vector3(0, 1.3, 0));
    } else if (this.cameraView === 'cockpit') {
      // Driver T-Cam / Cockpit Halo POV right above the visor & front wishbones
      _camDesiredPos
        .copy(_carPos)
        .addScaledVector(_framePlayer.tangent, -0.35)
        .addScaledVector(_framePlayer.up, 1.38)
        .addScaledVector(_framePlayer.right, -this.playerState.steer * 0.14);
      _camDesiredLook
        .copy(_carPos)
        .addScaledVector(_framePlayer.tangent, 22)
        .addScaledVector(_framePlayer.up, 0.92);
    } else if (this.cameraView === 'bumper') {
      // Ultra-low cinematic GTA action bumper cam just millimeters above tarmac
      _camDesiredPos
        .copy(_carPos)
        .addScaledVector(_framePlayer.tangent, 2.5)
        .addScaledVector(_framePlayer.up, 0.62);
      _camDesiredLook
        .copy(_carPos)
        .addScaledVector(_framePlayer.tangent, 24)
        .addScaledVector(_framePlayer.up, 0.78);
    } else {
      const chaseDist = this.playerState.boosting ? 8.1 : 6.85;
      const chaseHeight = 2.65 + (this.airHeight > 0.2 ? 0.65 : 0);
      _camDesiredPos
        .copy(_carPos)
        .addScaledVector(_framePlayer.tangent, -chaseDist)
        .addScaledVector(_framePlayer.up, chaseHeight)
        .addScaledVector(_framePlayer.right, -this.playerState.steer * 0.85);

      _camDesiredLook
        .copy(_carPos)
        .addScaledVector(_framePlayer.tangent, 12.5)
        .addScaledVector(_framePlayer.up, 1.0)
        .addScaledVector(_framePlayer.right, this.playerState.steer * 0.45);
    }

    if (this.raceState !== 'finished') {
      if (this.playerState.speed > 55) {
        const rumble = ((this.playerState.speed - 55) / 50) * (this.cameraView === 'chase' ? 0.03 : 0.018);
        _camDesiredPos.x += (Math.random() - 0.5) * rumble;
        _camDesiredPos.y += (Math.random() - 0.5) * rumble;
      }

      if (this.cameraShake > 0) {
        this.cameraShake = Math.max(0, this.cameraShake - dt * 1.2);
        _camDesiredPos.x += (Math.random() - 0.5) * this.cameraShake * 1.25;
        _camDesiredPos.y += (Math.random() - 0.5) * this.cameraShake * 1.25;
      }
    }

    const snapCam = this.cameraView !== 'chase' && this.raceState === 'racing';
    const posAlpha = snapCam ? 1 - Math.exp(-32 * dt) : 1 - Math.exp(-11 * dt);
    const lookAlpha = snapCam ? 1 - Math.exp(-36 * dt) : 1 - Math.exp(-14 * dt);
    this.camCurrentPos.lerp(_camDesiredPos, posAlpha);
    this.camCurrentLook.lerp(_camDesiredLook, lookAlpha);

    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);

    const baseFov = this.cameraView === 'bumper' ? 68 : this.cameraView === 'cockpit' ? 66 : 60;
    const targetFov =
      this.raceState === 'finished'
        ? 58
        : baseFov + (this.playerState.speed / tuning.boostSpeed) * 19 + (this.playerState.boosting ? 6 : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
    this.camera.updateProjectionMatrix();

    // Update GTA 7 Filmic Motion Blur & Chromatic Shader uniforms
    const rawSpeedRatio = this.raceState === 'racing' ? Math.max(0, (this.playerState.speed - 28) / (tuning.boostSpeed - 28)) : 0;
    const rawBoost = this.raceState === 'racing' && this.playerState.boosting ? 1 : 0;
    this.smoothSpeedShader = THREE.MathUtils.damp(this.smoothSpeedShader, rawSpeedRatio, 8, dt);
    this.smoothBoostShader = THREE.MathUtils.damp(this.smoothBoostShader, rawBoost, 9, dt);
    if (this.cinemaPass) {
      this.cinemaPass.uniforms['uSpeedRatio'].value = this.smoothSpeedShader;
      this.cinemaPass.uniforms['uBoost'].value = this.smoothBoostShader;
    }

    // Keep shadow frustum tightly centered around the player car aligned with the sky sun
    this.keyLight.target.position.copy(_carPos);
    this.keyLight.position.copy(_carPos).add(this.sunLightOffset);

    // Periodic Telemetry broadcast (20Hz during active race)
    this.telemetryEmitAccum += dt;
    if (this.mode === 'multi' && this.telemetryEmitAccum >= 0.05) {
      this.telemetryEmitAccum = 0;
      this.onSendTelemetry(this.playerState);
    }

    // Periodic HUD update (~20Hz so React never slows the 60fps loop)
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private emitHud(): void {
    if (!this.trackWorld) return;

    const totalRacers = 1 + this.remotePeers.length;
    const playerLapOffset =
      !this.crossedStartOnce && this.playerState.lap === 1 && this.playerState.progress > 0.85
        ? this.playerState.progress - 1
        : this.playerState.progress;
    const playerProg = (this.playerState.lap - 1) + playerLapOffset;
    let rank = 1;
    for (const p of this.remotePeers) {
      const rOffset = p.telemetry.lap === 1 && p.telemetry.progress > 0.85 ? p.telemetry.progress - 1 : p.telemetry.progress;
      const rp = (p.telemetry.lap - 1) + rOffset;
      if (rp > playerProg) rank += 1;
    }

    const pts = this.trackWorld.minimapPoints;
    const markers: MinimapMarker[] = [];

    const pIdx = Math.floor(((this.playerState.progress % 1) + 1) % 1 * pts.length) % pts.length;
    if (pts[pIdx]) {
      markers.push({
        id: 'player',
        x: pts[pIdx].x,
        y: pts[pIdx].y,
        color: this.playerPalette.primary,
        isPlayer: true,
      });
    }

    this.remotePeers.forEach((peer) => {
      const rIdx = Math.floor(((peer.telemetry.progress % 1) + 1) % 1 * pts.length) % pts.length;
      if (pts[rIdx]) {
        markers.push({
          id: peer.id,
          x: pts[rIdx].x,
          y: pts[rIdx].y,
          color: peer.palette.primary,
          isPlayer: false,
        });
      }
    });

    this.trackWorld.sampleFrame(this.playerState.progress, _framePlayer);
    const altitudeM = Math.max(0, Math.round(_framePlayer.pos.y + this.airHeight));

    this.onHudUpdate({
      raceState: this.raceState,
      countdownSec: Math.max(0, Math.ceil(this.countdownTimer)),
      lap: Math.min(this.playerState.lap, this.trackDef.laps),
      totalLaps: this.trackDef.laps,
      elapsedMs: this.raceElapsedMs,
      speedKmh: Math.round(this.playerState.speed * 4.8),
      nitro: this.playerState.nitro,
      boosting: this.playerState.boosting,
      rank,
      totalRacers,
      minimapMarkers: markers,
      offRoad: Math.abs(this.playerState.lateral) > 1.02 && this.airHeight <= 0.1,
      finalLap: this.finalLapTimer > 0,
      driftCharging: this.driftCharging,
      impactAlert: this.impactAlert,
      celebrating: this.raceState === 'finished',
      airborne: this.airHeight > 0.25,
      altitudeM,
      cameraView: this.cameraView,
    });
  }

  private triggerFinish(): void {
    const standings: FinishStanding[] = [
      {
        id: 'local',
        name: this.playerName,
        timeMs: this.playerState.finishTimeMs,
        isPlayer: true,
        color: this.playerPalette.primary,
        sourceLabel: 'Bạn',
        finished: true,
      },
      ...this.remotePeers.map((p) => {
        const remainingLaps = Math.max(0, this.trackDef.laps - p.telemetry.lap + (1 - p.telemetry.progress));
        const estTime = p.telemetry.finished
          ? p.telemetry.finishTimeMs
          : this.raceElapsedMs + remainingLaps * 17500;
        const sourceMap = {
          'ble-gatt': 'Bluetooth BLE',
          'android-ble': 'Android BLE',
          'offline-webrtc': 'Offline P2P',
          'local-tab': 'Local Tab',
        } as const;
        return {
          id: p.id,
          name: p.name,
          timeMs: estTime,
          isPlayer: false,
          color: p.palette.primary,
          sourceLabel: sourceMap[p.source],
          finished: p.telemetry.finished,
        };
      }),
    ].sort((a, b) => a.timeMs - b.timeMs);

    this.onFinishCallback(standings, this.playerState.finishTimeMs);
  }

  public getMinimapPath(): { x: number; y: number }[] {
    return this.trackWorld?.minimapPoints || [];
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;

    this.updateSimulation(dt);
    if (!this.isSoftwareGl && this.quality === 'ultra4k' && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.scheduleNextTick();
  };

  public dispose(): void {
    this.disposed = true;
    this.clearFinishTimeout();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.disposeComposer();
    this.playerRig.dispose();
    for (const entry of this.remoteCars.values()) {
      entry.rig.dispose();
    }
    this.remoteCars.clear();

    this.trackWorld?.dispose();
    this.contactShadowTex.dispose();
    this.particleInst.geometry.dispose();
    (this.particleInst.material as THREE.Material).dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
