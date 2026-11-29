import type { UpdateState } from '../types';

export function UpdateBanner({
  state,
  onInstall,
  onCheck,
}: {
  state: UpdateState | null;
  onInstall: () => void;
  onCheck: () => void;
}) {
  if (!state || state.status === 'idle' || state.status === 'checking') return null;

  if (state.status === 'error') {
    return (
      <div className="update-banner is-error" role="status">
        <span>{state.message || 'Não foi possível verificar atualizações.'}</span>
        <button className="update-action" onClick={onCheck}>Tentar novamente</button>
      </div>
    );
  }

  if (state.status === 'downloaded') {
    return (
      <div className="update-banner is-ready" role="status">
        <span>
          Versão <strong>{state.version || 'nova'}</strong> pronta. Ela será instalada ao fechar o app.
        </span>
        <button className="update-action" onClick={onInstall}>Reiniciar e instalar</button>
      </div>
    );
  }

  if (state.status === 'downloading') {
    return (
      <div className="update-banner" role="status">
        <span>Baixando atualização… {state.progress}%</span>
        <span className="update-progress"><span style={{ width: `${state.progress}%` }} /></span>
      </div>
    );
  }

  return (
    <div className="update-banner" role="status">
      <span>
        {state.version ? `Atualização ${state.version} encontrada` : 'Atualização encontrada'} — baixando…
      </span>
    </div>
  );
}
