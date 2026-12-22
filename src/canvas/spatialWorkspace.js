import {outer,detach,effects} from '../core/geometry.js';
import { normalizeGroups, nextGroupTitle, groupMembers, groupStrokes, groupHasMembers, strokeRect } from '../core/groups.js';
import { GridRenderer } from './gridRenderer.js';
import { RulerRenderer } from './rulerRenderer.js';
import { InkEngine } from '../ink/inkEngine.js';
import { EmbeddedPdfView } from '../media/pdfEngine.js';
import { EyedropperTool } from '../media/eyedropper.js';
import { EmbeddedVideoView } from '../media/videoItemView.js';
import { ResourceGovernor } from '../media/resourceGovernor.js';

const DEFAULT_SETTINGS = {
    gridType: 'dotted',
    gridSize: 40,
    snapEnabled: true,
    showRulers: true,
    inkVisible: true,
    windowLocked: false,
    clickThroughRefs: false,
    refOpacity: 1,
    globalGrayscale: false,
    globalInvert: false,
    invertInk: false
};

export class SpatialWorkspace {
    constructor({ stageEl, storage, onBoardChange, onSelectionChange, onNotify, onConfirmGroupDelete }) {
        this.stageEl = stageEl;
        this.storage = storage;
        this.onBoardChange = onBoardChange;
        this.onSelectionChange = onSelectionChange;
        this.onNotify = onNotify;
        this.onConfirmGroupDelete = onConfirmGroupDelete;
        this.onColorSampled = null;
        this.onCursorMove = null;

        this.board = null;
        this.selectedGroupIds = new Set();
        this.lastItemClick = null;
        this.selectedIds = new Set();
        this.blobUrls = new Map();
        this.itemDomPool = new Map();
        this.snapGuides = [];
        this.spaceDown = false;
        this.dragState = null;
        this.touchGestures = new Map();
        this.pinchPrev = null;
        this.slideshow = { active: false, index: 0, playing: false, timer: null };
        this.animFrame = null;

        this.governor = new ResourceGovernor({ maxActiveDecoders: 4 });

        this._buildDom();
        this._bindEvents();
    }

    _buildDom() {
        this.stageEl.innerHTML = '';

        this.gridCanvas = document.createElement('canvas');
        this.gridCanvas.className = 'grid-layer';
        this.gridRenderer = new GridRenderer(this.gridCanvas);

        this.worldEl = document.createElement('div');
        this.worldEl.className = 'world-layer';


        this.itemsLayer = document.createElement('div');
        this.itemsLayer.className = 'items-layer';

        this.overlayLayer = document.createElement('div');
        this.overlayLayer.className = 'selection-overlay-layer';

        this.marqueeEl = document.createElement('div');
        this.marqueeEl.className = 'marquee hidden';

        this.worldEl.append(this.itemsLayer, this.overlayLayer);
        this.stageEl.append(this.gridCanvas, this.worldEl, this.marqueeEl);

        this.ink = new InkEngine({
            stageEl: this.stageEl,
            getBoard: () => this.board,
            getActiveGroup: () => this.activeGroupId,
            isStrokeVisible: s => this.isEntityVisible(s),
            canEditStroke: s => this.isEntityVisible(s) && !s.locked && (!s.groupId || s.groupId === this.activeGroupId),
            screenToWorld: (cx, cy) => this.screenToWorld(cx, cy),
            onViewportGesture: (g) => this._handleTouchGesture(g),
            onStrokesChange: () => { this._renderSelectionOverlay(); this._emitChange(); },
            onSelectionChange: () => this._notifyCombinedSelection(),
            onNotify: (msg) => this.onNotify?.(msg),
            findVideoAtWorldPoint: (wx, wy) => {
                const item = [...(this.board?.items || [])].reverse().find(
                    (i) => i.kind === 'video' && this.isEntityVisible(i) &&
                        wx >= i.x && wx <= i.x + i.width && wy >= i.y && wy <= i.y + i.height
                );
                if (!item) return null;
                return { item, currentTime: this.governor.views.get(item.id)?.getCurrentTime() || 0 };
            },
            getItemAndVideoTime: (assetId) => {
                const item = this.board?.items.find((i) => i.id === assetId);
                const view = this.governor.views.get(assetId);
                return item ? { item, currentTime: view ? view.getCurrentTime() : (item.lastTime || 0) } : null;
            }
        });

        this.eyedropper = new EyedropperTool({
            stageEl: this.stageEl,
            onPick: (sample) => {
                this.ink.color = sample.hex;
                this.onColorSampled?.(sample);
            },
            onNotify: (msg) => this.onNotify?.(msg)
        });

        this.rulerCanvas = document.createElement('canvas');
        this.rulerCanvas.className = 'ruler-layer';
        this.rulerRenderer = new RulerRenderer(this.rulerCanvas);
        this.stageEl.appendChild(this.rulerCanvas);
    }

    _notifyCombinedSelection() {
        this.onSelectionChange?.(this._getSelectedEntities(), this.ink.selectedStrokeIds.size);
    }

    _handleTouchGesture(g) {
        if (!this.board) return;
        const vp = this.board.viewport;
        if (g.type === 'pan') {
            vp.x += g.dx;
            vp.y += g.dy;
        } else if (g.type === 'pinch') {
            const rect = this.stageEl.getBoundingClientRect();
            const mx = g.cx - rect.left;
            const my = g.cy - rect.top;
            const nextZoom = Math.min(8, Math.max(0.1, vp.zoom * g.scale));
            vp.x = mx - (mx - vp.x) * (nextZoom / vp.zoom) + g.dx;
            vp.y = my - (my - vp.y) * (nextZoom / vp.zoom) + g.dy;
            vp.zoom = nextZoom;
        }
        this._applyViewport();
        this._emitChange("viewport");
    }

    getSettings() {
        return { ...DEFAULT_SETTINGS, ...(this.board?.settings || {}) };
    }

    async setBoard(board) {
        this.stopSlideshow();
        cancelAnimationFrame(this.animFrame);
        this.isolated=null;this.domEpoch=(this.domEpoch||0)+1;
        this.board = board;
        this.selectedGroupIds = new Set();
        this.lastItemClick = null;
        this.board.settings = this.getSettings();
        normalizeGroups(this.board);
        this.board.items = this.board.items || [];
        for (const item of this.board.items) {
            if (item.kind !== 'note') continue;
            item.kind = 'text';
            item.name = item.title || 'Text Label';
            item.text = item.body ?? '';
            delete item.title;
            delete item.body;
        }
        this.board.strokes = this.board.strokes || [];
        this.board.viewport = this.board.viewport || { x: 80, y: 80, zoom: 1 };
        this.selectedIds.clear();

        this.ink.resetHistory();
        this.ink.setInvertInk(Boolean(this.board.settings.invertInk));

        this._clearPools();
        await this._syncDom();
        this._applyViewport();
        this._notifyCombinedSelection();
    }

    _clearPools() {
        this.governor.clearAll();
        for (const url of this.blobUrls.values()) URL.revokeObjectURL(url);
        this.blobUrls.clear();
        this.itemDomPool.clear();
        this.itemsLayer.innerHTML = '';
    }

    _emitChange(reason) {
        this.onBoardChange?.(this.board,reason);
    }

    screenToWorld(clientX, clientY) {
        const rect = this.stageEl.getBoundingClientRect();
        const vp = this.board.viewport;
        return {
            x: (clientX - rect.left - vp.x) / vp.zoom,
            y: (clientY - rect.top - vp.y) / vp.zoom
        };
    }

    _applyViewport() {
        this.onMapDraw?.();
        if (!this.board) return;
        const vp = this.board.viewport;
        const settings = this.getSettings();

        this.worldEl.style.transform = `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})`;

        const filters = [];
        if (settings.globalGrayscale) filters.push('grayscale(1)');
        if (settings.globalInvert) filters.push('invert(1) hue-rotate(180deg)');
        this.itemsLayer.style.filter = filters.join(' ');
        this.itemsLayer.style.opacity = String(settings.refOpacity ?? 1);
        this.itemsLayer.classList.toggle('click-through', Boolean(settings.clickThroughRefs));
        this.stageEl.classList.toggle('window-locked', Boolean(settings.windowLocked));
        this.ink.setInvertInk(Boolean(settings.invertInk));

        const inkHidden = settings.inkVisible === false;
        this.ink.hlCanvas.classList.toggle('hidden-layer', inkHidden);
        this.ink.inkCanvas.classList.toggle('hidden-layer', inkHidden);

        const rect = this.stageEl.getBoundingClientRect();
        this.gridRenderer.resize(rect.width, rect.height);
        this.gridRenderer.draw({
            width: rect.width,
            height: rect.height,
            viewport: vp,
            gridType: settings.gridType,
            gridSize: settings.gridSize,
            snapGuides: this.snapGuides
        });

        this.rulerRenderer.resize(rect.width, rect.height);
        this.rulerRenderer.draw({
            width: rect.width,
            height: rect.height,
            viewport: vp,
            visible: settings.showRulers !== false
        });

        this.ink.resizeAndRender();
        this._renderSelectionOverlay();
        if (!this.ink.activeStroke) {
            this.governor.updateViewportVisibility(this.board, vp, rect);
        }
    }

    async _getBlobUrl(hash) {
        if (this.blobUrls.has(hash)) return this.blobUrls.get(hash);
        const rec = await this.storage.getBlobRecord(hash);
        if (!rec) return null;
        const url = URL.createObjectURL(new Blob([rec.bytes], { type: rec.mime }));
        this.blobUrls.set(hash, url);
        return url;
    }

    async _syncDom() {
        if (!this.board) return;

        const epoch=this.domEpoch;
        const activeItemIds = new Set(this.board.items.map((i) => i.id));
        for (const [id, el] of this.itemDomPool.entries()) {
            if (!activeItemIds.has(id)) {
                this.governor.unregisterVideo(id);
                el.remove();
                this.itemDomPool.delete(id);
            }
        }

        for (let idx = 0; idx < this.board.items.length; idx++) {
            const item = this.board.items[idx];
            let el = this.itemDomPool.get(item.id);
            if (!el) {
                el = await this._createItemElement(item);
                if(epoch!==this.domEpoch||!this.board.items.includes(item))return;
                if(this.itemDomPool.has(item.id))continue;
                this.itemsLayer.appendChild(el);
                this.itemDomPool.set(item.id, el);
            }
            this._updateItemElement(el, item, idx);
        }

        this._renderSelectionOverlay();
    }

    async _createItemElement(item) {
        const el = document.createElement('div');
        el.className = 'canvas-item';
        el.dataset.id = item.id;
        el.dataset.entity = 'item';
        if (item.kind === 'image') el.classList.add('image-reference');

        if (item.kind === 'text') {
            el.classList.add('text-label');
            this._renderTextLabelDom(el, item);
            const badge = document.createElement('div');
            badge.className = 'item-lock-badge hidden';
            badge.textContent = 'LOCKED';
            el.appendChild(badge);
            return el;
        }

        const url = await this._getBlobUrl(item.blobHash);
        if (item.kind === 'video' && url) {
            const posterUrl = item.posterHash ? await this._getBlobUrl(item.posterHash) : null;
            const vContainer = document.createElement('div');
            el.appendChild(vContainer);
            const videoView = new EmbeddedVideoView({
                container: vContainer,
                item,
                videoUrl: url,
                posterUrl,
                onTimeUpdate: () => this.ink.render(),
                onStateChange: () => this._emitChange(),
                onActivate: () => this.governor.markActivated(item.id)
            });
            this.governor.registerVideo(item.id, videoView);
            videoView.hydrate();
        } else if (item.kind === 'pdf') {
            const rec = await this.storage.getBlobRecord(item.blobHash);
            if (rec) {
                const pdfWrap = document.createElement('div');
                pdfWrap.className = 'pdf-container';
                el.appendChild(pdfWrap);
                const pdfView = new EmbeddedPdfView({
                    container: pdfWrap,
                    item,
                    bytes: rec.bytes,
                    onPageChange: () => this._emitChange()
                });
                await pdfView.mount();
            }
        } else if (url) {
            const displayUrl = item.proxyHash ? (await this._getBlobUrl(item.proxyHash)) || url : url;
            const vp = document.createElement('div');
            vp.className = 'crop-viewport';
            const img = document.createElement('img');
            img.src = displayUrl;
            img.alt = item.name;
            img.draggable = false;
            vp.appendChild(img);
            el.appendChild(vp);
        }

        const badge = document.createElement('div');
        badge.className = 'item-lock-badge hidden';
        badge.textContent = 'LOCKED';
        el.appendChild(badge);
        return el;
    }

    _renderTextLabelDom(el, item) {
        const view = document.createElement('div');
        view.className = 'text-label-view';
        view.textContent = item.text ?? '';
        const editor = document.createElement('textarea');
        editor.className = 'text-label-editor hidden';
        editor.setAttribute('aria-label', 'Edit text label');
        const finish = () => {
            editor.classList.add('hidden');
            view.classList.remove('hidden');
            view.textContent = item.text ?? '';
        };
        el.beginTextEdit = () => {
            if (item.locked || this.getSettings().windowLocked || this.ink.tool !== 'select') return;
            this.selectEntityById(item.id, false, true);
            editor.value = item.text ?? '';
            view.classList.add('hidden');
            editor.classList.remove('hidden');
            editor.focus();
            editor.select();
        };
        el.addEventListener('dblclick', ev => {
            if (ev.target === editor || !editor.classList.contains('hidden')) return;
            ev.stopPropagation();
            el.beginTextEdit();
        });
        editor.addEventListener('pointerdown', ev => ev.stopPropagation());
        editor.addEventListener('input', () => {
            item.text = editor.value;
            this._emitChange();
        });
        editor.addEventListener('blur', finish);
        editor.addEventListener('keydown', ev => {
            ev.stopPropagation();
            if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))) editor.blur();
        });
        el.append(view, editor);
    }

    _updateItemElement(el, item, zIndex) {
        el.style.transform = `translate(${item.x}px, ${item.y}px) rotate(${item.rotation || 0}deg)`;
        el.style.width = `${item.width}px`;
        el.style.height = `${item.height}px`;
        el.style.zIndex = String(zIndex + 1);
        el.style.opacity = String(item.opacity ?? 1);

        const itemFilters = effects(item)?[effects(item)]:[];
        if (item.grayscale) itemFilters.push('grayscale(1)');
        if (item.invert) itemFilters.push('invert(1) hue-rotate(180deg)');
        el.style.filter = itemFilters.join(' ');

        if(item.kind==='text' && item.fontSize){
            for(const elText of el.querySelectorAll('.text-label-view,.text-label-editor'))
                Object.assign(elText.style,{fontSize:item.fontSize+'px',fontFamily:item.fontFamily,color:item.fontColor,lineHeight:1.33});
        }
        const cropImg = el.querySelector('.crop-viewport img');
        if (cropImg) {
            cropImg.parentElement.style.transform='scale('+(item.flipX?-1:1)+','+(item.flipY?-1:1)+')';
            const c = item.crop || { x: 0, y: 0, w: 1, h: 1 };
            cropImg.style.width = `${100 / c.w}%`;
            cropImg.style.height = `${100 / c.h}%`;
            cropImg.style.left = `${(-c.x / c.w) * 100}%`;
            cropImg.style.top = `${(-c.y / c.h) * 100}%`;
        }

        el.classList.toggle('locked', Boolean(item.locked));
        el.classList.toggle('hidden-layer', !this.isEntityVisible(item));
        el.classList.toggle('selected', this.selectedIds.has(item.id));
        el.querySelector('.item-lock-badge')?.classList.toggle('hidden', !item.locked);
    }

    _getEntityById(id) {
        return this.board.items.find((i) => i.id === id);
    }

    _getSelectedEntities() {
        return [...this.selectedIds].map((id) => this._getEntityById(id)).filter(Boolean);
    }

    _renderSelectionOverlay() {
        this.overlayLayer.innerHTML = '';
        if (!this.board || this.getSettings().windowLocked) return;

        const selected = this._getSelectedEntities();
        const strokes = this._getSelectedStrokes();
        const groups = this._groupSelection();
        for (const group of this.board.groups || []) {
            const id = group.id;
            if (group.visible === false || (this.isolated && ![...groupMembers(this.board,id),...groupStrokes(this.board,id)].some(i=>this.isolated.has(i.id)))) continue;
            const b = this._groupBounds(id) || {minX:group.x ?? 0,minY:group.y ?? 0,width:160,height:64};
            const box = document.createElement('div');
            box.className = 'group-outline' + (this.activeGroupId === id || groups.has(id) ? ' selected-group' : '');
            box.style.transform = `translate(${b.minX - 8}px, ${b.minY - 8}px)`;
            box.style.width = `${b.width + 16}px`;
            box.style.height = `${b.height + 16}px`;
            const label = document.createElement('span');
            label.className = 'group-outline-title';
            label.textContent = group.title || 'Group';
            label.dataset.groupHandle = id;
            label.title = 'Select or drag group';
            box.appendChild(label);
            this.overlayLayer.appendChild(box);
        }
        if (!selected.length && !strokes.length) return;

        if (selected.length === 1 && !strokes.length) {
            const ent = selected[0];
            const box = document.createElement('div');
            box.className = 'transform-box';
            box.style.transform = `translate(${ent.x}px, ${ent.y}px) rotate(${ent.rotation || 0}deg)`;
            box.style.width = `${ent.width}px`;
            box.style.height = `${ent.height}px`;

            if (!ent.locked) {
                for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
                    const h = document.createElement('div');
                    h.className = `handle handle-${handle}`;
                    h.dataset.handle = handle;
                    h.dataset.targetId = ent.id;
                    box.appendChild(h);
                }
            }
            this.overlayLayer.appendChild(box);
        } else {
            const b = this._computeBounds([...selected, ...strokes.map(s=>strokeRect(s,this.board)).filter(Boolean)]);
            const box = document.createElement('div');
            box.className = 'transform-box multi';
            box.style.transform = `translate(${b.minX}px, ${b.minY}px)`;
            box.style.width = `${b.width}px`;
            box.style.height = `${b.height}px`;
            for(const [name,label] of [['scale','↘'],['rotate','↻']]){
                const h=document.createElement('button');
                h.className='studio-handle '+name;h.dataset.transform=name;h.textContent=label;h.title=name;
                box.appendChild(h);
            }
            this.overlayLayer.appendChild(box);
        }
    }

    _computeBounds(list) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const entity of list) {
            const e=outer(entity);
            minX = Math.min(minX, e.x); minY = Math.min(minY, e.y);
            maxX = Math.max(maxX, e.x + e.width); maxY = Math.max(maxY, e.y + e.height);
        }
        return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
    }

    _snapPosition(movingIds, targetX, targetY, width, height) {
        const settings = this.getSettings();
        this.snapGuides = [];
        if (!settings.snapEnabled) return { x: targetX, y: targetY };

        const thresh = 8 / this.board.viewport.zoom;
        let bestX = targetX, bestY = targetY, dxMin = thresh, dyMin = thresh;

        const others = this.board.items.filter((i) => !movingIds.has(i.id) && i.visible !== false);

        const srcXs = [targetX, targetX + width / 2, targetX + width];
        const srcYs = [targetY, targetY + height / 2, targetY + height];

        for (const o of others) {
            const dstXs = [o.x, o.x + o.width / 2, o.x + o.width];
            const dstYs = [o.y, o.y + o.height / 2, o.y + o.height];

            for (const sx of srcXs) {
                for (const dx of dstXs) {
                    const dist = Math.abs(sx - dx);
                    if (dist < dxMin) {
                        dxMin = dist;
                        bestX = targetX + (dx - sx);
                        this.snapGuides = this.snapGuides.filter((g) => g.axis !== 'x');
                        this.snapGuides.push({ axis: 'x', value: dx });
                    }
                }
            }

            for (const sy of srcYs) {
                for (const dy of dstYs) {
                    const dist = Math.abs(sy - dy);
                    if (dist < dyMin) {
                        dyMin = dist;
                        bestY = targetY + (dy - sy);
                        this.snapGuides = this.snapGuides.filter((g) => g.axis !== 'y');
                        this.snapGuides.push({ axis: 'y', value: dy });
                    }
                }
            }
        }

        const step = settings.gridSize;
        if (!this.snapGuides.some((g) => g.axis === 'x')) {
            const gx = Math.round(targetX / step) * step;
            if (Math.abs(gx - targetX) < thresh) bestX = gx;
        }
        if (!this.snapGuides.some((g) => g.axis === 'y')) {
            const gy = Math.round(targetY / step) * step;
            if (Math.abs(gy - targetY) < thresh) bestY = gy;
        }
        return { x: bestX, y: bestY };
    }

    _finishOutsideTextEdit(target) {
        const editor = document.activeElement;
        if (editor?.classList.contains('text-label-editor') &&
            this.stageEl.contains(editor) && !editor.contains(target)) {
            editor.blur();
        }
    }

    _bindEvents() {
        // Canvas pointer handlers cancel native focus changes to support dragging.
        document.addEventListener('pointerdown', e => this._finishOutsideTextEdit(e.target), true);
        window.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
            if (e.code === 'Space') this.spaceDown = true;
        });
        window.addEventListener('keyup', (e) => {
            if (e.code === 'Space') this.spaceDown = false;
        });

        window.addEventListener('resize', () => this._applyViewport());

        this.stageEl.addEventListener('wheel', (e) => {
            if (!this.board) return;
            e.preventDefault();
            const rect = this.stageEl.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;

            if (e.ctrlKey || !e.shiftKey) {
                const factor = Math.exp(-e.deltaY * 0.0014);
                const vp = this.board.viewport;
                const nextZoom = Math.min(8, Math.max(0.1, vp.zoom * factor));
                vp.x = mx - (mx - vp.x) * (nextZoom / vp.zoom);
                vp.y = my - (my - vp.y) * (nextZoom / vp.zoom);
                vp.zoom = nextZoom;
            } else {
                this.board.viewport.x -= e.deltaX;
                this.board.viewport.y -= e.deltaY;
            }
            this._applyViewport();
            this._emitChange("viewport");
        }, { passive: false });

        const isInteractiveChild = (target) =>
            Boolean(target.closest('input, textarea, select, button, a, .video-controls, .pdf-toolbar'));

        this.stageEl.addEventListener('pointerdown', (e) => {
            this.itemClickCandidate = null;
            if (e.button===2 || !this.board || (this.ink.tool !== 'select' && this.ink.tool !== 'boxSelect')) return;
            if (isInteractiveChild(e.target)) return;

            e.preventDefault();
            const settings = this.getSettings();

            if (e.pointerType === 'touch' && this.ink.stylusOnly) {
                if ((e.width && e.width > 28) || (e.height && e.height > 28)) return;
                this.touchGestures.set(e.pointerId, { x: e.clientX, y: e.clientY });
                this.stageEl.setPointerCapture(e.pointerId);
                if (this.touchGestures.size === 2) {
                    const pts = [...this.touchGestures.values()];
                    this.pinchPrev = {
                        cx: (pts[0].x + pts[1].x) / 2,
                        cy: (pts[0].y + pts[1].y) / 2,
                        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
                    };
                }
                return;
            }

            if (e.button === 1 || this.spaceDown || e.altKey || settings.windowLocked) {
                this.dragState = {
                    mode: 'pan',
                    pointerId: e.pointerId,
                    startX: e.clientX,
                    startY: e.clientY,
                    origVpX: this.board.viewport.x,
                    origVpY: this.board.viewport.y
                };
                this.stageEl.setPointerCapture(e.pointerId);
                return;
            }

            const handleEl = e.target.closest('[data-handle]');
            if (handleEl) {
                const ent = this._getEntityById(handleEl.dataset.targetId);
                if (!ent || ent.locked) return;
                this.dragState = {
                    mode: 'resize',
                    pointerId: e.pointerId,
                    handle: handleEl.dataset.handle,
                    entity: ent,
                    startWorld: this.screenToWorld(e.clientX, e.clientY),
                    orig: { x: ent.x, y: ent.y, width: ent.width, height: ent.height }
                };
                this.stageEl.setPointerCapture(e.pointerId);
                return;
            }

            const worldPt = this.screenToWorld(e.clientX, e.clientY);
            const groupHandle = e.target.closest('[data-group-handle]');
            if (groupHandle && this.ink.tool === 'select') {
                const id = groupHandle.dataset.groupHandle;
                const group = this.board.groups.find(g=>g.id===id);
                if (!group) return;
                this.itemClickCandidate = {id,group:true,x:e.clientX,y:e.clientY,pointerId:e.pointerId};
                this.selectGroup(id, e.shiftKey);
                const movable = this._getSelectedEntities().filter(i=>!i.locked);
                const origins = movable.map(entity=>({entity,x:entity.x,y:entity.y}));
                if (!groupHasMembers(this.board,id)) {
                    group.x ??= 0; group.y ??= 0; group.width ??= 160; group.height ??= 64;
                    origins.push({entity:group,x:group.x,y:group.y});
                }
                if (this.ink.selectedStrokeIds.size) this.ink.pushUndoSnapshot();
                this.dragState = {mode:'move',pointerId:e.pointerId,startWorld:worldPt,lastWorld:worldPt,origins,moveStrokes:this.ink.selectedStrokeIds.size>0};
                this.stageEl.setPointerCapture(e.pointerId);
                return;
            }
            const clickedItem = e.target.closest('[data-entity="item"]');
            this.itemClickCandidate = this.ink.tool === 'select' && clickedItem && e.button === 0 && !e.shiftKey
                ? {id:clickedItem.dataset.id, x:e.clientX, y:e.clientY, pointerId:e.pointerId} : null;

            if (!clickedItem && this.ink.selectedStrokeIds.size && this.ink._isInsideSelectionBounds(worldPt)) {
                this.ink.pushUndoSnapshot();
                const movable = this._getSelectedEntities().filter((m) => !m.locked);
                this.dragState = {
                    mode: 'move',
                    pointerId: e.pointerId,
                    startWorld: worldPt,
                    lastWorld: worldPt,
                    origins: movable.map((m) => ({ entity: m, x: m.x, y: m.y })),
                    moveStrokes: true
                };
                this.stageEl.setPointerCapture(e.pointerId);
                return;
            }

            if (this.ink.tool === 'select') {
                const itemEl = e.target.closest('[data-entity="item"]');
                const targetId = itemEl?.dataset.id;

                if (targetId) {
                    const ent = this._getEntityById(targetId);
                    if (ent && (!ent.locked || e.shiftKey)) {
                        const editChild = !!ent.groupId && this.activeGroupId === ent.groupId;
                        if (!e.shiftKey && (!this.selectedIds.has(ent.id) || (editChild && this._groupSelection().has(ent.groupId)))) this.clearSelection();
                        if(e.shiftKey && this.selectedIds.delete(ent.id)){
                            this._groupSelection().delete(ent.groupId);this._notifyCombinedSelection();this._syncDom();return;
                        }
                        this._selectWithGroup(ent, editChild);
                        this._notifyCombinedSelection();

                        const movable = this._getSelectedEntities().filter((m) => !m.locked);
                        if (movable.length) {
                            if (this.ink.selectedStrokeIds.size) this.ink.pushUndoSnapshot();
                            this.dragState = {
                                mode: 'move',
                                pointerId: e.pointerId,
                                startWorld: worldPt,
                                lastWorld: worldPt,
                                origins: movable.map((m) => ({ entity: m, x: m.x, y: m.y })),
                                moveStrokes: this.ink.selectedStrokeIds.size > 0
                            };
                        }
                        this._syncDom();
                        this.ink.render();
                        this.stageEl.setPointerCapture(e.pointerId);
                        return;
                    }
                }

                const hitStroke = this.ink.findStrokeAt(worldPt.x, worldPt.y);
                if (hitStroke) {
                    const editChild = !!hitStroke.groupId && this.activeGroupId === hitStroke.groupId;
                    if (!e.shiftKey && (!this.ink.selectedStrokeIds.has(hitStroke.id) || (editChild && this._groupSelection().has(hitStroke.groupId)))) this.clearSelection();
                    if(e.shiftKey && this.ink.selectedStrokeIds.delete(hitStroke.id)){
                        this._groupSelection().delete(hitStroke.groupId);this._notifyCombinedSelection();this.ink.render();this._syncDom();return;
                    }
                    this._selectStrokeWithGroup(hitStroke, editChild);
                    this.ink.pushUndoSnapshot();
                    this._notifyCombinedSelection();

                    const movable = this._getSelectedEntities().filter((m) => !m.locked);
                    this.dragState = {
                        mode: 'move',
                        pointerId: e.pointerId,
                        startWorld: worldPt,
                        lastWorld: worldPt,
                        origins: movable.map((m) => ({ entity: m, x: m.x, y: m.y })),
                        moveStrokes: true
                    };
                    this._syncDom();
                    this.ink.render();
                    this.stageEl.setPointerCapture(e.pointerId);
                    return;
                }
            }

            if (!e.shiftKey) {
                this.clearSelection();
            }
            this._notifyCombinedSelection();
            this._syncDom();
            this.ink.render();

            const rect = this.stageEl.getBoundingClientRect();
            this.dragState = {
                mode: 'marquee',
                pointerId: e.pointerId,
                startClientX: e.clientX - rect.left,
                startClientY: e.clientY - rect.top,
                curClientX: e.clientX - rect.left,
                curClientY: e.clientY - rect.top
            };
            this.stageEl.setPointerCapture(e.pointerId);
        });

        this.stageEl.addEventListener('pointermove', (e) => {
            if (this.board) {
                const rect = this.stageEl.getBoundingClientRect();
                this.rulerRenderer.setCursor(e.clientX - rect.left, e.clientY - rect.top);
                this.rulerRenderer.draw({
                    width: rect.width,
                    height: rect.height,
                    viewport: this.board.viewport,
                    visible: this.getSettings().showRulers !== false
                });
                const w = this.screenToWorld(e.clientX, e.clientY);
                this.onCursorMove?.(w);
            }

            if (this.touchGestures.has(e.pointerId)) {
                const prev = this.touchGestures.get(e.pointerId);
                const next = { x: e.clientX, y: e.clientY };
                this.touchGestures.set(e.pointerId, next);
                if (this.touchGestures.size === 1) {
                    this._handleTouchGesture({ type: 'pan', dx: next.x - prev.x, dy: next.y - prev.y });
                } else if (this.touchGestures.size === 2 && this.pinchPrev) {
                    const pts = [...this.touchGestures.values()];
                    const cx = (pts[0].x + pts[1].x) / 2;
                    const cy = (pts[0].y + pts[1].y) / 2;
                    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                    this._handleTouchGesture({
                        type: 'pinch',
                        scale: dist / Math.max(1, this.pinchPrev.dist),
                        cx,
                        cy,
                        dx: cx - this.pinchPrev.cx,
                        dy: cy - this.pinchPrev.cy
                    });
                    this.pinchPrev = { cx, cy, dist };
                }
                return;
            }

            if (!this.dragState || !this.board || this.dragState.pointerId !== e.pointerId) return;

            if (this.dragState.mode === 'pan') {
                this.board.viewport.x = this.dragState.origVpX + (e.clientX - this.dragState.startX);
                this.board.viewport.y = this.dragState.origVpY + (e.clientY - this.dragState.startY);
                this._applyViewport();
            } else if (this.dragState.mode === 'move') {
                const cur = this.screenToWorld(e.clientX, e.clientY);
                const dx = cur.x - this.dragState.startWorld.x;
                const dy = cur.y - this.dragState.startWorld.y;

                let snapDx = 0, snapDy = 0;
                if (this.dragState.origins.length) {
                    const lead = this.dragState.origins[0];
                    const movingIds = new Set(this.dragState.origins.map((o) => o.entity.id));
                    const snapped = this._snapPosition(movingIds, lead.x + dx, lead.y + dy, lead.entity.width, lead.entity.height);
                    snapDx = snapped.x - (lead.x + dx);
                    snapDy = snapped.y - (lead.y + dy);

                    for (const o of this.dragState.origins) {
                        o.entity.x = Math.round(o.x + dx + snapDx);
                        o.entity.y = Math.round(o.y + dy + snapDy);
                    }
                }

                if (this.dragState.moveStrokes) {
                    const stepDx = (cur.x - this.dragState.lastWorld.x) + snapDx - (this.dragState.lastSnapDx || 0);
                    const stepDy = (cur.y - this.dragState.lastWorld.y) + snapDy - (this.dragState.lastSnapDy || 0);
                    this.dragState.lastSnapDx = snapDx; this.dragState.lastSnapDy = snapDy;
                    this.ink.translateSelectedStrokes(stepDx, stepDy, new Set(this.dragState.origins.map(o=>o.entity.id)));
                    this.dragState.lastWorld = cur;
                }

                this._fastUpdatePositions();
                this._applyViewport();
                this._emitChange();
            } else if (this.dragState.mode === 'resize') {
                const cur = this.screenToWorld(e.clientX, e.clientY);
                const dx = cur.x - this.dragState.startWorld.x;
                const dy = cur.y - this.dragState.startWorld.y;
                const { orig, handle, entity } = this.dragState;

                let nx = orig.x, ny = orig.y, nw = orig.width, nh = orig.height;
                if (handle.includes('e')) nw = Math.max(40, orig.width + dx);
                if (handle.includes('s')) nh = Math.max(40, orig.height + dy);
                if (handle.includes('w')) { nw = Math.max(40, orig.width - dx); nx = orig.x + (orig.width - nw); }
                if (handle.includes('n')) { nh = Math.max(40, orig.height - dy); ny = orig.y + (orig.height - nh); }

                if (handle.length === 2 && !e.shiftKey && entity.kind !== 'text') {
                    const ratio = orig.width / Math.max(1, orig.height);
                    nh = nw / ratio;
                    if (handle.includes('n')) ny = orig.y + (orig.height - nh);
                }

                entity.x = Math.round(nx);
                entity.y = Math.round(ny);
                entity.width = Math.round(nw);
                entity.height = Math.round(nh);
                this._fastUpdatePositions();
                this._applyViewport();
                this._emitChange();
            } else if (this.dragState.mode === 'marquee') {
                const rect = this.stageEl.getBoundingClientRect();
                const cx = e.clientX - rect.left;
                const cy = e.clientY - rect.top;
                this.dragState.curClientX = cx;
                this.dragState.curClientY = cy;

                const x = Math.min(cx, this.dragState.startClientX);
                const y = Math.min(cy, this.dragState.startClientY);
                const w = Math.abs(cx - this.dragState.startClientX);
                const h = Math.abs(cy - this.dragState.startClientY);

                this.marqueeEl.classList.remove('hidden');
                this.marqueeEl.style.left = `${x}px`;
                this.marqueeEl.style.top = `${y}px`;
                this.marqueeEl.style.width = `${w}px`;
                this.marqueeEl.style.height = `${h}px`;
            }
        });

        const finishDrag = (e) => {
            if (this.touchGestures.has(e.pointerId)) {
                this.touchGestures.delete(e.pointerId);
                if (this.touchGestures.size < 2) this.pinchPrev = null;
                return;
            }

            if (!this.dragState || this.dragState.pointerId !== e.pointerId) return;

            if (this.dragState.mode === 'marquee') {
                const rect = this.stageEl.getBoundingClientRect();
                const x1 = Math.min(this.dragState.startClientX, this.dragState.curClientX);
                const x2 = Math.max(this.dragState.startClientX, this.dragState.curClientX);
                const y1 = Math.min(this.dragState.startClientY, this.dragState.curClientY);
                const y2 = Math.max(this.dragState.startClientY, this.dragState.curClientY);
                this.marqueeEl.classList.add('hidden');

                if (x2 - x1 > 4 || y2 - y1 > 4) {
                    const p1 = this.screenToWorld(rect.left + x1, rect.top + y1);
                    const p2 = this.screenToWorld(rect.left + x2, rect.top + y2);

                    const enclosed=this.dragState.curClientX>=this.dragState.startClientX;
                    for (const item of this.board.items) {
                        if (item.locked || !this.isEntityVisible(item)) continue;
                        const b=outer(item);
                        if (enclosed ? b.x>=p1.x && b.x+b.width<=p2.x && b.y>=p1.y && b.y+b.height<=p2.y :
                            b.x<p2.x && b.x+b.width>p1.x && b.y<p2.y && b.y+b.height>p1.y) {
                            this._selectWithGroup(item);
                        }
                    }
                    if (this.getSettings().inkVisible !== false) {
                        this.ink.selectStrokesInRect(p1.x, p1.y, p2.x, p2.y,enclosed);
                        for (const stroke of this._getSelectedStrokes()) this._selectStrokeWithGroup(stroke);
                    }

                    this._notifyCombinedSelection();
                    this._syncDom();
                    this.ink.render();
                }
            } else {
                this.snapGuides = [];
                this._applyViewport();
            }

            const completedMode = this.dragState.mode;
            this.dragState = null;
            if (completedMode !== 'marquee') this._emitChange(completedMode==='pan'?'viewport':completedMode);
            if (this.stageEl.hasPointerCapture(e.pointerId)) {
                this.stageEl.releasePointerCapture(e.pointerId);
            }
            this._finishItemClick(e);
        };

        this.stageEl.addEventListener('pointerup', finishDrag);
        this.stageEl.addEventListener('pointercancel', finishDrag);
    }

    _finishItemClick(e) {
        const candidate = this.itemClickCandidate;
        this.itemClickCandidate = null;
        if (!candidate || candidate.pointerId !== e.pointerId || e.type === 'pointercancel' ||
            Math.hypot(e.clientX-candidate.x,e.clientY-candidate.y)>5) {
            this.lastItemClick = null;
            return;
        }
        const now = e.timeStamp;
        const prior = this.lastItemClick;
        if (prior?.id === candidate.id && now-prior.time < 500 && Math.hypot(e.clientX-prior.x,e.clientY-prior.y)<12) {
            this.lastItemClick = null;
            if(candidate.group){this.frameSelection?.();return;}
            const item = this._getEntityById(candidate.id);
            if (!item || item.locked) return;
            if (item.kind === 'text') this.itemDomPool.get(item.id)?.beginTextEdit?.();
            else if(item.kind==='image')this.frameSelection?.();
        } else {
            this.lastItemClick = {...candidate,time:now};
        }
    }

    isEntityVisible(entity) {
        return (!this.isolated || this.isolated.has(entity.id)) && entity.visible !== false && this.board.groups?.find(g=>g.id===entity.groupId)?.visible !== false;
    }

    _groupSelection() { return this.selectedGroupIds ||= new Set(); }

    get activeGroupId() {
        const groups = this._groupSelection();
        const selected = [...this._getSelectedEntities(), ...this._getSelectedStrokes()];
        if (groups.size === 1 && selected.every(i => i.groupId === [...groups][0])) return [...groups][0];
        if (groups.size || !selected.length) return null;
        const id = selected[0].groupId;
        return id && selected.every(i=>i.groupId===id) ? id : null;
    }

    clearSelection() {
        this._groupSelection().clear();
        this.selectedIds.clear();
        this.ink.selectedStrokeIds.clear();
    }

    _getSelectedStrokes() {
        return (this.board?.strokes || []).filter(s=>this.ink.selectedStrokeIds.has(s.id));
    }

    _addGroupSelection(id) {
        this._groupSelection().add(id);
        for (const item of groupMembers(this.board,id)) this.selectedIds.add(item.id);
        for (const stroke of groupStrokes(this.board,id)) this.ink.selectedStrokeIds.add(stroke.id);
    }

    _selectWithGroup(entity, individual = false) {
        this.selectedIds.add(entity.id);
        if (entity.groupId && !individual) this._addGroupSelection(entity.groupId);
    }

    _selectStrokeWithGroup(stroke, individual = false) {
        this.ink.selectedStrokeIds.add(stroke.id);
        if (stroke.groupId && !individual) this._addGroupSelection(stroke.groupId);
    }

    selectStrokeById(id, additive = false) {
        const stroke = this.board.strokes.find(s=>s.id===id);
        if (!stroke) return;
        if (!additive) this.clearSelection();
        this._selectStrokeWithGroup(stroke, true);
        this._syncDom();
        this.ink.render();
        this._notifyCombinedSelection();
    }

    _groupBounds(id) {
        if (this.board.groups.find(g=>g.id===id)?.visible === false) return null;
        const all = [...groupMembers(this.board,id).filter(i=>i.visible!==false),
            ...groupStrokes(this.board,id).filter(s=>s.visible!==false).map(s=>strokeRect(s,this.board)).filter(Boolean)];
        return all.length ? this._computeBounds(all) : null;
    }

    _fastUpdatePositions() {
        for (let i = 0; i < this.board.items.length; i++) {
            const item = this.board.items[i];
            const el = this.itemDomPool.get(item.id);
            if (el) this._updateItemElement(el, item, i);
        }
    }

    async addTextLabel() {
        const board = this.board;
        const targetGroup = this.activeGroupId;
        const rect = this.stageEl.getBoundingClientRect();
        const center = this.screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
        const label = {
            id: crypto.randomUUID(),
            kind: 'text',
            name: 'Text Label',
            text: 'Text label',
            x: Math.round(center.x - 140),
            y: Math.round(center.y - 30),
            width: 280,
            height: 60,
            rotation: 0,
            opacity: 1,
            locked: false
        };
        if (targetGroup) label.groupId = targetGroup;
        this.board.items.push(label);this.isolated?.add(label.id);
        this.clearSelection();
        this.selectedIds.add(label.id);
        this.ink.setTool('select');
        // Wait for the new label to be mounted before requesting focus.
        await this._syncDom();
        if (this.board !== board || !this.selectedIds.has(label.id)) return label;
        this._notifyCombinedSelection();
        this._emitChange();
        this.itemDomPool.get(label.id)?.beginTextEdit?.();
        return label;
    }

    addGroup() {
        const items = [...this._getSelectedEntities(), ...this._getSelectedStrokes()];
        const group = { id: crypto.randomUUID(), title: nextGroupTitle(this.board) };
        if (!items.length && this.stageEl) {
            const rect = this.stageEl.getBoundingClientRect();
            const center = this.screenToWorld(rect.left + rect.width/2,rect.top + rect.height/2);
            group.x = center.x-80; group.y = center.y-32;
            group.width = 160; group.height = 64;
        }
        this.board.groups.push(group);
        const previous = new Set(items.map(i => i.groupId).filter(Boolean));
        for (const item of items) item.groupId = group.id;
        this.board.groups = this.board.groups.filter(g => !previous.has(g.id) || groupHasMembers(this.board, g.id));
        this._groupSelection().clear();
        this._groupSelection().add(group.id);
        this.ink.setTool?.('select');
        this._renderSelectionOverlay();
        this._notifyCombinedSelection();
        this._emitChange();
        this.onNotify?.(items.length ? `Grouped ${items.length} items` : 'Created empty group. Select items, then use Add selection on its row.');
        return group;
    }

    addSelectionToGroup(id) {
        if (!this.board.groups.some(g => g.id === id)) return;
        const selected = [...this._getSelectedEntities(), ...this._getSelectedStrokes()];
        const previous = new Set(selected.map(i => i.groupId).filter(gid => gid && gid !== id));
        for (const item of selected) item.groupId = id;
        this.board.groups = this.board.groups.filter(g => !previous.has(g.id) || groupHasMembers(this.board, g.id));
        this.selectGroup(id);
        this._emitChange();
    }

    selectGroup(id, additive = false) {
        if (!this.board.groups.some(g=>g.id===id)) return;
        if (!additive) this.clearSelection();
        this._addGroupSelection(id);
        this._syncDom();
        this.ink.render();
        this._notifyCombinedSelection();
    }

    removeGroup(id) {
        for (const item of [...groupMembers(this.board, id), ...groupStrokes(this.board,id)]) delete item.groupId;
        this._groupSelection().delete(id);
        this.board.groups = this.board.groups.filter(g => g.id !== id);
        this._syncDom();
        this.ink.render();
        this._renderSelectionOverlay();
        this._emitChange();
    }

    getGroupRegions() {
        return this.board.groups.flatMap(group => {
            const b = this._groupBounds(group.id);
            if (!b) return [];
            return [{ x: b.minX, y: b.minY, width: b.width, height: b.height }];
        });
    }

    async addEmbeddedItems(items, targetPoint = null) {
        const rect = this.stageEl.getBoundingClientRect();
        const anchor = targetPoint || this.screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
        items.forEach((item, idx) => {
            item.x = Math.round(anchor.x - item.width / 2 + idx * 28);
            item.y = Math.round(anchor.y - item.height / 2 + idx * 28);
            if (this.activeGroupId) item.groupId = this.activeGroupId;
            this.board.items.push(item);
            this.isolated?.add(item.id);
        });
        this.clearSelection();for(const i of items)this.selectedIds.add(i.id);this._notifyCombinedSelection();
        await this._syncDom();
        this._applyViewport();
        this._emitChange();
    }

    groupSelected() {
        if (!this.selectedIds.size && !this.ink.selectedStrokeIds.size) return;
        this.addGroup();
    }

    ungroupSelected() {
        const ids = new Set([...this._groupSelection(), ...[...this._getSelectedEntities(), ...this._getSelectedStrokes()].map(i => i.groupId).filter(Boolean)]);
        for (const id of ids) this.removeGroup(id);
        if (ids.size) this.onNotify?.('Ungrouped items');
    }

    toggleLockSelected() {
        const sel = this._getSelectedEntities();
        if (!sel.length) return;
        const next = !sel[0].locked;
        for (const ent of sel) ent.locked = next;
        this._syncDom();
        this._emitChange();
    }

    toggleItemFilter(prop) {
        const sel = this._getSelectedEntities().filter((e) => this.board.items.includes(e));
        if (!sel.length) return;
        const next = !sel[0][prop];
        for (const item of sel) item[prop] = next;
        this._syncDom();
        this._emitChange();
    }

    setCropOnSelected(cropRect) {
        const sel = this._getSelectedEntities().filter((e) => e.kind === 'image');
        for (const item of sel) item.crop = cropRect;
        this._syncDom();
        this._emitChange();
    }

    getExportRegion() {
        const sel = [...this._getSelectedEntities(), ...this._getSelectedStrokes().map(s=>strokeRect(s,this.board)).filter(Boolean)];
        if (sel.length) {
            const b = this._computeBounds(sel);
            return { x: b.minX, y: b.minY, width: b.width, height: b.height };
        }
        const all = [...this.board.items.filter(i=>this.isEntityVisible(i)), ...(this.board.strokes || []).filter(s=>this.isEntityVisible(s)).map(s=>strokeRect(s,this.board)).filter(Boolean)];
        if (all.length) {
            const b = this._computeBounds(all);
            return { x: b.minX - 24, y: b.minY - 24, width: b.width + 48, height: b.height + 48 };
        }
        return { x: 0, y: 0, width: 1280, height: 720 };
    }

    getSelectedVideoView() {
        const sel = this._getSelectedEntities();
        if (sel.length !== 1 || sel[0].kind !== 'video') return null;
        return this.governor.views.get(sel[0].id) || null;
    }

    bringForward() {
        const idx = this.board.items.findIndex((i) => this.selectedIds.has(i.id));
        if (idx !== -1 && idx < this.board.items.length - 1) {
            const [m] = this.board.items.splice(idx, 1);
            this.board.items.splice(idx + 1, 0, m);
            this._syncDom();
            this._emitChange();
        }
    }

    sendBackward() {
        const idx = this.board.items.findIndex((i) => this.selectedIds.has(i.id));
        if (idx > 0) {
            const [m] = this.board.items.splice(idx, 1);
            this.board.items.splice(idx - 1, 0, m);
            this._syncDom();
            this._emitChange();
        }
    }

    selectEntityById(id, additive = false, individual = false) {
        const ent = this._getEntityById(id);
        if (!ent) return;
        if (!additive) this.clearSelection();
        this._selectWithGroup(ent, individual);
        this._syncDom();
        this.ink.render();
        this._notifyCombinedSelection();
    }

    async requestGroupDeletion(ids) {
        const board = this.board;
        const groups = board.groups.filter(g=>ids.includes(g.id));
        if (!groups.length) return false;
        const count = groups.reduce((n,g)=>n+groupMembers(board,g.id).length+groupStrokes(board,g.id).length,0);
        const choice = await this.onConfirmGroupDelete?.(groups,count);
        if (this.board !== board || !['group','all'].includes(choice)) return false;
        this.deleteGroups(groups.map(g=>g.id),choice === 'all');
        return true;
    }

    deleteGroups(ids, deleteChildren = false) {
        const groupIds = new Set(ids);
        const memberItems = this.board.items.filter(i=>groupIds.has(i.groupId));
        const memberStrokes = (this.board.strokes || []).filter(s=>groupIds.has(s.groupId));
        if (memberStrokes.length) this.ink.pushUndoSnapshot();
        if (deleteChildren) {
            const removedAssets = new Map(memberItems.map(i=>[i.id,i]));
            this.board.items = this.board.items.filter(i=>!groupIds.has(i.groupId));
            this.board.strokes = this.board.strokes.filter(s=>!groupIds.has(s.groupId));
            // A stroke outside the deleted group is not a child. Preserve it in world space
            // if its video anchor was a deleted child.
            for (const stroke of this.board.strokes) {
                const asset = removedAssets.get(stroke.anchor?.assetId);
                if (!asset) continue;
                detach(stroke,asset);
            }
        } else {
            for (const child of [...memberItems,...memberStrokes]) delete child.groupId;
        }
        this.board.groups = this.board.groups.filter(g=>!groupIds.has(g.id));
        this.clearSelection();
        this._syncDom();
        this._applyViewport();
        this.ink.render();
        this._notifyCombinedSelection();
        this._emitChange();
    }

    async deleteSelected() {
        const groups = [...this._groupSelection()];
        if (groups.length) {
            // Group intent is explicit; do not independently delete its selected children.
            await this.requestGroupDeletion(groups);
            return;
        }
        const hasItems = this.selectedIds.size > 0;
        const hasStrokes = this.ink.selectedStrokeIds.size > 0;
        if (!hasItems && !hasStrokes) return;
        if (hasItems) {
            for(const s of this.board.strokes){
                const i=s.anchor && this._getEntityById(s.anchor.assetId);
                if(i && !i.locked && this.selectedIds.has(i.id))detach(s,i);
            }
            this.board.items = this.board.items.filter((i) => !this.selectedIds.has(i.id) || i.locked);
            this.selectedIds.clear();
        }
        if (hasStrokes) this.ink.deleteSelectedStrokes();
        this._notifyCombinedSelection();
        this._syncDom();
        this._applyViewport();
        this._emitChange();
    }

    nudgeSelection(dx, dy) {
        let changed = false;
        const movable = this._getSelectedEntities().filter((m) => !m.locked);
        if (movable.length) {
            for (const ent of movable) {
                ent.x += dx;
                ent.y += dy;
            }
            changed = true;
        }
        if (this.ink.selectedStrokeIds.size) {
            this.ink.pushUndoSnapshot();
            this.ink.translateSelectedStrokes(dx, dy, new Set(movable.map(m=>m.id)));
            changed = true;
        }
        if (changed) {
            this._fastUpdatePositions();
            this._applyViewport();
            this._emitChange();
        }
    }

    autoArrange() {
        const target = this._getSelectedEntities().filter((e) => this.board.items.includes(e) && !e.locked);
        if(this.openLayout)return this.openLayout();
        const list=target.filter(i=>this.isEntityVisible(i));
        if(list.length<2)return this.onNotify?.('Select at least two items');
        if (!list.length) return;

        const cols = Math.ceil(Math.sqrt(list.length));
        const gap = 24;
        const originX = Math.min(...list.map((i) => i.x));
        const originY = Math.min(...list.map((i) => i.y));

        let curX = originX, curY = originY, rowMaxH = 0;
        list.forEach((item, idx) => {
            if (idx > 0 && idx % cols === 0) {
                curX = originX; curY += rowMaxH + gap; rowMaxH = 0;
            }
            item.x = Math.round(curX);
            item.y = Math.round(curY);
            curX += item.width + gap;
            rowMaxH = Math.max(rowMaxH, item.height);
        });
        this._syncDom();
        this._applyViewport();
        this._emitChange();
        this.onNotify?.(`Auto-arranged ${list.length} items`);
    }

    updateSetting(key, value) {
        this.board.settings[key] = value;
        this._applyViewport();
        this._emitChange();
    }

    toggleSetting(key) {
        const next = !this.board.settings[key];
        this.updateSetting(key, next);
        return next;
    }

    fitCameraTo(box, padding = 48) {
        const rect = this.stageEl.getBoundingClientRect();
        const zoom = Math.max(.01,Math.min((rect.width - padding * 2) / Math.max(1, box.width), (rect.height - padding * 2) / Math.max(1, box.height), 2));
        const targetX = rect.width / 2 - (box.x + box.width / 2) * zoom;
        const targetY = rect.height / 2 - (box.y + box.height / 2) * zoom;
        this._animateViewportTo({ x: targetX, y: targetY, zoom });
    }

    _animateViewportTo(target) {
        cancelAnimationFrame(this.animFrame);
        const start = { ...this.board.viewport };
        const startTime = performance.now();
        const step = (now) => {
            const t = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1, (now - startTime) / 300);
            const ease = 1 - Math.pow(1 - t, 3);
            this.board.viewport.x = start.x + (target.x - start.x) * ease;
            this.board.viewport.y = start.y + (target.y - start.y) * ease;
            this.board.viewport.zoom = start.zoom + (target.zoom - start.zoom) * ease;
            this._applyViewport();
            if (t < 1) this.animFrame = requestAnimationFrame(step);
            else this._emitChange("viewport");
        };
        this.animFrame = requestAnimationFrame(step);
    }

    startSlideshow() {
        const grouped = this.getGroupRegions();
        const targets = [...grouped, ...this.board.items.filter(i => !i.groupId && i.visible !== false)];
        if (!targets.length) {
            this.onNotify?.('Add an item or group first to run Slideshow');
            return false;
        }
        this.slideshow.active = true;
        this.slideshow.index = 0;
        this.fitCameraTo(targets[0]);
        return true;
    }

    stepSlideshow(delta) {
        const grouped = this.getGroupRegions();
        const targets = [...grouped, ...this.board.items.filter(i => !i.groupId && i.visible !== false)];
        if (!targets.length) return;
        this.slideshow.index = (this.slideshow.index + delta + targets.length) % targets.length;
        this.fitCameraTo(targets[this.slideshow.index]);
    }

    toggleSlideshowAutoplay() {
        if (this.slideshow.playing) {
            clearInterval(this.slideshow.timer);
            this.slideshow.playing = false;
            return false;
        }
        this.slideshow.playing = true;
        this.slideshow.timer = setInterval(() => this.stepSlideshow(1), 3500);
        return true;
    }

    stopSlideshow() {
        clearInterval(this.slideshow.timer);
        this.slideshow.active = false;
        this.slideshow.playing = false;
    }
}