import React, { useRef, useState } from 'react';
import {
  Bluetooth,
  Copy,
  Link2,
  Mic,
  Play,
  Radio,
  Send,
  Smartphone,
  Volume2,
  X,
} from 'lucide-react';
import type { ChatMessage, Lang, RemotePeer, VoiceEffectId } from '../types/game';
import { UI_COPY, VOICE_EFFECT_TEXT } from '../data/i18n';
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

interface BluetoothLobbyModalProps {
  lang: Lang;
  playerName: string;
  peers: RemotePeer[];
  btStatus: string;
  messages: ChatMessage[];
  voiceEffect: VoiceEffectId;
  onVoiceEffectChange: (effect: VoiceEffectId) => void;
  transport: OfflineBluetoothTransport;
  onStartRace: () => void;
  onClose: () => void;
}

export const BluetoothLobbyModal: React.FC<BluetoothLobbyModalProps> = ({
  lang,
  peers,
  btStatus,
  messages,
  voiceEffect,
  onVoiceEffectChange,
  transport,
  onStartRace,
  onClose,
}) => {
  const [chatInput, setChatInput] = useState('');
  const [scanAllBle, setScanAllBle] = useState(false);
  const [recording, setRecording] = useState(false);
  const [previewSelf, setPreviewSelf] = useState(true);
  const [micNote, setMicNote] = useState(
    lang === 'en' ? 'Tap Mic to record & modulate (max 4s)' : 'Nhấn giữ hoặc bấm nút Mic để nói (tối đa 4s)'
  );
  const [showDirectLink, setShowDirectLink] = useState(false);
  const [offerCode, setOfferCode] = useState('');
  const [remoteCodeInput, setRemoteCodeInput] = useState('');
  const [answerCode, setAnswerCode] = useState('');
  const [directNote, setDirectNote] = useState('');

  const micSessionRef = useRef<MicRecorderSession | null>(null);
  const caps = transport.getCapabilities();
  const t = UI_COPY[lang];

  const handleSendText = () => {
    if (!chatInput.trim()) return;
    transport.sendChatText(chatInput);
    setChatInput('');
  };

  const handleToggleMic = async () => {
    if (recording && micSessionRef.current) {
      setRecording(false);
      setMicNote('Đang xử lý biến đổi giọng & nén µ-law...');
      try {
        const { samples, sampleRate } = await micSessionRef.current.stop();
        micSessionRef.current = null;
        if (samples.length < 400) {
          setMicNote('Đoạn thu quá ngắn, hãy giữ lâu hơn một chút.');
          return;
        }
        const modulated = await applyVoiceModulation(samples, sampleRate, voiceEffect);
        const mulaw = encodeMuLaw(modulated);
        transport.sendVoiceBytes(mulaw, voiceEffect, modulated);
        if (previewSelf) {
          playAudioSamples(modulated, VOICE_SAMPLE_RATE);
        }
        setMicNote(`Đã gửi gói thoại ${mulaw.length} bytes (${voiceEffect.toUpperCase()})`);
      } catch {
        setMicNote('Không thể xử lý âm thanh Micro.');
      }
      return;
    }

    try {
      const session = await startMicCapture();
      micSessionRef.current = session;
      setRecording(true);
      setMicNote('Đang thu âm... Bấm lần nữa để gửi qua Bluetooth');
    } catch (err) {
      setMicNote(err instanceof Error ? err.message : 'Chưa cấp quyền Micro.');
    }
  };

  const handleCreateOffer = async () => {
    setDirectNote('Đang tạo mã ghép đôi không mạng...');
    try {
      const code = await transport.createOfflineOfferCode();
      setOfferCode(code);
      setDirectNote('Gửi mã này cho máy kia (không cần Internet), rồi dán mã trả lời vào ô dưới.');
    } catch {
      setDirectNote('Không thể tạo mã ghép đôi.');
    }
  };

  const handleJoinOffer = async () => {
    if (!remoteCodeInput.trim()) return;
    setDirectNote('Đang xử lý mã mời...');
    try {
      const ans = await transport.acceptOfferAndCreateAnswerCode(remoteCodeInput);
      setAnswerCode(ans);
      setDirectNote('Gửi mã trả lời này lại cho máy tạo phòng để hoàn tất kết nối.');
    } catch {
      setDirectNote('Mã mời không hợp lệ.');
    }
  };

  const handleConfirmAnswer = async () => {
    if (!remoteCodeInput.trim()) return;
    try {
      await transport.finalizeOfflineAnswerCode(remoteCodeInput);
      setDirectNote('Ghép đôi P2P offline thành công.');
    } catch (err) {
      setDirectNote(err instanceof Error ? err.message : 'Mã trả lời không hợp lệ.');
    }
  };

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/78 p-4">
      <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto custom-scroll rounded-2xl border border-white/15 bg-[#0c1220] text-slate-100 shadow-2xl p-5 space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400">
              <Bluetooth className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-wide font-display text-white">
                {t.btHeader}
              </h2>
              <p className="text-xs text-slate-400">
                {t.btSub}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
            aria-label={t.back}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left Column: Real Bluetooth Discovery + Connected Peers */}
          <div className="space-y-3 bg-[#111829] border border-white/10 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                {t.btStep1}
              </span>
              <span className="text-xs text-slate-400">
                {peers.length} {t.btPeersCount}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => void transport.scanAndConnectWebBluetooth(scanAllBle)}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
              >
                <Bluetooth className="w-4 h-4" />
                {t.scanBle}
              </button>

              {caps.nativeAndroidBleAvailable && (
                <button
                  onClick={() => void transport.startNativeBleHost()}
                  className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Smartphone className="w-4 h-4" />
                  {t.hostBle}
                </button>
              )}

              <button
                onClick={() => setShowDirectLink((v) => !v)}
                className="flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-white/8 hover:bg-white/14 text-slate-200 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5" />
                {t.offlineCodeBtn}
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={scanAllBle}
                onChange={(e) => setScanAllBle(e.target.checked)}
                className="rounded border-white/20 bg-black/40"
              />
              {t.scanAllLabel}
            </label>

            <div className="text-xs text-sky-300 bg-sky-500/10 border border-sky-500/25 rounded-lg px-3 py-2">
              {btStatus}
            </div>

            {/* Optional Offline Direct Link (Zero-Internet WebRTC for browser-to-browser) */}
            {showDirectLink && (
              <div className="p-3 rounded-lg bg-black/35 border border-white/10 space-y-2 text-xs">
                <div className="font-semibold text-amber-300">
                  Ghép đôi trình duyệt không Internet (Local Wi-Fi / Hotspot / Bluetooth PAN)
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => void handleCreateOffer()}
                    className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-black font-semibold cursor-pointer"
                  >
                    Tạo mã phòng
                  </button>
                  {offerCode && (
                    <button
                      onClick={() => void navigator.clipboard?.writeText(offerCode)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/20 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Chép mã mời
                    </button>
                  )}
                </div>
                {offerCode && (
                  <textarea
                    readOnly
                    value={offerCode}
                    rows={2}
                    className="w-full rounded bg-black/50 border border-white/15 p-1.5 text-[11px] font-mono text-slate-300"
                  />
                )}
                <textarea
                  value={remoteCodeInput}
                  onChange={(e) => setRemoteCodeInput(e.target.value)}
                  placeholder="Dán mã mời hoặc mã trả lời từ máy bên kia..."
                  rows={2}
                  className="w-full rounded bg-black/50 border border-white/15 p-1.5 text-[11px] font-mono text-white"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => void handleJoinOffer()}
                    className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
                  >
                    Nhập mã mời → Lấy mã trả lời
                  </button>
                  <button
                    onClick={() => void handleConfirmAnswer()}
                    className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                  >
                    Xác nhận mã trả lời
                  </button>
                </div>
                {answerCode && (
                  <div className="space-y-1">
                    <button
                      onClick={() => void navigator.clipboard?.writeText(answerCode)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Chép mã trả lời gửi cho chủ phòng
                    </button>
                    <textarea
                      readOnly
                      value={answerCode}
                      rows={2}
                      className="w-full rounded bg-black/50 border border-white/15 p-1.5 text-[11px] font-mono text-emerald-300"
                    />
                  </div>
                )}
                {directNote && <p className="text-[11px] text-slate-300">{directNote}</p>}
              </div>
            )}

            {/* Real Connected Peers List */}
            <div className="space-y-2 pt-1">
              <div className="text-xs font-medium text-slate-300">{t.peersListTitle}</div>
              {peers.length === 0 ? (
                <div className="rounded-lg border border-dashed border-white/15 bg-black/25 p-4 text-xs text-slate-400 space-y-1.5">
                  <p className="text-slate-200 font-medium">{t.noPeersTitle}</p>
                  <p>{t.noPeersTip1}</p>
                  <p>{t.noPeersTip2}</p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {peers.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between px-3 py-2 rounded-lg bg-black/35 border border-white/10 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-3 h-3 rounded-sm inline-block shrink-0"
                          style={{ backgroundColor: p.palette.primary }}
                        />
                        <span className="font-semibold text-white">{p.name}</span>
                      </div>
                      <span className="text-emerald-400 font-medium">{p.signalLabel}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Voice Changer + Bluetooth Chat */}
          <div className="flex flex-col justify-between space-y-3 bg-[#111829] border border-white/10 rounded-xl p-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
                  <Radio className="w-4 h-4" />
                  {t.voiceTitle}
                </span>
                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={previewSelf}
                    onChange={(e) => setPreviewSelf(e.target.checked)}
                    className="rounded border-white/20 bg-black/40"
                  />
                  {t.hearSelf}
                </label>
              </div>

              {/* Voice Effect Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {VOICE_EFFECTS.map((ef) => {
                  const active = voiceEffect === ef.id;
                  const efCopy = VOICE_EFFECT_TEXT[lang][ef.id];
                  return (
                    <button
                      key={ef.id}
                      onClick={() => onVoiceEffectChange(ef.id)}
                      className={`px-2.5 py-2 rounded-lg border text-left cursor-pointer transition-colors ${
                        active
                          ? 'border-rose-400 bg-rose-500/20 text-white'
                          : 'border-white/10 bg-black/25 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <div className="text-xs font-semibold">{efCopy.label}</div>
                      <div className="text-[10px] text-slate-400 truncate">{efCopy.desc}</div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  onClick={() => void handleToggleMic()}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    recording
                      ? 'bg-red-600 hover:bg-red-500 text-white'
                      : 'bg-rose-600 hover:bg-rose-500 text-white'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                  {recording ? t.micRec : t.micIdle}
                </button>
                <span className="text-[11px] text-slate-400 flex-1 text-right">{micNote}</span>
              </div>
            </div>

            {/* Live Radio & Chat Feed */}
            <div className="flex-1 flex flex-col bg-black/40 border border-white/10 rounded-lg p-2.5 min-h-[160px] max-h-[210px]">
              <div className="flex-1 overflow-y-auto custom-scroll space-y-1.5 pr-1 text-xs">
                {messages.length === 0 ? (
                  <div className="text-slate-500 text-center py-8">
                    {t.chatEmpty}
                  </div>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 ${
                        m.isSelf ? 'bg-sky-600/25 text-sky-100 ml-6' : 'bg-white/10 text-slate-200 mr-6'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-amber-300 mr-1.5">{m.sender}:</span>
                        <span>{m.text}</span>
                      </div>
                      {m.audioBuffer && (
                        <button
                          onClick={() => playAudioSamples(m.audioBuffer!, m.sampleRate || VOICE_SAMPLE_RATE)}
                          className="shrink-0 flex items-center gap-1 px-2 py-1 rounded bg-rose-500/35 hover:bg-rose-500/55 text-white text-[11px] cursor-pointer"
                        >
                          <Play className="w-3 h-3" /> {t.playVoice}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="flex items-center gap-1.5 pt-2 mt-2 border-t border-white/10">
                <input
                  type="text"
                  maxLength={80}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSendText();
                  }}
                  placeholder={t.chatPlaceholder}
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-white/8 border border-white/15 text-xs text-white focus:outline-none focus:border-sky-400"
                />
                <button
                  onClick={handleSendText}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" /> {t.send}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Action */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Volume2 className="w-4 h-4 text-sky-400" />
            <span>
              {peers.length > 0
                ? t.btFooterConnected.replace('{n}', String(peers.length))
                : t.btFooterEmpty}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-slate-200 cursor-pointer"
            >
              {t.back}
            </button>
            <button
              onClick={onStartRace}
              className="px-6 py-2 rounded-lg bg-[#e10600] hover:bg-red-500 text-xs font-bold tracking-wider text-white font-display cursor-pointer"
            >
              {t.startMulti}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
