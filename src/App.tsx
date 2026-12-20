import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bluetooth, Flag, MapPin, Play, RotateCcw, RotateCw, Smartphone, Sparkles, Trophy, Volume2, VolumeX } from 'lucide-react';
import type {
  ChatMessage,
  DifficultyLevel,
  FinishStanding,
  GameMode,
  GameScreen,
  GraphicsQuality,
  HudSnapshot,
  Lang,
  RacerTelemetry,
  RemotePeer,
  SaveData,
  TrackId,
  VoiceEffectId,
} from './types/game';
import {
  CAR_PALETTES,
  formatRaceTime,
  loadSaveData,
  persistSaveData,
  TRACKS,
} from './data/tracks';
import { DIFFICULTY_TEXT, TRACK_TEXT, UI_COPY } from './data/i18n';
import { RaceAudioSynth } from './engine/audioSynth';
import { RaceSceneController } from './engine/RaceSceneController';
import { OfflineBluetoothTransport } from './comms/bluetoothTransport';
import { playAudioSamples, VOICE_SAMPLE_RATE } from './comms/voiceCodec';
import { AndroidApkModal } from './components/AndroidApkModal';
import { BluetoothLobbyModal } from './components/BluetoothLobbyModal';
import { LeaderboardModal } from './components/LeaderboardModal';
import { RacingHud } from './components/RacingHud';
import { useMobileLandscape } from './hooks/useMobileLandscape';
import { usePWAInstall } from './hooks/usePWAInstall';

function makeTrackPreviewSvg(trackIdx: number): string {
  const track = TRACKS[trackIdx];
  const pts = track.waypoints3D;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  pts.forEach(([x, , z]) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  });
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  return (
    pts
      .map(([x, , z], i) => {
        const sx = 10 + ((x - minX) / span) * 80;
        const sy = 8 + ((z - minZ) / span) * 44;
        return `${i === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
      })
      .join(' ') + ' Z'
  );
}

const INITIAL_HUD: HudSnapshot = {
  raceState: 'idle',
  countdownSec: 3,
  lap: 1,
  totalLaps: 3,
  elapsedMs: 0,
  speedKmh: 0,
  nitro: 100,
  boosting: false,
  rank: 1,
  totalRacers: 1,
  minimapMarkers: [],
  offRoad: false,
  finalLap: false,
  driftCharging: false,
  impactAlert: null,
  celebrating: false,
  airborne: false,
  altitudeM: 0,
  cameraView: 'chase',
};

const CONFETTI_PIECES = Array.from({ length: 28 }, (_, i) => ({
  id: i,
  left: `${(i * 3.7 + (i % 5) * 1.4) % 98}%`,
  color: ['#fde047', '#22d3ee', '#f43f5e', '#34d399', '#c084fc', '#fb923c'][i % 6],
  delay: `${(i % 7) * -0.45}s`,
  dur: `${2.6 + (i % 5) * 0.45}s`,
  driftX: `${((i % 2 === 0 ? 1 : -1) * (14 + (i % 4) * 12))}px`,
}));

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<RaceSceneController | null>(null);
  const audioRef = useRef<RaceAudioSynth | null>(null);
  const transportRef = useRef<OfflineBluetoothTransport | null>(null);

  const [save, setSave] = useState<SaveData>(() => loadSaveData());
  const [screen, setScreen] = useState<GameScreen>('splash');
  const [selectedTrackIdx, setSelectedTrackIdx] = useState(0);
  const [mode, setMode] = useState<GameMode>('solo');
  const [soundOn, setSoundOn] = useState(true);
  const [voiceEffect, setVoiceEffect] = useState<VoiceEffectId>('radio');

  const [peers, setPeers] = useState<RemotePeer[]>([]);
  const [btStatus, setBtStatus] = useState(() =>
    save.lang === 'en'
      ? 'Ready to scan nearby real Bluetooth LE devices.'
      : 'Sẵn sàng quét thiết bị Bluetooth LE thật ở gần.'
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [latestToast, setLatestToast] = useState<ChatMessage | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [minimapPath, setMinimapPath] = useState<{ x: number; y: number }[]>([]);
  const [standings, setStandings] = useState<FinishStanding[]>([]);
  const [playerFinishMs, setPlayerFinishMs] = useState(0);
  const [isNewRecord, setIsNewRecord] = useState(false);

  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showApkModal, setShowApkModal] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState('');
  const [contextLost, setContextLost] = useState(false);
  const pwaInstall = usePWAInstall();
  const {
    isMobile,
    isPortrait,
    virtualLandscapeActive,
    requestNativeLandscape,
    toggleVirtualLandscape,
  } = useMobileLandscape();
  const isLandscapeLayout = virtualLandscapeActive || !isPortrait;

  const lang: Lang = save.lang === 'en' ? 'en' : 'vi';
  const t = UI_COPY[lang];

  const selectedTrack = TRACKS[selectedTrackIdx];
  const selectedPalette = useMemo(
    () => CAR_PALETTES.find((p) => p.id === save.selectedPaletteId) || CAR_PALETTES[0],
    [save.selectedPaletteId]
  );

  // Save ref for callbacks inside Three.js & Transport
  const saveRef = useRef(save);
  saveRef.current = save;
  const trackRef = useRef(selectedTrack);
  trackRef.current = selectedTrack;
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  // Initialize Audio + Offline Bluetooth Transport + Isolated 3D WebGL Scene once
  useEffect(() => {
    const audio = new RaceAudioSynth();
    audioRef.current = audio;

    const transport = new OfflineBluetoothTransport({
      onPeersChange: (nextPeers) => {
        setPeers(nextPeers);
        controllerRef.current?.setRemotePeers(nextPeers);
      },
      onMessage: (msg) => {
        setMessages((prev) => [...prev.slice(-29), msg]);
        setLatestToast(msg);
        if (!msg.isSelf && msg.audioBuffer && soundOnRef.current) {
          playAudioSamples(msg.audioBuffer, msg.sampleRate || VOICE_SAMPLE_RATE);
        }
      },
      onStatusChange: (status) => {
        setBtStatus(status);
      },
    });
    transport.setLocalIdentity(saveRef.current.playerName, selectedPalette);
    transportRef.current = transport;

    const container = mountRef.current;
    if (!container) return;

    const controller = new RaceSceneController({
      container,
      initialTrack: TRACKS[0],
      initialPalette: selectedPalette,
      initialDifficulty: saveRef.current.difficulty,
      initialQuality: saveRef.current.quality,
      audio,
      onHudUpdate: (snap) => setHud(snap),
      onSendTelemetry: (telemetry: RacerTelemetry) => {
        transport.sendTelemetry(telemetry);
      },
      onFinish: (finalStandings, finishMs) => {
        const curSave = saveRef.current;
        const curTrack = trackRef.current;
        const prevBest = (curSave.records[curTrack.id] || []).reduce(
          (min, r) => (r.timeMs < min ? r.timeMs : min),
          Infinity
        );
        setIsNewRecord(Math.round(finishMs) < prevBest);
        setStandings(finalStandings);
        setPlayerFinishMs(finishMs);
        setScreen('finished');

        const updated: SaveData = {
          ...curSave,
          records: {
            ...curSave.records,
            [curTrack.id]: [
              ...(curSave.records[curTrack.id] || []),
              {
                name: curSave.playerName,
                timeMs: Math.round(finishMs),
                region: curSave.gps
                  ? curSave.gps.label
                  : curSave.lang === 'en'
                    ? 'Local (No GPS)'
                    : 'Cục bộ (Chưa GPS)',
                isPlayer: true,
              },
            ],
          },
        };
        setSave(updated);
        persistSaveData(updated);
      },
      onContextLostChange: (lost) => setContextLost(lost),
    });

    controllerRef.current = controller;
    setMinimapPath(controller.getMinimapPath());

    return () => {
      controller.dispose();
      transport.dispose();
      audio.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-clear incoming radio toast after 3.2s
  useEffect(() => {
    if (!latestToast) return;
    const timer = setTimeout(() => setLatestToast(null), 3200);
    return () => clearTimeout(timer);
  }, [latestToast]);

  // Sync player identity, difficulty, graphics quality & car palette into 3D scene and Bluetooth transport
  useEffect(() => {
    controllerRef.current?.setPlayerPalette(selectedPalette);
    controllerRef.current?.setPlayerName(save.playerName);
    controllerRef.current?.setDifficulty(save.difficulty);
    controllerRef.current?.setGraphicsQuality(save.quality);
    transportRef.current?.setLocalIdentity(save.playerName, selectedPalette);
  }, [save.playerName, save.difficulty, save.quality, selectedPalette]);

  // Switch 3D Track live when user clicks track card in Menu
  useEffect(() => {
    if (!controllerRef.current) return;
    controllerRef.current.loadTrack(selectedTrack);
    setMinimapPath(controllerRef.current.getMinimapPath());
  }, [selectedTrack]);

  // Sync WebGL viewport immediately whenever virtual landscape container dimensions swap
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      controllerRef.current?.handleResize();
    });
    return () => cancelAnimationFrame(raf);
  }, [virtualLandscapeActive, isPortrait]);

  // Keyboard Driving Controls + Window Blur Reset
  useEffect(() => {
    const clearKeys = () => {
      controllerRef.current?.setInputs({
        left: false,
        right: false,
        up: false,
        down: false,
        nitro: false,
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (screen === 'splash' && (e.key === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        audioRef.current?.ensureContext();
        audioRef.current?.playBeep(540, 0.1);
        setScreen('menu');
        return;
      }

      if (screen === 'racing' && e.key === 'Escape') {
        controllerRef.current?.returnToMenu();
        setScreen('menu');
        return;
      }

      const k = e.key.toLowerCase();
      if (screen === 'racing' && k === 'c' && !e.repeat) {
        controllerRef.current?.cycleCameraView();
        return;
      }
      if (k === 'a' || e.key === 'ArrowLeft') controllerRef.current?.setInputs({ left: true });
      if (k === 'd' || e.key === 'ArrowRight') controllerRef.current?.setInputs({ right: true });
      if (k === 'w' || e.key === 'ArrowUp') controllerRef.current?.setInputs({ up: true });
      if (k === 's' || e.key === 'ArrowDown') controllerRef.current?.setInputs({ down: true });
      if (e.code === 'Space' || e.key === 'Shift') {
        if (screen === 'racing') e.preventDefault();
        controllerRef.current?.setInputs({ nitro: true });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'a' || e.key === 'ArrowLeft') controllerRef.current?.setInputs({ left: false });
      if (k === 'd' || e.key === 'ArrowRight') controllerRef.current?.setInputs({ right: false });
      if (k === 'w' || e.key === 'ArrowUp') controllerRef.current?.setInputs({ up: false });
      if (k === 's' || e.key === 'ArrowDown') controllerRef.current?.setInputs({ down: false });
      if (e.code === 'Space' || e.key === 'Shift') controllerRef.current?.setInputs({ nitro: false });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeys);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
    };
  }, [screen]);

  const handleToggleSound = useCallback(() => {
    setSoundOn((prev) => {
      const next = !prev;
      audioRef.current?.setEnabled(next);
      return next;
    });
  }, []);

  const handleUpdateName = (nextName: string) => {
    const updated = { ...save, playerName: nextName || 'RACER-01' };
    setSave(updated);
    persistSaveData(updated);
  };

  const handleSelectPalette = (id: string) => {
    const updated = { ...save, selectedPaletteId: id };
    setSave(updated);
    persistSaveData(updated);
  };

  const handleSelectDifficulty = (difficulty: DifficultyLevel) => {
    const updated = { ...save, difficulty };
    setSave(updated);
    persistSaveData(updated);
  };

  const handleSelectLang = (nextLang: Lang) => {
    const updated = { ...save, lang: nextLang };
    setSave(updated);
    persistSaveData(updated);
    setBtStatus(
      nextLang === 'en'
        ? 'Ready to scan nearby real Bluetooth LE devices.'
        : 'Sẵn sàng quét thiết bị Bluetooth LE thật ở gần.'
    );
  };

  const handleSelectQuality = (quality: GraphicsQuality) => {
    const updated = { ...save, quality };
    setSave(updated);
    persistSaveData(updated);
  };

  const handleStartRace = (nextMode: GameMode) => {
    audioRef.current?.ensureContext();
    void requestNativeLandscape();
    setIsNewRecord(false);
    setMode(nextMode);
    setScreen('racing');
    controllerRef.current?.startRace(nextMode, save.playerName);
  };

  const handleExitToMenu = () => {
    controllerRef.current?.returnToMenu();
    setScreen('menu');
  };

  const handleRequestGps = () => {
    if (!navigator.geolocation) {
      setGpsStatusMsg(
        lang === 'en'
          ? 'Browser does not support GPS.'
          : 'Trình duyệt không hỗ trợ GPS.'
      );
      return;
    }
    setGpsBusy(true);
    setGpsStatusMsg(lang === 'en' ? 'Locating GPS...' : 'Đang định vị GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextSave: SaveData = {
          ...save,
          gps: {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            label: `${lang === 'en' ? 'Zone' : 'Vùng'} ${pos.coords.latitude.toFixed(1)}°,${pos.coords.longitude.toFixed(1)}°`,
          },
        };
        setSave(nextSave);
        persistSaveData(nextSave);
        setGpsBusy(false);
        setGpsStatusMsg('');
      },
      () => {
        setGpsBusy(false);
        setGpsStatusMsg(
          lang === 'en'
            ? 'GPS permission denied — using local leaderboard'
            : 'Quyền GPS bị từ chối — dùng bảng xếp hạng cục bộ'
        );
      },
      { enableHighAccuracy: false, timeout: 6000 }
    );
  };

  return (
    <div
      className={`overflow-hidden bg-[#090d16] ${
        virtualLandscapeActive ? 'fixed top-0 left-[100vw]' : 'relative w-screen h-[100dvh]'
      }`}
      style={
        virtualLandscapeActive
          ? {
              width: '100dvh',
              height: '100vw',
              transform: 'rotate(90deg)',
              transformOrigin: 'top left',
            }
          : undefined
      }
    >
      {/* Isolated Full-Viewport 3D WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#090d16] text-white text-sm">
          {lang === 'en' ? 'Restoring 3D WebGL renderer...' : 'Đang khôi phục kết xuất 3D WebGL...'}
        </div>
      )}

      {/* Title Screen Overlay over Live 3D Showcase */}
      {screen === 'splash' && (
        <div className="absolute inset-0 z-20 flex flex-col justify-between p-4 sm:p-8 bg-gradient-to-t from-[#090d16]/85 via-[#090d16]/25 to-[#090d16]/60 overflow-y-auto custom-scroll">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 text-xs text-slate-300">
              <span>Formula 1 Arcade 3D</span>
              <span aria-hidden="true">·</span>
              <span>Bluetooth Offline & Voice</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex items-center rounded-lg bg-[#090d16]/85 border border-white/15 p-0.5 text-xs"
                role="group"
                aria-label="Graphics Quality"
              >
                <button
                  onClick={() => handleSelectQuality('ultra4k')}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                    save.quality === 'ultra4k'
                      ? 'bg-amber-400 text-black'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t.quality4k}
                </button>
                <button
                  onClick={() => handleSelectQuality('hd')}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                    save.quality === 'hd'
                      ? 'bg-slate-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  HD
                </button>
              </div>

              <div
                className="flex items-center rounded-lg bg-[#090d16]/85 border border-white/15 p-0.5 text-xs"
                role="group"
                aria-label="Language"
              >
                <button
                  onClick={() => handleSelectLang('vi')}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                    lang === 'vi'
                      ? 'bg-[#e10600] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Tiếng Việt
                </button>
                <button
                  onClick={() => handleSelectLang('en')}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                    lang === 'en'
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  English
                </button>
              </div>

              {isMobile && (
                <button
                  onClick={() => void toggleVirtualLandscape()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#090d16]/85 border border-cyan-400/35 text-xs text-cyan-300 hover:bg-cyan-500/15 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  {virtualLandscapeActive ? t.landscapeExit : t.landscapeLock}
                </button>
              )}

              <button
                onClick={handleToggleSound}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#090d16]/80 border border-white/15 text-xs text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                {soundOn ? t.soundOn : t.soundOff}
              </button>
            </div>
          </div>

          <div className="max-w-xl space-y-3 sm:space-y-5">
            {/* Bespoke Inline SVG Title Lockup */}
            <div className="space-y-1.5">
              <svg viewBox="0 0 420 82" className="w-60 sm:w-80 lg:w-96 h-auto" aria-label="RACE NOW 3D">
                <rect x="0" y="10" width="8" height="62" rx="2" fill="#e10600" />
                <text
                  x="22"
                  y="56"
                  fill="#ffffff"
                  fontFamily="Chakra Petch, sans-serif"
                  fontWeight="700"
                  fontStyle="italic"
                  fontSize="52"
                >
                  RACE <tspan fill="#e10600">NOW</tspan> <tspan fill="#22d3ee" fontSize="34">3D</tspan>
                </text>
              </svg>
              <p className="text-xs sm:text-sm text-cyan-300 font-medium">
                create by astralabel , nemp,nerd
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <button
                onClick={() => {
                  audioRef.current?.ensureContext();
                  audioRef.current?.playBeep(540, 0.1);
                  void requestNativeLandscape();
                  setScreen('menu');
                }}
                className="flex items-center gap-2 px-6 py-2.5 sm:px-8 sm:py-3.5 rounded-xl bg-[#e10600] hover:bg-red-500 text-white font-bold text-sm tracking-wider font-display shadow-lg cursor-pointer transition-transform active:scale-95"
              >
                <Play className="w-4 h-4 fill-current" />
                {t.enterTrack}
              </button>
              <button
                onClick={() => setShowLeaderboard(true)}
                className="flex items-center gap-2 px-5 py-3.5 rounded-xl bg-[#090d16]/85 border border-amber-400/40 text-amber-300 hover:bg-amber-500/15 text-sm font-semibold cursor-pointer"
              >
                <Trophy className="w-4 h-4" />
                {t.gpsBoard}
              </button>
              <button
                onClick={() => setShowApkModal(true)}
                className="flex items-center gap-2 px-5 py-3.5 rounded-xl bg-[#090d16]/85 border border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/15 text-sm font-semibold cursor-pointer"
              >
                <Smartphone className="w-4 h-4" />
                {t.androidApk}
              </button>
            </div>
          </div>

          <div className="text-xs text-slate-300">
            {t.controlsHint}
          </div>
        </div>
      )}

      {/* Main Track & Mode Selection Hub */}
      {screen === 'menu' && (
        <div className="absolute inset-0 z-20 flex flex-col justify-between p-4 sm:p-7 bg-gradient-to-b from-[#090d16]/85 via-[#090d16]/55 to-[#090d16]/90 overflow-y-auto custom-scroll">
          {/* Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/12">
            <div>
              <h1 className="text-2xl font-bold italic font-display text-white">
                RACE <span className="text-[#e10600]">NOW</span>{' '}
                <span className="text-cyan-400">3D</span>
              </h1>
              <p className="text-xs text-slate-400">create by astralabel , nemp,nerd</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-lg bg-[#0c1220] border border-white/15 px-3 py-1.5">
                <span className="text-xs text-amber-400 font-semibold">{t.racerLabel}</span>
                <input
                  type="text"
                  maxLength={14}
                  value={save.playerName}
                  onChange={(e) => handleUpdateName(e.target.value)}
                  placeholder={t.racerPlaceholder}
                  className="bg-transparent text-xs font-bold text-white w-28 focus:outline-none"
                />
              </div>

              <div
                className="flex items-center rounded-lg bg-[#0c1220] border border-white/15 p-0.5 text-xs"
                role="group"
                aria-label="Graphics Quality"
              >
                <button
                  onClick={() => handleSelectQuality('ultra4k')}
                  className={`px-2.5 py-1.5 rounded-md font-bold cursor-pointer transition-colors ${
                    save.quality === 'ultra4k'
                      ? 'bg-amber-400 text-black'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t.quality4k}
                </button>
                <button
                  onClick={() => handleSelectQuality('hd')}
                  className={`px-2.5 py-1.5 rounded-md font-bold cursor-pointer transition-colors ${
                    save.quality === 'hd'
                      ? 'bg-slate-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t.qualityHd}
                </button>
              </div>

              <div
                className="flex items-center rounded-lg bg-[#0c1220] border border-white/15 p-0.5 text-xs"
                role="group"
                aria-label="Language"
              >
                <button
                  onClick={() => handleSelectLang('vi')}
                  className={`px-2.5 py-1.5 rounded-md font-bold cursor-pointer transition-colors ${
                    lang === 'vi'
                      ? 'bg-[#e10600] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Tiếng Việt
                </button>
                <button
                  onClick={() => handleSelectLang('en')}
                  className={`px-2.5 py-1.5 rounded-md font-bold cursor-pointer transition-colors ${
                    lang === 'en'
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  English
                </button>
              </div>

              <button
                onClick={() => setShowApkModal(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0c1220] border border-emerald-400/35 text-emerald-300 hover:bg-emerald-500/15 text-xs font-semibold cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5" />
                {t.androidApkShort}
              </button>

              <button
                onClick={() => setShowLeaderboard(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0c1220] border border-amber-400/35 text-amber-300 hover:bg-amber-500/15 text-xs font-semibold cursor-pointer"
              >
                <Trophy className="w-3.5 h-3.5" />
                {t.gpsBoard}
              </button>

              {isMobile && (
                <button
                  onClick={() => void toggleVirtualLandscape()}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0c1220] border border-cyan-400/35 text-cyan-300 hover:bg-cyan-500/15 text-xs font-semibold cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  {virtualLandscapeActive ? t.landscapeExit : t.landscapeLock}
                </button>
              )}

              <button
                onClick={handleToggleSound}
                className="p-2 rounded-lg bg-[#0c1220] border border-white/15 text-slate-200 hover:bg-white/10 cursor-pointer"
                aria-label={soundOn ? t.soundOn : t.soundOff}
              >
                {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Center Track Selector + Car Livery Switcher */}
          <div className="my-auto py-2.5 sm:py-4 space-y-3 sm:space-y-4 max-w-5xl w-full mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-bold uppercase tracking-widest text-amber-400">
                {t.step1Track}
              </span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">{t.carColor}</span>
                {CAR_PALETTES.map((pal) => (
                  <button
                    key={pal.id}
                    onClick={() => handleSelectPalette(pal.id)}
                    title={pal.name}
                    className={`w-6 h-6 rounded-md border-2 cursor-pointer transition-transform ${
                      selectedPalette.id === pal.id
                        ? 'border-white scale-110'
                        : 'border-white/25 opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: pal.primary }}
                  />
                ))}
              </div>
            </div>

            <div className={`grid ${isLandscapeLayout ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-3'} gap-2.5 sm:gap-3.5`}>
              {TRACKS.map((tr, idx) => {
                const active = idx === selectedTrackIdx;
                const trText = TRACK_TEXT[lang][tr.id];
                return (
                  <button
                    key={tr.id}
                    onClick={() => setSelectedTrackIdx(idx)}
                    className={`p-4 rounded-xl border text-left cursor-pointer transition-colors ${
                      active
                        ? 'border-amber-400 bg-[#121a2e]/95'
                        : 'border-white/12 bg-[#0c1220]/85 hover:bg-[#131b30]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] mb-2">
                      <span className="font-semibold" style={{ color: tr.accent }}>
                        {trText.badge} · {tr.laps} {t.lapsUnit}
                      </span>
                      {active && <span className="font-bold text-amber-400">{t.selected}</span>}
                    </div>
                    <svg viewBox="0 0 100 60" className="w-full h-14">
                      <path
                        d={makeTrackPreviewSvg(idx)}
                        fill="none"
                        stroke="rgba(255,255,255,0.2)"
                        strokeWidth="6"
                        strokeLinejoin="round"
                      />
                      <path
                        d={makeTrackPreviewSvg(idx)}
                        fill="none"
                        stroke={tr.accent}
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <div className="text-base font-bold italic font-display text-white mt-2">
                      {tr.name}
                    </div>
                    <div className="text-xs text-slate-300 mt-0.5">{trText.sub}</div>
                  </button>
                );
              })}
            </div>

            {/* Difficulty Selector */}
            <div className={`grid ${isLandscapeLayout ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-3'} gap-2 sm:gap-2.5 pt-1`}>
              {(['normal', 'hard', 'pro'] as DifficultyLevel[]).map((lvl) => {
                const cfg = DIFFICULTY_TEXT[lang][lvl];
                const active = save.difficulty === lvl;
                return (
                  <button
                    key={lvl}
                    onClick={() => handleSelectDifficulty(lvl)}
                    className={`px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                      active
                        ? 'border-rose-500 bg-rose-950/75 text-white'
                        : 'border-white/12 bg-[#0c1220]/80 text-slate-300 hover:bg-[#131b30]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold font-display uppercase">{cfg.label}</span>
                      {active && <span className="text-[10px] font-bold text-amber-400">{t.selectedDiff}</span>}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-0.5">{cfg.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Mode Actions */}
          <div className="max-w-5xl w-full mx-auto pt-2.5 sm:pt-3 border-t border-white/12 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold uppercase tracking-widest text-slate-300">
                {t.step2Mode}
              </span>
              <span className="text-slate-400 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                {save.gps ? `${t.gpsSet} ${save.gps.label}` : t.gpsUnset}
              </span>
            </div>

            <div className={`grid ${isLandscapeLayout ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'} gap-2.5 sm:gap-3`}>
              <button
                onClick={() => handleStartRace('solo')}
                className="p-4 rounded-xl bg-emerald-700 hover:bg-emerald-600 border border-emerald-400/35 text-left cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold italic text-base font-display text-white flex items-center gap-2">
                      <Flag className="w-4 h-4" />
                      {t.soloTitle}
                    </div>
                    <div className="text-xs text-emerald-100 mt-1">
                      {t.soloDesc}
                    </div>
                  </div>
                  <span className="text-lg font-bold text-white">→</span>
                </div>
              </button>

              <button
                onClick={() => setScreen('bluetooth')}
                className="p-4 rounded-xl bg-[#b91c1c] hover:bg-[#e10600] border border-red-400/35 text-left cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold italic text-base font-display text-white flex items-center gap-2">
                      <Bluetooth className="w-4 h-4" />
                      {t.btTitle}
                    </div>
                    <div className="text-xs text-red-100 mt-1">
                      {t.btDesc}
                    </div>
                  </div>
                  <span className="text-lg font-bold text-white">→</span>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real Offline Bluetooth & Voice Lobby */}
      {screen === 'bluetooth' && transportRef.current && (
        <BluetoothLobbyModal
          lang={lang}
          playerName={save.playerName}
          peers={peers}
          btStatus={btStatus}
          messages={messages}
          voiceEffect={voiceEffect}
          onVoiceEffectChange={setVoiceEffect}
          transport={transportRef.current}
          onStartRace={() => handleStartRace('multi')}
          onClose={() => setScreen('menu')}
        />
      )}

      {/* Active 3D Race HUD */}
      {screen === 'racing' && transportRef.current && (
        <RacingHud
          lang={lang}
          hud={hud}
          track={selectedTrack}
          minimapPath={minimapPath}
          mode={mode}
          soundOn={soundOn}
          onToggleSound={handleToggleSound}
          onCycleCamera={() => controllerRef.current?.cycleCameraView()}
          onExitToMenu={handleExitToMenu}
          virtualLandscape={virtualLandscapeActive}
          isMobile={isMobile}
          onToggleLandscape={() => void toggleVirtualLandscape()}
          voiceEffect={voiceEffect}
          onVoiceEffectChange={setVoiceEffect}
          messages={messages}
          latestToast={latestToast}
          transport={transportRef.current}
          onTouchControlsChange={(patch) => controllerRef.current?.setInputs(patch)}
        />
      )}

      {/* Finish Standings Overlay over Live 3D Fireworks & Victory Orbit */}
      {screen === 'finished' && (
        <div className="absolute inset-0 z-25 flex items-center justify-center bg-black/42 p-4 overflow-hidden">
          {/* Celebratory falling confetti shower (pure transform/opacity) */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {CONFETTI_PIECES.map((c) => (
              <span
                key={c.id}
                className="confetti-piece absolute top-0 w-2.5 h-4 rounded-xs"
                style={
                  {
                    left: c.left,
                    backgroundColor: c.color,
                    animationDelay: c.delay,
                    '--dur': c.dur,
                    '--drift-x': c.driftX,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>

          <div className="relative w-full max-w-md rounded-2xl border-2 border-amber-400/60 bg-[#0c1220]/94 p-6 space-y-4 text-center shadow-2xl">
            <div className="mx-auto w-14 h-14 rounded-full bg-amber-400/20 border border-amber-400/60 flex items-center justify-center text-amber-300">
              <Trophy className="w-7 h-7" />
            </div>

            <div>
              {isNewRecord && (
                <div className="inline-flex items-center gap-1 px-3 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/50 text-[11px] font-bold text-emerald-300 mb-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  {t.newRecord}
                </div>
              )}
              <h2 className="text-3xl font-bold italic font-display text-amber-400">
                {mode === 'multi'
                  ? `${t.finishRankPrefix}${Math.max(1, standings.findIndex((s) => s.isPlayer) + 1)}!`
                  : t.finishTitleSolo}
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                {selectedTrack.name} · {DIFFICULTY_TEXT[lang][save.difficulty].label} · {t.resultLabel}{' '}
                <span className="font-bold font-mono-tabular text-white">
                  {formatRaceTime(playerFinishMs)}
                </span>
              </p>
            </div>

            <div className="space-y-1.5 bg-black/45 p-3 rounded-xl text-left text-xs">
              {standings.map((s, idx) => (
                <div
                  key={s.id}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg ${
                    s.isPlayer
                      ? 'bg-emerald-500/20 text-emerald-300 font-bold'
                      : 'text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular">#{idx + 1}</span>
                    <span
                      className="w-2.5 h-2.5 rounded-sm inline-block"
                      style={{ backgroundColor: s.color }}
                    />
                    <span>{s.name}</span>
                    <span className="text-[10px] text-slate-400">({s.sourceLabel})</span>
                  </div>
                  <span className="font-mono-tabular">{formatRaceTime(s.timeMs)}</span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                onClick={() => handleStartRace(mode)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#e10600] hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t.raceAgain}
              </button>
              <button
                onClick={() => setShowLeaderboard(true)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold cursor-pointer"
              >
                <Trophy className="w-3.5 h-3.5" />
                {t.gpsBoard}
              </button>
              <button
                onClick={handleExitToMenu}
                className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium cursor-pointer"
              >
                {t.menu}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GPS Offline Leaderboard Modal */}
      {showLeaderboard && (
        <LeaderboardModal
          save={save}
          lang={lang}
          initialTrackId={selectedTrack.id as TrackId}
          onRequestGps={handleRequestGps}
          gpsBusy={gpsBusy}
          gpsStatusMsg={gpsStatusMsg}
          onClose={() => setShowLeaderboard(false)}
        />
      )}

      {/* Android Install & APK Build Modal */}
      {showApkModal && (
        <AndroidApkModal
          lang={lang}
          isInstallable={pwaInstall.isInstallable}
          isInstalled={pwaInstall.isInstalled}
          isIOS={pwaInstall.isIOS}
          onInstallPwa={pwaInstall.install}
          onClose={() => setShowApkModal(false)}
        />
      )}
    </div>
  );
}
