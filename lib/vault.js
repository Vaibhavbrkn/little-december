"use strict";
/* Opens the day bundles. Each day's key is time-locked with drand (lib/tl.js): before that day's midnight in
   India the drand network hasn't published the round, so nobody can decrypt it, whatever the phone's clock says.
   Keys she has opened are kept in localStorage, so past days open offline and instantly. */
window.VAULT = (() => {
const KC = "ld:k";
const unlockAt = (n) => Date.UTC(2026, 11, n - 1, 18, 30);
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); };
let keys = null, previewKey = null, ver = "";
const raw = {};
const cache = () => { try { return JSON.parse(localStorage.getItem(KC)) || {}; } catch (e) { return {}; } };

async function init({ v = "", preview = null } = {}){
  ver = v;
  keys = await (await fetch("keys.json?v=" + v, { cache: "no-cache" })).json();
  if (preview){
    try {
      const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(preview), "PBKDF2", false, ["deriveKey"]);
      previewKey = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: fromB64(keys.salt), iterations: keys.iter },
        base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      await key(1);
    } catch (e) { previewKey = null; }
  }
  return !!previewKey;
}

/* how many days have reached their midnight, by this phone's clock (drand has the final word) */
function due(now = Date.now()){
  let n = 0;
  while (n < 31 && now >= unlockAt(n + 1)) n++;
  return n;
}

const pending = {};
/* resolves to the raw key, or rejects: { early: true } before that midnight, or a network error */
function key(n){
  if (raw[n]) return Promise.resolve(raw[n]);
  if (pending[n]) return pending[n];
  const c = cache();
  if (c[n]){ raw[n] = fromB64(c[n]); return Promise.resolve(raw[n]); }
  const p = (async () => {
    const rec = keys.days[n];
    let k;
    if (previewKey){
      const b = fromB64(rec.p);
      k = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12) }, previewKey, b.slice(12)));
    } else {
      k = await window.TL.open(rec.t);
      const cc = cache(); cc[n] = toB64(k);
      try { localStorage.setItem(KC, JSON.stringify(cc)); } catch (e) {}
    }
    raw[n] = k;
    return k;
  })();
  pending[n] = p;
  p.catch(() => {}).then(() => { delete pending[n]; });
  return p;
}

/* bundle part "a" (meta + piece) or "b" (the moment). Resolves to { files: { name: { type, bytes } } },
   or rejects with { missing: true } when that day isn't on the site yet. */
async function open(n, part){
  const k = await key(n);
  const NN = String(n).padStart(2, "0");
  const r = await fetch(`d/${NN}.${part}?v=${ver}`);
  if (r.status === 404) throw Object.assign(new Error("missing"), { missing: true });
  if (!r.ok) throw new Error("fetch " + r.status);
  const buf = new Uint8Array(await r.arrayBuffer());
  const ck = await crypto.subtle.importKey("raw", k, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, ck, buf.slice(12)));
  const dv = new DataView(plain.buffer);
  const hl = dv.getUint32(4);
  const head = JSON.parse(new TextDecoder().decode(plain.slice(8, 8 + hl)));
  const files = {};
  let o = 8 + hl;
  for (const f of head.files){ files[f.name] = { type: f.type, bytes: plain.slice(o, o + f.size) }; o += f.size; }
  return { files };
}

return { init, due, key, open, unlockAt, get preview(){ return !!previewKey; } };
})();
