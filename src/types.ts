export type CallStatus =
  | 'offline'
  | 'connecting'
  | 'waiting'
  | 'connecting-peer'
  | 'connected'
  | 'reconnecting'
  | 'ended';

export type Quality = '720p30' | '1080p30' | '4k60';

export interface DisplaySource {
  id: string;
  name: string;
  type: 'screen' | 'window';
  thumbnail: string;
  icon?: string;
}

export interface DisplayMediaRequest {
  requestId: string;
  audio: boolean;
}

export interface PeerRef {
  peerId: string;
  name: string;
}

export interface RemoteParticipant {
  id: string;
  name: string;
  stream: MediaStream;
  muted: boolean;
  sharing: boolean;
  sharingAudio: boolean;
  speaking: boolean;
}

export interface MediaState {
  muted?: boolean;
  sharing?: boolean;
  audio?: boolean;
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdateState {
  status: UpdateStatus;
  version: string;
  progress: number;
  message: string;
}

export interface AppConfig {
  signalingUrl: string;
  turnUrl?: string;
  turnUsername?: string;
  turnCredential?: string;
}

export interface ElectronAPI {
  isElectron: boolean;
  getConfig: () => Promise<AppConfig>;
  getSources: () => Promise<DisplaySource[]>;
  chooseDisplaySource: (requestId: string, sourceId: string, withAudio: boolean) => Promise<boolean>;
  onDisplayMediaRequest: (cb: (req: DisplayMediaRequest) => void) => () => void;
  minimize: () => Promise<void>;
  maximize: () => Promise<void>;
  close: () => Promise<void>;
  toggleFullscreen: () => Promise<boolean>;
  isFullscreen: () => Promise<boolean>;
  onFullscreenChange: (cb: (value: boolean) => void) => () => void;
  getUpdateState?: () => Promise<UpdateState>;
  checkForUpdates?: () => Promise<unknown>;
  installUpdate?: () => Promise<boolean>;
  setUpdateSource?: (signalingUrl: string) => Promise<boolean>;
  onUpdateState?: (cb: (state: UpdateState) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export const QUALITY_PRESETS: Record<
  Quality,
  { label: string; width: number; height: number; fps: number; bitrate: number }
> = {
  '720p30': { label: '720p · 30 FPS', width: 1280, height: 720, fps: 30, bitrate: 2_500_000 },
  '1080p30': { label: '1080p · 30 FPS', width: 1920, height: 1080, fps: 30, bitrate: 6_000_000 },
  '4k60': { label: '4K · 60 FPS', width: 3840, height: 2160, fps: 60, bitrate: 20_000_000 },
};
