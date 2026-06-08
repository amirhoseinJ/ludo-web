const ADJECTIVES = [
  'happy', 'sunny', 'bright', 'swift', 'calm', 'bold', 'wise', 'kind',
  'brave', 'cool', 'warm', 'fresh', 'neat', 'quick', 'smart', 'nice'
];

const NOUNS = [
  'tiger', 'eagle', 'river', 'mountain', 'ocean', 'forest', 'star', 'moon',
  'cloud', 'wind', 'fire', 'stone', 'wave', 'thunder', 'light', 'shadow'
];

const COLORS = [
  'red', 'blue', 'green', 'gold', 'silver', 'purple', 'orange', 'pink',
  'amber', 'jade', 'ruby', 'pearl', 'coral', 'azure', 'violet', 'crimson'
];

export function generateRoomCode(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const color = COLORS[Math.floor(Math.random() * COLORS.length)];
  return `${adj}-${noun}-${color}`;
}

export function generatePlayerName(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  return `${adj.charAt(0).toUpperCase() + adj.slice(1)} ${noun.charAt(0).toUpperCase() + noun.slice(1)}`;
}
