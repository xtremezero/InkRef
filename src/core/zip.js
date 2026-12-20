const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[i] = c >>> 0;
    }
    return table;
})();

export function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

async function compressDeflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
        const cs = new CompressionStream('deflate-raw');
        const buf = await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
        return new Uint8Array(buf);
    } catch {
        return null;
    }
}

async function decompressDeflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(buf);
}

export async function packZip(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
        const nameBytes = textEncoder.encode(entry.name);
        const raw = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
        const crc = crc32(raw);

        let method = 0;
        let payload = raw;
        if (entry.compress) {
            const deflated = await compressDeflateRaw(raw);
            if (deflated && deflated.length < raw.length) {
                method = 8;
                payload = deflated;
            }
        }

        const lh = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(lh.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0800, true);
        lv.setUint16(8, method, true);
        lv.setUint16(10, 0, true);
        lv.setUint16(12, 0x5421, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, payload.length, true);
        lv.setUint32(22, raw.length, true);
        lv.setUint16(26, nameBytes.length, true);
        lv.setUint16(28, 0, true);
        lh.set(nameBytes, 30);

        localParts.push(lh, payload);

        const cd = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(cd.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, method, true);
        cv.setUint16(12, 0, true);
        cv.setUint16(14, 0x5421, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, payload.length, true);
        cv.setUint32(24, raw.length, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint16(30, 0, true);
        cv.setUint16(32, 0, true);
        cv.setUint16(34, 0, true);
        cv.setUint16(36, 0, true);
        cv.setUint32(38, 0, true);
        cv.setUint32(42, offset, true);
        cd.set(nameBytes, 46);

        centralParts.push(cd);
        offset += lh.length + payload.length;
    }

    let cdSize = 0;
    for (const part of centralParts) cdSize += part.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const out = new Uint8Array(offset + cdSize + eocd.length);
    let pos = 0;
    for (const part of localParts) { out.set(part, pos); pos += part.length; }
    for (const part of centralParts) { out.set(part, pos); pos += part.length; }
    out.set(eocd, pos);
    return out;
}

export async function unpackZip(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
        if (view.getUint32(i, true) === 0x06054b50) { eocdOffset = i; break; }
    }
    if (eocdOffset === -1) throw new Error('Invalid .refink archive: missing ZIP EOCD');

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    let cdCursor = view.getUint32(eocdOffset + 16, true);

    const result = new Map();
    for (let i = 0; i < totalEntries; i++) {
        if (view.getUint32(cdCursor, true) !== 0x02014b50) {
            throw new Error('Corrupted .refink archive: invalid central directory header');
        }

        const method = view.getUint16(cdCursor + 10, true);
        const expectedCrc = view.getUint32(cdCursor + 16, true);
        const compSize = view.getUint32(cdCursor + 20, true);
        const nameLen = view.getUint16(cdCursor + 28, true);
        const extraLen = view.getUint16(cdCursor + 30, true);
        const commentLen = view.getUint16(cdCursor + 32, true);
        const localOffset = view.getUint32(cdCursor + 42, true);

        const name = textDecoder.decode(bytes.subarray(cdCursor + 46, cdCursor + 46 + nameLen));
        cdCursor += 46 + nameLen + extraLen + commentLen;

        if (view.getUint32(localOffset, true) !== 0x04034b50) {
            throw new Error(`Corrupted .refink entry: ${name}`);
        }
        const lhNameLen = view.getUint16(localOffset + 26, true);
        const lhExtraLen = view.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
        const compSlice = bytes.subarray(dataStart, dataStart + compSize);

        let data;
        if (method === 0) data = compSlice.slice();
        else if (method === 8) data = await decompressDeflateRaw(compSlice);
        else throw new Error(`Unsupported compression method ${method} for ${name}`);

        if (crc32(data) !== expectedCrc) throw new Error(`CRC mismatch while reading ${name}`);
        result.set(name, data);
    }
    return result;
}