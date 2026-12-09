// Cartable, interface : la page vidéo d'un classeur (30/11, Compo à l'image).
// C'est une page comme les autres : on la tourne, sa vignette est l'image fixe (avec ▶). En l'ouvrant, le lecteur vient par-dessus :
//   Vidéo        = la vidéo seule, avec son propre son ;
//   + Partition  = la vidéo et la partition à côté, la page suit les repères de temps enregistrés (partition[i].t) ;
//                  sans repères, on la tourne avec ‹ › (rien n'est inventé) ;
//   + Musique    = la vidéo muette, la bande son (mp3) jouée en même temps, calée sur l'image.
// Un bouton n'existe que si sa version existe (page.video = { sha, mime, duree, son?: { sha, type }, partition?: [{ sha, l, h, mime }] }).
// 07/12 lecture avec les images : si la page porte ses mesures (page.video.mesures = { fin, l: [[début s, page, x, y, l, h]…] }, cadre en
// fractions de la page), la partition s'affiche en pleine largeur et défile ; un cadre et une barre suivent la mesure et le temps exacts,
// les pages tournent seules ; toucher une mesure (doigt, stylet, souris) fait sauter la vidéo, et la vidéo qu'on déplace déplace le curseur.
// Commentaires (comme l'atelier du téléphone) : texte ou 🎤 ; le timecode est celui du moment où il a COMMENCÉ à écrire ou à dicter.
// Ils partent à Nova par le noyau (commenterVideo) ; hors ligne, ils restent ici « en attente » et repartent tout seuls au retour.
// 09/12 vidéo HD : la page garde sa petite copie (20 Mo au plus, hors ligne) ; si page.video.hd existe et que l'original répond
// (PC : sur place ; Surface : relayé par Nova ; téléphone : jeton signé), il est lu EN FLUX, rien n'est stocké. Bascule au même
// moment (lecture ou pause gardée) ; HD absente, réseau coupé ou flux bloqué : retour silencieux à la petite copie.
"use strict";
(function (C) {
  const U = C.U, F = C.feuille, P = C.pont;
  const VI = C.video = {};
  const MODES = [
    { k: "video", nom: "Vidéo", ico: '<path d="M4 6.5h11v11H4zM15 10l5-3v10l-5-3"/>' },
    { k: "partition", nom: "Avec la partition", court: "Partition", ico: '<path d="M9 17.5V5.5l9-2v12M9 17.5a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM18 15.5a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z"/>' },
    { k: "musique", nom: "Avec la musique", court: "Musique", ico: '<path d="M4 14v-2a8 8 0 0116 0v2M4 14h3v6H4zM17 14h3v6h-3z"/>' },
  ];
  const svg = (p) => '<svg viewBox="0 0 24 24">' + p + "</svg>";
  const LIRE = '<path d="M8 5.5v13l11-6.5z"/>', PAUSE = '<path d="M8 5.5v13M16 5.5v13"/>';
  const MICRO = '<path d="M12 3.5a3 3 0 013 3v5a3 3 0 01-6 0v-5a3 3 0 013-3zM6.5 11a5.5 5.5 0 0011 0M12 16.5V20M9 20h6"/>';
  const ENVOI = '<path d="M4 12l16-8-6 16-2.5-6.5z"/>';
  const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const noyau = () => window.cartableNoyau || null;

  VI.estVideo = (p) => !!(p && p.video && p.video.sha);
  const existe = (p, k) => k === "video" || (k === "musique" ? !!(p.video.son && p.video.son.sha) : !!(Array.isArray(p.video.partition) && p.video.partition.length));

  // ------------------------------------------------------------ construit une fois
  let el = null, video = null, audio = null, page = null, idN = null, mode = "video", urls = {}, chargee = "", pPage = 0, pLibre = false;
  let mCour = -2, mSys = "", rafId = 0;
  let source = "", hdEssais = {}, hdNon = {}, hdGarde = 0, ouverture = 0;            // source = "hd" | "locale" (ce que lit la vidéo)
  let t0 = null, enregistreur = null, micDemande = false, dicteT0 = 0, desabonner = null, sensTourne = 0;
  const $ = (s) => el.querySelector(s);
  function construire() {
    if (el) return;
    el = U.el("div", "", document.body); el.id = "videop"; el.hidden = true;
    el.innerHTML =
      '<div class="haut"><div class="pastille" role="group" aria-label="Lire la vidéo"><i class="glisse"></i></div>' +
      '<button class="fermer" title="Reposer la page (Échap)" aria-label="Reposer la page"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
      '<div class="scene"><div class="ecran"><video playsinline preload="auto"></video><div class="attente">Chargement de la vidéo…</div></div>' +
      '<div class="partition" hidden><div class="defile"><div class="feuillet"><img alt="Partition"><i class="cadre" hidden></i><i class="barre" hidden></i></div></div><button class="tourne avant" title="Page précédente">‹</button><button class="tourne apres" title="Page suivante">›</button><span class="num"></span></div></div>' +
      '<div class="commandes"><button class="jouer" title="Lire (Espace)">' + svg(LIRE) + '</button>' +
      '<div class="piste"><div class="plein"></div><div class="reperes"></div><i class="tete"></i></div><span class="temps">0:00</span>' +
      '<button class="voir-notes" title="Les commentaires"><b>0</b> <span>commentaire</span></button></div>' +
      '<form class="commenter" autocomplete="off"><span class="tc" title="Le moment de la vidéo où tu as commencé">0:00</span>' +
      '<input type="text" maxlength="1000" placeholder="Un commentaire à ce moment de la vidéo…" spellcheck="true">' +
      '<button type="button" class="micro" title="Dicter un commentaire">' + svg(MICRO) + '</button>' +
      '<button type="submit" class="envoyer" title="Envoyer à Nova (Entrée)">' + svg(ENVOI) + '</button></form>' +
      '<aside class="notes" hidden><div class="titre">Commentaires <span class="etat"></span></div><ol></ol></aside>';
    video = $("video"); audio = new Audio(); audio.preload = "auto";
    const pastille = $(".pastille");
    for (const d of MODES) {
      const b = U.el("button", "", pastille); b.type = "button"; b.dataset.k = d.k; b.title = d.nom;
      b.innerHTML = svg(d.ico) + '<span class="long">' + d.nom + '</span><span class="court">' + (d.court || d.nom) + "</span>";
    }
    pastille.addEventListener("click", (e) => { const b = e.target.closest("button[data-k]"); if (b) aller(b.dataset.k); });
    $(".fermer").addEventListener("click", () => { if (F.ouvert()) F.fermer(); });
    $(".jouer").addEventListener("click", basculer);
    video.addEventListener("click", basculer);
    for (const ev of ["timeupdate", "loadedmetadata", "play", "pause", "seeked"]) video.addEventListener(ev, majLecteur);
    video.addEventListener("play", () => { pLibre = false; caler(true); suivrePartition(true); boucler(); });
    video.addEventListener("pause", () => { if (!audio.paused) audio.pause(); });
    video.addEventListener("seeked", () => { caler(true); suivrePartition(true); });
    video.addEventListener("ended", () => { audio.pause(); majLecteur(); });
    video.addEventListener("timeupdate", () => { caler(false); suivrePartition(); });
    video.addEventListener("error", () => { if (source === "hd") replier(); });
    video.addEventListener("waiting", () => {                          // flux HD bloqué plus de 8 s : la petite copie reprend
      if (source !== "hd" || hdGarde) return;
      hdGarde = setTimeout(() => { hdGarde = 0; if (source === "hd" && page && video.readyState < 3) replier(); }, 8000);
    });
    for (const ev of ["playing", "canplay", "seeked"]) video.addEventListener(ev, () => { if (hdGarde) { clearTimeout(hdGarde); hdGarde = 0; } });
    const piste = $(".piste");
    const viser = (e) => { const r = piste.getBoundingClientRect(), d = duree(); if (d) video.currentTime = U.borne((e.clientX - r.left) / r.width, 0, 1) * d; majLecteur(); };
    piste.addEventListener("pointerdown", (e) => { piste.setPointerCapture(e.pointerId); viser(e); piste.onpointermove = viser; });
    piste.addEventListener("pointerup", () => { piste.onpointermove = null; });
    $(".tourne.avant").addEventListener("click", () => tournerPartition(-1));
    $(".tourne.apres").addEventListener("click", () => tournerPartition(1));
    $(".partition img").addEventListener("load", () => majCurseur(true));
    $(".feuillet").addEventListener("click", toucherPartition);
    $(".voir-notes").addEventListener("click", () => { const n = $(".notes"); n.hidden = !n.hidden; el.classList.toggle("avec-notes", !n.hidden); });
    $(".notes ol").addEventListener("click", (e) => {
      const li = e.target.closest("li[data-t]"); if (!li) return;
      video.currentTime = Number(li.dataset.t) || 0; majLecteur();
    });
    // le commentaire : le timecode est pris à la première lettre (pas à l'envoi)
    const inp = $(".commenter input");
    inp.addEventListener("input", () => { if (inp.value.trim() && t0 === null) { t0 = video.currentTime || 0; majTc(); } if (!inp.value.trim()) { t0 = null; majTc(); } garderBrouillon(); });
    inp.addEventListener("keydown", (e) => { e.stopPropagation(); });
    $(".commenter").addEventListener("submit", (e) => { e.preventDefault(); envoyer(inp.value, t0 === null ? video.currentTime : t0, "texte"); });
    $(".micro").addEventListener("click", dicter);
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    // c'est une page : glisser à gauche ou à droite sur l'image (ou la partition) la repose et tourne
    const scene = $(".scene"); let g = null, avale = false;
    scene.addEventListener("pointerdown", (e) => { avale = false; g = e.isPrimary && !e.target.closest("button") ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; });
    addEventListener("pointerup", (e) => {
      if (!g || g.id !== e.pointerId) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y; g = null;
      if (Math.abs(dx) >= 50 && Math.abs(dx) > 1.3 * Math.abs(dy)) { avale = true; setTimeout(() => { avale = false; }, 350); VI.tourner(dx < 0 ? 1 : -1); }
    }, true);
    addEventListener("pointercancel", () => { g = null; }, true);
    scene.addEventListener("click", (e) => { if (avale) { avale = false; e.stopPropagation(); e.preventDefault(); } }, true);
    scene.addEventListener("dragstart", (e) => e.preventDefault());
    addEventListener("resize", () => { if (page) placerGlisse(); });
    addEventListener("keydown", (e) => {
      if (!page || el.hidden) return;
      const dansChamp = e.target && e.target.closest && e.target.closest("input, textarea");
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (dansChamp) e.target.blur(); else if (enregistreur) arreterDictee(false); else if (F.ouvert()) F.fermer(); return; }
      if (dansChamp) return;
      if (e.key === " ") { e.preventDefault(); e.stopImmediatePropagation(); basculer(); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); e.stopImmediatePropagation(); video.currentTime = U.borne(video.currentTime + (e.key === "ArrowLeft" ? -5 : 5), 0, duree() || 0); }
      else if (/^[1-3]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { const d = MODES[Number(e.key) - 1]; if (d && existe(page, d.k)) { e.preventDefault(); e.stopImmediatePropagation(); aller(d.k); } }
      else if (e.key === "c" || e.key === "C") { e.preventDefault(); e.stopImmediatePropagation(); inp.focus(); }
      else e.stopImmediatePropagation();                               // la feuille dessous ne reçoit rien (pas de crayon par mégarde)
    }, true);
  }
  const duree = () => (isFinite(video.duration) && video.duration) || (page && page.video.duree) || 0;
  function placerGlisse() {
    const b = el.querySelector('.pastille button[data-k="' + mode + '"]'), g = $(".glisse"); if (!b) return;
    g.style.width = b.offsetWidth + "px"; g.style.transform = "translateX(" + (b.offsetLeft - 4) + "px)";
  }
  function majTc() { const tc = $(".tc"); tc.textContent = mmss(t0 === null ? video.currentTime : t0); tc.classList.toggle("fige", t0 !== null || !!enregistreur); }
  function majLecteur() {
    if (!page) return;
    const d = duree(), t = video.currentTime || 0, pc = d ? (100 * t / d).toFixed(2) + "%" : "0%";
    $(".plein").style.width = pc; $(".tete").style.left = pc;
    $(".temps").textContent = mmss(t) + (d ? " / " + mmss(d) : "");
    const j = $(".jouer"); j.innerHTML = svg(video.paused ? LIRE : PAUSE); j.title = video.paused ? "Lire (Espace)" : "Pause (Espace)";
    el.classList.toggle("joue", !video.paused);
    if (t0 === null && !enregistreur) majTc();
  }

  // ------------------------------------------------------------ médias (blobs du noyau -> URL locales)
  async function blobUrl(sha, type) {
    if (urls[sha]) return urls[sha];
    const n = noyau(), pour = page; if (!n || !pour) return "";
    for (let i = 0; i < 40; i++) {                                    // peut arriver de la synchro : on attend un peu
      const b = await n.image(sha);
      if (page !== pour) return "";                                     // tournée pendant le chargement
      if (urls[sha]) return urls[sha];
      if (b && b.octets) return (urls[sha] = URL.createObjectURL(new Blob([b.octets], { type })));
      await new Promise((r) => setTimeout(r, 300));
      if (page !== pour) return "";
    }
    return "";
  }
  // ------------------------------------------------------------ 09/12 la HD en flux (jamais gardée sur l'appareil)
  const SHA = /^[0-9a-f]{64}$/;
  async function urlHd(v) {
    const h = v && v.hd; if (!h || !SHA.test(h.sha || "")) return "";
    // Electron : le noyau la sert ou la relaie ; « o » change à chaque ouverture, sinon Chromium relit ce qu'il garde en mémoire et ne voit jamais la coupure
    if (location.protocol === "app:") return location.origin + "/hd/" + h.sha + "?o=" + ouverture;
    const hote = window.cartableHote;                                                   // téléphone : adresse à jeton signé
    if (hote && typeof hote.videoHd === "function") { try { return String((await hote.videoHd(h.sha)) || ""); } catch (e) { return ""; } }
    return "";
  }
  function essaiHd(pour) {                                             // une vidéo cachée vérifie que la HD répond (5 s au plus)
    const v = pour.video, cle = v.sha + ":" + (v.maj || 0);
    if (hdNon[cle] || !v.hd) return Promise.resolve("");
    return hdEssais[cle] || (hdEssais[cle] = (async () => {
      const u = await urlHd(v); if (!u || page !== pour) return "";
      return new Promise((ok) => {
        const t = document.createElement("video"); t.muted = true; t.preload = "metadata";
        let fini = false;
        const fin = (r) => { if (fini) return; fini = true; clearTimeout(m); t.removeAttribute("src"); try { t.load(); } catch (e) {} ok(page === pour ? r : ""); };
        const m = setTimeout(() => fin(""), 5000);
        t.addEventListener("loadedmetadata", () => fin(t.videoWidth > 0 ? u : ""), { once: true });
        t.addEventListener("error", () => fin(""), { once: true });
        t.src = u;
      });
    })());
  }
  // change la source sans perdre le moment ni l'état lecture/pause (la musique séparée se recale toute seule au « play »)
  function passerA(u, quelle) {
    const t = video.currentTime || 0, joue = !video.paused;
    if (hdGarde) { clearTimeout(hdGarde); hdGarde = 0; }
    source = quelle; video.src = u;
    if (t > 0 || joue) video.addEventListener("loadedmetadata", () => {
      try { if (t > 0) video.currentTime = Math.min(t, Math.max(0, (video.duration || t) - 0.05)); } catch (e) {}
      if (joue) video.play().catch(() => {});
    }, { once: true });
  }
  async function replier() {                                           // la HD ne répond plus : la petite copie, sans rien dire
    const pour = page; if (!pour || source !== "hd") return;
    hdNon[pour.video.sha + ":" + (pour.video.maj || 0)] = true;
    const u = await blobUrl(pour.video.sha, pour.video.mime || "video/mp4");
    if (page === pour && source === "hd" && u) passerA(u, "locale");
  }
  async function chargerVideo() {
    const pour = page; if (!pour) return false;
    const v = pour.video, cle = v.sha + ":" + (v.maj || 0);
    if (chargee === cle) return true;
    el.classList.add("charge");
    try {
      const hdP = essaiHd(pour);
      // pas encore de petite copie ici (synchro en cours) : la HD seule suffit si elle répond
      const jamais = new Promise(() => {});
      const u = await Promise.race([blobUrl(v.sha, v.mime || "video/mp4"), hdP.then((h) => (h ? "hd:" + h : jamais))]);
      if (page !== pour) return false;
      if (u && u.startsWith("hd:")) {
        if (chargee !== cle) { source = "hd"; video.src = u.slice(3); }
        chargee = cle; return true;
      }
      if (!u) {
        const h = await hdP;
        if (page !== pour) return false;
        if (h) { if (chargee !== cle) { source = "hd"; video.src = h; } chargee = cle; return true; }
        $(".attente").textContent = "La vidéo n'est pas encore arrivée sur cet appareil."; return false;
      }
      if (chargee !== cle) { source = "locale"; video.src = u; }        // deux demandes à la fois : une seule charge
      chargee = cle;
      hdP.then((h) => { if (h && page === pour && chargee === cle && source === "locale") passerA(h, "hd"); });
      return true;
    } finally { el.classList.remove("charge"); }
  }
  async function chargerSon() {
    const pour = page, s = pour && pour.video.son; if (!s || !s.sha) return false;
    const u = await blobUrl(s.sha, s.type || "audio/mpeg");
    if (page !== pour || mode !== "musique") return false;
    if (!u) {                                                          // jamais un faux silence : on le dit, et la vidéo reprend son propre son
      C.dire && C.dire("La musique n'est pas encore arrivée ici : je remets la vidéo seule.");
      aller("video"); return false;
    }
    if (audio.src !== u) audio.src = u;
    return true;
  }
  // la bande son suit l'image (à 0,25 s près ; au saut ou à la reprise, tout de suite)
  function caler(force) {
    if (mode !== "musique" || !audio.getAttribute("src")) return;
    const fin = isFinite(audio.duration) && audio.duration > 0 && video.currentTime >= audio.duration - 0.05;
    el.classList.toggle("son-fini", fin);
    if (fin) { if (!audio.paused) audio.pause(); return; }              // la bande son est plus courte que la vidéo : elle ne repart pas
    const ecart = Math.abs((audio.currentTime || 0) - (video.currentTime || 0));
    if (force || ecart > 0.25) { try { audio.currentTime = video.currentTime || 0; } catch (e) {} }
    if (!video.paused && audio.paused) audio.play().catch(() => {});
  }
  async function basculer() {
    if (!page) return;
    if (!video.paused) { video.pause(); return; }
    const pour = page;
    if (!(await chargerVideo())) return;
    if (mode === "musique") await chargerSon();
    if (page !== pour) return;
    try { await video.play(); } catch (e) { C.dire && C.dire("La vidéo ne démarre pas ici."); }
  }

  // ------------------------------------------------------------ partition à côté
  async function montrerPartition(i) {
    const l = page.video.partition || []; if (!l.length) return;
    const avant = pPage;
    pPage = U.borne(i, 0, l.length - 1);
    const img = $(".partition img"), x = l[pPage];
    if (pPage !== avant || img.getAttribute("src") === null) { $(".defile").scrollTop = 0; mSys = ""; }
    majNum();
    $(".tourne.avant").hidden = $(".tourne.apres").hidden = l.length < 2;
    const u = await blobUrl(x.sha, x.mime || "image/png");
    if (u && page && (page.video.partition || [])[pPage] === x && img.getAttribute("src") !== u) img.src = u;
  }
  const reperes = (l) => l.length > 0 && l.every((x) => typeof x.t === "number" && isFinite(x.t));
  function majNum() {
    const l = (page && page.video.partition) || [], m = mesures(), i = m ? mCour : -1;
    $(".partition .num").textContent = (i >= 0 ? "Mesure " + (i + 1) + (l.length > 1 ? " · " : "") : "") +
      (l.length > 1 ? (pPage + 1) + " / " + l.length + (reperes(l) || m ? "" : " · à tourner avec ‹ ›") : "");
  }
  function suivrePartition(forcer) {
    if (mesures()) { majCurseur(!!forcer); return; }
    if (!page || mode !== "partition" || pLibre) return;
    const l = page.video.partition || []; if (l.length < 2 || !reperes(l)) return;
    let i = 0; while (i + 1 < l.length && l[i + 1].t <= (video.currentTime || 0) + 0.01) i++;
    if (i !== pPage) montrerPartition(i);
  }
  function tournerPartition(sens) { pLibre = true; montrerPartition(pPage + sens); majCurseur(false); }

  // ------------------------------------------------------------ 07/12 lecture avec les images : le curseur suit la mesure
  const mesures = () => { const m = page && mode === "partition" && page.video.mesures; return m && Array.isArray(m.l) && m.l.length ? m : null; };
  function mesureA(m, t) {                                             // la mesure qui joue à t (-1 avant la première ou après la fin)
    const l = m.l; if (t < l[0][0] || t >= m.fin) return -1;
    let a = 0, b = l.length - 1;
    while (a < b) { const c = (a + b + 1) >> 1; if (l[c][0] <= t) a = c; else b = c - 1; }
    return a;
  }
  function majCurseur(forcer) {
    if (!el) return;
    const m = mesures(), cadre = $(".cadre"), barre = $(".barre");
    if (!m) { cadre.hidden = barre.hidden = true; return; }
    const t = video.currentTime || 0, i = mesureA(m, t);
    if (i >= 0 && !pLibre && m.l[i][1] !== pPage) montrerPartition(m.l[i][1]);
    const x = i >= 0 ? m.l[i] : null, ici = !!x && x[1] === pPage && !!$(".partition img").naturalWidth;
    cadre.hidden = barre.hidden = !ici;
    if (ici) {
      const [d, , mx, my, mw, mh] = x, f = i + 1 < m.l.length ? m.l[i + 1][0] : m.fin;
      const k = U.borne((t - d) / Math.max(0.05, f - d), 0, 1), pc = (v) => (100 * v).toFixed(3) + "%";
      cadre.style.left = pc(mx); cadre.style.top = pc(my); cadre.style.width = pc(mw); cadre.style.height = pc(mh);
      barre.style.left = pc(mx + mw * k); barre.style.top = pc(my); barre.style.height = pc(mh);
      const sys = pPage + ":" + my;
      if (forcer || sys !== mSys) { const neuf = sys !== mSys; mSys = sys; defiler(my, mh, forcer && neuf ? "auto" : "smooth"); }
    }
    if (i !== mCour) { mCour = i; majNum(); }
  }
  function defiler(y, h, comment) {                                    // la ligne en cours en haut, la suivante visible dessous
    const d = $(".defile"), H = $(".feuillet").offsetHeight;
    if (!H || d.scrollHeight <= d.clientHeight + 2) return;
    const cible = U.borne(y * H - Math.max(14, 0.035 * H), 0, d.scrollHeight - d.clientHeight);
    if (Math.abs(d.scrollTop - cible) > 3) d.scrollTo({ top: cible, behavior: comment });
  }
  function boucler() {                                                 // pendant la lecture : la barre avance à chaque image
    if (rafId) return;
    const pas = () => { if (!page || video.paused || !mesures()) { rafId = 0; return; } majCurseur(false); rafId = requestAnimationFrame(pas); };
    rafId = requestAnimationFrame(pas);
  }
  // toucher une mesure : la vidéo y saute (la mesure la plus proche du doigt, sur la page affichée)
  function toucherPartition(e) {
    const m = mesures(); if (!m) return;
    const r = $(".feuillet").getBoundingClientRect(); if (!r.width || !r.height) return;
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    let best = -1, dist = Infinity;
    m.l.forEach((x, i) => {
      if (x[1] !== pPage) return;
      const dx = fx < x[2] ? x[2] - fx : fx > x[2] + x[4] ? fx - x[2] - x[4] : 0;
      const dy = fy < x[3] ? x[3] - fy : fy > x[3] + x[5] ? fy - x[3] - x[5] : 0;
      const d = 4 * dy + dx; if (d < dist) { dist = d; best = i; }
    });
    if (best < 0) return;
    e.preventDefault(); e.stopPropagation();
    pLibre = false;
    const t = m.l[best][0] + 0.005;
    const sauter = () => { video.currentTime = t; majLecteur(); majCurseur(true); };
    if (video.readyState) sauter();
    else chargerVideo().then((ok) => { if (!ok) return; if (video.readyState) sauter(); else video.addEventListener("loadedmetadata", sauter, { once: true }); });
  }

  // ------------------------------------------------------------ modes
  function aller(k) {
    if (!page || !existe(page, k)) return false;
    mode = k;
    for (const b of el.querySelectorAll(".pastille button")) b.setAttribute("aria-pressed", String(b.dataset.k === k));
    placerGlisse();
    el.dataset.mode = k;
    $(".partition").hidden = k !== "partition";
    const avecM = !!mesures();
    $(".partition").classList.toggle("suivie", avecM); el.classList.toggle("mesures", avecM); mCour = -2; mSys = "";
    if (k !== "musique") { audio.pause(); el.classList.remove("son-fini"); }
    video.muted = k === "musique";                                     // le mp4 contient déjà la musique : jamais les deux
    if (k === "musique") chargerSon().then((pret) => { if (pret) caler(true); });
    if (k === "partition") { pLibre = false; montrerPartition(pPage); suivrePartition(true); if (!video.paused) boucler(); }
    return true;
  }

  // ------------------------------------------------------------ commentaires
  function majNotes() {
    if (!page) return;
    const n = noyau(), l = n && idN ? n.notesVideo(idN) : [];
    const dict = C.dictees && idN ? C.dictees.pour(idN) : [];
    const attente = l.filter((x) => !x.envoye).length + dict.filter((x) => !x.vide).length;
    const b = $(".voir-notes"); b.querySelector("b").textContent = l.length; b.querySelector("span").textContent = l.length > 1 ? "commentaires" : "commentaire";
    b.classList.toggle("attente", attente > 0);
    $(".notes .etat").textContent = attente ? attente + " en attente" : l.length && !dict.length ? "tous reçus par Nova" : "";
    const ol = $(".notes ol"); ol.textContent = "";
    if (!l.length && !dict.length) { const li = U.el("li", "vide", ol); li.textContent = "Écris ou dicte : le commentaire garde le moment de la vidéo."; }
    for (const x of l) {
      const li = U.el("li", x.envoye ? "envoye" : "attente", ol); li.dataset.t = x.t;
      U.el("b", "", li).textContent = mmss(x.t);
      U.el("span", "", li).textContent = (x.source === "voix" ? "🎤 " : "") + x.texte;
      const e = U.el("i", "", li); e.textContent = x.envoye ? "✓" : "en attente"; e.title = x.envoye ? "Reçu par Nova" : "Il partira tout seul dès que Nova répond";
    }
    for (const x of dict) {
      const li = U.el("li", "attente", ol); li.dataset.t = x.t;
      U.el("b", "", li).textContent = mmss(x.t);
      U.el("span", "", li).textContent = x.vide ? "🎤 Dictée pas comprise (audio gardé) : écris-la" : "🎤 Dictée gardée, pas encore transcrite";
      U.el("i", "", li).textContent = x.vide ? "" : "en attente";
    }
    const d = duree(), rp = $(".reperes"); rp.textContent = "";
    if (d) for (const x of l) { const m = U.el("i", x.envoye ? "" : "attente", rp); m.style.left = U.borne(100 * x.t / d, 0, 100).toFixed(2) + "%"; m.title = mmss(x.t) + " " + x.texte; }
  }
  function envoyer(texte, t, source) {
    texte = String(texte || "").trim();
    if (!texte || !page) return false;
    const n = noyau();
    if (!n || !idN) { C.dire && C.dire("Ce commentaire ne peut pas partir d'ici."); return false; }
    try { n.commenterVideo(idN, { t, texte, source }); } catch (e) { C.dire && C.dire("Commentaire pas gardé : " + ((e && e.message) || e)); return false; }
    const inp = $(".commenter input"); if (source === "texte") { inp.value = ""; t0 = null; garderBrouillon(); }
    majTc(); majNotes();
    const notes = $(".notes"); if (notes.hidden) { notes.hidden = false; el.classList.add("avec-notes"); }
    el.classList.remove("parti"); void el.offsetWidth; el.classList.add("parti");
    return true;
  }
  // le texte pas encore envoyé et son moment restent sur l'appareil, page par page (même appli fermée)
  const cleB = () => "cartable-brouillon-video-" + idN;
  function garderBrouillon() {
    if (!page || !idN) return;
    const texte = $(".commenter input").value;
    try { if (texte.trim()) localStorage.setItem(cleB(), JSON.stringify({ texte, t: t0 })); else localStorage.removeItem(cleB()); } catch (e) { /* rien */ }
  }
  function reprendreBrouillon() {
    let b = null; try { b = JSON.parse(localStorage.getItem(cleB()) || "null"); } catch (e) { /* rien */ }
    const la = b && typeof b.texte === "string" && b.texte.trim();
    $(".commenter input").value = la ? b.texte : "";
    t0 = la && typeof b.t === "number" ? b.t : null; majTc();
  }
  // 🎤 : un toucher = on écoute (le timecode est figé maintenant), un second = on arrête, la dictée part à Nova
  async function dicter() {
    if (enregistreur) { arreterDictee(true); return; }
    if (micDemande || !page || !idN) return;
    const n = noyau();
    if (!n || typeof n.transcrire !== "function" || !navigator.mediaDevices || typeof MediaRecorder === "undefined") { C.dire && C.dire("Pas de dictée ici : écris-le."); return; }
    // tout est fixé maintenant : le moment ET la page (même s'il la tourne pendant la dictée)
    const pour = page, info = { page: idN, t: video.currentTime || 0, titre: page.titre || "", version: String(page.video.version || "") };
    dicteT0 = info.t;
    let flux; micDemande = true;
    try { flux = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { C.dire && C.dire("Le micro n'est pas disponible."); return; } finally { micDemande = false; }
    if (page !== pour) { flux.getTracks().forEach((x) => x.stop()); return; }
    const morceaux = [];
    const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || "";
    const rec = enregistreur = new MediaRecorder(flux, type ? { mimeType: type } : undefined);
    enregistreur.ondataavailable = (e) => { if (e.data && e.data.size) morceaux.push(e.data); };
    enregistreur.__garder = true;
    enregistreur.onstop = async () => {
      flux.getTracks().forEach((x) => x.stop());
      const garder = rec.__garder, mime = rec.mimeType || type || "audio/webm";
      if (enregistreur === rec) enregistreur = null;
      el.classList.remove("dicte"); majTc();
      if (!garder || !morceaux.length) return;
      el.classList.add("transcrit");
      try {
        const octets = new Uint8Array(await new Blob(morceaux, { type: mime }).arrayBuffer());
        const id = await C.dictees.ajouter(Object.assign({ octets, mime: mime.split(";")[0] }, info));   // gardée d'abord, transcrite ensuite
        C.dictees.envoyer().then((b) => {
          if (b.vides.includes(id)) C.dire && C.dire("Je n'ai pas compris la dictée : l'audio est gardé, écris-la.");
          else if (b.attente.includes(id)) C.dire && C.dire(/serveur : \d/.test(b.raison)
            ? "Le PC n'a pas pu transcrire la dictée : elle est gardée, je réessaie." : "Pas de connexion au PC : la dictée est gardée, elle partira au retour.");
        }).catch(() => {});
      } catch (e) {
        C.dire && C.dire("Dictée pas gardée : " + ((e && e.message) || e));
      } finally { el.classList.remove("transcrit"); }
    };
    enregistreur.start();
    el.classList.add("dicte"); majTc(); $(".tc").textContent = mmss(dicteT0);
  }
  function arreterDictee(garder) { if (!enregistreur) return; enregistreur.__garder = garder; try { enregistreur.stop(); } catch (e) {} }

  // ------------------------------------------------------------ entrer / sortir
  function entrer(p, depart) {
    construire();
    page = p; idN = (P && P.idNoyau && P.idNoyau(p.id)) || p.id; t0 = null; pPage = 0; pLibre = false; sensTourne = 0;
    hdEssais = {}; hdNon = {}; ouverture++;                                       // à chaque ouverture, la HD est réessayée
    audio.pause(); audio.removeAttribute("src"); $(".partition img").removeAttribute("src"); el.classList.remove("son-fini");
    if (C.dictees) { C.dictees.change = majNotes; C.dictees.relire().catch(() => {}); }
    $(".attente").textContent = "Chargement de la vidéo…";
    for (const b of el.querySelectorAll(".pastille button")) b.hidden = !existe(p, b.dataset.k);
    $(".pastille").hidden = !MODES.some((d) => d.k !== "video" && existe(p, d.k));
    reprendreBrouillon();
    el.hidden = false; el.classList.remove("la"); void el.offsetWidth; el.classList.add("la");
    document.getElementById("ecriture").classList.add("avec-video");
    aller(depart && existe(p, depart) ? depart : "video");
    requestAnimationFrame(placerGlisse);
    chargerVideo().then(majNotes);
    majNotes(); majLecteur();
    const n = noyau();
    if (n && n.on && !desabonner) {
      const f = (ev) => { if (page && (!ev || !ev.ids || ev.ids.includes(idN))) majNotes(); };
      n.on("change", f); n.on("synchro", () => { if (page) majNotes(); });
      desabonner = true;                                               // une seule fois (les écouteurs restent, ils ne font rien sans page)
    }
  }
  function quitter() {
    if (!page) return;
    garderBrouillon(); arreterDictee(true);                            // tourner la page termine la dictée, elle n'est pas perdue
    video.pause(); audio.pause();
    page = null; idN = null;
    el.classList.remove("la", "avec-notes"); $(".notes").hidden = true;
    document.getElementById("ecriture").classList.remove("avec-video");
    if (hdGarde) { clearTimeout(hdGarde); hdGarde = 0; }
    setTimeout(() => { if (!page) { el.hidden = true; video.removeAttribute("src"); video.load(); chargee = ""; source = "";
      audio.removeAttribute("src"); audio.load(); $(".partition img").removeAttribute("src");
      for (const k of Object.keys(urls)) { URL.revokeObjectURL(urls[k]); delete urls[k]; } } }, 240);
  }

  // ------------------------------------------------------------ la page vidéo s'ouvre : le lecteur vient avec
  const ouvrirF = F.ouvrir;
  F.ouvrir = function (p, rectDe, options) {
    if (!VI.estVideo(p)) return ouvrirF.call(F, p, rectDe, options);
    const o = Object.assign({}, options || {}), av = o.avantRetour, fini = o.fini, depart = o.video;
    o.avantRetour = (pg, ch) => { quitter(); return av ? av(pg, ch) : undefined; };
    o.fini = (pg, ch) => {
      if (fini) fini(pg, ch);
      const sens = sensTourne; sensTourne = 0;
      if (sens) setTimeout(() => { const K = C.classeur, q = K && K.etat && K.etat(); if (q && q.ouvert) K.aller(q.s + sens); }, 0);
    };
    const ok = ouvrirF.call(F, p, rectDe, o);
    if (ok) entrer(p, depart);
    return ok;
  };
  // reposer la page vidéo puis tourner (1 = suivante, -1 = précédente)
  VI.tourner = (sens) => { if (!page || !F.ouvert()) return false; sensTourne = sens; F.fermer(); if (page) { sensTourne = 0; return false; } return true; };
  VI.aller = aller;
  VI.jouer = basculer;
  VI.commenter = (texte, t) => envoyer(texte, t == null ? (video ? video.currentTime : 0) : t, "texte");
  VI.aller_a = (t) => { if (video) { video.currentTime = t; majLecteur(); } };
  VI.notes = (ouvrir) => { if (!el) return; $(".notes").hidden = !ouvrir; el.classList.toggle("avec-notes", !!ouvrir); };
  VI.etat = () => ({
    ouverte: !!page, mode, boutons: el ? [...el.querySelectorAll(".pastille button")].filter((b) => !b.hidden).map((b) => b.dataset.k) : [],
    video: video ? { prete: !!chargee, source, hd: !!(page && page.video.hd), joue: !video.paused, muette: video.muted, t: video.currentTime, duree: duree() } : null,
    son: audio ? { pret: !!audio.getAttribute("src"), duree: audio.duration, fini: el.classList.contains("son-fini"), joue: !audio.paused, t: audio.currentTime } : null,
    partition: page && page.video.partition ? { page: pPage, n: page.video.partition.length, suivie: !!mesures(), mesure: mesures() ? mCour + 1 : null,
      cadre: el && !$(".cadre").hidden ? (() => { const a = $(".cadre").getBoundingClientRect(), d = $(".defile").getBoundingClientRect(); return { x: a.left, y: a.top, l: a.width, h: a.height, visible: a.top >= d.top - 1 && a.bottom <= d.bottom + 1 }; })() : null } : null,
    notes: page && noyau() && idN ? noyau().notesVideo(idN).map((x) => ({ t: x.t, texte: x.texte, envoye: !!x.envoye, source: x.source })) : [],
  });
})(window.Cartable);
