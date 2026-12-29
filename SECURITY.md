# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability, credential leak, authorization bypass, or privacy issue in **Holiday World**, please **do not** open a public GitHub issue with exploit details.

Instead, report it privately via **GitHub Security Advisories** on the `alchemyagentic/holiday-world` repository ("Security" → "Report a vulnerability"), or reach out via the contact details at [alchemyagentic.ai](https://alchemyagentic.ai).

Please include:
- A clear description of the issue and affected route or module
- Steps to reproduce locally (without exposing private data)
- Suggested fix or mitigation, if you have one

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.

---

## Security & Privacy Architecture for Self-Hosters

When hosting Holiday World for your family, friends, or community, keep these safeguards in mind:

1. **Server-Side API Keys Only:** `FAL_KEY`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `ADMIN_KEY`, and `TOYBOX_INTEGRATION_SECRET` live strictly in server environment variables and are never serialized to browser clients or URLs.
2. **Fail-Closed `ADMIN_KEY` & `GIFT_CODE`:** Both `/admin` (`ADMIN_KEY`) and gift-code village redemption (`GIFT_CODE` when `REQUIRE_GIFT_CODE=true`) **fail closed (`503`)** with clear setup guidance when unconfigured — there are zero hardcoded fallback gift codes or default admin passwords. Generate a strong random `ADMIN_KEY` (`>= 24` characters) before exposing `/admin`.
3. **Optional Private Gathering Gate:** Set `FAMILY_GATE_PASSWORD` and `FAMILY_GATE_SLUG` to require a shared password before accessing HTML pages, API endpoints, WebSocket rooms, or media files for that village. Sessions use `HttpOnly`, `SameSite=Lax` cookies signed server-side (`lib/family-gate.js`).
4. **Spending Guardrails & Demo Data Isolation:** `DAILY_SPEND_CAP_USD` (default `$15`) is enforced globally across **all** paid actions and **all** villages — including the default host village — regardless of per-village quota exemptions (`0` pauses all paid AI; invalid values fail closed with `503`). Demo Mode (`DEMO_MODE=true`) hard-blocks all paid routes, runs in its own isolated `./data-demo` directory / `holiday_world_demo_data` Docker volume, and refuses to overwrite any existing non-demo or ambiguous village across startup, CLI, and HTTP reset paths.
5. **External Game Adapter Security:** `lib/toybox-launch.js` is disabled by default. When enabled, launch tokens use short-lived (<= 600 s) single-use compact HMAC-SHA256 signatures and never include passwords, cookies, admin keys, email addresses, or raw private photos.
6. **Temporary Source Photo Retention:** Uploaded source photos can be automatically purged by setting `ENABLE_RETENTION_CLEANUP=true` and `SOURCE_PHOTO_TTL_HOURS=24`. When calling fal.ai, Holiday World sends `X-Fal-Store-IO: 0` and short object lifecycle headers by default.
7. **Secret-Word Privacy in Games:** In Santa's Sketch & Guess (`lib/sketch-engine.js`), the active prompt word is delivered exclusively to the authorized drawing player's session (`/api/sketch/drawer-word`) and redacted from guessers, spectators, and Big Screen TV broadcasts until round reveal.
8. **Dependency Hygiene:** Holiday World v2.0.0 ships with patched `multer@2.5.0` and `sharp@0.35.6` (`libvips 8.18.8`) reporting `0` production advisories under `npm audit --omit=dev`. Keep Node.js (`>= 20.9.0`) and npm dependencies updated and run untrusted uploads behind standard reverse-proxy request-size limits (Holiday World enforces upload MIME, byte-size caps, and structured JSON `MulterError` responses).
