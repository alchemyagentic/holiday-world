# 🎄 Holiday World v2 — Multiplayer Interactive Christmas Village

> **What started as a quick Christmas party toy for kids and friends got delightfully out of hand.**  
> Turn any living-room TV (or laptop) into a living, snow-dusted miniature holiday village that everyone controls together from their phones — throw snowballs, start dance parties, play Holiday Family Feud and Santa's Sketch & Guess, decorate a shared Community Christmas Tree with voice ornaments, go on a 13-scene Scavenger Hunt, and optionally create AI characters, holiday cards, talking greetings, and 3D figurines with your own API keys.

**✨ Try the live hosted zero-cost sample village:** **[christmas.alchemyagentic.ai/explore](https://christmas.alchemyagentic.ai/explore)**  
**⚡ Or run locally in 60 seconds with ZERO API keys (`$0.00`):**

```bash
git clone https://github.com/alchemyagentic/holiday-world.git
cd holiday-world
npm install
npm run demo
# Same computer preview: open http://localhost:3000
# Separate TV + phones on the same Wi-Fi: open http://<your-lan-ip>:3000/tv
# (printed at startup) and scan the QR code, or open http://<your-lan-ip>:3000/join on each phone
```

---

## 📸 Screenshots (Zero-Key Fictional Demo Village)

| Living Village Stage (Desktop & Big Screen TV) | Phone Studio & Play Controller (`390×844`) |
| :---: | :---: |
| ![Holiday World Desktop Stage](docs/screenshots/01-village-desktop.png) | ![Phone Studio and Play Controller](docs/screenshots/02-mobile-studio-play.png) |

| Family Games Room | Santa's Sketch & Guess (Live Canvas) |
| :---: | :---: |
| ![Games Room](docs/screenshots/03-games-room.png) | ![Santa's Sketch & Guess](docs/screenshots/04-sketch-and-guess.png) |

| Community Christmas Tree & Voice Ornaments | Picture Book (Bundled Sample Keepsakes) |
| :---: | :---: |
| ![Community Christmas Tree](docs/screenshots/05-community-tree.png) | ![Picture Book Sample Keepsakes](docs/screenshots/06-picture-book-demo.png) |

---

## ✨ What's New in v2.0.0

- **Zero-Key Demo Mode (`npm run demo`):** Runs 100% locally with **zero API keys and `$0.00` spend**, pre-seeded with 8 original fictional characters and pets (`Barnaby`, `Clara`, `Pip`, `Mabel`, `Finn`, `Wally`, `Biscuit`, `Mochi`), 15 illustrated winter scenes, 9 instrumental holiday tracks, 23 sound effects, 3 badged sample keepsake cards, starter tree ornaments, and a one-click **Reset Demo** button.
- **Consolidated 6-Item Village Dock & Clean Big Screen TV Mode (`/tv`):** Responsive desktop, mobile (`390×844`+), and auto-hiding Big Screen TV layouts with zero overlapping HUD panels, QR-code phone joining, **Show Me Around** onboarding tour, **Take Me to Everyone**, and universal **Village / Home / Games** navigation.
- **Canonical Height, Pet Scale & Crowd De-Collision:** Real height scaling (`ft/in`, `cm`, presets, and pet sizes), scene-calibrated ground perspective, and automatic crowd spacing so large gatherings stay readable without stacked nameplates.
- **Character Studio v2:** Visual preview thumbnails for all outfits, pet looks, and art styles; 3-step onboarding; character claiming & ownership; saved Wardrobe Closet; Custom Tailor with live progress, before/after comparison, and restore.
- **Multiplayer Sync Across Living Rooms:** Server-authoritative WebSocket state sync (`Follow the Group` default + independent browsing with `Rejoin Group`), validated snowball throwing with phone + TV animation, group dances, Santa sleigh gift drops, presence badges, and invitations.
- **Games Room (`/games`) & Two Full Party Games:**
  - **Holiday Family Feud:** 88 built-in holiday survey boards, team auto-drafting (`Team Gingerbread` vs `Team Peppermint`), face-off buzzer, Fast Money, solo practice mode, host mic handoff, and personal leave without ending everyone else's round.
  - **Santa's Sketch & Guess (`/sketch`):** 5 playable modes (*Classic Family*, *Santa Guesses*, *Team Relay*, *Speed Sketch*, *Free Draw*), live WebSocket stroke sync, server-enforced secret-word privacy (drawer sees the word; guessers and TV never do), and direct saving of drawings as free **Community Tree ornaments** or **Picture Book keepsakes**.
- **Community Christmas Tree (`/tree`):** Hang handcrafted or hand-drawn ornaments, optionally record and play back browser voice memories (`MediaRecorder`), and toggle remembrance halos — all backed by persistent local storage.
- **Village Scavenger Hunt:** 13 built-in scenes, 26 hidden holiday discoveries, 4 earned keepsake stamps, and a synchronized tree-lighting finale at 10 discoveries.
- **Modular External Game Adapter (Disabled by Default):** Clean HMAC-SHA256 launch & room-presence adapter (`lib/toybox-launch.js`) demonstrating how to connect an independent companion game without leaking cookies, passwords, or cross-village rooms.

---

## 🆓 Zero-Key Demo Mode vs. 🔑 Optional AI Mode

Holiday World is designed on a **"Generate Once, Play Forever"** philosophy. Every interactive activity works locally at **`$0.00`** — AI APIs are strictly optional and **never triggered automatically** when opening or browsing the app.

| Feature | Zero-Key Demo Mode (`npm run demo`) | Full AI Mode (`npm start` + your API keys) |
| :--- | :---: | :---: |
| **Village Stage, 15 Scenes, Postcard Map & Destination List** | ✅ Free | ✅ Free |
| **Big Screen TV Mode (`/tv`), QR Phone Join & Live WebSocket Sync** | ✅ Free | ✅ Free |
| **Snowball Fights, Group Dance, Waves, Santa Sleigh & Gift Drops** | ✅ Free | ✅ Free |
| **Holiday Family Feud (88 built-in boards, Solo & Multiplayer)** | ✅ Free | ✅ + Optional AI custom boards, Gemini judge & ElevenLabs host |
| **Santa's Sketch & Guess (all 5 modes + secret-word privacy)** | ✅ Free | ✅ + Optional Gemini Vision Santa guesser, AI word packs & Magic Paintbrush glow-up |
| **Community Christmas Tree, Handcrafted/Drawn Ornaments & Voice Notes** | ✅ Free | ✅ Free |
| **Village Scavenger Hunt (13 scenes, 26 discoveries, 4 keepsakes)** | ✅ Free | ✅ Free |
| **Height/Pet Scaling, Wardrobe Closet, Outfit Switching & Claiming** | ✅ Free | ✅ Free |
| **Picture Book Viewing & Bundled Sample Keepsakes** | ✅ Free (clearly badged) | ✅ + New AI Group Portraits & 1080p Animated Cards |
| **Create New AI Characters from Photos (4-Pose Sprite Sheet)** | 🔒 Disabled (clear UI notice) | 🔑 Requires `FAL_KEY` |
| **Custom Tailor Outfit Remix / 2K Group Cards / Custom Districts** | 🔒 Disabled | 🔑 Requires `FAL_KEY` |
| **1080p Animated Group Movies & Lip-Sync Talking Clips** | 🔒 Disabled | 🔑 Requires `FAL_KEY` |
| **3D Collectible Figurines (GLB PBR)** | 🔒 Disabled | 🔑 Requires `FAL_KEY` |
| **AI Santa Guide, Semantic Feud Judge & Sketch Vision** | 🔒 Disabled | 🔑 Requires `GEMINI_API_KEY` |
| **AI Voice Announcements, Feud/Sketch MC & Live Conversational Santa** | 🔒 Disabled | 🔑 Requires `ELEVENLABS_API_KEY` |

---

## 🚀 5-Minute Quickstart

### Option A — Local Node.js (Recommended)
Requires **Node.js 20.9+** (tested on Node 20 & 22).

```bash
git clone https://github.com/alchemyagentic/holiday-world.git
cd holiday-world
npm install
npm run demo
```

#### Connecting a TV / Computer and Phones (Same Wi-Fi)
1. Connect your **TV / computer** and **guest phones** to the **same Wi-Fi network**.
2. Look at the startup log for your computer's local LAN address (for example `http://192.168.1.42:3000`).
3. Open **`http://<your-lan-ip>:3000/tv`** (or `http://<your-lan-ip>:3000`) on your TV or computer browser — the built-in QR code will automatically point to your computer's LAN address.
4. Scan the QR code on any phone to join immediately, or open **`http://<your-lan-ip>:3000/join`** directly in your phone's browser.
5. *(Optional — if you open `http://localhost:3000` on your computer and still want scannable QR codes:)*
   - For **`npm run demo`** (which intentionally skips `.env` so local API keys never leak into Demo Mode), pass `PUBLIC_URL` in your shell — or simply open the printed LAN address directly:
     - macOS / Linux: `PUBLIC_URL=http://<your-lan-ip>:3000 npm run demo`
     - Windows PowerShell: `$env:PUBLIC_URL="http://<your-lan-ip>:3000"; npm run demo`
   - For **`npm start`** or **Docker Compose**, set `PUBLIC_URL=http://<your-lan-ip>:3000` in `.env` (or your shell/Compose environment) and restart.
   - If a QR code points to `localhost`, the Big QR modal automatically displays a LAN Wi-Fi reminder.

#### App Routes (use `<your-lan-ip>` from phones/other devices; `localhost` works on the same computer only)
- **Clean Big Screen TV Mode (with QR code):** `http://<your-lan-ip>:3000/tv` *(or `http://localhost:3000/tv` on the host computer)*
- **Phone Controller & Character Studio:** `http://<your-lan-ip>:3000/join` *(use `http://localhost:3000/join` only when testing on the same computer)*
- **Desktop Stage:** `http://<your-lan-ip>:3000` *(or `http://localhost:3000` on the host computer)*
- **Games Room:** `http://<your-lan-ip>:3000/games`
- **Santa's Sketch & Guess:** `http://<your-lan-ip>:3000/sketch`
- **Community Christmas Tree:** `http://<your-lan-ip>:3000/tree`
- **Picture Book:** `http://<your-lan-ip>:3000/book`

**Isolated Demo Storage & Reset:** Demo Mode stores its state in its own isolated `./data-demo` folder (separate from real villages in `./data`) and refuses to overwrite any existing non-demo village. Need a fresh demo slate? Open **`⋯ More → 🔄 Reset Demo`** in the village dock (or run `npm run seed:demo -- --reset`).

> **Local-First & Optional CDN Note:** All village gameplay, scenes, sprites, audio, and Demo Mode run 100% locally at `$0.00` with **zero AI or backend API calls**. Display typography (`Fraunces` / `Fredoka`) loads optionally from Google Fonts and falls back cleanly to local system fonts when offline; the 3D `.glb` viewer (`@google/model-viewer`) is lazy-loaded from `unpkg.com` **only** when opening a generated 3D figurine.

### Option B — Docker & Docker Compose (Zero-Key Out of the Box)

```bash
git clone https://github.com/alchemyagentic/holiday-world.git
cd holiday-world
docker compose up --build
# Same computer: http://localhost:3000
# TV + phones on the same Wi-Fi: http://<your-lan-ip>:3000/tv (scan the QR code from phones)
```

`docker-compose.yml` mounts two separate persistent Docker volumes:
- **Demo Mode (`DEMO_MODE=true`, default when no `.env` exists):** persists to `holiday_world_demo_data` at **`/data-demo`**.
- **Normal / Full AI Mode (`DEMO_MODE=false`):** persists to `holiday_world_data` at **`/data`**.

Leave `DATA_DIR=` blank in `.env` so Docker automatically uses `/data-demo` (demo) and `/data` (normal). If you already copied `.env.example` to `.env` (which sets `DEMO_MODE=false`), switch cleanly between modes anytime without affecting the other volume:
- Demo mode: `DEMO_MODE=true docker compose up --build -d`
- Normal mode: `DEMO_MODE=false docker compose up --build -d`

### Option C — Enable Full AI Features (Your Own Keys)

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Edit `.env`, keep `DEMO_MODE=false` and `DATA_DIR=` blank (so local Node uses `./data` and Docker uses `/data`), and add only the provider keys you want:
   - `FAL_KEY` — Character Forge, Custom Tailor remixes, 2K Group Portraits, 1080p Talking/Group Videos, 3D GLB Figurines, Custom Districts, Sketch Magic Glow-Up.
   - `GEMINI_API_KEY` — Optional AI Feud judge & custom boards, Sketch AI guesser & word packs, Santa AI Guide.
   - `ELEVENLABS_API_KEY` — Optional cached Feud/Sketch MC voice clips, announcements, and Live Conversational Santa (`ELEVENLABS_SANTA_AGENT_ID`).
   - `ADMIN_KEY` — Recommended secret token for host/admin moderation tools (`/admin` fails closed with `503` when unset).
   - `PUBLIC_URL` — Optional LAN or HTTPS URL (e.g. `http://192.168.1.42:3000` or `https://your-domain.example`) used for QR codes and shareable invite links when running `npm start` or Docker Compose.
   - `DAILY_SPEND_CAP_USD` — Global daily server-side hard spending cap across **all** paid actions and **all** villages, including the default host village (default **`15`** USD; set `0` to pause all paid AI).
   - `DATA_DIR` — Leave blank for automatic isolated defaults (`./data` locally, `/data` in Docker); only set this when intentionally pointing to a custom storage path or Railway volume.
3. Start the server (`server.js` automatically loads `.env` via `lib/load-env.js` without overriding shell/Docker environment variables):
   ```bash
   npm start
   ```
   *(Or via Docker Compose: `DEMO_MODE=false docker compose up --build -d`.)*

> **Note:** API keys are always read server-side from environment variables and are **never** exposed to browser clients or URLs.

---

## 🏗️ Architecture Overview

```mermaid
flowchart LR
  subgraph Clients["Connected Devices (LAN or Cross-Household)"]
    TV["Big Screen TV (/tv)<br/>Full-Screen Village, Feud & Sketch Watch"]
    Phone1["Phone / Tablet (/join, /games, /sketch, /tree)<br/>Studio, Snowballs, Feud Buzzer, Drawing"]
    Phone2["Remote Friend Phone<br/>Synced via WebSocket + Follow Group"]
  end

  subgraph Server["Holiday World Node.js Server (Express + ws)"]
    API["REST API + Optional Password Gate<br/>(server.js, lib/family-gate.js)"]
    WS["Authoritative WebSocket Hub<br/>Presence, Snowballs, Feud, Sketch, Tree"]
    Guard["Demo Mode & Budget Reservation Ledger<br/>(lib/compliance.js, lib/gift-pass.js)"]
    Store["Atomic JSON + Media Storage<br/>(DATA_DIR/villages/&lt;slug&gt;/)"]
  end

  subgraph OptionalAI["Optional User-Funded AI Providers (Disabled in Demo Mode)"]
    Fal["fal.ai<br/>Nano Banana 3, MiniMax H3 Max, Tripo3D"]
    Gemini["Google Gemini<br/>gemini-2.5-flash (Text & Vision)"]
    Eleven["ElevenLabs<br/>v4 TTS (Disk-Cached) & Live Santa"]
  end

  subgraph ExtGame["Optional External Game Adapter (Disabled by Default)"]
    Adapter["Signed HMAC-SHA256 Launch & Presence<br/>(lib/toybox-launch.js)"]
  end

  TV <--> WS
  Phone1 <--> WS
  Phone2 <--> WS
  Phone1 --> API
  TV --> API
  API --> Guard
  API --> Store
  WS --> Store
  Guard -. "Only when DEMO_MODE=false<br/>and explicit user action" .-> Fal
  Guard -. "Optional" .-> Gemini
  Guard -. "Optional (LRU Cached)" .-> Eleven
  API -. "Opt-in via env vars" .-> Adapter
```

### How Reusable 4-Pose Sprite Sheets & Real-Time Play Work

Instead of calling an AI image or video model every time a character moves, waves, dances, or throws a snowball:
1. When a character is forged (or loaded from the bundled demo cast), Holiday World stores **one hero portrait** plus **one 2×2 four-pose sprite sheet** (`idle`, `wave`, `dance`, `snowball`) cleanly chroma-keyed (`lib/chroma.js`) into 4 transparent PNGs.
2. Live gameplay runs entirely in the browser at 60 fps using those cached PNGs + CSS/canvas physics, synchronized across all phones and TVs over a single WebSocket room (`ws`).
3. **Result:** Throwing 500 snowballs, running 10 dance parties, and playing 20 rounds of Family Feud or Sketch & Guess costs **`$0.00`**.

For a deeper technical walkthrough, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 💵 AI Providers, Models & Approximate Costs (Optional)

> **Pricing Snapshot: December 2026.** All figures below are **conservative estimates** used by Holiday World's built-in spending ledger (`lib/gift-pass.js`). Actual billing is determined by your own provider accounts and may change over time. **Zero calls are made in Demo Mode (`npm run demo`).**

| Action | Provider | Model / Endpoint in Code | Assumptions | Approx. Cost (USD) |
| :--- | :--- | :--- | :--- | :---: |
| **Create Character (Hero + 4-Pose Sheet)** | fal.ai | `google/nano-banana-3/edit` | Two 2K image generations (hero + 2×2 sprite sheet) | `~$0.24` |
| **Custom Tailor Outfit Remix** | fal.ai | `google/nano-banana-3/edit` | Two 2K edits (remixed hero + updated 4-pose sheet) | `~$0.24` |
| **Group Holiday Card Portrait** | fal.ai | `google/nano-banana-3/edit` | One 2K composite group portrait | `~$0.12` |
| **Custom Village District / Scene** | fal.ai | `google/nano-banana-3` | One 2K 16:9 illustrated panoramic plate | `~$0.12` |
| **Sketch & Guess Magic Glow-Up** | fal.ai | `google/nano-banana-3/edit` | One opt-in 2K storybook illustration of a drawing | `~$0.12` |
| **Animate Group Card / Living Movie** | fal.ai | `minimax/h3-max/image-to-video` | One 1080p ~5–6 s animation clip | `~$0.85–$0.90` |
| **Lip-Sync Talking Greeting Clip** | fal.ai | `minimax/h3-max/lip-sync/image-to-video` | One 1080p ~5–6 s lip-synced clip (+ optional short TTS) | `~$0.90` |
| **3D Collectible Figurine (GLB)** | fal.ai | `tripo3d/p2/image-to-3d` | One textured PBR GLB mesh | `~$1.20` |
| **Feud AI Board / Semantic Judge / Sketch Vision / Santa Guide** | Google Gemini | `gemini-2.5-flash` (`GEMINI_MODEL` override, `gemini-2.0-flash` fallback) | Short JSON text or single-still vision prompt | `~$0.01–$0.02` |
| **Feud / Sketch Host Voice Clip (Cache Miss)** | ElevenLabs | `eleven_v4` / `eleven_v4_turbo` / `eleven_flash_v2_5` | Short line (`~80–180` chars); repeat plays hit local disk LRU cache (`$0.00`) | `~$0.01–$0.03` |
| **Live Conversational Santa (Optional)** | ElevenLabs | Conversational AI (`ELEVENLABS_SANTA_AGENT_ID`) | Per-minute voice session (disabled unless agent ID configured) | Provider minute rate |

### Built-In Spending Controls
- **Zero-Cost Demo Lock:** `DEMO_MODE=true` hard-blocks every paid AI route (`403`) at the server and library layer, even if provider keys are present in your shell.
- **Pre-Dispatch Reservation Ledger:** Every paid action synchronously reserves its estimated cost before calling an external API and reconciles or releases the reservation on completion or failure (`lib/gift-pass.js`).
- **Global Daily Hard Cap:** `DAILY_SPEND_CAP_USD` (default **`$15`**) is enforced across **every** paid action and **every** village — including the default host village (`holiday-village`) — regardless of tier quotas. Setting `0` pauses all paid AI; invalid values fail closed (`503`). All free multiplayer games, snowballs, dances, ornaments, and Picture Book viewing remain open.
- **Manual-Only Generation:** Browsing scenes, switching tabs, claiming characters, drawing, or viewing the Picture Book **never** triggers a paid call.
- **Disk-Cached Voice Clips:** ElevenLabs Feud and Sketch voice clips are cached atomically on disk with single-flight deduplication so multiple TVs and reconnects never double-bill.

---

## 🛠️ Customizing Your World & Adding Games

Want to swap in your own hometown scenes, add new outfits, author custom Holiday Feud boards, or plug in a brand-new party game?
- **Scenes, Outfits, Props & Art Styles:** Edit `lib/catalog.js` and drop artwork in `public/assets/`.
- **Holiday Feud Boards:** Add categories and survey questions in `lib/feud-questions.js`.
- **Sketch & Guess Word Packs:** Add themed prompt packs in `lib/sketch-prompts.js`.
- **Games Room Modules:** Register new local or external games in `lib/games-registry.js`.

Read the full developer guide in **[docs/CUSTOMIZATION_AND_GAMES.md](docs/CUSTOMIZATION_AND_GAMES.md)**.

---

## ☁️ Self-Hosting Guide

### 1. Local Machine (Living Room Party on Wi-Fi)
```bash
npm install
npm run demo            # or configure .env and run `npm start`
```
Put your TV/computer and all guest phones on the **same Wi-Fi network**, then open **`http://<your-lan-ip>:3000/tv`** (using the LAN URL printed at startup) on your TV or computer browser so guests can scan the built-in QR code from their phones. If you prefer opening `localhost` on your computer, pass `PUBLIC_URL=http://<your-lan-ip>:3000` in your shell for `npm run demo` (since `npm run demo` skips `.env`), or set `PUBLIC_URL=http://<your-lan-ip>:3000` in `.env` for `npm start`.

### 2. Docker / Docker Compose
```bash
# Zero-key demo (persists in isolated holiday_world_demo_data volume at /data-demo):
docker compose up --build
# (If you already created a .env with DEMO_MODE=false, run: DEMO_MODE=true docker compose up --build -d)

# Full AI mode (copy .env.example -> .env leaving DATA_DIR blank, add your keys, keep DEMO_MODE=false;
# persists in isolated holiday_world_data volume at /data):
DEMO_MODE=false docker compose up --build -d
```

- **Custom Storage Override:** Leave `DATA_DIR=` blank in `.env` to use the mounted `/data` and `/data-demo` volumes automatically. If you intentionally want a custom storage path in Docker, mount that host directory or volume in a Compose override and set `DATA_DIR=/your/mounted/path`.
- **Backing Up Existing `/app/data` Before Replacing Older Containers:** If you previously ran a Docker container with `DATA_DIR=./data` in `.env` (which wrote inside the container's `/app/data` directory instead of the mounted `/data` volume), back up `/app/data` **before** running `docker compose down` or recreating the container:
  ```bash
  # 1. Check whether your running container has saved files under /app/data:
  docker compose exec holiday-world ls -la /app/data

  # 2. Copy /app/data out to your host machine as a safe backup:
  docker compose cp holiday-world:/app/data ./holiday-world-app-data-backup

  # 3. Clear DATA_DIR= in .env, then recreate the container on the persistent /data volume:
  DEMO_MODE=false docker compose up --build -d

  # 4. (Optional) Restore your backed-up village files into the persistent /data volume:
  docker compose cp ./holiday-world-app-data-backup/. holiday-world:/data/
  docker compose restart holiday-world
  ```

### 3. Railway (or Any Persistent-Volume Node Host)
1. Deploy this repository with `npm start` (or the included `Dockerfile`).
2. Attach a persistent volume mounted at `/data` and set `DATA_DIR=/data` so villages, uploaded characters, ornaments, voice recordings, and cached audio survive redeploys.
3. Set `PUBLIC_URL=https://your-domain.example` so QR codes and shareable invitation links point to your public URL.
4. Set `ADMIN_KEY` (and optionally `FAMILY_GATE_PASSWORD` + `FAMILY_GATE_SLUG=holiday-village` if you want a simple shared party password).
5. Health check endpoint: `GET /health`.

---

## 🔒 Privacy, Moderation & Storage

- **All Data Stays on Your Server:** Villages, character metadata, uploaded drawings, tree ornaments, and voice notes are written locally under `DATA_DIR` (when left blank: `./data` locally / `/data` in Docker for normal mode, and isolated `./data-demo` locally / `/data-demo` in Docker for Demo Mode). Nothing is sent to Alchemy Agentic.
- **Zero-Retention fal Headers:** When `FAL_KEY` is enabled, Holiday World automatically attaches `X-Fal-Store-IO: 0` and short object lifecycle expiry (`FAL_OBJECT_TTL_SECONDS`, default `3600` seconds).
- **Source Photo Purge:** Optional automatic source-photo cleanup via `ENABLE_RETENTION_CLEANUP=true` and `SOURCE_PHOTO_TTL_HOURS=24`.
- **Optional Shared Password Gate:** Set `FAMILY_GATE_PASSWORD` (plus `FAMILY_GATE_SLUG`) to protect your private gathering with server-enforced HttpOnly session cookies across HTML, APIs, WebSockets, and media routes.
- **Moderation & Ownership:** Guests can claim their character on their device; hosts holding `ADMIN_KEY` can approve/reassign ownership, manage ornaments/characters, and review spending.
- **Bundled Asset Provenance:** Every bundled scene, outfit preview, hat, prop, Santa avatar, demo sprite, sample keepsake, music track, and SFX has been audited for zero personal data and zero EXIF/XMP/ID3 leaks. See [docs/ASSETS_AND_LICENSING.md](docs/ASSETS_AND_LICENSING.md) and [docs/DEMO_DATA.md](docs/DEMO_DATA.md).

---

## 🧪 Running Checks & Tests

```bash
npm run check:syntax   # Validates syntax across all backend, frontend & script JS files
npm run check:privacy  # Scans for leaked secrets, private tokens & broken /assets/ links
npm test               # Runs automated API, Demo Mode, Spend Cap, Games, Feud, Sketch, Tree & WS tests
```

---

## 🛟 Troubleshooting

- **QR code points to `localhost` when guests scan on their phone:** Make sure your TV/computer and phones are on the same Wi-Fi, then open `http://<your-computer-lan-ip>:3000/tv` (printed at startup) on your TV/computer browser. Alternatively, pass `PUBLIC_URL=http://<your-computer-lan-ip>:3000` in your shell when starting `npm run demo` (since `npm run demo` skips `.env`), or set `PUBLIC_URL=http://<your-computer-lan-ip>:3000` (or your HTTPS domain) in `.env` for `npm start` / Docker and restart.
- **Audio doesn't auto-play on TV or iOS Safari:** Browsers block unmuted audio until the first user click/tap. Tap the music button (🎵) once on the TV or phone to unlock playback.
- **`sharp` install issues on uncommon architectures:** Ensure you are on Node `20.9+` or `22` (`node -v`) and run `npm rebuild sharp`, or use the provided `Dockerfile`.
- **AI button says Demo Mode / API key required:** Start with `npm start` (not `npm run demo`) and confirm `DEMO_MODE=false`, your provider key(s), and a valid `DAILY_SPEND_CAP_USD` in `.env`.

---

## 🗺️ Roadmap & Known Limitations

- **Storage Backend:** Uses atomic local JSON files + local disk media (`DATA_DIR`). Ideal for single-instance parties, family worlds, and small communities; not designed for multi-region horizontal clustering without swapping `lib/store.js` for a shared database + object store.
- **Voice Ornaments:** Recorded in-browser using `MediaRecorder` (`audio/webm` / `audio/mp4`); Safari/iOS requires HTTPS (or `localhost`) for microphone permissions.
- **Future Ideas:** Pluggable seasonal themes (New Year's, Halloween, Summer Camp), PostgreSQL/S3 storage adapter, and additional community-contributed Games Room plugins.

---

## 📄 License & Attribution

Released under the **[MIT License](LICENSE)** — Copyright © 2026 **Alchemy Agentic**.  
Built and open-sourced by [Alchemy Agentic](https://alchemyagentic.ai). See [docs/ASSETS_AND_LICENSING.md](docs/ASSETS_AND_LICENSING.md) for bundled media provenance and third-party dependency licenses.
