// Cartable : le NOYAU (agent A). Modèle de données + CRDT + stockage hors ligne + synchro.
// Un seul fichier, sans dépendance, qui marche partout :
//   - page (Electron, téléphone) : <script src=".../noyau/noyau.js"></script>  ->  window.CartableNoyau
//   - Node (tests, processus principal Electron) : const N = require(".../noyau/noyau.js")
// L'API publique est décrite dans cartable/API.md (c'est le contrat avec l'interface et la reconnaissance).
//
// Principe de la synchro (sans conflit, hors ligne d'abord) :
//   - chaque objet (feuille, classeur, cahier, trait…) est un dictionnaire de CHAMPS ;
//   - chaque champ est un registre « le dernier écrit gagne », daté par une horloge hybride (HLC) ;
//     à date égale, l'identifiant de l'appareil départage : tous les appareils arrivent au MÊME résultat ;
//   - une opération = { id, o: objet, c: { champ: valeur }, t: date } ; l'appliquer deux fois ou dans le
//     désordre donne le même état (idempotent, commutatif) ;
//   - l'ordre des pages = un champ « place » { p: parent, r: rang } (rang fractionnaire) : une page est
//     toujours à UN seul endroit, jamais perdue ni dupliquée, même si deux appareils hors ligne réorganisent.
//   - rien n'est jamais effacé : « jeter » = corbeille (champ supprime), restaurable.
(function (racine, fabrique) {
  const N = fabrique();
  if (typeof module === "object" && module.exports) module.exports = N;
  else racine.CartableNoyau = N;
})(typeof self !== "undefined" ? self : (typeof globalThis !== "undefined" ? globalThis : this), function () {
  "use strict";

  const VERSION = 1;
  const BUREAU = "bureau";                       // la racine implicite : le bureau lui-même
  const RE_APPAREIL = /^[a-z0-9]{3,16}$/;
  const RE_ID = /^(bureau|[a-z0-9]{3,16}-[a-z0-9]{4,24})$/;
  const RE_OPID = /^[a-z0-9]{3,16}\.[a-z0-9]{6,24}$/;
  const RE_HLC = /^[0-9a-z]{9}\.[0-9a-z]{5}\.[a-z0-9]{3,16}$/;
  const RE_SHA = /^[0-9a-f]{64}$/;
  // 30/11 page d'un document de plusieurs pages : ext_doc = { id, n, titre } (posé par un import ou l'ordre « document », jamais deviné)
  // 08/12 ce qu'il faut pour rendre écoutable une page venue d'un PDF : le PDF d'origine, sa place dans le document, ses zones
  const infoSource = (o) => {
    const og = o.ext_original, d = docDe(o), z = o.ext_zones;
    return { original: og && og.sha ? { sha: og.sha, nom: og.nom || "", taille: og.taille || 0 } : null, doc: d ? { id: d.id, n: d.n } : null,
      zones: z && Array.isArray(z.zones) && z.zones.length ? (z.auto ? "auto" : "exactes") : null };
  };
  const docDe = (o) => { const d = o && o.ext_doc; return d && typeof d === "object" && typeof d.id === "string" && /^[a-zA-Z0-9_-]{1,60}$/.test(d.id) && Number.isFinite(d.n) ? d : null; };
  const RE_CHAMP_EXT = /^ext_[a-zA-Z0-9]{1,30}$/;
  const MAX_OP = 256 * 1024;                     // une opération (un trait d'encre très long tient dedans)
  const MAX_IMAGE = 20 * 1024 * 1024;            // une photo
  const TYPES = ["feuille", "classeur", "cahier", "trait", "intercalaire"];
  const PAPIERS = ["musique", "ligne", "seyes", "quadrille", "pointille", "blanc", "photo"];
  const OUTILS = ["stylo", "crayon", "surligneur", "feutre"];

  // ------------------------------------------------------------------ hasard, empreintes
  const cr = (typeof globalThis !== "undefined" && globalThis.crypto) ||
             (typeof require === "function" ? require("crypto").webcrypto : null);
  const B36 = "0123456789abcdefghijklmnopqrstuvwxyz";
  function hasard(n) {
    const o = new Uint8Array(n); cr.getRandomValues(o);
    let s = ""; for (const x of o) s += B36[x % 36]; return s;
  }
  async function sha256(octets) {
    const d = await cr.subtle.digest("SHA-256", octets);
    return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
  }
  async function enOctets(x) {                  // Blob | ArrayBuffer | Uint8Array | Buffer -> Uint8Array
    if (x instanceof Uint8Array) return x;
    if (x instanceof ArrayBuffer) return new Uint8Array(x);
    if (x && typeof x.arrayBuffer === "function") return new Uint8Array(await x.arrayBuffer());
    throw new Error("image : octets attendus (Blob, ArrayBuffer ou Uint8Array)");
  }

  // ------------------------------------------------------------------ horloge hybride (HLC)
  // code = ms(9 car. base 36).compteur(5).appareil : se compare comme une chaîne.
  function codeHLC(ms, c, app) { return ms.toString(36).padStart(9, "0") + "." + c.toString(36).padStart(5, "0") + "." + app; }
  function lireHLC(h) {
    if (typeof h !== "string" || !RE_HLC.test(h)) return null;
    const [a, b, app] = h.split(".");
    return { ms: parseInt(a, 36), c: parseInt(b, 36), app };
  }
  function Horloge(appareil, maintenant) {
    let ms = 0, c = 0;
    const now = maintenant || (() => Date.now());
    return {
      tic() { const t = now(); if (t > ms) { ms = t; c = 0; } else c++; return codeHLC(ms, c, appareil); },
      recevoir(h) {
        const p = lireHLC(h); if (!p) return;
        if (p.ms > now() + 5 * 60 * 1000) return;   // horloge d'un autre appareil très en avance : on ne la suit pas
        if (p.ms > ms) { ms = p.ms; c = p.c; } else if (p.ms === ms && p.c > c) c = p.c;
      },
      etat: () => ({ ms, c }),
      restaurer(e) { if (e && e.ms > ms) { ms = e.ms; c = e.c || 0; } },
    };
  }

  // ------------------------------------------------------------------ rangs fractionnaires
  // milieu(a, b) : une chaîne strictement entre a et b (b = null : pas de borne haute). Jamais de « 0 » final,
  // donc il existe toujours une place entre deux rangs ; un suffixe au hasard sépare deux appareils qui
  // insèrent au même endroit en même temps.
  function milieu(a, b) {
    a = a || ""; if (b !== null && b !== undefined && b <= a) b = null;
    let i = 0, res = "";
    for (;;) {
      const da = i < a.length ? B36.indexOf(a[i]) : 0;
      const db = (b !== null && b !== undefined) ? (i < b.length ? B36.indexOf(b[i]) : 36) : 36;
      if (da === db) { res += B36[da]; i++; continue; }
      const m = Math.floor((da + db) / 2);
      if (m > da) return res + B36[m];
      res += B36[da]; i++; b = null;
    }
  }
  function rangEntre(a, b) { return milieu(a, b) + hasard(1).replace("0", "h") + hasard(1).replace("0", "k"); }

  // ------------------------------------------------------------------ validation des champs
  const estNombre = (x) => typeof x === "number" && Number.isFinite(x);
  const estTexte = (x, n) => typeof x === "string" && x.length <= n;
  function tailleJSON(v) { try { return JSON.stringify(v).length; } catch (e) { return Infinity; } }
  // 09/12 la vidéo HD d'une page vidéo : seulement sa référence (l'original reste sur le gros PC, lu en flux quand le réseau est là)
  function hdVideo(x) {
    if (!x || typeof x !== "object" || !/^[0-9a-f]{64}$/.test(String(x.sha || ""))) throw new Error("vidéo HD : empreinte invalide");
    const t = Math.floor(Number(x.taille) || 0);
    return { sha: x.sha, mime: /^video\/(mp4|webm|quicktime|x-matroska)$/.test(x.mime || "") ? x.mime : "video/mp4",
             taille: t > 0 && t < 64 * 1024 ** 3 ? t : 0 };
  }
  // renvoie la valeur nettoyée, ou undefined si invalide (le champ est alors ignoré, partout pareil)
  function validerChamp(type, nom, v) {
    if (v === null) return null;                                  // null = champ effacé
    switch (nom) {
      case "type": return TYPES.includes(v) ? v : undefined;
      case "place":
        return v && typeof v === "object" && typeof v.p === "string" && RE_ID.test(v.p) &&
               typeof v.r === "string" && /^[0-9a-z]{1,200}$/.test(v.r) ? { p: v.p, r: v.r } : undefined;
      case "pos":
        if (!v || typeof v !== "object" || !estNombre(v.x) || !estNombre(v.y)) return undefined;
        return { x: v.x, y: v.y, a: estNombre(v.a) ? v.a : 0, s: estNombre(v.s) && v.s > 0 && v.s < 20 ? v.s : 1 };
      case "titre": return estTexte(v, 200) ? v : undefined;
      case "papier": return PAPIERS.includes(v) ? v : undefined;
      case "couleur": return estTexte(v, 32) && /^[#a-zA-Z0-9(),. %-]*$/.test(v) ? v : undefined;
      case "format":
        return v && estNombre(v.l) && estNombre(v.h) && v.l > 0 && v.h > 0 && v.l < 5000 && v.h < 5000 ? { l: v.l, h: v.h } : undefined;
      case "image":
        return v && RE_SHA.test(v.sha) && estNombre(v.l) && estNombre(v.h) && estTexte(v.mime || "", 40) &&
               /^image\/[a-z0-9.+-]+$/.test(v.mime || "image/jpeg") ? { sha: v.sha, l: v.l, h: v.h, mime: v.mime || "image/jpeg" } : undefined;
      case "d":                                                    // le dessin d'un trait (immuable)
        if (type !== "trait" || !v || !Array.isArray(v.pts) || v.pts.length > 30000 || !v.pts.every(estNombre)) return undefined;
        return { pts: v.pts, c: estTexte(v.c || "", 32) ? (v.c || "#1b1b1f") : "#1b1b1f",
                 e: estNombre(v.e) && v.e > 0 && v.e < 200 ? v.e : 2, outil: OUTILS.includes(v.outil) ? v.outil : "stylo",
                 t0: estNombre(v.t0) ? v.t0 : 0 };
      case "propre": return tailleJSON(v) <= 128 * 1024 ? v : undefined;   // le rendu « au propre » (agent B), libre
      case "texte": return estTexte(v, 100000) ? v : undefined;          // texte reconnu (recherche, Nova)
      case "supprime": return v === true || v === false ? v : undefined;
      case "cree": return estNombre(v) ? v : undefined;
      case "par": return estTexte(v, 16) ? v : undefined;
      default:
        if (RE_CHAMP_EXT.test(nom)) return tailleJSON(v) <= 32 * 1024 ? v : undefined;   // champs libres (interface)
        return undefined;
    }
  }
  function validerOp(op) {
    if (!op || typeof op !== "object") return "pas un objet";
    if (typeof op.id !== "string" || !RE_OPID.test(op.id)) return "id";
    if (typeof op.o !== "string" || !RE_ID.test(op.o) || op.o === BUREAU) return "objet";
    if (!lireHLC(op.t)) return "date";
    if (!op.c || typeof op.c !== "object" || Array.isArray(op.c) || !Object.keys(op.c).length) return "champs";
    if (tailleJSON(op) > MAX_OP) return "trop gros";
    return null;
  }

  // ------------------------------------------------------------------ stockages
  // Interface commune (tout est asynchrone) :
  //   ouvrir(), toutesOps() -> [op], ajouterOps([op]), enAttente() -> [op] (pas encore reçues par le serveur),
  //   marquerEnvoyees([id]), meta(cle) / metaPoser(cle, val), blobPoser(sha, octets, mime), blob(sha) -> {octets, mime}|null,
  //   blobsListe() -> [sha]
  function stockageMemoire() {
    const ops = new Map(), attente = new Set(), meta = new Map(), blobs = new Map();
    return {
      nom: "memoire",
      async ouvrir() {},
      async toutesOps() { return [...ops.values()]; },
      async ajouterOps(l, locales) { for (const o of l) { ops.set(o.id, o); if (locales) attente.add(o.id); } },
      async enAttente() { return [...attente].map((i) => ops.get(i)).filter(Boolean); },
      async marquerEnvoyees(ids) { for (const i of ids) attente.delete(i); },
      async meta(k) { return meta.has(k) ? JSON.parse(meta.get(k)) : undefined; },
      async metaPoser(k, v) { meta.set(k, JSON.stringify(v)); },
      async blobPoser(sha, octets, mime) { blobs.set(sha, { octets, mime }); },
      async blob(sha) { return blobs.get(sha) || null; },
      async blobsListe() { return [...blobs.keys()]; },
      fermer() {},
    };
  }

  function stockageIndexedDB(nomBase) {
    const NOM = nomBase || "cartable";
    let db = null;
    const req = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
    const tx = (magasins, mode, fn) => new Promise((ok, ko) => {
      const t = db.transaction(magasins, mode); let res;
      t.oncomplete = () => ok(res); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error);
      res = fn(t);
    });
    return {
      nom: "indexeddb",
      async ouvrir() {
        if (db) return;
        const r = indexedDB.open(NOM, 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore("ops", { keyPath: "id" });
          d.createObjectStore("attente");
          d.createObjectStore("meta");
          d.createObjectStore("blobs");
        };
        db = await req(r);
        // demande au navigateur de ne pas effacer les données en cas de manque de place
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* rien */ }
      },
      async toutesOps() { let l; await tx(["ops"], "readonly", (t) => { req(t.objectStore("ops").getAll()).then((x) => { l = x; }); }); return l; },
      async ajouterOps(l, locales) {
        await tx(["ops", "attente"], "readwrite", (t) => {
          const s = t.objectStore("ops"), a = t.objectStore("attente");
          for (const o of l) { s.put(o); if (locales) a.put(1, o.id); }
        });
      },
      async enAttente() {
        let l = [];
        await tx(["ops", "attente"], "readonly", (t) => {
          req(t.objectStore("attente").getAllKeys()).then((ids) => {
            const s = t.objectStore("ops");
            for (const i of ids) req(s.get(i)).then((o) => { if (o) l.push(o); });
          });
        });
        return l;
      },
      async marquerEnvoyees(ids) { await tx(["attente"], "readwrite", (t) => { const a = t.objectStore("attente"); for (const i of ids) a.delete(i); }); },
      async meta(k) { let v; await tx(["meta"], "readonly", (t) => { req(t.objectStore("meta").get(k)).then((x) => { v = x; }); }); return v; },
      async metaPoser(k, v) { await tx(["meta"], "readwrite", (t) => { t.objectStore("meta").put(v, k); }); },
      async blobPoser(sha, octets, mime) { await tx(["blobs"], "readwrite", (t) => { t.objectStore("blobs").put({ octets, mime }, sha); }); },
      async blob(sha) { let v = null; await tx(["blobs"], "readonly", (t) => { req(t.objectStore("blobs").get(sha)).then((x) => { v = x || null; }); }); return v; },
      async blobsListe() { let l; await tx(["blobs"], "readonly", (t) => { req(t.objectStore("blobs").getAllKeys()).then((x) => { l = x; }); }); return l; },
      fermer() { if (db) db.close(); db = null; },
    };
  }

  // ------------------------------------------------------------------ outils texte (recherche par la voix)
  function plat(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  // ------------------------------------------------------------------ le Cartable (état + actions)
  function Cartable(options) {
    options = options || {};
    const stockage = options.stockage || stockageMemoire();
    const ecouteurs = { change: new Set(), synchro: new Set() };
    const objets = new Map();          // id -> objet (valeurs)       NE PAS MODIFIER depuis l'extérieur
    const dates = new Map();           // id -> { champ: hlc }
    const enfantsDe = new Map();       // parent -> Set(id)           (index, recalculé à chaque changement de place)
    const traitsDe = new Map();        // feuille -> Set(id trait)
    let appareil = null, horloge = null, ouvert = false;
    let lot = null;                    // transaction en cours : { ops, ids, annul }
    const annulables = [], refaisables = [];
    let ecritures = Promise.resolve();
    let synchro = null;
    let transportC = null, envoiC = false, minuteurC = null;   // 30/11 envoi des commentaires vidéo

    const emettre = (nom, ...args) => { for (const f of ecouteurs[nom]) { try { f(...args); } catch (e) { console.error("[cartable]", e); } } };

    function indexer(id, avant, apres) {
      const pa = avant && avant.p, pb = apres && apres.p;
      if (pa === pb) return;
      const type = objets.get(id) && objets.get(id).type;
      const table = type === "trait" ? traitsDe : enfantsDe;
      if (pa && table.has(pa)) table.get(pa).delete(id);
      if (pb) { if (!table.has(pb)) table.set(pb, new Set()); table.get(pb).add(id); }
    }

    // applique une opération (locale ou distante) ; renvoie true si quelque chose a changé
    function appliquer(op, touches) {
      if (validerOp(op)) return false;
      let o = objets.get(op.o), d = dates.get(op.o), change = false;
      if (!o) { o = { id: op.o }; d = {}; objets.set(op.o, o); dates.set(op.o, d); }
      // le type d'abord (la validation des autres champs en dépend)
      const noms = Object.keys(op.c).sort((x, y) => (x === "type" ? -1 : y === "type" ? 1 : 0));
      for (const nom of noms) {
        const v = validerChamp(nom === "type" ? null : (o.type || op.c.type), nom, op.c[nom]);
        if (v === undefined) continue;
        if (d[nom] && d[nom] >= op.t) continue;                 // une écriture plus récente est déjà là
        if (nom === "type" && o.type && o.type !== v) continue; // le type ne change jamais
        if (nom === "d" && o.d) continue;                        // un trait ne change jamais de dessin
        const avant = o[nom];
        d[nom] = op.t;
        if (v === null) delete o[nom]; else o[nom] = v;
        if (nom === "place") indexer(op.o, avant, v);
        change = true;
      }
      if (change && touches) {
        touches.add(op.o);
        if (o.type === "trait" && o.place) touches.add(o.place.p);
      }
      return change;
    }

    function nouvelId() { return appareil + "-" + Date.now().toString(36) + hasard(6); }

    // écrit des champs (localement) : une opération, appliquée tout de suite, enregistrée et envoyée plus tard
    function ecrire(id, champs, pasAnnulable) {
      if (!ouvert) throw new Error("cartable pas encore prêt (attends cartable.pret)");
      const o = objets.get(id);
      const avant = {};
      for (const k of Object.keys(champs)) avant[k] = o && k in o ? clone(o[k]) : null;
      const op = { id: appareil + "." + Date.now().toString(36) + hasard(8), o: id, c: champs, t: horloge.tic() };
      const err = validerOp(op); if (err) throw new Error("opération refusée : " + err);
      const enCours = lot || { ops: [], ids: new Set(), annul: [] };
      appliquer(op, enCours.ids);
      enCours.ops.push(op);
      if (!pasAnnulable) enCours.annul.push({ id, avant });
      if (!lot) terminerLot(enCours);
      return op;
    }
    function clone(v) { return v && typeof v === "object" ? JSON.parse(JSON.stringify(v)) : v; }

    function terminerLot(l, pasHistorique) {
      if (!l.ops.length) return;
      const ops = l.ops;
      ecritures = ecritures.then(() => stockage.ajouterOps(ops, true)).catch((e) => console.error("[cartable] stockage", e));
      if (l.annul.length && !pasHistorique) { annulables.push(l.annul); if (annulables.length > 200) annulables.shift(); refaisables.length = 0; }
      if (l.ids.size) emettre("change", { ids: [...l.ids], origine: "local" });
      if (synchro) synchro.reveiller();
    }

    function transaction(fn) {
      if (lot) return fn();
      lot = { ops: [], ids: new Set(), annul: [] };
      let r;
      try { r = fn(); } finally { const l = lot; lot = null; terminerLot(l); }
      return r;
    }

    function rejouer(pile, autre) {
      const etapes = pile.pop(); if (!etapes) return false;
      lot = { ops: [], ids: new Set(), annul: [] };
      const inverse = [];
      try {
        for (const { id, avant } of [...etapes].reverse()) {
          const o = objets.get(id) || {};
          const maintenant = {};
          for (const k of Object.keys(avant)) maintenant[k] = k in o ? clone(o[k]) : null;
          inverse.push({ id, avant: maintenant });
          ecrire(id, avant, true);
        }
      } finally { const l = lot; lot = null; terminerLot(l, true); }
      autre.push(inverse);
      return true;
    }

    // ---- lecture
    const vivant = (o) => o && o.type && !o.supprime;
    function trierPlace(l) {
      return l.sort((a, b) => (a.place.r < b.place.r ? -1 : a.place.r > b.place.r ? 1 : a.id < b.id ? -1 : 1));
    }
    function enfants(parent, opts) {
      const avecCorbeille = opts && opts.corbeille;
      const s = enfantsDe.get(parent || BUREAU);
      const l = s ? [...s].map((i) => objets.get(i)).filter((o) => o && o.type && o.place && (avecCorbeille || !o.supprime)) : [];
      // objets dont le parent n'existe pas (encore) ou est à la corbeille : ils restent visibles sur le bureau
      if ((parent || BUREAU) === BUREAU) {
        for (const [p, ids] of enfantsDe) {
          if (p === BUREAU) continue;
          const po = objets.get(p);
          if (po && po.type) continue;            // parent connu (même à la corbeille : ses pages partent avec lui)
          for (const i of ids) { const o = objets.get(i); if (o && o.type && (avecCorbeille || !o.supprime)) l.push(o); }
        }
      }
      return trierPlace(l);
    }
    function traits(feuille) {
      const s = traitsDe.get(feuille);
      return s ? [...s].map((i) => objets.get(i)).filter((o) => vivant(o) && o.d).sort((a, b) => (a.d.t0 - b.d.t0) || (a.id < b.id ? -1 : 1)) : [];
    }
    function rangFin(parent) {
      const l = enfants(parent, { corbeille: true });
      return rangEntre(l.length ? l[l.length - 1].place.r : "", null);
    }
    function rangA(parent, index, sauf) {
      const l = enfants(parent).filter((o) => o.id !== sauf);
      const i = Math.max(0, Math.min(index == null ? l.length : index, l.length));
      return rangEntre(i > 0 ? l[i - 1].place.r : "", i < l.length ? l[i].place.r : null);
    }
    function verifierParent(type, parent) {
      if (parent === BUREAU) return;
      const p = objets.get(parent);
      if (!vivant(p)) throw new Error("rangement : « " + parent + " » n'existe pas");
      if (type === "trait" ? p.type !== "feuille" : !["classeur", "cahier", "intercalaire"].includes(p.type) && type !== "intercalaire")
        throw new Error("rangement : impossible de mettre un(e) " + type + " dans un(e) " + p.type);
      if (["classeur", "cahier"].includes(type)) throw new Error("un classeur ou un cahier se range sur le bureau");
    }

    const api = {
      VERSION, BUREAU,
      get appareil() { return appareil; },
      pret: null,
      on(nom, f) { ecouteurs[nom].add(f); return () => ecouteurs[nom].delete(f); },
      obtenir: (id) => objets.get(id) || null,
      enfants, traits,
      bureau: () => enfants(BUREAU),
      tous(type) { return [...objets.values()].filter((o) => vivant(o) && (!type || o.type === type)); },
      corbeille() { return [...objets.values()].filter((o) => o.type && o.supprime && o.type !== "trait"); },
      chemin(id) {                                         // [bureau, classeur, …, objet]
        const l = []; let o = objets.get(id), n = 0;
        while (o && n++ < 20) { l.unshift(o.id); if (!o.place || o.place.p === BUREAU) break; o = objets.get(o.place.p); }
        return [BUREAU, ...l];
      },
      transaction,

      creerFeuille(opts) {
        opts = opts || {};
        const dans = opts.dans || BUREAU;
        verifierParent("feuille", dans);
        const id = nouvelId();
        const c = { type: "feuille", papier: opts.papier || "blanc", place: { p: dans, r: dans === BUREAU && opts.index == null ? rangFin(dans) : rangA(dans, opts.index) },
                    format: opts.format || { l: 210, h: 297 }, cree: Date.now(), par: appareil };
        if (opts.titre) c.titre = String(opts.titre).slice(0, 200);
        if (opts.pos) c.pos = opts.pos;
        if (opts.couleur) c.couleur = opts.couleur;
        if (opts.image) c.image = opts.image;
        ecrire(id, c);
        return id;
      },
      creerClasseur(opts) {
        opts = opts || {};
        const id = nouvelId();
        const c = { type: "classeur", titre: String(opts.titre || "Classeur").slice(0, 200), couleur: opts.couleur || "#2f5d8a",
                    place: { p: BUREAU, r: rangFin(BUREAU) }, cree: Date.now(), par: appareil };
        if (opts.pos) c.pos = opts.pos;
        ecrire(id, c);
        return id;
      },
      creerCahier(opts) {
        opts = opts || {};
        return transaction(() => {
          const id = nouvelId();
          const c = { type: "cahier", titre: String(opts.titre || "Cahier").slice(0, 200), couleur: opts.couleur || "#8a3b2f",
                      papier: opts.papier || "seyes", place: { p: BUREAU, r: rangFin(BUREAU) }, cree: Date.now(), par: appareil };
          if (opts.pos) c.pos = opts.pos;
          ecrire(id, c);
          const n = Math.max(0, Math.min(opts.pages == null ? 4 : opts.pages, 400));
          for (let i = 0; i < n; i++) api.creerFeuille({ dans: id, papier: c.papier });
          return id;
        });
      },
      ajouterPage(parent, opts) {
        opts = opts || {};
        const p = objets.get(parent);
        return api.creerFeuille({ ...opts, dans: parent, papier: opts.papier || (p && p.papier) || "blanc" });
      },
      creerIntercalaire(classeur, titre, index) {
        verifierParent("intercalaire", classeur);
        const id = nouvelId();
        ecrire(id, { type: "intercalaire", titre: String(titre || "").slice(0, 200), place: { p: classeur, r: rangA(classeur, index) }, cree: Date.now(), par: appareil });
        return id;
      },

      // ---- bouger
      poser(id, pos) {                                    // position sur le bureau (x, y, angle a en degrés, échelle s)
        const o = objets.get(id); if (!vivant(o)) return;
        ecrire(id, { pos: { x: pos.x, y: pos.y, a: pos.a || 0, s: pos.s || (o.pos && o.pos.s) || 1 } });
      },
      dessus(id) {                                         // passe au-dessus des autres objets du bureau
        const o = objets.get(id); if (!vivant(o) || !o.place) return;
        const l = enfants(o.place.p);
        if (l.length && l[l.length - 1].id === id) return;
        ecrire(id, { place: { p: o.place.p, r: rangFin(o.place.p) } });
      },
      ranger(id, parent, index, plus) {                    // dans un classeur/cahier (index = position, sinon à la fin) ; plus = champs écrits dans la MÊME opération (01/12)
        const o = objets.get(id); if (!vivant(o)) throw new Error("introuvable : " + id);
        parent = parent || BUREAU;
        verifierParent(o.type, parent);
        if (parent === id || api.chemin(parent).includes(id)) throw new Error("rangement circulaire");
        const c = { place: { p: parent, r: rangA(parent, index, id) } };
        if (plus && typeof plus === "object") Object.assign(c, plus);
        ecrire(id, c);
      },
      sortir(id, pos) {                                     // remet sur le bureau, au-dessus
        return transaction(() => { api.ranger(id, BUREAU); if (pos) api.poser(id, pos); });
      },
      reordonner(id, index) {                               // change de position dans son parent
        const o = objets.get(id); if (!vivant(o) || !o.place) return;
        api.ranger(id, o.place.p, index);
      },
      reordonnerTout(parent, ids) {                         // donne l'ordre complet (seules les pages déplacées changent)
        return transaction(() => {
          const voulu = ids.filter((i) => vivant(objets.get(i)));
          // on garde la plus longue sous-suite déjà dans l'ordre et on ne déplace que les autres : moins d'écritures,
          // et deux appareils qui réorganisent des pages différentes ne se marchent pas dessus
          const actuel = enfants(parent).map((o) => o.id);
          const pos = new Map(actuel.map((x, i) => [x, i]));
          const garde = plusLongueCroissante(voulu.map((x) => (pos.has(x) ? pos.get(x) : -1)));
          const fixes = new Set(garde.map((k) => voulu[k]));
          for (let i = 0; i < voulu.length; i++) {
            if (fixes.has(voulu[i])) continue;
            const prec = i > 0 ? objets.get(voulu[i - 1]).place.r : "";
            let suiv = null;
            for (let j = i + 1; j < voulu.length; j++) if (fixes.has(voulu[j])) { suiv = objets.get(voulu[j]).place.r; break; }
            const o = objets.get(voulu[i]);
            if (o.place.p !== parent) verifierParent(o.type, parent);
            ecrire(voulu[i], { place: { p: parent, r: rangEntre(prec, suiv) } });
          }
        });
      },
      // 30/11 intercalaires (modèle « plat ») : un intercalaire est un enfant du classeur ; les feuilles qui le suivent, jusqu'au
      // prochain intercalaire, sont sa section. -> [{ inter: objet|null, feuilles: [objets] }] (la 1re section = avant tout intercalaire)
      sections(parent) {
        const out = [{ inter: null, feuilles: [] }];
        for (const o of enfants(parent)) {
          if (o.type === "intercalaire") out.push({ inter: o, feuilles: [] });
          else if (o.type === "feuille") out[out.length - 1].feuilles.push(o);
        }
        return out;
      },
      // 30/11 les feuilles d'UNE section en blocs : une partition repliée = un bloc { couv, feuilles }, une feuille seule aussi
      // (les devoirs et le reste du classeur sont deux vues : jamais dans le même bloc)
      blocsDoc(feuilles) {
        const out = [], par = new Map();
        for (const o of feuilles) {
          const d = docDe(o), cle = d && d.id + (o.ext_devoir ? "|d" : "|");
          let b = cle && par.get(cle);
          if (!b) { b = { couv: o, feuilles: [] }; out.push(b); if (cle) par.set(cle, b); }
          b.feuilles.push(o);
          if (d && d.n < docDe(b.couv).n) b.couv = o;
        }
        return out;
      },
      docDe,
      // 16/12 la dernière fois qu'une page a été touchée (ses champs ou son encre), en ms ; 0 = inconnu (repli : sa création)
      modifiee(id) {
        let m = 0;
        const lire = (x) => { const d = dates.get(x); if (d) for (const h of Object.values(d)) { const t = lireHLC(h); if (t && t.ms > m) m = t.ms; } };
        lire(id);
        const tr = traitsDe.get(id); if (tr) for (const t of tr) lire(t);
        const o = objets.get(id);
        return m || (o && o.cree) || 0;
      },
      // trie les feuilles d'un classeur : "recent" | "ancien" (date de création), "titre" (A→Z, sans titre à la fin), "origine"
      // (remet l'ordre d'avant le premier tri, gardé dans ext_ordreAvant). Rien n'est jeté. Avec des intercalaires : on trie DANS
      // chaque section (les pages ne changent pas d'intercalaire). -> { change, mode, retour? }
      ordonner(parent, mode) {
        const k = objets.get(parent);
        if (!vivant(k) || !["classeur", "cahier", "intercalaire"].includes(k.type)) throw new Error("ordre : classeur introuvable");
        const tous = enfants(parent).filter((o) => o.type === "feuille" || o.type === "intercalaire");
        const avant = tous.map((o) => o.id);
        let voulu;
        if (mode === "origine") {
          const sauve = Array.isArray(k.ext_ordreAvant) ? k.ext_ordreAvant : null;
          if (!sauve) return { change: false, mode, retour: false };
          const reste = new Set(avant);
          voulu = sauve.filter((i) => reste.delete(i));
          // ajoutées depuis : à la suite (sans intercalaire) ; avec intercalaires, juste après ce qui les précède aujourd'hui (même section)
          const avecInter = tous.some((o) => o.type === "intercalaire");
          if (!avecInter) voulu.push(...avant.filter((i) => reste.has(i)));
          else for (let i = 0; i < avant.length; i++) {
            if (!reste.has(avant[i])) continue;
            let j = -1; for (let b = i - 1; b >= 0 && j < 0; b--) j = voulu.indexOf(avant[b]);
            voulu.splice(j + 1, 0, avant[i]);
          }
          return transaction(() => {
            if (voulu.join() !== avant.join()) api.reordonnerTout(parent, voulu);
            ecrire(parent, { ext_ordreAvant: null });
            return { change: voulu.join() !== avant.join(), mode, retour: true };
          });
        }
        let cmp;
        if (mode === "recent") cmp = (a, b) => (b.cree || 0) - (a.cree || 0);
        else if (mode === "ancien") cmp = (a, b) => (a.cree || 0) - (b.cree || 0);
        else if (mode === "titre") {
          const t = (o) => String(o.titre || "").trim();
          cmp = (a, b) => (!t(a) - !t(b)) || (t(a) && t(b) ? t(a).localeCompare(t(b), "fr", { numeric: true, sensitivity: "base" }) : 0);
        } else throw new Error("ordre : tri inconnu « " + mode + " »");
        const rang = new Map(avant.map((x, i) => [x, i]));
        voulu = [];
        for (const sec of api.sections(parent)) {
          if (sec.inter) voulu.push(sec.inter.id);
          const blocs = api.blocsDoc(sec.feuilles).sort((a, b) => cmp(a.couv, b.couv) || rang.get(a.couv.id) - rang.get(b.couv.id));
          for (const b of blocs) voulu.push(...b.feuilles.map((o) => o.id));              // 30/11 une partition repliée reste entière, dans son ordre
        }
        return transaction(() => {
          if (!Array.isArray(k.ext_ordreAvant) && voulu.join() !== avant.join()) ecrire(parent, { ext_ordreAvant: avant.slice(0, 1200) });
          if (voulu.join() !== avant.join()) api.reordonnerTout(parent, voulu);
          return { change: voulu.join() !== avant.join(), mode };
        });
      },
      renommer(id, titre) { ecrire(id, { titre: String(titre || "").slice(0, 200) }); },
      modifier(id, champs) { return ecrire(id, champs); },   // champs libres : préfixe ext_ (voir API.md)

      // ---- 30/11 commentaires timecodés d'une page vidéo : un champ par note (ext_vn<id>) -> deux appareils qui commentent
      // en même temps ne s'écrasent pas. La note part vers Nova (transport.commentaire) ; hors ligne elle attend ici (stockée,
      // synchronisée) et SEUL l'appareil qui l'a écrite la renvoie, jusqu'à la réponse ok (le serveur dédoublonne par id).
      commenterVideo(feuille, n) {
        const o = objets.get(feuille);
        if (!o || o.type !== "feuille" || !o.ext_video) throw new Error("pas une page vidéo");
        const texte = String((n && n.texte) || "").replace(/[\x00-\x1f]+/g, " ").trim().slice(0, 1000);
        if (!texte) throw new Error("commentaire vide");
        const t = Math.max(0, Math.min(36000, Math.round((+(n && n.t) || 0) * 100) / 100));
        const impose = /^[a-z0-9]{12}$/.test(String((n && n.id) || ""));       // une dictée en attente a un identifiant fixe : jamais deux fois la même
        if (impose && ("ext_vn" + n.id) in o) return "ext_vn" + n.id;
        const id = impose ? n.id : hasard(12), ve = String((n && n.version != null ? n.version : o.ext_video.version) || "").slice(0, 20);
        ecrire(feuille, { ["ext_vn" + id]: { id: appareil + "-" + id, t, texte, titre: String((n && n.titre) || o.titre || "").slice(0, 200), version: ve,   // le titre et la version AU MOMENT de l'écriture
                           source: n && n.source === "voix" ? "voix" : "texte", cree: Date.now(), par: appareil, envoye: 0 } });
        setTimeout(() => api.envoyerCommentaires().catch(() => {}), 0);
        return "ext_vn" + id;
      },
      notesVideo(feuille) {
        const o = objets.get(feuille); if (!o) return [];
        return Object.keys(o).filter((k) => /^ext_vn[a-z0-9]{12}$/.test(k) && o[k] && typeof o[k] === "object" && !o[k].efface)
          .map((k) => Object.assign({ champ: k }, o[k])).sort((a, b) => a.t - b.t || a.cree - b.cree);
      },
      effacerNoteVideo(feuille, champ) { if (/^ext_vn[a-z0-9]{12}$/.test(champ)) ecrire(feuille, { [champ]: null }); },
      async transcrire(octets, mime) {                     // 30/11 dictée d'un commentaire : l'audio part au serveur (Whisper de Nova)
        if (!transportC || typeof transportC.transcrire !== "function") throw new Error("pas de dictée ici");
        const r = await transportC.transcrire(octets, mime);
        if (!r || typeof r.texte !== "string") throw new Error((r && r.erreur) || "dictée pas comprise");
        return String(r.texte || "").trim();
      },
      commentairesEnAttente() {                            // les miennes, pas encore reçues par Nova
        const l = [];
        for (const o of objets.values()) if (vivant(o) && o.type === "feuille" && o.ext_video)
          for (const n of api.notesVideo(o.id)) if (n.par === appareil && !n.envoye) l.push({ feuille: o.id, note: n });
        return l;
      },
      async envoyerCommentaires() {
        if (!transportC || typeof transportC.commentaire !== "function" || envoiC) return { envoyes: 0, attente: api.commentairesEnAttente().length };
        envoiC = true; let envoyes = 0, erreur = "";
        try {
          for (const { feuille, note } of api.commentairesEnAttente()) {
            const o = objets.get(feuille), k = o && o.place ? objets.get(o.place.p) : null;
            let inter = "";
            if (k) for (const s of api.sections(k.id)) if (s.inter && s.feuilles.some((f) => f.id === feuille)) inter = s.inter.titre || "";
            let r;
            try {
              r = await transportC.commentaire({ id: note.id, t: note.t, texte: note.texte, source: note.source, titre: note.titre || (o && o.titre) || "vidéo", version: note.version || "",
                                                 classeur: (k && k.titre) || "", intercalaire: inter, appareil });
            } catch (e) {
              erreur = String((e && e.message) || e).slice(0, 200);
              if (/serveur : 400/.test(erreur)) continue;    // cette note-là est refusée : elle ne bloque pas les suivantes
              break;                                        // hors ligne : on réessaiera
            }
            if (r && r.ok) { const cur = objets.get(feuille)[note.champ]; if (cur) { ecrire(feuille, { [note.champ]: Object.assign({}, cur, { envoye: Date.now() }) }); envoyes++; } }
            else { erreur = String((r && r.erreur) || "refusé").slice(0, 200); break; }
          }
        } finally { envoiC = false; }
        const res = { envoyes, attente: api.commentairesEnAttente().length, erreur };
        if (envoyes || erreur) emettre("synchro", { commentaires: res });
        return res;
      },

      // ---- encre
      ajouterTrait(feuille, d) {
        const f = objets.get(feuille);
        if (!vivant(f) || f.type !== "feuille") throw new Error("trait : feuille introuvable");
        const id = nouvelId();
        ecrire(id, { type: "trait", place: { p: feuille, r: "1" }, d: { pts: d.pts, c: d.c, e: d.e, outil: d.outil, t0: d.t0 || Date.now() } });
        return id;
      },
      effacerTrait(id) { ecrire(id, { supprime: true }); },
      mettreAuPropre(feuille, propre, texte) { const c = { propre }; if (typeof texte === "string") c.texte = texte; ecrire(feuille, c); },

      // ---- images (photos, scans)
      async ajouterImage(octets, opts) {
        opts = opts || {};
        const o = await enOctets(octets);
        if (o.length > MAX_IMAGE) throw new Error("image trop grosse (20 Mo maximum)");
        const sha = await sha256(o);
        const mime = opts.mime || "image/jpeg";
        await stockage.blobPoser(sha, o, mime);
        const blobsAEnvoyer = (await stockage.meta("blobsAEnvoyer")) || [];
        if (!blobsAEnvoyer.includes(sha)) { blobsAEnvoyer.push(sha); await stockage.metaPoser("blobsAEnvoyer", blobsAEnvoyer); }
        const l = opts.l || 1000, h = opts.h || 1414;
        return api.creerFeuille({ papier: "photo", titre: opts.titre || "Photo", dans: opts.dans, pos: opts.pos, index: opts.index,
                                  image: { sha, l, h, mime }, format: opts.format || { l: 210, h: Math.round(210 * h / l) } });
      },
      // un fichier quelconque gardé comme une image (même stockage local, même synchro) : le MusicXML d'une partition lue (agent E)
      async ajouterBlob(octets, mime) {
        const o = await enOctets(octets);
        if (!o.length || o.length > MAX_IMAGE) throw new Error("fichier vide ou trop gros (20 Mo maximum)");
        const sha = await sha256(o);
        await stockage.blobPoser(sha, o, mime || "image/vnd.cartable.partition");
        const blobsAEnvoyer = (await stockage.meta("blobsAEnvoyer")) || [];
        if (!blobsAEnvoyer.includes(sha)) { blobsAEnvoyer.push(sha); await stockage.metaPoser("blobsAEnvoyer", blobsAEnvoyer); }
        return sha;
      },
      async image(sha) {                                    // -> { octets: Uint8Array, mime } ou null (pas encore arrivée)
        const b = await stockage.blob(sha);
        if (b || !synchro) return b;
        return synchro.chercherBlob(sha);
      },
      async imageLocale(sha) { return stockage.blob(sha); },   // 30/11 seulement ce qui est déjà sur cet appareil (jamais d'attente réseau) : pages d'un livre
      async urlImage(sha) {                                 // pages seulement : une adresse blob: à mettre dans <img>
        const b = await api.image(sha); if (!b) return null;
        return URL.createObjectURL(new Blob([b.octets], { type: b.mime }));
      },

      // ---- corbeille (rien n'est jamais effacé pour de bon)
      jeter(id) { ecrire(id, { supprime: true }); },
      restaurer(id) {
        transaction(() => {
          const o = objets.get(id); if (!o) return;
          ecrire(id, { supprime: false });
          if (o.place && o.place.p !== BUREAU) { const p = objets.get(o.place.p); if (!vivant(p)) api.ranger(id, BUREAU); }
        });
      },

      // ---- annuler / refaire (local)
      annuler: () => rejouer(annulables, refaisables),
      refaire: () => rejouer(refaisables, annulables),
      peutAnnuler: () => annulables.length > 0,
      peutRefaire: () => refaisables.length > 0,

      // ---- Nova : retrouver par des mots
      trouver(mots, opts) {
        const t = opts && opts.type;
        const m = plat(mots).replace(/^(le|la|les|mon|ma|mes|un|une|du|de|des|l) /, "").replace(/^(classeur|cahier|feuille|page|partition|photo|livre|coffret) (de |d |du )?/, "");
        let meilleur = null, score = 0;
        for (const o of objets.values()) {
          if (!vivant(o) || o.type === "trait" || (t ? o.type !== t : o.type === "intercalaire")) continue;   // un intercalaire seulement si on le demande
          const ti = plat(o.titre);
          if (!ti) continue;
          let s = 0;
          if (ti === m) s = 100; else if (ti.startsWith(m) || m.startsWith(ti)) s = 80; else if (ti.includes(m) || m.includes(ti)) s = 60;
          else { const a = new Set(m.split(" ")); const b = ti.split(" ").filter((x) => a.has(x)).length; s = b ? 30 + b * 10 : 0; }
          if (s > score || (s === score && meilleur && (o.cree || 0) > (meilleur.cree || 0))) { score = s; meilleur = o; }
        }
        if (opts && opts.avecScore) return meilleur ? { o: meilleur, s: score } : null;   // 16/12 Nova compare classeur / intercalaire / page
        return meilleur;
      },
      dernier(filtre) {                                    // le dernier objet créé (ex. « la photo » = dernière photo)
        let m = null;
        for (const o of objets.values()) if (vivant(o) && o.type !== "trait" && (!filtre || filtre(o)) && (!m || (o.cree || 0) > (m.cree || 0))) m = o;
        return m;
      },
      resume() {                                            // vue légère (sans encre) pour Nova
        const bref = (o) => ({ id: o.id, type: o.type, titre: o.titre || "", papier: o.papier, pages: ["classeur", "cahier"].includes(o.type) ? enfants(o.id).filter((x) => x.type === "feuille").length : undefined,
          livre: o.ext_livre ? true : undefined, coffret: o.ext_coffret === true ? true : undefined, dans: typeof o.ext_coffret === "string" ? o.ext_coffret : undefined });
        return {
          appareil, objets: objets.size,
          bureau: enfants(BUREAU).map(bref),
          classeurs: api.tous("classeur").map(bref), cahiers: api.tous("cahier").map(bref),
          synchro: synchro ? synchro.etat() : { etat: "sans-synchro" },
        };
      },

      // ---- synchro (le transport est donné par l'hôte : Electron, téléphone, tests)
      brancher(transport, reglages) {
        if (synchro) synchro.arreter();
        synchro = transport ? Synchro(api, interne, transport, reglages || {}) : null;
        if (synchro) synchro.demarrer();
        transportC = transport || null; clearInterval(minuteurC); minuteurC = null;
        if (transportC && typeof transportC.commentaire === "function" && !(reglages && reglages.sansEnvoiAuto)) {
          const go = () => { if (api.commentairesEnAttente().length) api.envoyerCommentaires().catch(() => {}); };
          minuteurC = setInterval(go, (reglages && reglages.commentairesMs) || 20000);
          if (minuteurC && minuteurC.unref) minuteurC.unref();
          if (typeof window !== "undefined" && window.addEventListener && !api.__enLigneC) { api.__enLigneC = true; window.addEventListener("online", () => go()); }
          setTimeout(go, 1500);
        }
        return synchro;
      },
      synchro: () => (synchro ? synchro.etat() : { etat: "sans-synchro" }),
      async fermer() { if (synchro) synchro.arreter(); clearInterval(minuteurC); transportC = null; await ecritures; stockage.fermer(); },
      // pour les tests et les outils
      async attendreEcritures() { await ecritures; },
      async aEnvoyer() { await ecritures; return (await stockage.enAttente()).length; },   // modifications pas encore reçues par le serveur
    };

    // accès réservé à la synchro
    const interne = {
      stockage,
      emettre,
      appliquerDistantes(ops) {
        const touches = new Set(), nouvelles = [];
        for (const op of ops) {
          if (validerOp(op)) continue;
          horloge.recevoir(op.t);
          nouvelles.push(op);
          appliquer(op, touches);
        }
        if (nouvelles.length) ecritures = ecritures.then(() => stockage.ajouterOps(nouvelles, false)).catch((e) => console.error("[cartable] stockage", e));
        if (touches.size) emettre("change", { ids: [...touches], origine: "distant" });
        return touches.size;
      },
      sauverHorloge() { return stockage.metaPoser("horloge", horloge.etat()); },
      get ecritures() { return ecritures; },
    };

    api.pret = (async () => {
      await stockage.ouvrir();
      appareil = options.appareil || (await stockage.meta("appareil"));
      if (!appareil || !RE_APPAREIL.test(appareil)) appareil = (options.prefixe || "a").replace(/[^a-z0-9]/g, "").slice(0, 4) + hasard(8);
      if ((await stockage.meta("appareil")) !== appareil) await stockage.metaPoser("appareil", appareil);
      horloge = Horloge(appareil, options.maintenant);
      horloge.restaurer(await stockage.meta("horloge"));
      const ops = await stockage.toutesOps();
      for (const op of ops) { horloge.recevoir(op.t); appliquer(op, null); }
      ouvert = true;
      emettre("change", { ids: [...objets.keys()], origine: "chargement" });
      return api;
    })();
    return api;
  }

  function plusLongueCroissante(a) {              // indices de la plus longue sous-suite strictement croissante (valeurs >= 0)
    const p = new Array(a.length), m = [];
    for (let i = 0; i < a.length; i++) {
      if (a[i] < 0) continue;
      let lo = 0, hi = m.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (a[m[mid]] < a[i]) lo = mid + 1; else hi = mid; }
      p[i] = lo > 0 ? m[lo - 1] : -1;
      m[lo] = i;
    }
    const r = []; let k = m.length ? m[m.length - 1] : -1;
    while (k >= 0) { r.unshift(k); k = p[k]; }
    return r;
  }

  // ------------------------------------------------------------------ synchro
  // transport = {
  //   pousser(ops) -> { acceptes: [id], seq }            (POST /api/cartable/ops)
  //   tirer(apres, attenteS) -> { ops: [op], seq }       (GET  /api/cartable/ops?apres=&attente=)
  //   blobEnvoyer(sha, octets, mime) -> true             (POST /api/cartable/blob/<sha>)
  //   blobRecevoir(sha) -> { octets, mime } | null       (GET  /api/cartable/blob/<sha>)
  // }  Toute erreur (réseau coupé…) = on réessaie plus tard ; rien n'est perdu (tout est d'abord en local).
  function Synchro(api, interne, transport, reglages) {
    const st = interne.stockage;
    let actif = false, etat = "hors-ligne", derniere = 0, erreur = "";
    let attenteEnvoi = null, enEnvoi = false, delai = 1000, curseur = 0;
    const attenteTirage = reglages.attente == null ? 20 : reglages.attente;
    const changerEtat = (e, err) => {
      if (e !== etat || (err || "") !== erreur) { etat = e; erreur = err || ""; interne.emettre("synchro", { etat, erreur, derniere }); }
    };
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));

    async function envoyer() {
      if (enEnvoi || !actif) return; enEnvoi = true;
      try {
        await interne.ecritures;
        for (;;) {
          const l = (await st.enAttente()).slice(0, 200);
          if (!l.length) break;
          const r = await transport.pousser(l);
          const ok = (r && r.acceptes) || [];
          const refuses = (r && r.refuses) || [];
          await st.marquerEnvoyees([...ok, ...refuses.map((x) => x.id)]);   // refusée = invalide, inutile d'insister
          if (!ok.length && !refuses.length) throw new Error("le serveur n'a rien pris");
        }
      } catch (e) { rate(e); return; } finally { enEnvoi = false; }
      // 30/11 : les fichiers (une vidéo = jusqu'à 20 Mo) partent à part : pendant ce temps, les modifications des pages passent
      if (enBlobs) { encore = true; return; }
      if (Date.now() < blobsApres) return;                // un envoi vient d'échouer : son minuteur le relance (jamais 20 Mo en boucle)
      enBlobs = true;
      try {
        do { encore = false; await envoyerBlobs(); } while (encore && actif);
        derniere = Date.now();
        delai = delaiBlobs = 1000;
        if (etat !== "a-jour") changerEtat("a-jour");
      } catch (e) {
        blobsApres = Date.now() + delaiBlobs;
        setTimeout(() => api_reveiller(), delaiBlobs + 5); delaiBlobs = Math.min(delaiBlobs * 2, 60000);
        changerEtat("hors-ligne", String(e && e.message || e));
      } finally { enBlobs = false; }
    }
    let enBlobs = false, encore = false, blobsApres = 0, delaiBlobs = 1000;
    const refuses = new Map();                            // sha -> moment du prochain essai (fichier refusé par le serveur : toutes les 10 min)
    function rate(e) {
      changerEtat("hors-ligne", String(e && e.message || e));
      setTimeout(() => api_reveiller(), delai); delai = Math.min(delai * 2, 60000);
    }
    async function envoyerBlobs() {
      const vus = new Set();
      for (;;) {
        if (!actif) return;
                                                // relue à chaque fois : un fichier ajouté pendant l'envoi part aussi
        const sha = ((await st.meta("blobsAEnvoyer")) || []).find((x) => !vus.has(x) && !((refuses.get(x) || 0) > Date.now()));
        if (!sha) break;
        vus.add(sha);
        const b = await st.blob(sha);
        try { if (b) await transport.blobEnvoyer(sha, b.octets, b.mime); }
        catch (e) {                                       // refusé par le serveur : il reste en attente, les autres partent quand même
          if (!/serveur : (400|413|415)/.test(String(e && e.message))) throw e;
          refuses.set(sha, Date.now() + 600000);
          setTimeout(() => api_reveiller(), 600100).unref?.();
          continue;
        }
        const reste = ((await st.meta("blobsAEnvoyer")) || []).filter((x) => x !== sha);
        await st.metaPoser("blobsAEnvoyer", reste);
      }
    }
    async function tirer() {
      curseur = (await st.meta("curseur")) || 0;
      while (actif) {
        try {
          const r = await transport.tirer(curseur, etat === "a-jour" ? attenteTirage : 0);
          if (!actif) break;
          const ops = (r && r.ops) || [];
          if (ops.length) interne.appliquerDistantes(ops);
          if (r && typeof r.seq === "number" && r.seq >= curseur) { curseur = r.seq; await st.metaPoser("curseur", curseur); }
          await interne.sauverHorloge();
          derniere = Date.now();
          if (etat !== "a-jour") { changerEtat("a-jour"); api_reveiller(); }   // le réseau revient : on envoie ce qui attend
          delai = 1000;
          if (r && r.plus) continue;                      // il en reste : on enchaîne sans attendre
          if (!attenteTirage) await pause(reglages.intervalle || 3000);
        } catch (e) {
          changerEtat("hors-ligne", String(e && e.message || e));
          await pause(delai); delai = Math.min(delai * 2, 60000);
        }
      }
    }
    function api_reveiller() {
      if (!actif) return;
      clearTimeout(attenteEnvoi);
      attenteEnvoi = setTimeout(envoyer, reglages.regroupement == null ? 250 : reglages.regroupement);
    }
    const enCours = new Map();
    return {
      demarrer() { if (actif) return; actif = true; changerEtat("synchro"); envoyer(); tirer(); },
      arreter() { actif = false; clearTimeout(attenteEnvoi); changerEtat("arretee"); },
      reveiller: api_reveiller,
      etat: () => ({ etat, erreur, derniere, curseur }),
      async maintenant() { await envoyer(); },        // tests : force un envoi
      chercherBlob(sha) {
        if (enCours.has(sha)) return enCours.get(sha);
        const p = (async () => {
          try {
            const b = await transport.blobRecevoir(sha);
            if (!b) return null;
            const o = await enOctets(b.octets);
            if ((await sha256(o)) !== sha) return null;   // l'empreinte DOIT correspondre
            await st.blobPoser(sha, o, b.mime || "image/jpeg");
            return { octets: o, mime: b.mime || "image/jpeg" };
          } catch (e) { return null; } finally { enCours.delete(sha); }
        })();
        enCours.set(sha, p);
        return p;
      },
    };
  }

  // ------------------------------------------------------------------ transport HTTP (fetch)
  // base = "https://<tunnel du moment>" ; entetes() = en-têtes d'authentification (ex. { "X-Nova-Appareil": … }).
  // base peut être une fonction (l'adresse du tunnel change) ; fetch peut être fourni (tests).
  function transportHttp(o) {
    const f = o.fetch || ((...a) => fetch(...a));
    const base = () => (typeof o.base === "function" ? o.base() : o.base);
    const ent = async () => Object.assign({}, typeof o.entetes === "function" ? await o.entetes() : o.entetes);
    async function appel(chemin, init, attendu) {
      const b = await base(); if (!b) throw new Error("pas d'adresse de serveur");
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const minuteur = ctrl ? setTimeout(() => ctrl.abort(), (init && init.delai) || 30000) : null;
      try {
        const r = await f(b.replace(/\/$/, "") + "/api/cartable/" + chemin, Object.assign({}, init, { headers: Object.assign(await ent(), init && init.headers), signal: ctrl && ctrl.signal }));
        if (attendu === "blob" && r.status === 404) return null;
        if (!r.ok) throw new Error("serveur : " + r.status);
        return attendu === "blob" ? { octets: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("X-Cartable-Mime") || "image/jpeg" } : r.json();
      } finally { if (minuteur) clearTimeout(minuteur); }
    }
    return {
      pousser: (ops) => appel("ops", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ops }) }),
      tirer: (apres, attente) => appel("ops?apres=" + (apres | 0) + "&attente=" + (attente | 0), { method: "GET", delai: (attente + 15) * 1000 }),
      blobEnvoyer: (sha, octets, mime) => appel("blob/" + sha, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Cartable-Mime": mime || "image/jpeg" }, body: octets, delai: 120000 }),
      blobRecevoir: (sha) => appel("blob/" + sha, { method: "GET", delai: 120000 }, "blob"),
      commentaire: (n) => appel("commentaire", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(n) }),
      transcrire: (octets, mime) => appel("transcrire", { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Cartable-Mime": mime || "audio/webm" }, body: octets, delai: 120000 }),
    };
  }

  // transport en mémoire : un « serveur » de test partagé par plusieurs Cartables (tests de conflits)
  function serveurMemoire() {
    const journal = [], vus = new Set(), blobs = new Map(), commentaires = [];
    let enLigne = true;
    const verif = () => { if (!enLigne) throw new Error("réseau coupé (test)"); };
    return {
      journal, blobs, commentaires,
      couper() { enLigne = false; }, retablir() { enLigne = true; },
      transport() {
        return {
          async pousser(ops) { verif(); const acceptes = []; for (const o of ops) { if (!validerOp(o)) { if (!vus.has(o.id)) { vus.add(o.id); journal.push(o); } acceptes.push(o.id); } } return { acceptes, seq: journal.length }; },
          async tirer(apres) { verif(); const l = journal.slice(apres, apres + 500); return { ops: l, seq: apres + l.length, plus: apres + l.length < journal.length }; },
          async blobEnvoyer(sha, octets, mime) { verif(); blobs.set(sha, { octets, mime }); return true; },
          async blobRecevoir(sha) { verif(); return blobs.get(sha) || null; },
          async commentaire(n) { verif(); if (!commentaires.some((x) => x.id === n.id)) commentaires.push(n); return { ok: true }; },
        };
      },
    };
  }

  // ------------------------------------------------------------------ démarrage automatique selon l'endroit
  // - Electron (preload « cartableHote ») : IndexedDB + transport IPC vers le processus principal
  // - téléphone (page github.io, même origine que l'appli Nova) : IndexedDB + fetch avec la clé d'appareil
  // - ailleurs : IndexedDB, sans synchro
  function demarrer(options) {
    options = options || {};
    const hote = typeof window !== "undefined" ? window.cartableHote : null;
    const stockage = options.stockage || (typeof indexedDB !== "undefined" ? stockageIndexedDB() : stockageMemoire());
    const c = Cartable({ stockage, prefixe: options.prefixe || (hote && hote.prefixe) || "t" });
    c.pret.then(() => {
      let t = options.transport;
      if (t === undefined && hote && hote.transport) t = hote.transport;
      if (t === undefined && options.base) t = transportHttp({ base: options.base, entetes: options.entetes });
      if (t) c.brancher(t, options.reglages);
      if (hote && hote.surCommande) hote.surCommande((cmd) => executerCommande(c, cmd));
      if (hote && hote.publierResume) {
        let minuteur = null;
        const publier = () => { clearTimeout(minuteur); minuteur = setTimeout(() => { try { hote.publierResume(c.resume()); } catch (e) { /* rien */ } }, 800); };
        c.on("change", publier); c.on("synchro", publier); publier();
      }
    });
    return c;
  }

  // ------------------------------------------------------------------ commandes de Nova (outils/cartable.py)
  // reçues par l'hôte Electron ; l'interface peut écouter « nova » pour ouvrir/montrer (c.on n'existe que pour change/synchro :
  // l'interface s'abonne avec CartableNoyau.surNova(f)).
  const auditeursNova = new Set();
  function surNova(f) { auditeursNova.add(f); return () => auditeursNova.delete(f); }
  // ce que l'interface a sous les yeux : () => { classeur: id noyau | null, feuille: id noyau | null }
  // (« rajoute une feuille » sans nom = dans le classeur ouvert ; « fais-la au propre » = la feuille ouverte)
  let contexteNova = null;
  function fixerContexteNova(f) { contexteNova = typeof f === "function" ? f : null; }
  const vuNova = () => { try { return (contexteNova && contexteNova()) || {}; } catch (e) { return {}; } };
  // la mise au propre d'une photo donnée par Nova : la transcription (éléments à dessiner, vérifiés) ou, sans elle, le scan net
  // la partition lue automatiquement : { sha (blob du MusicXML), mesures, notes, confiance 0..1, verif { etat, corrections, fautes }, titre } -> champ `propre.partition`
  function partitionInfo(sha, i) {
    i = i && typeof i === "object" ? i : {};
    const nb = (v, max) => (typeof v === "number" && isFinite(v) && v >= 0 && v <= max ? Math.round(v * 1000) / 1000 : undefined);
    const tx = (v, n) => (typeof v === "string" ? v.replace(/[\x00-\x1f]/g, " ").slice(0, n) : undefined);
    const v = i.verif && typeof i.verif === "object" ? i.verif : {};
    const r = { sha, mime: "image/vnd.cartable.partition", mesures: nb(i.mesures, 5000), notes: nb(i.notes, 100000), confiance: nb(i.confiance, 1), moteur: tx(i.moteur, 40), titre: tx(i.titre, 120), lu: Date.now(),
      verif: { etat: ["verifie", "attente", "sautee"].includes(v.etat) ? v.etat : undefined, corrections: nb(v.corrections, 5000) } };
    if (["morceau", "exercices"].includes(i.mode)) r.mode = i.mode;
    if (Array.isArray(i.sections)) r.sections = i.sections.slice(0, 200).map((x) => (x && typeof x === "object" && nb(x.a, 5000) !== undefined && nb(x.b, 5000) !== undefined
      ? { n: nb(x.n, 500), a: nb(x.a, 5000), b: nb(x.b, 5000), titre: tx(x.titre, 80) || "" } : null)).filter(Boolean);
    for (const k of Object.keys(r)) if (r[k] === undefined) delete r[k];
    for (const k of Object.keys(r.verif)) if (r.verif[k] === undefined) delete r.verif[k];
    return r;
  }
  function propreDeNova(cmd) {
    const t = cmd.transcription;
    if (t && typeof t === "object" && Array.isArray(t.elements)) {
      if (t.elements.length > 2000 || !t.elements.every((e) => e && typeof e === "object" && typeof e.t === "string")) throw new Error("transcription invalide");
      const pr = { v: 2, n: 0, elements: t.elements };
      if (t.portees && typeof t.portees === "object") pr.portees = t.portees;
      if (JSON.stringify(pr).length > 120 * 1024) throw new Error("transcription trop grosse");
      return pr;
    }
    return cmd.propre ? { v: 2, n: 0, scan: true } : null;
  }
  async function executerCommande(c, cmd) {
    await c.pret;
    const r = { ok: true };
    const trouverOuErreur = (mots, type) => { const o = c.trouver(mots, { type }); if (!o) throw new Error("je ne trouve pas « " + mots + " »"); return o; };
    // créé à la voix : posé sur une place libre près du milieu du bureau (monde de l'interface 2400 x 1500), jamais en (0,0)
    const placeLibre = () => {
      const pris = c.enfants(BUREAU).map((o) => o.pos).filter(Boolean);
      for (let i = 0; i < 200; i++) {
        const a = i * 2.4, rr = 46 * Math.sqrt(i);
        const x = Math.round(Math.min(2280, Math.max(120, 1200 + Math.cos(a) * rr * 1.5))), y = Math.round(Math.min(1350, Math.max(150, 660 + Math.sin(a) * rr)));
        if (pris.every((p) => Math.abs(p.x - x) >= 215 || Math.abs(p.y - y) >= 270)) return { x, y, a: Math.round((Math.random() - 0.5) * 8) };
      }
      return { x: 1200 + pris.length * 40 % 800, y: 660, a: 0 };
    };
    // une page rangée, désignée à la voix : « la page 3 du classeur Solfège », « la dernière page de Solfège » (pages sans titre comprises)
    const trouverPage = (mots) => {
      const m = plat(mots), NOM = "(?:(?:du|de|dans|d) )?(?:le |la |mon |ma )?(?:classeur |cahier )?(?:de |d |du )?(.+)";
      const RANGS = { premiere: 1, deuxieme: 2, seconde: 2, troisieme: 3, quatrieme: 4, cinquieme: 5, derniere: -1, "avant derniere": -2 };
      let rang = 0, nom = "";
      let x = m.match(new RegExp("^(?:la |ma |cette )?(?:page|feuille) (?:numero |n )?([0-9]{1,4}) " + NOM + "$"));
      if (x) { rang = Number(x[1]); nom = x[2]; }
      else if ((x = m.match(new RegExp("^(?:la |ma |l )?(avant derniere|premiere|deuxieme|seconde|troisieme|quatrieme|cinquieme|derniere) (?:page|feuille|photo|partition) " + NOM + "$")))) { rang = RANGS[x[1]]; nom = x[2]; }
      if (!rang || !nom) return null;
      const k = c.trouver(nom, { type: "classeur" }) || c.trouver(nom, { type: "cahier" });
      if (!k) return null;                                    // pas un classeur : c'est peut-être le titre d'une page
      const pages = c.enfants(k.id).filter((o) => o.type === "feuille");
      const o = pages[rang > 0 ? rang - 1 : pages.length + rang];
      if (!o) throw new Error(pages.length ? "« " + (k.titre || k.type) + " » n'a que " + pages.length + " page" + (pages.length > 1 ? "s" : "") : "« " + (k.titre || k.type) + " » est vide");
      return o;
    };
    // 30/11 un livre ou son coffret : seulement à lire (et à annoter) ; on n'y ajoute, range ni trie rien par ordre
    const pasUnLivre = (k, quoi) => { if (k && (k.ext_livre || k.ext_coffret)) throw new Error("« " + (k.titre || "Ce livre") + " » est un " + (k.ext_coffret ? "coffret" : "livre") + " : " + quoi); };
    const rangee = (o) => { const p = o.place && o.place.p !== BUREAU ? c.obtenir(o.place.p) : null; return p && p.type && !p.supprime ? p : null; };
    // 26/11 : une page désignée par son identifiant exact (bouton « Lire comme partition », partition-depuis)
    const parId = (q) => { if (typeof q !== "string" || !/^[a-z0-9]{4,20}-[a-z0-9]{4,40}$/.test(q)) return null; const o = c.obtenir(q); return o && o.type && !o.supprime ? o : null; };
    const enBase64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return typeof btoa === "function" ? btoa(s) : Buffer.from(u8).toString("base64"); };
    try {
      switch (cmd && cmd.action) {
        case "creer-classeur": {                              // « crée un classeur Solfège (avec 16 feuilles) » : un seul lot
          const nf = Math.max(0, Math.min(Math.floor(Number(cmd.feuilles) || 0), 200));
          r.id = c.transaction(() => {
            const id = c.creerClasseur({ titre: cmd.titre, pos: placeLibre() });
            if (cmd.devoirs) c.modifier(id, { ext_devoirs: true });              // 30/11 avec une section « Devoirs »
            for (let i = 0; i < nf; i++) c.creerFeuille({ dans: id, papier: cmd.papier || "blanc" });
            return id;
          });
          r.dit = "Classeur « " + cmd.titre + " » créé" + (nf ? " avec " + nf + " feuille" + (nf > 1 ? "s" : "") : "") + (cmd.devoirs ? ", avec une section Devoirs" : "") + "."; break;
        }
        case "creer-cahier": r.id = c.creerCahier({ titre: cmd.titre, papier: cmd.papier, pos: placeLibre() }); r.dit = "Cahier « " + cmd.titre + " » créé."; break;
        case "creer-feuille": {                               // « rajoute (16) feuille(s) (dans X) » : sans X = le classeur ouvert, sinon le bureau
          const n = Math.max(1, Math.min(Math.floor(Number(cmd.n) || 1), 200));
          const vu = vuNova();
          const k = cmd.dans ? trouverOuErreur(cmd.dans)
                  : (vu.classeur && c.obtenir(vu.classeur) && !c.obtenir(vu.classeur).supprime ? c.obtenir(vu.classeur) : null);
          if (k && !["classeur", "cahier", "intercalaire"].includes(k.type)) throw new Error("« " + (k.titre || k.type) + " » n'est pas un classeur");
          if (k) pasUnLivre(k, "on n'y ajoute pas de feuille");
          const papier = cmd.papier || (k && k.papier) || "blanc";
          const ids = c.transaction(() => {
            const l = [];
            for (let i = 0; i < n; i++) l.push(c.creerFeuille({ papier, titre: n === 1 ? cmd.titre : undefined, dans: k ? k.id : undefined, pos: k ? undefined : placeLibre() }));
            if (cmd.devoir && k) { for (const f of l) c.modifier(f, { ext_devoir: true }); if (!k.ext_devoirs) c.modifier(k.id, { ext_devoirs: true }); }
            return l;
          });
          r.id = ids[0]; if (n > 1) r.ids = ids; if (k) r.dans = k.id;
          const nom = (k ? (k.titre || k.type) : "") + (cmd.devoir && k ? " » (Devoirs" : "");
          r.dit = n === 1 ? (k ? "Feuille ajoutée dans « " + nom + " »." : "Feuille créée.")
                          : n + " feuilles " + (k ? "ajoutées dans « " + nom + " »." : "posées sur le bureau.");
          if (cmd.devoir && k) r.dit = r.dit.replace(" » (Devoirs »", " », section Devoirs");
          break;
        }
        case "ranger": {
          const quoi = /^(la |une |ma )?(derniere )?(photo|scan)$/.test(plat(cmd.quoi)) ? c.dernier((o) => o.papier === "photo")
                     : /^(la |cette )?(derniere )?(feuille|page|partition)$/.test(plat(cmd.quoi)) ? c.dernier((o) => o.type === "feuille" && (!o.place || o.place.p === BUREAU))
                     : trouverOuErreur(cmd.quoi);
          if (!quoi) throw new Error("rien à ranger");
          const dans = trouverOuErreur(cmd.dans);
          if (dans.ext_coffret === true && ["classeur", "cahier"].includes(quoi.type)) {   // 08/12 un classeur ordinaire rejoint un coffret (à côté des livres) : ses pages ne bougent pas
            if (quoi.ext_coffret === true) throw new Error("« " + (quoi.titre || "Ce coffret") + " » est un coffret : on ne range pas un coffret dans un coffret");
            if (quoi.place && quoi.place.p !== BUREAU) throw new Error("« " + (quoi.titre || "Ce classeur") + " » n'est pas sur le bureau");
            if (quoi.ext_coffret !== dans.id) c.modifier(quoi.id, { ext_coffret: dans.id });
            r.id = quoi.id; r.dans = dans.id; r.dit = "« " + (quoi.titre || "Le classeur") + " » est dans le coffret « " + (dans.titre || "coffret") + " »."; break;
          }
          pasUnLivre(dans, "on n'y range rien");
          c.ranger(quoi.id, dans.id);
          r.id = quoi.id; r.dit = "Rangé dans « " + (dans.titre || dans.type) + " »."; break;
        }
        case "ouvrir": {
          // 16/12 aussi une PAGE rangée (titre, intercalaire, identifiant) : r.id = son classeur, r.page = la page ; l'interface l'affiche
          // et confirme (r.affichee) avant la réponse. derniere = la page touchée en dernier (de l'intercalaire ou du classeur trouvé).
          const brut = String(cmd.quoi || "").trim();
          let q = plat(brut).replace(/ (a|sur) (l )?(ecran (de )?)?(droite|gauche)$| sur l autre ecran$/, "").trim(), derniere = !!cmd.derniere;
          const mD = q.match(/^(?:les |la |le |mes |ma |mon )?(?:dernieres?|derniers?) (?:notes?|modifs?|modifications?|choses? ecrites?|ecrits?)(?: (?:du|de la|de l|des|de|d|dans le|dans la|dans l|dans))? (.+)$/);
          if (mD) { derniere = true; q = mD[1]; }
          const recente = (l) => l.reduce((a, b) => (c.modifiee(b.id) >= c.modifiee(a.id) ? b : a));
          const classeurDe = (o) => { let p = o; for (let i = 0; i < 4 && p; i++) { p = rangee(p); if (p && ["classeur", "cahier"].includes(p.type)) return p; } return null; };
          let o = parId(brut) || (derniere ? null : trouverPage(q));
          if (!o) {
            if (!q) throw new Error("quoi ouvrir ?");
            const l = [c.trouver(q, { type: "classeur", avecScore: 1 }), c.trouver(q, { type: "cahier", avecScore: 1 }), c.trouver(q, { type: "intercalaire", avecScore: 1 }),
                       c.trouver(q, { type: "feuille", avecScore: 1 }), c.trouver(q, { avecScore: 1 })].filter(Boolean);
            let m = null; for (const x of l) if (!m || x.s > m.s) m = x;   // à égalité : un classeur, puis un intercalaire, puis une page
            if (!m) throw new Error("je ne trouve pas « " + brut + " »");
            o = m.o;
          }
          let k = null, pg = null;
          if (o.type === "intercalaire") {
            k = classeurDe(o); if (!k) throw new Error("l'intercalaire « " + (o.titre || "") + " » n'est dans aucun classeur");
            const sec = c.sections(k.id).find((x) => x.inter && x.inter.id === o.id), l = sec ? sec.feuilles : [];
            if (!l.length) throw new Error("l'intercalaire « " + (o.titre || "") + " » de « " + (k.titre || "classeur") + " » est vide");
            pg = derniere ? recente(l) : l[0]; r.intercalaire = o.titre || "";
          } else if (o.type === "feuille" && classeurDe(o)) { k = classeurDe(o); pg = o; }
          else if (["classeur", "cahier"].includes(o.type) && derniere) {
            const l = c.enfants(o.id).filter((x) => x.type === "feuille");
            if (!l.length) throw new Error("« " + (o.titre || "Le classeur") + " » est vide");
            k = o; pg = recente(l);
          }
          if (!pg) { r.id = o.id; r.dit = "J'ouvre « " + (o.titre || o.type) + " »."; break; }
          r.id = k.id; r.page = pg.id; r.pageTitre = pg.titre || ""; r.classeur = k.titre || "";
          if (!r.intercalaire) { const sec = c.sections(k.id).find((x) => x.inter && x.feuilles.some((f) => f.id === pg.id)); if (sec) r.intercalaire = sec.inter.titre || ""; }
          const d = docDe(pg); if (d) r.document = d.titre || "";
          if (derniere) r.modifiee = c.modifiee(pg.id);
          if (!auditeursNova.size) { r.ok = false; r.erreur = "le cartable n'est pas affiché : impossible de montrer la page"; break; }
          r.dit = "J'ouvre « " + (pg.titre || d && d.titre || "la page") + " » dans « " + (k.titre || "le classeur") + " »" + (r.intercalaire ? ", intercalaire « " + r.intercalaire + " »" : "") + ".";
          break;
        }
        case "renommer": { const o = trouverOuErreur(cmd.quoi); c.renommer(o.id, cmd.titre); r.id = o.id; r.dit = "Renommé."; break; }
        case "jeter": {                                       // un objet du bureau, ou une page rangée dans un classeur (elle seule part)
          const o = trouverPage(cmd.quoi) || trouverOuErreur(cmd.quoi), k = rangee(o);
          c.jeter(o.id); r.id = o.id;
          if (k) { r.de = k.id; r.dit = "Page de « " + (k.titre || k.type) + " » mise à la corbeille."; } else r.dit = "Mis à la corbeille.";
          break;
        }
        case "sortir": {                                      // « enlève la page X du classeur » : elle se pose sur le bureau, rien n'est jeté
          const enCoffret = ["classeur", "cahier"].map((t) => c.trouver(cmd.quoi, { type: t })).find((x) => x && typeof x.ext_coffret === "string" && plat(x.titre) === plat(cmd.quoi));
          if (enCoffret) {                                    // 08/12 un classeur (ou un livre) sort de son coffret : il revient sur le bureau, à sa place
            c.modifier(enCoffret.id, { ext_coffret: null });
            r.id = enCoffret.id; r.dit = "« " + (enCoffret.titre || "Le classeur") + " » est sorti de son coffret."; break;
          }
          const o =trouverPage(cmd.quoi) || trouverOuErreur(cmd.quoi, "feuille"), k = rangee(o);
          r.id = o.id;
          if (!k) { r.dit = "« " + (o.titre || "Cette page") + " » est déjà sur le bureau."; break; }
          c.sortir(o.id, placeLibre());
          r.de = k.id; r.dit = "Page sortie de « " + (k.titre || k.type) + " » et posée sur le bureau."; break;
        }
        case "ordre": {                                       // « trie le classeur X par date / titre », « remets l'ordre d'origine », « mets la feuille Y en 2 »
          const k = c.trouver(cmd.quoi, { type: "classeur" }) || c.trouver(cmd.quoi, { type: "cahier" });
          if (!k) throw new Error("je ne trouve pas le classeur « " + cmd.quoi + " »");
          pasUnLivre(k, "ses pages gardent l'ordre du PDF");
          const nom = k.titre || "le classeur";
          const tri = plat(cmd.tri || "");
          r.id = k.id;
          if (tri === "deplacer") {
            const feuilles = c.enfants(k.id).filter((o) => o.type === "feuille");
            let f = null;
            const m = plat(cmd.feuille || "").match(/^(?:la |page |feuille |la page |la feuille )*([0-9]{1,4})$/);
            if (m) f = feuilles[Number(m[1]) - 1] || null;
            if (!f) { const q = plat(cmd.feuille || ""); f = feuilles.find((o) => plat(o.titre || "") === q) || feuilles.find((o) => q && plat(o.titre || "").includes(q)) || null; }
            if (!f) throw new Error("je ne trouve pas la feuille « " + cmd.feuille + " » dans « " + nom + " »");
            const pos = Math.max(1, Math.min(Math.floor(Number(cmd.position) || 1), feuilles.length));
            // 30/11 avec les intercalaires dans la liste : la feuille prend la place de celle qui est en « pos » (même section)
            // la couverture d'une partition repliée emmène toutes ses pages ; une autre page bouge seule
            const bloc = c.sections(k.id).flatMap((x) => c.blocsDoc(x.feuilles)).find((b) => b.couv.id === f.id);
            const moi = bloc ? bloc.feuilles.map((o) => o.id) : [f.id];
            const ids = c.enfants(k.id).filter((o) => o.type === "feuille" || o.type === "intercalaire").map((o) => o.id).filter((i) => !moi.includes(i));
            const autres = feuilles.filter((o) => !moi.includes(o.id));
            const cible = autres[pos - 1];
            if (cible) ids.splice(ids.indexOf(cible.id), 0, ...moi);
            else ids.splice(autres.length ? ids.indexOf(autres[autres.length - 1].id) + 1 : ids.length, 0, ...moi);
            c.reordonnerTout(k.id, ids);                        // l'ordre d'avant un tri reste gardé (« ordre d'origine » le remet)
            r.feuille = f.id;
            r.dit = "« " + (f.titre || "La feuille") + " » " + (moi.length > 1 ? "(" + moi.length + " pages) " : "") + "est maintenant en position " + Math.min(pos, autres.length + 1) + " dans « " + nom + " ».";
            break;
          }
          const mode = { date: "recent", recent: "recent", "plus recent": "recent", ancien: "ancien", "plus ancien": "ancien", titre: "titre", nom: "titre", alphabetique: "titre", origine: "origine" }[tri];
          if (!mode) throw new Error("tri inconnu « " + (cmd.tri || "") + " » (date, ancien, titre, origine ou deplacer)");
          const res = c.ordonner(k.id, mode);
          r.dit = mode === "origine" ? (res.retour ? "Ordre d'origine remis dans « " + nom + " »." : "« " + nom + " » est déjà dans l'ordre d'origine.")
                : !res.change ? "« " + nom + " » était déjà dans cet ordre."
                : "« " + nom + " » trié " + ({ recent: "du plus récent au plus ancien", ancien: "du plus ancien au plus récent", titre: "par titre" })[mode] + ".";
          break;
        }
        case "couverture": {                                  // image de couverture d'un classeur (l'hôte a lu et vérifié l'image) ; origine = on la retire
          const o = c.trouver(cmd.quoi, { type: "classeur" }) || c.trouver(cmd.quoi, { type: "cahier" });
          if (!o) throw new Error("je ne trouve pas le classeur « " + cmd.quoi + " »");
          const nom = o.titre || "le classeur";
          if (cmd.origine) { c.modifier(o.id, { ext_couv: null }); r.dit = "Couverture d'origine remise sur « " + nom + " »."; }
          else {
            if (!cmd.octets || !cmd.octets.length) throw new Error("image manquante");
            const sha = await c.ajouterBlob(cmd.octets, cmd.mime || "image/png");
            c.modifier(o.id, { ext_couv: { sha, mime: cmd.mime || "image/png", l: cmd.l || 0, h: cmd.h || 0 } });
            r.dit = "Nouvelle couverture posée sur « " + nom + " ».";
          }
          r.id = o.id; break;
        }
        case "resume": r.resume = c.resume(); break;
        case "envoyer-telephone": case "exporter":   // l'interface rend la page courante en image (voir API.md)
          if (!auditeursNova.size) { r.ok = false; r.erreur = "rien à envoyer : l'interface n'est pas ouverte"; }
          else r.dit = "J'envoie la page.";
          break;
        case "importer": {                                    // une photo ou un scan venu de Nova : l'hôte a lu et vérifié l'image (cmd.octets)
          if (!cmd.octets || !cmd.octets.length) throw new Error("image manquante");
          if (cmd.document && (!docDe({ ext_doc: cmd.document }) || !cmd.dans)) throw new Error("document : il faut { id, n, titre } et « dans »");
          let dans;
          if (cmd.dans) {
            // rangement : seulement un nom qui contient l'autre (« cours composition » = « Composition »), jamais un classeur qui partage juste un mot
            const proche = (o) => { if (!o || o.ext_livre || o.ext_coffret) return null; const a = plat(o.titre), b = plat(cmd.dans); return a && b && (a.includes(b) || b.includes(a)) ? o : null; };
            const k = proche(c.trouver(cmd.dans, { type: "classeur" })) || proche(c.trouver(cmd.dans, { type: "cahier" }));
            dans = k ? k.id : c.creerClasseur({ titre: cmd.dans, pos: placeLibre() });
            if (!k) r.classeurCree = true;
          }
          // « remplace » : la même page refaite (paroles dans un autre style, autre tonalité). L'image change sur la feuille d'origine :
          // elle garde sa place, ses annotations et son surlignage. Feuille introuvable : import normal.
          if (cmd.remplace) {
            const vieux = c.trouver(cmd.remplace, { type: "feuille" });
            if (vieux && vieux.papier === "photo" && plat(vieux.titre) === plat(cmd.remplace)) {
              const mime = cmd.mime || "image/jpeg", l = cmd.l || 1000, h = cmd.h || 1414;
              const sha = await c.ajouterBlob(cmd.octets, mime);
              c.modifier(vieux.id, { image: { sha, l, h, mime }, format: { l: 210, h: Math.round(210 * h / l) }, titre: cmd.titre || vieux.titre });
              r.id = vieux.id; r.remplacee = true;
              r.dit = "« " + (cmd.titre || vieux.titre) + " » refaite, annotations gardées.";
              break;
            }
          }
          r.id = await c.ajouterImage(cmd.octets, { mime: cmd.mime, l: cmd.l, h: cmd.h, titre: cmd.titre || "Photo", dans, pos: dans ? undefined : placeLibre() });
          // 30/11 une page d'un document de plusieurs pages : le même document.id pour toutes, elles se replient sous la première
          if (cmd.document) { const d = cmd.document; c.modifier(r.id, { ext_doc: { id: d.id, n: d.n, titre: String(d.titre || cmd.titre || "").slice(0, 200) } }); r.document = d.id; }
          // 30/11 une page de devoir : rangée dans la section « Devoirs » du classeur (allumée au besoin)
          if (cmd.devoir && dans) { c.modifier(r.id, { ext_devoir: true }); if (!c.obtenir(dans).ext_devoirs) c.modifier(dans, { ext_devoirs: true }); r.devoir = true; }
          // 30/11 le document d'origine (PDF lu et vérifié par l'hôte) gardé tel quel avec la page : jamais modifié
          if (cmd.originalOctets && cmd.originalOctets.length) {
            const sha = await c.ajouterBlob(cmd.originalOctets, "image/vnd.cartable.pdf");
            c.modifier(r.id, { ext_original: { sha, mime: "application/pdf", nom: String(cmd.originalNom || "document.pdf").slice(0, 120), taille: cmd.originalOctets.length } });
            r.original = sha;
          }
          if (cmd.partitionOctets && cmd.partitionOctets.length) {              // partition lue par la chaîne automatique : MusicXML gardé comme blob
            const sha = await c.ajouterBlob(cmd.partitionOctets, "image/vnd.cartable.partition");
            c.mettreAuPropre(r.id, { v: 2, n: 0, scan: true, partition: partitionInfo(sha, Object.assign({ titre: cmd.titre }, cmd.partitionInfo)) }, typeof cmd.texte === "string" ? cmd.texte : undefined);
            c.modifier(r.id, { ext_voirPropre: true });
            r.dit = "Partition « " + (cmd.titre || "Partition") + " » lue" + (cmd.dans ? ", rangée dans « " + cmd.dans + " »" : "") + ", lisible et écoutable dans le Cartable.";
            break;
          }
          const pr = propreDeNova(cmd);
          if (pr) { c.mettreAuPropre(r.id, pr, typeof cmd.texte === "string" ? cmd.texte : undefined); c.modifier(r.id, { ext_voirPropre: true }); }
          r.dit = "« " + (cmd.titre || "Photo") + " » ajoutée" + (cmd.dans ? " dans « " + cmd.dans + " »" + (r.devoir ? ", section Devoirs" : "") + (r.classeurCree ? " (classeur créé)" : "") : "") + (pr ? ", mise au propre, original gardé." : ".");
          break;
        }
        case "versions": {                                    // 27/11 une chanson à plusieurs vues : paroles · piano + chant · chant · piano · écouter
          // la feuille de paroles garde sa place, ses annotations et son surlignage ; les versions s'ajoutent (ou se mettent à jour) dessus
          const nom = String(cmd.quoi || cmd.titre || "").trim();
          if (!nom) throw new Error("quelle chanson ?");
          let o = parId(cmd.quoi) || c.trouver(nom, { type: "feuille" });
          if (o && (o.supprime || o.papier !== "photo" || plat(o.titre) !== plat(nom))) o = null;
          if (!o) {
            if (!cmd.octets || !cmd.octets.length) throw new Error("feuille « " + nom + " » introuvable (il faut l'image des paroles)");
            const nomK = cmd.dans || "Chant";
            const k = c.trouver(nomK, { type: "classeur" });
            const dans = k && plat(k.titre) === plat(nomK) ? k.id : c.creerClasseur({ titre: nomK, pos: placeLibre() });
            r.id = await c.ajouterImage(cmd.octets, { mime: cmd.mime, l: cmd.l, h: cmd.h, titre: cmd.titre || nom, dans });
            o = c.obtenir(r.id); r.creee = true;
          } else if (cmd.octets && cmd.octets.length) {      // paroles refaites : l'image change sur place, traits gardés
            const mime = cmd.mime || "image/png", l = cmd.l || 1000, h = cmd.h || 1414;
            const sha = await c.ajouterBlob(cmd.octets, mime);
            if (!(o.image && o.image.sha === sha)) c.modifier(o.id, { image: { sha, l, h, mime }, format: { l: 210, h: Math.round(210 * h / l) } });
          }
          r.id = o.id;
          const av = o.ext_versions && typeof o.ext_versions === "object" ? o.ext_versions : {};
          const vs = { v: 1, partitions: Object.assign({}, av.partitions || {}), ecoute: av.ecoute || null, maj: Date.now() };
          const vo = cmd.versionsOctets || {};
          for (const k of ["pianochant", "chant", "piano"]) {
            if (vo[k] && vo[k].length) vs.partitions[k] = { sha: await c.ajouterBlob(vo[k], "image/vnd.cartable.partition") };
          }
          if (cmd.ecouteOctets && cmd.ecouteOctets.length) {
            const d = +cmd.duree;
            vs.ecoute = { sha: await c.ajouterBlob(cmd.ecouteOctets, "image/vnd.cartable.audio"), type: /^audio\/[a-z0-9.+-]{1,20}$/.test(cmd.ecouteType || "") ? cmd.ecouteType : "audio/mpeg",
                          duree: isFinite(d) && d > 0 && d < 36000 ? Math.round(d * 10) / 10 : 0 };
          }
          if (!vs.ecoute) delete vs.ecoute;
          c.modifier(o.id, Object.assign({ ext_versions: vs }, cmd.titre && cmd.titre !== o.titre ? { titre: cmd.titre } : {}));
          const n = Object.keys(vs.partitions).length + (vs.ecoute ? 1 : 0);
          r.versions = Object.keys(vs.partitions).concat(vs.ecoute ? ["ecoute"] : []);
          // l'ancienne page « Titre (piano + chant) » (partition seule, d'avant les versions) : à la corbeille, jamais effacée.
          // Titre EXACT, même classeur, et seulement une partition lue : rien d'autre ne peut partir par erreur.
          if (typeof cmd.ancienne === "string" && cmd.ancienne.trim()) {
            const a = c.trouver(cmd.ancienne.trim(), { type: "feuille" }), ka = a && rangee(a), ko = rangee(o);
            if (a && a.id !== o.id && !a.supprime && plat(a.titre) === plat(cmd.ancienne) && a.propre && a.propre.partition && ka && ko && ka.id === ko.id) {
              c.jeter(a.id); r.jetee = a.titre;
            }
          }
          r.dit = "« " + (cmd.titre || o.titre || nom) + " » " + (r.creee ? "ajoutée dans « " + (cmd.dans || "Chant") + " »" : "mise à jour") + " : paroles + " + n + " version" + (n > 1 ? "s" : "") + " à choisir en haut de la feuille." + (r.jetee ? " L'ancienne page « " + r.jetee + " » est dans la corbeille du cartable." : "");
          break;
        }
        case "devoirs": {                                     // 30/11 « ajoute une section Devoirs à X » (non : la retire, les pages restent, rien n'est jeté)
          let k = c.trouver(cmd.quoi, { type: "classeur" }) || c.trouver(cmd.quoi, { type: "cahier" });
          if (k && plat(k.titre) !== plat(cmd.quoi) && !(plat(k.titre).includes(plat(cmd.quoi)) || plat(cmd.quoi).includes(plat(k.titre)))) k = null;
          if (!k) {
            if (!cmd.creer || cmd.non) throw new Error("je ne trouve pas le classeur « " + cmd.quoi + " »");
            const id = c.creerClasseur({ titre: String(cmd.quoi).slice(0, 200), pos: placeLibre() }); k = c.obtenir(id); r.classeurCree = true;
          }
          const veut = !cmd.non;
          if (!!k.ext_devoirs !== veut) c.modifier(k.id, { ext_devoirs: veut });
          r.id = k.id;
          const n = c.enfants(k.id).filter((o) => o.type === "feuille" && o.ext_devoir).length;
          r.devoirs = n;
          r.dit = veut ? "« " + (k.titre || "Le classeur") + " » a une section Devoirs" + (r.classeurCree ? " (classeur créé)" : "") + (n ? " (" + n + " page" + (n > 1 ? "s" : "") + ")" : "") + "."
                       : "Section Devoirs retirée de « " + (k.titre || "le classeur") + " »" + (n ? ", ses " + n + " page" + (n > 1 ? "s restent" : " reste") + " dans le classeur." : ".");
          break;
        }
        case "intercalaire": {                                // 30/11 « mets un intercalaire Afro Samurai dans Compo à l'image (avec ces pages) »
          // { quoi: classeur, titre, nouveau?: renommer, pages?: [id ou titre…], avant?: id/titre d'une page (où le poser), retirer?: true }
          const k = c.trouver(cmd.quoi, { type: "classeur" }) || c.trouver(cmd.quoi, { type: "cahier" });
          if (!k) throw new Error("je ne trouve pas le classeur « " + cmd.quoi + " »");
          pasUnLivre(k, "pas d'intercalaire dedans");
          const nomK = k.titre || "le classeur", titreI = String(cmd.titre || "").trim().slice(0, 200);
          if (!titreI) throw new Error("quel nom pour l'intercalaire ?");
          const inters = () => c.enfants(k.id).filter((o) => o.type === "intercalaire");
          let it = inters().find((o) => plat(o.titre) === plat(titreI));
          if (!it && !cmd.retirer) { const l = inters().filter((o) => plat(o.titre).includes(plat(titreI))); if (l.length > 1) throw new Error("plusieurs intercalaires ressemblent à « " + titreI + " » : " + l.map((x) => x.titre).join(", ")); it = l[0]; }
          const pos = cmd.position === undefined || cmd.position === null ? 0 : Math.floor(+cmd.position);
          if (!(pos >= 0) || (cmd.position !== undefined && cmd.position !== null && pos < 1)) throw new Error("position : 1 = le premier intercalaire");
          const feuilles = () => c.enfants(k.id).filter((o) => o.type === "feuille");
          const page = (q) => {
            const o = parId(q); if (o && o.type === "feuille" && o.place && o.place.p === k.id) return o;
            const p = plat(q || ""), l = feuilles();
            const m = p.match(/^(?:page |feuille )?([0-9]{1,4})$/); if (m) return l[Number(m[1]) - 1] || null;
            return l.find((x) => plat(x.titre || "") === p) || l.find((x) => p && plat(x.titre || "").includes(p)) || null;
          };
          if (cmd.retirer) {
            if (!it) throw new Error("pas d'intercalaire « " + titreI + " » dans « " + nomK + " »");
            c.jeter(it.id); r.id = it.id;
            r.dit = "Intercalaire « " + (it.titre || titreI) + " » retiré de « " + nomK + " » ; ses pages restent dans le classeur."; break;
          }
          const manque = [];
          r.id = c.transaction(() => {
            if (!it) {
              const av = cmd.avant ? page(cmd.avant) : null;
              const tous = c.enfants(k.id);
              const id = c.creerIntercalaire(k.id, titreI, av ? tous.indexOf(av) : undefined);
              it = c.obtenir(id); r.cree = true;
            }
            if (cmd.nouveau && String(cmd.nouveau).trim()) c.renommer(it.id, String(cmd.nouveau).trim());
            const voulues = [];
            for (const q of Array.isArray(cmd.pages) ? cmd.pages : []) { const o = page(q); if (o && !voulues.includes(o.id)) voulues.push(o.id); else if (!o) manque.push(String(q)); }
            // la couverture d'une partition repliée emmène toutes ses pages
            for (const b of c.sections(k.id).flatMap((x) => c.blocsDoc(x.feuilles))) {
              const j = voulues.indexOf(b.couv.id); if (j < 0 || b.feuilles.length < 2) continue;
              const l = b.feuilles.map((o) => o.id), av = voulues.slice(0, j).filter((i) => !l.includes(i)), ap = voulues.slice(j + 1).filter((i) => !l.includes(i));
              voulues.splice(0, voulues.length, ...av, ...l, ...ap);
            }
            if (voulues.length) {
              const ids = c.enfants(k.id).filter((o) => o.type === "feuille" || o.type === "intercalaire").map((o) => o.id).filter((i) => !voulues.includes(i));
              let j = ids.indexOf(it.id) + 1;
              while (j < ids.length && c.obtenir(ids[j]).type !== "intercalaire") j++;      // fin de sa section
              ids.splice(j, 0, ...voulues);
              c.reordonnerTout(k.id, ids);
            }
            if (pos) {                                        // l'intercalaire ET ses pages changent de place ; les autres gardent leur ordre
              const secs = c.sections(k.id), tete = secs.filter((x) => !x.inter), suite = secs.filter((x) => x.inter);
              const moi = suite.splice(suite.findIndex((x) => x.inter.id === it.id), 1)[0];
              suite.splice(Math.min(pos - 1, suite.length), 0, moi);
              const ids = [];
              for (const x of tete.concat(suite)) { if (x.inter) ids.push(x.inter.id); for (const f of x.feuilles) ids.push(f.id); }
              c.reordonnerTout(k.id, ids);
              r.position = Math.min(pos, suite.length);
            }
            r.rangees = voulues.length;
            return it.id;
          });
          if (manque.length) r.introuvables = manque;
          const nI = c.sections(k.id).find((x) => x.inter && x.inter.id === r.id).feuilles.length;
          r.dit = "Intercalaire « " + (c.obtenir(r.id).titre || titreI) + " » " + (r.cree ? "ajouté" : "mis à jour") + " dans « " + nomK + " » (" + nI + " page" + (nI > 1 ? "s" : "") + ")."
                + (manque.length ? " Pas trouvé : " + manque.slice(0, 5).join(", ") + "." : "");
          break;
        }
        case "video": {                                       // 30/11 une page vidéo dans un classeur : on la tourne comme une page, elle se lit (vidéo seule · avec la partition · avec la bande son)
          // { dans, titre, version?, temps?: [secondes, une par page de partition], intercalaire?, octets/mime/l/h (l'image fixe), videoOctets, videoMime, duree, sonOctets?, sonType?, partitionsImg?: [{octets, mime, l, h}] }
          const titreV = String(cmd.titre || "").trim().slice(0, 200);
          if (!titreV) throw new Error("quel titre pour la page vidéo ?");
          if (!cmd.videoOctets || !cmd.videoOctets.length) throw new Error("il manque la vidéo");
          const nomK = String(cmd.dans || "").trim();
          if (!nomK) throw new Error("dans quel classeur ?");
          let k = c.trouver(nomK, { type: "classeur" });
          if (k && plat(k.titre) !== plat(nomK)) k = null;
          if (!k) { const id = c.creerClasseur({ titre: nomK.slice(0, 200), pos: placeLibre() }); k = c.obtenir(id); r.classeurCree = true; }
          let o = c.enfants(k.id).find((x) => x.type === "feuille" && plat(x.titre || "") === plat(titreV) && x.ext_video);
          const d = +cmd.duree;
          const ev = { v: 1, sha: await c.ajouterBlob(cmd.videoOctets, "image/vnd.cartable.video"),
                       mime: /^video\/(mp4|webm)$/.test(cmd.videoMime || "") ? cmd.videoMime : "video/mp4",
                       duree: isFinite(d) && d > 0 && d < 36000 ? Math.round(d * 10) / 10 : 0, maj: Date.now() };
          if (cmd.sonOctets && cmd.sonOctets.length) ev.son = { sha: await c.ajouterBlob(cmd.sonOctets, "image/vnd.cartable.audio"), type: /^audio\/[a-z0-9.+-]{1,20}$/.test(cmd.sonType || "") ? cmd.sonType : "audio/mpeg" };
          if (Array.isArray(cmd.partitionsImg) && cmd.partitionsImg.length) {
            ev.partition = [];
            for (const p of cmd.partitionsImg) ev.partition.push({ sha: await c.ajouterBlob(p.octets, p.mime || "image/png"), l: p.l || 1000, h: p.h || 1414, mime: p.mime || "image/png" });
          }
          const version = String(cmd.version || "").trim().slice(0, 20); if (version) ev.version = version;
          if (cmd.hd) ev.hd = hdVideo(cmd.hd);   // 09/12 l'original HD (lu en flux) ; la petite copie reste pour hors ligne
          // les repères : la seconde où commence chaque page. Sans repères, la partition ne suit pas (on la tourne à la main).
          const poserTemps = (l) => {
            const T = cmd.temps;
            if (T === undefined || T === null) return l;
            if (!l || !Array.isArray(T) || T.length !== l.length || T.some((x, i) => typeof x !== "number" || !isFinite(x) || x < 0 || x > 36000 || (i > 0 && x <= T[i - 1])))
              throw new Error("repères de la partition : il faut un temps par page, en secondes, dans l'ordre");
            return l.map((p, i) => Object.assign({}, p, { t: Math.round(T[i] * 100) / 100 }));
          };
          const avantV = (o && o.ext_video) || {};
          if (ev.partition) ev.partition = poserTemps(ev.partition);
          else if (avantV.partition) ev.partition = poserTemps(avantV.partition);
          else if (cmd.temps) throw new Error("des repères, mais pas de partition");
          // 07/12 lecture avec les images : une entrée par mesure [début (s), page (0…), x, y, l, h (cadre, en fractions de la page)] ; fin = fin de la dernière mesure
          const poserMesures = (M, nbPages) => {
            const L = M && M.l, fin = M && +M.fin;
            if (!Array.isArray(L) || !L.length || L.length > 600) throw new Error("mesures : de 1 à 600");
            const l = L.map((m, i) => {
              if (!Array.isArray(m) || m.length !== 6 || m.some((x) => typeof x !== "number" || !isFinite(x))) throw new Error("mesures : [début, page, x, y, l, h] pour chacune");
              const [t, p, x, y, w, h] = m;
              if (t < 0 || t > 36000 || (i > 0 && t <= L[i - 1][0]) || p !== Math.floor(p) || p < 0 || p >= nbPages || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.01 || y + h > 1.01)
                throw new Error("mesures : la mesure " + (i + 1) + " est hors de la page ou pas dans l'ordre");
              return [Math.round(t * 1000) / 1000, p, ...[x, y, w, h].map((v) => Math.round(v * 10000) / 10000)];
            });
            if (!(fin > l[l.length - 1][0]) || fin > 36000) throw new Error("mesures : la fin doit venir après la dernière mesure");
            return { fin: Math.round(fin * 1000) / 1000, l };
          };
          if (cmd.mesures !== undefined && cmd.mesures !== null) {
            if (!ev.partition) throw new Error("des mesures, mais pas de partition");
            ev.mesures = poserMesures(cmd.mesures, ev.partition.length);
          } else if (!(Array.isArray(cmd.partitionsImg) && cmd.partitionsImg.length) && ev.partition && avantV.mesures) ev.mesures = avantV.mesures;   // la partition d'avant garde ses mesures
          if (tailleJSON(ev) > 30 * 1024) throw new Error("page vidéo : trop de repères");
          if (!o) {
            if (!cmd.octets || !cmd.octets.length) throw new Error("il manque l'image de la page vidéo");
            r.id = await c.ajouterImage(cmd.octets, { mime: cmd.mime, l: cmd.l, h: cmd.h, titre: titreV, dans: k.id });
            o = c.obtenir(r.id); r.creee = true;
          } else {
            r.id = o.id;
            if (cmd.octets && cmd.octets.length) {
              const mime = cmd.mime || "image/jpeg", l = cmd.l || 1600, h = cmd.h || 900;
              const sha = await c.ajouterBlob(cmd.octets, mime);
              if (!(o.image && o.image.sha === sha)) c.modifier(o.id, { image: { sha, l, h, mime }, format: { l: 210, h: Math.round(210 * h / l) } });
            }
            // ce qui n'est pas redonné reste (la partition ou le son d'avant)
            if (!ev.son && avantV.son) ev.son = avantV.son;
            if (!ev.version && avantV.version) ev.version = avantV.version;
            if (cmd.hd === undefined && avantV.hd && avantV.sha === ev.sha) ev.hd = avantV.hd;   // même vidéo : sa HD reste ; hd:null l'enlève
          }
          c.modifier(o.id, { ext_video: ev });
          if (cmd.intercalaire && String(cmd.intercalaire).trim()) {      // rangée en fin de section de l'intercalaire (créé s'il manque)
            const ti = String(cmd.intercalaire).trim().slice(0, 200);
            c.transaction(() => {
              const inters = c.enfants(k.id).filter((x) => x.type === "intercalaire");
              let it = inters.find((x) => plat(x.titre) === plat(ti)) || inters.find((x) => plat(x.titre).includes(plat(ti)));
              if (!it) { it = c.obtenir(c.creerIntercalaire(k.id, ti)); r.intercalaireCree = true; }
              const sec = c.sections(k.id).find((x) => x.inter && x.inter.id === it.id);
              if (!(sec && sec.feuilles.some((f) => f.id === o.id))) {
                const ids = c.enfants(k.id).filter((x) => x.type === "feuille" || x.type === "intercalaire").map((x) => x.id).filter((i) => i !== o.id);
                let j = ids.indexOf(it.id) + 1;
                while (j < ids.length && c.obtenir(ids[j]).type !== "intercalaire") j++;
                ids.splice(j, 0, o.id);
                c.reordonnerTout(k.id, ids);
              }
              r.intercalaire = it.titre;
            });
          }
          const modes = ["vidéo"].concat(ev.partition ? ["partition"] : [], ev.son ? ["bande son"] : []);
          r.modes = modes; r.hd = !!ev.hd;
          r.dit = "Page vidéo « " + titreV + " » " + (r.creee ? "ajoutée" : "mise à jour") + " dans « " + (k.titre || nomK) + " »" + (r.intercalaire ? ", intercalaire « " + r.intercalaire + " »" : "") + " : " + modes.join(" · ") + ".";
          break;
        }
        case "video-hd": {                                    // 09/12 relie (ou enlève : hd null) l'original HD d'une page vidéo, sans rien changer d'autre
          // { id } ou { dans, titre } ; hd: {sha, mime, taille} | null
          let o = null;
          if (cmd.id) o = c.obtenir(String(cmd.id));
          else {
            const k = c.trouver(String(cmd.dans || ""), { type: "classeur" });
            const tv = plat(String(cmd.titre || ""));
            if (k && tv) o = c.enfants(k.id).find((x) => x.type === "feuille" && x.ext_video && plat(x.titre || "") === tv);
          }
          if (!o || o.type !== "feuille" || !o.ext_video) throw new Error("je ne trouve pas cette page vidéo");
          const ev = Object.assign({}, o.ext_video);
          if (cmd.hd === null) delete ev.hd; else ev.hd = hdVideo(cmd.hd);
          ev.maj = Date.now();
          if (tailleJSON(ev) > 30 * 1024) throw new Error("page vidéo : trop gros");
          c.modifier(o.id, { ext_video: ev });
          r.id = o.id; r.hd = !!ev.hd;
          r.dit = "Page vidéo « " + (o.titre || "") + " » : " + (ev.hd ? "version HD reliée." : "version HD enlevée.");
          break;
        }
        case "livre": {                                       // 30/11 un livre (document entier, un PDF en images) rangé dans un coffret
          // { titre, coffret?, couleur?, total?, premiere (rang de la 1re page de ce lot, à partir de 1), pagesImg:[{octets,mime,l,h}], remplacer? }
          // Un livre = un « classeur » portant ext_livre (aucun type nouveau : un appareil à l'ancienne version le voit comme un classeur) ;
          // son coffret = un « classeur » vide portant ext_coffret:true, et chaque livre dedans porte ext_coffret:<id du coffret>.
          // Chaque page porte ext_livrepage:N : relancer le même lot ne duplique rien, « remplacer » change l'image sur place (annotations gardées).
          const titreL = String(cmd.titre || "").trim().slice(0, 200);
          if (!titreL) throw new Error("quel titre pour le livre ?");
          const imgs = Array.isArray(cmd.pagesImg) ? cmd.pagesImg : [];
          const premiere = Math.max(1, Math.floor(Number(cmd.premiere) || 1));
          if (!imgs.length && !cmd.coffret) throw new Error("livre : aucune page");
          const tousL = () => c.tous("classeur");
          let L = tousL().find((o) => o.ext_livre && plat(o.titre) === plat(titreL));
          if (L) {      // 01/12 pages déplacées ailleurs par « livre-deplacer » : les reposer ici ferait un doublon
            const ailleurs = c.tous("feuille").filter((o) => o.ext_depuisLivre && o.ext_depuisLivre.livre === L.id && !(o.place && o.place.p === L.id));
            if (ailleurs.length) { const kk = c.obtenir(ailleurs[0].place && ailleurs[0].place.p); throw new Error("les " + ailleurs.length + " pages de « " + titreL + " » ont été déplacées dans « " + ((kk && kk.titre) || "un autre classeur") + " » : rien n'est posé (pour les remettre dans le livre : livre-deplacer --retour)"); }
          }
          const cree = !L;
          if (!L) {
            const id = c.creerClasseur({ titre: titreL, couleur: /^#[0-9a-fA-F]{6}$/.test(cmd.couleur || "") ? cmd.couleur : "#6b2d2d", pos: placeLibre() });
            c.modifier(id, { ext_livre: { v: 1, total: Math.max(0, Math.min(Math.floor(Number(cmd.total) || 0), 5000)) } });
            L = c.obtenir(id);
          } else if (cmd.total && Math.floor(Number(cmd.total)) !== (L.ext_livre && L.ext_livre.total)) {
            c.modifier(L.id, { ext_livre: Object.assign({}, L.ext_livre, { total: Math.max(0, Math.min(Math.floor(Number(cmd.total)), 5000)) }) });
          }
          r.id = L.id; r.livreCree = cree;
          // le coffret (créé s'il n'existe pas) : seulement un classeur vide marqué ; le livre y est rattaché par ext_coffret
          if (cmd.coffret) {
            const nomC = String(cmd.coffret).trim().slice(0, 200);
            let Cf = tousL().find((o) => o.ext_coffret === true && plat(o.titre) === plat(nomC));
            if (!Cf) {
              const id = c.creerClasseur({ titre: nomC, couleur: "#3d2f24", pos: placeLibre() });
              c.modifier(id, { ext_coffret: true }); Cf = c.obtenir(id); r.coffretCree = true;
            }
            if (L.ext_coffret !== Cf.id) c.modifier(L.id, { ext_coffret: Cf.id });
            r.coffret = Cf.id;
          }
          // toutes les pages déjà posées dans CE livre (corbeille comprise : une page jetée n'est jamais recréée)
          // 01/12 « cles » : une clé par page (ce qu'elle MONTRE, par exemple « 2.1c@1+2.2a@1 ») : la page est alors reconnue par sa clé et non par son
          // numéro dans le PDF. Une nouvelle version du PDF qui déplace ou ajoute des pages ne mélange jamais les annotations : chaque page garde les siennes.
          const cles = Array.isArray(cmd.cles) && cmd.cles.length === imgs.length ? cmd.cles.map((x) => String(x).slice(0, 200)) : null;
          if (cles && new Set(cles).size !== cles.length) throw new Error("livre : deux pages ont la même clé");
          const dejaN = new Map(), dejaK = new Map();
          for (const o of c.enfants(L.id, { corbeille: true })) if (o.type === "feuille") {
            if (Number.isFinite(o.ext_livrepage)) dejaN.set(o.ext_livrepage, o);
            if (typeof o.ext_cle === "string") dejaK.set(o.ext_cle, o);
          }
          const shas = [];
          for (const im of imgs) shas.push(await c.ajouterBlob(im.octets, im.mime || "image/jpeg"));      // blobs d'abord (asynchrone), puis un seul lot d'ordres
          // 01/12 zones d'écoute : les MusicXML des exercices (blobs), puis un champ ext_zones par page
          const zonesPages = Array.isArray(cmd.zonesLues) && cmd.zonesLues.length === imgs.length ? cmd.zonesLues : null;
          const champsZones = [];
          if (zonesPages) for (const zs of zonesPages) {
            const lst = [];
            for (const z of (zs || [])) {
              const sha = await c.ajouterBlob(z.xmlOctets, "image/vnd.cartable.partition");
              lst.push({ id: z.id, titre: z.titre, debut: z.debut, fin: z.fin, sha, s: z.s, m: z.m, reprises: z.reprises || 0 });
            }
            champsZones.push(lst.length ? { v: 1, zones: lst } : null);
          }
          let ajoutees = 0, gardees = 0, remplacees = 0, jetees = 0, autres = 0, zonesPosees = 0, deplacees = 0;
          c.transaction(() => {
            imgs.forEach((im, i) => {
              const n = premiere + i, sha = shas[i], l = im.l || 1000, h = im.h || 1414, o = cles ? dejaK.get(cles[i]) : dejaN.get(n);
              let pg = o;
              if (o) {
                if (o.supprime) { jetees++; return; }
                if (o.image && o.image.sha === sha) gardees++;
                else if (!cmd.remplacer && !cles) { autres++; return; }
                else { c.modifier(o.id, { image: { sha, l, h, mime: im.mime || "image/jpeg" }, format: { l: 210, h: Math.round(210 * h / l) } }); remplacees++; }
                if (cles && o.ext_livrepage !== n) { c.modifier(o.id, { ext_livrepage: n }); deplacees++; }
              } else {
                const rang = c.enfants(L.id).filter((x) => x.type === "feuille" && Number.isFinite(x.ext_livrepage) && x.ext_livrepage < n).length;
                const id = c.creerFeuille({ papier: "photo", titre: "Page " + n, dans: L.id, index: rang, image: { sha, l, h, mime: im.mime || "image/jpeg" }, format: { l: 210, h: Math.round(210 * h / l) } });
                c.modifier(id, { ext_livrepage: n }); ajoutees++; pg = c.obtenir(id);
              }
              if (cles && pg.ext_cle !== cles[i]) c.modifier(pg.id, { ext_cle: cles[i] });
              if (zonesPages) {
                const nouveau = champsZones[i], ancien = pg.ext_zones || null;
                if (JSON.stringify(nouveau) !== JSON.stringify(ancien)) { c.modifier(pg.id, { ext_zones: nouveau }); if (nouveau) zonesPosees++; }
              }
            });
            // l'ordre des pages suit le PDF ; une page d'une ancienne version qui n'y est plus reste, après les autres (rien n'est jeté)
            if (cles) {
              const fe = c.enfants(L.id).filter((x) => x.type === "feuille");
              const rangPdf = (x) => (typeof x.ext_cle === "string" && cles.includes(x.ext_cle)) ? cles.indexOf(x.ext_cle) : 100000 + (Number.isFinite(x.ext_livrepage) ? x.ext_livrepage : 0);
              const voulu = fe.slice().sort((a, b) => rangPdf(a) - rangPdf(b)).map((x) => x.id);
              if (voulu.join() !== fe.map((x) => x.id).join()) c.reordonnerTout(L.id, voulu);
            }
          });
          if (cles) r.anciennes = c.enfants(L.id).filter((x) => x.type === "feuille" && !(typeof x.ext_cle === "string" && cles.includes(x.ext_cle))).length;
          r.zones = zonesPosees; r.deplacees = deplacees;
          const total = c.enfants(L.id).filter((x) => x.type === "feuille").length;
          Object.assign(r, { ajoutees, gardees, remplacees, jetees, autres, pages: total });
          r.dit = "Livre « " + titreL + " » : " + ajoutees + " page" + (ajoutees > 1 ? "s" : "") + " ajoutée" + (ajoutees > 1 ? "s" : "") + (gardees ? ", " + gardees + " déjà là" : "") + (remplacees ? ", " + remplacees + " remplacée" + (remplacees > 1 ? "s" : "") : "") +
                  (autres ? ", " + autres + " différente" + (autres > 1 ? "s" : "") + " laissée" + (autres > 1 ? "s" : "") + " (utilise « remplacer »)" : "") + (jetees ? ", " + jetees + " à la corbeille laissée" + (jetees > 1 ? "s" : "") : "") + " (" + total + " en tout)" + (cmd.coffret ? ", rangé dans « " + cmd.coffret + " »" : "") + ".";
          break;
        }
        case "livre-deplacer": {                              // 01/12 les pages d'un livre vont dans un classeur ordinaire, à la suite de ses pages
          // { livre: titre ou identifiant, vers: titre ou identifiant du classeur, retour?: true, essai?: true, pages?: nombre attendu }
          // Les MÊMES pages (même identifiant : traits, zones d'écoute et MusicXML suivent) : seule leur place change, en UNE opération par page, qui porte aussi
          // la marque ext_depuisLivre { v, livre, titre, n, vers }. Elle permet de relancer sans doublon (une page marquée n'est plus dans le livre), de reprendre après
          // une coupure (les pages déjà passées gardent leur marque, les autres suivent dans l'ordre) et de revenir en arrière (retour). Le livre n'est jamais jeté.
          const titreL = String(cmd.livre || "").trim().slice(0, 200), vers = String(cmd.vers || "").trim().slice(0, 200);
          if (!titreL) throw new Error("livre-deplacer : quel livre ?");
          const livres = c.tous("classeur").filter((o) => o.ext_livre && (o.id === titreL || plat(o.titre) === plat(titreL)));
          if (livres.length !== 1) throw new Error(livres.length ? "plusieurs livres s'appellent « " + titreL + " » : donne l'identifiant (" + livres.map((o) => o.id).join(", ") + ")" : "je ne trouve pas le livre « " + titreL + " »");
          const L = livres[0], nomL = L.titre || "le livre";
          const marque = (o) => (o && o.ext_depuisLivre && typeof o.ext_depuisLivre === "object" && o.ext_depuisLivre.livre === L.id ? o.ext_depuisLivre : null);
          const nF = (k) => c.enfants(k.id).filter((o) => o.type === "feuille").length;
          const cibles = vers ? [...c.tous("classeur"), ...c.tous("cahier")].filter((o) => !o.ext_livre && !o.ext_coffret && (o.id === vers || plat(o.titre) === plat(vers))) : [];
          if (!cmd.retour || vers) {
            if (!vers) throw new Error("livre-deplacer : dans quel classeur ?");
            if (cibles.length !== 1) throw new Error(cibles.length ? "plusieurs classeurs s'appellent « " + vers + " » : donne l'identifiant (" + cibles.map((o) => o.id).join(", ") + ")" : "je ne trouve pas le classeur « " + vers + " » (un livre, un coffret ou un classeur qui n'existe pas ne conviennent pas)");
          }
          const K = cibles[0] || null;
          r.livre = L.id; r.essai = !!cmd.essai;
          if (cmd.retour) {
            // remet dans le livre, à leur place d'origine (ordre du PDF), les pages marquées qui sont toujours là où on les avait mises ; efface la marque
            const marquees = c.tous("feuille").filter((o) => marque(o) && (!K || marque(o).vers === K.id));
            const nn = (o) => (Number.isFinite(marque(o).n) ? marque(o).n : 1e9);
            const aRendre = marquees.filter((o) => o.place && o.place.p === marque(o).vers && o.place.p !== L.id).sort((a, b) => nn(a) - nn(b));
            const laissees = marquees.length - aRendre.length;
            if (!cmd.essai && aRendre.length) {
              c.transaction(() => {
                for (const o of aRendre) {
                  const idx = c.enfants(L.id).filter((x) => x.type === "feuille" && Number.isFinite(x.ext_livrepage) && x.ext_livrepage < nn(o)).length;
                  c.ranger(o.id, L.id, idx, { ext_depuisLivre: null });
                }
              });
            }
            Object.assign(r, { remises: aRendre.length, laissees, pages: nF(L), ids: aRendre.map((o) => o.id) });
            r.dit = !aRendre.length ? "Rien à remettre : aucune page de « " + nomL + " » n'est ailleurs." + (laissees ? " " + laissees + " page" + (laissees > 1 ? "s" : "") + " déplacée" + (laissees > 1 ? "s" : "") + " à la main, laissée" + (laissees > 1 ? "s" : "") + "." : "")
              : (cmd.essai ? "Essai : " + aRendre.length + " page" + (aRendre.length > 1 ? "s" : "") + " retourneraient" : aRendre.length + " page" + (aRendre.length > 1 ? "s" : "") + " remise" + (aRendre.length > 1 ? "s" : "")) + " dans « " + nomL + " »" + (cmd.essai ? "" : " (" + nF(L) + " en tout)") + (laissees ? ", " + laissees + " laissée" + (laissees > 1 ? "s" : "") + " où elle" + (laissees > 1 ? "s sont" : " est") : "") + ".";
            break;
          }
          const aMettre = c.enfants(L.id).filter((o) => o.type === "feuille");             // dans l'ordre où on les voit (celui du PDF) ; la corbeille n'est jamais ressortie
          const deja = c.enfants(K.id).filter((o) => o.type === "feuille" && marque(o));
          const ailleurs = c.tous("feuille").filter((o) => marque(o) && o.place && o.place.p !== K.id && o.place.p !== L.id);
          if (ailleurs.length) throw new Error(ailleurs.length + " page" + (ailleurs.length > 1 ? "s" : "") + " de « " + nomL + " » ont déjà été déplacées dans un autre classeur : remets-les d'abord (retour)");
          if (!aMettre.length && !deja.length) throw new Error("« " + nomL + " » n'a aucune page à déplacer");
          if (cmd.pages != null && Math.floor(Number(cmd.pages)) !== aMettre.length + deja.length)
            throw new Error("« " + nomL + " » a " + (aMettre.length + deja.length) + " pages et non " + Math.floor(Number(cmd.pages)) + " : rien n'est déplacé");
          const siennes = nF(K) - deja.length;                                           // les pages de ce classeur avant la venue de celles du livre
          const jetees = c.enfants(L.id, { corbeille: true }).filter((o) => o.type === "feuille" && o.supprime).length;
          if (!cmd.essai && aMettre.length) {
            c.transaction(() => {
              for (const o of aMettre) c.ranger(o.id, K.id, undefined, { ext_depuisLivre: { v: 1, livre: L.id, titre: nomL, n: Number.isFinite(o.ext_livrepage) ? o.ext_livrepage : null, vers: K.id } });
            });
          }
          Object.assign(r, { id: K.id, deplacees: cmd.essai ? 0 : aMettre.length, aDeplacer: aMettre.length, deja: deja.length, siennes, pages: cmd.essai ? nF(K) + aMettre.length : nF(K), jetees, livreVide: cmd.essai ? false : nF(L) === 0, ids: aMettre.map((o) => o.id) });
          const s = (n) => (n > 1 ? "s" : "");
          const nomK = K.titre || K.type;
          r.dit = cmd.essai ? "Essai : " + aMettre.length + " page" + s(aMettre.length) + " de « " + nomL + " » iraient dans « " + nomK + " » (" + siennes + " page" + s(siennes) + " à elle, " + (siennes + deja.length + aMettre.length) + " en tout) ; rien n'est écrit."
            : !aMettre.length ? "Déjà fait : les " + deja.length + " pages de « " + nomL + " » sont dans « " + nomK + " » (" + nF(K) + " en tout), rien n'a changé."
            : aMettre.length + " page" + s(aMettre.length) + " de « " + nomL + " » déplacée" + s(aMettre.length) + " dans « " + nomK + " », à la suite de ses " + siennes + " page" + s(siennes) + (deja.length ? " (" + deja.length + " y étaient déjà)" : "") + " : " + nF(K) + " en tout. « " + nomL + " » est maintenant vide ; il reste sur le bureau, rien n'est jeté.";
          break;
        }
        case "document": {                                    // 30/11 replie une partition de plusieurs pages sous sa première page
          // { quoi: classeur, titre, pages: [identifiants exacts, dans l'ordre] } ou { quoi, titre (ou id du document), retirer: true }.
          // N'écrit que ext_doc : ni l'ordre, ni l'image, ni les annotations. Tout ou rien.
          const k = c.trouver(cmd.quoi, { type: "classeur" }) || c.trouver(cmd.quoi, { type: "cahier" });
          if (!k) throw new Error("je ne trouve pas le classeur « " + cmd.quoi + " »");
          pasUnLivre(k, "pas de repli dedans");
          const nomK = k.titre || "le classeur", titreD = String(cmd.titre || "").trim().slice(0, 200);
          if (!titreD) throw new Error("quel titre pour la partition ?");
          const feuilles = c.enfants(k.id).filter((o) => o.type === "feuille");
          const idsD = [...new Set(feuilles.map(docDe).filter((d) => d && (d.id === titreD || plat(d.titre || "") === plat(titreD))).map((d) => d.id))];
          const duDoc = (id) => feuilles.filter((o) => docDe(o) && o.ext_doc.id === id);
          r.id = k.id;
          if (cmd.retirer) {
            if (!idsD.length) throw new Error("pas de partition repliée « " + titreD + " » dans « " + nomK + " »");
            if (idsD.length > 1) throw new Error("plusieurs partitions ont ce titre, donne l'identifiant : " + idsD.join(", "));
            const l = duDoc(idsD[0]);
            c.transaction(() => { for (const o of l) c.modifier(o.id, { ext_doc: null }); });
            r.document = idsD[0]; r.pages = l.length;
            r.dit = "« " + titreD + " » n'est plus repliée : ses " + l.length + " pages se voient dans « " + nomK + " »."; break;
          }
          const ids = Array.isArray(cmd.pages) ? cmd.pages.map(String) : [];
          if (ids.length < 2) throw new Error("il faut au moins 2 pages");
          if (new Set(ids).size !== ids.length) throw new Error("une page est citée deux fois");
          const l = ids.map((i) => feuilles.find((o) => o.id === i) || null);
          if (l.includes(null)) throw new Error("pas dans « " + nomK + " » (il faut les identifiants exacts) : " + ids.filter((i, j) => !l[j]).slice(0, 5).join(", "));
          const deja = [...new Set(l.map(docDe).filter(Boolean).map((d) => d.id))];
          if (deja.length > 1 || idsD.some((i) => !deja.includes(i)) || (deja.length && duDoc(deja[0]).some((o) => !ids.includes(o.id))))
            throw new Error("ce titre ou une de ces pages est déjà dans une autre partition repliée : retire-la d'abord");
          r.document = deja[0] || "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
          c.transaction(() => l.forEach((o, i) => {
            const d = { id: r.document, n: i + 1, titre: titreD }, a = docDe(o);
            if (!a || a.n !== d.n || a.titre !== d.titre) c.modifier(o.id, { ext_doc: d });
          }));
          r.pages = l.length;
          r.replis = c.sections(k.id).flatMap((x) => c.blocsDoc(x.feuilles)).filter((b) => b.feuilles.length > 1 && docDe(b.couv) && b.couv.ext_doc.id === r.document).length;
          r.dit = "« " + titreD + " » (" + l.length + " pages) est repliée dans « " + nomK + " »" + (r.replis > 1 ? ", en " + r.replis + " parties (plusieurs intercalaires ou sections)" : "") + ".";
          break;
        }
        case "pages": {                                       // 30/11 la liste des pages d'un classeur, par intercalaire (pour Nova et les outils)
          const k = c.trouver(cmd.quoi, { type: "classeur" }) || c.trouver(cmd.quoi, { type: "cahier" });
          if (!k) throw new Error("je ne trouve pas le classeur « " + cmd.quoi + " »");
          r.id = k.id; r.sections = []; let n = 0;
          for (const sec of c.sections(k.id)) {
            if (!sec.inter && !sec.feuilles.length) continue;
            r.sections.push({ intercalaire: sec.inter ? { id: sec.inter.id, titre: sec.inter.titre || "" } : null,
                              pages: sec.feuilles.map((o) => ({ n: ++n, id: o.id, titre: o.titre || "", papier: o.papier, video: !!o.ext_video, versions: !!o.ext_versions, document: docDe(o) })) });
          }
          const ni = r.sections.filter((x) => x.intercalaire).length;
          r.dit = "« " + (k.titre || "Le classeur") + " » : " + n + " page" + (n > 1 ? "s" : "") + (ni ? ", " + ni + " intercalaire" + (ni > 1 ? "s" : "") : "") + ".";
          break;
        }
        case "partition-jouer": {                             // « joue la section 3 de … » : l'interface ouvre la page et joue (surNova)
          const o = trouverOuErreur(cmd.quoi, "feuille"); r.id = o.id;
          if (!o.propre || !o.propre.partition) throw new Error("cette feuille n'est pas une partition lue");
          if (!auditeursNova.size) throw new Error("ouvre le cartable pour jouer la partition");
          r.dit = "Je joue" + (cmd.section ? " la section « " + String(cmd.section).slice(0, 40) + " »" : " la partition") + ".";
          break;
        }
        case "annonce": {                                     // 26/11 : une phrase à afficher dans le Cartable (fin d'un travail lancé d'un bouton)
          r.dit = String(cmd.texte || "").slice(0, 300);
          break;
        }
        case "feuille-info": {                                // 26/11 « Lire comme partition » : ce qu'il faut savoir d'une page (id exact ou mots) ; avecImage = la photo en base64
          const o = parId(cmd.quoi) || trouverPage(cmd.quoi) || trouverOuErreur(cmd.quoi, "feuille");
          if (o.type !== "feuille") throw new Error("« " + (o.titre || o.type) + " » n'est pas une page");
          const k = rangee(o);
          Object.assign(r, { id: o.id, titre: o.titre || "", papier: o.papier || "", partition: !!(o.propre && o.propre.partition), classeur: k ? (k.titre || "") : "",
            image: o.image && o.image.sha ? { sha: o.image.sha, mime: o.image.mime || "", l: o.image.l || 0, h: o.image.h || 0 } : null });
          Object.assign(r, infoSource(o));                    // 08/12 de quoi rendre écoutable une page venue d'un PDF (source MusicXML)
          if (cmd.avecImage && r.image) {
            const b = await c.image(r.image.sha);
            if (b && b.octets && b.octets.length <= 20 * 1024 * 1024) r.imageB64 = enBase64(b.octets);
          }
          break;
        }
        case "zones-maj": {                                   // 01/12 partitions lues AUTOMATIQUEMENT : ext_zones d'une ou plusieurs pages, sans toucher à l'image ni aux annotations
          const cibles = Array.isArray(cmd.cibles) ? cmd.cibles : [];
          if (!cibles.length || cibles.length > 60 || !Array.isArray(cmd.zonesLues) || cmd.zonesLues.length !== cibles.length) throw new Error("zones-maj : cibles et zones ne correspondent pas");
          const champs = [];
          for (const zs of cmd.zonesLues) {
            const lst = [];
            for (const z of (zs || [])) {
              const sha = await c.ajouterBlob(z.xmlOctets, "image/vnd.cartable.partition");
              lst.push({ id: z.id, titre: z.titre, debut: z.debut, fin: z.fin, sha, s: z.s, m: z.m, reprises: z.reprises || 0 });
            }
            // « auto » : posé par la lecture automatique ; 08/12 « exactes » : dessin vectoriel du PDF + MusicXML source (cartable_source.py)
            champs.push(lst.length ? (cmd.exactes ? { v: 1, zones: lst } : { v: 1, auto: 1, zones: lst }) : null);
          }
          let posees = 0, inchangees = 0, absentes = 0, exactes = 0;
          c.transaction(() => {
            cibles.forEach((cb, i) => {
              let pg = null;
              if (cb && cb.livre) {
                const L = c.tous("classeur").find((o) => o.ext_livre && plat(o.titre) === plat(cb.livre));
                if (L) pg = c.enfants(L.id, { corbeille: true }).find((x) => x.type === "feuille" && x.ext_livrepage === Math.floor(Number(cb.n)));
              } else if (cb && cb.quoi) pg = parId(cb.quoi) || trouverPage(cb.quoi);
              if (!pg || pg.supprime) { absentes++; return; }
              const ancien = pg.ext_zones || null, nouveau = champs[i];
              if (ancien && !ancien.auto && !cmd.exactes) { exactes++; return; }    // zones EXACTES : jamais écrasées par une lecture automatique
              if (JSON.stringify(nouveau) !== JSON.stringify(ancien)) { c.modifier(pg.id, { ext_zones: nouveau }); posees++; } else inchangees++;
            });
          });
          Object.assign(r, { posees, inchangees, absentes, exactes });
          r.dit = posees + " page" + (posees > 1 ? "s" : "") + " avec partitions écoutables" + (inchangees ? ", " + inchangees + " inchangée" + (inchangees > 1 ? "s" : "") : "") + (absentes ? ", " + absentes + " page" + (absentes > 1 ? "s" : "") + " introuvable" + (absentes > 1 ? "s" : "") : "") + (exactes ? ", " + exactes + " laissée" + (exactes > 1 ? "s" : "") + " (zones exactes déjà là)" : "") + ".";
          break;
        }
        case "partition-maj": {                               // la vérification a corrigé le MusicXML : on remplace le blob (l'original et la photo ne bougent pas)
          const o = parId(cmd.quoi) || trouverPage(cmd.quoi) || trouverOuErreur(cmd.quoi, "feuille"); r.id = o.id;
          if (!cmd.partitionOctets || !cmd.partitionOctets.length) throw new Error("MusicXML manquant");
          // 26/11 « convertir » : une photo de partition rangée comme page simple devient une page Partition SUR PLACE
          // (même page, même classeur, annotations et transcription gardées ; la photo reste l'original d'un bouton)
          if (cmd.convertir && !(o.propre && o.propre.partition)) {
            if (o.papier !== "photo") throw new Error("seule une photo peut être lue comme partition");
            const sha = await c.ajouterBlob(cmd.partitionOctets, "image/vnd.cartable.partition");
            c.mettreAuPropre(o.id, Object.assign({}, o.propre || {}, { v: 2, n: (o.propre && o.propre.n) || 0, scan: true, partition: partitionInfo(sha, Object.assign({ titre: cmd.titre || o.titre }, cmd.partitionInfo)) }));
            c.modifier(o.id, { ext_voirPropre: true });
            r.converti = true;
            r.dit = "« " + (o.titre || "La page") + " » est devenue une partition jouable, à la même place.";
            break;
          }
          if (!o.propre || !o.propre.partition) throw new Error("cette feuille n'est pas une partition lue");
          const sha = await c.ajouterBlob(cmd.partitionOctets, "image/vnd.cartable.partition");
          const ancien = o.propre.partition;
          c.mettreAuPropre(o.id, Object.assign({}, o.propre, { partition: partitionInfo(sha, Object.assign({}, ancien, { titre: ancien.titre }, cmd.partitionInfo)) }));
          r.dit = "Partition « " + (o.titre || "") + " » mise à jour.";
          break;
        }
        case "propre": {                                      // « mets au propre … » / « remets l'original de … » (l'original n'est jamais effacé)
          const vu = vuNova(), fo = vu.feuille && c.obtenir(vu.feuille);   // « fais-la au propre » : la feuille ouverte
          const celleOuverte = !cmd.quoi || /^(la|celle ci|celle la|ca|cette (feuille|page|photo)|la (feuille|page|photo)( ouverte)?)$/.test(plat(cmd.quoi));
          if (celleOuverte && !(fo && fo.type === "feuille" && !fo.supprime)) throw new Error("ouvre d'abord la feuille à mettre au propre");
          const o = celleOuverte ? fo : trouverOuErreur(cmd.quoi, "feuille"); r.id = o.id;
          if (cmd.original) { c.modifier(o.id, { ext_voirPropre: false }); r.dit = "Je remets l'original de « " + (o.titre || "la feuille") + " »."; break; }
          const pr = propreDeNova(Object.assign({ propre: o.papier === "photo" && !(o.propre && o.propre.v === 2) }, cmd));
          if (pr) c.mettreAuPropre(o.id, pr, typeof cmd.texte === "string" ? cmd.texte : undefined);
          if (o.papier === "photo" || o.propre || pr) { c.modifier(o.id, { ext_voirPropre: true }); r.dit = "« " + (o.titre || "La feuille") + " » est au propre, l'original est gardé."; }
          else if (!auditeursNova.size) throw new Error("ouvre le cartable pour mettre cette feuille au propre");
          else { r.aReconnaitre = true; r.dit = "Je mets « " + (o.titre || "la feuille") + " » au propre."; }   // écriture au stylet : l'interface la reconnaît
          break;
        }
        case "originaux": {                                   // 08/12 les pages venues d'un PDF (rattrapage : les rendre écoutables avec leur source MusicXML)
          r.pages = c.tous("feuille").filter((o) => !o.supprime && o.ext_original && o.ext_original.sha).slice(0, 2000)
            .map((o) => Object.assign({ id: o.id, titre: o.titre || "", papier: o.papier || "", partition: !!(o.propre && o.propre.partition) }, infoSource(o)));
          r.dit = r.pages.length + " page" + (r.pages.length > 1 ? "s" : "") + " venue" + (r.pages.length > 1 ? "s" : "") + " d'un PDF.";
          break;
        }
        case "capacites": {                                   // 01/12 ce que cette version sait faire (cartable.py refuse de poser des données qu'une ancienne version ne saurait pas lire)
          r.capacites = { livre_cles: 1, zones_ecoute: 1, deplacer_pages: 1, zones_auto: 1, ecoute_source: 1, video_hd: 1 };
          r.dit = "Cette version sait poser des livres à partitions écoutables.";
          break;
        }
        default: throw new Error("commande inconnue : " + (cmd && cmd.action));
      }
    } catch (e) { r.ok = false; r.erreur = String(e && e.message || e); }
    for (const f of auditeursNova) { try { await f(cmd, r, c); } catch (e) { console.error("[cartable] nova", e); } }
    return r;
  }

  return {
    VERSION, BUREAU, TYPES, PAPIERS, OUTILS,
    Cartable, demarrer, executerCommande, surNova, fixerContexteNova,
    stockageMemoire, stockageIndexedDB,
    transportHttp, serveurMemoire,
    // outils (exposés pour les tests et le serveur)
    milieu, rangEntre, validerOp, validerChamp, codeHLC, lireHLC, sha256, plat,
  };
});
