'use strict';
// Background music generated in the browser with the Web Audio API: no audio files, no licences.
// Every client derives the same notes from the same start time, so the room hears the same thing.
window.RetroMusic = (() => {
  const TRACKS = {
    lofi: { name: 'Lo-fi', bpm: 72, swing: 0.12 },
    calm: { name: 'Spokojna', bpm: 56, swing: 0 },
    upbeat: { name: 'Energiczna', bpm: 112, swing: 0 },
  };
  const midi = (n) => 440 * 2 ** ((n - 69) / 12);
  // deterministic "random" number for a step, so all clients play the same melody
  const rnd = (a, b = 0) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  let ctx = null, out = null, bus = null, noise = null, crackle = null;
  let track = null, t0 = 0, stepDur = 0, nextStep = 0, nextTime = 0, timer = null;
  let volume = 0.5, muted = false;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    out = ctx.createGain();
    out.connect(comp);
    applyVolume();
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }
  function applyVolume() { if (out) out.gain.setTargetAtTime(muted ? 0 : volume * volume * 0.9, ctx.currentTime, 0.05); }

  // ---------- instruments ----------
  function env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  function tone(type, freq, t, a, peak, dec, dest, detune = 0) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    env(g, t, a, peak, dec);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + a + dec + 0.05);
  }
  function filtered(type, freq, q = 0.7) {
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.connect(bus); return f;
  }
  function keys(notes, t, dur, gain = 0.07, cutoff = 1700) {
    const f = filtered('lowpass', cutoff);
    for (const n of notes) {
      tone('triangle', midi(n), t, 0.012, gain, dur, f, -4);
      tone('sine', midi(n), t, 0.012, gain * 0.8, dur * 1.2, f, 5);
    }
  }
  function pad(notes, t, dur, gain = 0.035) {
    const f = filtered('lowpass', 900);
    for (const n of notes) for (const dt of [-9, 9]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = midi(n); o.detune.value = dt;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + dur * 0.35);
      g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.15);
      o.connect(g); g.connect(f); o.start(t); o.stop(t + dur * 1.2);
    }
  }
  function bell(n, t, gain = 0.05) {
    tone('sine', midi(n), t, 0.005, gain, 2.2, bus);
    tone('sine', midi(n) * 2.76, t, 0.005, gain * 0.25, 0.9, bus);
  }
  function bass(n, t, dur, gain = 0.16) { tone('triangle', midi(n), t, 0.01, gain, dur, filtered('lowpass', 420)); }
  function pluck(n, t, gain = 0.05) { tone('square', midi(n), t, 0.004, gain, 0.22, filtered('lowpass', 2200)); }
  function kick(t, gain = 0.7) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    env(g, t, 0.003, gain, 0.32);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + 0.4);
  }
  function hit(t, type, freq, gain, dec) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    s.buffer = noise; f.type = type; f.frequency.value = freq;
    env(g, t, 0.002, gain, dec);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dec + 0.05);
  }
  const snare = (t, g = 0.18) => { hit(t, 'bandpass', 1800, g, 0.16); tone('triangle', 190, t, 0.002, g * 0.6, 0.08, bus); };
  const hat = (t, g = 0.05, open = false) => hit(t, 'highpass', 7500, g, open ? 0.2 : 0.035);
  const clap = (t) => { for (const d of [0, 0.012, 0.024]) hit(t + d, 'bandpass', 1300, 0.12, 0.09); };

  function startCrackle() {
    const len = ctx.sampleRate * 3, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.015 + (Math.random() < 0.0006 ? (Math.random() * 2 - 1) * 0.6 : 0);
    crackle = ctx.createBufferSource(); crackle.buffer = b; crackle.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2500; f.Q.value = 0.4;
    const g = ctx.createGain(); g.gain.value = 0.35;
    crackle.connect(f); f.connect(g); g.connect(bus); crackle.start();
  }

  // ---------- songs (16 steps per bar) ----------
  const SONGS = {
    lofi(step, t) {
      const prog = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]]; // Fmaj7 Em7 Dm7 Cmaj7
      const s = step % 16, bar = Math.floor(step / 16), ch = prog[bar % 4], beat = stepDur * 4;
      if (s === 0) keys(ch, t, beat * 2.2);
      if (s === 10 && rnd(bar, 1) > 0.4) keys(ch.slice(1), t, beat * 1.2, 0.05);
      if (s === 0 || s === 8) bass(ch[0] - 12, t, beat * 1.6);
      if (s === 0 || s === 7 || (s === 10 && rnd(bar, 2) > 0.5)) kick(t, 0.55);
      if (s === 4 || s === 12) snare(t, 0.13);
      if (s % 2 === 0) hat(t, s % 4 === 2 ? 0.045 : 0.025);
      if (s % 4 === 2 && rnd(step, 3) > 0.55) bell([72, 74, 76, 79, 81][Math.floor(rnd(step, 4) * 5)], t, 0.025);
    },
    calm(step, t) {
      const prog = [[45, 52, 57, 60, 64], [41, 48, 53, 57, 64], [43, 50, 55, 59, 62], [40, 47, 52, 55, 59]]; // Am F G Em
      const s = step % 16, bar = Math.floor(step / 16), ch = prog[Math.floor(bar / 2) % 4], beat = stepDur * 4;
      if (s === 0 && bar % 2 === 0) { pad(ch, t, beat * 8); bass(ch[0] - 12, t, beat * 7, 0.08); }
      if (s % 4 === 0 && rnd(step, 1) > 0.45) bell([69, 72, 74, 76, 79, 81, 84][Math.floor(rnd(step, 2) * 7)], t, 0.04);
    },
    upbeat(step, t) {
      const prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
      const s = step % 16, bar = Math.floor(step / 16), ch = prog[bar % 4];
      if (s % 4 === 0) kick(t, 0.6);
      if (s % 4 === 2) hat(t, 0.07, s === 14);
      if (s === 4 || s === 12) clap(t);
      if (s % 2 === 0) bass(ch[0] - 24 + (s % 8 === 6 ? 12 : 0), t, stepDur * 1.6, 0.14);
      const arp = [ch[0], ch[1], ch[2], ch[0] + 12];
      pluck(arp[s % 4] + 12, t, 0.035);
      if (s === 0) keys(ch, t, stepDur * 6, 0.035, 2600);
    },
  };

  function schedule() {
    while (nextTime < ctx.currentTime + 0.3) {
      if (nextTime > ctx.currentTime - 0.02) {
        const swing = nextStep % 2 ? TRACKS[track].swing * stepDur : 0;
        try { SONGS[track](nextStep, nextTime + swing); } catch {}
      }
      nextStep++; nextTime += stepDur;
    }
  }

  function stop() {
    clearInterval(timer); timer = null; track = null;
    if (bus) { const b = bus; b.gain.setTargetAtTime(0, ctx.currentTime, 0.15); setTimeout(() => b.disconnect(), 1200); bus = null; }
    if (crackle) { try { crackle.stop(ctx.currentTime + 0.5); } catch {} crackle = null; }
  }

  // startedAt: when the music started, in this browser's clock (ms)
  function play(name, startedAt) {
    if (!TRACKS[name] || !ensure()) return;
    if (track === name && t0 === startedAt) return;
    stop();
    track = name; t0 = startedAt;
    bus = ctx.createGain(); bus.gain.value = 1; bus.connect(out);
    if (name === 'lofi') {
      const tape = ctx.createBiquadFilter(); tape.type = 'lowpass'; tape.frequency.value = 3800;
      bus.disconnect(); bus.connect(tape); tape.connect(out);
      startCrackle();
    }
    stepDur = 60 / TRACKS[name].bpm / 4;
    const elapsed = Math.max(0, (Date.now() - startedAt) / 1000);
    nextStep = Math.ceil(elapsed / stepDur);
    nextTime = ctx.currentTime + (nextStep * stepDur - elapsed) + 0.05;
    timer = setInterval(schedule, 60);
    schedule();
  }

  return {
    TRACKS,
    play,
    stop,
    get playing() { return track; },
    // browsers allow sound only after the person clicks something on the page
    get blocked() { return !!ctx && ctx.state !== 'running'; },
    unlock() {
      if (!ensure() || ctx.state === 'running') return;
      // restart the current track afterwards, so it is in step with the rest of the room
      return ctx.resume().then(() => { if (track) { const n = track, s = t0; track = null; play(n, s); } });
    },
    setVolume(v) { volume = Math.min(1, Math.max(0, v)); applyVolume(); },
    setMuted(m) { muted = !!m; applyVolume(); },
    get volume() { return volume; },
    get muted() { return muted; },
  };
})();
