const CHUNK_SIZE = 1024 * 1024;
const enc = new TextEncoder();
const dec = new TextDecoder();

export class EncryptedWebDavSync {
    constructor({ storage, onStatus, onMerged }) {
        this.storage = storage;
        this.onStatus = onStatus;
        this.onMerged = onMerged;
    }

    async deriveKeys(passphrase, saltBytes) {
        const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
        const encKey = await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: saltBytes, iterations: 310000, hash: 'SHA-256' },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
        const hmacKey = await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: saltBytes, iterations: 310000, hash: 'SHA-256' },
            baseKey,
            { name: 'HMAC', hash: 'SHA-256', length: 256 },
            false,
            ['sign']
        );
        return { encKey, hmacKey };
    }

    async blindId(hmacKey, plainId) {
        const sig = await crypto.subtle.sign('HMAC', hmacKey, enc.encode(plainId));
        return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }

    async encryptBytes(encKey, plainBytes) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, encKey, plainBytes);
        const out = new Uint8Array(12 + cipherBuf.byteLength);
        out.set(iv, 0);
        out.set(new Uint8Array(cipherBuf), 12);
        return out;
    }

    async decryptBytes(encKey, packedBytes) {
        const iv = packedBytes.subarray(0, 12);
        const cipher = packedBytes.subarray(12);
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, encKey, cipher);
        return new Uint8Array(plain);
    }

    _authHeaders(user, pass) {
        return { Authorization: 'Basic ' + btoa(`${user}:${pass}`) };
    }

    async _davPut(url, bytes, authHeader) {
        const res = await fetch(url, {
            method: 'PUT',
            headers: { ...authHeader, 'Content-Type': 'application/octet-stream' },
            body: bytes
        });
        if (!res.ok) throw new Error(`WebDAV PUT failed (${res.status}) at ${url}`);
    }

    async _davGet(url, authHeader) {
        const res = await fetch(url, { method: 'GET', headers: authHeader });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`WebDAV GET failed (${res.status})`);
        return new Uint8Array(await res.arrayBuffer());
    }

    async _davMkcol(url, authHeader) {
        const res = await fetch(url, { method: 'MKCOL', headers: authHeader });
        if (!res.ok && res.status !== 405) throw new Error(`WebDAV MKCOL failed (${res.status}) at ${url}`);
    }

    isMeteredConnection(userMeteredToggle) {
        if (userMeteredToggle) return true;
        const conn = navigator.connection;
        return Boolean(conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === '3g');
    }

    async syncNow({ baseUrl, username, password, passphrase, meteredDeferLarge = false }) {
        if (!navigator.onLine) throw new Error('Offline: sync queued for next connection');

        const root = baseUrl.replace(/\/+$/, '');
        const auth = this._authHeaders(username, password);
        const deferVideos = this.isMeteredConnection(meteredDeferLarge);

        this.onStatus?.('Preparing encrypted vault...');
        await this._davMkcol(`${root}/refink-vault`, auth);
        await this._davMkcol(`${root}/refink-vault/chunks`, auth);
        await this._davMkcol(`${root}/refink-vault/boards`, auth);

        let saltBytes = await this._davGet(`${root}/refink-vault/vault.salt`, auth);
        if (!saltBytes) {
            saltBytes = crypto.getRandomValues(new Uint8Array(16));
            await this._davPut(`${root}/refink-vault/vault.salt`, saltBytes, auth);
        }

        const { encKey, hmacKey } = await this.deriveKeys(passphrase, saltBytes);

        let remoteIndex = { boards: {}, chunks: {} };
        const idxCipher = await this._davGet(`${root}/refink-vault/index.enc`, auth);
        if (idxCipher) {
            remoteIndex = JSON.parse(dec.decode(await this.decryptBytes(encKey, idxCipher)));
        }

        const localBoards = await this.storage.getAllBoards();
        const localMap = new Map(localBoards.map((b) => [b.id, b]));
        const allBoardIds = new Set([...localMap.keys(), ...Object.keys(remoteIndex.boards || {})]);

        const mergedBoards = [];
        const neededBlobHashes = new Set();

        for (const boardId of allBoardIds) {
            const remoteMeta = remoteIndex.boards?.[boardId];
            const localBoard = localMap.get(boardId);
            let remoteBoard = null;

            if (remoteMeta) {
                const blindBoardId = await this.blindId(hmacKey, `board:${boardId}`);
                const boardCipher = await this._davGet(`${root}/refink-vault/boards/${blindBoardId}.enc`, auth);
                if (boardCipher) {
                    remoteBoard = JSON.parse(dec.decode(await this.decryptBytes(encKey, boardCipher)));
                }
            }

            const merged = this._mergeBoards(localBoard, remoteBoard);
            mergedBoards.push(merged);
            await this.storage.saveBoard(merged);

            for (const item of merged.items || []) {
                if (item.blobHash) neededBlobHashes.add(item.blobHash);
                if (item.proxyHash) neededBlobHashes.add(item.proxyHash);
                if (item.posterHash) neededBlobHashes.add(item.posterHash);
            }
        }

        let deferredCount = 0;
        for (const hash of neededBlobHashes) {
            const localRec = await this.storage.getBlobRecord(hash);
            const remoteChunkInfo = remoteIndex.chunks?.[hash];

            if (localRec && !remoteChunkInfo) {
                if (deferVideos && localRec.size > 2 * 1024 * 1024) { deferredCount++; continue; }
                this.onStatus?.(`Encrypting & uploading ${localRec.name}...`);
                const chunkIds = [];
                for (let off = 0, idx = 0; off < localRec.bytes.length; off += CHUNK_SIZE, idx++) {
                    const slice = localRec.bytes.subarray(off, Math.min(off + CHUNK_SIZE, localRec.bytes.length));
                    const chunkId = await this.blindId(hmacKey, `${hash}:${idx}`);
                    const encChunk = await this.encryptBytes(encKey, slice);
                    await this._davPut(`${root}/refink-vault/chunks/${chunkId}.enc`, encChunk, auth);
                    chunkIds.push(chunkId);
                }
                remoteIndex.chunks[hash] = { mime: localRec.mime, name: localRec.name, size: localRec.size, chunkIds };
            } else if (!localRec && remoteChunkInfo) {
                if (deferVideos && remoteChunkInfo.size > 2 * 1024 * 1024) { deferredCount++; continue; }
                this.onStatus?.(`Downloading & decrypting ${remoteChunkInfo.name}...`);
                const parts = [];
                for (const chunkId of remoteChunkInfo.chunkIds) {
                    const encChunk = await this._davGet(`${root}/refink-vault/chunks/${chunkId}.enc`, auth);
                    if (!encChunk) throw new Error(`Missing encrypted chunk ${chunkId}`);
                    parts.push(await this.decryptBytes(encKey, encChunk));
                }
                const total = parts.reduce((a, p) => a + p.length, 0);
                const full = new Uint8Array(total);
                let pos = 0;
                for (const p of parts) { full.set(p, pos); pos += p.length; }
                await this.storage.putBlobFromFile(new Blob([full], { type: remoteChunkInfo.mime }), remoteChunkInfo.name);
            }
        }

        for (const board of mergedBoards) {
            const blindBoardId = await this.blindId(hmacKey, `board:${board.id}`);
            const encBoard = await this.encryptBytes(encKey, enc.encode(JSON.stringify(board)));
            await this._davPut(`${root}/refink-vault/boards/${blindBoardId}.enc`, encBoard, auth);
            remoteIndex.boards[board.id] = { updatedAt: board.updatedAt, strokeCount: board.strokes?.length || 0 };
        }

        const encIndex = await this.encryptBytes(encKey, enc.encode(JSON.stringify(remoteIndex)));
        await this._davPut(`${root}/refink-vault/index.enc`, encIndex, auth);

        await this.onMerged?.();
        return { boardsSynced: mergedBoards.length, deferredLargeBlobs: deferredCount };
    }

    _mergeBoards(local, remote) {
        if (!local) return remote;
        if (!remote) return local;

        const newer = (local.updatedAt || 0) >= (remote.updatedAt || 0) ? local : remote;
        const older = newer === local ? remote : local;

        const strokeMap = new Map();
        for (const s of older.strokes || []) strokeMap.set(s.id, s);
        for (const s of newer.strokes || []) strokeMap.set(s.id, s);

        const itemMap = new Map();
        for (const it of older.items || []) itemMap.set(it.id, it);
        for (const it of newer.items || []) itemMap.set(it.id, it);

        return {
            ...newer,
            items: [...itemMap.values()],
            strokes: [...strokeMap.values()],
            updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0)
        };
    }
}