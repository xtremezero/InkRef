import { nextGroupTitle } from '../core/groups.js';

import { exportBoardRegionToCanvas } from '../media/exporter.js';

export class ClipboardBridge {
    constructor({ workspace, storage, onEmbedFiles, onNotify }) {
        this.workspace = workspace;
        this.storage = storage;
        this.onEmbedFiles = onEmbedFiles;
        this.onNotify = onNotify;
        this.lastWorldCursor = null;

        this._bindEvents();
    }

    _bindEvents() {
        this.workspace.stageEl.addEventListener('pointermove', (e) => {
            if (!this.workspace.board) return;
            this.lastWorldCursor = this.workspace.screenToWorld(e.clientX, e.clientY);
        });

        window.addEventListener('paste', async (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
            await this.handlePasteEvent(e);
        });

        window.addEventListener('copy', async (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
            const selText = window.getSelection()?.toString();
            if (selText) return;
            if (this.workspace.selectedIds.size || this.workspace.ink.selectedStrokeIds.size) {
                e.preventDefault();
                await this.copySelectionToClipboard(true);
            }
        });
    }

    _getPlacementPoint() {
        if (this.lastWorldCursor) return this.lastWorldCursor;
        const rect = this.workspace.stageEl.getBoundingClientRect();
        return this.workspace.screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }

    async handlePasteEvent(e) {
        const dt = e.clipboardData;
        if (!dt) return;

        const files = [];
        if (dt.files?.length) {
            files.push(...dt.files);
        } else if (dt.items?.length) {
            for (const item of dt.items) {
                if (item.kind === 'file') {
                    const f = item.getAsFile();
                    if (f) files.push(f);
                }
            }
        }

        if (files.length) {
            e.preventDefault();
            await this.onEmbedFiles(files, this._getPlacementPoint());
            return;
        }

        const text = dt.getData('text/plain');
        if (text && text.trim()) {
            e.preventDefault();
            const pt = this._getPlacementPoint();

            if (text.trim().startsWith('{"refinkSnippet":true')) {
                try {
                    const snippet = JSON.parse(text);
                    const dx = pt.x - (snippet.originX || 0);
                    const dy = pt.y - (snippet.originY || 0);
                    const board = this.workspace.board;
                    const remapped = new Map();
                    const itemIds = new Map();
                    const mapGroup = oldId => {
                        if (this.workspace.activeGroupId) return this.workspace.activeGroupId;
                        if (!oldId) return undefined;
                        if (!remapped.has(oldId)) {
                            const id = crypto.randomUUID();
                            const original = (snippet.groups || []).find(g => g.id === oldId);
                            board.groups.push({ id, title: original?.title || nextGroupTitle(board) });
                            remapped.set(oldId, id);
                        }
                        return remapped.get(oldId);
                    };
                    for (const item of snippet.items || []) {
                        const copy = { ...item, id: crypto.randomUUID(), x: item.x + dx, y: item.y + dy, groupId: mapGroup(item.groupId) };
                        itemIds.set(item.id, copy.id);
                        board.items.push(copy);
                    }
                    for (const stroke of snippet.strokes || []) {
                        const copy = structuredClone(stroke);
                        copy.id = crypto.randomUUID();
                        copy.groupId = mapGroup(stroke.groupId);
                        if (copy.anchor && itemIds.has(copy.anchor.assetId)) {
                            copy.anchor.assetId = itemIds.get(copy.anchor.assetId);
                        } else if (copy.anchor) {
                            continue; // Anchored strokes need their original or copied media.
                        } else {
                            for (const pt of copy.tool === 'shape' ? [copy.start,copy.end] : copy.points || []) {
                                pt.x += dx; pt.y += dy;
                            }
                        }
                        board.strokes.push(copy);
                    }
                    this.workspace.ink.render();
                    await this.workspace._syncDom();
                    this.workspace._emitChange();
                    this.onNotify?.(`Pasted ${snippet.items?.length || 0} sub-board item(s)`);
                    return;
                } catch { /* fall through to text */ }
            }

            this.workspace.board.items.push({
                id: crypto.randomUUID(),
                kind: 'text',
                groupId: this.workspace.activeGroupId || undefined,
                name: /^https?:\/\//i.test(text.trim()) ? 'Web Link' : 'Pasted Text',
                text: text.trim(),
                x: Math.round(pt.x - 140),
                y: Math.round(pt.y - 80),
                width: 280,
                height: 170,
                rotation: 0,
                opacity: 1,
                locked: false
            });
            await this.workspace._syncDom();
            this.workspace._emitChange();
            this.onNotify?.('Pasted text/URL as Text / Label');
        }
    }

    async pasteFromAsyncClipboard() {
        if (!navigator.clipboard?.read) {
            this.onNotify?.('Use Ctrl+V / Cmd+V to paste into RefInk');
            return;
        }
        try {
            const items = await navigator.clipboard.read();
            const files = [];
            for (const cItem of items) {
                const imgType = cItem.types.find((t) => t.startsWith('image/'));
                if (imgType) {
                    const blob = await cItem.getType(imgType);
                    const ext = imgType.split('/')[1] || 'png';
                    files.push(new File([blob], `clipboard-${Date.now()}.${ext}`, { type: imgType }));
                } else if (cItem.types.includes('text/plain')) {
                    const textBlob = await cItem.getType('text/plain');
                    const txt = await textBlob.text();
                    await this.handlePasteEvent({
                        preventDefault() { },
                        clipboardData: { files: [], items: [], getData: () => txt }
                    });
                    return;
                }
            }
            if (files.length) await this.onEmbedFiles(files, this._getPlacementPoint());
        } catch (err) {
            this.onNotify?.(`Clipboard read blocked: ${err.message}. Press Ctrl+V.`);
        }
    }

    async copySelectionToClipboard(includeVideoOverlays = true) {
        const ink = this.workspace.ink;

        if (ink.selectedStrokeIds.size && !this.workspace.selectedIds.size && !this.workspace._getSelectedStrokes().some(s=>s.groupId)) {
            const strokes = this.workspace.board.strokes
                .filter((s) => ink.selectedStrokeIds.has(s.id))
                .map((s) => ink._resolveStrokeForRender(s)?.stroke)
                .filter(Boolean);
            const bounds = ink._getSelectionBounds();
            if (!bounds || !strokes.length) return;

            const svgStr = this._strokesToSvg(strokes, bounds);
            const pngBlob = await this._strokesToPng(strokes, bounds);

            const payload = { 'image/png': pngBlob };
            if (ClipboardItem.supports?.('image/svg+xml')) {
                payload['image/svg+xml'] = new Blob([svgStr], { type: 'image/svg+xml' });
            }
            await navigator.clipboard.write([new ClipboardItem(payload)]);
            this.onNotify?.(`Copied ${strokes.length} ink stroke(s) as PNG + SVG`);
            return;
        }

        const selected = this.workspace._getSelectedEntities();
        const selectedStrokes = this.workspace._getSelectedStrokes();
        if (!selected.length && !selectedStrokes.length) {
            this.onNotify?.('Select an item or lasso ink strokes to copy');
            return;
        }

        if (selected.length === 1 && !selectedStrokes.length && selected[0].kind === 'video') {
            const pngBlob = await this._captureVideoFrame(selected[0], includeVideoOverlays);
            if (pngBlob) {
                await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
                this.onNotify?.(includeVideoOverlays ? 'Copied video frame + ink overlays' : 'Copied clean video frame');
                return;
            }
        }

        const region = this.workspace.getExportRegion();
        const canvas = await exportBoardRegionToCanvas({
            board: this.workspace.board,
            storage: this.storage,
            region,
            scale: 2
        });
        const pngBlob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
        const snippet = JSON.stringify({
            refinkSnippet: true,
            originX: region.x,
            originY: region.y,
            groups: this.workspace.board.groups.filter(g => [...selected,...selectedStrokes].some(i => i.groupId === g.id)),
            strokes: selectedStrokes,
            items: selected.filter((s) => this.workspace.board.items.includes(s))
        });

        await navigator.clipboard.write([
            new ClipboardItem({
                'image/png': pngBlob,
                'text/plain': new Blob([snippet], { type: 'text/plain' })
            })
        ]);
        this.onNotify?.('Copied selection (PNG + portable sub-board)');
    }

    async _captureVideoFrame(vidItem, withOverlays) {
        const videoEl = document.querySelector(`[data-id="${vidItem.id}"] video`);
        if (!videoEl || !videoEl.videoWidth) return null;

        const c = document.createElement('canvas');
        c.width = videoEl.videoWidth;
        c.height = videoEl.videoHeight;
        const ctx = c.getContext('2d');
        ctx.drawImage(videoEl, 0, 0, c.width, c.height);

        if (withOverlays) {
            const curTime = videoEl.currentTime || 0;
            for (const s of this.workspace.board.strokes || []) {
                if (!s.anchor || s.anchor.assetId !== vidItem.id) continue;
                if (curTime < s.anchor.tStart || curTime > s.anchor.tEnd) continue;
                ctx.save();
                ctx.strokeStyle = s.color;
                ctx.lineWidth = Math.max(2, s.size * (c.width / Math.max(1, vidItem.width)));
                ctx.lineCap = 'round';
                ctx.beginPath();
                s.points?.forEach((pt, idx) => {
                    const x = pt.u * c.width;
                    const y = pt.v * c.height;
                    if (idx === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                });
                ctx.stroke();
                ctx.restore();
            }
        }
        return new Promise((r) => c.toBlob(r, 'image/png'));
    }

    _strokesToSvg(strokes, bounds) {
        const w = Math.ceil(bounds.maxX - bounds.minX);
        const h = Math.ceil(bounds.maxY - bounds.minY);
        const paths = strokes.map((s) => {
            if (s.tool === 'shape') {
                return `<line x1="${s.start.x - bounds.minX}" y1="${s.start.y - bounds.minY}" x2="${s.end.x - bounds.minX}" y2="${s.end.y - bounds.minY}" stroke="${s.color}" stroke-width="${s.size}" stroke-linecap="round"/>`;
            }
            const d = (s.points || []).map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x - bounds.minX).toFixed(1)} ${(p.y - bounds.minY).toFixed(1)}`).join(' ');
            return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.size}" stroke-linecap="round" stroke-linejoin="round" opacity="${s.opacity ?? 1}"/>`;
        }).join('\n  ');
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n  ${paths}\n</svg>`;
    }

    async _strokesToPng(strokes, bounds) {
        const w = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) * 2));
        const h = Math.max(1, Math.ceil((bounds.maxY - bounds.minY) * 2));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.scale(2, 2);
        ctx.translate(-bounds.minX, -bounds.minY);
        for (const s of strokes) {
            ctx.save();
            ctx.strokeStyle = s.color;
            ctx.lineWidth = s.size;
            ctx.globalAlpha = s.opacity ?? 1;
            ctx.lineCap = 'round';
            ctx.beginPath();
            (s.points || []).forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.stroke();
            ctx.restore();
        }
        return new Promise((r) => c.toBlob(r, 'image/png'));
    }
}