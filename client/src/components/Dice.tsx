import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useGameStore } from '../store/gameStore';
import { gameAudioEngine } from '../audio/gameAudio';

const diceFaces = ['\u2680', '\u2681', '\u2682', '\u2683', '\u2684', '\u2685'];

interface DiceProps {
  compact?: boolean;
}

export default function Dice({ compact = false }: DiceProps) {
  const { room, playerId, rollDice } = useGameStore();
  const [isRolling, setIsRolling] = useState(false);
  const [displayValue, setDisplayValue] = useState<number | null>(null);
  const rollingTimeoutRef = useRef<number | null>(null);
  const rollingIntervalRef = useRef<number | null>(null);
  const previousDiceRolledRef = useRef(false);
  const rollingStartedAtRef = useRef<number | null>(null);
  const rollingFinalValueRef = useRef<number | null>(null);

  const gameState = room?.gameState;
  const isMyTurn = gameState?.currentPlayerId === playerId;
  const canRoll = isMyTurn && !gameState?.winner && !gameState?.diceRolled && !gameState?.isMoveInProgress;
  const diceValue = gameState?.diceValue;
  const currentTurnPlayer = room?.players.find((p) => p.id === gameState?.currentPlayerId);
  const isAITurn = Boolean(currentTurnPlayer?.isAI);

  const finishRolling = (finalValue?: number | null) => {
    if (rollingTimeoutRef.current !== null) {
      window.clearTimeout(rollingTimeoutRef.current);
      rollingTimeoutRef.current = null;
    }
    if (rollingIntervalRef.current !== null) {
      window.clearInterval(rollingIntervalRef.current);
      rollingIntervalRef.current = null;
    }

    rollingStartedAtRef.current = null;
    const resolvedValue = finalValue ?? rollingFinalValueRef.current ?? diceValue ?? null;
    rollingFinalValueRef.current = resolvedValue;
    setDisplayValue(resolvedValue);
    setIsRolling(false);
  };

  useEffect(() => {
    const hasNewRoll = Boolean(gameState?.diceRolled && !previousDiceRolledRef.current && gameState.diceValue !== null);
    previousDiceRolledRef.current = Boolean(gameState?.diceRolled);
    if (!gameState || !hasNewRoll || gameState.diceValue === null) return;

    gameAudioEngine.playEffect('diceRoll');
    if (gameState.diceValue === 6) {
      window.setTimeout(() => {
        gameAudioEngine.playEffect('six');
      }, 420);
    }
    setIsRolling(true);
    rollingStartedAtRef.current = Date.now();
    rollingFinalValueRef.current = gameState.diceValue;
    setDisplayValue(Math.floor(Math.random() * 6) + 1);
    if (rollingIntervalRef.current !== null) {
      window.clearInterval(rollingIntervalRef.current);
    }
    rollingIntervalRef.current = window.setInterval(() => {
      setDisplayValue(Math.floor(Math.random() * 6) + 1);
    }, 90);
    if (rollingTimeoutRef.current !== null) {
      window.clearTimeout(rollingTimeoutRef.current);
    }
    rollingTimeoutRef.current = window.setTimeout(() => {
      finishRolling(gameState.diceValue);
    }, 650);
  }, [gameState]);

  useEffect(() => {
    if (!isRolling) {
      setDisplayValue(diceValue ?? null);
    }
  }, [diceValue, isRolling]);

  useEffect(() => {
    if (!isRolling) return;
    if (!gameState?.diceRolled) {
      finishRolling(gameState?.diceValue ?? null);
    }
  }, [diceValue, gameState?.diceRolled, isRolling]);

  useEffect(() => {
    const syncRollState = () => {
      const startedAt = rollingStartedAtRef.current;
      if (!isRolling || startedAt === null) return;
      if (Date.now() - startedAt >= 650) {
        finishRolling();
      }
    };

    document.addEventListener('visibilitychange', syncRollState);
    window.addEventListener('focus', syncRollState);
    return () => {
      document.removeEventListener('visibilitychange', syncRollState);
      window.removeEventListener('focus', syncRollState);
    };
  }, [isRolling, diceValue]);

  useEffect(() => {
    return () => {
      finishRolling();
    };
  }, []);

  const handleRoll = () => {
    if (!canRoll || isRolling) return;
    gameAudioEngine.playEffect('diceTap');
    rollDice();
  };

  return (
    <div className={`flex flex-col items-center ${compact ? 'gap-1.5 sm:gap-2 pb-0' : 'gap-2 sm:gap-3 pb-3 sm:pb-0'}`}>
      <motion.button
        onClick={handleRoll}
        disabled={!canRoll || isRolling}
        animate={
          isRolling
            ? { rotate: [0, 360, 720], scale: [1, 1.05, 1] }
            : canRoll
              ? { y: [0, -4, 0] }
              : { rotate: 0, y: 0, scale: 1 }
        }
        transition={
          isRolling
            ? { duration: 0.62 }
            : canRoll
              ? { duration: 1.25, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0.2 }
        }
        whileHover={canRoll ? { scale: 1.1 } : {}}
        whileTap={canRoll ? { scale: 0.9 } : {}}
        className={`
          ${compact ? 'w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] sm:rounded-[20px] text-3xl sm:text-4xl' : 'w-16 h-16 sm:w-20 sm:h-20 rounded-[20px] sm:rounded-[22px] text-4xl sm:text-5xl'} shadow-lg
          flex items-center justify-center
          ${canRoll
            ? 'cursor-pointer hover:shadow-xl'
            : 'cursor-not-allowed opacity-75'
          }
        `}
        style={{
          background: canRoll ? 'var(--panel-strong)' : 'color-mix(in srgb, var(--panel-muted) 88%, transparent)',
          border: `4px solid ${canRoll ? 'var(--primary)' : 'var(--border-strong)'}`,
          color: 'var(--text-primary)',
        }}
      >
        {displayValue ? diceFaces[displayValue - 1] : '\u2680'}
      </motion.button>

      {isMyTurn && !gameState?.diceRolled && (
        <span className={`${compact ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'} font-semibold animate-pulse`} style={{ color: 'var(--primary)' }}>
          Roll Dice
        </span>
      )}

      {isAITurn && (
        <span className={`${compact ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'} font-semibold`} style={{ color: 'var(--text-secondary)' }}>
          AI turn
        </span>
      )}
    </div>
  );
}
