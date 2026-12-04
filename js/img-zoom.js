// =====================================================================
//  img-zoom.js  -  Product detail main photo: hover = magnifier lens + big zoom pane (Daraz style)
//  * Desktop (mouse) විතරයි. Phone / tablet වල වැඩ කරන්නේ නැහැ.
//  * thumbnail / variant එකක් මාරු කළාම අලුත් photo එකටම zoom වෙනවා (src එක කියවනවා).
//  * Google Drive photo නම් zoom එකට ලොකු (=w2000) version එක load කරනවා.
// =====================================================================
(function () {
  const Z = 2.5;                                     // zoom factor
  const LH3 = /^https?:\/\/lh[0-9]+\.googleusercontent\.com\/d\//i;

  function init() {
    const wrap = document.getElementById("detailMainImgWrap"), img = document.getElementById("detailMainImg");
    if (!wrap || !img) return;
    const gallery = wrap.parentElement, detail = gallery.parentElement;
    const mq = window.matchMedia("(hover:hover) and (pointer:fine)");
    gallery.style.position = "relative";
    const lens = document.createElement("div"); lens.className = "pd-lens";
    const pane = document.createElement("div"); pane.className = "pd-zoompane";
    wrap.appendChild(lens); gallery.appendChild(pane);

    let curSrc = "";
    const usable = () => mq.matches && window.innerWidth > 900 && img.naturalWidth > 0;
    const hide = () => { lens.style.display = "none"; pane.style.display = "none"; };

    function loadPane(src) {
      curSrc = src;
      pane.style.backgroundImage = 'url("' + src + '")';
      if (LH3.test(src)) {
        const hi = src.replace(/=w[0-9]+(?:-h[0-9]+)?(?:-[a-z0-9-]+)?$/i, "") + "=w2000";
        const t = new Image();
        t.onload = () => { if (curSrc === src) pane.style.backgroundImage = 'url("' + hi + '")'; };
        t.src = hi;
      }
    }

    function move(e) {
      if (!usable()) return hide();
      const src = img.currentSrc || img.src; if (!src) return hide();
      if (src !== curSrc) loadPane(src);

      const r = wrap.getBoundingClientRect(), W = r.width, H = r.height;
      const nw = img.naturalWidth, nh = img.naturalHeight, s = Math.min(W / nw, H / nh);
      const dw = nw * s, dh = nh * s, ox = (W - dw) / 2, oy = (H - dh) / 2;       // picture rect inside the box (object-fit: contain)

      // zoom pane = the info column's area, right next to the photo
      const info = detail.querySelector(".pd-info"), g = gallery.getBoundingClientRect();
      const ir = info ? info.getBoundingClientRect() : { left: g.right + 16, width: W };
      const pw = Math.round(ir.width), ph = Math.round(H);
      pane.style.left = Math.round(ir.left - g.left) + "px"; pane.style.top = Math.round(r.top - g.top) + "px";
      pane.style.width = pw + "px"; pane.style.height = ph + "px";

      const lw = Math.min(pw / Z, dw), lh = Math.min(ph / Z, dh);                 // lens covers the part shown in the pane
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const lx = Math.max(ox, Math.min(ox + dw - lw, mx - lw / 2)), ly = Math.max(oy, Math.min(oy + dh - lh, my - lh / 2));
      lens.style.cssText = "display:block;left:" + lx + "px;top:" + ly + "px;width:" + lw + "px;height:" + lh + "px";

      const zx = pw / lw, zy = ph / lh;                                           // pane px per displayed px
      pane.style.backgroundSize = dw * zx + "px " + dh * zy + "px";
      pane.style.backgroundPosition = -((lx - ox) * zx) + "px " + -((ly - oy) * zy) + "px";
      pane.style.display = "block";
    }
    wrap.addEventListener("mouseenter", move);
    wrap.addEventListener("mousemove", move);
    wrap.addEventListener("mouseleave", hide);
    window.addEventListener("resize", hide);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
