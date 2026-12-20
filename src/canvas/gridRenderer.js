export class GridRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
    }

    resize(width, height) {
        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.max(1, Math.floor(width * dpr));
        const targetH = Math.max(1, Math.floor(height * dpr));
        if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
            this.canvas.width = targetW;
            this.canvas.height = targetH;
        }
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    draw({ width, height, viewport, gridType = 'dotted', gridSize = 40, snapGuides = [] }) {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, width, height);

        if (gridType !== 'none') {
            let step = gridSize;
            while (step * viewport.zoom < 14) step *= 2;
            while (step * viewport.zoom > 140) step /= 2;

            const worldLeft = -viewport.x / viewport.zoom;
            const worldTop = -viewport.y / viewport.zoom;
            const worldRight = worldLeft + width / viewport.zoom;
            const worldBottom = worldTop + height / viewport.zoom;

            const startX = Math.floor(worldLeft / step) * step;
            const startY = Math.floor(worldTop / step) * step;

            if (gridType === 'line') {
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                for (let wx = startX; wx <= worldRight; wx += step) {
                    const sx = wx * viewport.zoom + viewport.x;
                    ctx.moveTo(sx, 0);
                    ctx.lineTo(sx, height);
                }
                for (let wy = startY; wy <= worldBottom; wy += step) {
                    const sy = wy * viewport.zoom + viewport.y;
                    ctx.moveTo(0, sy);
                    ctx.lineTo(width, sy);
                }
                ctx.stroke();
            } else if (gridType === 'dotted') {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
                const r = Math.max(1, Math.min(2, viewport.zoom * 1.1));
                for (let wx = startX; wx <= worldRight; wx += step) {
                    const sx = wx * viewport.zoom + viewport.x;
                    for (let wy = startY; wy <= worldBottom; wy += step) {
                        const sy = wy * viewport.zoom + viewport.y;
                        ctx.fillRect(sx - r * 0.5, sy - r * 0.5, r, r);
                    }
                }
            } else if (gridType === 'isometric') {
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
                ctx.lineWidth = 1;
                const isoStep = step * 1.25;
                const tan30 = Math.tan(Math.PI / 6);
                const dx = isoStep;
                const dy = isoStep * tan30;

                ctx.beginPath();
                for (let wx = startX; wx <= worldRight; wx += dx) {
                    const sx = wx * viewport.zoom + viewport.x;
                    ctx.moveTo(sx, 0);
                    ctx.lineTo(sx, height);
                }
                const spanW = worldRight - worldLeft;
                const extraY = spanW * tan30;
                const yMin = Math.floor((worldTop - extraY) / (dy * 2)) * (dy * 2);
                const yMax = worldBottom + extraY;
                for (let wy = yMin; wy <= yMax; wy += dy * 2) {
                    const x1 = worldLeft * viewport.zoom + viewport.x;
                    const x2 = worldRight * viewport.zoom + viewport.x;

                    const y1a = wy * viewport.zoom + viewport.y;
                    const y2a = (wy + spanW * tan30) * viewport.zoom + viewport.y;
                    ctx.moveTo(x1, y1a);
                    ctx.lineTo(x2, y2a);

                    const y1b = wy * viewport.zoom + viewport.y;
                    const y2b = (wy - spanW * tan30) * viewport.zoom + viewport.y;
                    ctx.moveTo(x1, y1b);
                    ctx.lineTo(x2, y2b);
                }
                ctx.stroke();
            }
        }

        if (snapGuides.length) {
            ctx.strokeStyle = '#5b8cff';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            for (const guide of snapGuides) {
                if (guide.axis === 'x') {
                    const sx = guide.value * viewport.zoom + viewport.x;
                    ctx.moveTo(sx, 0);
                    ctx.lineTo(sx, height);
                } else {
                    const sy = guide.value * viewport.zoom + viewport.y;
                    ctx.moveTo(0, sy);
                    ctx.lineTo(width, sy);
                }
            }
            ctx.stroke();
            ctx.setLineDash([]);
        }
    }
}