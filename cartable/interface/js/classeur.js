// Cartable, interface : le classeur ouvert. Des pages qui se courbent et tournent, qu'on tire du doigt ; une fouille pour tout réorganiser.
"use strict";
(function (C) {
  const U = C.U, T = C.T, S = C.sons, P = C.pont, B = C.bureau, F = C.feuille;
  const K = C.classeur = {};
  const el = document.getElementById("classeur"), q = (s) => el.querySelector(s);
  const scene = q(".scene"), livre = q(".livre"), voile = q(".voile"), stG = q(".page.gauche"), stD = q(".page.droite");
  const omG = stG.querySelector(".ombre-portee"), omD = stD.querySelector(".ombre-portee"), trG = q(".tranche.g"), trD = q(".tranche.d");
  const barre = q(".barre"), titre = q(".titre"), compte = q(".compte"), fouille = q(".fouille"), grille = q(".grille"), sortie = q(".sortie");
  // la couverture (elle pivote à l'ouverture et devient le rabat gauche) et le petit mot du classeur vide
  const couv = U.el("div", "couverture", livre), couvExt = U.el("div", "ext", couv); U.el("div", "int", couv);
  const couvNom = U.el("b", "", U.el("div", "etiq", couvExt));
  const conseil = U.el("div", "conseil", livre); conseil.textContent = "Classeur vide. Touche + pour ajouter une page.";
  const N = 10;                                            // bandes par feuillet : assez pour une belle courbe
  let k = null, kv = null, ouvert = false, anime = false, double = true, pw = 400, ph = 566, bx = 0, by = 0;
  let s = 0, vols = [], reserve = [], tourne = false, ptr = null, molette = 0;
  K.ouvert = () => ouvert;
  K.courant = () => (ouvert && k ? k : null);                 // le classeur ouvert (pour Nova : « rajoute une feuille »)

  // ---------- 30/11 un livre ouvert : une glissière et un numéro pour aller à une page (417 pages ne se tournent pas une à une) ----------
  const nav = U.el("span", "nav-livre", barre); nav.hidden = true; barre.insertBefore(nav, compte.nextSibling);
  const navCurseur = U.el("input", "", nav), navNum = U.el("input", "num", nav), navTotal = U.el("small", "", nav);
  navCurseur.type = "range"; navCurseur.min = 1; navCurseur.setAttribute("aria-label", "Page du livre");
  navNum.type = "number"; navNum.min = 1; navNum.inputMode = "numeric"; navNum.setAttribute("aria-label", "Aller à la page");
  const premierePage = () => (double ? Math.max(1, 2 * s) : s + 1);                 // le numéro de la page de gauche (ou de la seule page)
  function majNav() {
    nav.hidden = !(k && k.livre);
    if (nav.hidden) return;
    const n = nb(); navCurseur.max = Math.max(1, n); navNum.max = Math.max(1, n); navTotal.textContent = "/ " + n;
    if (document.activeElement !== navNum) navNum.value = premierePage();
    if (document.activeElement !== navCurseur) navCurseur.value = premierePage();
  }
  const versPage = (num, fin) => { if (!k || !ouvert || anime) return; const i = U.borne(Math.round(Number(num)) - 1, 0, Math.max(0, nb() - 1)); poserTout(); s = U.borne(double ? Math.ceil(i / 2) : i, 0, maxS()); noter(); majStatiques(); if (fin) precharger(); };
  navCurseur.addEventListener("input", () => { navNum.value = navCurseur.value; versPage(navCurseur.value, false); });
  navCurseur.addEventListener("change", () => versPage(navCurseur.value, true));
  navNum.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { versPage(navNum.value, true); navNum.blur(); e.preventDefault(); } });
  navNum.addEventListener("change", () => versPage(navNum.value, true));
  K.versPage = (n) => versPage(n, true);
  // ---------- 30/11 section « Devoirs » : un classeur qui en a une montre soit ses pages « classeur », soit ses devoirs ----------
  // k.pages reste la vraie liste (sauvée telle quelle) ; pages() = ce qui est montré ; les changements faits dans la vue y sont recousus
  const modes = new Map(), posC = new Map();               // id du classeur -> "devoirs" ; -> page où on était côté Classeur
  const RP = C.replis;
  let docOuv = null;                                       // 30/11 partition ouverte (mini-classeur) : { cle, couv, s } ; null = le classeur
  let vv = 0, vc = null;
  const aDevoirs = () => !!(k && k.devoirs);
  const enDevoirs = () => aDevoirs() && modes.get(k.id) === "devoirs";
  function pages() {
    if (!k) return [];
    const r = k.pages, m = aDevoirs() ? (enDevoirs() ? 1 : 2) : 0;
    if (vc && vc.r === r && vc.n === r.length && vc.m === m && vc.vv === vv && vc.d === docOuv) return vc.l;
    const l0 = m === 0 ? r : r.filter((p) => (m === 1 ? !!p.devoir : !p.devoir));
    const l = docOuv ? l0.filter((p) => RP.cle(k, p) === docOuv.cle) : RP.replier(k, l0);
    vc = { r, n: r.length, m, vv, d: docOuv, l }; return l;
  }
  const touche = () => { vv++; vc = null; };

  // ---------- 30/11 : partitions repliées (une partition = sa couverture ; ouverte, c'est un mini-classeur) ----------
  const noter = () => { if (!docOuv) k.s = s; };           // la place dans le mini-classeur ne remplace jamais celle du classeur
  const placeDe = (i) => (double ? Math.ceil(i / 2) : i);
  const indexDe = (pg) => { const v = pages(); let i = v.indexOf(pg); if (i < 0 && pg && !docOuv) { const g = RP.groupe(k, pg); if (g) i = v.indexOf(RP.couverture(g)); } return i; };
  const refuse = (pg) => { if (k && k.livre) { C.dire("Les pages d'un livre restent dedans"); return true; } if (docOuv || RP.bloc(k, pg).length < 2) return false; C.dire("Ouvre la partition pour sortir une page"); return true; };
  function majDoc() {                                      // la barre : le titre de la partition à la place de celui du classeur
    const d = docOuv;
    titre.hidden = !!d; nomDoc.hidden = !d; nomDoc.textContent = d ? (d.couv.doc && d.couv.doc.titre) || "Partition" : "";
    for (const b of el.querySelectorAll('[data-action="ajouter"]')) b.hidden = !!d;
    el.classList.toggle("partition-ouverte", !!d); livre.classList.toggle("chemise", !!d);
    // 06/12 l'en-tête du document : « ‹ le classeur », le titre, « 14 pages » ; et l'étiquette de la chemise
    retourDoc.hidden = nbDoc.hidden = !d;
    if (d) {
      const n = RP.membres(k, d.cle).length;
      retourDoc.querySelector("span").textContent = k.nom || "Classeur"; retourDoc.title = "Revenir au classeur « " + (k.nom || "Classeur") + " » (Échap)";
      nbDoc.textContent = n + " pages"; etiqDoc.querySelector("b").textContent = nomDoc.textContent; etiqDoc.querySelector("span").textContent = n + " pages";
    }
  }
  function quitterDoc() {
    if (!docOuv) return false;
    poserTout();
    const d = docOuv, g = RP.membres(k, d.cle), c = g.length ? RP.couverture(g) : d.couv;
    docOuv = null; touche(); ongl.__sig = "";
    const i = indexDe(c); s = U.borne(i >= 0 ? placeDe(i) : d.s, 0, maxS()); if (!enDevoirs()) noter();
    majDoc(); return true;
  }
  const verifierDoc = () => !!docOuv && RP.membres(k, docOuv.cle).length < 2 && quitterDoc();
  K.ouvrirPartition = function (i) {
    if (!ouvert || anime || !k || arr || enVol || ptr || pf || docOuv || vols.length || !fouille.hidden) return false;
    const tete = (j) => { const pg = j >= 0 ? pages()[j] : null; return pg && RP.bloc(k, pg).length > 1 ? pg : null; };
    const pg = i !== undefined ? tete(i) : tete(indexVu(choix)) || tete(indexVu(1 - choix));
    if (!pg) return false;
    fermerMenus();
    const avant = photoAvant(pagesVues().indexOf(pg), RP.bloc(k, pg));   // 06/12 : la liasse s'ouvre en éventail (calques pris avant le changement)
    docOuv = { cle: RP.cle(k, pg), couv: pg, s }; touche(); ongl.__sig = ""; s = 0;
    majDoc(); majStatiques(); majSections(); precharger(); S.jouer("classeur");
    passage(avant, true);
    return true;
  };
  // vite = sans animation (appelée par un autre geste qui enchaîne tout de suite : section, intercalaire…)
  K.refermerPartition = function (vite) {
    if (!docOuv || anime || arr || ptr || pf) return false;
    if (!fouille.hidden) { fermerFouille(); vite = true; }
    fermerMenus();
    const vues = pagesVues(), g = RP.membres(k, docOuv.cle), cv = g.length ? RP.couverture(g) : docOuv.couv;
    const avant = vite ? null : photoAvant(vues[1] ? 1 : 0, [cv].concat(vues.filter((p) => p && p !== cv), g.filter((p) => p !== cv && !vues.includes(p))), vues);
    quitterDoc(); majStatiques(); majSections(); precharger(); S.jouer("classeur");
    if (avant) passage(avant, false, pagesVues().indexOf(cv));
    return true;
  };
  K.partitionOuverte = () => (docOuv ? { cle: docOuv.cle, titre: nomDoc.textContent } : null);
  K.blocDe = (pg) => (k && !docOuv ? RP.bloc(k, pg) : [pg]);
  // la vue réordonnée (ou une page en moins) : ses places dans la vraie liste reçoivent le nouvel ordre, les autres pages ne bougent pas
  function remplacerVue(l) {
    const vue = pages(); if (l.length === vue.length && l.every((p, i) => p === vue[i])) return;
    const bl = (p) => K.blocDe(p), v = new Set(vue.flatMap(bl)), r = k.pages, out = []; let j = 0;
    l = l.flatMap(bl);                                     // tout est calculé avant de changer la liste
    for (const p of r) { if (v.has(p)) { if (j < l.length) out.push(l[j++]); } else out.push(p); }
    while (j < l.length) out.push(l[j++]);
    r.splice(0, r.length, ...out); touche();
  }
  const nomDoc = U.el("div", "titre-doc"); nomDoc.hidden = true; titre.parentNode.insertBefore(nomDoc, titre.nextSibling);
  const retourDoc = U.el("button", "retour-doc"); retourDoc.type = "button"; retourDoc.hidden = true; titre.parentNode.insertBefore(retourDoc, titre);
  retourDoc.innerHTML = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg><span></span>';
  retourDoc.addEventListener("click", (e) => { e.stopPropagation(); K.refermerPartition(); });
  const nbDoc = U.el("span", "nb-doc"); nbDoc.hidden = true; titre.parentNode.insertBefore(nbDoc, nomDoc.nextSibling);
  const etiqDoc = U.el("div", "etiq-doc", livre); U.el("b", "", etiqDoc); U.el("span", "", etiqDoc);   // l'étiquette collée sur le rabat de la chemise
  const secs = U.el("div", "sections"); barre.insertBefore(secs, compte.nextSibling);
  secs.setAttribute("role", "group"); secs.setAttribute("aria-label", "Section du classeur"); secs.hidden = true;
  secs.innerHTML = '<i class="glisse"></i><button type="button" data-section="classeur" title="Les pages du classeur"><span>Classeur</span><b></b></button>'
                 + '<button type="button" data-section="devoirs" title="Les feuilles de devoirs"><span>Devoirs</span><b></b></button>';
  function majSections() {
    const a = ouvert && aDevoirs() && !docOuv; secs.hidden = !a; if (!a) return;
    const d = enDevoirs(), nd = k.pages.filter((p) => p.devoir).length;
    secs.classList.toggle("devoirs", d);
    const [b1, b2] = secs.querySelectorAll("button");
    b1.setAttribute("aria-pressed", String(!d)); b2.setAttribute("aria-pressed", String(d));
    b1.querySelector("b").textContent = String(k.pages.length - nd); b2.querySelector("b").textContent = String(nd);
    secs.style.top = double ? "" : Math.round(Math.max(62, (58 + by) / 2 - 21)) + "px";
  }
  K.section = function (m) {                                // "classeur" | "devoirs" ; sans argument : bascule
    if (!ouvert || anime || !aDevoirs() || arr || enVol || ptr || pf) return false;
    const veut = m === undefined ? (enDevoirs() ? "classeur" : "devoirs") : m === "devoirs" ? "devoirs" : "classeur";
    if (docOuv && !K.refermerPartition(true)) return false;
    if ((veut === "devoirs") === enDevoirs()) return true;
    poserTout(); fermerMenus();
    if (!enDevoirs()) posC.set(k.id, s);
    modes.set(k.id, veut); touche();
    s = veut === "devoirs" ? 0 : U.borne(posC.has(k.id) ? posC.get(k.id) : k.s || 0, 0, maxS());
    k.s = s;
    majStatiques(); precharger(); majSections();
    if (!fouille.hidden) construire(); else majBascules();
    S.jouer("feuille");
    return true;
  };
  K.sectionCourante = () => (ouvert && aDevoirs() ? (enDevoirs() ? "devoirs" : "classeur") : null);
  secs.addEventListener("click", (e) => { const b = e.target.closest("button[data-section]"); if (b) { e.stopPropagation(); K.section(b.dataset.section); } });

  // ---------- 30/11 intercalaires : des onglets qui dépassent du bord du livre ; un toucher = on saute à la section ----------
  // k.intercalaires = [{ id, titre }] (dans l'ordre) ; une page porte pg.inter = l'id de son intercalaire (absent = avant le premier).
  // Le pont range les pages par section en sauvant ; ici on garde k.pages groupé pareil (regrouper).
  const ongl = U.el("div", "onglets", el); ongl.hidden = true;
  const inters = () => (k && Array.isArray(k.intercalaires) ? k.intercalaires : []);
  function regrouper() {                                    // pages groupées par section, ordre interne gardé
    const l = inters(); if (!k || !l.length) return;
    const ids = new Set(l.map((i) => i.id)), par = new Map([[null, []]]); l.forEach((i) => par.set(i.id, []));
    for (const p of k.pages) par.get(p.inter && ids.has(p.inter) ? p.inter : null).push(p);
    const out = [...par.get(null)]; l.forEach((i) => out.push(...par.get(i.id)));
    if (out.some((p, i) => p !== k.pages[i])) { k.pages.splice(0, k.pages.length, ...out); touche(); }
  }
  const debutSection = (iid) => pages().findIndex((p) => p.inter === iid);   // -1 : section vide (dans cette vue)
  function interCourant() {
    const v = pages(); if (!v.length) return null;
    const pg = v[double ? Math.min(v.length - 1, Math.max(0, 2 * s - (s > 0 ? 1 : 0))) : Math.min(v.length - 1, s)];
    const pd = double ? v[Math.min(v.length - 1, 2 * s)] : pg;
    return (pd && pd.inter) || (pg && pg.inter) || null;
  }
  function majOnglets() {
    const l = inters(), voir = ouvert && !!k && l.length > 0 && fouille.hidden && !docOuv;
    ongl.hidden = !voir; if (!voir) return;
    const sig = l.map((i) => i.id + ":" + i.titre).join("|");
    if (ongl.__sig !== sig) {
      ongl.__sig = sig; ongl.textContent = "";
      l.forEach((it) => { const b = U.el("button", "onglet", ongl); b.type = "button"; b.dataset.inter = it.id; b.title = "Aller à « " + it.titre + " » (double-clic : renommer)"; U.el("span", "", b).textContent = it.titre || "Intercalaire"; });
      const plus = U.el("button", "onglet plus", ongl); plus.type = "button"; plus.dataset.inter = "+"; plus.title = "Nouvel intercalaire à partir de cette page"; plus.textContent = "+";
    }
    const cour = interCourant();
    ongl.classList.toggle("simple", !double);
    ongl.style.left = (double ? bx + 2 * pw - 6 : 10) + "px";
    ongl.style.top = (double ? by + 18 : Math.max(60, by - 36)) + "px";
    ongl.style.maxHeight = (double ? ph - 36 : 34) + "px";
    ongl.style.maxWidth = double ? "" : (innerWidth - 20) + "px";
    for (const b of ongl.querySelectorAll("button[data-inter]")) {
      if (b.dataset.inter === "+") continue;
      b.classList.toggle("courant", b.dataset.inter === cour);
      b.classList.toggle("vide", debutSection(b.dataset.inter) < 0);
    }
  }
  K.intercalaire = function (iid) {                         // saute à la 1re page d'une section (id ou titre)
    if (!ouvert || anime || !k) return false;
    if (docOuv && !K.refermerPartition(true)) return false;
    const it = inters().find((i) => i.id === iid) || inters().find((i) => String(i.titre).toLowerCase() === String(iid).toLowerCase());
    if (!it) return false;
    const i = debutSection(it.id);
    if (i < 0) { C.dire("« " + it.titre + " » est vide : ajoute une page quand tu y es"); return false; }
    poserTout();
    const ns = double ? Math.ceil(i / 2) : i;
    if (ns !== s) { S.jouer("page"); sauter(ns); } else majOnglets();
    return true;
  };
  K.ajouterIntercalaire = function (titreI, sansRenommer, dePage) { // nouvel intercalaire : la page de droite et la suite de sa section y passent
    if (!ouvert || anime || !k) return null;
    if (docOuv && !K.refermerPartition(true)) return null;
    poserTout();
    if (!Array.isArray(k.intercalaires)) k.intercalaires = [];
    const v = pages(), i0 = Math.min(v.length - 1, double ? 2 * s : s), pg = v.includes(dePage) ? dePage : v[i0];
    const ancien = pg ? pg.inter || null : null;
    const it = { id: U.id("i"), titre: String(titreI || "").trim().slice(0, 60) || "Intercalaire " + (k.intercalaires.length + 1) };
    const pos = ancien ? k.intercalaires.findIndex((x) => x.id === ancien) + 1 : 0;
    k.intercalaires.splice(pg ? pos : k.intercalaires.length, 0, it);
    if (pg) { const t = RP.replier(k, k.pages), bl = t.slice(t.indexOf(pg)).filter((p) => (p.inter || null) === ancien).flatMap((p) => RP.bloc(k, p)); for (const p of bl) p.inter = it.id; }
    regrouper(); touche(); ongl.__sig = "";
    majStatiques(); P.sauver(k); S.jouer("feuille");
    if (!sansRenommer) renommerOnglet(it.id);
    return it.id;
  };
  function renommerOnglet(iid) {
    const b = ongl.querySelector('button[data-inter="' + iid + '"]'), it = inters().find((x) => x.id === iid);
    if (!b || !it) return;
    const inp = U.el("input", "renomme", ongl); inp.value = it.titre; inp.maxLength = 60; inp.spellcheck = false;
    const r = b.getBoundingClientRect(), o = ongl.getBoundingClientRect();
    inp.style.left = (r.left - o.left) + "px"; inp.style.top = (r.top - o.top) + "px"; inp.style.width = Math.max(140, r.width) + "px";
    let fini = false;
    const finir = (garder) => { if (fini) return; fini = true; const t = inp.value.trim(); inp.remove();
      if (garder && t && t !== it.titre) { it.titre = t.slice(0, 60); ongl.__sig = ""; majOnglets(); P.sauver(k); } };
    inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finir(true); else if (e.key === "Escape") finir(false); });
    inp.addEventListener("blur", () => finir(true));
    inp.addEventListener("pointerdown", (e) => e.stopPropagation());
    setTimeout(() => { try { inp.select(); } catch (e) {} }, 0);
  }
  K.renommerIntercalaire = (iid, t) => { const it = inters().find((x) => x.id === iid); if (!it || !t) return false; it.titre = String(t).slice(0, 60); ongl.__sig = ""; majOnglets(); P.sauver(k); return true; };
  K.onglets = () => (ongl.hidden ? [] : [...ongl.querySelectorAll("button[data-inter]")].map((b) => ({ id: b.dataset.inter, titre: b.textContent, courant: b.classList.contains("courant"), rect: b.getBoundingClientRect().toJSON() })));
  // branchements de js/intercalaires.js (menu d'un onglet, ranger une page) : changer la liste puis tout remettre en ordre
  K.intercalaires = () => inters().map((i) => ({ id: i.id, titre: i.titre }));
  K.pageVue = (i) => (k ? pages()[i] || null : null);
  K.changerInter = function (fn) {
    if (!ouvert || anime || !k) return false;
    if (docOuv && !K.refermerPartition(true)) return false;
    poserTout(); if (!Array.isArray(k.intercalaires)) k.intercalaires = [];
    const vue = pages(), cour = vue[Math.min(vue.length - 1, double ? 2 * s : s)];
    if (fn(k, k.intercalaires) === false) return false;
    regrouper(); touche(); ongl.__sig = "";
    const i = cour ? indexDe(cour) : -1; if (i >= 0) s = double ? Math.ceil(i / 2) : i;   // on reste sur la même page
    s = U.borne(s, 0, maxS());
    if (!fouille.hidden) construire(); else majStatiques();
    B.majClasseur(kv); P.sauver(k); S.jouer("feuille");
    return true;
  };
  K.renommerOnglet = (iid) => renommerOnglet(iid);
  ongl.addEventListener("pointerdown", (e) => e.stopPropagation());
  ongl.addEventListener("click", (e) => { const b = e.target.closest("button[data-inter]"); if (!b) return; e.stopPropagation(); if (b.dataset.inter === "+") K.ajouterIntercalaire(); else K.intercalaire(b.dataset.inter); });
  ongl.addEventListener("dblclick", (e) => { const b = e.target.closest("button[data-inter]"); if (b && b.dataset.inter !== "+") { e.stopPropagation(); renommerOnglet(b.dataset.inter); } });

  // ---------- 06/12 : une partition repliée est une vraie liasse, et l'ouvrir se voit ----------
  // La liasse : des feuilles qui dépassent sous la couverture, une pince, « 14 pages ». Décor seulement (pointer-events: none).
  const liasses = [0, 1].map((i) => {
    const e = U.el("div", "liasse " + (i ? "d" : "g"), livre); e.hidden = true;
    e.innerHTML = '<i class="f f3"></i><i class="f f2"></i><i class="f f1"></i><i class="pince"></i><span class="nb"></span>';
    return e;
  });
  function majLiasses() {
    const vues = pagesVues();
    liasses.forEach((e, i) => {
      const pg = k && !docOuv && !vols.length && (i || double) ? vues[i] : null, g = pg ? RP.bloc(k, pg) : [];
      const n = g.length > 1 ? g.length : 0;
      e.hidden = !n; (i ? stD : stG).classList.toggle("paquet", !!n);
      if (!n) return;
      e.dataset.n = String(Math.min(3, n - 1)); e.querySelector(".nb").textContent = n + " pages";
      for (const p of g.slice(0, 5)) if (!T.urlPrete(p)) T.urlPage(p);   // prêtes pour l'éventail
    });
  }
  // Le passage : l'ancien lieu s'efface, le nouveau arrive ; les feuilles volent en éventail entre les deux.
  const moinsDeMouvement = () => !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const envol = U.el("div", "envol", el); envol.hidden = true;
  function photoAvant(cote, liste) {                        // à prendre AVANT de changer de vue
    const vues = pagesVues(); if (cote < 0) cote = vues[1] ? 1 : 0;
    const pgs = liste.filter(Boolean).slice(0, 5), src = pgs.map((p) => { const j = vues.indexOf(p); return j >= 0 ? j : cote; });
    const clone = livre.cloneNode(true); clone.classList.add("ancien");
    for (const j of new Set(src)) {                         // dans l'ancien lieu, les pages qui s'envolent ne sont plus là
      const c = j ? "d" : "g", p = clone.querySelector(".page.statique." + (j ? "droite" : "gauche")), l = clone.querySelector(".liasse." + c);
      if (p) p.style.visibility = "hidden"; if (l) l.hidden = true;
    }
    return { clone, pgs, src, vus: pgs.map((p) => vues.includes(p)) };
  }
  function passage(av, ouvre, dest) {
    if (!av || !ouvert) return;
    const doux = moinsDeMouvement(), clone = av.clone;
    if (dest === undefined || dest < 0) dest = pagesVues().indexOf(av.pgs[0]);
    if (!double || dest < 0) dest = 1;
    anime = true; bouge(true); majBascules();
    scene.insertBefore(clone, livre);                      // l'ancien lieu reste dessous : jamais de trou sur le bureau
    envol.textContent = ""; envol.hidden = doux;
    const fs = doux ? [] : av.pgs.map((pg, i) => { const e = U.el("div", "fantome-page", envol); fond(e, pg); e.style.zIndex = String(10 - i); return e; });
    const dir = dest === 1 ? -1 : 1, X = (j) => bx + j * pw;
    const poser = (t) => {
      const a = U.borne((t - 0.55) / 0.35, 0, 1), b = U.borne((t - 0.12) / 0.55, 0, 1), da = U.douce(a), db = U.douce(b);
      clone.style.opacity = (1 - da).toFixed(3); livre.style.opacity = db.toFixed(3);
      if (doux) return;
      // entrer = on plonge dedans (l'ancien grandit et s'efface, le nouveau arrive d'un peu plus petit) ; sortir = l'inverse
      clone.style.transform = `scale(${(ouvre ? 1 + 0.06 * da : 1 - 0.05 * da).toFixed(4)})`;
      livre.style.transform = `scale(${(ouvre ? 0.94 + 0.06 * db : 1.06 - 0.06 * db).toFixed(4)})`;
      const e = U.douce2(t), L = Math.sin(Math.PI * t), A = Math.sin(Math.PI * Math.min(1, t * 1.08));
      fs.forEach((f, i) => {
        const x = U.melange(X(av.src[i]), X(dest), e) + dir * A * i * pw * 0.075, r = dir * A * (i * 2.4 - 0.8);
        f.style.transform = `translate3d(${x.toFixed(1)}px,${(by - 14 * L).toFixed(1)}px,0) rotate(${r.toFixed(2)}deg) scale(${(1 + 0.03 * L).toFixed(4)})`;
        // en refermant, la couverture (pas forcément à l'écran) se pose sur le dessus en chemin
        if (!av.vus[i]) f.style.opacity = i === 0 && !ouvre ? U.douce(U.borne((t - 0.15) / 0.4, 0, 1)).toFixed(3) : t > 0.02 ? "1" : "0";
      });
      envol.style.setProperty("--ombre", (0.35 + 0.25 * L).toFixed(3));
    };
    el.classList.add(ouvre ? "entre-doc" : "sort-doc");
    poser(0);
    U.anim(doux ? 220 : ouvre ? 520 : 460, poser, () => {
      clone.remove(); envol.textContent = ""; envol.hidden = true;
      livre.style.opacity = ""; livre.style.transform = "";
      el.classList.remove("entre-doc", "sort-doc");
      anime = false; bouge(false);
      if (ouvert) majBascules();
    });
  }

  // ---------- les pages et les feuillets ----------
  const nb = () => pages().length;
  const nF = () => (double ? Math.ceil(nb() / 2) : nb());
  const maxS = () => (double ? Math.floor(nb() / 2) : Math.max(0, nb() - 1));
  const recto = (j) => (double ? pages()[2 * j] : pages()[j]) || null;
  const verso = (j) => (double ? pages()[2 * j + 1] || null : null);
  function mesurer() {
    const W = innerWidth, H = innerHeight, haut = 58;
    double = W > H;
    pw = Math.floor(double ? Math.min((W - 96) / 2, (H - haut - 46) / 1.4143) : Math.min(W - 26, (H - haut - 34) / 1.4143));
    ph = Math.round(pw * 1.4143);
    bx = Math.round(double ? W / 2 - pw : (W - pw) / 2 - pw);       // téléphone : même livre, la moitié gauche hors de l'écran
    by = Math.round(haut + (H - haut - ph) / 2);
    livre.style.left = bx + "px"; livre.style.top = by + "px"; livre.style.width = 2 * pw + "px"; livre.style.height = ph + "px";
    el.style.setProperty("--pw", pw + "px"); el.style.setProperty("--ph", ph + "px");
    el.classList.toggle("simple", !double);
    for (const f of reserve) f.el.remove();
    reserve = [];
  }
  // met l'image d'une page en fond d'un élément (sans clignoter si elle n'est pas encore prête)
  function fond(e, pg, garder) {
    const cle = pg ? pg.id + ":" + (pg.v || 0) + (pg.voirPropre ? "p" : "") : "";
    if (e.__cle === cle) return;
    e.__cle = cle;
    e.classList.toggle("vide", !pg);
    if (!pg) { e.style.backgroundImage = ""; return; }
    const u = T.urlPrete(pg);
    if (u) { e.style.backgroundImage = `url(${u})`; return; }
    if (!garder) e.style.backgroundImage = "";
    T.urlPage(pg).then((url) => { if (e.__cle === cle) e.style.backgroundImage = `url(${url})`; });
  }
  function precharger() {
    const i0 = double ? 2 * s : s;
    for (let i = Math.max(0, i0 - 5); i < Math.min(nb(), i0 + 7); i++) {
      const pg = pages()[i];
      if (!T.urlPrete(pg)) T.urlPage(pg).then((u) => { const im = new Image(); im.src = u; if (im.decode) im.decode().catch(() => {}); });
    }
  }
  function majStatiques() {
    let lo = s, hi = s;
    if (vols.length) { lo = Math.min.apply(null, vols.map((f) => f.j)); hi = Math.max.apply(null, vols.map((f) => f.j)) + 1; }
    fond(stG, double && lo > 0 ? verso(lo - 1) : null, true);
    fond(stD, hi < nF() ? recto(hi) : null, true);
    trG.style.width = U.borne(lo * 1.3, 0, 10).toFixed(1) + "px"; trD.style.width = U.borne((nF() - hi) * 1.3, 0, 10).toFixed(1) + "px";
    const n = nb();
    conseil.hidden = n > 0;
    if (!n) conseil.textContent = enDevoirs() ? "Aucun devoir. Touche + pour en ajouter un." : "Classeur vide. Touche + pour ajouter une page.";
    if (!n) compte.textContent = enDevoirs() ? "aucun devoir" : "vide";
    else if (!double) compte.textContent = (s + 1) + " / " + n;
    else { const a = 2 * s, b = Math.min(n, 2 * s + 1); compte.textContent = (a < 1 ? "1" : b > a ? a + " – " + b : String(a)) + " / " + n; }
    q('[data-action="avant"]').disabled = s <= 0; q('[data-action="apres"]').disabled = s >= maxS();
    vues0 = signature();
    pgVue0 = pages()[Math.min(n - 1, double ? 2 * s : s)] || null; nbDoc0 = k ? k.pages.filter((p) => p.doc).length : 0;
    majBascules(); majOnglets(); majNav();
  }

  // ---------- une photo dans le classeur : « Original / Au propre » sous la page, sans l'ouvrir ----------
  const ICONES = { original: "M4 7h3l1.5-2h7L17 7h3v12H4zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z", propre: "M5 19L16 8M14 6l4 4M18 3v3M16.5 4.5h3M7 4v2M6 5h2M20 13v2M19 14h2" };
  const basc = [0, 1].map((i) => {
    const e = U.el("div", "bascule", el); e.hidden = true; U.el("i", "glisse", e);
    for (const [voir, nom] of [["original", "Original"], ["propre", "Au propre"]]) {
      const b = U.el("button", "", e); b.dataset.voir = voir; b.title = (voir === "propre" ? "Voir la feuille au propre" : "Voir la photo d'origine") + " (P)";
      b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ICONES[voir]}"/></svg>`;
      U.el("span", "", b).textContent = nom;
    }
    const x = { el: e, pg: null };
    e.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (b && x.pg) basculerPage(x.pg, b.dataset.voir === "propre"); });
    return x;
  });
  // une page qui s'ouvre (30/11 : la vidéo) a son bouton sous la page, à la place de « Original / Au propre »
  const quoiOuvre = (pg) => {
    const n = docOuv || !k ? 1 : RP.bloc(k, pg).length;
    if (n > 1) return { icone: "M4 5h7v14H4zM13 5h7v14h-7z", nom: "Ouvrir · " + n + " pages", faire: (i) => K.ouvrirPartition(i) };
    return C.video && C.video.estVideo(pg) ? { icone: "M8 5l11 7-11 7z", nom: "Lire la vidéo", faire: (i) => ouvrirPage(i) } : null;
  };
  const ouvr = [0, 1].map((i) => {
    const e = U.el("button", "ouvre-page", el); e.type = "button"; e.hidden = true;
    e.innerHTML = '<svg viewBox="0 0 24 24"><path d=""/></svg><span></span>';
    const x = { el: e, q: null };
    e.addEventListener("click", () => { const j = indexVu(i); if (x.q && j >= 0 && !anime && !arr && !enVol) x.q.faire(j); });
    return x;
  });
  K.boutonsOuvrir = () => ouvr.map((o) => (o.el.hidden ? null : { texte: o.el.textContent, rect: o.el.getBoundingClientRect().toJSON() }));
  let bascOccupe = false;
  const pagesVues = () => (k ? [double && s > 0 ? verso(s - 1) : null, s < nF() ? recto(s) : null] : [null, null]);
  function majBascules() {
    const vues = pagesVues(), libre = ouvert && !anime && !vols.length && fouille.hidden;
    basc.forEach((b, i) => {
      const pg = libre ? vues[i] : null, q = pg ? quoiOuvre(pg) : null, photo = !!(pg && pg.image && !q && !(k && k.livre)), o = ouvr[i];   // un livre : pas de « Original / Au propre »
      o.q = q; o.el.hidden = !q;
      if (q) {
        o.el.querySelector("path").setAttribute("d", q.icone); o.el.querySelector("span").textContent = q.nom; o.el.title = q.nom;
        o.el.style.left = Math.round(bx + (i ? 1.5 : 0.5) * pw) + "px"; o.el.style.top = Math.round(by + ph - 8) + "px";
      }
      b.pg = photo ? pg : null; b.el.hidden = !photo;
      if (!photo) return;
      const pr = !!(pg.voirPropre && pg.propre);
      b.el.classList.toggle("propre", pr);
      for (const bt of b.el.querySelectorAll("button")) bt.setAttribute("aria-pressed", String((bt.dataset.voir === "propre") === pr));
      b.el.style.left = Math.round(bx + (i ? 1.5 : 0.5) * pw) + "px"; b.el.style.top = Math.round(by + ph - 8) + "px";
    });
    majLiasses();
    majPastilles();
  }
  async function basculerPage(pg, veut) {
    if (!ouvert || anime || bascOccupe || !pg || !pg.image || !C.propre) return;
    const est = !!(pg.voirPropre && pg.propre);
    if (veut === undefined) veut = !est;
    if (veut === est) return;
    bascOccupe = true;
    try {
      if (veut) { if (!C.propre.estPhoto(pg.propre)) pg.propre = { v: 2, n: 0, scan: true }; await C.propre.preparer(pg); }
      pg.voirPropre = veut; pg.v = (pg.v || 0) + 1;
      S.jouer("magie"); P.sauver(k); majBascules();
      await T.urlPage(pg);
    } catch (e) { console.error(e); }
    bascOccupe = false;
    if (ouvert && k) majStatiques();
  }
  // la touche P : la page de droite d'abord ; deux photos côte à côte changent ensemble
  K.basculerPropre = function () {
    const v = pagesVues().filter((pg) => pg && pg.image && !quoiOuvre(pg)).reverse(); if (!v.length || !fouille.hidden || vols.length) return false;
    const veut = !(v[0].voirPropre && v[0].propre);
    (async () => { for (const pg of v) await basculerPage(pg, veut); })();
    return true;
  };
  K.bascules = () => basc.map((b) => (b.el.hidden ? null : { voit: b.el.classList.contains("propre") ? "propre" : "original", rect: b.el.getBoundingClientRect().toJSON() }));

  // ---------- enlever une page : la pastille « Sortir / Jeter » au coin de la page, ou on l'attrape et on la tire dehors ----------
  const elCorb = document.getElementById("corbeille");
  const IC_P = { sortir: "M12 4v11M7 10l5 5 5-5M4 20h16", jeter: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" };
  let choix = 1, arr = null, enVol = 0, vues0 = "", pgVue0 = null, nbDoc0 = 0;
  // la page visible d'un côté (0 = gauche, 1 = droite) : son rang dans le classeur, ou -1
  const indexVu = (c) => { if (!k) return -1; const j = double ? (c ? 2 * s : 2 * s - 1) : (c ? s : -1); return j >= 0 && j < nb() ? j : -1; };
  const centre = (i) => ({ x: bx + (double && i % 2 === 1 ? 0.5 : 1.5) * pw, y: by + ph / 2 });
  const signature = () => (k ? k.pages.map((pg) => pg.id + ":" + (pg.v || 0) + (pg.devoir ? "d" : "") + (pg.inter ? "@" + pg.inter : "") + (pg.doc ? "#" + pg.doc.id + ":" + pg.doc.n + ":" + pg.doc.titre : "")).join(",") + "|" + k.nom + "|" + (k.devoirs ? (enDevoirs() ? "D" : "C") : "") + "|" + (Array.isArray(k.intercalaires) ? k.intercalaires.map((i) => i.id + ":" + i.titre).join(",") : "") : "");
  // un petit rond « ⋯ » discret au coin de la page ; il ouvre un mini-menu Sortir / Jeter / Ranger (le geste de tirer la page reste le moyen rapide)
  const IC_R = "M4 4h6v7H4zM14 4h6v7h-6zM4 14h6v6H4zM14 14h6v6h-6z";
  const IC_PART = "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z";   // une double croche
  // 26/11 « Lire comme partition » : une photo de partition rangée comme page simple devient une page Partition SUR PLACE
  // (l'hôte PC lance cartable.py partition-depuis par le pont « apprendre », marqueur dans un faux MusicXML ; main.js inchangé)
  const lisible = (pg) => !!(pg && pg.image && !(C.partition && C.partition.estPartition(pg)));
  K.lirePartition = function (i) {
    const pg = k && pages()[i];
    if (!pg) return false;
    if (!lisible(pg)) { C.dire(pg.image ? "C'est déjà une partition jouable." : "Seule une photo de partition peut être lue."); return false; }
    const h = window.cartableHote, id = (P.idNoyau && P.idNoyau(pg.id)) || pg.id;
    if (!h || !h.partitionApprendre || !/^[a-z0-9]{4,20}-[a-z0-9]{4,40}$/.test(String(id))) {
      C.dire("La lecture des partitions se fait sur le PC : dis à Nova « lis " + (pg.titre ? "« " + pg.titre + " »" : "cette page") + " comme partition »."); return false;
    }
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="3.1"><!-- cartable-lire-partition id=' + id + ' --><!-- ordre du bouton « Lire comme partition » du Cartable, pas une vraie partition --></score-partwise>\n';
    C.dire("Je lis la partition… elle deviendra jouable ici dans une minute environ.");
    h.partitionApprendre(xml, "lire-partition-" + id).then((r) => { if (!r || r.ok === false) C.dire("Je ne peux pas la lire ici (Nova introuvable sur ce PC)."); }, () => C.dire("Je ne peux pas la lire ici."));
    return true;
  };
  const past = [0, 1].map((c) => {
    const e = U.el("div", "pastille", el); e.hidden = true;
    const plus = U.el("button", "plus", e); plus.title = "Options de la page"; plus.setAttribute("aria-label", "Options de la page"); plus.setAttribute("aria-haspopup", "menu");
    plus.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg>`;
    // 10/12 un petit rond « ♪ » à côté du « ⋯ », sur une photo de partition PAS encore écoutable : un toucher = la (re)lire
    // (sa MusicXML source d'abord, notes exactes ; sinon lecture de la photo), même chemin que « Lire comme partition »
    const ecou = U.el("button", "ecou", e); ecou.title = "Rendre cette partition écoutable"; ecou.setAttribute("aria-label", "Rendre cette partition écoutable"); ecou.hidden = true;
    ecou.innerHTML = `<svg viewBox="0 0 24 24"><path d="${IC_PART}"/></svg>`;
    const menu = U.el("div", "menu-page", e); menu.setAttribute("role", "menu");
    for (const [quoi, nom, aide, ic] of [["sortir", "Sortir", "Sortir sur le bureau", IC_P.sortir], ["jeter", "Jeter", "Jeter à la corbeille (Suppr)", IC_P.jeter], ["ranger", "Ranger, trier", "Ranger et trier les pages (Espace)", IC_R], ["inter", "Intercalaire…", "Mettre cette page dans un intercalaire", "M5 4h11v16H5z M16 7h4v5h-4"],
      ["partition", "Lire comme partition", "Photo de partition : en faire une page Partition jouable, à la même place", IC_PART]]) {
      const b = U.el("button", "", menu); b.dataset.quoi = quoi; b.title = aide; b.setAttribute("aria-label", aide); b.setAttribute("role", "menuitem");
      b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ic}"/></svg>`;
      U.el("span", "", b).textContent = nom;
    }
    const x = { el: e, i: -1, ouvert: false };
    e.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    e.addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b || x.i < 0) return;
      choix = c;
      if (b === ecou) { fermerMenus(); K.lirePartition(x.i); return; }
      if (b === plus) { const o = !x.ouvert; fermerMenus(); x.ouvert = o; e.classList.toggle("ouvert", o); S.jouer("pose", 0.35); return; }
      fermerMenus();
      if (b.dataset.quoi === "jeter") K.jeterPage(x.i); else if (b.dataset.quoi === "sortir") K.sortirPage(x.i); else if (b.dataset.quoi === "partition") K.lirePartition(x.i); else if (b.dataset.quoi === "inter") C.intercalaires.menuPage(x.i, plus); else K.fouiller();
    });
    e.addEventListener("pointerenter", () => choisir(c));
    return x;
  });
  function fermerMenus() { for (const p of past) { p.ouvert = false; p.el.classList.remove("ouvert"); } }
  // on touche ailleurs : le menu se referme
  addEventListener("pointerdown", (e) => { if (past.some((p) => p.ouvert) && !(e.target.closest && e.target.closest(".pastille"))) fermerMenus(); }, true);
  K.menuPage = function (c, veut) {                           // pour les essais : ouvre / ferme le menu « ⋯ » d'un côté
    const p = past[c === undefined ? choix : c]; if (!p || p.el.hidden) return false;
    const o = veut === undefined ? !p.ouvert : !!veut; fermerMenus(); p.ouvert = o; p.el.classList.toggle("ouvert", o); return true;
  };
  function choisir(c) { if (c === choix || indexVu(c) < 0) return; choix = c; majPastilles(); }
  function majPastilles() {
    const libre = ouvert && !anime && !vols.length && fouille.hidden && !arr;
    if (indexVu(choix) < 0) choix = indexVu(1) >= 0 ? 1 : 0;
    past.forEach((p, c) => {
      const j = libre ? indexVu(c) : -1;
      if (j !== p.i) { p.ouvert = false; p.el.classList.remove("ouvert"); }   // la page a changé (tournée, sortie) : menu refermé
      p.i = j; p.el.hidden = j < 0 || !!(k && k.livre);          // un livre : pas de menu « Sortir / Jeter / Ranger »
      if (j < 0) return;
      const bp = p.el.querySelector('button[data-quoi="partition"]'); if (bp) bp.hidden = !lisible(pages()[j]);
      const be = p.el.querySelector('button.ecou'); if (be) be.hidden = !lisible(pages()[j]) || !!(C.ecoute && C.ecoute.estEcoutable(pages()[j]));
      const bi = p.el.querySelector('button[data-quoi="inter"]'); if (bi) bi.hidden = !!docOuv;
      const photo = !!pages()[j].image, enHaut = !double || (photo && pw < 470);       // téléphone (une seule page) : en haut, loin des messages et de la pastille photo
      p.el.classList.toggle("a-gauche", !c); p.el.classList.toggle("en-haut", enHaut);
      p.el.classList.toggle("choisie", c === choix && indexVu(1 - c) >= 0);
      p.el.style.left = Math.round(c ? bx + 2 * pw - 8 : bx + 8) + "px"; p.el.style.top = Math.round(enHaut ? by + 8 : by + ph - 8) + "px";
    });
  }
  // la page décollée : une copie qui suit le doigt, ou qui s'envole
  function poserF(a) {
    a.el.style.transform = `translate3d(${(a.x - pw / 2).toFixed(1)}px,${(a.y - ph / 2).toFixed(1)}px,0) rotate(${a.r.toFixed(2)}deg) scale(${a.ech.toFixed(4)})`;
    a.el.style.opacity = a.op.toFixed(3);
  }
  function fantome(pg, i) {
    const e = U.el("div", "arrache", el), c = centre(i);
    e.style.width = pw + "px"; e.style.height = ph + "px"; fond(e, pg);
    const a = { el: e, pg, i, gauche: double && i % 2 === 1, x: c.x, y: c.y, ech: 1, r: 0, op: 1 };
    poserF(a);
    return a;
  }
  // on attrape la page : elle se décolle et suit le doigt ; la corbeille se montre
  function saisirPage(i, x, y) {
    if (arr || enVol || !fouille.hidden) return false;
    poserTout();
    const pg = pages()[i]; if (!pg) return false;
    const a = arr = fantome(pg, i);
    a.gx = x - a.x; a.gy = y - a.y; a.px = x; a.py = y; a.x0 = x; a.y0 = y;
    a.m = new U.Ressort(0, 190, 21); a.m.c = 1; a.inc = new U.Ressort(0, 130, 15); a.vit = new U.Vitesse(); a.vit.noter(x, y);
    (a.gauche ? stG : stD).classList.add("otee"); a.el.classList.add("tenue");
    document.body.classList.add("porte", "corb-haut");
    S.jouer("prise"); majBascules();
    U.boucle.ajouter(pasArr);
    return true;
  }
  function pasArr(dt) {
    const a = arr; if (!a || a.fini || a.retour) return false;
    a.m.pas(dt); a.inc.pas(dt);
    const m = U.borne(a.m.v, 0, 1.15);
    if (a.vue) {                                              // le bureau la porte déjà : la copie suit, le temps que le classeur se referme
      const v = a.vue, o = a.pg;
      if (!ouvert || B.vue(o.id) !== v || v.vol) { finFantome(); return false; }
      const c = B.ecran(o.x, o.y), z = B.cam.z;
      a.x = c.x + a.ox * (1 - m); a.y = c.y + a.oy * (1 - m);
      a.ech = U.melange(a.e0, Math.max(v.l * z / pw, v.h * z / ph) * 1.07, m); a.r = U.melange(a.r0, v.inc.v + (o.r || 0), U.borne(m, 0, 1));
    } else {
      a.inc.c = U.borne(a.vit.lire().x * 0.011, -12, 12);
      a.x = a.px - a.gx; a.y = a.py - a.gy; a.ech = 1 - 0.06 * m; a.r = a.inc.v;
    }
    poserF(a);
  }
  function suivreArr(e) {
    const a = arr; if (!a || a.vue || a.retour) return;
    a.px = e.clientX; a.py = e.clientY; a.vit.noter(a.px, a.py);
    // 30/11 : seule la distance vers le HAUT ou le BAS compte ; partir de côté ne détache jamais
    const dy = Math.abs(a.py - a.y0), hors = a.py < by - 10 || a.py > by + ph + 24;
    if (dy > Math.max(150, 0.32 * ph) || (hors && dy > 110)) arracher(e);
  }
  // elle sort du classeur : le classeur se referme vite, et le bureau prend la page sous le doigt (inertie, corbeille, autre classeur)
  function arracher(e) {
    const a = arr, pg = a.pg, cl = k, d = P.donnees(), i = cl.pages.indexOf(pg);
    if (i < 0 || refuse(pg)) return reposer();
    cl.pages.splice(i, 1); d.objets.push(pg); touche(); if (docOuv) quitterDoc();
    s = U.borne(s, 0, maxS()); cl.s = s; pg.r = (Math.random() - 0.5) * 7;
    stG.classList.remove("otee"); stD.classList.remove("otee");
    try { scene.releasePointerCapture(e.pointerId); } catch (x) { /* pointeur d'essai */ }
    ptr = null;
    a.ox = a.x - e.clientX; a.oy = a.y - e.clientY; a.e0 = a.ech; a.r0 = a.r; a.m.poser(0); a.m.c = 1;
    a.vue = B.sortirSousLeDoigt(pg, e); B.cacher(a.vue, true);
    majStatiques(); B.majClasseur(kv); P.sauver();
    S.jouer("feuille");
    C.dire(`Page sortie de « ${cl.nom} »`, { libelle: "Annuler", action() { remettre(pg, cl, i); } });
    fermer(270);
  }
  // lâchée dans le classeur : elle retourne à sa place
  function reposer() {
    const a = arr; if (!a || a.retour || a.vue) return;
    a.retour = true;
    const c = centre(a.i), x0 = a.x, y0 = a.y, e0 = a.ech, r0 = a.r;
    document.body.classList.remove("porte", "corb-haut"); a.el.classList.remove("tenue");
    U.anim(210, (t) => { const d = U.douce2(t); a.x = U.melange(x0, c.x, d); a.y = U.melange(y0, c.y, d); a.ech = U.melange(e0, 1, d); a.r = r0 * (1 - d); poserF(a); }, () => { finFantome(); S.jouer("pose", 0.6); });
  }
  function finFantome() {
    const a = arr; if (!a) return;
    arr = null; a.fini = true; a.el.remove();
    stG.classList.remove("otee"); stD.classList.remove("otee");
    document.body.classList.remove("corb-haut");
    if (a.vue) B.cacher(a.vue, false);
    if (ouvert && !anime) majBascules();
  }
  // retire la page du classeur ouvert et rend sa copie, prête à s'envoler
  function retirer(i) {
    if (!ouvert || anime || arr || enVol || !fouille.hidden || ptr) return null;
    poserTout();
    const pg = pages()[i]; if (!pg || refuse(pg)) return null;
    const a = fantome(pg, i), ri = k.pages.indexOf(pg);
    k.pages.splice(ri, 1); touche(); a.ri = ri; verifierDoc(); s = U.borne(s, 0, maxS()); noter(); majSections();
    majStatiques(); B.majClasseur(kv); precharger();
    return a;
  }
  // « Annuler » : la page retrouve sa place dans le classeur
  function remettre(pg, cl, i) {
    const d = P.donnees();
    if (d.objets.indexOf(cl) < 0 || cl.pages.indexOf(pg) >= 0) return false;
    const j = d.objets.indexOf(pg), c = d.corbeille.indexOf(pg);
    if (j < 0 && c < 0) return false;                         // elle est déjà rangée ailleurs
    if (j >= 0) { d.objets.splice(j, 1); B.retirer(pg.id); } else d.corbeille.splice(c, 1);
    i = Math.min(i, cl.pages.length); cl.pages.splice(i, 0, pg); touche();
    const v = B.vue(cl.id); if (v) { B.majClasseur(v); if (!(ouvert && k === cl)) B.sursaut(v); }
    S.jouer("range"); P.sauver();
    if (ouvert && k === cl && !anime) { if (!fouille.hidden) construire(); else { const vi = indexDe(pg); if (vi >= 0) sauter(placeDe(vi)); else { s = U.borne(s, 0, maxS()); majStatiques(); } } }
    return true;
  }
  // bouton « Sortir » : la page quitte le classeur (qui reste ouvert) et se pose sur le bureau, à côté
  K.sortirPage = function (i) {
    if (i === undefined) i = indexVu(choix);
    const cl = k, d = P.donnees(), a = retirer(i); if (!a) return false;
    const pg = a.pg, sens = a.gauche ? -1 : 1;
    pg.x = U.borne(cl.x + 190 + Math.random() * 50, 100, B.ML - 100); pg.y = U.borne(cl.y + (Math.random() - 0.5) * 120, 120, B.MH - 120); pg.r = (Math.random() - 0.5) * 12; pg.z = 0;
    d.objets.push(pg); B.ajouter(pg); P.sauver();
    S.jouer("feuille"); enVol++;
    const x0 = a.x, y0 = a.y, dx = sens * Math.min(pw * 0.8, 300);
    U.anim(430, (t) => {
      const e = U.douce(t);
      a.x = x0 + dx * e; a.y = y0 + ph * 0.16 * e - Math.sin(Math.PI * t) * 46; a.ech = U.melange(1, 0.4, e); a.r = sens * 16 * e; a.op = 1 - t * t * t;
      poserF(a);
    }, () => { a.el.remove(); enVol--; S.jouer("pose", 0.7); if (ouvert) majBascules(); });
    C.dire("Page sortie sur le bureau", { libelle: "Annuler", action() { remettre(pg, cl, a.ri); } });
    return true;
  };
  // bouton « Jeter » ou touche Suppr : la page file dans la corbeille (rien n'est détruit)
  K.jeterPage = function (i) {
    if (i === undefined) i = indexVu(choix);
    const cl = k, d = P.donnees(), a = retirer(i); if (!a) return false;
    const pg = a.pg;
    d.corbeille.push(pg); P.sauver();
    S.jouer("prise"); enVol++;
    document.body.classList.add("porte", "corb-haut");
    const x0 = a.x, y0 = a.y, cx = innerWidth / 2, cy = elCorb.offsetTop + elCorb.offsetHeight / 2, r1 = (a.gauche ? 1 : -1) * 9;
    U.anim(400, (t) => {
      const e = U.douce2(t);
      a.x = U.melange(x0, cx, e); a.y = U.melange(y0, cy, e) - Math.sin(Math.PI * t) * 18; a.ech = U.melange(1, 0.1, e); a.r = r1 * e; a.op = 1 - t * t * t * t;
      if (t > 0.5) elCorb.classList.add("chaud");
      poserF(a);
    }, () => {
      a.el.remove(); enVol--; S.jouer("feuille");
      setTimeout(() => { if (enVol || arr || B.occupe()) return; elCorb.classList.remove("chaud"); document.body.classList.remove("porte", "corb-haut"); }, 260);
      if (ouvert) majBascules();
    });
    C.dire(pg.type === "photo" || pg.image ? "Photo jetée" : "Feuille jetée", { libelle: "Annuler", duree: 7000, action() { remettre(pg, cl, a.ri); } });
    return true;
  };
  // le classeur ouvert a changé ailleurs (Nova, un autre appareil) : on montre tout de suite ses vraies pages
  K.rafraichir = function () {
    if (!ouvert || !k || anime || ptr || arr || pf) return false;
    if (P.donnees().objets.indexOf(k) < 0) { if (!fouille.hidden) fermerFouille(); docOuv = null; touche(); majDoc(); K.fermer(); return true; }
    if (signature() === vues0) return false;
    const cour = pgVue0, nd = nbDoc0;                        // à lire AVANT poserTout (il refait majStatiques)
    poserTout(); regrouper(); touche(); ongl.__sig = ""; verifierDoc(); majDoc();
    if (cour && (k.pages.filter((p) => p.doc).length !== nd || !pages().includes(cour))) { const i = indexDe(cour); if (i >= 0) s = placeDe(i); }
    s = U.borne(s, 0, maxS()); if (!enDevoirs()) noter();
    if (document.activeElement !== titre) titre.value = k.nom;
    couvNom.textContent = k.nom;
    majStatiques(); precharger(); majSections();
    if (!fouille.hidden) construire();
    return true;
  };
  K.pastilles = () => past.map((p) => (p.el.hidden ? null : { i: p.i, choisie: p.el.classList.contains("choisie"), ouvert: p.ouvert, rect: p.el.getBoundingClientRect().toJSON() }));

  function creerFeuillet() {
    const e = U.el("div", "feuillet", livre), f = { el: e, j: 0, p: new U.Ressort(0, 140, 22), bandes: [], retard: 0, tenu: false };
    const w = pw / N;
    for (let i = 0; i < N; i++) {
      const b = U.el("div", "bande", e); b.style.width = (w + 0.6).toFixed(2) + "px";
      const r = U.el("div", "face recto", b), v = U.el("div", "face verso", b);
      r.style.backgroundSize = v.style.backgroundSize = `${pw}px ${ph}px`;
      r.style.backgroundPosition = `${(-i * w).toFixed(2)}px 0`; v.style.backgroundPosition = `${(-((N - 1 - i) * w - 0.6)).toFixed(2)}px 0`;
      f.bandes.push({ b, r, v, or: U.el("i", "", r), ov: U.el("i", "", v) });
    }
    return f;
  }
  function prendre(j, depart) {
    let f = vols.find((x) => x.j === j);
    if (f) return f;
    f = reserve.pop() || creerFeuillet();
    f.j = j; f.p.k = 140; f.p.a = 22; f.p.poser(depart); f.retard = 0; f.tenu = false;
    const r = recto(j), v = verso(j);
    for (const b of f.bandes) { fond(b.r, r); fond(b.v, v); }
    f.el.style.display = "";
    vols.push(f); dessiner(f);
    return f;
  }
  // la page se courbe : le bord qu'on tire est en avance, la reliure retient
  function dessiner(f) {
    const p = U.borne(f.p.v, 0, 1), w = pw / N, courbe = 55 * Math.sin(Math.PI * p);
    const a0 = -180 * p + courbe / 2, d = -courbe / (N - 1);
    let x = 0, z = 0.8;
    for (let i = 0; i < N; i++) {
      const a = a0 + i * d, rad = a * Math.PI / 180, b = f.bandes[i], om = Math.abs(Math.sin(rad));
      b.b.style.transform = `translate3d(${x.toFixed(2)}px,0,${z.toFixed(2)}px) rotateY(${a.toFixed(2)}deg)`;
      b.or.style.opacity = (0.15 * om).toFixed(3); b.ov.style.opacity = (0.13 * om).toFixed(3);
      x += w * Math.cos(rad); z -= w * Math.sin(rad);
    }
  }
  function ranger(f) { vols.splice(vols.indexOf(f), 1); f.el.style.display = "none"; reserve.push(f); }
  function lancer() { if (!tourne) { tourne = true; U.boucle.ajouter(pas); } }
  function pas(dt) {
    vols.sort((a, b) => a.j - b.j);
    for (const f of vols) {
      if (f.retard > 0) { f.retard -= dt; continue; }
      f.p.pas(dt);
      if (f.p.v > 1) { f.p.v = 1; f.p.vit = Math.min(0, f.p.vit); } else if (f.p.v < 0) { f.p.v = 0; f.p.vit = Math.max(0, f.p.vit); }
    }
    for (let i = 1; i < vols.length; i++) {                  // deux feuillets ne se traversent jamais
      const a = vols[i - 1], b = vols[i];
      if (b.p.v > a.p.v - 0.014) { if (b.p.c >= 0.5 && !b.tenu) b.p.v = Math.max(0, a.p.v - 0.014); else a.p.v = Math.min(1, b.p.v + 0.014); }
    }
    let change = false;
    for (;;) {                                               // ils se posent dans l'ordre
      const g = vols[0], d = vols[vols.length - 1];
      const pose = (f) => f && !f.tenu && f.retard <= 0 && Math.abs(f.p.v - f.p.c) < 0.004 && Math.abs(f.p.vit) < 0.3;
      if (pose(g) && g.p.c === 1) ranger(g); else if (pose(d) && d.p.c === 0) ranger(d); else break;
      change = true;
    }
    let oG = 0, oD = 0;
    for (const f of vols) { dessiner(f); const p = U.borne(f.p.v, 0, 1), o = Math.sin(Math.PI * p); oD = Math.max(oD, o * (1 - p)); oG = Math.max(oG, o * p); }
    omD.style.opacity = (oD * 1.5).toFixed(3); omG.style.opacity = (oG * 1.5).toFixed(3);
    if (change) majStatiques();
    if (!vols.length) { tourne = false; return false; }
  }
  function poserTout() { for (const f of vols.slice()) ranger(f); omD.style.opacity = omG.style.opacity = 0; if (k) majStatiques(); }
  function aller(ns) {
    ns = U.borne(ns, 0, maxS());
    if (ns === s || anime) return;
    let i = 0;
    if (ns > s) for (let j = s; j < ns; j++) { const f = prendre(j, 0); f.p.c = 1; f.retard = f.p.v > 0 ? 0 : i++ * 0.07; }
    else for (let j = s - 1; j >= ns; j--) { const f = prendre(j, 1); f.p.c = 0; f.retard = f.p.v < 1 ? 0 : i++ * 0.07; }
    s = ns; noter();
    S.jouer("page"); majStatiques(); precharger(); lancer();
  }
  function sauter(ns) { poserTout(); s = U.borne(ns, 0, maxS()); noter(); majStatiques(); precharger(); }
  K.suivant = () => aller(s + 1);
  K.precedent = () => aller(s - 1);
  K.aller = aller;

  // ---------- ouvrir et refermer ----------
  // fluidité : la couverture choisie, réduite à la taille de l'écran et décodée d'avance (jamais une photo de 1400 px qui se décode pendant l'animation)
  const couvPretes = new Map();                            // url d'origine + taille -> url réduite et décodée
  const tailleCouv = () => {
    const W = innerWidth, H = innerHeight, d = W > H, dpr = Math.min(2, devicePixelRatio || 1);
    const p = Math.floor(d ? Math.min((W - 96) / 2, (H - 104) / 1.4143) : Math.min(W - 26, (H - 92) / 1.4143));
    return [Math.ceil((p + 16) * dpr), Math.ceil((p * 1.4143 + 28) * dpr)];
  };
  function preparerCouv(url) {
    if (!url) return Promise.resolve("");
    const [w, h] = tailleCouv(), cle = url + "|" + w + "x" + h;
    let x = couvPretes.get(cle);
    if (x) return x.p;
    x = { u: "" };
    x.p = (async () => {
      let u = url;
      try {                                                  // tout hors du fil principal : lecture, décodage, réduction, encodage
        let bm0, iw, ih;
        if (/^https?:/i.test(new URL(url, location.href).protocol)) { bm0 = await createImageBitmap(await (await fetch(url)).blob()); iw = bm0.width; ih = bm0.height; }
        else { bm0 = new Image(); bm0.decoding = "async"; bm0.src = url; await bm0.decode(); iw = bm0.naturalWidth; ih = bm0.naturalHeight; }   // blob:, data:, file:// (sans fetch : la CSP le bloque)
        const e = Math.max(w / iw, h / ih), rw = Math.round(iw * e), rh = Math.round(ih * e);
        if (e < 0.85) {
          const bm = await createImageBitmap(bm0, { resizeWidth: rw, resizeHeight: rh, resizeQuality: "high" });
          let bl;
          if (window.OffscreenCanvas) { const cv = new OffscreenCanvas(rw, rh); cv.getContext("2d").drawImage(bm, 0, 0); bl = await cv.convertToBlob({ type: "image/jpeg", quality: 0.9 }); }
          else { const cv = document.createElement("canvas"); cv.width = rw; cv.height = rh; cv.getContext("2d").drawImage(bm, 0, 0); bl = await new Promise((ok) => cv.toBlob(ok, "image/jpeg", 0.9)); }
          bm.close && bm.close();
          if (bl) u = URL.createObjectURL(bl);
        }
        bm0.close && bm0.close();
      } catch (er) { u = url; }
      const im = new Image(); im.decoding = "async"; im.src = u;   // décodée d'avance : elle s'affiche sans attendre
      try { await im.decode(); } catch (er) {}
      x.im = im;                                             // gardée en mémoire tant que la couverture sert
      x.u = u; return u;
    })().catch(() => { x.u = url; return url; });
    couvPretes.set(cle, x);
    return x.p;
  }
  const couvPrete = (url) => { if (!url) return ""; const [w, h] = tailleCouv(), x = couvPretes.get(url + "|" + w + "x" + h); return x && x.u; };
  // au repos, on prépare d'avance les couvertures des classeurs du bureau
  K.prechargerCouvertures = function () {
    let objs = [];
    try { objs = (P.donnees().objets || []).filter((o) => o && o.couv); } catch (e) { return; }
    const suite = () => { const o = objs.shift(); if (!o) return; preparerCouv(o.couv).then(() => tranquille(suite)); };
    tranquille(suite);
  };
  const tranquille = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 2500 }) : setTimeout(f, 200));
  // une couverture toute neuve se réduit une fois, quand rien ne bouge (jamais pendant une page qui tourne)
  let geste = 0;
  for (const t of ["pointerdown", "pointerup", "wheel", "keydown"]) window.addEventListener(t, () => { geste = performance.now(); }, { capture: true, passive: true });
  const auCalme = (f) => setTimeout(() => {
    const essai = (d) => (anime || vols.length || ptr || performance.now() - geste < 2500 || (d && !d.didTimeout && d.timeRemaining() < 30) ? auCalme(f) : f());
    window.requestIdleCallback ? requestIdleCallback(essai) : essai();
  }, 1500);
  setTimeout(() => K.prechargerCouvertures(), 1500);
  setInterval(() => { if (!ouvert && !document.hidden) K.prechargerCouvertures(); }, 10000);   // une couverture changée : prête avant la prochaine ouverture
  function poserCouv() {                                     // (pas encore prête : l'originale, et la réduite une fois le livre posé)
    const url = k.couv || "", u = couvPrete(url);
    couvExt.classList.toggle("image", !!url);
    couvExt.style.backgroundImage = url ? `url("${u || url}")` : "";
  }
  // pendant l'ouverture et la fermeture : le livre devient un seul calque qui glisse et grandit, sans rien redessiner
  const bouge = (oui) => el.classList.toggle("bouge", oui);
  const forme =(a, m) => { const cx = bx + 1.5 * pw, cy = by + ph / 2, e0 = a.h / (ph + 28); return `translate3d(${((a.x - cx) * (1 - m)).toFixed(2)}px,${((a.y - cy) * (1 - m)).toFixed(2)}px,0) rotate(${(a.r * (1 - m)).toFixed(3)}deg) scale(${U.melange(e0, 1, m).toFixed(5)})`; };
  function poseCouv(c) {
    couv.style.transform = `rotateY(${(-180 * c).toFixed(2)}deg) translateZ(2px)`;
    const o = U.borne((c - 0.45) / 0.1, 0, 1).toFixed(3);
    stG.style.opacity = o; trG.style.opacity = o;
  }
  K.ouvrir = function (v) {
    if (ouvert || F.ouvert()) return false;
    k = v.o; kv = v; ouvert = true; anime = true;
    el.hidden = false; fouille.hidden = true; el.classList.remove("fouille-la", "la");
    docOuv = null; majDoc(); mesurer(); vols = []; regrouper(); touche(); ongl.__sig = "";
    s = enDevoirs() ? 0 : U.borne(k.s || 0, 0, maxS());
    titre.value = k.nom; couvNom.textContent = k.nom; el.style.setProperty("--couleur", k.couleur);
    el.classList.toggle("livre-ouvert", !!k.livre);
    majSections();
    poserCouv();                                             // couverture choisie (sinon le cuir d'origine), réduite et décodée d'avance
    majStatiques();
    const a = B.rectEcran(v);
    B.cacher(v, true);
    bouge(true);
    livre.style.transform = forme(a, 0); poseCouv(0); voile.style.opacity = 0;
    void el.offsetWidth; el.classList.add("la");
    S.jouer("classeur");
    U.anim(640, (t) => {
      livre.style.transform = forme(a, U.douce(Math.min(1, t / 0.6)));
      poseCouv(U.douce2(U.borne((t - 0.1) / 0.9, 0, 1)));
      voile.style.opacity = Math.min(1, t * 2).toFixed(3);
    }, () => {
      anime = false; livre.style.transform = ""; bouge(false); majBascules();
      if (k) { precharger(); const kk = k; if (kk.couv && !couvPrete(kk.couv)) auCalme(() => preparerCouv(kk.couv).then((u) => { if (k === kk && u && !anime) couvExt.style.backgroundImage = `url("${u}")`; })); }
    });
    return true;
  };
  K.fermer = function () {
    if (!ouvert || anime || arr) return;
    if (!fouille.hidden) return fermerFouille();
    if (docOuv) return K.refermerPartition();
    fermer(520);
  };
  function fermer(duree) {
    poserTout(); anime = true; if (!enDevoirs()) noter(); el.classList.remove("la"); majBascules(); secs.hidden = true; ongl.hidden = true;
    if (document.activeElement === titre) titre.blur();
    const a = B.rectEcran(kv);
    S.jouer("classeur");
    bouge(true);
    U.anim(duree, (t) => {
      poseCouv(1 - U.douce2(Math.min(1, t / 0.8)));
      livre.style.transform = forme(a, 1 - U.douce2(U.borne((t - 0.25) / 0.75, 0, 1)));
      voile.style.opacity = (1 - t * t).toFixed(3);
    }, () => {
      el.hidden = true; ouvert = false; anime = false; livre.style.transform = ""; bouge(false);
      B.cacher(kv, false); B.majClasseur(kv); B.sursaut(kv); P.sauver(k);
      docOuv = null; k = null; kv = null;
      finFantome();
    });
  }
  K.redimensionner = function () {
    if (!ouvert || anime) return;
    poserTout(); mesurer(); s = U.borne(s, 0, maxS()); majStatiques(); majSections();
    if (!fouille.hidden) disposer();
  };

  // ---------- tirer une page, ou la toucher pour écrire dessus ----------
  scene.addEventListener("pointerdown", (e) => {
    if (!ouvert || anime || ptr || arr || enVol) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try { scene.setPointerCapture(e.pointerId); } catch (x) { /* pointeur d'essai */ }
    const x = e.clientX, y = e.clientY;
    const p = ptr = { id: e.pointerId, x0: x, y0: y, bouge: false, vit: new U.Vitesse(), f: null, dehors: y < by - 14 || y > by + ph + 14 || x < (double ? bx : bx + pw) - 16 || x > bx + 2 * pw + 16 };
    ptr.vit.noter(x, y);
    const cote = double && x < bx + pw ? 0 : 1;
    p.i = p.dehors || vols.length ? -1 : indexVu(cote);
    if (p.i >= 0) {
      choisir(cote);
      p.long = setTimeout(() => { if (ptr === p && !p.bouge && !p.f && ouvert && !anime && saisirPage(p.i, p.x0, p.y0)) p.pris = p.arme = true; }, 650);   // appui long sans bouger : la page se soulève (puis la tirer vers le haut ou le bas la détache)
    }
  });
  scene.addEventListener("pointermove", (e) => { if (!ptr && !arr && ouvert && double && e.pointerType === "mouse") choisir(e.clientX < bx + pw ? 0 : 1); });
  addEventListener("pointermove", (e) => {
    if (!ptr || e.pointerId !== ptr.id) return;
    const x = e.clientX, dos = bx + pw;
    ptr.vit.noter(x, e.clientY);
    const ax = Math.abs(x - ptr.x0), ay = Math.abs(e.clientY - ptr.y0);
    if (ptr.arme) {                                           // page soulevée par l'appui long : la direction franche décide
      if (Math.hypot(ax, ay) < 16) return;
      ptr.arme = false; ptr.bouge = true;
      if (ay < 2 * ax) { ptr.pris = false; document.body.classList.remove("porte", "corb-haut"); finFantome(); }   // de côté ou en diagonale : on tourne
    }
    // petit dérapage vertical puis mouvement de côté : tant que la page n'est pas sortie, aller de côté la tourne
    if (ptr.pris && !ptr.arme && arr && !arr.vue && ax >= 24 && ax > ay) { ptr.pris = false; document.body.classList.remove("porte", "corb-haut"); finFantome(); }
    if (ptr.pris) { ptr.bouge = true; return suivreArr(e); }
    if (!ptr.bouge && Math.hypot(ax, ay) >= 6) { ptr.bouge = true; clearTimeout(ptr.long); }
    // 30/11 : sans appui long, un geste ne détache JAMAIS la page ; dès qu'il part de côté, il la tourne
    if (!ptr.f && !ptr.essai) {
      if (ptr.dehors || !ptr.bouge || ax < 6) return;
      ptr.essai = true;
      const avant = double ? ptr.x0 > dos : x < ptr.x0;
      if (avant ? s < maxS() : s > 0) {
        const f = prendre(avant ? s : s - 1, avant ? 0 : 1);
        f.tenu = true; f.retard = 0; f.p.k = 900; f.p.a = 58; ptr.f = f; ptr.avant = avant;
        ptr.ref = Math.max(Math.abs(ptr.x0 - dos), 0.35 * pw);
        majStatiques();
      }
    }
    const f = ptr.f; if (!f) return;
    if (double) f.p.c = Math.acos(U.borne((x - dos) / ptr.ref, -1, 1)) / Math.PI;
    else f.p.c = ptr.avant ? U.borne((ptr.x0 - x) / (0.7 * pw), 0, 1) : 1 - U.borne((x - ptr.x0) / (0.7 * pw), 0, 1);
    lancer();
  });
  function finPtr(e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    const p = ptr, f = p.f; ptr = null;
    clearTimeout(p.long);
    if (p.pris) { if (arr && !arr.vue) reposer(); return; }
    if (f) {
      const vx = p.vit.lire().x, cible = e.type === "pointercancel" ? (p.avant ? 0 : 1) : vx < -300 ? 1 : vx > 300 ? 0 : f.p.v > 0.5 ? 1 : 0;
      f.tenu = false; f.p.k = 140; f.p.a = 22; f.p.c = cible;
      f.p.vit = U.borne(f.p.vit, -6, 6);
      const avant = s;
      s = U.borne(cible === 1 ? Math.max(s, f.j + 1) : Math.min(s, f.j), 0, maxS()); noter();
      if (s !== avant) { S.jouer("page"); precharger(); }
      majStatiques(); lancer();
      return;
    }
    if (p.bouge || e.type === "pointercancel") return;
    if (p.dehors) return K.fermer();
    ouvrirPage(double ? (p.x0 < bx + pw ? 2 * s - 1 : 2 * s) : s);
  }
  addEventListener("pointerup", finPtr);
  addEventListener("pointercancel", finPtr);
  function ouvrirPage(i) {
    const pg = pages()[i]; if (!pg || vols.length) return;
    const gauche = double && i % 2 === 1;
    F.ouvrir(pg, () => ({ x: bx + (gauche ? 0.5 : 1.5) * pw, y: by + ph / 2, l: pw * (pg.l && pg.l > pg.h ? 0.94 : pg.l ? 0.66 : 1), r: 0 }), {
      avantRetour: (page) => T.urlPage(page),
      fini() { if (ouvert) majStatiques(); },
    });
  }
  // 10/12 l'écoute continue a tourné la page toute seule (feuille ouverte) : le classeur se met à cette page, pour le retour
  K.toutesPages = () => (k ? k.pages : []);
  K.suivrePage = (pg) => { if (!k || !pg) return false; const i = indexDe(pg); if (i < 0) return false; sauter(placeDe(i)); return true; };
  // 16/12 Nova « ouvre la page X » : amène la page à l'écran, une étape à la fois (section, partition repliée, page) ; l'appelant
  // rappelle tant qu'on répond { attendre } (une animation est en cours). -> { vue, n, total, partition } | { attendre } | { erreur }
  K.montrerPage = function (pg) {
    if (!ouvert || !k) return { erreur: "le classeur n'est pas ouvert" };
    if (anime || arr || enVol || ptr || pf) return { attendre: true };
    if (k.pages.indexOf(pg) < 0) return { erreur: "cette page n'est pas dans ce classeur" };
    if (!fouille.hidden) { fermerFouille(); return { attendre: true }; }
    if (aDevoirs() && !!pg.devoir !== enDevoirs()) return K.section(pg.devoir ? "devoirs" : "classeur") ? { attendre: true } : { erreur: "la section ne change pas" };
    if (docOuv && RP.cle(k, pg) !== docOuv.cle) return K.refermerPartition(true) ? { attendre: true } : { erreur: "la partition ouverte ne se referme pas" };
    const v = pages(), i = v.indexOf(pg);
    if (i < 0) {                                             // repliée sous la couverture de sa partition : on ouvre le mini-classeur
      const g = !docOuv && RP.groupe(k, pg), ci = g ? v.indexOf(RP.couverture(g)) : -1;
      if (ci < 0) return { erreur: "la page n'apparaît pas dans le classeur" };
      if (placeDe(ci) !== s) { sauter(placeDe(ci)); majOnglets(); }
      return K.ouvrirPartition(ci) ? { attendre: true } : { erreur: "la partition ne s'ouvre pas" };
    }
    const ns = placeDe(i);
    if (ns !== s) { S.jouer("page"); sauter(ns); majOnglets(); }
    const vue = double ? (i === 2 * s - 1 || i === 2 * s) : i === s;
    return vue ? { vue: true, n: i + 1, total: v.length, partition: docOuv ? nomDoc.textContent : null } : { erreur: "la page n'est pas à l'écran" };
  };
  K.pageCourante = () => (k ? pages()[double ? Math.min(nb() - 1, 2 * s) : s] || null : null);
  el.addEventListener("wheel", (e) => {
    if (!fouille.hidden) return;
    e.preventDefault();
    const d = e.deltaY + e.deltaX, t = performance.now();
    if (Math.abs(d) < 4 || t - molette < 110) return;
    molette = t; aller(s + (d > 0 ? 1 : -1));
  }, { passive: false });
  el.addEventListener("contextmenu", (e) => e.preventDefault());

  // ---------- la barre ----------
  barre.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b || !ouvert || anime) return;
    const a = b.dataset.action;
    if (a === "avant") aller(s - 1); else if (a === "apres") aller(s + 1);
    else if (a === "ajouter") K.ajouter(); else if (a === "fouiller") K.fouiller(); else if (a === "fermer") { if (!fouille.hidden) fermerFouille(); K.fermer(); }
  });
  titre.addEventListener("input", () => { if (!k) return; k.nom = titre.value.trim() || "Classeur"; couvNom.textContent = k.nom; B.majClasseur(kv); P.sauver(k); });
  K.ajouter = function () {
    if (!ouvert || anime || (k && k.livre)) return;
    if (docOuv) { C.dire("Referme d'abord la partition"); return; }
    poserTout();
    const n = nb(), i0 = double ? 2 * s : s, vue = pages(), cour = vue[Math.min(n - 1, i0)];
    const pg = { id: U.id("f"), type: "feuille", papier: (cour && cour.papier) || K.papier || "ligne", traits: [], v: 1, cree: Date.now() };
    const i = n === 0 ? 0 : Math.min(n, i0 + 1);
    if (enDevoirs()) pg.devoir = true;                        // une feuille ajoutée côté Devoirs est un devoir
    if (cour && cour.inter) pg.inter = cour.inter;            // 30/11 elle reste dans l'intercalaire de la page où on est
    const ri = i < n ? k.pages.indexOf(vue[i]) : n ? Math.max(...RP.bloc(k, vue[n - 1]).map((p) => k.pages.indexOf(p))) + 1 : k.pages.length;
    k.pages.splice(ri < 0 ? k.pages.length : ri, 0, pg); touche(); majSections(); B.majClasseur(kv); P.sauver(k);
    S.jouer("feuille");
    T.urlPage(pg).then(() => {
      if (!ouvert) return;
      if (!fouille.hidden) return construire();
      const j = indexDe(pg); majStatiques(); aller(placeDe(j >= 0 ? j : i));
    });
  };

  // ---------- fouiller : toutes les pages à plat, on les déplace, on en sort ----------
  let vigs = [], geo = null, pf = null;
  K.fouiller = function () { if (!ouvert || anime || (k && k.livre)) return; if (fouille.hidden) ouvrirFouille(); else fermerFouille(); };
  K.fouilleOuverte = () => ouvert && !fouille.hidden;
  function ouvrirFouille() { poserTout(); fouille.hidden = false; el.classList.add("fouille-la"); majBascules(); majOnglets(); construire(); S.jouer("feuille"); }
  function fermerFouille() { menuTri.hidden = true; fouille.hidden = true; el.classList.remove("fouille-la"); pf = null; s = U.borne(s, 0, maxS()); majStatiques(); }
  // ---------- trier : petit menu discret (récent, ancien, titre, ordre d'origine) ----------
  const btnTri = fouille.querySelector(".trier"), menuTri = fouille.querySelector(".menu-tri");
  const RANGS = { recent: "du plus récent au plus ancien", ancien: "du plus ancien au plus récent", titre: "par titre" };
  function nomPage(pg) { return String(pg.titre || pg.nom || "").trim(); }
  function majMenuTri() { const o = menuTri.querySelector('[data-tri="origine"]'); if (o) o.hidden = !(k && Array.isArray(k.ordreAvant) && k.ordreAvant.length); }
  btnTri.addEventListener("click", (e) => { e.stopPropagation(); majMenuTri(); menuTri.hidden = !menuTri.hidden; btnTri.setAttribute("aria-expanded", String(!menuTri.hidden)); });
  menuTri.addEventListener("click", (e) => { const b = e.target.closest("button[data-tri]"); if (!b) return; menuTri.hidden = true; K.trier(b.dataset.tri); });
  addEventListener("pointerdown", (e) => { if (!menuTri.hidden && !(e.target.closest && e.target.closest(".menu-tri, .trier"))) menuTri.hidden = true; }, true);
  K.trier = function (mode) {
    if (!k) return { change: false };
    if (docOuv) { C.dire("Referme d'abord la partition"); return { change: false, mode }; }
    const pages = k.pages, avant = pages.map((p) => p.id);
    let apres;
    if (mode === "origine") {
      const o = Array.isArray(k.ordreAvant) ? k.ordreAvant : null;
      if (!o) { C.dire(`« ${k.nom} » est déjà dans l'ordre d'origine`); return { change: false, mode }; }
      const rang = new Map(o.map((id, i) => [id, i]));
      apres = pages.map((p, i) => [p, rang.has(p.id) ? rang.get(p.id) : o.length + i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
    } else if (RANGS[mode]) {
      const idx = new Map(pages.map((p, i) => [p, i]));
      const cmp = mode === "titre"
        ? (a, b) => { const ta = nomPage(a), tb = nomPage(b); if (!ta !== !tb) return ta ? -1 : 1; return (ta && tb ? ta.localeCompare(tb, "fr", { numeric: true, sensitivity: "base" }) : 0) || idx.get(a) - idx.get(b); }
        : (a, b) => ((mode === "recent" ? -1 : 1) * ((a.cree || 0) - (b.cree || 0))) || idx.get(a) - idx.get(b);
      apres = RP.replier(k, pages).slice().sort(cmp).flatMap((p) => RP.bloc(k, p)); if (apres.length !== pages.length) return { change: false, mode };
    } else return { change: false };
    const change = apres.some((p, i) => p.id !== avant[i]);
    if (mode === "origine") k.ordreAvant = null;
    else if (change && !(Array.isArray(k.ordreAvant) && k.ordreAvant.length)) k.ordreAvant = avant.slice(0, 1200);
    pages.splice(0, pages.length, ...apres); regrouper(); touche();   // avec des intercalaires : trié dans chaque section
    if (ouvert) { if (!fouille.hidden) construire(); else { s = U.borne(s, 0, maxS()); majStatiques(); } }
    B.majClasseur(kv); P.sauver(k);
    if (change) S.jouer("pose");
    C.dire(mode === "origine" ? `Ordre d'origine remis dans « ${k.nom} »` : change ? `« ${k.nom} » trié ${RANGS[mode]}` : `« ${k.nom} » était déjà dans cet ordre`);
    return { change, mode };
  };
  function construire() {
    grille.textContent = "";
    vigs = pages().map((pg) => { const e = U.el("div", "vig", grille); fond(U.el("div", "im", e), pg); const g = { el: e, pg, num: U.el("b", "", e), tenu: false }; dateVig(e, pg); const np = docOuv ? 1 : RP.bloc(k, pg).length; if (np > 1) U.el("span", "paquet", e).textContent = np + " p.";
      e.__g = g; return g; });
    geo = { cale: U.el("div", "cale", grille) };
    disposer();
  }
  // 08/12 : la date de création de chaque feuille, discrète sous la vignette (champ « cree » déjà synchronisé, rien de nouveau)
  function dateVig(e, pg) {
    const t = Number(pg && pg.cree); if (!t || !isFinite(t)) return;
    const d = new Date(t), mois = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
    const el = U.el("i", "date", e); el.textContent = d.getDate() + " " + mois[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "");
    const hh = String(d.getHours()).padStart(2, "0"), mm = String(d.getMinutes()).padStart(2, "0");
    el.title = "Créée le " + d.getDate() + " " + mois[d.getMonth()] + " " + d.getFullYear() + " à " + hh + "h" + mm;
  }
  function disposer() {
    const W = grille.clientWidth || innerWidth, petit = W < 560;
    const tw = petit ? 96 : 148, th = Math.round(tw * 1.4143), esp = petit ? 16 : 26, bas = 26;
    const cols = Math.max(2, Math.floor((W - esp) / (tw + esp))), x0 = (W - (cols * (tw + esp) - esp)) / 2;
    Object.assign(geo, { tw, th, esp, bas, cols, x0 });
    grille.style.setProperty("--tw", tw + "px"); grille.style.setProperty("--th", th + "px");
    vigs.forEach((g, i) => {
      g.x = x0 + (i % cols) * (tw + esp); g.y = esp + Math.floor(i / cols) * (th + esp + bas);
      if (!g.tenu) g.el.style.transform = `translate3d(${g.x.toFixed(1)}px,${g.y.toFixed(1)}px,0)`;
      g.num.textContent = i + 1;
    });
    geo.cale.style.height = (esp + Math.ceil(vigs.length / cols) * (th + esp + bas) + 20) + "px";
  }
  grille.addEventListener("pointerdown", (e) => {
    if (pf || (e.pointerType === "mouse" && e.button !== 0)) return;
    const ev = e.target.closest ? e.target.closest(".vig") : null; if (!ev) return;
    const g = ev.__g, r = grille.getBoundingClientRect();
    pf = { id: e.pointerId, g, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, tenu: false, annule: false, dx: e.clientX - r.left - g.x, dy: e.clientY - r.top + grille.scrollTop - g.y };
    if (e.pointerType !== "mouse") pf.minuterie = setTimeout(() => { if (pf && pf.g === g && !pf.annule) saisir(); }, 280);   // appui long : on prend la page (sinon on fait défiler)
  });
  function saisir() { pf.tenu = true; pf.g.tenu = true; pf.g.el.classList.add("tenu"); S.jouer("prise"); try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) {} suivre(); }
  function suivre() {
    const g = pf.g, r = grille.getBoundingClientRect();
    const x = pf.x - r.left - pf.dx, y = pf.y - r.top + grille.scrollTop - pf.dy;
    g.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(1.07) rotate(-2deg)`;
    const col = U.borne(Math.round((x - geo.x0) / (geo.tw + geo.esp)), 0, geo.cols - 1), lig = Math.max(0, Math.round((y - geo.esp) / (geo.th + geo.esp + geo.bas)));
    const i = U.borne(lig * geo.cols + col, 0, vigs.length - 1), de = vigs.indexOf(g);
    if (i !== de) { vigs.splice(de, 1); vigs.splice(i, 0, g); disposer(); }
    const sr = sortie.getBoundingClientRect();
    pf.sort = pf.x > sr.left - 20 && pf.x < sr.right + 20 && pf.y > sr.top - 24;
    sortie.classList.toggle("chaud", pf.sort);
    if (pf.y > r.bottom - 46) grille.scrollTop += 10; else if (pf.y < r.top + 46) grille.scrollTop -= 10;
  }
  addEventListener("pointermove", (e) => {
    if (!pf || e.pointerId !== pf.id) return;
    pf.x = e.clientX; pf.y = e.clientY;
    const d = Math.hypot(pf.x - pf.x0, pf.y - pf.y0);
    if (!pf.tenu) {
      if (e.pointerType === "mouse") { if (d > 5) saisir(); }
      else if (d > 10) { pf.annule = true; clearTimeout(pf.minuterie); }
      return;
    }
    suivre();
  });
  grille.addEventListener("touchmove", (e) => { if (pf && pf.tenu) e.preventDefault(); }, { passive: false });
  function finFouille(e) {
    if (!pf || e.pointerId !== pf.id) return;
    const p = pf, g = p.g; pf = null;
    clearTimeout(p.minuterie); sortie.classList.remove("chaud");
    if (!p.tenu) {
      if (e.type === "pointerup" && !p.annule && Math.hypot(p.x - p.x0, p.y - p.y0) < 8) { const i = vigs.indexOf(g); fermerFouille(); sauter(double ? Math.ceil(i / 2) : i); }
      return;
    }
    g.tenu = false; g.el.classList.remove("tenu");
    if (p.sort && e.type === "pointerup") return sortir(g, p);
    disposer();
    remplacerVue(vigs.map((x) => x.pg));
    S.jouer("pose"); P.sauver(k);
  }
  addEventListener("pointerup", finFouille);
  addEventListener("pointercancel", finFouille);
  // la page quitte le classeur et se pose sur le bureau, à côté
  function sortir(g, p) {
    if (refuse(g.pg)) return construire();
    const pg = g.pg, cl = k, v = kv, d = P.donnees(), i = cl.pages.indexOf(pg);
    vigs.splice(vigs.indexOf(g), 1); g.el.remove(); disposer();
    remplacerVue(vigs.map((x) => x.pg));
    if (verifierDoc()) { construire(); majSections(); }
    pg.x = U.borne(cl.x + 190 + Math.random() * 50, 100, B.ML - 100); pg.y = U.borne(cl.y + (Math.random() - 0.5) * 120, 120, B.MH - 120); pg.r = (Math.random() - 0.5) * 12; pg.z = 0;
    d.objets.push(pg); B.ajouter(pg, { x: p.x, y: p.y });
    B.majClasseur(v); P.sauver();
    C.dire("Page sortie sur le bureau", { libelle: "Annuler", action() {
      const j = d.objets.indexOf(pg); if (j < 0) return;
      d.objets.splice(j, 1); B.retirer(pg.id);
      cl.pages.splice(Math.min(i, cl.pages.length), 0, pg); touche(); B.majClasseur(v); P.sauver();
      if (ouvert && k === cl) { if (!fouille.hidden) construire(); else { s = U.borne(s, 0, maxS()); majStatiques(); } }
    } });
  }
  K.etat = () => ({ ouvert, anime, double, s, n: k ? nb() : 0, total: k ? k.pages.length : 0, partition: K.partitionOuverte(), section: K.sectionCourante(), sections: !secs.hidden && secs.getBoundingClientRect().toJSON(), vols: vols.length, pw, ph, bx, by, fouille: !fouille.hidden, choix, pastilles: K.pastilles(), tenue: arr ? { i: arr.i, sortie: !!arr.vue } : null, geo: geo && { tw: geo.tw, th: geo.th, esp: geo.esp, bas: geo.bas, cols: geo.cols, x0: geo.x0 } });
})(window.Cartable);
