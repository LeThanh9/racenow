import type {
  CarPalette,
  DifficultyLevel,
  LeaderboardEntry,
  SaveData,
  TrackDefinition,
  TrackId,
} from '../types/game';

export interface DifficultyTuning {
  id: DifficultyLevel;
  label: string;
  desc: string;
  maxSpeed: number;
  boostSpeed: number;
  offRoadMax: number;
  accel: number;
  centrifugalPush: number;
  wallBounceSpeedKeep: number;
  conePenaltyKeep: number;
  passiveNitroRegen: number;
  driftNitroBonus: number;
}

export const DIFFICULTY_TUNING: Record<DifficultyLevel, DifficultyTuning> = {
  normal: {
    id: 'normal',
    label: 'Chuẩn',
    desc: 'Vừa tay · Chướng ngại vừa phải',
    maxSpeed: 64,
    boostSpeed: 84,
    offRoadMax: 34,
    accel: 42,
    centrifugalPush: 0.28,
    wallBounceSpeedKeep: 0.72,
    conePenaltyKeep: 0.78,
    passiveNitroRegen: 6.5,
    driftNitroBonus: 12,
  },
  hard: {
    id: 'hard',
    label: 'Khó (Pro)',
    desc: 'Văng cua mạnh · Nhiều chướng ngại & phạt va chạm',
    maxSpeed: 72,
    boostSpeed: 93,
    offRoadMax: 28,
    accel: 46,
    centrifugalPush: 0.44,
    wallBounceSpeedKeep: 0.56,
    conePenaltyKeep: 0.65,
    passiveNitroRegen: 3.0,
    driftNitroBonus: 15,
  },
  pro: {
    id: 'pro',
    label: 'Siêu Khó F1',
    desc: 'Tốc độ cực đại · Cua gắt, hẹp đường & Nitro tự drift',
    maxSpeed: 80,
    boostSpeed: 104,
    offRoadMax: 22,
    accel: 52,
    centrifugalPush: 0.58,
    wallBounceSpeedKeep: 0.44,
    conePenaltyKeep: 0.54,
    passiveNitroRegen: 1.2,
    driftNitroBonus: 18,
  },
};

export const CAR_PALETTES: CarPalette[] = [
  {
    id: 'crimson',
    name: 'Scuderia Red',
    primary: '#e10600',
    accent: '#fde047',
    dark: '#7f1d1d',
    helmet: '#facc15',
  },
  {
    id: 'azure',
    name: 'Apex Cyan',
    primary: '#0284c7',
    accent: '#7dd3fc',
    dark: '#0c4a6e',
    helmet: '#f8fafc',
  },
  {
    id: 'solar',
    name: 'Solar Gold',
    primary: '#eab308',
    accent: '#fef08a',
    dark: '#713f12',
    helmet: '#ef4444',
  },
  {
    id: 'violet',
    name: 'Cyber Violet',
    primary: '#9333ea',
    accent: '#e9d5ff',
    dark: '#4c1d95',
    helmet: '#22d3ee',
  },
  {
    id: 'emerald',
    name: 'Aston Emerald',
    primary: '#059669',
    accent: '#6ee7b7',
    dark: '#064e3b',
    helmet: '#fde047',
  },
];

export const TRACKS: TrackDefinition[] = [
  {
    id: 'city',
    name: 'Candy Coast GP',
    sub: 'Cầu vượt biển trên không (24m) · Bệ phóng bay & cua tốc độ cao',
    accent: '#22d3ee',
    badge: 'Đường bay biển',
    laps: 3,
    roadWidth: 14.2,
    waypoints3D: [
      [0, 0, 0],
      [98, 0.8, 0],
      [188, 12.0, 26],
      [230, 24.0, 98],
      [182, 21.5, 164],
      [98, 9.5, 142],
      [52, 16.5, 198],
      [-34, 18.0, 206],
      [-112, 8.5, 148],
      [-108, 1.5, 62],
      [-58, 0.0, 4],
    ],
    boostProgressPoints: [0.1, 0.43, 0.72, 0.9],
    skyJumpPoints: [0.14, 0.65],
    obstacles: [
      { progress: 0.21, lateral: -0.35, minDifficulty: 'normal' },
      { progress: 0.31, lateral: 0.42, minDifficulty: 'normal' },
      { progress: 0.38, lateral: -0.48, minDifficulty: 'hard' },
      { progress: 0.4, lateral: 0.16, minDifficulty: 'pro' },
      { progress: 0.53, lateral: 0.38, minDifficulty: 'normal' },
      { progress: 0.6, lateral: -0.44, minDifficulty: 'hard' },
      { progress: 0.79, lateral: 0.46, minDifficulty: 'normal' },
      { progress: 0.85, lateral: -0.35, minDifficulty: 'hard' },
      { progress: 0.93, lateral: 0.32, minDifficulty: 'pro' },
    ],
    theme: {
      skyTop: '#0284c7',
      skyHorizon: '#bae6fd',
      fogColor: '#a8d5ec',
      fogDensity: 0.0014,
      sunColor: '#fff1d6',
      sunIntensity: 2.4,
      hemiSky: '#7dd3fc',
      hemiGround: '#243b1e',
      hemiIntensity: 0.85,
      groundColor: '#2d4a22',
      groundAccent: '#3f6212',
      roadColor: '#1f2633',
      curbA: '#dc2626',
      curbB: '#e2e8f0',
      propType: 'palm',
      night: false,
    },
  },
  {
    id: 'desert',
    name: 'Sunset Canyon GP',
    sub: 'Cầu cạn hẻm núi 28m · Dốc bay ngoạn mục & cua chữ S',
    accent: '#fb923c',
    badge: 'Cầu bay hẻm núi',
    laps: 3,
    roadWidth: 13.6,
    waypoints3D: [
      [0, 0, 0],
      [96, 2.5, -12],
      [192, 16.5, 42],
      [204, 28.0, 120],
      [242, 23.0, 186],
      [164, 9.5, 240],
      [52, 18.0, 212],
      [-34, 7.5, 150],
      [-112, 21.0, 178],
      [-168, 9.5, 96],
      [-90, 0.5, 16],
    ],
    boostProgressPoints: [0.11, 0.42, 0.66, 0.87],
    skyJumpPoints: [0.17, 0.5],
    obstacles: [
      { progress: 0.08, lateral: 0.42, minDifficulty: 'normal' },
      { progress: 0.24, lateral: -0.4, minDifficulty: 'normal' },
      { progress: 0.3, lateral: 0.22, minDifficulty: 'hard' },
      { progress: 0.35, lateral: -0.5, minDifficulty: 'pro' },
      { progress: 0.49, lateral: -0.35, minDifficulty: 'normal' },
      { progress: 0.57, lateral: 0.44, minDifficulty: 'hard' },
      { progress: 0.78, lateral: -0.4, minDifficulty: 'normal' },
      { progress: 0.83, lateral: 0.36, minDifficulty: 'hard' },
      { progress: 0.92, lateral: -0.28, minDifficulty: 'pro' },
    ],
    theme: {
      skyTop: '#4c1d95',
      skyHorizon: '#fb923c',
      fogColor: '#d98a5f',
      fogDensity: 0.0016,
      sunColor: '#ffbe7b',
      sunIntensity: 2.6,
      hemiSky: '#f97316',
      hemiGround: '#431407',
      hemiIntensity: 0.78,
      groundColor: '#8c3b19',
      groundAccent: '#6d2c12',
      roadColor: '#27201c',
      curbA: '#eab308',
      curbB: '#1c1917',
      propType: 'cactus',
      night: false,
    },
  },
  {
    id: 'neon',
    name: 'Cyber Tokyo Night',
    sub: 'Cao tốc tầng không 32m xuyên tòa nhà Neon · Thử thách cực đại',
    accent: '#f472b6',
    badge: 'Cao tốc trên không',
    laps: 3,
    roadWidth: 13.0,
    waypoints3D: [
      [0, 0, 0],
      [108, 1.2, 0],
      [198, 16.0, -30],
      [264, 30.0, 40],
      [234, 32.0, 128],
      [154, 18.0, 134],
      [138, 25.0, 208],
      [54, 11.0, 248],
      [-48, 22.0, 204],
      [-140, 14.0, 194],
      [-172, 7.5, 98],
      [-94, 0.8, 24],
    ],
    boostProgressPoints: [0.1, 0.36, 0.64, 0.86],
    skyJumpPoints: [0.15, 0.62],
    obstacles: [
      { progress: 0.07, lateral: -0.38, minDifficulty: 'normal' },
      { progress: 0.22, lateral: 0.4, minDifficulty: 'normal' },
      { progress: 0.28, lateral: -0.25, minDifficulty: 'hard' },
      { progress: 0.33, lateral: 0.48, minDifficulty: 'pro' },
      { progress: 0.47, lateral: -0.42, minDifficulty: 'normal' },
      { progress: 0.54, lateral: 0.35, minDifficulty: 'hard' },
      { progress: 0.69, lateral: -0.36, minDifficulty: 'normal' },
      { progress: 0.77, lateral: 0.42, minDifficulty: 'hard' },
      { progress: 0.89, lateral: -0.2, minDifficulty: 'pro' },
      { progress: 0.92, lateral: 0.45, minDifficulty: 'hard' },
    ],
    theme: {
      skyTop: '#040611',
      skyHorizon: '#1e1b4b',
      fogColor: '#0e0b22',
      fogDensity: 0.0019,
      sunColor: '#c084fc',
      sunIntensity: 1.7,
      hemiSky: '#38bdf8',
      hemiGround: '#090d16',
      hemiIntensity: 0.95,
      groundColor: '#0c101b',
      groundAccent: '#161e31',
      roadColor: '#161c28',
      curbA: '#22d3ee',
      curbB: '#f472b6',
      propType: 'neon',
      night: true,
    },
  },
];

export const BENCHMARKS: Record<TrackId, LeaderboardEntry[]> = {
  city: [
    { name: 'APEX-MINH', timeMs: 46500, region: 'Khu vực mẫu' },
    { name: 'NEMP-PRO', timeMs: 51200, region: 'Khu vực mẫu' },
    { name: 'NERD-GT', timeMs: 56800, region: 'Khu vực mẫu' },
  ],
  desert: [
    { name: 'ASTRAL-01', timeMs: 51400, region: 'Khu vực mẫu' },
    { name: 'SUNSET-K', timeMs: 56900, region: 'Khu vực mẫu' },
    { name: 'TURBO-VN', timeMs: 62500, region: 'Khu vực mẫu' },
  ],
  neon: [
    { name: 'NEON-ACE', timeMs: 54800, region: 'Khu vực mẫu' },
    { name: 'CYBER-77', timeMs: 60400, region: 'Khu vực mẫu' },
    { name: 'DRIFT-X', timeMs: 66900, region: 'Khu vực mẫu' },
  ],
};

const STORAGE_KEY = 'race_now_3d_save_v2';

export function loadSaveData(): SaveData {
  const defaults: SaveData = {
    playerName: 'RACER-01',
    selectedPaletteId: 'crimson',
    difficulty: 'hard',
    lang: 'vi',
    quality: 'ultra4k',
    gps: null,
    records: {
      city: [...BENCHMARKS.city],
      desert: [...BENCHMARKS.desert],
      neon: [...BENCHMARKS.neon],
    },
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const diff = parsed.difficulty;
    return {
      playerName: parsed.playerName || defaults.playerName,
      selectedPaletteId: parsed.selectedPaletteId || defaults.selectedPaletteId,
      difficulty: diff === 'normal' || diff === 'hard' || diff === 'pro' ? diff : 'hard',
      lang: parsed.lang === 'en' ? 'en' : 'vi',
      quality: parsed.quality === 'hd' ? 'hd' : 'ultra4k',
      gps: parsed.gps ?? null,
      records: {
        city: parsed.records?.city?.length ? parsed.records.city : [...BENCHMARKS.city],
        desert: parsed.records?.desert?.length ? parsed.records.desert : [...BENCHMARKS.desert],
        neon: parsed.records?.neon?.length ? parsed.records.neon : [...BENCHMARKS.neon],
      },
    };
  } catch {
    return defaults;
  }
}

export function persistSaveData(save: SaveData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatRaceTime(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const hundredths = Math.floor((clamped % 1000) / 10);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}
