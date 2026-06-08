// client/src/components/ConfigModal.tsx
import { useEffect, useState } from 'react';
import { GameConfig } from '../types/game';

interface ConfigModalProps {
  initialConfig: GameConfig;
  initialPlayerName?: string;
  onClose: () => void;
  onConfirm: (config: GameConfig, playerName: string) => void;
}

export default function ConfigModal({ initialConfig, initialPlayerName = '', onClose, onConfirm }: ConfigModalProps) {
  const [config, setConfig] = useState<GameConfig>(initialConfig);
  const [playerName, setPlayerName] = useState(initialPlayerName);

  useEffect(() => {
    setPlayerName(initialPlayerName);
  }, [initialPlayerName]);

  const handleTurnTimeLimitChange = (nextTurnTimeLimit: number) => {
    setConfig((current) => ({
      ...current,
      turnTimeLimit: nextTurnTimeLimit,
      simulationMode: false,
    }));
  };

  const handleSimulationModeToggle = () => {
    setConfig((current) => ({
      ...current,
      simulationMode: !current.simulationMode,
      turnTimeLimit: !current.simulationMode ? 0.1 : 15,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(config, playerName);
  };

  return (
    <div className="fixed inset-0 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="theme-panel rounded-[28px] max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        <div className="p-6">
          <h2 className="theme-title text-2xl font-bold mb-6">Game Configuration</h2>
          
          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className="block text-sm font-medium mb-2 theme-subtle">Player Name (optional)</label>
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Auto-generated if empty"
                className="w-full px-4 py-2 rounded-2xl theme-input"
              />
            </div>

            <div className="space-y-4">
              <h3 className="font-semibold text-lg theme-title">Game Rules</h3>
              
              <label className="flex items-center space-x-3 theme-subtle">
                <input
                  type="checkbox"
                  checked={config.safeSquares}
                  onChange={(e) => setConfig({ ...config, safeSquares: e.target.checked })}
                  className="w-5 h-5 accent-[var(--primary)]"
                />
                <span>Safe Squares</span>
              </label>

              <label className="flex items-center space-x-3 theme-subtle">
                <input
                  type="checkbox"
                  checked={config.allowStacking}
                  onChange={(e) => setConfig({ ...config, allowStacking: e.target.checked })}
                  className="w-5 h-5 accent-[var(--primary)]"
                />
                <span>Allow Multiple Tokens on Same Square Everywhere Except Final</span>
              </label>

              <label className="flex items-center space-x-3 theme-subtle">
                <input
                  type="checkbox"
                  checked={config.exitOn1}
                  onChange={(e) => setConfig({ ...config, exitOn1: e.target.checked })}
                  className="w-5 h-5 accent-[var(--primary)]"
                />
                <span>Also Exit on 1</span>
              </label>

              <label className="flex items-center space-x-3 theme-subtle">
                <input
                  type="checkbox"
                  checked={config.autoMoveSingleOption}
                  onChange={(e) => setConfig({ ...config, autoMoveSingleOption: e.target.checked })}
                  className="w-5 h-5 accent-[var(--primary)]"
                />
                <span>Auto-Move if Only One Valid Token</span>
              </label>

              <label className="flex items-center space-x-3 theme-subtle">
                <input
                  type="checkbox"
                  checked={config.extraTurnOn6}
                  onChange={(e) => setConfig({ ...config, extraTurnOn6: e.target.checked })}
                  className="w-5 h-5 accent-[var(--primary)]"
                />
                <span>Extra Turn on 6</span>
              </label>

              <label className="flex items-center space-x-3 theme-subtle">
                <input
                  type="checkbox"
                  checked={config.extraTurnOnCapture}
                  onChange={(e) => setConfig({ ...config, extraTurnOnCapture: e.target.checked })}
                  className="w-5 h-5 accent-[var(--primary)]"
                />
                <span>Extra Turn on Capture</span>
              </label>

              <label className="flex items-center space-x-3 theme-subtle">
                <input
                  type="checkbox"
                  checked={config.reachingFinalSquareBonus}
                  onChange={(e) => setConfig({ ...config, reachingFinalSquareBonus: e.target.checked })}
                  className="w-5 h-5 accent-[var(--primary)]"
                />
                <span>Reaching Final Square Bonus</span>
              </label>

              <label className="flex items-center space-x-3 theme-subtle">
                <input
                  type="checkbox"
                  checked={config.avoidTriple6}
                  onChange={(e) => setConfig({ ...config, avoidTriple6: e.target.checked })}
                  className="w-5 h-5 accent-[var(--primary)]"
                />
                <span>Avoid Triple 6 (skip turn)</span>
              </label>

              <label className="flex items-center space-x-3 theme-subtle">
                <input
                  type="checkbox"
                  checked={config.disableChat}
                  onChange={(e) => setConfig({ ...config, disableChat: e.target.checked })}
                  className="w-5 h-5 accent-[var(--primary)]"
                />
                <span>Disable Chat</span>
              </label>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2 theme-subtle">
                Turn Time Limit: {config.simulationMode ? '100ms' : `${config.turnTimeLimit}s`}
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min="5"
                  max="60"
                  step="5"
                  value={config.simulationMode ? 15 : config.turnTimeLimit}
                  onChange={(e) => handleTurnTimeLimitChange(parseInt(e.target.value))}
                  disabled={config.simulationMode}
                  className="w-full disabled:cursor-not-allowed disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={handleSimulationModeToggle}
                  className={`rounded-2xl px-4 py-2 font-semibold transition-colors whitespace-nowrap ${
                    config.simulationMode ? 'theme-btn-primary' : 'theme-btn-muted'
                  }`}
                >
                  Simulation Mode
                </button>
              </div>
            </div>

            <div className="flex gap-3 pt-4">
              <button
                type="submit"
                className="flex-1 theme-btn-primary py-3 rounded-2xl font-semibold transition-colors"
              >
                Create Room
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 theme-btn-muted py-3 rounded-2xl font-semibold transition-colors"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
