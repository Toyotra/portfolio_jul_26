# Jad Menkara — portfolio v3 (dec 2026)

The site is one machine: **CDPR-01**, an 8-cable parallel robot standing in a huge dark hall. The end effector is a cube whose six faces are the site's sections.

- `src/scene.js`: three.js. The hall, four lattice towers, eight winches, the cables and the camera. Each face is real HTML mounted with `CSS3DRenderer`, so it stays crisp, scrollable and clickable. Every section has a pose for the cube. The pose is turned into cable lengths with the robot's inverse kinematics (`L_i = |A_i − (p + R·b_i)|`), and the winch drums turn by however much cable they pay out. The camera frames the live face, swoops wide between faces, drifts while idle, follows the mouse and can be dragged to orbit (let go facing another face and the robot goes there).
- Three layers: WebGL behind (hall, towers, rear cables) → CSS3D faces → WebGL in front (cables + cube frame that pass in front of a face).
- `src/main.js`: face content, the console, the HUD (live cable lengths / pose / camera), navigation, modals.

Navigate by scrolling (read a face to its end, keep scrolling and the robot moves to the next one), the side list, ← → / ↑ ↓ / PgUp PgDn, keys 1–6, dragging the scene, swipes on mobile, `cd <face>` in the console, or links like `/#builds`.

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
