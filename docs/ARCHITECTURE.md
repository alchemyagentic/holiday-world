# Holiday World v2 — Architecture Guide

This document explains how Holiday World coordinates living-room TVs, phones, real-time WebSocket games, persistent disk storage, and optional AI providers.

---

## 1. High-Level Runtime Model

Holiday World runs as a single Node.js HTTP + WebSocket server (`server.js`) built on **Express** and **`ws`** with zero external database requirement:

- **Big Screen / Desktop Stage (`/` and `/tv`):** Renders the animated 16:9 village scene, scaled miniature cast, snowball trajectories, Santa sleigh flybys, dance routines, jukebox audio, and full-screen game theaters (Holiday Feud and Sketch & Guess Watch view).
- **Phone Controller (`/join`):** Mobile-first 5-tab companion (`Create`, `Play`, `Cards`, `Map`, `Feud`) plus quick links into `Games`, `Sketch`, `Tree`, and `Picture Book`.
- **Dedicated Surfaces:**
  - `/games` (or `/v/:slug/games`) — Family Games Room hub (`public/games.html`, `public/js/games-room.js`)
  - `/sketch` (or `/v/:slug/sketch`) — Santa's Sketch & Guess live drawing canvas (`public/sketch.html`, `public/js/sketch-app.js`)
  - `/tree` (or `/v/:slug/tree`) — Community Christmas Tree & voice ornaments (`public/tree.html`, `public/js/family-tree.js`)
  - `/book` or `/keepsake` (or `/v/:slug/book`) — Picture Book keepsakes & downloadable cards (`public/keepsake.html`, `public/js/keepsake.js`)
  - `/health` — Lightweight JSON readiness check (used by Docker and cloud hosts)

Every route works for the default village (`DEFAULT_VILLAGE_SLUG`, default `holiday-village`) as well as multi-village paths (`/v/:slug/...`).

---

## 2. Server-Authoritative Real-Time Sync

All live experiences stay synchronized over a single per-village WebSocket room (`ws://.../ws?village=<slug>`):

| Concern | Owner Module | Sync Behavior |
| :--- | :--- | :--- |
| **Shared Active Scene & Interior** | `server.js`, `lib/store.js` | `Follow the Group` is the default on TVs and phones. Any client can switch into independent local exploration and tap **Rejoin Group** to snap back to the live shared scene. |
| **Presence & Invitations** | `lib/family-presence.js` | Tracks active connected devices, selected characters, and current activity (village, Feud, Sketch, Tree) so **Take Me to Everyone** and in-app invitations jump straight to where people are playing. |
| **Snowballs, Waves, Dances & Gift Drops** | `server.js`, `public/js/stage.js`, `public/js/join.js` | Clients `POST` validated actions (`senderId` + explicit `targetId`), await server acceptance, and receive broadcast events over WebSocket so both sender phones and all TVs animate together without silently substituting targets. |
| **Holiday Family Feud** | `lib/feud-engine.js`, `lib/feud-questions.js`, `lib/feud-audio.js` | Authoritative lobby, team rosters, buzzer lock, strikes, steals, Fast Money timer, host mic handoff, and broadcast audio cues. Leaving Feud on one phone is purely local and never ends the game for others. |
| **Santa's Sketch & Guess** | `lib/sketch-engine.js`, `lib/sketch-routes.js`, `lib/sketch-bridge.js`, `lib/sketch-audio.js` | Streams incremental vector strokes (`sketch:stroke`), enforces **secret-word privacy** (only the active drawer's socket/API call receives `secretWord`; guessers and TVs never receive it until round reveal), and bridges finished drawings to the Community Tree and Picture Book. |
| **Community Christmas Tree** | `lib/ornament-store.js` | Persists ornaments, positions, memorial halos, and optional recorded voice files; broadcasts ornament additions/updates to connected viewers and enforces creator/admin edit rights. |
| **Village Scavenger Hunt** | `lib/scavenger-store.js` | Tracks 26 hidden holiday discoveries across 13 built-in scenes, unlocks 4 earned keepsakes, and triggers a synchronized tree-lighting moment at 10 discoveries. |

---

## 3. Reusable 4-Pose Sprite Sheet Pipeline ("Generate Once, Play Forever")

Rather than making per-frame or per-interaction AI calls:

1. **Hero + 2×2 Sheet:** When creating or remixing a character (in Full AI Mode), `lib/character-engine.js` generates one 2K hero figure and one 2K 2×2 sheet containing four poses: `idle`, `wave`, `dance`, and `snowball`.
2. **Chroma Key & Auto-Crop (`lib/chroma.js`):** Server-side `sharp` processing strips the solid key background, slices the 4 quadrants into crisp transparent PNGs, and trims baseline margins so feet sit squarely on the ground line.
3. **Canonical Perspective Scaling (`lib/scale-metrics.js`):** Each character stores structured `heightMeta` (`exact` ft/in or cm, `approxPreset`, or `pet` size). On stage, `stage.js` combines canonical physical height with scene-calibrated depth zones and crowd de-collision offsets so tall adults, children, and pets scale naturally without overlapping faces or nameplates.
4. **Zero-Cost Playback:** Every subsequent walk, wave, dance, snowball throw, and room visit reuses those local PNGs at `$0.00`.

---

## 4. Storage Layout (`DATA_DIR`)

All mutable state is stored atomically (write-to-`.tmp` + `fs.renameSync`) under the resolved storage directory (when `DATA_DIR` is left blank: `./data` locally / `/data` in Docker for normal mode, and isolated `./data-demo` locally / `/data-demo` in Docker for Demo Mode):

```text
DATA_DIR/
├── villages/
│   └── <slug>/
│       ├── village.json          # Characters, districts, posters, guestbook, settings
│       ├── ornaments.json        # Community Christmas Tree ornaments & metadata
│       ├── scavenger.json        # Scavenger Hunt discoveries & unlocked keepsakes
│       ├── toybox-rooms.json     # Optional external game room registry (only if enabled)
│       ├── sprites/              # Sliced transparent character poses
│       ├── posters/              # Generated cards, drawings, & animated MP4s
│       ├── ornaments/            # Hand-drawn ornament PNGs & recorded voice notes
│       └── uploads/              # Temporary source photos (purgeable via TTL)
├── feud-audio-cache/             # LRU disk cache for ElevenLabs Feud MC clips
├── sketch-audio-cache/           # LRU disk cache for ElevenLabs Sketch MC clips
└── gift-ledger.json              # Daily spend reservations & accounting ledger
```

---

## 5. Guardrails, Demo Mode & Optional Access Control

- **Zero-Key Demo Isolation (`lib/compliance.js`):** When `DEMO_MODE=true`, every paid route in `server.js`, `lib/character-engine.js`, `lib/elevenlabs.js`, `lib/feud-audio.js`, and `lib/sketch-audio.js` refuses external AI calls immediately and returns clear status metadata so the UI shows honest notices instead of broken buttons.
- **Pre-Dispatch Spending Ledger (`lib/gift-pass.js`):** Every paid request reserves its conservative unit cost (`ACTION_COST_USD`) before calling an external API, preventing concurrent taps from breaching `DAILY_SPEND_CAP_USD`, and reconciles or releases reservations on completion/failure.
- **Optional Password Gate (`lib/family-gate.js`):** When `FAMILY_GATE_PASSWORD` is configured for a slug, an Express middleware and WebSocket upgrade guard enforce a signed `HttpOnly` cookie across HTML views, REST routes, media files, and sockets.

---

## 6. Optional External Game Adapter (`lib/toybox-launch.js`)

Holiday World includes an example modular adapter (`lib/toybox-launch.js`) showing how to integrate an independently hosted companion game without merging codebases or sharing cookies:

- **Disabled by default:** Hidden from visitors unless `TOYBOX_LAUNCH_ENABLED=true`, `TOYBOX_APP_URL`, and `TOYBOX_INTEGRATION_SECRET` (`>= 24` chars) are all set.
- **Compact Signed Launch Token:** Issues a 2-part HMAC-SHA256 token (`<bodyB64Url>.<sigB64Url>`, TTL `<= 600s`, single-use `jti`) containing only safe gameplay claims (`displayName`, `characterName`, `roomCode`, `role`, `returnUrl`, optional single-use `vehicleAssetUrl`) — never passwords, cookies, emails, or admin keys.
- **Village-Scoped Presence:** Server-to-server presence queries sign `METHOD:ORIGINAL_URL:TIMESTAMP` and strictly filter rooms by `familyWorldId` so separate communities never see each other's rooms.
