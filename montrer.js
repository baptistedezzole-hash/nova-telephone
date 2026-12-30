// Nova sur le téléphone : « MONTRE-LE-MOI » (2026-11-13). Nova montre ici une page HTML du PC (jouable au toucher) ou
// une image : telephone.py montrer <chemin> [titre] [--paysage]. Un panneau étoilé s'ouvre tout seul quand l'appli est
// ouverte ; croix pour fermer, ✦ dans l'en-tête = « déjà montré », ✎ = écrire à Nova sans quitter la page. Toucher = clic ; bouton R si la page écoute le clavier.
// Chargé par index.html via /api/montrer/script (servi par le PC), sinon montrer.js (adresse fixe).
// Côté PC : outils\telephone_montrer.py. La page montrée vit dans une iframe SANDBOXÉE (origine opaque, CSP du PC) :
// elle ne voit ni le jeton ni les réglages de l'appli ; ses fichiers passent par un ticket lié à cet appareil.
(() => {
  "use strict";
  if (window.NovaMontrer) return;
  const $ = id => document.getElementById(id);
  const NA = window.NovaAppli || {};
  // 2026-11-25 (4) geste retour d'Android : une entrée d'historique par panneau ouvert ; « retour » le ferme (au lieu de
  // quitter l'appli), la croix aussi (et retire l'entrée). Partagé avec avoir.js (window.NovaRetour).
  const Retour = window.NovaRetour || (window.NovaRetour = (() => {
    const pile = []; let ignorer = 0;
    addEventListener("popstate", () => {
      if (ignorer) { ignorer--; return; }
      const f = pile.pop(); if (f) { try { f.fermer(); } catch (x) {} }
    });
    return {
      ouvrir(nom, fermer) { if (pile.some(x => x.nom === nom)) return; pile.push({ nom, fermer }); try { history.pushState({ nova: nom }, ""); } catch (x) {} },
      fermer(nom) { const i = pile.findIndex(x => x.nom === nom); if (i < 0) return; pile.splice(i, 1); try { ignorer++; history.back(); } catch (x) { ignorer = 0; } },
      _pile: () => pile.map(x => x.nom),
    };
  })());
  const RECENT = 6 * 3600 * 1000;   // ouverture automatique : seulement ce qui a été montré il y a moins de 6 h
  const css = `
#btnMontre { display:none; width:34px; height:34px; padding:0; border-radius:50%; place-items:center; color:#e9d6a8; border:1px solid rgba(233,214,168,.32); background:rgba(233,214,168,.07); font-size:15px; line-height:1; }
#btnMontre.vu { display:grid; }
#btnMontre:active { transform:scale(.94); }
#montre { position:fixed; inset:0; z-index:2147483400; display:none; color:rgba(226,232,246,.92); font-family:var(--sans,system-ui,sans-serif);
  background:radial-gradient(1px 1px at 12% 18%,rgba(255,255,255,.7),transparent 60%),radial-gradient(1px 1px at 73% 9%,rgba(255,255,255,.55),transparent 60%),
  radial-gradient(1.5px 1.5px at 88% 64%,rgba(233,214,168,.7),transparent 60%),radial-gradient(1px 1px at 31% 82%,rgba(255,255,255,.5),transparent 60%),
  radial-gradient(1px 1px at 52% 41%,rgba(169,200,255,.55),transparent 60%),radial-gradient(1px 1px at 6% 61%,rgba(255,255,255,.45),transparent 60%),
  radial-gradient(1px 1px at 64% 93%,rgba(255,255,255,.4),transparent 60%),radial-gradient(120% 90% at 50% 110%,rgba(233,214,168,.10),transparent 60%),#02030a;
  opacity:0; transition:opacity .35s; overscroll-behavior:none; }
#montre.vu { display:block; }
#montre.on { opacity:1; }
#montre .scene { position:absolute; left:calc(env(safe-area-inset-left,0px) + 4px); right:calc(env(safe-area-inset-right,0px) + 4px);
  top:calc(env(safe-area-inset-top,0px) + 50px); bottom:calc(env(safe-area-inset-bottom,0px) + 4px); overflow:hidden; }
#montre.plein .scene { top:env(safe-area-inset-top,0px); bottom:env(safe-area-inset-bottom,0px); left:env(safe-area-inset-left,0px); right:env(safe-area-inset-right,0px); }
#montre iframe, #montre img.vue { position:absolute; left:50%; top:50%; border:0; background:#000; transform-origin:50% 50%;
  box-shadow:0 0 0 1px rgba(233,214,168,.22),0 0 40px rgba(233,214,168,.08); border-radius:6px; }
#montre img.vue { background:transparent; }
#montre .barre { position:absolute; z-index:2; top:0; left:0; right:0; display:flex; align-items:center; gap:7px;
  padding:calc(7px + env(safe-area-inset-top,0px)) calc(9px + env(safe-area-inset-right,0px)) 7px calc(12px + env(safe-area-inset-left,0px));
  background:linear-gradient(rgba(2,3,10,.9),rgba(2,3,10,0)); transition:opacity .3s, transform .3s; }
#montre.plein .barre { opacity:0; transform:translateY(-100%); pointer-events:none; }
#montre .titre { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font:600 13.5px/1.2 var(--sans,system-ui,sans-serif); color:#e9d6a8; letter-spacing:.02em; }
#montre .titre small { display:block; font:500 10px/1.3 var(--mono,ui-monospace,monospace); letter-spacing:.12em; text-transform:uppercase; color:rgba(226,232,246,.45); }
#montre .barre button { flex:none; height:34px; min-width:34px; padding:0 10px; border-radius:999px; border:1px solid rgba(255,255,255,.14);
  background:rgba(10,14,30,.75); color:inherit; font:600 12.5px/1 var(--sans,system-ui,sans-serif); display:flex; align-items:center; justify-content:center; gap:5px; }
#montre .barre button.or { border-color:rgba(233,214,168,.5); color:#e9d6a8; background:rgba(233,214,168,.12); }
#montre .barre button:active { transform:scale(.94); }
#montre .barre .fermer { width:36px; height:36px; padding:0; font-size:17px; }
#montre .barre .r { display:none; } #montre.clavier .barre .r { display:flex; }
#montre .barre .chrome { display:none; } #montre.externe .barre .chrome { display:flex; }
#montre.externe iframe { background:#fff; }
#montre .poignee { position:absolute; z-index:2; top:calc(3px + env(safe-area-inset-top,0px)); right:calc(8px + env(safe-area-inset-right,0px)); display:none;
  width:34px; height:34px; border-radius:50%; border:1px solid rgba(233,214,168,.35); background:rgba(10,14,30,.6); color:#e9d6a8; font-size:15px; }
#montre.plein .poignee { display:grid; place-items:center; }
#montre.plein-page { background:#000; }
#montre.plein-page .poignee { display:none; }
#montre.plein-page iframe { border-radius:0; box-shadow:none; }
#montre.defile .scene { overflow:hidden auto; overscroll-behavior:contain; }
#montre .yt { position:absolute; z-index:1; background:#000; border-radius:14px; }
#montre .yt iframe { position:absolute; left:0; top:0; width:100%; height:100%; transform:none; border-radius:inherit; box-shadow:none; background:#000; }
#montre .yt button { position:absolute; z-index:1; padding:0; border-radius:50%; border:1px solid rgba(255,255,255,.45); background:rgba(14,17,28,.88); color:#fff; display:grid; place-items:center; }
#montre .yt button:active { transform:scale(.94); }
#montre .yt .stop { top:-17px; right:-12px; width:34px; height:34px; font:600 15px/1 var(--sans,system-ui,sans-serif); }
#montre .yt .stop::after { content:""; position:absolute; inset:-8px -8px 0 0; }
#montre .yt .grand { right:10px; bottom:64px; width:52px; height:52px; }
#montre .yt.mini .grand { right:6px; bottom:6px; width:42px; height:42px; }
#montre .yt.plein { position:fixed; z-index:6; inset:0 !important; width:auto !important; height:auto !important; border-radius:0; }
#montre .yt.plein.tourne { inset:auto !important; left:50% !important; top:50% !important; width:100dvh !important; height:100dvw !important; transform:translate(-50%,-50%) rotate(90deg); }
#montre .yt.plein iframe { left:50%; top:50%; transform:translate(-50%,-50%); width:min(100%,calc(100dvh * 16 / 9)); height:auto; aspect-ratio:16/9; }
#montre .yt.plein.tourne iframe { width:min(100%,calc(100dvw * 16 / 9)); }
#montre .yt.plein .grand { display:none; }
#montre .yt.plein .stop { top:10px; right:10px; width:56px; height:56px; font-size:24px; }
#montre .liste { position:absolute; z-index:3; top:calc(env(safe-area-inset-top,0px) + 50px); right:calc(10px + env(safe-area-inset-right,0px));
  width:min(84vw,320px); max-height:62vh; overflow:auto; padding:8px; border-radius:16px; background:rgba(10,13,26,.94); border:1px solid rgba(214,224,255,.12);
  box-shadow:0 12px 40px rgba(0,0,0,.55); display:none; }
#montre.liste-on .liste { display:block; }
#montre .liste h4 { margin:4px 8px 8px; font:500 10px/1.2 var(--mono,ui-monospace,monospace); letter-spacing:.16em; text-transform:uppercase; color:rgba(226,232,246,.45); }
#montre .liste button { display:block; width:100%; text-align:left; padding:10px 12px; border-radius:11px; border:1px solid transparent; background:none; color:inherit; font:500 14px/1.3 var(--sans,system-ui,sans-serif); }
#montre .liste button.ici { border-color:rgba(233,214,168,.35); background:rgba(233,214,168,.08); color:#e9d6a8; }
#montre .liste button small { display:block; color:rgba(226,232,246,.45); font-size:11.5px; margin-top:2px; }
#montre .msg { position:absolute; z-index:1; left:50%; top:50%; transform:translate(-50%,-50%); max-width:min(84vw,380px); padding:14px 18px; border-radius:14px;
  background:rgba(10,14,30,.88); border:1px solid rgba(255,255,255,.12); font-size:14px; line-height:1.4; text-align:center; display:none; }
#montre .msg.vu { display:block; }
#montre .msg .gros { display:block; margin:14px auto 2px; min-width:220px; padding:16px 22px; border-radius:16px; border:1px solid rgba(233,214,168,.7);
  background:linear-gradient(135deg,#e9d6a8,#f0b6c8); color:#0b0d16; font:700 18px/1.2 var(--sans,system-ui,sans-serif); text-decoration:none;
  box-shadow:0 10px 30px rgba(0,0,0,.5),0 0 26px rgba(233,214,168,.25); cursor:pointer; }
#montre .msg .gros small { display:block; margin-top:5px; font:500 12px/1.2 var(--mono,ui-monospace,monospace); opacity:.7; }
#montre .mot { position:absolute; z-index:3; top:calc(env(safe-area-inset-top,0px) + 50px); right:calc(10px + env(safe-area-inset-right,0px));
  width:min(calc(100vw - 32px),340px); padding:10px; border-radius:16px; background:rgba(10,13,26,.95); border:1px solid rgba(233,214,168,.22);
  box-shadow:0 12px 40px rgba(0,0,0,.55),0 0 30px rgba(233,214,168,.06); display:none; box-sizing:border-box; }
#montre.mot-on .mot { display:block; animation:motVient .22s ease-out; }
@keyframes motVient { from { opacity:0; transform:translateY(-6px); } to { opacity:1; transform:none; } }
#montre .mot h4 { margin:2px 4px 8px; font:500 10px/1.3 var(--mono,ui-monospace,monospace); letter-spacing:.16em; text-transform:uppercase; color:rgba(226,232,246,.45);
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
#montre .mot h4 b { color:#e9d6a8; font-weight:500; }
#montre .mot textarea { display:block; width:100%; box-sizing:border-box; min-height:76px; max-height:32vh; resize:none; padding:10px 12px; border-radius:12px;
  border:1px solid rgba(255,255,255,.12); background:rgba(2,3,10,.7); color:rgba(226,232,246,.95); font:400 15px/1.4 var(--sans,system-ui,sans-serif); outline:none; }
#montre .mot textarea:focus { border-color:rgba(233,214,168,.45); }
#montre .mot .ligne { display:flex; gap:8px; align-items:stretch; }
#montre .mot .ligne textarea { flex:1; min-width:0; }
#montre .mot .micro { flex:0 0 54px; min-height:76px; border-radius:14px; border:1px solid rgba(233,214,168,.5); background:rgba(233,214,168,.12); color:#e9d6a8;
  font:400 25px/1 var(--sans,system-ui,sans-serif); display:grid; place-items:center; position:relative; padding:0; cursor:pointer; --niv:0; }
#montre .mot .micro:active { transform:scale(.94); }
#montre .mot .micro.on { background:rgba(255,92,110,.2); border-color:rgba(255,120,130,.85); color:#ffd3d8;
  box-shadow:0 0 0 calc(2px + var(--niv) * 9px) rgba(255,110,125,.28); transition:box-shadow .08s linear; }
#montre .mot .micro.ecrit { opacity:.65; animation:micEcrit 1s ease-in-out infinite; }
@keyframes micEcrit { 50% { opacity:1; } }
#montre .mot .micro.coupe { opacity:.45; }
#montre .mot .micro.rouge { flex-basis:104px; min-height:104px; background:#e3122d; border:2px solid #ff6b7b; color:#fff; box-shadow:none; animation:micRougeM 1s ease-in-out infinite;
  font:800 25px/1.15 var(--sans,system-ui,sans-serif); white-space:pre; font-variant-numeric:tabular-nums; }
#montre .mot .micro.rouge small { display:block; margin-top:3px; font:700 11px/1.1 var(--sans,system-ui,sans-serif); }
@keyframes micRougeM { 50% { background:#ff2440; box-shadow:0 0 0 10px rgba(227,18,45,.38); } }
#montre.dicte .mot .laisser { visibility:hidden; }
#montre.dicte .mot .ecoute { color:#fff; font-weight:700; }
#montre .pastille.parti, #montre .pastille.garde { padding:11px 20px; font-size:16px; font-weight:800; color:#fff; border-color:transparent; white-space:normal; text-align:center; }
#montre .pastille.parti { background:#0a9d4e; }
#montre .pastille.garde { background:#d96200; }
#montre .mot .ecoute { display:none; margin:7px 4px 0; font:500 12px/1.35 var(--sans,system-ui,sans-serif); color:#ffc7cd; }
#montre .mot .ecoute.vu { display:block; }
#montre .mot .actions { display:flex; justify-content:flex-end; gap:8px; margin-top:8px; }
#montre .mot .actions button { height:34px; padding:0 14px; border-radius:999px; border:1px solid rgba(255,255,255,.14); background:rgba(10,14,30,.75); color:inherit;
  font:600 12.5px/1 var(--sans,system-ui,sans-serif); }
#montre .mot .actions .partir { border-color:rgba(233,214,168,.5); color:#e9d6a8; background:rgba(233,214,168,.12); }
#montre .mot .actions .partir:disabled { opacity:.4; }
#montre .mot .actions button:active { transform:scale(.94); }
#montre .pastille { position:absolute; z-index:4; left:50%; top:calc(env(safe-area-inset-top,0px) + 54px); transform:translate(-50%,-6px); max-width:calc(100vw - 48px);
  padding:7px 14px; border-radius:999px; background:rgba(10,14,30,.92); border:1px solid rgba(233,214,168,.3); color:#e9d6a8;
  font:500 12.5px/1.3 var(--sans,system-ui,sans-serif); opacity:0; pointer-events:none; transition:opacity .25s, transform .25s; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
#montre .pastille.vu { opacity:1; transform:translate(-50%,0); }
#montre.fichier .barre .tourner, #montre.fichier .barre .agrandir, #montre.fichier .barre .r { display:none; }
#montre .lecteur { position:absolute; inset:0; overflow:auto; -webkit-overflow-scrolling:touch; overscroll-behavior:contain; padding:6px 4px 92px; box-sizing:border-box;
  display:flex; flex-direction:column; align-items:center; gap:10px; }
#montre .lecteur img.page { display:block; width:100%; max-width:980px; height:auto; background:#fff; border-radius:4px; box-shadow:0 0 0 1px rgba(233,214,168,.22),0 6px 26px rgba(0,0,0,.45); }
#montre .lecteur pre { margin:0; width:100%; max-width:980px; box-sizing:border-box; padding:14px 16px; border-radius:12px; background:rgba(10,14,30,.82); border:1px solid rgba(255,255,255,.1);
  white-space:pre-wrap; word-break:break-word; font:400 13.5px/1.5 var(--mono,ui-monospace,monospace); color:rgba(226,232,246,.92); user-select:text; -webkit-user-select:text; }
#montre .lecteur audio { width:min(92vw,520px); }
#montre .lecteur video { width:100%; max-width:980px; max-height:calc(100% - 20px); background:#000; border-radius:8px; }
#montre .lecteur .fiche { margin-top:12vh; width:min(84vw,360px); padding:22px 18px; border-radius:18px; text-align:center; background:rgba(10,14,30,.86); border:1px solid rgba(233,214,168,.22); }
#montre .lecteur .fiche b { display:inline-grid; place-items:center; min-width:62px; height:62px; padding:0 10px; border-radius:16px; border:1px solid rgba(233,214,168,.45); color:#e9d6a8;
  font:700 17px/1 var(--mono,ui-monospace,monospace); letter-spacing:.06em; background:rgba(233,214,168,.08); }
#montre .lecteur .fiche div { margin-top:12px; font:600 15px/1.35 var(--sans,system-ui,sans-serif); word-break:break-word; }
#montre .lecteur .fiche small { display:block; margin-top:6px; color:rgba(226,232,246,.55); font-size:12.5px; line-height:1.4; }
#montre .lecteur .suite { color:rgba(226,232,246,.6); font-size:13px; padding:4px 12px 10px; text-align:center; }
#montre .actions-f { position:absolute; z-index:2; left:0; right:0; bottom:calc(env(safe-area-inset-bottom,0px) + 12px); display:none; justify-content:center; gap:10px; padding:0 12px; pointer-events:none; }
#montre.actions-on .actions-f { display:flex; }
#montre .actions-f button { pointer-events:auto; height:48px; padding:0 22px; border-radius:999px; border:1px solid rgba(255,255,255,.18); background:rgba(10,14,30,.9); color:inherit;
  font:600 15px/1 var(--sans,system-ui,sans-serif); box-shadow:0 8px 26px rgba(0,0,0,.5); }
#montre .actions-f .dl { border-color:rgba(233,214,168,.6); color:#0b0d16; background:#e9d6a8; }
#montre .actions-f button:active { transform:scale(.95); }
#montre.plein .actions-f { display:none; }
`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const P = document.createElement("div");
  P.id = "montre"; P.setAttribute("role", "dialog"); P.setAttribute("aria-label", "Nova te montre");
  P.innerHTML = `<div class="barre"><div class="titre"><small>✦ Nova te montre</small><span></span></div>
<button class="r or" aria-label="Recommencer (touche R)">↻ R</button>
<button class="tourner" aria-label="Pivoter">⟳</button>
<button class="agrandir" aria-label="Plein écran">⤢</button>
<button class="chrome" aria-label="Ouvrir dans Chrome">↗ Chrome</button>
<button class="histo" aria-label="Déjà montré">✦</button>
<button class="ecrire" aria-label="Écrire à Nova">✎</button>
<button class="fermer" aria-label="Fermer">✕</button></div>
<button class="poignee" aria-label="Montrer les boutons">✦</button>
<div class="scene"><div class="msg"></div></div>
<div class="liste"><h4>Déjà montré</h4><div class="items"></div></div>
<div class="mot"><h4>Écrire à Nova · <b></b></h4><div class="ligne"><textarea rows="3" maxlength="8000" placeholder="Ton message… ou touche 🎤 et parle" aria-label="Message pour Nova"></textarea>
<button class="micro" type="button" aria-label="Dicter le message (parler à Nova)">🎤</button></div>
<div class="ecoute" role="status" aria-live="polite"></div>
<div class="actions"><button class="laisser" type="button">Plus tard</button><button class="partir" type="button" disabled>Envoyer ➤</button></div></div>
<div class="actions-f"><button class="dl" type="button">⤓ Télécharger</button><button class="pt" type="button">↗ Partager</button></div>
<div class="pastille" role="status" aria-live="polite"></div>`;
  document.body.appendChild(P);
  const scene = P.querySelector(".scene"), msg = P.querySelector(".msg"), items = P.querySelector(".items");

  let partages = [], ouvert = null, vue = null, rot = null, ticket = 0;
  // 2026-11-17 bouton ✦ : « vu » et « dernier ouvert » gardés sur le PC par appareil (srv, renvoyés par /api/montrer/liste,
  // notés par /api/montrer/ouvrir) ET ici en secours (localStorage). Le PC fait foi quand il les donne.
  let srv = { vus: [], dernier: null, connu: false }, frais = null;   // frais = ouverture toute fraîche, pas encore relue du PC
  const lireVus = () => { try { return JSON.parse(localStorage.getItem("nova-montre-vus") || "[]"); } catch (x) { return []; } };
  const lireDernier = () => { try { return localStorage.getItem("nova-montre-dernier") || null; } catch (x) { return null; } };
  const vusTous = () => { const v = lireVus(); for (const x of srv.vus) if (!v.includes(x)) v.push(x); return v; };
  const noterVu = id => {
    try { const v = lireVus().filter(x => x !== id); v.push(id); localStorage.setItem("nova-montre-vus", JSON.stringify(v.slice(-40))); } catch (x) {}
    try { localStorage.setItem("nova-montre-dernier", id); } catch (x) {}
    srv.vus = srv.vus.filter(x => x !== id).concat(id); srv.dernier = id;
    frais = { id, t: Date.now() };
  };
  // Le bouton ✦ : la plus récente pas encore vue (= nouvelle, montrée il y a moins de 6 h), sinon la dernière qu'il a
  // lui-même ouverte (même plus ancienne dans la liste), sinon la plus récente. partages = du plus récent au plus ancien.
  function choisirBouton(partages, vus, dernier, maintenant) {
    const neuves = partages.filter(p => !vus.includes(p.id) && maintenant - p.t * 1000 < RECENT).sort((x, y) => y.t - x.t);
    if (neuves.length) return neuves[0];
    return partages.find(p => p.id === dernier) || partages[0] || null;
  }
  const dire = t => { msg.textContent = t || ""; msg.classList.toggle("vu", !!t); };
  const heure = t => { try { return new Date(t * 1000).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" }); } catch (x) { return ""; } };

  function poserBouton() {
    if ($("btnMontre")) return;
    const ref = $("btnReglages");
    if (!ref || !ref.parentNode) return;
    const b = document.createElement("button");
    b.id = "btnMontre"; b.type = "button"; b.setAttribute("aria-label", "Ce que Nova m'a montré"); b.textContent = "✦";
    // 2026-11-25 (4) rien de neuf : la dernière page ouverte AVEC la liste de tout ce qui a été montré (SNCF, etc.)
    b.onclick = () => { const vus = vusTous(), tous = partages.concat(locaux.filter(x => !partages.some(p => p.id === x.id)));
      const p = choisirBouton(tous, vus, (srv.connu && srv.dernier) || lireDernier(), Date.now()); if (!p) return;
      const deja = vus.includes(p.id); ouvrir(p, !deja, deja); };
    ref.parentNode.insertBefore(b, ref);
  }

  function disposer() {
    if (ytPlein) return tournerYoutube();   // 28/12 vidéo en plein écran : la page derrière garde sa taille et sa position
    if (!vue || (vue.tagName !== "IFRAME" && vue.tagName !== "IMG")) return;   // lecteur de fichier : il se met en page seul
    const r = scene.getBoundingClientRect();
    const aw = Math.max(50, r.width), ah = Math.max(50, r.height);
    const paysageEcran = aw >= ah;
    const veutPaysage = ouvert && (ouvert.paysage || (ouvert.taille && ouvert.taille[0] > ouvert.taille[1]));
    // 2026-12-07 plein écran demandé par la page (⤢ de l'atelier) : vidéo en paysage, écran resté en portrait -> on tourne
    const tourne = pleinPage ? (pleinPage.paysage && !paysageEcran) : rot === null ? (!!veutPaysage && !paysageEcran) : rot;
    if (vue.tagName === "IFRAME") {
      let w, h;
      if (ouvert.taille) { [w, h] = ouvert.taille; }
      else { w = tourne ? ah : aw; h = tourne ? aw : ah; }
      const defile = hauteur > 0 && !ouvert.taille && !tourne;   // 28/12 la page a donné sa hauteur : la scène défile à sa place
      P.classList.toggle("defile", defile);
      if (defile) { w = Math.max(50, scene.clientWidth); h = Math.max(ah, hauteur); }
      else if (yt && yt.dataset.carre) fermerYoutube();   // page tournée à la main : plus de carré où se poser
      const s = ouvert.taille ? (tourne ? Math.min(aw / h, ah / w) : Math.min(aw / w, ah / h)) : 1;
      const cle = w + "x" + h + "/" + tourne + "/" + s + "/" + defile;   // 17/11 : rien ne change = on ne touche pas l'iframe (pas de relayout de la vidéo)
      if (vue.dataset.pose === cle) return;
      vue.dataset.pose = cle;
      vue.style.width = w + "px"; vue.style.height = h + "px";
      vue.style.top = defile ? "0" : "";
      vue.style.transform = defile ? "translate(-50%,0)" : `translate(-50%,-50%) rotate(${tourne ? 90 : 0}deg) scale(${s})`;
    } else {
      const nw = vue.naturalWidth || 1, nh = vue.naturalHeight || 1;
      const s = tourne ? Math.min(aw / nh, ah / nw) : Math.min(aw / nw, ah / nh);
      vue.style.width = nw * s + "px"; vue.style.height = nh * s + "px";
      vue.style.transform = `translate(-50%,-50%) rotate(${tourne ? 90 : 0}deg)`;
    }
  }

  // 2026-12-28 « lire YouTube dans ta page » : la page montrée (cadre protégé, sa CSP refuse tout autre site) demande une
  // vidéo et c'est ICI que le lecteur se pose, exactement sur le carré de l'image. Côté page : interface/commun/nova-video.js.
  // Messages {nova:"montre", …} : hauteur (toute la page : c'est alors la scène qui défile, donc la vidéo suit sans aucun
  // retard) ; youtube:"<id>", carre:[x,y,l,h] ; youtubeCarre:[…] (la liste a bougé) ou null (l'image n'est plus là).
  // Le sandbox n'a pas allow-popups : rien dans la vidéo ne peut ouvrir l'appli YouTube. strict-origin : sans référent,
  // YouTube répond « erreur 153 ». Le cadre n'est JAMAIS déplacé dans le document : il se rechargerait (retour au début).
  let yt = null, hauteur = 0;
  const okCarre = c => Array.isArray(c) && c.length === 4 && c.every(n => typeof n === "number" && isFinite(n) && Math.abs(n) < 1e5) && c[2] > 40 && c[3] > 40;
  function poserCarre(c) { yt.style.left = vue.offsetLeft - vue.offsetWidth / 2 + c[0] + "px"; yt.style.top = c[1] + "px"; yt.style.width = c[2] + "px"; yt.style.height = c[3] + "px"; yt.classList.toggle("mini", c[3] < 150); }
  function ouvrirYoutube(id, carre) {
    if (!vue || !/^[A-Za-z0-9_-]{11}$/.test(id)) return false;
    if (yt && yt.dataset.id === id) return true;   // double appui
    if (yt) { yt.remove(); yt = null; }   // une seule vidéo à la fois
    yt = document.createElement("div"); yt.className = "yt"; yt.dataset.id = id;
    const f = document.createElement("iframe"), b = document.createElement("button"), g = document.createElement("button");
    f.setAttribute("sandbox", SANDBOX_WEB.replace(/ allow-popups\S*/g, ""));
    f.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture");
    f.referrerPolicy = "strict-origin-when-cross-origin"; f.title = "Vidéo";
    f.src = "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&playsinline=1&rel=0&hl=fr&fs=0";   // fs=0 : un seul bouton plein écran, le nôtre
    b.type = g.type = "button"; b.className = "stop"; b.textContent = "✕"; b.setAttribute("aria-label", "Fermer");
    b.onclick = () => yt && yt.classList.contains("plein") && yt.dataset.carre ? pleinYoutube(false) : fermerYoutube();
    g.className = "grand"; g.setAttribute("aria-label", "Plein écran"); g.onclick = () => pleinYoutube(true);
    g.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
    yt.append(f, b, g); P.classList.remove("liste-on");
    if (okCarre(carre) && P.classList.contains("defile")) { yt.dataset.carre = "1"; poserCarre(carre); }
    else yt.classList.add("plein");   // page sans hauteur (ancienne page, page tournée) : par-dessus, comme avant
    scene.appendChild(yt);
    Retour.ouvrir("montre-youtube", () => fermerYoutube(true));
    return true;
  }
  let ytPlein = 0, ytDefil = 0;   // ytPlein : numéro de l'entrée en plein écran (0 = dans le carré)
  function tournerYoutube() { if (yt && ytPlein) yt.classList.toggle("tourne", innerHeight > innerWidth); }
  function pleinYoutube(on, parRetour) {
    if (!yt || on === !!ytPlein) return;
    if (on) {
      const n = ytPlein = Date.now(); ytDefil = scene.scrollTop;
      yt.classList.add("plein"); P.classList.remove("liste-on", "mot-on");
      Retour.ouvrir("montre-youtube-plein", () => pleinYoutube(false, true));
      // vrai plein écran + verrou paysage ; si le téléphone refuse (ou ne répond pas), la vidéo est tournée d'un quart de tour
      const verrou = () => { try { const o = screen.orientation; if (o && o.lock && yt && ytPlein === n) { window.NovaPaysage = true; return o.lock("landscape"); } } catch (x) {} };
      let r = null; try { r = !document.fullscreenElement && P.requestFullscreen ? P.requestFullscreen({ navigationUI: "hide" }) : null; } catch (x) {}
      const fini = () => { if (ytPlein === n) tournerYoutube(); };
      Promise.resolve(r).catch(() => {}).then(verrou).then(() => setTimeout(fini, 120), fini); setTimeout(fini, 1200);
    } else {
      ytPlein = 0; yt.classList.remove("plein", "tourne");
      if (!parRetour) Retour.fermer("montre-youtube-plein");
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      if (!verrouPose) orienter(false, 0);
      const d = ytDefil, remettre = () => { if (!ytPlein && P.classList.contains("defile")) { disposer(); scene.scrollTop = d; } };
      remettre(); setTimeout(remettre, 60); setTimeout(remettre, 400);
    }
  }
  function fermerYoutube(parRetour) {
    if (!yt) return;
    pleinYoutube(false);
    const id = yt.dataset.id; yt.remove(); yt = null;   // cadre retiré = vidéo et son arrêtés
    if (!parRetour) Retour.fermer("montre-youtube");
    if (vue && vue.contentWindow) { try { vue.contentWindow.postMessage({ nova: "montre-youtube", fin: id }, "*"); } catch (x) {} }
    disposer();
  }

  function fermerVue() {
    ticket++;
    fermerYoutube(); hauteur = 0; P.classList.remove("defile"); scene.scrollTop = 0;
    if (vue) {
      for (const m of vue.querySelectorAll ? vue.querySelectorAll("audio,video") : []) { try { m.pause(); m.removeAttribute("src"); m.load(); } catch (x) {} }
      if (vue.tagName === "IFRAME" || vue.tagName === "IMG") { try { vue.src = "about:blank"; } catch (x) {} }
      vue.remove(); vue = null;
    }
    fic = null;
    if (pleinPage) { pleinPage = null; P.classList.remove("plein", "plein-page"); Retour.fermer("montre-plein"); }
    P.classList.remove("clavier", "fichier", "actions-on");
    if (verrouPose) orienter(false, 0);
  }

  // 17/11 : la page montrée (cadre protégé) n'a pas le droit de verrouiller l'écran elle-même ; elle le demande ici.
  // Vrai paysage = le clavier du téléphone tourne aussi, et écrire ne remet plus en portrait.
  let verrouPose = false;
  // 2026-12-07 ⤢ de l'atelier musique : la page (cadre protégé, plein écran refusé) se met en plein écran simulé et le
  // demande ici : le panneau passe en vrai plein écran (le toucher dans le cadre compte comme geste), tourne en paysage
  // (verrou, sinon rotation CSS par disposer), retour d'Android ou sortie du plein écran = la page revient à l'atelier.
  let pleinPage = null;
  function pleinDePage(on, paysage, direPage) {
    if (on) {
      if (pleinPage) return;
      pleinPage = { paysage: paysage !== false };
      P.classList.add("plein", "plein-page"); P.classList.remove("liste-on", "mot-on");
      Retour.ouvrir("montre-plein", () => pleinDePage(false, false, true, true));
      const tourner = () => { if (pleinPage && pleinPage.paysage) orienter(true, 0); setTimeout(disposer, 60); setTimeout(disposer, 400); };
      let r = null;
      try { const f = !document.fullscreenElement && (P.requestFullscreen || P.webkitRequestFullscreen); if (f) r = f.call(P); } catch (x) { r = null; }
      if (r && r.then) r.then(tourner, tourner); else tourner();
    } else {
      if (!pleinPage) return;
      pleinPage = null;
      P.classList.remove("plein", "plein-page");
      if (!arguments[3]) Retour.fermer("montre-plein");
      if (document.fullscreenElement) { try { document.exitFullscreen().catch(() => {}); } catch (x) {} }
      if (!(ouvert && ouvert.paysage)) orienter(false, 0);
      if (direPage && vue && vue.contentWindow) { try { vue.contentWindow.postMessage({ nova: "montre-plein", on: false }, "*"); } catch (x) {} }
    }
    disposer(); setTimeout(disposer, 60); setTimeout(disposer, 400);
  }
  function orienter(paysage, n) {
    let p = Promise.resolve(false);
    try {
      const o = screen.orientation;
      // 2026-12-05 : window.NovaPaysage = cette page a le droit de tourner (appli.js ne remet pas le portrait par-dessus)
      if (paysage && o && o.lock) { window.NovaPaysage = true; p = o.lock("landscape").then(() => { verrouPose = true; return true; }, () => false); }
      else if (!paysage) { verrouPose = false; window.NovaPaysage = false; if (o && o.unlock) o.unlock(); if (window.NovaAppli && NovaAppli.portrait) NovaAppli.portrait(); }
    } catch (x) {}
    p.then(ok => { if (n && vue && vue.contentWindow) { try { vue.contentWindow.postMessage({ nova: "montre-orientation", n, ok }, "*"); } catch (x) {} } });
  }

  // 2026-11-25 fichiers envoyés par Nova (PDF, son, vidéo, texte, image) : Télécharger sous le vrai nom, Partager (feuille
  // de partage du téléphone). Le fichier passe par l'URL à ticket ; jamais l'URL elle-même n'est partagée.
  const okUrl = u => typeof u === "string" && /^\/montre\/[A-Za-z0-9_-]{43}\//.test(u);
  const PRECHARGE = 60 * 1024 * 1024;   // au-delà (grosse vidéo), le fichier n'est pris qu'au toucher
  let fic = null;
  const poids = o => !o ? "" : o < 1024 * 1024 ? Math.max(1, Math.round(o / 1024)) + " Ko" : (o / 1048576).toFixed(o < 10485760 ? 1 : 0).replace(".", ",") + " Mo";
  function poserActions(d, src) {
    fic = { nom: String(d.nom || "fichier").slice(0, 150), mime: String(d.mime || "application/octet-stream"), src,
      dl: (NA.base || NA.baseUtile || "") + d.dl, octets: +d.octets || 0, blob: null, promesse: null };
    P.classList.add("actions-on");
    if (fic.octets && fic.octets <= PRECHARGE) charger(fic).catch(() => {});
  }
  function charger(f) {
    if (!f.promesse) f.promesse = fetch(f.src, { credentials: "omit", referrerPolicy: "no-referrer" })
      .then(r => { if (!r.ok) throw new Error("http " + r.status); return r.blob(); })
      .then(b => (f.blob = b), e => { f.promesse = null; throw e; });
    return f.promesse;
  }
  function telecharger() {
    const f = fic; if (!f) return;
    const a = document.createElement("a");
    let tmp = null;
    if (f.blob) { tmp = URL.createObjectURL(f.blob); a.href = tmp; } else a.href = f.dl;   // sinon : Content-Disposition du PC
    a.download = f.nom; a.rel = "noopener"; a.style.display = "none";
    document.body.appendChild(a); a.click(); a.remove();
    if (tmp) setTimeout(() => URL.revokeObjectURL(tmp), 60000);
    annoncer("⤓ " + f.nom, 2600);
  }
  async function partager() {
    const f = fic; if (!f) return;
    try {
      if (navigator.share && navigator.canShare) {
        const b = f.blob || await charger(f);
        const file = new File([b], f.nom, { type: f.mime.split(";")[0] });
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: f.nom }); return; }
      }
    } catch (x) { if (x && x.name === "AbortError") return; }
    telecharger();
    annoncer("Partage direct impossible ici : le fichier est téléchargé, partage-le depuis tes fichiers.", 4200);
  }
  function fiche(L, icone, texte, sous) {
    const c = document.createElement("div"); c.className = "fiche";
    const b = document.createElement("b"); b.textContent = icone; c.appendChild(b);
    const t = document.createElement("div"); t.textContent = texte; c.appendChild(t);
    if (sous) { const s = document.createElement("small"); s.textContent = sous; c.appendChild(s); }
    L.appendChild(c);
  }
  function rendrePages(L, d, n, essais) {
    L.textContent = "";
    const pages = (Array.isArray(d.pages) ? d.pages : []).filter(okUrl);
    if (pages.length) {
      for (const u of pages) {
        const im = document.createElement("img"); im.className = "page"; im.alt = ""; im.decoding = "async"; im.referrerPolicy = "no-referrer";
        im.src = (NA.base || NA.baseUtile || "") + u; L.appendChild(im);
      }
      const nb = +d.nb_pages || 0;
      if (nb > pages.length) { const s = document.createElement("div"); s.className = "suite"; s.textContent = `${pages.length} pages sur ${nb} en aperçu : télécharge le PDF pour la suite.`; L.appendChild(s); }
      return;
    }
    const nom = (fic && fic.nom) || "PDF", sous = fic ? poids(fic.octets) : "";
    if (d.apercu === "en cours" && essais < 30) {
      fiche(L, "PDF", nom, (sous ? sous + " · " : "") + "aperçu en préparation… (Télécharger marche déjà)");
      setTimeout(async () => {
        if (n !== ticket || !ouvert) return;
        let d2 = null;
        try { const r = await fetch("/api/montrer/ouvrir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: ouvert.id }) }); d2 = r.ok ? await r.json() : null; } catch (x) {}
        if (n === ticket && vue === L) rendrePages(L, d2 && d2.type === "fichier" ? d2 : d, n, essais + 1);
      }, 1000);
      return;
    }
    fiche(L, "PDF", nom, (sous ? sous + " · " : "") + "pas d'aperçu : touche Télécharger pour l'ouvrir.");
  }
  function lecteur(d, n, src) {
    const L = document.createElement("div"); L.className = "lecteur";
    const g = d.genre, nom = (fic && fic.nom) || d.titre || "Fichier", sous = fic ? poids(fic.octets) : "";
    if (g === "pdf") rendrePages(L, d, n, 0);
    else if (g === "audio") {
      fiche(L, "♪", nom, sous);
      const a = document.createElement("audio"); a.controls = true; a.preload = "metadata"; a.src = src; L.appendChild(a);
    } else if (g === "video") {
      const v = document.createElement("video"); v.controls = true; v.playsInline = true; v.preload = "metadata"; v.src = src; L.appendChild(v);
    } else if (g === "texte") {
      const pre = document.createElement("pre"); pre.textContent = "…"; L.appendChild(pre);
      (fic ? charger(fic) : fetch(src).then(r => r.blob())).then(b => b.slice(0, 2000000).text())
        .then(t => { if (n === ticket) pre.textContent = t; }, () => { if (n === ticket) pre.textContent = "Le texte n'arrive pas."; });
    } else fiche(L, "DOC", nom, (sous ? sous + " · " : "") + "pas d'aperçu ici : touche Télécharger pour l'ouvrir.");
    return L;
  }

  // 2026-11-25 liens envoyés par le PC (telephone.py lien) : une carte cliquable dans le fil, jamais le panneau
  const okLien = u => { try { const x = new URL(u); return (x.protocol === "https:" || x.protocol === "http:") && !!x.hostname; } catch (e) { return false; } };
  const marquerLien = id => { noterVu(id); fetch("/api/montrer/ouvrir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => {}); };
  function deposerLiens() {
    const vus = vusTous();
    const neufs = partages.filter(p => p.type === "lien" && okLien(p.url) && !vus.includes(p.id) && Date.now() - p.t * 1000 < RECENT).sort((x, y) => x.t - y.t);
    if (!neufs.length || typeof afficher !== "function") return;
    for (const p of neufs) {
      const titre = String(p.titre || "").replace(/[\[\]\n]/g, " ").trim() || "Ouvrir le lien";
      try { afficher({ id: "lien-" + p.id, qui: "nova", conv: "nova", texte: "[" + titre + "](" + p.url + ")" }); } catch (x) {}
      marquerLien(p.id);
    }
    try { if (window.NovaHisto && !NovaHisto.ouvert()) NovaHisto.basculer(true, true); } catch (x) {}
    try { vib([12, 60, 12]); } catch (x) {}
    try { toast(neufs.length > 1 ? "🔗 " + neufs.length + " liens dans le fil : touche une carte" : "🔗 Lien reçu : touche la carte pour l'ouvrir", 4200); } catch (x) {}
  }

  // 2026-11-25 secours du panneau : gros bouton « Ouvrir le lien » (navigateur / appli du site) ou « Réessayer »
  function boutonLien(url, titre, reessayer, auto) {
    msg.textContent = "";
    const t = document.createElement("div");
    t.textContent = !url ? "La page ne charge pas." : auto ? "Ce site refuse de s'afficher dans Nova : il s'ouvre dans Chrome. Reviens ici quand tu veux, tout reste dans ✦." : "Ce site ne s'affiche pas dans Nova.";
    msg.appendChild(t);
    const b = document.createElement(url ? "a" : "button");
    b.className = "gros";
    if (url) {
      b.href = (window.NovaChrome && NovaChrome.href(url)) || url; b.target = "_blank"; b.rel = "noopener noreferrer";   // 2026-11-25 (2) vrai Chrome
      b.textContent = "↗ Ouvrir dans Chrome";
      const s = document.createElement("small");
      try { s.textContent = new URL(url).hostname.replace(/^www\./, ""); } catch (x) {}
      b.appendChild(s);
      // 2026-11-25 (4) le panneau RESTE ouvert (liste « Déjà montré » pour revenir à une autre page)
    } else { b.type = "button"; b.textContent = "↻ Réessayer"; b.onclick = () => reessayer && reessayer(); }
    msg.appendChild(b);
    msg.classList.add("vu");
  }

  // 2026-11-25 (4) « les étoiles ouvrent dans Nova » : un lien s'ouvre DANS le panneau (avec la liste « Déjà montré »
  // pour revenir aux trajets SNCF…). Le PC dit si le site accepte d'être dans un cadre (integrable) ; sinon Chrome
  // s'ouvre tout seul par-dessus et le panneau reste là, avec le lien dans la liste et un gros bouton. ↗ = Chrome.
  const SANDBOX_WEB = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox";
  const versChrome = url => { if (!okLien(url)) return false; try { if (window.NovaChrome && NovaChrome.ouvrir(url)) return true; } catch (x) {}
    try { return !!window.open(url, "_blank", "noopener,noreferrer"); } catch (x) { return false; } };
  let locaux = [];   // liens ouverts depuis « À voir » : gardés dans la liste de ce panneau
  async function ouvrirLien(p, main, n) {
    let d = p.direct ? p : null;
    if (!d) {
      try {
        const r = await fetch("/api/montrer/ouvrir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: p.id }) });
        d = r.ok ? await r.json() : null;
      } catch (x) { d = null; }
      if (!d) d = { url: p.url, integrable: null };   // PC muet : le lien est connu, on l'ouvre quand même
    }
    if (n !== ticket) return;
    const url = typeof d.url === "string" && okLien(d.url) ? d.url : p.url;
    if (!okLien(url)) return dire("Rien à afficher ici.");
    let memeOrigine = false; try { memeOrigine = new URL(url).origin === location.origin; } catch (x) {}
    ouvert = Object.assign({}, p, { url, taille: null, paysage: false, type: "lien" });
    if (d.integrable === true && !memeOrigine) {
      vue = document.createElement("iframe");
      vue.setAttribute("sandbox", SANDBOX_WEB);
      vue.setAttribute("allow", "autoplay; fullscreen; clipboard-write");
      vue.referrerPolicy = "no-referrer";
      vue.title = p.titre || "Lien";
      let charge = false;
      vue.onload = () => { charge = true; if (n === ticket) dire(""); };
      vue.src = url;
      scene.appendChild(vue); disposer();
      setTimeout(() => { if (n === ticket && !charge) boutonLien(url, p.titre); }, 8000);
      return;
    }
    boutonLien(url, p.titre, null, !!main);   // le site refuse le cadre : Chrome par-dessus, le panneau et la liste restent
    rendreListe(); P.classList.add("liste-on");   // au retour de Chrome : la liste de tout ce qui a été montré est là
    if (main) versChrome(url);
  }

  async function ouvrir(p, main, liste) {
    if (!p) return;
    const n = ++ticket;
    fermerVue(); ticket = n;
    ouvert = p; rot = null; noterVu(p.id);
    P.querySelector(".titre span").textContent = p.titre || "Nova te montre";
    P.classList.remove("liste-on", "plein", "externe"); if (!window.NovaDicteeTel) P.classList.remove("mot-on");   // 2026-12-22 une dictée en cours ne disparaît jamais
    Retour.ouvrir("montre", fermer);   // geste retour d'Android = ferme le panneau (revient au fil de Nova)
    P.classList.add("vu"); requestAnimationFrame(() => P.classList.add("on"));
    if (p.type === "lien") {
      P.classList.add("externe", "fichier");
      if (p.direct && !partages.some(x => x.id === p.id)) locaux = [p].concat(locaux.filter(x => x.id !== p.id)).slice(0, 10);
      rendreListe(); if (liste) P.classList.add("liste-on");
      dire("Ça arrive…");
      return ouvrirLien(p, main, n);
    }
    rendreListe(); if (liste) P.classList.add("liste-on");
    dire("Ça arrive…");
    let d = null;
    try {
      const r = await fetch("/api/montrer/ouvrir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: p.id }) });
      d = r.ok ? await r.json() : null;
      if (!r.ok) return n === ticket && dire(r.status === 401 ? "Reconnecte l'appli au PC (scanne le QR code), puis réessaie." :
        r.status === 404 ? "Ce n'est plus sur le PC." : "Le PC ne répond pas.");
    } catch (x) { return n === ticket && dire("Le PC ne répond pas."); }
    if (n !== ticket) return;
    // 2026-11-25 une adresse d'un autre site (Back Market…) refuse d'être dans un cadre : jamais d'attente, un gros bouton
    if (d && typeof d.url === "string" && okLien(d.url) && !okUrl(d.url)) { boutonLien(d.url, d.titre || p.titre); return; }
    if (!d || typeof d.url !== "string" || !/^\/montre\/[A-Za-z0-9_-]{43}\//.test(d.url)) return dire("Rien à afficher ici.");
    ouvert = Object.assign({}, p, { taille: Array.isArray(d.taille) ? d.taille : null, paysage: !!d.paysage, type: d.type });
    const src = (NA.base || NA.baseUtile || "") + d.url;
    if (okUrl(d.dl)) poserActions(d, src);
    if (d.type === "fichier") {   // 2026-11-25 PDF (pages en images), son, vidéo, texte, document : lu ici, jamais dans un cadre
      P.classList.add("fichier");
      vue = lecteur(d, n, src);
      dire("");
    } else if (d.type === "image") {
      vue = document.createElement("img"); vue.className = "vue"; vue.alt = p.titre || "";
      vue.onload = () => { dire(""); disposer(); };
      vue.onerror = () => dire("L'image n'arrive pas.");
      vue.referrerPolicy = "no-referrer";
      vue.src = src;
    } else {
      vue = document.createElement("iframe");
      vue.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
      vue.setAttribute("allow", "autoplay; fullscreen");
      vue.referrerPolicy = "no-referrer";
      vue.title = p.titre || "Page";
      let charge = false;
      vue.onload = () => { charge = true; if (n === ticket) dire(""); };
      vue.src = src;
      // 2026-11-25 jamais bloqué sur « Ça arrive… » : 8 s sans chargement = on le dit, avec de quoi réessayer
      setTimeout(() => { if (n === ticket && !charge) boutonLien(null, p.titre, () => ouvrir(p, true)); }, 8000);
    }
    scene.appendChild(vue);
    disposer();
    if (main && P.requestFullscreen && false) P.requestFullscreen().catch(() => {});
  }

  function fermer() {
    quitterDictee();   // 2026-12-22 fermer pendant une dictée = elle part quand même, en entier
    Retour.fermer("montre");
    fermerVue(); ouvert = null;
    P.classList.remove("on", "liste-on", "mot-on");
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setTimeout(() => { if (!ouvert) P.classList.remove("vu"); suivant(); }, 380);
  }

  function rendreListe() {
    items.innerHTML = "";
    const tous = partages.concat(locaux.filter(x => !partages.some(p => p.id === x.id))).sort((x, y) => (+y.t || 0) - (+x.t || 0));
    if (!tous.length) { items.innerHTML = '<div style="padding:8px 12px;color:rgba(226,232,246,.5)">Rien pour l\'instant.</div>'; return; }
    for (const p of tous) {
      const b = document.createElement("button");
      if (ouvert && ouvert.id === p.id) b.className = "ici";
      b.textContent = p.titre || "Sans titre";
      const genre = p.type === "fichier" ? ({ pdf: "PDF", audio: "Son", video: "Vidéo", texte: "Texte" }[p.genre] || "Fichier") : p.type === "image" ? "Image" : p.type === "lien" ? "Lien" : "Page";
      const s = document.createElement("small"); s.textContent = genre + " · " + heure(p.t); b.appendChild(s);
      b.onclick = () => ouvrir(p, true);
      items.appendChild(b);
    }
  }

  function suivant() {   // le plus ancien pas encore vu (et récent) : Ambre, puis Myrtille…
    if (ouvert || P.classList.contains("vu")) return;
    if (document.visibilityState !== "visible") return;
    const bur = $("bur"); if (bur && bur.classList.contains("vu")) return;   // la prise en main du PC passe avant
    const vus = vusTous();
    const a = partages.filter(p => p.type !== "lien" && !vus.includes(p.id) && Date.now() - p.t * 1000 < RECENT).sort((x, y) => x.t - y.t)[0];
    if (a) ouvrir(a, false);
  }

  let pause = 0, enCours = false, connus = null;
  async function sonder() {
    if (enCours || Date.now() < pause || document.visibilityState !== "visible") return;
    enCours = true;
    try {
      const r = await fetch("/api/montrer/liste?liens=1", { cache: "no-store" });
      if (r.status === 404) { pause = Date.now() + 60000; return; }   // PC pas encore à jour : on se tait
      if (!r.ok) return;
      const d = await r.json();
      partages = Array.isArray(d.partages) ? d.partages.filter(p => p && typeof p.id === "string") : [];
      // 2026-11-25 un envoi qui arrive pendant qu'autre chose est ouvert : petite pastille (pas d'interruption)
      deposerLiens();   // 2026-11-25 un lien reçu : carte dans le fil + petit avis (même si un panneau est ouvert)
      if (connus && ouvert) { const nv = partages.find(p => p.type !== "lien" && !connus.has(p.id) && Date.now() - p.t * 1000 < RECENT); if (nv) annoncer("✦ Nouveau : « " + (nv.titre || "envoi") + " » (touche ✦ dans la barre)", 4200); }
      connus = new Set(partages.map(p => p.id));
      if (Array.isArray(d.vus)) {   // PC à jour : son état fait foi (sans écraser une ouverture toute fraîche pas encore notée)
        srv = { vus: d.vus.filter(x => typeof x === "string"), dernier: typeof d.dernier === "string" ? d.dernier : null, connu: true };
        if (frais && Date.now() - frais.t < 15000) { srv.vus = srv.vus.filter(x => x !== frais.id).concat(frais.id); srv.dernier = frais.id; }
      }
      poserBouton();
      const b = $("btnMontre"); if (b) b.classList.toggle("vu", partages.length > 0);
      if (P.classList.contains("liste-on")) rendreListe();
      suivant();
    } catch (x) {} finally { enCours = false; }
  }

  P.querySelector(".fermer").onclick = () => fermer();
  P.querySelector(".chrome").onclick = () => { if (ouvert && ouvert.type === "lien" && okLien(ouvert.url)) { versChrome(ouvert.url); annoncer("↗ Ouvert dans Chrome : reviens ici avec retour", 3000); } };
  P.querySelector(".histo").onclick = () => { rendreListe(); P.classList.remove("mot-on"); P.classList.toggle("liste-on"); };
  P.querySelector(".tourner").onclick = () => {
    const r = scene.getBoundingClientRect();
    const veut = ouvert && (ouvert.paysage || (ouvert.taille && ouvert.taille[0] > ouvert.taille[1]));
    const actuel = rot === null ? (!!veut && r.width < r.height) : rot;
    rot = !actuel; disposer();
  };
  P.querySelector(".agrandir").onclick = () => {
    P.classList.add("plein"); P.classList.remove("liste-on", "mot-on");
    try { if (P.requestFullscreen && !document.fullscreenElement) P.requestFullscreen().then(() => { try { screen.orientation.lock("landscape").catch(() => {}); } catch (x) {} }).catch(() => {}); } catch (x) {}
    setTimeout(disposer, 60); setTimeout(disposer, 400);
  };
  P.querySelector(".poignee").onclick = () => { P.classList.remove("plein"); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); setTimeout(disposer, 60); setTimeout(disposer, 400); };
  P.querySelector(".r").onclick = () => { try { vue && vue.contentWindow && vue.contentWindow.postMessage({ nova: "touche", key: "r", code: "KeyR" }, "*"); } catch (x) {} };
  scene.addEventListener("click", e => { if (e.target === scene) { P.classList.remove("liste-on"); if (!zone.value.trim() && !window.NovaDicteeTel) P.classList.remove("mot-on"); } });
  addEventListener("message", e => {
    if (!vue || vue.tagName !== "IFRAME" || e.source !== vue.contentWindow) return;
    const d = e.data || {};
    if (d.nova === "montre" && typeof d.orientation === "string") return orienter(d.orientation === "paysage", typeof d.n === "number" ? d.n : 0);
    if (d.nova === "montre" && typeof d.youtube === "string") {   // 28/12 : la réponse dit à la page que l'appli sait le faire
      const ok = ouvrirYoutube(d.youtube, d.carre); try { vue.contentWindow.postMessage({ nova: "montre-youtube", ok }, "*"); } catch (x) {} return;
    }
    if (d.nova === "montre" && typeof d.hauteur === "number" && d.hauteur > 0 && d.hauteur < 6e4) { hauteur = Math.ceil(d.hauteur); return disposer(); }
    if (d.nova === "montre" && "youtubeCarre" in d) { if (yt && yt.dataset.carre) okCarre(d.youtubeCarre) ? poserCarre(d.youtubeCarre) : fermerYoutube(); return; }
    if (d.nova === "montre" && d.clavier === true) P.classList.add("clavier");
    if (d.nova === "montre" && typeof d.plein === "boolean") return pleinDePage(d.plein, d.paysage, false);
    if (d.nova === "ouvrir-appli" && (d.cle === "lecture-vue" || d.cle === "lecture") && window.NovaApplis) { fermer(); NovaApplis.lancer(d.cle); }   // 05/12 : page montrée -> vraie appli (micro + sauvegarde)
  });
  addEventListener("resize", () => { disposer(); setTimeout(disposer, 250); });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && yt && ytPlein) pleinYoutube(false);   // retour d'Android = sortie du plein écran : la vidéo revient dans son carré
    if (!document.fullscreenElement) { if (pleinPage) pleinDePage(false, false, true); P.classList.remove("plein"); }
    setTimeout(disposer, 60); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { pause = 0; sonder(); } });

  // 2026-11-17 bouton ✎ « Écrire à Nova » (dans la barre, à côté de la croix) : un message GÉNÉRAL, sans quitter la page.
  // Il part par la même file que les messages écrits de l'appli (Sortie d'index.html : gardé dans IndexedDB, renvoyé tout
  // seul tant que le PC ne répond pas, sans doublon grâce au mid), conv « nova », avec le nom de la page en tête.
  // Secours si la file de l'appli manque : petite file locale (localStorage) renvoyée de la même façon vers /api/message.
  const mot = P.querySelector(".mot"), zone = mot.querySelector("textarea"), partir = mot.querySelector(".partir"), pastille = P.querySelector(".pastille");
  const composer = (texte, titre) => `[Écrit sur le téléphone depuis la page « ${titre || "Nova te montre"} »] ${texte}`;
  let pastT = 0;
  const annoncer = (t, ms = 2600, cls = "") => { pastille.textContent = t; pastille.classList.remove("parti", "garde"); if (cls) pastille.classList.add(cls); pastille.classList.add("vu"); clearTimeout(pastT); pastT = setTimeout(() => pastille.classList.remove("vu"), ms); };
  const garderBrouillon = t => { try { t ? localStorage.setItem("nova-montre-mot", t) : localStorage.removeItem("nova-montre-mot"); } catch (x) {} };
  const ajusterZone = () => { zone.style.height = "auto"; zone.style.height = Math.min(zone.scrollHeight + 2, innerHeight * 0.32) + "px"; partir.disabled = !zone.value.trim() && !window.NovaDicteeTel; };   // pendant une dictée : Envoyer reste actif
  function ouvrirMot() {
    mot.querySelector("h4 b").textContent = (ouvert && ouvert.titre) || "Nova te montre";
    if (!zone.value) { try { zone.value = localStorage.getItem("nova-montre-mot") || ""; } catch (x) {} }
    P.classList.remove("liste-on"); P.classList.add("mot-on"); ajusterZone();
    setTimeout(() => { try { zone.focus(); } catch (x) {} }, 40);
  }
  function fermerMot() { if (direct) return; P.classList.remove("mot-on"); try { zone.blur(); } catch (x) {} }

  const FILE = "nova-montre-mots";   // secours seulement
  const lireFile = () => { try { return JSON.parse(localStorage.getItem(FILE) || "[]"); } catch (x) { return []; } };
  const ecrireFile = l => { try { localStorage.setItem(FILE, JSON.stringify(l.slice(-30))); } catch (x) {} };
  let videEnCours = false;
  async function viderFile() {
    if (videEnCours) return; videEnCours = true;
    try {
      for (const it of lireFile()) {
        let ok = false, net = false;
        try {
          const h = { "Content-Type": "application/json" }; if (NA.jeton) h["X-Nova-Jeton"] = NA.jeton;
          const r = await fetch("/api/message", { method: "POST", headers: h, credentials: "same-origin", body: JSON.stringify({ texte: it.texte, conv: "nova", mid: it.mid }) });
          const d = r.ok ? await r.json().catch(() => null) : null;
          ok = !!(d && d.ok);
        } catch (x) { net = true; }
        const l = lireFile(), i = l.findIndex(x => x.mid === it.mid);
        if (i < 0) continue;
        if (ok) l.splice(i, 1);
        else { l[i].essais = (l[i].essais || 0) + 1; if (l[i].essais >= 40) { l[i].perdu = true; l.splice(i, 1); } }
        ecrireFile(l);
        if (!ok && net) break;   // pas de réseau : on retentera tout plus tard, dans l'ordre
      }
    } finally { videEnCours = false; }
  }
  async function deposer(texte) {
    if (typeof Sortie !== "undefined" && Sortie && typeof Sortie.ajouter === "function") {
      try { if (sessionSeq === Infinity) sessionSeq = seq; } catch (x) {}   // comme envoyer() de l'appli : la réponse sera lue ici aussi
      const it = await Sortie.ajouter({ kind: "texte", texte, conv: "nova" });
      Sortie.vider();
      const f = () => !Sortie._mem.has(it.mid) && !it.annule && !((it.essais || 0) >= 20); f.mid = it.mid; return f;
    }
    const mid = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
    ecrireFile(lireFile().concat({ mid, texte, t: Date.now() }));
    viderFile();
    const f = () => !lireFile().some(x => x.mid === mid); f.mid = mid; return f;
  }
  // 2026-12-22 « ça coupe mon message » : RIEN ne part avant le bouton Envoyer (ni pause, ni « c'est tout », ni minuterie).
  // Envoyer pendant la dictée = elle s'arrête, la fin est écrite, puis UN seul message part. Quitter la page pendant une
  // dictée = elle part quand même (et si le téléphone tue la page, elle part au prochain chargement : drapeau « envoi voulu »).
  const VEUT = "nova-montre-mot-envoyer", TIT = "nova-montre-mot-titre";
  let direct = null, titreMot = null, envoiDemande = false, partEnCours = false;
  const veut = (oui) => { envoiDemande = !!oui; try { if (oui) { localStorage.setItem(VEUT, "1"); localStorage.setItem(TIT, titreMot || (ouvert && ouvert.titre) || ""); } else { localStorage.removeItem(VEUT); localStorage.removeItem(TIT); } } catch (x) {} };
  async function partirMot() {   // le message entier, en un bloc
    if (partEnCours) return; partEnCours = true;
    try {
      const texte = zone.value.trim();
      if (!texte) { veut(false); if (perdus.length) await envoyerPerdus(); return; }
      let titre = titreMot || (ouvert && ouvert.titre); try { titre = titre || localStorage.getItem(TIT) || ""; } catch (x) {}
      const corps = composer(texte, titre);
      zone.value = ""; ajusterZone(); fermerMot(); etatE("");
      try { navigator.vibrate && navigator.vibrate(8); } catch (x) {}
      annoncer("Envoi à Nova…", 9000);
      let recu;
      try { recu = await deposer(corps); } catch (x) { zone.value = texte; garderBrouillon(texte); ajusterZone(); return annoncer("Pas pu garder le message : réessaie.", 4000); }
      garderBrouillon(""); veut(false); titreMot = null;   // effacés seulement quand le message est gardé dans la file
      if (document.visibilityState === "hidden" && recu.mid) {   // page quittée : une copie part tout de suite, même si l'appli est mise en veille (le PC dédoublonne par mid)
        try { const h = { "Content-Type": "application/json" }; if (NA.jeton) h["X-Nova-Jeton"] = NA.jeton; fetch("/api/message", { method: "POST", keepalive: true, credentials: "same-origin", headers: h, body: JSON.stringify({ texte: corps, conv: "nova", mid: recu.mid }) }).catch(() => {}); } catch (x) {}
      }
      if (perdus.length) envoyerPerdus();
      const debut = Date.now(); let prevenu = false;
      const t = setInterval(() => {
        if (recu()) { clearInterval(t); return annoncer("✓ Reçu par Nova", 2400); }
        if (!prevenu && Date.now() - debut > 6000) { prevenu = true; annoncer("Le PC ne répond pas encore : ton message est gardé, il partira tout seul.", 5000); }
        if (Date.now() - debut > 15 * 60000) clearInterval(t);
      }, 600);
    } finally { partEnCours = false; }
  }
  function envoyerMot() {   // bouton Envoyer (ou Ctrl+Entrée)
    if (direct) return finirDirect();
    if (dic || attente) {
      veut(true); etatE("J'écris la fin de ta dictée… puis ça part tout seul.", "ecrit"); annoncer("Ça part dès que ta dictée est écrite.", 4000);
      if (dic) dic.stop("envoyer");
      return;
    }
    return partirMot();
  }
  P.querySelector(".ecrire").onclick = () => P.classList.contains("mot-on") ? fermerMot() : ouvrirMot();
  mot.querySelector(".laisser").onclick = fermerMot;
  partir.onclick = envoyerMot;
  zone.addEventListener("input", () => { ajusterZone(); garderBrouillon(zone.value); });
  zone.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); envoyerMot(); } else if (e.key === "Escape") fermerMot(); });

  // 🎤 dans le cadre « Écrire à Nova » : dictée CONTINUE. Le micro de l'appli est emprunté ; à chaque pause, le morceau dit est
  // transcrit par le PC (/api/transcrire) en arrière-plan, dans l'ordre, et AJOUTÉ à la zone — rien n'est envoyé. Elle ne s'arrête
  // que sur 🎤 (texte gardé), Envoyer (tout part), « Plus tard » (gardé), ou en quittant la page (tout part).
  // Pendant toute la dictée et ses transcriptions : window.NovaDicteeTel = true → la voix de Nova attend (suite() d'index.html),
  // l'écoute mains libres ne repart pas, et un envoi précédent ne la coupe plus. Le son de la page montrée est baissé.
  const micB = mot.querySelector(".micro"), ligneE = mot.querySelector(".ecoute");
  let dic = null, attente = 0, chaine = Promise.resolve();
  const perdus = [];   // morceaux d'audio que le PC n'a pas pu écrire (3 essais) : jamais jetés
  const marquer = () => { window.NovaDicteeTel = !!(dic || attente || direct); ajusterZone(); };
  const etatE = (t, cls) => { ligneE.textContent = t || ""; ligneE.classList.toggle("vu", !!t); micB.classList.remove("on", "ecrit"); if (cls) micB.classList.add(cls); };
  // les fonctions et l'état de l'écran principal (index.html, même page) : lus avec garde, jamais supposés
  const g = n => { try { const f = { stopLecture: typeof stopLecture === "function" && stopLecture, arreterEcoute: typeof arreterEcoute === "function" && arreterEcoute,
    maj: typeof maj === "function" && maj, suite: typeof suite === "function" && suite, micOuvert: typeof micOuvert === "function" && micOuvert,
    ouvrirMicro: typeof ouvrirMicro === "function" && ouvrirMicro, api: typeof api === "function" && api,
    expliquerMicro: typeof expliquerMicro === "function" && expliquerMicro, deverrouillerSon: typeof deverrouillerSon === "function" && deverrouillerSon }[n]; return f || null; } catch (x) { return null; } };
  const gv = n => { try { return { lecture: typeof lecture !== "undefined" ? lecture : undefined, local: typeof local !== "undefined" ? local : undefined,
    enreg: typeof enreg !== "undefined" ? enreg : undefined, tReecoute: typeof tReecoute !== "undefined" ? tReecoute : undefined,
    mainsLibres: typeof mainsLibres !== "undefined" ? mainsLibres : undefined, micFlux: typeof micFlux !== "undefined" ? micFlux : undefined,
    micCoupe: typeof micCoupe !== "undefined" ? micCoupe : undefined, R_ECOUTE: typeof R_ECOUTE !== "undefined" ? R_ECOUTE : undefined,
    BRUIT_VOIX: typeof BRUIT_VOIX !== "undefined" ? BRUIT_VOIX : undefined }[n]; } catch (x) { return undefined; } };
  const sv = (n, v) => { try {
    if (n === "local" && typeof local !== "undefined") local = v; else if (n === "enreg" && typeof enreg !== "undefined") enreg = v;
    else if (n === "srTexte" && typeof srTexte !== "undefined") srTexte = v; else if (n === "reecouter" && typeof reecouter !== "undefined") reecouter = v;
  } catch (x) {} };
  // le son de la page montrée : baissé pendant l'écoute (aide.js dans l'iframe ; directement pour un fichier son/vidéo)
  let sonBas = false;
  function baisserSon(b) {
    if (sonBas === b) return; sonBas = b;
    const F = 0.12;
    try { if (vue && vue.tagName === "IFRAME" && vue.contentWindow) vue.contentWindow.postMessage({ nova: "montre-son", baisser: b, facteur: F }, "*"); } catch (x) {}
    try {
      for (const m of vue && vue.querySelectorAll ? vue.querySelectorAll("audio,video") : (vue && /^(AUDIO|VIDEO)$/.test(vue.tagName) ? [vue] : [])) {
        if (b) { m.dataset.novaVol = m.volume; m.volume = Math.max(0, m.volume * F); }
        else if (m.dataset.novaVol) { m.volume = +m.dataset.novaVol; delete m.dataset.novaVol; }
      }
    } catch (x) {}
  }
  // l'écoute de l'écran principal laisse la place (sinon la même parole partirait deux fois) ; la voix de Nova se tait
  let prise = false;
  function prendreEcoute() {
    prise = true; window.NovaDicteeTel = true;
    try { if (gv("lecture")) { const s = g("stopLecture"); s && s(); } } catch (x) {}
    try {
      if (gv("local") === "ecoute") { sv("srTexte", null); const e = gv("enreg"); if (e && e.annuler) e.annuler(true); sv("enreg", null); const a = g("arreterEcoute"); a && a(); }
      clearTimeout(gv("tReecoute")); sv("local", "ecoute"); const m = g("maj"); m && m();
    } catch (x) {}
  }
  function rendreEcoute() {   // SEULEMENT quand la dictée est finie ET écrite : la réponse de Nova peut alors être lue
    if (!prise || dic || attente) return; prise = false; marquer();
    try {
      if (gv("local") === "ecoute" && !gv("enreg")) { sv("local", ""); const m = g("maj"); m && m(); }
      sv("reecouter", !!gv("mainsLibres")); const s = g("suite"); s && s();
    } catch (x) {}
  }
  const MSGD = {
    https: "Le micro n'est permis que sur une page sécurisée : rouvre l'appli Nova depuis son icône.",
    refus: "Le micro est bloqué pour l'appli Nova (Chrome › Paramètres des sites › Micro).",
    occupe: "Le micro est déjà pris (un appel ?) : réessaie dans un instant.",
    pc: "Le PC n'a pas pu écrire un bout de ta dictée : il est gardé et partira avec ton message.",
    rien: "Je n'ai rien entendu : touche 🎤 et parle.",
  };
  function copiePiste(f) { const t = f && f.getAudioTracks().find(p => p.readyState === "live"); if (!t) return null; const c = t.clone(); c.enabled = true; return new MediaStream([c]); }
  function emprunter() {   // appelé DANS le geste : getUserMedia part avant tout await
    const MD = navigator.mediaDevices;
    try { const mo = g("micOuvert"), mf = gv("micFlux"); if (mo && mo() && mf) { const c = copiePiste(mf); if (c) return Promise.resolve(c); } } catch (x) {}
    try { const om = g("ouvrirMicro"); if (om && !gv("micCoupe")) { const p = om(); if (p && p.then) return p.then(f => copiePiste(f) || MD.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })); } } catch (x) {}
    if (!MD || !MD.getUserMedia) return Promise.reject(Object.assign(new Error("absent"), { name: "NotFoundError" }));
    return MD.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .catch(x => { if (x && (x.name === "OverconstrainedError" || x.name === "TypeError")) return MD.getUserMedia({ audio: true }); throw x; });
  }
  async function transcrire(blob, cle) {   // cle = suivi (GET ?cle=) d'une transcription déjà lancée
    const a = g("api"); if (a) return cle ? a("/api/transcrire?cle=" + cle, undefined, { delai: 35000 }) : a("/api/transcrire", blob, { delai: 90000 });
    const r = cle ? await fetch("/api/transcrire?cle=" + cle, { cache: "no-store", credentials: "same-origin" })
      : await fetch("/api/transcrire", { method: "POST", cache: "no-store", credentials: "same-origin", headers: { "Content-Type": blob.type || "audio/webm" }, body: blob });
    return r.json();
  }
  const dodo = ms => new Promise(r => setTimeout(r, ms));
  // 2026-12-22 livraison page : une transcription de plus de 20 s répond {enCours, cle} (202). Avant, ce bout valait "" et
  // le texte était jeté en silence (dictée du 22/12 12:13 perdue). Maintenant on suit la clé jusqu'au texte (4 min max).
  async function ecrireBout(blob) {   // 3 essais ; null = le PC n'a pas pu
    for (let i = 0; i < 3; i++) {
      try {
        let r = await transcrire(blob); const fin = Date.now() + 240000;
        while (r && r.enCours && r.cle && Date.now() < fin) { await dodo(1500); r = await transcrire(blob, r.cle); if (r && r.inconnu) r = await transcrire(blob); }
        if (r && typeof r.texte === "string" && r.texte.trim()) return r.texte.trim();
        if (r && !r.erreur && !r.enCours && !r.inconnu) return "";
      } catch (x) {}
      await dodo(1500 * (i + 1));
    }
    return null;
  }
  const bruit = t => { const B = gv("BRUIT_VOIX"); const s = t.replace(/[.!?…,;:]+/g, "").trim(); return !s || (B && B.test(s)) || /sous.?titr|amara\.org/i.test(t); };
  function ajouterTexte(t) {   // ajouté à ce qui est déjà écrit, JAMAIS envoyé ici
    zone.value = (zone.value.trim() ? zone.value.trim() + " " : "") + t.trim(); garderBrouillon(zone.value); ajusterZone();
    try { zone.scrollTop = zone.scrollHeight; } catch (x) {}
  }
  function ajouterBout(blob) {   // un morceau dit : transcrit dans l'ordre, sans jamais bloquer la dictée qui continue
    attente++; marquer();
    if (!dic) etatE("J'écris ce que tu as dit…", "ecrit");
    chaine = chaine.then(async () => {
      const t = await ecrireBout(blob);
      if (t === null) { perdus.push(blob); etatE(MSGD.pc, dic ? "on" : ""); }
      else if (t && !bruit(t)) ajouterTexte(t);
    }).catch(() => {}).finally(() => { attente--; marquer(); });
  }
  async function envoyerPerdus() {   // dernier recours : les bouts non écrits partent par la file de l'appli (transcrits là-bas)
    const l = perdus.splice(0);
    for (const blob of l) {
      const t = await ecrireBout(blob);
      if (t) { try { await deposer(composer("(suite de ma dictée) " + t, titreMot || (ouvert && ouvert.titre))); } catch (x) { perdus.push(blob); } continue; }
      try { if (typeof Sortie !== "undefined" && Sortie && Sortie.ajouter) { await Sortie.ajouter({ kind: "voix", blobs: [{ blob, texte: null }], fini: true, manuel: true, conv: "nova" }); Sortie.vider(); } else perdus.push(blob); } catch (x) { perdus.push(blob); }
    }
  }
  function finDictee(etat, mode) {   // micro rendu ; la voix de Nova revient seulement quand TOUT est écrit
    if (dic === etat) dic = null; micB.style.setProperty("--niv", 0); baisserSon(false); marquer();
    const c = chaine;
    c.then(() => {
      if (dic || attente) return;   // une nouvelle dictée a commencé entre-temps : elle s'en chargera
      if (envoiDemande || mode === "envoyer") { partirMot(); }
      else if (etat.abandon && !zone.value.trim()) etatE(MSGD.rien, "");
      else if (mode === "garder" || mode === "plus-tard") etatE(zone.value.trim() ? "Ta dictée est dans le message : touche Envoyer quand tu veux." : "", "");
      rendreEcoute();
    });
  }
  function dicterReco(etat) {   // secours : reconnaissance vocale du téléphone, texte en direct, continue jusqu'à l'arrêt
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R) { finDictee(etat, "garder"); return etatE("Ce téléphone ne permet pas la dictée ici : utilise le micro du clavier.", ""); }
    let avant = zone.value.trim(), r = null;
    const lancer = () => {
      r = new R(); r.lang = "fr-FR"; r.interimResults = true; r.continuous = true;
      let texte = "";
      r.onresult = e => { let s = ""; for (let i = 0; i < e.results.length; i++) s += e.results[i][0].transcript; texte = s.trim(); zone.value = (avant ? avant + " " : "") + texte; ajusterZone(); garderBrouillon(zone.value); };
      r.onerror = e => { etat.faute = String((e && e.error) || ""); };
      r.onend = () => {
        avant = zone.value.trim();
        if (!etat.arrete && etat.faute !== "not-allowed") { try { lancer(); return; } catch (x) {} }   // une pause ne l'arrête pas
        if (etat.faute === "not-allowed") etatE(MSGD.refus, "");
        finDictee(etat, etat.mode);
      };
      r.start();
    };
    etat.stop = (mode = "garder") => { etat.arrete = true; etat.mode = mode; try { r && r.stop(); } catch (x) {} };
    try { lancer(); etatE("● J'écoute… parle autant que tu veux, puis touche Envoyer", "on"); } catch (x) { finDictee(etat, "garder"); etatE(MSGD.refus, ""); }
  }
  // 2026-12-30 « que ça s'envoie tout seul quand je réappuie » : 1er appui = ça enregistre (bouton rouge, temps qui défile) ; 2e appui =
  // l'audio part par le chemin de l'orbe (NovaParole.dicter : gardé sur le téléphone d'abord, écrit par le PC, un seul message, nom de la
  // page en tête, avec ce qu'il avait tapé). Plus d'attente du texte ni d'Envoyer. Ancienne coquille sans NovaParole.dicter = dictée d'avant.
  function finirDirect() { if (direct && !direct.stop && NovaParole.dicter()) direct.stop = true; }
  function finDirect(it, raison, tape) {
    clearInterval(direct && direct.h); direct = null; P.classList.remove("dicte"); micB.classList.remove("rouge"); micB.textContent = "🎤"; micB.setAttribute("aria-label", "Dicter le message (parler à Nova)");
    baisserSon(false); etatE(""); ajusterZone(); titreMot = null;
    if (!it) {
      if (raison === "pris") { etatE("Ton micro est pris par ton appel : écris-moi ici.", ""); try { zone.focus(); } catch (x) {} return; }
      if (raison) return etatE(/^(NotAllowed|Security)/.test(raison) ? MSGD.refus : MSGD.occupe, "");
      return etatE(MSGD.rien, "");
    }
    if (it.tape) { if (zone.value.trim() === tape) zone.value = ""; garderBrouillon(zone.value); ajusterZone(); }   // parti avec la dictée
    fermerMot(); annoncer("C'est gardé, ça part…", 20000, "garde");
    NovaParole.suivre(it, q => q === "envoye" ? annoncer("✓ Envoyé", 1500, "parti") : q === "garde" ? annoncer("Gardé, partira avec le réseau", 2200, "garde")
      : q === "lent" ? annoncer("Gardé, le PC est lent : ça part tout seul", 2200, "garde") : annoncer(q === "vide" ? "Je n'ai rien entendu" : "Message annulé", 2200, "garde"));
  }
  function dicterDirect() {
    if (typeof NovaParole === "undefined" || !NovaParole.dicter || dic || attente) return false;
    const titre = titreMot; let tape = "";
    const infos = fin => { tape = fin ? zone.value.trim() : ""; return { avant: composer(tape, titre).trim(), tape: !!tape }; };   // la copie de sûreté ne reprend pas le texte tapé : il reste en brouillon
    direct = { h: 0, stop: false };
    if (NovaParole.dicter({ conv: "nova", seul: true, infos, fin: (it, r) => finDirect(it, r, tape) }) !== "debut") { if (direct) { direct = null; ajusterZone(); } return false; }
    if (!direct) return true;
    P.classList.add("dicte"); micB.classList.add("rouge"); micB.setAttribute("aria-label", "J'ai fini : envoyer"); baisserSon(true); ajusterZone();
    const t0 = Date.now();
    const voir = () => {
      const d = NovaParole.dictee(); if (!direct || !d) return;
      if (d.pris) return NovaParole.jeter();
      const s = d.t ? Math.floor((Date.now() - d.t) / 1000) : 0;
      micB.innerHTML = "● " + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + "<small>" + (d.stop ? "ça part…" : "rappuie\nça part") + "</small>";
      etatE(d.t ? "J'enregistre. Rappuie sur le rouge : ça part tout seul." : "J'ouvre le micro…", ""); micB.classList.add("rouge");
      if (Date.now() - t0 > 15 * 60000) finirDirect();
    };
    direct.h = setInterval(voir, 200); voir();
    return true;
  }
  function dicter() {
    if (direct) return finirDirect();
    if (dic) { dic.stop("garder"); return; }   // 2e toucher du 🎤 = arrêt, le texte reste dans la zone
    if (gv("micCoupe")) { etatE("Micro coupé : rallume-le d'abord (petit micro barré).", ""); return annoncer("Micro coupé : rallume-le d'abord", 3000); }
    if (window.isSecureContext === false) return etatE(MSGD.https, "");
    if (!P.classList.contains("mot-on")) ouvrirMot();
    try { const d = g("deverrouillerSon"); d && d(); } catch (x) {}
    try { navigator.vibrate && navigator.vibrate(12); } catch (x) {}
    if (!attente && !zone.value.trim()) titreMot = (ouvert && ouvert.titre) || null; else titreMot = titreMot || (ouvert && ouvert.titre) || null;
    if (dicterDirect()) return;
    const etat = { arrete: false, mode: null }; dic = etat; etat.stop = (mode = "garder") => { etat.arrete = true; etat.mode = mode; };
    prendreEcoute(); baisserSon(true); marquer();
    if (!window.MediaRecorder) return dicterReco(etat);
    const p = emprunter();   // synchrone dans le geste
    etatE("● J'ouvre le micro…", "on");
    p.then(flux => {
      if (!flux) throw Object.assign(new Error("pas de micro"), { name: "NotAllowedError" });
      if (etat.arrete) { flux.getTracks().forEach(t => t.stop()); finDictee(etat, etat.mode); return etatE(""); }
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find(t => { try { return MediaRecorder.isTypeSupported(t); } catch (x) { return false; } }) || "";
      // un enregistreur par morceau, sur le MÊME micro : coupé seulement dans un silence, jamais au milieu d'un mot
      let seg = null, ctx = null, minuteur = 0, fini = false;
      const fermerFlux = () => { if (fini) return; fini = true; clearInterval(minuteur); flux.getTracks().forEach(t => t.stop()); try { ctx && ctx.close(); } catch (x) {} finDictee(etat, etat.mode); };
      const nouveau = () => {
        const s = { bouts: [], parle: false, debut: Date.now(), dernier: false };
        s.rec = new MediaRecorder(flux, type ? { mimeType: type } : undefined);
        s.rec.ondataavailable = e => { if (e.data && e.data.size) s.bouts.push(e.data); };
        s.rec.onstop = () => {
          const blob = new Blob(s.bouts, { type: (s.rec.mimeType || type || "audio/webm").split(";")[0] });
          if (s.parle && blob.size) ajouterBout(blob);   // un morceau de silence n'est jamais envoyé au PC (Whisper invente sur du vide)
          if (s.dernier) fermerFlux();
        };
        s.rec.start(250); seg = s;
      };
      const couper = (dernier) => {   // fin d'un morceau ; le suivant démarre aussitôt (dictée continue)
        const s = seg; if (!s) return;
        s.dernier = dernier;
        if (!dernier) { try { nouveau(); } catch (x) { s.dernier = true; etat.arrete = true; etat.mode = etat.mode || "garder"; } }
        try { if (s.rec.state !== "inactive") s.rec.stop(); else if (s.dernier) fermerFlux(); } catch (x) { if (s.dernier) fermerFlux(); }
      };
      etat.stop = (mode = "garder") => { if (etat.arrete) { if (mode === "envoyer") etat.mode = mode; return; } etat.arrete = true; etat.mode = mode; clearInterval(minuteur); couper(true); };
      try { nouveau(); } catch (x) { flux.getTracks().forEach(t => t.stop()); return dicterReco(etat); }
      // morceau : coupé après une pause (le réglage finMs de l'écran principal) ou vers 45 s ; rien dit en 20 s = abandon ;
      // 90 s de silence après avoir parlé = arrêt (texte gardé, rien envoyé) ; 15 min au plus
      const debut = Date.now(); let calme = debut, aParle = false;
      const R = gv("R_ECOUTE") || {}, finMs = Math.min(4000, Math.max(1200, +R.finMs || 2000));
      try {
        const AC = window.AudioContext || window.webkitAudioContext; ctx = new AC(); const an = ctx.createAnalyser(); an.fftSize = 1024;
        ctx.createMediaStreamSource(flux).connect(an); const buf = new Uint8Array(an.fftSize); let fond = 0.01;
        minuteur = setInterval(() => {
          if (etat.arrete) return;
          an.getByteTimeDomainData(buf); let q = 0; for (const v of buf) q += (v - 128) * (v - 128);
          const niv = Math.sqrt(q / buf.length) / 128, now = Date.now(), fort = niv > Math.max(0.03, fond * 3);
          micB.style.setProperty("--niv", Math.min(1, niv * 8).toFixed(2));
          if (fort) { aParle = true; calme = now; if (seg) seg.parle = true; } else fond = fond * 0.95 + niv * 0.05;
          const dureeSeg = seg ? now - seg.debut : 0;
          if (seg && seg.parle && (now - calme > finMs || (dureeSeg > 45000 && !fort) || dureeSeg > 90000)) couper(false);
          else if (!aParle && now - debut > 20000) { etat.abandon = true; etat.stop("garder"); }
          else if (aParle && now - calme > 90000) { etat.stop("garder"); etatE("Dictée arrêtée (1 min 30 sans parole) : ton texte est gardé, touche Envoyer.", ""); }
          else if (now - debut > 15 * 60000) etat.stop("garder");
        }, 100);
      } catch (x) { ctx = null; minuteur = setInterval(() => { if (seg) seg.parle = true; if (seg && Date.now() - seg.debut > 30000) couper(false); }, 200); }
      etatE("● J'écoute… parle autant que tu veux (même avec des pauses), puis touche Envoyer", "on");
    }).catch(x => {
      const n = (x && x.name) || "";
      if (n === "NotAllowedError" || n === "SecurityError") { finDictee(etat, "garder"); etatE(MSGD.refus, ""); try { const e = g("expliquerMicro"); e && e(); } catch (y) {} }
      else if (n === "NotReadableError" || n === "AbortError") { finDictee(etat, "garder"); etatE(MSGD.occupe, ""); }
      else if (n === "NotFoundError") { finDictee(etat, "garder"); etatE("Aucun micro trouvé sur ce téléphone.", ""); }
      else dicterReco(etat);
    });
  }
  micB.onclick = e => { e.preventDefault(); dicter(); };
  // « Plus tard » : la dictée s'arrête, tout ce qui est dit est écrit dans le brouillon, rien n'est envoyé
  mot.querySelector(".laisser").addEventListener("click", () => { if (dic) dic.stop("plus-tard"); });
  P.querySelector(".ecrire").addEventListener("click", () => { if (P.classList.contains("mot-on")) micB.classList.toggle("coupe", !!gv("micCoupe")); });
  // quitter (✕, geste retour, page cachée, appli fermée) pendant une dictée = elle part quand même, en entier
  function quitterDictee() {
    if (direct) return finirDirect();   // gardée puis envoyée, comme un 2e appui
    if (!dic && !attente) return;
    veut(true);   // si le téléphone tue la page avant la fin : envoyé au prochain chargement
    if (dic) dic.stop("envoyer");
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") quitterDictee(); });
  addEventListener("pagehide", quitterDictee);
  // au chargement : un envoi voulu qui n'a pas pu partir (page tuée pendant l'écriture) part maintenant
  (function reprendreEnvoi() {
    let v = null, b = ""; try { v = localStorage.getItem(VEUT); b = localStorage.getItem("nova-montre-mot") || ""; } catch (x) {}
    if (!v) return;
    if (!b.trim()) return veut(false);
    try { titreMot = localStorage.getItem(TIT) || null; } catch (x) {}
    setTimeout(() => { if (direct || dic || attente || zone.value.trim() && zone.value.trim() !== b.trim()) return; zone.value = b; envoiDemande = true; partirMot(); }, 2500);
  })();
  setInterval(() => { if (lireFile().length && document.visibilityState === "visible") viderFile(); }, 8000);
  addEventListener("online", () => setTimeout(viderFile, 1200));
  if (lireFile().length) setTimeout(viderFile, 4000);

  window.NovaMontrer = { ouvrir: id => ouvrir(partages.find(p => p.id === id) || locaux.find(p => p.id === id), true), ouvrirPartage: (p, main = true) => ouvrir(p, main), fermer, sonder,
    _etat: () => ({ partages, locaux, ouvert, rot, srv, classes: P.className, retour: Retour._pile() }), _choisir: choisirBouton,
    ecrire: ouvrirMot, dicter, _composer: composer, _fileMots: lireFile };
  poserBouton();
  P.querySelector(".actions-f .dl").onclick = telecharger;
  P.querySelector(".actions-f .pt").onclick = partager;
  setTimeout(sonder, 600);
  setInterval(sonder, 1200);   // 2026-11-25 « aussi rapide qu'un mail » : un envoi du PC s'ouvre en ~1 s (appli ouverte)
})();
