import { QUALITY_PRESETS, type Quality } from '../types';

const OPTIONS: Quality[] = ['720p30', '1080p30', '4k60'];

export function QualitySelector({
  value,
  preserveQuality,
  onTogglePreserveQuality,
  onChange,
  disabled,
}: {
  value: Quality;
  preserveQuality: boolean;
  onTogglePreserveQuality: (value: boolean) => void;
  onChange: (value: Quality) => void;
  disabled?: boolean;
}) {
  return (
    <div className={`quality ${disabled ? 'is-disabled' : ''}`}>
      <span className="quality-label">Qualidade / FPS</span>
      <div className="quality-row">
        <div className="quality-options" role="group" aria-label="Qualidade do compartilhamento">
          {OPTIONS.map((option) => (
            <button
              key={option}
              className={`quality-option ${value === option ? 'is-active' : ''}`}
              onClick={() => onChange(option)}
              title={`${QUALITY_PRESETS[option].label} · resolução nativa da tela preservada`}
            >
              {option === '4k60' ? '4K' : option === '1080p30' ? '1080p' : '720p'}
            </button>
          ))}
        </div>
        <button
          className={`quality-preserve ${preserveQuality ? 'is-active' : ''}`}
          aria-pressed={preserveQuality}
          disabled={disabled}
          onClick={() => onTogglePreserveQuality(!preserveQuality)}
          title={
            preserveQuality
              ? 'Resolução e bitrate não são reduzidos automaticamente. Consome mais banda.'
              : 'Reduz resolução/bitrate se a conexão ficar instável.'
          }
        >
          {preserveQuality ? 'Sem perda' : 'Adaptativo'}
        </button>
      </div>
    </div>
  );
}
