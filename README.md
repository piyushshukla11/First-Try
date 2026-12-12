# Phaseline

A first-person arena shooter with powers (React + Three.js). Three maps: **Halden Tower**, a fully
walkable nine-level glass tower; **Kessler District**, a city block with streets, shops you can
walk into and rooftops; and **Gullhaven Docks**, a harbour quay with cranes and container stacks.
Six characters, each with two abilities and an ultimate: see through walls, phase through them, raise
barriers, leap onto roofs, heal the team. Play free-for-all, team deathmatch, domination, capture the
flag or hunt, against bots or online with up to 6 friends.

```bash
npm install
npm run build && PORT=8090 npm start   # game + online play on http://localhost:8090
npm run dev                             # dev server (online play needs `npm start` running on 8080)
npm test                                # layouts, headless battles on every map and mode, online server
```

## Deploy (free, so friends can play from anywhere)

Vercel can't host the multiplayer part (it needs a long-lived WebSocket server), so use Render:
open https://render.com/deploy?repo=https://github.com/piyushshukla11/First-Try , sign in with
GitHub and press **Apply**. `render.yaml` builds the game and starts `server/server.js`, which serves the
game and the online rooms on one https address. Free instances sleep after ~15 idle minutes; the first
visit after that takes about a minute to wake up.

## Look and feel

- Realistic rendering: procedural textures (wood, carpet, terrazzo, tiles, concrete, plaster, fabric,
  brushed metal) mapped at real-world scale, suspended ceilings with glowing light panels, skirting and
  door frames, concrete fire stairs with EXIT signs, a glass curtain wall, sky with sun, plaza and city.
- Lighting: sun with shadows, room-environment reflections, ACES tone mapping, bloom, ambient occlusion.
  Settings → Graphics: **Low** (fast, no shadows), **Medium**, **High** (AO + sharper shadows).
- Furniture is modelled (beds, sofas, desks with monitors, kitchens, bathrooms, server racks...) and
  each model fits the footprint the collision system uses.
- Fighters are articulated soldiers in their own colour with walk/run cycles, aim pose, hit flinch and
  a death fall; everyone visibly holds their current weapon.
- First-person arms and guns are drawn in a separate pass (never clip into walls), with sway, bob,
  recoil, reload and switch animations, red-dot aiming and a sniper scope.
- Muzzle flashes light the room; bullets leave holes on the surface they hit, with sparks.
- Procedural sound: per-weapon gunshots (distance and floor muffling), footsteps, reload, hits.

## Menus and matches

- Main menu over an orbiting view of the chosen map: Play (map, mode, bots, kills to win), Online, Explore,
  How to play, Settings. The map and mode you pick are remembered.
- **Esc** opens the pause menu (offline matches freeze): resume, settings, floor plan, main menu.
- Offline free-for-all: first to 10/20/30 kills or the most kills after 8 minutes, then a results screen.
- Offline team deathmatch: you on Red with half the bots, the rest on Blue; first team to 25/40/60 kills.
- Online: free-for-all to 25 kills or team deathmatch to 50 team kills, or 10 minutes; results for 12 s,
  then a new match starts automatically.
- Settings (saved in the browser): graphics quality, field of view, mouse sensitivity, volume,
  invert Y, room labels.

## The building

- 8 storeys + an accessible roof, 64 × 44 m floor plates (about 2,800 m² a floor, 25,000 m² in total).
- Ground: lobby, shops, café, fire control. L1–2: offices. L3–4: hotel (every room has an en-suite).
  L5–6: 1/2/3BHK flats. L7: penthouses, pool, sky lounge. Roof: deck with plant units as cover.
- The plan is data (`src/game/layout/plan.js`): rooms with position, size, name and type.
  Flats are split into real rooms from their name (1BHK = 1 bedroom, 2BHK = 2, 3BHK/Penthouse = 3, plus
  living/dining, kitchen, master en-suite, second bathroom).
- `layout/process.js` trims overlaps (the cut that loses the least area wins; stairs and lift are never cut),
  places doors (open areas first, then free space in the same unit, a wall last), furnishes rooms (0.9 m
  clear of doors, no gaps narrower than a person), then flood-fills a 0.2 m grid from the spawn and adds a
  door or removes furniture until **every free cell on every level is reachable**.
- Two switch-back fire stairs run the full height: walk up lane A, turn on the half-landing, walk up lane B
  and you are on the next floor (16 risers a storey). E/Q at a stair is a shortcut. The lift serves every level.

## Kessler District (the city map)

- 124 × 92 m of city: Kessler Avenue (wrecked cars, a bus slewed across two lanes, a sandbag checkpoint),
  Mill Street, Harbour Road and Bell Lane, a market square with stalls and a fountain, a car park, a
  container yard (stacked containers), Juniper Park and back alleys, ringed by tall closed buildings.
- Seven buildings you can walk into: Corner Café, Neon Arcade, Halden Pharmacy, Precinct 9 (police),
  Starlite Diner, Dockside Warehouse and Rapid Auto Repair. Each has doors to the street, rooms,
  furniture, and a stair in a corner that climbs to its **roof** (parapets, AC units, tanks for cover).
  Rooftops are the second storey: sniper nests over the streets. You can drop off a roof to the street.
- The layout is plain data (`src/game/layout/city.js`) used by the browser, the server and the tests;
  `tests/city.test.mjs` checks every street, room and roof is reachable, every stair can be walked, a bot
  can tour every roof, and team spawns are on the right side.
- Bots plan across separate rooftops: a breadth-first search over (storey, area) nodes picks which
  stairs to take (down one building, across the street, up another).

## Gullhaven Docks (the harbour map)

- 120 × 88 m: the quay along the north edge under two gantry cranes, with open water and ships beyond;
  the haul road; a container yard stacked one and two high into lanes around an open middle; the
  Ropewalk along the south; Slipway Lane and Beacon Lane between the yard and the two berths.
- Six buildings you can walk into, each with a stair to its roof: Harbour Master's Office and the Net
  Loft (Red's west berth), Customs House and the Pump House (Blue's east berth), the Fish Market in the
  south and Crane Control on the quay. Closed blocks: Cold Store, Sorting Sheds, Grain Silo, Bay 4.
- Built like the city: the layout is data (`src/game/layout/docks.js`) read by the same world
  (`CityWorld` takes a map description: spots for spawns, points and flags) and renderer, which draws
  the ground plan, painted lines, the quay wall and the sea from it. The outdoor-map test and the
  bot battles run on it too.

## Hunt

One fighter is the Hunter: 200 health, a full ultimate, a red beam over their head and always shown
to everyone (they can't cloak). Every 9 s the Hunter's senses reveal prey within 38 m for 3 s.
Prey can't hurt each other; only kills by or of the Hunter count. Whoever kills the Hunter becomes
the next one (if the Hunter dies to nobody, or leaves, someone is picked at random). First to 12
online; 8/12/20 offline.

## Capture the flag

- Red's flag is at the west base, Blue's at the east (city: the two ends of the avenue; tower: west wing
  floor 2, east wing floor 8). Touch the enemy flag to take it, bring it to your own flag to score; your
  flag must be at home. Kill the carrier and the flag drops; touch your own dropped flag to send it home
  (it also goes home by itself after 25 s). Carriers can't stay invisible. First to 3/5/7 captures
  (online 3).
- Flags wave on poles in the team colour, with a beam and a floating marker (TAKEN / DROPPED and the
  distance); flag status badges at the top; the minimap shows both flags.
- Bots: carriers run home, the rest attack, defend, chase whoever has their flag and return it; attackers
  keep moving on the objective while they shoot.

## Domination

- Red vs Blue over three capture points (A, B, C). Stand in a circle to capture it: about 7 s alone,
  faster with teammates, frozen while an enemy is in it too. Each point you hold scores 1 every 2 s;
  first to 100/200/300 (online: 200) wins.
- City: the west end of the avenue, the fountain in the market square, the east end. Tower: west wing
  on floor 2, the core hall on floor 5, the east wing on floor 8.
- Points show as coloured rings with a light beam and a floating letter, on the minimap, and as
  A/B/C badges at the top that fill as they are captured. Bots go for points your team doesn't hold.

## Team deathmatch

- Red vs Blue. Teams are balanced automatically (bots and humans fill the smaller team).
- No friendly fire: your shots pass through teammates. Teammates are always marked on the minimap and
  have coloured name tags; soldiers wear their team colour.
- Spawns: in the city, Red starts in the west half and Blue in the east; in the tower, Red in the west
  wing and Blue in the east wing (any floor). Spawns avoid enemies.
- HUD: team scores and the clock at the top, a two-column team scoreboard on Tab, team-coloured kill feed.

## Characters (`src/game/actors/characters.js`, abilities in `powers.js`, effects in `sim.js`)

Pick a character before a match (or from the pause menu: it applies from your next spawn).
Keys: **1** and **2** abilities, **3** or **X** ultimate. Ultimates charge from damage dealt, kills and time.

| Character | Ability 1 | Ability 2 | Ultimate |
|---|---|---|---|
| Lumen (recon) | X-Ray | Pulse: reveals enemies within 30 m to your team (not invisible ones) | Overwatch: team-wide X-Ray |
| Shade (infiltrator) | Phase | Blink | Veilwalk: Phase and Cloak together |
| Magpie (trickster) | Cloak | Decoy: a running copy that draws fire | Vanish: firing doesn't break it |
| Bulwark (defender) | Barrier: a 3 m wall | Fortify: 40% less damage | Bunker: walls on four sides |
| Kestrel (mobility) | Leap: high enough to reach a roof | Shockwave: knock back + damage | Skyfall: leap and slam |
| Mender (support) | Mend: healing field | Haste: +45% speed for nearby team | Lifeline: heal the team to full |

Bots play the same characters and use their abilities. Online, the server applies abilities (damage,
healing, walls) and relays them so every player sees the same walls, decoys and fields.
`tests/abilities.test.mjs` checks each ability does what it says.

## Awards

When a match ends the results card hands out up to four awards from the match's stats (`src/game/awards.js`):
Flag runner (most captures), Hunter slayer (most Hunters taken down), Rampage (best kill streak, 3+),
Sharpshooter (most headshots, 2+), Heavy hitter (most damage) and Untouchable (fewest deaths with 3+
kills). Offline the game works them out; online the server does and sends them with the final scores.

## Phones and tablets

On a touch screen (no mouse), tapping Play/Resume starts touch controls instead of capturing the mouse:
a stick wherever your left thumb lands, drag anywhere on the right half to look (also while holding
FIRE), and buttons for fire, aim, jump, crouch, reload, switch gun, grenade, both abilities and the
ultimate, stairs up/down when you're at a stair, ❚❚ to pause and ☰ (hold) for the scores. Hold the
phone sideways; the menus and HUD shrink to fit short screens.

## Profile, settings and controllers

- **Profile** (menu tab): level and rank, XP bar, matches, wins, kills, deaths, K/D, headshots, flag
  captures, points taken, best streak, time played, and a record per character. XP: 100 a kill (+25
  headshot), 300 a flag capture, 150 a point you helped take, 200 for finishing a match, 500 for a win.
  The results screen shows the XP you earned and level-ups. Kill streaks of 3+ are called out. Saved in
  the browser (`src/game/profile.js`).
- **Crosshair editor** (Settings): cross, cross + dot, dot or circle; colour, length, gap, thickness, with a
  live preview.
- **Rebindable keys** (Settings): click an action, press the new key; taking a key from another action
  unbinds it there; reset to defaults (`src/game/controls.js`).
- **Controllers**: any standard gamepad (Xbox / PlayStation layout) takes over as soon as you touch it:
  sticks move and look (push fully to run), RT/LT fire/aim, A jump, B crouch, X reload, Y switch gun,
  LB/RB abilities, D-pad up ultimate, down grenade, left/right stairs, Start pause.

## Feel and connection

- **Crouch** (hold C or left Ctrl): a smaller target, tighter aim, quieter steps, slower. Cars, barriers
  and sandbags now hide your whole body. Bots crouch when they hold a position at range.
- **Directional sound**: gunshots and footsteps are panned in 3D (HRTF), so you can hear where they are.
- **F3** shows frame rate, ping and draw calls. If the frame rate stays under 40 for 5 seconds, graphics
  drop a level automatically (turn this off in Settings).
- Online: ping on the scoreboard; if your connection drops the game reconnects by itself and you keep
  your score and team; empty rooms are kept for a minute; the server drops dead connections and ignores
  impossible moves.

## Modes

- **Explore**: the brief's X-ray look (translucent walls, faint floors above/below). PgUp/PgDn jumps floors, V toggles walls.
- **Battle**: free-for-all or team deathmatch against 2–8 bots. Walls are solid here, so X-Ray actually matters.
  Bots patrol the whole building (they walk the stairs and ride the lift), react to sight and gunfire,
  strafe in fights, chase last-known positions and use their own powers.

## Controls

Click to lock the mouse (or click-drag) · WASD/arrows walk · Shift run · Space jump · E/Q up/down at lift or
stairs · Click fire · right-click aim · R reload · 5–9 / wheel guns · 1–4 powers · Tab scoreboard · Esc releases the mouse.

## Weapons and grenades (`src/game/actors/weapons.js`)

- **Loadout**: one main gun (Rifle, SMG, Shotgun or Sniper) on **5**, the Pistol on **6**, and two grenades
  of one kind on **G**. Pick it in the menu or the pause menu (from your next spawn). Ammo crates refill
  reserves and grenades.
- **Frag**: bounces off walls and floors, goes off after 2.2 s: up to 110 damage within 6.5 m (needs a clear
  line; no friendly fire; half damage to yourself), shakes the view nearby.
- **Flash**: goes off after 1.4 s and blinds whoever is looking toward it (up to 2.6 s; much less if facing
  away). Blinded bots can't see or shoot.
- **Recoil patterns**: automatic guns climb for the first shots, then drift side to side in the same pattern
  every burst, and the spread opens slightly. Aiming and crouching steady it.
- Bots throw grenades at enemies in the open and at the last place they saw someone duck behind cover.

| Weapon | Mag / reserve | Fire | Damage body / head |
|---|---|---|---|
| Rifle | 30 / 90 | auto | 22 / 55 |
| SMG | 32 / 128 | auto | 15 / 34 |
| Shotgun | 6 / 24 | one per click | 9 × 11 / 16 |
| Sniper | 5 / 20 | one per click, scope | 75 / 150 |
| Pistol | 12 / 60 | one per click | 24 / 60 |

## Powers (`src/game/actors/powers.js`)

| Key | Power | Effect |
| --- | --- | --- |
| 1 | X-Ray | 7 s: walls turn see-through, every fighter within 40 m is outlined, except invisible ones |
| 2 | Phase | 4 s: walk through interior walls and furniture (not the facade); ends on the nearest free spot |
| 3 | Blink | Skip up to 8 m forward past any barrier, onto free floor |
| 4 | Cloak | 6 s invisible; firing breaks it; bots only notice you within 2.5 m |

To add a power: add an entry in `POWERS` (name, key, duration, cooldown), give characters its id in
`actors/characters.js`, then apply its effect where the engine checks `active(actor, 'id', now)` (or give it
an `onUse` for an instant effect). The HUD picks new powers up automatically.

## Layout of the code

```
src/game/maps.js   map registry (tower, city), modes and teams; worlds are built once and shared
src/game/layout/   plan.js (tower programme) · process.js (trim, doors, walls, furniture) · city.js (city layout)
                   stairs.js · grid.js (reachability grids of any size)
src/game/world/    base.js (collision, door nudge, raycasts, spawns) · world.js (tower) · city.js (city)
                   nav.js (A* grid per storey, split into connected areas, for bots)
src/game/actors/   body.js (shared physics) · bot.js (AI) · powers.js · characters.js
src/game/sim.js    game rules without rendering: shooting, damage, lift rides, respawns
src/game/engine.js Three.js scene, input, first-person camera, labels, minimap, HUD feed
src/game/render/   realScene.js (tower) · cityScene.js (city + its X-ray) · materials, textures, kit, guns,
                   humanoids, first-person arms, effects, 2D plan
```

## Performance

Every floor's boxes are merged by colour into one mesh plus one line set; slabs, columns and mullions are
instanced. All 9 levels stay built (only the current floor ±1 are drawn in first person), which is about
160 draw calls and 45k triangles with bots on screen. The engine chunk is lazy-loaded.

## Online (up to 6 players)

```bash
npm run build
PORT=8090 npm start        # serves the game + multiplayer on http://localhost:8090
```

Open the page, type a name and a room code, press **Join** and share the invite link
(`/?room=<code>`). Everyone in the same room code plays the same match. Whoever opens a room picks its
**map, mode** and number of bots; anyone who joins later loads that map automatically (the Online tab
shows what a room is playing, from `GET /api/room?code=<code>`). Each player moves themselves, while the server decides health, kills, respawns
and bot behaviour (`server/server.js`).

In a room:
- **Chat**: Enter talks to everyone, T to your team (team modes). Messages fade after a few seconds.
- **Room panel** in the pause menu: who is in the room (team colour, ping), **Switch team** (allowed when it
  doesn't make the teams uneven), and for the **host** (the first player in the room) a **Change map / mode**
  box: map, mode and bots; applying it starts a new match and everyone reconnects to it, loading the new
  map if needed.
- **Map vote**: when a match ends, the results screen offers three choices for the next match (this one
  again and two others); the most votes wins, ties keep the same.

To let friends outside your network in, put a public HTTPS address in front of the port, e.g.
`cloudflared tunnel --url http://localhost:8090` or `tailscale funnel 8090`.
