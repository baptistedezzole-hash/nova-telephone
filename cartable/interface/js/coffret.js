// Cartable, interface : le coffret de livres. On le touche, il s'ouvre sur ses livres ; on touche un livre, il s'ouvre en grand.
// 30/11 : n'écrit rien. Un livre est un « classeur » marqué (livre:true), le coffret un « classeur » vide marqué (coffret:true) ;
// chaque livre rangé dedans porte dansCoffret = l'id du coffret (l'interface du bureau ne montre pas ces livres : le coffret les contient).
"use strict";
(function (C) {
  const U = C.U, S = C.sons, B = C.bureau;
  const X = C.coffret = {};
  let el = null, vCof = null;

  X.ouvert = () => !!el;
  X.fermer = function () {
    const g = el; if (!g) return;
    el = null; vCof = null; g.classList.remove("la");
    setTimeout(() => g.remove(), 240);
  };
  // v = la vue du coffret sur le bureau ; ouvre le panneau des livres
  X.ouvrir = function (v) {
    if (el || !v || !v.o.coffret) return false;
    const livres = B.livresDe(v.o);
    vCof = v; B.selection = v;
    const g = el = U.el("div", "", document.body);
    g.id = "coffret";
    g.innerHTML = '<div class="carte"><h2><b></b></h2><div class="rangee"></div><p class="mot"></p><div class="bas"><button class="ok" data-a="fermer">Fermer</button></div></div>';
    g.querySelector("h2 b").textContent = v.o.nom;
    const rangee = g.querySelector(".rangee");
    livres.forEach((o, i) => {
      const b = U.el("button", "tome", rangee);
      b.dataset.id = o.id; b.style.animationDelay = i * 70 + "ms";
      b.innerHTML = '<i class="dos"></i><i class="etiq"><b></b><small></small></i><i class="reflet"></i>';
      b.style.backgroundColor = o.couleur || "#6b2d2d";
      if (o.couv) { b.style.backgroundImage = `url("${o.couv}")`; b.classList.add("image"); }
      b.querySelector(".etiq b").textContent = o.nom;
      b.querySelector(".etiq small").textContent = o.pages.length + (o.pages.length > 1 ? " pages" : " page");
    });
    g.querySelector(".mot").textContent = livres.length ? "" : "Ce coffret est vide.";
    S.jouer("classeur");
    requestAnimationFrame(() => g.classList.add("la"));
    g.addEventListener("contextmenu", (e) => e.preventDefault());
    g.addEventListener("click", (e) => {
      if (e.target === g) return X.fermer();
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.a === "fermer") return X.fermer();
      const lv = B.vue(b.dataset.id);
      if (!lv) return;
      X.fermer();
      if (B.surToucher) B.surToucher(lv);
    });
    return true;
  };
  X.etat = () => ({ ouvert: !!el, livres: el ? Array.from(el.querySelectorAll(".tome")).map((b) => ({ id: b.dataset.id, nom: b.querySelector("b").textContent, rect: b.getBoundingClientRect().toJSON() })) : [], coffret: vCof ? vCof.o.id : null });
  addEventListener("keydown", (e) => {
    if (!el) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); X.fermer(); }
  }, true);
})(window.Cartable);
