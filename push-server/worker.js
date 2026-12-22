/* =====================================================================
   Mogup — serveur de notifications push (Cloudflare Worker)
   ---------------------------------------------------------------------
   À coller dans un Worker Cloudflare (gratuit).
   Bindings nécessaires :
     • KV namespace lié sous le nom  SUBS
     • Variables / Secrets :
         VAPID_PUBLIC   (clé publique, base64url)
         VAPID_PRIVATE  (clé privée,  base64url)  <-- SECRET
         VAPID_SUBJECT  (ex : mailto:ton-email@exemple.com)
     • Cron Trigger :  *\/5 * * * *   (toutes les 5 minutes)
   Aucune donnée perso stockée : juste l'abonnement push + les horaires.
   ===================================================================== */

const FENETRE_MIN = 10; // on envoie si l'heure du rappel est passée depuis < 10 min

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
      const id = await sha256hex(b.subscription.endpoint);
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
      if (b && b.endpoint) await env.SUBS.delete(await sha256hex(b.endpoint));
      return json({ ok: true });
    }

    if (url.pathname === "/test" && req.method === "POST") {
      const b = await req.json().catch(() => null);
      if (!b || !b.endpoint) return json({ error: "bad request" }, 400);
      const r = await sendPush(b.endpoint, env);
      if (r.status === 404 || r.status === 410) await env.SUBS.delete(await sha256hex(b.endpoint));
      return json({ ok: r.ok, status: r.status });
    }

    return new Response("Mogup push server ✅", { headers: cors(origin) });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCron(env));
  },
};

async function runCron(env) {
  let cursor;
  do {
    const page = await env.SUBS.list({ cursor, limit: 1000 });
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

export { vapidJWT, importVapidKey, sendPush, runCron, b64url, b64urlDecode, sha256hex };
