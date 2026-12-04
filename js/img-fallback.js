// img-fallback.js - when a Google Drive photo fails to load, try the other Drive image URL formats
// (Drive sometimes refuses one format / rate-limits it) before falling back to the "No photo" placeholder.
(function () {
  var RX = /^https?:\/\/lh[0-9]+\.googleusercontent\.com\/d\/([A-Za-z0-9_-]+)/i;
  var RX2 = /^https?:\/\/drive\.google\.com\/(?:thumbnail|uc)\?[^#]*?\bid=([A-Za-z0-9_-]+)/i;
  function alts(id, w) {
    return [
      "https://drive.google.com/thumbnail?id=" + id + "&sz=w" + w,
      "https://lh3.googleusercontent.com/d/" + id + "=w" + w,
      "https://drive.google.com/uc?export=view&id=" + id
    ];
  }
  document.addEventListener("error", function (e) {
    var img = e.target;
    if (!img || img.tagName !== "IMG") return;
    var src = img.currentSrc || img.getAttribute("src") || "";
    var m = RX.exec(src) || RX2.exec(src);
    if (!m) return;
    var wm = /(?:=w|[?&]sz=w)(\d+)/.exec(src);
    var list = alts(m[1], wm ? wm[1] : "640");
    var step = Number(img.getAttribute("data-tie-try") || 0);
    if (step >= list.length) return;                 // all formats failed -> let the normal onerror show the placeholder
    img.setAttribute("data-tie-try", String(step + 1));
    img.removeAttribute("srcset");                   // srcset would override the new src
    img.referrerPolicy = "no-referrer";
    e.stopImmediatePropagation();                    // keep the inline onerror (placeholder) from firing yet
    setTimeout(function () { img.src = list[step]; }, step * 400);
  }, true);
})();
