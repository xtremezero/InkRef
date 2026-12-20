let pdfjsLibPromise = null;

async function loadLocalPdfJs() {
    if (!pdfjsLibPromise) {
        pdfjsLibPromise = import('../../vendor/pdfjs/pdf.mjs')
            .then((mod) => {
                mod.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.mjs';
                return mod;
            })
            .catch(() => null);
    }
    return pdfjsLibPromise;
}

export class EmbeddedPdfView {
    constructor({ container, item, bytes, onPageChange }) {
        this.container = container;
        this.item = item;
        this.bytes = bytes;
        this.onPageChange = onPageChange;
        this.doc = null;
        this.renderTask = null;
        this.canvas = null;
        this.textLayer = null;
    }

    async mount() {
        this.container.innerHTML = '';
        const pdfjs = await loadLocalPdfJs();

        if (!pdfjs) {
            const url = URL.createObjectURL(new Blob([this.bytes], { type: 'application/pdf' }));
            const frame = document.createElement('iframe');
            frame.src = url;
            frame.title = this.item.name;
            this.container.appendChild(frame);
            const badge = document.createElement('div');
            badge.className = 'pdf-drag-badge';
            badge.textContent = `PDF (Native): ${this.item.name}`;
            this.container.appendChild(badge);
            return;
        }

        const loadingTask = pdfjs.getDocument({ data: this.bytes.slice() });
        this.doc = await loadingTask.promise;
        this.item.pageCount = this.doc.numPages;
        this.item.currentPage = Math.min(Math.max(1, this.item.currentPage || 1), this.doc.numPages);

        const toolbar = document.createElement('div');
        toolbar.className = 'pdf-toolbar';
        toolbar.addEventListener('pointerdown', (e) => e.stopPropagation());

        const prevBtn = document.createElement('button');
        prevBtn.className = 'btn small';
        prevBtn.textContent = '◀';

        const pageInfo = document.createElement('span');
        pageInfo.className = 'pdf-page-info';

        const nextBtn = document.createElement('button');
        nextBtn.className = 'btn small';
        nextBtn.textContent = '▶';

        const wrap = document.createElement('div');
        wrap.className = 'pdf-canvas-wrap';
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'pdf-page-canvas';
        this.textLayer = document.createElement('div');
        this.textLayer.className = 'pdf-text-layer';
        wrap.append(this.canvas, this.textLayer);

        toolbar.append(prevBtn, pageInfo, nextBtn);
        this.container.append(toolbar, wrap);

        const updatePage = async (pageNum) => {
            this.item.currentPage = Math.min(Math.max(1, pageNum), this.doc.numPages);
            pageInfo.textContent = `${this.item.currentPage} / ${this.doc.numPages}`;
            await this.renderPage(this.item.currentPage);
            this.onPageChange?.(this.item.currentPage);
        };

        prevBtn.onclick = () => updatePage(this.item.currentPage - 1);
        nextBtn.onclick = () => updatePage(this.item.currentPage + 1);
        await updatePage(this.item.currentPage);
    }

    async renderPage(pageNum) {
        if (!this.doc || !this.canvas) return;
        if (this.renderTask) {
            try { this.renderTask.cancel(); } catch { /* ignore */ }
        }

        const page = await this.doc.getPage(pageNum);
        const scale = 2;
        const viewport = page.getViewport({ scale });

        this.canvas.width = viewport.width;
        this.canvas.height = viewport.height;
        const ctx = this.canvas.getContext('2d');

        this.renderTask = page.render({ canvasContext: ctx, viewport });
        await this.renderTask.promise;

        this.textLayer.innerHTML = '';
        const textContent = await page.getTextContent();
        for (const tItem of textContent.items) {
            if (!tItem.str) continue;
            const span = document.createElement('span');
            const [, , , d, tx, ty] = tItem.transform;
            const fontSize = Math.hypot(d, tItem.transform[2]) * scale;
            span.textContent = tItem.str;
            span.style.left = `${(tx * scale / viewport.width) * 100}%`;
            span.style.top = `${((viewport.height - ty * scale - fontSize) / viewport.height) * 100}%`;
            span.style.fontSize = `${Math.max(6, (fontSize / viewport.height) * 100)}%`;
            this.textLayer.appendChild(span);
        }
    }
}