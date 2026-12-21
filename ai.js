/* ============================================================
   Mogup — Coach IA (Google Gemini)
   Analyse de la peau (photo) + bilan de progression (texte).
   La clé API de l'utilisateur reste en localStorage (appareil).
   Dépend des globaux définis dans app.js : $, toast, state,
   skinPhotos, sumCoach, dayScore, computeStreak, lastNDates, MOODS.
   ============================================================ */

const AI_KEY_STORE = "glowup.geminikey";
const AI_MODEL_STORE = "glowup.geminimodel";
// Modèles essayés par défaut (du plus récent au plus compatible) si on ne peut pas lister.
const AI_MODEL_FALLBACKS = ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-flash-latest", "gemini-1.5-flash", "gemini-2.0-flash-001"];
// Ordre de préférence quand on connaît la liste réelle des modèles de la clé.
const AI_MODEL_PREFER = ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-flash-latest", "gemini-2.5-flash-lite", "gemini-1.5-flash"];
let aiModel = null;
try { aiModel = localStorage.getItem(AI_MODEL_STORE) || null; } catch {}
function aiSetModel(m) { aiModel = m || null; try { m ? localStorage.setItem(AI_MODEL_STORE, m) : localStorage.removeItem(AI_MODEL_STORE); } catch {} }

function aiGetKey() { try { return localStorage.getItem(AI_KEY_STORE) || ""; } catch { return ""; } }
function aiSetKey(k) { try { k ? localStorage.setItem(AI_KEY_STORE, k) : localStorage.removeItem(AI_KEY_STORE); } catch {} }

/* Liste les modèles de la clé qui supportent generateContent (vision incluse). */
async function aiListModels() {
  const key = aiGetKey();
  if (!key) return [];
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=200`);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => (m.name || "").replace(/^models\//, ""));
  } catch { return []; }
}

/* Choisit (et mémorise) un modèle compatible avec la clé. */
async function aiPickModel() {
  const avail = await aiListModels();
  if (!avail.length) return null;
  const notLegacy = n => !/vision|exp|thinking|image|tts|embedding/i.test(n);
  const chosen =
    AI_MODEL_PREFER.find(p => avail.includes(p)) ||
    avail.filter(n => /flash/.test(n) && notLegacy(n)).sort().reverse()[0] ||
    avail.find(n => /flash/.test(n)) ||
    avail.find(notLegacy) ||
    avail[0];
  if (chosen) aiSetModel(chosen);
  return chosen || null;
}

function aiRenderKeyState() {
  const has = !!aiGetKey();
  const block = $("#aiKeyBlock"), ready = $("#aiKeyReady"), noKey = $("#aiProgressNoKey");
  if (block) block.hidden = has;
  if (ready) ready.hidden = !has;
  if (noKey) noKey.style.display = has ? "none" : "inline";
}

/* Échappe le HTML puis applique un formatage léger (gras, titres, puces) */
function aiFormat(text) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return text.split("\n").map(line => {
    let l = esc(line.trimEnd());
    const head = l.match(/^#{1,3}\s+(.*)$/);
    if (head) return `<h5>${head[1].replace(/\*\*(.+?)\*\*/g, "$1")}</h5>`;
    l = l.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    l = l.replace(/^\s*[\*\-]\s+/, "• ");
    return l;
  }).join("\n");
}

/* Un appel generateContent sur un modèle donné. Retourne {ok, status, detail, txt}. */
async function geminiCall(model, key, body) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
  let res;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
  } catch (e) { throw new Error("NETWORK"); }
  let detail = "", data = null;
  if (res.ok) { try { data = await res.json(); } catch {} }
  else { try { const j = await res.json(); detail = (j.error && j.error.message) || ""; } catch {} }
  let txt = "";
  if (data) {
    const cand = data.candidates && data.candidates[0];
    txt = cand && cand.content && cand.content.parts ? cand.content.parts.map(p => p.text || "").join("").trim() : "";
  }
  return { ok: res.ok, status: res.status, detail, txt };
}

async function geminiGenerate(parts, genConfig) {
  const key = aiGetKey();
  if (!key) throw new Error("NO_KEY");
  const body = JSON.stringify({ contents: [{ parts }], generationConfig: Object.assign({ temperature: 0.7, maxOutputTokens: 600 }, genConfig || {}) });

  // 1) modèle mémorisé, sinon 1er repli
  let model = aiModel || AI_MODEL_FALLBACKS[0];
  let r = await geminiCall(model, key, body);

  // 2) 404 = modèle introuvable pour cette clé -> on cherche un modèle valide et on réessaie
  if (r.status === 404) {
    let picked = await aiPickModel();                 // liste réelle des modèles de la clé
    if (!picked) {                                     // sinon on teste les replis un par un
      for (const m of AI_MODEL_FALLBACKS) {
        if (m === model) continue;
        const t = await geminiCall(m, key, body);
        if (t.ok) { aiSetModel(m); return t.txt || "(Réponse vide — réessaie.)"; }
        if (t.status !== 404) { r = t; break; }
      }
    } else if (picked !== model) {
      r = await geminiCall(picked, key, body);
    }
  }

  if (!r.ok) {
    if (r.status === 400 && /api key/i.test(r.detail)) throw new Error("BAD_KEY");
    if (r.status === 403) throw new Error("BAD_KEY");
    if (r.status === 429) throw new Error("QUOTA");
    if (r.status === 404) throw new Error("NO_MODEL");
    throw new Error("HTTP " + r.status + (r.detail ? " — " + r.detail : ""));
  }
  return r.txt || "(Réponse vide — réessaie.)";
}

function aiShowLoading(el) { el.className = "ai-result filled"; el.innerHTML = `<div class="ai-loading"><span class="ai-spinner"></span>L'IA réfléchit…</div>`; }
function aiShowResult(el, text) { el.className = "ai-result filled"; el.innerHTML = aiFormat(text); }
function aiShowError(el, err) {
  el.className = "ai-result filled";
  let msg;
  if (err.message === "NO_KEY") msg = "⚠️ Ajoute d'abord ta clé Gemini dans Paramètres ⚙️.";
  else if (err.message === "BAD_KEY") { msg = "❌ Clé invalide ou non activée. Vérifie-la dans Paramètres ⚙️."; aiSetKey(""); aiRenderKeyState(); }
  else if (err.message === "NO_MODEL") msg = "❌ Aucun modèle IA compatible avec ta clé. Vérifie que l'API « Generative Language » est activée, puis réessaie.";
  else if (err.message === "QUOTA") msg = "⏳ Quota gratuit atteint pour l'instant. Réessaie un peu plus tard.";
  else if (err.message === "NETWORK") msg = "📡 Pas de connexion ou requête bloquée. Vérifie ton réseau.";
  else msg = "❌ Erreur : " + err.message;
  el.textContent = msg;
}

/* ---------- Analyse glow-up (photo visage → score /10 + carte image) ---------- */
const GLOW_PROMPT =
`Tu es un coach glow-up chaleureux et bienveillant, en français. On te montre une ou plusieurs photos du visage de la même personne (différents angles : face, profil, 3/4) — c'est elle-même qui se note pour progresser. Tiens compte de TOUTES les photos pour une évaluation d'ensemble.
Donne une évaluation ENCOURAGEANTE orientée SOIN et POTENTIEL d'amélioration (jamais un jugement de beauté).
Réponds UNIQUEMENT en JSON valide, sans texte autour, avec exactement ce schéma :
{
 "global": number,
 "criteres": [
   {"nom":"Peau","note":number},
   {"nom":"Soin & grooming","note":number},
   {"nom":"Fraîcheur & vitalité","note":number},
   {"nom":"Allure & style","note":number}
 ],
 "points_forts": [string, string],
 "conseils": [string, string, string],
 "resume": string
}
Règles : toutes les notes sont sur 10 (une décimale possible), bienveillantes et plutôt généreuses ; note le soin et le potentiel, pas la beauté ; reste positif et non-jugeant ; aucun diagnostic médical ; pas d'émojis dans le JSON ; "resume" = une phrase motivante de 15 mots maximum ; français.`;

let glowPhotos = [];         // [{ mime, b64, dataUrl }] (jusqu'à 4)
let glowLastAnalysis = null; // dernier objet d'analyse (pour la carte image)
const GLOW_MAX = 4;

function glowEsc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function glowClamp(n) { n = parseFloat(n); if (isNaN(n)) n = 0; return Math.max(0, Math.min(10, n)); }
function glowFmt(n) { const v = glowClamp(n); return (Math.round(v * 10) / 10).toString().replace(".", ","); }

/* Charge un fichier image en dataURL JPEG redimensionné (max 1024px) */
function glowLoadFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error("READ"));
    r.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("IMG"));
      img.onload = () => {
        const max = 1024;
        let w = img.naturalWidth, h = img.naturalHeight;
        const scale = Math.min(1, max / Math.max(w, h));
        w = Math.round(w * scale); h = Math.round(h * scale);
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        c.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL("image/jpeg", 0.85));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

function glowResetResult() {
  $("#glowResult").className = "ai-result"; $("#glowResult").innerHTML = "";
  $("#glowSaveBtn").hidden = true; glowLastAnalysis = null;
}

function glowRenderThumbs() {
  const box = $("#glowThumbs");
  if (box) box.innerHTML = glowPhotos.map((p, i) =>
    `<div class="glow-thumb"><img src="${p.dataUrl}" alt="Photo ${i + 1}"><button class="glow-thumb-rm" data-glow-rm="${i}" aria-label="Retirer la photo ${i + 1}">✕</button></div>`
  ).join("");
  const ana = $("#glowAnalyzeBtn"); if (ana) ana.disabled = glowPhotos.length === 0;
  const pick = $("#glowPickBtn");
  if (pick) {
    pick.textContent = glowPhotos.length ? `📷 Ajouter (${glowPhotos.length}/${GLOW_MAX})` : "📷 Ajouter des photos";
    pick.disabled = glowPhotos.length >= GLOW_MAX;
  }
}

async function glowAddFiles(files) {
  const list = Array.from(files || []);
  if (!list.length) return;
  let added = 0, failed = 0, full = false;
  for (const file of list) {
    if (glowPhotos.length >= GLOW_MAX) { full = true; break; }
    try {
      const dataUrl = await glowLoadFile(file);
      const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(dataUrl);
      if (!m) throw new Error("IMG");
      glowPhotos.push({ mime: m[1], b64: m[2], dataUrl });
      added++;
    } catch { failed++; }
  }
  if (failed) toast(added ? "Certaines images ont été ignorées" : "Image illisible, essaie-en une autre");
  else if (full) toast("Maximum " + GLOW_MAX + " photos");
  glowResetResult();
  glowRenderThumbs();
}

function glowRemove(i) {
  glowPhotos.splice(i, 1);
  glowResetResult();
  glowRenderThumbs();
}

function glowParse(txt) {
  let t = (txt || "").trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const s = t.indexOf("{"), e = t.lastIndexOf("}");
  if (s >= 0 && e > s) t = t.slice(s, e + 1);
  return JSON.parse(t);
}

function glowRenderResult(data) {
  const el = $("#glowResult");
  const crit = Array.isArray(data.criteres) ? data.criteres : [];
  const pf = Array.isArray(data.points_forts) ? data.points_forts : [];
  const cs = Array.isArray(data.conseils) ? data.conseils : [];
  let html = `<div class="glow-score"><div class="glow-score-num">${glowFmt(data.global)}<span>/10</span></div><div class="glow-score-lbl">Score glow-up</div></div>`;
  if (crit.length) {
    html += `<div class="glow-crit">` + crit.map(c =>
      `<div class="gc"><span class="gc-n">${glowEsc(c.nom)}</span><span class="gc-bar"><i style="width:${glowClamp(c.note) * 10}%"></i></span><span class="gc-v">${glowFmt(c.note)}</span></div>`
    ).join("") + `</div>`;
  }
  if (pf.length) html += `<h5>✅ Points forts</h5><ul>` + pf.map(p => `<li>${glowEsc(p)}</li>`).join("") + `</ul>`;
  if (cs.length) html += `<h5>💡 Conseils</h5><ul>` + cs.map(p => `<li>${glowEsc(p)}</li>`).join("") + `</ul>`;
  if (data.resume) html += `<p class="glow-resume">« ${glowEsc(data.resume)} »</p>`;
  el.className = "ai-result filled glow-rich";
  el.innerHTML = html;
}

async function glowAnalyze() {
  const el = $("#glowResult");
  if (!aiGetKey()) { aiShowError(el, new Error("NO_KEY")); return; }
  if (!glowPhotos.length) { el.className = "ai-result filled"; el.textContent = "📷 Ajoute d'abord au moins une photo."; return; }
  const btn = $("#glowAnalyzeBtn"); btn.disabled = true;
  $("#glowSaveBtn").hidden = true;
  aiShowLoading(el);
  try {
    const parts = [{ text: GLOW_PROMPT }].concat(
      glowPhotos.map(p => ({ inline_data: { mime_type: p.mime, data: p.b64 } }))
    );
    const txt = await geminiGenerate(parts, { temperature: 0.4, maxOutputTokens: 700, response_mime_type: "application/json" });
    let data; try { data = glowParse(txt); } catch { data = null; }
    if (!data || typeof data.global === "undefined") { aiShowResult(el, txt); }
    else { glowLastAnalysis = data; glowRenderResult(data); $("#glowSaveBtn").hidden = false; }
  } catch (e) { aiShowError(el, e); }
  finally { btn.disabled = false; }
}

/* Carte image : photo du visage + score + critères + résumé */
function glowLoadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
function glowRoundRect(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }

async function glowSaveCard() {
  if (!glowLastAnalysis || !glowPhotos.length) { toast("Analyse d'abord une photo"); return; }
  const data = glowLastAnalysis;
  const W = 1080, H = 1500;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  // Fond dégradé aurora
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#2fe0c8"); g.addColorStop(0.5, "#7c5cff"); g.addColorStop(1, "#ff5ca8");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const pad = 56;
  x.fillStyle = "rgba(10,11,17,0.93)";
  glowRoundRect(x, pad, pad, W - 2 * pad, H - 2 * pad, 46); x.fill();

  x.textAlign = "center";
  const tg = x.createLinearGradient(W / 2 - 230, 0, W / 2 + 230, 0);
  tg.addColorStop(0, "#2fe0c8"); tg.addColorStop(0.5, "#b9a5ff"); tg.addColorStop(1, "#ff5ca8");
  x.fillStyle = tg; x.font = "900 60px -apple-system, Segoe UI, Roboto, sans-serif";
  x.fillText("Mogup ✦", W / 2, 150);
  x.fillStyle = "#a0a0b2"; x.font = "500 30px -apple-system, Segoe UI, Roboto, sans-serif";
  x.fillText("Analyse glow-up", W / 2, 198);

  // Photo (carré arrondi, cover)
  const ps = 520, px = (W - ps) / 2, py = 236;
  try {
    const img = await glowLoadImg(glowPhotos[0].dataUrl);
    const iw = img.naturalWidth, ih = img.naturalHeight, s = Math.max(ps / iw, ps / ih);
    const dw = iw * s, dh = ih * s, dx = px + (ps - dw) / 2, dy = py + (ps - dh) / 2;
    x.save(); glowRoundRect(x, px, py, ps, ps, 36); x.clip();
    x.drawImage(img, dx, dy, dw, dh);
    x.restore();
    x.lineWidth = 3; x.strokeStyle = "rgba(255,255,255,0.14)"; glowRoundRect(x, px, py, ps, ps, 36); x.stroke();
  } catch {}

  // Score
  let y = py + ps + 96;
  x.textAlign = "center";
  x.fillStyle = tg; x.font = "900 110px -apple-system, Segoe UI, Roboto, sans-serif";
  x.fillText(glowFmt(data.global) + "/10", W / 2, y);
  x.fillStyle = "#8a8a9e"; x.font = "600 26px -apple-system, Segoe UI, Roboto, sans-serif";
  x.fillText("SCORE GLOW-UP", W / 2, y + 42);

  // Critères (barres)
  const crit = Array.isArray(data.criteres) ? data.criteres.slice(0, 4) : [];
  let cy = y + 96;
  const bx = 150, bw = W - 2 * bx;
  x.textAlign = "left";
  crit.forEach(cr => {
    x.fillStyle = "#cfcfe0"; x.font = "600 27px -apple-system, Segoe UI, Roboto, sans-serif";
    x.fillText(String(cr.nom == null ? "" : cr.nom), bx, cy);
    x.textAlign = "right"; x.fillStyle = "#fff"; x.font = "700 27px -apple-system, Segoe UI, Roboto, sans-serif";
    x.fillText(glowFmt(cr.note), bx + bw, cy); x.textAlign = "left";
    const by = cy + 16;
    x.fillStyle = "rgba(255,255,255,0.08)"; glowRoundRect(x, bx, by, bw, 14, 7); x.fill();
    const bg = x.createLinearGradient(bx, 0, bx + bw, 0);
    bg.addColorStop(0, "#5ad9c8"); bg.addColorStop(0.5, "#9b86ff"); bg.addColorStop(1, "#ff7ab8");
    x.fillStyle = bg; glowRoundRect(x, bx, by, Math.max(14, bw * glowClamp(cr.note) / 10), 14, 7); x.fill();
    cy += 74;
  });

  // Résumé
  if (data.resume) {
    x.textAlign = "center"; x.fillStyle = "#c9c9d8"; x.font = "italic 500 28px -apple-system, Segoe UI, Roboto, sans-serif";
    const words = ("« " + data.resume + " »").split(" "); let line = "", ly = cy + 26;
    words.forEach(wd => { if ((line + wd).length > 42) { x.fillText(line.trim(), W / 2, ly); line = ""; ly += 40; } line += wd + " "; });
    x.fillText(line.trim(), W / 2, ly);
  }

  x.textAlign = "center"; x.fillStyle = "#6b6b80"; x.font = "500 26px -apple-system, Segoe UI, Roboto, sans-serif";
  x.fillText("nono-rsb.github.io/appli-glowup", W / 2, H - pad - 34);

  c.toBlob(async (blob) => {
    if (!blob) { toast("Génération impossible"); return; }
    const file = new File([blob], "mogup-glowup.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "Mon analyse glow-up ✨" }); return; } catch {}
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "mogup-glowup-" + (typeof todayKey === "function" ? todayKey() : "") + ".png";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast("Image enregistrée 📸");
  }, "image/png");
}

/* ---------- Bilan de progression ---------- */
const PROGRESS_PROMPT =
`Tu es un coach glow-up motivant et bienveillant, en français.
Voici les données de progression de la personne. Fais un bilan COURT et encourageant avec exactement ce format :
## Bravo pour 🎉
(ce qui va bien)
## À améliorer en douceur
(1-2 axes)
## Ton focus pour la semaine
(1-2 actions concrètes)
Règles : positif, concret, émojis, maximum 150 mots, aucun diagnostic médical.`;

function aiBuildSummary() {
  const days = state.days || {};
  const lines = [];
  try {
    lines.push(`Série en cours : ${computeStreak()} jours (record : ${state.bestStreak || 0}).`);
    lines.push(`Jours actifs enregistrés : ${Object.keys(days).filter(k => dayScore(k) >= 40).length}.`);
    lines.push(`Séances de sport au total : ${Object.values(days).filter(d => d.workout).length}.`);
    lines.push(`Coach : ${sumCoach("pushup")} pompes et ${sumCoach("squat")} squats cumulés (records ${(state.records && state.records.pushup) || 0} / ${(state.records && state.records.squat) || 0}).`);
    const ms = (state.measures || []).slice().sort((a, b) => a.date < b.date ? -1 : 1).filter(x => x.poids != null);
    if (ms.length) {
      const f = ms[0], l = ms[ms.length - 1];
      lines.push(`Poids : ${l.poids} kg${ms.length > 1 ? ` (départ ${f.poids} kg, variation ${(l.poids - f.poids).toFixed(1)} kg)` : ""}.`);
      if (state.profile && state.profile.height) lines.push(`IMC : ${(l.poids / Math.pow(state.profile.height / 100, 2)).toFixed(1)}.`);
      if (l.waist != null) lines.push(`Tour de taille : ${l.waist} cm.`);
    }
    const moods = lastNDates(14).map(k => days[k] && days[k].mood).filter(Boolean);
    if (moods.length) lines.push(`Humeur moyenne (14 j) : ${(moods.reduce((a, b) => a + b, 0) / moods.length).toFixed(1)}/5.`);
    const skins = lastNDates(14).map(k => days[k] && days[k].skin && days[k].skin.rating).filter(Boolean);
    if (skins.length) lines.push(`État de peau moyen (14 j) : ${(skins.reduce((a, b) => a + b, 0) / skins.length).toFixed(1)}/5.`);
    const todaySkin = (days[todayKey()] && days[todayKey()].skin && days[todayKey()].skin.note) || "";
    if (todaySkin) lines.push(`Note peau du jour : "${todaySkin}".`);
    if (state.habitDefs && state.habitDefs.length) {
      const hs = state.habitDefs.map(h => {
        const done = lastNDates(7).filter(k => days[k] && days[k].habits && days[k].habits[h.id]).length;
        return `${h.name} (${done}/7)`;
      });
      lines.push(`Habitudes cette semaine : ${hs.join(", ")}.`);
    }
    const journal = Object.values(days).filter(d => (d.gratitude && d.gratitude.trim()) || (d.win && d.win.trim())).length;
    lines.push(`Entrées de journal : ${journal}.`);
  } catch (e) { lines.push("(données partielles)"); }
  return lines.join("\n");
}

async function aiAnalyzeProgress() {
  const el = $("#aiProgressResult");
  if (!aiGetKey()) { aiShowError(el, new Error("NO_KEY")); return; }
  const btn = $("#aiAnalyzeProgress"); btn.disabled = true;
  aiShowLoading(el);
  try {
    const txt = await geminiGenerate([{ text: PROGRESS_PROMPT + "\n\nDonnées :\n" + aiBuildSummary() }]);
    aiShowResult(el, txt);
  } catch (e) { aiShowError(el, e); }
  finally { btn.disabled = false; }
}

/* ---------- Init / listeners ---------- */
(function aiInit() {
  const save = $("#aiKeySave"), input = $("#aiKeyInput");
  if (save) save.addEventListener("click", () => {
    const k = (input.value || "").trim();
    if (!k) { toast("Colle ta clé Gemini"); return; }
    aiSetKey(k); input.value = ""; aiRenderKeyState(); toast("Clé enregistrée 🔑");
  });
  if (input) input.addEventListener("keydown", e => { if (e.key === "Enter") save.click(); });
  const change = $("#aiKeyChange");
  if (change) change.addEventListener("click", () => { aiSetKey(""); aiRenderKeyState(); });
  const pr = $("#aiAnalyzeProgress"); if (pr) pr.addEventListener("click", aiAnalyzeProgress);
  // Analyse glow-up (import photo + score + carte image)
  const gPick = $("#glowPickBtn"), gInput = $("#glowPhotoInput");
  if (gPick && gInput) gPick.addEventListener("click", () => gInput.click());
  if (gInput) gInput.addEventListener("change", e => { glowAddFiles(e.target.files); e.target.value = ""; });
  const gThumbs = $("#glowThumbs");
  if (gThumbs) gThumbs.addEventListener("click", e => {
    const b = e.target.closest("[data-glow-rm]");
    if (b) glowRemove(parseInt(b.getAttribute("data-glow-rm"), 10));
  });
  const gAna = $("#glowAnalyzeBtn"); if (gAna) gAna.addEventListener("click", glowAnalyze);
  const gSave = $("#glowSaveBtn"); if (gSave) gSave.addEventListener("click", glowSaveCard);
  aiRenderKeyState();
})();

/* ============================================================
   CHAT IA — Coach organisation & glow-up
   ============================================================ */

const CHAT_STORE = "glowup.chat";
let chatHistory = [];
try { chatHistory = JSON.parse(localStorage.getItem(CHAT_STORE)) || []; } catch { chatHistory = []; }
function chatSave() { try { localStorage.setItem(CHAT_STORE, JSON.stringify(chatHistory.slice(-30))); } catch {} }

const CHAT_SUGGESTS = [
  "Fais-moi un planning glow-up pour la semaine",
  "Une routine matinale efficace en 20 min",
  "Comment organiser mes séances de sport ?",
  "Aide-moi à rester motivé·e",
  "Par quoi commencer mon lookmaxing ?",
];

function chatSystemText() {
  let summary = "";
  try { summary = aiBuildSummary(); } catch {}
  return `Tu es le Coach Mogup, un assistant IA chaleureux, motivant et bienveillant, expert en glow-up (physique, mental, lookmaxing) et surtout en ORGANISATION : routines, plannings, objectifs, gestion du temps et des priorités.
Réponds en français, de façon concrète, structurée et concise (listes, étapes, plannings clairs), avec quelques émojis. Propose des actions réalistes et personnalisées.
Reste encourageant et non-jugeant. Aucun diagnostic médical ; pour un souci de santé, oriente vers un·e professionnel·le.
Voici les données actuelles de la personne pour personnaliser tes réponses :
${summary || "(pas encore de données)"}`;
}

async function geminiChatReply() {
  const key = aiGetKey();
  if (!key) throw new Error("NO_KEY");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${AI_MODEL}:generateContent?key=${encodeURIComponent(key)}`;
  const contents = chatHistory.slice(-16).map(m => ({ role: m.role, parts: [{ text: m.text }] }));
  let res;
  try {
    res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents, systemInstruction: { parts: [{ text: chatSystemText() }] }, generationConfig: { temperature: 0.85, maxOutputTokens: 800 } }),
    });
  } catch { throw new Error("NETWORK"); }
  if (!res.ok) {
    let detail = ""; try { const j = await res.json(); detail = (j.error && j.error.message) || ""; } catch {}
    if (res.status === 400 && /api key/i.test(detail)) throw new Error("BAD_KEY");
    if (res.status === 429) throw new Error("QUOTA");
    throw new Error("HTTP " + res.status);
  }
  const data = await res.json();
  const cand = data.candidates && data.candidates[0];
  return (cand && cand.content && cand.content.parts ? cand.content.parts.map(p => p.text || "").join("").trim() : "") || "(Réponse vide — réessaie.)";
}

function chatRender(typing) {
  const box = $("#chatMessages");
  if (!box) return;
  box.innerHTML = "";
  if (!chatHistory.length && !typing) {
    box.innerHTML = `<div class="chat-empty">👋 Je suis ton Coach Mogup.<br>Demande-moi un planning, une routine, de l'organisation ou un conseil glow-up — je m'adapte à tes données !</div>`;
  } else {
    chatHistory.forEach(m => {
      const d = document.createElement("div");
      d.className = "chat-msg " + (m.role === "user" ? "user" : "bot");
      d.innerHTML = m.role === "user" ? m.text.replace(/</g, "&lt;") : aiFormat(m.text);
      box.appendChild(d);
    });
    if (typing) {
      const d = document.createElement("div");
      d.className = "chat-msg bot";
      d.innerHTML = `<span class="ai-loading"><span class="ai-spinner"></span>…</span>`;
      box.appendChild(d);
    }
  }
  box.scrollTop = box.scrollHeight;
}

function chatRenderSuggests() {
  const box = $("#chatSuggests");
  if (!box) return;
  box.innerHTML = "";
  CHAT_SUGGESTS.forEach(s => {
    const b = document.createElement("button");
    b.textContent = s;
    b.addEventListener("click", () => chatSend(s));
    box.appendChild(b);
  });
}

let chatBusy = false;
async function chatSend(text) {
  text = (text || "").trim();
  if (!text || chatBusy) return;
  if (!aiGetKey()) {
    chatHistory.push({ role: "user", text });
    chatHistory.push({ role: "model", text: "⚠️ Ajoute d'abord ta clé Gemini (gratuite) dans l'onglet Look ✨ pour que je puisse te répondre." });
    chatSave(); chatRender(false); return;
  }
  chatBusy = true;
  $("#chatSend").disabled = true;
  chatHistory.push({ role: "user", text });
  chatSave(); chatRender(true);
  try {
    const reply = await geminiChatReply();
    chatHistory.push({ role: "model", text: reply });
  } catch (e) {
    let msg = "❌ Erreur : " + e.message;
    if (e.message === "BAD_KEY") { msg = "❌ Clé invalide. Reconfigure-la dans Paramètres ⚙️."; aiSetKey(""); aiRenderKeyState(); }
    else if (e.message === "QUOTA") msg = "⏳ Quota gratuit atteint. Réessaie un peu plus tard.";
    else if (e.message === "NETWORK") msg = "📡 Pas de connexion ou requête bloquée.";
    else if (e.message === "NO_MODEL") msg = "❌ Aucun modèle IA compatible avec ta clé. Active l'API « Generative Language », puis réessaie.";
    else if (e.message === "NO_KEY") msg = "⚠️ Ajoute ta clé Gemini dans Paramètres ⚙️.";
    chatHistory.push({ role: "model", text: msg });
  }
  chatSave(); chatRender(false);
  chatBusy = false; $("#chatSend").disabled = false;
}

(function chatInit() {
  const openBtn = $("#chatBtn"), overlay = $("#chatOverlay"), closeBtn = $("#chatClose"),
    form = $("#chatForm"), textEl = $("#chatText"), clearBtn = $("#chatClear");
  if (openBtn) openBtn.addEventListener("click", () => { overlay.classList.add("open"); chatRender(false); chatRenderSuggests(); setTimeout(() => textEl && textEl.focus(), 100); });
  if (closeBtn) closeBtn.addEventListener("click", () => overlay.classList.remove("open"));
  if (clearBtn) clearBtn.addEventListener("click", () => { if (confirm("Effacer la conversation ?")) { chatHistory = []; chatSave(); chatRender(false); } });
  if (form) form.addEventListener("submit", (e) => { e.preventDefault(); const t = textEl.value; textEl.value = ""; chatSend(t); });
})();

