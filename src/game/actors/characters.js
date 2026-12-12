// Character roster: original characters, each with two abilities and an ultimate (ids from powers.js).
// Add a character here and it shows up in the character select and among the bots.
// `weapon` is what a bot playing this character carries (players carry the full arsenal).
export const HEROES = [
  { id: 'lumen', name: 'Lumen', role: 'Recon', color: '#f5c542', weapon: 'sniper', abilities: ['xray', 'pulse'], ult: 'overwatch', blurb: 'Finds enemies through walls and shows them to the team.' },
  { id: 'shade', name: 'Shade', role: 'Infiltrator', color: '#8b5cf6', weapon: 'smg', abilities: ['phase', 'blink'], ult: 'veil', blurb: 'Walks through walls and skips past barriers.' },
  { id: 'magpie', name: 'Magpie', role: 'Trickster', color: '#14b8a6', weapon: 'smg', abilities: ['cloak', 'decoy'], ult: 'vanish', blurb: 'Disappears and leaves a copy to take the bullets.' },
  { id: 'bulwark', name: 'Bulwark', role: 'Defender', color: '#64748b', weapon: 'rifle', abilities: ['barrier', 'fortify'], ult: 'bunker', blurb: 'Raises walls and soaks up damage.' },
  { id: 'kestrel', name: 'Kestrel', role: 'Mobility', color: '#f97316', weapon: 'shotgun', abilities: ['leap', 'shockwave'], ult: 'skyfall', blurb: 'Leaps onto rooftops and blasts people off their feet.' },
  { id: 'mender', name: 'Mender', role: 'Support', color: '#22c55e', weapon: 'rifle', abilities: ['mend', 'haste'], ult: 'lifeline', blurb: 'Heals and speeds up the team.' },
];

export const heroById = (id) => HEROES.find((h) => h.id === id) || HEROES[0];
export const powersOf = (hero) => [...hero.abilities, hero.ult];

// what an actor is built from: the hero plus a display name
export function characterFor(heroId, name, extra = {}) {
  const h = heroById(heroId);
  return { ...h, heroId: h.id, name: name || h.name, accent: h.color, powers: powersOf(h), ...extra };
}

// bots: one of each hero in turn; a repeated hero gets a number ("Lumen II")
const ROMAN = ['', ' II', ' III', ' IV'];
export function botCharacter(i) {
  const h = HEROES[i % HEROES.length];
  return characterFor(h.id, h.name + ROMAN[Math.floor(i / HEROES.length)], { id: `${h.id}${Math.floor(i / HEROES.length) || ''}` });
}

export const DEFAULT_HERO = 'lumen';
