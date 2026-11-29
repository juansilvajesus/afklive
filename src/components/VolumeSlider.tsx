import { SpeakerIcon, VolumeOffIcon } from './Icons';

export function VolumeSlider({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const percent = Math.round(value * 100);

  return (
    <div className={`volume-slider${disabled ? ' is-disabled' : ''}`}>
      <span className="volume-icon">
        {value === 0 ? <VolumeOffIcon width={16} height={16} /> : <SpeakerIcon width={16} height={16} />}
      </span>
      <div className="volume-body">
        <span className="volume-label">{label}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={percent}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => onChange(Number(event.target.value) / 100)}
        />
      </div>
      <span className="volume-value">{percent}%</span>
    </div>
  );
}
