'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const E = require('../game/engine.js');
const source = fs.readFileSync(process.env.IRON_MAIN_FOR_TEST || require.resolve('../game/main.js'), 'utf8');

// Exercise the actual browser glue and real combat engine with a controlled RAF and clock.
// Rendering and DOM are stubs: tests track input, render scheduling, and draw counts, not GPU performance.
function harness(incoming = true, { autoStart = true, observer = false } = {}) {
  let clock = 1000, state, observedResize;
  const inputs = [], nodes = new Map(), frames = [], draws = [], sizes = [];
  function target(tagName = 'DIV') {
    const listeners = new Map();
    return { tagName, dataset: {}, style: {}, classList: { add(){}, remove(){}, toggle(){} },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      fire(type, extra = {}) { for (const fn of listeners.get(type) || []) fn({ type, target: this, timeStamp: clock, preventDefault(){}, ...extra }); },
      setAttribute(){}, focus(){}, setPointerCapture(){}, replaceChildren(){}, append(){}, querySelectorAll(){ return []; } };
  }
  const root = target(), doc = target(), touch = target('BUTTON'); touch.dataset.act = 'guard';
  function node(id) { if (!nodes.has(id)) nodes.set(id, target(id === 'arena' ? 'CANVAS' : 'DIV')); return nodes.get(id); }
  node('quality').value = 'auto'; node('touchControls').querySelectorAll = () => [touch];
  doc.getElementById = node; doc.createElement = () => target();
  Object.assign(root, {
    document: doc, performance: { now: () => clock }, localStorage: { getItem(){}, setItem(){} },
    requestAnimationFrame(fn) { frames.push(fn); }, matchMedia: () => ({ matches: false }),
    IronParryEngine: { ...E, create() {
      state = E.create();
      if (incoming) {
        Object.assign(state.player, { x: 400, y: 350, face: 1 });
        Object.assign(state.boss, { x: 510, y: 350, face: -1, action: 'windup', timer: E.STEP / 2, actionDuration: E.ATTACKS.cut.windup, attack: 'cut', aimX: -1, aimY: 0, attackHit: false, queued: [] });
      }
      return state;
    }, step(s, input) { inputs.push({ ...input }); E.step(s, input); } },
    IronParryRenderer: class { constructor(){ this.particles=[]; this.rings=[]; this.floaters=[]; } resize(quality){ sizes.push(quality); } draw(s, dt){ draws.push({ mode:s.mode, paused:s.paused, tick:s.tick, dt }); } consume(){} },
    IronParryAudio: class { unlock(){} consume(){} }
  });
  if (observer) root.ResizeObserver = class { constructor(fn) { observedResize = fn; } observe() {} };
  vm.runInNewContext(source, root);
  const at = (time, fn) => { clock = time; fn(); };
  const raf = time => at(time, () => { for (const frame of frames.splice(0)) frame(time); });
  const resize = () => observer ? observedResize() : root.fire('resize');
  raf(1000); if (autoStart) node('primary').fire('click');
  return { at, raf, node, touch, root, doc, inputs, draws, sizes, resize, get pending(){ return frames.length; }, get state(){ return state; }, key(time, code, down = true) { at(time, () => root.fire(down ? 'keydown' : 'keyup', { code, target: node('arena') })); } };
}
function replay(frames, events, incoming = true) {
  const h = harness(incoming);
  const agenda = [...frames.map(t => [t, () => h.raf(t)]), ...events.map(([t, fn]) => [t, () => h.at(t, () => fn(h))])].sort((a,b) => a[0] - b[0]);
  for (const [, fn] of agenda) fn();
  return h;
}
const press = (code, down = true) => h => h.root.fire(down ? 'keydown' : 'keyup', { code, target: h.node('arena') });
const fast = [1017,1034,1051];
const slow = [1051];
test('a late guard cannot retroactively deflect an earlier hit at slower frame rates', () => {
  for (const frames of [fast, [1034,1051], slow]) {
    const h = replay(frames, [[1031,press('KeyK')]]);
    assert.equal(h.state.tick, 3);
    assert.equal(h.state.player.hp, 83);
    assert.equal(h.state.stats.deflects, 0);
    assert.deepEqual(h.inputs.map(i => i.guardPressed), [false,true,false]);
  }
});
test('an early tap, including release before the first RAF, deflects consistently', () => {
  for (const frames of [fast,slow]) {
    const h = replay(frames, [[1008,press('KeyK')],[1012,press('KeyK',false)]]);
    assert.equal(h.state.player.hp, 100);
    assert.equal(h.state.stats.deflects, 1);
    assert.deepEqual(h.inputs.map(i => i.guardHeld), [false,false,false]);
  }
});
test('movement key down/up and independent key aliases are applied at matching ticks', () => {
  const events = [[1008,press('KeyD')],[1020,press('ArrowRight')],[1027,press('KeyD',false)],[1040,press('ArrowRight',false)]];
  const a = replay(fast,events,false), b = replay(slow,events,false);
  assert.deepEqual(a.inputs,b.inputs);
  assert.deepEqual(b.inputs.map(i=>i.x),[1,1,0]);
  assert.deepEqual(a.state,b.state);
});
test('mouse and touch guard edges preserve chronological down/up and independent sources', () => {
  for (const frames of [fast,slow]) {
    const mouse = { pointerId: 1, pointerType:'mouse', button:2, buttons:2 };
    const finger = { pointerId: 2, pointerType:'touch', button:0, buttons:1 };
    const h = replay(frames, [[1008,h=>h.node('arena').fire('pointerdown',mouse)], [1020,h=>h.touch.fire('pointerdown',finger)], [1027,h=>h.root.fire('pointerup',{ ...mouse, buttons:0 })], [1040,h=>h.root.fire('pointercancel',finger)]]);
    assert.deepEqual(h.inputs.map(i=>i.guardHeld),[true,true,false]);
    assert.equal(h.state.player.hp,100);
  }
});
test('pause/resume, blur, and restart discard pending and held input and stale time', () => {
  const h = harness(false);
  h.key(1008,'KeyD'); h.at(1010,()=>h.node('pause').fire('click')); h.raf(1200);
  h.at(2000,()=>h.node('pause').fire('click')); h.raf(2000); h.raf(2017);
  assert.equal(h.state.tick,1); assert.equal(h.inputs[0].x,0);
  h.key(2020,'KeyK'); h.key(2021,'KeyD'); h.at(2022,()=>h.root.fire('blur'));
  assert.equal(h.state.paused,true);
  h.at(2100,()=>h.node('secondary').fire('click')); h.raf(2117);
  assert.equal(h.state.tick,1);
  assert.equal(h.inputs.at(-1).guardPressed,false); assert.equal(h.inputs.at(-1).x,0);
});
test('capped catch-up uses recent input times and reports raw RAF rate', () => {
  const h = harness(false);
  h.key(1200,'KeyK'); h.raf(1250);
  assert.equal(h.state.tick,6);
  assert.deepEqual(h.inputs.map(i=>i.guardPressed),[false,false,true,false,false,false]);
  for(let t=1500;t<=2250;t+=250) h.raf(t);
  assert.equal(h.node('fps').textContent,'4 FPS');
});


test('ready scene sleeps at 120Hz; quality/resize invalidations coalesce into one static draw', () => {
  for (const observer of [false,true]) {
    const h = harness(false,{autoStart:false,observer});
    assert.equal(h.draws.length,1); assert.equal(h.pending,0);
    for(let i=1;i<=120;i++) h.raf(1000 + i*1000/120);
    assert.equal(h.draws.length,1); assert.equal(h.state.tick,0);
    h.at(2001,()=>{ h.node('quality').value='low'; h.node('quality').fire('change'); h.resize(); h.resize(); });
    assert.equal(h.pending,1); h.raf(2010);
    assert.equal(h.draws.length,2); assert.equal(h.draws.at(-1).dt,0); assert.equal(h.sizes.at(-1),'low');
    assert.equal(h.pending,0);
    h.at(2011,()=>h.node('touchToggle').fire('click')); assert.equal(h.node('touchControls').hidden,false);
    h.at(2012,()=>h.node('primary').fire('click')); assert.equal(h.pending,1);
    h.raf(2029); assert.equal(h.state.tick,1); assert.equal(h.pending,1);
  }
});
test('paused scene freezes even as settings change; resume and restart schedule one active frame', () => {
  const h=harness(false);
  h.raf(1017); h.raf(1034); const tick=h.state.tick;
  h.at(1040,()=>h.node('pause').fire('click')); assert.equal(h.pending,1);
  h.raf(1050); const count=h.draws.length;
  assert.equal(h.draws.at(-1).paused,true); assert.equal(h.draws.at(-1).dt,0); assert.equal(h.pending,0);
  for(let i=1;i<=120;i++) h.raf(1050+i*1000/120);
  assert.equal(h.draws.length,count); assert.equal(h.state.tick,tick);
  h.at(2100,()=>{h.node('quality').value='low';h.node('quality').fire('change');h.resize();}); h.raf(2117);
  assert.equal(h.draws.length,count+1); assert.equal(h.state.tick,tick);
  h.at(3000,()=>h.node('primary').fire('click')); assert.equal(h.pending,1); h.raf(3017);
  assert.equal(h.state.tick,tick+1); assert.equal(h.pending,1);
  h.at(3020,()=>{h.doc.hidden=true;h.doc.fire('visibilitychange');}); h.raf(3034);
  assert.equal(h.pending,0); assert.equal(h.state.paused,true);
  h.at(4000,()=>{h.doc.hidden=false;h.node('secondary').fire('click');}); assert.equal(h.pending,1);
  h.raf(4017); assert.equal(h.state.tick,1); assert.equal(h.state.paused,false);
});
test('defeat scene renders terminal frame, then sleeps until resize or retry', () => {
  const h=harness(true); h.state.player.hp=10;
  h.raf(1017); assert.equal(h.state.mode,'defeat'); assert.equal(h.draws.at(-1).mode,'defeat'); assert.equal(h.pending,0);
  const count=h.draws.length;
  h.raf(1050);h.raf(1100); assert.equal(h.draws.length,count);
  h.at(1200,()=>h.resize());h.raf(1217); assert.equal(h.draws.length,count+1);assert.equal(h.pending,0);
  h.at(1300,()=>h.node('primary').fire('click'));h.raf(1317);
  assert.equal(h.state.mode,'playing');assert.equal(h.state.tick,1);assert.equal(h.pending,1);
});

test('both mouse chord orders match keyboard attack/guard edges at each fixed tick', () => {
  for (const first of [0,2]) for (const frames of [fast,slow]) {
    const second=first===0?2:0, mask=button=>button===0?1:2;
    const mouse=(type,button,buttons)=>h=>h.node('arena').fire(type,{pointerId:1,pointerType:'mouse',button,buttons});
    const h=replay(frames,[
      [1008,mouse('pointerdown',first,mask(first))],
      [1020,mouse('pointermove',second,3)],
      [1027,mouse('pointermove',first,mask(second))],
      [1040,h=>h.root.fire('pointerup',{pointerId:1,pointerType:'mouse',button:second,buttons:0})]
    ],false);
    const a=first===0?'KeyJ':'KeyK', b=second===0?'KeyJ':'KeyK';
    const k=replay(frames,[[1008,press(a)],[1020,press(b)],[1027,press(a,false)],[1040,press(b,false)]],false);
    assert.deepEqual(h.inputs,k.inputs);
    assert.deepEqual(h.state,k.state);
  }
});

test('ordinary mouse motion with a held button after resume cannot synthesize a press', () => {
  const h=harness(true);
  h.at(1001,()=>h.node('arena').fire('pointerdown',{pointerId:1,pointerType:'mouse',button:2,buttons:2}));
  h.at(1002,()=>h.node('pause').fire('click'));
  h.raf(1017);
  h.at(2000,()=>h.node('primary').fire('click'));
  h.at(2005,()=>h.node('arena').fire('pointermove',{pointerId:1,pointerType:'mouse',button:-1,buttons:2}));
  h.raf(2017);
  assert.equal(h.inputs.at(-1).guardPressed,false);
  assert.equal(h.inputs.at(-1).guardHeld,false);
  assert.equal(h.state.player.hp,83);
  assert.equal(h.state.stats.deflects,0);
});

test('outside partial release clears just the released button; genuine re-press works', () => {
  const h=harness(false);
  const mouse=(t,target,type,button,buttons)=>h.at(t,()=>target.fire(type,{pointerId:1,pointerType:'mouse',button,buttons}));
  const canvas=h.node('arena');
  mouse(1008,canvas,'pointerdown',2,2);h.raf(1017);
  mouse(1020,canvas,'pointermove',0,3);h.raf(1034);
  mouse(1040,h.root,'pointermove',2,1);h.raf(1051);
  assert.equal(h.inputs.at(-1).guardHeld,false);
  mouse(1055,h.root,'pointermove',2,3);h.raf(1067);
  assert.equal(h.inputs.at(-1).guardHeld,false);
  mouse(1070,canvas,'pointermove',2,1);
  mouse(1072,canvas,'pointermove',2,3);h.raf(1084);
  assert.equal(h.inputs.at(-1).guardPressed,true);
  assert.equal(h.inputs.at(-1).guardHeld,true);
  mouse(1090,canvas,'lostpointercapture',-1,3);h.raf(1101);
  assert.equal(h.inputs.at(-1).guardHeld,false);
});
