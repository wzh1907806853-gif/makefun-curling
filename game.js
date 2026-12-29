'use strict';

/*
 * Curling Clash
 * A complete, original, dependency-free curling end.
 * Physics model: linear ice friction, rotation-driven lateral curl,
 * equal-mass elastic stone collisions, sweeping that reduces both
 * friction and curl, hog/back/side-line removal, and real end scoring.
 */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const ui = {
  status: document.getElementById('status'),
  hint: document.getElementById('hint'),
  scoreYou: document.getElementById('scoreYou'),
  scoreAi: document.getElementById('scoreAi'),
  stonesYou: document.getElementById('stonesYou'),
  stonesAi: document.getElementById('stonesAi'),
  turnDots: document.getElementById('turnDots'),
  angle: document.getElementById('angle'),
  power: document.getElementById('power'),
  curl: document.getElementById('curl'),
  angleValue: document.getElementById('angleValue'),
  powerValue: document.getElementById('powerValue'),
  curlValue: document.getElementById('curlValue'),
  powerMeter: document.getElementById('powerMeter'),
  throwBtn: document.getElementById('throwBtn'),
  sweepBtn: document.getElementById('sweepBtn'),
  restartBtn: document.getElementById('restartBtn'),
  banner: document.getElementById('banner')
};

const W = 1280;
const H = 800;
const SHEET = { left: 410, right: 870, top: 34, bottom: 766 };
const CENTER_X = (SHEET.left + SHEET.right) / 2;
const HOUSE = { x: CENTER_X, y: 205, r: 118 };
const HOG_Y = 430;
const BACK_Y = HOUSE.y - HOUSE.r - 8;
const HACK = { x: CENTER_X, y: 692 };
const STONE_R = 19;
const STONES_PER_TEAM = 8;
const BASE_FRICTION = 92; // px/s^2

let stones = [];
let thrown = { you: 0, ai: 0 };
let turn = 'you';
let phase = 'aim'; // aim | moving | ai-wait | finished
let activeStone = null;
let sweeping = false;
let aiTimer = null;
let lastTime = performance.now();
let audioCtx = null;
let broomMarks = [];

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function teamName(team) { return team === 'you' ? 'You' : 'AI'; }
function otherTeam(team) { return team === 'you' ? 'ai' : 'you'; }

function ensureAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function tone(freq, duration = 0.08, type = 'sine', gainValue = 0.035) {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(gainValue, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function clack(strength = 1) {
  tone(150 + Math.random() * 70, 0.07, 'triangle', clamp(0.025 * strength, 0.01, 0.07));
  tone(720 + Math.random() * 250, 0.035, 'sine', clamp(0.012 * strength, 0.004, 0.03));
}

function resetGame() {
  if (aiTimer) clearTimeout(aiTimer);
  stones = [];
  thrown = { you: 0, ai: 0 };
  turn = 'you';
  phase = 'aim';
  activeStone = null;
  sweeping = false;
  broomMarks = [];
  ui.banner.classList.add('hidden');
  ui.banner.innerHTML = '';
  setStatus('Your throw', 'Drag on the ice to aim, set power and curl, then release the stone.');
  syncUi();
}

function setStatus(title, hint) {
  ui.status.textContent = title;
  ui.hint.textContent = hint;
}

function currentScore() {
  const inHouse = stones
    .filter(s => !s.removed && dist(s, HOUSE) <= HOUSE.r + STONE_R * 0.35)
    .map(s => ({ ...s, d: dist(s, HOUSE) }))
    .sort((a, b) => a.d - b.d);

  if (!inHouse.length) return { you: 0, ai: 0, leader: null, counting: [] };
  const leader = inHouse[0].team;
  const opponentBest = inHouse.find(s => s.team !== leader);
  const limit = opponentBest ? opponentBest.d : Infinity;
  const counting = inHouse.filter(s => s.team === leader && s.d < limit);
  return {
    you: leader === 'you' ? counting.length : 0,
    ai: leader === 'ai' ? counting.length : 0,
    leader,
    counting
  };
}

function syncUi() {
  const score = currentScore();
  ui.scoreYou.textContent = score.you;
  ui.scoreAi.textContent = score.ai;
  ui.stonesYou.textContent = `${STONES_PER_TEAM - thrown.you} stones left`;
  ui.stonesAi.textContent = `${STONES_PER_TEAM - thrown.ai} stones left`;

  ui.angleValue.textContent = `${Number(ui.angle.value).toFixed(1)}°`;
  ui.powerValue.textContent = `${ui.power.value}%`;
  ui.curlValue.textContent = ui.curl.value;
  ui.powerMeter.style.width = `${ui.power.value}%`;

  ui.throwBtn.disabled = phase !== 'aim' || turn !== 'you';
  ui.sweepBtn.disabled = !(phase === 'moving' && activeStone && activeStone.team === 'you');
  ui.sweepBtn.classList.toggle('active', sweeping);
  ui.angle.disabled = phase !== 'aim';
  ui.power.disabled = phase !== 'aim';
  ui.curl.disabled = phase !== 'aim';

  ui.turnDots.innerHTML = '';
  for (let i = 0; i < STONES_PER_TEAM * 2; i++) {
    const team = i % 2 === 0 ? 'you' : 'ai';
    const dot = document.createElement('i');
    dot.className = team + (i < thrown.you + thrown.ai ? ' done' : '');
    dot.title = `${teamName(team)} stone ${Math.floor(i / 2) + 1}`;
    ui.turnDots.appendChild(dot);
  }
}

function launchStone(team, angleDeg, powerPct, curlValue) {
  ensureAudio();
  const angle = angleDeg * Math.PI / 180;
  // 62% gives roughly enough energy to draw into the house.
  const speed = 140 + powerPct * 2.6;
  const stone = {
    id: `${team}-${thrown[team] + 1}`,
    team,
    x: HACK.x,
    y: HACK.y,
    vx: Math.sin(angle) * speed,
    vy: -Math.cos(angle) * speed,
    r: STONE_R,
    curl: curlValue / 100,
    rotation: Math.random() * Math.PI * 2,
    removed: false,
    moving: true,
    crossedHog: false
  };
  stones.push(stone);
  thrown[team]++;
  activeStone = stone;
  phase = 'moving';
  sweeping = false;
  tone(team === 'you' ? 330 : 260, 0.09, 'sine', 0.025);
  setStatus(
    team === 'you' ? 'Stone sliding…' : 'AI stone sliding…',
    team === 'you'
      ? 'Hold Sweep or Space to reduce friction and straighten the curl.'
      : 'Watch the line — collisions can completely change the end.'
  );
  syncUi();
}

function playerThrow() {
  if (phase !== 'aim' || turn !== 'you') return;
  launchStone('you', Number(ui.angle.value), Number(ui.power.value), Number(ui.curl.value));
}

function aiPlan() {
  const score = currentScore();
  const live = stones.filter(s => !s.removed);
  const playerBest = live
    .filter(s => s.team === 'you')
    .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE))[0];

  let target = { x: HOUSE.x + (Math.random() * 54 - 27), y: HOUSE.y + (Math.random() * 58 - 20) };
  let takeout = false;

  // If the player is shot rock, the AI often tries a takeout or a freeze.
  if (playerBest && dist(playerBest, HOUSE) < 78 && Math.random() < 0.72) {
    target = { x: playerBest.x, y: playerBest.y };
    takeout = true;
  } else if (score.leader === 'ai' && Math.random() < 0.55) {
    // Guard in front of the house when already counting.
    target = { x: HOUSE.x + (Math.random() * 70 - 35), y: HOUSE.y + 142 + Math.random() * 28 };
  }

  const dx = target.x - HACK.x;
  const dy = target.y - HACK.y;
  const distance = Math.hypot(dx, dy);
  const curl = Math.round((Math.random() * 56 - 28));
  // Aim slightly opposite the expected curl.
  const aimOffset = -curl * 0.035;
  const angle = Math.atan2(dx, -dy) * 180 / Math.PI + aimOffset + (Math.random() * 1.5 - 0.75);

  // v = sqrt(2*a*d). Convert that speed back into the UI power scale.
  const desiredSpeed = Math.sqrt(2 * BASE_FRICTION * distance) * (takeout ? 1.22 : 1.015);
  const power = clamp((desiredSpeed - 140) / 2.6 + (Math.random() * 3 - 1.5), 25, 98);
  return { angle, power, curl };
}

function scheduleAi() {
  phase = 'ai-wait';
  setStatus('AI is reading the ice…', 'The AI chooses between a draw, a guard and a takeout based on shot rock.');
  syncUi();
  aiTimer = setTimeout(() => {
    if (phase !== 'ai-wait') return;
    const plan = aiPlan();
    launchStone('ai', plan.angle, plan.power, plan.curl);
  }, 850);
}

function finishTurn() {
  activeStone = null;
  sweeping = false;

  // Remove stones that never crossed the hog line, crossed the back line,
  // or left the sides. A stone touching the house remains in play.
  for (const s of stones) {
    if (s.removed) continue;
    const touchingHouse = dist(s, HOUSE) <= HOUSE.r + STONE_R;
    if (!s.crossedHog && !touchingHouse) s.removed = true;
    if (s.y < BACK_Y - STONE_R) s.removed = true;
    if (s.x < SHEET.left - STONE_R || s.x > SHEET.right + STONE_R) s.removed = true;
  }
  stones = stones.filter(s => !s.removed || s.moving);

  if (thrown.you >= STONES_PER_TEAM && thrown.ai >= STONES_PER_TEAM) {
    phase = 'finished';
    const score = currentScore();
    let title = 'Blank end';
    let text = 'No stone finished in the house, so neither team scores.';
    if (score.leader === 'you') {
      title = `🏆 You win ${score.you}–0`;
      text = `Your closest stone held shot rock, and ${score.you} of your stones counted. Beautiful curling.`;
      tone(523, .16, 'sine', .04); setTimeout(() => tone(659, .16, 'sine', .04), 130); setTimeout(() => tone(784, .24, 'sine', .045), 260);
    } else if (score.leader === 'ai') {
      title = `AI wins ${score.ai}–0`;
      text = `The AI held shot rock with ${score.ai} counting stone${score.ai === 1 ? '' : 's'}. Restart and steal the end back.`;
      tone(330, .18, 'sine', .035); setTimeout(() => tone(247, .24, 'sine', .035), 150);
    }
    ui.banner.innerHTML = `<h2>${title}</h2><p>${text}</p><p style="margin-top:14px">Press Restart end to play again.</p>`;
    ui.banner.classList.remove('hidden');
    setStatus('End complete', text);
    syncUi();
    return;
  }

  turn = otherTeam(turn);
  if (turn === 'ai') {
    scheduleAi();
  } else {
    phase = 'aim';
    const score = currentScore();
    const message = score.leader
      ? `${teamName(score.leader)} currently counting ${Math.max(score.you, score.ai)}.`
      : 'No stone is counting yet.';
    setStatus('Your throw', `${message} Choose your line, weight and curl.`);
    syncUi();
  }
}

function stepPhysics(dt) {
  if (phase !== 'moving') return;

  // Sub-step for stable collisions at high speed.
  const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / steps;

  for (let step = 0; step < steps; step++) {
    for (const s of stones) {
      if (s.removed) continue;
      const speed = Math.hypot(s.vx, s.vy);
      if (speed <= 0) continue;

      const isSwept = sweeping && s === activeStone && s.team === 'you';
      const friction = BASE_FRICTION * (isSwept ? 0.52 : 1);

      // Curl: lateral acceleration perpendicular to travel. It grows as
      // the stone slows, like a real curling stone taking its handle late.
      if (speed > 8) {
        const curlStrength = s.curl * (isSwept ? 7 : 17) * clamp(150 / Math.max(speed, 55), 0.55, 2.1);
        const px = -s.vy / speed;
        const py = s.vx / speed;
        s.vx += px * curlStrength * h;
        s.vy += py * curlStrength * h;
      }

      const newSpeed = Math.max(0, speed - friction * h);
      if (newSpeed === 0) {
        s.vx = 0; s.vy = 0; s.moving = false;
      } else {
        const scale = newSpeed / speed;
        s.vx *= scale; s.vy *= scale; s.moving = true;
      }

      s.x += s.vx * h;
      s.y += s.vy * h;
      s.rotation += s.curl * h * 2.4;
      if (s.y < HOG_Y) s.crossedHog = true;

      if (isSwept && speed > 35 && Math.random() < 0.55) {
        broomMarks.push({ x: s.x + (Math.random() * 46 - 23), y: s.y - 34 + Math.random() * 18, life: 0.45 });
      }
    }

    // Equal-mass elastic collisions with a little energy loss.
    for (let i = 0; i < stones.length; i++) {
      for (let j = i + 1; j < stones.length; j++) {
        const a = stones[i], b = stones[j];
        if (a.removed || b.removed) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minD = a.r + b.r;
        if (d === 0 || d >= minD) continue;

        const nx = dx / d;
        const ny = dy / d;
        const overlap = (minD - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal < 0) {
          const restitution = 0.94;
          const impulse = -(1 + restitution) * velAlongNormal / 2;
          a.vx -= impulse * nx; a.vy -= impulse * ny;
          b.vx += impulse * nx; b.vy += impulse * ny;
          a.moving = b.moving = true;
          if (Math.abs(velAlongNormal) > 24) clack(Math.abs(velAlongNormal) / 120);
        }
      }
    }
  }

  broomMarks = broomMarks.filter(m => (m.life -= dt) > 0);
  const anyMoving = stones.some(s => !s.removed && Math.hypot(s.vx, s.vy) > 2.5);
  if (!anyMoving) {
    for (const s of stones) { s.vx = 0; s.vy = 0; s.moving = false; }
    finishTurn();
  }
}

function roundedRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawIce() {
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#dcefff');
  bg.addColorStop(.5, '#f4fbff');
  bg.addColorStop(1, '#d9edfb');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Arena boards and crowd glow.
  ctx.fillStyle = '#12365c';
  ctx.fillRect(0, 0, W, 24);
  ctx.fillRect(0, H - 24, W, 24);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `hsla(${(i * 47) % 360},75%,72%,.55)`;
    ctx.beginPath(); ctx.arc(18 + i * 14, 12 + (i % 2) * 3, 3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(18 + i * 14, H - 12 - (i % 2) * 3, 3, 0, Math.PI * 2); ctx.fill();
  }

  // Side information panels painted into the arena.
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,.58)';
  roundedRect(54, 92, 282, 610, 24); ctx.fill();
  roundedRect(944, 92, 282, 610, 24); ctx.fill();
  ctx.fillStyle = '#173b5f';
  ctx.font = '900 25px system-ui';
  ctx.fillText('SHOT ROCK', 82, 145);
  ctx.fillText('ICE NOTES', 972, 145);
  const score = currentScore();
  ctx.font = '700 19px system-ui';
  ctx.fillStyle = score.leader === 'you' ? '#c9182c' : score.leader === 'ai' ? '#155ea8' : '#5d728c';
  ctx.fillText(score.leader ? `${teamName(score.leader)} counting ${Math.max(score.you, score.ai)}` : 'House is open', 82, 184);
  ctx.fillStyle = '#46617d';
  ctx.font = '16px system-ui';
  const notes = [
    '• Sweep = farther + straighter',
    '• More curl bites late',
    '• Hit thin for a peel',
    '• Guards protect shot rock',
    '',
    'House rings:',
    '12 ft · 8 ft · 4 ft · button',
    '',
    'Stones before the hog line',
    'or past the back line are',
    'removed from play.'
  ];
  notes.forEach((line, i) => ctx.fillText(line, 972, 188 + i * 29));

  // Mini stone tracker.
  for (let i = 0; i < 16; i++) {
    const team = i % 2 === 0 ? 'you' : 'ai';
    const x = 92 + (i % 8) * 32;
    const y = 250 + Math.floor(i / 8) * 48;
    ctx.globalAlpha = i < thrown.you + thrown.ai ? .25 : 1;
    ctx.fillStyle = team === 'you' ? '#e63946' : '#2477d4';
    ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(x - 7, y - 2, 14, 4);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#173b5f'; ctx.font = '900 20px system-ui';
  ctx.fillText('DELIVERY', 82, 390);
  ctx.font = '16px system-ui'; ctx.fillStyle = '#46617d';
  ctx.fillText(`Angle ${Number(ui.angle.value).toFixed(1)}°`, 82, 425);
  ctx.fillText(`Power ${ui.power.value}%`, 82, 455);
  ctx.fillText(`Curl ${ui.curl.value}`, 82, 485);
  ctx.restore();

  // Sheet.
  const ice = ctx.createLinearGradient(SHEET.left, 0, SHEET.right, 0);
  ice.addColorStop(0, '#cfe9fa');
  ice.addColorStop(.18, '#eef9ff');
  ice.addColorStop(.5, '#ffffff');
  ice.addColorStop(.82, '#eef9ff');
  ice.addColorStop(1, '#cfe9fa');
  ctx.fillStyle = ice;
  roundedRect(SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top, 18);
  ctx.fill();
  ctx.strokeStyle = '#8fc3e8'; ctx.lineWidth = 3; ctx.stroke();

  // Pebble texture.
  ctx.save();
  roundedRect(SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top, 18);
  ctx.clip();
  for (let i = 0; i < 520; i++) {
    const x = SHEET.left + ((i * 73) % (SHEET.right - SHEET.left));
    const y = SHEET.top + ((i * 137) % (SHEET.bottom - SHEET.top));
    ctx.fillStyle = i % 3 ? 'rgba(120,180,225,.13)' : 'rgba(255,255,255,.65)';
    ctx.beginPath(); ctx.arc(x, y, 1.4, 0, Math.PI * 2); ctx.fill();
  }
  // Sweep marks.
  for (const m of broomMarks) {
    ctx.strokeStyle = `rgba(245,158,11,${m.life})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(m.x - 16, m.y); ctx.lineTo(m.x + 16, m.y + 7); ctx.stroke();
  }
  ctx.restore();

  // Lines.
  ctx.strokeStyle = 'rgba(36,119,212,.55)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(CENTER_X, SHEET.top + 8); ctx.lineTo(CENTER_X, SHEET.bottom - 8); ctx.stroke();
  ctx.strokeStyle = '#e63946'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(SHEET.left + 8, HOG_Y); ctx.lineTo(SHEET.right - 8, HOG_Y); ctx.stroke();
  ctx.fillStyle = '#c9182c'; ctx.font = '900 13px system-ui'; ctx.fillText('HOG LINE', SHEET.left + 14, HOG_Y - 10);
  ctx.strokeStyle = 'rgba(16,36,62,.45)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(SHEET.left + 8, BACK_Y); ctx.lineTo(SHEET.right - 8, BACK_Y); ctx.stroke();
  ctx.fillStyle = '#46617d'; ctx.fillText('BACK LINE', SHEET.left + 14, BACK_Y - 9);
  ctx.beginPath(); ctx.moveTo(SHEET.left + 8, HOUSE.y); ctx.lineTo(SHEET.right - 8, HOUSE.y); ctx.stroke();

  // House rings.
  const rings = [
    [HOUSE.r, '#2477d4'], [HOUSE.r * .67, '#ffffff'],
    [HOUSE.r * .38, '#e63946'], [HOUSE.r * .14, '#ffffff']
  ];
  for (const [r, color] of rings) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(16,36,62,.18)'; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.fillStyle = '#10243e';
  ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, 5, 0, Math.PI * 2); ctx.fill();

  // Hack.
  ctx.fillStyle = '#334155';
  roundedRect(HACK.x - 34, HACK.y + 22, 68, 10, 5); ctx.fill();
  ctx.fillStyle = '#64748b'; ctx.font = '900 12px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('HACK', HACK.x, HACK.y + 52);
  ctx.textAlign = 'left';
}

function drawAimGuide() {
  if (phase !== 'aim' || turn !== 'you') return;
  const angle = Number(ui.angle.value) * Math.PI / 180;
  const power = Number(ui.power.value);
  const speed = 140 + power * 2.6;
  let x = HACK.x, y = HACK.y;
  let vx = Math.sin(angle) * speed;
  let vy = -Math.cos(angle) * speed;
  const curl = Number(ui.curl.value) / 100;

  ctx.save();
  ctx.fillStyle = 'rgba(230,57,70,.75)';
  for (let i = 0; i < 150; i++) {
    const dt = 1 / 45;
    const sp = Math.hypot(vx, vy);
    if (sp < 8) break;
    const curlStrength = curl * 17 * clamp(150 / Math.max(sp, 55), .55, 2.1);
    vx += (-vy / sp) * curlStrength * dt;
    vy += (vx / sp) * curlStrength * dt;
    const ns = Math.max(0, sp - BASE_FRICTION * dt);
    vx *= ns / sp; vy *= ns / sp;
    x += vx * dt; y += vy * dt;
    if (i % 5 === 0) {
      ctx.globalAlpha = clamp(1 - i / 150, .15, .9);
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    }
    if (y < SHEET.top || x < SHEET.left || x > SHEET.right) break;
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#e63946'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 18, y); ctx.lineTo(x + 18, y); ctx.moveTo(x, y - 18); ctx.lineTo(x, y + 18); ctx.stroke();
  ctx.restore();
}

function drawStone(s) {
  ctx.save();
  ctx.translate(s.x, s.y);
  // Shadow.
  ctx.fillStyle = 'rgba(15,45,75,.22)';
  ctx.beginPath(); ctx.ellipse(4, 7, s.r + 2, s.r * .72, 0, 0, Math.PI * 2); ctx.fill();
  // Granite body.
  const grad = ctx.createRadialGradient(-7, -8, 3, 0, 0, s.r + 3);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(.35, '#dbe7f3');
  grad.addColorStop(.78, '#8fa6ba');
  grad.addColorStop(1, '#5d728c');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(0, 0, s.r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(16,36,62,.45)'; ctx.lineWidth = 2; ctx.stroke();
  // Coloured band and handle.
  ctx.strokeStyle = s.team === 'you' ? '#e63946' : '#2477d4';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(0, 0, s.r - 5, 0, Math.PI * 2); ctx.stroke();
  ctx.rotate(s.rotation);
  ctx.fillStyle = s.team === 'you' ? '#c9182c' : '#155ea8';
  roundedRect(-13, -4, 26, 8, 4); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  roundedRect(-9, -2, 18, 3, 2); ctx.fill();
  ctx.restore();
}

function draw() {
  drawIce();
  drawAimGuide();
  if (phase === 'aim' && turn === 'you') {
    drawStone({ x: HACK.x, y: HACK.y, r: STONE_R, team: 'you', rotation: Number(ui.curl.value) / 35 });
  }
  // Draw stopped stones first, moving stone last.
  [...stones].sort((a, b) => Number(a.moving) - Number(b.moving)).forEach(s => {
    if (!s.removed) drawStone(s);
  });

  if (sweeping && activeStone) {
    ctx.save();
    ctx.fillStyle = 'rgba(245,158,11,.92)';
    ctx.font = '900 24px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('🧹 SWEEP!', activeStone.x, activeStone.y - 48);
    ctx.restore();
  }
}

function frame(now) {
  const dt = clamp((now - lastTime) / 1000, 0, 0.033);
  lastTime = now;
  stepPhysics(dt);
  draw();
  requestAnimationFrame(frame);
}

// Controls.
for (const input of [ui.angle, ui.power, ui.curl]) {
  input.addEventListener('input', syncUi);
}
ui.throwBtn.addEventListener('click', playerThrow);
ui.restartBtn.addEventListener('click', () => { ensureAudio(); resetGame(); });

function setSweeping(value) {
  sweeping = Boolean(value && phase === 'moving' && activeStone && activeStone.team === 'you');
  syncUi();
}
ui.sweepBtn.addEventListener('pointerdown', e => { e.preventDefault(); ensureAudio(); setSweeping(true); });
window.addEventListener('pointerup', () => setSweeping(false));
ui.sweepBtn.addEventListener('pointerleave', () => { if (sweeping) setSweeping(false); });

window.addEventListener('keydown', e => {
  if (e.code === 'Space') {
    e.preventDefault();
    ensureAudio();
    if (phase === 'moving') setSweeping(true);
  }
  if (phase === 'aim') {
    if (e.key === 'ArrowLeft') { ui.angle.value = clamp(Number(ui.angle.value) - .4, -14, 14); syncUi(); }
    if (e.key === 'ArrowRight') { ui.angle.value = clamp(Number(ui.angle.value) + .4, -14, 14); syncUi(); }
    if (e.key === 'ArrowUp') { ui.power.value = clamp(Number(ui.power.value) + 1, 20, 100); syncUi(); }
    if (e.key === 'ArrowDown') { ui.power.value = clamp(Number(ui.power.value) - 1, 20, 100); syncUi(); }
    if (e.key === 'Enter') playerThrow();
  }
});
window.addEventListener('keyup', e => {
  if (e.code === 'Space') setSweeping(false);
});

// Drag on the ice to aim. Horizontal position sets angle; vertical drag sets power.
let dragging = false;
function canvasPoint(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * W / rect.width,
    y: (e.clientY - rect.top) * H / rect.height
  };
}
canvas.addEventListener('pointerdown', e => {
  ensureAudio();
  if (phase !== 'aim') return;
  dragging = true;
  canvas.setPointerCapture(e.pointerId);
  updateDrag(e);
});
canvas.addEventListener('pointermove', e => { if (dragging) updateDrag(e); });
canvas.addEventListener('pointerup', () => { dragging = false; });
function updateDrag(e) {
  const p = canvasPoint(e);
  const angle = Math.atan2(p.x - HACK.x, HACK.y - p.y) * 180 / Math.PI;
  ui.angle.value = clamp(angle, -14, 14);
  const dragDistance = clamp(HACK.y - p.y, 80, 560);
  ui.power.value = clamp(Math.round(34 + dragDistance / 560 * 58), 20, 100);
  syncUi();
}

resetGame();
requestAnimationFrame(frame);
