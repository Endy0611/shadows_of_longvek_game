# Shadows of Longvek (ស្រមោលលង្វែក)

A first-person / third-person Khmer story-horror and stealth game for the browser (keyboard + mouse).
Longvek, 1594: a young guard, Vireak, enters a haunted pagoda, gathers offerings, relics and eight
palm-leaf manuscripts, and performs a ritual to free a vengeful spirit while she hunts him.

Everything is generated in code: meshes from Three.js geometry, textures on canvas, sound with the
Web Audio API. Built with TypeScript, Vite and Three.js.

## Play

Open the deployed site, click to start, and use headphones.

| Key | Action |
|---|---|
| W A S D / Mouse | Move / look |
| Shift | Sprint (uses stamina) |
| F | Light or extinguish the torch |
| E | Interact, hide, read |
| V | Switch first / third person |
| Q | Bronze Mirror vision |
| C | Plant an incense ward |
| Space | Hold your breath while hiding |
| Esc | Pause |

Settings include **Visual Comfort** (Clean is the default), Reduce motion, Reduce jumpscare and
Reduce flashes.

## Develop

```bash
npm install
npm run dev          # http://localhost:5173 (add ?debug for the debug tools)
npm run build        # type-check + production build to dist/
npm test             # unit tests
npm run test:e2e     # Playwright end-to-end tests
```

Project notes, architecture, tuning values and decisions are in [CLAUDE.md](CLAUDE.md).
Khmer text awaiting native-speaker review is listed in [README_REVIEW.md](README_REVIEW.md).

## Deploy

Pushes to `main` deploy to Vercel automatically (see `vercel.json`; build `npm run build`, output `dist/`).
