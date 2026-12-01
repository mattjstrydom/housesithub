/* Launch offer: the one place to change the price and the spots left.
   When a spot sells, lower spotsLeft here and deploy. The home page and the checkout page both read this file.
   The price itself is set by the EARLYBIRD promotion code in Stripe, so keep launch below in step with it. */
window.HSH_OFFER = { regular: 67, launch: 47, total: 20, spotsLeft: 19 };

document.addEventListener('DOMContentLoaded', function () {
  var o = window.HSH_OFFER;
  var taken = o.total - o.spotsLeft;
  var set = function (attr, value) {
    document.querySelectorAll('[' + attr + ']').forEach(function (el) { el.textContent = String(value); });
  };
  set('data-spots-left', o.spotsLeft);
  set('data-spots-total', o.total);
  set('data-spots-taken', taken);
  document.querySelectorAll('[data-spots-fill]').forEach(function (el) {
    el.style.width = Math.round((taken / o.total) * 100) + '%';
  });
});
