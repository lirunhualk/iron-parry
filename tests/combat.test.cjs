'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../game/engine.js');
function closeBoss() { const s = E.create(); s.player.x=400; s.boss.x=510; s.player.y=s.boss.y=350; s.player.face=1; s.boss.face=-1; return s; }
function incoming(s, attack='cut', time=E.STEP/2) { Object.assign(s.boss,{action:'windup', timer:time, actionDuration:E.ATTACKS[attack].windup, attack, aimX:-1, aimY:0, attackHit:false, queued:[]}); return s; }
function advance(s, seconds, input={}) { for (let i=0;i<Math.ceil(seconds/E.STEP);i++) E.step(s,input); return s; }
test('state and fight progression are deterministic under identical inputs', () => {
  const a=E.create(51), b=E.create(51);
  for(let tick=0;tick<900;tick++) {
    const input={x:tick%130<30?1:0,y:tick%200<10?-1:0,attackPressed:tick%21===0,guardPressed:tick%51===0,guardHeld:tick%51<9,dodgePressed:tick%70===0};
    E.step(a,input); E.step(b,input);
    assert.deepEqual(a,b);
  }
});
test('perfect deflection is a short deliberate press; blocks deal posture instead of HP', () => {
  const s=incoming(closeBoss());
  E.step(s,{guardPressed:true,guardHeld:true});
  assert.equal(s.stats.deflects,1); assert.equal(s.player.hp,100); assert.equal(s.boss.posture,22);
  advance(s,.32,{guardHeld:true}); incoming(s);
  E.step(s,{guardHeld:true});
  assert.equal(s.stats.blocks,1); assert.equal(s.stats.deflects,1); assert.equal(s.player.hp,100); assert.ok(s.player.posture>28);
});
test('a guard tap survives until impact, but repeated pressing during cooldown is not another deflect', () => {
  const s=incoming(closeBoss(),'cut',.1);
  E.step(s,{guardPressed:true}); advance(s,.1);
  assert.equal(s.stats.deflects,1);
  incoming(s); E.step(s,{guardPressed:true,guardHeld:true});
  assert.equal(s.stats.deflects,1); assert.equal(s.stats.blocks,1);
});
test('perfect deflection never breaks full player posture, ordinary block does', () => {
  const s=closeBoss(); s.player.posture=99;
  incoming(s); E.step(s,{guardPressed:true,guardHeld:true});
  assert.equal(s.player.posture,98); assert.notEqual(s.player.action,'stagger');
  advance(s,.25,{guardHeld:true}); incoming(s); E.step(s,{guardHeld:true});
  assert.equal(s.player.action,'stagger'); assert.equal(s.player.posture,100);
  s.boss.timer=100; advance(s,.8); assert.ok(s.player.posture<=48);
});
test('unblockable thrust defeats old guard but can be perfectly deflected; sweep cannot', () => {
  const s=incoming(closeBoss(),'thrust'); E.step(s,{guardHeld:true}); assert.equal(s.player.hp,71);
  const t=incoming(closeBoss(),'thrust'); E.step(t,{guardPressed:true,guardHeld:true}); assert.equal(t.player.hp,100); assert.equal(t.stats.deflects,1);
  const u=incoming(closeBoss(),'sweep'); E.step(u,{guardPressed:true,guardHeld:true}); assert.equal(u.player.hp,70); assert.equal(u.stats.deflects,0);
});
test('dodge grants brief invulnerability but cannot be spammed during cooldown', () => {
  const s=incoming(closeBoss(),'sweep'); E.step(s,{dodgePressed:true,y:1});
  assert.equal(s.player.hp,100); assert.equal(s.stats.dodges,1);
  s.boss.action='recover';s.boss.timer=100; advance(s,.34,{dodgePressed:true}); assert.notEqual(s.player.action,'dodge');
  advance(s,.3); E.step(s,{dodgePressed:true}); assert.equal(s.player.action,'dodge');
});
test('a clear aim lock misses a lateral target outside the thrust cone', () => {
  const s=incoming(closeBoss(),'thrust'); s.player.y=460;
  E.step(s); assert.equal(s.player.hp,100); assert.equal(s.stats.hits,0);
});
test('player attack is timed, has a finite range, and cannot repeatedly hit during one swing', () => {
  const s=closeBoss(); s.boss.action='recover'; s.boss.timer=100;
  E.step(s,{attackPressed:true}); assert.equal(s.boss.hp,100);
  advance(s,.15); assert.equal(s.boss.hp,90); assert.equal(s.stats.landed,1);
  advance(s,.4); assert.equal(s.boss.hp,90); assert.equal(s.stats.landed,1);
  s.boss.x=800; E.step(s,{attackPressed:true}); advance(s,.2); assert.equal(s.boss.hp,90);
});
test('healing consumes finite charges, heals after the committed cast and can be interrupted', () => {
  const s=closeBoss(); s.player.hp=42; s.boss.action='recover';s.boss.timer=100;
  E.step(s,{healPressed:true}); assert.equal(s.player.hp,42); assert.equal(s.player.healCharges,2);
  advance(s,.7); assert.equal(s.player.hp,80);
  E.step(s,{healPressed:true});incoming(s); E.step(s); assert.equal(s.player.hp,63); assert.equal(s.player.healCharges,1);
});
test('posture break gives timed execution opportunity; range, two phases and final outcome are enforced', () => {
  const s=closeBoss(); s.boss.posture=90; incoming(s);
  E.step(s,{guardPressed:true,guardHeld:true}); assert.equal(s.boss.action,'stagger'); assert.equal(s.boss.seals,2);
  s.player.x=130; E.step(s,{executePressed:true}); assert.equal(s.boss.seals,2);
  s.player.x=420; E.step(s,{executePressed:true}); assert.equal(s.boss.seals,1); assert.equal(s.boss.phase,2); assert.equal(s.boss.hp,100); assert.equal(s.boss.action,'transition');
  advance(s,1.4); s.boss.posture=95; incoming(s); E.step(s,{guardPressed:true,guardHeld:true}); assert.equal(s.boss.action,'stagger');
  E.step(s,{executePressed:true}); assert.equal(s.boss.seals,0);assert.equal(s.boss.action,'dead');
  advance(s,.6); assert.equal(s.mode,'victory'); assert.equal(s.stats.executions,2);
});
test('missed execution expires instead of granting a free victory', () => {
  const s=closeBoss(); s.boss.posture=90; incoming(s);
  E.step(s,{guardPressed:true,guardHeld:true}); s.player.x=130;
  advance(s,4.0); assert.equal(s.boss.seals,2); assert.notEqual(s.boss.action,'stagger'); assert.equal(s.mode,'playing');
});
test('legitimate HP defeat halts simulation and pause does not advance either actor', () => {
  const s=closeBoss(); s.paused=true; E.step(s,{attackPressed:true}); assert.equal(s.tick,0);
  s.paused=false; s.player.hp=10; incoming(s); E.step(s); assert.equal(s.mode,'defeat');
  const tick=s.tick;advance(s,2);assert.equal(s.tick,tick);
});
test('posture regenerates slower at low HP; held guard aids player recovery', () => {
  const s=closeBoss(); s.boss.action='recover';s.boss.timer=100; s.player.posture=70;s.player.hp=100;
  advance(s,1,{guardHeld:true}); const healthy=s.player.posture;
  s.player.hp=20;s.player.posture=70;advance(s,1,{guardHeld:true}); assert.ok(s.player.posture>healthy);
});
test('scripted timing-based player completes both phases via the real combat loop without mutating combat stats', () => {
  const s=E.create(1103);
  // This is a reproducible integration player, not game AI: only normal input controls are issued.
  let guardUntil=-1;
  for(let i=0;i<60*180&&s.mode==='playing';i++) {
    const p=s.player,b=s.boss,d=E.distance(p,b);let input={};
    if(b.action==='stagger') {
      if(d<=165) input.executePressed=true; else {input.x=Math.sign(b.x-p.x);input.y=Math.abs(b.y-p.y)>8?Math.sign(b.y-p.y):0;}
    } else if(b.action==='windup' && b.timer<=.12 && b.timer>0) {
      if(b.attack==='sweep') {input.dodgePressed=true;input.x=-p.face;input.y=1;}
      else {input.guardPressed=true;guardUntil=s.tick+8;}
    } else if(b.action==='recover' && d<125 && p.action==='idle' && p.hp<50 && p.healCharges>0 && b.timer>.62) input.healPressed=true;
    else if(b.action==='recover' && d<155 && p.action==='idle' && b.timer>.25) input.attackPressed=true;
    else if(d>135 && b.action!=='windup') {input.x=Math.sign(b.x-p.x);input.y=Math.abs(b.y-p.y)>8?Math.sign(b.y-p.y):0;}
    input.guardHeld=guardUntil>=s.tick;
    E.step(s,input);
  }
  assert.equal(s.mode,'victory',JSON.stringify({hp:s.player.hp,boss:s.boss.hp,seals:s.boss.seals,stats:s.stats,time:s.time}));
  assert.equal(s.stats.executions,2);assert.ok(s.stats.deflects>4);assert.ok(s.stats.landed>0);
});
