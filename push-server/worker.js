/* =====================================================================
   Mogup — serveur Cloudflare Worker
   Notifications push  +  comptes (email/mot de passe) + sauvegarde cloud
   ---------------------------------------------------------------------
   À coller dans un Worker Cloudflare (gratuit).
   Bindings nécessaires :
     • KV namespace lié sous le nom  SUBS   (sert pour push, comptes et data)
     • Variables / Secrets :
         VAPID_PUBLIC   (clé publique, base64url)
         VAPID_PRIVATE  (clé privée,  base64url)  <-- SECRET
         VAPID_SUBJECT  (ex : mailto:ton-email@exemple.com)
     • Cron Trigger :  *\/5 * * * *   (toutes les 5 minutes)
   Les mots de passe ne sont JAMAIS stockés en clair (PBKDF2 + sel).
   Clés KV : sub:<hash> (push) · user:<hash> (compte) · data:<hash> (sauvegarde) · sess:<token>
   ===================================================================== */

const FENETRE_MIN = 10; // on envoie si l'heure du rappel est passée depuis < 10 min
const PBKDF2_ITERS = 150000;
const SESSION_DAYS = 400;

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get("Origin") || "*";
    const json = (o, s = 200) =>
      new Response(JSON.stringify(o), {
        status: s,
        headers: { "Content-Type": "application/json", ...cors(origin) },
      });

    if (req.method === "OPTIONS") return new Response(null, { headers: cors(origin) });

    if (url.pathname === "/subscribe" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      if (!b || !b.subscription || !b.subscription.endpoint) return json({ error: "bad request" }, 400);
      const id = "sub:" + (await sha256hex(b.subscription.endpoint));
      const prev = await env.SUBS.get(id);
      const sent = prev ? (JSON.parse(prev).sent || {}) : {};
      const rec = {
        endpoint: b.subscription.endpoint,
        reminders: Array.isArray(b.reminders) ? b.reminders.slice(0, 12).map(r => ({ h: r.h | 0, m: r.m | 0 })) : [],
        offset: typeof b.offset === "number" ? b.offset : 0,
        sent: sent,
        ts: Date.now(),
      };
      await env.SUBS.put(id, JSON.stringify(rec));
      return json({ ok: true });
    }

    if (url.pathname === "/unsubscribe" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      if (b && b.endpoint) await env.SUBS.delete("sub:" + (await sha256hex(b.endpoint)));
      return json({ ok: true });
    }

    if (url.pathname === "/test" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      if (!b || !b.endpoint) return json({ error: "bad request" }, 400);
      const r = await sendPush(b.endpoint, env);
      if (r.status === 404 || r.status === 410) await env.SUBS.delete("sub:" + (await sha256hex(b.endpoint)));
      return json({ ok: r.ok, status: r.status });
    }

    /* ---------------- COMPTES ---------------- */
    if (url.pathname === "/auth/signup" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      const email = normEmail(b && b.email);
      const pass = b && b.password;
      if (!email) return json({ error: "email_invalide" }, 400);
      if (!pass || String(pass).length < 6) return json({ error: "mdp_court" }, 400);
      const uk = "user:" + (await sha256hex(email));
      if (await env.SUBS.get(uk)) return json({ error: "email_existe" }, 409);
      const hash = await hashPassword(String(pass));
      await env.SUBS.put(uk, JSON.stringify({ email, pass: hash, createdAt: Date.now() }));
      const token = await newSession(env, email);
      return json({ ok: true, token, email });
    }

    if (url.pathname === "/auth/login" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      const email = normEmail(b && b.email);
      const pass = b && b.password;
      if (!email || !pass) return json({ error: "champs_manquants" }, 400);
      const uk = "user:" + (await sha256hex(email));
      const raw = await env.SUBS.get(uk);
      if (!raw) return json({ error: "identifiants" }, 401);
      const user = JSON.parse(raw);
      const ok = await verifyPassword(String(pass), user.pass);
      if (!ok) return json({ error: "identifiants" }, 401);
      const token = await newSession(env, email);
      return json({ ok: true, token, email });
    }

    if (url.pathname === "/auth/me" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      const email = await sessionEmail(env, b && b.token);
      if (!email) return json({ error: "session" }, 401);
      return json({ ok: true, email });
    }

    if (url.pathname === "/auth/logout" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      if (b && b.token) await env.SUBS.delete("sess:" + b.token);
      return json({ ok: true });
    }

    /* ---------------- SAUVEGARDE CLOUD ---------------- */
    if (url.pathname === "/data/get" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      const email = await sessionEmail(env, b && b.token);
      if (!email) return json({ error: "session" }, 401);
      const raw = await env.SUBS.get("data:" + (await sha256hex(email)));
      if (!raw) return json({ ok: true, data: null, updatedAt: 0 });
      const rec = JSON.parse(raw);
      return json({ ok: true, data: rec.data, updatedAt: rec.updatedAt || 0 });
    }

    if (url.pathname === "/data/put" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      const email = await sessionEmail(env, b && b.token);
      if (!email) return json({ error: "session" }, 401);
      if (!b || typeof b.data === "undefined") return json({ error: "no_data" }, 400);
      const updatedAt = typeof b.updatedAt === "number" ? b.updatedAt : Date.now();
      await env.SUBS.put("data:" + (await sha256hex(email)), JSON.stringify({ data: b.data, updatedAt }));
      return json({ ok: true, updatedAt });
    }

    return new Response("Mogup server ✅", { headers: cors(origin) });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCron(env));
  },
};

async function runCron(env) {
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "sub:", cursor, limit: 1000 });
    cursor = page.list_complete ? null : page.cursor;
    for (const k of page.keys) {
      const raw = await env.SUBS.get(k.name);
      if (!raw) continue;
      let rec;
      try { rec = JSON.parse(raw); } catch (e) { continue; }
      if (!rec.reminders || !rec.reminders.length) continue;

      const local = new Date(Date.now() + (rec.offset || 0) * 60000);
      const nowMin = local.getUTCHours() * 60 + local.getUTCMinutes();
      const dayKey = local.getUTCFullYear() + "-" + (local.getUTCMonth() + 1) + "-" + local.getUTCDate();

      let due = false, changed = false;
      rec.sent = rec.sent || {};
      for (let i = 0; i < rec.reminders.length; i++) {
        const rem = rec.reminders[i];
        const remMin = (rem.h | 0) * 60 + (rem.m | 0);
        const slot = i + "";
        if (nowMin >= remMin && nowMin < remMin + FENETRE_MIN && rec.sent[slot] !== dayKey) {
          due = true;
          rec.sent[slot] = dayKey;
          changed = true;
        }
      }
      // on ne garde que les envois d'aujourd'hui
      if (changed) {
        const ns = {};
        for (const s in rec.sent) if (rec.sent[s] === dayKey) ns[s] = dayKey;
        rec.sent = ns;
      }
      if (due) {
        const r = await sendPush(rec.endpoint, env);
        if (r.status === 404 || r.status === 410) { await env.SUBS.delete(k.name); continue; }
      }
      if (changed) await env.SUBS.put(k.name, JSON.stringify(rec));
    }
  } while (cursor);
}

async function sendPush(endpoint, env) {
  const aud = new URL(endpoint).origin;
  const jwt = await vapidJWT(aud, env);
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      TTL: "2419200",
      Urgency: "normal",
      Authorization: "vapid t=" + jwt + ", k=" + env.VAPID_PUBLIC,
    },
  });
  return { ok: res.ok, status: res.status };
}

async function vapidJWT(aud, env) {
  const header = { typ: "JWT", alg: "ES256" };
  const payload = {
    aud,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: env.VAPID_SUBJECT || "mailto:admin@example.com",
  };
  const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = enc(header) + "." + enc(payload);
  const key = await importVapidKey(env.VAPID_PUBLIC, env.VAPID_PRIVATE);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  return unsigned + "." + b64url(new Uint8Array(sig));
}

async function importVapidKey(pub, priv) {
  const pb = b64urlDecode(pub); // 65 octets : 0x04 + X(32) + Y(32)
  const d = b64urlDecode(priv); // 32 octets
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: b64url(pb.slice(1, 33)),
    y: b64url(pb.slice(33, 65)),
    d: b64url(d),
    ext: true,
  };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

function b64url(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(str) {
  str = str.replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4) str += "=";
  const bin = atob(str);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
async function sha256hex(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  const u8 = new Uint8Array(d);
  let h = "";
  for (let i = 0; i < u8.length; i++) h += u8[i].toString(16).padStart(2, "0");
  return h;
}

/* ---------------- Comptes : helpers ---------------- */
function normEmail(e) {
  if (!e || typeof e !== "string") return null;
  e = e.trim().toLowerCase();
  // validation simple mais stricte
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) || e.length > 200) return null;
  return e;
}
async function hashPassword(pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await pbkdf2(pass, salt, PBKDF2_ITERS);
  return "pbkdf2$" + PBKDF2_ITERS + "$" + b64url(salt) + "$" + b64url(new Uint8Array(bits));
}
async function verifyPassword(pass, stored) {
  if (!stored || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iters = parseInt(parts[1], 10) || PBKDF2_ITERS;
  const salt = b64urlDecode(parts[2]);
  const expected = b64urlDecode(parts[3]);
  const bits = new Uint8Array(await pbkdf2(pass, salt, iters));
  // comparaison à temps constant
  if (bits.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ expected[i];
  return diff === 0;
}
async function pbkdf2(pass, salt, iters) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), { name: "PBKDF2" }, false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iters, hash: "SHA-256" }, key, 256);
}
async function newSession(env, email) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const exp = Date.now() + SESSION_DAYS * 86400000;
  await env.SUBS.put("sess:" + token, JSON.stringify({ email, exp }), { expirationTtl: SESSION_DAYS * 86400 });
  return token;
}
async function sessionEmail(env, token) {
  if (!token || typeof token !== "string") return null;
  const raw = await env.SUBS.get("sess:" + token);
  if (!raw) return null;
  let s; try { s = JSON.parse(raw); } catch (e) { return null; }
  if (!s.exp || s.exp < Date.now()) { await env.SUBS.delete("sess:" + token); return null; }
  return s.email || null;
}

export { vapidJWT, importVapidKey, sendPush, runCron, b64url, b64urlDecode, sha256hex, hashPassword, verifyPassword, normEmail, newSession, sessionEmail };
