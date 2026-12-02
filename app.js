"use strict";
/* Little December: the village. A wide snowy hill she pans across; one spot per day of December.
   A spot is sealed under the snow until its midnight (India time, enforced by drand time-lock encryption),
   then a wrapped box waits there; unwrapping it brings out the day's porcelain piece, and "Step inside"
   opens the day's moment (lib/host.js). */
const K = window.KIT;
const { $, $$, el, rnd, pick, clamp, lerp } = K;
const VER = "3";
const P = new URLSearchParams(location.search);
if (P.has("reset")){ try { localStorage.removeItem("ld:v1"); localStorage.removeItem("ld:k"); } catch (e) {} }
const stage = $("#stage"), world = $("#world"), land = $("#land");
const VILLAGE = { url: `audio/village.m4a?v=${VER}`, loop: [0.3, 72.3] };
const MONTH = "December";
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayName = (n) => `${WEEKDAY[new Date(Date.UTC(2026, 11, n)).getUTCDay()]}, ${n} ${MONTH}`;
const dec = (b) => new TextDecoder().decode(b);
const blobUrl = (f) => URL.createObjectURL(new Blob([f.bytes], { type: f.type }));

/* ============================================================ in-app browsers → the real browser */
const UA = navigator.userAgent, ANDROID = /Android/i.test(UA);
const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|Line\/|Snapchat|Twitter/i.test(UA) && !/[?&]stay\b/.test(location.search);
if (IN_APP){
  const here = location.host + location.pathname + location.search, out = $("#eOut");
  out.href = ANDROID
    ? `intent://${here}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(`https://${here}${location.search ? "&" : "?"}stay`)};end`
    : `x-safari-https://${here}`;
  out.textContent = ANDROID ? "Open in Chrome ›" : "Open in Safari ›";
  $("#eWhere").textContent = ANDROID ? "Chrome" : "Safari";
  $("#eIos").innerHTML = ANDROID
    ? "If nothing happens, tap <b>⋮</b> at the top right, then <b>Open in Chrome</b>."
    : "If nothing happens, tap <b>•••</b> at the top right, then <b>Open in external browser</b>.";
  $("#escape").hidden = false;
  K.tap($("#eStay"), () => { $("#escape").hidden = true; K.quiet(); });
  setTimeout(() => out.click(), 250);
}

/* ============================================================ saved state */
const store = LD.store;
const opened = () => store.read().opened || {};
function markOpened(n){
  const s = store.read();
  s.opened = s.opened || {};
  if (!s.opened[n]) s.opened[n] = Date.now();
  store.write(s);
}
const isOpen = (n) => !!opened()[n];

/* ============================================================ layers and the Android back button */
const layers = [];        /* each: { name, close() } — one history entry each */
let skipPop = 0, guard = false, leaveT = 0;
function pushLayer(name, close){
  layers.push({ name, close });
  try { history.pushState({ ld: layers.length }, ""); } catch (e) {}
}
/* close the top layer from the UI: drop its history entry quietly */
function dropLayer(name){
  const top = layers[layers.length - 1];
  if (!top || (name && top.name !== name)) return false;
  layers.pop();
  skipPop++;
  history.back();
  return top;
}
function closeTop(){
  const top = dropLayer();
  if (top) top.close();
}
addEventListener("popstate", () => {
  if (skipPop > 0){ skipPop--; return; }
  if (layers.length){ layers.pop().close(); return; }
  if (performance.now() - leaveT < 2500){ history.back(); return; }
  leaveT = performance.now();
  K.toast("Press back again to leave", 2400);
  try { history.pushState({ ld: 0 }, ""); } catch (e) {}
});
function armGuard(){
  if (guard) return;
  guard = true;
  try { history.pushState({ ld: 0 }, ""); } catch (e) {}
}

/* ============================================================ time */
let DUE = 0;   /* days whose midnight has passed (all 31 in preview) */
const recount = () => (DUE = VAULT.preview ? 31 : VAULT.due());
function todayLine(){
  const d = new Date();
  return `${WEEKDAY[d.getDay()]}, ${d.getDate()} ${d.toLocaleString("en-GB", { month: "long" })}`;
}
/* 0 = full day, 1 = deep night, by her own clock */
function nightness(h){
  if (h >= 19.5 || h < 5) return 1;
  if (h < 7) return 1 - (h - 5) / 2;
  if (h > 17) return (h - 17) / 2.5;
  return 0;
}
const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };

/* ============================================================ the sky: real time of day, real moon */
const SKY = [   /* hour: [top, middle, horizon] */
  [0, ["#060b1f", "#0d1838", "#1f2b57"]], [5, ["#0a1230", "#1e2550", "#3c3a6a"]], [6.3, ["#1b2756", "#6a5d93", "#f0a98a"]],
  [7.5, ["#4b78bd", "#94b6e2", "#f3e4d8"]], [12, ["#5d8bcb", "#a6c4e8", "#eef3fa"]], [15.5, ["#4c6cab", "#b9a6c8", "#f6cfa2"]],
  [17.2, ["#1f2a63", "#5a4d86", "#e0937f"]], [18.6, ["#0e1740", "#26306a", "#5a4a7c"]], [20, ["#060b1f", "#0d1838", "#1f2b57"]], [24, ["#060b1f", "#0d1838", "#1f2b57"]],
];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`; };
function skyAt(h){
  for (let i = 0; i < SKY.length - 1; i++){
    const [h0, c0] = SKY[i], [h1, c1] = SKY[i + 1];
    if (h >= h0 && h <= h1){ const t = (h - h0) / (h1 - h0); return c0.map((c, k) => mix(c, c1[k], t)); }
  }
  return SKY[0][1].map((c) => mix(c, c, 0));
}
function moonPhase(t = Date.now()){
  const SYN = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
  return (((t - ref) / 864e5) % SYN + SYN) % SYN / SYN;   /* 0 new, .5 full */
}
const sky = (() => {
  const cv = $("#sky"), c = cv.getContext("2d");
  let W = 0, H = 0, stars = [], night = 1, cols = null;
  function size(){
    const dpr = Math.min(2, devicePixelRatio || 1);
    W = stage.clientWidth; H = stage.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    stars = Array.from({ length: Math.round(W * H / 1900) }, () => ({ x: r() * W, y: r() * H * .72, s: .4 + r() * 1.3, p: r() * 6.28, k: .5 + r() * 1.5 }));
  }
  function moon(x, y, R, ph, a){
    const g = c.createRadialGradient(x, y, R * .6, x, y, R * 3.4);
    g.addColorStop(0, `rgba(255,246,220,${.22 * a})`); g.addColorStop(1, "rgba(255,246,220,0)");
    c.fillStyle = g; c.beginPath(); c.arc(x, y, R * 3.4, 0, 6.283); c.fill();
    c.fillStyle = `rgba(190,200,235,${.1 * a})`; c.beginPath(); c.arc(x, y, R, 0, 6.283); c.fill();
    const waxing = ph < .5, k = Math.cos(ph * 2 * Math.PI);
    c.save(); c.translate(x, y);
    const lg = c.createRadialGradient(-R * .3, -R * .3, R * .1, 0, 0, R);
    lg.addColorStop(0, `rgba(255,252,238,${a})`); lg.addColorStop(1, `rgba(236,226,196,${a})`);
    c.fillStyle = lg;
    c.beginPath();
    c.arc(0, 0, R, -Math.PI / 2, Math.PI / 2, !waxing);
    c.ellipse(0, 0, R * Math.abs(k), R, 0, Math.PI / 2, -Math.PI / 2, waxing ? k > 0 : k < 0);
    c.fill();
    c.restore();
  }
  function draw(t){
    const h = hourNow();
    night = nightness(h); cols = skyAt(h);
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, cols[0]); g.addColorStop(.55, cols[1]); g.addColorStop(1, cols[2]);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    if (night > .05){
      for (const s of stars){
        const tw = .55 + .45 * Math.sin(t / 1000 * s.k + s.p);
        c.globalAlpha = night * tw * (1 - s.y / (H * .8));
        c.fillStyle = "#fff";
        c.fillRect(s.x, s.y, s.s, s.s);
      }
      c.globalAlpha = 1;
    }
    if (aurora) drawAurora(t);
    moon(W * .8, H * .13 + 10, Math.min(24, W * .06), moonPhase(), .45 + .55 * night);
    stage.classList.toggle("night", night > .5);
    document.querySelector('meta[name="theme-color"]').content = night > .5 ? "#0b1330" : cols[0];
  }
  function drawAurora(t){
    const a = .55 * Math.max(.2, night);
    for (let b = 0; b < 3; b++){
      c.beginPath();
      for (let x = -20; x <= W + 20; x += 12){
        const y = H * (.2 + b * .05) + Math.sin(x / 90 + t / 4000 + b) * 26 + Math.sin(x / 37 - t / 2600) * 9;
        x === -20 ? c.moveTo(x, y) : c.lineTo(x, y);
      }
      const g = c.createLinearGradient(0, H * .1, 0, H * .45);
      g.addColorStop(0, `rgba(140,90,220,0)`); g.addColorStop(.5, `rgba(90,240,170,${a * (.6 - b * .15)})`); g.addColorStop(1, "rgba(90,240,170,0)");
      c.strokeStyle = g; c.lineWidth = 60 - b * 14; c.lineCap = "round"; c.stroke();
    }
  }
  let aurora = false;
  let last = 0;
  function loop(t){
    requestAnimationFrame(loop);
    if (t - last < (aurora ? 80 : 250)) return;
    last = t; draw(t);
  }
  return { size, start(){ size(); requestAnimationFrame(loop); }, get night(){ return night; }, get cols(){ return cols; }, set aurora(v){ aurora = v; } };
})();

/* ============================================================ snow, meteors and fireworks in the air */
const air = (() => {
  const cv = $("#air"), c = cv.getContext("2d");
  let W = 0, H = 0, flakes = [], meteors = [], sparks = [], last = 0, nextMeteor = 0, fireworks = false, nextFw = 0;
  function size(){
    const dpr = Math.min(2, devicePixelRatio || 1);
    W = stage.clientWidth; H = stage.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = K.REDUCED ? 26 : Math.round(W * H / 5200);
    flakes = Array.from({ length: n }, () => flake(true));
  }
  const flake = (any) => { const z = rnd(.3, 1); return { x: rnd(0, W), y: any ? rnd(0, H) : -6, z, r: .7 + z * 2.1, vy: 14 + z * 30, ph: rnd(0, 6.3), sw: rnd(.4, 1.2) }; };
  /* the Geminids peak on the nights of 13 and 14 December */
  const geminids = () => { const d = new Date(); const h = d.getHours(); return d.getMonth() === 11 && (d.getDate() === 13 || d.getDate() === 14 || (d.getDate() === 15 && h < 5)) && (h >= 19 || h < 5); };
  function frame(t){
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (t - last) / 1000); last = t;
    if (document.hidden) return;
    c.clearRect(0, 0, W, H);
    const wind = Math.sin(t / 5200) * 14;
    c.fillStyle = "#fff";
    for (const f of flakes){
      f.y += f.vy * dt; f.x += (wind * f.z + Math.sin(t / 900 * f.sw + f.ph) * 9) * dt;
      if (f.y > H + 6){ Object.assign(f, flake(false)); }
      if (f.x < -6) f.x = W + 6; else if (f.x > W + 6) f.x = -6;
      c.globalAlpha = .35 + f.z * .55;
      c.beginPath(); c.arc(f.x, f.y, f.r, 0, 6.283); c.fill();
    }
    if (geminids() && t > nextMeteor){
      nextMeteor = t + rnd(2500, 8000);
      const a = rnd(.45, .75);
      meteors.push({ x: rnd(W * .2, W * 1.1), y: rnd(0, H * .25), vx: -Math.cos(a) * 560, vy: Math.sin(a) * 560, life: 0, ttl: rnd(.6, 1.1) });
    }
    for (let i = meteors.length - 1; i >= 0; i--){
      const m = meteors[i]; m.life += dt; m.x += m.vx * dt; m.y += m.vy * dt;
      if (m.life > m.ttl){ meteors.splice(i, 1); continue; }
      const a = Math.sin(Math.PI * m.life / m.ttl);
      const g = c.createLinearGradient(m.x, m.y, m.x - m.vx * .14, m.y - m.vy * .14);
      g.addColorStop(0, `rgba(255,250,230,${a})`); g.addColorStop(1, "rgba(255,250,230,0)");
      c.globalAlpha = 1; c.strokeStyle = g; c.lineWidth = 1.8;
      c.beginPath(); c.moveTo(m.x, m.y); c.lineTo(m.x - m.vx * .14, m.y - m.vy * .14); c.stroke();
    }
    if (fireworks && t > nextFw){
      nextFw = t + rnd(900, 2200);
      const x = rnd(W * .15, W * .85), y = rnd(H * .1, H * .35), col = pick(["#ffd27a", "#ff8aa0", "#9fe6ff", "#c9a6ff", "#fff3c4"]);
      for (let i = 0; i < 46; i++){ const a = i / 46 * 6.283, v = rnd(60, 140); sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, ttl: rnd(1.1, 1.8), col }); }
    }
    for (let i = sparks.length - 1; i >= 0; i--){
      const s = sparks[i]; s.life += dt;
      if (s.life > s.ttl){ sparks.splice(i, 1); continue; }
      s.vy += 50 * dt; s.vx *= .985; s.x += s.vx * dt; s.y += s.vy * dt;
      c.globalAlpha = 1 - s.life / s.ttl; c.fillStyle = s.col;
      c.beginPath(); c.arc(s.x, s.y, 1.6, 0, 6.283); c.fill();
    }
    c.globalAlpha = 1;
  }
  return { size, start(){ size(); requestAnimationFrame(frame); }, set fireworks(v){ fireworks = v; } };
})();

/* ============================================================ the village strip */
const GAP = 86, X0 = 136, LANDW = X0 * 2 + GAP * 30 + 40;
const slots = {};
let G = null;   /* geometry: { W, H, front, back, fh, bh, gift } */
const slotX = (n) => X0 + (n - 1) * GAP;
const rowOf = (n) => (n % 2 ? "front" : "back");
function geometry(){
  const W = stage.clientWidth, H = stage.clientHeight;
  const fh = clamp(H * .24, 120, 210), bh = fh * .8;
  const front = Math.min(H * .8, H - 96), back = front - fh * .6;
  return { W, H, fh, bh, front, back, gift: clamp(fh * .5, 60, 92) };
}
let seed = 11;
const srand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function fir(x, y, s, shade){
  const w = 26 * s, h = 46 * s;
  const tiers = [0, .32, .6].map((k, i) => {
    const ty = y - h + k * h, tw = w * (.55 + i * .25);
    return `<path d="M${x} ${ty} L${x + tw / 2} ${ty + h * .42} L${x - tw / 2} ${ty + h * .42} Z" fill="${shade}"/><path d="M${x} ${ty} L${x + tw * .3} ${ty + h * .2} Q${x} ${ty + h * .27} ${x - tw * .3} ${ty + h * .2} Z" fill="#f4f7fc" opacity=".92"/>`;
  }).join("");
  return `<rect x="${x - 2 * s}" y="${y - 6 * s}" width="${4 * s}" height="${7 * s}" fill="#5b4636"/>${tiers}`;
}
function drawGround(){
  const { H, front, back } = G;
  seed = 11;
  const wave = (y0, amp, step) => {
    let d = `M0 ${H} L0 ${y0}`;
    for (let x = 0; x <= LANDW; x += step) d += ` Q${x + step / 2} ${y0 - amp * (srand() - .3)} ${x + step} ${y0 + amp * (srand() - .5) * .4}`;
    return d + ` L${LANDW} ${H} Z`;
  };
  let trees = "";
  for (let x = 40; x < LANDW - 40; x += 46 + srand() * 44){
    const s = .55 + srand() * .5;
    trees += fir(x, back - 26 - srand() * 22, s, srand() < .5 ? "#2c5a4f" : "#376a5b");
  }
  let front2 = "";
  for (let x = 60; x < LANDW; x += 260 + srand() * 200) front2 += fir(x, H - 4, 1.4 + srand() * .5, "#24493f");
  $("#ground") && $("#ground").remove();
  land.insertAdjacentHTML("afterbegin", `<svg id="ground" viewBox="0 0 ${LANDW} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="gBack" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--hb1)"/><stop offset="1" style="stop-color:var(--hb2)"/></linearGradient>
      <linearGradient id="gFront" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--hf1)"/><stop offset="1" style="stop-color:var(--hf2)"/></linearGradient>
      <radialGradient id="gGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd590" stop-opacity=".45"/><stop offset="1" stop-color="#ffd590" stop-opacity="0"/></radialGradient>
    </defs>
    <path d="${wave(back - 44, 34, 220)}" fill="url(#gBack)"/>
    ${trees}
    <path d="${wave(back + G.bh * .05, 18, 180)}" fill="url(#gBack)" opacity=".85"/>
    <path d="${wave(front - G.fh * .16, 14, 160)}" fill="url(#gFront)"/>
    ${front2}
  </svg>`);
}
function drawFar(){
  const W = G.W * 1.8, h = G.H * .62;
  seed = 5;
  let d = `M0 ${h}`, x = 0;
  while (x < W){ const w = 110 + srand() * 170, top = h * (.12 + srand() * .26); d += ` L${x + w * .42} ${top + 8} L${x + w * .5} ${top} L${x + w * .6} ${top + 10} L${x + w} ${h * (.42 + srand() * .12)}`; x += w; }
  d += ` L${W} ${h} Z`;
  let d2 = `M0 ${h}`; x = -40;
  while (x < W){ const w = 140 + srand() * 180, top = h * (.36 + srand() * .16); d2 += ` Q${x + w * .5} ${top} ${x + w} ${h * .6}`; x += w; }
  d2 += ` L${W} ${h} Z`;
  $("#far").innerHTML = `<svg viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" aria-hidden="true"><path d="${d}" style="fill:var(--m1)"/><path d="${d}" fill="url(#cap)" opacity=".5"/><path d="${d2}" style="fill:var(--m2)"/>
    <defs><linearGradient id="cap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".28" stop-color="#fff" stop-opacity="0"/></linearGradient></defs></svg>`;
}
function tint(){
  const n = nightness(hourNow());
  const s = stage.style;
  s.setProperty("--m1", mix("#8ea6d0", "#26345e", n));
  s.setProperty("--m2", mix("#b7c8e4", "#33416f", n));
  s.setProperty("--hb1", mix("#e7eef8", "#9fb0d6", n));
  s.setProperty("--hb2", mix("#d4dfee", "#7f90bd", n));
  s.setProperty("--hf1", mix("#fbfdff", "#d9e1f2", n));
  s.setProperty("--hf2", mix("#e6edf7", "#aebbd9", n));
}

/* ----- the little SVGs: a wrapped box and a snowed-in spot ----- */
const BOXES = [
  { body: "#c0303f", dark: "#7f1726", lid: "#d63c4c", rib: "#f2d488", rib2: "#c79b45" },
  { body: "#2f6656", dark: "#173b31", lid: "#3b7a68", rib: "#f2d488", rib2: "#c79b45" },
  { body: "#f3eadb", dark: "#c9b99f", lid: "#fbf4e8", rib: "#c0303f", rib2: "#7f1726" },
  { body: "#2b4180", dark: "#152251", lid: "#34509a", rib: "#f2d488", rib2: "#c79b45" },
];
const boxOf = (n) => BOXES[(n * 7) % 4];
function giftSvg(n, big){
  const b = boxOf(n), id = `g${n}${big ? "b" : ""}`;
  return `<defs>
      <linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${b.dark}"/><stop offset=".18" stop-color="${b.body}"/><stop offset=".75" stop-color="${b.body}"/><stop offset="1" stop-color="${b.dark}"/></linearGradient>
      <linearGradient id="${id}l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${b.lid}"/><stop offset="1" stop-color="${b.body}"/></linearGradient>
      <linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${b.rib2}"/><stop offset=".5" stop-color="${b.rib}"/><stop offset="1" stop-color="${b.rib2}"/></linearGradient>
      <pattern id="${id}p" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="1.3" fill="#fff" opacity=".16"/><circle cx="12" cy="12" r="1.3" fill="#fff" opacity=".12"/></pattern>
    </defs>
    <ellipse cx="100" cy="186" rx="74" ry="8" fill="#0b1530" opacity=".35"/>
    <g class="body">
      <rect x="34" y="94" width="132" height="90" rx="5" fill="url(#${id}b)"/>
      <rect x="34" y="94" width="132" height="90" rx="5" fill="url(#${id}p)"/>
      <rect class="ribV" x="92" y="94" width="16" height="90" fill="url(#${id}r)"/>
      <rect x="34" y="94" width="132" height="7" fill="#000" opacity=".16"/>
    </g>
    <g class="lid">
      <rect x="26" y="70" width="148" height="30" rx="5" fill="url(#${id}l)"/>
      <rect x="26" y="70" width="148" height="30" rx="5" fill="url(#${id}p)"/>
      <rect class="ribL" x="92" y="70" width="16" height="30" fill="url(#${id}r)"/>
      <rect x="26" y="70" width="148" height="4" rx="2" fill="#fff" opacity=".22"/>
    </g>
    <g class="bow">
      <path d="M100 70 C76 40 50 46 56 64 C60 76 84 74 100 70 Z" fill="${b.rib}" stroke="${b.rib2}" stroke-width="2"/>
      <path d="M100 70 C124 40 150 46 144 64 C140 76 116 74 100 70 Z" fill="${b.rib}" stroke="${b.rib2}" stroke-width="2"/>
      <path d="M66 60 C74 58 86 64 96 68" stroke="${b.rib2}" stroke-width="1.6" fill="none" opacity=".7"/>
      <path d="M134 60 C126 58 114 64 104 68" stroke="${b.rib2}" stroke-width="1.6" fill="none" opacity=".7"/>
      <path class="tailL" d="M98 72 C88 84 82 92 74 100" stroke="${b.rib}" stroke-width="9" stroke-linecap="round" fill="none"/>
      <ellipse cx="100" cy="70" rx="10" ry="8" fill="${b.rib}" stroke="${b.rib2}" stroke-width="2"/>
    </g>
    <path class="tail" d="M102 72 C120 86 138 96 150 116" stroke="${b.rib}" stroke-width="9" stroke-linecap="round" fill="none"/>`;
}
const MOUND = `<svg viewBox="0 0 64 58" aria-hidden="true">
  <ellipse cx="32" cy="54" rx="30" ry="5" fill="#0b1530" opacity=".25"/>
  <path d="M2 54 C6 36 20 30 32 30 C46 30 58 38 62 54 Z" fill="url(#mnd)"/>
  <rect x="30" y="14" width="4" height="24" rx="1.5" fill="#7a5532"/>
  <rect x="17" y="2" width="30" height="16" rx="3" fill="#a87443" stroke="#6e4a26" stroke-width="1.5"/>
  <path d="M17 5 Q32 0 47 5" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"/>
  <g transform="translate(40 34)"><rect x="-6" y="-1" width="12" height="10" rx="2" fill="#d8b25e"/><path d="M-4 -1 V-4 A4 4 0 0 1 4 -4 V-1" stroke="#b18a3d" stroke-width="2" fill="none"/></g>
  <defs><linearGradient id="mnd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c9d5ea"/></linearGradient></defs>
</svg>`;

function buildSlots(){
  land.style.width = LANDW + "px";
  for (let n = 1; n <= 31; n++){
    let s = slots[n];
    if (!s){
      s = slots[n] = { n, el: el("div", `slot ${rowOf(n)}`), state: null };
      s.el.dataset.n = n;
      land.appendChild(s.el);
    }
    s.el.style.left = slotX(n) + "px";
    s.el.style.bottom = (G.H - (rowOf(n) === "front" ? G.front : G.back)) + "px";
    s.el.style.setProperty("--h", (rowOf(n) === "front" ? G.fh : G.bh) + "px");
    s.el.style.setProperty("--g", (rowOf(n) === "front" ? G.gift : G.gift * .86) + "px");
  }
}
const pieces = {};   /* n -> Promise<{ meta, url }> */
const early = {};    /* the drand network says not yet (the phone's clock runs fast) */
function loadA(n){
  if (pieces[n]) return pieces[n];
  const p = VAULT.open(n, "a").then(({ files }) => ({
    meta: JSON.parse(dec(files["meta.json"].bytes)),
    url: files["piece.webp"] ? blobUrl(files["piece.webp"]) : null,
  }));
  pieces[n] = p;
  p.catch(() => { delete pieces[n]; });
  return p;
}
const moments = {};
function loadB(n){
  if (moments[n]) return moments[n];
  const p = VAULT.open(n, "b").then(({ files }) => {
    const urls = {}; let css = "";
    for (const [name, f] of Object.entries(files)){
      if (name === "moment.css") css = dec(f.bytes);
      else urls[name] = blobUrl(f);
    }
    return { urls, css };
  });
  moments[n] = p;
  p.catch(() => { delete moments[n]; });
  return p;
}
const stateOf = (n) => (n > DUE || early[n] ? "sealed" : isOpen(n) ? "opened" : "ready");
function renderSlot(n, { landing = false } = {}){
  const s = slots[n], st = stateOf(n);
  if (s.state === st && !landing) return;
  s.state = st;
  s.el.className = `slot ${rowOf(n)} ${st}`;
  s.el.innerHTML = "";
  if (st === "sealed"){
    const m = el("button", "mound", MOUND + `<span class="num">${n}</span>`, s.el);
    m.type = "button"; m.setAttribute("aria-label", `Box ${n}, sealed`);
    K.tap(m, () => sealedSheet(n, m));
  } else if (st === "ready"){
    el("div", "shadow", null, s.el);
    const g = el("button", "gift", `<svg viewBox="0 0 200 200">${giftSvg(n)}</svg><span class="tagn">${n}</span>`, s.el);
    g.type = "button"; g.setAttribute("aria-label", `Box ${n}, ready to unwrap`);
    g.style.animationDelay = `-${(n % 5) * .5}s`;
    K.tap(g, () => openUnwrap(n));
  } else {
    el("div", "shadow", null, s.el);
    const b = el("button", "pbtn", null, s.el);
    b.type = "button";
    b.style.position = "relative";
    s.el.classList.add("loading");
    loadA(n).then(({ meta, url }) => {
      b.setAttribute("aria-label", `Day ${n}, ${meta.name}`);
      const img = el("img", "piece", null, b);
      img.alt = ""; img.decoding = "async"; img.src = url || "";
      img.onload = () => { s.el.classList.remove("loading"); if (landing) s.el.classList.add("land"); };
      souvenirs(n, b);
    }).catch(() => { s.el.classList.remove("loading"); });
    K.tap(b, () => pieceSheet(n));
  }
}
function souvenirs(n, b){
  const d = store.all();
  if (n === 1 && d[3] && d[3].scarf){ const i = el("img", "scarf", null, b); i.src = d[3].scarf; i.alt = ""; }
  if (n === 15 && d[15] && d[15].bauble){
    const h = el("span", "bauble", null, b), i = el("img", "", null, h);
    i.src = d[15].bauble; i.alt = "";
  }
}
function skySouvenirs(){
  const d = store.all(), box = $("#souv");
  box.innerHTML = "";
  if (d[7] && d[7].flake){ const i = el("img", "flake", null, box); i.src = d[7].flake; i.alt = ""; }
  sky.aurora = !!(d[22] && d[22].done);
  $("#world").classList.toggle("lit", !!(d[24] && d[24].done));
  air.fireworks = !!(d[31] && d[31].done);
}
function renderAll(){
  for (let n = 1; n <= 31; n++) renderSlot(n);
  const o = opened(), count = Object.keys(o).filter((k) => +k >= 1 && +k <= 31).length;
  $("#count").textContent = `${count} of 31`;
  $("#date").innerHTML = todayLine();
  dots();
  skySouvenirs();
  updateCue();
}

/* ----- the 31 dots: where she is, what's open, what's waiting; drag along them to travel ----- */
function dots(){
  const box = $("#dots");
  if (!box.children.length) for (let n = 1; n <= 31; n++) el("i", "", null, box);
  [...box.children].forEach((d, i) => { const st = stateOf(i + 1); d.className = st === "opened" ? "open" : st === "ready" ? "ready" : ""; });
  hereDot();
}
function hereDot(){
  const mid = world.scrollLeft + G.W / 2;
  const n = clamp(Math.round((mid - X0) / GAP) + 1, 1, 31);
  [...$("#dots").children].forEach((d, i) => d.classList.toggle("here", i + 1 === n));
}
function scrollToDay(n, smooth = true){
  world.scrollTo({ left: clamp(slotX(n) - G.W / 2, 0, LANDW - G.W), behavior: smooth && !K.REDUCED ? "smooth" : "auto" });
}
K.drag($("#dots"), {
  down(p){ travel(p, false); },
  move(p){ travel(p, false); },
  up(p){ travel(p, true); },
}, $("#dots"));
function travel(p, end){
  const r = $("#dots").getBoundingClientRect();
  const n = clamp(Math.round((p.x - 12) / (r.width - 24) * 30) + 1, 1, 31);
  scrollToDay(n, end);
  if (end) K.sfx.tick();
}
world.addEventListener("scroll", () => {
  $("#far").style.transform = `translateX(${-world.scrollLeft * .12}px)`;
  hereDot();
  clearTimeout(world._t); world._t = setTimeout(updateCue, 160);
}, { passive: true });

/* ----- the yellow pill: points at a waiting box, or at its dot if the box is off screen ----- */
function updateCue(){
  if (layers.length || LD.live || !$("#cover").classList.contains("out")) return;
  const ready = Object.values(slots).filter((s) => s.state === "ready").map((s) => s.n);
  if (!ready.length) return K.uncue();
  const n = ready[0], g = slots[n].el.querySelector(".gift");
  const r = g.getBoundingClientRect(), sr = K.SR();
  if (r.right > sr.left + 10 && r.left < sr.right - 10) K.cue(g, "Tap to unwrap", "above");
  else K.cue($("#dots").children[n - 1], ready.length > 1 ? `${ready.length} boxes are waiting` : `Box ${n} is waiting`, "above");
}

/* ============================================================ the bottom sheet */
let sheetOpen = false;
function openSheet(html, wire){
  if (sheetOpen) closeSheetNow();
  $("#sheetBody").innerHTML = html;
  $("#sheet").classList.add("on"); $("#scrim").classList.add("on");
  sheetOpen = true;
  K.uncue(); K.quiet(450);
  pushLayer("sheet", closeSheetNow);
  if (wire) wire($("#sheetBody"));
}
function closeSheetNow(){
  sheetOpen = false;
  $("#sheet").classList.remove("on"); $("#scrim").classList.remove("on");
  K.later(300, updateCue);
}
const closeSheet = () => { if (sheetOpen && dropLayer("sheet")) closeSheetNow(); };
K.tap($("#scrim"), closeSheet);
const LOCK = `<svg class="lock" viewBox="0 0 46 52" aria-hidden="true"><path d="M12 22 V15 A11 11 0 0 1 34 15 V22" stroke="#d8b25e" stroke-width="5" fill="none"/><rect x="4" y="21" width="38" height="29" rx="6" fill="#e3c37a"/><rect x="4" y="21" width="38" height="8" rx="4" fill="#fff" opacity=".25"/><circle cx="23" cy="33" r="4" fill="#7a5a22"/><rect x="21.5" y="34" width="3" height="8" rx="1.5" fill="#7a5a22"/></svg>`;
function sealedSheet(n, mound){
  mound.classList.remove("shake"); void mound.offsetWidth; mound.classList.add("shake");
  K.sfx.thud(); K.buzz(12);
  const left = n - VAULT.due();
  const when = left <= 1 ? "That's tonight." : `${left} days to go.`;
  openSheet(`${LOCK}<div class="k">Box ${n}</div><p style="font-size:19px;color:#fff6e0;margin-top:10px">Sealed until midnight on ${dayName(n)}.</p>
    <p>${when}</p><p class="dim">It's time-locked. Not even the village can open it early.</p>
    <div class="row"><button class="btn ghost" type="button" data-x>Okay</button></div>`, (b) => {
    K.tap(b.querySelector("[data-x]"), closeSheet);
    K.tap(b.querySelector(".lock"), (e) => { const l = e.currentTarget; l.classList.remove("wob"); void l.offsetWidth; l.classList.add("wob"); K.sfx.click(); });
  });
}
function pieceSheet(n){
  K.sfx.chime();
  const s = slots[n].el.querySelector(".piece");
  if (s){ s.animate([{ transform: "none" }, { transform: "translateY(-8px) scale(1.04,.97)" }, { transform: "none" }], { duration: 420, easing: "ease-out" }); }
  loadA(n).then(({ meta }) => {
    openSheet(`<div class="k">Day ${n} · ${dayName(n)}</div><h2>${meta.name}</h2>
      <div class="row"><button class="btn" type="button" data-in>Step inside</button><button class="btn ghost" type="button" data-x>Close</button></div>`, (b) => {
      K.tap(b.querySelector("[data-in]"), () => { closeSheet(); K.later(120, () => openMoment(n)); });
      K.tap(b.querySelector("[data-x]"), closeSheet);
      K.cue(b.querySelector("[data-in]"), "Step inside", "above");
    });
  }).catch(failed(n));
}
function stillWrapping(n){
  openSheet(`<div class="k">Box ${n}</div><h2>Still being wrapped</h2><p>The elves are tying the last bow on this one. Come back in a little while.</p>
    <div class="row"><button class="btn ghost" type="button" data-x>Okay</button></div>`, (b) => K.tap(b.querySelector("[data-x]"), closeSheet));
}
const failed = (n) => (e) => {
  busy(false);
  if (e && e.early){ early[n] = true; renderAll(); K.toast("Not quite midnight yet. Nearly!", 2800); return; }
  if (e && e.missing) return stillWrapping(n);
  console.error(e);
  K.toast("The village can't reach its clock right now. Check the internet, then tap again.", 3600);
};
let busyT = 0;
function busy(on){ clearTimeout(busyT); if (on) busyT = setTimeout(() => $("#busy").classList.add("on"), 350); else $("#busy").classList.remove("on"); }

/* ============================================================ unwrapping a box */
const U = { n: 0, stage: "", off: [] };
function openUnwrap(n){
  if (U.n) return;
  U.n = n; U.stage = "wrapped";
  K.sfx.bell(); K.buzz(10); K.quiet(450);
  const svg = $("#uSvg");
  svg.innerHTML = giftSvg(n, true);
  svg.style.cssText = "";
  $("#uTag").innerHTML = `No. <b>${n}</b> · For Jess`;
  $("#uTag").style.cssText = "";
  $("#uPiece").className = ""; $("#uPiece").removeAttribute("src");
  $("#uBeams").classList.remove("on");
  $("#uWords").classList.remove("on");
  $("#uHint").textContent = "";
  $("#uBox").classList.add("shiver");
  $("#unwrap").classList.remove("done");
  $("#unwrap").classList.add("on");
  pushLayer("unwrap", closeUnwrapNow);
  loadA(n).catch(() => {});
  placePull(150, 116);
  const pull = $("#uPull");
  let start = null;
  U.off.push(K.drag(pull, {
    down(p){ if (U.stage !== "wrapped") return false; start = p; $("#uBox").classList.remove("shiver"); K.sfx.crinkle(); K.uncue(); },
    move(p){
      const k = $("#uBox").clientWidth / 200;
      const x = 150 + (p.x - start.x) / k, y = 116 + (p.y - start.y) / k;
      tailTo(x, y);
      if (Math.hypot(p.x - start.x, p.y - start.y) > 25) K.sfx.crinkle();
    },
    up(p){
      const d = Math.hypot(p.x - start.x, p.y - start.y);
      if (d > 60) untie();
      else { springTail(); cueUnwrap(); }
    },
  }, $("#uBox")));
  U.off.push(K.tap($("#uSvg").parentNode, () => { if (U.stage === "wrapped") untie(); }));
  cueUnwrap();
}
function cueUnwrap(){ K.cue($("#uPull"), "Pull the ribbon", "below"); }
function placePull(x, y){
  const k = $("#uBox").clientWidth / 200, p = $("#uPull");
  p.style.left = x * k + "px"; p.style.top = y * k + "px";
}
function tailTo(x, y){
  const t = $("#uSvg .tail");
  t.setAttribute("d", `M102 72 C${110 + (x - 102) * .3} ${80 + (y - 72) * .2} ${x - (x - 102) * .25} ${y - (y - 72) * .35} ${x} ${y}`);
  placePull(x, y);
}
function springTail(){
  const t0 = performance.now(), from = $("#uSvg .tail").getAttribute("d").split(" ").slice(-2).map(Number);
  const step = (t) => {
    const u = Math.min(1, (t - t0) / 420), e = 1 - Math.pow(1 - u, 3) * Math.cos(u * 7);
    tailTo(lerp(from[0], 150, e), lerp(from[1], 116, e));
    if (u < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
async function untie(){
  if (U.stage !== "wrapped") return;
  U.stage = "opening";
  const n = U.n;
  K.uncue();
  busy(true);
  let a;
  try { a = await loadA(n); }
  catch (e){ U.stage = "wrapped"; busy(false); closeUnwrap(); return failed(n)(e); }
  busy(false);
  if (U.n !== n) return;
  const q = (s) => $("#uSvg " + s);
  const box = $("#uBox"), bw = box.clientWidth;
  const go = (node, frames, o) => node && node.animate(frames, Object.assign({ fill: "forwards", easing: "cubic-bezier(.3,.7,.3,1)" }, o));
  /* the ribbon slips off */
  K.sfx.swish(); K.buzz(8);
  $("#uPull").style.left = "-999px";
  go(q(".tail"), [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translate(30px, 80px) rotate(30deg)" }], { duration: 520 });
  go(q(".bow"), [{ transform: "none", opacity: 1 }, { transform: "translate(0,-8px) scale(1.15)", opacity: 1, offset: .3 }, { transform: "translate(40px, 140px) rotate(70deg) scale(.6)", opacity: 0 }],
    { duration: 800, easing: "cubic-bezier(.5,0,.7,.4)" });
  go(q(".ribL"), [{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: 200 });
  go(q(".ribV"), [{ transform: "none", opacity: 1 }, { transform: "translateY(60px)", opacity: 0 }], { duration: 600, delay: 250 });
  go($("#uTag"), [{ transform: "rotate(-7deg)", opacity: 1 }, { transform: "translate(-30px, 200px) rotate(-60deg)", opacity: 0 }], { duration: 900, delay: 150, easing: "cubic-bezier(.5,0,.8,.5)" });
  await K.wait(650);
  /* a shiver of anticipation, then the lid flies */
  box.classList.add("shiver"); K.sfx.rise();
  await K.wait(700);
  box.classList.remove("shiver");
  markOpened(n);
  const lidR = q(".lid").getBoundingClientRect(), sr = K.SR();
  go(q(".lid"), [{ transform: "none" }, { transform: "translateY(6px) scale(1.04,.92)", offset: .15 }, { transform: "translate(-30px,-300px) rotate(-38deg)", opacity: 0 }],
    { duration: 950, easing: "cubic-bezier(.25,.6,.35,1)" });
  K.sfx.pop(); K.sfx.bell(); K.buzz([18, 40, 12]);
  K.burst(lidR.left - sr.left + lidR.width / 2, lidR.top - sr.top + 10, { n: 60, spread: 260 });
  $("#uBeams").classList.add("on");
  const img = $("#uPiece");
  if (a.url){ img.src = a.url; img.alt = a.meta.name; }
  await K.wait(220);
  img.classList.add("up");
  go(q(".body"), [{ transform: "none", opacity: 1 }, { transform: "translateY(70px) scale(.9)", opacity: 0 }], { duration: 900, delay: 250, easing: "cubic-bezier(.5,0,.7,.4)" });
  K.later(500, () => K.sfx.sparkle());
  await K.wait(1300);
  if (U.n !== n) return;
  U.stage = "open";
  $("#uDay").textContent = `Day ${n}`;
  $("#uName").textContent = a.meta.name;
  $("#uWords").classList.add("on");
  $("#unwrap").classList.add("done");
  K.later(500, () => K.cue($("#uIn"), "Step inside", "below"));
  renderSlot(n, { landing: true });
  renderAll();
  loadB(n).catch(() => {});
  void bw;
}
K.tap($("#uIn"), () => {
  if (U.stage !== "open") return;
  const n = U.n;
  openMoment(n, true);
});
K.tap($("#uLater"), () => { if (U.stage === "open") closeUnwrap(); });
function closeUnwrapNow(){
  U.off.forEach((f) => f()); U.off = [];
  const n = U.n;
  U.n = 0; U.stage = "";
  $("#unwrap").classList.remove("on");
  K.uncue(); busy(false);
  if (n && isOpen(n)){ scrollToDay(n); K.later(500, () => { const p = slots[n].el.querySelector(".piece"); if (p){ const r = p.getBoundingClientRect(), s = K.SR(); K.burst(r.left - s.left + r.width / 2, r.top - s.top + r.height * .4, { n: 30 }); } }); }
  K.later(500, updateCue);
}
const closeUnwrap = () => { if (dropLayer("unwrap")) closeUnwrapNow(); };

/* ============================================================ stepping inside a day */
const cssIn = {};
function script(url){
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = url; s.onload = ok; s.onerror = no; document.body.appendChild(s); });
}
async function openMoment(n, fromUnwrap){
  if (LD.live) return;
  busy(true);
  let a, b;
  try {
    [a, b] = await Promise.all([loadA(n), loadB(n)]);
    if (!cssIn[n] && b.css){ const st = document.createElement("style"); st.textContent = b.css; st.dataset.day = n; document.head.appendChild(st); cssIn[n] = st; }
    if (!LD.mods[n]) await script(b.urls["moment.js"]);
  } catch (e){ busy(false); return failed(n)(e); }
  busy(false);
  if (fromUnwrap && U.n === n){
    /* the box overlay gives its history entry to the moment */
    layers.pop();
    U.off.forEach((f) => f()); U.off = []; U.n = 0; U.stage = "";
    $("#unwrap").classList.remove("on");
    layers.push({ name: "moment", close: () => LD.exit() });
  } else pushLayer("moment", () => LD.exit());
  K.uncue();
  await LD.open(n, { meta: a.meta, url: (name) => b.urls[name] || "", onExit: () => afterMoment(n) });
}
function afterMoment(n){
  const top = layers[layers.length - 1];
  if (top && top.name === "moment"){ layers.pop(); skipPop++; history.back(); }
  K.music.play(VILLAGE.url, { loop: VILLAGE.loop, vol: .7 });
  slots[n].state = null;
  slots[1].state = null;
  renderSlot(n, { landing: true });
  renderAll();
  scrollToDay(n);
  K.later(900, () => { const p = slots[n].el.querySelector(".piece"); if (p){ const r = p.getBoundingClientRect(), s = K.SR(); K.burst(r.left - s.left + r.width / 2, r.top - s.top + r.height * .4, { n: 34 }); K.sfx.twinkle(); } });
}

/* ============================================================ the cover, and the greeting on every visit after */
function greeting(){
  const h = new Date().getHours();
  return h < 5 ? "Still up, Jess?" : h < 12 ? "Good morning, Jess" : h < 17 ? "Good afternoon, Jess" : "Good evening, Jess";
}
function coverText(){
  const s = store.read();
  if (!s.seen) return;
  const ready = [];
  for (let n = 1; n <= DUE; n++) if (!isOpen(n) && !early[n]) ready.push(n);
  const count = Object.keys(opened()).length;
  $("#cKick").textContent = greeting();
  $("#cSub").textContent = ready.length === 1 ? `Box ${ready[0]} is waiting for you.` : ready.length ? `${ready.length} boxes are waiting for you.`
    : DUE >= 31 ? "Every piece is home." : `Box ${DUE + 1} arrives at midnight.`;
  $("#cSub2").textContent = count ? `${count} of 31 pieces in the village so far` : "built one piece a day, all December";
}
let entered = false;
function enter(){
  if (entered) return;
  entered = true;
  armGuard();
  K.ac();
  K.music.play(VILLAGE.url, { loop: VILLAGE.loop, vol: .7 });
  K.sfx.chime();
  const s = store.read(); s.seen = Date.now(); store.write(s);
  $("#cover").classList.add("out");
  stage.classList.add("in");
  K.quiet(600);
  const ready = Object.values(slots).find((x) => x.state === "ready");
  const lastOpen = Object.keys(opened()).map(Number).filter((n) => n <= 31).sort((a, b) => b - a)[0];
  scrollToDay(ready ? ready.n : lastOpen || 1);
  K.later(1100, updateCue);
}
K.tap($("#bEnter"), enter);

/* ============================================================ sound */
const SND = "ld:snd";
function setSound(on, say){
  K.setSound(on);
  $("#bSound").textContent = on ? "🔊" : "🔇";
  try { localStorage.setItem(SND, on ? "1" : "0"); } catch (e) {}
  if (say) K.toast(on ? "Sound on" : "Sound off", 1400);
}
K.tap($("#bSound"), () => { K.ac(); setSound(!K.soundOn, true); });

/* ============================================================ start */
function layout(){
  G = geometry();
  sky.size(); air.size(); K.fxSize();
  buildSlots(); drawGround(); drawFar(); tint();
  hereDot();
}
async function start(){
  if (localStorage.getItem(SND) === "0") setSound(false);
  G = geometry();
  sky.start(); air.start();
  tint();
  buildSlots(); drawGround(); drawFar();
  let pv = false;
  try { pv = await VAULT.init({ v: VER, preview: P.get("preview") }); }
  catch (e){ K.toast("The village couldn't load. Check the internet and refresh.", 5000); return; }
  if (pv) $("#badge").hidden = false;
  recount();
  renderAll();
  coverText();
  /* keys for boxes she hasn't opened: ask drand in the background, so a too-early clock shows the snow */
  for (let n = 1; n <= DUE; n++){
    if (isOpen(n)) continue;
    VAULT.key(n).then(() => loadA(n)).catch((e) => { if (e && e.early){ early[n] = true; renderAll(); coverText(); } });
  }
  if (P.has("enter")) enter();
}
let rz = 0;
addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { layout(); for (const s of Object.values(slots)) s.state = null; renderAll(); }, 150); });
/* midnight while she's here: the next box arrives */
setInterval(() => {
  const before = DUE;
  recount();
  if (DUE > before){ renderAll(); if (entered) K.toast(`Midnight. Box ${DUE} is here.`, 3200); }
  tint();
  $("#date").innerHTML = todayLine();
}, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden){ recount(); renderAll(); tint(); } });
start();
