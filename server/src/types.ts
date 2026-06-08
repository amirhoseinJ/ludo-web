export type PlayerColor = 'red' | 'blue' | 'green' | 'yellow';

export interface Player {
  id: string;
  sessionId: string;
  name: string;
  color: PlayerColor;
  isAI: boolean;
  isHost: boolean;
  isConnected: boolean;
  isAway?: boolean;
  awayReason?: 'presence' | 'timeout' | null;
  awaySince?: number | null;
  disconnectedAt?: number | null;
  awayTurnsMissed?: number;
  disconnectedTurnsMissed?: number;
  returnWarningKind?: 'away' | 'disconnected' | null;
  returnWarningAt?: number | null;
}

export interface Piece {
  id: string;
  color: PlayerColor;
  position: number;
  isHome: boolean;
  isFinished: boolean;
}

export interface GameConfig {
  safeSquares: boolean;
  allowStacking: boolean;
  exitOn1: boolean;
  autoMoveSingleOption: boolean;
  extraTurnOn6: boolean;
  extraTurnOnCapture: boolean;
  reachingFinalSquareBonus: boolean;
  avoidTriple6: boolean;
  disableChat: boolean;
  simulationMode: boolean;
  turnTimeLimit: number;
}

export interface GameState {
  currentPlayerId: string;
  diceValue: number | null;
  diceRolled: boolean;
  isMoveInProgress: boolean;
  pieces: Piece[];
  winner: Player | null;
  turnTimeLeft: number | null;
  consecutiveSixes: number;
}

export interface ChatMessage {
  playerId: string;
  message: string;
  timestamp: number;
}

export interface Room {
  code: string;
  hostId: string;
  players: Player[];
  config: GameConfig;
  gameState: GameState | null;
  chatMessages: ChatMessage[];
  isStarted: boolean;
}
