(function (root) {
  'use strict';
  const E = root.IronParryEngine, $ = id => document.getElementById(id);
  const stage = $('stage'), canvas = $('arena'), screen = $('screen'), primary = $('primary'), secondary = $('secondary');
  let renderer;
  try { renderer = new root.IronParryRenderer(canvas); }
  catch (_) { $('screenTitle').textContent = '需要 Canvas 2D'; $('screenBody').textContent = '请用支持 Canvas 2D 的新版 Microsoft Edge、Chrome 或 Firefox 打开。'; primary.disabled = true; return; }
  const audio = new root.IronParryAudio();
  let state = E.create(), ready = false, paused = false, last = 0, accumulator = 0, frameCount = 0, frameTime = 0, slowWindows = 0, actualQuality = 'medium';
  const activeKeys = new Set(), activePointers = new Map(), presses = new Map();
  const KEYS = { KeyW: 'up', ArrowUp: 'up', KeyA: 'left', ArrowLeft: 'left', KeyS: 'down', ArrowDown: 'down', KeyD: 'right', ArrowRight: 'right', KeyJ: 'attack', KeyK: 'guard', Space: 'dodge', KeyL: 'dodge', KeyQ: 'heal', KeyF: 'execute' };
  const actionNames = ['attack', 'guard', 'dodge', 'heal', 'execute'];
  const coarse = root.matchMedia && root.matchMedia('(pointer: coarse)').matches;
  const touch = $('touchControls'); touch.hidden = !coarse; $('touchToggle').setAttribute('aria-pressed', String(coarse));
  const qualityChoice = $('quality'), qualityOrder = ['low', 'medium', 'high'];
  function readPrefs() {
    try { const v = localStorage.getItem('iron-parry:quality'); if (['auto','high','medium','low'].includes(v)) qualityChoice.value = v; } catch (_) {}
  }
  function applyQuality(value, persist = true) {
    if (value === 'auto') { actualQuality = coarse ? 'low' : 'medium'; }
    else actualQuality = value;
    if (persist) try { localStorage.setItem('iron-parry:quality', value); } catch (_) {}
    renderer.resize(actualQuality); slowWindows = 0; frameTime = 0; frameCount = 0;
    $('perfLabel').textContent = `${qualityChoice.value === 'auto' ? '自动 · ' : ''}${{low:'低画质',medium:'中画质',high:'高画质'}[actualQuality]}`;
  }
  readPrefs(); applyQuality(qualityChoice.value, false);
  qualityChoice.addEventListener('change', () => { applyQuality(qualityChoice.value); if (ready && !paused) canvas.focus({ preventScroll: true }); });
  function resize() { renderer.resize(actualQuality); }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(stage);
  else root.addEventListener('resize', resize);
  function resetInputs() {
    activeKeys.clear(); activePointers.clear(); presses.clear();
    document.querySelectorAll('.touch-controls .active').forEach(el => el.classList.remove('active'));
  }
  const pressed = action => { if (actionNames.includes(action)) presses.set(action, performance.now() + (action === 'guard' ? 115 : 165)); };
  function pointerHeld(action) { return Array.from(activePointers.values()).some(v => v.action === action); }
  function held(action) { return [...activeKeys].some(code => KEYS[code] === action) || pointerHeld(action); }
  function inputFrame() {
    const t = performance.now(), input = { x: Number(held('right')) - Number(held('left')), y: Number(held('down')) - Number(held('up')), guardHeld: held('guard') };
    for (const action of actionNames) {
      if (presses.has(action) && presses.get(action) < t) presses.delete(action);
      input[`${action}Pressed`] = presses.has(action);
    }
    return input;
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
    state = E.create(); ready = true; paused = false; accumulator = 0; resetInputs(); renderer.particles.length = 0; renderer.rings.length = 0; renderer.floaters.length = 0; renderer.shake = renderer.flare = 0;
    screen.hidden = true; stage.dataset.mode = 'playing'; $('pause').disabled = false; $('pause').textContent = '暂停 Esc';
    audio.unlock(); canvas.focus?.({ preventScroll: true });
    updateHud();
  }
  function togglePause(force = null) {
    if (!ready || state.mode !== 'playing') return;
    const next = force === null ? !paused : Boolean(force);
    if (paused === next) return;
    paused = next; state.paused = next; accumulator = 0; resetInputs();
    stage.dataset.mode = paused ? 'pause' : 'playing'; $('pause').textContent = paused ? '继续 Esc' : '暂停 Esc';
    if (paused) showScreen('pause'); else { screen.hidden = true; audio.unlock(); canvas.focus?.({ preventScroll: true }); }
  }
  primary.addEventListener('click', () => paused ? togglePause(false) : start());
  secondary.addEventListener('click', start); $('pause').addEventListener('click', () => togglePause());
  $('sound').addEventListener('click', () => { audio.enabled = !audio.enabled; $('sound').textContent = audio.enabled ? '声音 开' : '声音 关'; $('sound').setAttribute('aria-pressed', String(audio.enabled)); if (audio.enabled) audio.unlock(); if (ready && !paused) canvas.focus({ preventScroll: true }); });
  $('touchToggle').addEventListener('click', () => { touch.hidden = !touch.hidden; $('touchToggle').setAttribute('aria-pressed', String(!touch.hidden)); resetInputs(); if (ready && !paused) canvas.focus({ preventScroll: true }); });
  root.addEventListener('keydown', event => {
    if (event.code === 'Escape') { event.preventDefault(); togglePause(); return; }
    if (!KEYS[event.code] || !ready || paused || state.mode !== 'playing' || /^(SELECT|INPUT|TEXTAREA|BUTTON)$/.test(event.target?.tagName) && event.target !== canvas) return;
    event.preventDefault(); if (event.repeat || activeKeys.has(event.code)) return;
    activeKeys.add(event.code); pressed(KEYS[event.code]);
  });
  root.addEventListener('keyup', event => { if (activeKeys.has(event.code)) { activeKeys.delete(event.code); event.preventDefault(); } });
  canvas.tabIndex = 0;
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('pointerdown', event => {
    if (!ready || paused || state.mode !== 'playing') return;
    if (event.pointerType === 'touch' && !touch.hidden) return;
    if (event.button !== 0 && event.button !== 2) return;
    event.preventDefault(); canvas.focus({ preventScroll: true });
    const act = event.button === 2 ? 'guard' : 'attack';
    activePointers.set(`${event.pointerId}:${event.button}`, { action: act }); pressed(act);
    if (event.button === 2) canvas.setPointerCapture?.(event.pointerId);
  });
  function releasePointer(event) {
    for (const [key, value] of activePointers) {
      if (!key.startsWith(`${event.pointerId}:`) || event.type === 'pointerup' && !key.endsWith(`:${event.button}`)) continue;
      activePointers.delete(key); value.element?.classList.remove('active');
    }
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      for (const [key, value] of activePointers) if (key.startsWith(`${event.pointerId}:`)) { activePointers.delete(key); value.element?.classList.remove('active'); }
    }
  }
  root.addEventListener('pointerup', releasePointer); root.addEventListener('pointercancel', releasePointer);
  // Mouse auxiliary buttons do not produce separate pointerdown/up events when the
  // primary button is already pressed. Maintain the guard from the buttons mask.
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || !ready || paused || state.mode !== 'playing') return;
    const key = `${event.pointerId}:2`;
    if ((event.buttons & 2) && !activePointers.has(key)) { activePointers.set(key, { action:'guard' }); pressed('guard'); }
    if (!(event.buttons & 2)) activePointers.delete(key);
  });
  touch.querySelectorAll('button').forEach(button => {
    button.addEventListener('pointerdown', event => {
      if (!ready || paused || state.mode !== 'playing') return;
      event.preventDefault(); const action = button.dataset.act || button.dataset.move;
      const key = `${event.pointerId}:${event.button}`;
      activePointers.set(key, { action, element: button }); pressed(action); button.classList.add('active'); button.setPointerCapture?.(event.pointerId);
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
    const seconds = Math.min(.1, last ? (now - last) / 1000 : 0); last = now;
    if (ready && !paused && state.mode === 'playing') {
      frameTime += seconds; frameCount += 1;
      accumulator += seconds; let steps = 0; let observedEvents = [];
      while (accumulator >= E.STEP && steps < 6 && state.mode === 'playing') {
        const input = inputFrame(), before = state.player.action;
        E.step(state, input); consumeInput(before, input); observedEvents.push(...state.events);
        accumulator -= E.STEP; steps += 1;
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
    renderer.draw(state, !paused ? Math.min(seconds, .05) : 0); root.requestAnimationFrame(loop);
  }
  updateHud(); root.requestAnimationFrame(loop);
})(globalThis);
