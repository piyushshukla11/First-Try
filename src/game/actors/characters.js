// Character roster. Each character has a signature set of powers (ids from powers.js).
// Add a character here and it shows up in the game. Bots carry one weapon (ids from weapons.js).
export const PLAYER_CHARACTER = {
  id: 'operative', color: '#e5e5e5',
  name: 'You',
  accent: '#f5f5f5',
  powers: ['xray', 'phase', 'blink', 'cloak'],
};

export const BOT_CHARACTERS = [
  { id: 'wraith', color: '#2dd4bf', weapon: 'smg', name: 'Wraith', accent: '#a3a3a3', powers: ['cloak'] },
  { id: 'seer', color: '#f59e0b', weapon: 'sniper', name: 'Seer', accent: '#e5e5e5', powers: ['xray'] },
  { id: 'rook', color: '#ef4444', weapon: 'rifle', name: 'Rook', accent: '#737373', powers: ['xray', 'cloak'] },
  { id: 'vex', color: '#a855f7', weapon: 'shotgun', name: 'Vex', accent: '#d4d4d4', powers: ['cloak'] },
  { id: 'moth', color: '#a3e635', weapon: 'rifle', name: 'Moth', accent: '#bdbdbd', powers: ['xray'] },
  { id: 'pike', color: '#3b82f6', weapon: 'smg', name: 'Pike', accent: '#8f8f8f', powers: ['xray', 'cloak'] },
  { id: 'halo', color: '#f5f5f5', weapon: 'pistol', name: 'Halo', accent: '#f5f5f5', powers: ['cloak'] },
  { id: 'cinder', color: '#f97316', weapon: 'shotgun', name: 'Cinder', accent: '#9e9e9e', powers: ['xray'] },
];
