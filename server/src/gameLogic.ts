import type { GameState, Piece, PlayerColor, GameConfig } from './types.js';

const SAFE_SQUARES = [1, 9, 14, 22, 27, 35, 40, 48];
const START_POSITIONS: Record<PlayerColor, number> = {
  red: 1,
  blue: 14,
  green: 27,
  yellow: 40,
};
const SHARED_SAFE_SQUARES = SAFE_SQUARES.filter(
  (square) => !Object.values(START_POSITIONS).includes(square)
);
const HOME_ENTRY: Record<PlayerColor, number> = {
  red: 51,
  blue: 12,
  green: 25,
  yellow: 38,
};
const HOME_POSITIONS: Record<PlayerColor, number[]> = {
  red: [53, 54, 55, 56, 57],
  blue: [59, 60, 61, 62, 63],
  green: [65, 66, 67, 68, 69],
  yellow: [71, 72, 73, 74, 75]
};
const FINAL_TRIANGLE_POSITIONS: Record<PlayerColor, number> = {
  red: 58,
  blue: 64,
  green: 70,
  yellow: 76,
};

export function isProtectedSquareForColor(
  color: PlayerColor,
  position: number,
  config: GameConfig
): boolean {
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

export function canMovePiece(piece: Piece, diceValue: number, pieces: Piece[], config: GameConfig): boolean {
  if (piece.isFinished) return false;

  const canExitHome = diceValue === 6 || (config.exitOn1 && diceValue === 1);
  if (piece.isHome && !canExitHome) return false;

  const newPos = calculateNewPosition(piece, diceValue);
  if (newPos === -1) return false;

  const homePositions = HOME_POSITIONS[piece.color];
  if (homePositions.includes(newPos)) {
    const occupiedHome = pieces.find(p => p.color === piece.color && p.position === newPos && !p.isFinished);
    if (occupiedHome && !config.allowStacking) {
      return false;
    }
  }

  if (!config.allowStacking) {
    const occupied = pieces.find(
      p => p.id !== piece.id && p.position === newPos && !p.isHome && !p.isFinished
    );
    if (occupied) {
      const isSafe = isProtectedSquareForColor(occupied.color, newPos, config);
      if (occupied.color === piece.color) return false;
      if (isSafe) return false;
    }
  }

  return true;
}

export function calculateNewPosition(piece: Piece, diceValue: number): number {
  if (piece.isHome) {
    return START_POSITIONS[piece.color];
  }

  const homePositions = HOME_POSITIONS[piece.color];
  const lastHomeSquare = homePositions[homePositions.length - 1];
  const finalTriangle = FINAL_TRIANGLE_POSITIONS[piece.color];
  let current = piece.position;

  for (let step = 0; step < diceValue; step++) {
    if (current === HOME_ENTRY[piece.color]) {
      current = homePositions[0];
      continue;
    }

    if (current >= homePositions[0] && current < lastHomeSquare) {
      current += 1;
      continue;
    }

    if (current === lastHomeSquare) {
      current = finalTriangle;
      continue;
    }

    if (current === finalTriangle) {
      return -1;
    }

    if (current >= 1 && current < 52) {
      current += 1;
      continue;
    }

    if (current === 52) {
      current = 1;
      continue;
    }

    return -1;
  }

  return current;
}

export function movePiece(pieceId: string, diceValue: number, gameState: GameState, config: GameConfig): GameState {
  const pieces = [...gameState.pieces];
  const piece = pieces.find(p => p.id === pieceId);
  if (!piece) return gameState;
  if (!canMovePiece(piece, diceValue, pieces, config)) return gameState;

  const newPos = calculateNewPosition(piece, diceValue);
  if (newPos === -1) return gameState;

  piece.position = newPos;
  piece.isHome = false;

  if (newPos === FINAL_TRIANGLE_POSITIONS[piece.color]) {
    piece.isFinished = true;
  }

  pieces.forEach(p => {
    if (p.id === pieceId || p.color === piece.color || p.position !== newPos || p.isHome || p.isFinished) return;
    if (isProtectedSquareForColor(p.color, newPos, config)) return;
    p.position = 0;
    p.isHome = true;
  });

  return { ...gameState, pieces };
}

export function hasValidMoves(color: PlayerColor, diceValue: number, pieces: Piece[], config: GameConfig): boolean {
  return pieces.filter(p => p.color === color).some(p => canMovePiece(p, diceValue, pieces, config));
}

export function checkWinner(pieces: Piece[], color: PlayerColor): boolean {
  return pieces.filter(p => p.color === color).every(p => p.isFinished);
}

export function getAIMove(color: PlayerColor, diceValue: number, pieces: Piece[], config: GameConfig): string | null {
  const aiPieces = pieces.filter(p => p.color === color && canMovePiece(p, diceValue, pieces, config));
  if (aiPieces.length === 0) return null;

  const notHome = aiPieces.filter(p => !p.isHome);
  if (notHome.length > 0) {
    const canFinish = notHome.find(p => {
      const newPos = calculateNewPosition(p, diceValue);
      return newPos === FINAL_TRIANGLE_POSITIONS[color];
    });
    if (canFinish) return canFinish.id;

    return notHome[Math.floor(Math.random() * notHome.length)].id;
  }

  return aiPieces[0].id;
}
