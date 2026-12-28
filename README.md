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

## Local Development & Tests

```bash
# Run the full unit, physics, reachability, audio, renderer & 32k-frame fuzz test suite
npm test

# Bundle into a single self-contained HTML file (dist/lantern-run.html)
npm run build
```

You can also open `dist/lantern-run.html` directly in any modern browser without a server.
