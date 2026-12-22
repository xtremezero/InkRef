import {toWorld,effects} from '../core/geometry.js';
export async function exportBoardRegionToCanvas({ board, storage, region, scale = 2, background = null }) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(region.width * scale));
    canvas.height = Math.max(1, Math.round(region.height * scale));
    const ctx = canvas.getContext('2d');

    if (background) {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-region.x, -region.y);

    for (const item of board.items || []) {
        if (item.omitPaint || item.visible === false || board.groups?.find(g=>g.id===item.groupId)?.visible === false) continue;
        ctx.save();
        ctx.globalAlpha = item.opacity ?? 1;
        const filters = effects(item)?[effects(item)]:[];
        if (item.grayscale || board.settings?.globalGrayscale) filters.push('grayscale(1)');
        if (item.invert || board.settings?.globalInvert) filters.push('invert(1) hue-rotate(180deg)');
        ctx.filter = filters.join(' ') || 'none';

        if (item.kind === 'text') {
            ctx.translate(item.x + item.width / 2, item.y + item.height / 2);
            ctx.rotate((item.rotation || 0) * Math.PI / 180);
            ctx.translate(-item.width / 2, -item.height / 2);
            ctx.beginPath();
            ctx.rect(0, 0, item.width, item.height);
            ctx.clip();
            ctx.fillStyle = item.fontColor||'#e4e4e4';
            ctx.font = (item.fontSize||18)+'px '+(item.fontFamily||'system-ui');
            ctx.textBaseline = 'top';
            let y = 4;
            for (const paragraph of (item.text ?? '').split('\n')) {
                let line = '';
                for (const ch of paragraph) {
                    if (line && ctx.measureText(line + ch).width > item.width - 8) {
                        ctx.fillText(line, 4, y); y += (item.fontSize||18)*1.33; line = '';
                    }
                    line += ch;
                }
                ctx.fillText(line, 4, y); y += (item.fontSize||18)*1.33;
            }
        } else if (item.blobHash) {
            const rec = await storage.getBlobRecord(item.blobHash);
            if (rec && rec.mime.startsWith('image/')) {
                const bmp = await createImageBitmap(new Blob([rec.bytes], { type: rec.mime }));
                ctx.translate(item.x+item.width/2,item.y+item.height/2);
                ctx.rotate((item.rotation||0)*Math.PI/180);
                ctx.scale(item.flipX?-1:1,item.flipY?-1:1);
                ctx.translate(-item.x-item.width/2,-item.y-item.height/2);
                const c = item.crop || { x: 0, y: 0, w: 1, h: 1 };
                ctx.drawImage(
                    bmp,
                    c.x * bmp.width, c.y * bmp.height, c.w * bmp.width, c.h * bmp.height,
                    item.x, item.y, item.width, item.height
                );
                bmp.close();
            } else {
                const domCanvas = document.querySelector(`[data-id="${item.id}"] canvas.pdf-page-canvas`);
                const domVideo = document.querySelector(`[data-id="${item.id}"] video`);
                ctx.translate(item.x+item.width/2,item.y+item.height/2);
                ctx.rotate((item.rotation||0)*Math.PI/180);
                ctx.translate(-item.x-item.width/2,-item.y-item.height/2);
                if (domCanvas) ctx.drawImage(domCanvas, item.x, item.y, item.width, item.height);
                else if (domVideo && domVideo.videoWidth > 0) ctx.drawImage(domVideo, item.x, item.y, item.width, item.height);
            }
        }
        ctx.restore();
    }

    if (board.settings?.inkVisible !== false) {
        const resolveStroke = (s) => {
            if (s.visible === false || board.groups?.find(g=>g.id===s.groupId)?.visible === false) return null;
            if (!s.anchor) return s;
            const item = (board.items || []).find((i) => i.id === s.anchor.assetId);
            if (!item || item.visible === false || board.groups?.some(g=>g.id===item.groupId && g.visible===false)) return null;
            const domVideo = document.querySelector(`[data-id="${item.id}"] video`);
            const t = domVideo ? domVideo.currentTime : (item.lastTime || 0);
            if (t < s.anchor.tStart || t > s.anchor.tEnd) return null;
            const wScale = item.width / Math.max(1, s.anchor.refWidth || item.width);
            if (s.tool === 'shape') {
                return {
                    ...s,
                    size: s.size * wScale,
                    start: toWorld(item,s.start),
                    end: toWorld(item,s.end)
                };
            }
            return {
                ...s,
                size: s.size * wScale,
                points: s.points.map((pt) => ({ ...pt, ...toWorld(item,pt) }))
            };
        };

        const resolvedStrokes = (board.strokes || []).map(resolveStroke).filter(Boolean);

        const hlStrokes = resolvedStrokes.filter((s) => s.tool === 'highlighter');
        if (hlStrokes.length) {
            const byColor = new Map();
            for (const s of hlStrokes) {
                if (!byColor.has(s.color)) byColor.set(s.color, []);
                byColor.get(s.color).push(s);
            }
            const buf = document.createElement('canvas');
            buf.width = canvas.width;
            buf.height = canvas.height;
            const bCtx = buf.getContext('2d');

            for (const [color, group] of byColor.entries()) {
                bCtx.setTransform(1, 0, 0, 1, 0, 0);
                bCtx.clearRect(0, 0, buf.width, buf.height);
                bCtx.setTransform(scale, 0, 0, scale, -region.x * scale, -region.y * scale);
                bCtx.strokeStyle = color;
                bCtx.lineCap = 'butt';
                bCtx.lineJoin = 'round';
                for (const s of group) {
                    bCtx.lineWidth = s.size;
                    drawPolyline(bCtx, s.points);
                }
                ctx.save();
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.globalAlpha = group[0].opacity ?? 0.36;
                ctx.drawImage(buf, 0, 0);
                ctx.restore();
            }
        }

        for (const s of resolvedStrokes) {
            if (s.tool === 'highlighter') continue;
            ctx.save();
            ctx.strokeStyle = s.color;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            if (s.tool === 'shape') {
                ctx.lineWidth = s.size;
                if (s.shapeKind === 'rect') {
                    ctx.strokeRect(s.start.x, s.start.y, s.end.x - s.start.x, s.end.y - s.start.y);
                } else if (s.shapeKind === 'ellipse') {
                    ctx.beginPath();
                    ctx.ellipse((s.start.x + s.end.x) / 2, (s.start.y + s.end.y) / 2,
                        Math.abs(s.end.x - s.start.x) / 2, Math.abs(s.end.y - s.start.y) / 2, 0, 0, Math.PI * 2);
                    ctx.stroke();
                } else {
                    ctx.beginPath();
                    ctx.moveTo(s.start.x, s.start.y);
                    ctx.lineTo(s.end.x, s.end.y);
                    ctx.stroke();
                }
            } else if (s.points?.length) {
                for (let i = 1; i < s.points.length; i++) {
                    const p0 = s.points[i - 1], p1 = s.points[i];
                    ctx.lineWidth = Math.max(0.8, s.size * (0.35 + ((p0.p + p1.p) / 2) * 1.15));
                    ctx.beginPath();
                    ctx.moveTo(p0.x, p0.y);
                    ctx.lineTo(p1.x, p1.y);
                    ctx.stroke();
                }
            }
            ctx.restore();
        }
    }

    ctx.restore();
    return canvas;
}

function drawPolyline(ctx, pts) {
    if (!pts?.length) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
}

export async function exportCanvasesToPdfBlob(canvases) {
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [];
    let cursor = 0;

    const pushBytes = (u8) => { chunks.push(u8); cursor += u8.length; };
    const pushStr = (s) => pushBytes(enc.encode(s));

    pushStr('%PDF-1.4\n');
    pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const pageObjIds = [];
    let nextId = 3;

    const pageEntries = [];
    for (const canvas of canvases) {
        const jpegBlob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
        const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
        const imgId = nextId++;
        const contentId = nextId++;
        const pageId = nextId++;
        pageObjIds.push(pageId);
        pageEntries.push({ imgId, contentId, pageId, w: canvas.width, h: canvas.height, jpegBytes });
    }

    offsets[1] = cursor;
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    offsets[2] = cursor;
    pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`);

    for (const p of pageEntries) {
        offsets[p.imgId] = cursor;
        pushStr(`${p.imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`);
        pushBytes(p.jpegBytes);
        pushStr('\nendstream\nendobj\n');

        const streamStr = `q\n${p.w} 0 0 ${p.h} 0 0 cm\n/Im0 Do\nQ\n`;
        const streamBytes = enc.encode(streamStr);
        offsets[p.contentId] = cursor;
        pushStr(`${p.contentId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
        pushBytes(streamBytes);
        pushStr('endstream\nendobj\n');

        offsets[p.pageId] = cursor;
        pushStr(`${p.pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Resources << /XObject << /Im0 ${p.imgId} 0 R >> >> /Contents ${p.contentId} 0 R >>\nendobj\n`);
    }

    const xrefPos = cursor;
    pushStr(`xref\n0 ${nextId}\n0000000000 65535 f \n`);
    for (let i = 1; i < nextId; i++) {
        pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${nextId} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

    return new Blob(chunks, { type: 'application/pdf' });
}