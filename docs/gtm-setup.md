# GTM setup for checkout and purchase tracking (container GTM-WTQ2BRSJ)

The site already pushes both events. This is the Tag Manager side, done in the GTM web UI.

| dataLayer event | Pushed by | Fields |
|---|---|---|
| `begin_checkout` | `assets/js/checkout.js`, once the Stripe session loads on `/checkout` | `value`, `currency` (USD), `items[]` |
| `purchase` | `thank-you.html`, only after `/api/verify-session` confirms with Stripe that the session is paid, once per session | `transaction_id`, `value`, `currency`, `items[]` |

GTM itself only loads after the visitor accepts cookies (`assets/js/consent.js`), so declined visitors send nothing.

## Variables (Data Layer Variable, version 2)
`dlv - value` (`value`), `dlv - currency` (`currency`), `dlv - transaction_id` (`transaction_id`), `dlv - items` (`items`).

## Triggers (Custom Event)
- `CE - begin_checkout`: event name `begin_checkout`.
- `CE - purchase`: event name `purchase`.

Do not add a page-path condition. The events are the signal, and a path filter only adds a way to break.

## Tags
1. GA4 Event `begin_checkout`: your GA4 configuration tag or measurement ID, event name `begin_checkout`, parameters `value`, `currency`, `items` from the variables. Trigger `CE - begin_checkout`.
2. GA4 Event `purchase`: event name `purchase`, parameters `transaction_id`, `value`, `currency`, `items`. Trigger `CE - purchase`.
3. Meta Pixel `InitiateCheckout`: Custom HTML (or the Pixel template), `fbq('track','InitiateCheckout',{value:{{dlv - value}},currency:'USD'});`. Trigger `CE - begin_checkout`.
4. Meta Pixel `Purchase`: `fbq('track','Purchase',{value:{{dlv - value}},currency:'USD'},{eventID:{{dlv - transaction_id}}});`. Trigger `CE - purchase`.

The Pixel base code must already load on All Pages. If the existing InitiateCheckout tag uses the `buy.stripe.com` click trigger, change its trigger to `CE - begin_checkout` (that link no longer exists, so it never fires) and delete the old trigger.

## Publish and test
1. Preview in GTM (Tag Assistant), accept cookies, click a buy button. On `/checkout`, `begin_checkout` should fire both the GA4 and Meta tags.
2. Publish the container.
3. One real purchase (use `EARLYBIRD`, $47): confirm `purchase` in GA4 DebugView / Realtime and Purchase in the Meta Events Manager Test Events tab, with value 47 and USD. Refresh the thank-you page and confirm it does not fire twice.
4. Add `Purchase` and GA4 `purchase` as the conversion/key events if they are not already.
