// =====================================================================
//  GOOGLE SHEETS සම්බන්ධය
// =====================================================================
//  API_URL = Apps Script "Web app" URL එක (Code.gs Deploy කරාම ලැබෙන, .../exec වලින් ඉවර වෙන එක).
//  හිස් ("") නම්: Google Sheet නැතුව, browser එකේම (localStorage) data save වෙනවා (පරණ විදිහ).
//  URL එකක් දැම්මොත්: items/orders/couriers... Google Sheet එකේ save වෙනවා, හැමෝටම එකම data පේනවා.
const API_URL = TIE_API.url;   // config.js වල දාන්න (api.js හරහා)
const USE_SHEETS = API_URL.trim() !== "";

// Sheets mode එකේදී cache එක වෙනම key එකක (පරණ sample data එක්ක පැටලෙන්නේ නැති වෙන්න)
const CACHE_KEY = USE_SHEETS ? "tie_store_cache_sheets" : "tie_store_cache";

// Admin password එක (Sheets mode) -- tab එක වහනකම් විතරක් මතක තියාගන්නවා
let adminPassword = USE_SHEETS ? (sessionStorage.getItem("tie_admin_pw") || "") : "";
let adminDataReady = false;   // Admin ගේ full data (cost එක්ක) load වෙලාද කියලා

// Replace with your deployed Google Apps Script Web App URL
const SCRIPT_URL = "YOUR_GOOGLE_APPS_SCRIPT_WEB_APP_URL_HERE";

// Built-in placeholder images (work offline, no external links needed)
function sampleImg(emoji, c1, c2, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="600" height="450" fill="url(#g)"/><text x="300" y="240" font-size="150" text-anchor="middle">${emoji}</text><text x="300" y="380" font-size="30" font-family="Arial" font-weight="bold" fill="#ffffff" text-anchor="middle">${label}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

// Serve appropriately sized Google Drive images instead of downloading the full original.
// The original URL remains stored in Sheets; only the displayed URL is resized.
function displayImageUrl(url, width = 640) {
  const value = String(url || "").trim();
  if (!value) return sampleImg("📦", "#e5e7eb", "#cbd5e1", "Product photo");
  if (/^https?:\/\/lh[0-9]+\.googleusercontent\.com\/d\//i.test(value)) {
    return value.replace(/=w[0-9]+(?:-h[0-9]+)?(?:-[a-z0-9-]+)?$/i, "") + "=w" + width;
  }
  return value;
}

// srcset for Google-hosted images so phones download small files and big screens get sharp ones
function imgSrcset(url, widths = [240, 360, 480, 720]) {
  const value = String(url || "").trim();
  if (!/^https?:\/\/lh[0-9]+\.googleusercontent\.com\/d\//i.test(value)) return "";
  return widths.map(w => displayImageUrl(value, w) + " " + w + "w").join(", ");
}

const STORE_VERSION = "v14";
const PERF_DEFAULTS = { Success1Day: 70, Success3Day: 90, Success1Week: 97 };

(function initStore() {
  // Keep the last successful catalog in localStorage so repeat visits render instantly.
  const TABLE_KEYS = ["items", "areas", "districts", "couriers", "courierPrices", "coupons", "config", "orders"];
  try {
    let cached = localStorage.getItem(CACHE_KEY);
    // Migrate the previous local-only cache when switching to the Sheets cache for the first time.
    if (!cached && USE_SHEETS) cached = localStorage.getItem("tie_store_cache");
    let parsed = cached ? JSON.parse(cached) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) parsed = {};
    TABLE_KEYS.forEach(k => { if (!Array.isArray(parsed[k])) parsed[k] = []; });
    localStorage.setItem(CACHE_KEY, JSON.stringify(parsed));
  } catch (e) {
    const empty = {};
    TABLE_KEYS.forEach(k => empty[k] = []);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(empty)); } catch (_) {}
  }
})();

let storeData;
try { storeData = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch (e) { storeData = {}; }
["items", "areas", "districts", "couriers", "courierPrices", "coupons", "config", "orders"].forEach(k => { if (!Array.isArray(storeData[k])) storeData[k] = []; });

let cart = JSON.parse(localStorage.getItem("tie_cart") || "[]");
let wishlist = JSON.parse(localStorage.getItem("tie_wishlist") || "[]");
let selectedCategory = "All";
let showOutOfStock = false;   // false = normal menu (in-stock only), true = separate "Out of stock" list
let selectedCourier = null;
let editorPhotosList = [];
let editorVariantsList = [];
let editingVariantIndex = -1; // For editing variants
let editorVariantImage = "";  // image of the variant currently being added/edited
let buyNowItems = null;       // when set, checkout page contains ONLY these items (Buy Now)
let activeDetailItem = null;
let selectedVariantIndex = 0;
let detailQty = 1;
let chatUploadedPhotoBase64 = null;

window.addEventListener("hashchange", checkRoute);
window.addEventListener("DOMContentLoaded", () => {
  enhanceSelect(document.getElementById("sortSelect"), { search: false });   // modern sort dropdown
  ["adminOrderFilter", "cpType", "cpVisibility", "cpAppliesTo"].forEach(id => enhanceSelect(document.getElementById(id), { search: false }));   // admin-in-shop dropdowns
  checkRoute();
  updateBadges();
  loadAllData();
});

function checkRoute() {
  if (window.location.hash === "#admin") {
    // Admin now lives in its own Order Manager (admin/admin.html). Pass the Sheet URL so there is nothing to type.
    try { if (USE_SHEETS) localStorage.setItem("tie_admin_api", API_URL.trim()); } catch (e) {}
    window.location.replace("admin/admin.html");
    return;
  }
  if (window.location.hash === "#admin-old") {
    document.getElementById("storefrontView").classList.add("hidden");
    document.getElementById("productDetailView").classList.add("hidden");
    document.getElementById("adminView").classList.remove("hidden");
  } else {
    document.getElementById("storefrontView").classList.remove("hidden");
    document.getElementById("adminView").classList.add("hidden");
  }
}

function showStorefront() {
  if (typeof resetFilters === "function") resetFilters();
  window.location.hash = "";
  checkRoute();
}

function showStorefrontCatalog() {
  document.getElementById("catalogSection").classList.remove("hidden");
  document.getElementById("productDetailView").classList.add("hidden");
  document.body.style.overflow = "";
}

// ---------------------------------------------------------------------
//  API helpers  (browser  <->  Apps Script)
// ---------------------------------------------------------------------
// GET  = "දත්ත දෙන්න"        POST = "මේ දත්ත save කරන්න"
// POST වලට Content-Type "text/plain" දාන්නේ browser එකේ CORS "preflight" check එක මඟහරින්න.
// api.js (TIE_API) හරහා යනවා -- API logic එක තියෙන්නේ api.js එකේ
const apiGet = TIE_API.get;
// the catalog request is started in <head> (before this file is even parsed); use it once, fall back to a normal request
async function takePrefetched() {
  const p = window.__tiePre; window.__tiePre = null;
  if (p) { try { const d = await p; if (d && d.ok) return d; } catch (e) {} }
  return apiGet("getAll");
}
// any call that changes an order makes the "fresh for 30s" order-status cache stale
const TRACK_READ_ONLY = ["trackOrders", "trackOrder", "getOrderReview", "customerOrderDetail", "getAll", "getPublicFeedbacks"];
const apiPost = payload => {
  if (payload && !TRACK_READ_ONLY.includes(payload.action)) window.__trackStale = true;
  return TIE_API.post(payload);
};

// ---------------------------------------------------------------------
//  Data load
// ---------------------------------------------------------------------
function renderStorefrontAll() {
  renderCategories();
  renderProducts();
  renderFooterContact();
  applySiteLogo();
  applySectionSwitches();
}

// Admin > Site Info > Logo: LOGO_URL config එක තියෙනවා නම් header logo + browser tab icon එක ඒකට වෙනස් වෙනවා
function applySiteLogo() {
  const row = ((storeData && storeData.config) || []).find(c => c.Key === "LOGO_URL");
  const url = row && String(row.Value || "").trim();
  if (!url || !/^https?:\/\//i.test(url)) return;
  document.querySelectorAll(".brand-logo").forEach(img => {
    if (img.getAttribute("src") === url) return;
    img.classList.remove("logo-ready", "logo-off");          // keep the space empty until the new logo has loaded
    img.onload = () => img.classList.add("logo-ready");
    img.onerror = () => img.classList.add("logo-off");
    img.src = url;
  });
  let fav = document.querySelector('link[rel="icon"]');
  if (!fav) { fav = document.createElement("link"); fav.rel = "icon"; document.head.appendChild(fav); }
  fav.href = url;
}

// Server එකෙන් ආපු tables storeData එකට දානවා
function applyServerData(data) {
  ["items", "areas", "districts", "couriers", "courierPrices", "coupons", "config", "orders"].forEach(k => {
    if (Array.isArray(data[k])) storeData[k] = data[k];
  });
  normalizeItems();
  saveLocalCache(false);     // false = Sheet එකට ආපහු යවන්න එපා
  takeSnapshot();
}

function normalizeItems() {
  (storeData.items || []).forEach(i => {
    if (Array.isArray(i.SubVariants)) i.SubVariants = JSON.stringify(i.SubVariants);
    if (!i.SubVariants) i.SubVariants = "[]";
    if (!Array.isArray(i.Images)) i.Images = i.Images ? [i.Images] : [];
  });
}

let publicFeedbackRows = [];
const PUBLIC_FEEDBACK_CACHE_KEY = "tie_public_feedbacks_cache_v1";
let publicFeedbackActiveIndex = 0;
let publicFeedbackSig = "";

function publicFeedbackMaskedLabel(value, kind) {
  // Order: TIE-123456 -> TIE-123**   |   Name: Dineth Pansilu -> Din** Pan**  (every word keeps 3 letters)
  // Also safe on values the server already masked.
  const raw = String(value || "").trim();
  if (kind === "order") {
    const chars = Array.from(raw.replace(/\*+/g, ""));
    return (chars.slice(0, 7).join("") || "ORDER") + "**";
  }
  const words = raw.split(/\s+/).map(w => w.replace(/\*+/g, "")).filter(Boolean);
  if (!words.length) return "Cus**";
  return words.map(w => Array.from(w).slice(0, 3).join("") + "**").join(" ");
}

function publicFeedbackThumbUrl(url, width = 160) {
  const value = String(url || "").trim();
  if (!value) return value;
  const driveId = value.match(/[?&]id=([^&]+)/) || value.match(/\/d\/([^/?]+)/);
  if (driveId && /drive\.google\.com/i.test(value)) {
    // lh3 = Google's fast image CDN (cached on the phone by sw.js). The old drive.google.com/thumbnail URL was slow; img-fallback.js still tries it if lh3 ever fails.
    return "https://lh3.googleusercontent.com/d/" + encodeURIComponent(driveId[1]) + "=w" + width;
  }
  if (/^https?:\/\/lh[0-9]+\.googleusercontent\.com\/d\//i.test(value)) return displayImageUrl(value, width);
  return value;
}


// Home page order: reviews that have photos come first, mixed with text-only ones (photo, text, photo, text ...).
// Each group is shuffled, so a different set of reviews leads on every visit.
function mixFeedbacksByPhoto(rows) {
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const hasPhoto = f => Array.isArray(f.ImagesJSON) && f.ImagesJSON.length > 0;
  const withPhoto = shuffle(rows.filter(hasPhoto));
  const noPhoto = shuffle(rows.filter(f => !hasPhoto(f)));
  const out = [];
  while (withPhoto.length || noPhoto.length) {
    if (withPhoto.length) out.push(withPhoto.shift());
    if (noPhoto.length) out.push(noPhoto.shift());
  }
  return out;
}

function renderPublicFeedbacks(rows) {
  const host = document.getElementById("publicFeedbackGrid");
  const section = document.getElementById("feedbacksSection");
  if (!host || !section) return;
  const nextRows = Array.isArray(rows) ? rows : [];
  // Same reviews as already on screen -> do nothing (no flicker, no reloaded photos, carousel keeps its place)
  const sig = JSON.stringify(nextRows);
  if (sig === publicFeedbackSig && host.querySelector(".public-feedback-card")) { section.classList.remove("hidden"); return; }
  publicFeedbackSig = sig;
  publicFeedbackRows = mixFeedbacksByPhoto(nextRows);
  publicFeedbackActiveIndex = Math.max(0, Math.min(publicFeedbackActiveIndex, publicFeedbackRows.length - 1));
  host.classList.remove("is-skeleton");
  if (!publicFeedbackRows.length) {
    publicFeedbackSig = "";
    host.innerHTML = "";
    section.classList.add("hidden");
    const controls = document.getElementById("publicFeedbackControls");
    if (controls) controls.hidden = true;
    return;
  }
  host.innerHTML = publicFeedbackRows.map((f, i) => {
    const text = String(f.Text || "").trim();
    const photos = (Array.isArray(f.ImagesJSON) ? f.ImagesJSON : []).slice(0, 3).map(u => {
      const thumb = publicFeedbackThumbUrl(u, 128);
      return `<img class="fb-img" onload="this.classList.add('is-loaded')" src="${escAttr(thumb)}" loading="lazy" decoding="async" fetchpriority="low" width="42" height="42" alt="Customer feedback photo" onclick="event.stopPropagation();tieZoom('${escJs(u)}')" title="Tap to enlarge">`;
    }).join("");
    const extra = (Array.isArray(f.ImagesJSON) ? f.ImagesJSON.length : 0) - 3;
    const morePhotos = extra > 0 ? `<span class="public-feedback-extra">+${extra}</span>` : "";
    return `<article class="public-feedback-card" role="button" tabindex="0" onclick="openPublicFeedbackDetails(${i})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openPublicFeedbackDetails(${i})}">
      <div class="public-feedback-meta"><b>${escHtml(publicFeedbackMaskedLabel(f.CustomerName || "Customer", "name"))}</b><span>${escHtml(publicFeedbackMaskedLabel(f.OrderNo || "", "order"))}</span></div>
      <p>${escHtml(text || "Shared photos from this order.")}</p>
      <div class="public-feedback-photos">${photos}${morePhotos}</div>
      <span class="public-feedback-more">Read review <i class="fa-solid fa-arrow-right"></i></span>
    </article>`;
  }).join("");
  section.classList.remove("hidden");
  updatePublicFeedbackCarouselControls();
  prefetchFeedbackThumbs(publicFeedbackRows);
}

// Warm the phone's cache with the small review photos while the browser is idle, so they appear instantly when the customer scrolls / opens the Reviews page.
let fbPrefetched = new Set();
function prefetchFeedbackThumbs(rows) {
  const run = () => {
    let n = 0;
    (rows || []).forEach(f => (Array.isArray(f.ImagesJSON) ? f.ImagesJSON : []).slice(0, 3).forEach(u => {
      if (n >= 24) return;
      const t = publicFeedbackThumbUrl(u, 128);
      if (!t || fbPrefetched.has(t)) return;
      fbPrefetched.add(t); n++;
      const im = new Image(); im.decoding = "async"; im.src = t;
    }));
  };
  if ("requestIdleCallback" in window) requestIdleCallback(run, { timeout: 4000 }); else setTimeout(run, 1500);
}

function readCachedPublicFeedbacks() {
  try {
    const cached = JSON.parse(localStorage.getItem(PUBLIC_FEEDBACK_CACHE_KEY) || "null");
    return cached && Array.isArray(cached.feedbacks) ? cached.feedbacks : null;
  } catch (_) { return null; }
}

async function loadPublicFeedbacks() {
  const host = document.getElementById("publicFeedbackGrid");
  const section = document.getElementById("feedbacksSection");
  if (!host || !section) return;

  // Stale-while-revalidate: show the last approved reviews instantly, then refresh silently.
  const cachedRows = readCachedPublicFeedbacks();
  if (cachedRows && cachedRows.length) renderPublicFeedbacks(cachedRows);
  else {
    // No cache yet: reserve the space with a soft placeholder so the page below does not jump when reviews arrive.
    section.classList.remove("hidden");
    host.classList.add("is-skeleton");
    host.innerHTML = '<div class="public-feedback-skel"></div><div class="public-feedback-skel"></div><div class="public-feedback-skel"></div>';
  }

  try {
    let r = null;
    const prefetched = window.__tieFeedbackPre;
    window.__tieFeedbackPre = null;
    if (prefetched) {
      try { r = await prefetched; } catch (_) { r = null; }
      if (!r || r.ok !== true || !Array.isArray(r.feedbacks)) r = await apiPost({ action: "getPublicFeedbacks" });
    } else {
      try { r = await apiGet("getPublicFeedbacks"); }
      catch (_) { r = await apiPost({ action: "getPublicFeedbacks" }); }
    }
    const freshRows = Array.isArray(r.feedbacks) ? r.feedbacks : [];
    try { localStorage.setItem(PUBLIC_FEEDBACK_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), feedbacks: freshRows })); } catch (_) {}
    renderPublicFeedbacks(freshRows);
  } catch (e) {
    // Keep the cached reviews visible when the network is slow or temporarily unavailable.
    if (!cachedRows || !cachedRows.length) {
      publicFeedbackRows = [];
      host.classList.remove("is-skeleton");
      host.innerHTML = "";
      section.classList.add("hidden");
    }
    console.warn("Public feedback refresh failed; showing cached reviews when available", e);
  }
}

function publicFeedbackPageSize(host) {
  if (!host) return 1;
  if (window.matchMedia && window.matchMedia("(max-width: 600px)").matches) return 2;
  const first = host.querySelector(".public-feedback-card");
  if (!first) return 1;
  const gap = parseFloat(getComputedStyle(host).gap) || 12;
  return Math.max(1, Math.floor((host.clientWidth + gap) / (first.getBoundingClientRect().width + gap)));
}

function updatePublicFeedbackCarouselControls() {
  const host = document.getElementById("publicFeedbackGrid");
  const controls = document.getElementById("publicFeedbackControls");
  if (!host || !controls) return;
  const desktopCylinder = false; // 3D carousel removed: desktop uses the same flat swipe/scroll cards as mobile
  host.classList.toggle("is-3d-cylinder", !!desktopCylinder);
  const canNavigate = desktopCylinder || publicFeedbackRows.length > publicFeedbackPageSize(host);
  controls.hidden = !canNavigate;
  if (desktopCylinder) {
    host.scrollLeft = 0;
    updatePublicFeedbackCylinder();
  } else {
    host.querySelectorAll(".public-feedback-card").forEach(card => {
      card.style.removeProperty("--fb-angle");
      card.style.removeProperty("--fb-radius");
      card.style.removeProperty("--fb-opacity");
      card.style.removeProperty("--fb-z");
      card.style.removeProperty("--fb-scale");
      card.removeAttribute("aria-hidden");
      card.tabIndex = 0;
      card.style.pointerEvents = "";
    });
  }
  ensureFeedbackLoop();
}

function updatePublicFeedbackCylinder() {
  const host = document.getElementById("publicFeedbackGrid");
  if (!host || !host.classList.contains("is-3d-cylinder")) return;
  const cards = Array.from(host.querySelectorAll(".public-feedback-card"));
  const count = cards.length;
  if (!count) return;
  const radius = Math.max(245, Math.min(285, host.clientWidth * 0.2));
  const angleStep = count >= 5 ? 38 : 48;
  const maxVisible = count >= 5 ? 2 : 1;
  cards.forEach((card, i) => {
    let relative = (i - publicFeedbackActiveIndex + count) % count;
    if (relative > count / 2) relative -= count;
    const distance = Math.abs(relative);
    const hidden = distance > maxVisible;
    const angle = relative * angleStep;
    card.style.setProperty("--fb-angle", angle + "deg");
    card.style.setProperty("--fb-radius", radius + "px");
    card.style.setProperty("--fb-opacity", hidden ? "0" : (distance === 0 ? "1" : distance === 1 ? ".92" : ".42"));
    card.style.setProperty("--fb-scale", distance === 0 ? "1" : distance === 1 ? ".9" : ".76");
    card.style.setProperty("--fb-z", String(20 - distance));
    card.setAttribute("aria-hidden", hidden ? "true" : "false");
    card.tabIndex = hidden ? -1 : 0;
    card.style.pointerEvents = hidden ? "none" : "auto";
  });
}

function movePublicFeedback(direction) {
  const host = document.getElementById("publicFeedbackGrid");
  if (!host || !direction || publicFeedbackRows.length <= 1) return;
  if (host.classList.contains("is-3d-cylinder")) {
    publicFeedbackActiveIndex = (publicFeedbackActiveIndex + (direction > 0 ? 1 : -1) + publicFeedbackRows.length) % publicFeedbackRows.length;
    updatePublicFeedbackCylinder();
    return;
  }
  const first = host.querySelector(".public-feedback-card");
  if (!first) return;
  const gap = parseFloat(getComputedStyle(host).gap) || 12;
  const pageSize = publicFeedbackPageSize(host);
  const step = (first.getBoundingClientRect().width + gap) * pageSize;
  if (fbLoopW > 0) {   // looping rail: step forward/back smoothly, wrapping seamlessly
    if (direction < 0 && host.scrollLeft < step) host.scrollTo({ left: host.scrollLeft + fbLoopW, behavior: "instant" });
    host.scrollBy({ left: direction > 0 ? step : -step, behavior: "smooth" });
    return;
  }
  const max = Math.max(0, host.scrollWidth - host.clientWidth);
  if (max <= 3) return;
  const current = host.scrollLeft;
  const target = direction > 0 ? (current + step >= max - 3 ? 0 : Math.min(max, current + step)) : (current - step <= 3 ? max : Math.max(0, current - step));
  host.scrollTo({ left: target, behavior: "smooth" });
}

window.addEventListener("resize", updatePublicFeedbackCarouselControls, { passive: true });

// Desktop: drag the review cards with the mouse (grab / hand cursor). Smooth: follows the mouse 1:1, then glides to a stop (inertia).
(function () {
  const host = document.getElementById("publicFeedbackGrid");
  if (!host) return;
  let down = false, moved = false, startX = 0, startLeft = 0, lastX = 0, lastT = 0, vel = 0, raf = 0;
  function stopGlide() { if (raf) { cancelAnimationFrame(raf); raf = 0; } host.classList.remove("is-gliding"); }
  function glide() {
    host.classList.add("is-gliding");
    let prev = performance.now();
    (function step(now) {
      const dt = Math.min(32, now - prev); prev = now;
      const before = host.scrollLeft;
      host.scrollLeft = before + vel * dt;
      vel *= Math.pow(0.94, dt / 16);                      // friction
      if (Math.abs(vel) < 0.02 || host.scrollLeft === before) { stopGlide(); return; }
      raf = requestAnimationFrame(step);
    })(prev);
  }
  host.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    stopGlide();
    down = true; moved = false; startX = e.pageX; startLeft = host.scrollLeft; lastX = e.pageX; lastT = performance.now(); vel = 0;
  });
  window.addEventListener("mousemove", e => {
    if (!down) return;
    const dx = e.pageX - startX;
    if (!moved && Math.abs(dx) > 5) { moved = true; host.classList.add("is-dragging"); }
    if (moved) {
      e.preventDefault();
      host.scrollLeft = startLeft - dx;
      const now = performance.now(), dt = now - lastT;
      if (dt > 0) vel = vel * 0.6 + ((lastX - e.pageX) / dt) * 0.4;   // px per ms, smoothed
      lastX = e.pageX; lastT = now;
    }
  });
  function end() {
    if (!down) return;
    down = false;
    if (moved) {
      host.classList.remove("is-dragging");
      if (performance.now() - lastT > 80) vel = 0;           // paused before letting go -> no glide
      if (Math.abs(vel) > 0.05) glide();
      // a drag must not open the review the mouse ended on
      const block = ev => { ev.stopPropagation(); ev.preventDefault(); };
      host.addEventListener("click", block, { capture: true, once: true });
      setTimeout(() => host.removeEventListener("click", block, true), 0);
    }
  }
  window.addEventListener("mouseup", end);
  host.addEventListener("mouseleave", () => { if (down && moved) end(); });
  host.addEventListener("wheel", stopGlide, { passive: true });
  host.addEventListener("dragstart", e => e.preventDefault()); // stop photos being "dragged out"
})();

// Auto-play: the reviews glide continuously and smoothly (like a ticker) and loop forever, never jumping or stopping at the end.
// They only ease to a halt while the mouse is over them / being dragged / touched / a review is open, then ease back up to speed.
let fbLoopW = 0;   // width of one full set of reviews (the clones after it make the loop seamless)
function ensureFeedbackLoop() {
  const host = document.getElementById("publicFeedbackGrid");
  if (!host) return;
  host.querySelectorAll(".public-feedback-card.is-clone").forEach(c => c.remove());
  host.classList.remove("is-marquee");
  fbLoopW = 0;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cards = host.querySelectorAll(".public-feedback-card");
  if (cards.length < 2 || !host.clientWidth) return;
  const gap = parseFloat(getComputedStyle(host).gap) || 12;
  const last = cards[cards.length - 1];
  const setW = last.offsetLeft + last.offsetWidth - cards[0].offsetLeft + gap;
  if (setW < host.clientWidth + 8) return;                 // everything already fits -> nothing to scroll
  Array.from(cards).forEach(c => {
    const k = c.cloneNode(true);
    k.classList.add("is-clone"); k.setAttribute("aria-hidden", "true"); k.tabIndex = -1;
    host.appendChild(k);
  });
  fbLoopW = setW;
  host.classList.add("is-marquee");
}
(function () {
  const host = document.getElementById("publicFeedbackGrid");
  const section = document.getElementById("feedbacksSection");
  if (!host || !section) return;
  const SPEED = 38;                       // pixels per second
  let hovering = false, inView = true, pausedUntil = 0, pos = 0, factor = 0, prev = 0;
  const pause = ms => { pausedUntil = Date.now() + ms; };
  host.addEventListener("mouseenter", () => { hovering = true; });
  host.addEventListener("mouseleave", () => { hovering = false; });
  host.addEventListener("touchstart", () => pause(4000), { passive: true });
  host.addEventListener("wheel", () => pause(4000), { passive: true });
  host.addEventListener("keydown", () => pause(4000));
  const controls = document.getElementById("publicFeedbackControls");
  if (controls) controls.addEventListener("click", () => pause(4000));
  if ("IntersectionObserver" in window) new IntersectionObserver(es => { inView = es[0].isIntersecting; }).observe(host);
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(50, now - (prev || now)); prev = now;
    const idle = document.hidden || hovering || !inView || Date.now() < pausedUntil ||
      host.classList.contains("is-dragging") || host.classList.contains("is-gliding") ||
      section.classList.contains("hidden") || !!document.querySelector(".public-feedback-modal");
    const target = (!idle && fbLoopW > 0) ? 1 : 0;
    factor += (target - factor) * Math.min(1, dt / 350);   // ease in / out, never an abrupt stop or start
    if (fbLoopW <= 0) return;
    if (Math.abs(host.scrollLeft - pos) > 2) { pos = host.scrollLeft; host.style.setProperty("--fb-frac", "0"); }   // somebody scrolled it themselves -> follow
    if (factor < 0.002) return;
    pos += SPEED * factor * dt / 1000;
    if (pos >= fbLoopW) pos -= fbLoopW;                      // seamless wrap: the clones look identical to the start
    // scrollLeft only moves in whole pixels (looks steppy at ~0.6px/frame), so the leftover fraction is applied as a tiny GPU translate on the cards
    const whole = Math.floor(pos);
    host.scrollTo({ left: whole, behavior: "instant" });
    host.style.setProperty("--fb-frac", (pos - whole).toFixed(3));
  }
  requestAnimationFrame(frame);
})();


function openPublicFeedbackDetails(index) {
  const f = publicFeedbackRows[index]; if (!f) return;
  const photos = (Array.isArray(f.ImagesJSON) ? f.ImagesJSON : []).map(u => {
    const thumb = publicFeedbackThumbUrl(u, 400);
    return `<img class="fb-img" onload="this.classList.add('is-loaded')" src="${escAttr(thumb)}" loading="lazy" decoding="async" alt="Customer feedback photo" onclick="event.stopPropagation();tieZoom('${escJs(u)}')" title="Tap to enlarge">`;
  }).join("");
  const modal = document.createElement("div"); modal.className = "public-feedback-modal";
  modal.innerHTML = `<div class="public-feedback-dialog" role="dialog" aria-modal="true" aria-label="Customer feedback"><button type="button" class="public-feedback-close" aria-label="Close">&times;</button><div class="public-feedback-meta public-feedback-dialog-meta"><b>${escHtml(publicFeedbackMaskedLabel(f.CustomerName || "Customer", "name"))}</b><span>Order ${escHtml(publicFeedbackMaskedLabel(f.OrderNo || "", "order"))}</span></div><p>${escHtml(f.Text || "Shared photos from this order.")}</p><div class="public-feedback-detail-photos">${photos}</div></div>`;
  const close = () => { modal.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") close(); };
  modal.addEventListener("click", e => { if (e.target === modal || e.target.closest(".public-feedback-close")) close(); });
  document.addEventListener("keydown", onKey); document.body.appendChild(modal);
}

async function loadAllData() {
  // Fetch approved reviews in parallel with the catalogue request; cached reviews render immediately.
  if (USE_SHEETS) loadPublicFeedbacks();
  const loader = document.getElementById("loader");
  const hasCache = storeData.items && storeData.items.length > 0;

  // 1) Cache එකෙන් ඉක්මනින් පෙන්වනවා (Sheets mode එකේදී cache එක හිස් නම් loader එක තියෙනවා)
  if (!USE_SHEETS || hasCache) {
    if (loader) loader.classList.add("hidden");
    renderStorefrontAll();
    // product page already open? pick up the latest warranty from the Sheet
    try {
      const pd = document.getElementById("productDetailView");
      if (pd && !pd.classList.contains("hidden") && activeDetailItem) {
        const fresh = (storeData.items || []).find(i => String(i.ID) === String(activeDetailItem.ID));
        if (fresh) { activeDetailItem = fresh; renderDetailWarranty(fresh); }
      }
    } catch (_) {}
    // cart quantities / out-of-stock lines follow the latest stock from the Sheet
    try {
      if (autoFixCartStock(true)) {
        const cm = document.getElementById("cartModal");
        if (cm && !cm.classList.contains("hidden")) renderCartItems();
      }
    } catch (_) {}
  }

  // 2) Google Sheet එකෙන් අලුත්ම data
  if (USE_SHEETS) {
    try {
      let data;
      if (adminPassword) {
        await flushSheetSync();                                   // save නොකළ වෙනස්කම් තියෙනවා නම් කලින් save කරනවා
        data = await apiPost({ action: "getAdminAll", password: adminPassword });
        adminDataReady = true;
      } else {
        data = await takePrefetched();
      }
      applyServerData(data);
    } catch (e) {
      console.error(e);
      if (adminPassword && /password|attempts/i.test(e.message)) {
        adminPassword = ""; adminDataReady = false;
        sessionStorage.removeItem("tie_admin_pw");
      }
      showCartToast("⚠ Could not reach the server: " + e.message);
    }
    if (loader) loader.classList.add("hidden");
    renderStorefrontAll();
  }

  const dash = document.getElementById("adminDashboard");
  if (USE_SHEETS && adminDataReady && window.location.hash === "#admin" && dash.classList.contains("hidden")) {
    showAdminDashboard();
  } else if (dash && !dash.classList.contains("hidden")) {
    renderAdminAll();
  }
  // Dynamic link included in order messages: open the matching order directly on any device.
  try {
    const linkedOrderId = new URLSearchParams(window.location.search).get("trackOrder");
    if (linkedOrderId) {
      const cleanId = String(linkedOrderId).trim().toUpperCase();
      openTrackModal(); trackShowDetail(cleanId);
    }
  } catch (_) {}
}

// ---------------------------------------------------------------------
//  Save  (localStorage + Google Sheet)
// ---------------------------------------------------------------------
// පරණ code එකේ තැන් ගොඩක් saveLocalCache() කියලා call කරනවා. ඒ නිසා මෙතනින්ම
// "මොනවා වෙනස් වුණාද" බලලා (snapshot එකත් එක්ක සංසන්දනය කරලා) Sheet එකට යවනවා.
function saveLocalCache(triggerSync = true) {
  try {
    const copy = USE_SHEETS ? Object.assign({}, storeData, { orders: [] }) : storeData;   // orders local වල තියාගන්නේ නැහැ (Sheets mode)
    localStorage.setItem(CACHE_KEY, JSON.stringify(copy));
  } catch (e) {
    console.warn("localStorage full", e);
    if (!USE_SHEETS) notify("Browser storage is full. Please use a Google Sheet connection or smaller images.");
  }
  if (triggerSync === true && USE_SHEETS && adminDataReady) scheduleSheetSync();
}

const SYNC_TABLES = ["items", "areas", "couriers", "courierPrices", "coupons", "config"];
let syncSnapshot = {};
let syncTimer = null;
let syncChain = Promise.resolve({ ok: true });

function takeSnapshot() {
  SYNC_TABLES.forEach(t => { syncSnapshot[t] = JSON.stringify(storeData[t] || []); });
}

function scheduleSheetSync() {
  clearTimeout(syncTimer);
  setSyncStatus("pending");
  syncTimer = setTimeout(() => flushSheetSync(), 1200);     // 1.2s ඇතුළත තවත් වෙනසක් වුණොත් එකට යවනවා
}

// සියලු වෙනස්කම් දැන්ම Sheet එකට යවනවා. Result: { ok, error }
function flushSheetSync() {
  if (!(USE_SHEETS && adminDataReady)) return Promise.resolve({ ok: true });
  clearTimeout(syncTimer);
  syncTimer = null;
  syncChain = syncChain.then(runSheetSync);                 // එකින් එක පිළිවෙලට
  return syncChain;
}

async function runSheetSync() {
  try {
    for (const t of SYNC_TABLES) {
      const now = JSON.stringify(storeData[t] || []);
      if (now === syncSnapshot[t]) continue;                // වෙනසක් නැති table skip

      setSyncStatus("saving");
      const res = await apiPost({ action: "saveTable", password: adminPassword, table: t, rows: JSON.parse(now) });

      // Server එක photos Google Drive links වලට හරවලා rows ආපහු එවනවා
      if (res.rows && JSON.stringify(storeData[t] || []) === now) {
        storeData[t] = res.rows;
        if (t === "items") {
          normalizeItems();
          saveLocalCache(false);
          renderAdminItems();
          renderProducts();
          renderCategories();
        }
        syncSnapshot[t] = JSON.stringify(storeData[t]);
      } else {
        syncSnapshot[t] = now;
      }
    }
    setSyncStatus("saved");
    return { ok: true };
  } catch (e) {
    console.error(e);
    setSyncStatus("error", e.message);
    return { ok: false, error: e.message };
  }
}

function setSyncStatus(state, msg) {
  let b = document.getElementById("syncBadge");
  if (!b) {
    b = document.createElement("div");
    b.id = "syncBadge";
    document.body.appendChild(b);
  }
  const text = {
    pending: "⏳ Changes waiting to save...",
    saving: "☁️ Saving to Google Sheet...",
    saved: "✅ Saved to Google Sheet",
    error: "⚠️ Could not save: " + (msg || "")
  }[state];
  b.className = "sync-badge " + state;
  b.innerText = text;
  b.style.display = "block";
  clearTimeout(setSyncStatus._t);
  if (state === "saved") setSyncStatus._t = setTimeout(() => { b.style.display = "none"; }, 2500);
}

// Admin order එකක් update/delete කරනකොට Sheet එකේ ඒ පේළිය විතරක් වෙනස් කරනවා
async function persistOrder(payload) {
  if (!USE_SHEETS) { saveLocalCache(); return true; }
  try {
    setSyncStatus("saving");
    await apiPost(Object.assign({ password: adminPassword }, payload));
    setSyncStatus("saved");
    return true;
  } catch (e) {
    setSyncStatus("error", e.message);
    notify("Could not save to Google Sheet: " + e.message);
    return false;
  }
}

// ==================== STOREFRONT ====================
// Category bar order: a category with a position number (Admin > Categories) goes in that order first, every other category follows A to Z
function homeCatPos() {
  const row = ((storeData && storeData.config) || []).find(c => c.Key === "HOME_CAT_POS");
  const out = {};
  if (!row || row.Value === "" || row.Value == null) return out;
  try { const x = JSON.parse(String(row.Value)); if (x && typeof x === "object") Object.keys(x).forEach(k => { const n = Number(x[k]); if (n > 0) out[k.trim().toLowerCase()] = n; }); } catch (_) {}
  return out;
}
function orderedCategoryNames() {
  const names = [...new Set(storeData.items.map(i => (i.Category || "").trim()).filter(Boolean))];
  const pos = homeCatPos(), p = n => pos[n.toLowerCase()] || 1e9;
  return names.sort((a, b) => (p(a) - p(b)) || a.localeCompare(b, undefined, { sensitivity: "base" }));
}
function renderCategories() {
  const cats = ["All", ...orderedCategoryNames(), ...(storeData.items.some(i => !(i.Category || "").trim()) ? ["No category"] : [])];
  if (!cats.includes(selectedCategory)) selectedCategory = "All";      // category එක මැකුවා නම් All වෙත
  const btn = (c, cls) => `<button type="button" data-cat="${escAttr(c)}" class="${cls} ${selectedCategory === c ? 'active' : ''}">${escHtml(c)}</button>`;
  const container = document.getElementById("categoryTabs");
  if (container) container.innerHTML = cats.map(c => btn(c, "cat-btn")).join("");
  const track = document.getElementById("catTrack");
  if (track) {
    track.innerHTML = cats.map(c => btn(c, "cat-chip")).join("");
    const strip = document.getElementById("catStrip");
    if (strip) strip.classList.toggle("hidden", cats.length < 2);
    const on = track.querySelector(".cat-chip.active");
    if (on && track.scrollWidth > track.clientWidth) track.scrollTo({ left: Math.max(0, on.offsetLeft - track.clientWidth / 2 + on.offsetWidth / 2), behavior: "smooth" });
    if (!track._bound) { track.addEventListener("scroll", updateCatArrows, { passive: true }); track._bound = true; }
    updateCatArrows();
  }
  const label = document.getElementById("catMenuLabel");
  if (label) label.innerText = selectedCategory === "All" ? "Categories" : selectedCategory;
}
function escHtml(v) { return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
const escAttr = escHtml;

// category chips (dropdown + strip): one delegated click handler
document.addEventListener("click", e => {
  const b = e.target.closest("[data-cat]");
  if (b) setCategory(b.dataset.cat);
});

// arrow buttons: show only when there are more categories than fit
function scrollCatStrip(dir) {
  const t = document.getElementById("catTrack");
  if (t) t.scrollBy({ left: dir * Math.max(160, t.clientWidth * 0.7), behavior: "smooth" });
}
function updateCatArrows() {
  const t = document.getElementById("catTrack"); if (!t) return;
  const overflow = t.scrollWidth - t.clientWidth > 4;
  const prev = document.getElementById("catPrev"), next = document.getElementById("catNext");
  [prev, next].forEach(b => b && b.classList.toggle("hidden", !overflow));
  if (prev) prev.disabled = t.scrollLeft <= 2;
  if (next) next.disabled = t.scrollLeft + t.clientWidth >= t.scrollWidth - 2;
}
window.addEventListener("resize", updateCatArrows);

function updateOosButton() {
  const btn = document.getElementById("oosBtn"); if (!btn) return;
  const n = storeData.items.filter(i => i.Active !== false && !(Number(i.Stock) > 0)).length;
  btn.classList.toggle("hidden", n === 0 && !showOutOfStock);
  btn.classList.toggle("on", showOutOfStock);
  btn.innerHTML = showOutOfStock
    ? '<i class="fa-solid fa-arrow-left"></i> Back to products'
    : `<i class="fa-solid fa-box-open"></i> Out of stock (${n})`;
}
function toggleOutOfStock() {
  showOutOfStock = !showOutOfStock;
  renderProducts();
  const sec = document.getElementById("catalogSection");
  if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
}

function setCategory(cat) {
  selectedCategory = cat;
  renderCategories();
  renderProducts();
  closeCatMenu();
  requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));   // picked a category -> jump to the top
}

function toggleCatMenu(e) {
  if (e) e.stopPropagation();
  const dd = document.getElementById("categoryTabs");
  const open = dd.classList.contains("hidden");
  dd.classList.toggle("hidden", !open);
  document.getElementById("catMenu").classList.toggle("open", open);
  document.getElementById("catMenuBtn").setAttribute("aria-expanded", open ? "true" : "false");
}

function closeCatMenu() {
  const dd = document.getElementById("categoryTabs");
  if (!dd) return;
  dd.classList.add("hidden");
  document.getElementById("catMenu").classList.remove("open");
  document.getElementById("catMenuBtn").setAttribute("aria-expanded", "false");
}
document.addEventListener("click", e => { if (!e.target.closest("#catMenu")) closeCatMenu(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeCatMenu(); });

// ---- Filter view: when a category filter or a search (Enter) is active, hide hero + feedbacks + hot deals ----
let activeSearch = "";
function isFilterActive() { return selectedCategory !== "All" || !!activeSearch; }
function updateFilterView() { document.body.classList.toggle("is-filtering", isFilterActive()); }
function applySearchFilter() {
  const input = document.getElementById("searchInput");
  activeSearch = String((input && input.value) || "").trim();
  const box = document.getElementById("searchSuggestions");
  if (box) box.classList.add("hidden");
  if (input) { input.setAttribute("aria-expanded", "false"); input.blur(); }
  renderProducts();
  const sec = document.getElementById("catalogSection");
  if (sec) window.scrollTo({ top: 0, behavior: "smooth" });
}
function resetFilters() {
  const input = document.getElementById("searchInput");
  if (input) input.value = "";
  const clear = document.getElementById("searchClear");
  if (clear) clear.classList.add("hidden");
  activeSearch = ""; selectedCategory = "All";
  if (storeData && storeData.items) { renderCategories(); renderProducts(); } else updateFilterView();
}

function renderProducts() {
  const sortSelect = document.getElementById("sortSelect");
  const sort = sortSelect ? sortSelect.value : "default";

  let filtered = storeData.items.filter(item => {
    if (item.Active === false) return false;
    const matchCat = selectedCategory === "All" || (selectedCategory === "No category" ? !(item.Category || "").trim() : item.Category === selectedCategory);
    if (!matchCat) return false;
    if (activeSearch && !itemMatchesSearchQuery(item, activeSearch)) return false;   // search + Enter
    return showOutOfStock ? !(Number(item.Stock) > 0) : Number(item.Stock) > 0;   // out-of-stock items live in their own list
  });
  updateOosButton();
  updateFilterView();

  if (sort === "az") filtered.sort((a, b) => a.Name.localeCompare(b.Name));
  if (sort === "za") filtered.sort((a, b) => b.Name.localeCompare(a.Name));
  if (sort === "low-high") filtered.sort((a, b) => itemPriceInfo(a).min - itemPriceInfo(b).min);
  if (sort === "high-low") filtered.sort((a, b) => itemPriceInfo(b).min - itemPriceInfo(a).min);
  if (sort === "default") {            // Admin > Home Page > Featured items: these come first, in the admin's order
    const first = homeFirstIds();
    if (first.length) {
      const pos = new Map(first.map((id, i) => [id, i]));
      const top = filtered.filter(it => pos.has(String(it.ID))).sort((x, y) => pos.get(String(x.ID)) - pos.get(String(y.ID)));
      filtered = top.concat(filtered.filter(it => !pos.has(String(it.ID))));
    }
  }

  const grid = document.getElementById("productGrid");
  if (!grid) return;

  grid.innerHTML = filtered.length
    ? filtered.map((item, index) => productCardHtml(item, index < 4)).join("")
    : `<p class="muted-text grid-empty">${showOutOfStock ? "No out-of-stock items 🎉" : (activeSearch ? "No products match your search." : "No products available right now.")}</p>`;
  renderDeals();
}

// ---- Admin switches (Admin > Site Info): hide/show Customer Feedbacks + Hot Deals ----
function cfgOn(key) {            // missing / empty = ON (so existing shops keep working)
  const row = ((storeData && storeData.config) || []).find(c => c.Key === key);
  if (!row || row.Value === "" || row.Value == null) return true;
  return !/^(0|false|no|off|hide)$/i.test(String(row.Value).trim());
}
function applySectionSwitches() {
  const fb = document.getElementById("feedbacksSection");
  if (fb) fb.classList.toggle("admin-off", !cfgOn("SHOW_FEEDBACKS"));   // CSS: display:none !important
  const dl = document.getElementById("dealsSection");
  if (dl) dl.classList.toggle("admin-off", !cfgOn("SHOW_DEALS"));
  renderDeals();
}

// Home "Hot Deals": ONE line, slides by itself, customer can swipe / use arrows.
// Items = ones the admin ticked (Admin > Site Info > Hot Deals). Nothing saved yet = every item on sale.
let dealsTimer = null, dealsPaused = false, dealsResumeT = null, dealsSig = "";
function dealsPickedIds() {
  const row = ((storeData && storeData.config) || []).find(c => c.Key === "DEALS_ITEM_IDS");
  if (!row || row.Value === "" || row.Value == null) return null;
  try { const a = JSON.parse(String(row.Value)); return Array.isArray(a) ? a.map(String) : null; } catch (_) { return null; }
}
function homeFirstIds() {
  const row = ((storeData && storeData.config) || []).find(c => c.Key === "HOME_FIRST_IDS");
  if (!row || row.Value === "" || row.Value == null) return [];
  try { const x = JSON.parse(String(row.Value)); return Array.isArray(x) ? x.map(String) : []; } catch (_) { return []; }
}
function renderDeals() {
  const sec = document.getElementById("dealsSection"), grid = document.getElementById("dealsGrid");
  if (!sec || !grid) return;
  if (!cfgOn("SHOW_DEALS")) { sec.classList.add("hidden"); stopDealsAuto(); return; }
  const picked = dealsPickedIds();
  let deals = storeData.items.filter(i => i.Active !== false && Number(i.Stock) > 0 && itemPriceInfo(i).hasDisc);
  if (picked) {
    deals = deals.filter(i => picked.includes(String(i.ID)));
    deals.sort((x, y) => picked.indexOf(String(x.ID)) - picked.indexOf(String(y.ID)));   // the order set in Admin > Home Page
  }
  sec.classList.toggle("hidden", !deals.length);
  if (!deals.length) { stopDealsAuto(); return; }
  const html = deals.map(i => productCardHtml(i)).join("");
  if (html !== dealsSig) { dealsSig = html; grid.innerHTML = html; grid.scrollLeft = 0; }
  sec.classList.toggle("deals-single", deals.length < 2);
  startDealsAuto();
}
function dealsStep(grid) {
  const first = grid.firstElementChild;
  if (!first) return 0;
  const gap = parseFloat(getComputedStyle(grid).columnGap || getComputedStyle(grid).gap) || 12;
  return first.getBoundingClientRect().width + gap;
}
function moveDeals(dir, auto) {
  const grid = document.getElementById("dealsGrid");
  if (!grid) return;
  const step = dealsStep(grid); if (!step) return;
  const max = grid.scrollWidth - grid.clientWidth;
  if (max <= 4) return;
  let target = grid.scrollLeft + dir * step;
  if (dir > 0 && grid.scrollLeft >= max - 4) target = 0;            // loop back to the start
  if (dir < 0 && grid.scrollLeft <= 4) target = max;                // loop to the end
  grid.scrollTo({ left: target, behavior: "smooth" });
  if (!auto) pauseDealsAuto();
}
function pauseDealsAuto() { dealsPaused = true; clearTimeout(dealsResumeT); dealsResumeT = setTimeout(() => { dealsPaused = false; }, 8000); }
function stopDealsAuto() { clearInterval(dealsTimer); dealsTimer = null; }
function startDealsAuto() {
  const grid = document.getElementById("dealsGrid");
  if (!grid) return;
  if (!grid.dataset.bound) {
    grid.dataset.bound = "1";
    ["touchstart", "pointerdown", "wheel", "mouseenter", "focusin"].forEach(ev => grid.addEventListener(ev, pauseDealsAuto, { passive: true }));
  }
  if (dealsTimer) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  dealsTimer = setInterval(() => {
    if (dealsPaused || document.hidden) return;
    const sec = document.getElementById("dealsSection");
    if (!sec || sec.classList.contains("hidden")) return;
    moveDeals(1, true);
  }, 3500);
}

function productCardHtml(item, prioritize = false) {
    const inStock = Number(item.Stock) > 0;
    const isWished = wishlist.includes(item.ID);
    
    let subVars = [];
    try {
      subVars = typeof item.SubVariants === 'string' ? JSON.parse(item.SubVariants) : (item.SubVariants || []);
    } catch(e) { subVars = []; }

    const pi = itemPriceInfo(item);
    let priceDisplay;
    if (pi.single || !subVars.length) {
      priceDisplay = priceHtml(pi.base, pi.min);
    } else {
      const currentRange = pi.min === pi.max ? `LKR ${pi.min.toLocaleString()}` : `LKR ${pi.min.toLocaleString()} - ${pi.max.toLocaleString()}`;
      const originalMin = Math.min(...subVars.map(v => Number(v.price) || 0));
      const originalMax = Math.max(...subVars.map(v => Number(v.price) || 0));
      const originalRange = originalMin === originalMax ? `LKR ${originalMin.toLocaleString()}` : `LKR ${originalMin.toLocaleString()} - ${originalMax.toLocaleString()}`;
      priceDisplay = pi.hasDisc
        ? `<span class="price-stack"><span class="price-now">${currentRange}</span><s class="price-old">${originalRange}</s></span>`
        : `<span class="nw">${currentRange}</span>`;
    }
    const salePill = pi.hasDisc ? `<span class="sale-pill">SALE</span>` : "";

    const rawCoverImg = (item.Images && item.Images.length ? item.Images[0] : item.ImageURL) || "";
    const coverImg = displayImageUrl(rawCoverImg, 480);
    const imageLoading = prioritize ? "eager" : "lazy";
    const imagePriority = prioritize ? "high" : "low";

    return `
      <div class="product-card${inStock ? '' : ' is-oos'}" onclick="${inStock ? `openProductDetail('${item.ID}')` : `notify('This item is out of stock.')`}" onmouseenter="preloadItemById('${item.ID}')" ontouchstart="preloadItemById('${item.ID}')" style="cursor:pointer;">
        <div class="product-img-wrap">
          <span class="stock-pill ${inStock ? (isLimitedItem(item) ? 'in-stock limited-stock' : 'in-stock') : 'out-stock'}">
            ${inStock ? (isLimitedItem(item) ? 'LIMITED STOCK' : 'IN STOCK') : 'OUT OF STOCK'}
          </span>
          <button onclick="event.stopPropagation(); toggleWishlist('${item.ID}')" class="wish-circle">
            <i class="${isWished ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
          </button>
          ${salePill}
          <img src="${coverImg}" ${imgSrcset(rawCoverImg) ? `srcset="${imgSrcset(rawCoverImg)}" sizes="(max-width:600px) 46vw, (max-width:1100px) 30vw, 270px"` : ""} width="480" height="480" alt="${escHtml(item.Name)}" loading="${imageLoading}" decoding="async" fetchpriority="${imagePriority}" onload="this.classList.add('img-ready')" onerror="this.onerror=null;this.src='${sampleImg("📦", "#e5e7eb", "#cbd5e1", "No photo")}'" />
        </div>
        <div class="product-body">
          <div>
            <p class="product-cat">${item.Category || 'No category'}</p>
            <h3 class="product-title">${item.Name}</h3>
            ${subVars.length ? `<p class="muted-text">${subVars.length} variants available</p>` : ''}
            ${String(item.Warranty || "").trim() ? `<p class="card-warranty"><i class="fa-solid fa-shield-halved"></i> ${escHtml(String(item.Warranty).trim())}</p>` : ''}
          </div>
          <div class="product-footer">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div><span class="price-label">Price</span><span class="price-val">${priceDisplay}</span></div>
            </div>
          </div>
        </div>
      </div>
    `;
}


function quickProductLine(item) {
  return { cartKey:String(item.ID)+"_", id:item.ID, name:item.Name, warranty:String(item.Warranty||"").trim(), variant:"",
    price:itemSale(item), regular:Number(item.Price)||0, cost:Number(item.Cost)||0, weight:Number(item.Weight_g)||350,
    image:(item.Images&&item.Images[0])||item.ImageURL||"", stock:Math.max(0,Number(item.Stock)||0), qty:1 };
}
function quickAddProduct(itemId, srcEl) {
  const item=(storeData.items||[]).find(x=>String(x.ID)===String(itemId));
  if(!item) return notify("This product is no longer available. Please refresh the page.");
  let variants=[]; try{variants=typeof item.SubVariants==="string"?JSON.parse(item.SubVariants||"[]"):(item.SubVariants||[])}catch(_){}
  if(variants.length) return openProductDetail(itemId);
  const line=quickProductLine(item), available=getLineAvailableStock(line), existing=cart.find(c=>c.cartKey===line.cartKey), inCart=existing?(Number(existing.qty)||0):0;
  if(available<=inCart) return notify("No more stock is available for this product.");
  if(existing) existing.qty+=1; else cart.push(line);
  localStorage.setItem("tie_cart",JSON.stringify(cart)); updateBadges(); playAddToCartAnimation(srcEl);
}
function quickBuyProduct(itemId) {
  const item=(storeData.items||[]).find(x=>String(x.ID)===String(itemId));
  if(!item) return notify("This product is no longer available. Please refresh the page.");
  let variants=[]; try{variants=typeof item.SubVariants==="string"?JSON.parse(item.SubVariants||"[]"):(item.SubVariants||[])}catch(_){}
  if(variants.length) { openProductDetail(itemId); return; }
  const line=quickProductLine(item);
  if(getLineAvailableStock(line)<1) return notify("This product is out of stock.");
  buyNowItems=[line]; openCheckoutPage();
}

// ==================== DISCOUNT HELPERS ====================
// Item එකට (සහ variants වලට) Discount Price + කාල සීමාවක් (DiscountStart / DiscountEnd) තියෙන්න පුළුවන්.
function tieToday() {
  try { return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" }); }
  catch (e) { return new Date().toISOString().slice(0, 10); }
}
function discountWindowOpen(item) {
  const t = tieToday();
  const s = String((item && item.DiscountStart) || "").slice(0, 10);
  const e = String((item && item.DiscountEnd) || "").slice(0, 10);
  return (!s || t >= s) && (!e || t <= e);
}
function salePrice(item, base, disc) {
  base = Number(base) || 0; disc = Number(disc) || 0;
  return (disc > 0 && disc < base && discountWindowOpen(item)) ? disc : base;
}
function itemSale(item) { return salePrice(item, item.Price, item.DiscountPrice); }
function variantSale(item, v) { return salePrice(item, v.price, v.dprice); }
function parseVariants(item) {
  try { return typeof item.SubVariants === "string" ? JSON.parse(item.SubVariants || "[]") : (item.SubVariants || []); } catch (e) { return []; }
}
// Card / sort වලට: අඩුම & වැඩිම (discount එකත් එක්ක) මිල
function itemPriceInfo(item) {
  const vs = parseVariants(item);
  const pairs = vs.length ? vs.map(v => [Number(v.price) || 0, variantSale(item, v)]) : [[Number(item.Price) || 0, itemSale(item)]];
  const sales = pairs.map(p => p[1]);
  const hasDisc = pairs.some(p => p[1] < p[0]);
  const pct = Math.max(0, ...pairs.map(p => p[0] > 0 ? Math.round((p[0] - p[1]) / p[0] * 100) : 0));
  return { min: Math.min(...sales), max: Math.max(...sales), hasDisc, pct, single: pairs.length === 1, base: pairs[0][0] };
}
function priceHtml(base, sale) {
  base = Number(base) || 0; sale = Number(sale) || 0;
  return sale < base
    ? `<span class="price-stack"><span class="price-now">LKR ${sale.toLocaleString()}</span><s class="price-old">LKR ${base.toLocaleString()}</s></span>`
    : `<span class="nw">LKR ${base.toLocaleString()}</span>`;
}
function saleEndsText(item) {
  const e = String((item && item.DiscountEnd) || "").slice(0, 10);
  return e ? `Offer ends ${e}` : "";
}

// ==================== PRODUCT DETAIL VIEW ====================
// Warranty box on the product page (only shown when the admin filled it in)
function renderDetailWarranty(item) {
  const wBox = document.getElementById("detailWarranty");
  if (!wBox) return;
  const w = String((item && item.Warranty) || "").trim();
  const none = /^(no|none|nil|n\/a|0)\b/i.test(w);
  wBox.classList.toggle("hidden", !w);
  wBox.classList.toggle("none", none);
  wBox.innerHTML = w
    ? `<span class="pd-warranty-ic"><i class="fa-solid ${none ? "fa-shield" : "fa-shield-halved"}"></i></span><span class="pd-warranty-tx"><small>Warranty</small><b>${escHtml(w)}</b></span>`
    : "";
}

function openProductDetail(id) {
  const item = storeData.items.find(i => i.ID === id);
  if (!item) return;
  activeDetailItem = item;
  selectedVariantIndex = 0;
  detailQty = 1;

  document.getElementById("productDetailView").classList.remove("hidden");
  document.body.style.overflow = "hidden";

  document.getElementById("detailCategoryPill").innerText = item.Category || "No category";
  document.getElementById("detailTitle").innerText = item.Name;
  document.getElementById("detailDescription").innerText = item.Description || "No description provided for this product.";
  document.getElementById("detailQtyVal").value = "1";

  renderDetailWarranty(item);

  // Gallery Images
  const imgs = (item.Images && item.Images.length ? item.Images : [item.ImageURL || 'https://via.placeholder.com/600x400']);
  document.getElementById("detailMainImg").src = displayImageUrl(imgs[0], 1000);

  const thumbContainer = document.getElementById("detailThumbnails");
  thumbContainer.innerHTML = imgs.map((src, idx) => `
    <div onclick="document.getElementById('detailMainImg').src='${displayImageUrl(src, 1000)}'" style="width: 70px; height: 70px; border-radius: 8px; overflow: hidden; border: 2px solid ${idx === 0 ? 'var(--dark-green)' : '#e2e8f0'}; cursor: pointer;">
      <img src="${displayImageUrl(src, 140)}" loading="lazy" decoding="async" alt="Product thumbnail" style="width: 100%; height: 100%; object-fit: cover;" />
    </div>
  `).join("");

  // Variants
  let subVars = [];
  try {
    subVars = typeof item.SubVariants === 'string' ? JSON.parse(item.SubVariants) : (item.SubVariants || []);
  } catch(e) { subVars = []; }

  const varSec = document.getElementById("detailVariantsSection");
  const varList = document.getElementById("detailVariantsList");

  detailGroups = null;
  if (subVars.length > 0 && subVars.some(v => v && v.g1 && v.o1)) {
    // two-level options (e.g. Color -> Size): customer picks each option separately
    varSec.classList.remove("hidden");
    const first = Math.max(0, subVars.findIndex(v => Number(v.qty) > 0));
    selectedVariantIndex = first;
    detailSel = { o1: subVars[first].o1, o2: subVars[first].o2 || "" };
    renderGroupedVariants();
    updateDetailPriceDisplay();
  } else if (subVars.length > 0) {
    varSec.classList.remove("hidden");
    varList.innerHTML = subVars.map((v, idx) => `
      <div onclick="selectDetailVariant(${idx})" id="detail-var-${idx}" style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:12px; border:2px solid ${idx === 0 ? '#059669' : '#e2e8f0'}; border-radius:10px; cursor:pointer; background:#fff; transition: all 0.2s;">
        <div style="display:flex; align-items:center; gap:12px; flex:1 1 auto; min-width:0;">
          ${v.image ? `<img src="${displayImageUrl(v.image, 120)}" loading="eager" decoding="async" style="width:40px; height:40px; object-fit:cover; border-radius:6px;" />` : ''}
          <div>
            <div style="font-weight:700; color:#0f172a;">${v.name}</div>
            <div class="muted-text">${cfgOn("SHOW_WEIGHT") ? `Weight: ${v.weight ?? item.Weight_g ?? 350}g | ` : ""}${Number(v.qty ?? 10) > 0 ? (Number(v.qty ?? 10) <= 5 ? "Stock: " + (v.qty ?? 10) : "In stock") : '<span style="color:#c0233b;font-weight:700;">Out of stock</span>'}</div>
          </div>
        </div>
        <div style="font-weight:800; color:#059669; font-size:16px; white-space:nowrap; flex:0 0 auto; text-align:right;">${priceHtml(v.price, variantSale(item, v))}</div>
      </div>
    `).join("");
    updateDetailPriceDisplay();
  } else {
    varSec.classList.add("hidden");
    updateDetailPriceDisplay();     // same layout as items with variants: big sale price, struck-through price + "You save LKR x" pill
  }
  // open with the selected (first) variant's own photo when it has one; the customer can still pick any thumbnail / variant
  const firstVar = subVars[selectedVariantIndex] || subVars[0];
  if (firstVar && firstVar.image) document.getElementById("detailMainImg").src = displayImageUrl(firstVar.image, 1000);
  updateDetailStockUI();
  preloadDetailImages(imgs, subVars);
}

// Warm the browser cache with every photo of this product (gallery + each variant) so switching variants / thumbnails shows instantly
const _preloadedImgs = new Map();
function preloadImg(url) {
  if (!url || _preloadedImgs.has(url)) return;
  const im = new Image();
  im.decoding = "async";
  im.src = url;                                   // starts downloading now
  _preloadedImgs.set(url, im);                    // keep a reference so it is not garbage-collected
  if (_preloadedImgs.size > 120) _preloadedImgs.delete(_preloadedImgs.keys().next().value);
}
function preloadDetailImages(gallery, variants) {
  const big = [];
  (gallery || []).forEach(u => big.push(u));
  (variants || []).forEach(v => { if (v && v.image) big.push(v.image); });
  // main image is already loading; queue the rest right after it
  setTimeout(() => big.forEach(u => preloadImg(displayImageUrl(u, 1000))), 0);
}
// Hovering / touching a product card starts loading its photos before the page even opens
function preloadItemById(id) {
  try {
    const item = (storeData.items || []).find(i => String(i.ID) === String(id));
    if (!item) return;
    const vs = typeof item.SubVariants === "string" ? JSON.parse(item.SubVariants || "[]") : (item.SubVariants || []);
    const imgs = (item.Images && item.Images.length) ? item.Images : (item.ImageURL ? [item.ImageURL] : []);
    preloadDetailImages(imgs, vs);
  } catch (_) {}
}

function detailSaleNote(item, on) {
  return "";  // offer end date is not shown to customers
}

// ---------- two-option variants (e.g. Color -> Size) ----------
let detailGroups = null;            // [{label, key, values:[...]}]
let detailSel = { o1: "", o2: "" };

function detailVariantsList() {
  try { return JSON.parse((activeDetailItem && activeDetailItem.SubVariants) || "[]"); } catch (_) { return []; }
}
function renderGroupedVariants() {
  const vs = detailVariantsList();
  const list = document.getElementById("detailVariantsList");
  if (!list || !vs.length) return;
  const g2 = vs.some(v => v.g2 && v.o2);
  const uniq = k => vs.map(v => v[k]).filter((x, i, a) => x != null && x !== "" && a.indexOf(x) === i);
  detailGroups = [{ label: vs[0].g1, key: "o1", values: uniq("o1") }];
  if (g2) detailGroups.push({ label: vs[0].g2, key: "o2", values: uniq("o2") });

  const inStock = v => v && v.active !== false && Number(v.qty) > 0;
  list.innerHTML = detailGroups.map((g, gi) => {
    const lvl = gi + 1;
    const chips = g.values.map((val, vi) => {
      const rows = vs.filter(v => v[g.key] === val && (lvl === 1 || v.o1 === detailSel.o1));
      const exists = rows.length > 0;
      const stocked = rows.some(inStock);
      const active = detailSel[g.key] === val;
      const img = lvl === 1 ? (vs.find(v => v.o1 === val && v.image) || {}).image : "";
      const cls = "vo-chip" + (active ? " on" : "") + (stocked ? "" : " oos") + (img ? " has-img" : "") + (exists ? "" : " na");
      return `<button type="button" class="${cls}" ${exists ? "" : "disabled"} onclick="pickDetailOption(${lvl}, ${vi})" title="${escHtml(val)}">${img ? `<img src="${displayImageUrl(img, 120)}" alt="" loading="eager" decoding="async" />` : ""}<span>${escHtml(val)}</span></button>`;
    }).join("");
    return `<div class="vo-group"><div class="vo-head"><span>${escHtml(g.label)}</span><b>${escHtml(detailSel[g.key] || "")}</b></div><div class="vo-chips">${chips}</div></div>`;
  }).join("");
}
function pickDetailOption(level, valIdx) {
  const vs = detailVariantsList();
  if (!detailGroups || !detailGroups[level - 1]) return;
  const val = detailGroups[level - 1].values[valIdx];
  const hasG2 = detailGroups.length > 1;
  const match = () => vs.findIndex(v => v.o1 === detailSel.o1 && (!hasG2 || (v.o2 || "") === detailSel.o2));
  if (level === 1) {
    detailSel.o1 = val;
    if (match() < 0 || !(Number(vs[match()].qty) > 0)) {          // keep Option 2 if that combination is available, else jump to the first available one
      const alt = vs.find(v => v.o1 === val && Number(v.qty) > 0) || vs.find(v => v.o1 === val);
      if (alt) detailSel.o2 = alt.o2 || "";
    }
  } else {
    detailSel.o2 = val;
  }
  const idx = match();
  if (idx < 0) return;
  selectedVariantIndex = idx;
  renderGroupedVariants();
  const img = vs[idx].image || (vs.find(v => v.o1 === detailSel.o1 && v.image) || {}).image;
  if (img) document.getElementById("detailMainImg").src = displayImageUrl(img, 1000);
  updateDetailPriceDisplay();
  updateDetailStockUI();
}

function selectDetailVariant(idx) {
  selectedVariantIndex = idx;
  const item = activeDetailItem;
  let subVars = JSON.parse(item.SubVariants || "[]");

  subVars.forEach((_, i) => {
    const el = document.getElementById(`detail-var-${i}`);
    if (el) el.style.borderColor = i === idx ? '#059669' : '#e2e8f0';
  });

  if (subVars[idx] && subVars[idx].image) {
    document.getElementById("detailMainImg").src = displayImageUrl(subVars[idx].image, 1000);
  }
  updateDetailPriceDisplay();
  updateDetailStockUI();
}

// Stock of the product / variant currently chosen on the detail page
// Admin "Limited stock" switch. Sheets can hand back true / "TRUE" / 1, so accept all of them.
function isLimitedItem(item) {
  if (!item) return false;
  const v = item.LimitedWarn;
  return v === true || v === 1 || /^(true|yes|1)$/i.test(String(v == null ? "" : v).trim());
}

function getDetailAvailable() {
  const item = activeDetailItem;
  if (!item) return 0;
  let variants = [];
  try { variants = JSON.parse(item.SubVariants || "[]"); } catch (_) {}
  if (variants.length) return Math.max(0, Math.floor(Number((variants[selectedVariantIndex] || variants[0] || {}).qty) || 0));
  return Math.max(0, Math.floor(Number(item.Stock) || 0));
}

// Out of stock -> Add to cart / Buy now disabled. Qty can never go above stock.
function updateDetailStockUI() {
  if (!activeDetailItem) return;
  const available = getDetailAvailable();
  if (available > 0 && detailQty > available) detailQty = available;
  const qtyEl = document.getElementById("detailQtyVal");
  if (qtyEl) qtyEl.value = available > 0 ? detailQty : 0;
  const add = document.getElementById("detailAddBtn"), buy = document.getElementById("detailBuyBtn");
  const out = available <= 0;
  if (add) { add.disabled = out; add.innerHTML = out ? '<i class="fa-solid fa-ban"></i> Out of stock' : '<i class="fa-solid fa-cart-plus"></i> Add to cart'; }
  if (buy) buy.disabled = out;
  const note = document.getElementById("detailStockNote");
  if (note) {
    const limited = !out && isLimitedItem(activeDetailItem);
    note.classList.toggle("hidden", !(out || limited));
    note.classList.toggle("out", out || limited);
    note.innerText = out ? "This item is out of stock." : (available <= 5 ? `Limited stock – only ${available} left!` : "Limited stock");
  }
}

function updateDetailPriceDisplay() {
  const item = activeDetailItem;
  if (!item) return;
  let subVars = [];
  try { subVars = JSON.parse(item.SubVariants || "[]"); } catch(e){}
  let regular = Number(item.Price) || 0;
  let sale = itemSale(item);
  if (subVars.length > 0) {
    const chosen = subVars[selectedVariantIndex] || subVars[0];
    regular = Number(chosen.price) || 0;
    sale = variantSale(item, chosen);
  }
  const qty = Math.max(1, Number(detailQty) || 1);
  const total = sale * qty;
  const regularTotal = regular * qty;
  const discounted = regularTotal > total;
  const unitNote = "";  // "(LKR 250 × N items)" note removed
  // Row 1: big sale price + "(LKR 250 × 10 items)" on the same line
  // Row 2: struck-through regular price
  const mainRow = `<div class="dp-main"><span class="dp-now${discounted ? "" : " dp-plain"}">LKR ${total.toLocaleString()}</span>${unitNote}</div>`;
  const subRow = discounted
    ? `<div class="dp-sub"><s class="price-old">LKR ${regularTotal.toLocaleString()}</s></div>`
    : "";
  const host = document.getElementById("detailPriceDisplay");
  if (host) host.innerHTML = mainRow + subRow;
}

function setDetailQty(raw) {
  if (!activeDetailItem) return;
  const available = getDetailAvailable();
  const el = document.getElementById("detailQtyVal");
  if (available <= 0) { if (el) el.value = 0; return notify("This item is out of stock."); }
  let n = Math.floor(Number(String(raw).replace(/\D/g, "")));
  if (!n || n < 1) n = 1;
  if (n > available) { n = available; notify(`Only ${available} item(s) available in stock.`); }
  detailQty = n;
  if (el) el.value = n;
  updateDetailPriceDisplay();
}
// make sure a number typed but not yet confirmed is used when Add to cart / Buy now is pressed
function syncDetailQty() {
  const el = document.getElementById("detailQtyVal");
  if (!el || !activeDetailItem) return;
  const available = getDetailAvailable();
  let n = Math.floor(Number(String(el.value).replace(/\D/g, ""))) || 1;
  if (available > 0) n = Math.min(Math.max(1, n), available);
  detailQty = n; el.value = n;
}

function adjustDetailQty(delta) {
  if (!activeDetailItem) return;
  let available = Number(activeDetailItem.Stock) || 0;
  let variants = [];
  try { variants = JSON.parse(activeDetailItem.SubVariants || "[]"); } catch (_) {}
  if (variants.length) available = Math.max(0, Number((variants[selectedVariantIndex] || {}).qty) || 0);
  if (available <= 0) return notify("This item is out of stock.");
  const next = Math.max(1, Math.min(available, detailQty + delta));
  if (next === detailQty && delta > 0) notify(`Only ${available} item(s) available in stock.`);
  detailQty = next;
  document.getElementById("detailQtyVal").value = detailQty;
  updateDetailPriceDisplay();
}

// Read the live stock value for a product/variant from the latest catalog data.
function getLineAvailableStock(line) {
  if (!line) return 0;
  const item = (storeData.items || []).find(i => String(i.ID) === String(line.id));
  if (!item) return 0;
  let variants = [];
  try { variants = typeof item.SubVariants === "string" ? JSON.parse(item.SubVariants || "[]") : (item.SubVariants || []); } catch (_) {}
  if (variants.length) {
    const variant = variants.find(v => String(v.name) === String(line.variant || ""));
    return variant ? Math.max(0, Math.floor(Number(variant.qty) || 0)) : 0;
  }
  return Math.max(0, Math.floor(Number(item.Stock) || 0));
}

function validateCartStock(items = getCheckoutItems(), showMessage = true) {
  for (const line of items) {
    const available = getLineAvailableStock(line);
    if (Number(line.qty) > available) {
      if (showMessage) notify(`${line.name}${line.variant ? " (" + line.variant + ")" : ""}: only ${available} item(s) available in stock.`);
      return false;
    }
    if (available <= 0) {
      if (showMessage) notify(`${line.name} is currently out of stock.`);
      return false;
    }
  }
  return true;
}

function buildDetailCartItem(qtyOverride) {
  if (!activeDetailItem) return null;
  syncDetailQty();
  const item = activeDetailItem;
  let subVars = [];
  try { subVars = JSON.parse(item.SubVariants || "[]"); } catch(e){}

  let variantName = "";
  let finalPrice = itemSale(item);
  let finalRegular = Number(item.Price) || 0;
  let finalCost = Number(item.Cost) || 0;   // customer ට cost එක නැහැ (server එකෙන් නැවත ගණනය කරනවා)
  let finalWeight = Number(item.Weight_g) || 350;
  let variantImg = item.ImageURL || (item.Images && item.Images[0]) || "";

  if (subVars.length > 0) {
    const chosen = subVars[selectedVariantIndex] || subVars[0];
    if (!chosen) { notify("Please select a product variant first."); return null; }
    variantName = chosen.name;
    finalPrice = variantSale(item, chosen);
    finalRegular = Number(chosen.price) || 0;
    finalCost = Number(chosen.cost || item.Cost) || 0;
    finalWeight = Number(chosen.weight || item.Weight_g || 350);
    if (chosen.image) variantImg = chosen.image;
  }

  return {
    cartKey: item.ID + "_" + variantName,
    id: item.ID,
    name: item.Name,
    warranty: String(item.Warranty || "").trim(),
    variant: variantName,
    price: finalPrice,
    regular: finalRegular,
    cost: finalCost,
    weight: finalWeight,
    image: variantImg,
    stock: subVars.length ? Math.max(0, Number((subVars[selectedVariantIndex] || {}).qty) || 0) : Math.max(0, Number(item.Stock) || 0),
    qty: qtyOverride || detailQty
  };
}

function addDetailToCart(srcEl) {
  const line = buildDetailCartItem();
  if (!line) return;

  const available = getLineAvailableStock(line);
  const existing = cart.find(c => c.cartKey === line.cartKey);
  const alreadyInCart = existing ? Number(existing.qty) || 0 : 0;
  if (available <= 0) return notify(`${line.name}${line.variant ? " (" + line.variant + ")" : ""} is out of stock.`);
  if (alreadyInCart + line.qty > available) {
    return notify(`Only ${available} item(s) available. You already have ${alreadyInCart} in your cart.`);
  }
  if (existing) existing.qty += line.qty;
  else cart.push(line);

  localStorage.setItem("tie_cart", JSON.stringify(cart));
  updateBadges();
  playAddToCartAnimation(srcEl, line);   // animation only - stays on the same page
  // the header cart is hidden behind the product page, so confirm on the button itself
  if (srcEl && srcEl.id === "detailAddBtn" && !srcEl._flash) {
    const orig = srcEl.innerHTML; srcEl._flash = true;
    srcEl.classList.add("is-added"); srcEl.innerHTML = '<i class="fa-solid fa-check"></i> Added';
    setTimeout(() => { srcEl.classList.remove("is-added"); srcEl.innerHTML = orig; srcEl._flash = false; }, 1300);
  }
}

// Flying image -> cart button, cart bump and a small toast. No navigation.
function playAddToCartAnimation(srcEl) {
  const cartBtn = document.getElementById("headerCartBtn");
  const badge = document.getElementById("cartCount");
  const done = () => {
    if (cartBtn) {
      cartBtn.classList.remove("cart-bump"); void cartBtn.offsetWidth; cartBtn.classList.add("cart-bump");
      setTimeout(() => cartBtn.classList.remove("cart-bump"), 600);
    }
    if (badge) { badge.classList.remove("badge-pop"); void badge.offsetWidth; badge.classList.add("badge-pop"); }
    showCartToast("Added to cart \u2713");
  };

  // find the picture that should "fly": the clicked card's image, else the big detail image
  let img = null;
  if (srcEl && srcEl.tagName === "IMG") img = srcEl;
  else if (srcEl && srcEl.closest) { const card = srcEl.closest(".product-card"); if (card) img = card.querySelector("img"); }
  if (!img) img = document.getElementById("detailMainImg");

  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!cartBtn || !img || reduce) return done();
  const from = img.getBoundingClientRect(), to = cartBtn.getBoundingClientRect();
  if (!from.width || !to.width) return done();

  const size = Math.min(120, from.width, from.height || 120);
  const fly = document.createElement("img");
  fly.className = "fly-img";
  fly.src = img.currentSrc || img.src;
  fly.alt = "";
  fly.style.cssText = `left:${from.left + from.width / 2 - size / 2}px;top:${from.top + from.height / 2 - size / 2}px;width:${size}px;height:${size}px;opacity:1;transform:none;box-shadow:0 10px 30px rgba(0,0,0,.25);`;
  document.body.appendChild(fly);

  const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
  const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    fly.style.transform = `translate(${dx}px, ${dy}px) scale(.18) rotate(18deg)`;
    fly.style.opacity = ".35";
  }));
  let finished = false;
  const end = () => { if (finished) return; finished = true; fly.remove(); done(); };
  fly.addEventListener("transitionend", e => { if (e.propertyName === "transform") end(); });
  setTimeout(end, 1000);   // safety net
}

function notify(msg) { showCartToast(String(msg)); }

function showCartToast(text) {
  let t = document.getElementById("cartToast");
  if (!t) {
    t = document.createElement("div");
    t.id = "cartToast";
    t.className = "cart-toast";
    document.body.appendChild(t);
  }
  t.innerText = text;
  // stock warnings ("Only 1 item(s) available in stock", "out of stock") show as a red toast
  t.classList.toggle("warn", /available in stock|out of stock/i.test(text));
  t.classList.add("show");
  clearTimeout(showCartToast._timer);
  showCartToast._timer = setTimeout(() => t.classList.remove("show"), 2200 + text.length * 25);
}

// BUY NOW: only THIS item goes to the full-screen checkout page (cart is not touched)
function buyNowDetail() {
  const line = buildDetailCartItem();
  if (!line) return;
  if (!validateCartStock([line])) return;
  buyNowItems = [line];
  openCheckoutPage();
}

function quickAddToCart(id, srcEl) {
  const item = storeData.items.find(i => i.ID === id);
  if (!item) return;
  
  let subVars = [];
  try { subVars = JSON.parse(item.SubVariants || "[]"); } catch(e){}

  if (subVars.length > 0) {
    // If item has variants, direct user to product detail page to choose variant first!
    openProductDetail(id);
    notify("Please select a variant (size/color) before adding to cart.");
  } else {
    activeDetailItem = item;
    selectedVariantIndex = 0;
    detailQty = 1;
    addDetailToCart(srcEl);
  }
}

// ==================== PINK CHAT ====================
function togglePinkChat() {
  const chatBox = document.getElementById("pinkChatBox");
  if (chatBox) chatBox.classList.toggle("hidden");
}

async function previewChatPhoto(input) {
  if (input.files && input.files[0]) {
    const file = input.files[0];
    try { chatUploadedPhotoBase64 = await toBase64(file); } catch (e) { return notify(e.message); }
    const preview = document.getElementById("chatPhotoPreview");
    if (preview) {
      preview.src = chatUploadedPhotoBase64;
      document.getElementById("chatPhotoPreviewWrap").classList.remove("hidden");
    }
  }
}

function sendWhatsAppFromChat() {
  const msgInput = document.getElementById("chatMessageInput");
  const msg = msgInput ? msgInput.value.trim() : "";
  const adminWaObj = storeData.config.find(c => c.Key === "WHATSAPP_NUMBER");
  const sellerWa = adminWaObj ? adminWaObj.Value : "94771037673";
  let waText = `*CUSTOMER INQUIRY*%0A${encodeURIComponent(msg)}`;
  window.open(`https://wa.me/${sellerWa}?text=${waText}`, "_blank");
}

// ==================== CART & CHECKOUT ====================
function toggleWishlist(id) {
  if (wishlist.includes(id)) wishlist = wishlist.filter(w => w !== id);
  else wishlist.push(id);
  localStorage.setItem("tie_wishlist", JSON.stringify(wishlist));
  updateBadges();
  renderProducts();
}

function updateBadges() {
  const cartCountEl = document.getElementById("cartCount");
  const wishCountEl = document.getElementById("wishCount");
  if (cartCountEl) cartCountEl.innerText = cart.reduce((s, i) => s + i.qty, 0);
  if (wishCountEl) wishCountEl.innerText = wishlist.length;
}

// ---- Cart tick-boxes: only ticked items are checked out ----
// cartUnchecked holds the cartKeys the customer UN-ticked, so new items are ticked by default.
const cartUnchecked = new Set();
function isCartLineSelected(line) { return !cartUnchecked.has(line.cartKey); }

// every line shown in the cart list (used for qty / remove / tick-boxes)
function getCartListItems() {
  return buyNowItems || cart;
}

// only the lines that will actually be bought (totals, stock check, order)
function getCheckoutItems() {
  return buyNowItems || cart.filter(isCartLineSelected);
}

function toggleCartItem(idx) {
  const line = cart[idx];
  if (!line) return;
  if (cartUnchecked.has(line.cartKey)) cartUnchecked.delete(line.cartKey);
  else cartUnchecked.add(line.cartKey);
  renderCartItems();
}

// "Select all"  <->  "Deselect all"
function toggleSelectAll() {
  if (buyNowItems) return;
  const allSelected = cart.length > 0 && cart.every(isCartLineSelected);
  if (allSelected) cart.forEach(c => cartUnchecked.add(c.cartKey));
  else cartUnchecked.clear();
  renderCartItems();
}

function openCartModal() {
  if (cart.length === 0) return notify("Your cart is empty!");
  buyNowItems = null;
  cartUnchecked.clear();   // every item starts ticked
  openCheckoutPage();
}

// Opens the FULL SCREEN cart / checkout page (normal cart OR Buy Now single item)
function openCheckoutPage() {
  selectedCourier = null;
  appliedCoupon = null;
  couponSelectionSource = "none";
  const ci = document.getElementById("couponInput");
  if (ci) ci.value = "";
  backToCart();
  renderCartItems();
  loadPublicCoupons();
  const title = document.getElementById("cartPageTitle");
  if (title) title.innerHTML = buyNowItems
    ? '<i class="fa-solid fa-bolt"></i> Buy Now'
    : '<i class="fa-solid fa-cart-shopping"></i> Your Shopping Cart';
  const cartModal = document.getElementById("cartModal");
  if (cartModal) {
    cartModal.classList.remove("hidden");
    cartModal.scrollTop = 0;
  }
  document.body.style.overflow = "hidden";
}

function openWishlistModal() {
  const box = document.getElementById("wishlistContainer");
  const wished = storeData.items.filter(i => wishlist.includes(i.ID));
  if (box) {
    box.innerHTML = wished.length ? wished.map(i => `
      <div class="simple-row" style="display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid #e2e8f0;">
        <div><strong>${i.Name}</strong><p class="text-green">${priceHtml(i.Price, itemSale(i))}</p></div>
        <button onclick="openProductDetail('${i.ID}'); closeModal('wishlistModal')" class="btn btn-primary btn-sm">View</button>
      </div>
    `).join("") : `<p class="muted-text">Wishlist is empty.</p>`;
  }
  const wishModal = document.getElementById("wishlistModal");
  if (wishModal) wishModal.classList.remove("hidden");
}

// After an order is placed the customer must press "Continue to WhatsApp" before leaving the Order Received screen
let orderExitLocked = false;
function unlockOrderExit() { orderExitLocked = false; }
function nudgeWaButton() {
  const btn = document.getElementById("openWaBtn"), hint = document.getElementById("waHintText");
  if (btn) {
    btn.scrollIntoView({ behavior: "smooth", block: "center" });
    btn.classList.remove("wa-nudge"); void btn.offsetWidth; btn.classList.add("wa-nudge");
  }
  if (hint) { hint.classList.remove("wa-hint-flash"); void hint.offsetWidth; hint.classList.add("wa-hint-flash"); }
  let tip = document.getElementById("waNudgeTip");
  if (!tip) { tip = document.createElement("div"); tip.id = "waNudgeTip"; tip.setAttribute("role", "alert"); tip.innerHTML = '<i class="fa-solid fa-hand-point-down"></i> Please press this button first'; document.body.appendChild(tip); }
  tip.classList.remove("show"); void tip.offsetWidth; tip.classList.add("show");
  clearTimeout(nudgeWaButton._t); nudgeWaButton._t = setTimeout(() => tip.classList.remove("show"), 2600);
}
window.addEventListener("beforeunload", e => { if (orderExitLocked) { e.preventDefault(); e.returnValue = ""; } });

function closeModal(id) {
  if (id === "cartModal" && orderExitLocked) { nudgeWaButton(); return; }
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");
  if (id === "cartModal") {
    buyNowItems = null;
    document.body.style.overflow = "";
  }
}

// Keep the cart in line with real stock: qty above stock is lowered to the stock, out-of-stock lines are removed
function autoFixCartStock(announce = true) {
  if (!(storeData.items || []).length) return false;       // catalog not loaded yet -> don't touch the cart
  const list = getCartListItems();
  const msgs = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i], avail = getLineAvailableStock(c);
    const label = c.name + (c.variant ? " (" + c.variant + ")" : "");
    if (avail <= 0) {
      cartUnchecked.delete(c.cartKey);
      list.splice(i, 1);
      msgs.unshift(`${label} is out of stock and was removed from your cart.`);
    } else if (Number(c.qty) > avail) {
      c.qty = avail;
      msgs.unshift(`${label}: quantity reduced to ${avail} (only ${avail} in stock).`);
    }
  }
  if (!msgs.length) return false;
  if (!buyNowItems) { try { localStorage.setItem("tie_cart", JSON.stringify(cart)); } catch (_) {} }
  updateBadges();
  if (announce) notify(msgs.join("\n"));
  return true;
}

function renderCartItems() {
  let subtotal = 0, totalWeight = 0, selectedCount = 0;
  const container = document.getElementById("cartItemsContainer");
  if (!container) return;

  autoFixCartStock();
  if (getCartListItems().length === 0) { closeModal("cartModal"); return; }

  const list = getCartListItems();
  const problems = [];
  container.innerHTML = list.map((c, idx) => {
    const selected = buyNowItems ? true : isCartLineSelected(c);
    const avail = getLineAvailableStock(c);
    const label = c.name + (c.variant ? " (" + c.variant + ")" : "");
    let stockMsg = "";
    if (avail <= 0) {
      if (selected) problems.push(`${label} is out of stock.`);
    } else if (Number(c.qty) > avail) {
      stockMsg = `<p class="cart-stock-warn"><i class="fa-solid fa-circle-exclamation"></i> Only ${avail} in stock &mdash; please reduce the quantity to ${avail} or less.</p>`;
      if (selected) problems.push(`${label}: only ${avail} in stock.`);
    } else if (avail <= 5 && isLimitedItem((storeData.items || []).find(i => String(i.ID) === String(c.id)))) {
      // shown only while the admin "Low stock" switch is ON for this item
      stockMsg = `<p class="cart-stock-info">Only ${avail} left in stock.</p>`;
    }
    if (selected) {
      subtotal += Number(c.price) * c.qty;
      totalWeight += (Number(c.weight) || 350) * c.qty;
      selectedCount++;
    }
    const atMax = Number(c.qty) >= avail;
    return `
      <div class="cart-row${avail <= 0 || Number(c.qty) > avail ? " cart-row-warn" : ""}${selected ? "" : " cart-row-off"}">
        ${buyNowItems ? "" : `<label class="cart-check" aria-label="Select this item"><input type="checkbox" ${selected ? "checked" : ""} onchange="toggleCartItem(${idx})" /><span class="cart-check-box"><i class="fa-solid fa-check"></i></span></label>`}
        ${c.image ? `<img class="cart-thumb" src="${displayImageUrl(c.image, 120)}" loading="lazy" decoding="async" alt="" onclick="tieZoom('${escJs(c.image)}')" style="cursor:zoom-in" />` : ''}
        <div class="cart-meta">
          <strong>${c.name}</strong> ${c.variant ? `<span class="cart-chip">${c.variant}</span>` : ''}${c.warranty ? ` <span class="cart-chip cart-warranty"><i class="fa-solid fa-shield-halved"></i> ${escHtml(c.warranty)}</span>` : ''}
          <p class="muted-text"><span class="nw cart-unit">(LKR ${Number(c.price).toLocaleString()} × ${c.qty} ${Number(c.qty) === 1 ? "item" : "items"})</span> ${cfgOn("SHOW_WEIGHT") ? `<span class="nw">(${c.weight || 350}g)</span>` : ""}</p>
          ${stockMsg.includes("cart-stock-warn") ? stockMsg : ""}
        </div>
        <div class="cart-qty-col">
        <div class="qty-controls">
          <button onclick="changeQty(${idx}, -1)" class="qty-btn" aria-label="Less">-</button>
          <input type="text" inputmode="numeric" pattern="[0-9]*" class="qty-input" value="${c.qty}" maxlength="4" aria-label="Quantity" onfocus="this.select()" oninput="this.value=this.value.replace(/\D/g,'')" onchange="setQty(${idx}, this.value)" onkeydown="if(event.key==='Enter'){this.blur()}" />
          <button onclick="changeQty(${idx}, 1)" class="qty-btn" aria-label="More"${atMax ? " disabled" : ""}>+</button>
        </div>
        ${stockMsg.includes("cart-stock-info") ? stockMsg : ""}
        <button type="button" onclick="confirmRemoveCartItem(${idx})" class="cart-remove"><i class="fa-regular fa-trash-can"></i> Remove</button>
        </div>
      </div>
    `;
  }).join("");

  // Select all / Deselect all bar (hidden for Buy Now, which is a single item)
  const bar = document.getElementById("cartSelectBar");
  if (bar) {
    bar.classList.toggle("hidden", !!buyNowItems || list.length === 0);
    const allSel = list.length > 0 && selectedCount === list.length;
    const btn = document.getElementById("cartSelectAllBtn");
    if (btn) btn.innerHTML = allSel
      ? '<i class="fa-regular fa-square-check"></i> Deselect all'
      : '<i class="fa-solid fa-square-check"></i> Select all';
    const cnt = document.getElementById("cartSelectedCount");
    if (cnt) cnt.innerText = `${selectedCount} of ${list.length} selected`;
  }

  const banner = document.getElementById("cartStockBanner");
  if (banner) {
    banner.classList.toggle("hidden", !problems.length);
    banner.innerHTML = problems.length ? `<i class="fa-solid fa-triangle-exclamation"></i> Stock changed for some items:<br>${problems.map(escHtml).join("<br>")}` : "";
  }
  const proceed = document.getElementById("proceedCheckoutBtn");
  if (proceed) {
    proceed.disabled = problems.length > 0 || selectedCount === 0;
    proceed.innerText = selectedCount === 0 ? "Select items to checkout" : (buyNowItems ? "Proceed to Checkout" : `Proceed to Checkout (${selectedCount})`);
  }
  const sub = document.getElementById("cartSubtotal");
  const disc = document.getElementById("cartDiscount");
  const wt = document.getElementById("cartWeight");
  if (sub) sub.innerText = `LKR ${subtotal.toLocaleString()}`;
  const savedAmt = getCartTotals().saved;
  const sr = document.getElementById("cartSavedRow"), sv = document.getElementById("cartSaved");
  if (sr) sr.classList.toggle("hidden", !(savedAmt > 0));
  if (sv) sv.innerText = `LKR ${Math.round(savedAmt).toLocaleString()}`;
  if (disc) disc.innerText = `- LKR ${couponDiscount(appliedCoupon, subtotal, 0, getPayMethod()).discount.toLocaleString()}`;
  renderCouponMessage();
  if (wt) {
    wt.innerText = `${totalWeight} g`;
    const wrow = wt.closest(".summary-row");
    if (wrow) wrow.classList.toggle("admin-off", !cfgOn("SHOW_WEIGHT"));   // admin switch: hide total parcel weight
  }
}

function setQty(idx, raw) {
  const items = getCartListItems();
  const line = items[idx]; if (!line) return;
  let n = Math.floor(Number(String(raw).replace(/\D/g, "")));
  if (!n || n < 1) n = 1;
  const available = getLineAvailableStock(line);
  if (available > 0 && n > available) { n = available; notify(`Only ${available} item(s) available in stock.`); }
  line.qty = n;
  if (!buyNowItems) localStorage.setItem("tie_cart", JSON.stringify(cart));
  updateBadges();
  renderCartItems();
}

function changeQty(idx, delta) {
  const items = getCartListItems();
  if (items[idx]) {
    if (delta > 0) {
      const available = getLineAvailableStock(items[idx]);
      if (Number(items[idx].qty) + delta > available) {
        return notify(`Only ${available} item(s) available in stock.`);
      }
    }
    items[idx].qty += delta;
    if (items[idx].qty <= 0) items.splice(idx, 1);
  }
  if (!buyNowItems) localStorage.setItem("tie_cart", JSON.stringify(cart));
  updateBadges();
  if (items.length === 0) closeModal("cartModal");
  else renderCartItems();
}


// Small in-page "Yes / Cancel" dialog (used before removing a cart item)
function tieConfirm(message, yesLabel, noLabel) {
  return new Promise(resolve => {
    const old = document.getElementById("tieConfirmBox"); if (old) old.remove();
    const wrap = document.createElement("div");
    wrap.id = "tieConfirmBox"; wrap.className = "tie-confirm";
    wrap.setAttribute("role", "alertdialog"); wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML = `<div class="tie-confirm-card"><p>${escHtml(message)}</p>
      <div class="tie-confirm-btns"><button type="button" class="btn btn-outline btn-sm" data-no>${escHtml(noLabel || "Cancel")}</button><button type="button" class="btn btn-sm tie-confirm-yes" data-yes>${escHtml(yesLabel || "Yes")}</button></div></div>`;
    const done = v => { document.removeEventListener("keydown", onKey); wrap.remove(); resolve(v); };
    const onKey = e => { if (e.key === "Escape") done(false); };
    wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("[data-no]")) done(false); else if (e.target.closest("[data-yes]")) done(true); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(wrap);
    wrap.querySelector("[data-no]").focus();
  });
}
async function confirmRemoveCartItem(idx) {
  const c = getCartListItems()[idx]; if (!c) return;
  const name = c.name + (c.variant ? " (" + c.variant + ")" : "");
  if (await tieConfirm(`Remove "${name}" from your cart?`, "Yes, remove", "Cancel")) removeCartItem(idx);
}
function removeCartItem(idx) {
  const items = getCartListItems();
  if (items[idx]) cartUnchecked.delete(items[idx].cartKey);
  items.splice(idx, 1);
  if (!buyNowItems) localStorage.setItem("tie_cart", JSON.stringify(cart));
  updateBadges();
  if (items.length === 0) closeModal("cartModal");
  else renderCartItems();
}

function showVerificationNotice() {
  if (!getCheckoutItems().length) return notify("Please tick at least one item to checkout.");
  if (!validateCartStock()) { renderCartItems(); return; }
  document.getElementById("checkoutStep1").classList.add("hidden");
  document.getElementById("checkoutNoticeStep").classList.remove("hidden");
  const ag = document.getElementById("noticeAgree"); if (ag) ag.checked = false;
  _courierPrepared = false;
  onNoticeAgreeChange();
  setCheckoutBackVisible(true);
}

function onNoticeAgreeChange() {
  const ag = document.getElementById("noticeAgree"), b = document.getElementById("noticeContinueBtn");
  if (b) b.disabled = !(ag && ag.checked);
  if (ag && ag.checked) prepareCourierStep();   // build the next screen while the customer is still on this one
}

// Heavy part of the delivery step (district list + saved details) is done BEFORE the button is pressed,
// so "Accept & Continue" only has to swap screens and feels instant.
let _courierPrepared = false;
function prepareCourierStep() {
  if (_courierPrepared) return;
  _courierPrepared = true;
  const run = () => { try { populateCheckoutDistricts(); restoreCustomerDetails(true); } catch (e) { _courierPrepared = false; } };
  if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 400 }); else setTimeout(run, 0);
}

function setCheckoutBackVisible(visible) { const b=document.getElementById("checkoutBackBtn"); if(b) b.classList.toggle("hidden", !visible); }
function goCheckoutBack() {
  if (orderExitLocked) { nudgeWaButton(); return; }
  if (!document.getElementById("checkoutStep4").classList.contains("hidden")) { document.getElementById("checkoutStep4").classList.add("hidden"); document.getElementById("checkoutStep3").classList.remove("hidden"); setCheckoutBackVisible(true); return; }
  if (!document.getElementById("checkoutStep3").classList.contains("hidden")) { document.getElementById("checkoutStep3").classList.add("hidden"); document.getElementById("checkoutNoticeStep").classList.remove("hidden"); setCheckoutBackVisible(true); return; }
  if (!document.getElementById("checkoutNoticeStep").classList.contains("hidden")) { backToCart(); return; }
  backToCart();
}
function backToCart() {
  setCheckoutBackVisible(false);
  document.getElementById("checkoutStep1").classList.remove("hidden");
  document.getElementById("checkoutNoticeStep").classList.add("hidden");
  document.getElementById("checkoutStep3").classList.add("hidden");
  document.getElementById("checkoutStep4").classList.add("hidden");
  const ss = document.getElementById("checkoutSuccessStep");
  if (ss) ss.classList.add("hidden");
}

// ---- remember the customer's details on this device (localStorage) and auto-fill them next time ----
const CUST_KEY = "tie_customer_details";
function saveCustomerDetails() {
  try {
    const g = id => ((document.getElementById(id) || {}).value || "").trim();
    const prev = JSON.parse(localStorage.getItem(CUST_KEY) || "{}");
    const d = Object.assign({}, prev, { name: g("custName"), address: g("custAddress"), city: g("custCity"), phone: g("custPhone"), phone2: g("custPhone2") });
    delete d.district;                                  // district is NOT remembered on this device (also clears an old saved one)
    localStorage.setItem(CUST_KEY, JSON.stringify(d));
  } catch (e) {}
}
function restoreCustomerDetails(silent) {
  let d; try { d = JSON.parse(localStorage.getItem(CUST_KEY) || "null"); } catch (e) { d = null; }
  if (!d) return;
  const put = (id, v) => { const el = document.getElementById(id); if (el && v && !el.value) el.value = v; };
  put("custName", d.name); put("custAddress", d.address); put("custCity", d.city); put("custPhone", d.phone); put("custPhone2", d.phone2);
}
document.addEventListener("input", e => {
  if (e.target && ["custName", "custAddress", "custCity", "custPhone", "custPhone2"].includes(e.target.id)) {
    clearTimeout(window._custSaveT); window._custSaveT = setTimeout(saveCustomerDetails, 400);
  }
});

function goToCourierStep() {
  const ag = document.getElementById("noticeAgree");
  if (ag && !ag.checked) return;
  document.getElementById("checkoutNoticeStep").classList.add("hidden");
  document.getElementById("checkoutStep3").classList.remove("hidden");
  setCheckoutBackVisible(true);
  const dm = document.querySelector('input[name="deliveryMethod"][value="Delivery"]');
  if (dm) dm.checked = true;
  // the next screen is already visible; finish in the next frame (district list was prepared when the box was ticked)
  requestAnimationFrame(() => {
    if (!_courierPrepared) { _courierPrepared = true; populateCheckoutDistricts(); restoreCustomerDetails(true); }
    onDeliveryMethodChange();
  });
}

// ==================== STORE PICKUP ====================
const PICKUP_COURIER_NAME = "Store Pickup";
function isPickup() {
  const r = document.querySelector('input[name="deliveryMethod"]:checked');
  return !!r && r.value === "Pickup";
}
function getPickupAddress() { return String(getConfigValue("ADDRESS", "Wattala, Sri Lanka")).trim(); }
function pickupMapUrl() { return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(getPickupAddress()); }

function onDeliveryMethodChange() {
  const pickup = isPickup();
  const show = (id, on) => { const el = document.getElementById(id); if (el) el.classList.toggle("hidden", !on); };
  show("pickupBlock", pickup);
  show("deliveryAreaBlock", !pickup);
  show("courierBlock", !pickup);
  const cod = document.getElementById("codLabel");
  if (cod) cod.innerText = pickup ? "Cash on Delivery (COD)" : "Cash on Delivery (COD)";
  const codCard = document.getElementById("codPaymentCard");
  if (codCard) codCard.classList.toggle("hidden", pickup);
  const pickupCard = document.getElementById("pickupPaymentCard");
  const deliveryBank = document.getElementById("deliveryBankCard");
  if (pickupCard) pickupCard.classList.toggle("hidden", !pickup);
  if (deliveryBank) deliveryBank.classList.toggle("hidden", pickup);
  const selectedPay = document.querySelector('input[name="payMethod"]:checked');
  if (pickup && selectedPay && ["COD", "Bank Transfer"].includes(selectedPay.value)) {
    const p = document.querySelector('input[name="payMethod"][value="Pickup Payment"]'); if (p) p.checked = true;
  } else if (!pickup && selectedPay && selectedPay.value === "Pickup Payment") {
    const p = document.querySelector('input[name="payMethod"][value="COD"]'); if (p) p.checked = true;
  }
  const lbl = document.getElementById("step3CourierLabel");
  if (lbl) lbl.innerText = pickup ? "Delivery Charge (Pickup):" : "Courier Charge:";
  const next = document.getElementById("step3NextBtn");
  if (next) next.innerText = pickup ? "Next: Enter Your Details" : "Next: Enter Delivery Details";
  if (pickup) {
    const addr = getPickupAddress();
    const t = document.getElementById("pickupAddressText"); if (t) t.innerText = addr;
    const l = document.getElementById("pickupMapLink"); if (l) l.href = pickupMapUrl();
    selectedCourier = { name: PICKUP_COURIER_NAME, fee: 0 };
    updateStep3Totals();
  } else {
    selectedCourier = null;
    calculateCourierRates();
  }
}

// ---- Delivery districts ----
// The customer picks ONE district. Each district belongs to a delivery "Area" (its zone) from the Areas & Prices table;
// only the zone has courier prices. So the customer is never asked for the district a second time.
function getDeliveryDistricts() {
  let rows = (storeData.districts || []).filter(d => d && d.Name);
  if (!rows.length && window.tieDefaultDistricts) rows = window.tieDefaultDistricts((storeData.areas || []).map(a => a.Name));   // Districts sheet not set up yet
  rows = rows.filter(d => d.Active !== false);                                  // positions count the districts the customer can see
  if (window.tieOrderDistricts) rows = window.tieOrderDistricts(rows);          // A -> Z, unless the admin pinned a district to a position
  return rows;
}
function districtRow(name) { return getDeliveryDistricts().find(d => normKey(d.Name) === normKey(name)) || null; }
function zoneForDistrict(name) { const r = districtRow(name); return r ? String(r.Zone || "") : ""; }
function realDistrictOf(name) { return name ? ((window.tieDistrictFor && window.tieDistrictFor(name)) || String(name)) : ""; }
// old orders store the zone in District and the real district in CustDistrict -> find the list entry again
function districtChoiceFor(custDistrict, zone) {
  const rows = getDeliveryDistricts();
  const cd = normKey(custDistrict);
  let hit = null;
  if (cd) {
    const same = rows.filter(r => normKey(realDistrictOf(r.Name)) === cd || normKey(r.Name) === cd);
    hit = same.find(r => normKey(r.Zone) === normKey(zone)) || same[0] || null;
  }
  if (!hit && zone) hit = rows.find(r => normKey(r.Name) === normKey(zone)) || null;
  if (!hit && zone) { const zd = normKey(realDistrictOf(zone)); hit = rows.find(r => normKey(r.Zone) === normKey(zone) && normKey(realDistrictOf(r.Name)) === zd) || null; }   // e.g. zone "Gampaha District"
  return hit ? hit.Name : "";
}

function populateCheckoutDistricts() {
  const sel = document.getElementById("districtSelect");
  if (!sel) return;
  const keep = sel.value;
  const rows = getDeliveryDistricts();
  sel.innerHTML = `<option value="">Choose your district</option>` +
    rows.map(d => `<option value="${escAttr(d.Name)}">${escHtml(d.Name)}</option>`).join("");
  if (keep && rows.some(d => d.Name === keep)) sel.value = keep;
  enhanceSelect(sel, { search: true, searchPlaceholder: "Search district..." });
}

// ---- Step 4: City only. The district was already chosen in step 3. ----
function cityListFor(district) { return window.tieNearCitiesFor ? window.tieNearCitiesFor(district) : null; }

function setupCustLocation() {
  const blk = document.getElementById("custLocationBlock"); if (!blk) return;
  blk.classList.toggle("hidden", isPickup());
}
function getCustDistrict() {
  if (isPickup()) return "";
  const el = document.getElementById("districtSelect");
  return realDistrictOf(el ? el.value : "");
}
function getCustCity() {
  if (isPickup()) return "";
  return ((document.getElementById("custCity") || {}).value || "").trim();
}

// ---- Phone numbers (Sri Lanka). WhatsApp number = mobile only; second number = mobile or landline ----
function normLkPhone(v, mobileOnly) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.indexOf("0094") === 0) d = d.slice(4);
  else if (d.indexOf("94") === 0 && d.length === 11) d = d.slice(2);
  else if (d.indexOf("0") === 0 && d.length === 10) d = d.slice(1);
  if (mobileOnly) return /^7[0-8]\d{7}$/.test(d) ? "0" + d : "";
  return /^[1-9]\d{8}$/.test(d) ? "0" + d : "";
}
function showFieldErr(id, msg) {
  const el = document.getElementById(id); if (!el) return;
  el.textContent = msg || ""; el.classList.toggle("hidden", !msg);
}
function checkWhatsAppField() {
  const v = document.getElementById("custPhone").value.trim();
  if (!v) { showFieldErr("custPhoneErr", ""); return false; }
  const ok = !!normLkPhone(v, true);
  showFieldErr("custPhoneErr", ok ? "" : "Enter a valid Sri Lankan WhatsApp number, e.g. 0771234567 or +94 77 123 4567.");
  return ok;
}
function checkPhone2Field() {
  const v = document.getElementById("custPhone2").value.trim();
  const ok = !v || !!normLkPhone(v, false);
  showFieldErr("custPhone2Err", ok ? "" : "Enter a valid phone number, e.g. 0112345678 or 0771234567 (or leave it empty).");
  return ok;
}

// ---- helpers ----
function escJs(v) { return String(v == null ? "" : v).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;"); }

// Area / courier names from the Google Sheet may differ in spaces, case or dash style
// ("Colombo 01 - 15" vs "colombo 01-15"). Compare them with this key instead of ===.
function normKey(v) {
  return String(v == null ? "" : v).replace(/[\u00a0\u2000-\u200b]/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
}
// "LKR 1,250.00", "Rs. 350/=", 350 -> number
function parsePrice(v) {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  const m = String(v == null ? "" : v).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : 0;
}

// ==================== MODERN SELECT (replaces the native dropdown look) ====================
// The real <select> stays in the DOM (hidden) so value / onchange keep working everywhere.
function enhanceSelect(sel, opts) {
  if (!sel) return;
  let wrap = sel.closest(".ms");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.className = "ms";
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.classList.add("ms-native");
    sel.tabIndex = -1;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "ms-btn";
    btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = `<span class="ms-label"></span><i class="fa-solid fa-chevron-down ms-caret"></i>`;
    const panel = document.createElement("div");
    panel.className = "ms-panel hidden"; panel.setAttribute("role", "listbox");
    wrap.appendChild(btn); wrap.appendChild(panel);
    let searchInput = null;
    if (opts && opts.search) {
      const sw = document.createElement("div");
      sw.className = "ms-search";
      sw.innerHTML = `<i class="fa-solid fa-magnifying-glass"></i><input type="text" placeholder="${escAttr(opts.searchPlaceholder || "Search...")}" autocomplete="off" />`;
      panel.appendChild(sw);
      searchInput = sw.querySelector("input");
    }
    const list = document.createElement("div");
    list.className = "ms-list";
    panel.appendChild(list);
    const visibleOpts = () => [...panel.querySelectorAll(".ms-opt:not(.ms-hide):not(.ms-empty)")];
    const filterOpts = () => {
      const q = normKey(searchInput ? searchInput.value : "");
      let shown = 0;
      panel.querySelectorAll(".ms-opt:not(.ms-empty)").forEach(o => {
        const hit = !q || normKey(o.textContent).includes(q);
        o.classList.toggle("ms-hide", !hit);
        if (hit) shown++;
      });
      const none = panel.querySelector(".ms-none");
      if (none) none.classList.toggle("ms-hide", shown > 0);
      const first = visibleOpts()[0];
      if (first) setActive(first);
    };
    if (searchInput) searchInput.addEventListener("input", filterOpts);

    const close = () => { panel.classList.add("hidden"); wrap.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); };
    const open = () => {
      if (sel._msRender) sel._msRender();
      document.querySelectorAll(".ms.open").forEach(o => {
        if (o !== wrap) {
          const otherPanel = o.querySelector(".ms-panel");
          if (otherPanel) otherPanel.classList.add("hidden", "ms-dropup");
          o.classList.remove("open");
          const otherBtn = o.querySelector(".ms-btn");
          if (otherBtn) otherBtn.setAttribute("aria-expanded", "false");
        }
      });
      panel.classList.remove("hidden", "ms-dropup");
      wrap.classList.add("open"); btn.setAttribute("aria-expanded", "true");
      if (searchInput) { searchInput.value = ""; filterOpts(); }
      // Limit the list height to the space on screen (max 320px) and scroll inside it.
      // Flip upward when there is clearly more room above the control than below.
      requestAnimationFrame(() => {
        const rect = btn.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom - 16;
        const spaceAbove = rect.top - 16;
        const limit = window.innerWidth <= 700 ? Math.min(300, window.innerHeight * 0.45) : 320;
        panel.style.maxHeight = "none";
        const natural = Math.min(panel.scrollHeight, limit);
        const up = spaceBelow < natural && spaceAbove > spaceBelow;
        panel.classList.toggle("ms-dropup", up);
        panel.style.maxHeight = Math.max(160, Math.min(limit, up ? spaceAbove : spaceBelow)) + "px";
        const so = panel.querySelector(".ms-opt.selected");
        const lst = panel.querySelector(".ms-list");
        if (so && lst) lst.scrollTop = Math.max(0, so.offsetTop - lst.clientHeight / 2 + so.offsetHeight / 2);
      });
      const cur = panel.querySelector(".ms-opt.selected") || visibleOpts()[0];
      if (cur) setActive(cur);
      if (searchInput) searchInput.focus();
    };
    const setActive = el => { panel.querySelectorAll(".ms-opt.active").forEach(x => x.classList.remove("active")); if (el) el.classList.add("active"); };
    const choose = el => {
      sel.value = el.dataset.value;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      sel._msRender(); close(); btn.focus();
    };
    btn.addEventListener("click", () => panel.classList.contains("hidden") ? open() : close());
    panel.addEventListener("click", e => { const o = e.target.closest(".ms-opt"); if (o) choose(o); });
    panel.addEventListener("mousemove", e => { const o = e.target.closest(".ms-opt"); if (o) setActive(o); });
    wrap.addEventListener("keydown", e => {
      const isOpen = !panel.classList.contains("hidden");
      const opts = visibleOpts();
      const idx = opts.findIndex(o => o.classList.contains("active"));
      if (e.key === "Escape" && isOpen) { e.preventDefault(); close(); btn.focus(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); if (!isOpen) return open();
        const n = e.key === "ArrowDown" ? Math.min(opts.length - 1, idx + 1) : Math.max(0, idx - 1);
        setActive(opts[n]); opts[n].scrollIntoView({ block: "nearest" });
      } else if ((e.key === "Enter" || (e.key === " " && e.target !== searchInput)) && isOpen && idx >= 0) { e.preventDefault(); choose(opts[idx]); }
    });
    document.addEventListener("click", e => { if (!wrap.contains(e.target)) close(); });
    sel._msRender = () => {
      const o = sel.options[sel.selectedIndex];
      const label = btn.querySelector(".ms-label");
      const empty = !sel.value;
      label.textContent = o ? o.textContent : "";
      label.classList.toggle("placeholder", empty);
      wrap.classList.toggle("has-value", !empty);
      panel.querySelectorAll(".ms-opt").forEach(x => x.classList.toggle("selected", x.dataset.value === sel.value));
    };
  }
  const list = wrap.querySelector(".ms-list");
  list.innerHTML = [...sel.options].map(o =>
    `<div class="ms-opt${o.value ? "" : " ms-empty"}" role="option" data-value="${escAttr(o.value)}">${escHtml(o.textContent)}<i class="fa-solid fa-check ms-tick"></i></div>`).join("") +
    `<div class="ms-none ms-hide">No matching area found</div>`;
  sel._msRender();
}

// ==================== KOKO + VOUCHERS ====================
// Koko: customer ගෙවන මුදලට service charge (default 14%) එකතු වෙනවා.
//       අපිට ලැබෙන්නේ ඒ මුදලින් Koko fee (default 12%) අඩු කරපු ප්‍රමාණයයි.
// Percent දෙක Admin > Coupon Manage > "Koko Payment Settings" වලින් වෙනස් කරන්න පුළුවන්.
function getConfigNumber(key, fallback) {
  const row = ((storeData && storeData.config) || []).find(c => c.Key === key);
  if (row && row.Value !== "" && row.Value !== null && row.Value !== undefined && !isNaN(Number(row.Value))) return Number(row.Value);
  return fallback;
}

function getPayMethod() {
  const r = document.querySelector('input[name="payMethod"]:checked');
  return r ? r.value : "COD";
}

let appliedCoupon = null;   // customer apply කරපු voucher එක
let publicCouponCache = [];
let couponSelectionSource = "none"; // none | auto | manual
let couponAutoPending = false;

// Voucher එක අදාළ වෙන payment method: "All" | "COD" | "Bank Transfer" | "Koko"
function payLabel(m) {
  return { "COD": "Cash on Delivery (COD)", "Bank Transfer": "Bank Transfer", "Pickup Payment": "Cash / Bank Transfer at Pickup", "Koko": "Koko" }[m] || m;
}

// Voucher discount (Code.gs එකේ couponDiscount_() එකත් එක්ක සමානයි)
function couponDiscount(c, itemsTotal, courierFee, payMethod) {
  if (!c) return { discount: 0, reason: "" };
  if (c.Status && c.Status !== "Active") return { discount: 0, reason: "This voucher is not active." };
  const min = Number(c.MinOrder) || 0;
  if (itemsTotal < min) return { discount: 0, reason: `Minimum order of LKR ${min.toLocaleString()} is needed for this voucher.` };
  const applies = c.AppliesTo || "All";
  if (applies !== "All" && applies !== payMethod && !(payMethod === "Pickup Payment" && applies === "Bank Transfer")) return { discount: 0, reason: `This voucher is valid only when you pay with ${payLabel(applies)}.` };
  let d = 0;
  if (c.Type === "percentage") d = Math.round(itemsTotal * Number(c.Value) / 100);
  else if (c.Type === "fixed") d = Math.min(Number(c.Value) || 0, itemsTotal);
  else if (c.Type === "free_delivery") d = courierFee;
  else if (c.Type === "delivery_discount") d = Math.min(Number(c.Value) || 0, courierFee);
  d = Math.max(0, Math.min(d, itemsTotal + courierFee));
  return { discount: d, reason: "" };
}

function computeCharges(itemsTotal, courierFee, payMethod, coupon) {
  const cd = couponDiscount(coupon, itemsTotal, courierFee, payMethod);
  const base = itemsTotal + courierFee - cd.discount;
  const surcharge = payMethod === "Koko" ? Math.round(base * getConfigNumber("KOKO_SURCHARGE_PERCENT", 14) / 100) : 0;
  return { discount: cd.discount, reason: cd.reason, surcharge, total: base + surcharge };
}

function couponTypeText(c) {
  if (c.Type === "percentage") return `${c.Value}% off items`;
  if (c.Type === "fixed") return `LKR ${Number(c.Value).toLocaleString()} off`;
  if (c.Type === "free_delivery") return "Free delivery";
  if (c.Type === "delivery_discount") return `LKR ${Number(c.Value).toLocaleString()} off delivery`;
  return c.Type;
}

async function loadPublicCoupons() {
  const section=document.getElementById("publicCouponSection"), list=document.getElementById("publicCouponList");
  if(!section || !list) return;
  const onlyPublic = rows => (rows||[]).filter(c=>c.Status==="Active" && (c.Visibility||"Private")==="Public");
  const paint = rows => {
    publicCouponCache = rows;
    updateBankDiscountBadge();
    section.classList.toggle("hidden", !rows.length);
    renderPublicCouponCards();
  };
  try {
    paint(onlyPublic(storeData.coupons));                 // instant: coupons already downloaded with the catalog
    applyBestPublicCoupon();                              // no waiting for the network
    if (typeof apiPost === "function") {                  // then confirm with the live Sheet in the background
      const r = await apiPost({action:"getPublicCoupons"});
      if (Array.isArray(r.coupons)) {
        const fresh = onlyPublic(r.coupons);
        if (JSON.stringify(fresh) !== JSON.stringify(publicCouponCache)) { paint(fresh); await applyBestPublicCoupon(); }
      }
    }
  } catch(e) { if (!publicCouponCache.length) section.classList.add("hidden"); updateBankDiscountBadge(); }
}

function publicCouponRank(c) {
  const totals = getCartTotals();
  const fee = selectedCourier ? Number(selectedCourier.fee) || 0 : 0;
  const result = couponDiscount(c, totals.subtotal, fee, getPayMethod());
  return { eligible: !result.reason, discount: result.discount || 0 };
}
function sortedPublicCoupons() {
  return (publicCouponCache || []).map((c, i) => ({ c, i, rank: publicCouponRank(c) }))
    .sort((a,b) => Number(b.rank.eligible)-Number(a.rank.eligible) || b.rank.discount-a.rank.discount || a.i-b.i)
    .map(x => x.c);
}
const isAutoCoupon = c => c && !(c.NoAutoApply === true || String(c.NoAutoApply).toLowerCase() === "true");   // admin can switch auto-apply off per coupon
function getBestPublicCoupon() {
  return sortedPublicCoupons().find(c => isAutoCoupon(c) && publicCouponRank(c).eligible) || null;
}
const couponDetailsOpen = new Set();
function toggleCouponDetails(code, ev) {
  if (ev) ev.stopPropagation();
  const k = String(code).toUpperCase();
  if (couponDetailsOpen.has(k)) couponDetailsOpen.delete(k); else couponDetailsOpen.add(k);
  renderPublicCouponCards();
}
function couponDetailsHtml(c, rank) {
  const totals = getCartTotals(), min = Number(c.MinOrder) || 0, applies = c.AppliesTo || "All";
  const fee = selectedCourier ? Number(selectedCourier.fee) || 0 : 0;
  const res = couponDiscount(c, totals.subtotal, fee, getPayMethod());
  const need = min > totals.subtotal ? min - totals.subtotal : 0;
  const rows = [
    ["fa-tag", `<b>Offer:</b> ${escHtml(couponTypeText(c))}`],
    ["fa-basket-shopping", min ? `<b>Minimum order:</b> LKR ${min.toLocaleString()}${need ? ` <span class="pc-need">(add LKR ${need.toLocaleString()} more)</span>` : ""}` : `<b>Minimum order:</b> none`],
    ["fa-credit-card", applies === "All" ? `<b>Payment:</b> valid with any payment method` : `<b>Payment:</b> valid only with ${escHtml(payLabel(applies))}`]
  ];
  const status = rank.eligible
    ? `<div class="pc-status ok"><i class="fa-solid fa-circle-check"></i> All conditions met for your cart</div>`
    : `<div class="pc-status no"><i class="fa-solid fa-circle-info"></i> ${escHtml(res.reason || "Conditions not met yet.")}</div>`;
  return `<div class="pc-info">${rows.map(r => `<div class="pc-row"><i class="fa-solid ${r[0]}"></i><span>${r[1]}</span></div>`).join("")}${status}</div>`;
}
function renderPublicCouponCards() {
  const section=document.getElementById("publicCouponSection"), list=document.getElementById("publicCouponList");
  if(!section || !list) return;
  const rows=sortedPublicCoupons(), best=getBestPublicCoupon();
  section.classList.toggle("hidden", !rows.length);
  list.innerHTML=rows.map(c=>{
    const rank=publicCouponRank(c), min=Number(c.MinOrder)||0;
    const desc=c.Type==="percentage"?`${c.Value}% off`:c.Type==="fixed"?`LKR ${Number(c.Value).toLocaleString()} off`:c.Type==="free_delivery"?"Free delivery":`LKR ${Number(c.Value).toLocaleString()} off delivery`;
    const selected=appliedCoupon && String(appliedCoupon.Code).toUpperCase()===String(c.Code).toUpperCase();
    const isBest=best && String(best.Code).toUpperCase()===String(c.Code).toUpperCase();
    const open=couponDetailsOpen.has(String(c.Code).toUpperCase());
    const applyBtn = selected
      ? `<button type="button" class="pc-btn pc-apply is-done" disabled><i class="fa-solid fa-check"></i> Applied</button>`
      : rank.eligible
        ? `<button type="button" class="pc-btn pc-apply" onclick="selectPublicCoupon('${escJs(c.Code)}')">Apply</button>`
        : `<button type="button" class="pc-btn pc-apply" disabled>Apply</button>`;
    return `<div class="public-coupon-card ${selected?"is-applied":""} ${isBest?"is-best":""} ${rank.eligible?"":"is-locked"}">
      ${isBest?`<small class="coupon-best-label">BEST AVAILABLE</small>`:""}
      <strong>${escHtml(c.Code)}</strong><span>${escHtml(desc)}${min?` · Min. LKR ${min.toLocaleString()}`:""}</span>
      <em>${selected?"APPLIED":isBest?"AUTO-APPLIED":rank.eligible?"AVAILABLE":"CONDITIONS NOT MET"}</em>
      <div class="pc-actions">${applyBtn}<button type="button" class="pc-btn pc-details" aria-expanded="${open}" onclick="toggleCouponDetails('${escJs(c.Code)}',event)">${open?"Hide details":"View details"}</button></div>
      ${open?couponDetailsHtml(c, rank):""}
    </div>`;
  }).join("");
}
async function applyBestPublicCoupon() {
  // A code entered or selected by the customer always takes priority over automation.
  if (couponSelectionSource === "manual") return;
  const best=getBestPublicCoupon(), input=document.getElementById("couponInput");
  if (!best) {
    if (couponSelectionSource === "auto") {
      appliedCoupon=null; couponSelectionSource="none";
      if(input) input.value="";
      renderCartItems(); updateStep3Totals();
    }
    return;
  }
  if (appliedCoupon && String(appliedCoupon.Code).toUpperCase()===String(best.Code).toUpperCase()) return;
  if (couponAutoPending) return;
  if (input) input.value=best.Code;
  couponAutoPending = true;
  try { await applyCoupon("auto"); } finally { couponAutoPending = false; }
}
// Checkout: small highlighted tag on the Bank Transfer option (delivery only).
// Not a coupon: COD adds an extra fee on delivery, so choosing Bank Transfer costs less.
const BANK_TAG_TEXT = "Pay less with Bank Transfer";
function updateBankDiscountBadge() {
  [["deliveryBankCard", BANK_TAG_TEXT], ["pickupPaymentCard", ""]].forEach(([id, txt]) => {
    const card = document.getElementById(id); if (!card) return;
    const tag = card.querySelector("[data-bank-discount]");
    card.classList.toggle("has-discount", !!txt);
    if (tag) { tag.textContent = txt; tag.classList.toggle("hidden", !txt); }
  });
}
function selectPublicCoupon(code){ const input=document.getElementById("couponInput"); if(input) input.value=code; applyCoupon("manual"); }

function setCouponMsg(text, cls) {
  const m = document.getElementById("couponMsg");
  if (!m) return;
  m.innerText = text || "";
  m.className = "coupon-msg " + (cls || "");
}

function renderCouponMessage() {
  if (!appliedCoupon) return setCouponMsg("");
  const c = appliedCoupon;
  const sub = getCartTotals().subtotal;
  const pay = getPayMethod();
  const cd = couponDiscount(c, sub, 0, pay);
  const applies = c.AppliesTo || "All";
  if (applies !== "All" && applies !== pay && sub >= (Number(c.MinOrder) || 0)) {
    return setCouponMsg(`Voucher ${c.Code} saved. It will be applied when you choose ${payLabel(applies)} as your payment method.`, "warn");
  }
  if (cd.reason) return setCouponMsg(cd.reason, "err");
  if (c.Type === "free_delivery" || c.Type === "delivery_discount") {
    return setCouponMsg(`Voucher ${c.Code} applied. The delivery discount is applied at checkout.`, "ok");
  }
  setCouponMsg(`Voucher ${c.Code} applied: - LKR ${cd.discount.toLocaleString()}`, "ok");
}

const couponCheckCache = new Map();   // code -> { coupon, time } so a code is only checked online once
async function applyCoupon(source = "manual") {
  const input = document.getElementById("couponInput");
  const code = ((input && input.value) || "").trim().toUpperCase();
  if (source !== "auto") couponSelectionSource = "manual";
  if (!code) { appliedCoupon = null; couponSelectionSource = "none"; renderCartItems(); updateStep3Totals(); return; }
  try {
    let c;
    const known = (publicCouponCache || []).find(x => String(x.Code).toUpperCase() === code && x.Status === "Active")
      || (couponCheckCache.get(code) && Date.now() - couponCheckCache.get(code).t < 300000 ? couponCheckCache.get(code).c : null);
    if (known) {
      c = known;                                                          // instant: already validated, no waiting
    } else if (USE_SHEETS) {
      if (source !== "auto") setCouponMsg("Checking voucher…", "warn");
      c = (await apiPost({ action: "checkCoupon", code })).coupon;       // validate against the live Sheet
      if (c) couponCheckCache.set(code, { c, t: Date.now() });
    } else {
      c = (storeData.coupons || []).find(x => String(x.Code).toUpperCase() === code && x.Status === "Active");
      if (!c) throw new Error("Invalid or expired voucher code.");
    }
    const fee = selectedCourier ? Number(selectedCourier.fee) || 0 : 0;
    const validity = couponDiscount(c, getCartTotals().subtotal, fee, getPayMethod());
    if (validity.reason) throw new Error(validity.reason);
    appliedCoupon = c;
    couponSelectionSource = source === "auto" ? "auto" : "manual";
    renderCartItems();
    updateStep3Totals();
  } catch (e) {
    if (source === "auto") {
      appliedCoupon = null; couponSelectionSource = "none";
      if (input) input.value = "";
      renderCartItems(); updateStep3Totals();
    } else {
      appliedCoupon = null; couponSelectionSource = "manual";
      renderCartItems(); updateStep3Totals();
      setCouponMsg(e.message, "err");
    }
  }
}

// Step 3 (payment + courier) වල මුළු ගණන් යාවත්කාලීන කරනවා
function updateStep3Totals() {
  const totals = getCartTotals();
  const pay = getPayMethod();
  const fee = selectedCourier ? Number(selectedCourier.fee) || 0 : 0;
  const ch = computeCharges(totals.subtotal, fee, pay, appliedCoupon);
  const pct = getConfigNumber("KOKO_SURCHARGE_PERCENT", 14);
  const setText = (id, t) => { const el = document.getElementById(id); if (el) el.innerText = t; };
  const show = (id, on) => { const el = document.getElementById(id); if (el) el.classList.toggle("hidden", !on); };

  setText("step3ItemsTotal", `LKR ${totals.subtotal.toLocaleString()}`);
  show("step3SavedRow", totals.saved > 0);
  setText("step3Saved", `LKR ${Math.round(totals.saved).toLocaleString()}`);
  setText("step3CourierFee", `LKR ${fee.toLocaleString()}`);
  setText("step3CourierName", selectedCourier ? selectedCourier.name : "Not selected");
  setText("step3GrandTotal", `LKR ${ch.total.toLocaleString()}`);

  show("step3DiscountRow", ch.discount > 0);
  setText("step3Discount", `- LKR ${ch.discount.toLocaleString()}`);

  show("step3KokoRow", pay === "Koko");
  setText("step3KokoLabel", `Koko Service Charge (${pct}%):`);
  setText("step3Koko", `LKR ${ch.surcharge.toLocaleString()}`);

  show("kokoNote", pay === "Koko");
  setText("kokoNotePct", `${pct}%`);
  setText("kokoCardPct", `+${pct}%`);

  renderCouponMessage();
  const note = document.getElementById("step3CouponNote");
  if (note) {
    const msg = appliedCoupon && ch.reason ? ch.reason : "";
    note.innerText = msg ? `Voucher ${appliedCoupon.Code}: ${msg}` : "";
    note.className = "coupon-msg err" + (msg ? "" : " hidden");
  }
  renderPublicCouponCards();
  applyBestPublicCoupon();
}


// ---- regular (before-discount) price of a cart line, used for "You save" ----
function lineRegularPrice(c) {
  const sale = Number(c.price) || 0;
  const stored = Number(c.regular) || 0;
  if (stored > sale) return stored;
  try {
    const item = (storeData.items || []).find(x => String(x.ID) === String(c.id));
    if (!item) return sale;
    let vars = [];
    try { vars = typeof item.SubVariants === "string" ? JSON.parse(item.SubVariants || "[]") : (item.SubVariants || []); } catch (_) {}
    if (c.variant && vars.length) {
      const v = vars.find(x => String(x.name) === String(c.variant));
      if (v) return Math.max(sale, Number(v.price) || 0);
    }
    return Math.max(sale, Number(item.Price) || 0);
  } catch (e) { return sale; }
}
function lineSaved(c) { return Math.max(0, lineRegularPrice(c) - (Number(c.price) || 0)) * (Number(c.qty) || 0); }

function getCartTotals() {
  let subtotal = 0, weight = 0, saved = 0, itemsDetail = [];
  getCheckoutItems().forEach(c => {
    subtotal += Number(c.price) * c.qty;
    saved += lineSaved(c);
    weight += (Number(c.weight) || 350) * c.qty;
    itemsDetail.push({ id: c.id, name: c.name + (c.variant ? ' (' + c.variant + ')' : ''), variant: c.variant || '', qty: c.qty, price: c.price, cost: c.cost });
  });
  return { subtotal, weight, saved, itemsDetail };
}

// Admin > Couriers > On/Off switch. A courier with no row / no Active value counts as ON.
function isCourierOn(name) {
  const c = (storeData.couriers || []).find(x => normKey(x.Name) === normKey(name));
  return !c || (c.Active !== false && String(c.Active).toLowerCase() !== "false");
}

function calculateCourierRates() {
  if (isPickup()) { selectedCourier = { name: PICKUP_COURIER_NAME, fee: 0 }; updateStep3Totals(); return; }
  const districtSel = document.getElementById("districtSelect");
  const districtName = districtSel ? districtSel.value : "";
  const district = zoneForDistrict(districtName);        // the pricing area this district belongs to
  const payMethodRadio = document.querySelector('input[name="payMethod"]:checked');
  const payMethod = payMethodRadio ? payMethodRadio.value : "COD";
  const list = document.getElementById("courierOptionsList");
  if (!list) { updateStep3Totals(); return; }

  if (!districtName) {
    list.innerHTML = `<p class="muted-text">Please select your district first.</p>`;
    updateStep3Totals();
    return;
  }

  selectedCourier = null;
  clearCourierError();
  updateStep3Totals();
  const totals = getCartTotals();

  const distKey = normKey(district);
  const pricesForArea = (storeData.courierPrices || []).filter(p => normKey(p.AreaName) === distKey && parsePrice(p.Price1Kg) > 0 && isCourierOn(p.CourierName));

  if (!pricesForArea.length) {
    list.innerHTML = `<p class="muted-text" style="color:#dc2626;">Sorry, no courier company delivers to ${escHtml(districtName)} at the moment. Please choose another district.</p>`;
    return;
  }

  list.innerHTML = pricesForArea.map((cp, idx) => {
    const courierObj = (storeData.couriers || []).find(c => normKey(c.Name) === normKey(cp.CourierName)) || { AdditionalCostKg: 100, COD_Fee: 0 };
    const baseKgPrice = parsePrice(cp.Price1Kg);
    const addKgCost = Number(courierObj.AdditionalCostKg) || 100;
    const codFee = payMethod === "COD" ? (Number(courierObj.COD_Fee) || 0) : 0;

    const extraKg = totals.weight > 1000 ? Math.ceil((totals.weight - 1000) / 1000) : 0;
    const totalFee = baseKgPrice + (extraKg * addKgCost) + codFee;

    return `
      <label id="cur-card-${idx}" class="courier-card" onclick="selectCourier('${escJs(cp.CourierName)}', ${totalFee}, ${idx})" style="display:block; padding:12px; border:1px solid #e2e8f0; border-radius:10px; margin-bottom:8px; cursor:pointer; background:#fff;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div style="display:flex; align-items:center; gap:10px;">
            <input type="radio" name="courierSelect" />
            <div>
              <strong style="white-space:nowrap;">${escHtml(cp.CourierName)}</strong>
            </div>
          </div>
          <div style="font-weight:700; color:#059669; font-size:16px; white-space:nowrap;">LKR ${totalFee.toLocaleString()}</div>
        </div>
        <div class="courier-rates hidden" style="margin-top:8px;">
          <span class="rate-chip">1 Day: ${Number(courierObj.Success1Day) || 0}%</span><span class="rate-chip">3 Days: ${Number(courierObj.Success3Day) || 0}%</span><span class="rate-chip">1 Week: ${Number(courierObj.Success1Week) || 0}%</span>
          <div class="muted-text" style="font-size:11px; margin-top:2px;">Delivery success rate</div>
        </div>
      </label>
    `;
  }).join("");
}

function selectCourier(name, fee, idx) {
  document.querySelectorAll(".courier-card").forEach(el => el.style.borderColor = "#e2e8f0");
  document.querySelectorAll(".courier-rates").forEach(el => el.classList.add("hidden"));
  const card = document.getElementById(`cur-card-${idx}`);
  if (card) { card.style.borderColor = "#059669"; const r = card.querySelector(".courier-rates"); if (r) r.classList.remove("hidden"); }
  selectedCourier = { name, fee };
  clearCourierError();
  updateStep3Totals();
}

function showCourierError() {
  const blk = document.getElementById("courierBlock"), err = document.getElementById("courierError"), lst = document.getElementById("courierOptionsList");
  if (lst) lst.classList.add("is-invalid");
  if (err) err.classList.remove("hidden");
  if (blk) {
    blk.classList.remove("shake"); void blk.offsetWidth; blk.classList.add("shake");
    blk.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}
function clearCourierError() {
  const err = document.getElementById("courierError"), lst = document.getElementById("courierOptionsList");
  if (lst) lst.classList.remove("is-invalid");
  if (err) err.classList.add("hidden");
}

function showDistrictError() {
  const sel = document.getElementById("districtSelect"), err = document.getElementById("districtError"), blk = document.getElementById("deliveryAreaBlock");
  if (sel) sel.classList.add("is-invalid");
  if (err) err.classList.remove("hidden");
  if (blk) {
    blk.classList.remove("shake"); void blk.offsetWidth; blk.classList.add("shake");
    blk.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  if (sel) setTimeout(() => { try { sel.focus({ preventScroll: true }); } catch (e) {} }, 350);
}
function clearDistrictError() {
  const sel = document.getElementById("districtSelect"), err = document.getElementById("districtError");
  if (sel) sel.classList.remove("is-invalid");
  if (err) err.classList.add("hidden");
}
function goToPersonalStep() {
  if (!validateCartStock()) return;
  const pickup = isPickup();
  if (!pickup) {
    const districtSel = document.getElementById("districtSelect");
    if (districtSel && !districtSel.value) {
      showDistrictError();
      return;
    }
    if (!selectedCourier) { showCourierError(); return; }
  }
  setupCustLocation();
  const addrInput = document.getElementById("custAddress");
  if (addrInput) addrInput.classList.toggle("hidden", pickup);
  const t4 = document.getElementById("step4Title");
  if (t4) t4.innerText = pickup ? "Your Details (Store Pickup)" : "Customer Delivery Details";
  document.getElementById("checkoutStep3").classList.add("hidden");
  document.getElementById("checkoutStep4").classList.remove("hidden");
  restoreCustomerDetails();
  setCheckoutBackVisible(true);
}

function copyText(text, btnId, doneLabel) {
  const done = () => {
    const b = document.getElementById(btnId);
    if (!b) return;
    const old = b.innerHTML;
    b.innerHTML = '<i class="fa-solid fa-check"></i> ' + doneLabel;
    setTimeout(() => { b.innerHTML = old; }, 1800);
  };
  const fallback = () => {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    ta.remove();
    done();
  };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done).catch(fallback);
  } else fallback();
}

function copyOrderId() {
  const id = document.getElementById("successOrderId").innerText;
  copyText(id, "copyIdBtn", "Copied!");
}

function copyOrderMessage() {
  const ta = document.getElementById("orderMessageText");
  copyText(ta.value, "copyMsgBtn", "Message copied!");
}

let placingOrder = false;

async function finalizeOrder() {
  if (placingOrder) return;
  if (!validateCartStock()) {
    backToCart();
    renderCartItems();
    return;
  }
  const name = document.getElementById("custName").value.trim();
  const pickup = isPickup();
  const phoneRaw = document.getElementById("custPhone").value.trim();
  const phone2Raw = (document.getElementById("custPhone2")?.value || "").trim();
  const phone = normLkPhone(phoneRaw, true);          // WhatsApp number, required
  const phone2 = phone2Raw ? normLkPhone(phone2Raw, false) : "";
  const whatsapp = phone;
  const address = pickup ? "STORE PICKUP - " + getPickupAddress() : document.getElementById("custAddress").value.trim();
  const districtChoice = pickup ? "" : document.getElementById("districtSelect").value;
  const district = pickup ? "Store Pickup" : zoneForDistrict(districtChoice);      // District column = pricing area (courier fee is calculated from it)
  const nearCity = pickup ? "" : getCustCity();
  const custDistrict = pickup ? "" : getCustDistrict();

  if (!name || !address) return notify("Please fill all details.");
  if (!pickup && !districtChoice) return notify("Please select your district.");
  if (!pickup && !district) return notify("Delivery to " + districtChoice + " is not available right now. Please choose another district.");
  if (!pickup && !nearCity) return notify("Please select your city.");
  if (!phoneRaw) { showFieldErr("custPhoneErr", "WhatsApp number is required."); return notify("Please enter your WhatsApp number."); }
  if (!phone) { checkWhatsAppField(); return notify("Please enter a valid WhatsApp number, e.g. 0771234567."); }
  if (phone2Raw && !phone2) { checkPhone2Field(); return notify("The second phone number is not valid. Fix it or leave it empty."); }
  if (pickup) selectedCourier = { name: PICKUP_COURIER_NAME, fee: 0 };
  if (!selectedCourier) return notify("Please select a courier company.");

  const totals = getCartTotals();
  const orderedKeys = new Set(getCheckoutItems().map(c => c.cartKey));   // the ticked items being ordered
  const payRadio = document.querySelector('input[name="payMethod"]:checked');
  const payMethod = payRadio ? payRadio.value : "COD";

  // Voucher + Koko ගණනය (Sheets mode එකේදී server එක නැවත ගණනය කරනවා)
  const ch = computeCharges(totals.subtotal, Number(selectedCourier.fee) || 0, payMethod, appliedCoupon);
  if (appliedCoupon && ch.reason) {
    return notify("Your voucher cannot be used: " + ch.reason + "\nGo back to the cart to remove it, or change the payment method.");
  }
  const kokoFee = payMethod === "Koko" ? Math.round(ch.total * getConfigNumber("KOKO_FEE_PERCENT", 12) / 100) : 0;

  let order = {
    OrderID: "TIE-" + Math.floor(100000 + Math.random() * 900000),   // (Sheets mode: the server creates the real ID)
    Date: new Date().toLocaleString(),
    CustomerName: name,
    Phone: phone,
    WhatsApp: whatsapp,
    Phone2: phone2,
    Address: address,
    District: district,
    CustDistrict: custDistrict,
    NearCity: nearCity,
    PaymentMethod: payMethod,
    ItemsJSON: JSON.stringify(totals.itemsDetail),
    CourierName: selectedCourier.name,
    CourierFee: selectedCourier.fee,
    Total: ch.total,
    AdditionalCost: 0,
    TrackingNumber: "",
    Status: "New Order",
    CouponCode: ch.discount > 0 ? appliedCoupon.Code : "",
    Discount: ch.discount,
    KokoSurcharge: ch.surcharge,
    KokoFee: kokoFee
  };

  if (USE_SHEETS) {
    // Order එක Google Sheet එකට යවනවා. Server එක මිල නැවත ගණනය කරලා, ඇත්ත Order ID එකත් එක්ක ආපහු එවනවා.
    placingOrder = true;
    const btn = document.getElementById("finalOrderBtn");
    const oldHtml = btn ? btn.innerHTML : "";
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Placing your order...'; }
    try {
      const res = await apiPost({ action: "addOrder", order });
      order = res.order;
    } catch (e) {
      notify("Sorry, we could not place your order.\n" + e.message + "\nPlease check your internet connection and try again.");
      return;
    } finally {
      placingOrder = false;
      if (btn) { btn.disabled = false; btn.innerHTML = oldHtml; }
    }
  } else {
    storeData.orders.push(order);
    saveLocalCache();
  }

  saveCustomerDetails();
  const orderId = order.OrderID;
  addMyOrder(orderId, phone, orderSnapshot(order, totals.itemsDetail));   // remembered on this device -> shows up in Track & Manage Orders
  const dateText = order.Date;
  const grandTotal = Number(order.Total);
  const courierFee = Number(order.CourierFee);
  let lines = totals.itemsDetail;
  try { lines = JSON.parse(order.ItemsJSON); } catch (e) {}
  const itemsTotal = lines.reduce((s, i) => s + Number(i.price) * Number(i.qty), 0);

  const sellerWa = String(getConfigValue("WHATSAPP_NUMBER", "94771037673")).replace(/\D/g, "");

  const itemLines = lines.map((i, n) =>
    `${n + 1}. ${i.name} x${i.qty} - LKR ${(Number(i.price) * i.qty).toLocaleString()}`).join("\n");
  const orderLink = `${window.location.origin}${window.location.pathname}?trackOrder=${encodeURIComponent(orderId)}`;
  const courier = (storeData.couriers || []).find(c => String(c.Name).toLowerCase() === String(order.CourierName).toLowerCase()) || {};
  const trackingLink = order.TrackingNumber && courier.TrackingURL ? courier.TrackingURL + encodeURIComponent(order.TrackingNumber) : "";
  const courierSite = courier.Website || courier.WebsiteURL || getConfigValue("COURIER_COMPANY_LINK", "");
  const bank = String(getConfigValue("BANK_ACCOUNT_DETAILS", "") || "").trim();
  const shopName = String(getConfigValue("SITE_NAME", "Take it Easy.lk")).replace(/\.lk$/i, "");
  const msg =
`🎉 *NEW ORDER CONFIRMED!*

Hi *${name}*,

Thank you for shopping with *${shopName}*! ❤️

📦 *ORDER DETAILS*
━━━━━━━━━━━━━━
🆔 *Order ID:* ${orderId}
📅 *Date:* ${dateText}

*Items:*
${itemLines}

💰 *ORDER SUMMARY*
Items Total: LKR ${itemsTotal.toLocaleString()}${totals.saved > 0 ? `\nSaved on discounted items: LKR ${Math.round(totals.saved).toLocaleString()}` : ""}${Number(order.Discount) > 0 ? `
Discount (${order.CouponCode}): - LKR ${Number(order.Discount).toLocaleString()}` : ""}${pickup ? "" : `
Delivery Fee: LKR ${courierFee.toLocaleString()}`}${Number(order.KokoSurcharge) > 0 ? `
Service Charge: LKR ${Number(order.KokoSurcharge).toLocaleString()}` : ""}
*GRAND TOTAL: LKR ${grandTotal.toLocaleString()}*

💳 *PAYMENT METHOD:* ${payMethod === "COD" ? "Cash on Delivery (COD)" : payMethod}
${payMethod === "COD" ? `
💵 Please pay the total amount in cash when your parcel is delivered.` : payMethod === "Bank Transfer" ? `

🏦 *BANK DETAILS*
${bank || "Please contact us for bank account details."}

📌 Please complete the bank transfer and upload your payment slip using the order link below.` : ""}

🚚 *DELIVERY & ORDER UPDATES*
Courier: ${pickup ? "Store Pickup" : (order.CourierName || "To be confirmed")}
${trackingLink ? `Tracking Number: ${order.TrackingNumber}
Courier Tracking: ${trackingLink}` : `Courier Website: ${courierSite || "Not configured"}`}

🔗 *YOUR ORDER LINK*
${orderLink}

Using this link, you can:
${payMethod === "Bank Transfer" ? `✅ Upload your payment slip\n` : ""}✅ Check your order and delivery status
✅ Change or update your order (items, address, payment method) or cancel it, until we accept it
✅ Confirm when your parcel is received
✅ Give feedback about your order

Thank you for choosing *${shopName}*! ❤️`;
  const waUrl = `https://wa.me/${sellerWa}?text=${encodeURIComponent(msg)}`;

  // order is saved -> clear the cart (Buy Now keeps the normal cart untouched)
  if (buyNowItems) {
    buyNowItems = null;
  } else {
    // remove only the ticked items that were just ordered; un-ticked items stay in the cart
    cart = cart.filter(c => !orderedKeys.has(c.cartKey));
    cartUnchecked.clear();
    if (cart.length) localStorage.setItem("tie_cart", JSON.stringify(cart));
    else localStorage.removeItem("tie_cart");
  }
  updateBadges();

  // show "details received + Order ID" page BEFORE navigating to WhatsApp
  document.getElementById("checkoutStep1").classList.add("hidden");
  document.getElementById("checkoutNoticeStep").classList.add("hidden");
  document.getElementById("checkoutStep3").classList.add("hidden");
  document.getElementById("checkoutStep4").classList.add("hidden");
  document.getElementById("checkoutSuccessStep").classList.remove("hidden");
  orderExitLocked = true;
  document.getElementById("successOrderId").innerText = orderId;
  const slipBox = document.getElementById("successSlipUpload"); if (slipBox) slipBox.classList.toggle("hidden", payMethod !== "Bank Transfer");
  const bankBox = document.getElementById("successBankDetails");
  if (bankBox) { const bd = String(getConfigValue("BANK_ACCOUNT_DETAILS", "") || "").trim(); bankBox.textContent = bd; bankBox.classList.toggle("hidden", !bd); }
  document.getElementById("successSellerNumber").innerText = "+" + sellerWa;
  document.getElementById("orderMessageText").value = msg.replace(/\*/g, "");
  document.getElementById("openWaBtn").href = waUrl;
  const title = document.getElementById("cartPageTitle");
  if (title) title.innerHTML = '<i class="fa-solid fa-circle-check"></i> Order Received';
  const cm = document.getElementById("cartModal");
  if (cm) cm.scrollTop = 0;
}

// ---- Slip pickers: choosing a file starts the upload straight away (no Upload / Replace button) ----
const slipUpSeq = { track: 0 };
function setSlipState(p, state, text) {
  const n = document.getElementById(p + "SlipName"), d = document.getElementById(p + "SlipDrop");
  if (n) n.textContent = text;
  if (!d) return;
  d.classList.toggle("has-file", state !== "idle");
  d.classList.toggle("is-uploading", state === "uploading");
  d.classList.toggle("is-done", state === "done");
  d.classList.toggle("is-error", state === "error");
  const ic = d.querySelector(".slip-drop-ico i");
  if (ic) ic.className = state === "uploading" ? "fa-solid fa-circle-notch fa-spin" : state === "done" ? "fa-solid fa-check" : "fa-solid fa-cloud-arrow-up";
}

// ==================== TRACK & MANAGE MY ORDERS ====================
// Orders placed from this device (and orders added by Order ID) are remembered in this browser's localStorage.
const MY_ORDERS_KEY = "tie_my_orders";
const TRACK_FLOW = ["New Order", "Order Accept", "Ready", "Hand over to courier", "Delivered"];
const TRACK_LABEL = { "New Order": "New Order", "Order Accept": "Accepted", "Ready": "Ready", "Hand over to courier": "With courier", "Delivered": "Delivered" };
const TRACK_COLOR = { "New Order": "#2563eb", "Order Accept": "#7c3aed", "Ready": "#b45309", "Hand over to courier": "#0e7490", "Delivered": "#059669", "Delivery Failed": "#e11d48", "Declined": "#64748b", "Cancelled": "#64748b" };
let trackCache = {};
let trackEdit = null;          // { id, lines, orig }

function getMyOrders() { try { const a = JSON.parse(localStorage.getItem(MY_ORDERS_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function saveMyOrders(a) { try { localStorage.setItem(MY_ORDERS_KEY, JSON.stringify(a.slice(0, 40))); } catch (e) {} }
function addMyOrder(id, phone, snap) {
  id = String(id || "").trim().toUpperCase(); if (!id) return;
  const a = getMyOrders(), ex = a.find(x => x.id === id);
  if (ex) { if (phone) ex.phone = phone; if (snap) ex.snap = snap; } else a.unshift({ id, phone: phone || "", t: Date.now(), snap: snap || null });
  saveMyOrders(a);
}
// keep a copy of the order on this device, so the Order ID + summary still show when the server cannot be reached
function orderSnapshot(o, fallbackLines) {
  let items = fallbackLines || [];
  try { items = JSON.parse(o.ItemsJSON); } catch (e) {}
  return { OrderID: o.OrderID, Date: o.Date, Status: o.Status || "New Order", CustomerName: o.CustomerName, PaymentMethod: o.PaymentMethod,
    SlipStatus: o.SlipStatus || "Not uploaded", CourierName: o.CourierName, TrackingNumber: "", TrackingURL: "", CourierFee: o.CourierFee,
    Discount: o.Discount, CouponCode: o.CouponCode, KokoSurcharge: o.KokoSurcharge, Total: o.Total,
    District: o.District, NearCity: o.NearCity || "", CustDistrict: o.CustDistrict || "",
    items: (items || []).map(i => ({ id: i.id, name: i.name, variant: i.variant || "", qty: i.qty, price: i.price })), editable: false };
}
function mySnap(id) { const e = getMyOrders().find(x => x.id === id); return e && e.snap ? e.snap : null; }
function trackErrMsg(e) {
  const m = String((e && e.message) || e || "");
  if (/incorrect password|unknown action/i.test(m)) {
    console.error("[TakeItEasy] The deployed Google Apps Script is OUTDATED (it does not know the order-tracking actions). Paste the new Code.gs and Deploy > Manage deployments > Edit > New version.");
    return "Live order status is unavailable right now. Showing the details saved on this device.";
  }
  return m;
}
function myOrderPhone(id) { const e = getMyOrders().find(x => x.id === id); return e ? e.phone || "" : ""; }
function removeMyOrder(id) { saveMyOrders(getMyOrders().filter(x => x.id !== id)); delete trackCache[id]; trackShowList(); }

const tkBody = () => document.getElementById("trackBody");
const tkLoading = (label = "Getting your orders ready") => `<div class="tk-loading" role="status" aria-live="polite"><div class="tk-loading-scene"><div class="tk-loading-road"></div><i class="fa-solid fa-truck-fast tk-loading-truck" aria-hidden="true"></i></div><div class="tk-loading-title">${escHtml(label)}<span class="tk-loading-dots"></span></div><div class="tk-loading-sub">Please wait while we securely fetch your latest order details.</div></div>`;
const tkMoney = n => "LKR " + Math.round(Number(n) || 0).toLocaleString();
const tkBadge = st => `<span class="tk-badge" style="--c:${TRACK_COLOR[st] || "#64748b"}">${escHtml(st)}</span>`;

function openTrackModal() {
  const m = document.getElementById("trackModal");
  if (m) m.classList.remove("hidden");
  trackShowList();
}

let trackListAt = 0, trackInflight = null;
window.__trackStale = false;     // when the whole list was last loaded from the server / the request in progress
const TRACK_FRESH_MS = 30000;
const TRACK_DONE = ["Delivered", "Cancelled", "Declined"];
async function trackFetchMany(ids) {
  if (!ids.length) return {};
  const r = await apiPost({ action: "trackOrders", ids });
  Object.assign(trackCache, r.orders || {});
  const a = getMyOrders(); let changed = false;
  a.forEach(x => { if (r.orders && r.orders[x.id]) { x.snap = r.orders[x.id]; changed = true; } });
  if (changed) saveMyOrders(a);
  return r.orders || {};
}
// Load the saved orders once (shared by prefetch + the list). Orders that are already finished are not asked for again.
function trackRefreshList(force) {
  if (window.__trackStale) { trackListAt = 0; window.__trackStale = false; }
  const mine = getMyOrders();
  if (!mine.length) return Promise.resolve();
  if (trackInflight) return trackInflight;
  if (!force && Date.now() - trackListAt < TRACK_FRESH_MS && mine.every(x => trackCache[x.id])) return Promise.resolve();
  const ids = mine.filter(x => { const o = trackCache[x.id] || x.snap; return force || !o || !TRACK_DONE.includes(o.Status) || !o.ReceivedAt && o.Status === "Delivered"; }).map(x => x.id);
  mine.forEach(x => { if (!trackCache[x.id] && x.snap) trackCache[x.id] = x.snap; });
  if (!ids.length) { trackListAt = Date.now(); return Promise.resolve(); }
  trackInflight = trackFetchMany(ids).then(() => { trackListAt = Date.now(); }).finally(() => { trackInflight = null; });
  return trackInflight;
}
// warm up in the background so "My Orders" opens instantly (also wakes the server): after the page loads, and when the button is touched
(function () {
  const warm = () => { try { if (getMyOrders().length) trackRefreshList().catch(() => {}); } catch (e) {} };
  if (document.readyState === "complete") setTimeout(warm, 1500); else window.addEventListener("load", () => setTimeout(warm, 1500));
  const hook = () => { const b = document.getElementById("myOrdersBtn"); if (b) ["pointerenter", "touchstart"].forEach(ev => b.addEventListener(ev, warm, { passive: true, once: true })); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hook); else hook();
})();

function updateMyOrdersDot(){
  const dot=document.getElementById("myOrdersDot"); if(!dot)return;
  const mine=getMyOrders(); const has=mine.some(x=>{const o=trackCache[x.id]||x.snap; return o && ((o.PaymentMethod==="Bank Transfer" && o.SlipStatus==="Uploaded") || o.FeedbackStatus==="Approved");});
  dot.classList.toggle("hidden",!has);
}

async function trackShowList(msg) {
  trackEdit = null; tkDetailSeq++;
  const box = tkBody(); if (!box) return;
  const mine = getMyOrders();
  box.innerHTML = `
    <p class="muted-text" style="margin-bottom:10px">Orders placed from this device appear here. Click an order to check its status or, before we accept it, change or cancel it.</p>
    <div id="tkList">${mine.length ? tkLoading('Loading your orders') : '<div class="tk-empty"><svg class="tk-empty-ico" viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg><span>No orders on this device yet.</span></div>'}</div>
    <div class="tk-add">
      <strong>Add an order by Order ID</strong>
      <p class="muted-text" style="margin:4px 0 8px">Ordered from another device? Enter the Order ID to see and follow it here.</p>
      <div class="inline-form"><input id="tkAddId" type="text" placeholder="e.g. TIE-123456" class="uppercase" onkeydown="if(event.key==='Enter')trackAddById()" /><button class="btn btn-primary" onclick="trackAddById()">Add</button></div>
      <p id="tkAddMsg" class="muted-text" style="margin-top:6px;color:#dc2626"></p>
    </div>`;
  if (msg) { const m = document.getElementById("tkAddMsg"); if (m) { m.style.color = "#059669"; m.textContent = msg; } }
  if (!mine.length) { updateMyOrdersDot(); return; }
  const cards = state => mine.map(x => {
    const o = trackCache[x.id] || x.snap;
    if (!o) return state === "failed"
      ? `<div class="tk-card tk-missing"><div><strong>${escHtml(x.id)}</strong><div class="muted-text">Could not load this order</div></div><button class="btn btn-outline btn-sm" onclick="removeMyOrder('${escJs(x.id)}')"><i class="fa-regular fa-trash-can"></i> Remove from list</button></div>`
      : state === "ok" ? `<div class="tk-card tk-missing"><div><strong>${escHtml(x.id)}</strong><div class="muted-text">Not found on the server</div></div><button class="btn btn-outline btn-sm" onclick="removeMyOrder('${escJs(x.id)}')"><i class="fa-regular fa-trash-can"></i> Remove from list</button></div>`
      : `<div class="tk-card"><div><strong>${escHtml(x.id)}</strong><div class="muted-text">Loading order details…</div></div></div>`;
    const n = (o.items || []).reduce((s, i) => s + Number(i.qty || 0), 0);
    return `<div class="tk-card" onclick="trackShowDetail('${escJs(x.id)}')">
      <div><strong>${escHtml(o.OrderID || x.id)}</strong><div class="muted-text">${escHtml(String(o.Date || "").slice(0, 10))} · ${n} item${n === 1 ? "" : "s"} · ${tkMoney(o.Total)}</div></div>
      <div style="text-align:right">${o.PaymentMethod === "Bank Transfer" && o.Status === "New Order" && !["Uploaded", "Accepted"].includes(o.SlipStatus) ? '<div class="tk-slipflag"><i class="fa-solid fa-receipt"></i> Upload slip</div>' : ""}<div class="tk-go"><span class="tk-cta">Click here to check order status <i class="fa-solid fa-chevron-right"></i></span></div></div></div>`;
  }).join("");
  const list = () => document.getElementById("tkList");
  if (list()) list().innerHTML = cards("pending");            // Order IDs from this device show immediately
  try {
    await trackRefreshList();                       // instant when it was loaded in the last 30s / by the background warm-up
    if (list()) list().innerHTML = cards("ok");
    updateMyOrdersDot();
  } catch (e) {
    if (list()) list().innerHTML = `<div class="tk-offline">${escHtml(trackErrMsg(e))}</div>` + cards("failed");
    updateMyOrdersDot();
  }
}

async function trackAddById() {
  const input = document.getElementById("tkAddId"), msg = document.getElementById("tkAddMsg");
  const id = (input?.value || "").trim().toUpperCase();
  if (!id) { if (msg) { msg.style.color = "#dc2626"; msg.textContent = "Enter your Order ID."; } return; }
  if (msg) { msg.style.color = "#64748b"; msg.textContent = "Checking…"; }
  try {
    const r = await trackFetchMany([id]);
    if (!r[id]) throw new Error("Order not found. Please check the Order ID.");
    addMyOrder(id, "");
    trackShowList("Order " + id + " added.");
  } catch (e) {
    const outdated = /incorrect password|unknown action/i.test(String(e.message));
    if (outdated) {
      console.error("[TakeItEasy] Deployed Apps Script is outdated - open check.html to verify, then redeploy Code.gs as a New version.");
      // still keep the Order ID on this device so the customer is not left with a dead end
      addMyOrder(id, "");
      trackShowList();
      setTimeout(() => {
        const m = document.getElementById("tkAddMsg"); if (!m) return;
        const wa = String(getConfigValue("WHATSAPP_NUMBER", "") || "").replace(/\D/g, "");
        m.style.color = "#b45309";
        m.innerHTML = "Order " + escHtml(id) + " was saved on this device, but live status is not available right now." + (wa ? ` <a href="https://wa.me/${wa}?text=${encodeURIComponent("Hi, I'd like to know the status of my order " + id)}" target="_blank" rel="noopener" style="color:#059669;font-weight:700">Ask us on WhatsApp</a>` : "");
      }, 0);
      return;
    }
    if (msg) { msg.style.color = "#dc2626"; msg.textContent = e.message; }
  }
}

// order line photo (the variant's own photo when it has one) + click to enlarge
function lineImage(line) {
  const it = (storeData.items || []).find(i => String(i.ID) === String(line.id));
  if (!it) return "";
  let vs = []; try { vs = JSON.parse(it.SubVariants || "[]"); } catch (e) {}
  if (line.variant) { const v = vs.find(x => String(x.name) === String(line.variant)); if (v && v.image) return v.image; }
  const imgs = Array.isArray(it.Images) ? it.Images : [];
  return it.ImageURL || imgs[0] || "";
}
function lineThumb(line) {
  const u = lineImage(line); if (!u) return "";
  return `<img class="tk-pic" src="${escAttr(displayImageUrl(u, 120))}" alt="" loading="lazy" decoding="async" onclick="event.stopPropagation();tieZoom('${escJs(u)}')" title="Tap to enlarge">`;
}
function tieZoom(u) {
  const o = document.createElement("div"); o.className = "tie-zoom";
  o.innerHTML = `<img src="${escAttr(publicFeedbackThumbUrl(u, 1100))}" alt=""><button type="button" aria-label="Close">&times;</button>`;
  const close = () => { o.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") close(); };
  o.addEventListener("click", close); document.addEventListener("keydown", onKey);
  document.body.appendChild(o);
}

function copyTrackingNo(btn, no) {
  const done = () => { const o = btn.innerHTML; btn.innerHTML = '<i class="fa-solid fa-check"></i> Copied'; btn.classList.add("copied"); setTimeout(() => { btn.innerHTML = o; btn.classList.remove("copied"); }, 1800); };
  const fallback = () => { const t = document.createElement("textarea"); t.value = no; t.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (e) {} t.remove(); done(); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(no).then(done, fallback); else fallback();
}

function trackSteps(st, o) {
  if (["Declined", "Cancelled", "Delivery Failed"].includes(st)) {
    const txt = st === "Cancelled" ? "This order was cancelled." : st === "Declined" ? "Sorry, we could not accept this order." : "Delivery failed. Please contact us.";
    let waBtn = "";
    if (st === "Cancelled" && o && o.OrderID) {
      const sellerWa = String(getConfigValue("WHATSAPP_NUMBER", "94771037673")).replace(/\D/g, "");
      const waMsg = `Hi, I have cancelled my order ${o.OrderID}. Please confirm the cancellation. Thank you.`;
      waBtn = `<a class="btn btn-whatsapp tk-cancel-wa" href="https://wa.me/${sellerWa}?text=${encodeURIComponent(waMsg)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> Send cancellation message on WhatsApp</a>`;
    }
    return `<div class="tk-dead" style="--c:${TRACK_COLOR[st]}">${escHtml(txt)}${waBtn}</div>`;
  }
  const at = Math.max(0, TRACK_FLOW.indexOf(st));
  return `<div class="tk-steps">${TRACK_FLOW.map((s, i) => `<div class="tk-step ${i < at ? "done" : i === at ? "now" : ""}"><i></i><span>${escHtml(TRACK_LABEL[s])}</span></div>`).join("")}</div>`;
}

let tkDetailSeq = 0;      // bumps on every list/detail screen change, so a slow reply never paints over a screen the customer already left
async function trackShowDetail(id, note, pre) {
  const box = tkBody(); if (!box) return;
  const seq = ++tkDetailSeq;
  tkFbFiles = []; tkFbExistingImages = []; tkFbRemovedImages = []; tkFbReview = null; tkReplaceImageIndex = -1;
  let o, offlineMsg = "", early = false, before = "";
  try {
    const savedPhone = myOrderPhone(id);
    if (window.__trackStale) { trackListAt = 0; window.__trackStale = false; }
    const cached = trackCache[id] || mySnap(id);
    const reviewNeeded = !!(savedPhone && cached && (cached.ReceivedAt || cached.Status === "Delivered"));   // these also need the saved review from the server
    const freshOk = !pre && trackCache[id] && Date.now() - trackListAt < TRACK_FRESH_MS && !reviewNeeded;   // just loaded in the list -> no 2nd round trip
    if (freshOk) pre = { order: trackCache[id], review: null };
    if (pre && pre.order) { o = pre.order; tkFbReview = pre.review || null; trackCache[id] = o; }      // just saved: no need to reload from the server
    else {
      // SPEED: when this device already knows the order, show it at once and refresh the status in the background
      if (cached && !reviewNeeded) { early = true; before = JSON.stringify(cached); trackPaintDetail(cached, "", note, true); }
      else box.innerHTML = tkLoading('Loading order details');
      // ONE request returns the order AND the saved review (the phone lets the server include it)
      const r = await apiPost({ action: "trackOrder", orderId: id, phone: savedPhone || undefined }); o = r.order; trackCache[id] = o;
      tkFbReview = r.review || null;
      if (savedPhone && r.reviewLoaded === undefined && (o.ReceivedAt || o.Status === "Delivered")) {   // older server version: fall back to the 2nd request
        try { const rr = await apiPost({ action: "getOrderReview", orderId: id, phone: savedPhone }); tkFbReview = rr.review || null; }
        catch (reviewErr) { console.warn("Could not load the customer's saved review", reviewErr); }
      }
      if (seq !== tkDetailSeq) return;                                      // customer already went back / opened another order
      if (early && JSON.stringify(o) === before) {                          // nothing changed: leave the screen alone (no flicker, nothing typed is lost)
        if (document.getElementById("tkChecking")) trackPaintDetail(o, "", note, false);
        return;
      }
    }
  }
  catch (e) {
    if (seq !== tkDetailSeq) return;
    o = trackCache[id] || mySnap(id);
    if (!o) { box.innerHTML = `<p style="color:#dc2626">${escHtml(trackErrMsg(e))}</p><button class="btn btn-outline btn-sm" onclick="trackShowList()">&larr; Back</button>`; return; }
    o = Object.assign({}, o, { editable: false }); offlineMsg = trackErrMsg(e); tkFbReview = null;
  }
  trackPaintDetail(o, offlineMsg, note, false);
}

// Draws one order's detail screen. checking = true while the latest status is still being fetched in the background.
function trackPaintDetail(o, offlineMsg, note, checking) {
  const box = tkBody(); if (!box) return;
  const items = o.items || [];
  const itemsTotal = items.reduce((s, i) => s + Number(i.price) * Number(i.qty), 0);
  const tracking = o.TrackingNumber ? `<div class="tk-track"><div class="tk-track-h"><i class="fa-solid fa-truck-fast"></i><div><small>Courier tracking${o.CourierName ? " · " + escHtml(o.CourierName) : ""}</small><b id="tkTrackNo">${escHtml(o.TrackingNumber)}</b></div></div>
    <div class="tk-track-btns"><button type="button" class="btn btn-outline btn-sm" onclick="copyTrackingNo(this,'${escJs(o.TrackingNumber)}')"><i class="fa-regular fa-copy"></i> Copy tracking no.</button>${o.TrackingURL ? `<a class="btn btn-primary btn-sm" href="${escAttr(o.TrackingURL + o.TrackingNumber)}" target="_blank" rel="noopener"><i class="fa-solid fa-location-dot"></i> Track with ${escHtml(o.CourierName)}</a>` : ""}</div></div>` : "";
  const slipOpen = !offlineMsg && o.PaymentMethod === "Bank Transfer" && o.SlipStatus !== "Accepted";
  const bankTxt = String(getConfigValue("BANK_ACCOUNT_DETAILS", "") || "").trim();
  const slipFileId = String(o.SlipURL || "").match(/\/d\/([^/]+)/)?.[1] || "";
  const slipPreview = slipFileId ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(slipFileId)}&sz=w1000` : "";
  const slipMsg = o.SlipStatus === "Accepted" ? "Your payment slip has been accepted. Thank you!" : o.SlipStatus === "Uploaded" ? "Slip uploaded — awaiting admin review. You may replace it until accepted." : o.SlipStatus === "Rejected" ? "Your slip was rejected. Please upload a new, clear slip." : "Transfer the total to the account below, then upload your slip here.";
  const slipThumb = slipPreview ? `<img src="${escAttr(slipPreview.replace(/sz=w\d+/, "sz=w160"))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<i class="fa-solid fa-file-invoice"></i>`;
  const slip = !slipOpen ? (o.PaymentMethod === "Bank Transfer" && o.SlipStatus === "Accepted" ? `<div class="slip-card slip-compact" style="margin-top:12px"><div class="slip-mini is-accepted"><span class="slip-mini-thumb">${slipThumb}</span><span class="slip-drop-txt"><b>✓ Slip accepted</b><small>Your payment slip has been checked. It can no longer be changed.</small></span></div></div>` : "") : `<div class="slip-card slip-compact" style="margin-top:12px">
    <div class="slip-head"><span class="slip-ico"><i class="fa-solid fa-building-columns"></i></span><div><strong>${o.SlipStatus === "Uploaded" ? "Slip uploaded" : "Payment slip"}</strong><span class="muted-text">${escHtml(slipMsg)}</span></div></div>
    <input id="trackSlipFile" class="slip-input" data-order="${escAttr(o.OrderID)}" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" />
    ${o.SlipURL
      ? `<label for="trackSlipFile" class="slip-drop slip-mini" id="trackSlipDrop"><span class="slip-mini-thumb slip-drop-ico">${slipThumb}</span><span class="slip-drop-txt"><b id="trackSlipName">Click here to re-upload slip</b><small>JPG, PNG, WebP or PDF · Max 5 MB</small></span></label>`
      : `<label for="trackSlipFile" class="slip-drop" id="trackSlipDrop"><span class="slip-drop-ico"><i class="fa-solid fa-cloud-arrow-up"></i></span><span class="slip-drop-txt"><b id="trackSlipName">Tap to choose your slip</b><small>JPG, PNG, WebP or PDF · Max 5 MB</small></span></label>`}
    ${bankTxt ? `<div class="bank-box" style="margin-top:12px">${escHtml(bankTxt)}</div>` : ""}
  </div>`;
  // Put the receipt confirmation immediately under the order heading so customers can find it.
  const fbReady = !offlineMsg && (!!o.ReceivedAt || o.Status === "Delivered");   // customer confirmed OR admin marked Delivered
  const deliveryReceipt = !offlineMsg && ["Hand over to courier", "Delivered"].includes(o.Status)
    ? (o.ReceivedAt
      ? `<div class="tk-received-callout is-confirmed"><div class="tk-received-icon"><i class="fa-solid fa-circle-check"></i></div><div><b>Order received — thank you!</b><p>You confirmed receipt on ${escHtml(o.ReceivedAt)}. You can now share feedback below.</p></div></div>`
      : o.Status === "Delivered"
      ? `<div class="tk-received-callout is-confirmed is-delivered"><div class="tk-received-icon"><i class="fa-solid fa-truck-fast"></i></div><div><b>Your parcel has been delivered 🎉</b><p>We have confirmed that your order was delivered. Thank you for shopping with us! Please tell us how it went — it only takes a minute.</p></div></div>`
      : `<div class="tk-received-callout"><div class="tk-received-icon"><i class="fa-solid fa-box-open"></i></div><div class="tk-received-copy"><b>Have you received your order?</b><p>Your parcel is with the courier. Enter the phone number used when placing this order, then confirm only after the parcel is physically with you. Your order will be marked Delivered after verification.</p></div><div class="tk-received-actions"><input id="tkReceivePhone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="Your order phone number" aria-label="Phone number used for this order"><button type="button" class="btn btn-primary" id="tkReceiveBtn" onclick="markTrackReceived('${escJs(o.OrderID)}')"><i class="fa-solid fa-check"></i> Confirm order received</button></div></div>`)
    : "";
  const feedbackSection = fbReady
    ? `<div class="tk-feedback-area">
        ${tkFbReview ? `<div class="tk-existing-review"><div class="tk-existing-review-head"><div><b><i class="fa-solid fa-star"></i> Your review</b></div><button type="button" class="btn btn-feedback" id="tkFbOpen" onclick="tkToggleFeedback(true)"><i class="fa-solid fa-pen-to-square"></i> Edit review</button></div><p>${escHtml(tkFbReview.Text||'Photo review')}</p><div class="tk-existing-review-photos">${(tkFbReview.ImagesJSON||[]).map(u=>`<img src="${escAttr(displayImageUrl(u,180))}" alt="Your review photo" onclick="tieZoom('${escJs(u)}')">`).join('')}</div></div>` : `<button type="button" class="btn btn-feedback tk-fb-pulse" id="tkFbOpen" onclick="tkToggleFeedback(true)"><i class="fa-solid fa-star"></i> Give feedback</button>`}
        <div class="tk-fb hidden" id="tkFbBox">
          <div class="tk-fb-heading"><div><strong>${tkFbReview ? "Edit your feedback" : "Share your feedback"}</strong><p class="muted-text">You can update your comment, remove or replace photos, and add new ones. Up to 3 photos in total.</p></div><span class="tk-fb-edit-icon"><i class="fa-regular fa-pen-to-square"></i></span></div>
          <textarea id="tkReviewText" rows="4" maxlength="1000" placeholder="Write your feedback here…"></textarea>
          <div class="tk-fb-photo-label">Current photos</div><div id="tkReviewExistingPreview" class="tk-fb-thumbs"></div>
          <input id="tkReviewImages" class="slip-input" type="file" accept="image/jpeg,image/png,image/webp" multiple onchange="previewReviewImages()" />
          <input id="tkReviewReplaceImage" class="slip-input" type="file" accept="image/jpeg,image/png,image/webp" onchange="previewReplaceReviewImage()" />
          <label for="tkReviewImages" class="slip-drop" id="tkFbDrop"><span class="slip-drop-ico"><i class="fa-regular fa-image"></i></span><span class="slip-drop-txt"><b>Tap to add photos</b><small>JPG, PNG or WebP · up to 3 photos total</small></span></label>
          <div id="tkReviewPreview" class="tk-fb-thumbs"></div>
          <div class="tk-fb-sticky-actions"><span><i class="fa-solid fa-shield-halved"></i> Secure order review</span><div><button type="button" class="btn btn-outline btn-sm" onclick="tkToggleFeedback(false)">Cancel</button><button type="button" class="btn btn-primary btn-sm" id="tkFbSend" onclick="submitOrderReview('${escJs(o.OrderID)}')"><i class="fa-solid fa-floppy-disk"></i> ${tkFbReview ? "Save changes" : "Submit review"}</button></div></div>
        </div>
      </div>`
    : "";

  const actions = offlineMsg ? "" : checking && !o.editable
    ? `<p class="muted-text tk-lock" id="tkChecking"><i class="fa-solid fa-circle-notch fa-spin"></i> Checking for the latest update…</p>`
    : o.editable
    ? `<div class="tk-actions"><button class="btn btn-primary" onclick="trackStartEdit('${escJs(o.OrderID)}')"><i class="fa-solid fa-pen"></i> Change order</button><button class="btn btn-danger-outline" onclick="trackCancel('${escJs(o.OrderID)}')">Cancel order</button></div><p class="muted-text" style="margin-top:6px">You can change or cancel this order until we accept it.</p>`
    : `<p class="muted-text tk-lock"><i class="fa-solid fa-lock"></i> ${["Cancelled", "Declined"].includes(o.Status) ? "This order is closed." : "This order has been accepted, so it can no longer be changed here. Contact us if you need help."}</p>`;
  box.innerHTML = `
    <button class="btn btn-outline btn-sm" onclick="trackShowList()">&larr; All orders</button>
    <div class="tk-head"><div><strong style="font-size:18px">${escHtml(o.OrderID)}</strong><div class="muted-text">${escHtml(o.Date || "")}</div></div>${tkBadge(o.Status)}</div>
    ${deliveryReceipt}
    ${feedbackSection}
    ${offlineMsg ? `<div class="tk-offline">${escHtml(offlineMsg)}</div>` : ""}
    ${note ? `<p class="tk-note">${escHtml(note)}</p>` : ""}
    ${trackSteps(o.Status, o)}
    ${tracking}
    <div class="tk-sec"><strong>Items</strong>${items.map(i => `<div class="tk-row tk-item">${lineThumb(i)}<span class="tk-iname">${escHtml(i.name)} × ${Number(i.qty)}</span><b>${tkMoney(Number(i.price) * Number(i.qty))}</b></div>`).join("")}
      <div class="tk-row"><span>Items total</span><span>${tkMoney(itemsTotal)}</span></div>
      ${Number(o.Discount) > 0 ? `<div class="tk-row"><span>Voucher ${escHtml(o.CouponCode)}</span><span>− ${tkMoney(o.Discount)}</span></div>` : ""}
      <div class="tk-row"><span>Delivery (${escHtml(o.CourierName || "")})</span><span>${tkMoney(o.CourierFee)}</span></div>
      ${Number(o.KokoSurcharge) > 0 ? `<div class="tk-row"><span>Koko service charge</span><span>${tkMoney(o.KokoSurcharge)}</span></div>` : ""}
      <div class="tk-row tk-total"><span>Total</span><b>${tkMoney(o.Total)}</b></div>
      <div class="tk-row"><span>Payment</span><span>${escHtml(o.PaymentMethod)}</span></div>
      ${o.NearCity || o.CustDistrict || o.District ? `<div class="tk-row"><span>Deliver to</span><span>${escHtml([o.NearCity, o.CustDistrict || o.District].filter(Boolean).join(", "))}</span></div>` : ""}
      </div>
    ${actions}
    ${slip}
    <button class="btn btn-outline btn-sm" style="margin-top:14px" onclick="if(confirm('Remove this order from your tracking list? (The order itself is not deleted. You can add it again later using the Order ID.)'))removeMyOrder('${escJs(o.OrderID)}')"><i class="fa-regular fa-trash-can"></i> Remove order from tracking list</button>`;
}

async function markTrackReceived(orderId) {
  const input = document.getElementById("tkReceivePhone");
  const phone = (input && input.value || "").trim();
  const btn = document.getElementById("tkReceiveBtn");
  if (!phone) { notify("Enter the phone number used when placing this order."); input && input.focus(); return; }
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Verifying…'; }
  try {
    const r = await apiPost({action:"markOrderReceived", orderId, phone});
    addMyOrder(orderId, phone, r.order);
    trackCache[orderId] = r.order;
    await trackShowDetail(orderId, "Thank you. Your order has been marked as received.");
    tkToggleFeedback(true);                                  // open the feedback form straight away
  } catch(e) { notify(e.message); if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check"></i> Confirm order received'; } }
}
async function submitTrackFeedback(orderId) {
  const feedback = document.getElementById("tkFeedbackText")?.value || "";
  const phone = trackPhoneFor(orderId); if (!phone) return;
  try { await apiPost({action:"submitOrderFeedback", orderId, phone, feedback}); trackShowDetail(orderId, "Thank you for your feedback!"); }
  catch(e) { notify(e.message); }
}

function tkToggleFeedback(open) {
  const box = document.getElementById("tkFbBox"), btn = document.getElementById("tkFbOpen");
  if (!box) return;
  if (open) {
    tkFbFiles = [];
    tkFbExistingImages = (tkFbReview && Array.isArray(tkFbReview.ImagesJSON)) ? tkFbReview.ImagesJSON.slice() : [];
    tkFbRemovedImages = []; tkReplaceImageIndex = -1;
    const ta = document.getElementById("tkReviewText"); if (ta) ta.value = tkFbReview ? (tkFbReview.Text || "") : "";
    renderExistingReviewPreview(); renderReviewPreview();
  }
  box.classList.toggle("hidden", !open);
  if (btn) btn.classList.toggle("hidden", !!open);
  if (open) { box.scrollIntoView({ behavior: "smooth", block: "center" }); document.getElementById("tkReviewText")?.focus(); }
}
let tkFbFiles = [];
let tkFbExistingImages = [];
let tkFbRemovedImages = [];
let tkFbReview = null;
let tkReplaceImageIndex = -1;
function previewReviewImages() {
  const input = document.getElementById("tkReviewImages"), box = document.getElementById("tkReviewPreview"); if (!input || !box) return;
  const picked = [...input.files]; input.value = "";
  if (tkReplaceImageIndex >= 0 && picked.length) {
    const f = picked[0];
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { notify("Use JPG, PNG or WebP photos."); tkReplaceImageIndex = -1; return; }
    const old = tkFbExistingImages[tkReplaceImageIndex];
    if (old) { tkFbRemovedImages.push(old); tkFbExistingImages.splice(tkReplaceImageIndex, 1); }
    tkReplaceImageIndex = -1;
    tkFbFiles.push(f);
  } else {
    for (const f of picked) {
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { notify("Use JPG, PNG or WebP photos."); continue; }
      if (tkFbExistingImages.length + tkFbFiles.length >= 3) { notify("You can keep up to 3 photos in total."); break; }
      tkFbFiles.push(f);
    }
  }
  renderExistingReviewPreview(); renderReviewPreview();
}
function renderExistingReviewPreview() {
  const box = document.getElementById("tkReviewExistingPreview"); if (!box) return;
  box.innerHTML = tkFbExistingImages.map((u, i) => `<span class="tk-fb-thumb is-existing"><img src="${escAttr(displayImageUrl(u, 180))}" alt="Current review photo"><button type="button" class="tk-fb-remove" aria-label="Remove photo" title="Remove photo" onclick="removeExistingReviewImage(${i})">&times;</button><button type="button" class="tk-fb-replace" onclick="replaceExistingReviewImage(${i})">Replace</button></span>`).join("");
}
function renderReviewPreview() {
  const box = document.getElementById("tkReviewPreview"); if (!box) return;
  box.innerHTML = tkFbFiles.map((f, i) => `<span class="tk-fb-thumb"><img src="${escAttr(URL.createObjectURL(f))}" alt="New review photo"><button type="button" aria-label="Remove photo" onclick="removeReviewImage(${i})">&times;</button><small>New</small></span>`).join("");
}
function removeExistingReviewImage(i) { const u=tkFbExistingImages[i]; if(u)tkFbRemovedImages.push(u); tkFbExistingImages.splice(i,1); renderExistingReviewPreview(); }
function replaceExistingReviewImage(i) { tkReplaceImageIndex=i; const input=document.getElementById("tkReviewReplaceImage"); if(input)input.click(); }
function previewReplaceReviewImage() {
  const input=document.getElementById("tkReviewReplaceImage"), file=input&&input.files&&input.files[0];
  if(input)input.value="";
  if(!file) { tkReplaceImageIndex=-1; return; }
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)) { notify("Use JPG, PNG or WebP photos."); tkReplaceImageIndex=-1; return; }
  const index=tkReplaceImageIndex, old=tkFbExistingImages[index];
  if(old) { tkFbRemovedImages.push(old); tkFbExistingImages.splice(index,1); }
  else if(tkFbExistingImages.length+tkFbFiles.length>=3) { notify("You can keep up to 3 photos in total."); tkReplaceImageIndex=-1; return; }
  tkFbFiles.push(file); tkReplaceImageIndex=-1;
  renderExistingReviewPreview(); renderReviewPreview();
}
function removeReviewImage(i) { tkFbFiles.splice(i, 1); renderReviewPreview(); }
async function submitOrderReview(orderId) {
  const text = (document.getElementById("tkReviewText")?.value || "").trim(), files = tkFbFiles.slice();
  if (!text && !files.length && !tkFbExistingImages.length) return notify("Please write your feedback or keep at least one photo.");
  const phone = trackPhoneFor(orderId, "send your feedback"); if (!phone) return;
  const btn = document.getElementById("tkFbSend"); if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Sending…'; }
  try {
    const images = await Promise.all(files.map(async file => {
      const data = await TIE_IMG.compress(file, { maxSize: 1280, quality: 0.8, targetBytes: 350 * 1024 });   // review photos: small files = fast to upload and to show
      const mimeType = (data.match(/^data:([^;]+);/) || [])[1] || file.type;
      return { fileName: file.name, mimeType, data };
    }));
    const sr = await apiPost({ action: "submitOrderReview", orderId, phone, text, images, removeImages: tkFbRemovedImages.slice() });
    tkFbFiles = [];
    notify(tkFbReview ? "Your feedback changes were saved." : "Thank you! Your feedback was submitted.");
    const known = trackCache[orderId];
    trackShowDetail(orderId, "Your review has been saved.", known && sr && sr.review ? { order: known, review: sr.review } : undefined);   // reuse what we already have = instant
  } catch (e) {
    notify(e.message);
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> ' + (tkFbReview ? 'Save changes' : 'Submit review'); }
  }
}

async function uploadTrackingSlip(orderId) {
  const input = document.getElementById("trackSlipFile"), file = input?.files?.[0];
  if (!file || !orderId) return;
  const seq = ++slipUpSeq.track;
  setSlipState("track", "uploading", "Uploading…");
  try {
    const data = await TIE_IMG.compressSlip(file);          // image = auto-compress, PDF = max 5 MB
    const mimeType = (data.match(/^data:([^;]+);/) || [])[1] || file.type;
    await apiPost({ action: "uploadPaymentSlip", orderId, fileName: file.name, mimeType, data });
    if (seq !== slipUpSeq.track) return;
    setSlipState("track", "done", "Uploaded");
    notify("Payment slip uploaded.");
    setTimeout(() => { if (seq === slipUpSeq.track) trackShowDetail(orderId, "Slip uploaded. We will review it shortly."); }, 900);   // then the new slip image shows
  } catch (e) {
    if (seq !== slipUpSeq.track) return;
    setSlipState("track", "error", "Upload failed — tap to try again");
    notify(e.message);
  } finally {
    if (input && seq === slipUpSeq.track) input.value = "";
  }
}

// the phone number used for the order is needed to change / cancel it
function trackPhoneFor(id, purpose) {
  let ph = myOrderPhone(id);
  if (!ph) { ph = (window.prompt("To " + (purpose || "change or cancel this order") + ", enter the phone number you used when ordering:") || "").trim(); }
  return ph;
}

async function trackCancel(id) {
  if (!confirm("Cancel order " + id + "?")) return;
  const phone = trackPhoneFor(id); if (!phone) return;
  // open the tab now (inside the click) so the browser does not block the WhatsApp redirect later
  let waWin = null;
  try { waWin = window.open("", "_blank"); } catch (e) {}
  try {
    const r = await apiPost({ action: "customerCancelOrder", orderId: id, phone });
    addMyOrder(id, phone); trackCache[id] = r.order;
    trackShowDetail(id, "Your order has been cancelled.");
    const sellerWa = String(getConfigValue("WHATSAPP_NUMBER", "94771037673")).replace(/\D/g, "");
    const waUrl = `https://wa.me/${sellerWa}?text=${encodeURIComponent(`Hi, I have cancelled my order ${id}. Please confirm the cancellation. Thank you.`)}`;
    if (waWin && !waWin.closed) waWin.location.href = waUrl;
    else window.location.href = waUrl;
  } catch (e) {
    if (waWin && !waWin.closed) waWin.close();
    notify(e.message);
  }
}

// ---- change order ----
function trackNearHtml(prefix, district, selected) {
  return `<input id="${prefix}NearText" type="text" maxlength="60" placeholder="Your city / town" value="${escAttr(selected || "")}" />`;
}
function trackNearValue(prefix) { return (document.getElementById(prefix + "NearText")?.value || "").trim(); }
async function trackStartEdit(id) {
  const phone = trackPhoneFor(id); if (!phone) return;
  const box = tkBody(); box.innerHTML = '<p class="muted-text">Loading…</p>';
  try {
    const r = await apiPost({ action: "customerOrderDetail", orderId: id, phone });
    addMyOrder(id, phone);
    const o = r.order;
    if (!o.editable) return trackShowDetail(id, "This order was accepted just now, so it can no longer be changed.");
    trackEdit = { id, phone, orig: o, step: 1, lines: (o.items || []).map(i => ({ id: i.id, name: i.name, variant: i.variant || "", qty: Number(i.qty), price: Number(i.price) })) };
    trackRenderEdit();
  } catch (e) { notify(e.message); trackShowDetail(id); }
}

// remember whatever is typed / picked so a re-render (or step change) never loses it
function trackCaptureForm() {
  const t = trackEdit; if (!t) return;
  const g = id => document.getElementById(id);
  const f = t.form = t.form || {};
  if (g("tkName")) f.CustomerName = g("tkName").value;
  if (g("tkPhone")) f.Phone = g("tkPhone").value;
  if (g("tkPhone2")) f.Phone2 = g("tkPhone2").value;
  if (g("tkAddr")) f.Address = g("tkAddr").value;
  if (g("tkDistrict")) { f.DistrictChoice = g("tkDistrict").value; f.District = zoneForDistrict(f.DistrictChoice); f.CustDistrict = realDistrictOf(f.DistrictChoice); }
  if (g("tkNearText")) f.NearCity = trackNearValue("tk");
  const pm = document.querySelector('input[name="tkPay"]:checked'); if (pm) f.PaymentMethod = pm.value;
  const cr = document.querySelector('input[name="tkCourierSel"]:checked'); if (cr) f.CourierName = cr.value;
}

function trackLinesWeight() {
  return trackEdit.lines.reduce((w, l) => {
    const item = (storeData.items || []).find(i => i.ID === l.id);
    let wt = Number(item && item.Weight_g) || 350;
    if (item && l.variant) { const v = trackVariantsOf(item).find(x => x.name === l.variant); if (v && Number(v.weight)) wt = Number(v.weight); }
    return w + wt * l.qty;
  }, 0);
}

// courier cards (same look as checkout) - fee depends on the chosen area + payment method
function trackRenderCouriers() {
  const t = trackEdit, list = document.getElementById("tkCourierList"); if (!t || !list) return;
  trackCaptureForm();
  const district = t.form.District || "";
  const districtName = t.form.DistrictChoice || district;
  const pay = t.form.PaymentMethod || t.orig.PaymentMethod;
  if (!districtName) { list.innerHTML = '<p class="muted-text">Please select your district first.</p>'; return; }
  const rows = (storeData.courierPrices || []).filter(p => normKey(p.AreaName) === normKey(district) && parsePrice(p.Price1Kg) > 0 && isCourierOn(p.CourierName));
  if (!rows.length) { list.innerHTML = `<p class="muted-text" style="color:#dc2626;">Sorry, no courier company delivers to ${escHtml(districtName)} at the moment. Please choose another district.</p>`; return; }
  const weight = trackLinesWeight();
  const cur = t.form.CourierName ?? t.orig.CourierName;
  list.innerHTML = rows.map(cp => {
    const c = (storeData.couriers || []).find(x => normKey(x.Name) === normKey(cp.CourierName)) || { AdditionalCostKg: 100, COD_Fee: 0 };
    const extraKg = weight > 1000 ? Math.ceil((weight - 1000) / 1000) : 0;
    const fee = parsePrice(cp.Price1Kg) + extraKg * (Number(c.AdditionalCostKg) || 100) + (pay === "COD" ? (Number(c.COD_Fee) || 0) : 0);
    const on = normKey(cp.CourierName) === normKey(cur);
    return `<label class="courier-card" style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px;border:1px solid ${on ? "#059669" : "#e2e8f0"};border-radius:10px;margin-bottom:8px;cursor:pointer;background:#fff;">
      <span style="display:flex;align-items:center;gap:10px;"><input type="radio" name="tkCourierSel" value="${escAttr(cp.CourierName)}" ${on ? "checked" : ""} onchange="trackRenderCouriers()" /><strong style="white-space:nowrap;">${escHtml(cp.CourierName)}</strong></span>
      <span style="font-weight:700;color:#059669;font-size:16px;white-space:nowrap;">LKR ${fee.toLocaleString()}</span></label>`;
  }).join("");
}

function trackRenderEdit() {
  const t = trackEdit, o = t.orig, box = tkBody();
  const pickup = String(o.District) === "Store Pickup";
  const districtRows = getDeliveryDistricts();
  const f = t.form || {};
  const keepName = f.CustomerName ?? o.CustomerName;
  const keepPhone = f.Phone ?? o.Phone;
  const keepPhone2 = f.Phone2 ?? (o.Phone2 || "");
  const keepAddr = f.Address ?? o.Address;
  const keepChoice = f.DistrictChoice ?? districtChoiceFor(o.CustDistrict, o.District);
  const keepCustDist = f.CustDistrict ?? (o.CustDistrict || "");
  const nearSel = f.NearCity ?? o.NearCity;
  const keepPay = f.PaymentMethod ?? o.PaymentMethod;
  const total = t.lines.reduce((s, l) => s + l.price * l.qty, 0);
  const active = (storeData.items || []).filter(i => i.Active !== false);
  const koko = getConfigNumber("KOKO_SURCHARGE_PERCENT", 14);
  const payOpts = [["COD", "Cash on Delivery (COD)", "fa-money-bill-wave"], ["Bank Transfer", "Bank Transfer", "fa-building-columns"]];
  const payCard = (v, label, ic, wide, extra) => `<label class="radio-card ${wide ? "radio-card-wide" : ""}"><input type="radio" name="tkPay" value="${escAttr(v)}" ${keepPay === v ? "checked" : ""} onchange="trackRenderCouriers()" /><span><i class="fa-solid ${ic} payment-method-icon" aria-hidden="true"></i>${escHtml(label)}${extra || ""}</span></label>`;
  const head = `
    <button class="btn btn-outline btn-sm" onclick="trackShowDetail('${escJs(t.id)}')">&larr; Back</button>
    <div class="tk-head"><strong style="font-size:18px">Change ${escHtml(t.id)}</strong>${tkBadge(o.Status)}</div>`;

  if (t.step === 1) {
    box.innerHTML = head + `
    <div class="tk-sec"><strong>Items</strong>
      ${t.lines.map((l, i) => `<div class="tk-line">${lineThumb(l)}<div style="flex:1;min-width:0"><b>${escHtml(l.name)}</b><div class="muted-text">${tkMoney(l.price)} each</div></div>
        <div class="tk-qty"><button type="button" onclick="trackQty(${i},-1)">−</button><span>${l.qty}</span><button type="button" onclick="trackQty(${i},1)">+</button><button type="button" class="tk-x" title="Remove" onclick="trackRemoveLine(${i})"><i class="fa-solid fa-trash"></i></button></div></div>`).join("") || '<p class="muted-text">No items — add at least one.</p>'}
      <div class="tk-row tk-total"><span>Items total (approx.)</span><b>${tkMoney(total)}</b></div>
      <div class="tk-addline"><strong>Add an item</strong>
        <select id="tkNewItem" onchange="trackNewItemChanged()"><option value="">Choose item…</option>${active.map(i => `<option value="${escAttr(i.ID)}">${escHtml(i.Name)}</option>`).join("")}</select>
        <select id="tkNewVar" class="hidden"></select>
        <button type="button" class="btn btn-outline btn-sm" onclick="trackAddLine()">Add</button></div>
      <p class="muted-text" style="margin-top:6px">Final prices, delivery fee and voucher are re-calculated when you save.</p>
    </div>
    <button class="btn btn-primary w-full" onclick="trackEditNext()">Next</button>`;
    enhanceSelect(document.getElementById("tkNewItem"), { search: true, searchPlaceholder: "Search item..." });
    return;
  }

  if (t.step === 2) {
    // same order as checkout: Delivery area -> Payment method -> Courier company -> Coupon
    box.innerHTML = head + `
    <div class="tk-sec step-stack">
      ${pickup ? `<div class="tk-pickup-note"><b>Store Pickup</b><p class="muted-text">Customer will collect this order from the store.</p></div>
        <div class="form-group"><label>Payment Method</label><p><b>${escHtml(o.PaymentMethod === "COD" ? "Cash on Delivery (COD)" : o.PaymentMethod)}</b></p></div>` : `
      <div class="form-group"><label>Select Delivery District *</label>
        <select id="tkDistrict" onchange="trackRenderCouriers()"><option value="">-- Choose your district --</option>${districtRows.map(d => `<option value="${escAttr(d.Name)}" ${normKey(d.Name) === normKey(keepChoice) ? "selected" : ""}>${escHtml(d.Name)}</option>`).join("")}</select></div>
      <div class="form-group"><label>Payment Method *</label>
        <div class="radio-grid-2" style="grid-template-columns:1fr">
          ${payOpts.map(([v, l, ic]) => payCard(v, l, ic)).join("")}
          ${payCard("Koko", "Koko — Buy Now, Pay Later", "fa-wallet", false, ` <span class="koko-badge">+${koko}%</span>`)}
        </div></div>
      <div class="form-group"><label>Select Courier Company *</label><div id="tkCourierList" class="courier-options"></div></div>`}
      ${o.CouponCode ? `<div class="tk-coupon-note"><span>Coupon / Voucher</span><b>${escHtml(o.CouponCode)}</b>${Number(o.Discount) > 0 ? `<small>Discount: ${tkMoney(o.Discount)}</small>` : ""}</div>` : ""}
    </div>
    <button class="btn btn-outline w-full" style="margin-bottom:8px" onclick="trackEditBack()">Back to items</button>
    <button class="btn btn-primary w-full" onclick="trackEditNext()">Next: Enter Delivery Details</button>`;
    if (!pickup) { trackRenderCouriers(); enhanceSelect(document.getElementById("tkDistrict"), { search: true, searchPlaceholder: "Search district..." }); }
    return;
  }

  // step 3: same order as checkout - Name, Address, District, City, WhatsApp, Second phone, notice, confirm
  box.innerHTML = head + `
    <div class="tk-sec step-stack">
      <h4>Customer Delivery Details</h4>
      <input id="tkName" type="text" maxlength="120" placeholder="Full Name *" value="${escAttr(keepName)}" />
      ${pickup ? "" : `
      <input id="tkAddr" type="text" maxlength="400" placeholder="Full Delivery Address *" value="${escAttr(keepAddr)}" />
      <div id="tkNearWrap">${trackNearHtml("tk", keepCustDist, nearSel)}</div>`}
      <input id="tkPhone" type="tel" inputmode="tel" maxlength="20" placeholder="WhatsApp Number * (e.g. 0771234567)" value="${escAttr(keepPhone)}" />
      <input id="tkPhone2" type="tel" inputmode="tel" maxlength="20" placeholder="Second Phone Number (optional)" value="${escAttr(keepPhone2)}" />
      <div class="order-note">
        <p class="notice-en">Please note that all orders placed through Checkout will be verified before processing. Our team will contact you via a phone call or WhatsApp to confirm your order. Please answer the call or reply to our WhatsApp message to ensure your order is successfully confirmed.</p>
        <p class="notice-si" lang="si">Checkout හරහා ලබාදෙන සියලුම ඇණවුම් තහවුරු කිරීම සඳහා අප ඔබව දුරකථන ඇමතුමකින් හෝ WhatsApp මගින් සම්බන්ධ කරගනු ඇත. ඔබගේ ඇණවුම තහවුරු කර ගැනීමට එම ඇමතුමට පිළිතුරු ලබාදීම හෝ WhatsApp පණිවිඩයට ප්‍රතිචාර දැක්වීම අත්‍යවශ්‍ය වේ.</p>
      </div>
    </div>
    <button class="btn btn-outline w-full" style="margin-bottom:8px" onclick="trackEditBack()">Back</button>
    <button class="btn btn-whatsapp w-full btn-lg" id="tkSaveBtn" onclick="trackSaveEdit()"><i class="fa-brands fa-whatsapp"></i> Confirm Changes &amp; Send to WhatsApp</button>`;
}

function trackEditNext() {
  if (!trackEdit) return;
  if (trackEdit.step === 1) {
    if (!trackEdit.lines.length) return notify("Please add at least one item before continuing.");
    trackEdit.step = 2; trackRenderEdit(); return;
  }
  if (trackEdit.step === 2) {
    trackCaptureForm();
    if (String(trackEdit.orig.District) !== "Store Pickup") {
      if (!trackEdit.form.DistrictChoice) return notify("Please select your delivery district.");
      if (!trackEdit.form.District) return notify("Delivery to " + trackEdit.form.DistrictChoice + " is not available right now. Please choose another district.");
      if (!trackEdit.form.CourierName || !document.querySelector('input[name="tkCourierSel"]:checked')) return notify("Please select a courier company.");
    }
    trackEdit.step = 3; trackRenderEdit();
  }
}
function trackEditBack() {
  if (!trackEdit) return;
  trackCaptureForm();
  trackEdit.step = Math.max(1, trackEdit.step - 1); trackRenderEdit();
}
function trackQty(i, d) { const l = trackEdit.lines[i]; if (!l) return; l.qty = Math.max(1, Math.min(100, l.qty + d)); trackRenderEdit(); }
function trackRemoveLine(i) { trackEdit.lines.splice(i, 1); trackRenderEdit(); }
function trackVariantsOf(item) { let v = []; try { v = JSON.parse(item.SubVariants || "[]"); } catch (e) {} return v.filter(x => x.active !== false && Number(x.qty) > 0); }
function trackNewItemChanged() {
  const id = document.getElementById("tkNewItem").value, sel = document.getElementById("tkNewVar");
  const item = (storeData.items || []).find(i => i.ID === id);
  const vs = item ? trackVariantsOf(item) : [];
  sel.classList.toggle("hidden", !vs.length);
  sel.innerHTML = vs.map(v => `<option value="${escAttr(v.name)}">${escHtml(v.name)} — ${tkMoney(variantSale(item, v))}</option>`).join("");
  if (vs.length) enhanceSelect(sel, { search: false });
  const w = sel.closest(".ms"); if (w) w.classList.toggle("hidden", !vs.length);
}
function trackAddLine() {
  const id = document.getElementById("tkNewItem").value; if (!id) return notify("Choose an item first.");
  const item = (storeData.items || []).find(i => i.ID === id); if (!item) return;
  const vs = trackVariantsOf(item), varName = vs.length ? document.getElementById("tkNewVar").value : "";
  const v = vs.find(x => x.name === varName);
  if (!vs.length && Number(item.Stock) <= 0) return notify(item.Name + " is out of stock.");
  const price = v ? variantSale(item, v) : itemSale(item);
  const name = item.Name + (varName ? " (" + varName + ")" : "");
  const ex = trackEdit.lines.find(l => l.id === id && (l.variant || "") === varName);
  if (ex) ex.qty = Math.min(100, ex.qty + 1); else trackEdit.lines.push({ id, name, variant: varName, qty: 1, price });
  trackRenderEdit();
}

async function trackSaveEdit() {
  const t = trackEdit; if (!t) return;
  if (!t.lines.length) return notify("An order needs at least one item. To stop this order, use Cancel order.");
  trackCaptureForm();
  const f = t.form, pickup = String(t.orig.District) === "Store Pickup";
  const changes = { CustomerName: (f.CustomerName || "").trim(), Phone: normLkPhone(f.Phone || "", true),
    items: t.lines.map(l => ({ id: l.id, variant: l.variant, qty: l.qty })) };
  if (!pickup) {
    changes.CourierName = f.CourierName || t.orig.CourierName;
    changes.PaymentMethod = f.PaymentMethod || t.orig.PaymentMethod;
  }
  const p2raw = (f.Phone2 || "").trim();
  changes.Phone2 = p2raw ? normLkPhone(p2raw, false) : "";
  if (!changes.CustomerName) return notify("Name is required.");
  if (!changes.Phone) return notify("Please enter a valid WhatsApp number, e.g. 0771234567.");
  if (p2raw && !changes.Phone2) return notify("The second phone number is not valid. Fix it or leave it empty.");
  if (!pickup) {
    changes.Address = (f.Address || "").trim();
    changes.District = f.District;
    changes.CustDistrict = f.CustDistrict;
    changes.NearCity = (f.NearCity || "").trim();
    if (!changes.Address) return notify("Address is required.");
    if (!changes.CustDistrict) return notify("Please select your district.");
    if (!changes.NearCity) return notify("Please select / type your city.");
  }
  const btn = document.getElementById("tkSaveBtn"); const oldHtml = btn.innerHTML; btn.disabled = true; btn.textContent = "Saving…";
  try {
    const r = await apiPost({ action: "customerUpdateOrder", orderId: t.id, phone: t.phone, changes });
    addMyOrder(t.id, changes.Phone, r.order); trackCache[t.id] = r.order; trackEdit = null;
    trackSendChangeToWhatsApp(t.id, r.order, changes, pickup, r.note);
  } catch (e) { notify(e.message); btn.disabled = false; btn.innerHTML = oldHtml; }
}

// after a change is saved -> same flow as checkout: confirmation screen + WhatsApp message to the shop
function trackSendChangeToWhatsApp(id, ord, ch, pickup, note) {
  const sellerWa = String(getConfigValue("WHATSAPP_NUMBER", "94771037673")).replace(/\D/g, "");
  const lines = ord.items || [];
  const itemsTotal = lines.reduce((s, i) => s + Number(i.price) * Number(i.qty), 0);
  const itemLines = lines.map((i, n) => `${n + 1}. ${i.name} x${i.qty} - LKR ${(Number(i.price) * Number(i.qty)).toLocaleString()}`).join("\n");
  const pay = ord.PaymentMethod === "COD" ? "Cash on Delivery (COD)" : ord.PaymentMethod;
  const orderLink = `${window.location.origin}${window.location.pathname}?trackOrder=${encodeURIComponent(id)}`;
  const msg =
`✏️ *ORDER UPDATED*

Hi, I changed my order *${id}*.

*Items:*
${itemLines}

💰 *ORDER SUMMARY*
Items Total: LKR ${itemsTotal.toLocaleString()}${Number(ord.Discount) > 0 ? `\nDiscount (${ord.CouponCode}): - LKR ${Number(ord.Discount).toLocaleString()}` : ""}${pickup ? "" : `\nDelivery Fee: LKR ${Number(ord.CourierFee).toLocaleString()}`}${Number(ord.KokoSurcharge) > 0 ? `\nService Charge: LKR ${Number(ord.KokoSurcharge).toLocaleString()}` : ""}
*GRAND TOTAL: LKR ${Number(ord.Total).toLocaleString()}*

💳 *PAYMENT METHOD:* ${pay}
🚚 *Courier:* ${pickup ? "Store Pickup" : (ord.CourierName || "To be confirmed")}
${pickup ? "" : `📍 *Address:* ${ch.Address}, ${ch.NearCity}, ${ch.CustDistrict}\n`}📞 *WhatsApp:* ${ch.Phone}${ch.Phone2 ? ` / ${ch.Phone2}` : ""}

🔗 *Order link (check, change or cancel your order until we accept it):* ${orderLink}`;
  const waUrl = `https://wa.me/${sellerWa}?text=${encodeURIComponent(msg)}`;
  tkBody().innerHTML = `
    <div class="order-sent-banner"><i class="fa-solid fa-circle-check"></i><div><strong>Order ${escHtml(id)} updated</strong><p class="muted-text">${escHtml(note || "Your changes are saved. Please send the message to our WhatsApp so we can confirm them.")}</p></div></div>
    <a class="btn btn-whatsapp btn-lg w-full" href="${waUrl}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> Continue to WhatsApp</a>
    <button class="btn btn-outline w-full" style="margin-top:8px" onclick="trackShowDetail('${escJs(id)}')">View my order</button>`;
  try { window.open(waUrl, "_blank"); } catch (e) {}   // if the browser blocks the pop-up, the button above still works
}


// ==================== ADMIN PANEL ====================
function showAdminDashboard() {
  document.getElementById("adminLoginBox").classList.add("hidden");
  document.getElementById("adminDashboard").classList.remove("hidden");
  renderAdminAll();
}

async function loginAdmin() {
  const pass = document.getElementById("adminPassInput").value;

  if (USE_SHEETS) {
    // Password එක check වෙන්නේ server (Apps Script) එකේ. app.js එකේ password එකක් නැහැ.
    try {
      await apiPost({ action: "adminLogin", password: pass });
    } catch (e) {
      notify(e.message);
      return;
    }
    adminPassword = pass;
    sessionStorage.setItem("tie_admin_pw", pass);
    await loadAllData();                    // cost එක්ක items + orders load කරනවා
    if (!adminDataReady) return notify("Could not load admin data from Google Sheet.");
    showAdminDashboard();
    return;
  }

  notify("config.js file eke API URL eka (TIE_API_URL) තාම දාලා නැහැ.");
}

async function exitAdmin() {
  if (USE_SHEETS) {
    const r = await flushSheetSync();
    if (!r.ok && !confirm("Some changes were not saved to Google Sheet (" + r.error + "). Exit anyway?")) return;
    // Admin data (cost, orders) මේ device එකේ ඉතුරු වෙන්න දෙන්නේ නැහැ
    sessionStorage.removeItem("tie_admin_pw");
    localStorage.removeItem(CACHE_KEY);
    adminPassword = "";
    adminDataReady = false;
    window.location.hash = "";
    window.location.reload();
  } else {
    showStorefront();
  }
}

function switchAdminTab(tabId, btnEl) {
  document.querySelectorAll(".admin-panel").forEach(p => p.classList.add("hidden"));
  const target = document.getElementById(tabId);
  if (target) target.classList.remove("hidden");
  if (tabId === "itemsTab") closeItemEditorPage();
  document.querySelectorAll(".admin-tab-btn").forEach(b => b.classList.remove("active"));
  if (btnEl) btnEl.classList.add("active");
}

function renderAdminAll() {
  renderAdminCoupons();
  renderAdminOrders();
  renderAdminItems();
  renderAdminCourierPricesMatrix();
  renderAdminCouriers();
  renderCourierPerformance();
  renderIncomeAnalytics();
}

const ORDER_STATUSES = ["Declined", "Cancelled", "New Order", "Order Accept", "Ready", "Hand over to courier", "Delivered", "Delivery Failed"];
let openOrderIds = new Set();

function statusClass(s) {
  return (s === "Declined" || s === "Cancelled") ? "declined" : (s === "Delivery Failed" ? "failed" : "");
}

// Sri Lankan style numbers (077...) -> international digits (9477...) for wa.me
function toWaNumber(num) {
  let d = String(num || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "94" + d.slice(1);
  else if (d.length === 9) d = "94" + d;
  return d.length >= 9 ? d : "";
}

function waLinkHtml(num) {
  const d = toWaNumber(num);
  return d ? `<a class="ord-wa-link" href="https://wa.me/${d}" target="_blank" rel="noopener" onclick="event.stopPropagation()">wa.me/${d}</a>` : (num || "-");
}

// Income rules:
//  Declined        -> nothing is counted
//  Delivery Failed -> no income, only Delivery Fee + Additional Cost (loss)
//  other           -> Revenue - Items Cost - Additional Cost
function orderCosts(o) {
  let items = [];
  try { items = JSON.parse(o.ItemsJSON || "[]"); } catch (e) {}
  const rawItemsCost = items.reduce((s, i) => s + (Number(i.cost) || 0) * (Number(i.qty) || 1), 0);
  const rawExtra = Number(o.AdditionalCost) || 0;
  const fee = Number(o.CourierFee) || 0;
  const total = Number(o.Total) || 0;            // customer ගෙවපු මුළු මුදල
  const kokoFee = Number(o.KokoFee) || 0;        // Koko අඩු කරන මුදල (ඔයාට ලැබෙන්නේ total - kokoFee)

  if (o.Status === "Declined" || o.Status === "Cancelled") {
    return { items, mode: "declined", paid: 0, kokoFee: 0, revenue: 0, itemsCost: 0, deliveryFee: 0, extra: 0, profit: 0, rawExtra };
  }
  if (o.Status === "Delivery Failed") {
    return { items, mode: "failed", paid: 0, kokoFee: 0, revenue: 0, itemsCost: 0, deliveryFee: fee, extra: rawExtra, profit: -(fee + rawExtra), rawExtra };
  }
  const revenue = total - kokoFee;
  return { items, mode: "normal", paid: total, kokoFee, revenue, itemsCost: rawItemsCost, deliveryFee: 0, extra: rawExtra, profit: revenue - rawItemsCost - rawExtra, rawExtra };
}

function toggleOrderCard(orderId) {
  if (openOrderIds.has(orderId)) openOrderIds.delete(orderId);
  else openOrderIds.add(orderId);
  renderAdminOrders();
}

function renderAdminOrders() {
  const list = document.getElementById("adminOrdersList");
  if (!list) return;
  const filterEl = document.getElementById("adminOrderFilter");
  const filter = filterEl ? filterEl.value : "All";

  const orders = (storeData.orders || []).slice().reverse()
    .filter(o => filter === "All" || o.Status === filter);

  list.innerHTML = orders.map(o => {
    const c = orderCosts(o);
    const open = openOrderIds.has(o.OrderID);
    const pay = o.PaymentMethod || "COD";
    const itemsHtml = c.items.map(i =>
      `<div>• ${i.name} x${i.qty} (Sell: LKR ${Number(i.price).toLocaleString()} | Cost: LKR ${Number(i.cost || 0).toLocaleString()})</div>`
    ).join("") || '<div class="muted-text">No item details</div>';
    const key = o.OrderID;

    return `
    <div class="ord-card ${open ? "open" : ""}">
      <div class="ord-head" onclick="toggleOrderCard('${key}')">
        <div><strong>${o.OrderID}</strong> — ${o.CustomerName} <span class="muted-text">(${o.WhatsApp || o.Phone})</span></div>
        <div class="ord-right">
          <span>Revenue: <strong>LKR ${c.revenue.toLocaleString()}</strong></span>
          <span class="status-badge ${statusClass(o.Status)}">${o.Status}</span>
          <i class="fa-solid fa-chevron-down chev"></i>
        </div>
      </div>
      <div class="ord-body">
        <div class="ord-info">
          <div>
            <div><strong>Address:</strong> ${o.Address}${o.District ? ", " + o.District : ""}</div>
            <div>${(!o.WhatsApp || o.WhatsApp === o.Phone)
              ? `<strong>Phone / WhatsApp:</strong> ${o.Phone} | ${waLinkHtml(o.Phone)}`
              : `<strong>Phone:</strong> ${o.Phone} | <strong>WhatsApp:</strong> ${waLinkHtml(o.WhatsApp)}`}</div>
            <div><strong>Payment:</strong> ${pay} | <strong>Courier:</strong> ${o.CourierName}</div>
            ${Number(o.Discount) > 0 ? `<div><strong>Voucher:</strong> ${o.CouponCode} (- LKR ${Number(o.Discount).toLocaleString()})</div>` : ""}
            ${Number(o.KokoSurcharge) > 0 ? `<div><strong>Koko service charge:</strong> + LKR ${Number(o.KokoSurcharge).toLocaleString()}</div>` : ""}
            <div class="muted-text">${o.Date || ""}</div>
          </div>
          <div>
            <div><strong>Items Ordered:</strong></div>
            ${itemsHtml}
          </div>
        </div>

        ${c.mode === "declined" ? `<div class="ord-note declined"><strong>Order Declined</strong> &mdash; this order is not counted in income.</div>` : ""}
        ${c.mode === "failed" ? `<div class="ord-note"><strong>Delivery Failed</strong> &mdash; no income from this order. Only Delivery Fee + Additional Cost is counted as a cost.</div>` : ""}
        <div class="ord-profit">
          ${c.mode === "normal" && c.kokoFee ? `
            <div class="row"><span>Customer Paid (Koko):</span><span>LKR ${c.paid.toLocaleString()}</span></div>
            <div class="row"><span>Koko Fee (${Math.round(c.kokoFee / c.paid * 100)}%):</span><span class="neg">- LKR ${c.kokoFee.toLocaleString()}</span></div>
            <div class="row"><span>Order Revenue (received after Koko fee):</span><strong>LKR ${c.revenue.toLocaleString()}</strong></div>`
          : `<div class="row"><span>Order Revenue (Income):</span><strong>LKR ${c.revenue.toLocaleString()}</strong></div>`}
          ${c.mode === "normal" ? `<div class="row"><span>Total Items Cost:</span><span class="neg">- LKR ${c.itemsCost.toLocaleString()}</span></div>` : ""}
          ${c.mode === "failed" ? `<div class="row"><span>Delivery Fee:</span><span class="neg">- LKR ${c.deliveryFee.toLocaleString()}</span></div>` : ""}
          ${c.mode !== "declined" && c.extra ? `<div class="row"><span>Additional Cost:</span><span class="neg">- LKR ${c.extra.toLocaleString()}</span></div>` : ""}
          <div class="row net"><span>${c.profit < 0 ? "Net Loss from Order:" : "Net Profit from Order:"}</span><span class="${c.profit < 0 ? "neg" : ""}">LKR ${c.profit.toLocaleString()}</span></div>
        </div>

        <div class="ord-edit">
          <div>
            <label class="muted-text">Order Status</label>
            <select id="ord-status-${key}">
              ${ORDER_STATUSES.map(s => `<option value="${s}" ${o.Status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="muted-text">Additional Cost (LKR)</label>
            <input id="ord-extra-${key}" type="number" min="0" value="${Number(o.AdditionalCost) || 0}" />
          </div>
          <div>
            <label class="muted-text">Tracking Number</label>
            <input id="ord-track-${key}" type="text" value="${(o.TrackingNumber || "").replace(/"/g, "&quot;")}" placeholder="Tracking number" />
          </div>
        </div>
        <div class="ord-actions">
          <button onclick="deleteOrder('${key}')" class="btn btn-danger-soft btn-sm">Delete Order</button>
          <button onclick="updateOrder('${key}')" class="btn btn-primary btn-sm">Update Order</button>
        </div>
      </div>
    </div>`;
  }).join("") || `<p class="muted-text">No orders found.</p>`;
}

async function updateOrder(orderId) {
  const o = (storeData.orders || []).find(x => x.OrderID === orderId);
  if (!o) return;
  const fields = {
    Status: document.getElementById(`ord-status-${orderId}`).value,
    AdditionalCost: Number(document.getElementById(`ord-extra-${orderId}`).value) || 0,
    TrackingNumber: document.getElementById(`ord-track-${orderId}`).value.trim()
  };
  if (!(await persistOrder({ action: "updateOrder", orderId, fields }))) return;
  Object.assign(o, fields);
  saveLocalCache(false);
  renderAdminOrders();
  renderIncomeAnalytics();
}

async function setOrderAdditionalCost(orderId, val) {
  const o = (storeData.orders || []).find(x => x.OrderID === orderId);
  if (!o) return;
  const fields = { AdditionalCost: Math.max(0, Number(val) || 0) };
  if (!(await persistOrder({ action: "updateOrder", orderId, fields }))) return;
  Object.assign(o, fields);
  saveLocalCache(false);
  renderAdminOrders();
  renderIncomeAnalytics();
}

async function deleteOrder(orderId) {
  if (!confirm(`Delete order ${orderId}?`)) return;
  if (!(await persistOrder({ action: "deleteOrder", orderId }))) return;
  storeData.orders = (storeData.orders || []).filter(x => x.OrderID !== orderId);
  openOrderIds.delete(orderId);
  saveLocalCache(false);
  renderAdminOrders();
  renderIncomeAnalytics();
}

// ITEMS MANAGE & VARIANTS WITH WEIGHT & EDITING
function renderAdminItems() {
  const tbody = document.getElementById("adminItemsTable");
  if (!tbody) return;
  tbody.innerHTML = storeData.items.map((i, idx) => {
    let subVars = [];
    try { subVars = JSON.parse(i.SubVariants || "[]"); } catch(e){}
    let priceText = `LKR ${Number(i.Price).toLocaleString()}`;
    let stockText = i.Stock;
    if (subVars.length) {
      const ps = subVars.map(v => Number(v.price));
      const mn = Math.min(...ps), mx = Math.max(...ps);
      priceText = mn === mx ? `LKR ${mn.toLocaleString()}` : `LKR ${mn.toLocaleString()} - ${mx.toLocaleString()}`;
      stockText = subVars.reduce((s, v) => s + (Number(v.qty) || 0), 0);
    }
    return `
      <tr>
        <td><img src="${(i.Images && i.Images[0]) || i.ImageURL || ''}" style="width:40px;height:40px;object-fit:cover;border-radius:6px;" /></td>
        <td><strong>${i.Name}</strong></td>
        <td>${i.Category}</td>
        <td>${subVars.map(v => `${v.name} (LKR ${v.price}, ${v.weight || 350}g)`).join(", ") || 'Standard'}</td>
        <td>${priceText}</td>
        <td>${stockText}</td>
        <td>
          <button onclick="openItemEditorPage(${idx})" class="btn btn-primary btn-sm">Edit</button>
          <button onclick="storeData.items.splice(${idx},1); saveLocalCache(); renderAdminItems();" class="btn btn-danger-soft btn-sm">Delete</button>
        </td>
      </tr>
    `;
  }).join("");
}

function openItemEditorPage(idx) {
  const invView = document.getElementById("itemsInventoryView");
  const editorPage = document.getElementById("itemEditorPage");
  if (invView) invView.classList.add("hidden");
  if (editorPage) editorPage.classList.remove("hidden");
  
  const idxInput = document.getElementById("editorItemIndex");
  if (idxInput) idxInput.value = idx;

  editingVariantIndex = -1;
  editorVariantImage = "";
  renderVariantImagePreview();
  const addVarBtnTxt = document.getElementById("addVariantBtnText");
  if (addVarBtnTxt) addVarBtnTxt.innerText = "Add Variant";
  ["edSubVarName", "edSubVarPrice", "edSubVarCost"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
  const svs = document.getElementById("edSubVarStock"); if (svs) svs.value = "10";
  const svw = document.getElementById("edSubVarWeight"); if (svw) svw.value = "350";
  const svf = document.getElementById("edSubVarImageFile"); if (svf) svf.value = "";

  if (idx === -1) {
    const titleEl = document.getElementById("itemEditorTitle");
    if (titleEl) titleEl.innerText = "Add New Item";
    document.getElementById("edItmName").value = "";
    document.getElementById("edItmCategory").value = "";
    document.getElementById("edItmBasePrice").value = "";
    document.getElementById("edItmCost").value = "";
    document.getElementById("edItmWeight").value = "350";
    document.getElementById("edItmStock").value = "20";
    document.getElementById("edItmDescription").value = "";
    if (document.getElementById("edItmWarranty")) document.getElementById("edItmWarranty").value = "";
    editorPhotosList = [];
    editorVariantsList = [];
  } else {
    const item = storeData.items[idx];
    const titleEl = document.getElementById("itemEditorTitle");
    if (titleEl) titleEl.innerText = `Edit: ${item.Name}`;
    document.getElementById("edItmName").value = item.Name || "";
    document.getElementById("edItmCategory").value = item.Category || "";
    document.getElementById("edItmBasePrice").value = item.Price || 0;
    document.getElementById("edItmCost").value = item.Cost || 0;
    document.getElementById("edItmWeight").value = item.Weight_g || 350;
    document.getElementById("edItmStock").value = item.Stock || 10;
    document.getElementById("edItmDescription").value = item.Description || "";
    if (document.getElementById("edItmWarranty")) document.getElementById("edItmWarranty").value = item.Warranty || "";
    editorPhotosList = (item.Images || (item.ImageURL ? [item.ImageURL] : [])).slice();
    try { editorVariantsList = JSON.parse(item.SubVariants || "[]"); } catch(e){ editorVariantsList = []; }
  }
  renderEditorPhotosGrid();
  renderEditorVariantsList();
}

function closeItemEditorPage() {
  const invView = document.getElementById("itemsInventoryView");
  const editorPage = document.getElementById("itemEditorPage");
  if (editorPage) editorPage.classList.add("hidden");
  if (invView) invView.classList.remove("hidden");
}

async function handleEditorMultiPhotos(input) {
  if (input.files) {
    for (let file of input.files) {
      try { editorPhotosList.push(await toBase64(file)); } catch (e) { notify(e.message); }
    }
    renderEditorPhotosGrid();
  }
}

function renderEditorPhotosGrid() {
  const grid = document.getElementById("editorPhotosPreviewGrid");
  if (!grid) return;
  grid.innerHTML = editorPhotosList.map((src, i) => `
    <div style="position:relative;">
      <img src="${src}" style="width:70px;height:70px;object-fit:cover;border-radius:8px;border:1px solid #ccc;" />
      <button type="button" onclick="editorPhotosList.splice(${i},1); renderEditorPhotosGrid();" style="position:absolute; top:-6px; right:-6px; background:#dc2626; color:#fff; border:none; border-radius:50%; width:20px; height:20px; font-size:11px; cursor:pointer;">&times;</button>
    </div>
  `).join("") || `<p class="muted-text">No photos uploaded yet.</p>`;
}

async function handleVariantImageChosen(input) {
  if (input.files && input.files[0]) {
    try { editorVariantImage = await toBase64(input.files[0]); } catch (e) { return notify(e.message); }
    renderVariantImagePreview();
  }
}

function clearVariantImage() {
  editorVariantImage = "";
  const f = document.getElementById("edSubVarImageFile");
  if (f) f.value = "";
  renderVariantImagePreview();
}

// Shows the variant image exactly like the gallery photos (thumbnail + red x)
function renderVariantImagePreview() {
  const box = document.getElementById("edSubVarImagePreview");
  if (!box) return;
  box.innerHTML = editorVariantImage ? `
    <div class="thumb-wrap">
      <img src="${editorVariantImage}" alt="Variant image" />
      <button type="button" class="thumb-x" onclick="clearVariantImage()" title="Remove image">&times;</button>
    </div>
  ` : "";
}

function addEditorVariantRow() {
  const name = document.getElementById("edSubVarName").value.trim();
  const price = Number(document.getElementById("edSubVarPrice").value) || 0;
  const cost = Number(document.getElementById("edSubVarCost").value) || 0;
  const qty = Number(document.getElementById("edSubVarStock").value) || 10;
  const weight = Number(document.getElementById("edSubVarWeight").value) || 350;

  if (!name || !price) return notify("Enter Variant Name and Price.");

  const newVariantData = { name, price, cost, qty, weight, image: editorVariantImage || "" };

  if (editingVariantIndex === -1) {
    editorVariantsList.push(newVariantData);
  } else {
    editorVariantsList[editingVariantIndex] = newVariantData;
    editingVariantIndex = -1;
  }

  const addVarBtn = document.getElementById("addVariantBtnText");
  if (addVarBtn) addVarBtn.innerText = "Add Variant";

  document.getElementById("edSubVarName").value = "";
  document.getElementById("edSubVarPrice").value = "";
  document.getElementById("edSubVarCost").value = "";
  document.getElementById("edSubVarStock").value = "10";
  const wInput = document.getElementById("edSubVarWeight");
  if (wInput) wInput.value = "350";
  clearVariantImage();
  renderEditorVariantsList();
}

function editVariantRow(idx) {
  const v = editorVariantsList[idx];
  if (!v) return;
  editingVariantIndex = idx;
  document.getElementById("edSubVarName").value = v.name || "";
  document.getElementById("edSubVarPrice").value = v.price || "";
  document.getElementById("edSubVarCost").value = v.cost || "";
  document.getElementById("edSubVarStock").value = v.qty || 10;
  const wInput = document.getElementById("edSubVarWeight");
  if (wInput) wInput.value = v.weight || 350;

  // show the existing variant image as a thumbnail with a red x (like the gallery)
  const f = document.getElementById("edSubVarImageFile");
  if (f) f.value = "";
  editorVariantImage = v.image || "";
  renderVariantImagePreview();

  const addVarBtn = document.getElementById("addVariantBtnText");
  if (addVarBtn) addVarBtn.innerText = "Update Variant";
  document.getElementById("edSubVarName").scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderEditorVariantsList() {
  const list = document.getElementById("editorVariantsList");
  if (!list) return;
  list.innerHTML = editorVariantsList.map((v, i) => `
    <div style="display:flex; justify-content:space-between; align-items:center; background:#fff; padding:10px; border-radius:8px; border:1px solid #e2e8f0; margin-bottom:6px;">
      <div style="display:flex; align-items:center; gap:10px;">
        ${v.image ? `<img src="${v.image}" style="width:40px;height:40px;object-fit:cover;border-radius:6px;" />` : ''}
        <div>
          <strong>${v.name}</strong>
          <div class="muted-text">Price: LKR ${v.price} | Qty: ${v.qty} | Weight: ${v.weight || 350}g</div>
        </div>
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" onclick="editVariantRow(${i})" class="btn btn-outline btn-sm">Edit</button>
        <button type="button" onclick="editorVariantsList.splice(${i},1); renderEditorVariantsList();" class="btn btn-danger-soft btn-sm">Remove</button></span>
      </div>
    </div>
  `).join("") || `<p class="muted-text">No variants added yet.</p>`;
  toggleBaseFields();
}

// Price / Cost / Weight / Stock are asked ONLY when the item has no variants
function toggleBaseFields() {
  const hasVariants = editorVariantsList.length > 0;
  const fields = document.getElementById("edNoVariantFields");
  const note = document.getElementById("edVariantPricingNote");
  if (fields) fields.classList.toggle("hidden", hasVariants);
  if (note) note.classList.toggle("hidden", !hasVariants);
}

// full-screen "saving" animation (stays until the save has really finished)
function tieSaving(on, text) {
  let o = document.getElementById("tieSavingOv");
  if (!on) { if (o) o.remove(); return; }
  if (!o) { o = document.createElement("div"); o.id = "tieSavingOv"; o.innerHTML = '<div class="tie-sv"><span class="tie-sv-ring"></span><b></b><i class="tie-sv-bar"><u></u></i></div>'; document.body.appendChild(o); }
  o.querySelector("b").textContent = text || "Saving…";
}

async function saveItemFromEditorPage() {
  const idx = Number(document.getElementById("editorItemIndex").value);
  const name = document.getElementById("edItmName").value.trim();
  const category = document.getElementById("edItmCategory").value.trim();
  let price = Number(document.getElementById("edItmBasePrice").value) || 0;
  let cost = Number(document.getElementById("edItmCost").value) || 0;
  let weight = Number(document.getElementById("edItmWeight").value) || 350;
  let stock = Number(document.getElementById("edItmStock").value) || 10;
  const description = document.getElementById("edItmDescription").value.trim();
  const warranty = (document.getElementById("edItmWarranty")?.value || "").trim();

  if (!name) return notify("Enter Item Name.");

  if (editorVariantsList.length > 0) {
    // Item has variants -> price / cost / weight / stock come from the variants
    const cheapest = editorVariantsList.reduce((m, v) => (Number(v.price) < Number(m.price) ? v : m), editorVariantsList[0]);
    price = Number(cheapest.price) || 0;
    cost = Number(cheapest.cost) || 0;
    weight = Number(cheapest.weight) || 350;
    stock = editorVariantsList.reduce((s, v) => s + (Number(v.qty) || 0), 0);
  } else if (!price) {
    return notify("Enter Base Price (or add at least one variant).");
  }

  const newItem = {
    ID: idx === -1 ? "ITM-" + Date.now() : storeData.items[idx].ID,
    Name: name,
    Category: category,
    Price: price,
    Cost: cost,
    Weight_g: weight,
    Stock: stock,
    Description: description,
    Warranty: warranty,
    ImageURL: editorPhotosList[0] || sampleImg("🛍️", "#64748b", "#94a3b8", "No Photo"),
    Images: editorPhotosList,
    SubVariants: JSON.stringify(editorVariantsList)
  };

  if (window.__itemSaving) return;
  window.__itemSaving = true; tieSaving(true, "Saving item…");
  try {
    if (idx === -1) storeData.items.push(newItem);
    else storeData.items[idx] = newItem;

    saveLocalCache();                 // (Sheets mode: ටික වේලාවකින් Sheet එකට යනවා)
    closeItemEditorPage();
    renderAdminItems();
    renderProducts();

    if (USE_SHEETS) {
      // Photos Google Drive එකට upload වෙනකම් ටිකක් ඉන්නවා
      const r = await flushSheetSync();
      if (!r.ok) return notify("Item saved on this device, but NOT saved to Google Sheet:\n" + r.error + "\nIt will retry when you make the next change.");
    }
    notify("Item saved successfully!");
  } catch (e) { notify("Could not save the item: " + (e && e.message || e)); }
  finally { window.__itemSaving = false; tieSaving(false); }
}

// ==================== MANAGE COURIER PRICES & POSITION REORDERING ====================
function addNewAreaWithPosition() {
  const posInput = document.getElementById("newAreaPosition");
  const nameInput = document.getElementById("newAreaName");
  const pos = Number(posInput.value) || 1;
  const name = nameInput.value.trim();

  if (!name) return notify("Enter Area Name.");

  if (!storeData.areas) storeData.areas = [];

  // Intelligent Position Reordering:
  // If we set an area to position P, any existing area at position >= P gets its position incremented by 1!
  storeData.areas.forEach(a => {
    if (Number(a.Position) >= pos && a.Name.toLowerCase() !== name.toLowerCase()) {
      a.Position = Number(a.Position) + 1;
    }
  });

  let existing = storeData.areas.find(a => a.Name.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.Position = pos;
  } else {
    storeData.areas.push({ Position: pos, Name: name, Active: true });
  }

  // Sort areas by position
  storeData.areas.sort((a, b) => (Number(a.Position) || 99) - (Number(b.Position) || 99));

  posInput.value = "";
  nameInput.value = "";
  saveLocalCache();
  renderAdminCourierPricesMatrix();
  notify(`Area '${name}' added at Position ${pos}! Other areas have been adjusted.`);
}

function editAreaPositionPrompt(oldName, oldPos) {
  const newName = prompt("Edit Area Name:", oldName);
  if (newName === null) return;
  const newPosStr = prompt("Edit Position Number:", oldPos);
  if (newPosStr === null) return;
  const newPos = Number(newPosStr) || 1;

  if (!newName.trim()) return notify("Area name cannot be empty.");

  // Reorder positions
  storeData.areas.forEach(a => {
    if (Number(a.Position) >= newPos && a.Name.toLowerCase() !== oldName.toLowerCase()) {
      a.Position = Number(a.Position) + 1;
    }
  });

  let areaObj = storeData.areas.find(a => a.Name.toLowerCase() === oldName.toLowerCase());
  if (areaObj) {
    areaObj.Name = newName.trim();
    areaObj.Position = newPos;
  }

  // Update courierPrices area names if changed
  if (oldName !== newName.trim()) {
    (storeData.courierPrices || []).forEach(p => {
      if (p.AreaName === oldName) p.AreaName = newName.trim();
    });
  }

  storeData.areas.sort((a, b) => (Number(a.Position) || 99) - (Number(b.Position) || 99));
  saveLocalCache();
  renderAdminCourierPricesMatrix();
  notify("Area updated successfully!");
}

function renderAdminCourierPricesMatrix() {
  const container = document.getElementById("adminCourierMatrixContainer");
  if (!container) return;

  const areas = (storeData.areas || []).slice().sort((a, b) => (Number(a.Position) || 99) - (Number(b.Position) || 99));
  const couriers = storeData.couriers || [];

  if (!areas.length || !couriers.length) {
    container.innerHTML = `<p class="muted-text">Please add delivery areas and courier companies first.</p>`;
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Pos</th>
            <th>Area Name</th>
            ${couriers.map(c => `<th>${c.Name} (1st KG LKR)</th>`).join("")}
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${areas.map((area, aIdx) => `
            <tr>
              <td><strong>${area.Position || (aIdx + 1)}</strong></td>
              <td><strong>${area.Name}</strong></td>
              ${couriers.map(c => {
                let found = (storeData.courierPrices || []).find(p => normKey(p.AreaName) === normKey(area.Name) && normKey(p.CourierName) === normKey(c.Name));
                let priceVal = found ? parsePrice(found.Price1Kg) : 0;
                return `
                  <td>
                    <input type="number" value="${priceVal}" onchange="updateMatrixCellPrice('${area.Name}', '${c.Name}', this.value)" style="width:110px; padding:6px; border:1px solid #cbd5e1; border-radius:6px;" title="Set 0 if courier doesn't deliver here (parcel aran yanne naha)" />
                  </td>
                `;
              }).join("")}
              <td>
                <button onclick="editAreaPositionPrompt('${area.Name}', ${area.Position || (aIdx + 1)})" class="btn btn-outline btn-sm" style="margin-right:4px;">Edit</button>
                <button onclick="removeAreaByName('${area.Name}')" class="btn btn-danger-soft btn-sm">Delete</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
    <p class="muted-text" style="margin-top:10px;">* Note: If you set price to <strong>0</strong>, that courier company will not deliver to that location (parcel aran yanne naha).</p>
  `;
}

function updateMatrixCellPrice(areaName, courierName, val) {
  if (!storeData.courierPrices) storeData.courierPrices = [];
  let found = storeData.courierPrices.find(p => normKey(p.AreaName) === normKey(areaName) && normKey(p.CourierName) === normKey(courierName));
  const numVal = parsePrice(val);
  if (found) {
    found.Price1Kg = numVal;
  } else {
    storeData.courierPrices.push({ AreaName: areaName, CourierName: courierName, Price1Kg: numVal });
  }
  saveLocalCache();
}

function removeAreaByName(areaName) {
  storeData.areas = (storeData.areas || []).filter(a => a.Name !== areaName);
  storeData.courierPrices = (storeData.courierPrices || []).filter(p => p.AreaName !== areaName);
  saveLocalCache();
  renderAdminCourierPricesMatrix();
}

// COURIER COMPANIES MANAGE
function renderAdminCouriers() {
  const container = document.getElementById("adminCouriersRateList");
  if (!container) return;
  container.innerHTML = (storeData.couriers || []).map((c, idx) => ({...c, _originalIndex: idx})).sort((a,b) => (Number(a.Position)||9999)-(Number(b.Position)||9999)).map((c, idx) => `
    <div class="perf-card" style="background:#fff; padding:14px; border-radius:10px; border:1px solid #e2e8f0; margin-bottom:10px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <strong><i class="fa-solid fa-truck"></i> ${c.Name} <small class="muted-text">#${Number(c.Position)||idx+1}</small></strong>
        <span><button onclick="editCourierPositionPrompt(${c._originalIndex}, ${Number(c.Position)||idx+1})" class="btn btn-outline btn-sm">Position</button> <button onclick="removeCourier(${c._originalIndex})" class="btn btn-danger-soft btn-sm">Remove</button></span>
      </div>
      <div class="form-grid-3">
        <div><label class="muted-text">Tracking Link Base</label><input type="text" value="${c.TrackingURL || ''}" onchange="storeData.couriers[${c._originalIndex}].TrackingURL=this.value; saveLocalCache();" class="w-full" /></div>
        <div><label class="muted-text">Extra Cost / KG</label><input type="number" value="${c.AdditionalCostKg || 100}" onchange="storeData.couriers[${c._originalIndex}].AdditionalCostKg=Number(this.value); saveLocalCache();" class="w-full" /></div>
        <div><label class="muted-text">COD Extra Fee</label><input type="number" value="${c.COD_Fee || 0}" onchange="storeData.couriers[${c._originalIndex}].COD_Fee=Number(this.value); saveLocalCache();" class="w-full" /></div>
      </div>
    </div>
  `).join("");
}

function editCourierPositionPrompt(index, oldPos) {
  const courier = (storeData.couriers || [])[index]; if (!courier) return;
  const value = prompt("Edit Courier Company Position:", oldPos);
  if (value === null) return;
  const newPos = Math.max(1, Math.floor(Number(value) || 1));
  const list = storeData.couriers;
  list.forEach((c,i)=>{ if (!(Number(c.Position)>0)) c.Position=i+1 });
  const old = Number(courier.Position) || oldPos;
  list.forEach(c => {
    if (c === courier) return;
    const p = Number(c.Position) || 9999;
    if (newPos < old && p >= newPos && p < old) c.Position = p + 1;
    else if (newPos > old && p > old && p <= newPos) c.Position = p - 1;
  });
  courier.Position = newPos;
  list.sort((a,b)=>(Number(a.Position)||9999)-(Number(b.Position)||9999));
  saveLocalCache(); renderAdminCouriers(); renderAdminCourierPricesMatrix();
  notify("Courier company position updated!");
}

function submitNewCourierCompany() {
  const name = document.getElementById("curName").value.trim();
  const extraKg = Number(document.getElementById("curExtraKg").value) || 100;
  const trackUrl = document.getElementById("curTrackUrl").value.trim();
  const codFee = Number(document.getElementById("curCodFee").value) || 0;

  if (!name) return notify("Enter Courier Company Name.");
  if ((storeData.couriers || []).some(c => c.Name.toLowerCase() === name.toLowerCase())) {
    return notify("Courier company already exists!");
  }

  storeData.couriers.forEach((c,i)=>{ if (!(Number(c.Position)>0)) c.Position=i+1 });
  storeData.couriers.push({
    Name: name, Position: storeData.couriers.reduce((m,c)=>Math.max(m,Number(c.Position)||0),0)+1, AdditionalCostKg: extraKg, TrackingURL: trackUrl, COD_Fee: codFee, Position: (storeData.couriers || []).reduce((m,c)=>Math.max(m,Number(c.Position)||0),0)+1,
    Success1Day: PERF_DEFAULTS.Success1Day, Success3Day: PERF_DEFAULTS.Success3Day, Success1Week: PERF_DEFAULTS.Success1Week
  });
  saveLocalCache();
  renderAdminCouriers();
  renderAdminCourierPricesMatrix();
  renderCourierPerformance();
  notify("Courier company added!");
}

// ==================== ADMIN: COUPONS / VOUCHERS + KOKO SETTINGS ====================
function setKokoSetting(key, val) {
  const n = Math.min(100, Math.max(0, Number(val) || 0));
  if (!storeData.config) storeData.config = [];
  let row = storeData.config.find(c => c.Key === key);
  if (row) row.Value = n;
  else storeData.config.push({ Key: key, Value: n });
  saveLocalCache();
  renderAdminCoupons();
}

function renderAdminCoupons() {
  const s = document.getElementById("kokoSurchargeInput");
  const f = document.getElementById("kokoFeeInput");
  if (s) s.value = getConfigNumber("KOKO_SURCHARGE_PERCENT", 14);
  if (f) f.value = getConfigNumber("KOKO_FEE_PERCENT", 12);

  const list = document.getElementById("adminCouponsList");
  if (!list) return;
  const coupons = storeData.coupons || [];
  list.innerHTML = coupons.map((c, idx) => {
    const applies = c.AppliesTo || "All";
    const tagText = applies === "All" ? "All payments" : `${payLabel(applies)} only`;
    const active = c.Status === "Active";
    return `
      <div class="cp-card ${active ? "" : "off"}">
        <div>
          <strong>${c.Code}</strong><span class="cp-visibility">${c.Visibility || "Private"}${c.AutoApply ? " · Auto" : ""}</span>
          <span class="cp-tag ${applies === "Koko" ? "koko" : (applies === "All" ? "all" : "pay")}">${tagText}</span>
          <div class="muted-text">${couponTypeText(c)}${Number(c.MinOrder) ? " | Min order LKR " + Number(c.MinOrder).toLocaleString() : ""} | ${active ? "Active" : "Inactive"}</div>
        </div>
        <div style="display:flex; gap:8px;">
          <button onclick="toggleCoupon(${idx})" class="btn btn-outline btn-sm">${active ? "Deactivate" : "Activate"}</button>
          <button onclick="deleteCoupon(${idx})" class="btn btn-danger-soft btn-sm">Delete</button>
        </div>
      </div>`;
  }).join("") || `<p class="muted-text">No coupons yet.</p>`;
}

function submitNewCoupon() {
  const code = document.getElementById("cpCode").value.trim().toUpperCase();
  const type = document.getElementById("cpType").value;
  const value = Number(document.getElementById("cpValue").value) || 0;
  const minOrder = Number(document.getElementById("cpMinOrder").value) || 0;
  const appliesTo = document.getElementById("cpAppliesTo").value;
  const visibility = document.getElementById("cpVisibility").value;
  const autoApply = visibility === "Public";

  if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return notify("Coupon code must be 3-20 letters/numbers (no spaces).");
  if (!["All", "COD", "Bank Transfer", "Koko"].includes(appliesTo)) return notify("Choose which payment method this voucher is for.");
  if ((storeData.coupons || []).some(c => String(c.Code).toUpperCase() === code)) return notify("This coupon code already exists.");
  if (type !== "free_delivery" && value <= 0) return notify("Enter a discount value.");
  if (type === "percentage" && value > 100) return notify("Percentage cannot be more than 100.");

  if (!storeData.coupons) storeData.coupons = [];
  storeData.coupons.push({ Code: code, Type: type, Value: type === "free_delivery" ? 0 : value, MinOrder: minOrder, Status: "Active", AppliesTo: appliesTo, Visibility: visibility, AutoApply: autoApply });
  saveLocalCache();
  ["cpCode", "cpValue", "cpMinOrder"].forEach(id => { document.getElementById(id).value = ""; });
  renderAdminCoupons();
}

function toggleCoupon(idx) {
  const c = (storeData.coupons || [])[idx];
  if (!c) return;
  c.Status = c.Status === "Active" ? "Inactive" : "Active";
  saveLocalCache();
  renderAdminCoupons();
}

function deleteCoupon(idx) {
  const c = (storeData.coupons || [])[idx];
  if (!c || !confirm(`Delete coupon ${c.Code}?`)) return;
  storeData.coupons.splice(idx, 1);
  saveLocalCache();
  renderAdminCoupons();
}

function removeCourier(idx) {
  if (!storeData.couriers[idx]) return;
  storeData.couriers.splice(idx, 1);
  saveLocalCache();
  renderAdminCouriers();
  renderAdminCourierPricesMatrix();
  renderCourierPerformance();
}

// COURIER PERFORMANCE: 1 day / 3 day / 1 week success rate for every courier company
function renderCourierPerformance() {
  const container = document.getElementById("courierPerformanceEditorList");
  if (!container) return;
  const couriers = storeData.couriers || [];
  if (!couriers.length) {
    container.innerHTML = `<p class="muted-text">No courier companies yet. Add them in the "Courier Manage" tab first.</p>`;
    return;
  }

  const fields = [
    { key: "Success1Day", label: "1 Day Success Rate (%)" },
    { key: "Success3Day", label: "3 Day Success Rate (%)" },
    { key: "Success1Week", label: "1 Week Success Rate (%)" }
  ];

  container.innerHTML = couriers.map((c, idx) => `
    <div class="perf-card" style="background:#fff;">
      <div class="perf-card-header">
        <strong><i class="fa-solid fa-truck"></i> ${c.Name}</strong>
      </div>
      <div class="form-grid-3">
        ${fields.map(f => {
          const val = Number(c[f.key]) || 0;
          return `
            <div class="perf-field">
              <label>${f.label}</label>
              <div class="perf-input-row">
                <input id="perf-in-${idx}-${f.key}" type="number" min="0" max="100" step="1" value="${val}" onchange="updateCourierPerf(${idx}, '${f.key}', this.value)" />
                <span>%</span>
              </div>
              <div class="perf-bar"><span id="perf-bar-${idx}-${f.key}" style="width:${val}%;"></span></div>
            </div>`;
        }).join("")}
      </div>
    </div>
  `).join("") + `<p class="muted-text">* Success rate = percentage of parcels delivered successfully within that time (1 day / 3 days / 1 week). Values are saved automatically.</p>`;
}

function updateCourierPerf(idx, key, val) {
  if (!storeData.couriers[idx]) return;
  const n = Math.min(100, Math.max(0, Number(val) || 0));
  storeData.couriers[idx][key] = n;
  saveLocalCache();
  const bar = document.getElementById(`perf-bar-${idx}-${key}`);
  if (bar) bar.style.width = n + "%";
  const inp = document.getElementById(`perf-in-${idx}-${key}`);
  if (inp) inp.value = n;
}

function renderIncomeAnalytics() {
  const orders = (storeData.orders || []);
  let paid = 0, kokoFees = 0, rev = 0, itemsCost = 0, otherCost = 0, profit = 0, declined = 0, failed = 0, couponTotal = 0;
  const rows = orders.slice().reverse().map(o => {
    const c = orderCosts(o);
    paid += c.paid; kokoFees += c.kokoFee; rev += c.revenue; itemsCost += c.itemsCost; otherCost += c.deliveryFee + c.extra; profit += c.profit;
    if (c.mode === "declined") declined++;
    if (c.mode === "failed") failed++;
    if (c.mode === "normal") couponTotal += Number(o.Discount) || 0;
    return { o, c };
  });

  const stats = document.getElementById("incomeStats");
  if (stats) {
    stats.innerHTML = `
      <div class="stat-box" style="background:#fff;"><p>Total Orders</p><h4>${orders.length}</h4><p class="muted-text" style="font-size:12px;">${declined} declined, ${failed} delivery failed</p></div>
      <div class="stat-box green"><p>Total Revenue (received)</p><h4>LKR ${rev.toLocaleString()}</h4></div>
      <div class="stat-box" style="background:#fffbeb; border-color:#fde68a;"><p>Koko Fees Deducted</p><h4>LKR ${kokoFees.toLocaleString()}</h4></div>
      <div class="stat-box" style="background:#fff;"><p>Total Items Cost</p><h4>LKR ${itemsCost.toLocaleString()}</h4></div>
      <div class="stat-box" style="background:#fff;"><p>Additional / Failed Delivery Costs</p><h4>LKR ${otherCost.toLocaleString()}</h4></div>
      <div class="stat-box ${profit >= 0 ? "green" : ""}" style="${profit < 0 ? "background:#fef2f2; border-color:#fecaca; color:#991b1b;" : ""}"><p>Net Profit</p><h4>LKR ${profit.toLocaleString()}</h4></div>
    `;
  }

  const table = document.getElementById("incomeOrdersTable");
  if (!table) return;
  if (!rows.length) { table.innerHTML = `<p class="muted-text">No orders yet.</p>`; return; }

  table.innerHTML = `
    <table class="inc-table">
      <thead>
        <tr>
          <th>Customer</th><th>Status</th>
          <th>Paid by Customer</th><th>Coupon</th><th>Koko Fee</th><th>Items Cost</th><th>Failed Delivery Fee</th><th>Additional Cost (LKR)</th><th>Net Profit</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(({ o, c }) => `
          <tr>
            <td>${o.CustomerName}${o.PaymentMethod === "Koko" ? ' <span class="cp-tag koko">Koko</span>' : ""}<div class="muted-text" style="font-size:11px;">${o.OrderID}</div></td>
            <td><span class="status-badge ${statusClass(o.Status)}">${o.Status}</span></td>
            <td>LKR ${c.paid.toLocaleString()}</td>
            <td>${c.mode === "normal" && Number(o.Discount) > 0 ? `<span class="cp-tag">${o.CouponCode || "Coupon"}</span> - LKR ${Number(o.Discount).toLocaleString()}` : "-"}</td>
            <td>${c.kokoFee ? "- LKR " + c.kokoFee.toLocaleString() : "-"}</td>
            <td>${c.itemsCost ? "- LKR " + c.itemsCost.toLocaleString() : "-"}</td>
            <td>${c.deliveryFee ? "- LKR " + c.deliveryFee.toLocaleString() : "-"}</td>
            <td>${c.mode === "declined" ? "-" : `<input type="number" min="0" value="${c.rawExtra}" onchange="setOrderAdditionalCost('${o.OrderID}', this.value)" />`}</td>
            <td class="${c.profit < 0 ? "neg" : "pos"}"><strong>LKR ${c.profit.toLocaleString()}</strong></td>
          </tr>`).join("")}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="2">TOTAL</td>
          <td>LKR ${paid.toLocaleString()}</td>
          <td>${couponTotal ? "- LKR " + couponTotal.toLocaleString() : "-"}</td>
          <td>- LKR ${kokoFees.toLocaleString()}</td>
          <td>- LKR ${itemsCost.toLocaleString()}</td>
          <td colspan="2">- LKR ${otherCost.toLocaleString()} (incl. additional)</td>
          <td class="${profit < 0 ? "neg" : "pos"}">LKR ${profit.toLocaleString()}</td>
        </tr>
      </tfoot>
    </table>`;
}

// Photo එකක් base64 බවට හරවනවා. ලොකු photos 1000px වලට කුඩා කරනවා (Sheet/Drive/upload වේගවත් වෙන්න)
function toBase64(file, maxSize = 800, quality = 0.76) {
  return TIE_IMG.compress(file, { maxSize, quality, targetBytes: 500 * 1024 });   // auto-compress, never above 5 MB
}


// ==================== FOOTER: contact + "send us an email" ====================
function getConfigValue(key, fallback) {
  const row = ((storeData && storeData.config) || []).find(c => c.Key === key);
  return row && row.Value ? row.Value : fallback;
}

function prettyPhone(num) {
  const d = String(num || "").replace(/\D/g, "");
  return d.length === 11 ? `+${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 7)} ${d.slice(7)}` : (d ? "+" + d : "");
}

// Site name -> coloured words. 1st word = colour 1, 2nd = colour 2, 3rd = colour 3 (then the colours repeat).
function brandNameHtml(name, keepSuffix) {
  const raw = String(name == null ? "" : name).trim();
  const sfx = (raw.match(/\.lk$/i) || [""])[0];
  const words = raw.replace(/\.lk$/i, "").split(/\s+/).filter(Boolean);
  return words.map((w, i) => `<span class="bn bn${(i % 2) + 1}">${escHtml(w)}</span>`).join(" ") + (keepSuffix && sfx ? `<span class="bn-sfx">${escHtml(sfx)}</span>` : "");
}

function renderFooterContact() {
  const siteName = getConfigValue("SITE_NAME", "Take it Easy.lk");
  // every word of the site name gets its own colour (1st green, 2nd gold, 3rd blue, then repeats) - same look in the nav bar, footer and admin portal
  const brand = document.getElementById("storeBrandName");
  if (brand) brand.innerHTML = brandNameHtml(siteName);
  const logoImg = document.querySelector(".brand-logo"); if (logoImg) logoImg.alt = siteName + " logo";
  const portal = document.getElementById("adminPortalTitle"); if (portal) portal.innerHTML = brandNameHtml(siteName) + " \u2014 Admin Portal";
  const footerBrand = document.getElementById("footerBrandName"); if (footerBrand) footerBrand.innerHTML = brandNameHtml(siteName);
  const copyrightBrand = document.getElementById("footerCopyrightName"); if (copyrightBrand) copyrightBrand.innerHTML = brandNameHtml(siteName, true);
  document.title = siteName + " | Online Store";
  const wa = String(getConfigValue("WHATSAPP_NUMBER", "94771037673")).replace(/\D/g, "");
  const phoneDigits = String(getConfigValue("PHONE_NUMBER", wa)).replace(/\D/g, "") || wa;
  const email = getConfigValue("SUPPORT_EMAIL", "support@takeiteasy.lk");

  const tel = document.getElementById("footerPhoneLink");
  if (tel) { tel.href = "tel:+" + phoneDigits; tel.innerText = prettyPhone(phoneDigits); }
  const waLink = document.getElementById("footerWaLink");
  if (waLink) { waLink.href = "https://wa.me/" + wa; waLink.innerText = prettyPhone(wa) + " (WhatsApp)"; }
  const mail = document.getElementById("footerEmailLink");
  if (mail) { mail.href = "mailto:" + email; mail.innerText = email; }

  const about = document.getElementById("footerAbout");
  const aboutTxt = getConfigValue("ABOUT_TEXT", "");
  if (about && aboutTxt) about.innerText = aboutTxt;
  else if (about) about.innerText = about.innerText.replace(/Take it Easy\.lk/g, siteName);
  const addr = document.getElementById("footerAddress");
  const addrTxt = getConfigValue("ADDRESS", "");
  if (addr) {
    if (addrTxt) addr.innerText = addrTxt;
    const mapAddress = addrTxt || addr.innerText || "Wattala, Sri Lanka";
    addr.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(mapAddress);
    addr.target = "_blank";
    addr.rel = "noopener noreferrer";
    addr.title = "Open location in Google Maps";
  }

  const social = document.getElementById("footerSocialLinks");
  if (social) {
    const links = [
      ["SOCIAL_FACEBOOK", "Facebook", "fa-facebook-f"],
      ["SOCIAL_INSTAGRAM", "Instagram", "fa-instagram"],
      ["SOCIAL_TIKTOK", "TikTok", "fa-tiktok"],
      ["SOCIAL_YOUTUBE", "YouTube", "fa-youtube"]
    ].map(([key,label,icon]) => ({url:String(getConfigValue(key, "")).trim(),label,icon}))
      .filter(x => /^https:\/\//i.test(x.url));
    social.innerHTML = links.map(x => `<a href="${x.url.replace(/&/g,"&amp;").replace(/"/g,"&quot;")}" target="_blank" rel="noopener noreferrer" aria-label="Follow us on ${x.label}" title="${x.label}"><i class="fa-brands ${x.icon}"></i><span>${x.label}</span></a>`).join("");
    const col = social.closest(".footer-social-col");
    if (col) col.hidden = links.length === 0;
  }
}

function sendFooterEmail() {
  const from = document.getElementById("footerEmailFrom").value.trim();
  const msg = document.getElementById("footerEmailMsg").value.trim();
  const status = document.getElementById("footerEmailStatus");
  const to = getConfigValue("SUPPORT_EMAIL", "support@takeiteasy.lk");

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) {
    status.innerText = "Please enter a valid email address.";
    return;
  }
  if (!msg) {
    status.innerText = "Please type your message.";
    return;
  }

  const subject = "Customer inquiry from " + getConfigValue("SITE_NAME", "Take it Easy.lk");
  const body = `${msg}\n\n---\nCustomer email: ${from}`;
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  status.innerHTML = `Opening your email app... If nothing opens, <a href="${gmail}" target="_blank" rel="noopener" style="color:#34d399;">send it with Gmail</a> or email us at <strong>${to}</strong>.`;
  window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

renderFooterContact();


// ==================== SEARCH ====================
let searchSuggestionIndex = -1;
let searchSuggestionItems = [];

function itemSearchHaystack(item) {
  let variants = [];
  try {
    const parsed = typeof item.SubVariants === "string" ? JSON.parse(item.SubVariants || "[]") : (item.SubVariants || []);
    if (Array.isArray(parsed)) variants = parsed.flatMap(v => [v && v.o1, v && v.o2, v && v.name, v && v.label, v && v.value]);
  } catch (e) {}
  return [item.Name, item.Category, item.Description, item.Keywords, ...variants]
    .filter(Boolean).join(" ").normalize("NFKC").toLowerCase();
}

function itemMatchesSearchQuery(item, query) {
  const words = String(query || "").normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = itemSearchHaystack(item);
  return words.every(word => hay.includes(word));
}

function getSearchSuggestions(query) {
  const q = String(query || "").trim();
  if (!q) return [];
  const words = q.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
  return (storeData.items || []).filter(item => item.Active !== false && itemMatchesSearchQuery(item, q))
    .sort((a, b) => {
      const an = String(a.Name || "").normalize("NFKC").toLowerCase();
      const bn = String(b.Name || "").normalize("NFKC").toLowerCase();
      const aq = words.join(" "),
        score = name => name === aq ? 0 : name.startsWith(aq) ? 1 : words.every(w => name.includes(w)) ? 2 : 3;
      return score(an) - score(bn) || an.localeCompare(bn);
    }).slice(0, 8);
}

function renderSearchSuggestions() {
  const input = document.getElementById("searchInput"), box = document.getElementById("searchSuggestions");
  if (!input || !box) return [];
  const rows = getSearchSuggestions(input.value);
  searchSuggestionItems = rows;
  searchSuggestionIndex = -1;
  box.innerHTML = rows.map((item, i) => {
    const raw = (Array.isArray(item.Images) && item.Images.length ? item.Images[0] : item.ImageURL) || "";
    const thumb = displayImageUrl(raw, 120);
    return `<button type="button" class="search-suggestion" role="option" aria-selected="false" data-suggestion-index="${i}" onclick="chooseSearchSuggestion(${i})">
      <img class="search-suggestion-image" src="${escAttr(thumb)}" alt="" width="52" height="52" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${sampleImg("📦", "#e5e7eb", "#cbd5e1", "No photo")}'">
      <span class="search-suggestion-name">${escHtml(item.Name || "Product")}</span>
      <i class="fa-solid fa-chevron-right search-suggestion-arrow" aria-hidden="true"></i>
    </button>`;
  }).join("");
  const typed = !!String(input.value || "").trim();
  if (!rows.length && typed) box.innerHTML = '<div class="search-suggestion-empty" style="padding:14px 16px;color:#64748b;font-size:14px">No matching items</div>';
  box.classList.toggle("hidden", !rows.length && !typed);
  input.setAttribute("aria-expanded", rows.length ? "true" : "false");
  return rows;
}

function showSearchSuggestions() { renderSearchSuggestions(); }

function chooseSearchSuggestion(index) {
  const input = document.getElementById("searchInput"), item = searchSuggestionItems[index];
  if (!input || !item) return;
  // close the dropdown, drop the keyboard, and open the chosen product straight away
  const box = document.getElementById("searchSuggestions");
  if (box) box.classList.add("hidden");
  input.setAttribute("aria-expanded", "false");
  input.blur();
  openProductDetail(item.ID);
}

function onSearchKeydown(e) {
  const box = document.getElementById("searchSuggestions"), input = document.getElementById("searchInput");
  if (e.key === "Enter" && !(box && !box.classList.contains("hidden") && searchSuggestionIndex >= 0)) {
    e.preventDefault(); applySearchFilter(); return;      // plain Enter = filter the product list
  }
  if (!box || box.classList.contains("hidden")) { if (e.key === "Escape") box?.classList.add("hidden"); return; }
  const rows = box.querySelectorAll(".search-suggestion");
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    searchSuggestionIndex = (searchSuggestionIndex + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
    rows.forEach((r, i) => r.setAttribute("aria-selected", i === searchSuggestionIndex ? "true" : "false"));
  } else if (e.key === "Enter" && searchSuggestionIndex >= 0) {
    e.preventDefault(); chooseSearchSuggestion(searchSuggestionIndex);
  } else if (e.key === "Escape") {
    box.classList.add("hidden"); input?.setAttribute("aria-expanded", "false");
  }
}

document.addEventListener("click", e => {
  if (!e.target.closest(".search-wrap")) {
    const box = document.getElementById("searchSuggestions");
    if (box) box.classList.add("hidden");
    document.getElementById("searchInput")?.setAttribute("aria-expanded", "false");
  }
});

function onSearchInput() {
  const input = document.getElementById("searchInput");
  const clear = document.getElementById("searchClear");
  if (clear) clear.classList.toggle("hidden", !input.value);
  if (!input.value.trim() && activeSearch) { activeSearch = ""; renderProducts(); }   // emptied the box -> show everything again
  renderSearchSuggestions();
}

function clearSearch() {
  const input = document.getElementById("searchInput");
  if (!input) return;
  input.value = ""; onSearchInput(); input.focus();
}

document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (orderExitLocked) { nudgeWaButton(); return; }
  showStorefrontCatalog();
  ["cartModal", "wishlistModal", "trackModal"].forEach(closeModal);
});

// ==================== HERO: swipeable cards + synced rotating copy ====================
const HERO_SLIDES = [
  ["Big tech.", "Bigger savings.", "Phones, laptops, storage and accessories delivered islandwide. Apply a voucher at checkout for a discount or cheaper delivery."],
  ["Best products,", "top quality.", "Carefully selected phones, laptops, storage and accessories at the best prices, backed by warranty."],
  ["Pay later", "with Koko.", "Split the cost of bigger purchases at checkout. The service charge is shown before you confirm."]
];
let heroIndex = 0, heroTimer = null, heroLockUntil = 0, heroHover = false;
function syncHeroCopy(i, first, live) {
  const box = document.getElementById("heroText");
  if (!box) return;
  // direction: +1 = next (new copy enters from the right), -1 = previous (enters from the left), like a swipe
  const n = HERO_SLIDES.length;
  const dir = (i === (heroIndex + 1) % n) ? 1 : (i === (heroIndex - 1 + n) % n) ? -1 : (i > heroIndex ? 1 : -1);
  box.classList.toggle("dir-prev", dir < 0); box.classList.toggle("dir-next", dir >= 0);
  const swap = () => {
    const s = HERO_SLIDES[i];
    const title = document.getElementById("heroTitle"), sub = document.getElementById("heroSub");
    if (title) title.innerHTML = `${s[0]}<br /><strong>${s[1]}</strong>`;
    if (sub) sub.innerText = s[2];
    box.classList.remove("out","in"); void box.offsetWidth; box.classList.add("in");
  };
  heroIndex = i;
  // highlight straight away so the card and the copy never disagree
  document.querySelectorAll(".hero-card").forEach((c,n) => c.classList.toggle("active", n === i));
  document.querySelectorAll(".hero-dots span").forEach((d,n) => d.classList.toggle("on", n === i));
  if (first) return swap();
  if (live) { box.classList.remove("out","in"); const s = HERO_SLIDES[i]; const t = document.getElementById("heroTitle"), u = document.getElementById("heroSub"); if (t) t.innerHTML = `${s[0]}<br /><strong>${s[1]}</strong>`; if (u) u.innerText = s[2]; return; }
  box.classList.add("out"); setTimeout(() => { if (heroIndex === i) swap(); }, 220);
}
function heroRailScrolls(cards) { return cards.scrollWidth > cards.clientWidth + 4; }
function showHeroSlide(i, first, live) {
  const cards = document.querySelector(".hero-cards");
  i = (i + HERO_SLIDES.length) % HERO_SLIDES.length;
  if (cards && heroRailScrolls(cards)) {
    const card = cards.children[i];
    if (card) {
      heroLockUntil = Date.now() + (first ? 0 : 750);   // ignore scroll events caused by this animation
      cards.scrollTo({left: card.offsetLeft - cards.offsetLeft, behavior: first ? "auto" : "smooth"});
    }
  }
  syncHeroCopy(i, first, live);
}
function startHeroTimer() {
  clearInterval(heroTimer);
  heroTimer = setInterval(() => {
    if (document.hidden || heroHover) return;
    showHeroSlide((heroIndex + 1) % HERO_SLIDES.length);
  }, 5000);
}
function setNavHeight() {
  const nav = document.querySelector(".navbar");
  if (nav) document.documentElement.style.setProperty("--nav-h", nav.offsetHeight + "px");
}
window.addEventListener("resize", setNavHeight);
window.addEventListener("DOMContentLoaded", () => {
  const hero = document.querySelector(".hero"), dots = document.getElementById("heroDots"), cards = document.querySelector(".hero-cards");
  setNavHeight();
  const navEl = document.querySelector(".navbar");
  if (navEl && "ResizeObserver" in window) new ResizeObserver(setNavHeight).observe(navEl);
  if ("IntersectionObserver" in window && hero) new IntersectionObserver(es => hero.classList.toggle("paused", !es[0].isIntersecting)).observe(hero);
  if (!hero || !dots || !cards) return;
  dots.innerHTML = "";
  HERO_SLIDES.forEach((_, n) => {
    const dot = document.createElement("span"); dot.setAttribute("aria-label", "Slide " + (n+1));
    dot.addEventListener("click", () => { showHeroSlide(n); startHeroTimer(); });
    dots.appendChild(dot);
  });

  // ---- Touch / trackpad scroll on the rail (mobile): keep copy in sync with the card that is in view ----
  let raf = 0;
  cards.addEventListener("scroll", () => {
    if (Date.now() < heroLockUntil || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!heroRailScrolls(cards)) return;
      let nearest = 0, best = Infinity;
      const atEnd = cards.scrollLeft + cards.clientWidth >= cards.scrollWidth - 3;
      [...cards.children].forEach((el,n) => { const d = Math.abs((el.offsetLeft - cards.offsetLeft) - cards.scrollLeft); if (d < best) {best = d; nearest = n;} });
      if (atEnd) nearest = cards.children.length - 1;
      if (cards.scrollLeft <= 2) nearest = 0;
      if (nearest !== heroIndex) { syncHeroCopy(nearest); startHeroTimer(); }
    });
  }, {passive:true});

  // ---- Mouse (desktop): drag with the cursor, no buttons needed ----
  //  rail mode  -> the cards follow the cursor, then snap to the nearest card
  //  grid mode  -> drag left/right = next/previous slide; a plain click on a card selects it
  let drag = null;
  hero.addEventListener("pointerdown", e => {
    if (e.pointerType !== "mouse" || e.button !== 0 || e.target.closest("a,button,input")) return;
    drag = {x:e.clientX, y:e.clientY, scroll:cards.scrollLeft, rail:heroRailScrolls(cards), moved:false};
  });
  window.addEventListener("pointermove", e => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 6) { drag.moved = true; cards.classList.add("dragging"); }
    if (drag.moved && drag.rail) cards.scrollLeft = drag.scroll - dx;
  });
  const endDrag = e => {
    if (!drag) return;
    const d = drag; drag = null; cards.classList.remove("dragging");
    if (!d.moved) return;
    hero.dataset.dragged = "1"; setTimeout(() => delete hero.dataset.dragged, 60);
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (d.rail) {
      let nearest = 0, best = Infinity;
      [...cards.children].forEach((el,n) => { const dist = Math.abs((el.offsetLeft - cards.offsetLeft) - cards.scrollLeft); if (dist < best) {best = dist; nearest = n;} });
      if (Math.abs(dx) > 40 && nearest === heroIndex) nearest = (heroIndex + (dx < 0 ? 1 : -1) + HERO_SLIDES.length) % HERO_SLIDES.length;
      showHeroSlide(nearest);
    } else if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      showHeroSlide(heroIndex + (dx < 0 ? 1 : -1));
    }
    startHeroTimer();
  };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", () => { drag = null; cards.classList.remove("dragging"); });
  cards.addEventListener("click", e => {
    if (hero.dataset.dragged) return;
    const card = e.target.closest(".hero-card"); if (!card) return;
    const n = [...cards.children].indexOf(card);
    if (n > -1 && n !== heroIndex) { showHeroSlide(n); startHeroTimer(); }
  });

  // ---- Mouse hover (desktop grid): the hovered card pops up and becomes the active slide ----
  let hoverT = 0;
  cards.addEventListener("mouseover", e => {
    if (drag || heroRailScrolls(cards) || !window.matchMedia("(hover:hover)").matches) return;
    const card = e.target.closest(".hero-card"); if (!card) return;
    heroHover = true;
    const n = [...cards.children].indexOf(card);
    clearTimeout(hoverT);
    if (n > -1 && n !== heroIndex) hoverT = setTimeout(() => showHeroSlide(n), 90);
  });
  cards.addEventListener("mouseleave", () => { clearTimeout(hoverT); heroHover = false; startHeroTimer(); });

  // ---- Touch (mobile): the hero copy follows the finger 1:1, then slides on or springs back ----
  const box = document.getElementById("heroText");
  let tx = 0, ty = 0, tt = 0, tOnRail = false, axis = "", tdx = 0, settling = false;
  const W = () => (box && box.parentElement ? box.parentElement.clientWidth : window.innerWidth) || 360;
  const clearInline = () => { box.style.transition = ""; box.style.transform = ""; box.style.opacity = ""; box.style.willChange = ""; };
  // Pagination dots follow the drag: the active pill shrinks while the target dot stretches into a pill (colour blends too)
  const dotEls = () => [...dots.querySelectorAll("span")];
  const dotGrey = "rgba(18,32,31,.18)";
  const dotsDrag = (p, dir, smooth) => {
    const ds = dotEls(), n = ds.length, cur = heroIndex, tgt = (cur + dir + n) % n;
    ds.forEach((d, k) => {
      d.style.transition = smooth ? "" : "none";
      if (k === cur) { d.style.width = (30 - 20 * p) + "px"; d.style.background = `color-mix(in srgb, var(--accent) ${Math.round((1 - p) * 100)}%, ${dotGrey})`; }
      else if (k === tgt) { d.style.width = (10 + 20 * p) + "px"; d.style.background = `color-mix(in srgb, var(--accent) ${Math.round(p * 100)}%, ${dotGrey})`; }
    });
  };
  const dotsShift = (px, smooth) => { dots.style.transition = smooth ? "transform .35s cubic-bezier(.2,.8,.2,1)" : "none"; dots.style.transform = px ? `translateX(${px}px)` : ""; };
  const dotsClear = () => { dotEls().forEach(d => { d.style.transition = ""; d.style.width = ""; d.style.background = ""; }); dots.style.transition = ""; dots.style.transform = ""; };
  const springBack = () => {
    box.style.transition = "transform .32s cubic-bezier(.2,.8,.2,1), opacity .32s";
    box.style.transform = "translateX(0)"; box.style.opacity = "1";
    dotEls().forEach(d => { d.style.transition = "width .3s cubic-bezier(.2,.8,.2,1), background .3s"; d.style.width = ""; d.style.background = ""; });
    dotsShift(0, true);
    setTimeout(() => { if (!axis) { clearInline(); dotsClear(); } }, 360);
  };
  hero.addEventListener("touchstart", e => {
    if (!box || settling || !e.touches || e.touches.length !== 1) return;
    const t = e.touches[0];
    tx = t.clientX; ty = t.clientY; tt = Date.now(); tdx = 0; axis = "";
    tOnRail = !!e.target.closest(".hero-cards");
    if (!tOnRail) { clearInline(); box.classList.remove("out","in"); }
  }, {passive:true});
  hero.addEventListener("touchmove", e => {
    if (!box || tOnRail || settling || !e.touches || e.touches.length !== 1) return;
    const t = e.touches[0], dx = t.clientX - tx, dy = t.clientY - ty;
    if (!axis) {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      axis = Math.abs(dx) > Math.abs(dy) * 1.1 ? "x" : "y";
      if (axis === "x") { heroHover = true; box.style.transition = "none"; box.style.willChange = "transform, opacity"; }
    }
    if (axis !== "x") return;
    tdx = dx;
    box.style.transform = `translateX(${dx}px)`;
    box.style.opacity = String(Math.max(.25, 1 - Math.abs(dx) / (W() * 1.1)));
    dotsDrag(Math.min(1, Math.abs(dx) / (W() * 0.5)), dx < 0 ? 1 : -1, false);
  }, {passive:true});
  const touchEnd = cancelled => {
    if (!box || tOnRail) { axis = ""; return; }
    const wasX = axis === "x"; axis = "";
    if (!wasX) return;
    const dx = tdx, w = W(), v = Math.abs(dx) / Math.max(1, Date.now() - tt);   // px per ms
    const commit = !cancelled && (Math.abs(dx) > w * 0.22 || (v > 0.45 && Math.abs(dx) > 28));
    if (!commit) { springBack(); heroHover = false; startHeroTimer(); return; }
    const dir = dx < 0 ? 1 : -1;      // finger left = next, finger right = previous
    settling = true;
    dotsDrag(1, dir, true); dotsShift(0, true);   // dots glide to the next position while the copy slides out
    box.style.transition = "transform .2s ease-out, opacity .2s ease-out";
    box.style.transform = `translateX(${-dir * w * 0.7}px)`; box.style.opacity = "0";
    setTimeout(() => {
      showHeroSlide(heroIndex + dir, false, true);
      dots.querySelectorAll("span").forEach(d => { d.style.transition = "none"; }); dotsClear();   // classes now match the inline end state
      box.style.transition = "none";
      box.style.transform = `translateX(${dir * w * 0.45}px)`; box.style.opacity = "0";
      void box.offsetWidth;
      box.style.transition = "transform .38s cubic-bezier(.2,.8,.2,1), opacity .3s ease-out";
      box.style.transform = "translateX(0)"; box.style.opacity = "1";
      setTimeout(() => { clearInline(); settling = false; heroHover = false; startHeroTimer(); }, 400);
    }, 200);
  };
  hero.addEventListener("touchend", () => touchEnd(false), {passive:true});
  hero.addEventListener("touchcancel", () => touchEnd(true), {passive:true});

  // Keep the copy block the same height for every slide, so the dots (and button) never jump up/down when the text changes
  const lockHeroHeight = () => {
    if (!box || settling || axis === "x") return;
    const t = document.getElementById("heroTitle"), u = document.getElementById("heroSub"); if (!t || !u) return;
    const keepT = t.innerHTML, keepU = u.innerText; box.style.minHeight = "";
    let max = 0;
    HERO_SLIDES.forEach(s => { t.innerHTML = `${s[0]}<br /><strong>${s[1]}</strong>`; u.innerText = s[2]; max = Math.max(max, box.offsetHeight); });
    t.innerHTML = keepT; u.innerText = keepU; box.style.minHeight = max + "px";
  };
  let lockT = 0;
  window.addEventListener("resize", () => { clearTimeout(lockT); lockT = setTimeout(lockHeroHeight, 150); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(lockHeroHeight);

  showHeroSlide(0, true); lockHeroHeight(); startHeroTimer();
  document.addEventListener("keydown", e => { if (!hero.matches(":hover") || !["ArrowLeft","ArrowRight"].includes(e.key)) return; showHeroSlide(heroIndex + (e.key === "ArrowRight" ? 1 : -1)); startHeroTimer(); });
});


// Track-page slip picker: picking a file uploads it automatically
document.addEventListener("change", (e) => {
  const t = e.target; if (!t) return;
  if (t.id === "trackSlipFile") uploadTrackingSlip(t.dataset.order || "");
});

// Keep hero decorative motion from visually shifting while the page is being scrolled.
(() => { let stop; window.addEventListener("scroll", () => { document.documentElement.classList.add("tie-scrolling"); clearTimeout(stop); stop=setTimeout(() => document.documentElement.classList.remove("tie-scrolling"), 180); }, {passive:true}); })();


// The Categories button lives in the sort bar, to the LEFT of the "All" chip (desktop + mobile).
(function placeCatMenu() {
  const apply = () => {
    const menu = document.getElementById("catMenu");
    const bar = document.querySelector("#catalogSection .toolbar.sort-only");
    if (!menu || !bar) return;
    if (menu.parentElement !== bar) bar.insertBefore(menu, bar.firstChild);
    if (typeof closeCatMenu === "function") closeCatMenu();
  };
  apply();
  document.addEventListener("DOMContentLoaded", apply);
})();


// Desktop: drag the category chips with the mouse (hand cursor), follows the mouse 1:1 then glides to a stop.
(function () {
  const host = document.getElementById("catTrack");
  if (!host) return;
  let down = false, moved = false, startX = 0, startLeft = 0, lastX = 0, lastT = 0, vel = 0, raf = 0;
  function stopGlide() { if (raf) { cancelAnimationFrame(raf); raf = 0; } host.classList.remove("is-gliding"); }
  function glide() {
    host.classList.add("is-gliding");
    let prev = performance.now();
    (function step(now) {
      const dt = Math.min(32, now - prev); prev = now;
      const before = host.scrollLeft;
      host.scrollLeft = before + vel * dt;
      vel *= Math.pow(0.94, dt / 16);
      if (Math.abs(vel) < 0.02 || host.scrollLeft === before) { stopGlide(); return; }
      raf = requestAnimationFrame(step);
    })(prev);
  }
  host.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    stopGlide();
    down = true; moved = false; startX = e.pageX; startLeft = host.scrollLeft; lastX = e.pageX; lastT = performance.now(); vel = 0;
  });
  window.addEventListener("mousemove", e => {
    if (!down) return;
    const dx = e.pageX - startX;
    if (!moved && Math.abs(dx) > 5) { moved = true; host.classList.add("is-dragging"); }
    if (moved) {
      e.preventDefault();
      host.scrollLeft = startLeft - dx;
      const now = performance.now(), dt = now - lastT;
      if (dt > 0) vel = vel * 0.6 + ((lastX - e.pageX) / dt) * 0.4;
      lastX = e.pageX; lastT = now;
    }
  });
  function end() {
    if (!down) return;
    down = false;
    if (moved) {
      host.classList.remove("is-dragging");
      if (performance.now() - lastT > 80) vel = 0;
      if (Math.abs(vel) > 0.05) glide();
      const block = ev => { ev.stopPropagation(); ev.preventDefault(); };   // a drag must not pick the chip under the mouse
      host.addEventListener("click", block, { capture: true, once: true });
      setTimeout(() => host.removeEventListener("click", block, true), 0);
    }
  }
  window.addEventListener("mouseup", end);
  host.addEventListener("wheel", stopGlide, { passive: true });
  host.addEventListener("dragstart", e => e.preventDefault());
})();
