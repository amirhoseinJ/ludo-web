import { motion } from 'framer-motion';
import { useGameStore } from '../store/gameStore';
import { COLOR_CLASSES, COLOR_MAP } from '../utils/constants';

interface PlayerListProps {
  compact?: boolean;
}

export default function PlayerList({ compact = false }: PlayerListProps) {
  const { room, playerId, removePlayer } = useGameStore();
  const players = room?.players ?? [];
  const gameState = room?.gameState;
  const currentPlayerId = gameState?.currentPlayerId;
  const canModerateLobby = Boolean(room && !room.isStarted && playerId === room.hostId);

  const itemWidthClass = compact ? 'w-16 sm:w-20' : 'w-20 sm:w-24';
  const frameClass = compact ? 'w-14 h-14 sm:w-16 sm:h-16' : 'w-16 h-16 sm:w-20 sm:h-20';
  const avatarClass = compact ? 'w-10 h-10 sm:w-12 sm:h-12 text-lg sm:text-xl' : 'w-12 h-12 sm:w-16 sm:h-16 text-xl sm:text-2xl';
  const removeButtonClass = compact
    ? 'w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black'
    : 'w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[10px] sm:text-xs font-black';
  const nameClass = compact ? 'text-[10px] sm:text-[11px] font-semibold' : 'text-[11px] sm:text-xs font-semibold';

  return (
    <div className={`flex flex-wrap justify-center items-start ${compact ? 'gap-2.5 sm:gap-3' : 'gap-3 sm:gap-4'}`}>
      {players.map(player => {
        const isCurrentTurn = player.id === currentPlayerId;
        const isDisconnected = !player.isConnected;
        const isAway = !isDisconnected && Boolean(player.isAway);
        const canRemove = canModerateLobby && player.id !== playerId;
        const timeLeft = isCurrentTurn ? gameState?.turnTimeLeft : null;
        const maxTime = room?.config?.turnTimeLimit ?? 15;
        const progress = timeLeft !== null && timeLeft !== undefined 
          ? (timeLeft / maxTime) * 100 
          : 0;
        const timerColor = COLOR_MAP[player.color];

        const statusLabel = isDisconnected
          ? 'Disconnected !'
          : isAway
            ? 'Away !'
            : null;
        const displayName = `${player.name}${statusLabel ? ` (${statusLabel})` : ''}`;

        return (
          <motion.div
            key={player.id}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className={`relative ${itemWidthClass} flex flex-col items-center`}
          >
            <div className={`relative ${frameClass} flex items-center justify-center`}>
              {/* Circular timer */}
              {isCurrentTurn && timeLeft !== null && (
                <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r="45"
                    fill="none"
                    stroke="color-mix(in srgb, var(--panel-strong) 76%, var(--text-secondary) 24%)"
                    strokeWidth="8"
                  />
                  <motion.circle
                    cx="50"
                    cy="50"
                    r="45"
                    fill="none"
                    stroke={timerColor}
                    strokeWidth="8"
                    strokeDasharray="283"
                    initial={{ strokeDashoffset: 283 }}
                    animate={{ strokeDashoffset: 283 - (283 * progress / 100) }}
                    transition={{ duration: 0.3 }}
                  />
                </svg>
              )}

              {/* Avatar */}
              <div
                className={`
                  relative z-10 ${avatarClass} rounded-full
                  flex items-center justify-center
                  text-white font-bold
                  ${COLOR_CLASSES[player.color]}
                  ${isCurrentTurn ? 'ring-4 ring-[color:var(--panel-strong)] shadow-xl' : 'shadow-md'}
                  ${isDisconnected ? 'opacity-55 grayscale' : ''}
                  transition-all duration-300
                `}
              >
                {player.name[0].toUpperCase()}
              </div>

              {isDisconnected && (
                <div
                  className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-[0.08em] uppercase"
                  style={{
                    background: 'var(--danger-bg)',
                    color: 'var(--danger-text)',
                    border: '1px solid var(--danger-border)',
                  }}
                >
                  Offline
                </div>
              )}

              {canRemove && (
                <button
                  type="button"
                  onClick={() => removePlayer(player.id)}
                  className={`absolute -top-1 -right-1 ${removeButtonClass}`}
                  style={{
                    background: 'var(--danger-bg)',
                    color: 'var(--danger-text)',
                    border: '1px solid var(--danger-border)',
                    boxShadow: 'var(--shadow-soft)',
                  }}
                  aria-label={player.isAI ? `Remove ${player.name}` : `Kick ${player.name}`}
                  title={player.isAI ? 'Remove AI' : 'Kick player'}
                >
                  X
                </button>
              )}
            </div>

            {/* Name */}
            <div className={`${compact ? 'mt-2 w-full px-1' : 'mt-2 sm:mt-3 w-full px-1'} text-center`}>
              <span
                className={`${nameClass} block w-full overflow-hidden text-ellipsis whitespace-nowrap`}
                style={{ color: isDisconnected ? 'var(--danger-text)' : isCurrentTurn ? timerColor : 'var(--text-secondary)' }}
                title={displayName}
              >
                {displayName}
              </span>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
