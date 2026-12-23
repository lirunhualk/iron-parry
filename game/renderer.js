(function (root) {
  'use strict';
  const E = root.IronParryEngine, W = E.WIDTH, H = E.HEIGHT;
  const TAU = Math.PI * 2;
  const SETTINGS = { high: { width: 1320, particles: 120, embers: 34 }, medium: { width: 1000, particles: 64, embers: 16 }, low: { width: 760, particles: 26, embers: 0 } };
  const PALETTE = { ink: '#0b121b', fog: '#708e98', gold: '#e8b869', blue: '#69d7df', danger: '#ec6854' };
  function path(ctx, coords, color) {
    ctx.beginPath(); ctx.moveTo(coords[0], coords[1]);
    for (let i = 2; i < coords.length; i += 2) ctx.lineTo(coords[i], coords[i + 1]);
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  }
  function line(ctx, x1, y1, x2, y2, color, width) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  function ellipse(ctx, x, y, rx, ry, color, alpha = 1) {
    const old = ctx.globalAlpha; ctx.globalAlpha *= alpha;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = old;
  }
  function randomGenerator(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
  class Renderer {
    constructor(canvas) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false });
      this.back = document.createElement('canvas'); this.quality = 'medium'; this.particles = [];
      this.rings = []; this.floaters = []; this.shake = 0; this.flare = 0; this.hitColor = '#ffce79';
      this.rng = randomGenerator(8557); this.embers = [];
      for (let i = 0; i < 34; i++) this.embers.push({ x: this.rng() * W, y: this.rng() * H, speed: 9 + this.rng() * 12, phase: this.rng() * TAU });
      this.resize('medium');
    }
    resize(quality = this.quality) {
      this.quality = SETTINGS[quality] ? quality : 'medium'; this.config = SETTINGS[this.quality];
      const bounds = this.canvas.getBoundingClientRect();
      const device = Math.min(root.devicePixelRatio || 1, 1.35);
      const desired = Math.round(Math.min(this.config.width, Math.max(560, (bounds.width || W) * device)) / 10) * 10;
      const h = Math.round(desired * H / W);
      if (this.canvas.width === desired && this.canvas.height === h && this.back.width === desired) return;
      this.canvas.width = this.back.width = desired; this.canvas.height = this.back.height = h;
      this.makeBackground(); this.particles.length = 0;
    }
    makeBackground() {
      const c = this.back.getContext('2d', { alpha: false }); c.setTransform(this.back.width / W, 0, 0, this.back.height / H, 0, 0);
      const r = randomGenerator(152), sky = c.createLinearGradient(0, 0, 0, 280);
      sky.addColorStop(0, '#0a1728'); sky.addColorStop(.55, '#304e5a'); sky.addColorStop(1, '#81999a');
      c.fillStyle = sky; c.fillRect(0, 0, W, H);
      // Moon and hazy ridgelines. Everything in this layer is cached.
      ellipse(c, 735, 82, 55, 55, '#b6d0c7', .13); ellipse(c, 735, 82, 44, 44, '#d0d5b7', .9);
      for (let layer = 0; layer < 4; layer++) {
        const coords = [0, H, 0, 155 + layer * 21];
        for (let x = 0; x <= W + 100; x += 78) coords.push(x, 112 + layer * 35 + r() * (96 - layer * 10));
        coords.push(W, H);
        path(c, coords, ['#294352', '#35515a', '#405d65', '#58767b'][layer]);
      }
      for (let i = 0; i < 8; i++) {
        const y = 183 + i * 8; line(c, 0, y, W, y, '#b3c4b5', .5); // atmospheric distance wash
      }
      // Courtyard shrine doors and dark roof, no external artwork.
      path(c, [326, 175, 352, 122, 672, 122, 689, 175], '#17262e');
      path(c, [276, 134, 365, 104, 639, 104, 724, 134, 672, 144, 326, 144], '#101e29');
      path(c, [350, 153, 650, 153, 657, 238, 343, 238], '#46535a');
      path(c, [411, 155, 589, 155, 589, 239, 411, 239], '#26353d');
      line(c, 500, 157, 500, 240, '#778282', 3);
      for (let i = 0; i < 10; i++) line(c, 350 + i * 32, 151, 350 + i * 32, 237, '#34464d', 6);
      line(c, 320, 238, 681, 238, '#222f37', 7);
      // Red gate silhouette.
      c.fillStyle = '#693d3b'; c.fillRect(185, 134, 14, 120); c.fillRect(801, 134, 14, 120);
      path(c, [164, 136, 204, 126, 799, 126, 840, 136, 820, 149, 181, 149], '#713b37');
      path(c, [151, 125, 178, 132, 828, 132, 852, 123, 836, 139, 165, 139], '#2b292b');
      line(c, 191, 166, 809, 166, '#452e31', 10);
      // Paper lantern pair.
      for (const x of [234, 765]) {
        line(c, x, 151, x, 189, '#213139', 2); ellipse(c, x, 201, 13, 17, '#d9a46c', .22); ellipse(c, x, 201, 8, 11, '#d8a469', .95);
        line(c, x - 5, 191, x - 5, 211, '#794638', .8); line(c, x + 4, 191, x + 4, 211, '#794638', .8);
      }
      // Sparse pines frame the courtyard.
      for (const [x, height, dir] of [[38, 168, 1], [115, 115, 1], [956, 143, -1], [892, 101, -1]]) {
        const base = 268, trunk = '#172c36'; path(c, [x - 10, base, x - 3, base - height, x + 9 * dir, base - height - 7, x + 7, base], trunk);
        for (let i = 0; i < 5; i++) {
          const y = base - height + 18 + i * 20, length = 36 + i * 12;
          path(c, [x, y - 8, x + dir * length, y + 2, x + dir * (length + 17), y + 10, x - dir * 30, y + 11], '#203c43');
          line(c, x, y + 11, x + dir * length, y + 3, '#182b34', 2);
        }
      }
      const floor = c.createLinearGradient(0, 242, 0, H); floor.addColorStop(0, '#546362'); floor.addColorStop(.48, '#34474b'); floor.addColorStop(1, '#1a2832');
      c.fillStyle = floor; c.fillRect(0, 245, W, H - 245);
      // Perspective slate joints reinforce movement depth.
      for (let x = -700; x <= 1600; x += 110) line(c, 500 + (x - 500) * .36, 246, x, H, '#687675', .8);
      for (const y of [256, 275, 302, 341, 393, 463, 553]) line(c, 0, y, W, y, '#596c6b', 1);
      for (let i = 0; i < 370; i++) {
        const y = 249 + r() * 311, x = r() * W;
        line(c, x, y, x + 1 + r() * (y - 210) * .042, y - r() * 2, i % 3 ? '#2b3b40' : '#9b9d85', .6);
      }
      for (const x of [102, 897]) {
        ellipse(c, x, 265, 60, 12, '#9f9180', .15); ellipse(c, x, 265, 46, 8, '#a6916e', .12);
      }
      const vignette = c.createRadialGradient(510, 288, 210, 500, 280, 580);
      vignette.addColorStop(0, 'rgba(4,10,16,0)'); vignette.addColorStop(1, 'rgba(3,8,14,.55)');
      c.fillStyle = vignette; c.fillRect(0, 0, W, H);
    }
    burst(x, y, color, count, speed = 140) {
      const available = Math.max(0, this.config.particles - this.particles.length), n = Math.min(count, available);
      for (let i = 0; i < n; i++) {
        const theta = this.rng() * TAU, velocity = speed * (.5 + this.rng());
        this.particles.push({ x, y: y - 40, vx: Math.cos(theta) * velocity, vy: Math.sin(theta) * velocity,
          life: .16 + this.rng() * .42, max: .6, color, size: 1 + this.rng() * 3 });
      }
    }
    consume(events) {
      for (const event of events) {
        const { type, x = 500, y = 345 } = event;
        if (type === 'deflect') { this.burst(x, y, '#ffe9a5', 32, 240); this.rings.push({ x, y: y - 45, t: .32, max: .32, color: '#f5cd76' }); this.shake = 7; this.flare = .19; this.hitColor = '#ffe5a0'; this.addText(x, y, '完美弹反', '#ffe6a1'); }
        else if (type === 'block') { this.burst(x, y, '#8eafb7', 13, 150); this.shake = Math.max(this.shake, 3); this.addText(x, y, '格挡', '#b5d0d2'); }
        else if (type === 'strike' || type === 'bossBlock') { this.burst(x, y, type === 'strike' ? '#efa76b' : '#a0b8c0', 15, 135); this.shake = 4; }
        else if (type === 'hurt') { this.burst(x, y, '#dd735d', 20, 160); this.shake = 9; this.flare = .17; this.hitColor = '#ff594d'; this.addText(x, y, `-${event.amount}`, '#ffb3a4'); }
        else if (type === 'evade') { this.burst(x, y, '#79c9cf', 12, 105); this.addText(x, y, '闪避', '#9de2e2'); }
        else if (type === 'stagger') { this.rings.push({ x, y, t: .6, max: .6, color: event.target === 'boss' ? '#efb36a' : '#b77e6c' }); this.shake = 9; this.addText(x, y, event.target === 'boss' ? '架势崩解' : '失衡', '#edb46f'); }
        else if (type === 'execution') { this.burst(x, y, '#ffb26f', 34, 265); this.rings.push({ x, y: y - 30, t: .75, max: .75, color: '#ffbb76' }); this.shake = 12; this.flare = .42; this.hitColor = '#ffcc86'; this.addText(x, y, '斩决', '#ffdb9f'); }
        else if (type === 'heal') { this.burst(x, y, '#8bd9bb', 18, 72); this.addText(x, y, '恢复', '#b1e9c3'); }
      }
      if (this.rings.length > 9) this.rings.splice(0, this.rings.length - 9);
    }
    addText(x, y, label, color) {
      if (this.floaters.length >= 7) this.floaters.shift();
      this.floaters.push({ x, y: y - 85, label, color, life: .85 });
    }
    draw(state, visualDt = 0) {
      const c = this.ctx, scaleX = this.canvas.width / W, scaleY = this.canvas.height / H;
      c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(this.back, 0, 0);
      c.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      this.shake = Math.max(0, this.shake - visualDt * 36); this.flare = Math.max(0, this.flare - visualDt);
      const shake = this.quality === 'low' ? 0 : this.shake;
      c.save(); if (shake) c.translate((this.rng() - .5) * shake, (this.rng() - .5) * shake * .5);
      for (let i = 0; i < this.config.embers; i++) {
        const e = this.embers[i], x = (e.x + state.time * e.speed) % W, y = (e.y - state.time * 12 + H * 100) % H;
        ellipse(c, x, y, 1, 1.8, '#e0b57c', .2 + .12 * Math.sin(state.time + e.phase));
      }
      this.drawTelegraph(c, state);
      const ordered = [{ entity: state.player, boss: false }, { entity: state.boss, boss: true }].sort((a, b) => a.entity.y - b.entity.y);
      for (const o of ordered) this.drawFighter(c, o.entity, o.boss, state.time);
      for (const r of this.rings) {
        r.t -= visualDt; const progress = 1 - r.t / r.max; if (r.t <= 0) continue;
        c.strokeStyle = r.color; c.lineWidth = 2.5 * (1 - progress); c.globalAlpha = .85 * (1 - progress); c.beginPath(); c.ellipse(r.x, r.y, 8 + progress * 92, 8 + progress * 35, 0, 0, TAU); c.stroke(); c.globalAlpha = 1;
      }
      this.rings = this.rings.filter(r => r.t > 0);
      for (const p of this.particles) {
        p.life -= visualDt; p.x += p.vx * visualDt; p.y += p.vy * visualDt; p.vy += 260 * visualDt;
        if (p.life <= 0) continue;
        c.globalAlpha = Math.min(1, p.life / .25); line(c, p.x, p.y, p.x - p.vx * .035, p.y - p.vy * .035, p.color, p.size); c.globalAlpha = 1;
      }
      this.particles = this.particles.filter(p => p.life > 0);
      for (const f of this.floaters) {
        f.life -= visualDt; f.y -= visualDt * 24;
        if (f.life <= 0) continue;
        c.globalAlpha = Math.min(1, f.life * 4); c.font = 'bold 17px system-ui,"Microsoft YaHei UI",sans-serif'; c.textAlign = 'center'; c.strokeStyle = '#101921'; c.lineWidth = 4; c.strokeText(f.label, f.x, f.y); c.fillStyle = f.color; c.fillText(f.label, f.x, f.y); c.globalAlpha = 1;
      }
      this.floaters = this.floaters.filter(f => f.life > 0);
      c.restore();
      if (this.flare > 0) { c.globalAlpha = Math.min(.22, this.flare * .5); c.fillStyle = this.hitColor; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
    }
    drawTelegraph(c, state) {
      const b = state.boss, a = E.ATTACKS[b.attack];
      if (b.action !== 'windup' || !a) return;
      const progress = E.CLAMP(1 - b.timer / b.actionDuration, 0, 1), danger = a.kind !== 'normal';
      c.save(); c.translate(b.x, b.y); c.scale(1, 1 / 1.4);
      c.rotate(Math.atan2(b.aimY * 1.4, b.aimX));
      const cone = a.kind === 'thrust' ? .77 : 1.48, range = a.range + (a.kind === 'thrust' ? 35 : 4);
      c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, range, -cone, cone); c.closePath();
      c.fillStyle = danger ? `rgba(224,66,49,${.08 + progress * .12})` : `rgba(229,171,77,${.05 + progress * .09})`; c.fill();
      c.strokeStyle = danger ? '#dd745e' : '#a98e5f'; c.lineWidth = 1.5; c.globalAlpha = .4 + progress * .4; c.stroke(); c.restore();
      c.globalAlpha = 1;
      const x = b.x, y = b.y - 130;
      c.strokeStyle = '#15202a'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(x - 26, y); c.lineTo(x + 26, y); c.stroke();
      line(c, x - 26, y, x - 26 + 52 * progress, y, danger ? '#f28265' : '#ecbf79', 4);
      c.textAlign = 'center'; c.font = `bold ${danger ? 20 : 13}px system-ui,"Microsoft YaHei UI",sans-serif`; c.fillStyle = danger ? '#ffa28b' : '#fde1a2'; c.fillText(danger ? '危' : a.label, x, y - 8); c.lineCap = 'butt';
    }
    drawFighter(c, e, boss, time) {
      const scale = (boss ? 1.22 : 1) * (.9 + (e.y - 250) / 780), face = e.face || 1;
      const action = e.action, progress = E.CLAMP(e.actionDuration ? 1 - e.timer / e.actionDuration : 0, 0, 1);
      const dead = action === 'dead', stagger = action === 'stagger', attack = action === 'attack' || action === 'strike', windup = action === 'windup';
      const walk = action === 'approach' ? Math.sin(time * 13) : action === 'dodge' ? Math.sin(time * 22) : Math.sin(time * 3) * .12;
      ellipse(c, e.x, e.y + 2, 32 * scale, 10 * scale, '#07121b', .51);
      c.save(); c.translate(e.x, e.y); c.scale(face * scale, scale);
      if (dead) { c.rotate(Math.PI * .43); c.globalAlpha = .75; }
      if (action === 'dodge') c.rotate(-.28 * Math.sin(progress * Math.PI));
      if (stagger) { c.translate(0, 14); c.rotate(.13); }
      const colors = boss ? { cloth: '#805952', edge: '#b28869', dark: '#352a32', light: '#a47a64', metal: '#c29d7d', skin: '#bdac8b', sash: '#db865b' } : { cloth: '#3c6266', edge: '#6fa6a0', dark: '#20333e', light: '#709594', metal: '#c2c9bc', skin: '#e0c6a4', sash: '#b67a4d' };
      c.lineCap = 'round';
      // Legs, split outer coat, cloth layering.
      const lx = -15 - walk * 8, rx = 14 + walk * 8, yk = stagger ? -21 : -31;
      line(c, -10, -39, lx, yk, colors.dark, 14); line(c, 11, -39, rx, yk, colors.dark, 14);
      line(c, lx, yk, lx - 5, -3, '#101b25', 10); line(c, rx, yk, rx + 5, -3, '#101b25', 10);
      line(c, lx - 7, -3, lx + 5, -3, colors.light, 4); line(c, rx - 2, -3, rx + 11, -3, colors.light, 4);
      path(c, [-16, -50, 17, -49, 24 + walk * 3, -22, 3, -28, -6, -20, -28 - walk * 8, -23], colors.dark);
      path(c, [-16, -49, 11, -49, 3, -30, -23, -23, -6, -47], colors.cloth);
      path(c, [-17, -81, 17, -81, 21, -52, 11, -42, -15, -42, -21, -57], colors.cloth);
      path(c, [-17, -80, -3, -82, 9, -59, -3, -44, -17, -45, -21, -58], colors.light);
      path(c, [14, -81, 21, -66, 18, -48, 12, -44, 7, -62], colors.dark);
      line(c, -18, -48, 17, -48, colors.sash, 5); line(c, -13, -46, 7, -63, colors.edge, 2);
      // Coat scarf and shoulder plates.
      if (boss) {
        path(c, [-30, -81, -11, -88, -8, -69, -26, -68], colors.metal);
        path(c, [10, -87, 29, -77, 28, -65, 11, -70], colors.metal);
        line(c, -24, -79, -13, -73, '#e0bb8d', 2); line(c, 15, -80, 25, -74, '#e0bb8d', 2);
      } else {
        path(c, [-8, -86, 12, -87, 14, -77, -11, -75], colors.sash);
        path(c, [-8, -80, -40 - walk * 10, -64 + Math.sin(time * 8) * 4, -30, -76, -12, -85], '#a06d48');
      }
      // Head / stylized masked keeper.
      ellipse(c, 2, -95, 12, 15, colors.skin);
      if (boss) {
        path(c, [-16, -96, -9, -112, 4, -119, 16, -108, 19, -96, 8, -91], '#554346');
        path(c, [-12, -94, 15, -94, 12, -81, 1, -77, -10, -84], '#c6a77f');
        path(c, [-11, -111, -22, -123, -17, -102, -7, -103], '#bd9068');
        path(c, [11, -111, 22, -123, 18, -102, 7, -103], '#bd9068');
        line(c, 0, -93, 13, -95, '#261e27', 2.6); line(c, 3, -87, 10, -84, '#71443c', 1.8);
      } else {
        path(c, [-13, -92, -14, -105, -5, -114, 9, -109, 15, -100, 7, -98, 2, -90, -7, -90], '#202f39');
        path(c, [-10, -105, -21, -113, -25, -111, -18, -100, -12, -99], '#202f39');
        line(c, 7, -95, 13, -96, '#23313a', 2.2);
      }
      // Arm and blade pose; the same time base drives both combat and rendering.
      let angle = -.35, handX = 23, handY = -62;
      if (windup) { angle = -1.95 + progress * .48; handX = 9; handY = -83; }
      if (attack) { angle = -2.2 + progress * 3.0; handX = 24; handY = -65; }
      if (action === 'guard') { angle = -1.62; handX = 29; handY = -59; }
      if (action === 'dodge') { angle = -.1; handX = 9; handY = -45; }
      if (stagger || dead || action === 'hurt') { angle = 1.05; handX = 17; handY = -48; }
      if (action === 'heal') { angle = 1.2; handX = 14; handY = -79; ellipse(c, 23, -80, 6, 8, '#8bcbb4', .95); }
      if (action === 'execution') { angle = -.3 + progress * 1.3; handX = 30; handY = -65; }
      line(c, -14, -76, -20, -59, colors.dark, 12); line(c, -20, -59, handX - 7, handY + 2, colors.light, 9);
      line(c, 15, -76, 21, -67, colors.dark, 13); line(c, 21, -67, handX, handY, colors.cloth, 9);
      ellipse(c, handX, handY, 5.5, 5.5, colors.skin);
      c.save(); c.translate(handX, handY); c.rotate(angle);
      line(c, -16, 0, 5, 0, '#3a2525', 5); line(c, 3, -7, 3, 7, colors.sash, 3.5);
      const len = boss ? 75 : 65;
      path(c, [5, -3, len - 7, -3, len + 3, -5, len, 2, 5, 2], '#d2ddd5');
      line(c, 10, -2.5, len - 1, -2.5, '#f4e5c2', 1.2); line(c, 8, 2, len - 4, 2, '#6e9197', 1.2);
      if (windup) { const spark = .4 + .6 * Math.pow(progress, 4); ellipse(c, len, -3, 8 * spark, 8 * spark, boss && e.attack && E.ATTACKS[e.attack].kind !== 'normal' ? '#f58e74' : '#ffdd93', spark); }
      c.restore();
      if (attack) {
        c.globalAlpha = Math.sin(Math.PI * progress) * .62; c.strokeStyle = boss ? '#dca779' : '#a5e2e1'; c.lineWidth = boss ? 8 : 6;
        c.beginPath(); c.ellipse(11, -63, boss ? 92 : 76, 60, .12, angle - .7, angle + .3); c.stroke(); c.globalAlpha = 1;
      }
      if (action === 'guard') { c.globalAlpha = e.parryAge < .155 ? .85 : .25; c.strokeStyle = e.parryAge < .155 ? '#ffe7a4' : '#87bec4'; c.lineWidth = 2.5; c.beginPath(); c.ellipse(14, -54, 44, 58, 0, -1.26, 1.26); c.stroke(); c.globalAlpha = 1; }
      if (action === 'dodge' && this.quality !== 'low') { c.globalAlpha = .18; c.fillStyle = '#b9e0d5'; c.fillRect(-59, -70, 16, 34); c.fillRect(-79, -63, 15, 23); c.globalAlpha = 1; }
      c.restore();
      if (boss && stagger) { ellipse(c, e.x, e.y - 89, 9, 9, '#e7b674', .9 + Math.sin(time * 10) * .1); }
    }
  }
  root.IronParryRenderer = Renderer;
})(globalThis);
