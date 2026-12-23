(function (root) {
  'use strict';
  class AudioFx {
    constructor() { this.enabled = true; this.ctx = null; this.buffer = null; }
    async unlock() {
      if (!this.enabled) return;
      try {
        const Context = root.AudioContext || root.webkitAudioContext;
        if (!Context) return;
        if (!this.ctx) {
          this.ctx = new Context();
          const length = Math.floor(this.ctx.sampleRate * .14); this.buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
          const data = this.buffer.getChannelData(0);
          for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-7 * i / length);
        }
        if (this.ctx.state === 'suspended') await this.ctx.resume();
      } catch (_) { /* Silent fallback on unsupported hardware. */ }
    }
    tone(freq, duration, volume, type = 'sine', end = freq / 2) {
      const c = this.ctx; if (!this.enabled || !c || c.state !== 'running') return;
      const start = c.currentTime, osc = c.createOscillator(), gain = c.createGain();
      osc.type = type; osc.frequency.setValueAtTime(freq, start); osc.frequency.exponentialRampToValueAtTime(Math.max(25, end), start + duration);
      gain.gain.setValueAtTime(.0001, start); gain.gain.exponentialRampToValueAtTime(volume, start + .008); gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      osc.connect(gain); gain.connect(c.destination); osc.start(start); osc.stop(start + duration + .01);
    }
    noise(volume, frequency, duration) {
      const c = this.ctx; if (!this.enabled || !c || c.state !== 'running' || !this.buffer) return;
      const start = c.currentTime, source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
      source.buffer = this.buffer; filter.type = 'bandpass'; filter.frequency.value = frequency; filter.Q.value = .8;
      gain.gain.setValueAtTime(volume, start); gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      source.connect(filter); filter.connect(gain); gain.connect(c.destination); source.start(start); source.stop(start + duration);
    }
    consume(events) {
      for (const event of events) {
        switch (event.type) {
          case 'deflect': this.tone(1180, .22, .15, 'triangle', 820); this.tone(2420, .12, .06, 'sine', 1550); this.noise(.2, 2100, .095); break;
          case 'block': case 'bossBlock': this.tone(520, .13, .06, 'triangle'); this.noise(.12, 1200, .08); break;
          case 'strike': case 'hurt': this.tone(event.type === 'hurt' ? 96 : 140, .17, .12, 'triangle', 44); this.noise(.14, 620, .12); break;
          case 'swing': this.noise(.045, 1000, .08); break;
          case 'telegraph': if (event.kind !== 'normal') this.tone(245, .3, .09, 'triangle', 115); else this.tone(460, .12, .045, 'sine', 350); break;
          case 'execution': this.tone(62, .45, .22, 'triangle', 30); this.tone(830, .25, .1, 'triangle', 410); this.noise(.19, 1600, .12); break;
          case 'heal': this.tone(520, .22, .06, 'sine', 760); break;
          case 'stagger': this.tone(130, .24, .12, 'triangle', 52); break;
        }
      }
    }
  }
  root.IronParryAudio = AudioFx;
})(globalThis);
