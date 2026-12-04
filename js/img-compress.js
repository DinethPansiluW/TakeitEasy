// =====================================================================
//  img-compress.js  -  Upload කරන ඕනම image එකක් auto compress කරනවා.
//  * Output එක කවදාවත් 5 MB ට වඩා වැඩි වෙන්නේ නැහැ (වැඩි නම් upload එක නවත්තනවා).
//  * ලොකු photo (camera 10-20 MB) -> කුඩා කරලා, quality අඩු කරලා ~target size එකට ගේනවා.
//  * store (app.js) + admin (admin.js) දෙකටම පොදුයි.
//
//    TIE_IMG.compress(file, {maxSize, quality, targetBytes, keepAlpha}) -> Promise<dataURL>
//    TIE_IMG.compressSlip(file) -> Promise<dataURL>   (payment slip: image = compress, PDF = 5 MB limit)
// =====================================================================
(function () {
  const HARD_LIMIT = 5 * 1024 * 1024;           // 5 MB - මේකට වඩා වැඩි එකක් upload කරන්න දෙන්නේ නැහැ

  function readDataUrl(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(new Error("Couldn't read that file."));
      r.readAsDataURL(file);
    });
  }

  function loadImage(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); res(img); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("decode")); };
      img.src = url;
    });
  }

  function bytesOf(dataUrl) {
    const i = dataUrl.indexOf(",");
    const len = dataUrl.length - i - 1;
    const pad = dataUrl.endsWith("==") ? 2 : dataUrl.endsWith("=") ? 1 : 0;
    return Math.floor(len * 3 / 4) - pad;
  }

  function mb(n) { return (n / 1024 / 1024).toFixed(1); }

  async function compress(file, opts) {
    opts = Object.assign({ maxSize: 1000, quality: 0.82, targetBytes: 700 * 1024, keepAlpha: false }, opts || {});
    if (!file) throw new Error("No file chosen.");

    // SVG වගේ vector files compress කරන්න බැහැ - කුඩා නම් විතරක් පිළිගන්නවා
    if (/svg/i.test(file.type)) {
      if (file.size > HARD_LIMIT) throw new Error("Image is too large (" + mb(file.size) + " MB). Maximum is 5 MB.");
      return readDataUrl(file);
    }

    let img;
    try { img = await loadImage(file); }
    catch (e) {
      // Browser එකට decode කරන්න බැරි format එකක් (උදා: HEIC). 5 MB ට අඩු නම් ඒ විදිහටම, නැත්නම් reject.
      if (file.size <= HARD_LIMIT) return readDataUrl(file);
      throw new Error("Couldn't compress this image (" + mb(file.size) + " MB). Please choose a JPG or PNG under 5 MB.");
    }

    const png = opts.keepAlpha && /png/i.test(file.type);        // logo වලට transparency තියාගන්නවා
    const mime = png ? "image/png" : "image/jpeg";
    const longest = Math.max(img.width, img.height);
    let dim = Math.min(longest, opts.maxSize);                    // කවදාවත් ලොකු කරන්නේ නැහැ
    let q = opts.quality;
    let out = "";

    for (let attempt = 0; attempt < 12; attempt++) {
      const k = dim / longest;
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      const x = c.getContext("2d");
      if (!png) { x.fillStyle = "#ffffff"; x.fillRect(0, 0, c.width, c.height); }   // PNG transparent -> කළු නොවෙන්න
      x.drawImage(img, 0, 0, c.width, c.height);
      out = png ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", q);
      if (bytesOf(out) <= opts.targetBytes) break;
      if (!png && q > 0.55) q = Math.max(0.5, q - 0.08);          // මුලින් quality අඩු කරනවා
      else { dim = Math.round(dim * 0.85); q = Math.max(0.6, opts.quality - 0.1); }   // ඊට පස්සේ size එක අඩු කරනවා
      if (dim < 200) break;
    }

    // දැනටමත් කුඩා, හොඳට compress වෙච්චි JPEG එකක් නම් re-encode කරලා ලොකු වෙන එක මගහරිනවා
    if (!png && /jpeg/i.test(file.type) && Math.max(img.width, img.height) <= opts.maxSize && file.size <= bytesOf(out)) {
      return readDataUrl(file);
    }

    if (bytesOf(out) > HARD_LIMIT) throw new Error("Image is still larger than 5 MB after compressing. Please choose a smaller image.");
    return out;
  }

  // Payment slip: image නම් compress (බැංකු slip එකක් කියවන්න පුළුවන් විදිහට ලොකුවට), PDF නම් 5 MB limit
  async function compressSlip(file) {
    if (!file) throw new Error("Choose a slip file first.");
    if (file.type === "application/pdf") {
      if (file.size > HARD_LIMIT) throw new Error("PDF is too large (" + mb(file.size) + " MB). Maximum is 5 MB.");
      return readDataUrl(file);
    }
    return compress(file, { maxSize: 1600, quality: 0.85, targetBytes: 1200 * 1024 });
  }

  window.TIE_IMG = { HARD_LIMIT: HARD_LIMIT, compress: compress, compressSlip: compressSlip, bytesOf: bytesOf };
})();
