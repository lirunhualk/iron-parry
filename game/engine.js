/* Iron Parry: deterministic, dependency-free combat simulation. No DOM or audio. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.IronParryEngine = api;
})(globalThis, function () {
  'use strict';
  const WIDTH = 1000, HEIGHT = 560, STEP = 1 / 60;
  const BOUNDS = { left: 108, right: 892, top: 250, bottom: 468 };
  const CLAMP = (n, a, b) => Math.max(a, Math.min(b, n));
  const ATTACKS = Object.freeze({
    cut: Object.freeze({ label: '横斩', windup: .63, range: 145, damage: 17, posture: 28, recovery: .55, reach: .1, kind: 'normal' }),
    overhead: Object.freeze({ label: '落铁', windup: .8, range: 156, damage: 25, posture: 42, recovery: .77, reach: .13, kind: 'normal' }),
    quick: Object.freeze({ label: '疾斩', windup: .35, range: 143, damage: 15, posture: 22, recovery: .38, reach: .08, kind: 'normal' }),
    thrust: Object.freeze({ label: '危 · 突刺', windup: .74, range: 205, damage: 29, posture: 50, recovery: .83, reach: .16, kind: 'thrust' }),
    sweep: Object.freeze({ label: '危 · 横扫', windup: .83, range: 180, damage: 30, posture: 47, recovery: .9, reach: .14, kind: 'sweep' }),
  });
  const PATTERNS = [
    [['cut'], ['overhead'], ['cut', 'quick'], ['thrust'], ['quick', 'cut']],
    [['cut', 'quick', 'overhead'], ['thrust'], ['quick', 'quick'], ['sweep'], ['overhead', 'quick'], ['cut', 'thrust']],
  ];
  function create(seed = 1103) {
    return {
      tick: 0, time: 0, seed: seed >>> 0 || 1, mode: 'playing', paused: false,
      player: { x: 345, y: 364, hp: 100, posture: 0, face: 1, action: 'idle', timer: 0,
        actionDuration: 0, attackHit: false, combo: 0, guard: false, parryAge: 99, parryCooldown: 0,
        dodgeCooldown: 0, dx: 0, dy: 0, healCharges: 3, sincePressure: 99, stopTimer: 0 },
      boss: { x: 660, y: 364, hp: 100, posture: 0, face: -1, phase: 1,
        seals: 2, action: 'idle', timer: .36, actionDuration: .36, pattern: [], queued: [],
        attack: null, attackHit: false, sincePressure: 99, previousPattern: -1, cooldown: 0,
        aimX: -1, aimY: 0, staggerReason: '' },
      events: [], stats: { deflects: 0, blocks: 0, dodges: 0, landed: 0, hits: 0, executions: 0 },
    };
  }
  function rand(s) {
    s.seed ^= s.seed << 13; s.seed ^= s.seed >>> 17; s.seed ^= s.seed << 5;
    return (s.seed >>> 0) / 4294967296;
  }
  function event(s, type, data = {}) { s.events.push({ type, tick: s.tick, ...data }); }
  function setAction(entity, action, duration) {
    entity.action = action; entity.timer = duration; entity.actionDuration = duration;
  }
  function healthRate(hp) { return hp > 75 ? 1 : hp > 45 ? .65 : .35; }
  function distance(a, b) { return Math.hypot(a.x - b.x, (a.y - b.y) * 1.4); }
  function normalize(x, y) { const len = Math.hypot(x, y); return len > 0 ? [x / len, y / len] : [0, 0]; }
  function isDirectionTowards(p, b) { return p.face * (b.x - p.x) >= -20; }
  function bound(e) { e.x = CLAMP(e.x, BOUNDS.left, BOUNDS.right); e.y = CLAMP(e.y, BOUNDS.top, BOUNDS.bottom); }
  function face(p, other) { if (Math.abs(other.x - p.x) > 8) p.face = Math.sign(other.x - p.x); }
  function addPosture(e, amount) { e.posture = CLAMP(e.posture + amount, 0, 100); e.sincePressure = 0; }
  function staggerBoss(s, reason) {
    const b = s.boss;
    if (b.action === 'stagger' || b.action === 'transition' || b.action === 'dead') return;
    b.posture = 100; b.queued = []; b.attack = null; b.staggerReason = reason;
    setAction(b, 'stagger', 3.8); event(s, 'stagger', { target: 'boss', reason, x: b.x, y: b.y });
  }
  function staggerPlayer(s) {
    const p = s.player; p.posture = 100; p.guard = false; p.parryAge = 99;
    setAction(p, 'stagger', .75); event(s, 'stagger', { target: 'player', x: p.x, y: p.y });
  }
  function finishPlayer(s) {
    s.player.hp = 0; s.player.guard = false; setAction(s.player, 'dead', 0);
    s.mode = 'defeat'; event(s, 'defeat');
  }
  function execute(s) {
    const p = s.player, b = s.boss;
    if (b.action !== 'stagger' || distance(p, b) > 165 || !['idle', 'guard', 'attack'].includes(p.action)) return false;
    b.seals -= 1; s.stats.executions += 1;
    p.posture = Math.max(0, p.posture - 35); p.guard = false; p.parryAge = 99;
    face(p, b); p.x = CLAMP(b.x - p.face * 48, BOUNDS.left, BOUNDS.right); p.y = b.y;
    event(s, 'execution', { x: b.x, y: b.y, seals: b.seals });
    setAction(p, 'execution', .55); b.queued = []; b.attack = null;
    if (b.seals === 0) { b.hp = 0; setAction(b, 'dead', 0); }
    else { b.phase = 2; b.hp = 100; b.posture = 0; b.previousPattern = -1; setAction(b, 'transition', 1.25); }
    return true;
  }
  function startPattern(s) {
    const b = s.boss, patterns = PATTERNS[b.phase - 1];
    let idx = Math.floor(rand(s) * patterns.length);
    if (idx === b.previousPattern) idx = (idx + 1) % patterns.length;
    b.previousPattern = idx; b.queued = patterns[idx].slice();
    beginWindup(s);
  }
  function beginWindup(s) {
    const b = s.boss, p = s.player;
    const key = b.queued.shift();
    if (!key) { b.attack = null; setAction(b, 'recover', .34); return; }
    b.attack = key; b.attackHit = false; face(b, p);
    [b.aimX, b.aimY] = normalize(p.x - b.x, (p.y - b.y) * 1.2);
    const a = ATTACKS[key], windup = a.windup * (b.phase === 2 ? .86 : 1);
    setAction(b, 'windup', windup); event(s, 'telegraph', { attack: key, kind: a.kind, label: a.label, x: b.x, y: b.y });
  }
  function resolveBossHit(s) {
    const b = s.boss, p = s.player, a = ATTACKS[b.attack];
    if (!a || b.attackHit || p.action === 'dead') return;
    b.attackHit = true;
    const dx = p.x - b.x, dy = (p.y - b.y) * 1.4, d = Math.hypot(dx, dy);
    const dot = d > 0 ? (dx * b.aimX + dy * b.aimY) / d : 1;
    const cone = a.kind === 'thrust' ? .72 : a.kind === 'sweep' ? -.12 : .02;
    if (d > a.range || dot < cone) { event(s, 'whiff', { target: 'boss', x: b.x, y: b.y }); return; }
    if (p.action === 'dodge' && p.actionDuration - p.timer <= .255) {
      s.stats.dodges += 1; event(s, 'evade', { x: p.x, y: p.y }); return;
    }
    const canDeflect = (a.kind === 'normal' || a.kind === 'thrust') && p.guard && p.parryAge <= .155 && isDirectionTowards(p, b);
    if (canDeflect) {
      s.stats.deflects += 1;
      addPosture(b, b.phase === 2 ? 19 : 22); addPosture(p, 4);
      // Perfect deflection never breaks the player's posture, even at its limit.
      p.posture = Math.min(p.posture, 98); p.parryAge = 99;
      event(s, 'deflect', { x: (p.x + b.x) * .5, y: (p.y + b.y) * .5, attack: b.attack });
      if (b.posture >= 100) staggerBoss(s, 'posture');
      return;
    }
    if (a.kind === 'normal' && p.guard && isDirectionTowards(p, b)) {
      s.stats.blocks += 1; addPosture(p, a.posture); addPosture(b, 3);
      event(s, 'block', { x: (p.x + b.x) * .5, y: (p.y + b.y) * .5 });
      if (p.posture >= 100) staggerPlayer(s);
      if (b.posture >= 100) staggerBoss(s, 'posture');
      return;
    }
    s.stats.hits += 1; p.hp = Math.max(0, p.hp - a.damage); addPosture(p, a.posture * .3);
    p.guard = false; p.parryAge = 99;
    if (p.action === 'heal') event(s, 'healInterrupted');
    event(s, 'hurt', { target: 'player', x: p.x, y: p.y, amount: a.damage });
    if (p.hp <= 0) finishPlayer(s);
    else if (p.posture >= 100) staggerPlayer(s);
    else setAction(p, 'hurt', .29);
  }
  function resolvePlayerAttack(s) {
    const p = s.player, b = s.boss;
    if (p.attackHit) return;
    p.attackHit = true;
    if (b.action === 'dead' || b.action === 'transition' || distance(p, b) > 130 || !isDirectionTowards(p, b)) {
      event(s, 'whiff', { target: 'player', x: p.x, y: p.y }); return;
    }
    if (b.action === 'stagger') return;
    const vulnerable = ['recover', 'idle', 'approach'].includes(b.action);
    const damage = vulnerable ? (p.combo === 2 ? 13 : 10) : 4;
    b.hp = Math.max(0, b.hp - damage);
    addPosture(b, vulnerable ? 12 : 9); s.stats.landed += 1;
    event(s, vulnerable ? 'strike' : 'bossBlock', { target: 'boss', x: b.x, y: b.y, amount: damage });
    if (b.hp <= 0 || b.posture >= 100) staggerBoss(s, b.hp <= 0 ? 'health' : 'posture');
  }
  function controlPlayer(s, input, dt) {
    const p = s.player, b = s.boss;
    p.parryCooldown = Math.max(0, p.parryCooldown - dt); p.dodgeCooldown = Math.max(0, p.dodgeCooldown - dt);
    p.parryAge += dt;
    p.timer -= dt;
    if (p.action === 'attack' && p.actionDuration - p.timer >= .115) resolvePlayerAttack(s);
    if (p.action === 'dodge') {
      p.x += p.dx * 540 * dt; p.y += p.dy * 330 * dt; bound(p);
    }
    if (p.action === 'heal' && p.timer <= 0) {
      p.hp = Math.min(100, p.hp + 38); event(s, 'heal', { x: p.x, y: p.y });
    }
    if (p.action === 'execution' && p.timer <= 0 && b.seals === 0) {
      setAction(p, 'idle', 0); s.mode = 'victory'; event(s, 'victory'); return;
    }
    if (p.action === 'stagger' && p.timer <= 0) p.posture = 48;
    if (p.timer <= 0 && !['idle', 'guard', 'dead'].includes(p.action)) setAction(p, 'idle', 0);
    if (p.action !== 'idle' && p.action !== 'guard') return;
    face(p, b);
    if (input.executePressed && execute(s)) return;
    const [mx, my] = normalize(input.x || 0, input.y || 0);
    if (input.dodgePressed && p.dodgeCooldown <= 0) {
      p.guard = false; p.parryAge = 99; p.dodgeCooldown = .58;
      [p.dx, p.dy] = mx || my ? [mx, my] : [-p.face, 0];
      setAction(p, 'dodge', .32); event(s, 'dodge', { x: p.x, y: p.y }); return;
    }
    if (input.guardPressed && p.parryCooldown <= 0) {
      p.parryAge = 0; p.parryCooldown = .24; p.guard = true;
      setAction(p, 'guard', 0); event(s, 'guard', { x: p.x, y: p.y });
    }
    // Preserve taps for the actual parry window, not only for the held key.
    const guarded = Boolean(input.guardHeld || p.parryAge <= .155);
    if (!guarded && input.healPressed && p.healCharges > 0 && p.hp < 100) {
      p.healCharges -= 1; p.guard = false; setAction(p, 'heal', .60);
      event(s, 'healing', { x: p.x, y: p.y }); return;
    }
    if (!guarded && input.attackPressed) {
      if (b.action === 'stagger' && execute(s)) return;
      p.combo = p.combo === 1 ? 2 : 1; p.attackHit = false; p.guard = false;
      // A short committed step rewards staying close, without teleporting across the arena.
      if (distance(p, b) <= 175 && distance(p, b) > 96) {
        const [ax, ay] = normalize(b.x - p.x, b.y - p.y); p.x += ax * 26; p.y += ay * 26; bound(p);
      }
      setAction(p, 'attack', p.combo === 2 ? .39 : .33); event(s, 'swing', { target: 'player', x: p.x, y: p.y }); return;
    }
    p.guard = guarded; p.action = guarded ? 'guard' : 'idle';
    const factor = guarded ? .38 : 1;
    p.x += mx * 249 * dt * factor; p.y += my * 170 * dt * factor; bound(p);
  }
  function updateBoss(s, dt) {
    const b = s.boss, p = s.player;
    b.timer -= dt;
    if (b.action === 'dead') return;
    if (b.action === 'transition') {
      if (b.timer <= 0) { setAction(b, 'idle', .28); event(s, 'phase', { phase: b.phase }); }
      return;
    }
    if (b.action === 'stagger') {
      if (b.timer <= 0) { b.posture = 52; b.hp = Math.max(20, b.hp); setAction(b, 'recover', .4); }
      return;
    }
    if (b.action === 'windup') {
      // Early tracking, then a clear aim lock before impact (readable lateral dodge).
      if (b.timer > .23) { face(b, p); [b.aimX, b.aimY] = normalize(p.x - b.x, (p.y - b.y) * 1.2); }
      if (b.timer <= 0) {
        const a = ATTACKS[b.attack];
        if (b.attack === 'thrust') { b.x += b.aimX * 50; b.y += b.aimY * 30; bound(b); }
        else { b.x += b.aimX * 14; b.y += b.aimY * 8; bound(b); }
        setAction(b, 'strike', a.reach); event(s, 'swing', { target: 'boss', x: b.x, y: b.y });
        resolveBossHit(s);
      }
      return;
    }
    if (b.action === 'strike') {
      if (b.timer <= 0) {
        if (b.queued.length) setAction(b, 'chain', .16);
        else setAction(b, 'recover', ATTACKS[b.attack].recovery * (b.phase === 2 ? .78 : 1));
      }
      return;
    }
    if (b.action === 'chain') { if (b.timer <= 0) beginWindup(s); return; }
    if (b.action === 'recover' && b.timer > 0) return;
    if (b.action === 'idle' && b.timer > 0) return;
    face(b, p);
    if (distance(p, b) <= 142) {
      startPattern(s); return;
    }
    const [dx, dy] = normalize(p.x - b.x, p.y - b.y);
    const speed = b.phase === 2 ? 219 : 168;
    setAction(b, 'approach', 0); b.x += dx * speed * dt; b.y += dy * speed * .66 * dt; bound(b);
  }
  function separate(p, b) {
    if (b.action === 'transition' || b.action === 'stagger' || b.action === 'dead' || p.action === 'dodge') return;
    const dx = p.x - b.x, dy = (p.y - b.y) * 1.4, d = Math.hypot(dx, dy);
    if (d >= 48) return;
    const ux = d > .01 ? dx / d : -p.face, uy = d > .01 ? dy / d : 0;
    p.x += ux * (48 - d) / 2; p.y += uy * (48 - d) / 2 / 1.4;
    b.x -= ux * (48 - d) / 2; b.y -= uy * (48 - d) / 2 / 1.4;
    bound(p); bound(b);
  }
  function step(s, input = {}, dt = STEP) {
    // The browser never feeds variable elapsed time here. A clamp also makes direct callers safe.
    if (s.mode !== 'playing' || s.paused) { s.events = []; return s; }
    dt = CLAMP(dt, 0, STEP); if (!dt) { s.events = []; return s; }
    s.events = []; s.tick += 1; s.time += dt;
    s.player.sincePressure += dt; s.boss.sincePressure += dt;
    controlPlayer(s, input, dt);
    if (s.mode !== 'playing') return s;
    updateBoss(s, dt); separate(s.player, s.boss);
    const p = s.player, b = s.boss;
    if (p.sincePressure > .75 && p.action !== 'stagger') p.posture = Math.max(0, p.posture - (p.guard ? 21 : 11) * healthRate(p.hp) * dt);
    if (b.sincePressure > 1.5 && !['stagger', 'transition', 'dead'].includes(b.action)) b.posture = Math.max(0, b.posture - 12 * healthRate(b.hp) * dt);
    return s;
  }
  return Object.freeze({ create, step, distance, ATTACKS, WIDTH, HEIGHT, STEP, BOUNDS, CLAMP });
});
