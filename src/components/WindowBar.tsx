import {
  BrandMark,
  FullscreenExitIcon,
  FullscreenIcon,
  MaximizeIcon,
  MinimizeIcon,
  CloseIcon,
} from './Icons';

export function WindowBar({
  callActive,
  fullscreen,
  onToggleFullscreen,
}: {
  callActive: boolean;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
}) {
  const api = window.electronAPI;

  return (
    <header className="window-bar">
      <div className="brand">
        <span className="brand-mark"><BrandMark /></span>
        <span className="brand-name">AFK<span>Live</span></span>
        <span className="brand-tag">conexão privada</span>
      </div>

      <div className="window-controls">
        {callActive && <span className="window-live-dot" title="Chamada ativa" />}
        <button
          className="win-btn"
          onClick={onToggleFullscreen}
          aria-label={fullscreen ? 'Sair da tela cheia (F11)' : 'Tela cheia (F11)'}
          title={fullscreen ? 'Sair da tela cheia (F11)' : 'Tela cheia (F11)'}
        >
          {fullscreen
            ? <FullscreenExitIcon width={14} height={14} />
            : <FullscreenIcon width={14} height={14} />}
        </button>
        <button className="win-btn" onClick={() => api?.minimize()} aria-label="Minimizar"><MinimizeIcon width={14} height={14} /></button>
        <button className="win-btn" onClick={() => api?.maximize()} aria-label="Maximizar"><MaximizeIcon width={13} height={13} /></button>
        <button className="win-btn win-btn-close" onClick={() => api?.close()} aria-label="Fechar"><CloseIcon width={14} height={14} /></button>
      </div>
    </header>
  );
}
