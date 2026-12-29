# Customizing Holiday World & Adding Games

Holiday World is built to be forked, re-themed, and extended. You can customize scenes, outfits, music, trivia boards, drawing word packs, or add whole new multiplayer games without touching the core WebSocket plumbing.

---

## 1. Adding a Custom Village Location or Interior

Locations and interiors live in `lib/catalog.js` (`DISTRICTS` and `INTERIORS`) and use 16:9 illustrated background plates in `public/assets/scenes/`.

1. Add a 16:9 JPG plate (recommended `1920×1080` or `1600×900`, stripped of EXIF metadata) to `public/assets/scenes/my-new-spot.jpg`.
2. Register the scene in `lib/catalog.js`:
   - Give it a unique `id`, `name`, `icon`, `bg: '/assets/scenes/my-new-spot.jpg'`, `musicTrack`, and ground `walkBounds` / `zones` so characters stand on the floor with accurate perspective scaling.
   - Optionally attach a pin position on the illustrated map (`mapPin: { x, y }`).
3. Optionally add a matching ambient track in `public/assets/audio/music/` and reference it in `public/js/audio.js`.
4. Run `npm run check:privacy` to verify every `/assets/...` reference resolves on disk.

---

## 2. Adding Outfits, Props, or Art Styles

In `lib/catalog.js`:
- **Human outfits:** `OUTFITS`
- **Pet outfits:** `PET_OUTFITS`
- **Props:** `PROPS` & `PET_PROPS`
- **Art styles:** `ART_STYLES`

Add a visual preview thumbnail (`public/assets/studio-previews/<id>.jpg`) and point the catalog entry's `previewImage` to `/assets/studio-previews/<id>.jpg` so Character Studio shows an instant visual tile with zero placeholders.

---

## 3. Adding Holiday Feud Question Boards

Survey boards live in `lib/feud-questions.js` (`QUESTION_BANK`). Each board follows this shape:

```js
{
  id: 'custom-cozy-01',
  category: 'traditions',
  prompt: 'Name something people always forget until Christmas Eve.',
  answers: [
    { text: 'Scotch tape', points: 36, aliases: ['tape', 'wrapping tape'] },
    { text: 'Batteries', points: 28, aliases: ['aa batteries', 'aaa batteries'] },
    { text: 'Gift wrap', points: 18, aliases: ['wrapping paper', 'gift bags'] },
    { text: 'Stocking stuffers', points: 10, aliases: ['candy', 'small gifts'] },
    { text: 'Gift tags', points: 8, aliases: ['ribbons', 'bows', 'cards'] },
  ],
}
```

Include generous `aliases` so players on phones get instant matches even in Zero-Key Demo Mode (without Gemini semantic judging).

---

## 4. Adding Sketch & Guess Word Packs

Drawing prompts live in `lib/sketch-prompts.js` (`PROMPT_PACKS`). Add a new pack with `id`, `name`, `emoji`, and an array of `{ word, difficulty, category, hints }` entries — it automatically appears in the Sketch & Guess lobby.

---

## 5. Adding a New Built-In Game to the Games Room

Holiday World's Games Room (`lib/games-registry.js` + `public/js/games-room.js`) discovers and displays every registered game with live player counts, join/watch buttons, and universal return navigation.

### Step-by-Step Checklist
1. **Create your server-side game engine** in `lib/<my-game>-engine.js`:
   - Keep state keyed per village `slug`.
   - Emit real-time updates through the shared WebSocket broadcaster (`broadcast(slug, { type: 'mygame:state', ... })`).
   - Expose a lightweight summary helper (`getLiveSummary(slug)`) returning `{ active, phase, playerCount, label }`.
2. **Mount routes** in `lib/<my-game>-routes.js` (or `server.js`) under `/api/v/:slug/<my-game>/...` and a page route `/v/:slug/<my-game>` (plus default-village shortcut `/<my-game>`).
3. **Register the game card** in `lib/games-registry.js`:
   - Provide `id`, `title`, `subtitle`, `emoji`, `playersLabel`, `soloSupported`, `tvOptional`, `crossHousehold`, `howToPlay`, `href`, and live status hook.
4. **Add Universal Game Navigation** on your page:
   - Include visible **← Games** (`/v/:slug/games`) and **← Village** (`/v/:slug`) links pinned outside any horizontally scrolling toolbar.
   - Ensure leaving the screen on one player's phone leaves personally without ending an active game for everyone else.
5. **Respect Zero-Key Demo Mode:**
   - Check `compliance.isDemoMode()` before calling any paid AI provider and degrade cleanly to local rules when API keys are absent.
6. **Add tests** in `test/` and run `npm run check:syntax && npm run check:privacy && npm test`.

---

## 6. Connecting an Independent External Companion Game (Optional)

If you want to host a separate 3D or Unity/Three.js companion game on its own domain and launch players seamlessly from the Games Room, Holiday World ships a ready-to-use signed launch adapter in `lib/toybox-launch.js`:

1. Set the three environment variables in `.env`:
   ```env
   TOYBOX_LAUNCH_ENABLED=true
   TOYBOX_APP_URL=https://your-companion-game.example
   TOYBOX_INTEGRATION_SECRET=replace-with-at-least-24-random-characters
   ```
2. On your companion game server, verify the compact 2-part HMAC-SHA256 launch token (`<bodyB64Url>.<sigB64Url>`) on `GET /launch?token=...`:
   - Verify HMAC-SHA256 of `bodyB64Url` using `TOYBOX_INTEGRATION_SECRET`.
   - Validate `iss === 'christmas-world'`, `exp > now`, `exp - iat <= 600`, and single-use `jti`.
   - Honor `returnUrl` (only allow verified HTTPS/localhost origins) to render a **Return to Holiday World** button.
3. Optionally implement `POST /api/integration/rooms` and `GET /api/integration/presence?familyWorldId=<slug>` verifying `X-Integration-Timestamp` + `X-Integration-Signature` (`HMAC-SHA256(METHOD:ORIGINAL_URL:TIMESTAMP)`) so the Games Room shows live player counts strictly scoped to each village.
