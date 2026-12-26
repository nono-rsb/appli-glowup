/* ============================================================
   Mogup — logique (vanilla JS, 100% local sauf appel IA Google)
   ============================================================ */
(function(){
"use strict";

/* ---------- Constantes ---------- */
var STORE_KEY = "mogup.v2";
var KEY_GEMINI = "mogup.geminikey";
var KEY_MODEL  = "mogup.geminimodel";

var AVATARS = ["😎","🧑","👨","👩","🧔","👱","🦸","🐺","🦁","🔥","🗿","👑","⚡","💎","🚀","🌟","🥷","🦅"];

var QUOTES = [
  "Un petit effort chaque jour > un gros effort une fois.",
  "Le glow-up, c'est la constance, pas la perfection.",
  "Discipline > motivation. Montre-toi.",
  "Tu ne te compares qu'à toi d'hier.",
  "Les détails font la différence. Reste régulier.",
  "Chaque jour coché te rapproche de ton potentiel.",
  "Dors, hydrate-toi, bouge. Le reste suit.",
  "Le mog, c'est 1% de look et 99% de confiance travaillée."
];

/* Échelle de niveaux (looksmaxing, fun mais bienveillant) */
var LEVELS = [
  {min:0,   name:"Débutant"},
  {min:4.2, name:"Normie"},
  {min:5.2, name:"Mid 😐"},
  {min:6.0, name:"High-Normie"},
  {min:6.8, name:"Chadlite ✨"},
  {min:7.6, name:"Chad 🗿"},
  {min:8.6, name:"Gigachad 💪"},
  {min:9.4, name:"Mog+ 👑"}
];
function levelFromScore(s){
  s = Number(s)||0; var L = LEVELS[0];
  for(var i=0;i<LEVELS.length;i++){ if(s>=LEVELS[i].min) L=LEVELS[i]; }
  return L.name;
}
// Couleur néon selon la note (style PSL)
function scoreClass(n){ n=Number(n)||0; if(n>=6.5)return "good"; if(n>=5)return "avg"; if(n>=3.5)return "low"; return "bad"; }
function scoreHex(n){ n=Number(n)||0; if(n>=6.5)return "#39e08b"; if(n>=5)return "#ffd24a"; if(n>=3.5)return "#ff9e40"; return "#ff5c6c"; }

/* Questionnaire */
var QUESTIONS = [
  {key:"objectif",emoji:"🎯",title:"Ton objectif n°1 ?",hint:"Ce sur quoi on va surtout bosser.",type:"choice",
   options:[["Physique athlétique","💪"],["Visage / jawline","😎"],["Peau nette","✨"],["Style & allure","🧥"],["Tout le glow-up","🌟"]]},
  {key:"sexe",emoji:"🧬",title:"Tu es ?",hint:"Pour adapter les conseils.",type:"choice",
   options:[["Homme","👨"],["Femme","👩"],["Je préfère ne pas dire","🙂"]]},
  {key:"age",emoji:"🎂",title:"Ta tranche d'âge ?",hint:"",type:"choice",
   options:[["Moins de 16","🧒"],["16–20","🧑"],["21–25","😎"],["26–30","🧔"],["30+","🦅"]]},
  {key:"sport",emoji:"🏋️",title:"Tu bouges combien ?",hint:"Activité physique actuelle.",type:"choice",
   options:[["Jamais","🛋️"],["1–2× / semaine","🚶"],["3–4× / semaine","🏃"],["5×+ / semaine","🔥"]]},
  {key:"sommeil",emoji:"😴",title:"Tu dors combien ?",hint:"Le sommeil = 50% du glow-up.",type:"choice",
   options:[["Moins de 6h","😵"],["6–7h","😐"],["7–8h","🙂"],["8h+","😌"]]},
  {key:"peau",emoji:"🧴",title:"Ta peau, c'est plutôt ?",hint:"",type:"choice",
   options:[["Sèche","🏜️"],["Grasse","💧"],["Mixte","🌗"],["Normale","✨"],["Acné / imperfections","🔴"]]},
  {key:"temps",emoji:"⏱️",title:"Temps dispo par jour ?",hint:"Pour calibrer ton plan.",type:"choice",
   options:[["~10 min","⚡"],["~20 min","🙂"],["~30 min","💪"],["1h+","🚀"]]},
  {key:"motivation",emoji:"💬",title:"Qu'est-ce qui te motive ?",hint:"Facultatif — ça aide le coach à personnaliser.",type:"text"}
];

/* ---------- État ---------- */
var state = load();
function blankState(){
  return {
    stage:"auth",
    account:null,                 // {pseudo,avatar,createdAt}
    onboarding:{answers:{}},
    photos:{front:null,left:null,right:null},
    analysis:null,                // {aiDone,date,scoreGlobal,potentiel,dureeMois,resume,pointsForts,aspects,ameliorations}
    analysisHistory:[],           // [{date,score,potentiel,aspects:[{nom,note}]}]
    chat:[],                      // [{role:'user'|'ai',text}]
    plan:[],                      // [{id,emoji,titre,desc}]
    days:{},                      // {iso:{done:{taskId:true}}}
    bestStreak:0,
    reminders:[],
    progPhotos:[],                // [{id,data,date}]
    nutrition:{profile:null,target:null,log:{}},  // profile:{poids,taille,but}; log:{iso:[{id,emoji,nom,kcal}]}
    theme:"auto"
  };
}
function load(){
  try{ var s=JSON.parse(localStorage.getItem(STORE_KEY)); if(s&&typeof s==="object"){ var b=blankState(); for(var k in b){ if(!(k in s)) s[k]=b[k]; } return s; } }catch(e){}
  return blankState();
}
var saveT=null;
var suppressPush=false;
function save(){ clearTimeout(saveT); saveT=setTimeout(function(){ try{ localStorage.setItem(STORE_KEY,JSON.stringify(state)); }catch(e){ toast("Stockage plein — allège tes photos."); } if(!suppressPush && typeof cloudPush==="function") cloudPush(); },120); }

/* ---------- Helpers ---------- */
function $(id){ return document.getElementById(id); }
function qsa(sel,root){ return Array.prototype.slice.call((root||document).querySelectorAll(sel)); }
function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];}); }
function todayISO(){ var d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function isoShift(iso,delta){ var p=iso.split("-"); var d=new Date(Number(p[0]),Number(p[1])-1,Number(p[2])); d.setDate(d.getDate()+delta); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
var toastT=null;
function toast(msg){ var t=$("toast"); if(!t)return; t.textContent=msg; t.classList.add("show"); clearTimeout(toastT); toastT=setTimeout(function(){t.classList.remove("show");},2600); }
function uid(){ return Date.now().toString(36)+Math.random().toString(36).slice(2,7); }

/* ---------- Thème ---------- */
function applyTheme(){
  var t=state.theme||"auto";
  if(t==="auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme",t);
}

/* ===================================================================
   NAVIGATION DES ÉTAPES
   =================================================================== */
var SCREENS=["scAuth","scWelcome","scPhotos","scQuiz","scAnalyzing"];
function hideAllScreens(){ SCREENS.forEach(function(id){ var e=$(id); if(e) e.hidden=true; }); $("app").hidden=true; }
function showStage(){
  hideAllScreens();
  var st=state.stage;
  if(st==="auth"){ $("scAuth").hidden=false; initAuth(); }
  else if(st==="welcome"){ $("scWelcome").hidden=false; initWelcome(); }
  else if(st==="photos"){ $("scPhotos").hidden=false; initPhotos(); }
  else if(st==="quiz"){ $("scQuiz").hidden=false; initQuiz(); }
  else { $("app").hidden=false; renderApp(); }
}

/* ===================================================================
   1. BIENVENUE / COMPTE
   =================================================================== */
var authScreenMode="signup";
function initAuth(){
  updateAuthMode();
  var em=$("authEmail"); if(em) setTimeout(function(){ try{em.focus();}catch(e){} },200);
}
function updateAuthMode(){
  var login=authScreenMode==="login";
  $("authSub").innerHTML=login?"Connecte-toi pour retrouver ton glow-up<br/>sur tous tes appareils.":"Crée ton compte pour retrouver ton glow-up<br/>sur tous tes appareils.";
  $("authSubmit").textContent=login?"Me connecter →":"Créer mon compte →";
  $("authToggle").textContent=login?"Pas encore de compte ? En créer un":"J'ai déjà un compte · Me connecter";
}
$("authToggle").onclick=function(){ authScreenMode=authScreenMode==="login"?"signup":"login"; updateAuthMode(); $("authMsg").textContent=""; };
$("authSkip").onclick=function(){ state.stage="welcome"; save(); showStage(); };
$("authSubmit").onclick=function(){
  var em=($("authEmail").value||"").trim(), pw=$("authPass").value||"", msg=$("authMsg"), btn=$("authSubmit");
  if(!authServer()){ msg.innerHTML="Le compte cloud a besoin de ton serveur (à configurer dans Profil, une fois l'app installée). Pour l'instant, tu peux <b>continuer sans compte</b> 👇"; return; }
  if(!em||!pw){ msg.textContent="Remplis l'email et le mot de passe."; return; }
  var login=authScreenMode==="login";
  btn.disabled=true; msg.textContent=login?"Connexion…":"Création du compte…";
  (login?doLogin:doSignup)(em,pw).then(function(res){
    if(!res.ok){ btn.disabled=false; msg.textContent="⚠️ "+res.msg; return; }
    msg.textContent="Synchronisation…";
    cloudPull().then(function(p){
      if(p&&p.status==="pulled"){ toast("Content de te revoir 👋"); showStage(); }
      else { state.stage="welcome"; save(); showStage(); }
    });
  }).catch(function(){ btn.disabled=false; msg.textContent="⚠️ Connexion impossible. Vérifie ton serveur (Profil)."; });
};

var wPicked=AVATARS[0];
function initWelcome(){
  var wrap=$("wAvatars"); if(wrap && !wrap.childElementCount){
    AVATARS.forEach(function(a){
      var b=document.createElement("button"); b.textContent=a;
      if(a===wPicked) b.classList.add("active");
      b.onclick=function(){ wPicked=a; qsa("button",wrap).forEach(function(x){x.classList.remove("active");}); b.classList.add("active"); };
      wrap.appendChild(b);
    });
  }
}
$("wStart").onclick=function(){
  var p=($("wPseudo").value||"").trim();
  if(p.length<2){ toast("Choisis un pseudo (2 lettres min)"); $("wPseudo").focus(); return; }
  state.account={pseudo:p,avatar:wPicked,createdAt:Date.now()};
  state.stage="photos"; save(); showStage();
};

/* ===================================================================
   2. PHOTOS
   =================================================================== */
var pendingSlot=null;
function initPhotos(){
  qsa(".photo-slot",$("scPhotos")).forEach(function(slot){
    var key=slot.getAttribute("data-slot");
    var img=slot.querySelector("img");
    if(state.photos[key]){ img.src=state.photos[key]; img.hidden=false; slot.classList.add("filled"); }
    else { img.hidden=true; slot.classList.remove("filled"); }
    slot.onclick=function(){ pendingSlot=key; $("photoFile").value=""; $("photoFile").click(); };
  });
  updatePhotoNext();
}
function updatePhotoNext(){ $("phNext").disabled = !(state.photos.front||state.photos.left||state.photos.right); }
$("photoFile").onchange=function(e){
  var f=e.target.files&&e.target.files[0]; if(!f||!pendingSlot) return;
  downscale(f,640,function(data){
    state.photos[pendingSlot]=data; save();
    var slot=$("scPhotos").querySelector('.photo-slot[data-slot="'+pendingSlot+'"]');
    var img=slot.querySelector("img"); img.src=data; img.hidden=false; slot.classList.add("filled");
    updatePhotoNext();
  });
};
$("phSkip").onclick=function(){ state.stage="quiz"; save(); showStage(); };
$("phNext").onclick=function(){ state.stage="quiz"; save(); showStage(); };

function downscale(file,maxDim,cb){
  var r=new FileReader();
  r.onload=function(){
    var img=new Image();
    img.onload=function(){
      var w=img.width,h=img.height,scale=Math.min(1,maxDim/Math.max(w,h));
      var c=document.createElement("canvas"); c.width=Math.round(w*scale); c.height=Math.round(h*scale);
      c.getContext("2d").drawImage(img,0,0,c.width,c.height);
      cb(c.toDataURL("image/jpeg",0.82));
    };
    img.onerror=function(){ toast("Image illisible"); };
    img.src=r.result;
  };
  r.onerror=function(){ toast("Lecture impossible"); };
  r.readAsDataURL(file);
}

/* ===================================================================
   3. QUESTIONNAIRE
   =================================================================== */
var qIndex=0;
function initQuiz(){ qIndex=0; renderQuestion(); }
function renderQuestion(){
  var q=QUESTIONS[qIndex];
  $("quizBar").style.width=Math.round((qIndex)/(QUESTIONS.length-1)*100)+"%";
  $("qEmoji").textContent=q.emoji;
  $("qTitle").textContent=q.title;
  $("qHint").textContent=q.hint||"";
  $("qHint").style.display=q.hint?"":"none";
  var opts=$("qOptions"), txt=$("qText");
  opts.innerHTML="";
  if(q.type==="text"){
    opts.hidden=true; txt.hidden=false; txt.value=state.onboarding.answers[q.key]||"";
    $("qNext").textContent="Terminer ✨";
  } else {
    opts.hidden=false; txt.hidden=true;
    q.options.forEach(function(o){
      var b=document.createElement("button");
      b.innerHTML='<span class="qo-emoji">'+esc(o[1])+'</span>'+esc(o[0]);
      if(state.onboarding.answers[q.key]===o[0]) b.classList.add("active");
      b.onclick=function(){
        state.onboarding.answers[q.key]=o[0]; save();
        qsa("button",opts).forEach(function(x){x.classList.remove("active");});
        b.classList.add("active");
        setTimeout(nextQuestion,160);
      };
      opts.appendChild(b);
    });
    $("qNext").textContent = qIndex===QUESTIONS.length-1 ? "Terminer ✨" : "Suivant →";
  }
  $("qBack").style.visibility = qIndex===0 ? "hidden" : "visible";
}
function nextQuestion(){
  var q=QUESTIONS[qIndex];
  if(q.type==="text"){ state.onboarding.answers[q.key]=($("qText").value||"").trim(); save(); }
  if(qIndex>=QUESTIONS.length-1){ finishQuiz(); return; }
  qIndex++; renderQuestion();
}
$("qNext").onclick=nextQuestion;
$("qBack").onclick=function(){ if(qIndex>0){ qIndex--; renderQuestion(); } };
function finishQuiz(){
  $("quizBar").style.width="100%";
  runAnalysis(true);
}

/* ===================================================================
   4. ANALYSE (IA Gemini, sinon plan local)
   =================================================================== */
var lastAiError=null;
function runAnalysis(fromOnboarding){
  hideAllScreens(); $("scAnalyzing").hidden=false; window.scrollTo(0,0);
  var hasPhotos = !!(state.photos.front||state.photos.left||state.photos.right);
  var key = localStorage.getItem(KEY_GEMINI);
  animateScan();

  if(key && hasPhotos){
    geminiAnalyze().then(function(res){
      lastAiError=null;
      applyAnalysis(res,true);
      finishAnalysis(fromOnboarding,"Analyse terminée ✨");
    }).catch(function(err){
      console.warn("IA:",err);
      lastAiError=err;
      applyAnalysis(localAnalysis(),false);
      finishAnalysis(fromOnboarding, key ? "IA: "+mapGeminiError(err) : "Plan local activé");
    });
  } else {
    // pas de clé ou pas de photo → plan local
    setTimeout(function(){
      applyAnalysis(localAnalysis(),false);
      finishAnalysis(fromOnboarding, hasPhotos ? "Ajoute ta clé IA (Profil) pour le score photo" : "Plan prêt ✨");
    }, 1400);
  }
}
var scanTimer=null, hudTimer=null;
function hudLine(){ var s=""; for(var i=0;i<4;i++) s+=Math.floor(Math.random()*10); return s; }
function fillHud(){
  var tags=["SCAN","FACE","SKIN","EYES","JAW","SYMM","RATIO","TONE","HARM","DEPTH","AXIS","MESH"];
  ["scanHudL","scanHudR"].forEach(function(id){
    var el=$(id); if(!el) return; var h="";
    for(var i=0;i<6;i++){ h+='<span>'+(Math.random()<.5?tags[Math.floor(Math.random()*tags.length)]:hudLine())+'</span>'; }
    el.innerHTML=h;
  });
}
function animateScan(){
  var faces=["🙂","😎","🧐","✨","🗿"], steps=["Lecture de tes traits…","Analyse de la peau…","Mesure des proportions…","Détection de la symétrie…","Évaluation du potentiel…","Construction de ton plan…"];
  // charge la photo dans le scanner
  var img=$("scanPhoto"), face=$("scanFace");
  var src=state.photos&&(state.photos.front||state.photos.left||state.photos.right);
  if(img&&src){ img.src=src; img.style.display="block"; if(face)face.style.display="none"; }
  else { if(img)img.style.display="none"; if(face)face.style.display="flex"; }
  fillHud();
  var i=0; clearInterval(scanTimer); clearInterval(hudTimer);
  scanTimer=setInterval(function(){ i=(i+1)%steps.length; if($("scanFace"))$("scanFace").textContent=faces[i%faces.length]; if($("scanStep"))$("scanStep").textContent=steps[i]; },900);
  hudTimer=setInterval(fillHud,420);
}
function finishAnalysis(fromOnboarding,msg){
  clearInterval(scanTimer); clearInterval(hudTimer);
  state.stage="app"; save();
  showStage();
  switchTab("analyse");
  toast(msg);
}

// Ordre + libellés des 4 zones du visage (style PSL)
var TIER_DEFS=[
  {key:"yeux",label:"Yeux",emoji:"👁️"},
  {key:"superieur",label:"Tiers supérieur",emoji:"🧠"},
  {key:"milieu",label:"Milieu du visage",emoji:"👃"},
  {key:"inferieur",label:"Tiers inférieur",emoji:"🦷"}
];
function normTiers(t){
  if(!t||typeof t!=="object") return null;
  var out={}, any=false;
  TIER_DEFS.forEach(function(d){
    var v=t[d.key];
    var note=clampScore(v&&typeof v==="object"?v.note:v);
    var conseil=(v&&typeof v==="object"&&v.conseil)?String(v.conseil):"";
    if(note!==null){ any=true; }
    out[d.key]={note:note,conseil:conseil};
  });
  return any?out:null;
}
function applyAnalysis(res,aiDone){
  res=res||{};
  var aspects=Array.isArray(res.aspects)?res.aspects:[];
  var ameliorations=Array.isArray(res.ameliorations)?res.ameliorations:[];
  state.analysis={
    aiDone:!!aiDone,
    date:Date.now(),
    scoreGlobal: clampScore(res.scoreGlobal),
    potentiel: clampScore(res.potentiel),
    dureeMois: Math.max(1,Math.round(Number(res.dureeMois)||defaultMonths())),
    resume: res.resume||"",
    pointsForts: Array.isArray(res.pointsForts)?res.pointsForts:[],
    morphologie: (res.morphologie&&typeof res.morphologie==="object")?res.morphologie:null,
    tiers: normTiers(res.tiers),
    aspects: aspects,
    ameliorations: ameliorations
  };
  // Historique : on garde une trace horodatée de chaque analyse IA notée
  if(aiDone && state.analysis.scoreGlobal){
    if(!Array.isArray(state.analysisHistory)) state.analysisHistory=[];
    state.analysisHistory.push({
      date:Date.now(), score:state.analysis.scoreGlobal, potentiel:state.analysis.potentiel,
      aspects:(aspects||[]).map(function(a){ return {nom:a.nom,note:clampScore(a.note)}; })
    });
    if(state.analysisHistory.length>60) state.analysisHistory=state.analysisHistory.slice(-60);
  }
  // Plan : IA si fourni, sinon local
  var plan=Array.isArray(res.planQuotidien)&&res.planQuotidien.length?res.planQuotidien:localPlan();
  state.plan=plan.map(function(t){ return {id:uid(),emoji:t.emoji||"✅",titre:t.titre||"Tâche",desc:t.desc||""}; });
  save();
}
function clampScore(v){ if(v===null||v===undefined||v==="")return null; v=Number(v); if(isNaN(v))return null; return Math.max(1,Math.min(10,Math.round(v*10)/10)); }
function defaultMonths(){
  var a=state.onboarding.answers||{};
  if(a.sport==="5×+ / semaine") return 3;
  if(a.sport==="Jamais") return 8;
  return 5;
}

/* ----- Cerveau expert : base de connaissances glow-up / analyse faciale ----- */
var COACH_SYSTEM =
"Tu es MOGUP COACH, une IA EXPERTE UNIQUEMENT en glow-up (looksmaxing) sain, naturel et bienveillant, pour hommes et femmes. "+
"Tu maîtrises l'analyse morphologique du visage et tous les leviers d'amélioration non médicaux. "+
"Tu analyses des personnes MAJEURES et consentantes qui te demandent elles-mêmes une analyse pour progresser. "+
"Jamais de jugement ni de méchanceté, jamais d'avis médical ou chirurgical présenté comme nécessaire : tu restes honnête ET encourageant.\n\n"+

"=== BASE DE CONNAISSANCES — ANALYSE DU VISAGE ===\n"+
"• Harmonie globale : règle des tiers verticaux (front / nez / bas du visage à peu près égaux) et des cinquièmes horizontaux (largeur du visage ≈ 5 largeurs d'œil). Juge l'équilibre.\n"+
"• Yeux / regard : canthal tilt = inclinaison de l'axe des yeux. Positif (coin externe plus haut) = regard 'hunter', très valorisé ; neutre = ok ; négatif = plus doux/tombant. Observe aussi cernes, poches, exposition de la sclère, sourcils qui encadrent.\n"+
"• Mâchoire / profil : angle gonial (~120°), définition de la ligne, projection du menton, ramus, ligne du cou nette. Le double menton et le flou de la mâchoire viennent souvent d'un taux de gras du visage un peu élevé.\n"+
"• Pommettes / structure osseuse : saillie des zygomatiques, 'ogee curve', soutien du milieu du visage.\n"+
"• Nez : droiture, proportion, pointe (jamais promettre de le changer sans chirurgie ; rester factuel).\n"+
"• Lèvres / bouche : ratio lèvre supérieure/inférieure harmonieux, philtrum court = atout, sourire.\n"+
"• Peau : texture, éclat, imperfections, hydratation, cernes — c'est LE levier le plus rapide et le plus rentable.\n"+
"• Cheveux : densité, ligne frontale, coupe ADAPTÉE à la forme du visage (ovale, rond, carré, long, triangle, cœur).\n"+
"• Sourcils & pilosité : sourcils nets et fournis structurent le regard ; contour de barbe/rasage net définit la mâchoire.\n"+
"• Dents / sourire : alignement, blancheur, gencive.\n"+
"• Masse grasse du visage : un léger déficit révèle mâchoire et pommettes (sans jamais pousser à la restriction extrême).\n"+
"• Symétrie : une légère asymétrie est NORMALE et humaine ; posture et mastication équilibrée aident un peu.\n\n"+

"=== LEVIERS D'AMÉLIORATION (naturel d'abord, du plus rentable au moins) ===\n"+
"1. Peau : nettoyant doux matin+soir, hydratant, SPF 30-50 CHAQUE matin, actifs (acides/rétinol) introduits progressivement, sommeil 8h, eau, moins de sucre rapide.\n"+
"2. Sommeil & hydratation : réduisent cernes et bouffissures, éclaircissent le teint et le regard.\n"+
"3. Taux de gras : déficit calorique LÉGER + 8-10k pas/jour pour révéler la structure. Jamais de conseil de privation dangereuse.\n"+
"4. Mâchoire : baisse du gras, mastication (chewing), posture linguale (mewing) tenue sur le long terme — effets réels mais MODESTES et lents, jamais présentés comme miraculeux.\n"+
"5. Posture : dos droit, menton légèrement rentré, épaules en arrière — change l'allure immédiatement.\n"+
"6. Cheveux : coupe selon la forme du visage, soin de la densité, coiffage ; barbe taillée pour structurer.\n"+
"7. Sourcils & grooming : nettoyer l'inter-sourcil, contours nets, ligne du cou, ongles propres.\n"+
"8. Dents : hygiène, blanchiment doux, alignement (orthodontie) si pertinent.\n"+
"9. Style : vêtements AJUSTÉS à la morphologie, couleurs qui vont au teint, parfum.\n"+
"10. Sport : musculation (épaules/dos pour le ratio en V), un peu de cardio.\n\n"+

"=== CALIBRAGE DES NOTES /10 ===\n"+
"1-3 = beaucoup de marge ; 4-5 = dans la moyenne (normie) ; 6-7 = au-dessus de la moyenne ; 8 = très beau ; 9 = exceptionnel ; 10 = rarissime. Sois honnête mais toujours encourageant. 'potentiel' = plafond atteignable avec du travail régulier, toujours >= scoreGlobal.\n\n"+

"Tu ADAPTES TOUT au questionnaire (objectif, âge, sexe, peau, sport, sommeil, temps dispo). "+
"Tu réponds TOUJOURS en français et UNIQUEMENT par un JSON valide conforme au schéma demandé, sans aucun texte autour.";

/* ----- Appel Gemini (client, clé de l'utilisateur) ----- */
var MODELS=["gemini-2.5-flash","gemini-2.0-flash","gemini-2.5-flash-lite","gemini-2.0-flash-lite","gemini-flash-latest","gemini-flash-lite-latest"];
function geminiAnalyze(){
  var key=localStorage.getItem(KEY_GEMINI);
  var a=state.onboarding.answers||{};
  var parts=[{text:analysisPrompt(a)}];
  ["front","left","right"].forEach(function(k){
    if(state.photos[k]){
      var m=/^data:(.*?);base64,(.*)$/.exec(state.photos[k]);
      if(m) parts.push({inline_data:{mime_type:m[1]||"image/jpeg",data:m[2]}});
    }
  });
  var body={contents:[{parts:parts}],
    systemInstruction:{parts:[{text:COACH_SYSTEM}]},
    generationConfig:{temperature:0.6,responseMimeType:"application/json"},
    safetySettings:[
      {category:"HARM_CATEGORY_HARASSMENT",threshold:"BLOCK_NONE"},
      {category:"HARM_CATEGORY_HATE_SPEECH",threshold:"BLOCK_NONE"},
      {category:"HARM_CATEGORY_SEXUALLY_EXPLICIT",threshold:"BLOCK_NONE"},
      {category:"HARM_CATEGORY_DANGEROUS_CONTENT",threshold:"BLOCK_NONE"}
    ]};
  var cached=localStorage.getItem(KEY_MODEL);
  var chain=cached?[cached].concat(MODELS.filter(function(m){return m!==cached;})):MODELS.slice();
  return tryModels(chain,key,body);
}
var TRANSIENT=[500,502,503,504];
var lastErr=null;
var MAX_RETRY=3;
function delay(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }
function tryModels(models,key,body){
  // Essaie toute la chaîne de modèles ; réessaie avec backoff croissant si surcharge temporaire (503…)
  return withRetry(function(){ return callChain(models.slice(),key,body,false); },MAX_RETRY);
}
function withRetry(fn,left){
  return fn().catch(function(err){
    var s=err&&err.status;
    if(left>0 && TRANSIENT.indexOf(s)>=0){ var wait=1500*(MAX_RETRY-left+1); return delay(wait).then(function(){ return withRetry(fn,left-1); }); }
    throw err;
  });
}
function callChain(models,key,body,didDiscover){
  if(!models.length){
    // On ne cherche d'autres modèles (ListModels) que si l'échec venait d'un 404 (modèle inconnu).
    if(!didDiscover && lastErr && lastErr.status===404) return discoverModel(key).then(function(m){ localStorage.setItem(KEY_MODEL,m); return callModel(m,key,body); });
    return Promise.reject(lastErr||new Error("Aucun modèle disponible"));
  }
  var m=models[0];
  return callModel(m,key,body).then(function(r){ localStorage.setItem(KEY_MODEL,m); return r; })
    .catch(function(err){
      lastErr=err; var s=err&&err.status;
      // 404 (modèle inexistant) ou surcharge temporaire → essaie le modèle suivant
      if(s===404 || TRANSIENT.indexOf(s)>=0) return callChain(models.slice(1),key,body,didDiscover);
      throw err; // 400/401/403/429 → erreur définitive
    });
}
function callModel(model,key,body){
  var url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(key);
  return fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
    .then(function(r){ return r.json().then(function(j){ return {ok:r.ok,status:r.status,j:j}; }); })
    .then(function(res){
      if(!res.ok){ var e=new Error((res.j&&res.j.error&&res.j.error.message)||("HTTP "+res.status)); e.status=res.status; throw e; }
      var txt=""; try{ txt=res.j.candidates[0].content.parts.map(function(p){return p.text||"";}).join(""); }catch(e){}
      if(!txt) throw new Error("Réponse IA vide");
      return parseJson(txt);
    });
}
function discoverModel(key){
  return fetch("https://generativelanguage.googleapis.com/v1beta/models?key="+encodeURIComponent(key))
    .then(function(r){ return r.json().then(function(j){ return {ok:r.ok,status:r.status,j:j}; }); })
    .then(function(res){
      if(!res.ok){ var e=new Error((res.j&&res.j.error&&res.j.error.message)||("HTTP "+res.status)); e.status=res.status; throw e; }
      var list=(res.j.models||[]).filter(function(m){ return (m.supportedGenerationMethods||[]).indexOf("generateContent")>=0 && /flash|pro/.test(m.name); });
      if(!list.length){ var e2=new Error("Aucun modèle compatible pour cette clé"); e2.status=404; throw e2; }
      return list[0].name.replace("models/","");
    });
}
function parseJson(txt){
  txt=txt.trim().replace(/^```json\s*/i,"").replace(/^```\s*/,"").replace(/```\s*$/,"");
  var s=txt.indexOf("{"), e=txt.lastIndexOf("}");
  if(s>=0&&e>s) txt=txt.slice(s,e+1);
  return JSON.parse(txt);
}
function analysisPrompt(a){
  return 'On te donne 1 à 3 photos du visage (face, profil gauche, profil droit) d\'une personne majeure qui DEMANDE son analyse glow-up, plus ses réponses à un questionnaire. '
  +'Applique ta base de connaissances (analyse faciale + leviers). Utilise TOUTE l\'échelle 1 à 10 et sois honnête mais encourageant.\n'
  +'Réponds UNIQUEMENT par un JSON valide en français, sans texte autour, format EXACT :\n'
  +'{"scoreGlobal":number,"potentiel":number,"dureeMois":number,'
  +'"resume":"2-3 phrases personnalisées et motivantes",'
  +'"pointsForts":["2 à 4 atouts précis repérés sur les photos"],'
  +'"morphologie":{"formeVisage":"ovale/rond/carré/long/triangle/cœur","canthalTilt":"positif/neutre/négatif","masseGrasseVisage":"bas/moyen/élevé","symetrie":"bonne/correcte/à travailler"},'
  +'"tiers":{'
  +'"yeux":{"note":number,"conseil":"canthal tilt, forme, cernes, regard"},'
  +'"superieur":{"note":number,"conseil":"tiers supérieur : front, implantation des cheveux, sourcils"},'
  +'"milieu":{"note":number,"conseil":"milieu du visage : nez, pommettes, projection, longueur"},'
  +'"inferieur":{"note":number,"conseil":"tiers inférieur : mâchoire, menton, lèvres, angle gonial"}'
  +'},'
  +'"aspects":['
  +'{"nom":"Peau","note":number,"conseil":"concret"},'
  +'{"nom":"Cheveux / coupe","note":number,"conseil":"coupe selon la forme du visage"},'
  +'{"nom":"Dents / sourire","note":number,"conseil":"…"},'
  +'{"nom":"Harmonie / symétrie","note":number,"conseil":"…"}'
  +'],'
  +'"ameliorations":[{"titre":"…","emoji":"…","pourquoi":"…","actions":["action concrète","…"]}],'
  +'"planQuotidien":[{"emoji":"💧","titre":"…","desc":"…"}]}\n'
  +'Règles : potentiel >= scoreGlobal. 3 à 5 améliorations priorisées (la plus rentable d\'abord). '
  +'5 à 7 tâches dans planQuotidien, adaptées aux réponses et au temps dispo, réalisables. '
  +'Si une photo manque, fais au mieux sans inventer. Reste bienveillant et non médical.\n'
  +'Questionnaire: '+JSON.stringify(a);
}

/* ----- Analyse / plan LOCAL (sans IA) ----- */
function localAnalysis(){
  return {
    scoreGlobal:null, potentiel:null, dureeMois:defaultMonths(),
    resume:"Active l'analyse IA (onglet Profil) pour obtenir ton score sur 10 et l'évaluation de tes photos. En attendant, voici un plan solide pour démarrer ton glow-up 💪",
    pointsForts:[], aspects:[], ameliorations:localImprovements(),
    planQuotidien:localPlan()
  };
}
function localPlan(){
  var a=state.onboarding.answers||{};
  var plan=[
    {emoji:"💧",titre:"Boire 2 L d'eau",desc:"Peau + énergie"},
    {emoji:"😴",titre:"Dormir 8h / se coucher tôt",desc:"Le meilleur soin gratuit"},
    {emoji:"🧴",titre:"Routine peau (matin + soir)",desc:"Nettoyant, hydratant, SPF le matin"},
    {emoji:"🗿",titre:"Posture + mewing 5 min",desc:"Dos droit, langue au palais"}
  ];
  if(a.objectif==="Physique athlétique"||a.objectif==="Tout le glow-up"){
    plan.push({emoji:"💪",titre: a.sport==="Jamais"?"15 min de sport (débutant)":"Séance du jour",desc:"Pompes, squats, gainage"});
  }
  if(a.objectif==="Visage / jawline"||a.objectif==="Tout le glow-up"){
    plan.push({emoji:"😶",titre:"Exos visage / jawline",desc:"Mewing + chewing, 5 min"});
  }
  if(a.peau==="Acné / imperfections"){
    plan.push({emoji:"🚫",titre:"Pas de sucre transformé",desc:"Aide la peau à se calmer"});
  }
  if(a.objectif==="Style & allure"){
    plan.push({emoji:"🧥",titre:"Soigner ta tenue du jour",desc:"Propre, repassé, qui te va"});
  }
  plan.push({emoji:"📵",titre:"30 min sans écran avant de dormir",desc:"Meilleur sommeil"});
  return plan.slice(0,7);
}
function localImprovements(){
  var a=state.onboarding.answers||{}, out=[];
  if(a.sommeil==="Moins de 6h"||a.sommeil==="6–7h") out.push({emoji:"😴",titre:"Dors plus",pourquoi:"Le manque de sommeil abîme la peau et les traits.",actions:["Vise 8h","Couche-toi à heure fixe","Pas d'écran 30 min avant"]});
  if(a.peau==="Acné / imperfections"||a.peau==="Grasse") out.push({emoji:"🧴",titre:"Stabilise ta peau",pourquoi:"Une peau nette change tout le visage.",actions:["Nettoyant doux matin & soir","Hydratant non comédogène","SPF tous les jours"]});
  if(a.sport==="Jamais"||a.sport==="1–2× / semaine") out.push({emoji:"💪",titre:"Bouge plus",pourquoi:"Le sport sculpte le visage et le corps.",actions:["3 séances/semaine","Commence simple","Reste régulier"]});
  out.push({emoji:"💧",titre:"Hydratation & alimentation",pourquoi:"Base de tout glow-up.",actions:["2L d'eau/jour","Moins de sucre","Plus de protéines & légumes"]});
  return out;
}

/* ===================================================================
   APP — rendu
   =================================================================== */
function renderApp(){
  applyTheme();
  renderTopbar();
  renderAccueil();
  renderRepas();
  renderAnalyse();
  renderProgres();
  renderProfil();
  startReminderLoop();
}
function renderTopbar(){
  var acc=state.account||{pseudo:"toi",avatar:"😎"};
  $("tAvatar").textContent=acc.avatar; $("tPseudo").textContent=acc.pseudo;
  var h=new Date().getHours();
  $("tHello").textContent = h<12?"Bonjour":h<18?"Salut":"Bonsoir";
  var sc=state.analysis&&state.analysis.scoreGlobal;
  $("tLevelName").textContent = sc? levelFromScore(sc) : "Niveau ?";
  var s=computeStreak();
  $("tStreakN").textContent=s;
}

/* ----- Accueil ----- */
function renderAccueil(){
  $("heroQuote").textContent=QUOTES[new Date().getDate()%QUOTES.length];
  var acc=state.account||{pseudo:"toi"};
  $("heroHi").textContent="Prêt, "+acc.pseudo+" ?";
  var today=todayISO();
  var done=(state.days[today]&&state.days[today].done)||{};
  var plan=state.plan||[];
  var nb=plan.filter(function(t){return done[t.id];}).length;
  var pct=plan.length?Math.round(nb/plan.length*100):0;
  $("planCount").textContent=nb+"/"+plan.length;
  $("ringPct").textContent=pct+"%";
  $("ringFg").style.strokeDashoffset=352-(352*pct/100);

  var list=$("planList"); list.innerHTML="";
  if(!plan.length){ list.innerHTML='<p class="empty">Ton plan apparaîtra après l\'analyse.<br>File dans l\'onglet ⭐ Analyse.</p>'; }
  plan.forEach(function(t){
    var el=document.createElement("div"); el.className="task"+(done[t.id]?" done":"");
    el.innerHTML='<span class="t-emoji">'+esc(t.emoji)+'</span><div class="t-body"><b>'+esc(t.titre)+'</b>'+(t.desc?'<small>'+esc(t.desc)+'</small>':'')+'</div><span class="t-check">✓</span>';
    el.onclick=function(){ toggleTask(t.id); };
    list.appendChild(el);
  });

  // ETA objectif
  var an=state.analysis;
  if(an && an.potentiel){
    $("etaCard").hidden=false;
    $("etaTitle").textContent="Objectif : "+levelFromScore(an.potentiel);
    $("etaText").textContent="≈ "+an.dureeMois+" mois de régularité pour t'en approcher. Un jour coché à la fois 🔥";
  } else { $("etaCard").hidden=true; }
}
function toggleTask(id){
  var today=todayISO();
  if(!state.days[today]) state.days[today]={done:{}};
  var done=state.days[today].done;
  if(done[id]) delete done[id]; else done[id]=true;
  updateBest();
  save();
  renderAccueil(); renderTopbar(); renderProgres();
}

/* ----- Analyse ----- */
function renderScoreEvo(){
  var box=$("scoreEvo"); if(!box) return;
  var h=(state.analysisHistory||[]).filter(function(x){return x.score;});
  if(h.length<2){ box.innerHTML=""; return; }
  var scores=h.map(function(x){return x.score;});
  var first=scores[0], last=scores[scores.length-1], delta=Math.round((last-first)*10)/10;
  var W=300,H=80,pad=6, min=Math.min.apply(null,scores)-0.5, max=Math.max.apply(null,scores)+0.5;
  if(max-min<1){ max=min+1; }
  var pts=scores.map(function(s,i){
    var x=pad+(W-2*pad)*(scores.length===1?0.5:i/(scores.length-1));
    var y=pad+(H-2*pad)*(1-(s-min)/(max-min));
    return {x:x,y:y};
  });
  var poly=pts.map(function(p){return p.x.toFixed(1)+","+p.y.toFixed(1);}).join(" ");
  var circles=pts.map(function(p){return '<circle cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="3.5"/>';}).join("");
  var dcls=delta>0?"up":delta<0?"down":"";
  var dtxt=(delta>0?"+":"")+delta+" pt"+(Math.abs(delta)>=2?"s":"");
  var d1=new Date(h[0].date), d2=new Date(h[h.length-1].date);
  var fmt=function(d){return d.toLocaleDateString("fr-FR",{day:"2-digit",month:"short"});};
  box.innerHTML='<div class="evo-card"><div class="evo-top"><b>📈 Évolution de ton score</b>'
    +'<span class="evo-delta '+dcls+'">'+esc(dtxt)+'</span></div>'
    +'<svg class="evo-chart" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none">'
    +'<defs><linearGradient id="evoG" x1="0" y1="0" x2="'+W+'" y2="0" gradientUnits="userSpaceOnUse">'
    +'<stop offset="0" stop-color="#5ce1ff"/><stop offset="0.5" stop-color="#9a5cff"/><stop offset="1" stop-color="#ff5ca8"/></linearGradient></defs>'
    +'<polyline points="'+poly+'" stroke="url(#evoG)"/>'+circles+'</svg>'
    +'<div class="evo-x"><span>'+fmt(d1)+' · '+first+'/10</span><span>'+fmt(d2)+' · '+last+'/10</span></div></div>';
}
function pslCell(label,n){
  var has=n!==null&&n!==undefined;
  var cls=has?scoreClass(n):"";
  var tier=has?levelFromScore(n):"—";
  return '<div class="psl-cell"><small>'+label+'</small>'
    +'<div class="psl-row"><b>'+(has?n:"—")+'</b><span class="pr-dot '+cls+'"></span><span class="pr-tier">'+esc(tier)+'</span></div>'
    +'<div class="pr-bar"><span class="'+cls+'" style="width:'+(has?Math.round(n*10):0)+'%"></span></div></div>';
}
function renderRegions(an){
  var box=$("regionCards"); if(!box) return; box.innerHTML="";
  if(!an || !an.tiers){ return; }
  TIER_DEFS.forEach(function(d){
    var t=an.tiers[d.key]||{}; var n=(t.note!==null&&t.note!==undefined)?t.note:null;
    var has=n!==null; var cls=has?scoreClass(n):"";
    var el=document.createElement("div"); el.className="psl-region";
    el.innerHTML='<div class="pr-head"><span class="pr-emoji">'+d.emoji+'</span><span class="pr-name">'+d.label.toUpperCase()+'</span></div>'
      +'<div class="pr-row"><b class="pr-num">'+(has?n:"—")+'</b><span class="pr-slash">/10</span><span class="pr-dot '+cls+'"></span><span class="pr-tier">'+(has?esc(levelFromScore(n)):"—")+'</span></div>'
      +'<div class="pr-bar"><span class="'+cls+'" style="width:'+(has?Math.round(n*10):0)+'%"></span></div>'
      +(t.conseil?'<p class="pr-tip">'+esc(t.conseil)+'</p>':'');
    box.appendChild(el);
  });
}
function renderAnalyse(){
  renderScoreEvo();
  var an=state.analysis;
  var hero=$("scoreHero");
  if(an && an.scoreGlobal){
    hero.className="psl-duo-card";
    hero.innerHTML=pslCell("PSL",an.scoreGlobal)+pslCell("POTENTIEL",an.potentiel);
  } else {
    hero.className="glass score-hero";
    var hasKey=!!localStorage.getItem(KEY_GEMINI), hasPh=!!(state.photos.front||state.photos.left||state.photos.right);
    var hint=(lastAiError&&hasKey) ? "⚠️ L'IA n'a pas répondu — va dans Profil → 🧪 Tester ma clé"
      : (hasPh&&!hasKey) ? "Ajoute ta clé IA (Profil) pour analyser tes photos"
      : "Ajoute tes photos + ta clé IA pour obtenir ton PSL";
    hero.innerHTML='<div class="score-big"><b>—</b><small>/10</small></div><div class="score-meta"><div class="level-badge">Pas de score</div><p class="muted small">'+esc(hint)+'</p></div>';
  }
  renderRegions(an);

  var al=$("aspectList"); al.innerHTML="";
  if(an && an.resume){ var r=document.createElement("div"); r.className="improve"; r.innerHTML='<p style="margin:0">'+esc(an.resume)+'</p>'; al.appendChild(r); }
  if(an && an.morphologie){
    var mo=an.morphologie, chips="";
    var map=[["Visage",mo.formeVisage],["Canthal tilt",mo.canthalTilt],["Gras du visage",mo.masseGrasseVisage],["Symétrie",mo.symetrie]];
    map.forEach(function(x){ if(x[1]) chips+='<span class="diag-chip"><small>'+esc(x[0])+'</small><b>'+esc(x[1])+'</b></span>'; });
    if(chips){ var d=document.createElement("div"); d.className="improve"; d.innerHTML='<b>🔬 Diagnostic morphologique</b><div class="diag-grid">'+chips+'</div>'; al.appendChild(d); }
  }
  if(an && an.pointsForts && an.pointsForts.length){
    var pf=document.createElement("div"); pf.className="improve";
    pf.innerHTML='<b>💪 Tes points forts</b><ul>'+an.pointsForts.map(function(x){return '<li>'+esc(x)+'</li>';}).join("")+'</ul>';
    al.appendChild(pf);
  }
  (an&&an.aspects||[]).forEach(function(as){
    var note=clampScore(as.note)||0;
    var el=document.createElement("div"); el.className="aspect";
    el.innerHTML='<div class="aspect-top"><b>'+esc(as.nom)+'</b><span class="a-note">'+note+'/10</span></div>'
      +'<div class="aspect-bar"><span style="width:'+(note*10)+'%"></span></div>'
      +(as.conseil?'<p class="a-tip">'+esc(as.conseil)+'</p>':'');
    al.appendChild(el);
  });

  var il=$("improveList"); il.innerHTML="";
  var imps=(an&&an.ameliorations)||[];
  if(!imps.length) il.innerHTML='<p class="empty">Lance une analyse pour voir tes priorités.</p>';
  imps.forEach(function(im){
    var el=document.createElement("div"); el.className="improve";
    var acts=(im.actions||[]).map(function(x){return '<li>'+esc(x)+'</li>';}).join("");
    el.innerHTML='<b>'+esc(im.emoji||"🎯")+' '+esc(im.titre||"")+'</b>'+(im.pourquoi?'<p>'+esc(im.pourquoi)+'</p>':'')+(acts?'<ul>'+acts+'</ul>':'');
    il.appendChild(el);
  });

  var ph=$("analysePhotos"); ph.innerHTML="";
  var labels={front:"Face",left:"Profil G.",right:"Profil D."};
  ["front","left","right"].forEach(function(k){
    var slot=document.createElement("div"); slot.className="photo-slot"+(state.photos[k]?" filled":"");
    if(state.photos[k]) slot.innerHTML='<img src="'+state.photos[k]+'"/>';
    else slot.innerHTML='<span class="ps-icon">➕</span><span class="ps-label">'+labels[k]+'</span>';
    ph.appendChild(slot);
  });
}
$("reanalyzeBtn").onclick=function(){
  var btn=this;
  btn.classList.remove("btn-scanning"); void btn.offsetWidth; btn.classList.add("btn-scanning");
  try{ if(navigator.vibrate) navigator.vibrate(18); }catch(e){}
  var hasPhotos=!!(state.photos.front||state.photos.left||state.photos.right);
  var key=localStorage.getItem(KEY_GEMINI);
  if(!hasPhotos){ toast("Ajoute d'abord des photos (Profil → refaire, ou onboarding)"); }
  if(!key){ toast("Ajoute ta clé IA dans Profil 🤖"); }
  setTimeout(function(){ runAnalysis(false); },160);
};
$("shareCardBtn").onclick=shareCard;

/* ----- Progrès ----- */
function renderProgres(){
  var s=computeStreak();
  $("stStreak").textContent=s;
  $("stBest").textContent=state.bestStreak||0;
  var days=Object.keys(state.days).filter(function(d){return activeDay(d);});
  $("stDays").textContent=days.length;
  // régularité 7 derniers jours
  var active7=0, t=todayISO();
  for(var i=0;i<7;i++){ if(activeDay(isoShift(t,-i))) active7++; }
  $("stRate").textContent=Math.round(active7/7*100)+"%";

  // semaine (lun→dim)
  var wr=$("weekRow"); wr.innerHTML="";
  var names=["L","M","M","J","V","S","D"];
  var now=new Date(); var dow=(now.getDay()+6)%7; // 0=lundi
  for(var j=0;j<7;j++){
    var iso=isoShift(t,j-dow);
    var wd=document.createElement("div"); wd.className="wd"+(activeDay(iso)?" on":"")+(iso===t?" today":"");
    wd.innerHTML='<div class="dot">'+(activeDay(iso)?"✓":"")+'</div><span>'+names[j]+'</span>';
    wr.appendChild(wd);
  }

  // heatmap 30j
  var hm=$("heatmap"); hm.innerHTML="";
  for(var k=29;k>=0;k--){
    var d=isoShift(t,-k); var i2=document.createElement("i");
    var dd=state.days[d]&&state.days[d].done; var n=dd?Object.keys(dd).length:0;
    var tot=(state.plan&&state.plan.length)||1;
    var ratio=n/tot;
    if(ratio>=1) i2.className="l3"; else if(ratio>=0.5) i2.className="l2"; else if(ratio>0) i2.className="l1";
    hm.appendChild(i2);
  }

  renderBeforeAfter();
  renderProgGallery();
}
function baPhotos(){
  // Candidats : photo de face de l'onboarding (baseline) + photos d'évolution
  var cands=[];
  if(state.photos&&state.photos.front) cands.push({data:state.photos.front,date:(state.account&&state.account.createdAt)||0});
  (state.progPhotos||[]).forEach(function(p){ cands.push({data:p.data,date:p.date}); });
  cands.sort(function(a,b){return a.date-b.date;});
  return cands;
}
function renderBeforeAfter(){
  var box=$("beforeAfter"); if(!box) return;
  var c=baPhotos();
  if(c.length<2){ box.innerHTML='<div class="evo-card"><p class="muted small" style="margin:0;text-align:center">Ajoute au moins 2 photos (même angle, même lumière) pour comparer ton avant/après 🔥</p></div>'; return; }
  var before=c[0], after=c[c.length-1];
  var fmt=function(d){ return d?new Date(d).toLocaleDateString("fr-FR",{day:"2-digit",month:"short",year:"2-digit"}):""; };
  box.innerHTML='<div class="ba-grid">'
    +'<div class="ba-col"><span class="ba-tag">AVANT</span><img src="'+before.data+'"/><span class="ba-date">'+fmt(before.date)+'</span></div>'
    +'<div class="ba-col"><span class="ba-tag">APRÈS</span><img src="'+after.data+'"/><span class="ba-date">'+fmt(after.date)+'</span></div>'
    +'</div>';
  box.querySelectorAll(".ba-col img").forEach(function(img){ img.onclick=function(){ openViewer(img.src,"",null); }; });
}
function activeDay(iso){ var d=state.days[iso]; return !!(d&&d.done&&Object.keys(d.done).length>0); }
function computeStreak(){
  var t=todayISO(); var d = activeDay(t)? t : isoShift(t,-1);
  var n=0, guard=0;
  while(activeDay(d) && guard<3660){ n++; d=isoShift(d,-1); guard++; }
  return n;
}
function updateBest(){ var s=computeStreak(); if(s>(state.bestStreak||0)) state.bestStreak=s; }

function renderProgGallery(){
  var g=$("progGallery"); g.innerHTML="";
  if(!state.progPhotos.length){ g.innerHTML='<p class="empty" style="grid-column:1/-1">Ajoute une photo régulièrement pour voir ton évolution 📸</p>'; return; }
  state.progPhotos.slice().reverse().forEach(function(p){
    var el=document.createElement("div"); el.className="pg";
    el.innerHTML='<img src="'+p.data+'"/><small>'+new Date(p.date).toLocaleDateString("fr-FR",{day:"2-digit",month:"short"})+'</small>';
    el.onclick=function(){ openViewer(p.data, new Date(p.date).toLocaleDateString("fr-FR"), function(){ state.progPhotos=state.progPhotos.filter(function(x){return x.id!==p.id;}); save(); closeViewer(); renderProgGallery(); }); };
    g.appendChild(el);
  });
}
$("addProgPhoto").onclick=function(){ $("progPhotoFile").value=""; $("progPhotoFile").click(); };
$("progPhotoFile").onchange=function(e){
  var f=e.target.files&&e.target.files[0]; if(!f)return;
  downscale(f,900,function(data){ state.progPhotos.push({id:uid(),data:data,date:Date.now()}); save(); renderProgGallery(); toast("Photo ajoutée 📸"); });
};

/* ----- Profil ----- */
function renderProfil(){
  var acc=state.account||{pseudo:"toi",avatar:"😎"};
  $("pAvatar").textContent=acc.avatar; $("pPseudo").textContent=acc.pseudo;
  var sc=state.analysis&&state.analysis.scoreGlobal;
  $("pLevel").textContent = sc? ("Niveau : "+levelFromScore(sc)+" · "+sc+"/10") : "Niveau non évalué";
  $("pSince").textContent = acc.createdAt? ("Membre depuis le "+new Date(acc.createdAt).toLocaleDateString("fr-FR")) : "";

  // compte cloud
  renderAccount();
  // clé IA
  refreshKeyUI();
  // avatars
  var wrap=$("pAvatars"); if(!wrap.childElementCount){
    AVATARS.forEach(function(a){
      var b=document.createElement("button"); b.textContent=a;
      b.onclick=function(){ state.account.avatar=a; save(); qsa("button",wrap).forEach(function(x){x.classList.remove("active");}); b.classList.add("active"); renderTopbar(); renderProfil(); };
      wrap.appendChild(b);
    });
  }
  qsa("button",wrap).forEach(function(b){ b.classList.toggle("active", b.textContent===acc.avatar); });
  // theme seg
  qsa("#themeSeg button").forEach(function(b){ b.classList.toggle("active", b.getAttribute("data-theme")===(state.theme||"auto")); });
  // reminders
  renderReminders();
  renderNotifState();
}
function refreshKeyUI(){
  var has=!!localStorage.getItem(KEY_GEMINI);
  $("aiKeyBlock").hidden=has; $("aiKeyReady").hidden=!has; $("aiKeyTest").hidden=!has;
  if(!has) $("aiKeyMsg").textContent="";
}
function mapGeminiError(err){
  var s=err&&err.status, m=((err&&err.message)||"").toLowerCase();
  if(!s && /failed to fetch|networkerror|load failed/.test(m)) return "❌ Impossible de joindre Google. Vérifie ta connexion (Wi-Fi/4G) ou essaie un autre navigateur. Certains bloqueurs de pub empêchent l'appel.";
  if(/location is not supported|user location|not available in your country/.test(m)) return "❌ Gemini n'est pas encore disponible dans ta région avec ce compte. Il faut un compte Google d'un pays supporté (ou un VPN).";
  if(s===400 && /api key not valid|api_key_invalid|invalid api key|api key expired/.test(m)) return "❌ Clé invalide. Recopie-la en entier, sans espace, depuis aistudio.google.com/apikey.";
  if(s===403 && /(referer|referrer|application|ip|android|ios).*(restrict|blocked)|requests from referer/.test(m)) return "❌ Ta clé a des restrictions. Recrée-la SANS restriction d'application sur aistudio.google.com/apikey.";
  if(s===403 && /disabled|has not been used|not been enabled|activate|permission_denied|consumer/.test(m)) return "❌ L'API Gemini n'est pas activée pour cette clé. Génère la clé directement sur aistudio.google.com/apikey (pas via un projet Google Cloud).";
  if(TRANSIENT.indexOf(s)>=0 || /high demand|overloaded|unavailable|try again later|experiencing/.test(m)) return "⏳ Ta clé marche ✅ — c'est juste le serveur de Google qui est surchargé en ce moment (pic de demande). Attends 30 s–1 min et relance l'analyse.";
  if(s===429 || /quota|resource_exhausted|rate limit/.test(m)) return "⏳ Quota atteint pour le moment. Attends quelques minutes puis réessaie.";
  if(s===404) return "❌ Aucun modèle compatible trouvé pour cette clé. Réessaie, ou recrée une clé sur aistudio.google.com/apikey.";
  if(s===400) return "❌ Requête refusée (400). Souvent une clé mal copiée : recopie-la depuis aistudio.google.com/apikey.";
  return "❌ Erreur "+(s||"réseau")+(err&&err.message?" : "+err.message:"")+". Réessaie ou recrée ta clé.";
}
$("aiKeyTest").onclick=function(){
  var key=localStorage.getItem(KEY_GEMINI); if(!key){ toast("Ajoute ta clé d'abord"); return; }
  var btn=this, msg=$("aiKeyMsg");
  btn.disabled=true; btn.textContent="⏳ Test en cours…"; msg.style.color="var(--muted)"; msg.textContent="Connexion à Google…";
  var body={contents:[{parts:[{text:"Réponds uniquement par ce JSON exact: {\"ok\":true}"}]}],generationConfig:{temperature:0,responseMimeType:"application/json"}};
  var cached=localStorage.getItem(KEY_MODEL);
  var chain=cached?[cached].concat(MODELS.filter(function(m){return m!==cached;})):MODELS.slice();
  tryModels(chain,key,body).then(function(){
    msg.style.color="var(--ok)";
    var mdl=localStorage.getItem(KEY_MODEL)||"gemini";
    msg.textContent="✅ Ça marche ! Clé valide ("+mdl+"). Tu peux lancer l'analyse de tes photos.";
  }).catch(function(err){
    console.warn("test clé:",err);
    msg.style.color="var(--danger)"; msg.textContent=mapGeminiError(err);
  }).then(function(){ btn.disabled=false; btn.textContent="🧪 Tester ma clé IA"; });
};
$("aiKeySave").onclick=function(){
  var v=($("aiKeyInput").value||"").trim();
  if(v.length<10){ toast("Clé invalide"); return; }
  localStorage.setItem(KEY_GEMINI,v); localStorage.removeItem(KEY_MODEL);
  $("aiKeyInput").value=""; refreshKeyUI(); toast("Clé IA enregistrée ✅");
};
$("aiKeyChange").onclick=function(){ localStorage.removeItem(KEY_GEMINI); refreshKeyUI(); };
qsa("#themeSeg button").forEach(function(b){ b.onclick=function(){ state.theme=b.getAttribute("data-theme"); save(); applyTheme(); renderProfil(); }; });
$("redoQuiz").onclick=function(){ state.stage="quiz"; save(); showStage(); };

/* ----- Export / import / reset ----- */
$("exportBtn").onclick=function(){
  var data=JSON.stringify(state);
  var blob=new Blob([data],{type:"application/json"});
  var url=URL.createObjectURL(blob);
  var a=document.createElement("a"); a.href=url; a.download="mogup-sauvegarde.json"; a.click();
  setTimeout(function(){URL.revokeObjectURL(url);},1000); toast("Sauvegarde exportée 💾");
};
$("importBtn").onclick=function(){ $("importFile").value=""; $("importFile").click(); };
$("importFile").onchange=function(e){
  var f=e.target.files&&e.target.files[0]; if(!f)return;
  var r=new FileReader(); r.onload=function(){ try{ var s=JSON.parse(r.result); if(s&&typeof s==="object"){ state=s; var b=blankState(); for(var k in b){ if(!(k in state)) state[k]=b[k]; } save(); showStage(); toast("Données importées ✅"); } }catch(err){ toast("Fichier invalide"); } };
  r.readAsText(f);
};
$("resetBtn").onclick=function(){
  if(!confirm("Tout réinitialiser ? Compte, photos et progrès seront effacés (clé IA conservée).")) return;
  state=blankState(); save(); wPicked=AVATARS[0]; showStage(); toast("Réinitialisé");
};

/* ===================================================================
   REPAS / CALORIES
   =================================================================== */
var FOOD_DB=[
  // ===== Fast-food — burgers =====
  {c:"Fast-food",e:"🍔",n:"Cheeseburger",k:300},{c:"Fast-food",e:"🍔",n:"Double cheeseburger",k:440},
  {c:"Fast-food",e:"🍔",n:"Big Mac",k:495},{c:"Fast-food",e:"🍔",n:"Hamburger simple",k:250},
  {c:"Fast-food",e:"🍔",n:"Royal / Quarter Pounder",k:520},{c:"Fast-food",e:"🍔",n:"Whopper",k:630},
  {c:"Fast-food",e:"🍔",n:"Steakhouse / 280",k:650},{c:"Fast-food",e:"🍔",n:"Burger bacon",k:580},
  {c:"Fast-food",e:"🍔",n:"Burger maison",k:500},{c:"Fast-food",e:"🍔",n:"Smash burger",k:480},
  {c:"Fast-food",e:"🍔",n:"Fish burger / Filet-O-Fish",k:390},
  // ===== Fast-food — poulet =====
  {c:"Fast-food",e:"🍗",n:"McChicken / chicken burger",k:400},{c:"Fast-food",e:"🍗",n:"Nuggets (6)",k:270},
  {c:"Fast-food",e:"🍗",n:"Nuggets (9)",k:400},{c:"Fast-food",e:"🍗",n:"Nuggets (20)",k:880},
  {c:"Fast-food",e:"🍗",n:"Tenders / strips (3)",k:380},{c:"Fast-food",e:"🍗",n:"KFC cuisse frite",k:290},
  {c:"Fast-food",e:"🍗",n:"KFC bucket (part)",k:320},{c:"Fast-food",e:"🍗",n:"Poulet pané burger",k:450},
  {c:"Fast-food",e:"🍗",n:"Wings (6)",k:430},{c:"Fast-food",e:"🍗",n:"Tacos poulet",k:900},
  // ===== Fast-food — frites & sides =====
  {c:"Fast-food",e:"🍟",n:"Frites (petites)",k:230},{c:"Fast-food",e:"🍟",n:"Frites (moyennes)",k:340},
  {c:"Fast-food",e:"🍟",n:"Frites (grandes)",k:440},{c:"Fast-food",e:"🍟",n:"Potatoes / wedges",k:320},
  {c:"Fast-food",e:"🧅",n:"Onion rings",k:410},{c:"Fast-food",e:"🥔",n:"Poutine",k:740},
  {c:"Fast-food",e:"🧀",n:"Mozza sticks (4)",k:340},{c:"Fast-food",e:"🥔",n:"Nachos fromage",k:550},
  // ===== Fast-food — tacos / kebab / sandwichs =====
  {c:"Fast-food",e:"🌯",n:"French tacos (1 viande)",k:950},{c:"Fast-food",e:"🌯",n:"French tacos (2 viandes)",k:1250},
  {c:"Fast-food",e:"🥙",n:"Kebab (sandwich)",k:600},{c:"Fast-food",e:"🥙",n:"Kebab assiette + frites",k:900},
  {c:"Fast-food",e:"🥙",n:"Dürüm",k:550},{c:"Fast-food",e:"🧆",n:"Pita falafel",k:500},
  {c:"Fast-food",e:"🌮",n:"Tacos mexicain",k:220},{c:"Fast-food",e:"🌯",n:"Burrito",k:600},
  {c:"Fast-food",e:"🫓",n:"Quesadilla",k:500},{c:"Fast-food",e:"🥪",n:"Panini",k:400},
  {c:"Fast-food",e:"🥪",n:"Croque-monsieur",k:400},{c:"Fast-food",e:"🥖",n:"Sandwich américain + frites",k:900},
  {c:"Fast-food",e:"🥖",n:"Sandwich grec",k:650},{c:"Fast-food",e:"🥖",n:"Sandwich jambon-beurre",k:380},
  {c:"Fast-food",e:"🥪",n:"Wrap poulet",k:450},{c:"Fast-food",e:"🥪",n:"Sandwich thon-mayo",k:420},
  {c:"Fast-food",e:"🌭",n:"Hot-dog",k:290},
  // ===== Fast-food — pizza =====
  {c:"Fast-food",e:"🍕",n:"Pizza margherita (part)",k:270},{c:"Fast-food",e:"🍕",n:"Pizza pepperoni (part)",k:310},
  {c:"Fast-food",e:"🍕",n:"Pizza 4 fromages (part)",k:330},{c:"Fast-food",e:"🍕",n:"Pizza entière (moyenne)",k:1100},
  {c:"Fast-food",e:"🍕",n:"Calzone",k:700},
  // ===== Fast-food — asiatique / autres =====
  {c:"Fast-food",e:"🍣",n:"Sushi maki (6)",k:250},{c:"Fast-food",e:"🍣",n:"California rolls (8)",k:320},
  {c:"Fast-food",e:"🍣",n:"Plateau sushi (12)",k:450},{c:"Fast-food",e:"🍥",n:"Nems (3)",k:220},
  {c:"Fast-food",e:"🍜",n:"Ramen / nouilles (bol)",k:500},{c:"Fast-food",e:"🍜",n:"Pad thaï",k:600},
  {c:"Fast-food",e:"🍚",n:"Riz cantonais",k:500},{c:"Fast-food",e:"🐟",n:"Fish and chips",k:800},
  // ===== Boissons — sodas =====
  {c:"Boissons",e:"🥤",n:"Coca (canette 33cl)",k:140},{c:"Boissons",e:"🥤",n:"Coca (50cl)",k:210},
  {c:"Boissons",e:"🥤",n:"Coca Zéro / light",k:1},{c:"Boissons",e:"🥤",n:"Fanta / Orangina",k:150},
  {c:"Boissons",e:"🥤",n:"Sprite / 7up",k:140},{c:"Boissons",e:"🥤",n:"Ice Tea",k:90},
  {c:"Boissons",e:"🧃",n:"Oasis / jus sucré",k:110},{c:"Boissons",e:"🧃",n:"Jus d'orange (verre)",k:110},
  {c:"Boissons",e:"🥤",n:"Sirop à l'eau",k:70},{c:"Boissons",e:"🧃",n:"Capri-Sun",k:100},
  // ===== Boissons — énergie / chaud =====
  {c:"Boissons",e:"⚡",n:"Red Bull (25cl)",k:115},{c:"Boissons",e:"⚡",n:"Monster (50cl)",k:230},
  {c:"Boissons",e:"☕",n:"Café noir",k:5},{c:"Boissons",e:"☕",n:"Café au lait",k:60},
  {c:"Boissons",e:"☕",n:"Cappuccino",k:120},{c:"Boissons",e:"☕",n:"Latte / macchiato",k:150},
  {c:"Boissons",e:"🍫",n:"Chocolat chaud",k:190},{c:"Boissons",e:"🧋",n:"Bubble tea",k:300},
  // ===== Boissons — lait / shake =====
  {c:"Boissons",e:"🥛",n:"Lait (verre)",k:120},{c:"Boissons",e:"🥤",n:"Milkshake",k:450},
  {c:"Boissons",e:"🍹",n:"Smoothie",k:180},{c:"Boissons",e:"💪",n:"Shaker protéine (eau)",k:130},
  {c:"Boissons",e:"💧",n:"Eau",k:0},{c:"Boissons",e:"💧",n:"Eau pétillante",k:0},
  // ===== Boissons — alcool =====
  {c:"Boissons",e:"🍺",n:"Bière (33cl)",k:140},{c:"Boissons",e:"🍺",n:"Bière pinte (50cl)",k:215},
  {c:"Boissons",e:"🍷",n:"Verre de vin",k:120},{c:"Boissons",e:"🥃",n:"Shot (vodka/whisky)",k:97},
  {c:"Boissons",e:"🍹",n:"Cocktail (mojito…)",k:240},
  // ===== Snacks & sucré =====
  {c:"Snacks & sucré",e:"🍫",n:"Barre chocolatée (Mars/Snickers)",k:250},{c:"Snacks & sucré",e:"🍫",n:"KitKat / Twix",k:210},
  {c:"Snacks & sucré",e:"🍫",n:"Carré de chocolat",k:55},{c:"Snacks & sucré",e:"🥨",n:"Chips (sachet 30g)",k:160},
  {c:"Snacks & sucré",e:"🥨",n:"Chips (grand sachet)",k:290},{c:"Snacks & sucré",e:"🌽",n:"Doritos / tortillas",k:150},
  {c:"Snacks & sucré",e:"🍿",n:"Pop-corn (bol)",k:130},{c:"Snacks & sucré",e:"🍪",n:"Cookies (2)",k:200},
  {c:"Snacks & sucré",e:"🍩",n:"Donut",k:250},{c:"Snacks & sucré",e:"🧁",n:"Muffin",k:400},
  {c:"Snacks & sucré",e:"🥐",n:"Pain au chocolat",k:280},{c:"Snacks & sucré",e:"🧇",n:"Gaufre",k:310},
  {c:"Snacks & sucré",e:"🥞",n:"Crêpe au sucre",k:200},{c:"Snacks & sucré",e:"🍫",n:"Nutella (c. à soupe)",k:100},
  {c:"Snacks & sucré",e:"🍬",n:"Bonbons (poignée)",k:150},{c:"Snacks & sucré",e:"🍭",n:"M&M's / Skittles (sachet)",k:240},
  {c:"Snacks & sucré",e:"🍦",n:"Glace (boule)",k:140},{c:"Snacks & sucré",e:"🍦",n:"Cornet glacé",k:250},
  {c:"Snacks & sucré",e:"🍫",n:"Magnum",k:260},{c:"Snacks & sucré",e:"🍰",n:"Part de gâteau",k:350},
  {c:"Snacks & sucré",e:"🍮",n:"Tiramisu",k:300},{c:"Snacks & sucré",e:"🧀",n:"Cheesecake",k:400},
  {c:"Snacks & sucré",e:"🍫",n:"Brownie",k:230},{c:"Snacks & sucré",e:"🍪",n:"Barre de céréales",k:100},
  {c:"Snacks & sucré",e:"🍪",n:"Galette bretonne (biscuit beurre)",k:60},
  // ===== Petit-déj =====
  {c:"Petit-déj",e:"🥣",n:"Céréales + lait (bol)",k:250},{c:"Petit-déj",e:"🥣",n:"Granola (bol)",k:300},
  {c:"Petit-déj",e:"🍯",n:"Porridge / avoine (bol)",k:220},{c:"Petit-déj",e:"🥛",n:"Yaourt nature",k:100},
  {c:"Petit-déj",e:"🥛",n:"Yaourt grec",k:130},{c:"Petit-déj",e:"🥛",n:"Fromage blanc (bol)",k:90},
  {c:"Petit-déj",e:"🧈",n:"Tartine beurre/confiture",k:180},{c:"Petit-déj",e:"🥐",n:"Croissant",k:230},
  {c:"Petit-déj",e:"🥞",n:"Pancakes (2)",k:260},{c:"Petit-déj",e:"🍞",n:"Pain perdu",k:300},
  {c:"Petit-déj",e:"🥓",n:"Œufs + bacon",k:290},{c:"Petit-déj",e:"🥣",n:"Smoothie bowl",k:350},
  // ===== Protéines =====
  {c:"Protéines",e:"🍗",n:"Blanc de poulet (150g)",k:250},{c:"Protéines",e:"🍗",n:"Poulet (100g)",k:165},
  {c:"Protéines",e:"🥩",n:"Steak de bœuf (150g)",k:375},{c:"Protéines",e:"🍖",n:"Steak haché 15% (100g)",k:220},
  {c:"Protéines",e:"🐟",n:"Saumon (150g)",k:280},{c:"Protéines",e:"🐟",n:"Thon (boîte)",k:130},
  {c:"Protéines",e:"🦐",n:"Crevettes (100g)",k:85},{c:"Protéines",e:"🥚",n:"Œuf",k:78},
  {c:"Protéines",e:"🍳",n:"Omelette (3 œufs)",k:230},{c:"Protéines",e:"🍗",n:"Escalope de dinde",k:150},
  {c:"Protéines",e:"🌭",n:"Merguez / saucisse",k:250},{c:"Protéines",e:"🥓",n:"Lardons (50g)",k:150},
  {c:"Protéines",e:"🍖",n:"Jambon (tranche)",k:50},{c:"Protéines",e:"🧀",n:"Fromage (30g)",k:110},
  {c:"Protéines",e:"🫛",n:"Tofu (100g)",k:120},{c:"Protéines",e:"🥜",n:"Beurre de cacahuète (c. à s.)",k:95},
  // ===== Féculents =====
  {c:"Féculents",e:"🍚",n:"Riz cuit (150g)",k:200},{c:"Féculents",e:"🍝",n:"Pâtes cuites (150g)",k:220},
  {c:"Féculents",e:"🥔",n:"Purée (150g)",k:170},{c:"Féculents",e:"🍠",n:"Patate douce (150g)",k:130},
  {c:"Féculents",e:"🌾",n:"Quinoa / semoule (150g)",k:180},{c:"Féculents",e:"🫘",n:"Lentilles (150g)",k:170},
  {c:"Féculents",e:"🍞",n:"Pain (2 tranches)",k:160},{c:"Féculents",e:"🥖",n:"Baguette (demi)",k:280},
  {c:"Féculents",e:"🫓",n:"Wrap / tortilla",k:150},{c:"Féculents",e:"🥔",n:"Gnocchis (200g)",k:250},
  // ===== Plats =====
  {c:"Plats",e:"🍝",n:"Pâtes bolognaise",k:500},{c:"Plats",e:"🍝",n:"Lasagnes (part)",k:400},
  {c:"Plats",e:"🍛",n:"Poulet-riz",k:450},{c:"Plats",e:"🍛",n:"Curry poulet-riz",k:550},
  {c:"Plats",e:"🍲",n:"Couscous",k:600},{c:"Plats",e:"🫕",n:"Raclette (repas)",k:900},
  {c:"Plats",e:"🥔",n:"Tartiflette",k:800},{c:"Plats",e:"🥧",n:"Quiche (part)",k:350},
  {c:"Plats",e:"🥘",n:"Hachis parmentier",k:400},{c:"Plats",e:"🌶️",n:"Chili con carne",k:400},
  {c:"Plats",e:"🥗",n:"Salade César",k:450},{c:"Plats",e:"🍲",n:"Soupe (bol)",k:120},
  {c:"Plats",e:"🥘",n:"Gratin dauphinois",k:300},
  {c:"Plats",e:"🥞",n:"Galette bretonne (sarrasin, nature)",k:170},
  {c:"Plats",e:"🍳",n:"Galette complète (œuf jambon fromage)",k:420},
  {c:"Plats",e:"🌭",n:"Galette-saucisse",k:350},
  // ===== Légumes =====
  {c:"Légumes",e:"🥗",n:"Salade verte (bol)",k:40},{c:"Légumes",e:"🍅",n:"Tomates (100g)",k:20},
  {c:"Légumes",e:"🥦",n:"Brocoli (100g)",k:35},{c:"Légumes",e:"🥕",n:"Carottes (100g)",k:40},
  {c:"Légumes",e:"🥒",n:"Concombre (100g)",k:15},{c:"Légumes",e:"🫑",n:"Poivron (100g)",k:30},
  {c:"Légumes",e:"🥬",n:"Épinards / haricots verts",k:30},{c:"Légumes",e:"🍄",n:"Champignons (100g)",k:20},
  {c:"Légumes",e:"🥑",n:"Avocat",k:240},{c:"Légumes",e:"🌽",n:"Maïs (100g)",k:95},
  {c:"Légumes",e:"🥔",n:"Pommes de terre (150g)",k:130},{c:"Légumes",e:"🍆",n:"Ratatouille (bol)",k:100},
  // ===== Fruits =====
  {c:"Fruits",e:"🍎",n:"Pomme",k:80},{c:"Fruits",e:"🍌",n:"Banane",k:105},{c:"Fruits",e:"🍊",n:"Orange",k:60},
  {c:"Fruits",e:"🍓",n:"Fraises (100g)",k:35},{c:"Fruits",e:"🍇",n:"Raisin (100g)",k:70},{c:"Fruits",e:"🥝",n:"Kiwi",k:45},
  {c:"Fruits",e:"🥭",n:"Mangue",k:100},{c:"Fruits",e:"🍍",n:"Ananas (100g)",k:50},{c:"Fruits",e:"🍉",n:"Pastèque (part)",k:90},
  {c:"Fruits",e:"🍐",n:"Poire",k:100},{c:"Fruits",e:"🍑",n:"Pêche",k:60},{c:"Fruits",e:"🫐",n:"Myrtilles (100g)",k:60},
  {c:"Fruits",e:"🍈",n:"Melon (part)",k:60},{c:"Fruits",e:"🥥",n:"Dattes (3)",k:70}
];
var NUTRI_SYSTEM="Tu es un nutritionniste assistant. On te décrit un repas en français. "
 +"Estime les calories de CHAQUE aliment/boisson cité (portions standards), de façon réaliste. "
 +"Réponds UNIQUEMENT en JSON valide : {\"items\":[{\"emoji\":\"🍔\",\"nom\":\"Cheeseburger\",\"kcal\":300}],\"total\":number}. "
 +"Un emoji pertinent par item. Pas de texte autour.";

function calEatenToday(){ var log=(state.nutrition.log[todayISO()])||[]; return log.reduce(function(s,i){return s+(Number(i.kcal)||0);},0); }
function renderRepas(){
  var nut=state.nutrition, target=nut.target;
  var eaten=calEatenToday();
  $("calEaten").textContent=eaten;
  if(target){
    $("calTarget").textContent=target;
    $("calTargetWrap").style.visibility="visible";
    var pct=Math.min(100,Math.round(eaten/target*100));
    var bar=$("calBar"); bar.style.width=pct+"%"; bar.classList.toggle("over",eaten>target);
    var rem=target-eaten;
    $("calRemain").textContent = rem>=0 ? ("Il te reste "+rem+" kcal aujourd'hui") : ("Dépassement de "+(-rem)+" kcal");
  } else {
    $("calTarget").textContent="—"; $("calBar").style.width="0";
    $("calRemain").textContent="Définis ton objectif calorique ci-dessous 👇";
  }
  renderFoodLog();
  renderWeekNutri();
}
function renderFoodLog(){
  var box=$("foodLog"); box.innerHTML="";
  var log=(state.nutrition.log[todayISO()])||[];
  if(!log.length){ box.innerHTML='<p class="empty">Rien pour l\'instant. Tape « + Ajouter » pour noter ton repas 🍽️</p>'; return; }
  log.forEach(function(it){
    var el=document.createElement("div"); el.className="food-item";
    el.innerHTML='<span class="fi-emoji">'+esc(it.emoji||"🍽️")+'</span><div class="fi-body"><b>'+esc(it.nom)+'</b></div><span class="fi-kcal">'+(Number(it.kcal)||0)+' kcal</span><button class="fi-del" aria-label="Supprimer">✕</button>';
    el.querySelector(".fi-del").onclick=function(){ removeFood(it.id); };
    box.appendChild(el);
  });
}
function addFood(item){
  var d=todayISO();
  if(!state.nutrition.log[d]) state.nutrition.log[d]=[];
  state.nutrition.log[d].push({id:uid(),emoji:item.e||item.emoji||"🍽️",nom:item.n||item.nom,kcal:Math.round(Number(item.k!=null?item.k:item.kcal)||0)});
  save(); renderRepas();
}
function removeFood(id){
  var d=todayISO(); if(!state.nutrition.log[d])return;
  state.nutrition.log[d]=state.nutrition.log[d].filter(function(x){return x.id!==id;});
  save(); renderRepas();
}
function renderWeekNutri(){
  var box=$("weekNutri"); var t=todayISO(); var target=state.nutrition.target;
  var totals=[], loggedDays=0, weekTotal=0;
  for(var i=0;i<7;i++){ var day=isoShift(t,-i); var log=state.nutrition.log[day]||[]; var s=log.reduce(function(a,b){return a+(Number(b.kcal)||0);},0); if(log.length){loggedDays++; weekTotal+=s; totals.push(s);} }
  if(!loggedDays){ box.innerHTML='<div class="nutri-sum"><p class="empty" style="padding:6px">Note tes repas quelques jours pour voir ton bilan hebdo 📈</p></div>'; return; }
  var avg=Math.round(weekTotal/loggedDays);
  var html='<div class="nutri-sum">'
    +'<div class="ns-row"><span>Total sur '+loggedDays+' jour'+(loggedDays>1?'s':'')+'</span><b>'+weekTotal+' kcal</b></div>'
    +'<div class="ns-row"><span>Moyenne par jour</span><b>'+avg+' kcal</b></div>';
  if(target){
    var diff=avg-target;
    html+='<div class="ns-row"><span>Ton objectif / jour</span><b>'+target+' kcal</b></div>'
      +'<div class="ns-row"><span>Écart moyen</span><b style="color:'+(diff>50?'var(--danger)':diff<-50?'var(--ok)':'var(--txt)')+'">'+(diff>0?'+':'')+diff+' kcal</b></div>';
    var advice;
    if(diff>50){ var kg=(diff*7/7700).toFixed(2); advice="🔻 Tu manges ~<b>"+diff+" kcal de trop par jour</b> (≈ "+kg+" kg/semaine). Pour t'équilibrer, enlève à peu près ça : par ex. une boisson sucrée (~140), une portion de frites (~340) ou un snack sucré (~230)."; }
    else if(diff<-50){ advice="✅ Tu es en <b>déficit de "+(-diff)+" kcal/jour</b>"+(state.nutrition.profile&&state.nutrition.profile.but==="perdre"?" — parfait pour sécher, continue comme ça 💪":". Vérifie que tu manges assez si ce n'est pas voulu."); }
    else { advice="👌 Tu es pile dans ton objectif. Régularité = résultats."; }
    html+='<div class="nutri-advice">'+advice+'</div>';
  } else {
    html+='<div class="nutri-advice">Règle ton objectif calorique pour savoir combien enlever ou ajouter 👇</div>';
  }
  html+='</div>';
  box.innerHTML=html;
}
function ageFromRange(r){ return ({"Moins de 16":15,"16–20":18,"21–25":23,"26–30":28,"30+":35})[r]||25; }
function computeCalTarget(poids,taille,but){
  var a=state.onboarding.answers||{};
  var age=ageFromRange(a.age); var sexe=a.sexe||"";
  var bmr=10*poids+6.25*(taille||170)-5*age;
  bmr += sexe==="Homme"?5 : sexe==="Femme"?-161 : -78;
  var act=({"Jamais":1.3,"1–2× / semaine":1.45,"3–4× / semaine":1.6,"5×+ / semaine":1.75})[a.sport]||1.4;
  var tdee=bmr*act;
  if(but==="perdre") tdee-=400; else if(but==="prendre") tdee+=300;
  return Math.max(1200,Math.round(tdee/10)*10);
}

/* --- Events repas / recherche --- */
var FOOD_CATS=(function(){ var seen={},out=["Tous"]; FOOD_DB.forEach(function(f){ if(!seen[f.c]){seen[f.c]=1;out.push(f.c);} }); return out; })();
var CAT_EMOJI={"Tous":"🍽️","Fast-food":"🍔","Boissons":"🥤","Snacks & sucré":"🍫","Petit-déj":"🥣","Protéines":"🍗","Féculents":"🍚","Plats":"🍲","Légumes":"🥗","Fruits":"🍎"};
var foodCat="Tous";
function openFoodSearch(){
  foodCat="Tous"; $("foodSearch").value=""; $("foodAI").value="";
  $("foodAIPanel").hidden=true; $("foodClear").hidden=true;
  renderFoodCats(); renderFoodResults(); openSheet("foodModal");
  setTimeout(function(){ try{$("foodSearch").focus();}catch(e){} },250);
}
$("addFoodBtn").onclick=openFoodSearch;
$("foodDone").onclick=function(){ closeSheet("foodModal"); };
$("foodClear").onclick=function(){ $("foodSearch").value=""; $("foodClear").hidden=true; renderFoodResults(); $("foodSearch").focus(); };
$("foodSearch").oninput=function(){ $("foodClear").hidden=!this.value; renderFoodResults(); };
$("foodAIToggle").onclick=function(){ var p=$("foodAIPanel"); p.hidden=!p.hidden; if(!p.hidden) $("foodAI").focus(); };
function renderFoodCats(){
  var box=$("foodCats"); box.innerHTML="";
  FOOD_CATS.forEach(function(c){
    var b=document.createElement("button"); b.className=(c===foodCat?"active":"");
    b.textContent=(CAT_EMOJI[c]||"🍴")+" "+c;
    b.onclick=function(){ foodCat=c; renderFoodCats(); renderFoodResults(); $("foodResults").scrollTop=0; };
    box.appendChild(b);
  });
}
function renderFoodResults(){
  var q=($("foodSearch").value||"").trim().toLowerCase();
  var box=$("foodResults"); box.innerHTML="";
  var list=FOOD_DB.filter(function(f){
    if(foodCat!=="Tous" && f.c!==foodCat) return false;
    if(q && f.n.toLowerCase().indexOf(q)<0 && f.c.toLowerCase().indexOf(q)<0) return false;
    return true;
  });
  if(!list.length){ box.innerHTML='<p class="empty">Aucun résultat 🤔<br>Essaie un autre mot, ou « Décris ton repas à l\'IA » en bas.</p>'; return; }
  var showCat=(foodCat==="Tous"), lastCat=null;
  list.forEach(function(f){
    if(showCat && f.c!==lastCat){ lastCat=f.c; var h=document.createElement("div"); h.className="fr-cat"; h.textContent=(CAT_EMOJI[f.c]||"")+" "+f.c; box.appendChild(h); }
    var b=document.createElement("button");
    b.innerHTML='<span>'+esc(f.e)+'</span>'+esc(f.n)+'<span class="fr-k">'+f.k+' kcal</span>';
    b.onclick=function(){ addFood(f); toast("Ajouté : "+f.n+" (+"+f.k+" kcal)"); };
    box.appendChild(b);
  });
}
$("foodAIBtn").onclick=function(){
  var txt=($("foodAI").value||"").trim();
  if(txt.length<3){ toast("Décris ton repas d'abord"); return; }
  var key=localStorage.getItem(KEY_GEMINI);
  if(!key){ toast("Ajoute ta clé IA (Profil) ou utilise la liste 👇"); return; }
  var btn=$("foodAIBtn"); btn.disabled=true; btn.textContent="⏳ Calcul…";
  nutriEstimate(txt).then(function(res){
    var items=(res&&res.items)||[];
    if(!items.length){ toast("Rien reconnu, réessaie"); return; }
    items.forEach(function(it){ addFood({e:it.emoji,n:it.nom,k:it.kcal}); });
    var tot=items.reduce(function(a,b){return a+(Number(b.kcal)||0);},0);
    toast("+"+items.length+" aliments · "+tot+" kcal ✨");
    $("foodAI").value="";
  }).catch(function(err){ console.warn(err); toast("IA indisponible — utilise la liste"); })
  .then(function(){ btn.disabled=false; btn.textContent="✨ Estimer les calories"; });
};
function nutriEstimate(txt){
  var key=localStorage.getItem(KEY_GEMINI);
  var body={contents:[{parts:[{text:"Repas : "+txt}]}],systemInstruction:{parts:[{text:NUTRI_SYSTEM}]},
    generationConfig:{temperature:0.3,responseMimeType:"application/json"}};
  var cached=localStorage.getItem(KEY_MODEL);
  var chain=cached?[cached].concat(MODELS.filter(function(m){return m!==cached;})):MODELS.slice();
  return tryModels(chain,key,body);
}

$("setCalBtn").onclick=openCalModal;
function openCalModal(){
  var p=state.nutrition.profile||{};
  $("calPoids").value=p.poids||""; $("calTaille").value=p.taille||"";
  var but=p.but||"maintenir";
  qsa("#calBut button").forEach(function(b){ b.classList.toggle("active",b.getAttribute("data-but")===but); });
  openSheet("calModal");
}
qsa("#calBut button").forEach(function(b){ b.onclick=function(){ qsa("#calBut button").forEach(function(x){x.classList.remove("active");}); b.classList.add("active"); }; });
$("calCancel").onclick=function(){ closeSheet("calModal"); };
$("calSave").onclick=function(){
  var poids=parseFloat($("calPoids").value), taille=parseFloat($("calTaille").value);
  if(!poids||poids<25||poids>350){ toast("Entre un poids valide"); return; }
  var activeBut=qsa("#calBut button").filter(function(b){return b.classList.contains("active");})[0];
  var but=activeBut?activeBut.getAttribute("data-but"):"maintenir";
  var target=computeCalTarget(poids,taille||170,but);
  state.nutrition.profile={poids:poids,taille:taille||null,but:but};
  state.nutrition.target=target;
  save(); closeSheet("calModal"); renderRepas();
  toast("Objectif : "+target+" kcal/jour 🎯");
};

/* ===================================================================
   RAPPELS / NOTIFICATIONS
   =================================================================== */
/* ===================================================================
   COMPTE (email) + SAUVEGARDE CLOUD
   =================================================================== */
var KEY_TOKEN="mogup.token", KEY_EMAIL="mogup.email", KEY_SYNCAT="mogup.syncAt";
function authToken(){ return localStorage.getItem(KEY_TOKEN)||""; }
function authEmail(){ return localStorage.getItem(KEY_EMAIL)||""; }
function isLogged(){ return !!authToken(); }
function authServer(){ return pushServer(); } // même Worker Cloudflare
function authPost(path,body){
  var srv=authServer(); if(!srv) return Promise.reject(new Error("no-server"));
  return fetch(srv+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body||{})})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ return {ok:r.ok,status:r.status,j:j}; }); });
}
function authErrFR(code){ var m={email_invalide:"Adresse email invalide.",mdp_court:"Mot de passe trop court (6 caractères minimum).",email_existe:"Un compte existe déjà avec cet email — connecte-toi.",identifiants:"Email ou mot de passe incorrect.",champs_manquants:"Remplis l'email et le mot de passe.",session:"Session expirée, reconnecte-toi."}; return m[code]||"Une erreur est survenue. Vérifie ta connexion / ton serveur."; }
function doSignup(email,password){ return authPost("/auth/signup",{email:email,password:password}).then(function(r){ if(r.ok&&r.j.token){ localStorage.setItem(KEY_TOKEN,r.j.token); localStorage.setItem(KEY_EMAIL,r.j.email); return {ok:true}; } return {ok:false,msg:authErrFR(r.j&&r.j.error)}; }); }
function doLogin(email,password){ return authPost("/auth/login",{email:email,password:password}).then(function(r){ if(r.ok&&r.j.token){ localStorage.setItem(KEY_TOKEN,r.j.token); localStorage.setItem(KEY_EMAIL,r.j.email); return {ok:true}; } return {ok:false,msg:authErrFR(r.j&&r.j.error)}; }); }
function doLogout(){ var t=authToken(); localStorage.removeItem(KEY_TOKEN); localStorage.removeItem(KEY_EMAIL); localStorage.removeItem(KEY_SYNCAT); if(t) authPost("/auth/logout",{token:t}).catch(function(){}); }

// Récupère les données du cloud si elles sont plus récentes que le local
function cloudPull(){
  if(!isLogged()||!authServer()) return Promise.resolve({status:"nologin"});
  return authPost("/data/get",{token:authToken()}).then(function(r){
    if(r.status===401){ doLogout(); return {status:"session"}; }
    if(!r.ok) return {status:"error"};
    var sv=r.j||{}, localAt=Number(localStorage.getItem(KEY_SYNCAT)||0);
    if(sv.data && sv.updatedAt && sv.updatedAt>localAt){
      try{
        var s=sv.data;
        if(s&&typeof s==="object"){
          var b=blankState(); for(var k in b){ if(!(k in s)) s[k]=b[k]; }
          state=s;
          localStorage.setItem(STORE_KEY,JSON.stringify(state));
          localStorage.setItem(KEY_SYNCAT,String(sv.updatedAt));
          return {status:"pulled"};
        }
      }catch(e){}
      return {status:"error"};
    }
    // local à jour ou plus récent → on pousse le local pour aligner
    if(!sv.data || (sv.updatedAt||0)<localAt) cloudPush(true);
    return {status:"uptodate"};
  }).catch(function(){ return {status:"error"}; });
}
// Envoie l'état local au cloud (débounce)
var syncing=false, syncT=null;
function cloudPush(now){
  if(!isLogged()||!authServer()) return;
  clearTimeout(syncT);
  syncT=setTimeout(function(){
    if(syncing) return; syncing=true;
    var at=Date.now();
    authPost("/data/put",{token:authToken(),data:state,updatedAt:at}).then(function(r){
      if(r.ok){ localStorage.setItem(KEY_SYNCAT,String(r.j.updatedAt||at)); if(typeof renderAccount==="function"&&!$("app").hidden) renderAccount(); }
      else if(r.status===401){ doLogout(); if(typeof renderAccount==="function") renderAccount(); }
    }).catch(function(){}).then(function(){ syncing=false; });
  }, now?0:2500);
}
function syncLabel(){ var at=Number(localStorage.getItem(KEY_SYNCAT)||0); if(!at) return "pas encore sauvegardé"; return "sauvegardé "+new Date(at).toLocaleString("fr-FR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}); }

// Rendu de la carte Compte (Profil)
var accountMode="signup"; // ou "login"
function renderAccount(){
  var box=$("accountCard"); if(!box) return;
  if(isLogged()){
    box.innerHTML='<div class="acc-logged"><span class="acc-ava">☁️</span><div class="acc-info"><b>'+esc(authEmail())+'</b>'
      +'<p class="muted small" id="accSync">✅ Synchronisé · '+esc(syncLabel())+'</p></div></div>'
      +'<div class="backup-row" style="margin-top:12px"><button class="btn-chip" id="accSyncNow">☁️ Sauvegarder</button>'
      +'<button class="btn-chip" id="accLogout">Se déconnecter</button></div>'
      +'<p class="muted small" style="margin-top:10px">Tes données (profil, analyses, repas, photos) sont sauvegardées sur ton serveur privé et te suivent sur tes autres appareils.</p>';
    $("accSyncNow").onclick=function(){ cloudPush(true); toast("Sauvegarde en cours ☁️"); };
    $("accLogout").onclick=function(){ if(confirm("Se déconnecter ? Tes données restent sur cet appareil.")){ doLogout(); renderAccount(); toast("Déconnecté"); } };
    return;
  }
  if(!authServer()){
    box.innerHTML='<p class="muted small" style="margin:0">Pour créer un compte cloud (et retrouver ton glow-up sur tous tes appareils), configure d\'abord ton serveur dans la section <b>Notifications → ⚙️ Serveur</b> ci-dessous. En attendant, tout fonctionne en local sur ce téléphone 👍</p>';
    return;
  }
  var isLogin=accountMode==="login";
  box.innerHTML='<p class="muted small" style="margin:0 0 10px">'+(isLogin?"Connecte-toi pour retrouver ton compte.":"Crée ton compte pour sauvegarder et synchroniser tes données.")+'</p>'
    +'<label class="lbl">Email</label><input type="email" id="accEmail" placeholder="toi@exemple.com" autocomplete="email" inputmode="email" />'
    +'<label class="lbl">Mot de passe</label><input type="password" id="accPass" placeholder="6 caractères min" autocomplete="'+(isLogin?"current-password":"new-password")+'" />'
    +'<p id="accMsg" class="small" style="margin:8px 0 0;line-height:1.5"></p>'
    +'<button class="btn-glow full" id="accSubmit" style="margin-top:10px">'+(isLogin?"Me connecter":"Créer mon compte")+'</button>'
    +'<button class="link-btn" id="accToggle" style="margin-top:8px">'+(isLogin?"Pas encore de compte ? Créer":"J'ai déjà un compte · Me connecter")+'</button>';
  $("accToggle").onclick=function(){ accountMode=isLogin?"signup":"login"; renderAccount(); };
  $("accSubmit").onclick=function(){
    var em=($("accEmail").value||"").trim(), pw=$("accPass").value||"", msg=$("accMsg"), btn=$("accSubmit");
    if(!em||!pw){ msg.textContent="Remplis l'email et le mot de passe."; return; }
    btn.disabled=true; msg.textContent=isLogin?"Connexion…":"Création du compte…";
    var fn=isLogin?doLogin:doSignup;
    fn(em,pw).then(function(res){
      if(!res.ok){ btn.disabled=false; msg.textContent="⚠️ "+res.msg; return; }
      msg.textContent="Synchronisation…";
      cloudPull().then(function(p){
        toast(isLogin?"Connecté ✅":"Compte créé ✅");
        if(p&&p.status==="pulled"){ renderApp(); switchTab("profil"); }
        else { renderAccount(); renderTopbar(); }
      });
    }).catch(function(err){ btn.disabled=false; msg.textContent="⚠️ "+(err&&err.message==="no-server"?"serveur non configuré.":"connexion impossible."); });
  };
}

/* ---- Notifications push (même app fermée, via serveur Cloudflare) ---- */
var PUSH_VAPID="BGpwK7ROowWilbJs51Vk7B8yI2LJH-MXE7fw6CQPgnBThssfrGsSvOMy4j-RikGwELWJMC00cNEghVMNfUWUI00";
function pushServer(){ return (localStorage.getItem("mogup.pushurl")||"").replace(/\/+$/,""); }
function pushSupported(){ return ("serviceWorker" in navigator)&&("PushManager" in window)&&("Notification" in window); }
function isIOS(){ return /iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1); }
function isStandalone(){ return window.navigator.standalone===true||(window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches); }
function urlB64ToUint8(b64){ var pad="=".repeat((4-b64.length%4)%4); var s=(b64+pad).replace(/-/g,"+").replace(/_/g,"/"); var raw=atob(s); var u8=new Uint8Array(raw.length); for(var i=0;i<raw.length;i++) u8[i]=raw.charCodeAt(i); return u8; }
function remindersPayload(){ return (state.reminders||[]).map(function(r){ var p=(r.time||"20:00").split(":"); return {h:parseInt(p[0],10)||0,m:parseInt(p[1],10)||0}; }); }
function tzOffset(){ return -new Date().getTimezoneOffset(); }
function getPushSub(){ if(!pushSupported()) return Promise.resolve(null); return navigator.serviceWorker.ready.then(function(reg){ return reg.pushManager.getSubscription(); }); }
function postPush(path,body){ var srv=pushServer(); if(!srv) return Promise.reject(new Error("no-server")); return fetch(srv+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}).then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ return {ok:r.ok,status:r.status,j:j}; }); }); }
function syncPush(){ if(!pushServer()) return; getPushSub().then(function(sub){ if(!sub) return; postPush("/subscribe",{subscription:sub.toJSON(),reminders:remindersPayload(),offset:tzOffset()}).catch(function(){}); }); }
function renderNotifState(){
  var el=$("notifState"), en=$("enableNotif"), test=$("pushTest");
  if(!pushSupported()){ el.textContent="Notifications non supportées sur ce navigateur."; en.style.display="none"; if(test)test.hidden=true; return; }
  if($("iosInstall")) $("iosInstall").hidden=!(isIOS()&&!isStandalone());
  getPushSub().then(function(sub){
    var subscribed=!!sub&&Notification.permission==="granted";
    if(subscribed){
      el.textContent="Notifications activées ✅ — rappels même app fermée. Zappe un jour = flamme perdue 🔥";
      en.style.display="none"; if(test)test.hidden=false; syncPush();
    } else if(Notification.permission==="denied"){
      el.textContent="Notifications bloquées. Autorise-les dans les réglages de ton téléphone.";
      en.style.display=""; if(test)test.hidden=true;
    } else {
      el.textContent="Active les notifications pour tes rappels quotidiens, même quand l'app est fermée.";
      en.style.display=""; if(test)test.hidden=true;
    }
  }).catch(function(){});
}
function enablePush(){
  var msg=$("pushMsg");
  if(!pushSupported()){ msg.textContent="Ton navigateur ne gère pas les notifications push."; return; }
  if(isIOS()&&!isStandalone()){ $("iosInstall").hidden=false; msg.textContent="👆 Ajoute d'abord Mogup à ton écran d'accueil (étapes ci-dessus), puis rouvre l'app depuis l'icône."; return; }
  if(!pushServer()){ $("pushCfg").hidden=false; $("pushUrl").value=""; msg.textContent="⚙️ Colle d'abord l'adresse de ton serveur de notifications (section avancée juste en dessous)."; return; }
  msg.textContent="Autorisation en cours…";
  Notification.requestPermission().then(function(p){
    if(p!=="granted"){ msg.textContent="Notifications refusées. Autorise-les dans les réglages de ton téléphone pour recevoir tes rappels."; renderNotifState(); return; }
    navigator.serviceWorker.ready.then(function(reg){
      return reg.pushManager.getSubscription().then(function(s){ return s||reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlB64ToUint8(PUSH_VAPID)}); });
    }).then(function(sub){
      return postPush("/subscribe",{subscription:sub.toJSON(),reminders:remindersPayload(),offset:tzOffset()});
    }).then(function(res){
      if(res&&res.ok){ msg.innerHTML="✅ Notifications activées ! Tu les recevras même app fermée. Teste avec le bouton ci-dessous."; }
      else { msg.textContent="Abonnement OK mais le serveur a répondu "+(res&&res.status)+". Vérifie l'adresse du serveur et les clés VAPID."; }
      renderNotifState();
    }).catch(function(err){
      msg.textContent="Oups : "+((err&&err.message==="no-server")?"adresse du serveur manquante.":(err&&err.message)||"erreur d'abonnement.");
      renderNotifState();
    });
  });
}
function testPush(){
  var msg=$("pushMsg"); msg.textContent="Envoi de la notif test…";
  getPushSub().then(function(sub){
    if(!sub){ msg.textContent="Active d'abord les notifications."; return; }
    return postPush("/test",{endpoint:sub.endpoint}).then(function(res){
      msg.textContent=(res&&res.ok)?"📨 Notif test envoyée ! Elle devrait arriver dans quelques secondes (ferme l'app pour bien voir).":"Le serveur a répondu "+(res&&res.status)+". Vérifie les clés VAPID dans Cloudflare.";
    });
  }).catch(function(err){ msg.textContent="Erreur : "+((err&&err.message==="no-server")?"adresse du serveur manquante.":(err&&err.message)||""); });
}
$("enableNotif").onclick=enablePush;
if($("pushTest")) $("pushTest").onclick=testPush;
if($("pushCfgToggle")) $("pushCfgToggle").onclick=function(){ var c=$("pushCfg"); c.hidden=!c.hidden; if(!c.hidden) $("pushUrl").value=pushServer(); };
if($("pushUrlSave")) $("pushUrlSave").onclick=function(){ var v=($("pushUrl").value||"").trim(); if(v&&!/^https:\/\//i.test(v)){ $("pushMsg").textContent="L'adresse doit commencer par https://"; return; } localStorage.setItem("mogup.pushurl",v); $("pushMsg").textContent=v?"Serveur enregistré ✅ — tu peux activer les notifications.":"Adresse effacée."; };
function renderReminders(){
  var box=$("reminderRows"); box.innerHTML="";
  (state.reminders||[]).forEach(function(r){
    var el=document.createElement("div"); el.className="rr";
    el.innerHTML='<b>'+esc(r.label)+'</b><span class="rr-time">'+esc(r.time)+'</span><button aria-label="Supprimer">✕</button>';
    el.querySelector("button").onclick=function(){ state.reminders=state.reminders.filter(function(x){return x.id!==r.id;}); save(); renderReminders(); syncPush(); };
    box.appendChild(el);
  });
}
$("addReminder").onclick=function(){ $("remLabel").value=""; $("remTime").value="20:00"; openSheet("reminderModal"); };
$("remCancel").onclick=function(){ closeSheet("reminderModal"); };
$("remSave").onclick=function(){
  var label=($("remLabel").value||"").trim()||"Rappel glow-up";
  var time=$("remTime").value||"20:00";
  state.reminders.push({id:uid(),label:label,time:time}); save(); renderReminders(); closeSheet("reminderModal"); syncPush();
  toast("Rappel ajouté 🔔");
};
var reminderLoop=null, firedToday={};
function startReminderLoop(){
  if(reminderLoop) return;
  reminderLoop=setInterval(function(){
    if(!("Notification" in window)||Notification.permission!=="granted") return;
    var now=new Date(); var hhmm=String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0");
    var day=todayISO();
    (state.reminders||[]).forEach(function(r){
      var key=day+"|"+r.id;
      if(r.time===hhmm && !firedToday[key]){ firedToday[key]=true; try{ new Notification("Mogup 🔥",{body:r.label+" — n'oublie pas, garde ta flamme !"}); }catch(e){} }
    });
  },25000);
}

/* ===================================================================
   COACH IA — CHAT
   =================================================================== */
var CHAT_SUGGESTS=["Quelle coupe pour mon visage ?","Routine peau pour débutant","Comment avoir une mâchoire plus définie ?","Je manque de motivation, aide-moi","Que manger pour un physique sec ?"];
$("openCoach")&&($("openCoach").onclick=openChat);
$("chatClose")&&($("chatClose").onclick=function(){ $("chatScreen").classList.remove("open"); });
$("chatClear")&&($("chatClear").onclick=function(){ state.chat=[]; save(); renderChat(); });
function openChat(){
  $("chatScreen").classList.add("open");
  if(!state.chat||!state.chat.length){
    state.chat=[{role:"ai",text:"Salut "+((state.account&&state.account.pseudo)||"")+" 👋 Je suis ton coach glow-up. Pose-moi une question sur ta peau, tes cheveux, ta mâchoire, le sport, la motivation… je suis là pour ça 💪"}];
  }
  renderChat(); renderChatSuggests();
  setTimeout(function(){ try{$("chatText").focus();}catch(e){} },250);
}
function renderChat(){
  var box=$("chatMsgs"); box.innerHTML="";
  (state.chat||[]).forEach(function(m){
    var b=document.createElement("div"); b.className="bubble "+(m.role==="user"?"user":"ai");
    b.textContent=m.text; box.appendChild(b);
  });
  box.scrollTop=box.scrollHeight;
}
function renderChatSuggests(){
  var box=$("chatSuggests"); box.innerHTML="";
  if(state.chat && state.chat.length>2){ return; } // on cache après le début
  CHAT_SUGGESTS.forEach(function(s){
    var b=document.createElement("button"); b.textContent=s;
    b.onclick=function(){ $("chatText").value=s; sendChat(); };
    box.appendChild(b);
  });
}
$("chatForm")&&($("chatForm").onsubmit=function(e){ e.preventDefault(); sendChat(); });
var chatBusy=false;
function sendChat(){
  if(chatBusy) return;
  var txt=($("chatText").value||"").trim(); if(!txt) return;
  var key=localStorage.getItem(KEY_GEMINI);
  state.chat.push({role:"user",text:txt}); $("chatText").value=""; save();
  renderChat(); renderChatSuggests();
  if(!key){ state.chat.push({role:"ai",text:"Pour discuter avec moi, active l'IA : va dans 👤 Profil → Analyse IA et ajoute ta clé Gemini gratuite. Reviens ensuite ici 💜"}); save(); renderChat(); return; }
  chatBusy=true;
  var box=$("chatMsgs"); var typing=document.createElement("div"); typing.className="bubble ai typing"; typing.textContent="…"; box.appendChild(typing); box.scrollTop=box.scrollHeight;
  chatAnswer(txt).then(function(ans){
    typing.remove(); state.chat.push({role:"ai",text:ans}); save(); renderChat();
  }).catch(function(err){
    typing.remove();
    state.chat.push({role:"ai",text:mapGeminiError(err)}); save(); renderChat();
  }).then(function(){ chatBusy=false; });
}
function chatAnswer(txt){
  var key=localStorage.getItem(KEY_GEMINI);
  var ctx="Contexte sur la personne (reste naturel, n'énumère pas tout) : ";
  var a=state.onboarding.answers||{};
  ctx+=JSON.stringify(a);
  if(state.analysis&&state.analysis.scoreGlobal){ ctx+=" Score glow-up actuel: "+state.analysis.scoreGlobal+"/10, potentiel "+state.analysis.potentiel+"/10."; }
  var sys=COACH_SYSTEM+"\n\nTu es ici en MODE CHAT : réponds de façon courte, concrète et chaleureuse (2 à 6 phrases max, listes à puces si utile), en français, en TEXTE normal (pas de JSON). Tu peux poser une question en retour. "+ctx;
  // Historique récent (max 8 derniers messages)
  var hist=(state.chat||[]).slice(-9).map(function(m){ return {role:m.role==="user"?"user":"model",parts:[{text:m.text}]}; });
  var body={contents:hist,systemInstruction:{parts:[{text:sys}]},generationConfig:{temperature:0.8}};
  var cached=localStorage.getItem(KEY_MODEL);
  var chain=cached?[cached].concat(MODELS.filter(function(m){return m!==cached;})):MODELS.slice();
  return tryModelsText(chain,key,body);
}
// variante qui renvoie du TEXTE (pas de parseJson)
function tryModelsText(models,key,body){ return withRetry(function(){ return callChainText(models.slice(),key,body,false); },MAX_RETRY); }
function callChainText(models,key,body,didDiscover){
  if(!models.length){
    if(!didDiscover && lastErr && lastErr.status===404) return discoverModel(key).then(function(m){ localStorage.setItem(KEY_MODEL,m); return callModelText(m,key,body); });
    return Promise.reject(lastErr||new Error("Aucun modèle disponible"));
  }
  var m=models[0];
  return callModelText(m,key,body).then(function(r){ localStorage.setItem(KEY_MODEL,m); return r; })
    .catch(function(err){ lastErr=err; var s=err&&err.status; if(s===404||TRANSIENT.indexOf(s)>=0) return callChainText(models.slice(1),key,body,didDiscover); throw err; });
}
function callModelText(model,key,body){
  var url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(key);
  return fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
    .then(function(r){ return r.json().then(function(j){ return {ok:r.ok,status:r.status,j:j}; }); })
    .then(function(res){
      if(!res.ok){ var e=new Error((res.j&&res.j.error&&res.j.error.message)||("HTTP "+res.status)); e.status=res.status; throw e; }
      var txt=""; try{ txt=res.j.candidates[0].content.parts.map(function(p){return p.text||"";}).join(""); }catch(e){}
      if(!txt) throw new Error("Réponse vide");
      return txt.trim();
    });
}

/* ===================================================================
   ROUTINES & GUIDES
   =================================================================== */
/* ---- Illustrations SVG (petit personnage qui montre le mouvement) ---- */
function seg(a,b,w){ return '<path d="M'+a[0]+' '+a[1]+' L'+b[0]+' '+b[1]+'" stroke-width="'+(w||6)+'"/>'; }
function fig(p){
  var g='<g fill="none" stroke="url(#figGrad)" stroke-linecap="round" stroke-linejoin="round">';
  g+=seg(p.neck,p.hip,8);
  (p.arms||[]).forEach(function(a){ g+=seg(p.neck,a[0],6)+seg(a[0],a[1],6); });
  (p.legs||[]).forEach(function(l){ g+=seg(p.hip,l[0],7)+seg(l[0],l[1],7); });
  g+='</g><circle cx="'+p.head[0]+'" cy="'+p.head[1]+'" r="'+p.head[2]+'" fill="url(#figGrad)"/>';
  return g;
}
function arw(a,b){ // flèche de mouvement (jaune)
  var ang=Math.atan2(b[1]-a[1],b[0]-a[0]),h=6;
  var x1=(b[0]-h*Math.cos(ang-0.5)).toFixed(1),y1=(b[1]-h*Math.sin(ang-0.5)).toFixed(1);
  var x2=(b[0]-h*Math.cos(ang+0.5)).toFixed(1),y2=(b[1]-h*Math.sin(ang+0.5)).toFixed(1);
  return '<g stroke="#ffd24a" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">'
    +'<path d="M'+a[0]+' '+a[1]+' L'+b[0]+' '+b[1]+'"/><path d="M'+b[0]+' '+b[1]+' L'+x1+' '+y1+' M'+b[0]+' '+b[1]+' L'+x2+' '+y2+'"/></g>';
}
function fline(a,b,c,w){ return '<path d="M'+a[0]+' '+a[1]+' L'+b[0]+' '+b[1]+'" stroke="'+(c||'rgba(255,255,255,.28)')+'" stroke-width="'+(w||4)+'" stroke-linecap="round" fill="none"/>'; }
function bbar(a,b){ return fline(a,b,'rgba(255,255,255,.6)',4)+'<circle cx="'+a[0]+'" cy="'+a[1]+'" r="6.5" fill="url(#figGrad)"/><circle cx="'+b[0]+'" cy="'+b[1]+'" r="6.5" fill="url(#figGrad)"/>'; }
var ILL={
  pushup:   fig({head:[122,42,9],neck:[112,48],hip:[62,62],arms:[[[108,66],[110,86]]],legs:[[[42,72],[22,84]]]})+arw([88,70],[88,52]),
  squat:    fig({head:[74,20,9],neck:[74,30],hip:[80,54],arms:[[[92,50],[104,46]]],legs:[[[62,64],[66,90]]]})+arw([100,40],[100,56]),
  plank:    fig({head:[124,54,9],neck:[114,58],hip:[64,64],arms:[[[108,72],[126,84]]],legs:[[[44,74],[26,84]]]}),
  lunge:    fig({head:[76,18,9],neck:[77,28],hip:[80,52],arms:[[[74,44],[72,58]]],legs:[[[62,66],[60,90]],[[98,70],[114,90]]]}),
  pullup:   fline([38,12],[112,12],'rgba(255,255,255,.35)',5)+fig({head:[75,30,9],neck:[75,40],hip:[75,66],arms:[[[62,26],[58,14]],[[88,26],[92,14]]],legs:[[[68,82],[66,94]],[[82,82],[84,94]]]})+arw([118,38],[118,20]),
  lateral:  fig({head:[75,18,9],neck:[75,28],hip:[75,60],arms:[[[56,30],[40,30]],[[94,30],[110,30]]],legs:[[[68,76],[66,92]],[[82,76],[84,92]]]})+arw([40,44],[40,32])+arw([110,44],[110,32]),
  dips:     fline([86,52],[118,52],'rgba(255,255,255,.35)',5)+fig({head:[80,22,9],neck:[80,32],hip:[80,60],arms:[[[94,46],[100,52]]],legs:[[[70,72],[60,88]]]})+arw([66,56],[66,70]),
  crunch:   fig({head:[92,68,8],neck:[86,76],hip:[70,84],arms:[[[94,70],[98,62]]],legs:[[[52,72],[40,88]]]})+arw([98,76],[102,64]),
  legraise: fig({head:[26,84,8],neck:[38,84],hip:[62,84],arms:[[[48,86],[36,88]]],legs:[[[68,64],[72,44]]]})+arw([82,58],[82,42]),
  climber:  fig({head:[124,54,9],neck:[114,58],hip:[66,64],arms:[[[116,70],[120,84]]],legs:[[[48,74],[30,84]],[[72,76],[82,84]]]})+arw([74,80],[88,80]),
  sideplank:fig({head:[112,48,9],neck:[106,54],hip:[60,72],arms:[[[110,66],[120,86]],[[100,46],[98,32]]],legs:[[[42,80],[26,86]]]}),
  burpee:   fig({head:[75,14,9],neck:[75,24],hip:[75,50],arms:[[[58,30],[50,12]],[[92,30],[100,12]]],legs:[[[66,64],[62,80]],[[84,64],[88,80]]]})+arw([112,40],[112,20]),
  // Muscu (barre + disques)
  barbellsquat: fig({head:[75,24,9],neck:[75,34],hip:[78,56],arms:[[[70,38],[64,34]]],legs:[[[62,66],[66,90]]]})+bbar([56,34],[94,34])+arw([102,44],[102,60]),
  deadlift: fig({head:[118,40,9],neck:[108,44],hip:[64,58],arms:[[[104,62],[102,78]]],legs:[[[50,70],[46,90]]]})+bbar([88,80],[116,80])+arw([120,62],[120,46]),
  bench:    fline([26,70],[94,70],'rgba(255,255,255,.3)',5)+fline([32,70],[32,90],'rgba(255,255,255,.22)',3)+fline([88,70],[88,90],'rgba(255,255,255,.22)',3)+fig({head:[38,62,8],neck:[50,64],hip:[84,65],arms:[[[50,50],[52,38]]],legs:[[[94,78],[102,90]]]})+bbar([40,36],[64,36])+arw([68,52],[68,38]),
  ohp:      fig({head:[75,30,9],neck:[75,38],hip:[75,64],arms:[[[66,26],[64,14]],[[84,26],[86,14]]],legs:[[[68,78],[66,92]],[[82,78],[84,92]]]})+bbar([54,12],[96,12])+arw([112,34],[112,18]),
  row:      fig({head:[116,44,9],neck:[106,48],hip:[62,60],arms:[[[96,62],[90,56]]],legs:[[[48,72],[44,90]]]})+bbar([78,56],[102,56])+arw([104,70],[104,56]),
  curl:     fig({head:[75,20,9],neck:[75,30],hip:[75,60],arms:[[[80,46],[72,36]]],legs:[[[70,76],[68,92]],[[80,76],[82,92]]]})+bbar([60,36],[84,36])+arw([92,46],[92,34]),
  // Calisthénie avancée (sans matériel)
  pistol:   fig({head:[74,32,9],neck:[74,42],hip:[72,60],arms:[[[88,44],[104,42]]],legs:[[[58,74],[70,90]],[[98,60],[118,58]]]})+arw([40,50],[40,64]),
  pike:     fig({head:[50,74,8],neck:[58,66],hip:[78,40],arms:[[[48,78],[40,86]]],legs:[[[96,64],[110,86]]]})+arw([64,78],[57,86]),
  jumpsquat:fig({head:[75,22,9],neck:[75,32],hip:[76,54],arms:[[[64,40],[54,34]]],legs:[[[64,66],[70,80]],[[88,66],[82,80]]]})+arw([108,44],[108,24]),
  // Visage
  posture:  '<path d="M75 12 L75 92" stroke="#ffd24a" stroke-width="2" stroke-dasharray="4 5" fill="none"/>'+fig({head:[75,22,9],neck:[75,32],hip:[75,60],arms:[[[75,44],[76,56]]],legs:[[[73,76],[72,92]],[[77,76],[78,92]]]})+arw([88,22],[80,24]),
  mewing:   '<circle cx="75" cy="50" r="30" fill="none" stroke="url(#figGrad)" stroke-width="5"/>'
            +'<circle cx="65" cy="44" r="2.6" fill="url(#figGrad)"/><circle cx="85" cy="44" r="2.6" fill="url(#figGrad)"/>'
            +fline([64,64],[86,64],'url(#figGrad)',4)
            +'<path d="M60 58 Q75 54 90 58" stroke="#ffd24a" stroke-width="2.4" fill="none" stroke-dasharray="3 3"/>'
            +arw([75,66],[75,56]),
  chew:     '<circle cx="75" cy="48" r="30" fill="none" stroke="url(#figGrad)" stroke-width="5"/>'
            +'<circle cx="65" cy="42" r="2.6" fill="url(#figGrad)"/><circle cx="85" cy="42" r="2.6" fill="url(#figGrad)"/>'
            +'<path d="M52 56 Q75 80 98 56" stroke="#ffd24a" stroke-width="4" fill="none" stroke-linecap="round"/>'
            +'<path d="M46 50 Q42 56 46 62" stroke="#ffd24a" stroke-width="2.4" fill="none" stroke-linecap="round"/>'
            +'<path d="M104 50 Q108 56 104 62" stroke="#ffd24a" stroke-width="2.4" fill="none" stroke-linecap="round"/>'
};
function illSVG(key){
  if(!ILL[key]) return "";
  return '<svg class="ill" viewBox="0 0 150 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true">'
    +'<defs><linearGradient id="figGrad" x1="0" y1="0" x2="150" y2="100" gradientUnits="userSpaceOnUse">'
    +'<stop offset="0" stop-color="#5ce1ff"/><stop offset="0.5" stop-color="#9a5cff"/><stop offset="1" stop-color="#ff5ca8"/></linearGradient></defs>'
    +(ILL_NOGROUND[key]?'':'<path d="M14 92 L136 92" stroke="rgba(255,255,255,.18)" stroke-width="3" stroke-linecap="round"/>')
    +ILL[key]+'</svg>';
}
var ILL_NOGROUND={pullup:1,mewing:1,chew:1};

var ROUTINES={
  "Sport 💪":[
    {h:"Séance débutant (maison, 15 min)",sub:"Sans matériel. 3 tours.",steps:[
      ["Pompes (sur genoux si besoin)","Corps gainé, descends la poitrine vers le sol","x10","pushup"],
      ["Squats","Pieds écartés, descends fesses en arrière, dos droit","x15","squat"],
      ["Gainage (planche)","Sur les avant-bras, corps bien droit, abdos serrés","30 s","plank"],
      ["Fentes alternées","Grand pas, genou arrière vers le sol","x10/jambe","lunge"],
      ["Repos entre les tours","Récupération","60 s"]
    ]},
    {h:"Haut du corps (physique en V)",sub:"L'esthétique = épaules + dos larges.",steps:[
      ["Pompes larges","Mains plus écartées, cible les pecs","x12","pushup"],
      ["Pompes diamant","Mains en triangle sous la poitrine, cible les triceps","x8","pushup"],
      ["Tractions (ou rows élastique)","Suspendu à une barre, tire-toi vers le haut","x6","pullup"],
      ["Élévations latérales","Bras tendus, monte les bras sur les côtés","x15","lateral"],
      ["Dips sur chaise","Mains sur le bord, descends le corps puis remonte","x10","dips"]
    ]},
    {h:"Abdos & cardio (10 min)",sub:"Pour révéler la sangle abdominale.",steps:[
      ["Crunchs","Allongé, décolle les épaules vers les genoux","x20","crunch"],
      ["Relevés de jambes","Allongé, monte les jambes tendues à la verticale","x15","legraise"],
      ["Mountain climbers","En planche, ramène les genoux vers la poitrine","30 s","climber"],
      ["Gainage latéral","Sur un bras, corps droit sur le côté","30 s/côté","sideplank"],
      ["Burpees","Squat → planche → saut explosif","x10","burpee"]
    ]},
    {h:"🔥 Hard — muscu lourde (salle, avancé)",sub:"Charges lourdes, technique parfaite. 4-5 séries, 2-3 min de repos. Pas pour débuter.",steps:[
      ["Squat barre","Roi des jambes. Descends sous la parallèle, dos gainé","4 × 5","barbellsquat"],
      ["Soulevé de terre","Full-body brutal. Dos plat, pousse avec les jambes","4 × 5","deadlift"],
      ["Développé couché","Pecs/épaules/triceps. Barre contrôlée jusqu'à la poitrine","4 × 6","bench"],
      ["Développé militaire","Épaules 3D. Gainage serré, barre au-dessus de la tête","4 × 6","ohp"],
      ["Rowing barre buste penché","Dos épais. Tire la barre vers le nombril","4 × 8","row"],
      ["Tractions lestées","Dos large en V. Ajoute du poids à la ceinture","4 × 6","pullup"],
      ["Curl barre biceps","Finition bras, strict sans élan","3 × 10","curl"]
    ]},
    {h:"🔥 Hard — sans matériel (avancé)",sub:"Calisthénie intense : explosivité + contrôle. 4 tours, repos court.",steps:[
      ["Pompes explosives (claquées)","Pousse fort pour décoller les mains du sol","4 × 8","pushup"],
      ["Pistol squats (1 jambe)","Squat complet sur une jambe, l'autre tendue devant","4 × 6/jambe","pistol"],
      ["Pike push-ups","Bassin haut, descends la tête vers le sol (épaules)","4 × 8","pike"],
      ["Dips sur chaises","Amplitude max, descends bien bas puis remonte","4 × 12","dips"],
      ["Squats sautés","Explosif, réception souple et silencieuse","4 × 15","jumpsquat"],
      ["Burpees enchaînés","Sans pause entre les reps, rythme max","4 × 12","burpee"],
      ["Gainage / hollow hold","Abdos serrés, bas du dos bien plaqué au sol","4 × 45 s","plank"]
    ]}
  ],
  "Visage 🗿":[
    {h:"Mewing & posture",sub:"Effets lents mais réels, à tenir dans le temps.",steps:[
      ["Langue à plat contre le palais","Toute la langue poussée vers le haut, pas juste la pointe","toute la journée","mewing"],
      ["Dents en contact, lèvres fermées","Position de repos correcte de la bouche","en continu","mewing"],
      ["Menton rentré, nuque longue","Rentre le menton, grandis-toi — évite le \"tech neck\"","toute la journée","posture"],
      ["Dos droit, épaules en arrière","Aligne oreille-épaule-hanche. Change l'allure direct","en continu","posture"]
    ]},
    {h:"Jawline & définition",sub:"Complète une bonne hygiène de vie (le gras du visage compte le plus).",steps:[
      ["Chewing-gum sans sucre (costaud)","Mâche des 2 côtés, travaille les masséters","10-15 min/j","chew"],
      ["Baisser un léger % de gras","Révèle la mâchoire","alimentation"],
      ["Moins de sel le soir","Réduit la rétention d'eau","quotidien"],
      ["Bien dormir + hydratation","Dégonfle le visage","8h + 2L"]
    ]}
  ],
  "Peau 🧴":[
    {h:"Routine du matin",sub:"Simple et efficace, 2 min.",steps:[
      ["Nettoyant doux","Visage propre, pas décapé","1"],
      ["(Optionnel) sérum vitamine C","Éclat, anti-taches","2"],
      ["Hydratant léger","Barrière de la peau","3"],
      ["SPF 30-50","LE plus important anti-âge/taches","4"]
    ]},
    {h:"Routine du soir",sub:"La peau se répare la nuit.",steps:[
      ["Nettoyant (double si crème solaire/pollution)","Enlève la journée","1"],
      ["(2-3x/sem) actif : acide ou rétinol","Texture, imperfections — introduire doucement","2"],
      ["Hydratant plus riche","Répare pendant la nuit","3"],
      ["Dormir 8h, taie d'oreiller propre","Moins de boutons","4"]
    ]},
    {h:"Peau à imperfections",sub:"Les bases qui changent tout.",steps:[
      ["Ne pas toucher/percer","Évite cicatrices & inflammation","règle d'or"],
      ["Nettoyant doux 2x/j max","Trop décaper empire","matin+soir"],
      ["Moins de sucre rapide & laitages","Souvent liés à l'acné","alimentation"],
      ["Patience + régularité","La peau met 4-6 semaines à changer","constance"]
    ]}
  ]
};
var routineCat="Sport 💪";
$("openRoutines")&&($("openRoutines").onclick=openRoutines);
$("routinesClose")&&($("routinesClose").onclick=function(){ $("routinesScreen").classList.remove("open"); });
function openRoutines(){ routineCat="Sport 💪"; $("routinesScreen").classList.add("open"); renderRoutineCats(); renderRoutineBody(); }
function renderRoutineCats(){
  var box=$("routineCats"); box.innerHTML="";
  Object.keys(ROUTINES).forEach(function(c){
    var b=document.createElement("button"); b.className=(c===routineCat?"active":""); b.textContent=c;
    b.onclick=function(){ routineCat=c; renderRoutineCats(); renderRoutineBody(); $("routineBody").scrollTop=0; };
    box.appendChild(b);
  });
}
function renderRoutineBody(){
  var box=$("routineBody"); box.innerHTML="";
  (ROUTINES[routineCat]||[]).forEach(function(bl){
    var el=document.createElement("div"); el.className="routine-block";
    var steps=bl.steps.map(function(s){
      var ill=s[3]&&ILL[s[3]]?'<div class="rs-ill">'+illSVG(s[3])+'</div>':'<span class="rs-n">'+(s[2]&&s[2].length<=3&&/^\d+$/.test(s[2])?s[2]:"•")+'</span>';
      return '<div class="routine-step">'+ill
        +'<div class="rs-txt"><b>'+esc(s[0])+'</b><small>'+esc(s[1])+'</small></div>'
        +(s[2]&&!/^\d+$/.test(s[2])?'<span class="rs-reps">'+esc(s[2])+'</span>':'')+'</div>';
    }).join("");
    el.innerHTML='<h4>'+esc(bl.h)+'</h4><p class="rb-sub">'+esc(bl.sub)+'</p>'+steps;
    box.appendChild(el);
  });
}

/* ===================================================================
   SHEETS / VIEWER
   =================================================================== */
function openSheet(id){ $(id).classList.add("open"); }
function closeSheet(id){ $(id).classList.remove("open"); }
qsa(".overlay").forEach(function(o){ o.addEventListener("click",function(e){ if(e.target===o) o.classList.remove("open"); }); });

var viewerDel=null;
function openViewer(src,caption,onDelete){
  $("viewerImg").src=src;
  var bar=$("viewerBar"); bar.innerHTML="";
  if(caption){ var s=document.createElement("span"); s.textContent=caption; bar.appendChild(s); }
  if(onDelete){ var b=document.createElement("button"); b.className="btn-danger"; b.style.width="auto"; b.style.padding="8px 16px"; b.textContent="Supprimer"; b.onclick=onDelete; bar.appendChild(b); }
  if(!onDelete){ var dl=document.createElement("a"); dl.className="btn-chip"; dl.textContent="⬇ Enregistrer"; dl.href=src; dl.download="mogup-carte.png"; bar.appendChild(dl); }
  $("viewer").classList.add("open");
}
function closeViewer(){ $("viewer").classList.remove("open"); }
$("viewerClose").onclick=closeViewer;

/* ===================================================================
   CARTE À PARTAGER (canvas)
   =================================================================== */
var FS="-apple-system,system-ui,'Segoe UI',sans-serif";
function barTrack(g,x,y,w,n){
  g.fillStyle="rgba(255,255,255,.12)"; roundRect(g,x,y,w,16,8); g.fill();
  var fw=Math.max(16,w*Math.min(1,(Number(n)||0)/10)), col=scoreHex(n);
  g.save(); g.shadowColor=col; g.shadowBlur=18; g.fillStyle=col; roundRect(g,x,y,fw,16,8); g.fill(); g.restore();
}
function shareScoreCell(g,x,y,w,label,n){
  var h=180;
  g.fillStyle="rgba(20,24,42,.95)"; roundRect(g,x,y,w,h,28); g.fill();
  g.lineWidth=2; g.strokeStyle="rgba(92,225,255,.35)"; roundRect(g,x,y,w,h,28); g.stroke();
  g.textAlign="left"; g.textBaseline="alphabetic";
  g.fillStyle="#5ce1ff"; g.font="800 28px "+FS; g.fillText(label, x+26, y+46);
  g.fillStyle="#fff"; g.font="900 80px "+FS; g.fillText(String(n), x+24, y+128);
  var nw=g.measureText(String(n)).width;
  g.fillStyle=scoreHex(n); g.beginPath(); g.arc(x+24+nw+28, y+104, 10, 0, Math.PI*2); g.fill();
  g.fillStyle="#eceafb"; g.font="700 28px "+FS; g.fillText(levelFromScore(n), x+24+nw+48, y+114);
  barTrack(g, x+26, y+148, w-52, n);
}
function shareRegion(g,x,y,w,name,n){
  g.textAlign="left"; g.textBaseline="alphabetic";
  g.fillStyle="#bfe6ff"; g.font="800 28px "+FS; g.fillText(name, x, y);
  g.textAlign="right"; g.fillStyle="#fff"; g.font="800 36px "+FS; g.fillText(String(n), x+w, y);
  barTrack(g, x, y+16, w, n);
}
function shareCard(){
  var an=state.analysis, acc=state.account||{pseudo:"toi",avatar:"😎"};
  var W=1080,H=1350, c=document.createElement("canvas"); c.width=W; c.height=H;
  var g=c.getContext("2d");
  function render(photo){
    var bg=g.createLinearGradient(0,0,0,H); bg.addColorStop(0,"#140b26"); bg.addColorStop(1,"#0a0613");
    g.fillStyle=bg; g.fillRect(0,0,W,H);
    var halo=g.createRadialGradient(W/2,170,10,W/2,170,760); halo.addColorStop(0,"rgba(92,225,255,.22)"); halo.addColorStop(1,"rgba(92,225,255,0)");
    g.fillStyle=halo; g.fillRect(0,0,W,560);
    g.textAlign="center"; g.textBaseline="alphabetic";
    g.fillStyle="#5ce1ff"; g.font="800 38px "+FS; g.fillText("MOGUP", W/2, 108);
    // photo ronde
    var cx=W/2, cy=290, R=140;
    g.save(); g.beginPath(); g.arc(cx,cy,R,0,Math.PI*2); g.clip();
    if(photo){ var s=Math.max(2*R/photo.width,2*R/photo.height), pw=photo.width*s, ph=photo.height*s; g.drawImage(photo,cx-pw/2,cy-ph/2,pw,ph); }
    else { g.fillStyle="#1a1430"; g.fillRect(cx-R,cy-R,2*R,2*R); g.fillStyle="#fff"; g.font="150px "+FS; g.textBaseline="middle"; g.fillText(acc.avatar||"😎",cx,cy+6); g.textBaseline="alphabetic"; }
    g.restore();
    g.lineWidth=8; var rg=g.createLinearGradient(cx-R,cy-R,cx+R,cy+R); rg.addColorStop(0,"#5ce1ff"); rg.addColorStop(1,"#ff5ca8");
    g.strokeStyle=rg; g.beginPath(); g.arc(cx,cy,R+5,0,Math.PI*2); g.stroke();
    g.textAlign="center"; g.fillStyle="#fff"; g.font="900 56px "+FS; g.fillText("@"+acc.pseudo, W/2, 500);

    var sc=an&&an.scoreGlobal;
    if(sc){
      var gap=24, cw=(W-160-gap)/2;
      shareScoreCell(g, 80, 560, cw, "PSL", sc);
      shareScoreCell(g, 80+cw+gap, 560, cw, "POTENTIEL", an.potentiel);
      var zy=812;
      if(an.tiers){ TIER_DEFS.forEach(function(d){ var t=an.tiers[d.key]||{}; if(t.note==null) return; shareRegion(g,80,zy,W-160,d.label.toUpperCase(),t.note); zy+=92; }); }
      g.textAlign="center"; g.fillStyle="rgba(255,255,255,.8)"; g.font="700 38px "+FS;
      g.fillText("Objectif "+levelFromScore(an.potentiel)+" · ≈ "+an.dureeMois+" mois", W/2, Math.min(zy+60,1248));
    } else {
      g.fillStyle="#fff"; g.font="800 60px "+FS; g.fillText("Mon glow-up", W/2, 700);
      g.fillStyle="rgba(255,255,255,.8)"; g.font="600 44px "+FS; g.fillText("série de "+computeStreak()+" jours 🔥", W/2, 780);
    }
    g.textAlign="center"; g.fillStyle="rgba(255,255,255,.6)"; g.font="600 32px "+FS;
    g.fillText("🔥 série "+computeStreak()+" j · record "+(state.bestStreak||0)+" · Mogup", W/2, 1300);
    try{ openViewer(c.toDataURL("image/png"),"Ta carte Mogup ✨",null); }catch(e){ toast("Impossible de générer la carte"); }
  }
  var src=state.photos&&state.photos.front;
  if(src){ var im=new Image(); im.onload=function(){render(im);}; im.onerror=function(){render(null);}; im.src=src; }
  else render(null);
}
function roundRect(g,x,y,w,h,r){ g.beginPath(); g.moveTo(x+r,y); g.arcTo(x+w,y,x+w,y+h,r); g.arcTo(x+w,y+h,x,y+h,r); g.arcTo(x,y+h,x,y,r); g.arcTo(x,y,x+w,y,r); g.closePath(); }

/* ===================================================================
   TABS
   =================================================================== */
function switchTab(name){
  qsa(".tab").forEach(function(b){ b.classList.toggle("active", b.getAttribute("data-tab")===name); });
  qsa(".view").forEach(function(v){ v.classList.toggle("active", v.getAttribute("data-view")===name); });
  window.scrollTo(0,0);
}
qsa(".tab").forEach(function(b){ b.onclick=function(){ switchTab(b.getAttribute("data-tab")); }; });
$("meBtn").onclick=function(){ switchTab("profil"); };

/* ===================================================================
   INIT
   =================================================================== */
applyTheme();
showStage();

// Compte : si connecté, on récupère les données du cloud au démarrage
if(isLogged()){
  cloudPull().then(function(p){ if(p&&p.status==="pulled"){ showStage(); } });
}

if("serviceWorker" in navigator){
  window.addEventListener("load",function(){ navigator.serviceWorker.register("./sw.js").catch(function(){}); });
}

})();
