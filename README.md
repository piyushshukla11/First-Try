# Phaseline — Halden Tower

A first-person arena shooter inside a fully walkable nine-level glass tower (React + Three.js).
Fighters have powers: see through walls, phase through them, blink past barriers, turn invisible.
Play against bots or online with up to 6 friends.

```bash
npm install
npm run build && PORT=8090 npm start   # game + online play on http://localhost:8090
npm run dev                             # dev server (online play needs `npm start` running on 8080)
npm test                                # layout + headless battle checks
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

- Main menu over an orbiting view of the tower: Play (bots, kills to win), Online, Explore, How to play, Settings.
- **Esc** opens the pause menu (offline matches freeze): resume, settings, floor plan, main menu.
- Offline battle: first to 10/20/30 kills or the most kills after 8 minutes, then a results screen.
- Online: first to 25 kills or 10 minutes; results for 12 s, then a new match starts automatically.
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

## Modes

- **Explore**: the brief's X-ray look (translucent walls, faint floors above/below). PgUp/PgDn jumps floors, V toggles walls.
- **Battle**: free-for-all against 2–8 bots. Walls are solid here, so X-Ray actually matters.
  Bots patrol the whole building (they walk the stairs and ride the lift), react to sight and gunfire,
  strafe in fights, chase last-known positions and use their own powers.

## Controls

Click to lock the mouse (or click-drag) · WASD/arrows walk · Shift run · Space jump · E/Q up/down at lift or
stairs · Click fire · right-click aim · R reload · 5–9 / wheel guns · 1–4 powers · Tab scoreboard · Esc releases the mouse.

## Weapons (`src/game/actors/weapons.js`)

Switch with **5–9** or the mouse wheel; **right-click** aims (the sniper gets a scope). Ammo is limited:
each gun has a magazine and a reserve. Reloading (R, or automatic when the magazine empties) moves rounds
from the reserve. White **ammo crates** (6 per floor, shown on the minimap) refill every reserve, then
cool down for 25 s. Respawning refills everything.

| Key | Gun | Fire | Magazine / reserve | Damage (body / head) |
| --- | --- | --- | --- | --- |
| 5 | Rifle | auto, 9/s | 30 / 90 | 22 / 55 |
| 6 | SMG | auto, 15/s | 32 / 128 | 13 / 30, inaccurate on the move |
| 7 | Shotgun | pump | 6 / 24 | 9 pellets × 11 / 16, short range |
| 8 | Sniper | bolt | 5 / 20 | 75 / 150, accurate only when scoped |
| 9 | Pistol | semi | 12 / 60 | 24 / 60 |

Bots each carry one gun (shotgun bots rush you, the sniper hangs back). After spawning you are immune
for 1.5 s. In online games the server caps reported damage per weapon and rate-limits hits.

## Powers (`src/game/actors/powers.js`)

| Key | Power | Effect |
| --- | --- | --- |
| 1 | X-Ray | 7 s: walls turn see-through, every fighter within 40 m is outlined, cloaked ones included |
| 2 | Phase | 4 s: walk through interior walls and furniture (not the facade); ends on the nearest free spot |
| 3 | Blink | Skip up to 8 m forward past any barrier, onto free floor |
| 4 | Cloak | 6 s invisible; firing breaks it; bots only notice you within 2.5 m |

To add a power: add an entry in `POWERS` (name, key, duration, cooldown), give characters its id in
`actors/characters.js`, then apply its effect where the engine checks `active(actor, 'id', now)` (or give it
an `onUse` for an instant effect). The HUD picks new powers up automatically.

## Layout of the code

```
src/game/layout/   plan.js (floor programme) · process.js (trim, doors, walls, furniture, reachability) · stairs.js
src/game/world/    world.js (ground, collision, door nudge, raycasts) · nav.js (A* grid for bots)
src/game/actors/   body.js (shared physics) · bot.js (AI) · powers.js · characters.js
src/game/sim.js    game rules without rendering: shooting, damage, lift rides, respawns
src/game/engine.js Three.js scene, input, first-person camera, labels, minimap, HUD feed
src/game/render/   merged-box geometry, scene builder, figures, 2D plan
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

Open the page, type a name and a room code, press **Join room** and share the invite link
(`/?room=<code>`). Everyone in the same room code plays the same match; whoever opens a room picks
how many bots join it. Each player moves themselves, while the server decides health, kills, respawns
and bot behaviour (`server/server.js`).

To let friends outside your network in, put a public HTTPS address in front of the port, e.g.
`cloudflared tunnel --url http://localhost:8090` or `tailscale funnel 8090`.
