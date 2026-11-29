import { useEffect, useRef, useState } from 'react';
import {
  QUALITY_PRESETS,
  type AppConfig,
  type CallStatus,
  type PeerRef,
  type Quality,
  type RemoteParticipant,
} from '../types';

type Role = 'host' | 'guest';

interface Session {
  role: Role;
  code: string;
  myId: string;
  token: string;
  name: string;
}

type PendingAction =
  | { kind: 'create' }
  | { kind: 'join'; code: string }
  | { kind: 'rejoin'; code: string; peerId: string; token: string }
  | null;

interface PeerState {
  id: string;
  name: string;
  stream: MediaStream;
  muted: boolean;
  sharing: boolean;
  sharingAudio: boolean;
  speaking: boolean;
}

function initialConfig(): AppConfig {
  const env = import.meta.env;
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('afk.signalingUrl') : '';
  return {
    signalingUrl: saved || env.VITE_SIGNALING_URL || 'ws://localhost:3001',
    turnUrl: env.VITE_TURN_URL || '',
    turnUsername: env.VITE_TURN_USERNAME || '',
    turnCredential: env.VITE_TURN_CREDENTIAL || '',
  };
}

const logDebug = (...args: unknown[]) => {
  if (typeof localStorage !== 'undefined' && localStorage.getItem('afk.debug') === '1') {
    console.log('[AFK]', ...args);
  }
};

function normalizeCode(input: string) {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function formatCode(input: string) {
  const raw = normalizeCode(input);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

function parsePeers(input: unknown): PeerRef[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((item: any) =>
      typeof item === 'string'
        ? { peerId: item, name: 'Participante' }
        : { peerId: String(item?.peerId || ''), name: String(item?.name || 'Participante') }
    )
    .filter((peer) => Boolean(peer.peerId));
}

export function useCall() {
  const [config, setConfig] = useState<AppConfig>(initialConfig);
  const [status, setStatus] = useState<CallStatus>('connecting');
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [name, setNameState] = useState(() => localStorage.getItem('afk.name') || '');
  const [muted, setMuted] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [sharingAudio, setSharingAudio] = useState(false);
  const [participants, setParticipants] = useState<RemoteParticipant[]>([]);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [quality, setQualityState] = useState<Quality>('1080p30');
  const [preserveQuality, setPreserveQualityState] = useState(
    () => localStorage.getItem('afk.preserveQuality') !== '0'
  );
  const [displayRequest, setDisplayRequest] = useState<{ requestId: string } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pcsRef = useRef(new Map<string, RTCPeerConnection>());
  const localAudioRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const audioSendersRef = useRef(new Map<string, RTCRtpSender>());
  const videoSendersRef = useRef(new Map<string, RTCRtpSender>());
  const screenAudioSendersRef = useRef(new Map<string, RTCRtpSender>());
  const peersRef = useRef(new Map<string, PeerState>());
  const pendingCandidatesRef = useRef(new Map<string, RTCIceCandidateInit[]>());
  const pendingSignalsRef = useRef(new Map<string, any[]>());
  const makingOfferRef = useRef(new Map<string, boolean>());
  const ignoreOfferRef = useRef(new Map<string, boolean>());
  const politeRef = useRef(new Map<string, boolean>());
  const watchdogsRef = useRef(new Map<string, number>());
  const recoveryTimersRef = useRef(new Map<string, number>());
  const levelMetersRef = useRef(new Map<string, () => void>());
  const sessionRef = useRef<Session | null>(null);
  const actionRef = useRef<PendingAction>({ kind: 'create' });
  const reconnectTimer = useRef<number | null>(null);
  const reconnectAttempt = useRef(0);
  const statsTimer = useRef<number | null>(null);
  const qualityScale = useRef(1);
  const badSamples = useRef(0);
  const goodSamples = useRef(0);
  const stopLocalMeter = useRef<(() => void) | null>(null);
  const qualityRef = useRef(quality);
  const preserveQualityRef = useRef(preserveQuality);
  const configRef = useRef(config);
  const mutedRef = useRef(muted);
  const sharingRef = useRef(sharing);
  const sharingAudioRef = useRef(sharingAudio);
  const statusRef = useRef(status);
  const nameRef = useRef(name);
  const leavingRef = useRef(false);
  const shareAttemptRef = useRef(0);
  const shareCanceledRef = useRef(false);
  const startingShareRef = useRef(false);
  const fnsRef = useRef<Record<string, (...args: any[]) => any>>({});

  qualityRef.current = quality;
  configRef.current = config;
  mutedRef.current = muted;
  sharingRef.current = sharing;
  sharingAudioRef.current = sharingAudio;
  statusRef.current = status;
  nameRef.current = name;

  const send = (payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  };

  const notify = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice((current) => (current === message ? '' : current)), 4200);
  };

  const emitParticipants = () => {
    setParticipants([...peersRef.current.values()].map((peer) => ({ ...peer })));
  };

  const syncStatus = () => {
    if (!sessionRef.current) return;
    const states = [...pcsRef.current.values()].map((pc) => pc.connectionState);
    if (states.length === 0) setStatus('waiting');
    else if (states.some((state) => state === 'connected')) setStatus('connected');
    else if (states.some((state) => state === 'failed' || state === 'disconnected')) {
      setStatus('reconnecting');
    } else setStatus('connecting-peer');
  };

  const sendSignalTo = (peerId: string, data: unknown) => {
    logDebug('send signal', (data as any)?.description?.type || ((data as any)?.candidate ? 'ice' : 'other'));
    send({ type: 'signal', to: peerId, data });
  };

  const sendMediaState = (overrides?: { muted?: boolean; sharing?: boolean; audio?: boolean }) => {
    const state = {
      muted: overrides?.muted ?? mutedRef.current,
      sharing: overrides?.sharing ?? sharingRef.current,
      audio: overrides?.audio ?? sharingAudioRef.current,
    };
    for (const peerId of pcsRef.current.keys()) sendSignalTo(peerId, { mediaState: state });
  };

  const iceServers = (): RTCIceServer[] => {
    const cfg = configRef.current;
    const servers: RTCIceServer[] = [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    ];
    if (cfg.turnUrl) {
      servers.push({
        urls: cfg.turnUrl,
        username: cfg.turnUsername || undefined,
        credential: cfg.turnCredential || undefined,
      });
    }
    return servers;
  };

  const startLevelMeter = (
    stream: MediaStream,
    setter: (value: boolean) => void
  ) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtx();
      void ctx.resume();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const interval = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i] * data[i];
        const rms = Math.sqrt(sum / data.length);
        setter(rms > 20);
      }, 120);
      return () => {
        window.clearInterval(interval);
        source.disconnect();
        analyser.disconnect();
        void ctx.close();
        setter(false);
      };
    } catch {
      return () => setter(false);
    }
  };

  const applyVideoParameters = () => {
    const preset = QUALITY_PRESETS[qualityRef.current];
    const track = screenStreamRef.current?.getVideoTracks()[0];
    const settings = track && typeof track.getSettings === 'function' ? track.getSettings() : {};
    const width = Number(settings.width) || preset.width;
    const height = Number(settings.height) || preset.height;
    const preserve = preserveQualityRef.current;
    const adaptive = preserve ? 1 : qualityScale.current;
    // No modo "preservar qualidade" a resolução nunca é reduzida e o
    // orçamento de bits é maior, priorizando a nitidez de textos e janelas.
    const scale = preserve ? 1 : Math.min(3, Math.round(adaptive * 100) / 100);
    const bitsPerPixel = preserve ? 0.18 : 0.11;
    const bitrateCap = preserve ? 60_000_000 : 40_000_000;
    const nativeBitrate = Math.round(width * height * preset.fps * bitsPerPixel);
    const bitrate = Math.max(preset.bitrate, Math.min(bitrateCap, nativeBitrate));

    for (const sender of videoSendersRef.current.values()) {
      if (typeof sender.getParameters !== 'function') continue;
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
      Object.assign(params.encodings[0], {
        maxBitrate: Math.round(bitrate / adaptive),
        maxFramerate: preset.fps,
        scaleResolutionDownBy: scale,
      });
      params.degradationPreference = preserve ? 'maintain-resolution' : 'maintain-framerate';
      sender.setParameters(params).catch(() => {
        /* navegador/SO nao permite alterar em tempo real */
      });
    }
  };

  const monitorStats = async () => {
    // Nesse modo não sacrificamos resolução nem bitrate por instabilidade.
    if (preserveQualityRef.current) return;
    const pc = [...pcsRef.current.values()].find((item) => item.connectionState === 'connected');
    if (!pc) return;
    try {
      const stats = await pc.getStats();
      let inbound: any = null;
      stats.forEach((report: any) => {
        if (report.type === 'remote-inbound-rtp' && report.kind === 'video') inbound = report;
      });
      if (!inbound) return;
      const rtt = inbound.roundTripTime || 0;
      const lost = inbound.packetsLost || 0;
      const received = inbound.packetsReceived || 0;
      const loss = received + lost > 0 ? lost / (received + lost) : 0;

      if (rtt > 0.35 || loss > 0.06) {
        badSamples.current += 1;
        goodSamples.current = 0;
      } else {
        goodSamples.current += 1;
        badSamples.current = Math.max(0, badSamples.current - 1);
      }

      if (badSamples.current >= 2 && qualityScale.current < 3) {
        qualityScale.current = Math.min(3, qualityScale.current * 1.5);
        applyVideoParameters();
        badSamples.current = 0;
        notify('Conexão instável — qualidade de vídeo ajustada automaticamente.');
      } else if (goodSamples.current >= 6 && qualityScale.current > 1) {
        qualityScale.current = Math.max(1, qualityScale.current / 1.5);
        applyVideoParameters();
        goodSamples.current = 0;
      }
    } catch {
      /* falhas pontuais nas estatísticas */
    }
  };

  const clearPeerTimers = (peerId: string) => {
    const watchdog = watchdogsRef.current.get(peerId);
    if (watchdog !== undefined) window.clearTimeout(watchdog);
    const recovery = recoveryTimersRef.current.get(peerId);
    if (recovery !== undefined) window.clearTimeout(recovery);
    watchdogsRef.current.delete(peerId);
    recoveryTimersRef.current.delete(peerId);
  };

  const cleanupPeer = (peerId: string) => {
    clearPeerTimers(peerId);
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      pc.onnegotiationneeded = null;
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      pcsRef.current.delete(peerId);
    }
    audioSendersRef.current.delete(peerId);
    videoSendersRef.current.delete(peerId);
    screenAudioSendersRef.current.delete(peerId);
    pendingCandidatesRef.current.delete(peerId);
    pendingSignalsRef.current.delete(peerId);
    makingOfferRef.current.delete(peerId);
    ignoreOfferRef.current.delete(peerId);
    politeRef.current.delete(peerId);
    const stopMeter = levelMetersRef.current.get(peerId);
    if (stopMeter) stopMeter();
    levelMetersRef.current.delete(peerId);
    peersRef.current.delete(peerId);
    emitParticipants();
    syncStatus();
  };

  const cleanupCall = () => {
    if (statsTimer.current !== null) window.clearInterval(statsTimer.current);
    statsTimer.current = null;
    if (stopLocalMeter.current) stopLocalMeter.current();
    stopLocalMeter.current = null;

    for (const peerId of [...pcsRef.current.keys()]) cleanupPeer(peerId);

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;
    }
    if (localAudioRef.current) {
      localAudioRef.current.getTracks().forEach((track) => track.stop());
      localAudioRef.current = null;
    }

    peersRef.current.clear();
    emitParticipants();
    qualityScale.current = 1;
    badSamples.current = 0;
    goodSamples.current = 0;
    setCode('');
    setSharing(false);
    setSharingAudio(false);
    setMuted(false);
    setLocalSpeaking(false);
  };

  const ensureLocalAudio = async () => {
    if (localAudioRef.current) return true;
    try {
      localAudioRef.current = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      stopLocalMeter.current = startLevelMeter(localAudioRef.current, setLocalSpeaking);
      return true;
    } catch (err: any) {
      setError(
        `Não foi possível acessar o microfone: ${err?.message || 'permissão negada'}. Verifique as permissões do sistema.`
      );
      setStatus('waiting');
      return false;
    }
  };

  const startPeer = async (peer: PeerRef | string, polite: boolean) => {
    const peerId = typeof peer === 'string' ? peer : peer.peerId;
    const peerName = typeof peer === 'string' ? 'Participante' : peer.name;
    if (!peerId) return;
    if (pcsRef.current.has(peerId)) {
      const existing = pcsRef.current.get(peerId)!;
      if (existing.connectionState === 'connected') {
        const info = peersRef.current.get(peerId);
        if (info && info.name !== peerName) {
          info.name = peerName;
          emitParticipants();
        }
        syncStatus();
      } else {
        try {
          existing.restartIce();
        } catch {
          /* ignored */
        }
      }
      return;
    }

    if (!peersRef.current.has(peerId)) {
      peersRef.current.set(peerId, {
        id: peerId,
        name: peerName,
        stream: new MediaStream(),
        muted: false,
        sharing: false,
        sharingAudio: false,
        speaking: false,
      });
      emitParticipants();
    }
    setStatus('connecting-peer');
    if (!(await ensureLocalAudio())) return;

    const pc = new RTCPeerConnection({
      iceServers: iceServers(),
      bundlePolicy: 'max-bundle',
      iceCandidatePoolSize: 4,
    });
    pcsRef.current.set(peerId, pc);
    politeRef.current.set(peerId, polite);
    makingOfferRef.current.set(peerId, false);
    ignoreOfferRef.current.set(peerId, false);

    const localStream = localAudioRef.current!;
    localStream.getAudioTracks().forEach((track) => {
      audioSendersRef.current.set(peerId, pc.addTrack(track, localStream));
    });

    const transceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
    try {
      const codecs = RTCRtpSender.getCapabilities('video')?.codecs || [];
      const h264 = codecs.filter((codec) => codec.mimeType === 'video/H264');
      if (h264.length && typeof transceiver.setCodecPreferences === 'function') {
        transceiver.setCodecPreferences([...h264, ...codecs.filter((c) => c.mimeType !== 'video/H264')]);
      }
    } catch {
      /* navegador sem suporte */
    }
    videoSendersRef.current.set(peerId, transceiver.sender);

    const screenTrack = screenStreamRef.current?.getVideoTracks()[0];
    if (screenTrack) {
      transceiver.sender.replaceTrack(screenTrack).catch(() => undefined);
      const systemAudio = screenStreamRef.current?.getAudioTracks()[0];
      if (systemAudio) {
        screenAudioSendersRef.current.set(
          peerId,
          pc.addTrack(systemAudio, new MediaStream([systemAudio]))
        );
      }
      applyVideoParameters();
    }

    pc.onnegotiationneeded = async () => {
      try {
        makingOfferRef.current.set(peerId, true);
        await pc.setLocalDescription();
        sendSignalTo(peerId, { description: pc.localDescription });
      } catch (err) {
        console.warn('[rtc] falha ao negociar:', err);
      } finally {
        makingOfferRef.current.set(peerId, false);
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) sendSignalTo(peerId, { candidate: event.candidate.toJSON() });
    };

    pc.ontrack = (event) => {
      const info = peersRef.current.get(peerId);
      if (!info) return;
      const base = info.stream;
      if (!base.getTracks().some((track) => track.id === event.track.id)) {
        if (event.track.kind === 'video') {
          base.getVideoTracks().forEach((track) => base.removeTrack(track));
        }
        base.addTrack(event.track);
      }
      info.stream = new MediaStream(base.getTracks());
      emitParticipants();

      if (event.track.kind === 'audio' && !levelMetersRef.current.has(peerId)) {
        const voiceOnly = new MediaStream(info.stream.getAudioTracks().slice(0, 1));
        levelMetersRef.current.set(
          peerId,
          startLevelMeter(voiceOnly, (value) => {
            const current = peersRef.current.get(peerId);
            if (current && current.speaking !== value) {
              current.speaking = value;
              emitParticipants();
            }
          })
        );
      }
      event.track.onended = () => {
        const current = peersRef.current.get(peerId);
        if (current?.stream.getTracks().includes(event.track)) {
          current.stream.removeTrack(event.track);
          current.stream = new MediaStream(current.stream.getTracks());
          if (event.track.kind === 'video') current.sharing = false;
          emitParticipants();
        }
      };
    };

    pc.onconnectionstatechange = () => {
      logDebug('pc state', peerId, pc.connectionState, pc.signalingState);
      if (pc.connectionState === 'connected') {
        clearPeerTimers(peerId);
        setError('');
      } else if (pc.connectionState === 'failed') {
        setStatus('reconnecting');
        try {
          pc.restartIce();
        } catch {
          /* ignored */
        }
      } else if (pc.connectionState === 'disconnected') {
        setStatus('reconnecting');
        if (!recoveryTimersRef.current.has(peerId)) {
          const timer = window.setTimeout(() => {
            recoveryTimersRef.current.delete(peerId);
            if (pcsRef.current.get(peerId)?.connectionState === 'disconnected') {
              try {
                pcsRef.current.get(peerId)?.restartIce();
              } catch {
                /* ignored */
              }
            }
          }, 4000);
          recoveryTimersRef.current.set(peerId, timer);
        }
      }
      syncStatus();
    };

    const watchdog = window.setTimeout(() => {
      watchdogsRef.current.delete(peerId);
      if (pcsRef.current.get(peerId) === pc && pc.connectionState !== 'connected') {
        try {
          pc.restartIce();
        } catch {
          /* ignored */
        }
      }
    }, 12_000);
    watchdogsRef.current.set(peerId, watchdog);

    // Quem entra agora precisa saber se os outros estao mutados/transmitindo.
    window.setTimeout(() => {
      sendSignalTo(peerId, {
        mediaState: {
          muted: mutedRef.current,
          sharing: sharingRef.current,
          audio: sharingAudioRef.current,
        },
      });
    }, 0);

    const pending = pendingSignalsRef.current.get(peerId) || [];
    pendingSignalsRef.current.delete(peerId);
    for (const data of pending) void fnsRef.current.handleSignal(peerId, data);
  };

  const flushCandidates = async (peerId: string, pc: RTCPeerConnection) => {
    const candidates = pendingCandidatesRef.current.get(peerId) || [];
    pendingCandidatesRef.current.delete(peerId);
    for (const candidate of candidates) {
      try {
        await pc.addIceCandidate(candidate);
      } catch (err) {
        console.warn('[rtc] candidato ICE descartado:', err);
      }
    }
  };

  const handleSignal = async (from: string, data: any) => {
    if (!data) return;

    if (data.mediaState) {
      const info = peersRef.current.get(from);
      if (info) {
        info.muted = Boolean(data.mediaState.muted);
        info.sharing = Boolean(data.mediaState.sharing);
        info.sharingAudio = Boolean(data.mediaState.audio);
        emitParticipants();
      }
      return;
    }

    const pc = pcsRef.current.get(from);
    if (!pc) {
      const list = pendingSignalsRef.current.get(from) || [];
      list.push(data);
      pendingSignalsRef.current.set(from, list);
      return;
    }

    if (data.description) {
      const description = data.description as RTCSessionDescriptionInit;
      const collision =
        description.type === 'offer' &&
        (Boolean(makingOfferRef.current.get(from)) || pc.signalingState !== 'stable');
      ignoreOfferRef.current.set(from, !politeRef.current.get(from) && collision);
      if (ignoreOfferRef.current.get(from)) return;
      try {
        await pc.setRemoteDescription(description);
        await flushCandidates(from, pc);
        if (description.type === 'offer') {
          await pc.setLocalDescription();
          sendSignalTo(from, { description: pc.localDescription });
        }
      } catch (err) {
        console.warn('[rtc] falha ao aplicar descrição:', err);
      }
      return;
    }

    if (data.candidate) {
      const candidate = data.candidate as RTCIceCandidateInit;
      if (!pc.remoteDescription) {
        const list = pendingCandidatesRef.current.get(from) || [];
        list.push(candidate);
        pendingCandidatesRef.current.set(from, list);
        return;
      }
      try {
        await pc.addIceCandidate(candidate);
      } catch (err) {
        if (!ignoreOfferRef.current.get(from)) console.warn('[rtc] falha ao adicionar ICE:', err);
      }
    }
  };

  const sendRejoin = () => {
    const session = sessionRef.current;
    if (!session?.token) return false;
    actionRef.current = {
      kind: 'rejoin',
      code: session.code,
      peerId: session.myId,
      token: session.token,
    };
    setStatus('reconnecting');
    return true;
  };

  const prepareReconnectAction = () => {
    const session = sessionRef.current;
    if (session?.token) {
      actionRef.current = {
        kind: 'rejoin',
        code: session.code,
        peerId: session.myId,
        token: session.token,
      };
      setStatus('reconnecting');
    } else if (session?.role === 'guest' && session.code) {
      actionRef.current = { kind: 'join', code: session.code };
      setStatus('reconnecting');
    } else {
      actionRef.current = { kind: 'create' };
      setStatus('reconnecting');
    }
  };

  const executeAction = () => {
    const action = actionRef.current;
    if (!action) return;
    const currentName = nameRef.current.trim();
    if (!currentName) {
      if (action.kind !== 'rejoin') setStatus('waiting');
      return; // nome obrigatório
    }
    if (action.kind === 'create') send({ type: 'create', name: currentName });
    if (action.kind === 'join') send({ type: 'join', code: action.code, name: currentName });
    if (action.kind === 'rejoin') {
      send({
        type: 'rejoin',
        code: action.code,
        peerId: action.peerId,
        token: action.token,
        name: currentName,
      });
    }
  };

  const connect = (url: string) => {
    leavingRef.current = false;
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)
    ) return;
    setStatus((current) => (current === 'offline' ? 'connecting' : current));
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttempt.current = 0;
      if (reconnectTimer.current !== null) window.clearTimeout(reconnectTimer.current);
      setError('');
      executeAction();
    };

    ws.onmessage = (event) => {
      let msg: any;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      fnsRef.current.handleMessage(msg);
    };

    ws.onclose = () => {
      if (leavingRef.current || wsRef.current !== ws) return;
      prepareReconnectAction();
      const delay = Math.min(1000 * 2 ** reconnectAttempt.current, 8000);
      reconnectAttempt.current += 1;
      reconnectTimer.current = window.setTimeout(() => {
        reconnectTimer.current = null;
        connect(configRef.current.signalingUrl);
      }, delay);
    };

    ws.onerror = () => {
      setError('Não foi possível contatar o servidor de sinalização.');
    };
  };

  const handleMessage = (msg: any) => {
    logDebug('msg', msg.type, msg.code || '');
    switch (msg.type) {
      case 'created': {
        sessionRef.current = {
          role: 'host',
          code: msg.code,
          myId: msg.peerId,
          token: msg.resumeToken,
          name: msg.name || nameRef.current,
        };
        actionRef.current = null;
        setCode(msg.code);
        setStatus('waiting');
        setError('');
        break;
      }
      case 'joined':
      case 'rejoined': {
        const previous = sessionRef.current;
        sessionRef.current = {
          role: previous?.role || 'guest',
          code: msg.code,
          myId: msg.peerId,
          token: msg.resumeToken || previous?.token || '',
          name: msg.name || nameRef.current,
        };
        actionRef.current = null;
        setCode(msg.code);
        const peers = parsePeers(msg.peers);
        if (peers.length === 0) setStatus('waiting');
        for (const peer of peers) void fnsRef.current.startPeer(peer, msg.type === 'joined');
        break;
      }
      case 'peer-joined': {
        const info = peersRef.current.get(msg.peerId);
        if (info && msg.name) {
          info.name = msg.name;
          emitParticipants();
        }
        setStatus('connecting-peer');
        void fnsRef.current.startPeer({ peerId: msg.peerId, name: msg.name || 'Participante' }, false);
        break;
      }
      case 'peer-rejoined': {
        const info = peersRef.current.get(msg.peerId);
        if (info && msg.name) {
          info.name = msg.name;
          emitParticipants();
        }
        if (pcsRef.current.has(msg.peerId)) {
          try {
            pcsRef.current.get(msg.peerId)?.restartIce();
          } catch {
            /* ignored */
          }
        } else {
          void fnsRef.current.startPeer({ peerId: msg.peerId, name: msg.name || 'Participante' }, true);
        }
        break;
      }
      case 'peer-disconnected': {
        notify(`${msg.name || 'Participante'} perdeu a sinalização. A chamada continua ativa.`);
        syncStatus();
        break;
      }
      case 'peer-left': {
        cleanupPeer(msg.peerId);
        notify(`${msg.name || 'Participante'} saiu da chamada.`);
        if (pcsRef.current.size === 0) setStatus('waiting');
        break;
      }
      case 'room-closed': {
        cleanupCall();
        sessionRef.current = null;
        actionRef.current = { kind: 'create' };
        setStatus(msg.reason === 'expired' ? 'offline' : 'connecting');
        setError(
          msg.reason === 'expired'
            ? 'O código expirou. Um novo código foi gerado.'
            : 'A sala foi encerrada.'
        );
        if (wsRef.current?.readyState === WebSocket.OPEN) executeAction();
        break;
      }
      case 'signal':
        void fnsRef.current.handleSignal(msg.from, msg.data);
        break;
      case 'error':
        if (msg.code === 'REJOIN_FAILED') {
          cleanupCall();
          sessionRef.current = null;
          actionRef.current = { kind: 'create' };
          setStatus('waiting');
          setError('');
          notify('Não foi possível retomar a chamada. Uma nova sala foi gerada.');
          if (wsRef.current?.readyState === WebSocket.OPEN) executeAction();
          break;
        }
        if (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'INVALID_CODE') {
          setError('Código inválido ou expirado. Confira o código recebido.');
        } else {
          setError(msg.message || 'Ocorreu um erro na conexão.');
        }
        if (actionRef.current?.kind === 'join') {
          sessionRef.current = null;
          actionRef.current = { kind: 'create' };
          send({ type: 'create', name: nameRef.current });
        }
        break;
      case 'pong':
      case 'room-state':
        break;
      default:
        break;
    }
  };

  fnsRef.current = { sendSignalTo, sendMediaState, handleSignal, startPeer, handleMessage, cleanupPeer };

  // Keepalive: alguns tuneis/publicações fecham WebSockets ociosos. O ping
  // mantem a sinalização (e a sala) viva sem mexer na mídia, que já é P2P.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        send({ type: 'ping', at: Date.now() });
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, []);

  // Reconcilia o status com o estado real do P2P.
  useEffect(() => {
    const id = window.setInterval(() => {
      const states = [...pcsRef.current.values()].map((pc) => pc.connectionState);
      if (states.some((state) => state === 'connected') && statusRef.current !== 'connected') {
        setStatus('connected');
        setError('');
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let mounted = true;
    if (window.electronAPI?.isElectron) {
      window.electronAPI.getConfig().then((cfg) => {
        if (!mounted) return;
        const savedUrl = localStorage.getItem('afk.signalingUrl');
        setConfig((current) => ({
          signalingUrl: savedUrl || cfg.signalingUrl || current.signalingUrl,
          turnUrl: cfg.turnUrl || current.turnUrl,
          turnUsername: cfg.turnUsername || current.turnUsername,
          turnCredential: cfg.turnCredential || current.turnCredential,
        }));
      });
    }
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    connect(config.signalingUrl);
    return () => {
      if (reconnectTimer.current !== null) window.clearTimeout(reconnectTimer.current);
      if (statsTimer.current !== null) window.clearInterval(statsTimer.current);
      leavingRef.current = true;
      cleanupCall();
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.signalingUrl]);

  useEffect(() => {
    if (status === 'connected' && statsTimer.current === null) {
      statsTimer.current = window.setInterval(() => void fnsRef.current.monitorStats(), 4000);
    }
    if (status !== 'connected' && statsTimer.current !== null) {
      window.clearInterval(statsTimer.current);
      statsTimer.current = null;
    }
  }, [status]);

  fnsRef.current.monitorStats = monitorStats;

  useEffect(() => {
    if (!window.electronAPI?.isElectron) return;
    return window.electronAPI.onDisplayMediaRequest((request) => {
      setDisplayRequest(request);
    });
  }, []);

  const setName = (value: string) => {
    const trimmed = value.replace(/[\r\n]/g, ' ').trim().slice(0, 24);
    localStorage.setItem('afk.name', trimmed);
    nameRef.current = trimmed;
    setNameState(trimmed);
    if (wsRef.current?.readyState === WebSocket.OPEN) executeAction();
  };

  const resetName = () => {
    localStorage.removeItem('afk.name');
    nameRef.current = '';
    setNameState('');
    if (wsRef.current?.readyState === WebSocket.OPEN) executeAction();
  };

  const toggleMute = () => {
    const next = !muted;
    localAudioRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });
    setMuted(next);
    window.setTimeout(() => sendMediaState({ muted: next }), 0);
  };

  const startShare = async () => {
    if (sharing || startingShareRef.current) return;
    startingShareRef.current = true;
    shareAttemptRef.current += 1;
    shareCanceledRef.current = false;
    const preset = QUALITY_PRESETS[qualityRef.current];
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        // Sem limites de largura/altura: captura 100% da resolução da tela.
        video: { frameRate: { ideal: preset.fps, max: preset.fps } },
        audio: true,
      });
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error('Nenhuma fonte de vídeo selecionada.');
      track.onended = () => void fnsRef.current.stopShare();
      screenStreamRef.current = stream;

      for (const [peerId, sender] of videoSendersRef.current) {
        sender.replaceTrack(track).catch(() => undefined);
        const systemAudio = stream.getAudioTracks()[0];
        if (systemAudio && pcsRef.current.has(peerId)) {
          screenAudioSendersRef.current.set(
            peerId,
            pcsRef.current.get(peerId)!.addTrack(systemAudio, new MediaStream([systemAudio]))
          );
        }
      }

      try {
        await track.applyConstraints({ frameRate: { ideal: preset.fps, max: preset.fps } });
      } catch {
        /* captura nativa não aceitou */
      }
      try {
        // Conteúdo de tela: prioriza detalhes (texto/janelas) em vez de movimento.
        (track as any).contentHint = 'detail';
      } catch {
        /* ignored */
      }
      qualityScale.current = 1;
      applyVideoParameters();
      setSharing(true);
      startingShareRef.current = false;
      setError('');
      const withAudio = stream.getAudioTracks().length > 0;
      setSharingAudio(withAudio);
      window.setTimeout(() => sendMediaState({ sharing: true, audio: withAudio }), 0);
    } catch (err: any) {
      startingShareRef.current = false;
      if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') {
        if (shareCanceledRef.current) return;
        setError('Não foi possível iniciar a captura. Tente novamente e selecione uma tela.');
        return;
      }
      setError(`Não foi possível compartilhar a tela: ${err?.message || 'erro desconhecido'}.`);
    }
  };

  const stopShare = async () => {
    if (!sharing && !screenStreamRef.current) return;
    const stream = screenStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
    }
    screenStreamRef.current = null;
    for (const sender of videoSendersRef.current.values()) {
      sender.replaceTrack(null).catch(() => undefined);
    }
    for (const sender of screenAudioSendersRef.current.values()) {
      sender.replaceTrack(null).catch(() => undefined);
    }
    screenAudioSendersRef.current.clear();
    setSharing(false);
    setSharingAudio(false);
    window.setTimeout(() => sendMediaState({ sharing: false, audio: false }), 0);
  };

  const toggleShare = () => {
    if (sharing) void stopShare();
    else void startShare();
  };

  const setPreserveQuality = (value: boolean) => {
    preserveQualityRef.current = value;
    setPreserveQualityState(value);
    localStorage.setItem('afk.preserveQuality', value ? '1' : '0');
    qualityScale.current = 1;
    badSamples.current = 0;
    goodSamples.current = 0;
    if (sharing) applyVideoParameters();
  };

  const setQuality = (value: Quality) => {
    setQualityState(value);
    qualityRef.current = value;
    qualityScale.current = 1;
    if (sharing) applyVideoParameters();
  };

  const copyCode = async () => {
    const full = formatCode(code);
    try {
      await navigator.clipboard.writeText(full);
      notify('Código copiado para a área de transferência.');
    } catch {
      notify(`Código: ${full}`);
    }
  };

  const joinCall = (rawCode: string) => {
    const normalized = normalizeCode(rawCode);
    if (normalized.length !== 8) {
      setError('Digite os 8 caracteres do código recebido.');
      return;
    }
    setError('');
    sessionRef.current = {
      role: 'guest',
      code: formatCode(normalized),
      myId: '',
      token: '',
      name: nameRef.current,
    };
    actionRef.current = { kind: 'join', code: formatCode(normalized) };
    if (wsRef.current?.readyState === WebSocket.OPEN) executeAction();
    else connect(configRef.current.signalingUrl);
  };

  const endCall = () => {
    leavingRef.current = false;
    cleanupCall();
    send({ type: 'leave' });
    sessionRef.current = null;
    actionRef.current = { kind: 'create' };
    setError('');
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      setStatus('waiting');
      executeAction();
    } else {
      connect(configRef.current.signalingUrl);
    }
  };

  const setSignalingUrl = (url: string) => {
    const value = url.trim();
    if (!value) return;
    localStorage.setItem('afk.signalingUrl', value);
    cleanupCall();
    sessionRef.current = null;
    actionRef.current = { kind: 'create' };
    setStatus('connecting');
    setConfig((current) => ({ ...current, signalingUrl: value }));
  };

  const chooseSource = (sourceId: string, withAudio: boolean) => {
    const request = displayRequest;
    setDisplayRequest(null);
    if (!request) return;
    shareCanceledRef.current = false;
    void window.electronAPI
      ?.chooseDisplaySource(request.requestId, sourceId, withAudio)
      .catch(() => {
        setError('Não foi possível selecionar a fonte. Tente transmitir novamente.');
      });
  };

  const cancelSource = () => {
    const request = displayRequest;
    setDisplayRequest(null);
    if (!request) return;
    shareCanceledRef.current = true;
    void window.electronAPI?.chooseDisplaySource(request.requestId, '', false).catch(() => {
      /* cancelamento já fechou o modal */
    });
  };

  fnsRef.current.stopShare = stopShare;

  return {
    config,
    status,
    code: formatCode(code),
    notice,
    error,
    name,
    setName,
    resetName,
    muted,
    sharing,
    sharingAudio,
    participants,
    localSpeaking,
    quality,
    preserveQuality,
    displayRequest,
    toggleMute,
    toggleShare,
    setQuality,
    setPreserveQuality,
    setSignalingUrl,
    copyCode,
    joinCall,
    endCall,
    chooseSource,
    cancelSource,
  };
}
