// Cartable, interface : les partitions longues repliées (30/11). Une partition = des pages marquées pg.doc = { id, n, titre } par le noyau
// (jamais deviné ici). Repliée, elle ne montre que sa couverture ; aucune page n'est déplacée, copiée ni retirée : c'est un affichage.
// Un groupe = même document, même section (intercalaire) et même côté (devoir ou non), 2 pages au moins.
"use strict";
(function (C) {
  const R = C.replis = {};
  R.cle = function (k, pg) {
    const d = pg && pg.doc;
    if (!d || !d.id || !Number.isFinite(d.n)) return null;
    const connu = pg.inter && Array.isArray(k.intercalaires) && k.intercalaires.some((i) => i.id === pg.inter);
    return JSON.stringify([d.id, connu ? pg.inter : null, !!(k.devoirs && pg.devoir)]);
  };
  // toutes les pages de cette partition (même clé), dans l'ordre du classeur
  R.membres = (k, cle) => (k && cle ? k.pages.filter((p) => R.cle(k, p) === cle) : []);
  R.groupe = function (k, pg) { const g = R.membres(k, R.cle(k, pg)); return g.length > 1 ? g : null; };
  R.couverture = (g) => g.reduce((a, b) => (b.doc.n < a.doc.n ? b : a));
  // l sans les pages cachées ; l lui-même s'il n'y a rien à replier
  R.replier = function (k, l) {
    const g = new Map();
    for (const p of l) { const c = R.cle(k, p); if (c) { if (g.has(c)) g.get(c).push(p); else g.set(c, [p]); } }
    const cache = new Set();
    for (const x of g.values()) if (x.length > 1) { const v = R.couverture(x); for (const p of x) if (p !== v) cache.add(p); }
    return cache.size ? l.filter((p) => !cache.has(p)) : l;
  };
  // ce qui bouge avec une page de la vue repliée : tout le groupe si c'est sa couverture
  R.bloc = function (k, pg) { const g = R.groupe(k, pg); return g && R.couverture(g) === pg ? g : [pg]; };
})(window.Cartable);
