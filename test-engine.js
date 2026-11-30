// Tests the measuring math with made-up recordings. Run: node test-engine.js
// Each trial builds what device A and device B would record, with echoes, noise, clipping of the device's
// own loud chirp, different sample rates, and a small clock difference, then compares the result with the truth.
const E = require("./engine.js");
const C = E.speedOfSound(20), dAA = 0.02, dBB = 0.13;
let seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const between = (a, b) => a + (b - a) * rnd();

function trial(D, opts) {
  opts = opts || {};
  const noise = opts.noise == null ? 0.004 : opts.noise;
  const latA = between(0.01, 0.12), latB = between(0.01, 0.12), L = between(0.03, 0.4);
  const TA = 0.05 + latA, TB = L + 0.35 + latB;
  const far = (opts.farGain || 0.06) / Math.max(D, 0.15);
  const echoes = opts.blocked ? [[0.0031, 2.5], [0.0072, 1.2]] : [[0.0031, 0.6], [0.0072, 0.45], [0.016, 0.3]];
  // Device A: 48000 samples per second, window starts 0.02 s before it sent "go".
  const srA = 48000, w0A = -0.02, endA = TB + D / C + 0.2;
  const winA = E.synth(srA, endA - w0A, [
    { role: "A", t: TA + dAA / C - w0A, gain: 2.5, echoes: [[0.004, 0.2], [0.011, 0.12]] },
    { role: "B", t: TB + D / C - w0A, gain: far, echoes }], noise, (seed = (seed + 1) >>> 0));
  const a = E.analyze(winA, srA, "A", 0.05 - 0.03 - w0A, 0.05 + 0.4 - w0A);
  // Device B: 44100 samples per second, clock 40 parts per million fast, window starts 0.6 s before "go" arrived.
  const srB = 44100, skew = 1 + 40e-6, w0B = L - 0.6, endB = TB + 0.4;
  const winB = E.synth(srB, (endB - w0B) * skew, [
    { role: "A", t: (TA + D / C - w0B) * skew, gain: far, echoes },
    { role: "B", t: (TB + dBB / C - w0B) * skew, gain: 2.5, echoes: [[0.004, 0.2], [0.011, 0.12]] }], noise, (seed = (seed + 1) >>> 0));
  const b = E.analyze(winB, srB, "B", L + 0.35 - 0.03 - w0B, L + 0.35 + 0.4 - w0B);
  if (!a.ok || !b.ok) return { ok: false, why: "A:" + (a.why || "ok") + " B:" + (b.why || "ok") };
  return { ok: true, err: E.rawDistance(a.delta, b.delta, C) + (dAA + dBB) / 2 - D, snr: Math.min(a.other.snr, b.other.snr) };
}

function run(label, D, n, opts) {
  let ok = 0, sum = 0, worst = 0, snr = 0; const whys = {};
  for (let i = 0; i < n; i++) {
    const r = trial(D, opts);
    if (r.ok) { ok++; sum += r.err; worst = Math.max(worst, Math.abs(r.err)); snr += r.snr; } else whys[r.why] = (whys[r.why] || 0) + 1;
  }
  console.log(label.padEnd(34) + (ok + "/" + n).padEnd(8) + (ok ? "mean " + (sum / ok * 100).toFixed(2).padStart(6) + " cm   worst " + (worst * 100).toFixed(2).padStart(6) + " cm   weaker chirp " + (snr / ok).toFixed(0) + " dB above noise" : "") + (Object.keys(whys).length ? "   failures: " + JSON.stringify(whys) : ""));
  return { ok, worst };
}

console.log("case".padEnd(34) + "worked  error");
let bad = 0;
for (const D of [0.05, 0.3, 1, 2.5, 5, 8, 12]) { const r = run("distance " + D + " m", D, 12); if (r.ok < 12 || r.worst > 0.03) bad++; }
run("5 m, loud room (noise x10)", 5, 12, { noise: 0.04 });
run("12 m, quiet speaker (1/4 loudness)", 12, 12, { farGain: 0.015 });
run("3 m, straight path blocked", 3, 12, { blocked: true });
const t0 = Date.now(); for (let i = 0; i < 5; i++) trial(3); console.log("time for one measurement, both devices: " + ((Date.now() - t0) / 5).toFixed(0) + " ms");
console.log(bad ? "FAIL: " + bad + " distance cases outside 3 cm" : "PASS: every distance case within 3 cm");
process.exit(bad ? 1 : 0);
