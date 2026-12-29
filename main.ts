// Curling Clash — make.fun bounty entry point.
//
// The game is a dependency-free browser game: open index.html and it loads
// styles.css + game.js directly (no build step, no CDN, no network).
// This file exists as the repository entry point required by make.fun and
// documents how the pieces fit together:
//
//   index.html  — page shell, scoreboard, controls, 1280x800 canvas
//   styles.css  — layout and visual design
//   game.js     — physics (friction, curl, collisions), AI opponent,
//                 real curling scoring, sweeping, WebAudio sound
//   README.md   — how to play, rules, physics notes
//
// In a TypeScript-aware environment, the game module can be loaded with:
//
//   import "./game.js";
//
// The side-effect import below is intentionally commented out so this file
// stays valid both as documentation and as a compilable entry point; the
// browser entry remains index.html -> game.js.

export const ENTRY = {
  html: "index.html",
  css: "styles.css",
  script: "game.js",
  canvas: { width: 1280, height: 800 },
  offline: true,
  externalAssets: false,
} as const;

export default ENTRY;
