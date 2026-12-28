# Contributing to Holiday World

Thanks for your interest in contributing to **Holiday World**! This project grew out of a living-room holiday party experiment and is released under the MIT License so developers, families, and communities can remix it, add games, and build new seasonal worlds.

## Quick Local Setup (Zero API Keys Needed)

```bash
git clone https://github.com/alchemyagentic/holiday-world.git
cd holiday-world
npm install
npm run demo
```

You do **not** need `FAL_KEY`, `GEMINI_API_KEY`, or `ELEVENLABS_API_KEY` to develop or test navigation, multiplayer WebSockets, Holiday Feud, Santa's Sketch & Guess, the Community Tree, the Scavenger Hunt, or UI improvements.

## Verification Checklist Before Opening a Pull Request

Run all three verification commands from the repository root:

```bash
npm run check:syntax
npm run check:privacy
npm test
```

If you changed UI layout or multiplayer interactions, also verify locally in a browser on:
- Desktop (`1280×800`)
- Mobile (`390×844`)
- Clean Big Screen TV (`/tv`)

## Strict Privacy & Asset Guidelines

Because Holiday World is a public MIT repository used by families and communities:

1. **Never commit real people's photos, likenesses, names, personal recordings, or private URLs.** All bundled demo cast members, sample keepsakes, and test fixtures must be 100% fictional.
2. **Never commit API keys, passwords, session cookies, or `.env` files.** Keep secrets strictly in local `.env` (already in `.gitignore`).
3. **Strip metadata from any contributed images or audio.** Run `sharp` or `ffmpeg -map_metadata -1` so no camera EXIF, GPS, XMP, or personal ID3 tags enter the repo.
4. **Only contribute assets you have the right to release under MIT** (original artwork, original audio, or permissively licensed material clearly documented in `docs/ASSETS_AND_LICENSING.md`).
5. **Preserve Zero-Cost Demo Isolation.** Never trigger an external AI request on page load, tab switch, or in `DEMO_MODE=true`. Any optional AI feature must remain explicit opt-in, respect `lib/compliance.js` + `lib/gift-pass.js`, and degrade gracefully when keys are absent.

## Ways to Contribute

- **New Games Room Modules:** Follow [docs/CUSTOMIZATION_AND_GAMES.md](docs/CUSTOMIZATION_AND_GAMES.md) to add a multiplayer party game using the shared WebSocket room and universal navigation bar.
- **New Seasonal Packs & Districts:** Add non-Christmas winter, New Year's, spring, or tabletop scenes, outfits, and Feud/Sketch prompt packs.
- **Accessibility & Mobile UX:** Improve keyboard navigation, screen-reader labels, reduced-motion transitions, and small-screen ergonomics.
- **Storage & Deployment Adapters:** Optional database or S3-compatible media storage adapters behind `lib/store.js`.

## Pull Request Style

- Keep PRs focused and well-scoped.
- Describe how you tested both **Demo Mode (`npm run demo`)** and (if relevant) **Full AI Mode**.
- Include screenshots for UI changes using the fictional demo village only.
