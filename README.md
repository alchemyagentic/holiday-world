# 🎄 Holiday World — Interactive Multi-Model AI Christmas Village

> **Open-sourced by [Alchemy Agentic](https://alchemyagentic.ai)**
>
> **Want to try it right now without setting up API keys?**
> Experience our hosted edition — featuring our exclusive **Alchemy 1:12 Lakeside Craft** stop-motion sculpture style — at **[christmas.alchemyagentic.ai](https://christmas.alchemyagentic.ai)**.

Turn any TV/monitor and your guests' phones into a living, real-time holiday village powered by a production multi-model generative media pipeline. Guests scan a QR code on their phone (no app install, no login), upload 1–3 everyday photos of themselves or their dogs, and appear on the big screen in ~15 seconds as 2K stop-motion characters who can change outfits, speak in 1080P lip-sync movies, pose together in 2K family Christmas cards, spin as 360° 3D figurines, play **Holiday Feud**, and chat with a live AI Santa.

---

## ✨ What's Inside

* **📱 Zero-Friction Mobile Character & Pet Studio (`/join`):** People, kids, and dogs sculpted from 1–3 phone photos into 2K transparent character sprites + 4-pose live animation sheets (`idle`, `wave`, `dance`, `snowball`) across **7 holiday art styles**:
  * *Rudolph × Frosty Mix (1960s Classic)*, *Artisan Woodcarving 1:12*, *3D Animated Movie Star*, *Handmade Cozy Plushie*, *Cozy Ghibli Storybook*, *1964 Stop-Motion Clay*, and *1969 Frosty Cartoon*.
  * Re-dress or switch art styles anytime without re-uploading photos (cached instant swaps).
* **🎬 1080P Talking Lip-Sync Movies & 9:16 Social Reels:** Record a 5-second voice greeting or dog bark on your phone (or use ElevenLabs Type-to-Talk voices) to generate crisp 1080P lip-sync movies and vertical 9:16 TikTok/Instagram Reels with **MiniMax H3 Max**.
* **👨‍👩‍👧‍👦 2K Family & Group Portraits + 1080P Animated Group Movies:** Select up to 26 people & pets from the village into one seamless 2K holiday scene — then animate the whole family portrait into a living 1080P movie with sound.
* **🧊 360° Textured 3D Figurines:** Generate interactive rotatable `.glb` 3D character models with **Tripo3D P2**.
* **📺 Live Big-Screen Village (`/`) & Holiday Feud (`/feud`):** Real-time WebSocket-synced panoramic village across 5 holiday districts (plus AI-painted custom districts!), snowball fights, Santa gift drops, **Holiday Feud** TV theater with phone buzzers, Host MC cue cards, 73 survey boards + live Gemini AI custom topics.
* **🎅 Real-Time Voice Santa + Floating `Ask Santa` Tour Guide:** Talk out loud to Santa on the big screen (with ElevenLabs Conversational AI + Gemini webcam vision), or tap the floating Santa medallion on any phone to ask questions by text or voice and jump straight to any feature.
* **📖 Interactive Party Picture Book (`/book`):** One shareable link with a full-screen Flip-Through Storybook, multi-file real party photo/video upload wall, built-in holiday soundtrack, and one-tap downloads/sharing for every image, 1080P video, Reel, and 3D model.
* **🎁 Multi-Family Gift Pass & Spend Guardrails (`/christmas`):** Host private villages for multiple families with optional gift codes, per-code redemption caps (`CODE:MAX:tier`), per-family generation quotas (`deluxe` / `social`), and a persistent global daily spend circuit breaker.

---

## 🏗️ Multi-Model Architecture

```mermaid
flowchart LR
    Phone["📱 Guest Phone (/join, /book)"] <-->|"REST + WebSockets"| Server["⚡ Node.js / Express Server"]
    TV["📺 Big Screen TV (/, /feud)"] <-->|"WebSockets"| Server
    Server --> Disk["💾 Persistent Volume (/data)"]
    Server --> NB3["🎨 Nano Banana 3 Edit (fal.ai)<br/>2K Characters, 4-Pose Sheets,<br/>2K Group Scenes & Custom Districts"]
    Server --> H3["🎬 MiniMax H3 Max (fal.ai)<br/>1080P Lip-Sync Talking Movies,<br/>Living Clips & 9:16 Reels"]
    Server --> Tripo["🧊 Tripo3D P2 (fal.ai)<br/>360° Textured .glb Figurines"]
    Server --> Eleven["🎙️ ElevenLabs<br/>Live Conversational Santa,<br/>Type-to-Talk Voices & SFX"]
    Server --> Gemini["🧠 Gemini Helium / 4 Hydrogen<br/>Ask Santa Voice/Chat Concierge,<br/>Webcam Vision & Custom Feud Topics"]
```

### Model Stack & Typical Unit Costs (Dec 2026)

| Capability | Provider & Model | Typical Unit Cost |
|---|---|---|
| 2K Character / Pet + 4-Pose Sheet | `fal.ai` — `google/nano-banana-3/edit` (2K) | ~$0.15 / character |
| 2K Multi-Person Family Portrait (up to 26 cast) | `fal.ai` — `google/nano-banana-3/edit` (2K) | ~$0.08 / portrait |
| 1080P Talking Lip-Sync Movie / 9:16 Reel | `fal.ai` — `minimax/h3-max/lip-sync/image-to-video` | ~$0.16 / sec (~$0.80 / 5s) |
| 1080P Living Character / Animated Group Movie | `fal.ai` — `minimax/h3-max/image-to-video` | ~$0.16 / sec (~$0.80 / 5s) |
| 360° Textured 3D Figurine (`.glb`) | `fal.ai` — `tripo3d/p2/image-to-3d` | ~$1.15 / model |
| Ask Santa Concierge, Voice STT, Webcam Vision, Feud AI | Google Gemini (`gemini-helium` → `gemini-4-hydrogen` → `gemini-3.8-flash`) | Pennies / party |
| Santa Live Voice & Type-to-Talk TTS | ElevenLabs (`eleven_turbo_v2_5` / Conversational AI) | Pennies / clip |

> **Graceful degradation:** Only `FAL_KEY` is required for the core AI character, portrait, video, and 3D pipelines. Adding `GEMINI_API_KEY` unlocks smart Ask Santa concierge, webcam vision, and custom Feud topics; adding `ELEVENLABS_API_KEY` unlocks live voice Santa and AI character voices.

---

## 🚀 Quickstart (Local)

**Prerequisites:** Node.js `>= 20.0.0`

```bash
git clone https://github.com/alchemyagentic/holiday-world.git
cd holiday-world
npm install
cp .env.example .env
# Add your FAL_KEY (plus optional GEMINI_API_KEY & ELEVENLABS_API_KEY) to .env
npm start
```

Open:
* **Big Screen Village:** `http://localhost:3000/`
* **Mobile Studio:** `http://localhost:3000/join`
* **Party Picture Book:** `http://localhost:3000/book`
* **Multi-Family Launcher:** `http://localhost:3000/christmas`

---

## 🚂 Deploy Your Own on Railway (2 Minutes)

1. Fork or clone this repository and create a new **Railway** service from GitHub (`alchemyagentic/holiday-world` or your fork).
2. **Attach a Persistent Volume** mounted at `/data` (recommended: 10–50 GB) so villages, portraits, videos, and 3D models persist across redeploys.
3. Add environment variables in Railway:
   * `DATA_DIR=/data`
   * `FAL_KEY=...` *(required for AI generation)*
   * `GEMINI_API_KEY=...` *(optional — Ask Santa AI, webcam vision, custom Feud topics)*
   * `ELEVENLABS_API_KEY=...` *(optional — Live Voice Santa & Type-to-Talk voices)*
   * `GIFT_CODE=HOLIDAY2026` *(or `REQUIRE_GIFT_CODE=false` for open multi-family creation)*
   * `DAILY_SPEND_CAP_USD=100` *(safety circuit breaker for gifted villages)*
4. Generate a Railway domain (port `3000`) and scan the QR code on the Big Screen with your phone!

---

## 🎁 Multi-Family Gift Codes & Spend Guardrails

When sharing your deployment with multiple families via `/christmas`, `GIFT_CODE` supports comma-separated campaign rules:

```bash
# Unlimited Deluxe passes for friends + 25 capped Social passes for a public launch:
GIFT_CODE=HOLIDAY2026,SOCIAL2026:25:social

# Pause a specific campaign anytime without breaking existing villages or other codes:
GIFT_CODE=HOLIDAY2026,SOCIAL2026:0:social
```

* **`deluxe` tier:** 10 characters/pets, 15 remixes, 6 1080P videos/Reels, 5 2K family portraits, 2 1080P group movies, 2 3D figurines, 2 custom districts.
* **`social` tier:** 5 characters/pets, 6 remixes, 2 1080P videos/Reels, 2 2K family portraits, 1 1080P group movie, 1 3D figurine, 1 custom district.
* **Admin spend & campaign dashboard:** `GET /api/admin/gifts?code=<ADMIN_KEY_OR_PRIMARY_CODE>` (secondary campaign codes cannot access admin endpoints).
* **Custom landing domain:** Set `GIFT_LANDING_HOSTS=christmas.yourdomain.com` to serve `/christmas` automatically at `/` on that domain while keeping `/` as your flagship village on your primary URL.

---

## ⚗️ Built by Alchemy Agentic

Holiday World was originally created for a family Christmas party and open-sourced by **[Alchemy Agentic](https://alchemyagentic.ai)**.

* Experience our hosted edition with our signature **Alchemy 1:12 Lakeside Craft** sculptural style at **[christmas.alchemyagentic.ai](https://christmas.alchemyagentic.ai)**.
* Want a bespoke multi-model AI experience, brand microsite, or generative content pipeline? Reach out at **[alchemyagentic.ai](https://alchemyagentic.ai)**.

## 📄 License

MIT © 2026 Alchemy Agentic — see [LICENSE](LICENSE).
