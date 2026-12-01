/* Launch offer. The live numbers come from /api/offer, which reads the EARLYBIRD promotion code in Stripe
   (spots left = its redemption limit minus times redeemed), so spots drop on real sales with no deploy.
   The values below are only the fallback shown if that request fails. Keep the price in step with the code in Stripe. */
window.HSH_OFFER = { regular: 67, launch: 47, total: 10, spotsLeft: 9, price: 47, endsAt: '2026-12-15T21:59:59Z' };

// Campaign tags (utm_* and ad click ids): read from the URL, remembered for this tab, and sent to checkout
// so each sale can be tied to its campaign in Stripe.
window.hshTracking = function () {
  var keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];
  var out = {}, p = new URLSearchParams(location.search), saved = {};
  try { saved = JSON.parse(sessionStorage.getItem('hsh_track') || '{}'); } catch (e) {}
  keys.forEach(function (k) {
    var v = p.get(k) || saved[k];
    if (v) out[k] = v.slice(0, 200);
  });
  if (p.toString()) { try { sessionStorage.setItem('hsh_track', JSON.stringify(out)); } catch (e) {} }
  return out;
};
window.hshTracking();

(function () {
  function apply() {
    var o = window.HSH_OFFER;
    var ended = o.spotsLeft <= 0 || Date.now() >= Date.parse(o.endsAt);
    o.price = ended ? o.regular : o.launch;
    var set = function (attr, value) {
      document.querySelectorAll('[' + attr + ']').forEach(function (el) { el.textContent = String(value); });
    };
    set('data-spots-left', o.spotsLeft);
    set('data-spots-total', o.total);
    set('data-spots-taken', o.total - o.spotsLeft);
    document.querySelectorAll('[data-spots-fill]').forEach(function (el) {
      el.style.width = Math.round(((o.total - o.spotsLeft) / o.total) * 100) + '%';
    });
    var ms = Date.parse(o.endsAt) - Date.now(), t = Math.max(0, Math.floor(ms / 60000));
    set('data-countdown', Math.floor(t / 1440) + 'd ' + Math.floor((t % 1440) / 60) + 'h ' + (t % 60) + 'm');
    document.querySelectorAll('[data-buy]').forEach(function (el) {
      el.textContent = el.getAttribute('data-buy') + o.price;
    });
    // Sold out: drop the launch wording and show the regular price
    document.querySelectorAll('[data-launch]').forEach(function (el) { el.hidden = ended; });
    document.querySelectorAll('[data-regular]').forEach(function (el) { el.hidden = !ended; });
    if (ended) document.querySelectorAll('a[href="#launch-offer"]').forEach(function (a) { a.setAttribute('href', '#pricing'); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    apply();
    fetch('/api/offer')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || typeof d.spotsLeft !== 'number') return;
        Object.assign(window.HSH_OFFER, { total: d.total, spotsLeft: d.spotsLeft, endsAt: d.endsAt || window.HSH_OFFER.endsAt });
        apply();
      })
      .catch(function () {});
    setInterval(apply, 30000);
  });
})();
