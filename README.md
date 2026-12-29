<div align="center">

<a href="https://christmas.alchemyagentic.ai/explore">
  <img src="docs/screenshots/01-village-desktop.png" alt="Holiday World v2 — Living Multiplayer Christmas Village" width="100%" />
</a>

<h1>🎄 Holiday World v2</h1>

<p>
  <strong>A snow-dusted multiplayer Christmas village for your living-room TV &amp; phones — playable in 60 seconds with zero API keys.</strong>
</p>

<p>
  <a href="https://github.com/alchemyagentic/holiday-world/actions/workflows/ci.yml"><img src="https://github.com/alchemyagentic/holiday-world/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
  <a href="https://github.com/alchemyagentic/holiday-world/releases"><img src="https://img.shields.io/badge/release-v2.0.0-c41e3a?style=flat-square" alt="Release v2.0.0" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b7a43?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20.9-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js >= 20.9" />
  <img src="https://img.shields.io/badge/zero--key%20demo-%240.00-d97706?style=flat-square" alt="Zero-Key Demo $0.00" />
  <a href="https://christmas.alchemyagentic.ai/explore"><img src="https://img.shields.io/badge/live%20demo-try%20now%20%E2%86%97-b91c1c?style=flat-square" alt="Try Live Demo" /></a>
</p>

<p>
  <a href="https://christmas.alchemyagentic.ai/explore"><strong>✨ Live Sample Village</strong></a> &nbsp;·&nbsp;
  <a href="#quickstart"><strong>⚡ 60-Second Start</strong></a> &nbsp;·&nbsp;
  <a href="#visual-tour"><strong>📸 Visual Tour</strong></a> &nbsp;·&nbsp;
  <a href="#demo-cast"><strong>🧸 Demo Cast</strong></a> &nbsp;·&nbsp;
  <a href="#architecture"><strong>🏗️ Architecture</strong></a> &nbsp;·&nbsp;
  <a href="#costs"><strong>💵 Costs &amp; Guardrails</strong></a> &nbsp;·&nbsp;
  <a href="#self-hosting"><strong>🐳 Docker &amp; Hosting</strong></a>
</p>

</div>

---

> **What started as a quick Christmas party toy for kids and friends got delightfully out of hand.**  
> Turn any living-room TV or laptop into a living miniature holiday village that everyone controls together from their phones — throw snowballs, start dance parties, play **Holiday Family Feud** and **Santa's Sketch & Guess**, decorate a shared **Community Christmas Tree** with voice ornaments, complete a **13-scene Scavenger Hunt**, and optionally forge custom AI characters, 2K holiday cards, 1080p animated greetings, and 3D figurines with your own API keys.

> [!TIP]
> **Want to play right now without installing anything?** Visit the live zero-cost sample village at **[christmas.alchemyagentic.ai/explore](https://christmas.alchemyagentic.ai/explore)** — or run your own local village in 60 seconds at **`$0.00`**:
>
> ```bash
> git clone https://github.com/alchemyagentic/holiday-world.git
> cd holiday-world
> npm install
> npm run demo
> # Same computer preview: open http://localhost:3000
> # Separate TV + phones on the same Wi-Fi: open http://<your-lan-ip>:3000/tv
> # (printed at startup) and scan the QR code, or open http://<your-lan-ip>:3000/join on each phone
> ```

---

<a id="visual-tour"></a>
## 📸 Visual Tour

*Every screenshot below was captured directly from the local zero-key demo (`npm run demo`) — zero API keys, zero external AI calls.*

<table align="center">
  <tr>
    <td align="center" width="50%">
      <a href="docs/screenshots/01-village-desktop.png"><img src="docs/screenshots/01-village-desktop.png" alt="Living Village Stage on Desktop and TV" width="100%" /></a>
      <br />
      <strong>Living Village Stage (Desktop &amp; Big Screen TV)</strong><br />
      <sub>6-item dock, real-time snow, Santa sleigh, QR phone join &amp; synchronized cast</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/screenshots/02-mobile-studio-play.png"><img src="docs/screenshots/02-mobile-studio-play.png" alt="Phone Controller and Character Studio (390x844)" width="52%" /></a>
      <br />
      <strong>Phone Controller &amp; Character Studio (<code>390×844</code>)</strong><br />
      <sub>One-tap snowballs, dances, waves, wardrobe closet &amp; visual outfit previews</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/screenshots/03-games-room.png"><img src="docs/screenshots/03-games-room.png" alt="Family Games Room" width="100%" /></a>
      <br />
      <strong>Family Games Room (<code>/games</code>)</strong><br />
      <sub>Holiday Family Feud, Santa's Sketch &amp; Guess, Snowballs, Dance &amp; Scavenger Hunt</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/screenshots/04-sketch-and-guess.png"><img src="docs/screenshots/04-sketch-and-guess.png" alt="Santa's Sketch and Guess Live TV Canvas" width="100%" /></a>
      <br />
      <strong>Santa's Sketch &amp; Guess (<code>/sketch</code>)</strong><br />
      <sub>5 playable modes, live WebSocket strokes &amp; server-enforced secret-word privacy</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="docs/screenshots/05-community-tree.png"><img src="docs/screenshots/05-community-tree.png" alt="Community Christmas Tree and Voice Ornaments" width="100%" /></a>
      <br />
      <strong>Community Christmas Tree (<code>/tree</code>)</strong><br />
      <sub>Handcrafted &amp; hand-drawn ornaments, browser voice memories &amp; remembrance halos</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/screenshots/06-picture-book-demo.png"><img src="docs/screenshots/06-picture-book-demo.png" alt="Picture Book Sample Keepsakes" width="100%" /></a>
      <br />
      <strong>Picture Book &amp; Holiday Cards (<code>/book</code>)</strong><br />
      <sub>3 bundled sample keepsake cards (badged Zero-Cost Demo) plus guestbook memories</sub>
    </td>
  </tr>
</table>

---

<a id="demo-cast"></a>
## 🧸 Meet the Zero-Key Demo Cast

`npm run demo` boots an active village populated with **8 original MIT-licensed fictional residents & pets** (each with 4 transparent action poses: `idle`, `wave`, `dance`, `snowball`), **15 illustrated winter scenes**, **9 instrumental holiday loops**, **23 sound effects**, **5 starter tree ornaments**, and **3 sample keepsake cards** — ready to play immediately with zero configuration:

<table align="center">
  <tr>
    <td align="center" width="12.5%">
      <img src="public/assets/demo/cast/barnaby/idle.png" height="96" alt="Barnaby" /><br />
      <strong>Barnaby</strong><br /><sub>5'10" · Courtyard</sub>
    </td>
    <td align="center" width="12.5%">
      <img src="public/assets/demo/cast/clara/idle.png" height="96" alt="Clara" /><br />
      <strong>Clara</strong><br /><sub>5'5" · Hearth</sub>
    </td>
    <td align="center" width="12.5%">
      <img src="public/assets/demo/cast/pip/idle.png" height="96" alt="Pip" /><br />
      <strong>Pip</strong><br /><sub>4'2" · Workshop</sub>
    </td>
    <td align="center" width="12.5%">
      <img src="public/assets/demo/cast/mabel/idle.png" height="96" alt="Mabel" /><br />
      <strong>Mabel</strong><br /><sub>5'7" · Chalet</sub>
    </td>
    <td align="center" width="12.5%">
      <img src="public/assets/demo/cast/finn/idle.png" height="96" alt="Finn" /><br />
      <strong>Finn</strong><br /><sub>5'9" · Pond</sub>
    </td>
    <td align="center" width="12.5%">
      <img src="public/assets/demo/cast/wally/idle.png" height="96" alt="Wally" /><br />
      <strong>Wally</strong><br /><sub>6'0" · Express</sub>
    </td>
    <td align="center" width="12.5%">
      <img src="public/assets/demo/cast/biscuit/idle.png" height="72" alt="Biscuit" /><br />
      <strong>Biscuit</strong><br /><sub>Small Dog</sub>
    </td>
    <td align="center" width="12.5%">
      <img src="public/assets/demo/cast/mochi/idle.png" height="78" alt="Mochi" /><br />
      <strong>Mochi</strong><br /><sub>Medium Dog</sub>
    </td>
  </tr>
</table>

### 🗺️ Explore 15 Handcrafted Winter Locations & Interiors

<table align="center">
  <tr>
    <td align="center" width="33.3%">
      <img src="public/assets/maps/postcard-village-v2.jpg" alt="Illustrated Postcard Village Map" width="100%" /><br />
      <sub><strong>Postcard Village Map</strong></sub>
    </td>
    <td align="center" width="33.3%">
      <img src="public/assets/scenes/village.jpg" alt="Gingerbread Lane" width="100%" /><br />
      <sub><strong>Gingerbread Lane</strong></sub>
    </td>
    <td align="center" width="33.3%">
      <img src="public/assets/scenes/rink.jpg" alt="Starlight Frozen Pond" width="100%" /><br />
      <sub><strong>Starlight Frozen Pond</strong></sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33.3%">
      <img src="public/assets/scenes/chalet.jpg" alt="Alpine Cocoa Chalet" width="100%" /><br />
      <sub><strong>Alpine Cocoa Chalet</strong></sub>
    </td>
    <td align="center" width="33.3%">
      <img src="public/assets/scenes/workshop.jpg" alt="North Pole Toy Workshop" width="100%" /><br />
      <sub><strong>North Pole Toy Workshop</strong></sub>
    </td>
    <td align="center" width="33.3%">
      <img src="public/assets/scenes/express.jpg" alt="North Pole Express" width="100%" /><br />
      <sub><strong>North Pole Express</strong></sub>
    </td>
  </tr>
</table>

---

## ✨ What's New in v2.0.0

<table>
  <tr>
    <td valign="top" width="50%">
      <strong>🧪 Zero-Key Demo Mode (<code>npm run demo</code>)</strong><br />
      Runs 100% locally at <code>$0.00</code> in an isolated <code>./data-demo</code> store (or <code>/data-demo</code> Docker volume) with 8 fictional residents, 15 winter scenes, 9 instrumental loops, 23 SFX, 3 badged sample keepsakes, and 1-click <strong>Reset Demo</strong>.
    </td>
    <td valign="top" width="50%">
      <strong>📺 Clean Big Screen TV &amp; 6-Item Dock</strong><br />
      Consolidated <code>Home</code>, <code>Map</code>, <code>Games</code>, <code>Create</code>, <code>Everyone</code>, and <code>More</code> dock with zero HUD collisions, auto-hiding <code>/tv</code> mode, QR phone joining, <strong>Show Me Around</strong> tour, and <strong>Take Me to Everyone</strong>.
    </td>
  </tr>
  <tr>
    <td valign="top" width="50%">
      <strong>🎯 Holiday Family Feud v2</strong><br />
      88 built-in holiday survey boards, team auto-drafting (<code>Team Gingerbread</code> vs <code>Team Peppermint</code>), face-off buzzer, Fast Money, solo practice, host mic handoff, and personal leave without ending the game for others.
    </td>
    <td valign="top" width="50%">
      <strong>🎨 Santa's Sketch &amp; Guess (<code>/sketch</code>)</strong><br />
      5 drawing modes (<em>Classic Family</em>, <em>Santa Guesses</em>, <em>Team Relay</em>, <em>Speed Sketch</em>, <em>Free Draw</em>), live WebSocket strokes, <code>HttpOnly</code> secret-word privacy, and free saving to the Tree or Picture Book.
    </td>
  </tr>
  <tr>
    <td valign="top" width="50%">
      <strong>🎄 Community Tree &amp; 13-Scene Scavenger Hunt</strong><br />
      Hang handcrafted or hand-drawn ornaments, record browser voice memories (<code>MediaRecorder</code>), toggle remembrance halos, and unlock 26 hidden holiday discoveries across 13 scenes with a tree-lighting finale.
    </td>
    <td valign="top" width="50%">
      <strong>📏 Canonical Scaling, Studio v2 &amp; Multiplayer Sync</strong><br />
      Real height (<code>ft/in</code>, <code>cm</code>, presets) &amp; pet sizes, crowd/nameplate de-collision, visual Studio previews, claiming &amp; Wardrobe Closet, validated phone-to-TV snowball throws, and a modular HMAC external game adapter (<code>lib/toybox-launch.js</code>).
    </td>
  </tr>
</table>

---

## 🆓 Zero-Key Demo Mode vs. 🔑 Optional AI Mode

Holiday World is built on a **"Generate Once, Play Forever"** philosophy. Every interactive activity works locally at **`$0.00`** — AI APIs are strictly optional and **never triggered automatically** when opening or browsing the app.

| Feature | Zero-Key Demo Mode (`npm run demo`) | Full AI Mode (`npm start` + your API keys) |
| :--- | :---: | :---: |
| **Village Stage, 15 Scenes, Postcard Map & Destination List** | ✅ Free | ✅ Free |
| **Big Screen TV Mode (`/tv`), QR Phone Join & Live WebSocket Sync** | ✅ Free | ✅ Free |
| **Snowball Fights, Group Dance, Waves, Santa Sleigh & Gift Drops** | ✅ Free | ✅ Free |
| **Holiday Family Feud (88 built-in boards, Solo & Multiplayer)** | ✅ Free | ✅ + Optional AI custom boards, Gemini judge & ElevenLabs host |
| **Santa's Sketch & Guess (all 5 modes + secret-word privacy)** | ✅ Free | ✅ + Optional Gemini Vision Santa guesser, AI word packs & Magic Glow-Up |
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

<a id="quickstart"></a>
## 🚀 5-Minute Quickstart

### Option A — Local Node.js (Recommended)
Requires **Node.js 20.9+** (tested on Node 20, 22, and 24).

```bash
git clone https://github.com/alchemyagentic/holiday-world.git
cd holiday-world
npm install
npm run demo
```

#### 📱 Connecting a TV / Computer and Phones (Same Wi-Fi)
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

<details>
<summary><strong>📍 Full Route Directory</strong> (use <code>&lt;your-lan-ip&gt;</code> from phones/other devices; <code>localhost</code> works on the same computer only)</summary>

<br />

- **Clean Big Screen TV Mode (with QR code):** `http://<your-lan-ip>:3000/tv` *(or `http://localhost:3000/tv` on the host computer)*
- **Phone Controller & Character Studio:** `http://<your-lan-ip>:3000/join` *(use `http://localhost:3000/join` only when testing on the same computer)*
- **Desktop Stage:** `http://<your-lan-ip>:3000` *(or `http://localhost:3000` on the host computer)*
- **Games Room:** `http://<your-lan-ip>:3000/games`
- **Santa's Sketch & Guess:** `http://<your-lan-ip>:3000/sketch`
- **Community Christmas Tree:** `http://<your-lan-ip>:3000/tree`
- **Picture Book:** `http://<your-lan-ip>:3000/book`

</details>

**Isolated Demo Storage & Reset:** Demo Mode stores its state in its own isolated `./data-demo` folder (separate from real villages in `./data`) and refuses to overwrite any existing non-demo village. Need a fresh demo slate? Open **`⋯ More → 🔄 Reset Demo`** in the village dock (or run `npm run seed:demo -- --reset`).

> [!NOTE]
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

> [!IMPORTANT]
> API keys are always read server-side from environment variables and are **never** exposed to browser clients or URLs.

---

<a id="architecture"></a>
## 🏗️ Architecture Overview

### How Reusable 4-Pose Sprite Sheets Make Live Play Cost `$0.00`

Instead of calling an AI model every time a character moves, waves, dances, or throws a snowball, each resident uses **4 chroma-keyed transparent PNG poses** (`lib/chroma.js`) animated smoothly at 60 fps across all TVs and phones over WebSockets (`ws`):

<table align="center">
  <tr>
    <td align="center" width="25%">
      <img src="public/assets/demo/cast/barnaby/idle.png" height="110" alt="Idle Pose" /><br />
      <strong>1. <code>idle</code></strong><br /><sub>Standing &amp; strolling</sub>
    </td>
    <td align="center" width="25%">
      <img src="public/assets/demo/cast/barnaby/wave.png" height="110" alt="Wave Pose" /><br />
      <strong>2. <code>wave</code></strong><br /><sub>Live greetings &amp; arrivals</sub>
    </td>
    <td align="center" width="25%">
      <img src="public/assets/demo/cast/barnaby/dance.png" height="110" alt="Dance Pose" /><br />
      <strong>3. <code>dance</code></strong><br /><sub>Synchronized dance parties</sub>
    </td>
    <td align="center" width="25%">
      <img src="public/assets/demo/cast/barnaby/snowball.png" height="110" alt="Snowball Throw Pose" /><br />
      <strong>4. <code>snowball</code></strong><br /><sub>Phone-to-TV snowball battles</sub>
    </td>
  </tr>
</table>

**Result:** Throwing 500 snowballs, running 10 dance parties, and playing 20 rounds of Family Feud or Sketch & Guess costs **`$0.00`**.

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

For a deeper technical walkthrough, see **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

---

<a id="costs"></a>
## 💵 AI Providers, Models & Approximate Costs (Optional)

> **Pricing Snapshot: December 2026.** All figures below are **conservative estimates** used by Holiday World's built-in spending ledger (`lib/gift-pass.js`). Actual billing is determined by your own provider accounts and may change over time. **Zero calls are made in Demo Mode (`npm run demo`).**

### Built-In Spending Controls
- **Zero-Cost Demo Lock:** `DEMO_MODE=true` hard-blocks every paid AI route (`403`) at the server and library layer, even if provider keys are present in your shell.
- **Pre-Dispatch Reservation Ledger:** Every paid action synchronously reserves its estimated cost before calling an external API and reconciles or releases the reservation on completion or failure (`lib/gift-pass.js`).
- **Global Daily Hard Cap:** `DAILY_SPEND_CAP_USD` (default **`$15`**) is enforced across **every** paid action and **every** village — including the default host village (`holiday-village`) — regardless of tier quotas. Setting `0` pauses all paid AI; invalid values fail closed (`503`). All free multiplayer games, snowballs, dances, ornaments, and Picture Book viewing remain open.
- **Manual-Only Generation:** Browsing scenes, switching tabs, claiming characters, drawing, or viewing the Picture Book **never** triggers a paid call.
- **Disk-Cached Voice Clips:** ElevenLabs Feud and Sketch voice clips are cached atomically on disk with single-flight deduplication so multiple TVs and reconnects never double-bill.

<details>
<summary><strong>📊 Full Optional AI Provider &amp; Cost Estimate Table</strong></summary>

<br />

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

</details>

---

## 🛠️ Customizing Your World & Adding Games

Want to swap in your own hometown scenes, add new outfits, author custom Holiday Feud boards, or plug in a brand-new party game?
- **Scenes, Outfits, Props & Art Styles:** Edit `lib/catalog.js` and drop artwork in `public/assets/`.
- **Holiday Feud Boards:** Add categories and survey questions in `lib/feud-questions.js`.
- **Sketch & Guess Word Packs:** Add themed prompt packs in `lib/sketch-prompts.js`.
- **Games Room Modules:** Register new local or external games in `lib/games-registry.js`.

Read the full developer guide in **[docs/CUSTOMIZATION_AND_GAMES.md](docs/CUSTOMIZATION_AND_GAMES.md)**.

---

<a id="self-hosting"></a>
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

<details>
<summary><strong>🛟 Upgrading Older Docker Containers — Backing Up <code>/app/data</code> Before Replacing</strong></summary>

<br />

If you previously ran a Docker container with `DATA_DIR=./data` in `.env` (which wrote inside the container's `/app/data` directory instead of the mounted `/data` volume), back up `/app/data` **before** running `docker compose down` or recreating the container:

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

</details>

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
- **Bundled Asset Provenance:** Every bundled scene, outfit preview, hat, prop, Santa avatar, demo sprite, sample keepsake, music track, and SFX has been audited for zero personal data and zero EXIF/XMP/ID3 leaks. See **[docs/ASSETS_AND_LICENSING.md](docs/ASSETS_AND_LICENSING.md)** and **[docs/DEMO_DATA.md](docs/DEMO_DATA.md)**.

---

## 🧪 Running Checks & Tests

```bash
npm run check:syntax   # Validates syntax across all backend, frontend & script JS files
npm run check:privacy  # Scans for leaked secrets, private tokens & broken /assets/ links
npm test               # Runs 29 automated API, Demo, Isolation, Spend Cap, Games, Feud, Sketch, Tree & WS tests
```

---

## 🛟 Troubleshooting & Known Limitations

<details>
<summary><strong>Common Questions &amp; Fixes</strong></summary>

<br />

- **QR code points to `localhost` when guests scan on their phone:** Make sure your TV/computer and phones are on the same Wi-Fi, then open `http://<your-computer-lan-ip>:3000/tv` (printed at startup) on your TV/computer browser. Alternatively, pass `PUBLIC_URL=http://<your-computer-lan-ip>:3000` in your shell when starting `npm run demo` (since `npm run demo` skips `.env`), or set `PUBLIC_URL=http://<your-computer-lan-ip>:3000` (or your HTTPS domain) in `.env` for `npm start` / Docker and restart.
- **Audio doesn't auto-play on TV or iOS Safari:** Browsers block unmuted audio until the first user click/tap. Tap the music button (🎵) once on the TV or phone to unlock playback.
- **`sharp` install issues on uncommon architectures:** Ensure you are on Node `20.9+` or `22` (`node -v`) and run `npm rebuild sharp`, or use the provided `Dockerfile`.
- **AI button says Demo Mode / API key required:** Start with `npm start` (not `npm run demo`) and confirm `DEMO_MODE=false`, your provider key(s), and a valid `DAILY_SPEND_CAP_USD` in `.env`.
- **Storage Backend:** Uses atomic local JSON files + local disk media (`DATA_DIR`). Ideal for single-instance parties, family worlds, and small communities; not designed for multi-region horizontal clustering without swapping `lib/store.js` for a shared database + object store.
- **Voice Ornaments:** Recorded in-browser using `MediaRecorder` (`audio/webm` / `audio/mp4`); Safari/iOS requires HTTPS (or `localhost`) for microphone permissions.

</details>

---

## 📄 License & Attribution

<div align="center">

Released under the **[MIT License](LICENSE)** — Copyright © 2026 **[Alchemy Agentic](https://alchemyagentic.ai)**.  
See **[docs/ASSETS_AND_LICENSING.md](docs/ASSETS_AND_LICENSING.md)** for full bundled media provenance and third-party dependency licenses, and **[CONTRIBUTING.md](CONTRIBUTING.md)** to add your own scenes, outfits, or games.

</div>
