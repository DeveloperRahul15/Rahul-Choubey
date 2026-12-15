/**
 * <lh-cart-drawer> — opens/closes the cart <dialog>, sends quantity/remove clicks to
 * window.lhCart (assets/lh-cart.js) and swaps in the re-rendered drawer HTML.
 *
 * Opens on: any click on [data-lh-cart-open] (header cart icon) or a document
 * 'lh:cart:open' event (sent by the product forms after "Add to cart").
 * Closes on: close button, click on the backdrop, Escape (native <dialog>).
 * Focus: showModal() moves focus in and traps it; on close it goes back to the trigger.
 */
if (!customElements.get('lh-cart-drawer')) {
  class LhCartDrawer extends HTMLElement {
    connectedCallback() {
      this.dialog = this.querySelector('dialog');
      this.status = this.querySelector('[data-lh-cart-status]');
      this.controller = new AbortController();
      const { signal } = this.controller;

      document.addEventListener('click', this.onDocumentClick, { signal });
      document.addEventListener('lh:cart:open', this.open, { signal });
      document.addEventListener('lh:cart:updated', this.onCartUpdated, { signal });
      this.addEventListener('click', this.onClick, { signal });
      this.dialog.addEventListener('close', this.onClose, { signal });

      // The server-rendered cart already breaks the auto-add rule (cart changed elsewhere).
      const config = JSON.parse(document.getElementById('LhCartConfig')?.textContent || '{}');
      if (config.needsSync) window.lhCart?.refresh();
    }

    disconnectedCallback() {
      this.controller.abort();
    }

    open = () => {
      if (this.dialog.open) return;
      this.trigger = document.activeElement;
      this.dialog.showModal();
      // Horizon's scroll-lock attribute (assets/base.css) stops the page scrolling behind.
      document.documentElement.setAttribute('scroll-lock', '');
    };

    close() {
      this.dialog.close();
    }

    onClose = () => {
      if (document.querySelector('dialog[open]')) return;
      document.documentElement.removeAttribute('scroll-lock');
      if (this.trigger instanceof HTMLElement && this.trigger.isConnected) this.trigger.focus();
    };

    onDocumentClick = (event) => {
      const trigger = event.target instanceof Element && event.target.closest('[data-lh-cart-open]');
      if (!trigger) return;
      event.preventDefault();
      this.open();
    };

    onClick = (event) => {
      // A click on the dialog box itself (not its panel) is a click on the backdrop.
      if (event.target === this.dialog) return this.close();

      const button = event.target instanceof Element && event.target.closest('button[data-lh-action]');
      if (!button || button.disabled) return;

      const action = button.dataset.lhAction;
      if (action === 'close') return this.close();

      const line = button.closest('[data-line-key]');
      if (!line || line.hasAttribute('aria-busy')) return;
      const quantity = Number(line.dataset.quantity);
      const next = { increase: quantity + 1, decrease: quantity - 1, remove: 0 }[action];
      if (next === undefined) return;

      this.focusTarget = { key: line.dataset.lineKey, action };
      line.setAttribute('aria-busy', 'true');
      window.lhCart.change(line.dataset.lineKey, next, line.hasAttribute('data-auto-added')).catch((error) => {
        line.removeAttribute('aria-busy');
        this.announce(error.message);
      });
    };

    onCartUpdated = (event) => {
      const { cart, sections } = event.detail;
      this.render(sections['lh-cart-drawer']);

      document.querySelectorAll('[data-lh-cart-count]').forEach((element) => {
        element.textContent = String(cart.item_count);
        element.hidden = cart.item_count === 0;
      });

      const title = this.querySelector('#LhCartTitle');
      this.announce(`${this.dataset.updatedText || ''} ${title ? title.textContent.trim() : ''}`.trim());
    };

    /** Swaps only the drawer content so the open dialog keeps its state, then restores focus. */
    render(html) {
      if (!html) return;
      const fresh = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-lh-cart-content]');
      const current = this.querySelector('[data-lh-cart-content]');
      if (!fresh || !current) return;
      current.replaceWith(document.importNode(fresh, true));

      if (!this.dialog.open) return;
      const { key, action } = this.focusTarget || {};
      this.focusTarget = null;
      const line = key ? this.querySelector(`[data-line-key="${CSS.escape(key)}"]`) : null;
      const sameButton = line?.querySelector(`[data-lh-action="${action}"]:not(:disabled)`);
      (sameButton || this.querySelector('[data-lh-action="close"]'))?.focus();
    }

    announce(message) {
      if (!this.status) return;
      this.status.textContent = '';
      // A fresh text node makes screen readers announce repeated messages too.
      requestAnimationFrame(() => {
        this.status.textContent = message;
      });
    }
  }

  customElements.define('lh-cart-drawer', LhCartDrawer);
}
