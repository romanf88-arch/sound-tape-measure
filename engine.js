/* Sound Tape Measure: the measuring math.
   Two devices each play one chirp. Each device finds, in its own recording, the moment its own chirp
   arrived and the moment the other device's chirp arrived. The difference between the two devices'
   gaps is twice the travel time of sound between them (two-way acoustic ranging, Peng et al. 2007).
   This file has no page code, so the same functions run in the page and in the Node tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SoundTape = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Device A sweeps up and device B sweeps down, so each device can tell the two chirps apart.
  const SPEC = { A: { f0: 2000, f1: 7000, dur: 0.05 }, B: { f0: 7000, f1: 2000, dur: 0.05 } };

  function speedOfSound(tempC) { return 331.3 + 0.606 * tempC; }

  // One sample of a chirp, t seconds after the chirp starts. The loudness rises and falls smoothly.
  function chirpAt(spec, t) {
    if (t < 0 || t > spec.dur) return 0;
    const k = (spec.f1 - spec.f0) / spec.dur;
    const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * t / spec.dur);
    return w * Math.sin(2 * Math.PI * (spec.f0 * t + 0.5 * k * t * t));
  }
  function makeChirp(sr, spec) {
    const n = Math.round(spec.dur * sr), out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = chirpAt(spec, i / sr);
    return out;
  }
  // Adds a chirp to a recording at a start time that can be between two samples.
  function addChirp(buf, sr, spec, tStart, gain) {
    const i0 = Math.max(0, Math.ceil(tStart * sr)), i1 = Math.min(buf.length - 1, Math.floor((tStart + spec.dur) * sr));
    for (let i = i0; i <= i1; i++) buf[i] += gain * chirpAt(spec, i / sr - tStart);
  }

  const twCache = new Map();
  function twiddles(n) {
    let t = twCache.get(n);
    if (!t) {
      t = { cos: new Float64Array(n / 2), sin: new Float64Array(n / 2) };
      for (let i = 0; i < n / 2; i++) { t.cos[i] = Math.cos(2 * Math.PI * i / n); t.sin[i] = Math.sin(2 * Math.PI * i / n); }
      twCache.set(n, t);
    }
    return t;
  }
  function fft(re, im, inverse) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    const tw = twiddles(n);
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1, step = n / len;
      for (let i = 0; i < n; i += len) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const wr = tw.cos[k], wi = inverse ? tw.sin[k] : -tw.sin[k], a = i + j, b = a + half;
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }

  // How strongly the recording x matches the chirp at each start position. The result is the smooth
  // outline (envelope) of the match, so its peak does not jump between the ripples of the sweep.
  const tmplCache = new Map();
  function envelope(x, tmpl, key) {
    let N = 1; while (N < x.length + tmpl.length) N <<= 1;
    const re = new Float64Array(N), im = new Float64Array(N);
    re.set(x); fft(re, im, false);
    const ck = key ? key + ":" + tmpl.length + ":" + N : null;
    let T = ck ? tmplCache.get(ck) : null;
    if (!T) { T = { re: new Float64Array(N), im: new Float64Array(N) }; T.re.set(tmpl); fft(T.re, T.im, false); if (ck) tmplCache.set(ck, T); }
    const h = N >> 1;
    for (let k = 0; k < N; k++) {
      if (k > h) { re[k] = 0; im[k] = 0; continue; }
      const g = k === 0 || k === h ? 1 : 2, a = re[k], b = im[k], c = T.re[k], d = -T.im[k];
      re[k] = g * (a * c - b * d); im[k] = g * (a * d + b * c);
    }
    fft(re, im, true);
    const n = Math.max(1, x.length - tmpl.length + 1), env = new Float32Array(n);
    for (let i = 0; i < n; i++) env[i] = Math.hypot(re[i], im[i]);
    return env;
  }

  // Finds when a chirp arrived, between samples lo and hi of the envelope. Sound that bounced off a wall
  // arrives later than sound that came straight, so the function takes the earliest strong peak.
  function findArrival(env, sr, lo, hi) {
    lo = Math.max(0, Math.floor(lo)); hi = Math.min(env.length, Math.ceil(hi));
    if (hi - lo < 8) return null;
    let top = 0, at = lo;
    for (let i = lo; i < hi; i++) if (env[i] > top) { top = env[i]; at = i; }
    const step = Math.max(1, Math.floor((hi - lo) / 1500)), s = [];
    for (let i = lo; i < hi; i += step) s.push(env[i]);
    s.sort(function (a, b) { return a - b; });
    const floor = Math.max(s[s.length >> 1], 1e-12);
    let pick = at;
    for (let i = Math.max(lo + 1, at - Math.round(0.012 * sr)); i < at; i++) {
      if (env[i] >= 0.4 * top && env[i] >= env[i - 1] && env[i] >= env[i + 1]) { pick = i; break; }
    }
    let off = 0;
    if (pick > 0 && pick < env.length - 1) {
      const a = env[pick - 1], b = env[pick], c = env[pick + 1], den = a - 2 * b + c;
      if (den < 0) off = 0.5 * (a - c) / den;
    }
    return { idx: pick + off, peak: env[pick], snr: top / floor };
  }

  const tmplStore = new Map();
  function template(sr, role) {
    const k = role + sr; let t = tmplStore.get(k);
    if (!t) { const c = makeChirp(sr, SPEC[role]); let e = 0; for (let i = 0; i < c.length; i++) e += c[i] * c[i]; t = { chirp: c, energy: e }; tmplStore.set(k, t); }
    return t;
  }
  function db(x) { return 20 * Math.log10(Math.max(x, 1e-9)); }

  /* One device's part of one measurement.
     win: the recording. sr: its samples per second. role: "A" or "B".
     ownFrom, ownTo: the stretch of the recording, in seconds, where this device's own chirp must be.
     Device A chirps first, so A looks for the other chirp after its own and B looks before its own.
     Returns delta = (arrival of B's chirp) - (arrival of A's chirp), in seconds on this device's clock. */
  function analyze(win, sr, role, ownFrom, ownTo, opts) {
    opts = opts || {};
    const gap = opts.gap || 0.15, other = role === "A" ? "B" : "A";
    const mine = template(sr, role), theirs = template(sr, other);
    const out = { ok: false, why: "", delta: null, own: null, other: null };
    if (!win || win.length < mine.chirp.length * 4) { out.why = "no-audio"; return out; }
    const envOwn = envelope(win, mine.chirp, role + sr);
    const o = findArrival(envOwn, sr, ownFrom * sr, ownTo * sr);
    if (!o) { out.why = "no-audio"; return out; }
    out.own = { t: o.idx / sr, level: db(o.peak / mine.energy), snr: db(o.snr) };
    if (o.snr < (opts.ownSnr || 8)) { out.why = "own-missing"; return out; }
    const envOther = envelope(win, theirs.chirp, other + sr);
    const lo = role === "A" ? o.idx + gap * sr : 0, hi = role === "A" ? envOther.length : o.idx - gap * sr;
    const p = findArrival(envOther, sr, lo, hi);
    if (!p) { out.why = "other-missing"; return out; }
    out.other = { t: p.idx / sr, level: db(p.peak / theirs.energy), snr: db(p.snr) };
    if (p.snr < (opts.otherSnr || 6)) { out.why = "other-missing"; return out; }
    out.delta = role === "A" ? (p.idx - o.idx) / sr : (o.idx - p.idx) / sr;
    out.ok = true;
    return out;
  }

  // Distance between the devices, before the zero correction, from the two devices' gaps.
  function rawDistance(deltaA, deltaB, c) { return 0.5 * c * (deltaA - deltaB); }

  /* A made-up recording for tests and for the page's practice mode.
     events: [{ role, t, gain, echoes: [[extraSeconds, gain], ...] }] with t in seconds from the start. */
  function synth(sr, dur, events, noise, seed) {
    const buf = new Float32Array(Math.round(dur * sr));
    let s = (seed || 1) >>> 0;
    const rnd = function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    if (noise) for (let i = 0; i < buf.length; i++) buf[i] = noise * (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;
    for (const e of events) {
      addChirp(buf, sr, SPEC[e.role], e.t, e.gain);
      for (const ec of e.echoes || []) addChirp(buf, sr, SPEC[e.role], e.t + ec[0], e.gain * ec[1]);
    }
    for (let i = 0; i < buf.length; i++) buf[i] = buf[i] > 1 ? 1 : buf[i] < -1 ? -1 : buf[i];
    return buf;
  }

  return { SPEC, speedOfSound, makeChirp, addChirp, fft, envelope, findArrival, analyze, rawDistance, synth };
});
