// =====================================================================
//  near-cities.js — District -> "Near City" dropdown list (Sri Lanka)
//  Delivery area names from the Sheet (e.g. "Colombo 01 - 15", "Kandy") are matched
//  to a district below by name. No match -> the customer types the near city instead.
// =====================================================================
window.TIE_NEAR_CITIES = {
  "ampara": ["Ampara", "Akkaraipattu", "Kalmunai", "Sainthamaruthu", "Sammanthurai", "Pottuvil", "Uhana", "Dehiattakandiya", "Maha Oya", "Addalaichenai"],
  "anuradhapura": ["Anuradhapura", "Kekirawa", "Medawachchiya", "Eppawala", "Thambuttegama", "Galenbindunuwewa", "Mihintale", "Nochchiyagama", "Padaviya", "Talawa"],
  "badulla": ["Badulla", "Bandarawela", "Haputale", "Welimada", "Mahiyanganaya", "Passara", "Ella", "Diyatalawa", "Hali Ela", "Haldummulla"],
  "batticaloa": ["Batticaloa", "Kattankudy", "Eravur", "Valaichchenai", "Kaluwanchikudy", "Chenkalady", "Oddamavadi"],
  "colombo": ["Colombo", "Dehiwala", "Mount Lavinia", "Moratuwa", "Nugegoda", "Maharagama", "Kotte", "Battaramulla", "Rajagiriya", "Kaduwela", "Homagama", "Piliyandala", "Boralesgamuwa", "Kesbewa", "Athurugiriya", "Avissawella", "Padukka", "Kottawa", "Malabe", "Kolonnawa", "Wellampitiya", "Ratmalana"],
  "galle": ["Galle", "Hikkaduwa", "Ambalangoda", "Karapitiya", "Baddegama", "Elpitiya", "Bentota", "Unawatuna", "Habaraduwa", "Akmeemana", "Balapitiya"],
  "gampaha": ["Gampaha", "Negombo", "Ja-Ela", "Wattala", "Kadawatha", "Kiribathgoda", "Minuwangoda", "Veyangoda", "Nittambuwa", "Divulapitiya", "Katunayake", "Ragama", "Ganemulla", "Mirigama", "Kelaniya", "Seeduwa", "Delgoda", "Yakkala", "Kandana"],
  "hambantota": ["Hambantota", "Tangalle", "Tissamaharama", "Ambalantota", "Beliatta", "Weeraketiya", "Sooriyawewa", "Kataragama", "Walasmulla"],
  "jaffna": ["Jaffna", "Chavakachcheri", "Point Pedro", "Nallur", "Kopay", "Karainagar", "Tellippalai", "Velanai", "Valvettithurai"],
  "kalutara": ["Kalutara", "Panadura", "Horana", "Beruwala", "Aluthgama", "Matugama", "Bandaragama", "Wadduwa", "Ingiriya", "Bulathsinhala", "Agalawatta"],
  "kandy": ["Kandy", "Peradeniya", "Katugastota", "Gampola", "Nawalapitiya", "Kundasale", "Akurana", "Pilimatalawa", "Digana", "Wattegama", "Teldeniya", "Ampitiya", "Madawala"],
  "kegalle": ["Kegalle", "Mawanella", "Warakapola", "Rambukkana", "Ruwanwella", "Galigamuwa", "Yatiyantota", "Dehiowita", "Aranayake"],
  "kilinochchi": ["Kilinochchi", "Paranthan", "Pallai", "Poonakary"],
  "kurunegala": ["Kurunegala", "Kuliyapitiya", "Narammala", "Pannala", "Wariyapola", "Polgahawela", "Alawwa", "Nikaweratiya", "Mawathagama", "Galgamuwa", "Ibbagamuwa", "Maho", "Melsiripura"],
  "mannar": ["Mannar", "Nanattan", "Murunkan", "Madhu", "Pesalai"],
  "matale": ["Matale", "Dambulla", "Sigiriya", "Galewela", "Rattota", "Ukuwela", "Naula", "Pallepola", "Raththota"],
  "matara": ["Matara", "Weligama", "Akuressa", "Dikwella", "Kamburupitiya", "Hakmana", "Devinuwara", "Mirissa", "Thihagoda", "Deniyaya"],
  "monaragala": ["Monaragala", "Wellawaya", "Bibile", "Buttala", "Kataragama", "Medagama", "Siyambalanduwa", "Badalkumbura"],
  "mullaitivu": ["Mullaitivu", "Puthukkudiyiruppu", "Oddusuddan", "Mankulam"],
  "nuwara eliya": ["Nuwara Eliya", "Hatton", "Talawakele", "Ginigathhena", "Nanu Oya", "Kotagala", "Maskeliya", "Walapane", "Ragala"],
  "polonnaruwa": ["Polonnaruwa", "Kaduruwela", "Hingurakgoda", "Medirigiriya", "Dimbulagala", "Welikanda", "Aralaganwila"],
  "puttalam": ["Puttalam", "Chilaw", "Wennappuwa", "Marawila", "Nattandiya", "Dankotuwa", "Kalpitiya", "Anamaduwa", "Madurankuliya", "Mundel"],
  "ratnapura": ["Ratnapura", "Embilipitiya", "Balangoda", "Pelmadulla", "Kuruwita", "Eheliyagoda", "Rakwana", "Kahawatta", "Godakawela", "Nivithigala"],
  "trincomalee": ["Trincomalee", "Kinniya", "Kantale", "Mutur", "Nilaveli", "Kuchchaveli", "Seruwila"],
  "vavuniya": ["Vavuniya", "Nedunkeni", "Cheddikulam", "Omanthai", "Vavuniya South"]
};
// area name (from the Sheet) -> list of cities, or null
function tieDistrictKey_(areaName) {
  const k = String(areaName || "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (!k) return null;
  const keys = Object.keys(window.TIE_NEAR_CITIES).filter(d => k === d || k.indexOf(d) >= 0 || (d.indexOf(k) === 0 && k.length >= 4));
  if (!keys.length) return null;
  keys.sort((a, b) => b.length - a.length);
  return keys[0];
}
const tieTitle_ = k => k.replace(/\b[a-z]/g, c => c.toUpperCase());
window.tieNearCitiesFor = function (areaName) { const k = tieDistrictKey_(areaName); return k ? window.TIE_NEAR_CITIES[k] : null; };
// all 25 districts (display names) · and the district a delivery area name belongs to (or "")
window.tieAllDistricts = function () { return Object.keys(window.TIE_NEAR_CITIES).map(tieTitle_).sort(); };
window.tieDistrictFor = function (areaName) { const k = tieDistrictKey_(areaName); return k ? tieTitle_(k) : ""; };

// =====================================================================
//  DELIVERY DISTRICTS  (what the customer picks)  ->  PRICING AREA ("Zone")
//  The customer chooses ONE district from this list. Each district belongs to a delivery
//  "Area" from the Areas & Prices table (e.g. North & East Province, Other), and only the Area has prices.
//  Admin can re-map districts in Admin > Couriers > Districts. This is also the default list.
// =====================================================================
(function () {
  // [display name, group]   groups: c15 = Colombo 1-15 · co = Colombo Other · ne = North & East · other = everything else
  const LIST = [
    ["Colombo 1 - 15", "c15"], ["Colombo Other", "co"], ["Gampaha", "other"], ["Kalutara", "other"],
    ["Ampara", "ne"], ["Anuradhapura", "other"], ["Badulla", "other"], ["Batticaloa", "ne"], ["Galle", "other"],
    ["Hambantota", "other"], ["Jaffna", "ne"], ["Kandy", "other"], ["Kegalle", "other"], ["Kilinochchi", "ne"],
    ["Kurunegala", "other"], ["Mannar", "ne"], ["Matale", "other"], ["Matara", "other"], ["Monaragala", "other"],
    ["Mullaitivu", "ne"], ["Nuwara Eliya", "other"], ["Polonnaruwa", "other"], ["Puttalam", "other"],
    ["Ratnapura", "other"], ["Trincomalee", "ne"], ["Vavuniya", "ne"]
  ];
  const nk = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const isC15 = k => /colombo/.test(k) && /\b0?1\b.*\b15\b/.test(k);
  // Pick the best matching Area name (from the Areas table) for each district.
  window.tieDefaultDistricts = function (areaNames) {
    const names = (areaNames || []).map(String).filter(Boolean);
    const find = fn => names.find(n => fn(nk(n))) || "";
    const zc15 = find(isC15);
    const zco = find(k => /colombo/.test(k) && !isC15(k));
    const zne = find(k => /north|east/.test(k));
    const zother = find(k => /^other/.test(k)) || find(k => /island|rest of|remaining/.test(k));
    return LIST.map(function (r, i) {
      const name = r[0], g = r[1], key = nk(name);
      let zone = "";
      if (g === "c15") zone = zc15;
      else if (g === "co") zone = zco;
      else {
        zone = find(k => k === key || k === key + " district" || k.indexOf(key + " ") === 0);   // an Area named exactly after the district (e.g. "Kandy")
        if (!zone) zone = g === "ne" ? (zne || "") : zother;
      }
      return { Name: name, Zone: zone, Active: true, ShowAt: 0 };      // ShowAt 0 / empty = alphabetical (A-Z)
    });
  };
  // Customer list order: A -> Z by default. A district with ShowAt = N is pinned to place N; every other district fills the remaining places A -> Z.
  window.tieOrderDistricts = function (rows) {
    const list = (rows || []).filter(r => r && r.Name), n = list.length;
    const cmp = (a, b) => String(a.Name).localeCompare(String(b.Name), "en", { numeric: true, sensitivity: "base" });
    const pinned = list.filter(r => Number(r.ShowAt) > 0).sort((a, b) => (Number(a.ShowAt) - Number(b.ShowAt)) || cmp(a, b));
    const free = list.filter(r => !(Number(r.ShowAt) > 0)).sort(cmp);
    const out = new Array(n).fill(null);
    pinned.forEach(r => {
      let i = Math.min(Number(r.ShowAt), n) - 1;
      while (i < n && out[i]) i++;
      if (i >= n) i = out.indexOf(null);                  // no room after it -> first free place
      out[i] = r;
    });
    let k = 0;
    return out.map(x => x || free[k++]);
  };
})();
