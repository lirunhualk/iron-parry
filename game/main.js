(function (root) {
  'use strict';
  const E = root.IronParryEngine, $ = id => document.getElementById(id);
  const stage = $('stage'), canvas = $('arena'), screen = $('screen'), primary = $('primary'), secondary = $('secondary');
  let renderer;
  try { renderer = new root.IronParryRenderer(canvas); }
  catch (_) { $('screenTitle').textContent = '需要 Canvas 2D'; $('screenBody').textContent = '请用支持 Canvas 2D 的新版 Microsoft Edge、Chrome 或 Firefox 打开。'; primary.disabled = true; return; }
  const audio = new root.IronParryAudio();
  let state = E.create(), ready = false, paused = false, last = null, accumulator = 0, frameCount = 0, frameTime = 0, slowWindows = 0, actualQuality = 'medium';
  let framePending = false;
  const activeKeys = new Set(), activePointers = new Map(), presses = new Map();
  // Device state suppresses repeated events; simulation state advances only at tick boundaries.
  const simHeld = new Map(), edges = [];
  const KEYS = { KeyW: 'up', ArrowUp: 'up', KeyA: 'left', ArrowLeft: 'left', KeyS: 'down', ArrowDown: 'down', KeyD: 'right', ArrowRight: 'right', KeyJ: 'attack', KeyK: 'guard', Space: 'dodge', KeyL: 'dodge', KeyQ: 'heal', KeyF: 'execute' };
  const actionNames = ['attack', 'guard', 'dodge', 'heal', 'execute'];
  const coarse = root.matchMedia && root.matchMedia('(pointer: coarse)').matches;
  const touch = $('touchControls'); touch.hidden = !coarse; $('touchToggle').setAttribute('aria-pressed', String(coarse));
  const qualityChoice = $('quality'), qualityOrder = ['low', 'medium', 'high'];
  function readPrefs() {
    try { const v = localStorage.getItem('iron-parry:quality'); if (['auto','high','medium','low'].includes(v)) qualityChoice.value = v; } catch (_) {}
  }
  // Coalesce invalidations into a single RAF. Only active combat schedules another frame.
  function requestFrame() {
    if (framePending) return;
    framePending = true; root.requestAnimationFrame(loop);
  }
  function isPlaying() { return ready && !paused && state.mode === 'playing'; }
  function applyQuality(value, persist = true) {
    if (value === 'auto') { actualQuality = coarse ? 'low' : 'medium'; }
    else actualQuality = value;
    if (persist) try { localStorage.setItem('iron-parry:quality', value); } catch (_) {}
    renderer.resize(actualQuality); slowWindows = 0; frameTime = 0; frameCount = 0;
    $('perfLabel').textContent = `${qualityChoice.value === 'auto' ? '自动 · ' : ''}${{low:'低画质',medium:'中画质',high:'高画质'}[actualQuality]}`;
    requestFrame();
  }
  readPrefs(); applyQuality(qualityChoice.value, false);
  qualityChoice.addEventListener('change', () => { applyQuality(qualityChoice.value); if (ready && !paused) canvas.focus({ preventScroll: true }); });
  function resize() { renderer.resize(actualQuality); requestFrame(); }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(stage);
  else root.addEventListener('resize', resize);
  function resetInputs() {
    activeKeys.clear(); activePointers.clear(); presses.clear(); simHeld.clear(); edges.length = 0;
    document.querySelectorAll('.touch-controls .active').forEach(el => el.classList.remove('active'));
  }
  function edge(source, action, down, event) {
    const now = performance.now();
    // Modern DOM timestamps share performance.now's clock. Fall back for synthetic/legacy timestamps.
    const stamp = event?.timeStamp;
    const at = Number.isFinite(stamp) && stamp >= 0 && stamp <= now ? stamp : now;
    const item = { source, action, down, at };
    // Input dispatch can be delayed/out of order. Keep a stable timestamp order.
    let i = edges.length;
    while (i && edges[i-1].at > at) i--;
    edges.splice(i, 0, item);
  }
  function setPointer(key, value, event) {
    if (activePointers.has(key)) return;
    activePointers.set(key, value); edge(`p:${key}`, value.action, true, event);
  }
  function clearPointer(key, event) {
    const value = activePointers.get(key); if (!value) return;
    activePointers.delete(key); edge(`p:${key}`, value.action, false, event);
    value.element?.classList.remove('active');
  }
  function held(action) { for (const value of simHeld.values()) if (value === action) return true; return false; }
  function inputFrame(tick) {
    // A late key or pointer event cannot defend against an earlier simulated impact.
    while (edges.length && edges[0].at <= tick + 1e-6) {
      const {source, action, down, at} = edges.shift();
      if (down) {
        simHeld.set(source, action);
        if (actionNames.includes(action)) presses.set(action, at + (action === 'guard' ? 115 : 165));
      } else simHeld.delete(source);
    }
    const input = { x: Number(held('right')) - Number(held('left')), y: Number(held('down')) - Number(held('up')), guardHeld: held('guard') };
    for (const action of actionNames) {
      if (presses.has(action) && presses.get(action) < tick) presses.delete(action);
      input[`${action}Pressed`] = presses.has(action);
    }
    return input;
  }
  function resetClock() {
    last = performance.now(); accumulator = 0; frameTime = 0; frameCount = 0; slowWindows = 0;
  }
  function consumeInput(before, input) {
    // Keep a brief attack/dodge buffer through recovery; remove after a real action or expiry.
    const p = state.player;
    if (input.guardPressed) presses.delete('guard');
    if (input.attackPressed && (p.action === 'attack' && (before !== 'attack' || p.timer >= p.actionDuration - .0001) || p.action === 'execution')) presses.delete('attack');
    if (input.dodgePressed && p.action === 'dodge' && before !== 'dodge') presses.delete('dodge');
    if (input.healPressed && p.action === 'heal' && before !== 'heal') presses.delete('heal');
    if (input.executePressed && p.action === 'execution') presses.delete('execute');
  }
  function showScreen(kind) {
    screen.hidden = false; $('resultStats').hidden = true; secondary.hidden = true;
    const stats = $('resultStats');
    if (kind === 'ready') return;
    if (kind === 'pause') {
      $('eyebrow').textContent = '刀锋暂止'; $('screenTitle').textContent = '休整'; $('subtitle').textContent = 'PAUSED';
      $('screenBody').textContent = '呼吸，集中注意力。下一次出刀，看准最后一瞬。'; primary.innerHTML = '继续战斗 <span>→</span>'; secondary.hidden = false; $('menuNote').textContent = '按 Esc 继续';
    } else {
      const won = kind === 'victory'; $('eyebrow').textContent = won ? '第一幕 · 斩铁' : '第一幕 · 未竟';
      $('screenTitle').textContent = won ? '山门已开' : '刀折未尽'; $('subtitle').textContent = won ? 'VICTORY' : 'DEFEAT';
      $('screenBody').textContent = won ? '以刀化刀，铜面守门人的两道印记皆已破除。' : '每一次倒下都是一次练习。看准招式最后的亮刃时机，别让格挡积满架势。';
      primary.innerHTML = '再战一回 <span>↗</span>'; $('menuNote').textContent = '相同的起始种子，可以重复练习招式';
      stats.replaceChildren();
      for (const [label, value] of [['完美弹反', state.stats.deflects], ['有效斩击', state.stats.landed], ['用时', `${Math.floor(state.time / 60)}:${String(Math.floor(state.time % 60)).padStart(2,'0')}`]]) {
        const box = document.createElement('div'), num = document.createElement('strong'); num.textContent = value; box.append(num, label); stats.append(box);
      }
      stats.hidden = false;
    }
    primary.focus({ preventScroll: true });
  }
  function start() {
    state = E.create(); ready = true; paused = false; resetClock(); resetInputs(); renderer.particles.length = 0; renderer.rings.length = 0; renderer.floaters.length = 0; renderer.shake = renderer.flare = 0;
    screen.hidden = true; stage.dataset.mode = 'playing'; $('pause').disabled = false; $('pause').textContent = '暂停 Esc';
    audio.unlock(); canvas.focus?.({ preventScroll: true });
    updateHud(); requestFrame();
  }
  function togglePause(force = null) {
    if (!ready || state.mode !== 'playing') return;
    const next = force === null ? !paused : Boolean(force);
    if (paused === next) return;
    paused = next; state.paused = next; resetClock(); resetInputs();
    stage.dataset.mode = paused ? 'pause' : 'playing'; $('pause').textContent = paused ? '继续 Esc' : '暂停 Esc';
    if (paused) showScreen('pause'); else { screen.hidden = true; audio.unlock(); canvas.focus?.({ preventScroll: true }); }
    requestFrame();
  }
  primary.addEventListener('click', () => paused ? togglePause(false) : start());
  secondary.addEventListener('click', start); $('pause').addEventListener('click', () => togglePause());
  $('sound').addEventListener('click', () => { audio.enabled = !audio.enabled; $('sound').textContent = audio.enabled ? '声音 开' : '声音 关'; $('sound').setAttribute('aria-pressed', String(audio.enabled)); if (audio.enabled) audio.unlock(); if (ready && !paused) canvas.focus({ preventScroll: true }); });
  $('touchToggle').addEventListener('click', () => { touch.hidden = !touch.hidden; $('touchToggle').setAttribute('aria-pressed', String(!touch.hidden)); resetInputs(); if (ready && !paused) canvas.focus({ preventScroll: true }); });
  root.addEventListener('keydown', event => {
    if (event.code === 'Escape') { event.preventDefault(); togglePause(); return; }
    if (!KEYS[event.code] || !ready || paused || state.mode !== 'playing' || /^(SELECT|INPUT|TEXTAREA|BUTTON)$/.test(event.target?.tagName) && event.target !== canvas) return;
    event.preventDefault(); if (event.repeat || activeKeys.has(event.code)) return;
    activeKeys.add(event.code); edge(`k:${event.code}`, KEYS[event.code], true, event);
  });
  root.addEventListener('keyup', event => { if (activeKeys.has(event.code)) { activeKeys.delete(event.code); edge(`k:${event.code}`, KEYS[event.code], false, event); event.preventDefault(); } });
  canvas.tabIndex = 0;
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('pointerdown', event => {
    if (!ready || paused || state.mode !== 'playing') return;
    if (event.pointerType === 'touch' && !touch.hidden) return;
    if (event.button !== 0 && event.button !== 2) return;
    event.preventDefault(); canvas.focus({ preventScroll: true });
    const act = event.button === 2 ? 'guard' : 'attack';
    setPointer(`${event.pointerId}:${event.button}`, { action: act }, event);
    if (event.button === 2) canvas.setPointerCapture?.(event.pointerId);
  });
  function releasePointer(event) {
    for (const [key, value] of activePointers) {
      if (!key.startsWith(`${event.pointerId}:`) || event.type === 'pointerup' && !key.endsWith(`:${event.button}`)) continue;
      clearPointer(key, event);
    }
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      for (const [key, value] of activePointers) if (key.startsWith(`${event.pointerId}:`)) { clearPointer(key, event); }
    }
  }
  root.addEventListener('pointerup', releasePointer); root.addEventListener('pointercancel', releasePointer);
  // Chorded mouse button changes arrive as pointermove with button=0 or 2.
  // Ordinary movement has button=-1; its held mask is not a new press.
  function releaseAbsentMouseButtons(event) {
    if (event.pointerType !== 'mouse') return;
    for (const [button, mask] of [[0, 1], [2, 2]]) {
      if (!(event.buttons & mask)) clearPointer(`${event.pointerId}:${button}`, event);
    }
  }
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || !isPlaying()) return;
    releaseAbsentMouseButtons(event);
    const mask = event.button === 0 ? 1 : event.button === 2 ? 2 : 0;
    if (mask && (event.buttons & mask)) {
      setPointer(`${event.pointerId}:${event.button}`, { action: event.button === 2 ? 'guard' : 'attack' }, event);
    }
  });
  // Partial releases can also occur outside the canvas. Never start an action there.
  root.addEventListener('pointermove', releaseAbsentMouseButtons);
  canvas.addEventListener('lostpointercapture', releasePointer);
  touch.querySelectorAll('button').forEach(button => {
    button.addEventListener('pointerdown', event => {
      if (!ready || paused || state.mode !== 'playing') return;
      event.preventDefault(); const action = button.dataset.act || button.dataset.move;
      const key = `${event.pointerId}:${event.button}`;
      setPointer(key, { action, element: button }, event); button.classList.add('active'); button.setPointerCapture?.(event.pointerId);
    });
    button.addEventListener('lostpointercapture', releasePointer);
    button.addEventListener('contextmenu', event => event.preventDefault());
  });
  root.addEventListener('blur', () => { resetInputs(); if (ready && state.mode === 'playing') togglePause(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && ready && state.mode === 'playing') togglePause(true); });
  const barCache = new Map();
  function bar(id, percentage, hot = false) {
    const value = Math.round(E.CLAMP(percentage, 0, 100) * 2) / 2, key = `${value}/${hot}`;
    if (barCache.get(id) === key) return; barCache.set(id, key);
    $(id).style.width = `${value}%`; $(id).classList.toggle('hot', hot);
  }
  function setText(id, string) { if ($(id).textContent !== string) $(id).textContent = string; }
  function updateHud() {
    const p = state.player, b = state.boss;
    bar('bossHp', b.hp); bar('bossPosture', b.posture, b.posture >= 80); bar('playerHp', p.hp); bar('playerPosture', p.posture, p.posture >= 80);
    setText('healthText', `${Math.ceil(p.hp)} / 100`); setText('healText', `${p.healCharges} 次药葫芦`); setText('phase', b.phase === 1 ? '第一阶段' : '第二阶段 · 怒');
    $('seal1').classList.toggle('spent', b.seals < 2); $('seal2').classList.toggle('spent', b.seals < 1);
    const hint = $('combatHint'); let message = '', style = '';
    if (b.action === 'stagger') { message = E.distance(p, b) <= 165 ? '架势崩解！ F / J 斩决' : '靠近守门人 · F 斩决'; style = 'execute'; }
    else if (b.action === 'transition') { message = '铜面破裂 · 第二阶段'; style = 'danger'; }
    else if (b.action === 'windup' && E.ATTACKS[b.attack]?.kind !== 'normal') { message = E.ATTACKS[b.attack].label + ' · 空格闪避'; style = 'danger'; }
    else if (p.action === 'stagger') { message = '自身架势崩解 · 当心！'; style = 'danger'; }
    else if (state.time < 4 && b.action === 'windup') message = '等出刀的最后一瞬 · K 弹反';
    if (hint.textContent !== message) hint.textContent = message;
    const className = `combat-hint ${style}`.trim(); if (hint.className !== className) hint.className = className;
    // Accessible diagnostic values are updated without exposing or accepting gameplay mutations.
    stage.dataset.deflects = String(state.stats.deflects); stage.dataset.playerHp = String(p.hp); stage.dataset.bossHp = String(b.hp); stage.dataset.phase = String(b.phase); stage.dataset.seals = String(b.seals);
  }
  function loop(now) {
    framePending = false;
    // RAF timestamps may predate a start/resume handler in the same frame.
    now = last === null ? now : Math.max(now, last);
    const elapsed = last === null ? 0 : (now - last) / 1000, seconds = Math.min(.1, elapsed); last = now;
    const wasPlaying = isPlaying();
    if (wasPlaying) {
      frameTime += elapsed; frameCount += 1;
      accumulator += seconds; let steps = 0; let observedEvents = [];
      while (accumulator + 1e-9 >= E.STEP && steps < 6 && state.mode === 'playing') {
        // When long stalls are capped, retain the latest wall-clock interval;
        // older input edges enter at the first retained tick, never before their timestamp.
        const tick = now - (accumulator - E.STEP) * 1000;
        const input = inputFrame(tick), before = state.player.action;
        E.step(state, input); consumeInput(before, input); observedEvents.push(...state.events);
        accumulator = Math.max(0, accumulator - E.STEP); steps += 1;
      }
      if (steps === 6 && accumulator > E.STEP) accumulator = E.STEP;
      if (observedEvents.length) { renderer.consume(observedEvents); audio.consume(observedEvents); }
      if (steps) updateHud();
      if (state.mode !== 'playing') { stage.dataset.mode = state.mode; resetInputs(); $('pause').disabled = true; showScreen(state.mode); }
      if (frameTime >= 1.2) {
        const fps = Math.round(frameCount / frameTime); setText('fps', `${fps} FPS`);
        slowWindows = fps < 47 ? slowWindows + 1 : 0; frameTime = 0; frameCount = 0;
        // Downgrade, never oscillate upward during a duel. Fixed physics is unaffected.
        if (qualityChoice.value === 'auto' && slowWindows >= 2 && actualQuality !== 'low') {
          actualQuality = qualityOrder[qualityOrder.indexOf(actualQuality) - 1]; renderer.resize(actualQuality);
          setText('perfLabel', `自动 · ${{low:'低画质',medium:'中画质'}[actualQuality]}`); slowWindows = 0;
        }
      }
    } else accumulator = 0;
    // Ready, pause and result scenes remain on the canvas without animation.
    renderer.draw(state, wasPlaying ? Math.min(seconds, .05) : 0);
    if (isPlaying()) requestFrame();
  }
  updateHud(); requestFrame();
})(globalThis);
