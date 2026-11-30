// Cartable, interface : une chanson a plusieurs versions (classeur Chant).
// La feuille de paroles porte page.versions = { partitions: { pianochant, chant, piano : { sha } }, ecoute: { sha, type, duree } }.
// En l'ouvrant, une pastille en haut au milieu propose : Paroles · Piano + chant · Chant · Piano · Écouter.
// Paroles = la feuille normale (annotations, surlignages). Les trois partitions = la page Partition (js/partition.js)
// posée par-dessus. Écouter = les paroles + un petit lecteur (le mix chanté). Un bouton n'existe que si sa version existe.
"use strict";
(function (C) {
  const U = C.U, F = C.feuille, P = C.partition;
  const V = C.versions = {};
  const VUES = [
    { k: "paroles", nom: "Paroles", court: "Paroles", ico: '<path d="M5 6h14M5 10h14M5 14h9M5 18h6"/>' },
    { k: "pianochant", nom: "Piano + chant", court: "Les deux", ico: '<path d="M9 17.5V5.5l9-2v12M9 17.5a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM18 15.5a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z"/>' },
    { k: "chant", nom: "Chant", court: "Chant", ico: '<path d="M12 3.5a3 3 0 013 3v5a3 3 0 01-6 0v-5a3 3 0 013-3zM6.5 11a5.5 5.5 0 0011 0M12 16.5V20M9 20h6"/>' },
    { k: "piano", nom: "Piano", court: "Piano", ico: '<path d="M4 5h16v14H4zM8.5 5v8M12 5v8M15.5 5v8M6.5 13h4M13.5 13h4"/>' },
    { k: "ecoute", nom: "Écouter", court: "Écouter", ico: '<path d="M4 14v-2a8 8 0 0116 0v2M4 14h3v6H4zM17 14h3v6h-3z"/>' },
  ];
  const svg = (p) => '<svg viewBox="0 0 24 24">' + p + "</svg>";
  const LIRE = '<path d="M8 5.5v13l11-6.5z"/>', PAUSE = '<path d="M8 5.5v13M16 5.5v13"/>';

  V.aDesVersions = (p) => {
    const v = p && p.versions;
    if (!v || (P && P.estPartition(p))) return false;
    return !!((v.partitions && Object.values(v.partitions).some((x) => x && x.sha)) || (v.ecoute && v.ecoute.sha));
  };
  const existe = (p, k) => k === "paroles" || (k === "ecoute" ? !!(p.versions.ecoute && p.versions.ecoute.sha) : !!(p.versions.partitions && p.versions.partitions[k] && p.versions.partitions[k].sha));

  // ------------------------------------------------------------ la pastille et le lecteur (construits une fois)
  let el = null, pastille = null, glisse = null, lecteur = null, audio = null, page = null, vue = "paroles", urlAudio = "", shaAudio = "";
  function construire() {
    if (el) return;
    el = U.el("div", "", document.body); el.id = "versions"; el.hidden = true;
    el.innerHTML = '<div class="pastille" role="group" aria-label="Versions de la chanson"><i class="glisse"></i></div>' +
      '<div class="lecteur" hidden><button class="jouer" title="Lire (Espace)">' + svg(LIRE) + '</button>' +
      '<div class="piste"><div class="plein"></div><i class="tete"></i></div><span class="temps">0:00</span></div>';
    pastille = el.querySelector(".pastille"); glisse = pastille.querySelector(".glisse"); lecteur = el.querySelector(".lecteur");
    for (const d of VUES) {
      const b = U.el("button", "", pastille); b.dataset.k = d.k; b.title = d.nom; b.setAttribute("aria-label", d.nom);
      b.innerHTML = svg(d.ico) + '<span class="long">' + d.nom + '</span><span class="court">' + d.court + "</span>";
    }
    pastille.addEventListener("click", (e) => { const b = e.target.closest("button[data-k]"); if (b) aller(b.dataset.k); });
    audio = new Audio(); audio.preload = "auto";
    audio.addEventListener("timeupdate", majLecteur); audio.addEventListener("loadedmetadata", majLecteur);
    audio.addEventListener("play", majLecteur); audio.addEventListener("pause", majLecteur); audio.addEventListener("ended", () => { audio.currentTime = 0; majLecteur(); });
    lecteur.querySelector(".jouer").addEventListener("click", basculerAudio);
    const piste = lecteur.querySelector(".piste");
    const viser = (e) => { const r = piste.getBoundingClientRect(); if (audio.duration) audio.currentTime = U.borne((e.clientX - r.left) / r.width, 0, 1) * audio.duration; majLecteur(); };
    piste.addEventListener("pointerdown", (e) => { piste.setPointerCapture(e.pointerId); viser(e); piste.onpointermove = viser; });
    piste.addEventListener("pointerup", () => { piste.onpointermove = null; });
    addEventListener("resize", placerGlisse);
    // clavier : en capture, avant la feuille et la partition (sinon Échap reposerait tout d'un coup)
    addEventListener("keydown", (e) => {
      if (!page || el.hidden) return;
      if (e.key === "Escape" && vue !== "paroles") { e.preventDefault(); e.stopImmediatePropagation(); aller("paroles"); }
      else if (e.key === " " && vue === "ecoute") { e.preventDefault(); e.stopImmediatePropagation(); basculerAudio(); }
      else if ((e.key === "p" || e.key === "P") && vue !== "paroles" && vue !== "ecoute") { e.stopImmediatePropagation(); }
      else if (/^[1-5]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const d = VUES[Number(e.key) - 1]; if (d && existe(page, d.k)) { e.preventDefault(); e.stopImmediatePropagation(); aller(d.k); }
      }
    }, true);
  }
  function placerGlisse() {
    if (!pastille || el.hidden) return;
    const b = pastille.querySelector('button[data-k="' + vue + '"]'); if (!b) return;
    glisse.style.width = b.offsetWidth + "px"; glisse.style.transform = "translateX(" + (b.offsetLeft - 4) + "px)";
  }
  const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  function majLecteur() {
    if (!audio || !lecteur) return;
    const d = audio.duration || (page && page.versions.ecoute && page.versions.ecoute.duree) || 0, t = audio.currentTime || 0;
    lecteur.querySelector(".plein").style.width = (d ? (100 * t / d) : 0).toFixed(2) + "%";
    lecteur.querySelector(".tete").style.left = (d ? (100 * t / d) : 0).toFixed(2) + "%";
    lecteur.querySelector(".temps").textContent = mmss(t) + (d ? " / " + mmss(d) : "");
    const j = lecteur.querySelector(".jouer"); j.innerHTML = svg(audio.paused ? LIRE : PAUSE); j.title = audio.paused ? "Lire (Espace)" : "Pause (Espace)";
    el.classList.toggle("joue", !audio.paused);
  }
  async function chargerAudio() {
    const e = page && page.versions.ecoute;
    if (!e || !e.sha) return false;
    if (shaAudio === e.sha && urlAudio) return true;
    const n = window.cartableNoyau; if (!n) return false;
    lecteur.classList.add("charge");
    try {
      for (let i = 0; i < 30; i++) {                                    // le mix peut arriver de la synchro : on attend un peu
        const b = await n.image(e.sha);
        if (b && b.octets) {
          if (urlAudio) URL.revokeObjectURL(urlAudio);
          urlAudio = URL.createObjectURL(new Blob([b.octets], { type: e.type || "audio/mpeg" })); shaAudio = e.sha;
          audio.src = urlAudio; return true;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      C.dire && C.dire("L'écoute n'est pas encore arrivée sur cet appareil.");
      return false;
    } finally { lecteur.classList.remove("charge"); }
  }
  async function basculerAudio() {
    if (!audio) return;
    if (!audio.paused) { audio.pause(); return; }
    if (!(await chargerAudio())) return;
    try { await audio.play(); } catch (x) { C.dire && C.dire("Le son ne démarre pas ici."); }
  }

  // ------------------------------------------------------------ changer de vue
  function pseudo(k) {
    const d = VUES.find((x) => x.k === k);
    return { id: page.id + ":" + k, titre: (page.titre || "Chanson") + " · " + d.nom, image: page.image, propre: { partition: { sha: page.versions.partitions[k].sha, titre: page.titre } } };
  }
  function aller(k) {
    if (!page || !existe(page, k)) return false;
    const avant = vue; vue = k;
    for (const b of pastille.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.k === k));
    placerGlisse();
    el.classList.toggle("sur-partition", k !== "paroles" && k !== "ecoute");
    lecteur.hidden = k !== "ecoute";
    if (k !== "ecoute" && audio && !audio.paused) audio.pause();
    if (k === "paroles" || k === "ecoute") { if (P.ouvert()) P.fermer("retour"); }
    else {
      const opts = { versions: true, fini: (p, ch, raison) => { if (raison === "retour") return; vue = "paroles"; quitterPartition(raison); } };
      if (P.ouvert()) P.changer(pseudo(k), opts); else P.ouvrir(pseudo(k), null, opts);
    }
    if (k === "ecoute") { majLecteur(); if (avant !== "ecoute") basculerAudio(); }
    return true;
  }
  // la partition s'est fermée d'elle-même (sa croix, un clic à côté) : on repose aussi la feuille de paroles
  function quitterPartition(raison) {
    for (const b of pastille.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.k === "paroles"));
    el.classList.remove("sur-partition"); placerGlisse();
    if (raison === "bouton" || raison === "voile") setTimeout(() => { if (F.ouvert()) F.fermer(); }, 30);
  }
  function entrer(p, depart) {
    construire();
    page = p; vue = "paroles";
    for (const b of pastille.querySelectorAll("button")) { b.hidden = !existe(p, b.dataset.k); b.setAttribute("aria-pressed", String(b.dataset.k === "paroles")); }
    el.classList.remove("sur-partition", "joue"); lecteur.hidden = true;
    document.getElementById("ecriture").classList.add("avec-versions");
    el.hidden = false; el.classList.remove("la"); void el.offsetWidth; el.classList.add("la");
    requestAnimationFrame(placerGlisse);
    if (depart && depart !== "paroles") setTimeout(() => aller(depart), 120);
  }
  function quitter() {
    if (!el || !page) return;
    if (audio && !audio.paused) audio.pause();
    if (P.ouvert()) P.fermer("retour");
    page = null; vue = "paroles";
    el.classList.remove("la");
    document.getElementById("ecriture").classList.remove("avec-versions");
    setTimeout(() => { if (!page) el.hidden = true; }, 240);
  }

  // ------------------------------------------------------------ la feuille de paroles s'ouvre : la pastille vient avec
  const ouvrirF = F.ouvrir;
  F.ouvrir = function (p, rectDe, options) {
    if (!V.aDesVersions(p)) return ouvrirF.call(F, p, rectDe, options);
    const o = Object.assign({}, options || {}), av = o.avantRetour, depart = o.version;
    o.avantRetour = (pg, ch) => { quitter(); return av ? av(pg, ch) : undefined; };
    const ok = ouvrirF.call(F, p, rectDe, o);
    if (ok) entrer(p, depart);
    return ok;
  };
  V.aller = aller;
  V.vue = () => (page ? vue : null);
  V.etat = () => ({ ouverte: !!page, vue, boutons: el ? [...pastille.querySelectorAll("button")].filter((b) => !b.hidden).map((b) => b.dataset.k) : [], audio: audio ? { pret: !!urlAudio, joue: !audio.paused, duree: audio.duration || 0 } : null });
})(window.Cartable);
