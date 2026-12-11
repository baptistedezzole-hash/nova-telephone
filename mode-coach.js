// Nova sur le téléphone : CHOIX DU MODE (2026-12-11). Nova normale, Coach LoL, Prof de piano… : la liste vient du PC
// (GET /api/mode-coach = outils\mode_coach.py infos), un futur mode apparaît donc tout seul. Un appui = POST /api/mode-coach
// {mode: id} (jeton d'appareil, id exact seulement). Le même état que l'orbe du PC et la voix : relu à l'ouverture,
// au retour sur l'appli et toutes les 20 s. Aucune bulle « fait » : seulement une erreur en rouge si ça rate.
(() => {
  "use strict";
  if (window.NovaModeCoach || typeof api !== "function") return;
  const PERIODE = 20 * 1000;
  const css = `
#modeChip { margin: 6px auto 0; display: none; align-items: center; gap: 7px; padding: 5px 12px 5px 10px; border-radius: 999px; width: max-content; max-width: 90%;
  font: 560 12px/1.2 var(--sans, system-ui, sans-serif); letter-spacing: .02em; color: #ffe39a; border: 1px solid rgba(233, 214, 168, .45);
  background: radial-gradient(120% 160% at 50% 0%, rgba(233, 214, 168, .16), rgba(255, 255, 255, .02) 70%), rgba(10, 13, 26, .6); }
#modeChip.vu { display: flex; }
#modeChip:active { transform: scale(.95); }
#modeChip svg { width: 13px; height: 13px; flex: none; stroke: currentColor; fill: none; stroke-width: 2; }
#modeBloc { margin: 0 0 6px; }
#modeBloc h4 { margin: 0 0 8px; font: 500 10.5px/1.2 var(--mono, ui-monospace, monospace); letter-spacing: .2em; text-transform: uppercase; color: var(--txt3, rgba(226, 232, 246, .4)); }
#modeBloc .modes { display: flex; flex-wrap: wrap; gap: 8px; }
#modeBloc .modes button { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 14px; border-radius: 999px; color: var(--txt, #e2e8f6);
  border: 1px solid rgba(255, 255, 255, .14); background: rgba(255, 255, 255, .04); font: 520 14px/1 var(--sans, system-ui, sans-serif); }
#modeBloc .modes button i { width: 7px; height: 7px; border-radius: 50%; border: 1px solid rgba(255, 220, 150, .45); box-sizing: border-box; flex: none; }
#modeBloc .modes button.choisi { color: #ffe39a; border-color: rgba(233, 214, 168, .6); background: rgba(233, 214, 168, .12); }
#modeBloc .modes button.choisi i { border: none; background: radial-gradient(circle at 40% 35%, #fff, #fff1b8 30%, #ffc74a 60%, rgba(255, 190, 60, 0) 76%); box-shadow: 0 0 6px rgba(255, 200, 90, .7); }
#modeBloc .modes button.attente i { animation: mcPouls 1s ease-in-out infinite; }
#modeBloc .modes button:active { transform: scale(.95); }
@keyframes mcPouls { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
#modeBloc .err { display: none; margin: 8px 2px 0; color: #ff8a94; font-size: 13px; font-weight: 600; }
#modeBloc .err.vu { display: block; }`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  // la pastille (seulement hors Nova normale), sous l'état de l'orbe
  const chip = document.createElement("button");
  chip.type = "button"; chip.id = "modeChip"; chip.setAttribute("aria-label", "Mode de Nova");
  chip.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></svg><span></span>';
  const etatEl = document.getElementById("etat");
  if (etatEl && etatEl.parentNode) etatEl.parentNode.insertBefore(chip, etatEl.nextSibling);
  chip.onclick = () => { const b = document.getElementById("btnReglages"); if (b) b.click(); };

  // le choix, en haut des réglages
  const bloc = document.createElement("div");
  bloc.id = "modeBloc";
  bloc.innerHTML = '<h4>Mode de Nova</h4><div class="modes"></div><div class="err" role="alert"></div>';
  const corps = document.querySelector("#reglagesF .corps");
  if (corps) corps.insertBefore(bloc, corps.firstChild);
  const zone = bloc.querySelector(".modes"), err = bloc.querySelector(".err");

  let etat = null, attente = "", errT = 0, demande = 0;

  function erreur(t) {
    err.textContent = t; err.classList.add("vu");
    clearTimeout(errT); errT = setTimeout(() => err.classList.remove("vu"), 6000);
  }
  function dessiner() {
    if (!etat) { bloc.hidden = true; chip.classList.remove("vu"); return; }
    bloc.hidden = false;
    const actuel = attente || etat.actuel;
    zone.textContent = "";
    etat.modes.forEach((m) => {
      const b = document.createElement("button");
      b.type = "button"; b.dataset.id = m.id;
      b.className = (m.id === actuel ? "choisi" : "") + (m.id === attente ? " attente" : "");
      b.innerHTML = "<i></i><span></span>"; b.querySelector("span").textContent = m.nom;
      b.onclick = () => choisir(m.id);
      zone.appendChild(b);
    });
    const m = etat.modes.find((x) => x.id === actuel);
    const special = actuel !== "nova" && !!m;
    chip.classList.toggle("vu", special);
    chip.querySelector("span").textContent = special ? m.nom : "";
  }
  function recevoir(d) {
    if (!d || typeof d !== "object" || !Array.isArray(d.modes)) return false;
    const modes = d.modes.filter((m) => m && typeof m.id === "string" && typeof m.nom === "string").map((m) => ({ id: m.id, nom: m.nom.slice(0, 40) }));
    if (!modes.length) return false;
    etat = { actuel: modes.some((m) => m.id === d.actuel) ? d.actuel : "nova", modes };
    dessiner(); return true;
  }
  async function relire() {
    if (attente) return;
    const n = ++demande;
    try { const d = await api("/api/mode-coach", undefined, { delai: 8000 }); if (n === demande && !attente) recevoir(d); } catch (x) { /* hors ligne : on garde l'affichage */ }
  }
  async function choisir(id) {
    if (attente) return;
    if (etat && id === etat.actuel) return;
    if (typeof vib === "function") try { vib(10); } catch (x) {}
    err.classList.remove("vu");
    attente = id; demande++; dessiner();
    let d = null, rate = "";
    try { d = await api("/api/mode-coach", { mode: id }, { delai: 12000 }); } catch (x) { rate = x && x.jeton ? "Le PC ne me reconnaît plus : rescanne le QR code." : "Le PC ne répond pas, le mode n'a pas changé."; }
    attente = "";
    if (!rate && !(d && d.ok)) rate = (d && typeof d.erreur === "string" && d.erreur.slice(0, 120)) || "Le mode n'a pas pu changer.";
    if (!rate) recevoir(d); else { dessiner(); erreur(rate); }
  }

  const reg = document.getElementById("btnReglages");
  if (reg) reg.addEventListener("click", () => { err.classList.remove("vu"); relire(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) relire(); });
  setInterval(() => { if (!document.hidden) relire(); }, PERIODE);
  bloc.hidden = true;
  relire();
  window.NovaModeCoach = { relire, recevoir, choisir, etat: () => etat };
})();
