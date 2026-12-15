/**
 * <lh-quick-view> — wraps the Shop the look grid. A click on a hotspot
 * ([data-lh-quick-view="<product url>"]) fetches that product's quick view through the
 * Section Rendering API (?section_id=lh-quick-view), puts it in the <dialog> and opens it.
 *
 * Closes on: close button, click outside the popup (the backdrop), Escape (native
 * <dialog>), and after a successful add to cart (the drawer opens instead).
 * Focus: showModal() moves focus in and traps it; on close it returns to the hotspot.
 */
if (!customElements.get('lh-quick-view')) {
  class LhQuickView extends HTMLElement {
    connectedCallback() {
      this.dialog = this.querySelector('[data-lh-qv-dialog]');
      this.body = this.querySelector('[data-lh-qv-body]');
      /** @type {Map<string, string>} product url -> section HTML, so a second open is instant */
      this.cache = new Map();
      this.controller = new AbortController();
      const { signal } = this.controller;

      this.addEventListener('click', this.onClick, { signal });
      this.addEventListener('lh:product:added', () => this.dialog.close(), { signal });
      this.addEventListener('lh:variant:change', this.onVariantChange, { signal });
      this.dialog.addEventListener('close', this.onClose, { signal });
    }

    disconnectedCallback() {
      this.controller.abort();
    }

    onClick = (event) => {
      if (!(event.target instanceof Element)) return;
      if (this.isBackdropClick(event) || event.target.closest('[data-lh-qv-close]')) {
        this.dialog.close();
        return;
      }
      const trigger = event.target.closest('[data-lh-quick-view]');
      if (trigger) this.open(trigger);
    };

    /** A click on the backdrop targets the dialog itself, but so does one on its padding: check the point too. */
    isBackdropClick(event) {
      if (event.target !== this.dialog) return false;
      const box = this.dialog.getBoundingClientRect();
      return (
        event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
      );
    }

    async open(trigger) {
      if (trigger.getAttribute('aria-busy') === 'true') return;
      const url = trigger.dataset.lhQuickView;
      trigger.setAttribute('aria-busy', 'true');

      try {
        if (!this.cache.has(url)) {
          const response = await fetch(`${url}${url.includes('?') ? '&' : '?'}section_id=lh-quick-view`);
          if (!response.ok) throw new Error(response.statusText);
          this.cache.set(url, await response.text());
        }
        const html = new DOMParser().parseFromString(this.cache.get(url), 'text/html');
        const content = html.querySelector('[data-lh-qv-content]');
        if (!content) throw new Error('Quick view content missing');

        this.body.replaceChildren(document.importNode(content, true));
        this.trigger = trigger;
        this.dialog.showModal();
        document.documentElement.setAttribute('scroll-lock', '');
      } catch (error) {
        // If the quick view cannot load, the product page still can.
        window.location.href = url;
      } finally {
        trigger.removeAttribute('aria-busy');
      }
    }

    onClose = () => {
      // Another dialog (the cart drawer) may already be open on top: leave it in charge.
      if (document.querySelector('dialog[open]')) return;
      document.documentElement.removeAttribute('scroll-lock');
      if (this.trigger?.isConnected) this.trigger.focus();
    };

    /** Show the image of the chosen colour, even before a size is picked. */
    onVariantChange = (event) => {
      const form = event.target;
      const image = this.body.querySelector('.lh-qv__image');
      if (!image || !form.variants) return;
      const selection = form.selection;
      const match =
        event.detail.variant ||
        form.variants.find((variant) => variant.image && variant.options.every((value, i) => !selection[i] || value === selection[i]));
      if (!match?.image) return;
      image.removeAttribute('srcset');
      image.src = match.image;
    };
  }

  customElements.define('lh-quick-view', LhQuickView);
}
