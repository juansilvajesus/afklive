import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useCall } from './hooks/useCall';
import { QualitySelector } from './components/QualitySelector';
import { SourcePicker } from './components/SourcePicker';
import { VolumeSlider } from './components/VolumeSlider';
import { WindowBar } from './components/WindowBar';
import { UpdateBanner } from './components/UpdateBanner';
import {
  ArrowIcon,
  CopyIcon,
  MicIcon,
  MicOffIcon,
  PhoneOffIcon,
  ScreenIcon,
  ScreenOffIcon,
  ShieldIcon,
  SpeakerIcon,
} from './components/Icons';
import type { CallStatus, RemoteParticipant, UpdateState } from './types';

const STATUS_LABEL: Record<CallStatus, string> = {
  offline: 'Sem conexão',
  connecting: 'Conectando ao servidor…',
  waiting: 'Aguardando participante',
  'connecting-peer': 'Estabelecendo chamada…',
  connected: 'Conectado',
  reconnecting: 'Reconectando…',
  ended: 'Chamada encerrada',
};

function savedVolume(key: string): number {
  const raw = Number(localStorage.getItem(key));
  return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 1;
}

function initial(name: string): string {
  return (name.trim()[0] || '?').toUpperCase();
}

function RemoteAudio({
  participant,
  kind,
  volume,
}: {
  participant: RemoteParticipant;
  kind: 'voice' | 'share';
  volume: number;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const stream = useMemo(() => {
    const tracks = participant.stream.getAudioTracks();
    return new MediaStream(kind === 'voice' ? tracks.slice(0, 1) : tracks.slice(1));
  }, [participant.stream, kind]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.srcObject = stream;
    let resume: (() => void) | null = null;
    element.play().catch(() => {
      // Alguns sistemas exigem uma interação antes de reproduzir áudio.
      resume = () => {
        element.play().catch(() => undefined);
        if (resume) window.removeEventListener('pointerdown', resume);
      };
      window.addEventListener('pointerdown', resume);
    });
    return () => {
      if (resume) window.removeEventListener('pointerdown', resume);
      element.srcObject = null;
    };
  }, [stream]);

  useEffect(() => {
    if (ref.current) ref.current.volume = volume;
  }, [volume]);

  return <audio ref={ref} autoPlay playsInline />;
}

function ScreenTile({ participant }: { participant: RemoteParticipant }) {
  const ref = useRef<HTMLVideoElement>(null);
  const tileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = participant.stream;

    // Ajusta o quadrado à proporção real da tela recebida para que o vídeo
    // preencha o espaço sem faixas pretas e sem cortar a imagem.
    const syncRatio = () => {
      const ratio =
        video.videoWidth > 0 && video.videoHeight > 0
          ? video.videoWidth / video.videoHeight
          : 16 / 9;
      tileRef.current?.style.setProperty('--share-ratio', String(Number(ratio.toFixed(4))));
    };
    video.addEventListener('loadedmetadata', syncRatio);
    video.addEventListener('resize', syncRatio);
    syncRatio();

    return () => {
      video.removeEventListener('loadedmetadata', syncRatio);
      video.removeEventListener('resize', syncRatio);
      video.srcObject = null;
    };
  }, [participant.stream]);

  return (
    <div ref={tileRef} className="stage-tile">
      <video ref={ref} className="stage-video" autoPlay playsInline muted />
      <span className="tile-name">
        {participant.name}
        {participant.sharingAudio && (
          <span className="tile-audio">
            <SpeakerIcon width={12} height={12} /> som do sistema
          </span>
        )}
      </span>
    </div>
  );
}

export default function App() {
  const call = useCall();
  const [voiceVolume, setVoiceVolume] = useState(() => savedVolume('afk.voiceVolume'));
  const [shareVolume, setShareVolume] = useState(() => savedVolume('afk.shareVolume'));
  const [joinCode, setJoinCode] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const [advanced, setAdvanced] = useState(false);
  const [signalInput, setSignalInput] = useState(call.config.signalingUrl);
  const [fullscreen, setFullscreen] = useState(false);
  const [update, setUpdate] = useState<UpdateState | null>(null);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onUpdateState || !api.getUpdateState) return;
    const off = api.onUpdateState(setUpdate);
    void api.getUpdateState().then(setUpdate).catch(() => undefined);
    return off;
  }, []);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.setUpdateSource || !call.config.signalingUrl) return;
    void api.setUpdateSource(call.config.signalingUrl).catch(() => undefined);
  }, [call.config.signalingUrl]);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onFullscreenChange) return;
    const off = api.onFullscreenChange(setFullscreen);
    if (api.isFullscreen) void api.isFullscreen().then(setFullscreen).catch(() => undefined);
    return off;
  }, []);

  useEffect(() => {
    localStorage.setItem('afk.voiceVolume', String(voiceVolume));
  }, [voiceVolume]);

  useEffect(() => {
    localStorage.setItem('afk.shareVolume', String(shareVolume));
  }, [shareVolume]);

  useEffect(() => {
    setSignalInput(call.config.signalingUrl);
  }, [call.config.signalingUrl]);

  const inCall = ['connecting-peer', 'connected', 'reconnecting'].includes(call.status);
  const statusTone =
    call.status === 'connected' ? 'ok' : call.status === 'reconnecting' ? 'warn' : 'idle';
  const nameMissing = call.name.trim().length === 0;
  const sharers = call.participants.filter(
    (participant) => participant.sharing && participant.stream.getVideoTracks().length > 0
  );
  const hasShareAudio = call.participants.some(
    (participant) => participant.sharingAudio && participant.stream.getAudioTracks().length > 1
  );

  const submitJoin = (event: FormEvent) => {
    event.preventDefault();
    setNameTouched(true);
    if (nameMissing) return;
    call.joinCall(joinCode);
  };

  const updateName = (value: string) => {
    setNameTouched(true);
    call.setName(value);
  };

  const resetName = () => {
    call.resetName();
    setNameTouched(false);
    nameInputRef.current?.focus();
  };

  return (
    <div className="app-shell">
      <WindowBar
        callActive={inCall}
        fullscreen={fullscreen}
        onToggleFullscreen={() => void window.electronAPI?.toggleFullscreen?.()}
      />

      <UpdateBanner
        state={update}
        onInstall={() => void window.electronAPI?.installUpdate?.()}
        onCheck={() => void window.electronAPI?.checkForUpdates?.()}
      />

      <main className="app-main">
        {!inCall ? (
          <section className="lobby">
            <div className="lobby-intro">
              <span className="eyebrow"><ShieldIcon width={15} height={15} /> voz e tela em grupo, sem limites</span>
              <h1>Uma chamada.<br /><em>Sem complicação.</em></h1>
              <p>Crie uma sala, envie o código e converse com quantas pessoas quiser. Sem contas, sem configuração.</p>
            </div>

            <div className="name-card">
              <div className="name-copy">
                <span className="card-label">SEU NOME <span className="required">obrigatório</span></span>
                <p>{nameMissing ? 'Digite seu nome para gerar o código e entrar nas salas.' : `Olá, ${call.name}! As pessoas na sala vão ver este nome.`}</p>
                {!nameMissing && (
                  <div className="name-saved">
                    <span>Salvo neste dispositivo</span>
                    <button className="name-reset" type="button" onClick={resetName}>
                      Redefinir nome
                    </button>
                  </div>
                )}
              </div>
              <input
                ref={nameInputRef}
                className={`name-input${nameTouched && nameMissing ? ' is-invalid' : ''}`}
                aria-label="Seu nome"
                placeholder="Digite seu nome..."
                value={call.name}
                onChange={(event) => updateName(event.target.value)}
                maxLength={24}
                required
                autoComplete="nickname"
                spellCheck={false}
              />
            </div>

            <div className="lobby-grid">
              <div className="card card-code">
                <div className="card-top">
                  <span className="card-label">SEU CÓDIGO</span>
                  <span className={`status-chip tone-${statusTone}`}>
                    <i /> {nameMissing ? 'Nome obrigatório' : STATUS_LABEL[call.status]}
                  </span>
                </div>

                <div className="code-value" aria-live="polite">
                  {call.code || '-------'}
                </div>

                <button className="btn btn-ghost copy-btn" onClick={call.copyCode} disabled={!call.code}>
                  <CopyIcon width={17} height={17} /> Copiar código
                </button>

                <div className="code-hint">
                  Compartilhe este código. Quantas pessoas quiserem podem entrar. Ele fica ativo enquanto a chamada estiver aberta (expira após 2 horas de inatividade).
                </div>
              </div>

              <div className="card card-join">
                <span className="card-label">JÁ TEM UM CÓDIGO?</span>
                <form onSubmit={submitJoin}>
                  <input
                    className="code-input"
                    placeholder="Digite o código da chamada..."
                    aria-label="Código da chamada"
                    value={joinCode}
                    onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                    maxLength={9}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button className="btn btn-primary connect-btn" type="submit" disabled={nameMissing}>
                    Conectar <ArrowIcon width={17} height={17} />
                  </button>
                  {nameTouched && nameMissing && (
                    <span className="field-error">Digite seu nome acima antes de conectar.</span>
                  )}
                </form>

                <div className="advanced">
                  <button className="advanced-toggle" onClick={() => setAdvanced((v) => !v)}>
                    {advanced ? 'Ocultar avançado' : 'Configurações avançadas'}
                  </button>
                  {advanced && (
                    <div className="advanced-body">
                      <label htmlFor="signal-url">Servidor de sinalização</label>
                      <div className="advanced-row">
                        <input
                          id="signal-url"
                          value={signalInput}
                          onChange={(event) => setSignalInput(event.target.value)}
                          spellCheck={false}
                        />
                        <button className="btn btn-small" onClick={() => call.setSignalingUrl(signalInput)}>
                          Aplicar
                        </button>
                      </div>
                      <p>Use o mesmo endereço nas duas máquinas, por exemplo ws://192.168.1.10:3001.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <footer className="lobby-foot">
              <span><i className="dot dot-ok" /> WebRTC ponta a ponta</span>
              <span><i className="dot" /> Mídia criptografada</span>
              <span><i className="dot" /> Sem gravação</span>
            </footer>
          </section>
        ) : (
          <section className="call">
            <div className="call-head">
              <div className="call-head-left">
                <span className={`status-chip tone-${statusTone}`}><i /> {STATUS_LABEL[call.status]}</span>
                <span className="call-code">Sala {call.code} · {call.participants.length + 1} pessoa{call.participants.length ? 's' : ''}</span>
                <span className="shortcut-hint" title="Pressione F11 para entrar ou sair da tela cheia">F11 tela cheia</span>
              </div>
              <button className="btn btn-danger end-btn" onClick={call.endCall}>
                <PhoneOffIcon width={16} height={16} /> Encerrar
              </button>
            </div>

            <div className="stage">
              {sharers.length > 0 ? (
                <div className={`stage-grid count-${Math.min(sharers.length, 4)}`}>
                  {sharers.map((participant) => (
                    <ScreenTile key={participant.id} participant={participant} />
                  ))}
                </div>
              ) : call.sharing ? (
                <div className="stage-placeholder stage-sharing">
                  <span className="stage-icon pulse"><ScreenIcon width={34} height={34} /></span>
                  <h2>Você está transmitindo</h2>
                  <p>
                    As outras pessoas estão vendo sua tela
                    {call.sharingAudio ? ' e ouvindo o som do sistema.' : '.'}
                  </p>
                  {call.sharingAudio && (
                    <span className="audio-badge">
                      <SpeakerIcon width={14} height={14} /> áudio do sistema ativo
                    </span>
                  )}
                </div>
              ) : (
                <div className="stage-placeholder">
                  <div className="avatars">
                    <div className={`avatar ${call.localSpeaking ? 'is-speaking' : ''}`}>{initial(call.name)}</div>
                    {call.participants.map((participant) => (
                      <div className="avatar-slot" key={participant.id}>
                        <div className="avatar-link" />
                        <div className={`avatar ${participant.speaking ? 'is-speaking' : ''}`}>
                          {initial(participant.name)}
                        </div>
                      </div>
                    ))}
                  </div>
                  <h2>{call.participants.length > 1 ? 'Chamada em grupo' : 'Chamada de voz ativa'}</h2>
                  <p>Qualquer pessoa pode compartilhar a tela — várias telas aparecem ao mesmo tempo.</p>
                </div>
              )}
            </div>

            <div className="participants">
              <div className={`participant ${call.localSpeaking ? 'is-speaking' : ''}`}>
                <span className="participant-avatar">{initial(call.name)}</span>
                <span className="participant-name">Você <small>{call.muted ? 'mutado' : 'microfone ativo'}</small></span>
                {call.muted && <MicOffIcon width={15} height={15} className="muted-icon" />}
              </div>
              {call.participants.map((participant) => (
                <div className={`participant ${participant.speaking ? 'is-speaking' : ''}`} key={participant.id}>
                  <span className="participant-avatar">{initial(participant.name)}</span>
                  <span className="participant-name">
                    {participant.name}
                    <small>{participant.muted ? 'mutado' : participant.sharing ? 'transmitindo tela' : 'microfone ativo'}</small>
                  </span>
                  {participant.muted && <MicOffIcon width={15} height={15} className="muted-icon" />}
                  {participant.sharingAudio && <SpeakerIcon width={14} height={14} className="muted-icon" />}
                </div>
              ))}
            </div>

            <div className="call-footer">
              <QualitySelector
                value={call.quality}
                preserveQuality={call.preserveQuality}
                onTogglePreserveQuality={call.setPreserveQuality}
                onChange={call.setQuality}
              />
              <div className="controls">
                <button
                  className={`btn btn-control ${call.muted ? 'is-off' : ''}`}
                  onClick={call.toggleMute}
                >
                  {call.muted ? <MicOffIcon width={21} height={21} /> : <MicIcon width={21} height={21} />}
                  <span>{call.muted ? 'Desmute' : 'Mute'}</span>
                </button>
                <button
                  className={`btn btn-control ${call.sharing ? 'is-live' : ''}`}
                  onClick={call.toggleShare}
                >
                  {call.sharing ? <ScreenOffIcon width={21} height={21} /> : <ScreenIcon width={21} height={21} />}
                  <span>{call.sharing ? 'Fechar tela' : 'Transmitir'}</span>
                </button>
              </div>
              <div className="volume-panel">
                <VolumeSlider
                  label="Voz do amigo"
                  value={voiceVolume}
                  onChange={setVoiceVolume}
                  disabled={call.participants.length === 0}
                />
                <VolumeSlider
                  label="Som da transmissão"
                  value={shareVolume}
                  onChange={setShareVolume}
                  disabled={!hasShareAudio}
                />
              </div>
            </div>
          </section>
        )}
      </main>

      {call.participants.map((participant) => (
        <RemoteAudio
          key={`${participant.id}-voice`}
          participant={participant}
          kind="voice"
          volume={voiceVolume}
        />
      ))}
      {call.participants.map((participant) => (
        <RemoteAudio
          key={`${participant.id}-share`}
          participant={participant}
          kind="share"
          volume={shareVolume}
        />
      ))}
      {call.notice && <div className="toast">{call.notice}</div>}
      {call.error && <div className="toast toast-error">{call.error}</div>}
      {call.displayRequest && (
        <SourcePicker onChoose={call.chooseSource} onCancel={call.cancelSource} />
      )}
    </div>
  );
}
