# Changelog

All notable changes to **Holiday World** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.0.0] — 2026-12-28

Major open-source release bringing the full V2 multiplayer village, party games, Community Christmas Tree, Village Scavenger Hunt, and Zero-Key Demo Mode to the public MIT repository.

### Added
- **Zero-Key Demo Mode (`npm run demo` & Docker Compose):** Instant `$0.00` local setup seeded with 8 original fictional characters and pets (`Barnaby`, `Clara`, `Pip`, `Mabel`, `Finn`, `Wally`, `Biscuit`, `Mochi`), 15 illustrated winter scenes, 9 instrumental holiday tracks, 23 sound effects, 3 clearly badged sample Picture Book keepsake cards, starter tree ornaments, and a one-click **Reset Demo** button (`POST /api/demo/reset`).
- **Consolidated 6-Item Village Dock & Universal Navigation:** Streamlined `Home`, `Map`, `Games`, `Create`, `Everyone`, and `More` dock with zero desktop/mobile HUD collisions, clean auto-hiding Big Screen TV mode (`/tv`), QR phone joining, **Show Me Around** guided tour, **Take Me to Everyone**, and persistent return navigation across every screen.
- **Canonical Character Scaling & Crowd Spacing (`lib/scale-metrics.js`):** Exact feet/inches, centimeters, presets, and pet sizes with scene-specific perspective curves and crowd/nameplate de-collision.
- **Character Studio v2:** Visual preview thumbnails for all outfits, pet looks, and art styles (`public/assets/studio-previews/`); 3-step guided creation; character claiming & ownership; saved Wardrobe Closet; Custom Tailor with progress/error states, before/after comparison, and look restore.
- **Reliable Multiplayer Sync & Snowball Physics:** Server-authoritative WebSocket sync (`Follow the Group` default + independent explore with `Rejoin Group`), validated snowball targeting with phone + TV throw animations, group dances, presence badges, and invitations.
- **Games Room (`/games`) & Universal Game Navigation (`lib/games-registry.js`):** Unified party games hub showing active games, player counts, and one-tap join/watch/invite actions.
- **Holiday Family Feud v2 (`lib/feud-engine.js`, `lib/feud-questions.js`):** 88 built-in generic holiday survey boards, classic team presets (`Team Gingerbread` vs `Team Peppermint`), face-off buzzer, Fast Money, solo practice mode, host mic handoff, personal leave without ending the match, and optional Gemini judge + disk-cached ElevenLabs MC voice.
- **Santa's Sketch & Guess (`/sketch`, `lib/sketch-engine.js`):** Full Holiday Pictionary with 5 modes (*Classic Family*, *Santa Guesses*, *Team Relay*, *Speed Sketch*, *Free Draw*), live WebSocket canvas sync, server-enforced secret-word privacy, optional Gemini Vision guesser & Magic Paintbrush glow-up, and direct free saving to the Community Tree and Picture Book.
- **Community Christmas Tree (`/tree`, `lib/ornament-store.js`):** Shared interactive tree supporting handcrafted and hand-drawn ornaments, browser-recorded voice notes, remembrance halos, and creator/admin edit protections.
- **Village Scavenger Hunt (`lib/scavenger-store.js`):** 13 built-in scenes, 26 hidden holiday discoveries, 4 earned keepsakes, and a synchronized tree-lighting celebration.
- **Optional Password Gate & Spending Ledger (`lib/family-gate.js`, `lib/gift-pass.js`):** Server-enforced shared password protection for private gatherings, pre-dispatch AI cost reservations, hard daily spend caps (`DAILY_SPEND_CAP_USD`), and zero-retention fal privacy headers.
- **Modular External Game Launch Adapter (`lib/toybox-launch.js`):** Disabled-by-default signed HMAC-SHA256 launch and village-scoped room presence bridge for connecting independent companion games.
- **Docker, CI & Automated Tests:** Added `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.github/workflows/ci.yml`, `scripts/syntax-check.js`, `scripts/privacy-check.js`, and automated Node test suite (`npm test`).
- **Open-Source Documentation:** Rewritten `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/ASSETS_AND_LICENSING.md`, `docs/DEMO_DATA.md`, and `docs/CUSTOMIZATION_AND_GAMES.md`.

### Changed
- Standardized default village slug to `holiday-village` across server, demo launcher, Docker, and frontend views.
- Added zero-dependency `.env` loading (`lib/load-env.js`) for `npm start`, left `DATA_DIR=` blank by default in `.env.example` so Docker Compose persists to mounted `/data` and `/data-demo` volumes without overriding them, standardized `PUBLIC_URL` for QR/invite URLs with mode-accurate LAN Wi-Fi guidance in startup logs and the QR modal, and deferred `@google/model-viewer` loading until a generated 3D figurine is viewed.
- Upgraded `multer` to `2.5.0` and `sharp` to `0.35.6` (`libvips 8.18.8`), achieving `0` production npm audit advisories (`Node >= 20.9.0`).
- Replaced legacy internal Gemini preview model IDs with configurable `GEMINI_MODEL` defaulting to `gemini-2.5-flash` (with `gemini-2.0-flash` fallback).
- Clearly distinguished zero-cost local actions from explicit opt-in AI generation across Studio, Cards, Picture Book, Feud, and Sketch & Guess.

### Security & Privacy
- Removed all hardcoded fallback gift codes and admin credentials — gift redemption and `/admin` now **fail closed (`503`)** with clear setup instructions when `GIFT_CODE` or `ADMIN_KEY` is unconfigured, while Zero-Key Demo Mode (`npm run demo`) operates independently.
- Isolated Demo Mode into its own `./data-demo` directory and `holiday_world_demo_data` Docker volume, and hardened `lib/demo-seed.js` across startup, CLI (`scripts/seed-demo.js`), and HTTP (`POST /api/demo/reset`) so existing non-demo (populated or empty) and ambiguous/corrupt village states are never overwritten — even with `--reset` / `force: true`.
- Standardized global `DAILY_SPEND_CAP_USD` default to `$15` and enforced it unconditionally across **all** paid actions and **all** villages (including the default host/VIP village), with explicit `$0` blocking and fail-closed `503` handling for invalid configurations.
- Enforced server-side `HttpOnly` session cookies (`hw_sketch_sid`) in Santa's Sketch & Guess so secret words and word-skips are accessible only to the authorized drawing session (blocking unauthenticated and spoofed `playerId` requests with `403`).
- Hard-blocked all paid AI generation paths in `DEMO_MODE=true` across server routes, `character-engine.js`, `elevenlabs.js`, `feud-audio.js`, and `sketch-audio.js`.
- Verified zero personal data, zero real-person likenesses, zero private URLs/tokens, and zero stray EXIF/XMP/IPTC/PNG text chunks across all 122 bundled assets (`90` images + `32` audio) and 6 documentation screenshots.

---

## [1.0.0] — 2026-12-20

Initial public MIT release of Holiday World:
- Living Gingerbread Lane village stage with snow particles, Santa flyby, and basic WebSocket actions.
- Mobile Character Studio powered by fal.ai 4-pose sprite sheet generation.
- Initial Holiday Feud prototype, Picture Book gallery, and basic jukebox audio.
