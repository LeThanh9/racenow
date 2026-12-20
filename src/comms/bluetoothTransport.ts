import type {
  CarPalette,
  ChatMessage,
  PeerSource,
  RacerTelemetry,
  RemotePeer,
  VoiceEffectId,
} from '../types/game';
import { CAR_PALETTES } from '../data/tracks';
import { decodeMuLaw, VOICE_SAMPLE_RATE } from './voiceCodec';

// Custom RACE NOW 3D GATT Service & Characteristics UUIDs
export const RACE_NOW_BLE_SERVICE_UUID = '72616365-6e6f-7733-6400-000000000001';
export const RACE_NOW_TELEMETRY_CHAR_UUID = '72616365-6e6f-7733-6400-000000000002';
export const RACE_NOW_VOICE_CHAR_UUID = '72616365-6e6f-7733-6400-000000000003';

const MSG_TELEMETRY = 0x01;
const MSG_CHAT_TEXT = 0x02;
const MSG_VOICE_CHUNK = 0x03;
const MSG_HELLO = 0x04;

const VOICE_EFFECT_ORDER: VoiceEffectId[] = ['radio', 'robot', 'deep', 'high', 'clean'];

// Native Android APK Bridge Interface (Capacitor / Android WebView BLE Peripheral + Central)
export interface NativeBleBridge {
  startAdvertising?: (playerName: string, paletteId: string) => Promise<void>;
  scanAndConnect?: () => Promise<{ peerId: string; peerName: string; rssi?: string }>;
  sendPacket?: (peerId: string, bytes: Uint8Array) => Promise<void>;
  onPacketReceived?: (cb: (peerId: string, peerName: string, bytes: Uint8Array) => void) => void;
  disconnectAll?: () => Promise<void>;
}

declare global {
  interface Window {
    RaceNowBLE?: NativeBleBridge;
  }
}

interface WebBleCharacteristic extends EventTarget {
  value?: DataView | null;
  startNotifications: () => Promise<WebBleCharacteristic>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithResponse: (value: BufferSource) => Promise<void>;
}

interface WebBleService {
  getCharacteristic: (uuid: string) => Promise<WebBleCharacteristic>;
}

interface WebBleRemoteGattServer {
  connect: () => Promise<WebBleRemoteGattServer>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<WebBleService>;
}

interface WebBleDevice extends EventTarget {
  id: string;
  name?: string;
  gatt?: WebBleRemoteGattServer;
}

interface WebBluetoothNavigator {
  requestDevice: (options: {
    filters?: Array<{ services: string[] }>;
    acceptAllDevices?: boolean;
    optionalServices?: string[];
  }) => Promise<WebBleDevice>;
}

interface BleRemoteLink {
  id: string;
  name: string;
  device: WebBleDevice;
  telemetryChar: WebBleCharacteristic | null;
  voiceChar: WebBleCharacteristic | null;
}

interface WebRtcOfflineLink {
  id: string;
  name: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
}

interface VoiceAssembly {
  total: number;
  effect: VoiceEffectId;
  sender: string;
  chunks: Map<number, Uint8Array>;
  createdAt: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeTelemetryPacket(
  telemetry: RacerTelemetry,
  paletteIdx: number
): Uint8Array {
  const buf = new ArrayBuffer(16);
  const view = new DataView(buf);
  view.setUint8(0, MSG_TELEMETRY);
  view.setUint8(1, paletteIdx & 0xff);
  view.setUint8(2, Math.max(1, Math.min(255, telemetry.lap)));
  const progU16 = Math.round((((telemetry.progress % 1) + 1) % 1) * 65535);
  view.setUint16(3, progU16, true);
  view.setInt8(5, Math.max(-127, Math.min(127, Math.round(telemetry.lateral * 85))));
  view.setUint16(6, Math.max(0, Math.min(65535, Math.round(telemetry.speed * 100))), true);
  view.setInt8(8, Math.max(-127, Math.min(127, Math.round(telemetry.steer * 127))));
  const flags = (telemetry.boosting ? 1 : 0) | (telemetry.finished ? 2 : 0);
  view.setUint8(9, flags);
  view.setUint32(10, Math.max(0, Math.round(telemetry.finishTimeMs)), true);
  return new Uint8Array(buf);
}

export function decodeTelemetryPacket(bytes: Uint8Array): {
  paletteIdx: number;
  telemetry: RacerTelemetry;
} | null {
  if (bytes.byteLength < 14 || bytes[0] !== MSG_TELEMETRY) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const paletteIdx = view.getUint8(1);
  const lap = view.getUint8(2);
  const progress = view.getUint16(3, true) / 65535;
  const lateral = view.getInt8(5) / 85;
  const speed = view.getUint16(6, true) / 100;
  const steer = view.getInt8(8) / 127;
  const flags = view.getUint8(9);
  const finishTimeMs = view.getUint32(10, true);
  return {
    paletteIdx,
    telemetry: {
      progress,
      lateral,
      speed,
      steer,
      lap,
      nitro: 100,
      boosting: (flags & 1) !== 0,
      finished: (flags & 2) !== 0,
      finishTimeMs,
    },
  };
}

export class OfflineBluetoothTransport {
  private localId = `racer-${Math.random().toString(36).slice(2, 8)}`;
  private localName = 'RACER-01';
  private localPalette: CarPalette = CAR_PALETTES[0];

  private peers = new Map<string, RemotePeer>();
  private bleLinks = new Map<string, BleRemoteLink>();
  private webrtcLinks = new Map<string, WebRtcOfflineLink>();
  private broadcastChannel: BroadcastChannel | null = null;
  private voiceAssemblies = new Map<string, VoiceAssembly>();
  private voiceSeqCounter = 1;

  private onPeersChange: (peers: RemotePeer[]) => void;
  private onMessage: (msg: ChatMessage) => void;
  private onStatusChange: (status: string) => void;

  constructor(options: {
    onPeersChange: (peers: RemotePeer[]) => void;
    onMessage: (msg: ChatMessage) => void;
    onStatusChange: (status: string) => void;
  }) {
    this.onPeersChange = options.onPeersChange;
    this.onMessage = options.onMessage;
    this.onStatusChange = options.onStatusChange;

    this.initLocalBroadcastChannel();
    this.initNativeAndroidBridge();
  }

  public setLocalIdentity(name: string, palette: CarPalette): void {
    this.localName = name || 'RACER-01';
    this.localPalette = palette;
    this.broadcastHello();
  }

  public getCapabilities(): {
    webBluetoothAvailable: boolean;
    nativeAndroidBleAvailable: boolean;
    localId: string;
  } {
    const nav = navigator as Navigator & { bluetooth?: WebBluetoothNavigator };
    return {
      webBluetoothAvailable: typeof nav.bluetooth !== 'undefined',
      nativeAndroidBleAvailable: typeof window.RaceNowBLE !== 'undefined',
      localId: this.localId,
    };
  }

  private initLocalBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    this.broadcastChannel = new BroadcastChannel('race_now_3d_offline_link');
    this.broadcastChannel.onmessage = (ev) => {
      const data = ev.data as {
        senderId: string;
        senderName: string;
        paletteId: string;
        payload: number[];
      };
      if (!data || data.senderId === this.localId) return;
      const pal = CAR_PALETTES.find((p) => p.id === data.paletteId) || CAR_PALETTES[1];
      this.handleIncomingPacket(
        data.senderId,
        data.senderName,
        'local-tab',
        'Cùng máy (Local)',
        pal,
        new Uint8Array(data.payload)
      );
    };
  }

  private initNativeAndroidBridge(): void {
    if (!window.RaceNowBLE) return;
    window.RaceNowBLE.onPacketReceived?.((peerId, peerName, bytes) => {
      this.handleIncomingPacket(
        peerId,
        peerName,
        'android-ble',
        'Android BLE',
        CAR_PALETTES[1],
        bytes
      );
    });
  }

  public broadcastHello(): void {
    const nameBytes = textEncoder.encode(this.localName);
    const palBytes = textEncoder.encode(this.localPalette.id);
    const pkt = new Uint8Array(3 + nameBytes.length + palBytes.length);
    pkt[0] = MSG_HELLO;
    pkt[1] = nameBytes.length;
    pkt.set(nameBytes, 2);
    pkt[2 + nameBytes.length] = palBytes.length;
    pkt.set(palBytes, 3 + nameBytes.length);
    this.sendRawBytesToAll(pkt);
  }

  // Real Web Bluetooth LE Scanner & GATT Connection (zero fake bots!)
  public async scanAndConnectWebBluetooth(acceptAnyBleUart = false): Promise<void> {
    if (window.RaceNowBLE?.scanAndConnect) {
      this.onStatusChange('Đang quét tay đua qua Android Bluetooth LE...');
      try {
        const res = await window.RaceNowBLE.scanAndConnect();
        this.upsertPeer(
          res.peerId,
          res.peerName,
          'android-ble',
          res.rssi || 'BLE Connected',
          CAR_PALETTES[(this.peers.size + 1) % CAR_PALETTES.length]
        );
        this.broadcastHello();
        this.onStatusChange(`Đã kết nối Bluetooth thật với ${res.peerName}`);
      } catch (err) {
        this.onStatusChange(err instanceof Error ? err.message : 'Không tìm thấy thiết bị BLE');
      }
      return;
    }

    const nav = navigator as Navigator & { bluetooth?: WebBluetoothNavigator };
    if (!nav.bluetooth) {
      this.onStatusChange(
        'Trình duyệt này chưa bật Web Bluetooth. Hãy dùng Chrome/Android hỗ trợ BLE hoặc dùng Mã Ghép Nối Offline bên dưới.'
      );
      return;
    }

    this.onStatusChange('Đang mở hộp thoại quét thiết bị Bluetooth LE thật...');
    try {
      const device = await nav.bluetooth.requestDevice(
        acceptAnyBleUart
          ? {
              acceptAllDevices: true,
              optionalServices: [RACE_NOW_BLE_SERVICE_UUID],
            }
          : {
              filters: [{ services: [RACE_NOW_BLE_SERVICE_UUID] }],
              optionalServices: [RACE_NOW_BLE_SERVICE_UUID],
            }
      );

      this.onStatusChange(`Đang bắt tay GATT với ${device.name || 'Thiết bị BLE'}...`);
      const server = await device.gatt?.connect();
      if (!server) {
        throw new Error('Không thể kết nối GATT Server của thiết bị.');
      }

      let telemetryChar: WebBleCharacteristic | null = null;
      let voiceChar: WebBleCharacteristic | null = null;

      try {
        const service = await server.getPrimaryService(RACE_NOW_BLE_SERVICE_UUID);
        telemetryChar = await service.getCharacteristic(RACE_NOW_TELEMETRY_CHAR_UUID);
        voiceChar = await service.getCharacteristic(RACE_NOW_VOICE_CHAR_UUID);

        await telemetryChar.startNotifications();
        telemetryChar.addEventListener('characteristicvaluechanged', (e: Event) => {
          const val = (e.target as WebBleCharacteristic).value;
          if (!val) return;
          this.handleIncomingPacket(
            device.id,
            device.name || 'BLE Racer',
            'ble-gatt',
            'Bluetooth BLE',
            CAR_PALETTES[1],
            new Uint8Array(val.buffer, val.byteOffset, val.byteLength)
          );
        });

        await voiceChar.startNotifications();
        voiceChar.addEventListener('characteristicvaluechanged', (e: Event) => {
          const val = (e.target as WebBleCharacteristic).value;
          if (!val) return;
          this.handleIncomingPacket(
            device.id,
            device.name || 'BLE Racer',
            'ble-gatt',
            'Bluetooth BLE',
            CAR_PALETTES[1],
            new Uint8Array(val.buffer, val.byteOffset, val.byteLength)
          );
        });
      } catch {
        // Connected device may be a standard BLE peripheral without RACE NOW GATT service yet
      }

      const peerName = device.name || `BLE-${device.id.slice(0, 5)}`;
      this.bleLinks.set(device.id, {
        id: device.id,
        name: peerName,
        device,
        telemetryChar,
        voiceChar,
      });

      device.addEventListener('gattserverdisconnected', () => {
        this.bleLinks.delete(device.id);
        this.peers.delete(device.id);
        this.emitPeers();
        this.onStatusChange(`Thiết bị Bluetooth ${peerName} đã ngắt kết nối.`);
      });

      this.upsertPeer(
        device.id,
        peerName,
        'ble-gatt',
        telemetryChar ? 'BLE GATT Sẵn sàng' : 'BLE Đã ghép đôi',
        CAR_PALETTES[(this.peers.size + 1) % CAR_PALETTES.length]
      );
      this.broadcastHello();
      this.onStatusChange(`Đã kết nối Bluetooth thật với ${peerName}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Đã hủy quét Bluetooth.';
      this.onStatusChange(
        msg.includes('User cancelled') ? 'Bạn đã đóng hộp thoại chọn thiết bị Bluetooth.' : msg
      );
    }
  }

  public async startNativeBleHost(): Promise<void> {
    if (!window.RaceNowBLE?.startAdvertising) {
      this.onStatusChange(
        'Trình duyệt web không thể phát quảng bá BLE Peripheral; cần đóng gói APK Android (RaceNowBLE) hoặc dùng Mã Ghép Nối Offline.'
      );
      return;
    }
    await window.RaceNowBLE.startAdvertising(this.localName, this.localPalette.id);
    this.onStatusChange(`Đang phát tín hiệu Bluetooth "${this.localName}" chờ máy khác quét...`);
  }

  // Serverless Offline WebRTC (zero STUN/TURN internet servers — local Wi-Fi/Hotspot P2P)
  public async createOfflineOfferCode(): Promise<string> {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const peerId = `p2p-${Math.random().toString(36).slice(2, 7)}`;
    const dc = pc.createDataChannel('race_now_offline', { ordered: false, maxRetransmits: 1 });
    this.wireWebRtcChannel(peerId, 'Tay đua Offline', pc, dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.waitForIceComplete(pc);

    this.webrtcLinks.set(peerId, { id: peerId, name: 'Tay đua Offline', pc, dc });
    const payload = JSON.stringify({
      n: this.localName,
      p: this.localPalette.id,
      sdp: pc.localDescription,
    });
    return btoa(unescape(encodeURIComponent(payload)));
  }

  public async acceptOfferAndCreateAnswerCode(offerCode: string): Promise<string> {
    const raw = decodeURIComponent(escape(atob(offerCode.trim())));
    const parsed = JSON.parse(raw) as { n: string; p: string; sdp: RTCSessionDescriptionInit };

    const pc = new RTCPeerConnection({ iceServers: [] });
    const peerId = `p2p-${Math.random().toString(36).slice(2, 7)}`;
    const link: WebRtcOfflineLink = { id: peerId, name: parsed.n || 'Host', pc, dc: null };
    this.webrtcLinks.set(peerId, link);

    pc.ondatachannel = (ev) => {
      link.dc = ev.channel;
      this.wireWebRtcChannel(peerId, parsed.n || 'Host', pc, ev.channel);
    };

    await pc.setRemoteDescription(parsed.sdp);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await this.waitForIceComplete(pc);

    const pal = CAR_PALETTES.find((p) => p.id === parsed.p) || CAR_PALETTES[1];
    this.upsertPeer(peerId, parsed.n || 'Host', 'offline-webrtc', 'Offline P2P', pal);

    const res = JSON.stringify({
      n: this.localName,
      p: this.localPalette.id,
      sdp: pc.localDescription,
    });
    return btoa(unescape(encodeURIComponent(res)));
  }

  public async finalizeOfflineAnswerCode(answerCode: string): Promise<void> {
    const raw = decodeURIComponent(escape(atob(answerCode.trim())));
    const parsed = JSON.parse(raw) as { n: string; p: string; sdp: RTCSessionDescriptionInit };
    const pending = Array.from(this.webrtcLinks.values()).find(
      (l) => l.pc.signalingState === 'have-local-offer'
    );
    if (!pending) {
      throw new Error('Không tìm thấy phiên mời đang chờ xác nhận.');
    }
    pending.name = parsed.n || 'Guest';
    await pending.pc.setRemoteDescription(parsed.sdp);
    const pal = CAR_PALETTES.find((p) => p.id === parsed.p) || CAR_PALETTES[2];
    this.upsertPeer(pending.id, pending.name, 'offline-webrtc', 'Offline P2P', pal);
    this.onStatusChange(`Đã ghép đôi P2P không mạng với ${pending.name}!`);
  }

  private waitForIceComplete(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 1200);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timer);
          resolve();
        }
      };
    });
  }

  private wireWebRtcChannel(
    peerId: string,
    peerName: string,
    pc: RTCPeerConnection,
    dc: RTCDataChannel
  ): void {
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => {
      this.broadcastHello();
      this.onStatusChange(`Kênh P2P với ${peerName} đã thông!`);
    };
    dc.onmessage = (ev) => {
      const bytes = new Uint8Array(ev.data as ArrayBuffer);
      this.handleIncomingPacket(
        peerId,
        peerName,
        'offline-webrtc',
        'Offline P2P',
        CAR_PALETTES[1],
        bytes
      );
    };
    dc.onclose = () => {
      this.webrtcLinks.delete(peerId);
      this.peers.delete(peerId);
      this.emitPeers();
      pc.close();
    };
  }

  public sendTelemetry(telemetry: RacerTelemetry): void {
    const palIdx = Math.max(0, CAR_PALETTES.findIndex((p) => p.id === this.localPalette.id));
    const pkt = encodeTelemetryPacket(telemetry, palIdx);
    this.sendRawBytesToAll(pkt, true);
  }

  public sendChatText(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    const textBytes = textEncoder.encode(clean);
    const pkt = new Uint8Array(1 + textBytes.length);
    pkt[0] = MSG_CHAT_TEXT;
    pkt.set(textBytes, 1);
    this.sendRawBytesToAll(pkt, false);

    this.onMessage({
      id: `${Date.now()}-${Math.random()}`,
      sender: this.localName,
      text: clean,
      isSelf: true,
      timestamp: Date.now(),
    });
  }

  // Splits compressed 8kHz µ-law voice buffer into BLE-friendly 140-byte packets
  public sendVoiceBytes(
    mulawBytes: Uint8Array,
    effect: VoiceEffectId,
    previewFloatSamples: Float32Array
  ): void {
    const seq = (this.voiceSeqCounter++) & 0xff;
    const effectIdx = Math.max(0, VOICE_EFFECT_ORDER.indexOf(effect));
    const chunkSize = 140;
    const totalChunks = Math.max(1, Math.ceil(mulawBytes.length / chunkSize));

    for (let idx = 0; idx < totalChunks; idx++) {
      const slice = mulawBytes.subarray(idx * chunkSize, (idx + 1) * chunkSize);
      const pkt = new Uint8Array(4 + slice.length);
      pkt[0] = MSG_VOICE_CHUNK;
      pkt[1] = (effectIdx << 5) | (seq & 0x1f);
      pkt[2] = idx & 0xff;
      pkt[3] = totalChunks & 0xff;
      pkt.set(slice, 4);
      this.sendRawBytesToAll(pkt, false);
    }

    this.onMessage({
      id: `${Date.now()}-${Math.random()}`,
      sender: this.localName,
      text: `Voice (${effect.toUpperCase()})`,
      isSelf: true,
      timestamp: Date.now(),
      voiceEffect: effect,
      audioBuffer: previewFloatSamples,
      sampleRate: VOICE_SAMPLE_RATE,
    });
  }

  private sendRawBytesToAll(bytes: Uint8Array, isTelemetry = false): void {
    // 1. Local multi-tab BroadcastChannel
    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage({
        senderId: this.localId,
        senderName: this.localName,
        paletteId: this.localPalette.id,
        payload: Array.from(bytes),
      });
    }

    // 2. Real Web Bluetooth GATT peers
    for (const link of this.bleLinks.values()) {
      const char = isTelemetry ? link.telemetryChar : link.voiceChar;
      if (!char) continue;
      const copy = new Uint8Array(bytes);
      if (isTelemetry && typeof char.writeValueWithoutResponse === 'function') {
        void char.writeValueWithoutResponse(copy).catch(() => {});
      } else {
        void char.writeValueWithResponse(copy).catch(() => {});
      }
    }

    // 3. Native Android BLE Bridge
    if (window.RaceNowBLE?.sendPacket) {
      for (const peer of this.peers.values()) {
        if (peer.source === 'android-ble') {
          void window.RaceNowBLE.sendPacket(peer.id, bytes);
        }
      }
    }

    // 4. Offline Serverless WebRTC DataChannels
    for (const link of this.webrtcLinks.values()) {
      if (link.dc && link.dc.readyState === 'open') {
        try {
          link.dc.send(bytes.slice().buffer);
        } catch {
          // ignore transient buffer saturation
        }
      }
    }
  }

  private handleIncomingPacket(
    peerId: string,
    peerName: string,
    source: PeerSource,
    signalLabel: string,
    fallbackPalette: CarPalette,
    bytes: Uint8Array
  ): void {
    if (bytes.byteLength === 0) return;
    const type = bytes[0];

    if (type === MSG_HELLO && bytes.byteLength >= 3) {
      const nameLen = bytes[1];
      const decodedName = textDecoder.decode(bytes.subarray(2, 2 + nameLen)) || peerName;
      const palLenPos = 2 + nameLen;
      const palLen = bytes[palLenPos] || 0;
      const palId = textDecoder.decode(bytes.subarray(palLenPos + 1, palLenPos + 1 + palLen));
      const pal = CAR_PALETTES.find((p) => p.id === palId) || fallbackPalette;
      this.upsertPeer(peerId, decodedName, source, signalLabel, pal);
      return;
    }

    if (type === MSG_TELEMETRY) {
      const decoded = decodeTelemetryPacket(bytes);
      if (!decoded) return;
      const pal = CAR_PALETTES[decoded.paletteIdx % CAR_PALETTES.length] || fallbackPalette;
      const peer = this.upsertPeer(peerId, peerName, source, signalLabel, pal);
      peer.telemetry = decoded.telemetry;
      peer.lastSeen = Date.now();
      this.emitPeers();
      return;
    }

    if (type === MSG_CHAT_TEXT) {
      const peer = this.upsertPeer(peerId, peerName, source, signalLabel, fallbackPalette);
      const text = textDecoder.decode(bytes.subarray(1));
      this.onMessage({
        id: `${Date.now()}-${Math.random()}`,
        sender: peer.name,
        text,
        isSelf: false,
        timestamp: Date.now(),
      });
      return;
    }

    if (type === MSG_VOICE_CHUNK && bytes.byteLength >= 4) {
      const peer = this.upsertPeer(peerId, peerName, source, signalLabel, fallbackPalette);
      const meta = bytes[1];
      const effectIdx = (meta >> 5) & 0x07;
      const seq = meta & 0x1f;
      const chunkIdx = bytes[2];
      const totalChunks = bytes[3];
      const payload = bytes.slice(4);

      const key = `${peerId}-${seq}`;
      let assembly = this.voiceAssemblies.get(key);
      if (!assembly) {
        assembly = {
          total: totalChunks,
          effect: VOICE_EFFECT_ORDER[effectIdx] || 'radio',
          sender: peer.name,
          chunks: new Map(),
          createdAt: Date.now(),
        };
        this.voiceAssemblies.set(key, assembly);
      }
      assembly.chunks.set(chunkIdx, payload);

      if (assembly.chunks.size >= assembly.total) {
        this.voiceAssemblies.delete(key);
        const totalBytes = Array.from(assembly.chunks.values()).reduce((s, c) => s + c.length, 0);
        const fullMuLaw = new Uint8Array(totalBytes);
        let offset = 0;
        for (let i = 0; i < assembly.total; i++) {
          const part = assembly.chunks.get(i);
          if (part) {
            fullMuLaw.set(part, offset);
            offset += part.length;
          }
        }
        const floatSamples = decodeMuLaw(fullMuLaw);
        this.onMessage({
          id: `${Date.now()}-${Math.random()}`,
          sender: assembly.sender,
          text: `Voice (${assembly.effect.toUpperCase()})`,
          isSelf: false,
          timestamp: Date.now(),
          voiceEffect: assembly.effect,
          audioBuffer: floatSamples,
          sampleRate: VOICE_SAMPLE_RATE,
        });
      }
    }
  }

  private upsertPeer(
    id: string,
    name: string,
    source: PeerSource,
    signalLabel: string,
    palette: CarPalette
  ): RemotePeer {
    const existing = this.peers.get(id);
    if (existing) {
      existing.name = name || existing.name;
      existing.palette = palette;
      existing.source = source;
      existing.signalLabel = signalLabel;
      existing.lastSeen = Date.now();
      return existing;
    }

    const created: RemotePeer = {
      id,
      name: name || 'Tay đua Bluetooth',
      palette,
      source,
      signalLabel,
      connectedAt: Date.now(),
      lastSeen: Date.now(),
      telemetry: {
        progress: 0.99,
        lateral: 0.35,
        speed: 0,
        steer: 0,
        lap: 1,
        nitro: 100,
        boosting: false,
        finished: false,
        finishTimeMs: 0,
      },
    };
    this.peers.set(id, created);
    this.emitPeers();
    return created;
  }

  private emitPeers(): void {
    this.onPeersChange(Array.from(this.peers.values()));
  }

  public disconnectAll(): void {
    for (const link of this.bleLinks.values()) {
      link.device.gatt?.disconnect();
    }
    this.bleLinks.clear();
    for (const link of this.webrtcLinks.values()) {
      link.dc?.close();
      link.pc.close();
    }
    this.webrtcLinks.clear();
    void window.RaceNowBLE?.disconnectAll?.();
    this.peers.clear();
    this.emitPeers();
  }

  public dispose(): void {
    this.disconnectAll();
    this.broadcastChannel?.close();
    this.broadcastChannel = null;
  }
}
