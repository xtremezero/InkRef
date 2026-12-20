const RULER_SIZE = 18;

export class RulerRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.cursorScreen = null;
    }

    resize(width, height) {
        const dpr = window.devicePixelRatio || 1;
        const tw = Math.max(1, Math.floor(width * dpr));
        const th = Math.max(1, Math.floor(height * dpr));
        if (this.canvas.width !== tw || this.canvas.height !== th) {
            this.canvas.width = tw;
            this.canvas.height = th;
        }
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    setCursor(screenX, screenY) {
        this.cursorScreen = { x: screenX, y: screenY };
    }

    _chooseStep(zoom) {
        const targetPx = 80;
        const raw = targetPx / Math.max(0.05, zoom);
        const pow10 = Math.pow(10, Math.floor(Math.log10(raw)));
        const norm = raw / pow10;
        if (norm < 1.5) return pow10;
        if (norm < 3.5) return 2 * pow10;
        if (norm < 7.5) return 5 * pow10;
        return 10 * pow10;
    }

    draw({ width, height, viewport, visible = true }) {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, width, height);
        if (!visible) return;

        const majorStep = this._chooseStep(viewport.zoom);
        const minorStep = majorStep / 5;

        // Ruler backgrounds
        ctx.fillStyle = '#181818';
        ctx.fillRect(0, 0, width, RULER_SIZE);
        ctx.fillRect(0, 0, RULER_SIZE, height);

        ctx.strokeStyle = '#2d2d2d';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(RULER_SIZE, RULER_SIZE + 0.5);
        ctx.lineTo(width, RULER_SIZE + 0.5);
        ctx.moveTo(RULER_SIZE + 0.5, RULER_SIZE);
        ctx.lineTo(RULER_SIZE + 0.5, height);
        ctx.stroke();

        ctx.font = '10px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#7e7e7e';
        ctx.strokeStyle = '#474747';

        // Top Horizontal Ruler
        const worldLeft = (RULER_SIZE - viewport.x) / viewport.zoom;
        const worldRight = (width - viewport.x) / viewport.zoom;
        const startX = Math.floor(worldLeft / minorStep) * minorStep;

        ctx.beginPath();
        for (let wx = startX; wx <= worldRight; wx += minorStep) {
            const sx = Math.round(wx * viewport.zoom + viewport.x) + 0.5;
            if (sx < RULER_SIZE) continue;
            const isMajor = Math.abs(Math.round(wx / majorStep) * majorStep - wx) < minorStep * 0.1;
            ctx.moveTo(sx, RULER_SIZE);
            ctx.lineTo(sx, isMajor ? 5 : 13);
            if (isMajor) {
                ctx.fillText(String(Math.round(wx)), sx + 3, 11);
            }
        }
        ctx.stroke();

        // Left Vertical Ruler
        const worldTop = (RULER_SIZE - viewport.y) / viewport.zoom;
        const worldBottom = (height - viewport.y) / viewport.zoom;
        const startY = Math.floor(worldTop / minorStep) * minorStep;

        ctx.beginPath();
        for (let wy = startY; wy <= worldBottom; wy += minorStep) {
            const sy = Math.round(wy * viewport.zoom + viewport.y) + 0.5;
            if (sy < RULER_SIZE) continue;
            const isMajor = Math.abs(Math.round(wy / majorStep) * majorStep - wy) < minorStep * 0.1;
            ctx.moveTo(RULER_SIZE, sy);
            ctx.lineTo(isMajor ? 5 : 13, sy);
            if (isMajor) {
                ctx.save();
                ctx.translate(11, sy - 3);
                ctx.rotate(-Math.PI / 2);
                ctx.fillText(String(Math.round(wy)), 0, 0);
                ctx.restore();
            }
        }
        ctx.stroke();

        // Live cursor guide ticks
        if (this.cursorScreen) {
            ctx.strokeStyle = '#5b8cff';
            ctx.beginPath();
            if (this.cursorScreen.x >= RULER_SIZE) {
                ctx.moveTo(this.cursorScreen.x, 0);
                ctx.lineTo(this.cursorScreen.x, RULER_SIZE);
            }
            if (this.cursorScreen.y >= RULER_SIZE) {
                ctx.moveTo(0, this.cursorScreen.y);
                ctx.lineTo(RULER_SIZE, this.cursorScreen.y);
            }
            ctx.stroke();
        }

        // Top-left corner cap
        ctx.fillStyle = '#141414';
        ctx.fillRect(0, 0, RULER_SIZE, RULER_SIZE);
        ctx.strokeStyle = '#2d2d2d';
        ctx.strokeRect(0.5, 0.5, RULER_SIZE, RULER_SIZE);
    }
}