/**
 * <lh-product-form> — variant selection + add to cart, shared by the quick view
 * (sections/lh-quick-view.liquid) and the featured product (sections/lh-featured-product.liquid).
 *
 * Reads the variants from snippets/lh-product-data.liquid and, on every option change,
 * finds the matching variant and updates whatever the markup provides (all optional):
 *   [data-lh-price] [data-lh-compare] [data-lh-save]          price row
 *   [data-lh-option-value="i"]                                 "COLOR: BLACK" label
 *   [data-lh-availability="i"]                                 option group whose values get
 *                                                              disabled + "sold out" when unavailable
 *   [data-lh-ribbon="value"][data-lh-ribbon-index="i"]         variant ribbon above a size pill
 *   [data-lh-offer-price="n"]                                  "Get it for …" for offer n
 *   [data-lh-buy-now]                                          cart permalink /cart/<id>:<qty>
 *   [data-lh-quantity] + [data-lh-quantity-display] + [data-lh-qty-step]
 * and bubbles 'lh:variant:change' (detail: { variant }) for the gallery.
 * Submit adds the variant through window.lhCart, then asks the drawer to open.
 */
if (!customElements.get('lh-product-form')) {
  class LhProductForm extends HTMLElement {
    connectedCallback() {
      this.variants = JSON.parse(this.querySelector('[data-lh-product-data]').textContent);
      this.form = this.querySelector('form');
      this.controller = new AbortController();
      const { signal } = this.controller;

      this.form.addEventListener('change', this.onChange, { signal });
      this.form.addEventListener('submit', this.onSubmit, { signal });
      this.addEventListener('click', this.onStepClick, { signal });
      this.update();
    }

    disconnectedCallback() {
      this.controller.abort();
    }

    /** Selected value per option position (Size = 0, Color = 1 in this store); '' = not chosen. */
    get selection() {
      const values = [];
      this.form.querySelectorAll('[data-lh-option-index]').forEach((input) => {
        const index = Number(input.dataset.lhOptionIndex);
        if (input instanceof HTMLSelectElement) values[index] = input.value;
        else if (input.checked) values[index] = input.value;
      });
      return values;
    }

    get quantity() {
      const input = this.querySelector('[data-lh-quantity]');
      return input ? Math.max(1, Number(input.value) || 1) : 1;
    }

    findVariant(selection) {
      return this.variants.find((variant) => variant.options.every((value, index) => value === selection[index]));
    }

    onChange = (event) => {
      if (event.target instanceof Element && event.target.matches('[data-lh-option-index]')) this.update();
    };

    update() {
      const selection = this.selection;
      const variant = this.findVariant(selection);
      this.variant = variant;

      this.querySelectorAll('[data-lh-option-value]').forEach((element) => {
        element.textContent = selection[Number(element.dataset.lhOptionValue)] || '';
      });
      this.updateAvailability(selection);
      this.updateRibbons(selection);

      const submit = this.querySelector('[data-lh-submit]');
      const submitText = this.querySelector('[data-lh-submit-text]');
      const soldOut = Boolean(variant && !variant.available);
      if (submit) submit.disabled = soldOut;
      if (submitText) submitText.textContent = soldOut ? submit.dataset.soldOutText : submit.dataset.addText;

      if (variant) {
        this.form.elements.id.value = String(variant.id);
        this.setText('[data-lh-price]', variant.price);
        this.setText('[data-lh-compare]', variant.compare);
        this.setText('[data-lh-save]', variant.save);
        this.querySelectorAll('[data-lh-offer-price]').forEach((element) => {
          element.textContent = variant.offers[Number(element.dataset.lhOfferPrice)] || '';
        });
      }
      this.updateBuyNow();
      this.dispatchEvent(new CustomEvent('lh:variant:change', { bubbles: true, detail: { variant } }));
    }

    /** Sets text and hides the element when there is no value (e.g. no compare-at price). */
    setText(selector, value) {
      this.querySelectorAll(selector).forEach((element) => {
        element.textContent = value || '';
        element.hidden = !value;
      });
    }

    /** A value is available if some in-stock variant has it together with the other current choices. */
    updateAvailability(selection) {
      this.querySelectorAll('[data-lh-availability]').forEach((group) => {
        const index = Number(group.dataset.lhAvailability);
        group.querySelectorAll('input[type="radio"], option[value]:not([value=""])').forEach((input) => {
          const available = this.variants.some(
            (variant) =>
              variant.available &&
              variant.options[index] === input.value &&
              variant.options.every((value, i) => i === index || !selection[i] || value === selection[i])
          );
          input.disabled = !available;
          if (input instanceof HTMLOptionElement) {
            input.textContent = available ? input.value : `${input.value} — ${group.dataset.soldOutText}`;
          } else {
            const note = input.closest('label')?.querySelector('[data-lh-sold-out]');
            if (note) note.hidden = available;
          }
        });
      });
    }

    updateRibbons(selection) {
      this.querySelectorAll('[data-lh-ribbon]').forEach((element) => {
        const options = [...selection];
        options[Number(element.dataset.lhRibbonIndex)] = element.dataset.lhRibbon;
        const ribbon = this.findVariant(options)?.ribbon;
        element.textContent = ribbon || '';
        element.hidden = !ribbon;
      });
    }

    updateBuyNow() {
      const link = this.querySelector('[data-lh-buy-now]');
      if (!link) return;
      const ready = Boolean(this.variant?.available);
      const root = window.Shopify?.routes?.root || '/';
      // Cart permalink: goes straight to checkout with only this variant and quantity.
      if (ready) link.href = `${root}cart/${this.variant.id}:${this.quantity}`;
      else link.removeAttribute('href');
      link.setAttribute('aria-disabled', String(!ready));
    }

    onStepClick = (event) => {
      const button = event.target instanceof Element && event.target.closest('[data-lh-qty-step]');
      if (!button) return;
      const input = this.querySelector('[data-lh-quantity]');
      const display = this.querySelector('[data-lh-quantity-display]');
      const next = Math.max(1, this.quantity + Number(button.dataset.lhQtyStep));
      input.value = String(next);
      if (display) display.textContent = String(next).padStart(2, '0');
      const minus = this.querySelector('[data-lh-qty-step="-1"]');
      if (minus) minus.disabled = next <= 1;
      this.updateBuyNow();
    };

    onSubmit = async (event) => {
      event.preventDefault();
      if (!this.variant?.available || !window.lhCart) return;

      const submit = this.querySelector('[data-lh-submit]');
      const error = this.querySelector('[data-lh-error]');
      submit.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      if (error) error.hidden = true;

      try {
        await window.lhCart.add([{ id: this.variant.id, quantity: this.quantity }]);
        // The quick view closes itself on this event; then the drawer opens.
        this.dispatchEvent(new CustomEvent('lh:product:added', { bubbles: true }));
        document.dispatchEvent(new CustomEvent('lh:cart:open'));
      } catch (failure) {
        if (error) {
          error.textContent = failure.message;
          error.hidden = false;
        }
      } finally {
        submit.disabled = false;
        submit.removeAttribute('aria-busy');
      }
    };
  }

  customElements.define('lh-product-form', LhProductForm);
}
