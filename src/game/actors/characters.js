// Character roster. Each character has a signature set of powers (ids from powers.js).
// Add a character here and it shows up in the game. Bots carry one weapon (ids from weapons.js).
export const PLAYER_CHARACTER = {
  id: 'operative',
  name: 'You',
  accent: '#f5f5f5',
  powers: ['xray', 'phase', 'blink', 'cloak'],
};

export const BOT_CHARACTERS = [
  { id: 'wraith', weapon: 'smg', name: 'Wraith', accent: '#a3a3a3', powers: ['cloak'] },
  { id: 'seer', weapon: 'sniper', name: 'Seer', accent: '#e5e5e5', powers: ['xray'] },
  { id: 'rook', weapon: 'rifle', name: 'Rook', accent: '#737373', powers: ['xray', 'cloak'] },
  { id: 'vex', weapon: 'shotgun', name: 'Vex', accent: '#d4d4d4', powers: ['cloak'] },
  { id: 'moth', weapon: 'rifle', name: 'Moth', accent: '#bdbdbd', powers: ['xray'] },
  { id: 'pike', weapon: 'smg', name: 'Pike', accent: '#8f8f8f', powers: ['xray', 'cloak'] },
  { id: 'halo', weapon: 'pistol', name: 'Halo', accent: '#f5f5f5', powers: ['cloak'] },
  { id: 'cinder', weapon: 'shotgun', name: 'Cinder', accent: '#9e9e9e', powers: ['xray'] },
];
