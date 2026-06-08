import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useGameStore } from '../store/gameStore';
import GameBoard from '../components/GameBoard';
import PlayerList from '../components/PlayerList';
import ChatOverlay from '../components/ChatOverlay';
import Dice from '../components/Dice';
import WinnerModal from '../components/WinnerModal';
import ThemeToggle from '../components/ThemeToggle';
import AudioControls from '../components/AudioControls';
import { gameAudioEngine } from '../audio/gameAudio';
import { generatePlayerName } from '../utils/roomCode';
import { readRememberedPlayerName, rememberPlayerName } from '../utils/playerName';

const PRESENCE_WARNING_READ_MS = 3000;
const PRESENCE_WARNING_FADE_MS = 260;
const WIN_PARTY_DURATION_MS = 2000;
const WIN_PARTY_COLORS = ['#f59e0b', '#ef4444', '#3b82f6', '#10b981', '#f97316', '#a855f7'];
const WIN_PARTY_PIECES = Array.from({ length: 28 }, (_, index) => ({
  id: index,
  side: index % 2 === 0 ? 'left' : 'right',
  spread: 8 + (index % 7) * 8,
  arc: 18 + (index % 6) * 14,
  drop: 16 + (index % 5) * 18,
  spin: 80 + (index % 9) * 28,
  delay: (index % 8) * 0.028,
  size: 7 + (index % 4) * 2,
  color: WIN_PARTY_COLORS[index % WIN_PARTY_COLORS.length],
}));

type PresenceEpisode = {
  kind: 'away' | 'disconnected';
  phase: 'live' | 'returned';
  sessionId: string;
  token: number;
};

function PartyPopperOverlay({ winnerColor }: { winnerColor: 'red' | 'blue' | 'green' | 'yellow' }) {
  const glowByColor: Record<'red' | 'blue' | 'green' | 'yellow', string> = {
    red: 'rgba(198, 90, 86, 0.18)',
    blue: 'rgba(91, 132, 196, 0.2)',
    green: 'rgba(95, 154, 114, 0.2)',
    yellow: 'rgba(196, 162, 76, 0.22)',
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-40 overflow-hidden pointer-events-none"
    >
      <div className="absolute inset-0" style={{ background: `radial-gradient(circle at center, ${glowByColor[winnerColor]} 0%, transparent 62%)` }} />
      {WIN_PARTY_PIECES.map((piece) => {
        const direction = piece.side === 'left' ? 1 : -1;
        return (
          <motion.span
            key={`party-piece-${piece.id}`}
            className="absolute rounded-sm"
            initial={{ opacity: 0, x: 0, y: 0, rotate: 0, scale: 0.75 }}
            animate={{
              opacity: [0, 1, 1, 0],
              x: [0, direction * (40 + piece.spread), direction * (68 + piece.spread)],
              y: [0, -(120 + piece.arc), 150 + piece.drop],
              rotate: [0, 160 + piece.spin, 360 + piece.spin],
              scale: [0.75, 1, 0.9],
            }}
            transition={{ duration: WIN_PARTY_DURATION_MS / 1000, ease: 'easeOut', delay: piece.delay }}
            style={{
              left: piece.side === 'left' ? '18%' : '82%',
              top: '70%',
              width: `${piece.size}px`,
              height: `${piece.size * 0.7}px`,
              background: piece.color,
              boxShadow: `0 0 8px ${piece.color}`,
            }}
          />
        );
      })}
    </motion.div>
  );
}

export default function Room() {
  const { roomCode } = useParams<{ roomCode: string }>();
  const navigate = useNavigate();
  const { socket, room, playerId, startGame, addAI, initSocket, isConnected, restoreSession, joinRoom, leaveRoom, error, setError } = useGameStore();
  const [linkCopied, setLinkCopied] = useState(false);
  const [showCopyToast, setShowCopyToast] = useState(false);
  const [roomLoadError, setRoomLoadError] = useState<string | null>(null);
  const [isChatOverlayOpen, setIsChatOverlayOpen] = useState(false);
  const [dismissedPresenceWarningKey, setDismissedPresenceWarningKey] = useState<string | null>(null);
  const [dismissedDisconnectedWarningKey, setDismissedDisconnectedWarningKey] = useState<string | null>(null);
  const [presenceEpisode, setPresenceEpisode] = useState<PresenceEpisode | null>(null);
  const [queuedPresenceEpisode, setQueuedPresenceEpisode] = useState<PresenceEpisode | null>(null);
  const [showPartyPopper, setShowPartyPopper] = useState(false);
  const [showWinnerModal, setShowWinnerModal] = useState(false);
  const [winnerOverlayDismissed, setWinnerOverlayDismissed] = useState(false);
  const [showJoinNamePrompt, setShowJoinNamePrompt] = useState(false);
  const [joinNameInput, setJoinNameInput] = useState(() => readRememberedPlayerName());
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? Math.floor(window.visualViewport?.width ?? window.innerWidth) : 1440,
    height: typeof window !== 'undefined' ? Math.floor(window.visualViewport?.height ?? window.innerHeight) : 900,
  }));
  const [estimatedZoom, setEstimatedZoom] = useState(() => {
    if (typeof window === 'undefined') return 1;
    const visualScale = window.visualViewport?.scale ?? 1;
    if (visualScale > 1.01) return visualScale;
    return window.outerWidth > 0 && window.innerWidth > 0
      ? window.outerWidth / window.innerWidth
      : 1;
  });
  const [isDesktopLike, setIsDesktopLike] = useState(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  });
  const roomEntryAttemptRef = useRef<string | null>(null);
  const browserBackGuardActiveRef = useRef(false);
  const previousSocketConnectedRef = useRef<boolean | null>(null);
  const previousBrowserAwayRef = useRef<boolean | null>(null);
  const currentSessionIdRef = useRef<string | null>(null);
  const previousTurnPlayerRef = useRef<string | null>(null);
  const disconnectedWarningLockUntilRef = useRef<number>(0);
  const presenceWarningDismissTimeoutRef = useRef<number | null>(null);
  const presenceWarningCleanupTimeoutRef = useRef<number | null>(null);
  const winnerSequenceTimeoutRef = useRef<number | null>(null);
  const activeWinnerKeyRef = useRef<string | null>(null);

  const setPresenceEpisodeWithPriority = (
    nextEpisode: PresenceEpisode,
  ) => {
    setPresenceEpisode((currentEpisode) => {
      const shouldYieldReturnedDisconnectedToAway = Boolean(
        currentEpisode &&
        currentEpisode.kind === 'disconnected' &&
        currentEpisode.phase === 'returned' &&
        nextEpisode.kind === 'away'
      );

      if (
        nextEpisode.kind === 'away' &&
        !shouldYieldReturnedDisconnectedToAway &&
        Date.now() < disconnectedWarningLockUntilRef.current
      ) {
        setQueuedPresenceEpisode(nextEpisode);
        return currentEpisode;
      }

      if (!currentEpisode) {
        setQueuedPresenceEpisode(null);
        return nextEpisode;
      }

      if (
        currentEpisode.kind === 'disconnected' &&
        currentEpisode.phase === 'live' &&
        nextEpisode.kind === 'away' &&
        currentEpisode.sessionId === nextEpisode.sessionId
      ) {
        setQueuedPresenceEpisode(nextEpisode);
        return currentEpisode;
      }

      setQueuedPresenceEpisode(null);
      return nextEpisode;
    });
  };

  useEffect(() => {
    initSocket();
  }, [initSocket]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateViewportSize = () => {
      setViewportSize({
        width: Math.floor(window.visualViewport?.width ?? window.innerWidth),
        height: Math.floor(window.visualViewport?.height ?? window.innerHeight),
      });
      const visualScale = window.visualViewport?.scale ?? 1;
      const nextZoom = visualScale > 1.01
        ? visualScale
        : (window.outerWidth > 0 && window.innerWidth > 0
          ? window.outerWidth / window.innerWidth
          : 1);
      setEstimatedZoom(nextZoom);
      setIsDesktopLike(window.matchMedia('(hover: hover) and (pointer: fine)').matches);
    };

    updateViewportSize();
    window.addEventListener('resize', updateViewportSize);
    window.visualViewport?.addEventListener('resize', updateViewportSize);

    return () => {
      window.removeEventListener('resize', updateViewportSize);
      window.visualViewport?.removeEventListener('resize', updateViewportSize);
    };
  }, []);

  useEffect(() => {
    if (!roomCode) {
      navigate('/');
    }
  }, [roomCode, navigate]);

  useEffect(() => {
    if (!isConnected) {
      roomEntryAttemptRef.current = null;
      return;
    }
  }, [isConnected]);

  useEffect(() => {
    if (!roomCode) return;

    const reconnectSocketIfNeeded = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (isConnected) return;

      if (socket && !socket.connected) {
        socket.connect();
        return;
      }

      if (!socket) {
        initSocket();
      }
    };

    window.addEventListener('focus', reconnectSocketIfNeeded);
    document.addEventListener('visibilitychange', reconnectSocketIfNeeded);

    return () => {
      window.removeEventListener('focus', reconnectSocketIfNeeded);
      document.removeEventListener('visibilitychange', reconnectSocketIfNeeded);
    };
  }, [roomCode, socket, isConnected, initSocket]);

  useEffect(() => {
    if (!roomCode || !isConnected) return;
    const currentRoomPlayer = room?.players.find((player) => player.id === playerId && !player.isAI) ?? null;
    const isRoomSynced = room?.code === roomCode && Boolean(currentRoomPlayer?.isConnected);
    if (isRoomSynced) return;
    if (roomEntryAttemptRef.current === roomCode) return;

    roomEntryAttemptRef.current = roomCode;
    setError(null);
    setRoomLoadError(null);

    const restored = restoreSession(roomCode);
    if (!restored) {
      setShowJoinNamePrompt(true);
    }
  }, [roomCode, isConnected, room, playerId, restoreSession, joinRoom, setError]);

  useEffect(() => {
    if (room) {
      roomEntryAttemptRef.current = null;
      setShowJoinNamePrompt(false);
      setRoomLoadError(null);
      if (error) setError(null);
    }
  }, [room, error, setError]);

  useEffect(() => {
    if (!room && error) {
      setRoomLoadError(error);
    }
  }, [room, error]);

  useEffect(() => {
    const shouldPlayMusic = Boolean(room?.isStarted && !room?.gameState?.winner);
    gameAudioEngine.setGameplayActive(shouldPlayMusic);

    return () => {
      gameAudioEngine.setGameplayActive(false);
    };
  }, [room?.isStarted, room?.gameState?.winner?.id]);

  useEffect(() => {
    if (room?.gameState?.winner) {
      gameAudioEngine.playEffect('winner');
    }
  }, [room?.gameState?.winner?.id]);

  useEffect(() => {
    return () => {
      if (winnerSequenceTimeoutRef.current !== null) {
        window.clearTimeout(winnerSequenceTimeoutRef.current);
        winnerSequenceTimeoutRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const winner = room?.gameState?.winner;
    if (!winner) {
      activeWinnerKeyRef.current = null;
      setShowPartyPopper(false);
      setShowWinnerModal(false);
      setWinnerOverlayDismissed(false);
      if (winnerSequenceTimeoutRef.current !== null) {
        window.clearTimeout(winnerSequenceTimeoutRef.current);
        winnerSequenceTimeoutRef.current = null;
      }
      return;
    }

    const winnerKey = `${room?.code ?? ''}:${winner.id}:${winner.color}`;
    if (activeWinnerKeyRef.current === winnerKey) return;
    activeWinnerKeyRef.current = winnerKey;

    setShowPartyPopper(true);
    setShowWinnerModal(false);
    setWinnerOverlayDismissed(false);
    if (winnerSequenceTimeoutRef.current !== null) {
      window.clearTimeout(winnerSequenceTimeoutRef.current);
    }
    winnerSequenceTimeoutRef.current = window.setTimeout(() => {
      setShowPartyPopper(false);
      setShowWinnerModal(true);
      winnerSequenceTimeoutRef.current = null;
    }, WIN_PARTY_DURATION_MS);
  }, [room?.code, room?.gameState?.winner]);

  const closeWinnerOverlay = useCallback(() => {
    if (winnerSequenceTimeoutRef.current !== null) {
      window.clearTimeout(winnerSequenceTimeoutRef.current);
      winnerSequenceTimeoutRef.current = null;
    }
    setShowPartyPopper(false);
    setShowWinnerModal(false);
    setWinnerOverlayDismissed(true);
  }, []);

  useEffect(() => {
    const currentTurnPlayerId = room?.isStarted && !room?.gameState?.winner
      ? room.gameState?.currentPlayerId ?? null
      : null;
    const previousTurnPlayerId = previousTurnPlayerRef.current;

    if (!currentTurnPlayerId) {
      previousTurnPlayerRef.current = null;
      return;
    }

    if (
      previousTurnPlayerId &&
      previousTurnPlayerId !== currentTurnPlayerId &&
      currentTurnPlayerId === playerId
    ) {
      gameAudioEngine.playEffect('turn');
    }

    previousTurnPlayerRef.current = currentTurnPlayerId;
  }, [playerId, room?.gameState?.currentPlayerId, room?.gameState?.winner?.id, room?.isStarted]);

  const isGameInProgress = Boolean(room?.isStarted && !room?.gameState?.winner);
  const exitPromptMessage = 'Leave the current game? You can rejoin later from this room link unless all human players stay disconnected for more than 3 minutes.';

  useEffect(() => {
    if (!isGameInProgress) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isGameInProgress]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!roomCode) return;

    const shouldGuardBrowserBack = isGameInProgress || isChatOverlayOpen;

    if (shouldGuardBrowserBack && !browserBackGuardActiveRef.current) {
      window.history.pushState({ roomGuard: true, roomCode }, '', window.location.href);
      browserBackGuardActiveRef.current = true;
    }

    if (!shouldGuardBrowserBack && browserBackGuardActiveRef.current) {
      browserBackGuardActiveRef.current = false;
    }

    const handlePopState = () => {
      if (isChatOverlayOpen) {
        setIsChatOverlayOpen(false);
        window.history.pushState({ roomGuard: true, roomCode }, '', window.location.href);
        browserBackGuardActiveRef.current = true;
        return;
      }

      if (isGameInProgress) {
        const confirmed = window.confirm(exitPromptMessage);
        if (confirmed) {
          browserBackGuardActiveRef.current = false;
          leaveRoom({ preserveSession: true });
          navigate('/');
          return;
        }

        window.history.pushState({ roomGuard: true, roomCode }, '', window.location.href);
        browserBackGuardActiveRef.current = true;
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [exitPromptMessage, isChatOverlayOpen, isGameInProgress, leaveRoom, navigate, roomCode]);

  const roomLink = useMemo(() => {
    if (typeof window === 'undefined' || !roomCode) return '';
    return `${window.location.origin}/${roomCode}`;
  }, [roomCode]);

  const currentRoomPlayer = useMemo(
    () => room?.players.find((player) => player.id === playerId && !player.isAI) ?? null,
    [playerId, room?.players],
  );
  const latestServerWarningRef = useRef<number>(0);

  useEffect(() => {
    currentSessionIdRef.current = currentRoomPlayer?.sessionId ?? currentSessionIdRef.current;
  }, [currentRoomPlayer?.sessionId]);

  useEffect(() => {
    if (!currentRoomPlayer?.returnWarningKind || !currentRoomPlayer.returnWarningAt) return;
    if (currentRoomPlayer.returnWarningAt <= latestServerWarningRef.current) return;

    latestServerWarningRef.current = currentRoomPlayer.returnWarningAt;
    if (currentRoomPlayer.returnWarningKind === 'disconnected') {
      disconnectedWarningLockUntilRef.current = Date.now() + 3000;
    }

    setPresenceEpisodeWithPriority({
      kind: currentRoomPlayer.returnWarningKind,
      phase: 'returned',
      sessionId: currentRoomPlayer.sessionId,
      token: currentRoomPlayer.returnWarningAt,
    });
  }, [
    currentRoomPlayer?.returnWarningAt,
    currentRoomPlayer?.returnWarningKind,
    currentRoomPlayer?.sessionId,
  ]);

  useEffect(() => {
    const previousSocketConnected = previousSocketConnectedRef.current;
    if (previousSocketConnected === null) {
      previousSocketConnectedRef.current = isConnected;
      return;
    }

    const sessionId = currentSessionIdRef.current;
    if (!sessionId) {
      previousSocketConnectedRef.current = isConnected;
      return;
    }

    if (previousSocketConnected && !isConnected) {
      setPresenceEpisodeWithPriority({
        kind: 'disconnected',
        phase: 'live',
        sessionId,
        token: Date.now(),
      });
    } else if (!previousSocketConnected && isConnected) {
      disconnectedWarningLockUntilRef.current = Date.now() + 3000;
      setPresenceEpisodeWithPriority({
        kind: 'disconnected',
        phase: 'returned',
        sessionId,
        token: Date.now(),
      });
    }

    previousSocketConnectedRef.current = isConnected;
  }, [isConnected]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const getBrowserAwayState = () => document.visibilityState === 'hidden';

    const syncBrowserAway = () => {
      const browserAway = getBrowserAwayState();
      const previousBrowserAway = previousBrowserAwayRef.current;
      const sessionId = currentSessionIdRef.current;

      if (previousBrowserAway === null) {
        previousBrowserAwayRef.current = browserAway;
        return;
      }

      if (!sessionId) {
        previousBrowserAwayRef.current = browserAway;
        return;
      }

      if (!previousBrowserAway && browserAway) {
        setPresenceEpisodeWithPriority({
          kind: 'away',
          phase: 'live',
          sessionId,
          token: Date.now(),
        });
      } else if (previousBrowserAway && !browserAway) {
        setPresenceEpisodeWithPriority({
          kind: 'away',
          phase: 'returned',
          sessionId,
          token: Date.now(),
        });
      }

      previousBrowserAwayRef.current = browserAway;
    };

    previousBrowserAwayRef.current = getBrowserAwayState();
    document.addEventListener('visibilitychange', syncBrowserAway);

    return () => {
      document.removeEventListener('visibilitychange', syncBrowserAway);
    };
  }, []);

  useEffect(() => {
    if (!currentRoomPlayer && !presenceEpisode) {
      return;
    }
    if (!currentRoomPlayer) return;
    if (!currentRoomPlayer.isConnected && presenceEpisode?.kind !== 'disconnected') {
      setPresenceEpisodeWithPriority({
        kind: 'disconnected',
        phase: 'live',
        sessionId: currentRoomPlayer.sessionId,
        token: currentRoomPlayer.disconnectedAt ?? Date.now(),
      });
      return;
    }
    if (currentRoomPlayer.isAway && presenceEpisode?.kind !== 'away') {
      setPresenceEpisodeWithPriority({
        kind: 'away',
        phase: 'live',
        sessionId: currentRoomPlayer.sessionId,
        token: currentRoomPlayer.awaySince ?? Date.now(),
      });
    }
  }, [currentRoomPlayer, presenceEpisode]);

  const presenceWarning = useMemo(() => {
    if (!room?.isStarted || !room.gameState || !currentRoomPlayer || !presenceEpisode) return null;

    const disconnectedTurnsMissed = currentRoomPlayer.disconnectedTurnsMissed ?? 0;
    const awayTurnsMissed = currentRoomPlayer.awayTurnsMissed ?? 0;
    const count = presenceEpisode.kind === 'disconnected' ? disconnectedTurnsMissed : awayTurnsMissed;

    const baseText = presenceEpisode.kind === 'disconnected'
      ? `${count} of your turns ${presenceEpisode.phase === 'live' ? 'have' : 'were'} played while you were disconnected.`
      : `${count} of your turns ${presenceEpisode.phase === 'live' ? 'have' : 'were'} played while you were away.`;

    return {
      key: `${presenceEpisode.kind}-${presenceEpisode.phase}-${presenceEpisode.sessionId}-${presenceEpisode.token}`,
      text: baseText,
    };
  }, [currentRoomPlayer, presenceEpisode, room?.gameState, room?.isStarted]);
  const presenceWarningKey = presenceWarning?.key ?? null;
  const disconnectedPlayers = room?.players.filter((player) => !player.isConnected && !player.isAI) ?? [];
  const disconnectedWarningKey = disconnectedPlayers.map((player) => player.id).sort().join('|');

  useEffect(() => {
    if (!presenceWarning) {
      setDismissedPresenceWarningKey(null);
      return;
    }

    if (dismissedPresenceWarningKey !== presenceWarning.key) {
      setDismissedPresenceWarningKey(null);
    }
  }, [dismissedPresenceWarningKey, presenceWarning]);

  useEffect(() => {
    if (!disconnectedWarningKey) {
      setDismissedDisconnectedWarningKey(null);
      return;
    }

    if (dismissedDisconnectedWarningKey !== disconnectedWarningKey) {
      setDismissedDisconnectedWarningKey(null);
    }
  }, [dismissedDisconnectedWarningKey, disconnectedWarningKey]);

  const dismissPresenceWarning = useCallback(() => {
    if (!presenceWarningKey || dismissedPresenceWarningKey === presenceWarningKey) return;
    setDismissedPresenceWarningKey(presenceWarningKey);
  }, [dismissedPresenceWarningKey, presenceWarningKey]);

  useEffect(() => {
    return () => {
      if (presenceWarningDismissTimeoutRef.current !== null) {
        window.clearTimeout(presenceWarningDismissTimeoutRef.current);
      }
      if (presenceWarningCleanupTimeoutRef.current !== null) {
        window.clearTimeout(presenceWarningCleanupTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (presenceWarningDismissTimeoutRef.current !== null) {
      window.clearTimeout(presenceWarningDismissTimeoutRef.current);
      presenceWarningDismissTimeoutRef.current = null;
    }

    if (!presenceWarningKey || dismissedPresenceWarningKey === presenceWarningKey) return;
    if (presenceEpisode?.phase !== 'returned') return;

    presenceWarningDismissTimeoutRef.current = window.setTimeout(() => {
      setDismissedPresenceWarningKey(presenceWarningKey);
      presenceWarningDismissTimeoutRef.current = null;
    }, PRESENCE_WARNING_READ_MS);

    return () => {
      if (presenceWarningDismissTimeoutRef.current !== null) {
        window.clearTimeout(presenceWarningDismissTimeoutRef.current);
        presenceWarningDismissTimeoutRef.current = null;
      }
    };
  }, [
    dismissedPresenceWarningKey,
    presenceEpisode?.phase,
    presenceWarningKey,
  ]);

  useEffect(() => {
    if (!presenceWarningKey) return;
    if (dismissedPresenceWarningKey !== presenceWarningKey) return;

    if (presenceWarningCleanupTimeoutRef.current !== null) {
      window.clearTimeout(presenceWarningCleanupTimeoutRef.current);
    }

    const dismissedEpisodeToken = presenceEpisode?.token ?? null;
    const nextQueuedEpisode = queuedPresenceEpisode;

    presenceWarningCleanupTimeoutRef.current = window.setTimeout(() => {
      if (nextQueuedEpisode) {
        setPresenceEpisode(nextQueuedEpisode);
        setQueuedPresenceEpisode(null);
        setDismissedPresenceWarningKey(null);
        presenceWarningCleanupTimeoutRef.current = null;
        return;
      }

      if (presenceEpisode?.phase === 'live') {
        presenceWarningCleanupTimeoutRef.current = null;
        return;
      }

      setPresenceEpisode((currentEpisode) => {
        if (!currentEpisode) return null;
        return currentEpisode.token === dismissedEpisodeToken ? null : currentEpisode;
      });
      setDismissedPresenceWarningKey(null);
      presenceWarningCleanupTimeoutRef.current = null;
    }, PRESENCE_WARNING_FADE_MS);

    return () => {
      if (presenceWarningCleanupTimeoutRef.current !== null) {
        window.clearTimeout(presenceWarningCleanupTimeoutRef.current);
        presenceWarningCleanupTimeoutRef.current = null;
      }
    };
  }, [
    dismissedPresenceWarningKey,
    presenceEpisode,
    presenceWarningKey,
    queuedPresenceEpisode,
  ]);

  const handleLeaveRoom = () => {
    setIsChatOverlayOpen(false);
    leaveRoom({ preserveSession: isGameInProgress });
    navigate('/');
  };

  const handleExitIntent = () => {
    if (!isGameInProgress || window.confirm(exitPromptMessage)) {
      handleLeaveRoom();
    }
  };

  const handleGoHome = () => {
    setError(null);
    handleLeaveRoom();
  };

  const showCopiedToast = () => {
    setShowCopyToast(true);
    window.setTimeout(() => setShowCopyToast(false), 1800);
  };

  const handleCopyRoomLink = async () => {
    if (!roomLink) return;
    try {
      await navigator.clipboard.writeText(roomLink);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1400);
      showCopiedToast();
    } catch (error) {
      console.error('Failed to copy room link:', error);
    }
  };

  const handleJoinByName = () => {
    if (!roomCode) return;
    const resolvedName = joinNameInput.trim() || generatePlayerName();
    rememberPlayerName(resolvedName);
    setJoinNameInput(resolvedName);
    setShowJoinNamePrompt(false);
    joinRoom(roomCode, resolvedName);
  };

  if (!roomCode) return null;

  if (!room) {
    return (
      <div className="app-shell w-full h-screen flex items-center justify-center">
        {roomLoadError ? (
          <div className="theme-panel rounded-[28px] p-8 max-w-md w-full mx-4 text-center">
            <h1 className="theme-title text-3xl font-bold mb-3">Room Unavailable</h1>
            <p className="theme-subtle mb-6">{roomLoadError}</p>
            <button
              type="button"
              onClick={handleGoHome}
              className="theme-btn-primary px-6 py-3 rounded-2xl font-semibold"
            >
              Go Home
            </button>
          </div>
        ) : showJoinNamePrompt ? (
          <div className="theme-panel rounded-[28px] p-8 max-w-md w-full mx-4">
            <h1 className="theme-title text-3xl font-bold mb-3 text-center">Join Room</h1>
            <p className="theme-subtle mb-4 text-center">Enter your name to join this room.</p>
            <input
              type="text"
              value={joinNameInput}
              onChange={(event) => setJoinNameInput(event.target.value)}
              placeholder="Your name (optional)"
              className="w-full px-4 py-3 rounded-2xl theme-input"
              autoComplete="name"
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  handleJoinByName();
                }
              }}
            />
            <p className="theme-subtle text-xs mt-2 mb-5">Leave empty to use an auto-generated name.</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleJoinByName}
                className="flex-1 theme-btn-primary py-3 rounded-2xl font-semibold"
              >
                Join
              </button>
              <button
                type="button"
                onClick={handleGoHome}
                className="flex-1 theme-btn-muted py-3 rounded-2xl font-semibold"
              >
                Go Home
              </button>
            </div>
          </div>
        ) : (
          <div className="theme-subtle text-xl">Loading room...</div>
        )}
      </div>
    );
  }

  const isHost = room.hostId === playerId;
  const canStart = room.players.length >= 2;
  const isReconnecting = !isConnected;
  const roundedZoomPercent = Math.round(estimatedZoom * 100);
  const showZoomNotice = room.isStarted && isDesktopLike && estimatedZoom >= 1.24;
  const useHorizontalGameLayout = room.isStarted &&
    isDesktopLike &&
    estimatedZoom <= 1.05 &&
    viewportSize.width >= 1024 &&
    viewportSize.height >= 720;

  return (
    <div className="app-shell room-page w-full min-h-screen flex flex-col">
      <div className={`room-toolbar ${room?.isStarted ? 'room-toolbar--game' : ''}`.trim()}>
        <ThemeToggle />
        <AudioControls />
        <div className="room-action-bar flex items-center gap-2">
          <button
            onClick={handleCopyRoomLink}
            className="room-action-btn theme-btn-muted rounded-2xl px-4 py-2 text-sm font-semibold"
            type="button"
            aria-label={linkCopied ? 'Room link copied' : 'Copy room link'}
            title={linkCopied ? 'Room link copied' : 'Copy room link'}
          >
            <span className="room-action-btn__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2">
                <path d="M9 12a3 3 0 0 1 3-3h4" />
                <path d="M15 12a3 3 0 0 1-3 3H8" />
                <path d="M10 8 7.5 5.5a4 4 0 0 0-5.5 5.8l2.2 2.2a4 4 0 0 0 5.7 0L12 11.5" />
                <path d="m12 12.5 2 2a4 4 0 0 0 5.7 0l2.2-2.2a4 4 0 0 0-5.5-5.8L14 9" />
              </svg>
            </span>
            <span className="room-action-btn__label">{linkCopied ? 'Copied' : 'Copy Link'}</span>
          </button>
          <button
            onClick={handleExitIntent}
            className="room-action-btn theme-btn-muted rounded-2xl px-4 py-2 text-sm font-semibold"
            type="button"
            aria-label="Back to home"
            title="Back to home"
          >
            <span className="room-action-btn__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2">
                <path d="M15 18 9 12l6-6" />
              </svg>
            </span>
            <span className="room-action-btn__label">Back</span>
          </button>
        </div>
      </div>
      <AnimatePresence>
        {showCopyToast && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[10002] flex items-center justify-center px-4 pointer-events-none"
          >
            <span
              className="rounded-2xl px-4 py-2 text-sm font-semibold"
              style={{
                background: 'var(--panel-strong)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-strong)',
                boxShadow: 'var(--shadow-soft)',
                backdropFilter: 'blur(16px)',
              }}
            >
              Room link copied
            </span>
          </motion.div>
        )}
      </AnimatePresence>
      {isReconnecting && (
        <div className="fixed top-4 left-4 z-[10002]">
          <div
            className="px-4 py-2 rounded-2xl text-sm font-semibold"
            style={{
              background: 'var(--panel)',
              color: 'var(--primary)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--shadow-soft)',
              backdropFilter: 'blur(14px)',
            }}
          >
            Reconnecting...
          </div>
        </div>
      )}
      <AnimatePresence mode="wait">
        {presenceWarning && dismissedPresenceWarningKey !== presenceWarning.key && (
          <div className="fixed inset-x-0 top-4 z-40 flex justify-center px-4 pointer-events-none">
            <motion.div
              key={presenceWarning.key}
              initial={{ opacity: 0, y: -14, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1, pointerEvents: 'auto' }}
              exit={{ opacity: 0, y: -10, scale: 0.97, pointerEvents: 'none' }}
              transition={{ duration: PRESENCE_WARNING_FADE_MS / 1000, ease: 'easeOut' }}
              className="w-full max-w-xl rounded-2xl px-4 py-3 text-sm font-semibold pointer-events-auto"
              onMouseEnter={dismissPresenceWarning}
              onPointerDown={dismissPresenceWarning}
              style={{
                background: 'color-mix(in srgb, var(--danger-bg) 82%, var(--panel-strong) 18%)',
                color: 'var(--danger-text)',
                border: '1px solid var(--danger-border)',
                boxShadow: 'var(--shadow-soft)',
                backdropFilter: 'blur(14px)',
              }}
            >
              <span>{presenceWarning.text}</span>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {!room.isStarted ? (
        <div className="flex-1 flex items-center justify-center p-4 pt-2 md:pt-4">
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="theme-panel rounded-[28px] p-6 max-w-lg w-full"
          >
            <div className="text-center mb-6">
              <h2 className="theme-title text-3xl font-bold mb-2">Room Code</h2>
              <motion.div
                whileHover={{ scale: 1.05 }}
                className="theme-badge text-2xl font-bold py-3 px-6 rounded-2xl inline-block cursor-pointer"
                onClick={() => navigator.clipboard.writeText(room.code)}
              >
                {room.code}
              </motion.div>
              <p className="theme-subtle text-sm mt-2">Click to copy</p>
            </div>

            {disconnectedPlayers.length > 0 && dismissedDisconnectedWarningKey !== disconnectedWarningKey && (
              <div
                className="mb-4 rounded-2xl px-4 py-3 text-sm"
                onMouseEnter={() => setDismissedDisconnectedWarningKey(disconnectedWarningKey)}
                onPointerDown={() => setDismissedDisconnectedWarningKey(disconnectedWarningKey)}
                style={{
                  background: 'var(--danger-bg)',
                  border: '1px solid var(--danger-border)',
                  color: 'var(--danger-text)',
                }}
              >
                {disconnectedPlayers.map((player) => player.name).join(', ')} disconnected. Waiting for reconnect...
              </div>
            )}

            <PlayerList />

            {isHost && (
              <div className="grid grid-cols-1 gap-3 mt-6">
                {room.players.length < 4 && (
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={addAI}
                    className="w-full py-3 rounded-2xl font-semibold theme-btn-primary"
                  >
                    Add AI Player
                  </motion.button>
                )}
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={startGame}
                  disabled={!canStart}
                  className={`w-full py-4 rounded-2xl font-semibold text-lg ${
                    canStart
                      ? 'theme-btn-secondary'
                      : 'theme-btn-muted cursor-not-allowed opacity-60'
                  }`}
                >
                  Start Game
                </motion.button>
              </div>
            )}

            {!isHost && (
              <div className="mt-6 text-center theme-subtle">
                Waiting for host to start the game...
              </div>
            )}
          </motion.div>
        </div>
      ) : (
        <>
          {showZoomNotice && (
            <div className="flex-1 flex items-center justify-center px-4 pb-6 pt-2">
              <div className="theme-danger mx-auto flex max-w-xl flex-col items-center gap-4 rounded-[28px] px-6 py-6 text-center">
                <h2 className="text-2xl font-bold">Browser Zoom Too High</h2>
                <p className="text-sm font-medium leading-6">
                  Current zoom is about {roundedZoomPercent}%. Reduce zoom to 125% or lower so the dice stays visible.
                </p>
              </div>
            </div>
          )}
          {!showZoomNotice && (
            <div className={`room-stage app-shell ${useHorizontalGameLayout ? 'room-stage--horizontal' : ''}`.trim()}>
              <div className="room-board-pane">
                <GameBoard horizontalLayout={useHorizontalGameLayout} />
              </div>

              <aside className="room-sidebar">
                <div className="room-sidebar-panel theme-sidebar">
                  {disconnectedPlayers.length > 0 && dismissedDisconnectedWarningKey !== disconnectedWarningKey && (
                    <div
                      className="w-full rounded-2xl px-4 py-3 text-sm font-medium"
                      onMouseEnter={() => setDismissedDisconnectedWarningKey(disconnectedWarningKey)}
                      onPointerDown={() => setDismissedDisconnectedWarningKey(disconnectedWarningKey)}
                      style={{
                        background: 'var(--danger-bg)',
                        border: '1px solid var(--danger-border)',
                        color: 'var(--danger-text)',
                      }}
                    >
                      {disconnectedPlayers.map((player) => player.name).join(', ')} offline
                    </div>
                  )}
                  <div className="room-sidebar-content">
                    <PlayerList compact />
                    {room.gameState && (
                      <div className="room-dice-wrap w-full flex items-center justify-center">
                        <Dice compact />
                      </div>
                    )}
                  </div>
                </div>
              </aside>
            </div>
          )}

          <AnimatePresence>
            {showPartyPopper && room.gameState?.winner && (
              <PartyPopperOverlay winnerColor={room.gameState.winner.color} />
            )}
          </AnimatePresence>

          {showWinnerModal && !winnerOverlayDismissed && room.gameState?.winner && (
            <WinnerModal
              winner={room.gameState.winner}
              onClose={closeWinnerOverlay}
            />
          )}
        </>
      )}
      {!room.config.disableChat && (
        <ChatOverlay isOpen={isChatOverlayOpen} onOpenChange={setIsChatOverlayOpen} />
      )}
    </div>
  );
}
