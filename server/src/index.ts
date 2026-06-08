import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { nanoid } from 'nanoid';
import type { Room, Player, GameState, Piece, GameConfig } from './types.js';
import { calculateNewPosition, canMovePiece, movePiece, hasValidMoves, checkWinner, getAIMove, isProtectedSquareForColor } from './gameLogic.js';

const app = express();
app.use(cors());

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' }
});

const rooms = new Map<string, Room>();
const playerRooms = new Map<string, string>();
const turnTimers = new Map<string, NodeJS.Timeout>();
const aiActionTimers = new Map<string, NodeJS.Timeout>();
const roomCleanupTimers = new Map<string, NodeJS.Timeout>();

const AI_ROLL_DELAY_MS = 1000;
const AI_MOVE_DELAY_MS = 1700;
const AI_NEXT_TURN_DELAY_MS = 1400;
const HUMAN_NEXT_TURN_DELAY_MS = 1000;
const MOVE_STEP_DELAY_MS = 220;
const MOVE_SETTLE_BUFFER_MS = 450;
const TURN_TIMER_TICK_MS = 100;
const ROOM_STALE_GRACE_MS = 180000;
const DISCONNECTED_TURN_LIMIT_MS = 3000;
const DISCONNECTED_TURN_PENALTY_AFTER_MS = 0;
const AWAY_TURN_PENALTY_AFTER_MS = 0;

function normalizeGameConfig(config: Partial<GameConfig>): GameConfig {
  return {
    safeSquares: config.safeSquares ?? true,
    allowStacking: config.allowStacking ?? false,
    exitOn1: config.exitOn1 ?? true,
    autoMoveSingleOption: config.autoMoveSingleOption ?? true,
    extraTurnOn6: config.extraTurnOn6 ?? true,
    extraTurnOnCapture: config.extraTurnOnCapture ?? true,
    reachingFinalSquareBonus: config.reachingFinalSquareBonus ?? true,
    avoidTriple6: config.avoidTriple6 ?? false,
    disableChat: config.disableChat ?? false,
    simulationMode: config.simulationMode ?? false,
    turnTimeLimit: config.turnTimeLimit ?? 15,
  };
}

function getFinalSquare(color: Player['color']): number {
  return {
    red: 58,
    blue: 64,
    green: 70,
    yellow: 76,
  }[color];
}

function getMoveRevealDelay(diceValue: number) {
  return Math.max(1100, diceValue * MOVE_STEP_DELAY_MS + MOVE_SETTLE_BUFFER_MS);
}

function getHumanPlayers(room: Room) {
  return room.players.filter((player) => !player.isAI);
}

function resetAvailabilityCounters(player: Player) {
  player.awayTurnsMissed = 0;
  player.disconnectedTurnsMissed = 0;
}

function clearAwayState(room: Room, player: Player, reasonForWarning?: 'away' | 'disconnected') {
  const wasAway = Boolean(player.isAway);
  player.isAway = false;
  player.awayReason = null;
  player.awaySince = null;
  player.awayTurnsMissed = player.awayTurnsMissed ?? 0;
  if (wasAway && reasonForWarning) {
    setReturnWarningIfGameStarted(room, player, reasonForWarning);
  }
}

function setAwayState(player: Player, reason: 'presence' | 'timeout') {
  const isNewAwayState = !player.isAway;
  player.isAway = true;
  player.awayReason = reason;
  if (isNewAwayState || !player.awaySince) {
    player.awaySince = Date.now();
  }
  if (player.awayTurnsMissed === undefined || isNewAwayState) {
    player.awayTurnsMissed = 0;
  }
}

function reviveTimedOutPlayer(room: Room, player: Player) {
  if (!player.isAway || player.awayReason !== 'timeout') return false;
  clearAwayState(room, player, 'away');
  return true;
}

function setReturnWarning(player: Player, kind: 'away' | 'disconnected') {
  player.returnWarningKind = kind;
  player.returnWarningAt = Date.now();
}

function setReturnWarningIfGameStarted(room: Room, player: Player, kind: 'away' | 'disconnected') {
  if (!room.isStarted || !room.gameState) return;
  setReturnWarning(player, kind);
}

function clearRoomCleanupTimer(roomCode: string) {
  const timer = roomCleanupTimers.get(roomCode);
  if (timer) {
    clearTimeout(timer);
    roomCleanupTimers.delete(roomCode);
  }
}

function destroyRoom(roomCode: string) {
  clearTurnTimer(roomCode);
  clearAITimer(roomCode);
  clearRoomCleanupTimer(roomCode);
  const room = rooms.get(roomCode);
  if (room) {
    room.players.forEach((player) => playerRooms.delete(player.id));
  }
  rooms.delete(roomCode);
}

function scheduleRoomCleanupIfStale(roomCode: string) {
  const room = rooms.get(roomCode);
  if (!room) return;

  const humanPlayers = getHumanPlayers(room);
  const hasConnectedHuman = humanPlayers.some((player) => player.isConnected);
  if (humanPlayers.length === 0 || hasConnectedHuman) {
    clearRoomCleanupTimer(roomCode);
    return;
  }

  if (roomCleanupTimers.has(roomCode)) return;

  const timer = setTimeout(() => {
    const latestRoom = rooms.get(roomCode);
    if (!latestRoom) return;
    const latestHumans = getHumanPlayers(latestRoom);
    const stillStale = latestHumans.length === 0 || latestHumans.every((player) => !player.isConnected);
    if (stillStale) {
      destroyRoom(roomCode);
    } else {
      clearRoomCleanupTimer(roomCode);
    }
  }, ROOM_STALE_GRACE_MS);

  roomCleanupTimers.set(roomCode, timer);
}

function getEffectiveTurnLimitMs(room: Room, player: Player | undefined) {
  const baseTurnLimitMs = Math.max(0, Math.round(room.config.turnTimeLimit * 1000));
  if (!player || player.isAI || player.isConnected || !player.disconnectedAt) {
    if (!player || player.isAI || !player.isAway || !player.awaySince) {
      return baseTurnLimitMs;
    }

    if (Date.now() - player.awaySince < AWAY_TURN_PENALTY_AFTER_MS) {
      return baseTurnLimitMs;
    }

    return Math.min(baseTurnLimitMs, DISCONNECTED_TURN_LIMIT_MS);
  }

  if (Date.now() - player.disconnectedAt < DISCONNECTED_TURN_PENALTY_AFTER_MS) {
    return baseTurnLimitMs;
  }

  return Math.min(baseTurnLimitMs, DISCONNECTED_TURN_LIMIT_MS);
}

function recordUnavailableTurn(room: Room, player: Player) {
  if (player.isAI) return false;

  if (!player.isConnected) {
    player.disconnectedTurnsMissed = (player.disconnectedTurnsMissed ?? 0) + 1;
    return true;
  }

  if (player.isAway) {
    player.awayTurnsMissed = (player.awayTurnsMissed ?? 0) + 1;
    return true;
  }

  return false;
}

function getPlayerBySocketOrSession(
  room: Room,
  socketId: string,
  sessionId?: string,
  options?: { allowSessionMatchWhileConnected?: boolean }
) {
  let player = room.players.find((candidate) => candidate.id === socketId && !candidate.isAI);
  if (!player && sessionId) {
    const candidate = room.players.find((entry) => !entry.isAI && entry.sessionId === sessionId);
    if (candidate) {
      const allowSessionMatchWhileConnected = Boolean(options?.allowSessionMatchWhileConnected);
      const isOwnedByDifferentConnectedSocket = candidate.isConnected && candidate.id !== socketId;
      if (!isOwnedByDifferentConnectedSocket || allowSessionMatchWhileConnected) {
        player = candidate;
      }
    }
  }
  return player;
}

function bindPlayerSocket(room: Room, player: Player, socketId: string) {
  const previousId = player.id;
  if (previousId === socketId) return;

  playerRooms.delete(previousId);
  player.id = socketId;

  if (room.hostId === previousId) {
    room.hostId = socketId;
  }
  if (room.gameState?.currentPlayerId === previousId) {
    room.gameState.currentPlayerId = socketId;
  }
  if (room.gameState?.winner?.id === previousId) {
    room.gameState.winner = player;
  }
}

function unlockDiceForCurrentPlayer(roomCode: string) {
  const room = rooms.get(roomCode);
  if (!room?.gameState) return;

  room.gameState.diceRolled = false;
  room.gameState.isMoveInProgress = false;
  io.to(roomCode).emit('room:updated', room);
}

function initializePieces(players: Player[]): Piece[] {
  const pieces: Piece[] = [];
  players.forEach(player => {
    for (let i = 0; i < 4; i++) {
      pieces.push({
        id: `${player.color}-${i}`,
        color: player.color,
        position: 0,
        isHome: true,
        isFinished: false
      });
    }
  });
  return pieces;
}

function getCurrentPlayer(room: Room): Player | undefined {
  if (!room.gameState) return undefined;
  return room.players.find((player) => player.id === room.gameState!.currentPlayerId);
}

function getRandomMove(color: Player['color'], diceValue: number, pieces: Piece[], config: GameConfig): string | null {
  const validPieceIds = pieces
    .filter((piece) => piece.color === color)
    .filter((piece) => canMovePiece(piece, diceValue, pieces, config))
    .map((piece) => piece.id);

  if (validPieceIds.length === 0) return null;
  return validPieceIds[Math.floor(Math.random() * validPieceIds.length)];
}

function getSingleValidMove(color: Player['color'], diceValue: number, pieces: Piece[], config: GameConfig): string | null {
  const validPieceIds = pieces
    .filter((piece) => piece.color === color)
    .filter((piece) => canMovePiece(piece, diceValue, pieces, config))
    .map((piece) => piece.id);

  if (validPieceIds.length !== 1) return null;
  return validPieceIds[0];
}

function resolveMove(roomCode: string, currentPlayer: Player, pieceId: string, diceValue: number, options?: { restartTimerOnContinue?: boolean; continueDelayMs?: number }) {
  const room = rooms.get(roomCode);
  if (!room?.gameState) return;

  const piece = room.gameState.pieces.find((candidate) => candidate.id === pieceId);
  if (!piece || piece.color !== currentPlayer.color) return;
  if (!canMovePiece(piece, diceValue, room.gameState.pieces, room.config)) return;

  const landingPos = calculateNewPosition(piece, diceValue);
  const captured = room.gameState.pieces.some((p) =>
    p.id !== pieceId &&
    p.color !== piece.color &&
    p.position === landingPos &&
    !p.isHome &&
    !p.isFinished &&
    !isProtectedSquareForColor(p.color, landingPos, room.config)
  );
  const reachedFinalSquare = landingPos === getFinalSquare(currentPlayer.color);

  room.gameState = movePiece(pieceId, diceValue, room.gameState, room.config);
  room.gameState.isMoveInProgress = true;
  const continueDelayMs = options?.continueDelayMs ?? getMoveRevealDelay(diceValue);
  const isWinningMove = checkWinner(room.gameState.pieces, currentPlayer.color);

  io.to(roomCode).emit('room:updated', room);

  if (isWinningMove) {
    clearTurnTimer(roomCode);
    clearAITimer(roomCode);

    setTimeout(() => {
      const latestRoom = rooms.get(roomCode);
      if (!latestRoom?.gameState || latestRoom.gameState.winner) return;
      if (!checkWinner(latestRoom.gameState.pieces, currentPlayer.color)) return;

      const winner = latestRoom.players.find((player) => player.color === currentPlayer.color) ?? currentPlayer;
      latestRoom.gameState.winner = winner;
      latestRoom.gameState.isMoveInProgress = false;
      io.to(roomCode).emit('room:updated', latestRoom);
    }, continueDelayMs);

    return;
  }

  const shouldContinue = (room.config.extraTurnOn6 && diceValue === 6) ||
                        (room.config.extraTurnOnCapture && captured) ||
                        (room.config.reachingFinalSquareBonus && reachedFinalSquare);

  if (!shouldContinue) {
    setTimeout(() => nextTurn(roomCode), continueDelayMs);
    return;
  }

  setTimeout(() => {
    unlockDiceForCurrentPlayer(roomCode);
    if (currentPlayer.isAI) {
      scheduleAITimer(roomCode, AI_ROLL_DELAY_MS, () => handleAITurn(roomCode));
      return;
    }
    if (options?.restartTimerOnContinue) {
      startTurnTimer(roomCode);
    }
  }, continueDelayMs);
}

function handleTimedOutTurn(roomCode: string) {
  const room = rooms.get(roomCode);
  if (!room?.gameState || room.gameState.isMoveInProgress) return;

  const currentPlayer = getCurrentPlayer(room);
  if (!currentPlayer) return;
  if (currentPlayer.isConnected && !currentPlayer.isAI && !currentPlayer.isAway) {
    setAwayState(currentPlayer, 'timeout');
  }
  const recordedUnavailableTurn = recordUnavailableTurn(room, currentPlayer);
  if (recordedUnavailableTurn) {
    io.to(roomCode).emit('room:updated', room);
  }

  const chooseAndMoveRandomPiece = (delayMs: number, restartTimerOnContinue: boolean) => {
    setTimeout(() => {
      const latestRoom = rooms.get(roomCode);
      if (!latestRoom?.gameState || latestRoom.gameState.currentPlayerId !== currentPlayer.id || !latestRoom.gameState.diceRolled || latestRoom.gameState.isMoveInProgress || latestRoom.gameState.diceValue === null) {
        return;
      }

      const pieceId = getRandomMove(currentPlayer.color, latestRoom.gameState.diceValue, latestRoom.gameState.pieces, latestRoom.config);
      if (!pieceId) {
        setTimeout(() => nextTurn(roomCode), HUMAN_NEXT_TURN_DELAY_MS);
        return;
      }

      resolveMove(roomCode, currentPlayer, pieceId, latestRoom.gameState.diceValue, { restartTimerOnContinue });
    }, delayMs);
  };

  if (!room.gameState.diceRolled) {
    const diceValue = Math.floor(Math.random() * 6) + 1;
    room.gameState.diceValue = diceValue;
    room.gameState.diceRolled = true;
    room.gameState.isMoveInProgress = false;

    if (room.config.avoidTriple6 && diceValue === 6) {
      room.gameState.consecutiveSixes++;
      if (room.gameState.consecutiveSixes >= 3) {
        room.gameState.consecutiveSixes = 0;
        io.to(roomCode).emit('room:updated', room);
        setTimeout(() => nextTurn(roomCode), HUMAN_NEXT_TURN_DELAY_MS);
        return;
      }
    } else {
      room.gameState.consecutiveSixes = 0;
    }

    io.to(roomCode).emit('room:updated', room);

    if (!hasValidMoves(currentPlayer.color, diceValue, room.gameState.pieces, room.config)) {
      setTimeout(() => nextTurn(roomCode), 1800);
      return;
    }

    chooseAndMoveRandomPiece(AI_MOVE_DELAY_MS, true);
    return;
  }

  chooseAndMoveRandomPiece(350, true);
}

function startTurnTimer(roomCode: string) {
  const room = rooms.get(roomCode);
  if (!room?.gameState || !room.config.turnTimeLimit) return;

  clearTurnTimer(roomCode);

  const startedAt = Date.now();
  const currentPlayer = getCurrentPlayer(room);
  let timeLeftMs = getEffectiveTurnLimitMs(room, currentPlayer);
  room.gameState.turnTimeLeft = timeLeftMs / 1000;
  io.to(roomCode).emit('room:updated', room);

  const timer = setInterval(() => {
    const currentRoom = rooms.get(roomCode);
    if (!currentRoom?.gameState) {
      clearInterval(timer);
      return;
    }

    if (currentRoom.gameState.isMoveInProgress) {
      return;
    }

    const latestCurrentPlayer = getCurrentPlayer(currentRoom);
    const effectiveLimitMs = getEffectiveTurnLimitMs(currentRoom, latestCurrentPlayer);
    const elapsedMs = Date.now() - startedAt;
    timeLeftMs = Math.max(0, effectiveLimitMs - elapsedMs);
    currentRoom.gameState.turnTimeLeft = timeLeftMs / 1000;
    io.to(roomCode).emit('room:updated', currentRoom);

    if (timeLeftMs <= 0) {
      clearInterval(timer);
      turnTimers.delete(roomCode);
      handleTimedOutTurn(roomCode);
    }
  }, TURN_TIMER_TICK_MS);

  turnTimers.set(roomCode, timer);
}

function clearTurnTimer(roomCode: string) {
  const timer = turnTimers.get(roomCode);
  if (timer) {
    clearInterval(timer);
    turnTimers.delete(roomCode);
  }
}

function clearAITimer(roomCode: string) {
  const timer = aiActionTimers.get(roomCode);
  if (timer) {
    clearTimeout(timer);
    aiActionTimers.delete(roomCode);
  }
}

function scheduleAITimer(roomCode: string, delayMs: number, action: () => void) {
  clearAITimer(roomCode);
  const timer = setTimeout(() => {
    aiActionTimers.delete(roomCode);
    action();
  }, delayMs);
  aiActionTimers.set(roomCode, timer);
}

function removePlayerFromRoom(roomCode: string, sessionId: string) {
  const room = rooms.get(roomCode);
  if (!room) return;

  const playerIndex = room.players.findIndex((player) => player.sessionId === sessionId);
  if (playerIndex === -1) return;

  const [removedPlayer] = room.players.splice(playerIndex, 1);
  playerRooms.delete(removedPlayer.id);

  if (room.players.length === 0) {
    destroyRoom(roomCode);
    return;
  }

  if (room.hostId === removedPlayer.id) {
    room.players.forEach((player) => {
      player.isHost = false;
    });
    room.hostId = room.players[0].id;
    room.players[0].isHost = true;
  }

  if (removedPlayer.id === room.gameState?.currentPlayerId) {
    nextTurn(roomCode);
    return;
  }

  scheduleRoomCleanupIfStale(roomCode);
  io.to(roomCode).emit('room:updated', room);
}

function nextTurn(roomCode: string) {
  const room = rooms.get(roomCode);
  if (!room?.gameState) return;

  clearTurnTimer(roomCode);
  clearAITimer(roomCode);

  const currentIndex = room.players.findIndex(p => p.id === room.gameState!.currentPlayerId);
  const nextIndex = (currentIndex + 1) % room.players.length;
  const nextPlayer = room.players[nextIndex];
  room.gameState.currentPlayerId = nextPlayer.id;
  room.gameState.diceRolled = false;
  room.gameState.isMoveInProgress = false;
  room.gameState.consecutiveSixes = 0;
  room.gameState.turnTimeLeft = room.config.turnTimeLimit || null;

  io.to(roomCode).emit('room:updated', room);
  startTurnTimer(roomCode);

  if (nextPlayer.isAI) {
    scheduleAITimer(roomCode, AI_ROLL_DELAY_MS, () => handleAITurn(roomCode));
  }
}

function handleAITurn(roomCode: string) {
  const room = rooms.get(roomCode);
  if (!room?.gameState) return;

  const currentPlayer = room.players.find(p => p.id === room.gameState!.currentPlayerId);
  if (!currentPlayer?.isAI || room.gameState.diceRolled) return;

  const diceValue = Math.floor(Math.random() * 6) + 1;
  room.gameState.diceValue = diceValue;
  room.gameState.diceRolled = true;
  room.gameState.isMoveInProgress = false;

  if (room.config.avoidTriple6 && diceValue === 6) {
    room.gameState.consecutiveSixes++;
    if (room.gameState.consecutiveSixes >= 3) {
      room.gameState.consecutiveSixes = 0;
      io.to(roomCode).emit('room:updated', room);
      scheduleAITimer(roomCode, AI_NEXT_TURN_DELAY_MS, () => nextTurn(roomCode));
      return;
    }
  } else {
    room.gameState.consecutiveSixes = 0;
  }

  io.to(roomCode).emit('room:updated', room);

  scheduleAITimer(roomCode, AI_MOVE_DELAY_MS, () => {
    const latestRoom = rooms.get(roomCode);
    if (!latestRoom?.gameState) return;
    if (latestRoom.gameState.currentPlayerId !== currentPlayer.id) return;

    const latestPlayer = latestRoom.players.find((p) => p.id === currentPlayer.id);
    if (!latestPlayer?.isAI) return;

    const pieceId = getAIMove(latestPlayer.color, diceValue, latestRoom.gameState.pieces, latestRoom.config);
    if (!pieceId || !hasValidMoves(latestPlayer.color, diceValue, latestRoom.gameState.pieces, latestRoom.config)) {
      scheduleAITimer(roomCode, AI_NEXT_TURN_DELAY_MS, () => nextTurn(roomCode));
      return;
    }
    resolveMove(roomCode, latestPlayer, pieceId, diceValue);
  });
}

// server/src/index.ts - line 148
io.on('connection', (socket) => {
  socket.on('createRoom', ({ roomCode, config, playerName, sessionId }: { roomCode: string; config: Partial<GameConfig>; playerName: string; sessionId: string }) => {
    console.log('Received createRoom:', { roomCode, config, playerName });
    
    const player: Player = {
      id: socket.id,
      sessionId,
      name: playerName || 'Player',
      color: 'red',
      isAI: false,
      isHost: true,
      isConnected: true,
      isAway: false,
      awayReason: null,
      awaySince: null,
      disconnectedAt: null,
      awayTurnsMissed: 0,
      disconnectedTurnsMissed: 0,
      returnWarningKind: null,
      returnWarningAt: null,
    };

    const room: Room = {
      code: roomCode,
      hostId: socket.id,
      players: [player],
      config: normalizeGameConfig(config),
      gameState: null,
      chatMessages: [],
      isStarted: false
    };

    rooms.set(roomCode, room);
    playerRooms.set(socket.id, roomCode);
    socket.join(roomCode);
    socket.emit('roomCreated', { roomCode });
    io.to(roomCode).emit('room:updated', room);
  });


  socket.on('room:join', ({ roomCode, playerName, sessionId }: { roomCode: string; playerName: string; sessionId: string }) => {
    const room = rooms.get(roomCode);
    if (!room) {
      socket.emit('error', 'Room not found');
      return;
    }

    const existingPlayer = room.players.find((candidate) => !candidate.isAI && candidate.sessionId === sessionId);
    if (existingPlayer) {
      const previousId = existingPlayer.id;
      if (previousId !== socket.id) {
        playerRooms.delete(previousId);
      }

      existingPlayer.id = socket.id;
        existingPlayer.name = playerName || existingPlayer.name;
        existingPlayer.isConnected = true;
        existingPlayer.isAway = false;
        existingPlayer.awayReason = null;
        existingPlayer.awaySince = null;
        existingPlayer.disconnectedAt = null;
        setReturnWarningIfGameStarted(room, existingPlayer, 'disconnected');
        playerRooms.set(socket.id, roomCode);
        socket.join(roomCode);

      if (room.hostId === previousId) {
        room.hostId = socket.id;
      }
      if (room.gameState?.currentPlayerId === previousId) {
        room.gameState.currentPlayerId = socket.id;
      }
      if (room.gameState?.winner?.id === previousId) {
        room.gameState.winner = existingPlayer;
      }

      clearRoomCleanupTimer(roomCode);
      io.to(roomCode).emit('room:updated', room);
      return;
    }

    if (room.isStarted) {
      socket.emit('error', 'Game already started');
      return;
    }

    if (room.players.length >= 4) {
      socket.emit('error', 'Room is full');
      return;
    }

    const colors: Player['color'][] = ['red', 'blue', 'green', 'yellow'];
    const usedColors = room.players.map(p => p.color);
    const availableColor = colors.find(c => !usedColors.includes(c))!;

    const player: Player = {
      id: socket.id,
      sessionId,
      name: playerName,
      color: availableColor,
      isAI: false,
      isHost: false,
      isConnected: true,
      isAway: false,
      awayReason: null,
      awaySince: null,
      disconnectedAt: null,
      awayTurnsMissed: 0,
      disconnectedTurnsMissed: 0,
      returnWarningKind: null,
      returnWarningAt: null,
    };

    room.players.push(player);
    playerRooms.set(socket.id, roomCode);
    socket.join(roomCode);
    io.to(roomCode).emit('room:updated', room);
  });

  socket.on('room:reconnect', ({ roomCode, sessionId }: { roomCode: string; sessionId: string }) => {
    const room = rooms.get(roomCode);
    if (!room) {
      socket.emit('error', 'Room not found');
      return;
    }

    const player = room.players.find((candidate) => !candidate.isAI && candidate.sessionId === sessionId);
    if (!player) {
      socket.emit('error', 'Player session not found');
      return;
    }

    clearRoomCleanupTimer(roomCode);
    const previousId = player.id;
    if (previousId !== socket.id) {
      playerRooms.delete(previousId);
    }

    player.id = socket.id;
    player.isConnected = true;
    player.isAway = false;
    player.awayReason = null;
    player.awaySince = null;
    player.disconnectedAt = null;
    setReturnWarningIfGameStarted(room, player, 'disconnected');
    playerRooms.set(socket.id, roomCode);
    socket.join(roomCode);

    if (room.hostId === previousId) {
      room.hostId = socket.id;
    }
    if (room.gameState?.currentPlayerId === previousId) {
      room.gameState.currentPlayerId = socket.id;
    }
    if (room.gameState?.winner?.id === previousId) {
      room.gameState.winner = player;
    }

    socket.emit('room:reconnected', { roomCode, playerId: socket.id });
    io.to(roomCode).emit('room:updated', room);
  });

  socket.on('room:addAI', () => {
    const roomCode = playerRooms.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!roomCode || !room || room.hostId !== socket.id || room.players.length >= 4) return;

    const colors: Player['color'][] = ['red', 'blue', 'green', 'yellow'];
    const usedColors = room.players.map(p => p.color);
    const availableColor = colors.find(c => !usedColors.includes(c))!;

    const aiPlayer: Player = {
      id: `ai-${nanoid(6)}`,
      sessionId: `ai-${nanoid(6)}`,
      name: `AI ${availableColor}`,
      color: availableColor,
      isAI: true,
      isHost: false,
      isConnected: true,
      isAway: false,
      awayReason: null,
      awaySince: null,
      disconnectedAt: null,
      awayTurnsMissed: 0,
      disconnectedTurnsMissed: 0,
      returnWarningKind: null,
      returnWarningAt: null,
    };

    room.players.push(aiPlayer);
    io.to(roomCode).emit('room:updated', room);
  });

  socket.on('room:removePlayer', (targetPlayerId: string) => {
    const roomCode = playerRooms.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!roomCode || !room || room.hostId !== socket.id || room.isStarted) return;

    const targetPlayer = room.players.find((player) => player.id === targetPlayerId);
    if (!targetPlayer || targetPlayer.id === socket.id) return;

    if (!targetPlayer.isAI) {
      const targetSocket = io.sockets.sockets.get(targetPlayer.id);
      if (targetSocket) {
        targetSocket.emit('room:kicked', 'You were removed from the room');
        targetSocket.leave(roomCode);
      }
    }

    removePlayerFromRoom(roomCode, targetPlayer.sessionId);
  });

  socket.on('game:start', () => {
    const roomCode = playerRooms.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!roomCode || !room || room.hostId !== socket.id) return;

    room.isStarted = true;
    room.gameState = {
      currentPlayerId: room.players[0].id,
      diceValue: null,
      diceRolled: false,
      pieces: initializePieces(room.players),
      isMoveInProgress: false,
      winner: null,
      turnTimeLeft: null,
      consecutiveSixes: 0
    };

    io.to(roomCode).emit('room:updated', room);
    startTurnTimer(roomCode);

    if (room.players[0].isAI) {
      scheduleAITimer(roomCode, AI_ROLL_DELAY_MS, () => handleAITurn(roomCode));
    }
  });

  socket.on('game:rollDice', () => {
    const roomCode = playerRooms.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!roomCode || !room?.gameState || room.gameState.winner || room.gameState.currentPlayerId !== socket.id || room.gameState.diceRolled || room.gameState.isMoveInProgress) return;

    const currentPlayer = room.players.find(p => p.id === socket.id);
    if (!currentPlayer) return;
    const revived = reviveTimedOutPlayer(room, currentPlayer);
    if (revived) {
      io.to(roomCode).emit('room:updated', room);
    }

    const diceValue = Math.floor(Math.random() * 6) + 1;
    room.gameState.diceValue = diceValue;
    room.gameState.diceRolled = true;

    if (room.config.avoidTriple6 && diceValue === 6) {
      room.gameState.consecutiveSixes++;
      if (room.gameState.consecutiveSixes >= 3) {
        room.gameState.consecutiveSixes = 0;
        io.to(roomCode).emit('room:updated', room);
        setTimeout(() => nextTurn(roomCode), HUMAN_NEXT_TURN_DELAY_MS);
        return;
      }
    } else {
      room.gameState.consecutiveSixes = 0;
    }

    io.to(roomCode).emit('room:updated', room);

    if (currentPlayer && !hasValidMoves(currentPlayer.color, diceValue, room.gameState.pieces, room.config)) {
      setTimeout(() => nextTurn(roomCode), 1800);
      return;
    }

    if (room.config.autoMoveSingleOption && !currentPlayer.isAI) {
      const singleMovePieceId = getSingleValidMove(currentPlayer.color, diceValue, room.gameState.pieces, room.config);
      if (singleMovePieceId) {
        setTimeout(() => {
          const latestRoom = rooms.get(roomCode);
          if (!latestRoom?.gameState) return;
          if (latestRoom.gameState.currentPlayerId !== currentPlayer.id) return;
          if (!latestRoom.gameState.diceRolled || latestRoom.gameState.diceValue === null || latestRoom.gameState.isMoveInProgress) return;
          resolveMove(roomCode, currentPlayer, singleMovePieceId, latestRoom.gameState.diceValue);
        }, 700);
      }
    }
  });

  socket.on('game:movePiece', (pieceId: string) => {
    const roomCode = playerRooms.get(socket.id);
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!roomCode || !room?.gameState || room.gameState.winner || room.gameState.currentPlayerId !== socket.id || !room.gameState.diceRolled || room.gameState.isMoveInProgress) return;

    const currentPlayer = room.players.find(p => p.id === socket.id);
    if (!currentPlayer || room.gameState.diceValue === null) return;
    const revived = reviveTimedOutPlayer(room, currentPlayer);
    if (revived) {
      io.to(roomCode).emit('room:updated', room);
    }

    resolveMove(roomCode, currentPlayer, pieceId, room.gameState.diceValue);
  });

  socket.on('chat:send', (payload: string | { message: string; roomCode?: string; sessionId?: string }) => {
    const message = typeof payload === 'string' ? payload : payload?.message;
    const hintedRoomCode = typeof payload === 'string' ? undefined : payload?.roomCode;
    const sessionId = typeof payload === 'string' ? undefined : payload?.sessionId;
    if (!message?.trim()) return;

    const roomCode = playerRooms.get(socket.id) ?? hintedRoomCode;
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!roomCode || !room || room.config.disableChat) return;

    const player = getPlayerBySocketOrSession(room, socket.id, sessionId);
    if (player) {
      bindPlayerSocket(room, player, socket.id);
      playerRooms.set(socket.id, roomCode);
      player.isConnected = true;
      player.disconnectedAt = null;
      clearRoomCleanupTimer(roomCode);
    }

    if (player && reviveTimedOutPlayer(room, player)) {
      io.to(roomCode).emit('room:updated', room);
    }

    room.chatMessages.push({
      playerId: player?.id ?? socket.id,
      message: message.trim(),
      timestamp: Date.now()
    });

    io.to(roomCode).emit('room:updated', room);
  });

  socket.on('player:presence', ({ away, roomCode: hintedRoomCode, sessionId }: { away: boolean; roomCode?: string; sessionId?: string }) => {
    const roomCode = playerRooms.get(socket.id) ?? hintedRoomCode;
    if (!roomCode) return;
    const room = roomCode ? rooms.get(roomCode) : null;
    if (!room) return;

    const player = getPlayerBySocketOrSession(room, socket.id, sessionId);
    if (!player) return;

    bindPlayerSocket(room, player, socket.id);
    playerRooms.set(socket.id, roomCode);
    player.isConnected = true;
    player.disconnectedAt = null;
    clearRoomCleanupTimer(roomCode);

    if (player.isAway && player.awayReason === 'timeout') {
      return;
    }

    const nextAway = Boolean(away);
    if (player.isAway === nextAway && (nextAway ? player.awayReason === 'presence' : true)) return;

    if (nextAway) {
      setAwayState(player, 'presence');
    } else {
      clearAwayState(room, player, 'away');
    }
    io.to(roomCode).emit('room:updated', room);
  });

  socket.on('player:activity', ({ roomCode: hintedRoomCode, sessionId }: { roomCode?: string; sessionId?: string }) => {
    const roomCode = playerRooms.get(socket.id) ?? hintedRoomCode;
    if (!roomCode) return;
    const room = rooms.get(roomCode);
    if (!room) return;

    const player = getPlayerBySocketOrSession(room, socket.id, sessionId);
    if (!player) return;

    bindPlayerSocket(room, player, socket.id);
    playerRooms.set(socket.id, roomCode);
    player.isConnected = true;
    player.disconnectedAt = null;
    clearRoomCleanupTimer(roomCode);

    if (player.isAway) {
      clearAwayState(room, player, 'away');
      io.to(roomCode).emit('room:updated', room);
      return;
    }

    if (!reviveTimedOutPlayer(room, player)) return;
    io.to(roomCode).emit('room:updated', room);
  });

  socket.on('disconnect', () => {
    const roomCode = playerRooms.get(socket.id);
    if (!roomCode) return;

    const room = rooms.get(roomCode);
    if (!room) return;

    playerRooms.delete(socket.id);
    const player = room.players.find((candidate) => candidate.id === socket.id);
    if (!player) return;

      if (player.isAI) {
        removePlayerFromRoom(roomCode, player.sessionId);
        return;
      }

      player.isConnected = false;
      player.isAway = false;
      player.awayReason = null;
      player.awaySince = null;
      player.disconnectedAt = Date.now();
      player.disconnectedTurnsMissed = 0;

    scheduleRoomCleanupIfStale(roomCode);
    io.to(roomCode).emit('room:updated', room);
  });
});

const PORT = 3001;
httpServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
