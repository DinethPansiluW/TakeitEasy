/* num-input.js — number box fixes (used by the shop + admin)
   1) Mouse-wheel / trackpad scrolling over a number box never changes its value (the page just scrolls).
   2) Admin only (<html data-num-clear="1">): clicking into a number box empties it so you can type a new value
      straight away. If you leave it without typing anything, the old value comes back. */
(function () {
  "use strict";
  var isNum = function (el) { return el && el.tagName === "INPUT" && el.type === "number"; };

  // 1) block value changes from scrolling: drop focus the moment a wheel event hits the focused box
  document.addEventListener("wheel", function (e) {
    var t = e.target;
    if (isNum(t) && document.activeElement === t) t.blur();
  }, { passive: true, capture: true });

  // 2) click -> empty, blur -> restore if still empty
  if (document.documentElement.getAttribute("data-num-clear") !== "1") return;
  document.addEventListener("focusin", function (e) {
    var t = e.target; if (!isNum(t) || t.readOnly || t.disabled) return;
    if (t.value !== "") { t.dataset.numPrev = t.value; t.value = ""; }
  });
  document.addEventListener("input", function (e) {            // remember that the user really typed something
    var t = e.target; if (isNum(t) && t.dataset.numPrev !== undefined) t.dataset.numTyped = "1";
  }, true);
  document.addEventListener("focusout", function (e) {
    var t = e.target; if (!isNum(t)) return;
    var prev = t.dataset.numPrev, typed = t.dataset.numTyped;
    delete t.dataset.numPrev; delete t.dataset.numTyped;
    if (prev !== undefined && t.value === "") {
      t.value = prev;
      // only if the user typed & deleted: tell the page the old value is back (no "unsaved" flag for a plain click)
      if (typed) t.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
})();
