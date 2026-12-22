// Bezoekstatistieken. Elke pagina laadt dit bestand.
// Umami Cloud telt bezoeken zonder cookies; daarnaast meten we doorkliks naar winkels.
// Alle metingen lopen via meet(), zodat later bijvoorbeeld Google Analytics hier bij kan.
(function () {
  var UMAMI_ID = "59da49db-12f8-40dd-bb96-1dfea3b1f618";

  var s = document.createElement("script");
  s.defer = true;
  s.src = "https://cloud.umami.is/script.js";
  s.setAttribute("data-website-id", UMAMI_ID);
  // Alleen de echte site meten, geen deploy previews en geen lokale tests
  s.setAttribute("data-domains", "hondenvoerdeal.nl,www.hondenvoerdeal.nl");
  document.head.appendChild(s);

  function meet(naam, gegevens) {
    if (window.umami && typeof window.umami.track === "function") window.umami.track(naam, gegevens);
  }
  window.meet = meet;

  function paginaType(pad) {
    if (pad.length === 0 || pad[0] === "index.html") return "voorpagina";
    if (pad[0] === "blog" || pad[0] === "blog.html") return "blog";
    if (/\.html$/.test(pad[0])) return pad[0].replace(/\.html$/, "");
    return pad[1] === "product" ? "productpagina" : "merkpagina";
  }

  // Doorklik: klik op een link naar een andere site (winkel of Amazon), ook met de middelste muisknop.
  // Links naar winkels hebben data-winkel (en soms data-merk); anders nemen we de domeinnaam.
  function opKlik(e) {
    if (e.type === "auxclick" && e.button !== 1) return;
    var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a || !/^https?:$/.test(a.protocol) || a.hostname === location.hostname) return;
    var pad = location.pathname.split("/").filter(Boolean);
    var soort = paginaType(pad);
    var merk = a.getAttribute("data-merk") || (soort === "productpagina" || soort === "merkpagina" ? pad[0] : "");
    var gegevens = { winkel: a.getAttribute("data-winkel") || a.hostname.replace(/^www\./, ""), pagina: soort };
    if (merk) gegevens.merk = merk;
    meet("doorklik", gegevens);
  }
  document.addEventListener("click", opKlik, true);
  document.addEventListener("auxclick", opKlik, true);
})();
