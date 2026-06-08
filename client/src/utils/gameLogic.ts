import { Piece, PlayerColor, GameConfig } from '../types/game';
import { STARTING_POSITIONS, SAFE_SQUARES, HOME_ENTRY, HOME_POSITIONS, FINAL_TRIANGLE_POSITIONS } from './constants';

const TRACK_END = 52;
const SHARED_SAFE_SQUARES = SAFE_SQUARES.filter(
  (square) => !Object.values(STARTING_POSITIONS).includes(square)
);

function isProtectedSquareForColor(color: PlayerColor, position: number, config: GameConfig): boolean {
  if (HOME_POSITIONS[color].includes(position)) {
    return true;
  }
  if (!config.safeSquares) {
    return false;
  }
  if (SHARED_SAFE_SQUARES.includes(position)) {
    return true;
  }
  return STARTING_POSITIONS[color] === position;
}

export function canMovePiece(
  piece: Piece,
  diceValue: number,
  allPieces: Piece[],
  config: GameConfig
): boolean {
  if (piece.isFinished) return false;

  const canExitHome = diceValue === 6 || (config.exitOn1 && diceValue === 1);
  if (piece.isHome && !canExitHome) return false;

  const newPosition = calculateNewPosition(piece, diceValue);
  if (newPosition === piece.position && !piece.isHome) return false;

  if (!config.allowStacking) {
    const occupied = allPieces.find(
      p => p.id !== piece.id && p.position === newPosition && !p.isHome && !p.isFinished
    );
    if (occupied) {
      if (occupied.color === piece.color) return false;
      if (isProtectedSquareForColor(occupied.color, newPosition, config)) return false;
    }
  }

  return true;
}

export function calculateNewPosition(piece: Piece, diceValue: number): number {
  if (piece.isHome) {
    return STARTING_POSITIONS[piece.color];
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
      return piece.position;
    }

    if (current >= 1 && current < TRACK_END) {
      current += 1;
      continue;
    }

    if (current === TRACK_END) {
      current = 1;
      continue;
    }

    return piece.position;
  }

  return current;
}

export function movePiece(
  piece: Piece,
  diceValue: number,
  allPieces: Piece[],
  config: GameConfig
): { piece: Piece; captured: Piece | null; extraTurn: boolean } {
  if (!canMovePiece(piece, diceValue, allPieces, config)) {
    return { piece, captured: null, extraTurn: false };
  }

  const newPosition = calculateNewPosition(piece, diceValue);
  let captured: Piece | null = null;
  let extraTurn = false;

  if (diceValue === 6 && config.extraTurnOn6) {
    extraTurn = true;
  }

  const updatedPiece: Piece = {
    ...piece,
    position: newPosition,
    isHome: false,
    isFinished: newPosition === FINAL_TRIANGLE_POSITIONS[piece.color]
  };

  if (newPosition > 0) {
    const capturedPiece = allPieces.find(
      p => p.position === newPosition &&
      p.color !== piece.color &&
      !p.isHome &&
      !p.isFinished &&
      !isProtectedSquareForColor(p.color, newPosition, config)
    );

    if (capturedPiece) {
      captured = { ...capturedPiece, isHome: true, position: 0 };
      if (config.extraTurnOnCapture) {
        extraTurn = true;
      }
    }
  }

  return { piece: updatedPiece, captured, extraTurn };
}

export function hasValidMoves(
  pieces: Piece[],
  diceValue: number,
  config: GameConfig
): boolean {
  return pieces.some(piece => canMovePiece(piece, diceValue, pieces, config));
}

export function checkWinner(pieces: Piece[], color: PlayerColor): boolean {
  const playerPieces = pieces.filter(p => p.color === color);
  return playerPieces.every(p => p.isFinished);
}

export function getAIMove(
  pieces: Piece[],
  diceValue: number,
  allPieces: Piece[],
  config: GameConfig
): Piece | null {
  const movablePieces = pieces.filter(p => canMovePiece(p, diceValue, allPieces, config));
  
  if (movablePieces.length === 0) return null;

  const pieceWithCapture = movablePieces.find(piece => {
    const newPos = calculateNewPosition(piece, diceValue);
    return allPieces.some(
      p => p.position === newPos && 
      p.color !== piece.color && 
      !p.isHome &&
      !p.isFinished &&
      !isProtectedSquareForColor(p.color, newPos, config)
    );
  });

  if (pieceWithCapture) return pieceWithCapture;

  const pieceToFinish = movablePieces.find(piece => {
    const newPos = calculateNewPosition(piece, diceValue);
    return newPos === FINAL_TRIANGLE_POSITIONS[piece.color];
  });

  if (pieceToFinish) return pieceToFinish;

  const pieceToExit = movablePieces.find(p => p.isHome);
  if (pieceToExit) return pieceToExit;

  const furthestPiece = movablePieces.reduce((prev, curr) => 
    curr.position > prev.position ? curr : prev
  );

  return furthestPiece;
}
