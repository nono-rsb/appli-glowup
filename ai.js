/* ============================================================
   Mogup — Coach IA (Google Gemini)
   Analyse de la peau (photo) + bilan de progression (texte).
   La clé API de l'utilisateur reste en localStorage (appareil).
   Dépend des globaux définis dans app.js : $, toast, state,
   skinPhotos, sumCoach, dayScore, computeStreak, lastNDates, MOODS.
   ============================================================ */

const AI_KEY_STORE = "glowup.geminikey";
const AI_MODEL = "gemini-2.0-flash";

function aiGetKey() { try { return localStorage.getItem(AI_KEY_STORE) || ""; } catch { return ""; } }
function aiSetKey(k) { try { k ? localStorage.setItem(AI_KEY_STORE, k) : localStorage.removeItem(AI_KEY_STORE); } catch {} }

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

async function geminiGenerate(parts) {
  const key = aiGetKey();
  if (!key) throw new Error("NO_KEY");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${AI_MODEL}:generateContent?key=${encodeURIComponent(key)}`;
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0.7, maxOutputTokens: 600 } }),
    });
  } catch (e) { throw new Error("NETWORK"); }
  if (!res.ok) {
    let detail = "";
    try { const j = await res.json(); detail = (j.error && j.error.message) || ""; } catch {}
    if (res.status === 400 && /api key/i.test(detail)) throw new Error("BAD_KEY");
    if (res.status === 429) throw new Error("QUOTA");
    throw new Error("HTTP " + res.status + (detail ? " — " + detail : ""));
  }
  const data = await res.json();
  const cand = data.candidates && data.candidates[0];
  const txt = cand && cand.content && cand.content.parts
    ? cand.content.parts.map(p => p.text || "").join("").trim() : "";
  return txt || "(Réponse vide — réessaie.)";
}

function aiShowLoading(el) { el.className = "ai-result filled"; el.innerHTML = `<div class="ai-loading"><span class="ai-spinner"></span>L'IA réfléchit…</div>`; }
function aiShowResult(el, text) { el.className = "ai-result filled"; el.innerHTML = aiFormat(text); }
function aiShowError(el, err) {
  el.className = "ai-result filled";
  let msg;
  if (err.message === "NO_KEY") msg = "⚠️ Ajoute d'abord ta clé Gemini dans Paramètres ⚙️.";
  else if (err.message === "BAD_KEY") { msg = "❌ Clé invalide. Vérifie-la puis réessaie."; aiSetKey(""); aiRenderKeyState(); }
  else if (err.message === "QUOTA") msg = "⏳ Quota gratuit atteint pour l'instant. Réessaie un peu plus tard.";
  else if (err.message === "NETWORK") msg = "📡 Pas de connexion ou requête bloquée. Vérifie ton réseau.";
  else msg = "❌ Erreur : " + err.message;
  el.textContent = msg;
}

/* ---------- Analyse de la peau ---------- */
const SKIN_PROMPT =
`Tu es un coach beauté et bien-être chaleureux et bienveillant, en français.
On te montre une photo de la peau du visage de la personne.
Donne une analyse COURTE et encourageante avec exactement ce format :
## Points positifs
(2-3 points)
## Conseils skincare
(2-3 conseils concrets et réalistes : nettoyage, hydratation, SPF, etc.)
## Habitude bien-être
(1 conseil lifestyle : sommeil, eau, alimentation ou stress)
Règles : reste positif et non-jugeant, ne note JAMAIS l'apparence, aucun diagnostic médical, utilise des émojis, maximum 150 mots.`;

async function aiAnalyzeSkin() {
  const el = $("#aiSkinResult");
  if (!aiGetKey()) { aiShowError(el, new Error("NO_KEY")); return; }
  if (typeof skinPhotos === "undefined" || !skinPhotos.length) {
    el.className = "ai-result filled";
    el.textContent = "📷 Ajoute d'abord une photo peau (section ci-dessus) pour l'analyser.";
    return;
  }
  const photo = skinPhotos[0];
  const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(photo.data || "");
  if (!m) { el.className = "ai-result filled"; el.textContent = "Photo illisible, réessaie avec une autre."; return; }
  const btn = $("#aiAnalyzeSkin"); btn.disabled = true;
  aiShowLoading(el);
  try {
    const txt = await geminiGenerate([{ text: SKIN_PROMPT }, { inline_data: { mime_type: m[1], data: m[2] } }]);
    aiShowResult(el, txt);
  } catch (e) { aiShowError(el, e); }
  finally { btn.disabled = false; }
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
  const sk = $("#aiAnalyzeSkin"); if (sk) sk.addEventListener("click", aiAnalyzeSkin);
  const pr = $("#aiAnalyzeProgress"); if (pr) pr.addEventListener("click", aiAnalyzeProgress);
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

