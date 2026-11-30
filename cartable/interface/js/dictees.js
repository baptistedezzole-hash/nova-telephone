// Cartable, interface : les dictées d'une page vidéo (30/11). L'audio est rangé sur l'appareil (IndexedDB) AVANT d'être envoyé au PC :
// sans réseau ou si la transcription échoue, il attend, même appli fermée, et repart tout seul. Le moment, le titre et la version sont
// ceux du début. Chaque dictée a un identifiant fixe : le noyau refuse de créer deux fois le même commentaire.
"use strict";
(function (C) {
  const D = C.dictees = {};
  const noyau = () => window.cartableNoyau || null;
  let base = null, liste = [], file = Promise.resolve();
  const essais = {};                                                    // id -> { n, quand } : erreurs du PC, on espace les essais
  const ouvrir = () => base || (base = new Promise((ok, non) => {
    const r = indexedDB.open("cartable-dictees", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("d", { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { base = null; non(r.error); };
  }));
  const faire = (mode, f) => ouvrir().then((b) => new Promise((ok, non) => {
    const t = b.transaction("d", mode), r = f(t.objectStore("d"));
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => non(t.error);
  }));
  const relire = async () => {                                          // sans l'audio : pour l'affichage
    liste = (await faire("readonly", (s) => s.getAll())).map((x) => ({ id: x.id, page: x.page, t: x.t, cree: x.cree, vide: !!x.vide }));
    if (D.change) D.change();
    return liste;
  };
  const hasard = () => [...crypto.getRandomValues(new Uint8Array(12))].map((x) => "abcdefghijklmnopqrstuvwxyz012345"[x & 31]).join("");
  D.relire = relire;
  D.pour = (page) => liste.filter((x) => x.page === page);
  // n = { page, t, titre, version, octets, mime } -> l'identifiant, une fois l'audio gardé (la transcription se fait ensuite)
  D.ajouter = async function (n) {
    const id = hasard();
    await faire("readwrite", (s) => s.put(Object.assign({}, n, { id, cree: Date.now(), vide: false })));
    await relire();
    return id;
  };
  async function tour() {
    const n = noyau(), bilan = { faites: [], vides: [], attente: [], raison: "" };
    if (!n || typeof n.transcrire !== "function") return bilan;
    const l = (await faire("readonly", (s) => s.getAll())).filter((x) => !x.vide).sort((a, b) => a.cree - b.cree);
    for (const [i, x] of l.entries()) {
      const e = essais[x.id];
      if (e && e.quand > Date.now()) continue;
      try {
        const texte = await n.transcrire(x.octets, x.mime);
        if (!texte) {                                                   // rien compris : l'audio reste, on ne réessaie pas en boucle
          x.vide = true; await faire("readwrite", (s) => s.put(x)); bilan.vides.push(x.id); continue;
        }
        n.commenterVideo(x.page, { id: x.id, t: x.t, texte, source: "voix", titre: x.titre, version: x.version });
        await faire("readwrite", (s) => s.delete(x.id));                // seulement une fois le commentaire gardé par le noyau
        delete essais[x.id]; bilan.faites.push(x.id);
      } catch (err) {
        bilan.attente.push(x.id); bilan.raison = String((err && err.message) || err);
        if (!/serveur : [45]\d\d|page vidéo/.test(bilan.raison)) {    // réseau coupé : inutile d'essayer les suivantes, elles attendent aussi
          for (const y of l.slice(i + 1)) bilan.attente.push(y.id);
          break;
        }
        const k = e ? e.n + 1 : 0; essais[x.id] = { n: k, quand: Date.now() + Math.min(1800000, 30000 * 2 ** k) };
      }
    }
    await relire();
    return bilan;
  }
  // une seule tournée à la fois ; un appel pendant une tournée en fait une autre juste après
  D.envoyer = () => { const p = file.then(tour); file = p.catch(() => {}); return p; };
  const auto = () => { if (liste.some((x) => !x.vide)) D.envoyer().catch(() => {}); };
  relire().then(auto).catch(() => {});
  addEventListener("online", auto);
  setInterval(auto, 30000);
})(window.Cartable);
