// Cartable, interface : des partitions ÉCOUTABLES au milieu d'une page de livre (01/12/2026).
// La page reste la page du livre (titres, textes, chiffrages, couleurs) ; chaque partition (un exercice) porte un petit signe d'écoute.
// Toucher la partition joue CET exercice seul (toutes ses voix), depuis la mesure touchée, avec un repère qui suit la musique.
// Données : page.zones = { v:1, zones:[{ id, titre, debut, fin, sha (MusicXML), s:[[x,y,l,h]…] (boîtes des systèmes), m:[[système, a, b, durée, [q…], [x…], approx]…] }] },
// positions en fraction de la page (voir API.md « Partitions écoutables »). Le son est celui de la page Partition (js/partition.js, P.ecouterXml) : un seul lecteur.
// Rien n'est écrit dans le noyau. Le stylet ne lance jamais la lecture ; un petit coup de doigt ou de souris, oui.
"use strict";
(function (C) {
  const U = C.U, P = C.partition;
  const E = C.ecoute = {};
  const ICONES = { lire: '<path d="M8 5.5v13l11-6.5z"/>', stop: '<path d="M7 7h10v10H7z"/>', moins: '<path d="M5 12h14"/>', plus: '<path d="M12 5v14M5 12h14"/>', note: '<path d="M9 17.5V5.5l9-2v12M9 17.5a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM18 15.5a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z"/>' };
  const ico = (n) => '<svg viewBox="0 0 24 24">' + ICONES[n] + "</svg>";
  const BPM_DEFAUT = 90;
  let page = null, couche = null, barre = null, ol = 840, oh = 1188, zones = [], joue = null, jeton = 0, bpm = 0, mesT = [], mesO = [], bpmBase = 120;
  const xmls = new Map();                                   // sha -> texte du MusicXML (gardé tant que la page est ouverte)
  try { bpm = Number(localStorage.getItem("cartable-ecoute-bpm")) || 0; } catch (e) { bpm = 0; }

  const zonesDe = (p) => (p && p.zones && Array.isArray(p.zones.zones) ? p.zones.zones : []);
  E.estEcoutable = (p) => zonesDe(p).length > 0;

  // ------------------------------------------------------------ la couche : signe d'écoute + repère, dans le support de la feuille (donc zoom et taille suivis)
  // options.garder (10/12) : la page change pendant l'écoute continue (page suivante) ; le son continue et le repère passe sur la nouvelle page
  E.ouvrir = function (p, support, largeur, hauteur, options) {
    const garde = options && options.garder && joue ? joue : null, xGarde = garde ? xmls.get(garde.zone.sha) : "";
    if (garde) joue = null;                                 // fermer() ne coupe pas le son
    E.fermer();
    zones = zonesDe(p);
    if (!zones.length) return false;
    page = p; ol = largeur || 840; oh = hauteur || 1188;
    couche = U.el("div", "ecoute-couche", support);
    zones.forEach((z, k) => {
      const [x, y] = badgePos(z);
      const b = U.el("i", "ecoute-badge", couche); b.dataset.k = k; b.title = "Écouter " + (z.titre || ("l'exercice " + z.id)).slice(0, 80);
      b.style.left = (x * 100).toFixed(3) + "%"; b.style.top = (y * 100).toFixed(3) + "%"; b.style.width = (BADGE * 100).toFixed(3) + "%"; b.style.height = (BADGE * ol / oh * 100).toFixed(3) + "%";
      b.innerHTML = ico("lire");
      z.__el = b;
    });
    const rep = U.el("i", "ecoute-repere", couche); rep.hidden = true;
    const bande = U.el("i", "ecoute-mesure", couche); bande.hidden = true;
    couche.__rep = rep; couche.__bande = bande;
    if (!barre) construireBarre();
    if (garde) {
      const k = zones.findIndex((z) => z.sha === garde.zone.sha);
      if (k >= 0) { garde.zone = zones[k]; garde.k = k; joue = garde; if (xGarde) xmls.set(garde.zone.sha, xGarde); marquer(garde.zone, "joue"); barreEtat(garde.zone, "joue"); }
      else { try { P.arreterEcoute(); } catch (e) { /* rien */ } }
    }
    return true;
  };
  E.fermer = function () {
    jeton++;
    if (joue) { try { P.arreterEcoute(); } catch (e) { /* rien */ } joue = null; }
    if (couche) { couche.remove(); couche = null; }
    for (const z of zones) delete z.__el;
    zones = []; page = null; xmls.clear();
    if (barre) barre.hidden = true;
  };
  const BADGE = 0.036;                                    // largeur du signe, en fraction de la largeur de la page
  function badgePos(z) { const s = z.s[0]; return [Math.max(0.004, s[0] + 0.004), s[1] + 0.002]; }

  // ------------------------------------------------------------ toucher : quelle partition, quelle mesure
  E.surBadge = function (fx, fy) {                        // vrai si (fx, fy) tombe sur un signe d'écoute
    for (let k = 0; k < zones.length; k++) {
      const [x, y] = badgePos(zones[k]), h = BADGE * ol / oh;
      if (fx >= x - 0.006 && fx <= x + BADGE + 0.006 && fy >= y - 0.004 && fy <= y + h + 0.004) return k;
    }
    return -1;
  };
  E.cible = function (fx, fy) {                           // -> { k: zone, i: mesure (rang dans la zone de cette page) } ou null
    const kb = E.surBadge(fx, fy);
    if (kb >= 0) return { k: kb, i: 0, badge: true };
    for (let k = 0; k < zones.length; k++) {
      const z = zones[k];
      for (let si = 0; si < z.s.length; si++) {
        const [x, y, l, h] = z.s[si];
        if (fx < x || fx > x + l || fy < y || fy > y + h) continue;
        let best = -1, bd = 9;
        z.m.forEach((m, i) => {
          if (m[0] !== si) return;
          const d = fx < m[1] ? m[1] - fx : fx > m[2] ? fx - m[2] : 0;
          if (d < bd) { bd = d; best = i; }
        });
        if (best >= 0) return { k, i: best };
      }
    }
    return null;
  };
  // un petit coup (doigt, souris) : appelé par la feuille ; rend vrai si la partition l'a pris
  E.toucher = function (fx, fy) {
    const c = E.cible(fx, fy);
    if (!c) return false;
    const z = zones[c.k];
    if (c.badge && joue && joue.zone === z) { E.arreter(); return true; }
    E.lire(c.k, c.i);
    return true;
  };

  // ------------------------------------------------------------ jouer
  async function lireXml(z) {
    if (xmls.has(z.sha)) return xmls.get(z.sha);
    const n = window.cartableNoyau; if (!n) return "";
    for (let i = 0; i < 30; i++) {                         // l'octet peut arriver de la synchro : on attend un peu
      const b = await n.image(z.sha);
      if (b && b.octets) { const t = new TextDecoder("utf-8").decode(b.octets); xmls.set(z.sha, t); return t; }
      await new Promise((r) => setTimeout(r, 300));
    }
    return "";
  }
  E.lire = async function (k, i, bpmVoulu) {
    const z = zones[k]; if (!z || !P || !P.ecouterXml) return { ok: false, erreur: "pas de lecteur" };
    const mon = ++jeton, mesure = (z.debut || 1) - 1 + (i || 0);
    marquer(z, "charge");
    barreEtat(z, "charge");
    const xml = await lireXml(z);
    if (mon !== jeton) return { ok: false, erreur: "annulé" };
    if (!xml) { marquer(z, ""); barreEtat(null); C.dire && C.dire("La partition n'est pas encore arrivée sur cet appareil. Réessaie dans un instant."); return { ok: false, erreur: "pas de MusicXML" }; }
    const ma = { zone: z, k, mon };
    const r = await P.ecouterXml(xml, {
      mesure, bpm: bpmVoulu || bpm || 0,
      suivre: (ms) => { if (joue === ma) suivre(ma.zone, ms); },             // ma.zone change quand la page tourne toute seule
      surArret: () => { if (joue === ma) { joue = null; repos(ma.zone); } },
    });
    if (mon !== jeton) { if (r && r.ok) P.arreterEcoute(); return { ok: false, erreur: "annulé" }; }
    if (!r.ok) { marquer(z, ""); barreEtat(null); C.dire && C.dire("Je n'arrive pas à jouer cet exercice (" + String(r.erreur || "").slice(0, 60) + ")."); return r; }
    joue = ma; bpmBase = r.bpmBase || 120; const lc = P.ecoute(); mesT = lc.mesures || []; mesO = lc.origines || [];
    marquer(z, "joue"); barreEtat(z, "joue");
    return r;
  };
  E.arreter = function () {
    jeton++;
    const j = joue; joue = null;
    try { P.arreterEcoute(); } catch (e) { /* rien */ }
    if (j) repos(j.zone); else for (const z of zones) repos(z);
  };
  function repos(z) {
    marquer(z, ""); barreEtat(null);
    if (couche) { couche.__rep.hidden = true; couche.__bande.hidden = true; }
  }
  function marquer(z, etat) {
    for (const o of zones) if (o.__el) { const e = o === z ? etat : ""; o.__el.classList.toggle("charge", e === "charge"); o.__el.classList.toggle("joue", e === "joue"); o.__el.innerHTML = ico(e === "joue" ? "stop" : "lire"); }
  }

  // ------------------------------------------------------------ le repère qui suit la musique
  function xDe(m, q) {                                   // position horizontale (fraction de la page) à q noires du début de la mesure
    const qs = m[4], xs = m[5], a = m[1], b = m[2], len = m[3] || 4;
    if (!qs.length) return a + (b - a) * Math.min(1, q / len);
    if (q <= qs[0]) return qs[0] > 0 ? a + (xs[0] - a) * (q / qs[0]) : xs[0];
    for (let j = 1; j < qs.length; j++) if (q < qs[j]) return xs[j - 1] + (xs[j] - xs[j - 1]) * ((q - qs[j - 1]) / (qs[j] - qs[j - 1]));
    const ql = qs[qs.length - 1], xl = xs[xs.length - 1];
    return len > ql ? xl + (b - xl) * Math.min(1, (q - ql) / (len - ql)) : xl;
  }
  function suivre(z, ms) {
    if (!couche) return;
    let k = 0; for (let j = 0; j < mesT.length; j++) { if (mesT[j] <= ms + 1) k = j; else break; }     // mesure jouée (ordre du MusicXML)
    const i = (mesO.length ? mesO[k] : k) - ((z.debut || 1) - 1);
    const rep = couche.__rep, bande = couche.__bande;
    if (i < 0 || i >= z.m.length) { rep.hidden = true; bande.hidden = true; tournerVers(z, mesO.length ? mesO[k] : k); return; }   // la suite est sur une autre page : on y va
    const m = z.m[i], s = z.s[m[0]];
    const q = Math.max(0, (ms - mesT[k]) * bpmBase / 60000);
    const x = xDe(m, q);
    rep.hidden = false; bande.hidden = false;
    rep.style.left = (x * 100).toFixed(3) + "%"; rep.style.top = (s[1] * 100).toFixed(3) + "%"; rep.style.height = (s[3] * 100).toFixed(3) + "%";
    bande.style.left = (m[1] * 100).toFixed(3) + "%"; bande.style.width = ((m[2] - m[1]) * 100).toFixed(3) + "%"; bande.style.top = (s[1] * 100).toFixed(3) + "%"; bande.style.height = (s[3] * 100).toFixed(3) + "%";
    E.dernier = { zone: z.id, mesure: (mesO.length ? mesO[k] : k) + 1, x: +x.toFixed(4), q: +q.toFixed(3) };
  }

  // 10/12 l'écoute continue sort de la page : la page qui porte la mesure jouée (même MusicXML) s'affiche toute seule, le son continue.
  // Cherchée dans le classeur ouvert, d'abord les pages voisines (après, puis avant) ; une page déjà essayée pour cette mesure n'est pas refaite.
  let tourne = "";
  function tournerVers(z, abs) {
    const F = C.feuille, K = C.classeur;
    if (!joue || !page || !F || !F.remplacer || !K || !K.toutesPages) return;
    const cle = page.id + ":" + abs; if (tourne === cle) return; tourne = cle;
    const cible = E.pageDeMesure(K.toutesPages(), page, z.sha, abs);
    if (cible) setTimeout(() => { if (joue && F.page && F.page() === page) F.remplacer(cible); }, 0);
  }
  E.pageDeMesure = function (liste, actuelle, sha, abs) {        // abs : rang de la mesure (0 = première du MusicXML)
    const i0 = Math.max(0, liste.indexOf(actuelle)), doc = actuelle && actuelle.doc && actuelle.doc.id;
    let best = null, bd = Infinity;
    liste.forEach((p, i) => {
      if (p === actuelle) return;
      if (!zonesDe(p).some((o) => o.sha === sha && abs >= (o.debut || 1) - 1 && abs < (o.debut || 1) - 1 + (o.m ? o.m.length : 0))) return;
      const d = (i > i0 ? i - i0 : 1000 + i0 - i) + (doc && !(p.doc && p.doc.id === doc) ? 5000 : 0);
      if (d < bd) { bd = d; best = p; }
    });
    return best;
  };

  // ------------------------------------------------------------ la barre : arrêter, tempo
  function construireBarre() {
    const parent = document.getElementById("ecriture"); if (!parent) return;
    barre = U.el("div", "ecoute-barre", parent); barre.hidden = true;
    barre.innerHTML = '<button class="arret" data-b="stop" title="Arrêter (Espace)">' + ico("stop") + '</button><span class="nom"></span>' +
      '<span class="tempo"><button data-b="moins" title="Plus lent">' + ico("moins") + '</button><span class="val" title="Tempo (noires par minute)">♩ = 90</span><button data-b="plus" title="Plus vite">' + ico("plus") + "</button></span>";
    barre.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-b]"); if (!b) return;
      e.stopPropagation();
      if (b.dataset.b === "stop") E.arreter();
      else if (joue) { const cur = P.ecoute().bpm || BPM_DEFAUT; bpm = U.borne(cur + (b.dataset.b === "plus" ? 6 : -6), 30, 240); try { localStorage.setItem("cartable-ecoute-bpm", String(bpm)); } catch (x) { /* tant pis */ } barre.querySelector(".val").textContent = "♩ = " + P.tempoEcoute(bpm); }
    });
    addEventListener("keydown", (e) => { if (joue && e.key === " ") { e.preventDefault(); e.stopImmediatePropagation(); E.arreter(); } }, true);
  }
  function barreEtat(z, etat) {
    if (!barre) return;
    if (!z) { barre.hidden = true; return; }
    barre.hidden = false; barre.classList.toggle("charge", etat === "charge");
    const m = /^Exercice\s+\d+\.\d+\s*[a-z]/i.exec(z.titre || "");
    barre.querySelector(".nom").textContent = m ? m[0] : ("Exercice " + z.id);
    barre.querySelector(".val").textContent = "♩ = " + (bpm || (joue && P.ecoute().bpm) || BPM_DEFAUT);
  }
  E.regler = (b) => { bpm = Number(b) || 0; };                  // essais : tempo imposé (noires par minute)
  E.etat = () => ({ page: page ? page.id : null, ouverte: !!couche, zones: zones.map((z) => ({ id: z.id, debut: z.debut, fin: z.fin, systemes: z.s.length, mesures: z.m.length, sha: z.sha })), joue: joue ? joue.zone.id : null, dernier: E.dernier || null, barre: !!(barre && !barre.hidden), bpm: P && P.ecoute ? P.ecoute().bpm || 0 : 0 });
  E.zones = () => zones;
})(window.Cartable);
