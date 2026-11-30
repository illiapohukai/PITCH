# Focus Mode+ · Five-Minute Pitch Experience

A standalone, deterministic, cinematic HTML presentation for the five-minute pitch (German).
Concept: **From Plan to Orbit**. Seven scenes, **21 presenter presses**, product-native replicas of
the PWA, the Quick Focus → Cosmic Core transformation, live / recording / rehearsal / PDF modes.

No PWA runtime, storage, service worker, Worker, AI or Android code is used. Every asset is local;
playback makes no network request. The only thing written anywhere is the current position in this
browser tab's `sessionStorage` (for reload recovery).

Live-stage details (clicker, recovery, pre-stage test): **[docs/clicker-and-live-presentation.md](docs/clicker-and-live-presentation.md)**.

---

## 1. Run it

Serve this folder **on its own origin** (recommended for the stage and for recording):

```bash
python3 -m http.server 4173      # from the repository root
```

| Purpose | URL |
|---|---|
| **Live stage** (MacBook, projector, clicker) | http://localhost:4173/?mode=live |
| Recording (Loom, Meet, OBS) | http://localhost:4173/?mode=recording |
| Rehearsal (timer, cues, notes, recovery, quality) | http://localhost:4173/?mode=rehearsal |
| **Clicker diagnostic** (rehearsal only) | http://localhost:4173/?mode=rehearsal&clickerTest=1 |
| Resume the saved position of this tab | `?mode=live&resume=1` |
| Clear it and start at scene 1 | `?mode=live&reset=1` |
| PDF preview (the 15 PDF pages stacked) | http://localhost:4173/?mode=pdf |
| Review (clean stage, overlays on demand) | http://localhost:4173/ |
| Review deep link | `?scene=4&beat=5` (scene 1–7, beat from 0; `beat=-1` = standby) |
| Force reduced motion | `?motion=reduced` |
| Pin the rendering tier | `?quality=high` · `balanced` · `mobile` |
| Clicker in mouse mode | `&click=1` (primary click = next, right click = back) |
| Show the camera-safe outline | `?safe=show` (always shown in rehearsal) |

`live` and `recording` are identical clean stages: no overlay, no notes, no timer, no labels, no
diagnostics; the cursor hides after 1.5 s; T, N, H and E do nothing.

Opening `index.html` via `file://` works as an emergency fallback, but Chrome blocks local fonts
there (CORS), so Inter falls back to a system font. Use the local server.

## 2. Controls (one mental model)

**Forward = exactly one beat forward. Back = exactly one beat back.** No ordinary key skips a scene
or a chapter. A scene changes only after its last beat (forward) or before its first beat (back).

| Input | Action |
|---|---|
| **Weiter:** Space · Enter · → · ↓ · PageDown · MediaTrackNext | next beat |
| **Zurück:** Shift+Space · Backspace · ← · ↑ · PageUp · MediaTrackPrevious | previous beat (settled, no animation) |
| Touch (review on a phone/tablet) | tap the right 60 % = next, the left 40 % = back |
| Mouse | ignored unless `&click=1` |
| R | restart the current scene |
| F | fullscreen on/off |
| P | pause / resume every animation (timeline, canvas, CSS) |
| T | rehearsal timer overlay (Shift + T resets the timer) |
| N / H / E | speaker notes / controls help / evidence appendix (rehearsal and review only) |
| Esc | close overlays, then leave fullscreen |

Double-activation protection: auto-repeat never navigates (holding a button cannot rush the pitch),
a second keydown of the same key without a keyup within 500 ms counts as held, and any two
navigation inputs closer than **260 ms** (keyboard, touch, click in any mix) count as one press.
If a beat is still animating when the next press arrives, it settles to its exact final state and
the next beat starts cleanly. Browser defaults are blocked on stage: no scrolling, no Backspace
history navigation, no focused-button activation, no Tab focus movement, no F5 reload (the
„start slideshow" button of many clickers), no Alt/Cmd + ←/→ history, no text selection, drag,
long-press callout, double-tap zoom or pull-to-refresh.

## 3. The seven scenes · 21 presses

| # | Scene | Presses (beats) | Target end | Content |
|---|---|---|---|---|
| 1 | Hook | standby → plan → drift → reveal (3) | 0:35 | 18-step AI plan assembles, separates out of sequence, a calendar fragment fails to connect, a notification crosses the route, the route breaks. „Ein Plan ist noch kein Fortschritt." PLANUNG \| UMSETZUNG, astronaut at the gap. |
| 2 | Problem | stat (**1**) | 1:04 | **One press**: 44 % (JIM-Studie 2025) with label and source, ten learner markers hit by a phone-shaped interruption, and in the same sequence the four disconnected tool fragments (KI-Chat, Kalender, To-do, Fokus-Timer), broken links and „Vier Werkzeuge. Kein gemeinsamer Plan." (≈ 3 s). |
| 3 | Why now · thesis | stat → thesis (**2**) | 1:28 | Press 1: 46,5 % daily and 81 % weekly with the full CHE label, source and limitation. Press 2, one synchronized sequence (≈ 2.7 s): the fragments become Mission, goal and next step, the timer ring becomes the orbit Ziel → Mission → Fokus → Feedback → Anpassung, a compact Core forms, and on the left „Focus Mode+ verbindet Planung und Umsetzung." with the compact source line. |
| 4 | Product demo | create → generate → route → next → protect → launch → active → result (8) | 2:38 | See section 4. |
| 5 | Progress · validation | route → built → prove (3) | 3:28 | Schulprojekt → PWA → AI Missions → Android Foundation → Pilot (outlined); GEBAUT vs. NOCH ZU BEWEISEN; validation values or neutral copy. |
| 6 | Market · model | segment → compare → model (3) | 4:08 | 2,9 Mio. (Destatis) as broad context only, first target group; separated category domains vs. the connected workflow; Free / Pro with three labelled price hypotheses. |
| 7 | Final CTA | close (**1**) | 4:24 | **One press**: dark stage, the Cosmic Core forms as the portal, „Nächster Schritt · Android-Pilot", „Nicht die nächsten Features. / Die ersten echten Nutzer.", the astronaut floats in and the pilot **QR code** (WhatsApp group) appears inside the Core (≈ 3 s, automatic). No pilot percentages, no user count, no pilot duration. |

Scene 1 loads in **standby** (cream stage, wordmark, astronaut): introduce yourself, then press
forward. Total target ≈ 4:24 (rehearsal markers 0:35, 1:04, 1:28, 2:38, 3:28, 4:08, 4:24), at
least 30 s of safety below 5:00. Scenes never advance automatically.

## 4. Product demo (scene 4)

1. **create** – goal „Mathe-Klausur vorbereiten", deadline „Do, 27. November" and a worksheet float
   in separately, then assemble into the Mission creation screen inside a temporary phone outline.
2. **generate** – the approved pixel operator works at the terminal (PWA frames); the planet success
   plays once. Copy is the PWA's own („Deine Mission entsteht" → „Deine Mission ist bereit").
3. **route** – the phone dissolves; the four generation dots fly out and become the Mission route
   (Grundlagen prüfen ✓ · Lineare Funktionen verstehen · Übungsaufgaben lösen · Probeklausur
   bearbeiten · Klausur flag). The next step is highlighted.
4. **next** – the route recedes; „Lineare Funktionen üben · 25:00" comes forward.
5. **protect** – generic app categories are selected („Was lenkt dich ab?", „Geschützter Fokus ·
   vorbereitet"), with the honest note that the protective effect is tested in the pilot.
6. **launch** – Quick Focus setup (PWA dial geometry), then the transformation (≈ 5 s, auto):
   orbit charge → matter spirals inward → the light track dissolves → a compact dark sphere forms
   under the digits → the cream stage darkens outward from the centre → the sphere grows into the
   Cosmic Core → orbits, dust and stars form. The timer digits never move; they are real HTML.
7. **active** – „Fokus-Sitzung · Lineare Funktionen üben", „Fokus-Schutz aktiv", live countdown.
8. **result** – „Abgeschlossen"; the Core contracts into the step-2 node, the step completes, step 3
   becomes „Nächster Schritt", the Mission advances to „2 von 4", a line returns to the plan:
   „Ergebnis fließt in den weiteren Plan ein."

All demo data are fixtures inside the scene file. No API, no AI, no storage, no network.

## 5. Reliability model

- **One state authority** (`engine/presentation-controller.js`): scene index, beat index,
  transition generation, paused, started. Input, overlays, URL handling and recovery only read
  `snapshot()` and call `next()` / `prev()`.
- **Generation guard**: every navigation increments a generation; scheduled steps and tweens of an
  abandoned beat can never touch the screen.
- **Backward = reconstruction**, never frame-by-frame reversal: timeline cancelled, sub-step classes
  cleared and rebuilt (`steps` per scene), canvases re-set, stable final state of the target beat.
- **Settle before advance**: a running beat (timeline jobs or CSS transitions) is brought to its
  final state before the next beat starts, also before a scene is left forward.
- **Hidden tab**: a running beat is settled when the tab hides; the clock resyncs when it returns.
- **Recovery** (`engine/recovery.js`, `sessionStorage` only): a reload in live, recording or
  rehearsal mode restores the last beat in its settled state; a fresh open starts at the standby;
  `resume=1` restores on any open; `reset=1` clears (and is removed from the address bar so a later
  accidental reload restores instead of wiping). State older than 6 h is ignored; pause is never
  restored. Rehearsal shows the recovery state and offers „Präsentation von Anfang starten".

## 6. Performance and quality tiers

`engine/quality.js` changes only decorative cost, never content, timing, beats or controls.

| Tier | When | Canvas backing cap | Dust particles | Core redraw |
|---|---|---|---|---|
| Desktop High | default on laptops/desktops (MacBook stage) | 2× (small scene-3 Core 2×) | 100 % | every frame |
| Balanced | device reports ≤ 2 GB memory, or one step down | 1.5× | 80 % | every frame |
| Mobile Safe | touch-first device (coarse pointer, no hover), or two steps down | 1× (small Core 1.5×) | 55 % | ≤ ~30 fps |

- Canvas backing = the device pixels the canvas really covers (stage scale × devicePixelRatio),
  capped by the tier, never below 0.5×, quantized to 0.25 steps (a mobile URL bar never
  re-allocates a canvas). A phone in portrait gets a 1440 × 810 Core canvas instead of 1920 × 1080.
- Sustained slow frames (> 40 ms average over 2 s while a canvas loop runs) step the tier down once
  per 6 s; it never steps up during a run; a new resolution applies at the next scene entry.
  `?quality=…` pins a tier. Only `pointer`/`hover` media queries and `navigator.deviceMemory` are
  read; nothing is stored or sent.
- Only the active scene runs anything. On unmount a scene's timeline scope and loops are cancelled
  and its large canvas buffers are released; the baked sphere sprites and the low-resolution
  deep-field haze stay cached. They are baked once on the standby screen, so a scene entry during the
  pitch only allocates and draws (no long task inside a crossfade).
- Assets: the current and next scene's images are decoded ahead of their beats; 2.5 s after the start
  the few later files are fetched without decoding, so a dropped connection on a hosted URL cannot
  blank a beat. Review screenshots are never loaded at runtime.

## 7. PDF (`node tools/export-pdf.js`)

The PDF has **15 pages**, one settled state per page, exactly the screens of the pitch:

| Page | Scene · beat | Page | Scene · beat |
|---|---|---|---|
| 1 | Hook · KI-Lernplan (18 Schritte) | 9 | Demo · Mission-Route |
| 2 | Hook · Plan zerfällt | 10 | Demo · Nächster Schritt |
| 3 | Hook · Ein Plan ist noch kein Fortschritt | 11 | Demo · Fokus-Schutz |
| 4 | Problem · 44 % + vier Werkzeuge | 12 | Demo · Aktiver Fokus im Core (25:00) |
| 5 | Warum jetzt · 46,5 % / 81 % | 13 | Fortschritt · Gebaut / Noch zu beweisen |
| 6 | These · Focus Mode+ verbindet … | 14 | Markt · 2,9 Mio., Vergleich, Free / Pro |
| 7 | Demo · Mission erstellen | 15 | Finaler Aufruf · QR-Code (WhatsApp-Gruppe) im Core |
| 8 | Demo · Deine Mission ist bereit | | |

Which beats go into the PDF is declared per scene (`pdfBeats` in `scenes/*.js`); `?mode=pdf`
renders all of them stacked (a scene with several PDF beats is built once per page).

```bash
node tools/export-pdf.js        # → review/pdf/focus-mode-pitch-fallback.pdf (15 pages, ≈ 6 MB)
```

The exporter renders `?mode=pdf` in Chromium at 2× (3840 × 2160 per page), screenshots every
page and writes a PDF that contains **only one full-bleed image per page** (16:9, 1440 × 810 pt)
plus a clickable link over the QR code on page 15. It does not use Chrome's „Als PDF speichern":
that vector path turns CSS glows (`drop-shadow`, blurred `box-shadow`) and the Core canvases into
separate soft-masked patches, which iOS/macOS Preview, Files, WhatsApp and others draw as visible
glowing squares and seams. With images there is nothing a viewer can draw differently. (Text in
the PDF is therefore not selectable; the HTML presentation stays the primary experience.)

Before committing a new PDF, look at every page (`node tools/review.js` writes 1× previews to
`review/pdf/page-1.jpg … page-15.jpg` and adds them to the contact sheet) and decode the QR on
page 15 with a phone.

## 8. Content configuration (single file)

`data/pitch-content.js` holds every research, validation, business-model and closing value. Scenes
read only from it.

- Research: `problemStatistic*`, `aiDaily*`, `aiWeekly*`, `aiStatistic*`, `addressableSegment*`.
- Validation: `interviewCount`, `pilotSignups`, `validationQuote`, `validationQuoteAuthor`.
- Model: `freeDefinition`, `proDefinition`, `priceHypotheses`, `priceHypothesesUnit`.
- Progress: `progressRoute`, `built.pwa`, `built.android`, `buildFact`, `toProve`.
- Final CTA: `closingKicker`, `closingLineA`, `closingLineB`; pilot QR: `pilotQrUrl` (the WhatsApp
  group invite), `pilotQrAsset` (`assets/pilot-qr.svg`, `''` hides the card), `pilotQrCaption`.
  After changing the URL run `python3 tools/make-qr.py` (needs `pip install segno`; offline) to
  regenerate the SVG; `tools/live-test.js` checks that the asset matches the URL. There is
  deliberately no pilot size, no pilot duration and no pilot target on stage.
- Camera area: `cameraSafeArea`.

**Placeholders.** A value written as `[TOKEN]` is unresolved and never rendered in any mode. While
`interviewCount`, `pilotSignups` and `validationQuote` are unresolved, scene 5 shows the neutral
copy „Pilot vorbereitet" and „Messbare Hypothesen definiert". Rehearsal mode lists every unresolved
token.

## 9. Speaker notes and sources

- `data/speaker-notes.js` – concise German notes per beat: spoken line, key sentence, limitation,
  source reminder, pronunciation and the scene's target end time (≈ 477 spoken words; per scene:
  60 · 48 · 56 · 132 · 85 · 76 · 20). Cues match the presses: scene 2 one press, scene 3 two,
  scene 7 one.
- `data/sources.js` – source registry with population, sample, meaning and limitations of each
  approved figure; the evidence appendix (key E, rehearsal and review only).

Approved evidence used: JIM-Studie 2025 (44 %, 12–19 Jahre, n = 1.200, Selbstauskunft);
CHE DatenCHECK 9/2026 (46,5 % daily, 81 % at least weekly, 28.584 gültige Angaben, mainly economics,
law and related fields); Destatis Wintersemester 2024/25 (2,9 Mio. Studierende, broad segment
only). No revenue projection, MRR scenario or conversion assumption is used anywhere.

## 10. Live safety checklist

**Before leaving home**
- local offline copy available (this folder + `python3`);
- public URL available (if deployed);
- PDF fallback available (exported per section 7, on the desktop);
- MacBook charged; charger packed; clicker battery checked;
- Screen Mirroring prompts and notifications disabled; Do Not Disturb enabled;
- browser updated;
- presentation tested offline (`?mode=live` from the local server, Wi-Fi off).

**At the venue**
- connect the projector; confirm 16:9 scaling (mirror or extend, letterbox colour follows the scene);
- open `?mode=rehearsal&clickerTest=1`; press every clicker button once; verify forward and back;
- open `?mode=live&reset=1`; enter fullscreen (F);
- keep the PDF open in another desktop or window; keep the local server running;
- close unrelated applications.

**Emergency**
- `R` restarts the current scene;
- reload (⌘R) restores the last completed beat (`?mode=live&resume=1` also works in a new tab);
- `?mode=live&reset=1` starts from scene 1;
- the PDF remains the final fallback.

## 11. Recording checklist

1. Close other apps, turn on Do Not Disturb, hide the bookmarks bar.
2. Start the server (section 1). Load `?mode=rehearsal` once and run through.
3. Open `http://localhost:4173/?mode=recording&reset=1` in Chrome or Edge at 100 % zoom; press **F**.
4. Screen 1920 × 1080 (1366 × 768 also works; the stage scales and letterboxes in the scene's
   background colour).
5. Camera bubble: **top right**. The stage keeps a 320 × 220 px area there free of headlines,
   statistics, sources, demo actions and the CTA.
6. The cursor hides after 1.5 s without movement. Press forward to start after your introduction.

## 12. Hosting (GitHub Pages)

The pitch is a plain static folder with relative paths, so GitHub Pages can serve it from this
repository as a review/backup URL. Offline use always needs the local server or a local copy: a
hosted URL cannot be reloaded without internet.

## 13. Review and QA

```bash
node tools/live-test.js          # clicker matrix, back navigation, determinism, recovery, stress → review/live-test-report.json
node tools/live-test.js --quick  # same without the long stress block
node tools/review.js             # screenshots + contact sheet + stage audits → review/
node tools/review.js --quick     # audits only
node tools/perf.js               # frame pacing per segment, long tasks, heap → review/performance-report.json
node tools/export-pdf.js         # PDF (15 raster pages, QR link) → review/pdf/focus-mode-pitch-fallback.pdf
python3 tools/make-qr.py         # regenerate assets/pilot-qr.svg from pilotQrUrl (pip install segno)
```

Requires Node and Playwright with Chromium. Every tool serves this folder on 127.0.0.1 and never
contacts another host. `review/contact-sheet.jpg` shows every scene state at 1920 × 1080 plus
1366 × 768, reduced motion, rehearsal/clicker overlays, mobile (844 × 390 @3×) and all PDF pages.

## 14. Assets and provenance

| Asset | Source |
|---|---|
| `assets/operator/orbit-standing.png` | The approved standing astronaut. Background keyed out by a flood fill from the image border (only the flat background colour), 2 × 2 area average, 1-bit alpha, palette snap. Not redrawn, not split, no new poses. Original: `assets/operator/source/orbit-standing-source.jpg`; details in `orbit-standing.json`. Rendered with `image-rendering: pixelated` at exact 1/3 or 1/2 size. Animation: whole-sprite translation (2–4 px), up to 1.5° rotation, opacity, shadow and light only. |
| `assets/operator/mission-operator-*.png`, `.json` | Copied from the PWA (`assets/operator/`), frames from the approved source video. |
| `assets/fonts/inter/` | Inter variable (latin, latin-ext), copied from the PWA. SIL Open Font License (`LICENSE.txt`). |
| `assets/pilot-qr.svg` | QR code of the pilot WhatsApp group (`pilotQrUrl`), generated with `tools/make-qr.py` (segno, version 4, error correction M, 4-module quiet zone). Shown at 288 px (7 px per module) inside the scene-7 Core. |
| `components/icons.js` | Icon geometry extracted from the PWA's vendored Lucide build. ISC (`components/LICENSE-lucide.txt`). |
| `components/focus-core.js` | Pitch-only port of the PWA Cosmic Core model: seeded noise, lit sphere with the timer readability hollow, atmosphere, the five asymmetric orbits with front/rear depth, dust, inner stars, deep field; plus inflow, seed, growth and contraction parameters; layout caching, buffer release, frame pacing and particle share for the quality tiers. Static frames (PDF, reduced motion) draw each orbit's front/rear change as a soft depth crossfade (no brightness step or seam at the orbit horizon); the animated stage keeps the cheaper hard split, so frame pacing is unchanged. |

Visual tokens (`styles/tokens.css`) are copied from the PWA: cream `#F6F1E7`, surface `#FCF9F4`,
graphite `#1D1A17`, violet `#6D28D9`, aubergine `#25162B`, green `#16A34A`, the Mission identity
themes, the dial gradient and the Focus-screen space gradient.

## 15. Structure

```
├── index.html              stage, seven scene sections, ordered classic scripts
├── pitch.js                bootstrap (font, recovery decision, start)
├── data/                   pitch-content.js · speaker-notes.js · sources.js
├── engine/                 timeline.js (single pausable clock) · modes.js · quality.js ·
│                           presentation-controller.js · recovery.js · rehearsal.js · input.js
├── components/             dom.js · icons.js · product.js (replicas) · focus-core.js · operator.js
├── scenes/                 scene-01-hook.js … scene-07-pilot.js
├── styles/                 tokens.css · engine.css (incl. PDF print) · components.css · scenes.css
├── assets/                 fonts/ · operator/ · pilot-qr.svg
├── docs/                   clicker-and-live-presentation.md
├── tools/                  serve.js · live-test.js · review.js · perf.js · export-pdf.js · make-qr.py
└── review/                 screenshots, PDF pages, contact sheet, test and performance reports
```

No build step, no framework, no package.json, no CDN. Motion: one rAF timeline (play time stops
while paused), CSS transitions driven by cumulative beat classes, Canvas only for the Core.

## 16. Troubleshooting

| Symptom | Fix |
|---|---|
| Wrong font / blocky layout | You opened `file://`. Use the local server. |
| A press does nothing | Pressed within 260 ms of the previous press (counted as one). Press again. |
| Clicker does nothing at all | Run `?mode=rehearsal&clickerTest=1` and read what the clicker sends. Mouse-mode clickers need `&click=1`. |
| Fullscreen left by itself | The clicker's „stop slideshow" button sends Esc; browsers always leave fullscreen on Esc. Press F again. |
| Sequence looks half-finished | Impossible by design (beats settle); press R to replay the scene. |
| Everything frozen | Animation is paused: press P (rehearsal shows „Pausiert"); any forward press also resumes. |
| Overlays don't open | Live and recording disable them; use `?mode=rehearsal`. |
| Started at the wrong place after reload | Expected: reload restores. `?mode=live&reset=1` starts at scene 1. |
| Choppy Core on a weak laptop | Close other tabs, Chrome/Edge/Safari with hardware acceleration; `?quality=balanced` pins a lighter tier. |

## 17. Honest limitations

- The demo is a deterministic replica with fixtures; it shows the product flow, not a live run.
- Android app selection is implemented; the protective effect has not been validated on physical
  devices. The pitch says so.
- All automated timing, stress and clicker tests ran in headless Chromium (software rendering) with
  synthetic key events. They were **not** run on a MacBook, on Safari, on a real phone or with the
  real clicker. The physical clicker must be checked with the diagnostic mode before going on stage.
- Validation values are not supplied yet; the stage shows neutral copy.
