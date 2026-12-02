"use strict";
/* Little December's shared toolkit: taps, the yellow cue, toasts, sounds, looping music, sparkles, drags and holds.
   Used by the village (app.js) and by every day's moment through the api the village hands it. */
window.KIT = (() => {
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const Q = location.search;
const MUTE = /[?&]mute\b/.test(Q);
const FAST = /[?&]fast\b/.test(Q);
const REDUCED = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
const later = (ms, f) => setTimeout(f, FAST ? Math.min(ms, 60) : ms);
const wait = (ms) => new Promise((r) => later(ms, r));
const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} };
function el(tag, cls, html, parent){
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}
const stage = () => $("#stage");
const SR = () => stage().getBoundingClientRect();

/* ------------------------------------------------------------ taps */
/* right after something opens or closes, ignore taps for a moment, so the second half of a
   double tap can't land on whatever just appeared under the finger */
let quietT = 0, tapT = -1e9;
const quiet = (ms = 450) => { quietT = Math.max(quietT, performance.now() + ms); };
document.addEventListener("click", (e) => {
  const t = performance.now();
  if (t < quietT || (e.isTrusted && t - tapT < 600)){ e.stopImmediatePropagation(); e.preventDefault(); }
}, true);

/* taps are read from the touches, far more forgivingly than the phone's own click (a slipping finger
   or a slow press still counts), and the phone's click is cancelled so nothing fires twice.
   Anything inside [data-drag] belongs to its own gesture and never becomes a tap. */
const TAP = "button, [data-tap]";
const NEAR = [[0, -10], [0, 10], [-10, 0], [10, 0], [-9, -9], [9, -9], [-9, 9], [9, 9]];
const fingers = new Map();
function aim(x, y, n){
  if (n.closest(TAP)) return n;
  for (const [dx, dy] of NEAR){
    const m = document.elementFromPoint(x + dx, y + dy);
    if (m && m.closest(TAP)) return m;
  }
  return n;
}
document.addEventListener("touchstart", (e) => {
  if (e.touches.length === e.changedTouches.length) fingers.clear();
  for (const t of e.changedTouches){
    const n = t.target.closest ? t.target : t.target.parentElement;
    if (!n || n.closest("a[href]") || n.closest("[data-drag]")) continue;
    const m = aim(t.clientX, t.clientY, n);
    fingers.set(t.identifier, { n: m, a: m.closest(TAP) || m, x: t.clientX, y: t.clientY, t0: performance.now(), far: false, long: false });
  }
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  for (const t of e.changedTouches){
    const f = fingers.get(t.identifier);
    if (f && Math.hypot(t.clientX - f.x, t.clientY - f.y) > 30) f.far = true;
  }
}, { passive: true });
document.addEventListener("touchend", (e) => {
  for (const t of e.changedTouches){
    const f = fingers.get(t.identifier);
    fingers.delete(t.identifier);
    if (!f || f.far || performance.now() - f.t0 > 2000) continue;
    if (e.cancelable) e.preventDefault();
    fire(f);
  }
}, { passive: false });
document.addEventListener("touchcancel", (e) => {
  for (const t of e.changedTouches){
    const f = fingers.get(t.identifier);
    fingers.delete(t.identifier);
    if (f && f.long && !f.far) fire(f);
  }
}, { passive: true });
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  fingers.forEach((f) => (f.long = true));
});
function fire(f){
  tapT = performance.now();
  const a = f.a, n = f.n.isConnected ? f.n : a;
  if (!a.isConnected) return;
  const r = a.getBoundingClientRect();
  const x = clamp(f.x, r.left + 1, r.right - 1), y = clamp(f.y, r.top + 1, r.bottom - 1);
  const top = document.elementFromPoint(x, y);
  if (!top || !(a.contains(top) || top.contains(a))) return;
  n.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, detail: 1, clientX: x, clientY: y }));
}
/* fn(e) on a tap (or a mouse click). Returns an "off" function. */
function tap(target, fn){
  if (!target.matches(TAP)) target.setAttribute("data-tap", "");
  const h = (e) => { if (!target.classList.contains("wait")) fn(e); };
  target.addEventListener("click", h);
  return () => target.removeEventListener("click", h);
}
function holdBack(b, ms = 800){
  if (!b) return b;
  b.classList.add("wait");
  setTimeout(() => b.classList.remove("wait"), FAST ? 60 : ms);
  return b;
}

/* ------------------------------------------------------------ drags and holds (pointer events, any input) */
/* h.down(p), h.move(p), h.up(p). p = { x, y } relative to `rel` (default: the stage), plus dx, dy since
   the last move, sx, sy where it started, t ms since down, v speed in px/s. Return false from down to refuse. */
function drag(target, h, rel){
  target.setAttribute("data-drag", "");
  target.style.touchAction = "none";
  let id = null, last = null, s0 = null, t0 = 0;
  const at = (e) => {
    const r = (rel || stage()).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e) => {
    if (id !== null) return;
    const p = at(e);
    p.sx = p.x; p.sy = p.y; p.dx = p.dy = 0; p.t = 0; p.v = 0; p.e = e;
    if (h.down && h.down(p) === false) return;
    id = e.pointerId; last = p; s0 = p; t0 = performance.now();
    try { target.setPointerCapture(id); } catch (err) {}
    e.preventDefault();
  };
  const move = (e) => {
    if (e.pointerId !== id) return;
    const p = at(e), t = performance.now();
    p.dx = p.x - last.x; p.dy = p.y - last.y; p.sx = s0.x; p.sy = s0.y; p.t = t - t0; p.e = e;
    const dt = Math.max(1, t - (last.tt || t0));
    p.v = Math.hypot(p.dx, p.dy) / dt * 1000; p.tt = t;
    last = p;
    if (h.move) h.move(p);
  };
  const up = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    const p = at(e);
    p.dx = p.x - last.x; p.dy = p.y - last.y; p.sx = s0.x; p.sy = s0.y; p.t = performance.now() - t0; p.v = last.v || 0; p.e = e;
    if (h.up) h.up(p, e.type === "pointercancel");
  };
  target.addEventListener("pointerdown", down);
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
  target.addEventListener("pointercancel", up);
  return () => {
    target.removeEventListener("pointerdown", down);
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
    target.removeEventListener("pointercancel", up);
  };
}
/* press and hold: h.start(p), h.tick(dt, heldMs, p) every frame while pressed, h.end(heldMs, p) */
function hold(target, h, rel){
  let raf = 0, held = 0, lastT = 0, cur = null;
  const loop = (t) => {
    const dt = Math.min(.05, (t - lastT) / 1000);
    lastT = t; held += dt * 1000;
    if (h.tick) h.tick(dt, held, cur);
    raf = requestAnimationFrame(loop);
  };
  const off = drag(target, {
    down(p){
      if (h.start && h.start(p) === false) return false;
      held = 0; cur = p; lastT = performance.now(); raf = requestAnimationFrame(loop);
    },
    move(p){ cur = p; if (h.move) h.move(p); },
    up(p){ cancelAnimationFrame(raf); if (h.end) h.end(held, p); },
  }, rel);
  return () => { cancelAnimationFrame(raf); off(); };
}

/* ------------------------------------------------------------ the yellow "do this" pill with a pointing hand */
let cueFor = null, cueText = "", cuePlace = "below", cueSince = 0, cueGate = null;
/* cue(el, "Hold the lamp", "above"|"below"); cue(null) clears. It appears after a short pause, never off screen. */
function cue(target, text, place = "below"){
  if (target !== cueFor || text !== cueText) cueSince = performance.now();
  cueFor = target; cueText = text || ""; cuePlace = place;
}
const uncue = () => cue(null);
function coachLoop(){
  requestAnimationFrame(coachLoop);
  const coach = $("#coach");
  if (!coach) return;
  const b = cueFor, now = performance.now();
  const hide = () => coach.classList.remove("on");
  if (!b || !b.isConnected || (cueGate && !cueGate())) return hide();
  if (now - cueSince < (FAST ? 50 : 700)) return hide();
  const s = SR(), r = b.getBoundingClientRect();
  if (r.height === 0 || r.bottom < s.top || r.top > s.bottom || r.right < s.left + 8 || r.left > s.right - 8 || b.classList.contains("wait")) return hide();
  const lbl = $("#coachLbl"), hand = $("#coachHand");
  if (lbl.textContent !== cueText) lbl.textContent = cueText;
  const w = coach.offsetWidth, hgt = coach.offsetHeight;
  let place = cuePlace;
  if (place === "below" && r.bottom - s.top + hgt + 6 > s.height - 8) place = "above";
  if (place === "above" && r.top - s.top - hgt - 6 < 8) place = "below";
  let y = place === "below" ? r.bottom - s.top + 4 : r.top - s.top - hgt - 4;
  if (place === "on") y = r.top - s.top + r.height / 2 - hgt / 2;
  y = clamp(y, 8, s.height - hgt - 8);
  const x = clamp(r.left + r.width / 2 - s.left - w / 2, 8, s.width - w - 8);
  coach.classList.toggle("above", place === "above");
  hand.textContent = place === "above" ? "👇" : "👆";
  coach.style.transform = `translate(${x}px, ${y}px)`;
  coach.classList.add("on");
}
requestAnimationFrame(coachLoop);

let toastT = 0;
function toast(msg, ms = 2600){
  const t = $("#toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), ms);
}

/* ------------------------------------------------------------ sound: one context, an sfx bus under a music bus */
let AC = null, sfxBus = null, musicBus = null, master = null;
let soundOn = !MUTE;
function ac(){
  if (MUTE) return null;
  if (!AC){
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    AC = new C();
    master = AC.createGain(); master.gain.value = soundOn ? 1 : 0; master.connect(AC.destination);
    const comp = AC.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(master);
    sfxBus = AC.createGain(); sfxBus.gain.value = .55; sfxBus.connect(comp);
    musicBus = AC.createGain(); musicBus.gain.value = .9; musicBus.connect(master);
  }
  if (AC.state === "suspended") AC.resume();
  return AC;
}
function setSound(on){
  soundOn = on;
  if (master) master.gain.setTargetAtTime(on ? 1 : 0, AC.currentTime, .08);
}
const now = () => AC.currentTime;
function tone(f, t, dur, { type = "sine", vol = .1, att = .005, to = null, dest = null } = {}){
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + att); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g); g.connect(dest || sfxBus); o.start(t); o.stop(t + dur + .05);
}
const bell = (f, t, vol = .05) => [[1, 1, 1.4], [2.76, .3, .6], [5.4, .12, .3]].forEach(([m, a, d]) => tone(f * m, t, d, { vol: vol * a, att: .003 }));
let noiseBuf = null;
/* filtered noise: kind "lowpass" | "highpass" | "bandpass"; f can glide to f2 */
function noise(t, dur, { vol = .1, kind = "bandpass", f = 1200, f2 = null, q = 1, att = .01, dest = null } = {}){
  if (!noiseBuf){
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = AC.createBufferSource(), fl = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = noiseBuf; s.loop = true;
  fl.type = kind; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + att); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  s.connect(fl); fl.connect(g); g.connect(dest || sfxBus);
  s.start(t, Math.random()); s.stop(t + dur + .05);
}
const throttle = {};
const gate = (k, ms) => { const t = performance.now(); if (t - (throttle[k] || 0) < ms) return false; throttle[k] = t; return true; };
const sfx = {
  bell(){ if (!ac()) return; const t = now(); [784, 987.8, 1174.7, 1568].forEach((f, k) => bell(f, t + k * .09, .022)); },
  chime(){ if (!ac()) return; const t = now(); [1046.5, 1318.5, 1568].forEach((f, k) => bell(f, t + k * .1, .016)); },
  twinkle(){
    if (!ac() || !gate("tw", 220)) return;
    const t = now(), base = pick([1568, 1760, 2093]);
    [1, 1.26, 1.5, 2].forEach((m, k) => bell(base * m, t + k * .07, .01));
  },
  ding(f = 1318.5){ if (!ac()) return; bell(f, now(), .03); },
  pop(){ if (!ac()) return; const t = now(); tone(520, t, .12, { vol: .12, to: 1300, type: "triangle" }); },
  tick(){ if (!ac() || !gate("tk", 40)) return; const t = now(); noise(t, .03, { vol: .07, kind: "highpass", f: 3000 }); },
  click(){ if (!ac()) return; const t = now(); tone(1900, t, .04, { vol: .05, type: "square" }); },
  thud(){ if (!ac()) return; const t = now(); tone(140, t, .25, { vol: .22, to: 60 }); noise(t, .12, { vol: .06, kind: "lowpass", f: 500 }); },
  whoosh(){ if (!ac()) return; const t = now(); noise(t, .6, { vol: .12, f: 400, f2: 2400, q: .8, att: .2 }); },
  swish(){ if (!ac() || !gate("sw", 90)) return; const t = now(); noise(t, .18, { vol: .06, f: 1800, f2: 3800, q: 1.5, att: .05 }); },
  crinkle(){
    if (!ac() || !gate("cr", 120)) return;
    const t = now();
    for (let i = 0; i < 6; i++) noise(t + i * rnd(.015, .04), .03, { vol: .05, kind: "highpass", f: rnd(2500, 5000) });
  },
  snip(){ if (!ac() || !gate("sn", 70)) return; const t = now(); noise(t, .05, { vol: .09, kind: "highpass", f: 4200 }); tone(2600, t + .01, .04, { vol: .02, type: "square" }); },
  pour(dur = 1.2){ if (!ac()) return; const t = now(); noise(t, dur, { vol: .09, f: 700, f2: 1100, q: 2.5, att: .15 }); },
  sparkle(){ if (!ac()) return; const t = now(); [2093, 2637, 3136, 4186].forEach((f, k) => bell(f, t + k * .05, .008)); },
  rise(){ if (!ac()) return; const t = now(); [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, k) => bell(f, t + k * .11, .018)); },
  thump(){ if (!ac()) return; const t = now(); tone(90, t, .3, { vol: .25, to: 45 }); },
};

/* ------------------------------------------------------------ music: gapless loops, cross-faded */
const tracks = new Map();   /* url -> Promise<AudioBuffer> */
let cur = null;             /* { src, g, url } */
function loadTrack(url){
  if (!tracks.has(url)){
    tracks.set(url, fetch(url).then((r) => r.arrayBuffer()).then((b) => new Promise((ok, no) => {
      const p = AC.decodeAudioData(b, ok, no);
      if (p && p.then) p.then(ok, no);
    })));
  }
  return tracks.get(url);
}
/* music.play(url, { loop:[a,b], vol, fade }) — url may be a blob: url */
const music = {
  url: null,
  async play(url, { loop = null, vol = .8, fade = 1.6 } = {}){
    if (!ac() || !url) return;
    if (cur && cur.url === url) return;
    music.url = url;
    let buf;
    try { buf = await loadTrack(url); } catch (e) { return; }
    if (music.url !== url) return;
    const t = now(), src = AC.createBufferSource(), g = AC.createGain();
    src.buffer = buf; src.loop = true;
    if (loop){ src.loopStart = loop[0]; src.loopEnd = loop[1]; }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + fade);
    src.connect(g); g.connect(musicBus);
    src.start(t, loop ? loop[0] : 0);
    music.stop(fade);
    cur = { src, g, url, vol };
  },
  stop(fade = 1.2){
    if (!cur || !AC) return;
    const { src, g } = cur, t = now();
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + fade);
    src.stop(t + fade + .05);
    cur = null;
  },
  /* duck(.3) to sit under a voice-like moment, duck(1) to restore */
  duck(k = .35, s = .6){
    if (!cur || !AC) return;
    const t = now();
    cur.g.gain.cancelScheduledValues(t); cur.g.gain.setValueAtTime(cur.g.gain.value, t); cur.g.gain.linearRampToValueAtTime(cur.vol * k, t + s);
  },
};

/* ------------------------------------------------------------ gold sparkles on the top canvas (#fx) */
const GOLDS = ["#e3c37a", "#f6dc9a", "#b8914a", "#fff1c9", "#f3d995"];
const fx = (() => {
  let cv = null, c = null, W = 0, H = 0, running = false, last = 0;
  const S = [], T = [];
  function size(){
    const r = SR(), dpr = Math.min(2, devicePixelRatio || 1);
    W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function ensure(){
    if (cv) return true;
    cv = $("#fx");
    if (!cv) return false;
    c = cv.getContext("2d"); size(); addEventListener("resize", size);
    return true;
  }
  const star = (x, y, r, ttl) => T.push({ x, y, r, ttl, life: 0, rot: rnd(0, .8) });
  function drawStar(s){
    const u = s.life / s.ttl, k = Math.sin(Math.PI * u), r = s.r * k;
    if (r < .2) return;
    c.save(); c.translate(s.x, s.y); c.rotate(s.rot);
    c.globalAlpha = k; c.fillStyle = "#fff6d8";
    c.beginPath();
    for (let i = 0; i < 8; i++){ const a = i * Math.PI / 4, rr = i % 2 ? r * .22 : r; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    c.fill(); c.restore();
  }
  function frame(t){
    const dt = Math.min(.05, (t - last) / 1000); last = t;
    c.clearRect(0, 0, W, H);
    for (let i = S.length - 1; i >= 0; i--){
      const p = S[i];
      p.life += dt;
      if (p.life > p.ttl){ S.splice(i, 1); continue; }
      p.vy += 160 * dt * p.g; p.vx *= .985; p.x += p.vx * dt; p.y += p.vy * dt;
      const a = 1 - p.life / p.ttl;
      c.globalAlpha = a; c.fillStyle = p.col;
      c.beginPath(); c.arc(p.x, p.y, p.r * (.6 + .4 * a), 0, 6.283); c.fill();
    }
    for (let i = T.length - 1; i >= 0; i--){
      const s = T[i]; s.life += dt;
      if (s.life > s.ttl){ T.splice(i, 1); continue; }
      drawStar(s);
    }
    c.globalAlpha = 1;
    if (S.length || T.length) requestAnimationFrame(frame); else running = false;
  }
  /* x, y in stage pixels */
  function burst(x, y, { n = 28, colors = GOLDS, spread = 210, gravity = 1, stars = 5 } = {}){
    if (!ensure()) return;
    if (REDUCED) n = Math.min(n, 10);
    for (let i = 0; i < n; i++){
      const a = rnd(0, 6.283), v = rnd(40, spread);
      S.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0, ttl: rnd(.8, 1.6), r: rnd(1.1, 2.6), col: pick(colors), g: gravity });
    }
    for (let i = 0; i < stars; i++) star(x + rnd(-40, 40), y + rnd(-40, 40), rnd(4, 9), rnd(.6, 1.2));
    if (!running){ running = true; last = performance.now(); requestAnimationFrame(frame); }
  }
  return { burst, size };
})();

return { $, $$, rnd, pick, clamp, lerp, ease, el, later, wait, buzz, Q, MUTE, FAST, REDUCED, SR, stage,
  quiet, tap, holdBack, drag, hold, cue, uncue, setCueGate: (f) => (cueGate = f), toast,
  ac, setSound, get soundOn(){ return soundOn; }, tone, bell, noise, sfx, music, get AC(){ return AC; }, get sfxBus(){ return sfxBus; },
  burst: fx.burst, fxSize: fx.size, GOLDS };
})();
