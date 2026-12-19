# Jad Menkara — portfolio v3 (dec 2026)

The site is one machine: **JM-01 PERIHELION**, a starfighter in deep space. Six screens in its skin are the site's sections, and you can fly it.

- `src/scene.js`: three.js. Space, the jet, the six screens (real HTML pinned to the hull, so they stay crisp and clickable) and every camera move.
- `src/main.js`: screen content, the console, the menu, pop-ups, and switching between the screens, the jet view and the cockpit.
- `src/game/`: the playable part. The jet stays at the centre of the scene and space moves around it, so the screens never notice.

| file | what it does |
| --- | --- |
| `data.js` | the shared list: each project / experience with its asteroid, position, map marker and discovery status (starts fresh every visit) |
| `index.js` | puts the game together; the only file the rest of the site talks to |
| `input.js` · `flight.js` · `chase.js` | keys, mouse and touch · how the ship moves · third-person camera |
| `asteroids.js` · `combat.js` · `capsules.js` · `effects.js` · `dust.js` | rocks · lasers, aiming and collisions · what's inside · sparks, rubble, trails · the specks you fly past |
| `hud.js` · `map.js` · `sound.js` | cockpit overlay, name tags and radar · star chart · sound effects (off by default) |
| `reveal.js` | the pop-up a capsule opens, one per project / job |

New projects and jobs get an asteroid and a map marker automatically.

**Flying:** W/S throttle, mouse (or A/D) steers and aims, click fires, shift boosts, space brakes, E opens a capsule, M map, Esc menu. On phones and tablets flying is switched off for now and the jet section says “in progress on mobile devices”; the touch controls are still there behind `FLY_ON_MOBILE` in `src/main.js`. A first visit hands over the controls after the title; links like `/#builds` go straight to that screen, `/#fly` straight to the cockpit, and nothing on the site requires playing.

Navigate by scrolling (read a face to its end, keep scrolling and the camera flies to the next one), the side list, ← → / ↑ ↓ / PgUp PgDn, keys 1–6, dragging the scene, swipes on mobile, `cd <face>` in the console, or links like `/#builds`.

```
npm install
npm run dev      # local dev
npm run build    # static output in dist/ — deploy anywhere (Vercel, Netlify, GH Pages)
```

## Editing content
All content lives in **Supabase** and is edited in its dashboard (Table Editor). See [`backend/README.md`](backend/README.md).
The files below are the fallback, used when Supabase isn't configured or can't be reached (refresh them with `python backend/seed.py backup`):

| file | what's in it |
| --- | --- |
| `home.json` | left-side intro (eyebrow, name, tagline), bio beside the face, console greeting, quick-command buttons, startup lines |
| `sections.json` | menu label, heading and subtitle for each cube face; contact big line + footer |
| `projects.json` | builds (`short`, `sub`, `tag`, `slug` + full details for the pop-up) |
| `experiences.json` | field log: `work` and `volunteer` |
| `awards.json` | honors list |
| `stats.json` | the four number tiles on the honors face |
| `skills.json` | toolchain columns |
| `contact.json` | email / linkedin / github / resume (`""` hides one) |
| `face.json`, `cats.json` | generated (ASCII portrait, cat photo paths) — no need to edit |

In `home.json` and `sections.json` text, `*word*` makes a red highlight and `_word_` makes it grey.
Images go in `public/img/` and are referenced as `/img/name.webp`.

## Console commands
help · whoami · builds · open <n|slug> · work · community · honors · stack · contact · resume · cd <face> · spin · cat · hire · ls · clear
