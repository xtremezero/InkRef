import {toWorld,toLocal} from '../core/geometry.js';
export class InkEngine {
    constructor(opts) {
        this.stageEl = opts.stageEl;
        this.getBoard = opts.getBoard;
        this.getActiveGroup = opts.getActiveGroup;
        this.isStrokeVisible = opts.isStrokeVisible;
        this.canEditStroke = opts.canEditStroke;
        this.screenToWorld = opts.screenToWorld;
        this.onViewportGesture = opts.onViewportGesture;
        this.onStrokesChange = opts.onStrokesChange;
        this.onSelectionChange = opts.onSelectionChange;
        this.onNotify = opts.onNotify;
        this.findVideoAtWorldPoint = opts.findVideoAtWorldPoint;
        this.getItemAndVideoTime = opts.getItemAndVideoTime;

        this.tool = 'select'; // 'select' | 'boxSelect' | 'pen' | 'tiltPen' | 'highlighter' | 'eraser' | 'lasso' | 'shape'
        this.shapeKind = 'rect';
        this.color = '#ffd166';
        this.highlighterColor = '#fde047';
        this.size = 4;
        this.stylusOnly = false;
        this.invertInk = false;
        this.anchorToVideo = false;
        this.anchorDuration = 1.5;
        this.showGhostTimecode = true;

        this.activeStroke = null;
        this.predictedPoints = [];
        this.lassoPolygon = null;
        this.selectedStrokeIds = new Set();
        this.lassoMoveState = null;
        this.activeTouches = new Map();
        this.pinchPrev = null;

        this.undoStack = [];
        this.redoStack = [];

        this._buildCanvases();
        this._bindEvents();
    }

    _buildCanvases() {
        this.hlCanvas = document.createElement('canvas');
        this.hlCanvas.className = 'highlighter-layer';
        this.hlCtx = this.hlCanvas.getContext('2d');

        this.hlBuffer = document.createElement('canvas');
        this.hlBufferCtx = this.hlBuffer.getContext('2d');

        this.inkCanvas = document.createElement('canvas');
        this.inkCanvas.className = 'ink-layer';
        this.inkCtx = this.inkCanvas.getContext('2d');

        this.stageEl.append(this.hlCanvas, this.inkCanvas);
    }

    setTool(tool, shapeKind = null) {
        this.tool = tool;
        if (shapeKind) this.shapeKind = shapeKind;
        const isSpatialSelect = tool === 'select' || tool === 'boxSelect';
        this.inkCanvas.style.pointerEvents = isSpatialSelect ? 'none' : 'auto';
        this.inkCanvas.style.cursor = tool === 'eraser' ? 'cell' : isSpatialSelect ? 'default' : 'crosshair';

        if (tool !== 'lasso') this.lassoPolygon = null;
        if (!isSpatialSelect && tool !== 'lasso') {
            this.selectedStrokeIds.clear();
            this.onSelectionChange?.();
        }
        this.render();
    }

    setStylusOnly(enabled) {
        this.stylusOnly = enabled;
    }

    setInvertInk(enabled) {
        this.invertInk = enabled;
        this.inkCanvas.style.filter = enabled ? 'invert(1) hue-rotate(180deg)' : '';
    }

    resetHistory() {
        this.undoStack = [];
        this.redoStack = [];
        this.selectedStrokeIds.clear();
        this.lassoPolygon = null;
    }

    pushUndoSnapshot() {
        this._pushUndo();
    }

    _pushUndo() {
        if(this.unifiedHistory)return;
        const board = this.getBoard();
        if (!board) return;
        this.undoStack.push(JSON.stringify(board.strokes || []));
        if (this.undoStack.length > 50) this.undoStack.shift();
        this.redoStack = [];
    }

    undo() {
        const board = this.getBoard();
        if (!board || !this.undoStack.length) return;
        this.redoStack.push(JSON.stringify(board.strokes || []));
        board.strokes = JSON.parse(this.undoStack.pop());
        this.selectedStrokeIds.clear();
        this.onSelectionChange?.();
        this.render();
        this.onStrokesChange?.();
    }

    redo() {
        const board = this.getBoard();
        if (!board || !this.redoStack.length) return;
        this.undoStack.push(JSON.stringify(board.strokes || []));
        board.strokes = JSON.parse(this.redoStack.pop());
        this.selectedStrokeIds.clear();
        this.onSelectionChange?.();
        this.render();
        this.onStrokesChange?.();
    }

    deleteSelectedStrokes() {
        const board = this.getBoard();
        if (!board || !this.selectedStrokeIds.size) return;
        this._pushUndo();
        board.strokes = board.strokes.filter((s) => !this.selectedStrokeIds.has(s.id) || s.locked);
        this.selectedStrokeIds.clear();
        this.onSelectionChange?.();
        this.render();
        this.onStrokesChange?.();
    }

    resizeAndRender() {
        const rect = this.stageEl.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.floor(rect.width * dpr));
        const h = Math.max(1, Math.floor(rect.height * dpr));

        for (const c of [this.hlCanvas, this.hlBuffer, this.inkCanvas]) {
            if (c.width !== w || c.height !== h) {
                c.width = w;
                c.height = h;
            }
        }
        this.render();
    }

    _bindEvents() {
        this.inkCanvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
        this.inkCanvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
        this.inkCanvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
        this.inkCanvas.addEventListener('pointercancel', (e) => this._onPointerUp(e));
    }

    _isPalmTouch(e) {
        if (e.pointerType !== 'touch') return false;
        if ((e.width && e.width > 28) || (e.height && e.height > 28)) return true;
        return this.stylusOnly;
    }

    _onPointerDown(e) {
        const board = this.getBoard();
        if (!board || this.tool === 'select' || this.tool === 'boxSelect') return;
        e.preventDefault();

        if (e.pointerType === 'pen' && !this.stylusOnly) {
            this.stylusOnly = true;
            this.onNotify?.('Stylus detected: Finger pan/zoom & palm rejection active');
        }

        if (this._isPalmTouch(e)) {
            if (e.width > 28 || e.height > 28) return;
            this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
            this.inkCanvas.setPointerCapture(e.pointerId);
            if (this.activeTouches.size === 2) this.pinchPrev = this._getPinchMetrics();
            return;
        }

        if (e.button !== 0 && e.pointerType === 'mouse') return;

        this.inkCanvas.setPointerCapture(e.pointerId);
        const pt = this._toWorldPoint(e);

        if (this.tool === 'eraser') {
            this._pushUndo();
            this.activeStroke = { tool: 'eraser', pointerId: e.pointerId };
            this._eraseNear(pt.x, pt.y);
            return;
        }

        if (this.tool === 'lasso') {
            if (this.selectedStrokeIds.size && this._isInsideSelectionBounds(pt)) {
                this._pushUndo();
                this.lassoMoveState = { pointerId: e.pointerId, last: pt };
                return;
            }
            this.selectedStrokeIds.clear();
            this.onSelectionChange?.();
            this.lassoPolygon = [pt];
            this.activeStroke = { tool: 'lasso', pointerId: e.pointerId };
            this.render();
            return;
        }

        let anchorMeta = null;
        if (this.anchorToVideo) {
            const target = this.findVideoAtWorldPoint?.(pt.x, pt.y);
            if (target) {
                const t = target.currentTime || 0;
                anchorMeta = {
                    item: target.item,
                    tStart: Math.max(0, Math.round((t - 0.05) * 1000) / 1000),
                    tEnd: Math.round((t + this.anchorDuration) * 1000) / 1000,
                    refWidth: target.item.width
                };
            }
        }

        if (this.tool === 'shape') {
            this._pushUndo();
            this.activeStroke = {
                id: crypto.randomUUID(),
                tool: 'shape',
                shapeKind: this.shapeKind,
                color: this.color,
                size: this.size,
                pointerId: e.pointerId,
                anchorMeta,
                start: pt,
                end: pt
            };
            this.render();
            return;
        }

        this._pushUndo();
        const isHl = this.tool === 'highlighter';
        this.activeStroke = {
            id: crypto.randomUUID(),
            tool: this.tool,
            color: isHl ? this.highlighterColor : this.color,
            size: isHl ? Math.max(16, this.size * 4.5) : this.size,
            opacity: isHl ? 0.36 : 1,
            pointerId: e.pointerId,
            anchorMeta,
            points: [pt]
        };
        this.predictedPoints = [];
        this.render();
    }

    _onPointerMove(e) {
        if (this.activeTouches.has(e.pointerId)) {
            const prev = this.activeTouches.get(e.pointerId);
            const next = { x: e.clientX, y: e.clientY };
            this.activeTouches.set(e.pointerId, next);

            if (this.activeTouches.size === 1) {
                this.onViewportGesture?.({ type: 'pan', dx: next.x - prev.x, dy: next.y - prev.y });
            } else if (this.activeTouches.size === 2 && this.pinchPrev) {
                const cur = this._getPinchMetrics();
                this.onViewportGesture?.({
                    type: 'pinch',
                    scale: cur.dist / Math.max(1, this.pinchPrev.dist),
                    cx: cur.cx,
                    cy: cur.cy,
                    dx: cur.cx - this.pinchPrev.cx,
                    dy: cur.cy - this.pinchPrev.cy
                });
                this.pinchPrev = cur;
            }
            return;
        }

        if (this.lassoMoveState && this.lassoMoveState.pointerId === e.pointerId) {
            const pt = this._toWorldPoint(e);
            const dx = pt.x - this.lassoMoveState.last.x;
            const dy = pt.y - this.lassoMoveState.last.y;
            this.lassoMoveState.last = pt;
            this.translateSelectedStrokes(dx, dy);
            this.render();
            return;
        }

        if (!this.activeStroke || this.activeStroke.pointerId !== e.pointerId) return;

        if (this.activeStroke.tool === 'eraser') {
            const pt = this._toWorldPoint(e);
            this._eraseNear(pt.x, pt.y);
            return;
        }

        if (this.activeStroke.tool === 'lasso') {
            this.lassoPolygon.push(this._toWorldPoint(e));
            this.render();
            return;
        }

        if (this.activeStroke.tool === 'shape') {
            this.activeStroke.end = this._toWorldPoint(e);
            this.render();
            return;
        }

        const coalesced = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        const events = coalesced.length ? coalesced : [e];
        for (const ce of events) {
            const pt = this._toWorldPoint(ce);
            const last = this.activeStroke.points[this.activeStroke.points.length - 1];
            if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.75) {
                if(last && this.stabilize){
                    const weight=this.stabilize/100;
                    pt.x+=(last.x-pt.x)*weight;
                    pt.y+=(last.y-pt.y)*weight;
                }
                this.activeStroke.points.push(pt);
            }
        }

        const predicted = e.getPredictedEvents ? e.getPredictedEvents() : [];
        this.predictedPoints = predicted.map((pe) => this._toWorldPoint(pe));
        this.render();
    }

    _onPointerUp(e) {
        if (this.activeTouches.has(e.pointerId)) {
            this.activeTouches.delete(e.pointerId);
            if (this.activeTouches.size < 2) this.pinchPrev = null;
            return;
        }

        if (this.lassoMoveState && this.lassoMoveState.pointerId === e.pointerId) {
            this.lassoMoveState = null;
            this.onStrokesChange?.();
            return;
        }

        if (!this.activeStroke || this.activeStroke.pointerId !== e.pointerId) return;
        const board = this.getBoard();

        if (this.activeStroke.tool === 'eraser') {
            this.activeStroke = null;
            this.onStrokesChange?.();
            return;
        }

        if (this.activeStroke.tool === 'lasso') {
            this._selectStrokesInLasso();
            if(this.lassoPolygon?.length>=3)this.onLasso?.(this.lassoPolygon);
            this.lassoPolygon = null;
            this.activeStroke = null;
            this.onSelectionChange?.();
            this.render();
            return;
        }

        if (board) {
            board.strokes = board.strokes || [];
            const { pointerId, anchorMeta, ...serializable } = this.activeStroke;
            const group = this.getActiveGroup?.();
            if (group) serializable.groupId = group;
            if (anchorMeta) {
                const vid = anchorMeta.item;
                const invW = 1 / Math.max(1, vid.width);
                const invH = 1 / Math.max(1, vid.height);
                serializable.anchor = {
                    assetId: vid.id,
                    tStart: anchorMeta.tStart,
                    tEnd: anchorMeta.tEnd,
                    refWidth: anchorMeta.refWidth
                };
                const pts=serializable.tool==='shape'?[serializable.start,serializable.end]:serializable.points;
                for(const p of pts)Object.assign(p,toLocal(vid,p));
            }
            board.strokes.push(serializable);
        }

        this.activeStroke = null;
        this.predictedPoints = [];
        this.render();
        this.onStrokesChange?.();
    }

    _getPinchMetrics() {
        const pts = [...this.activeTouches.values()];
        return {
            cx: (pts[0].x + pts[1].x) / 2,
            cy: (pts[0].y + pts[1].y) / 2,
            dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
        };
    }

    _toWorldPoint(e) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        const p = e.pointerType === 'mouse' && e.pressure === 0 ? 0.5 : (e.pressure || 0.5);
        return {
            x: Math.round(w.x * 100) / 100,
            y: Math.round(w.y * 100) / 100,
            p: Math.round(Math.pow(p,this.pressureExponent||1) * 1000) / 1000,
            tx: e.tiltX || 0,
            ty: e.tiltY || 0
        };
    }

    _resolveStrokeForRender(s) {
        if (s.visible === false || this.isStrokeVisible?.(s) === false) return null;
        if (!s.anchor) return { stroke: s, alphaScale: 1 };
        const info = this.getItemAndVideoTime?.(s.anchor.assetId);
        if (!info?.item) return null;

        const { item, currentTime } = info;
        const active = s.anchor.still || currentTime >= s.anchor.tStart && currentTime <= s.anchor.tEnd;
        if (!active && !this.showGhostTimecode) return null;

        const alphaScale = active ? 1 : 0.14;
        const widthScale = item.width / Math.max(1, s.anchor.refWidth || item.width);

        if (s.tool === 'shape') {
            return {
                alphaScale,
                stroke: {
                    ...s,
                    size: s.size * widthScale,
                    start: toWorld(item,s.start),
                    end: toWorld(item,s.end)
                }
            };
        }

        return {
            alphaScale,
            stroke: {
                ...s,
                size: s.size * widthScale,
                points: s.points.map((pt) => ({
                    ...pt,
                    ...toWorld(item,pt)
                }))
            }
        };
    }

    findStrokeAt(wx, wy) {
        const board = this.getBoard();
        if (!board?.strokes?.length) return null;
        const radius = 10 / (board.viewport?.zoom || 1);
        for (let i = board.strokes.length - 1; i >= 0; i--) {
            const raw = board.strokes[i];
            if (raw.locked) continue;
            const resolved = this._resolveStrokeForRender(raw);
            if (!resolved) continue;
            if (this._strokeHitsPoint(resolved.stroke, wx, wy, radius)) return raw;
        }
        return null;
    }

    selectStrokesInRect(x1, y1, x2, y2, enclosed=false) {
        const board = this.getBoard();
        if (!board?.strokes?.length) return;
        const minX = Math.min(x1, x2);
        const maxX = Math.max(x1, x2);
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);

        for (const raw of board.strokes) {
            if(raw.locked)continue;
            const resolved = this._resolveStrokeForRender(raw);
            if (!resolved) continue;
            const s = resolved.stroke;
            if(enclosed){
                const pts=s.tool==='shape'?[s.start,s.end]:s.points||[];
                if(pts.length&&pts.every(p=>p.x>=minX&&p.x<=maxX&&p.y>=minY&&p.y<=maxY))this.selectedStrokeIds.add(raw.id);
                continue;
            }
            if (s.tool === 'shape') {
                const sMinX = Math.min(s.start.x, s.end.x);
                const sMaxX = Math.max(s.start.x, s.end.x);
                const sMinY = Math.min(s.start.y, s.end.y);
                const sMaxY = Math.max(s.start.y, s.end.y);
                if (sMinX <= maxX && sMaxX >= minX && sMinY <= maxY && sMaxY >= minY) {
                    this.selectedStrokeIds.add(raw.id);
                }
            } else if (s.points?.length) {
                if (s.points.length === 1) {
                    const p = s.points[0];
                    if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) {
                        this.selectedStrokeIds.add(raw.id);
                    }
                } else {
                    for (let i = 1; i < s.points.length; i++) {
                        const a = s.points[i - 1], b = s.points[i];
                        if (segmentIntersectsRect(a.x, a.y, b.x, b.y, minX, minY, maxX, maxY)) {
                            this.selectedStrokeIds.add(raw.id);
                            break;
                        }
                    }
                }
            }
        }
    }

    _eraseNear(wx, wy) {
        const board = this.getBoard();
        if (!board?.strokes?.length) return;
        const radius = Math.max(10, this.size * 2) / (board.viewport?.zoom || 1);
        const before = board.strokes.length;

        board.strokes = board.strokes.filter((s) => {
            if (this.canEditStroke?.(s) === false) return true;
            const resolved = this._resolveStrokeForRender(s);
            if (!resolved) return true;
            return !this._strokeHitsPoint(resolved.stroke, wx, wy, radius);
        });
        if (board.strokes.length !== before) {
            this.render();
            this.onStrokesChange?.();
        }
    }

    _strokeHitsPoint(s, px, py, r) {
        if (s.tool === 'shape') {
            const pad = r + (s.size || 4) * 0.5;
            if (s.shapeKind === 'line' || s.shapeKind === 'arrow') {
                return distToSegment(px, py, s.start.x, s.start.y, s.end.x, s.end.y) <= pad;
            }
            const minX = Math.min(s.start.x, s.end.x) - pad;
            const maxX = Math.max(s.start.x, s.end.x) + pad;
            const minY = Math.min(s.start.y, s.end.y) - pad;
            const maxY = Math.max(s.start.y, s.end.y) + pad;
            return px >= minX && px <= maxX && py >= minY && py <= maxY;
        }
        const pts = s.points || [];
        const hitR = r + (s.size || 4) * 0.5;
        if (pts.length === 1) return Math.hypot(pts[0].x - px, pts[0].y - py) <= hitR;
        for (let i = 1; i < pts.length; i++) {
            if (distToSegment(px, py, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= hitR) {
                return true;
            }
        }
        return false;
    }

    _selectStrokesInLasso() {
        const board = this.getBoard();
        if (!board?.strokes || !this.lassoPolygon || this.lassoPolygon.length < 3) return;
        for (const s of board.strokes) {
            if (this.canEditStroke?.(s) === false) continue;
            const resolved = this._resolveStrokeForRender(s);
            if (!resolved) continue;
            const rs = resolved.stroke;
            const pts = rs.tool === 'shape' ? [rs.start, rs.end] : rs.points;
            if (pts.some((pt) => this._pointInPolygon(pt, this.lassoPolygon))) {
                this.selectedStrokeIds.add(s.id);
            }
        }
    }

    _pointInPolygon(pt, poly) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const xi = poly[i].x, yi = poly[i].y;
            const xj = poly[j].x, yj = poly[j].y;
            const intersect = ((yi > pt.y) !== (yj > pt.y)) &&
                (pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }

    _getSelectionBounds() {
        const board = this.getBoard();
        if (!board) return null;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const raw of board.strokes) {
            if (!this.selectedStrokeIds.has(raw.id)) continue;
            const s = this._resolveStrokeForRender(raw)?.stroke;
            if (!s) continue;
            const pts = s.tool === 'shape' ? [s.start, s.end] : s.points;
            for (const p of pts) {
                minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
                maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
            }
        }
        if (!Number.isFinite(minX)) return null;
        return { minX: minX - 10, minY: minY - 10, maxX: maxX + 10, maxY: maxY + 10 };
    }

    _isInsideSelectionBounds(pt) {
        const b = this._getSelectionBounds();
        return Boolean(b && pt.x >= b.minX && pt.x <= b.maxX && pt.y >= b.minY && pt.y <= b.maxY);
    }

    translateSelectedStrokes(dx, dy, movedItemIds = new Set()) {
        const board = this.getBoard();
        if (!board) return;
        for (const s of board.strokes) {
            if (!this.selectedStrokeIds.has(s.id) || s.locked) continue;
            if (s.anchor && movedItemIds.has(s.anchor.assetId)) continue;
            if (s.anchor) {
                const info = this.getItemAndVideoTime?.(s.anchor.assetId);
                if (!info?.item) continue;
                const r=-(info.item.rotation||0)*Math.PI/180;
                const du=(dx*Math.cos(r)-dy*Math.sin(r))/info.item.width;
                const dv=(dy*Math.cos(r)+dx*Math.sin(r))/info.item.height;
                if (s.tool === 'shape') {
                    s.start.u += du; s.start.v += dv;
                    s.end.u += du; s.end.v += dv;
                } else {
                    for (const p of s.points) { p.u += du; p.v += dv; }
                }
            } else if (s.tool === 'shape') {
                s.start.x += dx; s.start.y += dy;
                s.end.x += dx; s.end.y += dy;
            } else {
                for (const p of s.points) { p.x += dx; p.y += dy; }
            }
        }
    }

    render() {
        const board = this.getBoard();
        const dpr = window.devicePixelRatio || 1;
        const w = this.inkCanvas.width;
        const h = this.inkCanvas.height;

        this.hlCtx.setTransform(1, 0, 0, 1, 0, 0);
        this.hlCtx.clearRect(0, 0, w, h);

        this.inkCtx.setTransform(1, 0, 0, 1, 0, 0);
        this.inkCtx.clearRect(0, 0, w, h);

        if (!board) return;
        const vp = board.viewport || { x: 0, y: 0, zoom: 1 };

        const resolvedList = [];
        for (const raw of board.strokes || []) {
            const r = this._resolveStrokeForRender(raw);
            if (r) resolvedList.push(r);
        }
        if (this.activeStroke && this.activeStroke.tool !== 'eraser' && this.activeStroke.tool !== 'lasso') {
            resolvedList.push({ stroke: this.activeStroke, alphaScale: 1 });
        }

        const highlighters = resolvedList.filter((r) => r.stroke.tool === 'highlighter');
        if (highlighters.length) {
            const buckets = new Map();
            for (const r of highlighters) {
                const key = `${r.stroke.color}:${r.alphaScale}`;
                if (!buckets.has(key)) buckets.set(key, []);
                buckets.get(key).push(r);
            }

            for (const group of buckets.values()) {
                this.hlBufferCtx.setTransform(1, 0, 0, 1, 0, 0);
                this.hlBufferCtx.clearRect(0, 0, w, h);
                this.hlBufferCtx.setTransform(dpr * vp.zoom, 0, 0, dpr * vp.zoom, vp.x * dpr, vp.y * dpr);

                for (const r of group) this._drawSmoothStroke(this.hlBufferCtx, r.stroke, true);

                this.hlCtx.save();
                this.hlCtx.globalAlpha = (group[0].stroke.opacity ?? 0.36) * group[0].alphaScale;
                this.hlCtx.drawImage(this.hlBuffer, 0, 0);
                this.hlCtx.restore();
            }
        }

        this.inkCtx.setTransform(dpr * vp.zoom, 0, 0, dpr * vp.zoom, vp.x * dpr, vp.y * dpr);

        for (const r of resolvedList) {
            if (r.stroke.tool === 'highlighter') continue;
            this.inkCtx.save();
            this.inkCtx.globalAlpha = r.alphaScale;
            if (r.stroke.tool === 'shape') this._drawShape(this.inkCtx, r.stroke);
            else this._drawSmoothStroke(this.inkCtx, r.stroke, false);
            this.inkCtx.restore();
        }

        if (this.activeStroke && this.predictedPoints.length && this.activeStroke.points?.length) {
            const last = this.activeStroke.points[this.activeStroke.points.length - 1];
            this.inkCtx.save();
            this.inkCtx.strokeStyle = this.activeStroke.color;
            this.inkCtx.lineWidth = this.activeStroke.size;
            this.inkCtx.lineCap = 'round';
            this.inkCtx.beginPath();
            this.inkCtx.moveTo(last.x, last.y);
            for (const p of this.predictedPoints) this.inkCtx.lineTo(p.x, p.y);
            this.inkCtx.stroke();
            this.inkCtx.restore();
        }

        if (this.lassoPolygon && this.lassoPolygon.length > 1) {
            this.inkCtx.save();
            this.inkCtx.strokeStyle = '#5b8cff';
            this.inkCtx.lineWidth = 1.5 / vp.zoom;
            this.inkCtx.setLineDash([6 / vp.zoom, 4 / vp.zoom]);
            this.inkCtx.beginPath();
            this.inkCtx.moveTo(this.lassoPolygon[0].x, this.lassoPolygon[0].y);
            for (let i = 1; i < this.lassoPolygon.length; i++) {
                this.inkCtx.lineTo(this.lassoPolygon[i].x, this.lassoPolygon[i].y);
            }
            this.inkCtx.stroke();
            this.inkCtx.restore();
        }

        const selBox = this._getSelectionBounds();
        if (selBox) {
            this.inkCtx.save();
            this.inkCtx.strokeStyle = '#5b8cff';
            this.inkCtx.lineWidth = 1.5 / vp.zoom;
            this.inkCtx.setLineDash([4 / vp.zoom, 4 / vp.zoom]);
            this.inkCtx.strokeRect(selBox.minX, selBox.minY, selBox.maxX - selBox.minX, selBox.maxY - selBox.minY);
            this.inkCtx.restore();
        }
    }

    _drawSmoothStroke(ctx, s, flatAlpha) {
        const pts = s.points;
        if (!pts || !pts.length) return;

        ctx.save();
        ctx.strokeStyle = s.color;
        ctx.fillStyle = s.color;
        ctx.lineCap = s.tool === 'highlighter' ? 'butt' : 'round';
        ctx.lineJoin = 'round';
        if (flatAlpha) ctx.globalAlpha = 1;

        if (pts.length === 1) {
            ctx.beginPath();
            ctx.arc(pts[0].x, pts[0].y, (s.size * (0.4 + pts[0].p * 0.8)) / 2, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            return;
        }

        if (s.tool === 'highlighter') {
            ctx.lineWidth = s.size;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length - 1; i++) {
                const mx = (pts[i].x + pts[i + 1].x) / 2;
                const my = (pts[i].y + pts[i + 1].y) / 2;
                ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
            }
            ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
            ctx.stroke();
            ctx.restore();
            return;
        }

        for (let i = 1; i < pts.length; i++) {
            const prev = pts[i - 1];
            const cur = pts[i];
            const pressureFactor = 0.35 + ((prev.p + cur.p) / 2) * 1.15;
            const tiltBoost = s.tool === 'tiltPen'
                ? 1 + Math.min(1.6, (Math.abs(cur.tx) + Math.abs(cur.ty)) / 45)
                : 1;

            ctx.lineWidth = Math.max(0.8, s.size * pressureFactor * tiltBoost);
            ctx.beginPath();
            ctx.moveTo(prev.x, prev.y);
            ctx.lineTo(cur.x, cur.y);
            ctx.stroke();
        }
        ctx.restore();
    }

    _drawShape(ctx, s) {
        const { start, end, shapeKind, color, size } = s;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = size;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();

        if (shapeKind === 'rect') {
            ctx.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y);
        } else if (shapeKind === 'ellipse') {
            const cx = (start.x + end.x) / 2;
            const cy = (start.y + end.y) / 2;
            ctx.ellipse(cx, cy, Math.abs(end.x - start.x) / 2, Math.abs(end.y - start.y) / 2, 0, 0, Math.PI * 2);
            ctx.stroke();
        } else if (shapeKind === 'line' || shapeKind === 'arrow') {
            ctx.moveTo(start.x, start.y);
            ctx.lineTo(end.x, end.y);
            ctx.stroke();
            if (shapeKind === 'arrow') {
                const angle = Math.atan2(end.y - start.y, end.x - start.x);
                const head = Math.max(10, size * 3.5);
                ctx.beginPath();
                ctx.moveTo(end.x, end.y);
                ctx.lineTo(end.x - head * Math.cos(angle - Math.PI / 6), end.y - head * Math.sin(angle - Math.PI / 6));
                ctx.moveTo(end.x, end.y);
                ctx.lineTo(end.x - head * Math.cos(angle + Math.PI / 6), end.y - head * Math.sin(angle + Math.PI / 6));
                ctx.stroke();
            }
        }
        ctx.restore();
    }
}

function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function segmentIntersectsRect(x1, y1, x2, y2, minX, minY, maxX, maxY) {
    let t0 = 0, t1 = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const checks = [
        [-dx, x1 - minX],
        [dx, maxX - x1],
        [-dy, y1 - minY],
        [dy, maxY - y1]
    ];
    for (const [p, q] of checks) {
        if (p === 0) {
            if (q < 0) return false;
        } else {
            const r = q / p;
            if (p < 0) {
                if (r > t1) return false;
                if (r > t0) t0 = r;
            } else {
                if (r < t0) return false;
                if (r < t1) t1 = r;
            }
        }
    }
    return t0 <= t1;
}