/**
 * Loomhaus cart module (window.lhCart) — the only code that talks to the Cart AJAX API.
 *
 * Why one module: every cart change (quick view, featured product, drawer) goes through
 * ONE promise queue, so requests never overlap and the auto-add rule always sees the
 * final cart. After each change it fetches /cart.js, applies the rule, re-renders the
 * drawer section through the Section Rendering API and dispatches:
 *
 *   document 'lh:cart:updated'  detail: { cart, sections }  -> lh-cart-drawer.js re-renders
 *
 * Auto-add rule (PDF 7.5): while any line in the trigger colour + size (theme settings,
 * default Black + M) is in the cart, the product picked in theme settings is added once
 * with the private line property `_auto_added`, at full price and quantity 1. When no
 * trigger line is left, it is removed. If the shopper removes it by hand while a trigger
 * is still there, the cart attribute `_lh_auto_declined` stops it coming straight back.
 * This runs in the browser only: a cart changed outside this theme (e.g. Admin, another
 * storefront) is corrected the next time the drawer loads, not on the server.
 */
(() => {
  if (window.lhCart) return;

  const root = window.Shopify?.routes?.root || '/';
  const AUTO_PROPERTY = '_auto_added';
  const DECLINED_ATTRIBUTE = '_lh_auto_declined';

  /** @type {Promise<unknown>} tail of the serialised request queue */
  let queue = Promise.resolve();

  /** Settings rendered by sections/lh-cart-drawer.liquid (#LhCartConfig). */
  function readConfig() {
    const element = document.getElementById('LhCartConfig');
    return element ? JSON.parse(element.textContent) : {};
  }

  /** Runs tasks strictly one after another; a failed task does not block the next one. */
  function enqueue(task) {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  }

  async function request(path, body) {
    const response = await fetch(`${root}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    // Error pages (e.g. 429 "too many requests") are HTML, not JSON: keep the status text then.
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.description || data.message || response.statusText);
    return data;
  }

  const isAutoLine = (item) => Boolean(item.properties && item.properties[AUTO_PROPERTY]);

  function isTriggerLine(item, config) {
    if (isAutoLine(item) || item.product_id === config.autoAdd?.productId) return false;
    const values = (item.options_with_values || []).map((option) => option.value.toLowerCase());
    return values.includes(config.trigger.color) && values.includes(config.trigger.size);
  }

  /** Brings the cart in line with the auto-add rule; returns the (possibly refreshed) cart. */
  async function applyAutoAddRule(cart) {
    const config = readConfig();
    if (!config.autoAdd?.variantId) return cart;

    const hasTrigger = cart.items.some((item) => isTriggerLine(item, config));
    const autoLines = cart.items.filter(isAutoLine);
    const declined = cart.attributes?.[DECLINED_ATTRIBUTE] === 'true';

    if (hasTrigger && autoLines.length === 0 && !declined) {
      try {
        await request('cart/add.js', {
          items: [{ id: config.autoAdd.variantId, quantity: 1, properties: { [AUTO_PROPERTY]: 'true' } }],
        });
      } catch (error) {
        // e.g. the jacket is sold out: keep the shopper's own change, just skip the gift line.
        console.warn('Loomhaus: auto-add skipped', error);
        return cart;
      }
      return request('cart.js');
    }

    const updates = {};
    autoLines.forEach((item, index) => {
      // No trigger left -> remove; duplicates -> remove; quantity is locked at 1.
      if (!hasTrigger || index > 0) updates[item.key] = 0;
      else if (item.quantity !== 1) updates[item.key] = 1;
    });
    const resetDeclined = !hasTrigger && declined;
    if (Object.keys(updates).length === 0 && !resetDeclined) return cart;

    const body = { updates };
    if (resetDeclined) body.attributes = { [DECLINED_ATTRIBUTE]: '' };
    await request('cart/update.js', body);
    return request('cart.js');
  }

  /** Shared tail of every cart change: rule, fresh drawer HTML, one event. */
  async function finish() {
    const cart = await applyAutoAddRule(await request('cart.js'));
    const sections = await request('?sections=lh-cart-drawer');
    document.dispatchEvent(new CustomEvent('lh:cart:updated', { detail: { cart, sections } }));
    return cart;
  }

  window.lhCart = {
    /** @param {{id: number, quantity: number}[]} items */
    add(items) {
      return enqueue(async () => {
        await request('cart/add.js', { items });
        return finish();
      });
    },

    /**
     * Sets a line (by line key) to a quantity; 0 removes it.
     * @param {boolean} [isAuto] true for the auto-added line (the drawer knows from its markup)
     */
    change(key, quantity, isAuto = false) {
      return enqueue(async () => {
        if (isAuto) {
          // The auto-added line can only be removed (quantity is locked); remember the choice.
          await request('cart/update.js', {
            updates: { [key]: 0 },
            attributes: { [DECLINED_ATTRIBUTE]: 'true' },
          });
        } else {
          await request('cart/change.js', { id: key, quantity });
        }
        return finish();
      });
    },

    /** Re-reads the cart (and applies the rule) without changing anything first. */
    refresh() {
      return enqueue(finish);
    },
  };
})();
