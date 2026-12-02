"use strict";
/* Little December's moment host. A day's moment is a plain script that calls
     LD.day(n, { mount(root, api){ ...; return cleanup } })
   and the host mounts it full-screen, with the top bar, the day's music and the end card.
   The village (app.js) and the test harness both open days through LD.open(). */
window.LD = (() => {
const K = window.KIT;
const mods = {};
const KEY = "ld:v1";

const store = {
  read(){ try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } },
  write(s){ try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} },
  day(n){ const s = store.read(); return (s.days && s.days[n]) || {}; },
  setDay(n, obj){
    const s = store.read();
    s.days = s.days || {};
    s.days[n] = Object.assign({}, s.days[n] || {}, obj);
    store.write(s);
  },
  all(){ return store.read().days || {}; },
};

function day(n, mod){ mods[n] = mod; }

let live = null;   /* the open moment: { n, root, cleanup, timers, rafs, exit } */

/* opts: meta, url(name) -> string, onExit(), [stage] */
async function open(n, { meta, url, onExit, stage }){
  if (live) close(true);
  const mod = mods[n];
  if (!mod) throw new Error("day " + n + " is not loaded");
  stage = stage || K.stage();
  const root = K.el("div", `moment d${String(n).padStart(2, "0")}`);
  root.dataset.day = n;
  stage.appendChild(root);
  const bar = K.el("div", "mbar", `<button class="mback" type="button"><b>‹</b> Village</button><div class="mtitle"><i>Day ${n}</i>${meta.name}</div>`, root);
  const timers = new Set(), rafs = new Set(), offs = [];
  const me = { n, root, timers, rafs, offs, cleanup: null, onExit, ended: false };
  live = me;
  K.tap(bar.querySelector(".mback"), () => exit());
  K.quiet(450);

  const stageXY = (x, y) => {
    const r = root.getBoundingClientRect(), s = K.SR();
    return [x + r.left - s.left, y + r.top - s.top];
  };
  const api = {
    n, meta, root, el: K.el, rnd: K.rnd, pick: K.pick, clamp: K.clamp, lerp: K.lerp, ease: K.ease,
    get W(){ return root.clientWidth; }, get H(){ return root.clientHeight; },
    fast: K.FAST, reduced: K.REDUCED,
    url,
    img(name){
      return new Promise((ok, no) => { const i = new Image(); i.decoding = "async"; i.onload = () => ok(i); i.onerror = no; i.src = url(name); });
    },
    tap(e, fn){ const off = K.tap(e, fn); offs.push(off); return off; },
    drag(e, h, rel){ const off = K.drag(e, h, rel || root); offs.push(off); return off; },
    hold(e, h, rel){ const off = K.hold(e, h, rel || root); offs.push(off); return off; },
    cue: (e, text, place) => K.cue(e, text, place),
    uncue: () => K.uncue(),
    toast: (m, ms) => K.toast(m, ms),
    quiet: (ms) => K.quiet(ms),
    sfx: K.sfx,
    audio(){
      const ac = K.ac();
      return ac ? { ac, now: () => ac.currentTime, bus: K.sfxBus, tone: K.tone, bell: K.bell, noise: K.noise } : null;
    },
    music: {
      duck: (k, s) => K.music.duck(k, s),
      restore: (s) => K.music.duck(1, s),
      play: (name, loop, vol) => K.music.play(url(name), { loop, vol }),
    },
    burst(x, y, o){ const [sx, sy] = stageXY(x, y); K.burst(sx, sy, o); },
    buzz: K.buzz,
    later(ms, fn){ const t = K.later(ms, () => { timers.delete(t); if (live === me) fn(); }); timers.add(t); return t; },
    wait(ms){ return new Promise((ok) => api.later(ms, ok)); },
    every(ms, fn){ const t = setInterval(() => { if (live === me) fn(); }, ms); timers.add(t); return t; },
    raf(fn){
      let last = performance.now(), id = 0;
      const loop = (t) => { const dt = Math.min(.05, (t - last) / 1000); last = t; if (fn(dt, t) === false) return rafs.delete(rec); rec.id = requestAnimationFrame(loop); };
      const rec = { id: requestAnimationFrame(loop) };
      rafs.add(rec);
      return () => { cancelAnimationFrame(rec.id); rafs.delete(rec); };
    },
    load: () => store.day(n),
    save: (obj) => store.setDay(n, obj),
    village: () => store.all(),
    done: (o) => endCard(me, meta, o || {}),
    exit: () => exit(),
  };

  if (meta.music && !K.MUTE) K.music.play(url(meta.music + ".m4a"), { loop: meta.loop, vol: meta.vol || .8 });
  const ret = mod.mount(root, api);
  me.cleanup = typeof ret === "function" ? ret : null;
  requestAnimationFrame(() => root.classList.add("in"));
  return me;
}

function endCard(me, meta, o){
  if (me.ended) return;
  me.ended = true;
  K.uncue();
  store.setDay(me.n, { done: Date.now() });
  const lines = o.lines || meta.lines || [];
  const card = K.el("div", "endcard", null, me.root);
  const ps = lines.map((t, i) => K.el("p", i === 0 ? "first" : "", t, card));
  if (meta.note){
    const note = K.el("div", "note", null, card);
    K.el("span", "", null, note).textContent = meta.note;
    ps.push(note);
  }
  if (meta.tomorrow) ps.push(K.el("p", "tmrw", "Tomorrow: " + meta.tomorrow, card));
  const more = K.el("button", "more", "Tap for more", card);
  const back = K.el("button", "btn", `<span class="hand" aria-hidden="true">👉</span>${o.button || "Back to the village"}`, card);
  let i = 0, t = 0;
  const step = () => {
    clearTimeout(t);
    if (i < ps.length){
      ps[i].classList.add("on");
      const len = ps[i].textContent.length;
      i++;
      card.scrollTo({ top: card.scrollHeight, behavior: "smooth" });
      if (i < ps.length) t = K.later(1100 + len * 38, step);
      else { more.hidden = true; t = K.later(700, step); }
    } else {
      back.classList.add("on", "cued");
    }
  };
  requestAnimationFrame(() => { card.classList.add("on"); K.later(500, step); });
  K.tap(more, step);
  card.setAttribute("data-tap", "");
  card.addEventListener("click", (e) => { if (e.target !== back && i < ps.length) step(); });
  K.tap(back, () => (o.onButton ? o.onButton() : exit()));
}

function close(silent){
  const me = live;
  if (!me) return;
  live = null;
  try { if (me.cleanup) me.cleanup(); } catch (e) { console.error(e); }
  me.timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
  me.rafs.forEach((r) => cancelAnimationFrame(r.id));
  me.offs.forEach((f) => f());
  K.uncue();
  const r = me.root;
  r.classList.add("out");
  setTimeout(() => r.remove(), silent ? 0 : 450);
  return me;
}
function exit(){
  const me = close();
  K.quiet(450);
  if (me && me.onExit) me.onExit(me.n);
}

return { day, open, close, exit, store, get live(){ return live; }, get mods(){ return mods; } };
})();
