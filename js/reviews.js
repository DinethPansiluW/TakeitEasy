// =====================================================================
//  reviews.js - "All Customer Reviews" page (reviews.html)
//  Uses the same approved-reviews feed + cache as the home page carousel.
// =====================================================================
(function () {
  "use strict";
  const CACHE_KEY = "tie_public_feedbacks_cache_v1";   // shared with app.js, so the page opens instantly
  const PAGE = 12;
  let all = [], view = [], shown = 0, filter = "all", query = "";

  const $ = id => document.getElementById(id);
  const grid = $("rvGrid"), stateEl = $("rvState"), moreBtn = $("rvMore");

  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Order: TIE-123456 -> TIE-123**   |   Name: Dineth Pansilu -> Din** Pan**
  function mask(value, kind) {
    const raw = String(value || "").trim();
    if (kind === "order") return (Array.from(raw.replace(/\*+/g, "")).slice(0, 7).join("") || "ORDER") + "**";
    const words = raw.split(/\s+/).map(w => w.replace(/\*+/g, "")).filter(Boolean);
    if (!words.length) return "Cus**";
    return words.map(w => Array.from(w).slice(0, 3).join("") + "**").join(" ");
  }

  function thumb(url, w) {
    const v = String(url || "").trim();
    if (!v) return v;
    const id = v.match(/[?&]id=([^&]+)/) || v.match(/\/d\/([^/?]+)/);
    if (id && /drive\.google\.com/i.test(v)) return "https://lh3.googleusercontent.com/d/" + encodeURIComponent(id[1]) + "=w" + w;   // fast Google image CDN (img-fallback.js tries other formats if it fails)
    if (/^https?:\/\/lh[0-9]+\.googleusercontent\.com\/d\//i.test(v)) return v.replace(/=w[0-9]+(?:-h[0-9]+)?(?:-[a-z0-9-]+)?$/i, "") + "=w" + w;
    return v;
  }

  function fmtDate(d) {
    if (!d) return "";
    const t = new Date(d);
    return isNaN(t) ? "" : t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  const imgs = f => (Array.isArray(f.ImagesJSON) ? f.ImagesJSON : []).filter(Boolean);

  function cardHtml(f, i) {
    const name = mask(f.CustomerName || "Customer", "name"), order = mask(f.OrderNo, "order");
    const text = String(f.Text || "").trim() || "Shared photos from this order.";
    const pics = imgs(f), date = fmtDate(f.Date);
    const lazy = i < 6 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';          // first cards: load straight away
    const photos = pics.slice(0, 3).map(u => `<img class="fb-img" onload="this.classList.add('is-loaded')" src="${esc(thumb(u, 128))}" alt="Customer photo" ${lazy} decoding="async" width="64" height="64" data-zoom="${esc(u)}">`).join("")
      + (pics.length > 3 ? `<span class="rv-extra" data-open="${i}">+${pics.length - 3}</span>` : "");
    return `<article class="rv-card" role="button" tabindex="0" data-open="${i}" aria-label="Read review by ${esc(name)}">
      <div class="rv-head"><div class="rv-avatar">${esc(Array.from(name)[0] || "C")}</div>
        <div class="rv-who"><b>${esc(name)}</b><span>${esc(order)}${date ? " · " + esc(date) : ""}</span></div>
        <span class="rv-badge"><i class="fa-solid fa-circle-check"></i> Verified order</span></div>
      <p class="rv-text">${esc(text)}</p>
      ${photos ? `<div class="rv-photos">${photos}</div>` : ""}
      <span class="rv-read">Read review <i class="fa-solid fa-arrow-right"></i></span>
    </article>`;
  }

  function apply() {
    const q = query.trim().toLowerCase();
    view = all.filter(f => (filter !== "photos" || imgs(f).length) && (!q || String(f.Text || "").toLowerCase().includes(q) || mask(f.CustomerName, "name").toLowerCase().includes(q)));
    shown = 0; grid.innerHTML = "";
    if (!view.length) {
      showState(all.length ? "fa-magnifying-glass" : "fa-comments", all.length ? "No reviews match your search." : "No reviews yet. Be the first to share feedback after your order arrives!");
      moreBtn.hidden = true; return;
    }
    stateEl.hidden = true; more();
  }
  function more() {
    const next = view.slice(shown, shown + PAGE);
    grid.insertAdjacentHTML("beforeend", next.map((f, k) => cardHtml(f, shown + k)).join(""));
    shown += next.length;
    prefetchNext();
    moreBtn.hidden = shown >= view.length;
    if (!moreBtn.hidden) moreBtn.textContent = "Show more reviews (" + (view.length - shown) + " left)";
  }
  function showState(icon, msg, retry) {
    stateEl.hidden = false;
    stateEl.innerHTML = `<i class="fa-solid ${icon}"></i><p>${esc(msg)}</p>` + (retry ? `<button type="button" class="btn btn-primary" id="rvRetry">Try again</button>` : "");
    const r = $("rvRetry"); if (r) r.onclick = load;
  }
  function setStats() {
    $("rvStats").hidden = !all.length;
    $("rvCount").textContent = all.length;
    $("rvPhotoCount").textContent = all.filter(f => imgs(f).length).length;
  }
  function skeleton() {
    stateEl.hidden = true; moreBtn.hidden = true;
    grid.innerHTML = '<div class="rv-skel"></div>'.repeat(6);
  }

  // ---- detail pop-up + photo zoom ----
  function openDetail(i) {
    const f = view[i]; if (!f) return;
    const name = mask(f.CustomerName || "Customer", "name"), order = mask(f.OrderNo, "order"), date = fmtDate(f.Date);
    const photos = imgs(f).map(u => `<img class="fb-img" onload="this.classList.add('is-loaded')" src="${esc(thumb(u, 400))}" alt="Customer photo" loading="lazy" decoding="async" data-zoom="${esc(u)}">`).join("");
    const m = document.createElement("div"); m.className = "rv-modal";
    m.innerHTML = `<div class="rv-dialog" role="dialog" aria-modal="true" aria-label="Customer review"><button type="button" class="rv-close" aria-label="Close">&times;</button>
      <div class="rv-head"><div class="rv-avatar">${esc(Array.from(name)[0] || "C")}</div><div class="rv-who"><b>${esc(name)}</b><span>${esc(order)}${date ? " · " + esc(date) : ""}</span></div></div>
      <p class="rv-text">${esc(String(f.Text || "").trim() || "Shared photos from this order.")}</p>
      ${photos ? `<div class="rv-photos">${photos}</div>` : ""}</div>`;
    const close = () => { m.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = e => { if (e.key === "Escape" && !document.querySelector(".rv-zoom")) close(); };
    m.addEventListener("click", e => { if (e.target === m || e.target.closest(".rv-close")) close(); });
    document.addEventListener("keydown", onKey); document.body.appendChild(m);
  }
  function zoom(u) {
    const o = document.createElement("div"); o.className = "rv-zoom";
    o.innerHTML = `<img src="${esc(thumb(u, 1100))}" alt=""><button type="button" aria-label="Close">&times;</button>`;
    const close = () => { o.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = e => { if (e.key === "Escape") close(); };
    o.addEventListener("click", close); document.addEventListener("keydown", onKey); document.body.appendChild(o);
  }

  document.addEventListener("click", e => {
    const z = e.target.closest("[data-zoom]");
    if (z) { e.stopPropagation(); zoom(z.dataset.zoom); return; }
    const c = e.target.closest("[data-open]");
    if (c && !e.target.closest(".rv-dialog")) openDetail(Number(c.dataset.open));
  });
  document.addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(".rv-card")) { e.preventDefault(); openDetail(Number(e.target.dataset.open)); }
  });
  $("rvSearch").addEventListener("input", e => { query = e.target.value; apply(); });
  document.querySelectorAll(".rv-chip").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll(".rv-chip").forEach(x => x.classList.toggle("active", x === b));
    filter = b.dataset.filter; apply();
  }));
  moreBtn.addEventListener("click", more);
  $("rvYear").textContent = new Date().getFullYear();

  // while the customer reads, quietly download the photos of the NEXT page so "Show more" is instant
  function prefetchNext() {
    const run = () => view.slice(shown, shown + PAGE).forEach(f => imgs(f).slice(0, 3).forEach(u => { const im = new Image(); im.decoding = "async"; im.src = thumb(u, 128); }));
    if ("requestIdleCallback" in window) requestIdleCallback(run, { timeout: 3000 }); else setTimeout(run, 1200);
  }

  function set(rows) { all = Array.isArray(rows) ? rows : []; setStats(); apply(); }

  async function load() {
    let cached = null;
    try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); if (c && Array.isArray(c.feedbacks)) cached = c.feedbacks; } catch (_) {}
    if (cached && cached.length) set(cached); else skeleton();
    try {
      let r;
      try { r = await TIE_API.get("getPublicFeedbacks"); } catch (_) { r = await TIE_API.post({ action: "getPublicFeedbacks" }); }
      const rows = Array.isArray(r.feedbacks) ? r.feedbacks : [];
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), feedbacks: rows })); } catch (_) {}
      if (JSON.stringify(rows) !== JSON.stringify(cached)) set(rows);
    } catch (e) {
      if (!cached || !cached.length) { grid.innerHTML = ""; showState("fa-wifi", "Couldn't load reviews right now. Please check your connection.", true); }
    }
  }
  load();
})();
