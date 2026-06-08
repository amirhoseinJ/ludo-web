// client/src/store/gameStore.ts
import { create } from 'zustand';
import { io, Socket } from 'socket.io-client';
import { nanoid } from 'nanoid';
import { Room, GameConfig } from '../types/game';
import { generatePlayerName, generateRoomCode } from '../utils/roomCode';

const SESSION_STORAGE_KEY = 'ludo-room-session';
let activePresenceSocket: Socket | null = null;
let presenceListenersAttached = false;
let presenceHeartbeatId: number | null = null;
let lastPresenceActivityAt = 0;

function resolveSocketUrl(): string | undefined {
  const configuredUrl = import.meta.env.VITE_SOCKET_URL?.trim();
  if (configuredUrl) return configuredUrl;

  if (typeof window === 'undefined') return undefined;

  const { protocol, hostname, port } = window.location;
  if (port === '5173') {
    return `${protocol}//${hostname}:3001`;
  }

  return undefined;
}

interface StoredSession {
  roomCode: string;
  playerName: string;
  sessionId: string;
}

function getRouteRoomCode(): string | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '');
  return path || null;
}

function shouldAutoReconnect(storedSession: StoredSession, activeRoomCode: string | null): boolean {
  const routeRoomCode = getRouteRoomCode();
  const normalizedStoredRoomCode = storedSession.roomCode.trim();
  const normalizedActiveRoomCode = activeRoomCode?.trim() ?? null;
  const normalizedRouteRoomCode = routeRoomCode?.trim() ?? null;
  return normalizedStoredRoomCode === normalizedActiveRoomCode || normalizedStoredRoomCode === normalizedRouteRoomCode;
}

function getPresenceAwayState(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  return document.visibilityState === 'hidden';
}

function emitPresenceUpdate() {
  if (!activePresenceSocket?.connected) return;
  const storedSession = readStoredSession();
  const routeRoomCode = getRouteRoomCode();
  const payload: { away: boolean; roomCode?: string; sessionId?: string } = {
    away: getPresenceAwayState(),
  };

  if (storedSession?.roomCode) payload.roomCode = storedSession.roomCode;
  else if (routeRoomCode) payload.roomCode = routeRoomCode;

  if (storedSession?.sessionId) payload.sessionId = storedSession.sessionId;

  activePresenceSocket.emit('player:presence', payload);
}

function emitPresenceActivity() {
  if (!activePresenceSocket?.connected) return;

  const now = Date.now();
  if (now - lastPresenceActivityAt < 800) return;
  lastPresenceActivityAt = now;

  const storedSession = readStoredSession();
  const routeRoomCode = getRouteRoomCode();
  const payload: { roomCode?: string; sessionId?: string } = {};

  if (storedSession?.roomCode) payload.roomCode = storedSession.roomCode;
  else if (routeRoomCode) payload.roomCode = routeRoomCode;

  if (storedSession?.sessionId) payload.sessionId = storedSession.sessionId;

  activePresenceSocket.emit('player:activity', payload);
}

function attachPresenceListeners() {
  if (presenceListenersAttached || typeof window === 'undefined' || typeof document === 'undefined') return;
  document.addEventListener('visibilitychange', emitPresenceUpdate);
  window.addEventListener('pointerdown', emitPresenceActivity, true);
  window.addEventListener('mousemove', emitPresenceActivity, { capture: true, passive: true });
  window.addEventListener('keydown', emitPresenceActivity, true);
  window.addEventListener('touchstart', emitPresenceActivity, true);
  presenceListenersAttached = true;
}

function ensurePresenceHeartbeat() {
  if (presenceHeartbeatId !== null || typeof window === 'undefined') return;
  presenceHeartbeatId = window.setInterval(() => {
    emitPresenceUpdate();
  }, 5000);
}

interface GameStore {
  socket: Socket | null;
  roomCode: string | null;
  room: Room | null;
  playerId: string | null;
  error: string | null;
  isConnected: boolean;
  
  initSocket: () => void;
  createRoom: (config: GameConfig, playerName: string) => void;
  joinRoom: (roomCode: string, playerName: string) => void;
  restoreSession: (roomCode: string) => boolean;
  startGame: () => void;
  addAI: () => void;
  removePlayer: (targetPlayerId: string) => void;
  rollDice: () => void;
  movePiece: (pieceId: string) => void;
  sendChatMessage: (message: string) => void;
  leaveRoom: (options?: { preserveSession?: boolean }) => void;
  disconnect: () => void;
  setError: (error: string | null) => void;
}

function readStoredSession(): StoredSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed.roomCode || !parsed.playerName || !parsed.sessionId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredSession) {
  window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

function clearStoredSession() {
  window.localStorage.removeItem(SESSION_STORAGE_KEY);
}

export const useGameStore = create<GameStore>((set, get) => ({
  socket: null,
  roomCode: null,
  room: null,
  playerId: null,
  error: null,
  isConnected: false,

  initSocket: () => {
    const existingSocket = get().socket;
    if (existingSocket) return;

    const socket = io(resolveSocketUrl(), {
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 2500,
      timeout: 10000,
    });
    
    socket.on('connect', () => {
      console.log('Socket connected');
      set({ isConnected: true, socket, playerId: socket.id, error: null });

      const storedSession = readStoredSession();
      const activeRoomCode = get().roomCode;
      if (storedSession && shouldAutoReconnect(storedSession, activeRoomCode)) {
        console.log('Attempting automatic room reconnection:', storedSession.roomCode);
        socket.emit('room:reconnect', {
          roomCode: storedSession.roomCode,
          sessionId: storedSession.sessionId,
        });
      }

      emitPresenceUpdate();
    });

    socket.on('disconnect', (reason) => {
      console.log('Socket disconnected:', reason);
      set({ isConnected: false });
    });

    socket.on('connect_error', (error) => {
      console.error('Socket connect_error:', error.message);
      set({ isConnected: false });
    });

    socket.on('roomCreated', ({ roomCode }: { roomCode: string }) => {
      console.log('Room created:', roomCode);
      set({ roomCode, error: null });
    });

    socket.on('room:updated', (room: Room) => {
      const storedSession = readStoredSession();
      const matchedPlayer = storedSession && storedSession.roomCode === room.code
        ? room.players.find((player) => !player.isAI && player.sessionId === storedSession.sessionId)
        : null;

      set((state) => ({
        room,
        roomCode: room.code,
        error: null,
        playerId: matchedPlayer?.id ?? state.playerId,
      }));
    });

    socket.on('error', (error: string) => {
      console.error('Socket error:', error);
      if (error === 'Room not found' || error === 'Player session not found' || error === 'Game already started') {
        const storedSession = readStoredSession();
        const activeRoomCode = get().roomCode;
        if (storedSession && (!activeRoomCode || storedSession.roomCode === activeRoomCode)) {
          clearStoredSession();
        }
      }
      set({ error });
    });

    socket.on('room:kicked', (message?: string) => {
      clearStoredSession();
      set({
        room: null,
        roomCode: null,
        error: message || 'You were removed from the room',
      });
      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        window.location.assign('/');
      }
    });

    activePresenceSocket = socket;
    attachPresenceListeners();
    ensurePresenceHeartbeat();
    set({ socket });
  },

  createRoom: (config: GameConfig, playerName: string) => {
    const { socket, isConnected } = get();
    
    if (!socket) {
      console.log('Socket not initialized, initializing now...');
      get().initSocket();
      setTimeout(() => {
        get().createRoom(config, playerName);
      }, 500);
      return;
    }

    if (!isConnected) {
      console.log('Socket not connected yet, waiting...');
      setTimeout(() => {
        get().createRoom(config, playerName);
      }, 500);
      return;
    }

    const roomCode = generateRoomCode().trim();
    const resolvedName = playerName.trim() || generatePlayerName();
    const sessionId = nanoid(12);
    writeStoredSession({ roomCode, playerName: resolvedName, sessionId });
    console.log('Emitting createRoom:', { roomCode, config, playerName: resolvedName, sessionId });
    socket.emit('createRoom', { roomCode, config, playerName: resolvedName, sessionId });
  },

  joinRoom: (roomCode: string, playerName: string) => {
    const { socket, isConnected } = get();
    if (!socket || !isConnected) {
      get().initSocket();
      setTimeout(() => {
        get().joinRoom(roomCode, playerName);
      }, 500);
      return;
    }
    const normalizedRoomCode = roomCode.trim();
    const storedSession = readStoredSession();
    const hasStoredSessionForRoom = Boolean(
      storedSession && storedSession.roomCode.trim() === normalizedRoomCode
    );
    const resolvedName = playerName.trim() || storedSession?.playerName?.trim() || generatePlayerName();
    const sessionId = hasStoredSessionForRoom ? storedSession!.sessionId : nanoid(12);
    writeStoredSession({ roomCode: normalizedRoomCode, playerName: resolvedName, sessionId });
    console.log('Emitting joinRoom:', { roomCode: normalizedRoomCode, playerName: resolvedName, sessionId });
    socket.emit('room:join', { roomCode: normalizedRoomCode, playerName: resolvedName, sessionId });
  },

  restoreSession: (roomCode: string) => {
    const { socket, isConnected } = get();
    const storedSession = readStoredSession();
    const normalizedRoomCode = roomCode.trim();
    if (!storedSession || storedSession.roomCode.trim() !== normalizedRoomCode) return false;

    if (!socket || !isConnected) {
      get().initSocket();
      return false;
    }

    set({ roomCode: normalizedRoomCode, error: null });
    console.log('Restoring room session:', normalizedRoomCode);
    socket.emit('room:reconnect', {
      roomCode: normalizedRoomCode,
      sessionId: storedSession.sessionId,
    });
    return true;
  },

  startGame: () => {
    const { socket, room, playerId } = get();
    if (socket && room && playerId === room.hostId) {
      socket.emit('game:start');
    }
  },

  addAI: () => {
    const { socket, room, playerId } = get();
    if (socket && room && playerId === room.hostId) {
      socket.emit('room:addAI');
    }
  },

  removePlayer: (targetPlayerId: string) => {
    const { socket, room, playerId } = get();
    if (socket && room && !room.isStarted && playerId === room.hostId) {
      socket.emit('room:removePlayer', targetPlayerId);
    }
  },

  rollDice: () => {
    const { socket, roomCode } = get();
    if (socket && roomCode) {
      console.log('Emitting rollDice');
      socket.emit('game:rollDice');
    }
  },

  movePiece: (pieceId: string) => {
    const { socket, roomCode } = get();
    if (socket && roomCode) {
      console.log('Emitting movePiece:', pieceId);
      socket.emit('game:movePiece', pieceId);
    }
  },

  sendChatMessage: (message: string) => {
    const { socket, roomCode } = get();
    if (socket && roomCode) {
      const storedSession = readStoredSession();
      const payload: { message: string; roomCode?: string; sessionId?: string } = { message };
      if (roomCode) payload.roomCode = roomCode;
      if (storedSession?.sessionId) payload.sessionId = storedSession.sessionId;
      console.log('Emitting chatMessage:', payload);
      socket.emit('chat:send', payload);
    }
  },

  leaveRoom: (options) => {
    const { socket } = get();
    if (!options?.preserveSession) {
      clearStoredSession();
    }
    if (socket) {
      socket.disconnect();
    }
    if (activePresenceSocket === socket) {
      activePresenceSocket = null;
    }
    set({
      socket: null,
      roomCode: null,
      room: null,
      playerId: null,
      error: null,
      isConnected: false,
    });
  },

  disconnect: () => {
    const { socket } = get();
    if (socket) {
      socket.disconnect();
    }
    if (activePresenceSocket === socket) {
      activePresenceSocket = null;
    }
    set({
      socket: null,
      roomCode: null,
      room: null,
      playerId: null,
      isConnected: false,
    });
  },

  setError: (error: string | null) => {
    set({ error });
  },
}));
