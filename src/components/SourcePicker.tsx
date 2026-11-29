import { useEffect, useState } from 'react';
import type { DisplaySource } from '../types';
import { ScreenIcon, CloseIcon } from './Icons';

export function SourcePicker({
  onChoose,
  onCancel,
}: {
  onChoose: (id: string, withAudio: boolean) => void;
  onCancel: () => void;
}) {
  const [sources, setSources] = useState<DisplaySource[]>([]);
  const [loading, setLoading] = useState(true);
  const [withAudio, setWithAudio] = useState(true);

  useEffect(() => {
    let active = true;
    window.electronAPI
      ?.getSources()
      .then((result) => {
        if (active) {
          // Tela inteira primeiro: é a melhor opção para capturar jogos.
          setSources([...result].sort((a, b) => (a.type === b.type ? 0 : a.type === 'screen' ? -1 : 1)));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Selecionar fonte de vídeo">
      <div className="source-modal">
        <div className="source-head">
          <div>
            <h2>Compartilhar tela</h2>
            <p>Escolha uma tela inteira para transmitir 100% do seu monitor.</p>
          </div>
          <button className="icon-btn" onClick={onCancel} aria-label="Cancelar"><CloseIcon /></button>
        </div>

        {loading ? (
          <div className="source-empty">Carregando fontes disponíveis…</div>
        ) : sources.length === 0 ? (
          <div className="source-empty">Nenhuma fonte disponível no momento.</div>
        ) : (
          <div className="source-grid">
            {sources.map((source) => (
              <button
                key={source.id}
                className="source-card"
                onClick={() => onChoose(source.id, withAudio)}
              >
                <div className="source-thumb">
                  <img src={source.thumbnail} alt="" />
                  <span className={`source-type${source.type === 'screen' ? ' source-type-screen' : ''}`}>
                    {source.type === 'screen' ? 'tela inteira' : 'janela'}
                  </span>
                </div>
                <div className="source-name">
                  {source.icon && <img src={source.icon} alt="" />}
                  <span>{source.name}</span>
                </div>
              </button>
            ))}
          </div>
        )}

        <label className="source-option">
          <input
            type="checkbox"
            checked={withAudio}
            onChange={(event) => setWithAudio(event.target.checked)}
          />
          <span>Transmitir áudio do sistema (som do jogo)</span>
        </label>

        <div className="source-foot">
          <ScreenIcon width={16} height={16} />
          A captura é feita pelo sistema operacional. Nada é gravado ou enviado a terceiros.
        </div>
      </div>
    </div>
  );
}
