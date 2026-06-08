import { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useGameStore } from '../store/gameStore';
import { SAFE_SQUARES } from '../utils/constants';
import { GameConfig, Piece, Player } from '../types/game';
import { gameAudioEngine } from '../audio/gameAudio';

const CELL_COUNT = 15;

type CellType =
  | 'empty'
  | 'path'
  | 'safe'
  | 'home-red'
  | 'home-blue'
  | 'home-green'
  | 'home-yellow'
  | 'center'
  | 'home-col-red'
  | 'home-col-blue'
  | 'home-col-green'
  | 'home-col-yellow'
  | 'start-red'
  | 'start-blue'
  | 'start-green'
  | 'start-yellow';

interface Cell {
  type: CellType;
}

interface CellPos {
  row: number;
  col: number;
}

interface CaptureFlight {
  id: string;
  pieceId: string;
  color: Player['color'];
  fromPosition: number;
  slotIndex: number;
}
interface HomeExitFlight {
  id: string;
  pieceId: string;
  color: Player['color'];
  slotIndex: number;
  toPosition: number;
}

const HOME_BASE_SLOTS: Record<Player['color'], [number, number][]> = {
  red: [[1, 1], [1, 3], [3, 1], [3, 3]],
  blue: [[1, 10], [1, 12], [3, 10], [3, 12]],
  green: [[10, 10], [10, 12], [12, 10], [12, 12]],
  yellow: [[10, 1], [10, 3], [12, 1], [12, 3]],
};

const HOME_COLORS: Record<Player['color'], string> = {
  red: 'var(--board-red-strong)',
  blue: 'var(--board-blue-strong)',
  green: 'var(--board-green-strong)',
  yellow: 'var(--board-yellow-strong)',
};

const HOME_ENTRY: Record<Player['color'], number> = {
  red: 51,
  blue: 12,
  green: 25,
  yellow: 38,
};
const HOME_LANE_START: Record<Player['color'], number> = {
  red: 53,
  blue: 59,
  green: 65,
  yellow: 71,
};
const START_POSITIONS: Record<Player['color'], number> = {
  red: 1,
  blue: 14,
  green: 27,
  yellow: 40,
};
const SHARED_SAFE_SQUARES = SAFE_SQUARES.filter(
  (square) => !Object.values(START_POSITIONS).includes(square)
);

const HOME_POSITIONS: Record<Player['color'], number[]> = {
  red: [53, 54, 55, 56, 57],
  blue: [59, 60, 61, 62, 63],
  green: [65, 66, 67, 68, 69],
  yellow: [71, 72, 73, 74, 75],
};
const FINAL_TRIANGLE_POSITIONS: Record<Player['color'], number> = {
  red: 58,
  blue: 64,
  green: 70,
  yellow: 76,
};

const HOME_AREA_ORIGINS: Record<Player['color'], [number, number]> = {
  red: [0, 0],
  blue: [0, 9],
  green: [9, 9],
  yellow: [9, 0],
};

const HOME_SLOT_OFFSETS: [number, number][] = [
  [0.28, 0.28],
  [0.72, 0.28],
  [0.28, 0.72],
  [0.72, 0.72],
];

const CELL_STACK_OFFSETS: [number, number][] = [
  [0.32, 0.32],
  [0.68, 0.32],
  [0.32, 0.68],
  [0.68, 0.68],
];

const FINISH_SLOT_OFFSETS: Record<Player['color'], [number, number][]> = {
  red: [
    [0.2, 0.5],
    [0.28, 0.38],
    [0.28, 0.62],
    [0.38, 0.5],
  ],
  blue: [
    [0.5, 0.2],
    [0.38, 0.28],
    [0.62, 0.28],
    [0.5, 0.38],
  ],
  green: [
    [0.8, 0.5],
    [0.72, 0.38],
    [0.72, 0.62],
    [0.62, 0.5],
  ],
  yellow: [
    [0.5, 0.8],
    [0.38, 0.72],
    [0.62, 0.72],
    [0.5, 0.62],
  ],
};

const DICE_ROLL_ANIMATION_MS = 650;
const PIECE_STEP_ANIMATION_MS = 220;
const FINISH_SETTLE_DELAY_MS = 140;

function getHomeSlotIndexForPieceId(pieceId: string): number {
  const slotCount = HOME_SLOT_OFFSETS.length;
  const match = pieceId.match(/-(\d+)$/);
  if (match) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isInteger(parsed) && parsed >= 0) {
      return parsed % slotCount;
    }
  }

  let hash = 0;
  for (let i = 0; i < pieceId.length; i += 1) {
    hash = (hash * 31 + pieceId.charCodeAt(i)) >>> 0;
  }
  return hash % slotCount;
}

function getViewportBounds() {
  if (typeof window === 'undefined') {
    return { width: 400, height: 720 };
  }

  const visualViewport = window.visualViewport;
  return {
    width: Math.floor(visualViewport?.width ?? window.innerWidth),
    height: Math.floor(visualViewport?.height ?? window.innerHeight),
  };
}

function buildBoardMap(): Cell[][] {
  const board: Cell[][] = Array(CELL_COUNT)
    .fill(null)
    .map(() => Array(CELL_COUNT).fill(null).map(() => ({ type: 'empty' as CellType })));

  for (let r = 0; r <= 5; r++) for (let c = 0; c <= 5; c++) board[r][c].type = 'home-red';
  for (let r = 0; r <= 5; r++) for (let c = 9; c <= 14; c++) board[r][c].type = 'home-blue';
  for (let r = 9; r <= 14; r++) for (let c = 9; c <= 14; c++) board[r][c].type = 'home-green';
  for (let r = 9; r <= 14; r++) for (let c = 0; c <= 5; c++) board[r][c].type = 'home-yellow';

  for (let r = 6; r <= 8; r++) for (let c = 6; c <= 8; c++) board[r][c].type = 'center';

  for (let c = 0; c <= 14; c++) {
    if (c < 6 || c > 8) {
      board[6][c].type = 'path';
      board[7][c].type = 'path';
      board[8][c].type = 'path';
    }
  }

  for (let r = 0; r <= 14; r++) {
    if (r < 6 || r > 8) {
      board[r][6].type = 'path';
      board[r][7].type = 'path';
      board[r][8].type = 'path';
    }
  }

  for (let c = 1; c <= 5; c++) board[7][c].type = 'home-col-red';
  for (let r = 1; r <= 5; r++) board[r][7].type = 'home-col-blue';
  for (let c = 9; c <= 13; c++) board[7][c].type = 'home-col-green';
  for (let r = 9; r <= 13; r++) board[r][7].type = 'home-col-yellow';

  SAFE_SQUARES.forEach((index) => {
    const pos = pathIndexToCell(index);
    if (pos) board[pos.row][pos.col].type = 'safe';
  });

  board[6][1].type = 'start-red';
  board[1][8].type = 'start-blue';
  board[8][13].type = 'start-green';
  board[13][6].type = 'start-yellow';

  return board;
}

function pathIndexToCell(index: number): CellPos | null {
  const path: [number, number][] = [
    [6, 1], [6, 2], [6, 3], [6, 4], [6, 5], [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6], [0, 7], [0, 8],
    [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14], [7, 14], [8, 14],
    [8, 13], [8, 12], [8, 11], [8, 10], [8, 9], [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8], [14, 7], [14, 6],
    [13, 6], [12, 6], [11, 6], [10, 6], [9, 6], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0], [7, 0], [6, 0]
  ];

  const normalized = index < 1 ? 1 : index > 52 ? 52 : index;
  const cell = path[normalized - 1];
  return cell ? { row: cell[0], col: cell[1] } : null;
}

function homePositionToCell(position: number, color: Player['color']): CellPos | null {
  if (color === 'red' && position >= 53 && position <= 57) return { row: 7, col: position - 52 };
  if (color === 'blue' && position >= 59 && position <= 63) return { row: position - 58, col: 7 };
  if (color === 'green' && position >= 65 && position <= 69) return { row: 7, col: 78 - position };
  if (color === 'yellow' && position >= 71 && position <= 75) return { row: 84 - position, col: 7 };
  return null;
}

function positionToCellByColor(position: number, color: Player['color']): CellPos | null {
  if (position === 0) return null;
  if (position === FINAL_TRIANGLE_POSITIONS[color]) {
    if (color === 'red') return { row: 7, col: 6 };
    if (color === 'blue') return { row: 6, col: 7 };
    if (color === 'green') return { row: 7, col: 8 };
    return { row: 8, col: 7 };
  }
  if (position >= 1 && position <= 52) return pathIndexToCell(position);
  return homePositionToCell(position, color);
}
function getNextStepPosition(position: number, color: Player['color']): number {
  const homeEnd = HOME_POSITIONS[color][HOME_POSITIONS[color].length - 1];
  if (position >= HOME_LANE_START[color] && position < homeEnd) {
    return position + 1;
  }
  if (position === homeEnd) {
    return FINAL_TRIANGLE_POSITIONS[color];
  }
  if (position === FINAL_TRIANGLE_POSITIONS[color]) {
    return position;
  }
  if (position === HOME_ENTRY[color]) {
    return HOME_LANE_START[color];
  }
  if (position >= 1 && position <= 51) {
    return position + 1;
  }
  if (position === 52) {
    return 1;
  }
  return position;
}
function buildStepPath(fromPosition: number, toPosition: number, color: Player['color']): number[] {
  if (fromPosition === toPosition) return [];
  if (fromPosition === 0 || toPosition === 0) return [toPosition];
  const steps: number[] = [];
  let current = fromPosition;
  for (let i = 0; i < 80; i++) {
    const nextPosition = getNextStepPosition(current, color);
    if (nextPosition === current) break;
    current = nextPosition;
    steps.push(current);
    if (current === toPosition) break;
  }
  return steps;
}

function calculateBoardTargetPosition(piece: Piece, diceValue: number): number {
  if (piece.isHome) {
    return START_POSITIONS[piece.color];
  }

  let current = piece.position;
  for (let step = 0; step < diceValue; step++) {
    const nextPosition = getNextStepPosition(current, piece.color);
    if (nextPosition === current) return -1;
    current = nextPosition;
  }

  return current;
}

function getRenderedPosition(piece: Piece, animatedPositions: Record<string, number>): number {
  const animatedPosition = animatedPositions[piece.id];
  if (animatedPosition === undefined) return piece.position;
  if (animatedPosition === 0) return 0;
  return positionToCellByColor(animatedPosition, piece.color) ? animatedPosition : piece.position;
}

function canMovePieceOnBoard(piece: Piece, diceValue: number, pieces: Piece[], config: GameConfig): boolean {
  if (piece.isFinished) return false;

  const canExitHome = diceValue === 6 || (config.exitOn1 && diceValue === 1);
  if (piece.isHome && !canExitHome) return false;

  const target = calculateBoardTargetPosition(piece, diceValue);
  if (target === -1) return false;
  const homePositions = HOME_POSITIONS[piece.color];

  if (homePositions.includes(target)) {
    const occupiedHome = pieces.find(
      (p) => p.id !== piece.id && p.color === piece.color && p.position === target && !p.isFinished
    );
    if (occupiedHome && !config.allowStacking) return false;
  }

  if (config.allowStacking) return true;

  const occupied = pieces.find(
    (p) => p.id !== piece.id && p.position === target && !p.isHome && !p.isFinished
  );
  if (!occupied) return true;
  if (occupied.color === piece.color) return false;
  if (isProtectedSquareForColor(occupied.color, target, config)) return false;

  return true;
}

function isProtectedSquareForColor(color: Player['color'], position: number, config: GameConfig): boolean {
  if (HOME_POSITIONS[color].includes(position)) {
    return true;
  }
  if (!config.safeSquares) {
    return false;
  }
  if (SHARED_SAFE_SQUARES.includes(position)) {
    return true;
  }
  return START_POSITIONS[color] === position;
}

function getCellBackground(type: CellType): string {
  switch (type) {
    case 'home-red': return 'var(--board-red-home)';
    case 'home-blue': return 'var(--board-blue-home)';
    case 'home-green': return 'var(--board-green-home)';
    case 'home-yellow': return 'var(--board-yellow-home)';
    case 'home-col-red': return 'var(--board-red-strong)';
    case 'home-col-blue': return 'var(--board-blue-strong)';
    case 'home-col-green': return 'var(--board-green-strong)';
    case 'home-col-yellow': return 'var(--board-yellow-strong)';
    case 'safe': return 'var(--board-safe)';
    case 'center': return 'transparent';
    case 'start-red': return 'var(--board-red-start)';
    case 'start-blue': return 'var(--board-blue-start)';
    case 'start-green': return 'var(--board-green-start)';
    case 'start-yellow': return 'var(--board-yellow-start)';
    case 'path': return 'var(--board-path)';
    default: return 'transparent';
  }
}

function isHomeCell(type: CellType): boolean {
  return type === 'home-red' || type === 'home-blue' || type === 'home-green' || type === 'home-yellow';
}

function isCenterCell(type: CellType): boolean {
  return type === 'center';
}

function getHomeAreaLayout(color: Player['color'], cellSize: number) {
  const [originRow, originCol] = HOME_AREA_ORIGINS[color];
  const areaSize = cellSize * 6;
  const circleSize = cellSize * 4.6;
  const left = originCol * cellSize + (areaSize - circleSize) / 2;
  const top = originRow * cellSize + (areaSize - circleSize) / 2;
  const slotSize = cellSize * 1.08;
  const tokenSize = slotSize * 0.74;
  return { left, top, circleSize, slotSize, tokenSize };
}

function PieceToken({
  player,
  isMovable,
  onClick,
}: {
  player: Player;
  isMovable: boolean;
  onClick: () => void;
}) {
  const colorClass = {
    red: 'from-[#da756f] to-[#b64f49] border-[#7f2f29]',
    blue: 'from-[#7aa1dc] to-[#4f76b6] border-[#30528b]',
    green: 'from-[#80b592] to-[#568f69] border-[#356448]',
    yellow: 'from-[#d7bc71] to-[#b18e3b] border-[#826724]',
  }[player.color];
  const glowColor = {
    red: 'rgba(218, 117, 111, 0.85)',
    blue: 'rgba(122, 161, 220, 0.85)',
    green: 'rgba(128, 181, 146, 0.85)',
    yellow: 'rgba(215, 188, 113, 0.85)',
  }[player.color];

  return (
    <motion.button
      initial={false}
      animate={
        isMovable
          ? {
              scale: [1, 1.08, 1],
              boxShadow: [
                `0 0 0 0 ${glowColor}, 0 10px 18px rgba(0, 0, 0, 0.18)`,
                `0 0 0 3px rgba(255, 255, 255, 0.28), 0 0 16px 4px ${glowColor}, 0 16px 28px rgba(0, 0, 0, 0.24)`,
                `0 0 0 0 ${glowColor}, 0 10px 18px rgba(0, 0, 0, 0.18)`,
              ],
            }
          : {
              scale: 1,
              boxShadow: '0 6px 12px rgba(0, 0, 0, 0.16)',
            }
      }
      transition={
        isMovable
          ? { duration: 1.05, repeat: Infinity, ease: 'easeInOut' }
          : { duration: 0.2 }
      }
      whileHover={isMovable ? { scale: 1.18, zIndex: 50 } : {}}
      whileTap={isMovable ? { scale: 0.9 } : {}}
      onClick={isMovable ? onClick : undefined}
      className={`
        relative w-full h-full rounded-full border-2
        flex items-center justify-center bg-gradient-to-b
        ${colorClass}
        ${isMovable ? 'cursor-pointer ring-4 ring-[color:var(--panel-strong)]' : 'cursor-default'}
      `}
    >
      <span className="absolute top-[10%] left-[18%] w-1/3 h-1/3 rounded-full bg-white/35 pointer-events-none" />
    </motion.button>
  );
}

export default function GameBoard({ horizontalLayout = false }: { horizontalLayout?: boolean }) {
  const { room, playerId, movePiece } = useGameStore();
  const board = useMemo(() => buildBoardMap(), []);
  const gameState = room?.gameState;
  const players = room?.players ?? [];
  const [viewportSize, setViewportSize] = useState(() => getViewportBounds());
  const [animatedPositions, setAnimatedPositions] = useState<Record<string, number>>({});
  const [captureFlights, setCaptureFlights] = useState<CaptureFlight[]>([]);
  const [homeExitFlights, setHomeExitFlights] = useState<HomeExitFlight[]>([]);
  const [isRollRevealComplete, setIsRollRevealComplete] = useState(true);
  const previousPiecesRef = useRef<Piece[] | null>(null);
  const animationTimersRef = useRef<Record<string, number>>({});
  const homeExitFlightTimersRef = useRef<Record<string, number>>({});
  const rollRevealTimeoutRef = useRef<number | null>(null);
  const rollRevealStartedAtRef = useRef<number | null>(null);

  const completeHomeExitFlight = useCallback((flightId: string, pieceId: string, toPosition: number) => {
    const timerId = homeExitFlightTimersRef.current[flightId];
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      delete homeExitFlightTimersRef.current[flightId];
    }
    setHomeExitFlights((current) => current.filter((entry) => entry.id !== flightId));
    setAnimatedPositions((current) => ({ ...current, [pieceId]: toPosition }));
  }, []);

  const playerByColor = useMemo(() => {
    const map = new Map<Player['color'], Player>();
    players.forEach((p) => map.set(p.color, p));
    return map;
  }, [players]);

  const movablePieceIds = useMemo(() => {
    if (
      !gameState ||
      !room ||
      Boolean(gameState.winner) ||
      gameState.currentPlayerId !== playerId ||
      !gameState.diceRolled ||
      gameState.diceValue === null ||
      gameState.isMoveInProgress ||
      !isRollRevealComplete
    ) {
      return new Set<string>();
    }
    const currentPlayer = players.find((p) => p.id === playerId);
    if (!currentPlayer) return new Set<string>();
    const validIds = gameState.pieces
      .filter((p) => p.color === currentPlayer.color)
      .filter((p) => canMovePieceOnBoard(p, gameState.diceValue!, gameState.pieces, room.config))
      .map((p) => p.id);
    return new Set(validIds);
  }, [gameState, isRollRevealComplete, playerId, players, room]);

  useEffect(() => {
    return () => {
      Object.values(animationTimersRef.current).forEach((timerId) => window.clearTimeout(timerId));
      animationTimersRef.current = {};
      Object.values(homeExitFlightTimersRef.current).forEach((timerId) => window.clearTimeout(timerId));
      homeExitFlightTimersRef.current = {};
      if (rollRevealTimeoutRef.current !== null) {
        window.clearTimeout(rollRevealTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateViewportSize = () => {
      setViewportSize(getViewportBounds());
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
    if (!gameState?.diceRolled || gameState.diceValue === null) {
      setIsRollRevealComplete(true);
      rollRevealStartedAtRef.current = null;
      if (rollRevealTimeoutRef.current !== null) {
        window.clearTimeout(rollRevealTimeoutRef.current);
        rollRevealTimeoutRef.current = null;
      }
      return;
    }

    setIsRollRevealComplete(false);
    rollRevealStartedAtRef.current = Date.now();
    if (rollRevealTimeoutRef.current !== null) {
      window.clearTimeout(rollRevealTimeoutRef.current);
    }
    rollRevealTimeoutRef.current = window.setTimeout(() => {
      setIsRollRevealComplete(true);
      rollRevealStartedAtRef.current = null;
      rollRevealTimeoutRef.current = null;
    }, DICE_ROLL_ANIMATION_MS);
  }, [gameState?.currentPlayerId, gameState?.diceRolled, gameState?.diceValue]);

  useEffect(() => {
    const syncRollReveal = () => {
      const startedAt = rollRevealStartedAtRef.current;
      if (isRollRevealComplete || startedAt === null) return;
      if (Date.now() - startedAt >= DICE_ROLL_ANIMATION_MS) {
        if (rollRevealTimeoutRef.current !== null) {
          window.clearTimeout(rollRevealTimeoutRef.current);
          rollRevealTimeoutRef.current = null;
        }
        rollRevealStartedAtRef.current = null;
        setIsRollRevealComplete(true);
      }
    };

    document.addEventListener('visibilitychange', syncRollReveal);
    window.addEventListener('focus', syncRollReveal);
    return () => {
      document.removeEventListener('visibilitychange', syncRollReveal);
      window.removeEventListener('focus', syncRollReveal);
    };
  }, [isRollRevealComplete]);

  useEffect(() => {
    const nextPieces = gameState?.pieces ?? null;
    const previousPieces = previousPiecesRef.current;
    if (!nextPieces) {
      previousPiecesRef.current = null;
      setAnimatedPositions({});
      setCaptureFlights([]);
      setHomeExitFlights([]);
      Object.values(homeExitFlightTimersRef.current).forEach((timerId) => window.clearTimeout(timerId));
      homeExitFlightTimersRef.current = {};
      return;
    }
    if (!previousPieces) {
      previousPiecesRef.current = nextPieces.map((piece) => ({ ...piece }));
      return;
    }
    const previousById = new Map(previousPieces.map((piece) => [piece.id, piece]));
    nextPieces.forEach((nextPiece) => {
      const previousPiece = previousById.get(nextPiece.id);
      if (!previousPiece) return;
      if (previousPiece.position === nextPiece.position) return;
      const wasCaptured = previousPiece.position !== 0 && nextPiece.position === 0 && nextPiece.isHome;
      const reachedFinal = !previousPiece.isFinished && nextPiece.isFinished;
      const enteredBoard = previousPiece.isHome && !nextPiece.isHome && nextPiece.position !== 0;
      const landedOnHomeLaneSquare = HOME_POSITIONS[nextPiece.color].includes(nextPiece.position);
      const landedOnSafeSquare =
        !wasCaptured &&
        !reachedFinal &&
        !landedOnHomeLaneSquare &&
        nextPiece.position > 0 &&
        Boolean(room?.config && isProtectedSquareForColor(nextPiece.color, nextPiece.position, room.config));
      const existingTimer = animationTimersRef.current[nextPiece.id];
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        delete animationTimersRef.current[nextPiece.id];
      }

      if (wasCaptured) {
        const captureSquare = previousPiece.position;
        const attacker = nextPieces.find((candidate) => {
          if (candidate.id === nextPiece.id || candidate.color === nextPiece.color) return false;
          if (candidate.position !== captureSquare || candidate.isHome || candidate.isFinished) return false;
          const previousCandidate = previousById.get(candidate.id);
          return Boolean(previousCandidate && previousCandidate.position !== candidate.position);
        });

        let captureDelay = 80;
        if (attacker) {
          const previousAttacker = previousById.get(attacker.id);
          if (previousAttacker) {
            const attackerPath = buildStepPath(previousAttacker.position, attacker.position, attacker.color);
            captureDelay = attackerPath.length <= 1 ? 80 : (attackerPath.length - 1) * 220 + 20;
          }
        }

        setAnimatedPositions((current) => ({ ...current, [nextPiece.id]: captureSquare }));
        animationTimersRef.current[nextPiece.id] = window.setTimeout(() => {
          delete animationTimersRef.current[nextPiece.id];
          setAnimatedPositions((current) => ({ ...current, [nextPiece.id]: 0 }));
          setCaptureFlights((currentFlights) => {
            const slotIndex = getHomeSlotIndexForPieceId(nextPiece.id);
            const flightId = `${nextPiece.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            return [
              ...currentFlights.filter((flight) => flight.pieceId !== nextPiece.id),
              {
                id: flightId,
                pieceId: nextPiece.id,
                color: nextPiece.color,
                fromPosition: captureSquare,
                slotIndex,
              },
            ];
          });
          gameAudioEngine.playEffect('capture');
        }, captureDelay);
        return;
      }

      if (enteredBoard) {
        const slotIndex = getHomeSlotIndexForPieceId(nextPiece.id);
        const flightId = `${nextPiece.id}-exit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const existingHomeExitTimer = homeExitFlightTimersRef.current[flightId];
        if (existingHomeExitTimer !== undefined) {
          window.clearTimeout(existingHomeExitTimer);
          delete homeExitFlightTimersRef.current[flightId];
        }
        setHomeExitFlights((currentFlights) => [
          ...currentFlights.filter((flight) => flight.pieceId !== nextPiece.id),
          {
            id: flightId,
            pieceId: nextPiece.id,
            color: nextPiece.color,
            slotIndex,
            toPosition: nextPiece.position,
          },
        ]);
        homeExitFlightTimersRef.current[flightId] = window.setTimeout(() => {
          completeHomeExitFlight(flightId, nextPiece.id, nextPiece.position);
        }, PIECE_STEP_ANIMATION_MS + 60);
        gameAudioEngine.playEffect('enterBoard');
        return;
      }

      const path = buildStepPath(previousPiece.position, nextPiece.position, nextPiece.color);
      if (path.length <= 1) {
        setAnimatedPositions((current) => ({ ...current, [nextPiece.id]: nextPiece.position }));
        gameAudioEngine.playEffect('step');
        if (landedOnSafeSquare) {
          window.setTimeout(() => {
            gameAudioEngine.playEffect('safe');
          }, 70);
        }
        if (reachedFinal) {
          animationTimersRef.current[nextPiece.id] = window.setTimeout(() => {
            delete animationTimersRef.current[nextPiece.id];
            setAnimatedPositions((current) => {
              const updated = { ...current };
              delete updated[nextPiece.id];
              return updated;
            });
            gameAudioEngine.playEffect('finish');
          }, FINISH_SETTLE_DELAY_MS);
        }
        return;
      }
      const runStep = (index: number) => {
        if (index >= path.length) {
          setAnimatedPositions((current) => ({ ...current, [nextPiece.id]: nextPiece.position }));
          if (reachedFinal) {
            animationTimersRef.current[nextPiece.id] = window.setTimeout(() => {
              delete animationTimersRef.current[nextPiece.id];
              setAnimatedPositions((current) => {
                const updated = { ...current };
                delete updated[nextPiece.id];
                return updated;
              });
              gameAudioEngine.playEffect('finish');
            }, FINISH_SETTLE_DELAY_MS);
          } else {
            delete animationTimersRef.current[nextPiece.id];
          }
          return;
        }

        setAnimatedPositions((current) => ({ ...current, [nextPiece.id]: path[index] }));
        gameAudioEngine.playEffect(index === 0 && enteredBoard ? 'enterBoard' : 'step');
        if (index === path.length - 1 && landedOnSafeSquare) {
          window.setTimeout(() => {
            gameAudioEngine.playEffect('safe');
          }, 70);
        }
        animationTimersRef.current[nextPiece.id] = window.setTimeout(() => runStep(index + 1), PIECE_STEP_ANIMATION_MS);
      };

      runStep(0);
    });
    previousPiecesRef.current = nextPieces.map((piece) => ({ ...piece }));
  }, [completeHomeExitFlight, gameState?.pieces, room?.config]);

  const captureFlightPieceIds = useMemo(() => {
    return new Set(captureFlights.map((flight) => flight.pieceId));
  }, [captureFlights]);
  const homeExitFlightPieceIds = useMemo(() => {
    return new Set(homeExitFlights.map((flight) => flight.pieceId));
  }, [homeExitFlights]);

  const pieceCellMap = useMemo(() => {
    const map = new Map<string, Piece[]>();
    if (!gameState) return map;

    gameState.pieces.forEach((piece) => {
      if (homeExitFlightPieceIds.has(piece.id)) return;
      const displayPosition = getRenderedPosition(piece, animatedPositions);
      if (piece.isFinished && animatedPositions[piece.id] === undefined) return;
      const cell = positionToCellByColor(displayPosition, piece.color);
      if (!cell) return;
      const key = `${cell.row}-${cell.col}`;
      const existing = map.get(key) ?? [];
      existing.push(piece);
      map.set(key, existing);
    });

    return map;
  }, [animatedPositions, gameState, homeExitFlightPieceIds]);

  const homeBasePieces = useMemo(() => {
    if (!gameState) return new Map<Player['color'], Piece[]>();
    const map = new Map<Player['color'], Piece[]>();
    (['red', 'blue', 'green', 'yellow'] as Player['color'][]).forEach((color) => map.set(color, []));
    gameState.pieces.forEach((piece) => {
      if (homeExitFlightPieceIds.has(piece.id)) return;
      if (captureFlightPieceIds.has(piece.id)) return;
      const displayPosition = getRenderedPosition(piece, animatedPositions);
      if (displayPosition === 0) {
        map.get(piece.color)?.push(piece);
      }
    });
    return map;
  }, [animatedPositions, captureFlightPieceIds, gameState, homeExitFlightPieceIds]);

  const finishedPiecesByColor = useMemo(() => {
    const map = new Map<Player['color'], Piece[]>();
    (['red', 'blue', 'green', 'yellow'] as Player['color'][]).forEach((color) => map.set(color, []));

    if (!gameState) return map;

    gameState.pieces.forEach((piece) => {
      if (piece.isFinished && animatedPositions[piece.id] === undefined) {
        map.get(piece.color)?.push(piece);
      }
    });

    return map;
  }, [animatedPositions, gameState]);

  const handlePieceClick = useCallback((pieceId: string) => {
    if (movablePieceIds.has(pieceId)) {
      gameAudioEngine.playEffect('select');
      movePiece(pieceId);
    }
  }, [movablePieceIds, movePiece]);

  const isMobileLayout = viewportSize.width < 768;
  const isHorizontalLayout = horizontalLayout;
  const stackedLayoutReserve = !isHorizontalLayout
    ? (viewportSize.height < 760 ? 36 : viewportSize.height < 860 ? 24 : 12)
    : 0;
  const reservedHeight = isHorizontalLayout
    ? 150
    : (isMobileLayout ? 320 : 330) + stackedLayoutReserve;
  const horizontalPadding = isHorizontalLayout ? 420 : 32;
  const maxBoardSize = isHorizontalLayout ? 700 : (isMobileLayout ? 520 : 580);
  const minBoardSize = isMobileLayout ? 210 : 240;
  const containerSize = Math.max(
    minBoardSize,
    Math.min(
      viewportSize.width - horizontalPadding,
      viewportSize.height - reservedHeight,
      maxBoardSize
    )
  );
  const cellSize = Math.floor(containerSize / CELL_COUNT);
  const boardSize = cellSize * CELL_COUNT;

  return (
    <div
      className="relative overflow-hidden rounded-2xl shadow-2xl"
      style={{ width: boardSize, height: boardSize }}
    >
      <div
        className="absolute inset-0 rounded-2xl border-[6px]"
        style={{
          borderColor: 'var(--board-frame)',
          background: 'linear-gradient(140deg, var(--board-surface-a) 0%, #f7f3ea 48%, var(--board-surface-b) 100%)',
        }}
      />
      {board.map((row, rIdx) =>
        row.map((cell, cIdx) => {
          if (cell.type === 'empty' || cell.type === 'center') return null;

          return (
            <div
              key={`cell-underlay-${rIdx}-${cIdx}`}
              className="absolute pointer-events-none"
              style={{
                left: cIdx * cellSize - 0.5,
                top: rIdx * cellSize - 0.5,
                width: cellSize + 1,
                height: cellSize + 1,
                backgroundColor: getCellBackground(cell.type),
              }}
            />
          );
        })
      )}
      {board.map((row, rIdx) =>
        row.map((cell, cIdx) => {
          if (cell.type === 'empty') return null;
          const key = `${rIdx}-${cIdx}`;
          const borderClass =
            isHomeCell(cell.type) || isCenterCell(cell.type)
              ? 'border-transparent'
              : 'border';

          return (
            <div
              key={key}
              className={`absolute ${borderClass}`}
              style={{
                left: cIdx * cellSize,
                top: rIdx * cellSize,
                width: cellSize,
                height: cellSize,
                backgroundColor: getCellBackground(cell.type),
                borderColor: isHomeCell(cell.type) || isCenterCell(cell.type) ? 'transparent' : 'var(--board-grid)',
                transform: 'translateZ(0)',
              }}
            >
              {cell.type === 'safe' && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <span
                    className="font-black drop-shadow-sm select-none"
                    draggable={false}
                    style={{
                      fontSize: Math.max(12, Math.floor(cellSize * 0.6)),
                      color: 'var(--board-safe-icon)',
                    }}
                  >
                    ★
                  </span>
                </div>
              )}

            </div>
          );
        })
      )}

      {Array.from(pieceCellMap.entries()).flatMap(([key, piecesHere]) => {
        const [row, col] = key.split('-').map(Number);
        const pieceCount = piecesHere.length;

        return piecesHere.map((piece, index) => {
          const player = playerByColor.get(piece.color);
          if (!player) return null;

          const movable = movablePieceIds.has(piece.id);
          const tokenSize = pieceCount > 1 ? cellSize * 0.45 : cellSize * 0.7;
          const offset = CELL_STACK_OFFSETS[index] ?? [0.5, 0.5];
          const left = pieceCount > 1
            ? col * cellSize + offset[0] * cellSize - tokenSize / 2
            : col * cellSize + (cellSize - tokenSize) / 2;
          const top = pieceCount > 1
            ? row * cellSize + offset[1] * cellSize - tokenSize / 2
            : row * cellSize + (cellSize - tokenSize) / 2;

          return (
            <motion.div
              key={piece.id}
              initial={false}
              animate={{ left, top, width: tokenSize, height: tokenSize }}
              transition={{
                duration: PIECE_STEP_ANIMATION_MS / 1000,
                ease: 'linear',
              }}
              className="absolute flex items-center justify-center"
              style={{ left, top, width: tokenSize, height: tokenSize }}
            >
              <PieceToken
                player={player}
                isMovable={movable}
                onClick={() => handlePieceClick(piece.id)}
              />
            </motion.div>
          );
        });
      })}

      {captureFlights.map((flight) => {
        const player = playerByColor.get(flight.color);
        const fromCell = positionToCellByColor(flight.fromPosition, flight.color);
        if (!player || !fromCell) return null;

        const { left: homeLeft, top: homeTop, circleSize, tokenSize } = getHomeAreaLayout(flight.color, cellSize);
        const slot = HOME_SLOT_OFFSETS[flight.slotIndex] ?? HOME_SLOT_OFFSETS[HOME_SLOT_OFFSETS.length - 1];
        const fromSize = cellSize * 0.7;
        const fromLeft = fromCell.col * cellSize + (cellSize - fromSize) / 2;
        const fromTop = fromCell.row * cellSize + (cellSize - fromSize) / 2;
        const toLeft = homeLeft + slot[0] * circleSize - tokenSize / 2;
        const toTop = homeTop + slot[1] * circleSize - tokenSize / 2;

        return (
          <motion.div
            key={flight.id}
            initial={{ left: fromLeft, top: fromTop, width: fromSize, height: fromSize, opacity: 1 }}
            animate={{ left: toLeft, top: toTop, width: tokenSize, height: tokenSize, opacity: 1 }}
            transition={{ duration: 0.56, ease: 'easeInOut' }}
            onAnimationComplete={() => {
              setCaptureFlights((current) => current.filter((entry) => entry.id !== flight.id));
            }}
            className="absolute flex items-center justify-center pointer-events-none z-20"
          >
            <PieceToken
              player={player}
              isMovable={false}
              onClick={() => undefined}
            />
          </motion.div>
        );
      })}

      {homeExitFlights.map((flight) => {
        const player = playerByColor.get(flight.color);
        const toCell = positionToCellByColor(flight.toPosition, flight.color);
        if (!player || !toCell) return null;

        const { left: homeLeft, top: homeTop, circleSize, tokenSize } = getHomeAreaLayout(flight.color, cellSize);
        const slot = HOME_SLOT_OFFSETS[flight.slotIndex] ?? HOME_SLOT_OFFSETS[HOME_SLOT_OFFSETS.length - 1];
        const fromLeft = homeLeft + slot[0] * circleSize - tokenSize / 2;
        const fromTop = homeTop + slot[1] * circleSize - tokenSize / 2;
        const toSize = cellSize * 0.7;
        const toLeft = toCell.col * cellSize + (cellSize - toSize) / 2;
        const toTop = toCell.row * cellSize + (cellSize - toSize) / 2;

        return (
          <motion.div
            key={flight.id}
            initial={{ left: fromLeft, top: fromTop, width: tokenSize, height: tokenSize, opacity: 1 }}
            animate={{ left: toLeft, top: toTop, width: toSize, height: toSize, opacity: 1 }}
            transition={{ duration: PIECE_STEP_ANIMATION_MS / 1000, ease: 'linear' }}
            onAnimationComplete={() => {
              completeHomeExitFlight(flight.id, flight.pieceId, flight.toPosition);
            }}
            className="absolute flex items-center justify-center pointer-events-none z-20"
          >
            <PieceToken
              player={player}
              isMovable={false}
              onClick={() => undefined}
            />
          </motion.div>
        );
      })}

      {(Object.keys(HOME_BASE_SLOTS) as Player['color'][]).map((color) => {
        const { left, top, circleSize, slotSize } = getHomeAreaLayout(color, cellSize);

        return (
          <div
            key={`home-area-${color}`}
            className="absolute pointer-events-none rounded-full"
            style={{
              left,
              top,
              width: circleSize,
              height: circleSize,
              backgroundColor: `${HOME_COLORS[color]}36`,
            }}
          >
            <div
              className="absolute inset-0 rounded-full border-4 shadow-inner"
              style={{ borderColor: `${HOME_COLORS[color]}bb` }}
            />
            {HOME_SLOT_OFFSETS.map(([x, y], index) => (
              <div
                key={`home-area-slot-${color}-${index}`}
                className="absolute rounded-full border-2 bg-white/70"
                style={{
                  left: x * circleSize - slotSize / 2,
                  top: y * circleSize - slotSize / 2,
                  width: slotSize,
                  height: slotSize,
                  borderColor: `${HOME_COLORS[color]}99`,
                }}
              />
            ))}
          </div>
        );
      })}

      <div
        className="absolute pointer-events-none"
        style={{
          left: 6 * cellSize,
          top: 6 * cellSize,
          width: 3 * cellSize,
          height: 3 * cellSize,
        }}
      >
        <div
          className="absolute inset-0"
          style={{
            clipPath: 'polygon(50% 50%, 0% 0%, 100% 0%)',
            backgroundColor: HOME_COLORS.blue,
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            clipPath: 'polygon(50% 50%, 100% 0%, 100% 100%)',
            backgroundColor: HOME_COLORS.green,
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            clipPath: 'polygon(50% 50%, 100% 100%, 0% 100%)',
            backgroundColor: HOME_COLORS.yellow,
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            clipPath: 'polygon(50% 50%, 0% 100%, 0% 0%)',
            backgroundColor: HOME_COLORS.red,
          }}
        />
        <div className="absolute inset-0 border-2 border-[#6d6457]/50" />
      </div>

      {(Object.keys(HOME_BASE_SLOTS) as Player['color'][]).map((color) => {
        const player = playerByColor.get(color);
        if (!player) return null;

        const pieces = finishedPiecesByColor.get(color) ?? [];
        const slotOffsets = FINISH_SLOT_OFFSETS[color];
        const centerAreaLeft = 6 * cellSize;
        const centerAreaTop = 6 * cellSize;
        const centerAreaSize = 3 * cellSize;
        const tokenSize = cellSize * 0.42;

        return pieces.map((piece, index) => {
          const slot = slotOffsets[index] ?? slotOffsets[slotOffsets.length - 1];
          const centerX = slot[0] * centerAreaSize;
          const centerY = slot[1] * centerAreaSize;

          return (
            <div
              key={`finished-${piece.id}`}
              className="absolute flex items-center justify-center"
              style={{
                left: centerAreaLeft + centerX - tokenSize / 2,
                top: centerAreaTop + centerY - tokenSize / 2,
                width: tokenSize,
                height: tokenSize,
              }}
            >
              <PieceToken
                player={player}
                isMovable={false}
                onClick={() => undefined}
              />
            </div>
          );
        });
      })}

      {(Object.keys(HOME_BASE_SLOTS) as Player['color'][]).map((color) => {
        const player = playerByColor.get(color);
        if (!player) return null;
        const pieces = homeBasePieces.get(color) ?? [];
        const { left, top, circleSize, tokenSize } = getHomeAreaLayout(color, cellSize);

        return pieces.map((piece) => {
          const slot = HOME_SLOT_OFFSETS[getHomeSlotIndexForPieceId(piece.id)];
          if (!slot) return null;
          const movable = movablePieceIds.has(piece.id);
          const centerX = slot[0] * circleSize;
          const centerY = slot[1] * circleSize;

          return (
            <div
              key={piece.id}
              className="absolute flex items-center justify-center"
              style={{
                left: left + centerX - tokenSize / 2,
                top: top + centerY - tokenSize / 2,
                width: tokenSize,
                height: tokenSize,
              }}
            >
              <PieceToken
                player={player}
                isMovable={movable}
                onClick={() => handlePieceClick(piece.id)}
              />
            </div>
          );
        });
      })}
    </div>
  );
}




