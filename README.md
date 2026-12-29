# Curling Clash

A complete, original browser curling game built for the make.fun curling bounty.

## Run

Open `index.html` in a desktop browser. No build step, server, CDN, network access, or external assets are required.

## How to play

- You play red; the AI plays blue.
- Each side throws 8 stones, alternating turns, for one complete end.
- Drag on the ice or use the sliders to set aim angle, delivery power, and curl.
- Press **Throw stone** or Enter to deliver.
- While your stone is sliding, hold **Sweep** or Space. Sweeping reduces friction, so the stone travels farther, and reduces curl so it runs straighter.
- Arrow keys adjust angle and power during aiming.
- Press **Restart end** at any time to start again.

## Rules implemented

- Alternating turns, 8 stones per team.
- Real curling end scoring: only the team with shot rock scores, receiving one point for each of its stones in the house closer than the opponent's best stone.
- Stones that stop before the hog line, cross the back line, or leave the sheet are removed.
- The AI reads the house and chooses draws, guards, freezes, and takeouts.
- A winner (or blank end) is declared after all 16 stones, with restart support.

## Physics

The game uses a custom Canvas physics simulation:

- Linear ice friction.
- Rotation-driven lateral curl that increases as the stone slows.
- Sweeping that dynamically lowers friction and curl.
- Equal-mass elastic stone-to-stone collisions with slight energy loss.
- Sub-stepped integration for stable high-speed impacts.
- A predicted delivery line using the same friction and curl model.

## Files

- `index.html` — page structure and controls
- `styles.css` — responsive desktop-first presentation
- `game.js` — game state, AI, physics, rendering, controls, and WebAudio sound effects

All artwork is drawn in code with Canvas/CSS. Sound effects are generated locally with WebAudio. The game works fully offline.
