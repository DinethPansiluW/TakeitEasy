// =====================================================================
//  api.js  —  Google Apps Script (Sheet) API  ·  store (app.js) + admin (admin.js) දෙකටම පොදු
//  ---------------------------------------------------------------------
//  URL එක දාන්නේ config.js එකේ (window.TIE_API_URL). මේ file එක config.js එකට පස්සේ load කරන්න.
//
//    TIE_API.url          config.js එකේ URL එක
//    TIE_API.endpoint()   පාවිච්චි කරන URL එක (config.js හිස් නම් admin එකේ save කරපු URL එක)
//    TIE_API.get(action)  -> දත්ත ගන්න        (උදා: TIE_API.get("getAll"))
//    TIE_API.post(body)   -> දත්ත යවන්න/save   (උදා: TIE_API.post({ action:"addOrder", order }))
//  POST වලට Content-Type "text/plain" දාන්නේ browser එකේ CORS "preflight" check එක මඟහරින්න
//  (Apps Script වලට preflight වලට උත්තර දෙන්න බැහැ).
// =====================================================================
(function () {
  const cfg = String(window.TIE_API_URL || "").trim();

  function endpoint() {
    if (cfg) return cfg;
    try { return String(localStorage.getItem("tie_admin_api") || "").trim(); } catch (e) { return ""; }
  }

  async function request(url, options) {
    if (!url) throw new Error("config.js file eke API URL eka (TIE_API_URL) දාලා නැහැ.");
    let res;
    try { res = await fetch(url, options); }
    catch (e) { throw new Error("Could not reach the server. Check your internet / URL."); }
    let data;
    try { data = await res.json(); }
    catch (e) { throw new Error("Server sent an unexpected reply. Is the Web App deployed with access set to 'Anyone'?"); }
    if (!data.ok) throw new Error(data.error || "Server error");
    return data;
  }

  window.TIE_API = {
    url: cfg,
    endpoint: endpoint,
    get: function (action) {
      return request(endpoint() + "?action=" + encodeURIComponent(action));
    },
    post: function (payload) {
      return request(endpoint(), {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
    }
  };
})();
