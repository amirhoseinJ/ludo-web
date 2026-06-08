import { useEffect } from 'react';
import { useAudioStore } from '../store/audioStore';

interface AudioControlsProps {
  className?: string;
}

export default function AudioControls({ className = '' }: AudioControlsProps) {
  const {
    effectsEnabled,
    musicEnabled,
    initAudioSettings,
    toggleEffects,
    toggleMusic,
  } = useAudioStore();

  useEffect(() => {
    initAudioSettings();
  }, [initAudioSettings]);

  return (
    <div className={`control-cluster ${className}`.trim()}>
      <button
        type="button"
        onClick={toggleEffects}
        className={`control-chip ${effectsEnabled ? 'control-chip--active' : ''}`}
        aria-pressed={effectsEnabled}
        title={effectsEnabled ? 'Disable sound effects' : 'Enable sound effects'}
      >
        <span className="control-chip__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2">
            <path d="M5 10v4h3l4 4V6L8 10H5Z" />
            <path d="M16 9a4 4 0 0 1 0 6" />
            <path d="M18.5 6.5a7.5 7.5 0 0 1 0 11" />
          </svg>
        </span>
        <span className="control-chip__name">SFX</span>
        <span className="control-chip__value">{effectsEnabled ? 'On' : 'Off'}</span>
      </button>

      <button
        type="button"
        onClick={toggleMusic}
        className={`control-chip ${musicEnabled ? 'control-chip--active' : ''}`}
        aria-pressed={musicEnabled}
        title={musicEnabled ? 'Disable background music' : 'Enable background music'}
      >
        <span className="control-chip__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2">
            <path d="M9 18V7l10-2v11" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="16" cy="16" r="3" />
          </svg>
        </span>
        <span className="control-chip__name">Music</span>
        <span className="control-chip__value">{musicEnabled ? 'On' : 'Off'}</span>
      </button>
    </div>
  );
}
