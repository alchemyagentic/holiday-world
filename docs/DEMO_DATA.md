# Bundled Demo Data (`npm run demo`)

When Holiday World starts in Zero-Key Demo Mode (`npm run demo` or `DEMO_MODE=true`), `lib/demo-seed.js` seeds a completely fictional, self-contained village (`holiday-village`) using only cleared original assets in `public/assets/`.

---

## 1. Fictional Demo Cast (8 Characters & Pets)

Every character below is **100% fictional** and uses 4 bundled transparent pose PNGs (`idle`, `wave`, `dance`, `snowball`) located in `public/assets/demo/cast/<id>/`:

| Character | Type | Height / Pet Size | Default Starting Area | Outfit & Style |
| :--- | :--- | :--- | :--- | :--- |
| **Barnaby** | Person | `5'10"` (`70 in`) | Gingerbread Lane Courtyard | Gingerbread Sweater (`mix`) |
| **Clara** | Person | `5'5"` (`65 in`) | Cozy Hearth Porch | Festive Holiday Gown (`ghibli-storybook`) |
| **Pip** | Person | `4'2"` (`50 in`, child) | Toy Workshop Steps | North Pole Elf (`rudolph`) |
| **Mabel** | Person | `5'7"` (`67 in`) | Alpine Chalet Porch | Cozy Holiday Pajamas (`plush-toy`) |
| **Finn** | Person | `5'9"` (`69 in`) | Starlight Frozen Pond | Ugly Christmas Sweater (`pixar-3d`) |
| **Wally** | Person | `6'0"` (`72 in`) | North Pole Express Tracks | Emerald Holiday Tux (`frosty`) |
| **Biscuit** | Pet | Small dog (`16 in`) | Gingerbread Lane | Gingerbread Pet Knit (`mix`) |
| **Mochi** | Pet | Medium dog (`23 in`) | Frozen Pond Edge | Santa Paws Coat (`plush-toy`) |

---

## 2. Bundled Sample Picture Book Keepsakes (3 Cards)

Located in `public/assets/demo/keepsakes/`:
1. **Greetings from Gingerbread Lane** (`sample-card-gingerbread-lane.jpg`)
2. **Fireside Cocoa at Alpine Chalet** (`sample-card-alpine-chalet.jpg`)
3. **Winter Night on Starlight Pond** (`sample-card-starlight-rink.jpg`)

Every seeded card carries `isDemoSample: true` so the Picture Book displays a clear **`🧪 Bundled Sample Keepsake (Zero-Cost Demo)`** badge and distinguishes bundled demo art from newly generated AI cards.

---

## 3. Starter Community Tree, Guestbook & Scavenger Hunt

- **Community Christmas Tree:** Seeded with 5 starter handcrafted ornaments from `Barnaby`, `Clara`, `Pip`, `Mabel`, and `Biscuit` (plus full interactive creation of new ornaments and optional browser-recorded voice notes).
- **Guestbook:** 3 welcoming notes from fictional residents.
- **Village Scavenger Hunt:** Ready across all 13 built-in scenes (26 hidden discoveries, 4 earned keepsakes, and tree-lighting finale at 10 discoveries), with 2 starter discoveries seeded so visitors immediately see how the passport works.
- **Party Games:**
  - **Holiday Family Feud:** 88 generic holiday survey boards across 6 festive categories (`Team Gingerbread` vs `Team Peppermint`).
  - **Santa's Sketch & Guess:** Built-in holiday drawing prompt bank across all 5 gameplay modes.

---

## 4. Isolated Demo Storage & Resetting the Demo Village

Demo Mode stores its state in an **isolated directory (`./data-demo` locally, or the `holiday_world_demo_data` Docker volume mounted at `/data-demo`)**, completely separate from real self-hosted villages in `./data`. The underlying seeder (`lib/demo-seed.js`) inspects disk state directly and **refuses to overwrite any existing non-demo or ambiguous village** — even when `--reset` / `force: true` is passed.

You can reset the demo village back to a clean initial state at any time without touching real village data:

- **In the UI:** Open **`⋯ More → 🔄 Reset Demo`** in the village dock (calls `POST /api/demo/reset` when `DEMO_MODE=true`).
- **From the CLI (operates on `./data-demo` by default):**
  ```bash
  npm run seed:demo -- --reset
  ```

> **Local-First & Optional CDN Note:** All demo scenes, characters, audio, and gameplay run 100% locally with zero AI or backend API calls (`$0.00`). Optional display web fonts (`Fraunces` / `Fredoka`) load from Google Fonts and degrade gracefully to local system fonts when offline; the optional 3D `.glb` viewer (`@google/model-viewer`) is lazy-loaded from `unpkg.com` only when viewing a generated 3D figurine (none are loaded in Demo Mode).
