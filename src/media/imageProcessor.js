export async function generateImageProxy(fileOrBlob, maxDim = 1600) {
    if (fileOrBlob.type === 'image/gif' || fileOrBlob.type === 'image/svg+xml') {
        return null;
    }

    const bitmap = await createImageBitmap(fileOrBlob);
    const { width, height } = bitmap;
    if (Math.max(width, height) <= maxDim) {
        bitmap.close();
        return { naturalWidth: width, naturalHeight: height, proxyBlob: null };
    }

    const scale = maxDim / Math.max(width, height);
    const pw = Math.round(width * scale);
    const ph = Math.round(height * scale);

    const canvas = document.createElement('canvas');
    canvas.width = pw;
    canvas.height = ph;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, pw, ph);
    bitmap.close();

    const proxyBlob = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', 0.86)
    );
    return { naturalWidth: width, naturalHeight: height, proxyBlob };
}

export function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function rgbToHsv(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;

    let h = 0;
    if (d !== 0) {
        if (max === rn) h = ((gn - bn) / d) % 6;
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        h = Math.round(h * 60);
        if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : Math.round((d / max) * 100);
    const v = Math.round(max * 100);
    return { h, s, v };
}