import { handleLms } from "../lms/src/lms.js";

function json(status, body, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...(extra || {}) },
  });
}

const COURSE_PRODUCT_ID = "prod_UxeARD5xcwcojV";

const SITE_ORIGIN = "https://www.housesithub.com";
const APEX_HOST = "housesithub.com";
const OFFER = { regular: 67, launch: 47, total: 10, soldOutsideCode: 1, code: "EARLYBIRD",
  endsAt: "2026-12-15T21:59:59Z" }; // end of Dec 15 in South Africa (SAST); after this buyers pay the full price

// The EARLYBIRD promotion code in Stripe IS the launch offer: it gives $47, and its redemption count is the
// number of spots sold. Stripe turns it off by itself at max_redemptions, after which buyers pay $67.
// ponytail: per-isolate cache, 60s; a change in Stripe takes up to a minute to show.
let promoCache = { promo: null, at: 0 };

async function getPromo(secret) {
  if (Date.now() - promoCache.at < 60 * 1000) return promoCache.promo;
  // Prefer an active code (a replaced or retired code with the same name must not hide it); fall back to any, to detect sold out.
  const find = async (active) => {
    const res = await fetch(
      "https://api.stripe.com/v1/promotion_codes?code=" + encodeURIComponent(OFFER.code) + (active ? "&active=true" : "") + "&limit=1",
      { headers: { Authorization: "Bearer " + secret } },
    );
    if (!res.ok) throw new Error("promo lookup " + res.status);
    const body = await res.json();
    return (body.data && body.data[0]) || null;
  };
  const promo = (await find(true)) || (await find(false));
  if (!promo) console.error(OFFER.code + " promotion code does not exist in Stripe; buyers will be charged the full price");
  promoCache = { promo, at: Date.now() };
  return promo;
}

// Id of the promo to apply, or null when it is missing, off, or sold out.
async function getPromoId(secret) {
  try {
    const p = await getPromo(secret);
    return p && p.active && Date.now() < Date.parse(OFFER.endsAt) ? p.id : null;
  } catch {
    return null;
  }
}

// soldOutsideCode: launch sales made before/without the code (the first sale), so they still count as taken.
// Live launch-offer numbers for the website (assets/js/offer.js). Spots left = code limit minus Stripe's redemption count.
async function offer(request, env) {
  if (request.method !== "GET") return json(405, { error: "Method not allowed" }, { allow: "GET" });
  if (!env.STRIPE_SECRET_KEY) return json(503, { error: "not_configured" });
  try {
    const p = await getPromo(env.STRIPE_SECRET_KEY);
    if (!p) return json(503, { error: "no_code" });
    const total = OFFER.total; // shown total; keep the code's max redemptions in Stripe at this number
    const spotsLeft = p.active && Date.now() < Date.parse(OFFER.endsAt) ? Math.max(0, total - OFFER.soldOutsideCode - (p.times_redeemed || 0)) : 0;
    return json(200, { regular: OFFER.regular, launch: OFFER.launch, total, spotsLeft, endsAt: OFFER.endsAt }, { "cache-control": "public, max-age=60" });
  } catch (e) {
    console.error("offer lookup failed", e && e.message);
    return json(503, { error: "unavailable" });
  }
}

// Ad attribution: the page forwards utm_* and click ids; we keep a whitelist as Stripe session metadata,
// so every sale can be tied back to the campaign in the Stripe dashboard and webhooks.
const TRACK_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];
async function addTracking(request, params) {
  let body = {};
  try { body = await request.json(); } catch { /* no body: nothing to forward */ }
  for (const k of TRACK_KEYS) {
    const v = body && typeof body[k] === "string" ? body[k].trim().slice(0, 200) : "";
    if (v) params.set("metadata[" + k + "]", v);
  }
}

// Custom checkout page (checkout.html): same product, price and promo as the hosted flow, but the
// payment form is built on our own page with Stripe Elements. Returns the client secret for Stripe.js.
// If anything is missing the page falls back to the hosted flow, so a misconfiguration never blocks a sale.
async function customCheckout(request, env) {
  if (request.method !== "POST") {
    return json(405, { error: "Method not allowed" }, { allow: "POST" });
  }
  const secret = env.STRIPE_SECRET_KEY;
  const publishableKey = env.STRIPE_PUBLISHABLE_KEY;
  if (!secret || !publishableKey) {
    return json(503, { error: "not_configured", fallback: true });
  }
  const params = new URLSearchParams();
  params.set("ui_mode", "elements");
  params.set("mode", "payment");
  params.set("line_items[0][quantity]", "1");
  params.set("line_items[0][price_data][currency]", "usd");
  params.set("line_items[0][price_data][unit_amount]", String(OFFER.regular * 100));
  params.set("line_items[0][price_data][product]", env.STRIPE_PRODUCT_ID || COURSE_PRODUCT_ID);
  params.set("return_url", `${SITE_ORIGIN}/thank-you.html?session_id={CHECKOUT_SESSION_ID}`);
  await addTracking(request, params);
  const promoId = await getPromoId(secret);
  if (promoId) params.set("discounts[0][promotion_code]", promoId);
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + secret,
      "content-type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2026-11-18.endive", // version the Elements-with-Checkout-Sessions docs pin
    },
    body: params,
  });
  const data = await res.json();
  if (!res.ok || !data.client_secret) {
    console.error("custom checkout session failed", res.status, data && data.error && data.error.message);
    return json(502, { error: "session_failed", fallback: true });
  }
  return json(200, { clientSecret: data.client_secret, publishableKey }, { "cache-control": "no-store" });
}

async function checkout(request, env) {
  if (request.method !== "POST") {
    return json(405, { error: "Method not allowed" }, { allow: "POST" });
  }
  const secret = env.STRIPE_SECRET_KEY;
  if (!secret) {
    return json(500, { error: "Payment is not configured yet. Please try again later." });
  }
  // Fixed origin: never build redirect URLs from a client-supplied header.
  // Localhost/preview origins fall back to the live site's return URLs.
  const origin = SITE_ORIGIN;
  const product = env.STRIPE_PRODUCT_ID || COURSE_PRODUCT_ID;
  const params = new URLSearchParams();
  params.set("mode", "payment");
  params.set("line_items[0][quantity]", "1");
  params.set("line_items[0][price_data][currency]", "usd");
  params.set("line_items[0][price_data][unit_amount]", String(OFFER.regular * 100));
  params.set("line_items[0][price_data][product]", product);
  params.set("success_url", `${origin}/thank-you.html?session_id={CHECKOUT_SESSION_ID}`);
  params.set("cancel_url", `${origin}/#pricing`);
  await addTracking(request, params);
  const promoId = await getPromoId(secret);
  if (promoId) {
    params.set("discounts[0][promotion_code]", promoId);
  } else {
    params.set("allow_promotion_codes", "true");
  }
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + secret,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const data = await res.json();
  if (!res.ok) {
    return json(500, { error: "Something went wrong starting checkout. Please try again." });
  }
  return json(200, { url: data.url });
}

// Confirms a Checkout Session was really paid, so the thank-you page only reports genuine purchases.
// Returns amount and currency only: no customer data leaves Stripe.
async function verifySession(request, env) {
  if (request.method !== "GET") return json(405, { error: "Method not allowed" }, { allow: "GET" });
  const id = new URL(request.url).searchParams.get("session_id") || "";
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(id) || !env.STRIPE_SECRET_KEY) {
    return json(400, { paid: false });
  }
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions/" + id, {
    headers: { Authorization: "Bearer " + env.STRIPE_SECRET_KEY },
  });
  if (!res.ok) return json(404, { paid: false });
  const s = await res.json();
  return json(
    200,
    { paid: s.payment_status === "paid", value: (s.amount_total || 0) / 100, currency: (s.currency || "usd").toUpperCase() },
    { "cache-control": "no-store" },
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // One canonical host (www), so analytics and ad traffic are not split across two origins.
    if (url.hostname === APEX_HOST) {
      return Response.redirect(SITE_ORIGIN + url.pathname + url.search, 301);
    }
    // Course site (login, lessons, Stripe webhook). Returns null for every other route.
    const lms = await handleLms(request, env);
    if (lms) return lms;
    if (url.pathname === "/api/create-checkout-session") {
      return checkout(request, env);
    }
    if (url.pathname === "/api/checkout-session") {
      return customCheckout(request, env);
    }
    if (url.pathname === "/api/offer") {
      return offer(request, env);
    }
    if (url.pathname === "/api/verify-session") {
      return verifySession(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
