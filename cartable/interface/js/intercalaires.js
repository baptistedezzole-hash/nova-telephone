// Cartable, interface : les menus des intercalaires (30/11). Appui long ou clic droit sur un onglet : renommer, déplacer, retirer
// (les pages restent). Menu d'une page > « Intercalaire… » : la ranger dans un intercalaire, l'en sortir, ou en créer un.
(function (C) {
  "use strict";
  const U = C.U, K = C.classeur, I = C.intercalaires = {};
  const menu = U.el("div", "menu-inter", document.body); menu.hidden = true; menu.setAttribute("role", "menu");
  let choix = [];
  const fermer = () => { menu.hidden = true; choix = []; };
  function montrer(pres, titre, lignes) {
    menu.textContent = ""; choix = lignes;
    U.el("b", "", menu).textContent = titre;
    lignes.forEach((l) => {
      const b = U.el("button", l.actif ? "actif" : "", menu); b.type = "button"; b.setAttribute("role", "menuitem"); b.textContent = l.nom;
      if (l.dis) b.disabled = true;
      b.addEventListener("click", (e) => { e.stopPropagation(); fermer(); l.fait(); });
    });
    const r = pres.getBoundingClientRect();
    menu.hidden = false;
    const m = menu.getBoundingClientRect();
    menu.style.left = U.borne(r.left, 8, Math.max(8, innerWidth - m.width - 8)) + "px";
    menu.style.top = U.borne(r.bottom + 6, 8, Math.max(8, innerHeight - m.height - 8)) + "px";
  }
  I.fermer = fermer;
  I.etat = () => ({ ouvert: !menu.hidden, lignes: choix.map((l) => ({ nom: l.nom, actif: !!l.actif, dis: !!l.dis })) });

  // ---------- changer l'ordre, retirer, ranger ----------
  I.deplacer = (iid, sens) => K.changerInter((k, l) => {
    const i = l.findIndex((x) => x.id === iid), j = i + sens;
    if (i < 0 || j < 0 || j >= l.length) return false;
    l.splice(j, 0, l.splice(i, 1)[0]);
  });
  // ses pages rejoignent la section d'avant (aucune page n'est jamais enlevée)
  I.retirer = function (iid) {
    let nom = "";
    const fait = K.changerInter((k, l) => {
      const i = l.findIndex((x) => x.id === iid); if (i < 0) return false;
      const avant = i > 0 ? l[i - 1].id : null;
      nom = l[i].titre; l.splice(i, 1);
      for (const p of k.pages) if (p.inter === iid) { if (avant) p.inter = avant; else delete p.inter; }
    });
    if (fait) C.dire("Intercalaire « " + nom + " » retiré : toutes ses pages sont gardées");
    return fait;
  };
  I.ranger = function (pg, iid) {
    return K.changerInter((k, l) => {
      const r = k.pages, de = r.indexOf(pg);
      if (de < 0 || (iid && !l.some((x) => x.id === iid)) || (pg.inter || null) === (iid || null)) return false;
      const bl = K.blocDe(pg);                                // une partition repliée se range en entier
      for (const p of bl) r.splice(r.indexOf(p), 1);
      r.push(...bl);                                          // en fin de section (regrouper remet les sections à la suite)
      for (const p of bl) { if (iid) p.inter = iid; else delete p.inter; }
    });
  };

  // ---------- les menus ----------
  I.menuOnglet = function (iid, pres) {
    const l = K.intercalaires(), i = l.findIndex((x) => x.id === iid); if (i < 0) return false;
    montrer(pres, l[i].titre || "Intercalaire", [
      { nom: "Renommer", fait: () => K.renommerOnglet(iid) },
      { nom: "Mettre avant", dis: i === 0, fait: () => I.deplacer(iid, -1) },
      { nom: "Mettre après", dis: i === l.length - 1, fait: () => I.deplacer(iid, 1) },
      { nom: "Retirer (garde les pages)", fait: () => I.retirer(iid) },
    ]);
    return true;
  };
  I.menuPage = function (i, pres) {
    const pg = K.pageVue(i); if (!pg) return false;
    if (K.partitionOuverte()) { C.dire("Referme la partition pour la ranger"); return false; }
    const l = K.intercalaires(), la = l.some((x) => x.id === pg.inter) ? pg.inter : null;
    const lignes = l.map((x) => ({ nom: x.titre || "Intercalaire", actif: x.id === la, fait: () => I.ranger(pg, x.id) }));
    if (l.length) lignes.push({ nom: "Aucun intercalaire", actif: !la, fait: () => I.ranger(pg, null) });
    lignes.push({ nom: "+ Nouveau, à partir d’ici", fait: () => K.ajouterIntercalaire("", false, pg) });
    montrer(pres, "Ranger la page dans", lignes);
    return true;
  };

  // appui long (doigt, stylet) ou clic droit sur un onglet
  const ongl = document.querySelector("#classeur .onglets");
  let att = null, avale = false;
  const annuler = () => { if (att) { clearTimeout(att.t); att = null; } };
  const onglet = (e) => { const b = e.target.closest && e.target.closest("button[data-inter]"); return b && b.dataset.inter !== "+" ? b : null; };
  if (ongl) {
    ongl.addEventListener("pointerdown", (e) => {
      annuler(); avale = false; const b = onglet(e); if (!b || e.button > 0) return;
      att = { x: e.clientX, y: e.clientY, t: setTimeout(() => { att = null; avale = true; I.menuOnglet(b.dataset.inter, b); }, 550) };
    });
    ongl.addEventListener("pointermove", (e) => { if (att && Math.hypot(e.clientX - att.x, e.clientY - att.y) > 10) annuler(); });
    for (const t of ["pointerup", "pointercancel", "pointerleave"]) ongl.addEventListener(t, annuler);
    ongl.addEventListener("click", (e) => { if (avale) { avale = false; e.stopPropagation(); e.preventDefault(); } }, true);
    ongl.addEventListener("contextmenu", (e) => { const b = onglet(e); if (!b) return; e.preventDefault(); annuler(); I.menuOnglet(b.dataset.inter, b); });
  }
  addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target)) fermer(); }, true);
  addEventListener("keydown", (e) => { if (!menu.hidden && e.key === "Escape") { e.stopPropagation(); fermer(); } }, true);
})(window.Cartable);
