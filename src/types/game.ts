export type TrackId = 'city' | 'desert' | 'neon';

export type Lang = 'vi' | 'en';

export type GraphicsQuality = 'ultra4k' | 'hd';

export type CameraView = 'chase' | 'bumper' | 'cockpit';

export type GameScreen = 'splash' | 'menu' | 'bluetooth' | 'racing' | 'finished';

export type GameMode = 'solo' | 'multi';

export type DifficultyLevel = 'normal' | 'hard' | 'pro';

export type VoiceEffectId = 'radio' | 'robot' | 'deep' | 'high' | 'clean';

export type PeerSource = 'ble-gatt' | 'android-ble' | 'offline-webrtc' | 'local-tab';

export interface CarPalette {
  id: string;
  name: string;
  primary: string;
  accent: string;
  dark: string;
  helmet: string;
}

export interface TrackTheme {
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  groundColor: string;
  groundAccent: string;
  roadColor: string;
  curbA: string;
  curbB: string;
  propType: 'palm' | 'cactus' | 'neon';
  night: boolean;
}

export interface TrackObstacle {
  progress: number;
  lateral: number;
  minDifficulty: DifficultyLevel;
}

export interface TrackDefinition {
  id: TrackId;
  name: string;
  sub: string;
  accent: string;
  badge: string;
  laps: number;
  roadWidth: number;
  waypoints3D: [number, number, number][];
  boostProgressPoints: number[];
  skyJumpPoints: number[];
  obstacles: TrackObstacle[];
  theme: TrackTheme;
}

export interface RacerTelemetry {
  progress: number; // 0..1 around closed spline
  lateral: number; // -1.35..1.35 normalized to half road width
  speed: number; // world units / s
  steer: number; // -1..1
  lap: number; // 1-based
  nitro: number; // 0..100
  boosting: boolean;
  finished: boolean;
  finishTimeMs: number;
}

export interface RemotePeer {
  id: string;
  name: string;
  palette: CarPalette;
  source: PeerSource;
  signalLabel: string;
  connectedAt: number;
  lastSeen: number;
  telemetry: RacerTelemetry;
}

export interface ChatMessage {
  id: string;
  sender: string;
  text: string;
  isSelf: boolean;
  timestamp: number;
  voiceEffect?: VoiceEffectId;
  audioBuffer?: Float32Array;
  sampleRate?: number;
}

export interface LeaderboardEntry {
  name: string;
  timeMs: number;
  region: string;
  isPlayer?: boolean;
}

export interface SaveData {
  playerName: string;
  selectedPaletteId: string;
  difficulty: DifficultyLevel;
  lang: Lang;
  quality: GraphicsQuality;
  gps: {
    lat: number;
    lon: number;
    label: string;
  } | null;
  records: Record<TrackId, LeaderboardEntry[]>;
}

export interface MinimapMarker {
  id: string;
  x: number;
  y: number;
  color: string;
  isPlayer: boolean;
}

export interface HudSnapshot {
  raceState: 'idle' | 'countdown' | 'racing' | 'finished';
  countdownSec: number;
  lap: number;
  totalLaps: number;
  elapsedMs: number;
  speedKmh: number;
  nitro: number;
  boosting: boolean;
  rank: number;
  totalRacers: number;
  minimapMarkers: MinimapMarker[];
  offRoad: boolean;
  finalLap: boolean;
  driftCharging: boolean;
  impactAlert: string | null;
  celebrating: boolean;
  airborne: boolean;
  altitudeM: number;
  cameraView: CameraView;
}

export interface FinishStanding {
  id: string;
  name: string;
  timeMs: number;
  isPlayer: boolean;
  color: string;
  sourceLabel: string;
  finished: boolean;
}
