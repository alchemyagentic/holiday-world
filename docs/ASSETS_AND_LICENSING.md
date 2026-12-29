# Bundled Assets, Provenance & Licensing

This document records the provenance, privacy audit, and licensing of all code, bundled media assets, and third-party npm dependencies shipped in **Holiday World v2.0.0**.

---

## 1. Repository Code License

All original source code in this repository is licensed under the **[MIT License](../LICENSE)** — Copyright © 2026 **Alchemy Agentic**.

---

## 2. Bundled Media Asset Inventory (`public/assets/`)

Holiday World bundles **122 cleared, original media files** (`90` images + `32` audio clips, `~23 MB` total) under `public/assets/`, plus **6 documentation screenshots** under `docs/screenshots/`, so `npm run demo` runs locally with zero AI API keys:

| Path | Files | Formats | Provenance & Rights |
| :--- | :---: | :--- | :--- |
| `public/assets/scenes/` | 15 | `.jpg` | Original illustrated winter village and interior scenes created by Alchemy Agentic for Holiday World. Released under MIT. |
| `public/assets/maps/` | 1 | `.jpg` | Original illustrated village postcard map (`postcard-village-v2.jpg`). Released under MIT. |
| `public/assets/outfits/` | 9 | `.png` | Original headless holiday costume visual references for Character Studio. Released under MIT. |
| `public/assets/studio-previews/` | 21 | `.jpg` | Original fictional visual preview cards for Character Studio human outfits, pet looks, and art styles. Released under MIT. |
| `public/assets/hats/` | 6 | `.png` | Original holiday headwear overlay illustrations (`elf-cap.png`, `frosty-tophat.png`, `gold-crown.png`, `knit-beanie.png`, `rudolph-antlers.png`, `santa-hat.png`). Released under MIT. |
| `public/assets/props/` | 2 | `.png` | Original village prop sprites (`npc-frosty.png`, `santa-sleigh.png`). Released under MIT. |
| `public/assets/santa-avatar.jpg` | 1 | `.jpg` | Original miniature Santa concierge avatar for Ask Santa & village cards. Released under MIT. |
| `public/assets/demo/cast/` | 32 | `.png` | Original fictional demo miniature cast (`Barnaby`, `Clara`, `Pip`, `Mabel`, `Finn`, `Wally`, `Biscuit`, `Mochi` — 4 poses each: `idle`, `wave`, `dance`, `snowball`). Zero real people or pets. Released under MIT. |
| `public/assets/demo/keepsakes/` | 3 | `.jpg` | Original fictional demo holiday postcard scenes for the bundled Picture Book showcase. Released under MIT. |
| `public/assets/audio/music/` | 9 | `.mp3` | Original instrumental holiday loops (no personal vocals or copyrighted commercial recordings). Released under MIT. |
| `public/assets/audio/sfx/` | 23 | `.mp3` | Original holiday and game-show sound effects (snowball pop, bells, sleigh, Feud chimes/buzzers, hearth crackle). Released under MIT. |
| `docs/screenshots/` | 6 | `.png` | Documentation screenshots captured exclusively from the local fictional zero-key demo village. Released under MIT. |

> **Optional Browser CDNs:** All gameplay assets above are served directly from local disk (`public/assets/`). Display fonts (`Fraunces` / `Fredoka`) load optionally from Google Fonts (`public/css/theme.css`) and fall back cleanly to local system fonts when offline; the optional 3D `.glb` viewer (`@google/model-viewer`) is lazy-loaded from `unpkg.com` only when a user opens a generated 3D figurine (never fetched during Demo Mode).

### Explicitly Excluded Material
The following categories are **strictly excluded** from this public repository:
- Any real family, friend, or child photographs, likenesses, or derived character sprites.
- Any real family greetings, voice recordings, custom personal songs, or private Picture Book keepsakes.
- Any personal family locations, hometown maps, memorial records, passwords, invite codes, or private URLs.
- Any third-party brand marks, commercial characters, or proprietary cameo assets.
- Any code or assets from independently hosted private companion games.

### Binary Metadata Audit
All **128** bundled media files (`122` under `public/assets/` + `6` screenshots under `docs/screenshots/`) were verified before release:
- **Images (`96` total: `55 .png`, `41 .jpg`):** **0** EXIF blocks, **0** XMP blocks, **0** IPTC blocks, **0** JPEG `COM`/`APP` metadata segments, and **0** PNG `tEXt`/`iTXt`/`zTXt`/`eXIf` chunks.
- **Audio (`32 .mp3`):** Only generic `ffmpeg` encoder version tags (`Lavf60.16.100` / `Lavf63.1.102`); **0** artist, album, author, comment, or URL tags.

---

## 3. Third-Party npm Dependencies & Licenses

Holiday World uses **7 direct runtime dependencies** in `package.json`:

| Direct Package | Version Range | Locked Version | License | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `@fal-ai/client` | `^1.11.0` | `1.11.0` | MIT | Optional fal.ai image/video/3D client (unused in Demo Mode) |
| `express` | `^4.21.2` | `4.22.3` | MIT | HTTP server and REST API routing |
| `multer` | `^2.5.0` | `2.5.0` | MIT | Multipart upload handling with MIME and size validation |
| `qrcode` | `^1.5.4` | `1.5.4` | MIT | In-app QR code generation for phone joining |
| `sharp` | `^0.35.6` | `0.35.6` | Apache-2.0 | Server-side image resizing, chroma-keying, and sprite slicing (`libvips 8.18.8`) |
| `uuid` | `^11.0.5` | `11.1.1` | MIT | Unique ID generation for characters, ornaments, and rooms |
| `ws` | `^8.18.0` | `8.23.4` | MIT | Real-time WebSocket server for multiplayer sync |

### Transitive Dependency License & Security Audit (`package-lock.json`)
Across all **139** locked dependency entries (including platform-optional native prebuilds):
- **Production Security Audit (`npm audit --omit=dev`):** **0 vulnerabilities** (`0` critical, `0` high, `0` moderate, `0` low).
- **Permissive licenses:** `MIT` (95), `Apache-2.0` (14), `ISC` (11), `BSD-3-Clause` (1), `BSD-2-Clause` (1), `0BSD` (1).
- **Verified MIT (missing `license` field in upstream `package.json`):** `busboy@1.6.0` and `streamsearch@1.1.0` (both include full MIT `LICENSE` files in their published packages).
- **LGPL-3.0-or-later native prebuilds (`sharp` / `libvips`):** `sharp@0.35.6` dynamically loads prebuilt `@img/sharp-libvips-*` (`libvips 8.18.8`) binaries licensed under `LGPL-3.0-or-later` (10 entries, plus 4 dual `Apache-2.0 AND LGPL-3.0-or-later` wrappers). Standard npm installation dynamically loads these prebuilds as separate modules without statically linking them into Holiday World's MIT-licensed JavaScript source. If you redistribute compiled binary bundles, review `sharp`'s standard LGPL compliance guidance.
