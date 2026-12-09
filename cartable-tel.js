// 25/11/2026 : le Cartable sur le téléphone (page publiée dans <appli>/cartable/interface/index.html).
// Chargé ENTRE noyau.js et pont-interface.js : le noyau démarre avec IndexedDB (préfixe « tel ») et la synchro HTTP.
// Les appels partent vers « /api/cartable/… » de la page elle-même ; appli.js (chargé dans le <head>) les intercepte et
// les envoie au PC du moment avec le jeton d'appareil. Hors ligne : l'appel échoue, le noyau garde tout en local et
// réessaie tout seul ; au retour du réseau, tout part.
(function () {
  "use strict";
  if (!window.CartableNoyau || window.cartableHote) return;
  window.cartableHote = {
    prefixe: "tel",
    transport: window.CartableNoyau.transportHttp({ base: () => location.origin, entetes: {} }),
    // 09/12 vidéo HD en flux : une balise <video> n'envoie pas d'en-tête, donc le PC signe un jeton court (4 h, cette vidéo
    // seulement) ; la demande du jeton passe par appli.js avec le jeton d'appareil. Pas de réseau : "" et la petite copie joue.
    async videoHd(sha) {
      if (!/^[0-9a-f]{64}$/.test(String(sha || ""))) return "";
      const ctl = new AbortController(), m = setTimeout(() => ctl.abort(), 4000);
      try {
        const r = await fetch("/api/cartable/hd/" + sha + "/jeton", { cache: "no-store", signal: ctl.signal });
        if (!r.ok) return "";
        const j = await r.json();
        if (!j || !/^[0-9]{10}\.[A-Za-z0-9_-]{43}$/.test(j.jeton || "")) return "";
        const base = (window.NovaAppli && window.NovaAppli.base) || location.origin;
        if (!/^https:\/\//.test(base) && base !== location.origin) return "";
        return base + "/api/cartable/hd/" + sha + "?hd=" + encodeURIComponent(j.jeton);
      } catch (e) { return ""; } finally { clearTimeout(m); }
    },
  };
})();
