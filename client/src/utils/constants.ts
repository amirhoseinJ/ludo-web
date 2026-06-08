import { PlayerColor } from '../types/game';

export const BOARD_SIZE = 15;
export const CELL_SIZE = 40;

export const SAFE_SQUARES = [1, 9, 14, 22, 27, 35, 40, 48];

export const HOME_POSITIONS: Record<PlayerColor, number[]> = {
  red: [53, 54, 55, 56, 57],
  blue: [59, 60, 61, 62, 63],
  green: [65, 66, 67, 68, 69],
  yellow: [71, 72, 73, 74, 75]
};
export const FINAL_TRIANGLE_POSITIONS: Record<PlayerColor, number> = {
  red: 58,
  blue: 64,
  green: 70,
  yellow: 76,
};

export const HOME_COLUMNS: Record<PlayerColor, number[]> = {
  red: [53, 54, 55, 56, 57],
  blue: [59, 60, 61, 62, 63],
  green: [65, 66, 67, 68, 69],
  yellow: [71, 72, 73, 74, 75]
};

export const START_POSITIONS: Record<PlayerColor, number> = {
  red: 1,
  blue: 14,
  green: 27,
  yellow: 40
};

// Backward-compatible aliases used by utility modules.
export const STARTING_POSITIONS = START_POSITIONS;
export const FINAL_PATH_LENGTH = 6;

export const HOME_ENTRY: Record<PlayerColor, number> = {
  red: 51,
  blue: 12,
  green: 25,
  yellow: 38
};

export const COLOR_MAP: Record<PlayerColor, string> = {
  red: '#c65a56',
  blue: '#5b84c4',
  green: '#5f9a72',
  yellow: '#c4a24c'
};

export const COLOR_CLASSES: Record<PlayerColor, string> = {
  red: 'bg-[#c65a56]',
  blue: 'bg-[#5b84c4]',
  green: 'bg-[#5f9a72]',
  yellow: 'bg-[#c4a24c]'
};

export const COLOR_BORDERS: Record<PlayerColor, string> = {
  red: 'border-[#c65a56]',
  blue: 'border-[#5b84c4]',
  green: 'border-[#5f9a72]',
  yellow: 'border-[#c4a24c]'
};

export const COLOR_TEXT: Record<PlayerColor, string> = {
  red: 'text-[#b44d49]',
  blue: 'text-[#4a70ad]',
  green: 'text-[#4e8660]',
  yellow: 'text-[#9b7c2f]'
};

export const DEFAULT_CONFIG = {
  safeSquares: true,
  allowStacking: false,
  exitOn1: true,
  autoMoveSingleOption: true,
  extraTurnOn6: true,
  extraTurnOnCapture: true,
  reachingFinalSquareBonus: true,
  avoidTriple6: false,
  disableChat: false,
  simulationMode: false,
  turnTimeLimit: 15
};
