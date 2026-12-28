# Lantern Run

A crisp, atmospheric 2D twilight precision platformer built with zero external dependencies (vanilla ES modules, Canvas 2D, and procedural Web Audio).

**Play live:** https://akash4333.github.io/lantern-run/

## Features

- **8 handcrafted levels** across distinct twilight & cosmic palettes:
  1. **Dawn Terrace** — warm peach & gold dawn
  2. **Windmill Bridge** — cerulean twilight
  3. **Amber Cavern** — indigo & amber glow
  4. **Sky Citadel** — starlit aurora dusk
  5. **Lantern Hollow** — mossy emerald & jade firefly forest
  6. **Frostspire Pass** — glacier blue & lilac alpine twilight
  7. **Crimson Belfry** — velvet dusk plum & coral-ember sunset
  8. **Starlight Sanctum** — midnight navy, gold & magenta aurora finale
- **Easy / Normal / Hard difficulty system** — tunes coyote time, jump & dash buffers, dash cooldown, crumbling speed, wisp/platform speeds, hazard hitbox forgiveness, par times, and checkpoints (disabled on Hard, rendered dormant in cold slate stone), with per-difficulty saved best times and lantern counts.
- **Responsive precision controls** — last-input-wins horizontal movement, turnaround boost, air dash (recharges on ground, bounce pads, and lanterns), dash buffer, jump apex hang-time, ceiling corner correction, horizontal dash ledge nudge, thumb-slide touch controls with optional haptics, and Gamepad API support.
- **Procedural Web Audio foley** — twilight ping-pong echo send bus, ascending pentatonic celesta lantern chimes, impact-scaled landings, footsteps, dash whoosh, bounce boing, crumbling stone crackle, harp/celesta clear arpeggios, mute toggle, and persisted SFX volume slider.

## Controls

| Action | Keys |
| --- | --- |
| Move | `A` / `D` or `←` / `→` |
| Jump | `Space`, `Z`, `W`, or `↑` |
| Dash | `Shift`, `X`, `K`, or `C` |
| Drop through one-way ledges | `S` or `↓` |
| Restart level | `R` |
| Pause / Resume | `P` or `Esc` |
| Mute / Unmute | `M` |

Touch controls appear automatically on mobile/coarse-pointer screens, and standard gamepads are supported automatically.

## Poki SDK v2 Integration

Lantern Run includes an adblock-safe `PokiAdapter` (`src/poki.js`) for Poki.com deployment:

- **Lifecycle hooks**: non-blocking `PokiSDK.init()`, one-time `gameLoadingFinished()`, and strict non-duplicate `gameplayStart()` / `gameplayStop()` across play, pause, death/respawn, clear, victory, blur, and tab switches.
- **Commercial breaks**: triggered on natural transitions back into gameplay (`Next Level`, `Replay Level`, `Play Again`, `Restart Level`, and re-entering levels from Title after the first play) — never on initial launch or right after a rewarded break.
- **Optional rewarded ads**:
  - **Unlock Next** (Title screen) — unlocks the next locked level.
  - **Lantern Shield** (Pause menu) — grants a protective ward that absorbs 1 spike or wisp hit.
  - **Skip Level** (Pause menu) — advances immediately to the next level.
- **Audio & input safety**: separate ad-mute state silences both dry and echo SFX during ad breaks without overwriting player mute/volume preferences, locks keyboard/touch/gamepad input while ads play, and degrades silently if `PokiSDK` is blocked or unavailable.

## Local Development & Tests

```bash
# Run the full unit, physics, reachability, audio, renderer, Poki & fuzz test suite
npm test

# Bundle into a single HTML file (dist/lantern-run.html)
npm run build
```

You can also open `dist/lantern-run.html` directly in any modern browser without a server.

