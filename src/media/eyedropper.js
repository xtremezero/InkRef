import { rgbToHex, rgbToHsv } from './imageProcessor.js';

export class EyedropperTool {
    constructor({ stageEl, onPick, onNotify }) {
        this.stageEl = stageEl;
        this.onPick = onPick;
        this.onNotify = onNotify;
        this.active = false;

        this.scratch = document.createElement('canvas');
        this.scratch.width = 1;
        this.scratch.height = 1;
        this.sCtx = this.scratch.getContext('2d', { willReadFrequently: true });

        this.hud = document.createElement('div');
        this.hud.className = 'eyedropper-hud hidden';
        this.stageEl.appendChild(this.hud);

        this._onMove = (e) => this._handleMove(e);
        this._onClick = (e) => this._handlePick(e);
    }

    setActive(enabled) {
        this.active = enabled;
        this.stageEl.classList.toggle('eyedropper-active', enabled);
        this.hud.classList.toggle('hidden', !enabled);

        if (enabled) {
            window.addEventListener('pointermove', this._onMove);
            this.stageEl.addEventListener('pointerdown', this._onClick, true);
        } else {
            window.removeEventListener('pointermove', this._onMove);
            this.stageEl.removeEventListener('pointerdown', this._onClick, true);
        }
    }

    _sampleAt(clientX, clientY) {
        this.hud.style.display = 'none';
        const els = document.elementsFromPoint(clientX, clientY);
        this.hud.style.display = '';

        for (const el of els) {
            if (el.tagName === 'IMG' && el.naturalWidth > 0) {
                return this._sampleMediaRect(el, el.naturalWidth, el.naturalHeight, clientX, clientY);
            }
            if (el.tagName === 'VIDEO' && el.videoWidth > 0) {
                return this._sampleMediaRect(el, el.videoWidth, el.videoHeight, clientX, clientY);
            }
            if (el.classList.contains('pdf-page-canvas') && el.width > 0) {
                return this._sampleCanvas(el, clientX, clientY);
            }
        }
        return null;
    }

    _sampleMediaRect(el, natW, natH, clientX, clientY) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        const u = Math.min(0.9999, Math.max(0, (clientX - r.left) / r.width));
        const v = Math.min(0.9999, Math.max(0, (clientY - r.top) / r.height));
        const px = Math.floor(u * natW);
        const py = Math.floor(v * natH);

        this.sCtx.clearRect(0, 0, 1, 1);
        this.sCtx.drawImage(el, px, py, 1, 1, 0, 0, 1, 1);
        const [red, green, blue] = this.sCtx.getImageData(0, 0, 1, 1).data;
        return { r: red, g: green, b: blue, px, py };
    }

    _sampleCanvas(canvas, clientX, clientY) {
        const r = canvas.getBoundingClientRect();
        const u = Math.min(0.9999, Math.max(0, (clientX - r.left) / r.width));
        const v = Math.min(0.9999, Math.max(0, (clientY - r.top) / r.height));
        const px = Math.floor(u * canvas.width);
        const py = Math.floor(v * canvas.height);

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const [red, green, blue] = ctx.getImageData(px, py, 1, 1).data;
        return { r: red, g: green, b: blue, px, py };
    }

    _handleMove(e) {
        if (!this.active) return;
        const stageRect = this.stageEl.getBoundingClientRect();
        const x = e.clientX - stageRect.left + 16;
        const y = e.clientY - stageRect.top + 16;
        this.hud.style.transform = `translate(${x}px, ${y}px)`;

        const sample = this._sampleAt(e.clientX, e.clientY);
        if (!sample) {
            this.hud.innerHTML = `<span class="muted">Hover image, PDF page, or video</span>`;
            return;
        }

        const hex = rgbToHex(sample.r, sample.g, sample.b);
        const hsv = rgbToHsv(sample.r, sample.g, sample.b);
        this.hud.innerHTML = `
      <span class="swatch" style="background:${hex}"></span>
      <div>
        <div><strong>${hex}</strong> &middot; (${sample.px}, ${sample.py})</div>
        <div class="muted">RGB(${sample.r}, ${sample.g}, ${sample.b}) &middot; HSV(${hsv.h}&deg;, ${hsv.s}%, ${hsv.v}%)</div>
      </div>
    `;
    }

    _handlePick(e) {
        if (!this.active) return;
        e.preventDefault();
        e.stopPropagation();

        const sample = this._sampleAt(e.clientX, e.clientY);
        if (sample) {
            const hex = rgbToHex(sample.r, sample.g, sample.b);
            const hsv = rgbToHsv(sample.r, sample.g, sample.b);
            this.onPick?.({ ...sample, hex, hsv });
            navigator.clipboard?.writeText(hex).catch(() => { });
            this.onNotify?.(`Sampled ${hex} at (${sample.px}, ${sample.py})`);
        }
        this.setActive(false);
    }
}