import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/gameStore';
import ConfigModal from '../components/configModal';
import ThemeToggle from '../components/ThemeToggle';
import AudioControls from '../components/AudioControls';
import { GameConfig } from '../types/game';
import { DEFAULT_CONFIG } from '../utils/constants';
import { readRememberedPlayerName, rememberPlayerName } from '../utils/playerName';

export default function Home() {
  const navigate = useNavigate();
  const { createRoom, joinRoom, error, initSocket, roomCode: activeRoomCode } = useGameStore();
  const [showConfig, setShowConfig] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [playerNameInput, setPlayerNameInput] = useState(() => readRememberedPlayerName());

  useEffect(() => {
    initSocket();
  }, [initSocket]);

  useEffect(() => {
    if (activeRoomCode) {
      navigate(`/${activeRoomCode}`);
    }
  }, [activeRoomCode, navigate]);

  const handleCreateRoom = (config: GameConfig, playerName: string) => {
    const resolvedName = playerName.trim() || playerNameInput.trim();
    if (resolvedName) {
      rememberPlayerName(resolvedName);
      setPlayerNameInput(resolvedName);
    }
    createRoom(config, resolvedName);
    setShowConfig(false);
  };

  const handleJoinRoom = () => {
    const roomCode = roomCodeInput.trim();
    if (roomCode) {
      const resolvedName = playerNameInput.trim();
      if (resolvedName) {
        rememberPlayerName(resolvedName);
      }
      joinRoom(roomCode, resolvedName);
    }
  };

  return (
    <div className="app-shell min-h-screen flex items-center justify-center p-4 relative">
      <div className="fixed top-4 right-4 z-20 flex flex-col items-end gap-2">
        <ThemeToggle />
        <AudioControls />
      </div>

      <div className="theme-panel rounded-[28px] p-8 max-w-md w-full">
        <h1 className="theme-title text-4xl font-bold text-center mb-2">
          Ludo Game
        </h1>
        <p className="theme-subtle text-center mb-8">
          Softer board. Clearer contrast. Same rules.
        </p>

        {error && (
          <div className="mb-4 p-3 rounded-xl theme-danger">
            {error}
          </div>
        )}

        {!showJoin ? (
          <div className="space-y-4">
            <button
              onClick={() => setShowConfig(true)}
              className="w-full theme-btn-primary py-4 rounded-2xl font-semibold text-lg transition-all transform hover:scale-[1.02]"
            >
              Create Room
            </button>

            <button
              onClick={() => setShowJoin(true)}
              className="w-full theme-btn-secondary py-4 rounded-2xl font-semibold text-lg transition-all transform hover:scale-[1.02]"
            >
              Join Room
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <input
              type="text"
              value={playerNameInput}
              onChange={(e) => setPlayerNameInput(e.target.value)}
              placeholder="Enter your name"
              className="w-full px-4 py-3 rounded-2xl theme-input"
              autoComplete="name"
            />
            <input
              type="text"
              value={roomCodeInput}
              onChange={(e) => setRoomCodeInput(e.target.value)}
              placeholder="Enter room code"
              className="w-full px-4 py-3 rounded-2xl theme-input"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleJoinRoom();
                }
              }}
            />
            <div className="flex gap-2">
              <button
                onClick={handleJoinRoom}
                className="flex-1 theme-btn-secondary py-3 rounded-2xl font-semibold transition-colors"
              >
                Join
              </button>
              <button
                onClick={() => {
                  setShowJoin(false);
                  setRoomCodeInput('');
                }}
                className="flex-1 theme-btn-muted py-3 rounded-2xl font-semibold transition-colors"
              >
                Back
              </button>
            </div>
          </div>
        )}
      </div>

      {showConfig && (
        <ConfigModal
          initialConfig={DEFAULT_CONFIG}
          initialPlayerName={playerNameInput}
          onClose={() => setShowConfig(false)}
          onConfirm={handleCreateRoom}
        />
      )}
    </div>
  );
}
