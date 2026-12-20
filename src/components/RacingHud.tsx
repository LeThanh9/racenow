import React, { useRef, useState } from 'react';
import { Camera, Menu, Mic, Play, Radio, RotateCw, Send, Volume2, VolumeX, X } from 'lucide-react';
import type { ChatMessage, GameMode, HudSnapshot, Lang, TrackDefinition, VoiceEffectId } from '../types/game';
import { UI_COPY, VOICE_EFFECT_TEXT } from '../data/i18n';
import { formatRaceTime } from '../data/tracks';
import {
  applyVoiceModulation,
  encodeMuLaw,
  playAudioSamples,
  startMicCapture,
  VOICE_EFFECTS,
  VOICE_SAMPLE_RATE,
  type MicRecorderSession,
} from '../comms/voiceCodec';
import type { OfflineBluetoothTransport } from '../comms/bluetoothTransport';

interface RacingHudProps {
  lang: Lang;
  hud: HudSnapshot;
  track: TrackDefinition;
  minimapPath: { x: number; y: number }[];
  mode: GameMode;
  soundOn: boolean;
  onToggleSound: () => void;
  onCycleCamera: () => void;
  onExitToMenu: () => void;
  virtualLandscape?: boolean;
  isMobile?: boolean;
  onToggleLandscape?: () => void;
  voiceEffect: VoiceEffectId;
  onVoiceEffectChange: (effect: VoiceEffectId) => void;
  messages: ChatMessage[];
  latestToast: ChatMessage | null;
  transport: OfflineBluetoothTransport;
  onTouchControlsChange: (patch: {
    joyX?: number;
    joyY?: number;
    touchGas?: boolean;
    touchBrake?: boolean;
    touchNitro?: boolean;
  }) => void;
}

export const RacingHud: React.FC<RacingHudProps> = ({
  lang,
  hud,
  track,
  minimapPath,
  mode,
  soundOn,
  onToggleSound,
  onCycleCamera,
  onExitToMenu,
  virtualLandscape = false,
  isMobile = false,
  onToggleLandscape,
  voiceEffect,
  onVoiceEffectChange,
  messages,
  latestToast,
  transport,
  onTouchControlsChange,
}) => {
  const [radioOpen, setRadioOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  const [recording, setRecording] = useState(false);
  const [joyOffset, setJoyOffset] = useState({ x: 0, y: 0 });
  const joyZoneRef = useRef<HTMLDivElement | null>(null);
  const joyActiveRef = useRef(false);
  const micSessionRef = useRef<MicRecorderSession | null>(null);

  const t = UI_COPY[lang];
  const ord = ['1ST', '2ND', '3RD', '4TH'][hud.rank - 1] || `${hud.rank}TH`;

  const handleToggleMic = async () => {
    if (recording && micSessionRef.current) {
      setRecording(false);
      try {
        const { samples, sampleRate } = await micSessionRef.current.stop();
        micSessionRef.current = null;
        if (samples.length > 400) {
          const modulated = await applyVoiceModulation(samples, sampleRate, voiceEffect);
          const mulaw = encodeMuLaw(modulated);
          transport.sendVoiceBytes(mulaw, voiceEffect, modulated);
        }
      } catch {
        // ignore
      }
      return;
    }

    try {
      const session = await startMicCapture();
      micSessionRef.current = session;
      setRecording(true);
    } catch {
      // ignore if mic denied
    }
  };

  const updateJoystick = (clientX: number, clientY: number) => {
    const el = joyZoneRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxR = Math.min(rect.width, rect.height) * 0.36;
    const rawDx = clientX - (rect.left + rect.width / 2);
    const rawDy = clientY - (rect.top + rect.height / 2);
    // Remap physical screen pointer vector into local 90deg-rotated landscape coordinates
    let dx = virtualLandscape ? rawDy : rawDx;
    let dy = virtualLandscape ? -rawDx : rawDy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setJoyOffset({ x: dx, y: dy });
    onTouchControlsChange({ joyX: dx / maxR, joyY: dy / maxR });
  };

  const resetJoystick = () => {
    joyActiveRef.current = false;
    setJoyOffset({ x: 0, y: 0 });
    onTouchControlsChange({ joyX: 0, joyY: 0 });
  };

  const svgPath =
    minimapPath.length > 2
      ? minimapPath
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${(10 + p.x * 80).toFixed(1)},${(10 + p.y * 80).toFixed(1)}`)
          .join(' ') + ' Z'
      : '';

  return (
    <div className="absolute inset-0 z-10 pointer-events-none select-none">
      {/* Top-Left Telemetry Cluster (solid/rgba surface — no backdrop-blur over WebGL) */}
      <div className="pointer-events-auto absolute top-3 left-3 w-64 sm:w-72 rounded-xl bg-[#090d16]/88 border border-white/14 px-3.5 py-2.5 shadow-lg">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold font-display text-amber-400">
              {t.lapLabel} {hud.lap}/{hud.totalLaps}
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-sm font-bold font-display text-sky-400">
              {mode === 'multi' ? ord : 'SOLO'}
            </span>
          </div>
          <span className="text-base font-bold font-mono-tabular text-white">
            {formatRaceTime(hud.elapsedMs)}
          </span>
        </div>

        <div className="flex items-baseline justify-between mt-1">
          <div className="flex items-baseline gap-2.5">
            <span className="text-2xl font-bold font-mono-tabular text-white tracking-tight">
              {hud.speedKmh} <span className="text-xs font-semibold text-slate-400">KM/H</span>
            </span>
            <span className="text-[11px] font-bold font-mono-tabular text-sky-300">
              {t.altitudeLabel} {hud.altitudeM}m
            </span>
          </div>
          {hud.airborne ? (
            <span className="text-[11px] font-bold text-amber-300">{t.skyJumpAlert}</span>
          ) : hud.impactAlert ? (
            <span className="text-[11px] font-bold text-red-400">
              {hud.impactAlert.includes('TƯỜNG') ? t.impactWall : t.impactCone}
            </span>
          ) : hud.offRoad ? (
            <span className="text-[11px] font-semibold text-amber-400">{t.offRoad}</span>
          ) : hud.driftCharging ? (
            <span className="text-[11px] font-bold text-cyan-300">{t.driftNitro}</span>
          ) : null}
        </div>

        {/* Nitro Bar */}
        <div className="mt-1.5 h-3 w-full rounded-md bg-black/70 border border-white/10 overflow-hidden relative">
          <div
            className={`h-full transition-all duration-75 ${
              hud.boosting ? 'bg-amber-400' : hud.driftCharging ? 'bg-emerald-400' : 'bg-cyan-400'
            }`}
            style={{ width: `${Math.max(4, hud.nitro)}%` }}
          />
          <span className="absolute inset-0 flex items-center justify-center text-[9px] font-bold tracking-wider text-white drop-shadow">
            NITRO
          </span>
        </div>
      </div>

      {/* Top-Right Compact Controls + Minimap */}
      <div className="pointer-events-auto absolute top-3 right-3 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5">
          {mode === 'multi' && (
            <button
              onClick={() => setRadioOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#090d16]/88 border border-sky-400/40 text-sky-300 hover:bg-sky-500/20 text-xs font-semibold cursor-pointer"
            >
              <Radio className="w-3.5 h-3.5" />
              Radio
            </button>
          )}
          {isMobile && onToggleLandscape && (
            <button
              onClick={onToggleLandscape}
              className="p-2 rounded-lg bg-[#090d16]/88 border border-white/14 text-cyan-300 hover:bg-white/10 cursor-pointer"
              aria-label={virtualLandscape ? t.landscapeExit : t.landscapeLock}
              title={virtualLandscape ? t.landscapeExit : t.landscapeLock}
            >
              <RotateCw className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={onCycleCamera}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#090d16]/88 border border-white/14 text-slate-200 hover:bg-white/10 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            title="C"
          >
            <Camera className="w-3.5 h-3.5 text-cyan-300" />
            {t.cameraLabels[hud.cameraView]}
          </button>
          <button
            onClick={onToggleSound}
            className="p-2 rounded-lg bg-[#090d16]/88 border border-white/14 text-slate-200 hover:bg-white/10 cursor-pointer"
            aria-label="Âm thanh"
          >
            {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            onClick={onExitToMenu}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#090d16]/88 border border-white/14 text-slate-200 hover:bg-white/10 text-xs font-semibold cursor-pointer"
          >
            <Menu className="w-3.5 h-3.5" />
            Menu
          </button>
        </div>

        {/* 3D Circuit Minimap */}
        <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-xl bg-[#090d16]/86 border border-white/14 p-1.5 shadow-lg">
          <svg viewBox="0 0 100 100" className="w-full h-full">
            {svgPath && (
              <>
                <path
                  d={svgPath}
                  fill="none"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="7"
                  strokeLinejoin="round"
                />
                <path
                  d={svgPath}
                  fill="none"
                  stroke={track.accent}
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
              </>
            )}
            {hud.minimapMarkers.map((m) => (
              <circle
                key={m.id}
                cx={10 + m.x * 80}
                cy={10 + m.y * 80}
                r={m.isPlayer ? 5.2 : 4}
                fill={m.isPlayer ? '#fde047' : m.color}
                stroke="#ffffff"
                strokeWidth={m.isPlayer ? 2 : 1.2}
              />
            ))}
          </svg>
        </div>
      </div>

      {/* Incoming Radio / Voice Toast */}
      {latestToast && mode === 'multi' && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 rounded-lg bg-[#090d16]/92 border border-sky-400/45 px-4 py-1.5 text-xs text-white shadow-lg">
          <span className="font-semibold text-sky-300 mr-1.5">{latestToast.sender}:</span>
          <span>{latestToast.text}</span>
        </div>
      )}

      {/* Countdown Center Banner */}
      {hud.raceState === 'countdown' && (
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 rounded-2xl bg-[#090d16]/92 border border-white/20 px-8 py-4 text-center shadow-2xl">
          <div className="text-xs font-semibold uppercase tracking-widest text-slate-400">
            {t.prepareStart}
          </div>
          <div className="text-5xl font-bold font-display text-amber-400 mt-1 font-mono-tabular">
            {hud.countdownSec > 0 ? hud.countdownSec : 'GO!'}
          </div>
        </div>
      )}

      {/* Final Lap Alert Banner */}
      {hud.raceState === 'racing' && hud.finalLap && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 rounded-xl bg-[#b91c1c]/95 border border-amber-400/60 px-6 py-2 text-center shadow-2xl">
          <div className="text-lg font-bold italic font-display text-amber-300 tracking-wider">
            {t.finalLap}
          </div>
        </div>
      )}

      {/* Finish Line Hero Celebration Flash before Results Modal */}
      {hud.celebrating && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 rounded-xl bg-[#090d16]/90 border border-amber-400/70 px-7 py-2.5 text-center shadow-2xl">
          <div className="text-2xl font-bold italic font-display text-amber-400 tracking-wide">
            {t.crossedFinish}
          </div>
        </div>
      )}

      {/* Collapsible In-Race Bluetooth Radio & Voice Changer Drawer */}
      {radioOpen && mode === 'multi' && (
        <div className="pointer-events-auto absolute top-44 right-3 w-72 rounded-xl bg-[#090d16]/94 border border-sky-400/35 p-3 space-y-2.5 shadow-2xl">
          <div className="flex items-center justify-between text-xs font-semibold text-sky-300">
            <span>Radio & Voice Bluetooth</span>
            <button
              onClick={() => setRadioOpen(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {VOICE_EFFECTS.map((ef) => (
              <button
                key={ef.id}
                onClick={() => onVoiceEffectChange(ef.id)}
                className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                  voiceEffect === ef.id
                    ? 'bg-rose-600 text-white'
                    : 'bg-white/8 text-slate-300 hover:bg-white/15'
                }`}
              >
                {VOICE_EFFECT_TEXT[lang][ef.id].label}
              </button>
            ))}
          </div>

          <div className="max-h-24 overflow-y-auto custom-scroll space-y-1 text-[11px]">
            {messages.slice(-5).map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-1.5 bg-white/6 rounded px-2 py-1">
                <span className="truncate">
                  <strong className="text-amber-300 mr-1">{m.sender}:</strong>
                  {m.text}
                </span>
                {m.audioBuffer && (
                  <button
                    onClick={() => playAudioSamples(m.audioBuffer!, m.sampleRate || VOICE_SAMPLE_RATE)}
                    className="shrink-0 p-1 rounded bg-rose-500/40 text-white cursor-pointer"
                  >
                    <Play className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1">
            {t.quickPhrases.map((phrase) => (
              <button
                key={phrase}
                onClick={() => transport.sendChatText(phrase)}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] text-slate-200 cursor-pointer"
              >
                {phrase}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void handleToggleMic()}
              className={`p-2 rounded-lg text-white cursor-pointer shrink-0 ${
                recording ? 'bg-red-600' : 'bg-rose-600 hover:bg-rose-500'
              }`}
              title={t.micIdle}
            >
              <Mic className="w-3.5 h-3.5" />
            </button>
            <input
              type="text"
              maxLength={60}
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && chatText.trim()) {
                  transport.sendChatText(chatText);
                  setChatText('');
                }
              }}
              placeholder={t.quickMessagePlaceholder}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-white focus:outline-none"
            />
            <button
              onClick={() => {
                if (chatText.trim()) {
                  transport.sendChatText(chatText);
                  setChatText('');
                }
              }}
              className="p-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Touch Controls (Desktop keyboard hints OR Mobile touch pedals) */}
      <div className="pointer-events-auto absolute bottom-4 left-4">
        <div
          ref={joyZoneRef}
          onPointerDown={(e) => {
            joyActiveRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            updateJoystick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (joyActiveRef.current) updateJoystick(e.clientX, e.clientY);
          }}
          onPointerUp={resetJoystick}
          onPointerCancel={resetJoystick}
          className="touch-none w-24 h-24 sm:w-28 sm:h-28 rounded-full border-2 border-white/25 bg-[#090d16]/70 flex items-center justify-center cursor-grab active:cursor-grabbing"
        >
          <div
            className="w-10 h-10 rounded-full bg-[#e10600] border-2 border-white shadow-lg pointer-events-none"
            style={{ transform: `translate(${joyOffset.x}px, ${joyOffset.y}px)` }}
          />
        </div>
      </div>

      <div className="pointer-events-auto absolute bottom-4 right-4 flex items-end gap-2">
        <button
          onPointerDown={() => onTouchControlsChange({ touchNitro: true })}
          onPointerUp={() => onTouchControlsChange({ touchNitro: false })}
          onPointerCancel={() => onTouchControlsChange({ touchNitro: false })}
          className="touch-none px-3.5 py-3.5 rounded-xl border border-cyan-400/55 bg-cyan-600/85 active:bg-cyan-500 text-white text-xs font-bold cursor-pointer"
        >
          NITRO
        </button>
        <button
          onPointerDown={() => onTouchControlsChange({ touchBrake: true })}
          onPointerUp={() => onTouchControlsChange({ touchBrake: false })}
          onPointerCancel={() => onTouchControlsChange({ touchBrake: false })}
          className="touch-none px-3.5 py-3.5 rounded-xl border border-amber-400/45 bg-amber-600/85 active:bg-amber-500 text-white text-xs font-bold cursor-pointer"
        >
          {t.brake}
        </button>
        <button
          onPointerDown={() => onTouchControlsChange({ touchGas: true })}
          onPointerUp={() => onTouchControlsChange({ touchGas: false })}
          onPointerCancel={() => onTouchControlsChange({ touchGas: false })}
          className="touch-none px-5 py-4 rounded-xl border border-emerald-400/55 bg-emerald-600/85 active:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
        >
          {t.gas}
        </button>
      </div>
    </div>
  );
};
