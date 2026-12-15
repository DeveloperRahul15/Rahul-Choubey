/**
 * <lh-featured-product> — the gallery and the offer "copy code" buttons of
 * sections/lh-featured-product.liquid. Variant logic lives in lh-product-form.js;
 * this element only listens to its 'lh:variant:change' event to show the variant image.
 *
 * Gallery: one horizontal scroll-snap track. Arrows step (wrapping), thumbnails jump,
 * swiping works natively on touch; the active thumb/dot follows the scroll position.
 * Copy: navigator.clipboard, then "Copied" for 2 s (states board 1:2299) + a status message.
 */
if (!customElements.get('lh-featured-product')) {
  class LhFeaturedProduct extends HTMLElement {
    connectedCallback() {
      this.track = this.querySelector('[data-lh-gallery-track]');
      this.slides = [...this.querySelectorAll('.lh-gallery__slide')];
      this.thumbs = [...this.querySelectorAll('[data-lh-gallery-index]')];
      this.dots = [...this.querySelectorAll('[data-lh-gallery-dot]')];
      this.copyStatus = this.querySelector('[data-lh-copy-status]');
      this.index = 0;
      this.controller = new AbortController();
      const { signal } = this.controller;

      this.addEventListener('click', this.onClick, { signal });
      this.addEventListener('lh:variant:change', this.onVariantChange, { signal });
      this.track?.addEventListener('scroll', this.onScroll, { signal, passive: true });

      // Start on the selected variant's image (e.g. ?variant= in the URL), without animating.
      const start = this.slides.findIndex((slide) => slide.dataset.mediaId === this.dataset.startMediaId);
      if (start > 0) {
        this.track.scrollLeft = this.slides[start].offsetLeft;
        this.setActive(start);
      }
    }

    disconnectedCallback() {
      this.controller.abort();
      cancelAnimationFrame(this.frame);
      clearTimeout(this.copyTimer);
    }

    onClick = (event) => {
      if (!(event.target instanceof Element)) return;
      const step = event.target.closest('[data-lh-gallery-step]');
      const thumb = event.target.closest('[data-lh-gallery-index]');
      const copy = event.target.closest('[data-lh-copy]');

      if (step) {
        const count = this.slides.length;
        this.goTo((this.index + Number(step.dataset.lhGalleryStep) + count) % count);
      } else if (thumb) {
        this.goTo(Number(thumb.dataset.lhGalleryIndex));
      } else if (copy) {
        this.copy(copy);
      }
    };

    goTo(index) {
      if (!this.track || !this.slides[index]) return;
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.track.scrollTo({ left: this.slides[index].offsetLeft, behavior: smooth ? 'smooth' : 'auto' });
      this.setActive(index);
    }

    /** Keeps thumbs and dots in sync with swipes (one update per frame). */
    onScroll = () => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => {
        this.setActive(Math.round(this.track.scrollLeft / this.track.clientWidth));
      });
    };

    setActive(index) {
      this.index = index;
      this.thumbs.forEach((thumb, i) => thumb.setAttribute('aria-current', String(i === index)));
      // Keep the active thumb visible when the thumb row scrolls (more images than fit).
      const list = this.thumbs[index]?.closest('ul');
      if (list) list.scrollLeft = Math.max(0, this.thumbs[index].parentElement.offsetLeft - list.offsetLeft - list.clientWidth / 2);
      this.dots.forEach((dot, i) => dot.toggleAttribute('data-active', i === index));
    }

    onVariantChange = (event) => {
      const mediaId = event.detail.variant?.mediaId;
      if (!mediaId) return;
      const index = this.slides.findIndex((slide) => slide.dataset.mediaId === String(mediaId));
      if (index >= 0 && index !== this.index) this.goTo(index);
    };

    async copy(button) {
      try {
        await navigator.clipboard.writeText(button.dataset.lhCopy);
      } catch {
        // Clipboard blocked (e.g. insecure context): say so; the code stays visible in the card.
        if (this.copyStatus) this.copyStatus.textContent = this.copyStatus.dataset.failedText;
        return;
      }
      this.resetCopied();
      button.querySelector('.lh-offer__copy-icon').hidden = true;
      const copied = button.querySelector('.lh-offer__copied');
      copied.hidden = false;
      if (this.copyStatus) this.copyStatus.textContent = `${copied.textContent}: ${button.dataset.lhCopy}`;

      clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => this.resetCopied(), 2000);
    }

    /** Back to the copy icon on every card (only one "Copied" at a time). */
    resetCopied() {
      this.querySelectorAll('.lh-offer__copy-icon').forEach((icon) => (icon.hidden = false));
      this.querySelectorAll('.lh-offer__copied').forEach((label) => (label.hidden = true));
      if (this.copyStatus) this.copyStatus.textContent = '';
    }
  }

  customElements.define('lh-featured-product', LhFeaturedProduct);
}
