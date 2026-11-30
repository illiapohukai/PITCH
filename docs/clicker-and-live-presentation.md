# Clicker and live presentation

How the pitch behaves on stage (MacBook, projector, unknown presentation clicker), how to test the
real clicker, and what to do when something goes wrong.

## 1. The only rule

**Every forward input = exactly one beat forward. Every back input = exactly one beat back.**

No ordinary key jumps a scene or a chapter. A scene changes only as a consequence of leaving its
last beat (forward) or its first beat (back). From the standby to the final line it is **21 presses**:

| Scene | Presses | What one press shows |
|---|---|---|
| 1 Hook | 3 | plan · drift · reveal („Ein Plan ist noch kein Fortschritt.") |
| 2 Problem | **1** | 44 % with label and source **and** the four disconnected tools (≈ 3 s sequence) |
| 3 Warum jetzt · These | **2** | ① 46,5 % + 81 % + CHE source · ② orbit **and** „Focus Mode+ verbindet Planung und Umsetzung." together (≈ 2.7 s) |
| 4 Produkt-Demo | 8 | create · generate · route · next · protect · launch · active · result |
| 5 Fortschritt | 3 | route · built · prove |
| 6 Markt · Modell | 3 | segment · compare · model |
| 7 Finaler Aufruf | **1** | Core, „Nicht die nächsten Features. / Die ersten echten Nutzer.", astronaut, QR code of the pilot WhatsApp group inside the Core (≈ 3 s, automatic) |

One accidental extra press is undone by one back press; the beat comes back in its exact settled
state (nothing has to be restarted).

## 2. Supported inputs

| Weiter (next beat) | Zurück (previous beat) |
|---|---|
| Space | Shift + Space |
| Enter | Backspace |
| → ArrowRight | ← ArrowLeft |
| ↓ ArrowDown | ↑ ArrowUp |
| PageDown | PageUp |
| MediaTrackNext (if the browser receives it) | MediaTrackPrevious (if the browser receives it) |
| touch: tap the right 60 % | touch: tap the left 40 % |
| primary mouse click — only with `&click=1` | right click — only with `&click=1` |

Utility keys (never navigate): **F** fullscreen · **P** pause/resume · **R** restart the current scene ·
T timer (Shift+T reset) · N notes · H help · E sources · Esc close overlays / leave fullscreen.
T, N, H, E do nothing in live and recording mode.

Ignored or blocked on stage (shown in the diagnostic): `b`, `.`, `w` (blackout buttons), Tab,
F5 / Shift+F5 (the „start slideshow" button of many clickers; would reload the page), Alt/Cmd + ←/→
(browser history). ⌘R still reloads on purpose (and the position is restored, section 4).

### Double activation

- Auto-repeat (`event.repeat`) never navigates: holding a button advances one beat, not ten.
- The same key again without a keyup within 500 ms counts as held.
- Any two navigation inputs closer than **260 ms** count as one press — keyboard, touch and click in
  any mix (a clicker that sends a key *and* a click moves one beat). About four deliberate presses
  per second still work.
- If a beat is still animating when forward arrives, it settles instantly and the next beat starts.

## 3. Testing the real clicker (do this as soon as you have it)

1. Start the local server (`python3 -m http.server 4173` in the repository root).
2. Open **http://localhost:4173/?mode=rehearsal&clickerTest=1** (Chrome or Safari on the MacBook).
3. Connect the clicker. Press **every button once**, slowly.
4. The „Pulttest" panel (top left) lists the last 20 inputs, newest first: `key`, `code`, repeat,
   modifiers, mouse button, the interpreted action and the time since the previous input.
5. Expected:
   - the forward button → one row „Nächster Beat";
   - the back button → one row „Vorheriger Beat";
   - one press = exactly one row with an action. A second row „Ignoriert · Doppelauslösung" means
     the clicker sends two events per press: harmless, the second is ignored.
6. Hold the forward button for two seconds: one „Nächster Beat", then „Ignoriert · gehalten".
7. If a button shows „Ignoriert · nicht belegt" or „Mausklick aus", note its `key` / `code`:
   - mouse-mode clicker → use `&click=1` on the live URL;
   - any other key → it can be mapped in `engine/input.js` (`FORWARD` / `BACK`).
8. „Protokoll leeren" clears the panel; „Präsentation von Anfang starten" (presenter overlay)
   returns to scene 1.

Nothing from the diagnostic is stored or sent; it lives in the tab's memory only and never appears
in live or recording mode.

Known clicker effects:
- A „stop slideshow" button usually sends **Esc**: every browser leaves fullscreen on Esc (this
  cannot be blocked). Press F again; the position is unchanged.
- macOS may route **media keys** to the system „Now Playing" instead of the browser; then they do
  nothing in the pitch (the diagnostic shows no row).

## 4. URLs and recovery

| Purpose | URL |
|---|---|
| Live stage | `http://localhost:4173/?mode=live` |
| Live, start clean | `http://localhost:4173/?mode=live&reset=1` |
| Live, resume in a new tab/window | `http://localhost:4173/?mode=live&resume=1` |
| Recording | `?mode=recording` (same clean stage) |
| Rehearsal | `?mode=rehearsal` |
| Clicker diagnostic | `?mode=rehearsal&clickerTest=1` |
| PDF preview (15 pages) | `?mode=pdf` · file: `node tools/export-pdf.js` |

After every press the position (scene, beat, mode, started, rehearsal clock, time) is written to
the tab's `sessionStorage` — nothing else, never sent anywhere, gone when the tab closes.

- **Accidental reload** (⌘R, browser restore) in live, recording or rehearsal mode: the last beat
  comes back in its settled final state. No earlier animation replays, no half-finished transition,
  pause is not restored.
- **Fresh open** of the URL: starts at the standby. Rehearsal says „Gespeicherte Position vorhanden".
- `resume=1`: restores the saved beat on any open. `reset=1`: clears it and starts at scene 1; the
  flag is then removed from the address bar, so a later accidental reload restores instead of wiping.
- Saved state older than 6 hours is ignored.

## 5. Fullscreen and browser safety

- **F** toggles fullscreen (Chrome, Edge, Safari incl. the prefixed API). After entering or leaving
  fullscreen, focus is returned to the presentation, so the next clicker press always lands.
- Esc closes overlays first, then leaves fullscreen; you are never trapped.
- On stage: no page scrolling (Space, PageDown, arrows), no Backspace history navigation, no text
  selection, no image drag, no long-press callout, no double-tap zoom, no pull-to-refresh.

## 6. MacBook recommendations

- Chrome (or Safari), current version, 100 % zoom, hardware acceleration on.
- Projector: mirror or extend; the 1920 × 1080 stage letterboxes in the scene colour at any size.
  Tested sizes: 1920 × 1080, 1600 × 900, 1440 × 900, 1366 × 768, 1512 × 982 @2×.
- Quality: Desktop High by default (full particles, Core canvas up to 2×). It steps down only if
  frames are really slow (< 25 fps for 2 s). `&quality=high` pins it.
- Close other tabs and apps; Do Not Disturb on; notifications off.
- Offline: run from the local server (this folder + `python3`). Once loaded, nothing is fetched; a
  hosted URL cannot be reloaded without internet.

## 7. Five-minute pre-stage test

1. Open the local URL `http://localhost:4173/?mode=rehearsal&clickerTest=1` (or the deployed URL).
2. Disconnect the internet (Wi-Fi off).
3. Reload (⌘R): the page loads, the presenter overlay shows the recovery line.
4. Clear the presentation state: „Präsentation von Anfang starten".
5. Enter fullscreen: **F**.
6. Clicker forward: one row „Nächster Beat", the hook plan appears.
7. Clicker back: one row „Vorheriger Beat", the standby returns.
8. Restart scene 1: forward once, then **R** — the plan assembles again.
9. Pause: **P** (overlay shows „Pausiert"), **P** again.
10. Confirm the final CTA: open `?mode=live&scene=7&beat=0` once, check „Die ersten echten Nutzer."
11. Close rehearsal overlays: switch to **`?mode=live&reset=1`**, press F.
12. Confirm the backup PDF is open in another window or desktop.

## 8. Emergency

| Situation | Action |
|---|---|
| One press too many | press back once |
| A scene looks wrong | **R** restarts the current scene |
| Page reloaded or browser restarted | it restores the last beat by itself; otherwise `?mode=live&resume=1` |
| Need to start over | `?mode=live&reset=1` |
| Clicker dead | keyboard: Space / → forward, ← back |
| Laptop or browser fails | the PDF fallback |

## 9. PDF fallback

`node tools/export-pdf.js` → `review/pdf/focus-mode-pitch-fallback.pdf` (a copy from this version
is in the repository): 15 pages of 16:9, one settled screen each (Hook ×3, Problem, Warum jetzt,
These, Demo ×6, Fortschritt, Markt, Finaler Aufruf with the QR code, clickable in the PDF). Every
page is a 2× image of the stage, so no viewer can turn glows or shadows into squares. Avoid
Chrome's own „Als PDF speichern" of `?mode=pdf` for the file you share: that vector export shows
glow patches and seams in Preview, Files or WhatsApp. The HTML presentation stays the primary
experience.

## 10. What was tested, and what was not

Automated (`node tools/live-test.js`, headless Chromium, synthetic and Playwright key events): every
forward key alone, every back key alone, mixed keys, duplicate and held events, touch and click
policy, determinism of every beat (forward animated, forward settled, backward, yo-yo, deep link),
recovery, fullscreen, pause, hidden tab, reduced motion, phone viewports at DPR 3, offline after
load, PDF page count, stress (100 operations, 20 full runs, 20 launch/result cycles) with DOM,
listener, animation, timeline, rAF, canvas and heap checks.

**Not** tested: the physical clicker, a real MacBook, Safari, a real phone, a real projector.
Run section 3 and section 7 with the real hardware before the pitch.
