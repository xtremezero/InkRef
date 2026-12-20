import { normalizeGroups } from './groups.js';
import { packZip, unpackZip } from './zip.js';

const DB_NAME = 'refink-workspace-db';
const DB_VERSION = 1;
const BUNDLE_FORMAT_VERSION = 1;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export async function sha256Hex(bufferOrBytes) {
    const bytes = bufferOrBytes instanceof Uint8Array
        ? bufferOrBytes
        : new Uint8Array(bufferOrBytes);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
            if (!db.objectStoreNames.contains('boards')) db.createObjectStore('boards', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'hash' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function txDone(tx) {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}

function reqPromise(req) {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

export class WorkspaceStorage {
    constructor() {
        this.db = null;
    }

    async init() {
        if (!this.db) this.db = await openDB();
        const project = await this.getMeta('project');
        if (!project) {
            const defaultBoardId = crypto.randomUUID();
            await this.saveMeta('project', {
                key: 'project',
                name: 'Untitled RefInk Workspace',
                activeBoardId: defaultBoardId,
                createdAt: Date.now(),
                updatedAt: Date.now()
            });
            await this.saveBoard({
                id: defaultBoardId,
                title: 'Main Reference Board',
                folder: '/',
                viewport: { x: 80, y: 80, zoom: 1 },
                items: [],
                strokes: [],
                groups: [],
                createdAt: Date.now(),
                updatedAt: Date.now()
            });
        }
        return this.getProjectSummary();
    }

    async getMeta(key) {
        const tx = this.db.transaction('meta', 'readonly');
        return reqPromise(tx.objectStore('meta').get(key));
    }

    async saveMeta(key, value) {
        const tx = this.db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put({ ...value, key });
        return txDone(tx);
    }

    async getAllBoards() {
        const tx = this.db.transaction('boards', 'readonly');
        return (await reqPromise(tx.objectStore('boards').getAll())).map(normalizeGroups);
    }

    async getBoard(id) {
        const tx = this.db.transaction('boards', 'readonly');
        const board = await reqPromise(tx.objectStore('boards').get(id));
        return board ? normalizeGroups(board) : board;
    }

    async saveBoard(board) {
        normalizeGroups(board);
        board.updatedAt = Date.now();
        const tx = this.db.transaction('boards', 'readwrite');
        tx.objectStore('boards').put(board);
        await txDone(tx);
    }

    async putBlobFromFile(fileOrBlob, explicitName = null) {
        const arrayBuffer = await fileOrBlob.arrayBuffer();
        const hash = await sha256Hex(arrayBuffer);
        const mime = fileOrBlob.type || guessMimeFromName(explicitName || fileOrBlob.name || '');
        const name = explicitName || fileOrBlob.name || `asset-${hash.slice(0, 8)}`;

        const existing = await this.getBlobRecord(hash);
        if (existing) {
            return { hash, mime: existing.mime, size: existing.size, name, deduplicated: true };
        }

        const record = {
            hash,
            mime,
            name,
            size: arrayBuffer.byteLength,
            bytes: new Uint8Array(arrayBuffer),
            createdAt: Date.now()
        };
        const tx = this.db.transaction('blobs', 'readwrite');
        tx.objectStore('blobs').put(record);
        await txDone(tx);
        return { hash, mime, size: record.size, name, deduplicated: false };
    }

    async getBlobRecord(hash) {
        const tx = this.db.transaction('blobs', 'readonly');
        return reqPromise(tx.objectStore('blobs').get(hash));
    }

    async getAllBlobs() {
        const tx = this.db.transaction('blobs', 'readonly');
        return reqPromise(tx.objectStore('blobs').getAll());
    }

    async getProjectSummary() {
        const project = await this.getMeta('project');
        const boards = await this.getAllBoards();
        const blobs = await this.getAllBlobs();
        const totalBlobBytes = blobs.reduce((acc, b) => acc + (b.size || 0), 0);
        return { project, boards, blobCount: blobs.length, totalBlobBytes };
    }

    async getStorageBreakdown() {
        const boards = await this.getAllBoards();
        const blobs = await this.getAllBlobs();

        const originals = new Set();
        const proxies = new Set();
        const posters = new Set();

        for (const b of [...boards,...(await this.recovery()).flatMap(r=>r.boards)]) {
            for (const item of b.items || []) {
                if (item.blobHash) originals.add(item.blobHash);
                if (item.proxyHash) proxies.add(item.proxyHash);
                if (item.posterHash) posters.add(item.posterHash);
            }
        }

        let originalsBytes = 0, proxiesBytes = 0, postersBytes = 0, orphanBytes = 0, orphanCount = 0;
        for (const blob of blobs) {
            const sz = blob.size || 0;
            if (originals.has(blob.hash)) originalsBytes += sz;
            else if (proxies.has(blob.hash)) proxiesBytes += sz;
            else if (posters.has(blob.hash)) postersBytes += sz;
            else { orphanCount++; orphanBytes += sz; }
        }

        return { totalBlobs: blobs.length, originalsBytes, proxiesBytes, postersBytes, orphanCount, orphanBytes };
    }

    async collectGarbage(roots=[]) {
        const boards = await this.getAllBoards();
        const blobs = await this.getAllBlobs();
        const referenced = new Set(roots);

        for (const b of [...boards,...(await this.recovery()).flatMap(r=>r.boards)]) {
            for (const item of b.items || []) {
                if (item.blobHash) referenced.add(item.blobHash);
                if (item.proxyHash) referenced.add(item.proxyHash);
                if (item.posterHash) referenced.add(item.posterHash);
            }
        }

        let removedCount = 0;
        let reclaimedBytes = 0;
        const tx = this.db.transaction('blobs', 'readwrite');
        const store = tx.objectStore('blobs');
        for (const blob of blobs) {
            if (!referenced.has(blob.hash)) {
                removedCount++;
                reclaimedBytes += blob.size || 0;
                store.delete(blob.hash);
            }
        }
        await txDone(tx);
        return { removedCount, reclaimedBytes };
    }

    async recovery(){
        return (await this.getMeta('recovery'))?.copies || [];
    }

    async checkpoint(label){
        const [project,boards,copies]=await Promise.all([this.getMeta('project'),this.getAllBoards(),this.recovery()]);
        if(!boards.length)return;
        const next=[{project,boards,label,date:Date.now()},...copies];
        let automatic=0;
        await this.saveMeta('recovery',{copies:next.filter(c=>c.label!=='Automatic'||++automatic<=3).slice(0,8)});
    }

    async replace(project,boards,blobs=[]){
        // Keep media for recovery. GC also traces checkpoints.
        const tx=this.db.transaction(['meta','boards','blobs'],'readwrite');
        tx.objectStore('boards').clear();
        tx.objectStore('meta').put({...project,key:'project'});
        for(const b of boards)tx.objectStore('boards').put(b);
        for(const blob of blobs)tx.objectStore('blobs').put(blob);
        await txDone(tx);
    }

    async clearWorkspace(){
        await this.checkpoint('Before reset');
        const id=crypto.randomUUID(),now=Date.now();
        await this.replace({name:'Untitled InkRef Workspace',activeBoardId:id,createdAt:now,updatedAt:now},
            [{id,title:'Main Reference Board',items:[],groups:[],strokes:[],viewport:{x:80,y:80,zoom:1},createdAt:now,updatedAt:now}]);
    }

    async exportRefinkBundle(liveBoard=null) {
        const project = await this.getMeta('project');
        const boards = await this.getAllBoards();

        if(liveBoard){
            const index=boards.findIndex(b=>b.id===liveBoard.id);
            if(index===-1)boards.push(liveBoard);else boards[index]=liveBoard;
        }
        const referencedHashes = new Set();
        for (const board of boards) {
            for (const item of board.items || []) {
                if (item.blobHash) referencedHashes.add(item.blobHash);
                if (item.proxyHash) referencedHashes.add(item.proxyHash);
                if (item.posterHash) referencedHashes.add(item.posterHash);
            }
        }

        const entries = [];
        const assetIndex = {};

        for (const hash of referencedHashes) {
            const record = await this.getBlobRecord(hash);
            if (!record) throw new Error('Missing media '+hash);
            assetIndex[hash] = { mime: record.mime, name: record.name, size: record.size };
            entries.push({ name: `blobs/${hash}`, data: record.bytes, compress: false });
        }

        for (const board of boards) {
            entries.push({
                name: `boards/${board.id}.json`,
                data: textEncoder.encode(JSON.stringify(board)),
                compress: true
            });
        }

        const manifest = {
            format: 'refink-bundle',
            version: BUNDLE_FORMAT_VERSION,
            exportedAt: Date.now(),
            project: {
                name: project.name,
                activeBoardId: project.activeBoardId,
                createdAt: project.createdAt,
                updatedAt: Date.now()
            },
            boardIds: boards.map((b) => b.id),
            assets: assetIndex
        };

        entries.unshift({
            name: 'manifest.json',
            data: textEncoder.encode(JSON.stringify(manifest, null, 2)),
            compress: true
        });

        const archiveBytes = await packZip(entries);
        return new Blob([archiveBytes], { type: 'application/vnd.refink.bundle+zip' });
    }

    async importRefinkBundle(fileOrBuffer,merge=false) {
        const buffer = fileOrBuffer instanceof ArrayBuffer
            ? fileOrBuffer
            : await fileOrBuffer.arrayBuffer();

        const files = await unpackZip(buffer);
        const manifestRaw = files.get('manifest.json');
        if (!manifestRaw) throw new Error('Invalid .refink file: manifest.json missing');

        const manifest = JSON.parse(textDecoder.decode(manifestRaw));
        if (manifest.format !== 'refink-bundle' || manifest.version > BUNDLE_FORMAT_VERSION) {
            throw new Error(`Unsupported RefInk format version: ${manifest.version}`);
        }

        const boards = [];
        for (const boardId of manifest.boardIds || []) {
            const boardBytes = files.get(`boards/${boardId}.json`);
            if (boardBytes) boards.push(JSON.parse(textDecoder.decode(boardBytes)));
        }

        const blobsToInsert = [];
        for (const [hash, meta] of Object.entries(manifest.assets || {})) {
            const blobBytes = files.get(`blobs/${hash}`);
            if (!blobBytes) throw new Error('Missing asset '+hash);
            const actualHash = await sha256Hex(blobBytes);
            if (actualHash !== hash) throw new Error(`Blob integrity mismatch for ${meta.name || hash}`);
            blobsToInsert.push({
                hash,
                mime: meta.mime || 'application/octet-stream',
                name: meta.name || hash,
                size: blobBytes.byteLength,
                bytes: blobBytes,
                createdAt: Date.now()
            });
        }

        if(!boards.length || boards.length!==manifest.boardIds.length || new Set(boards.map(b=>b.id)).size!==boards.length)
            throw new Error('Missing or duplicate boards');
        const available=new Set(blobsToInsert.map(b=>b.hash));
        for(const [n,b] of boards.entries()){
            if(!b.id || b.id!==manifest.boardIds[n] || !Array.isArray(b.items) || !Array.isArray(b.strokes||[]))
                throw new Error('Invalid board');
            normalizeGroups(b);
            for(const i of b.items) for(const k of ['blobHash','proxyHash','posterHash'])
                if(i[k]&&!available.has(i[k]))throw new Error('Incomplete media for '+i.name);
        }
        const project={...manifest.project};
        if(!boards.some(b=>b.id===project.activeBoardId))project.activeBoardId=boards[0].id;
        await this.checkpoint('Before import');
        if(merge){
            const current=await this.getMeta('project');
            for(const b of boards)b.id=crypto.randomUUID();
            await this.replace({...current,activeBoardId:boards[0].id},[...await this.getAllBoards(),...boards],blobsToInsert);
        }else await this.replace(project,boards,blobsToInsert);
        return this.getProjectSummary();
    }
}

function guessMimeFromName(name) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    const map = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
        gif: 'image/gif', svg: 'image/svg+xml', pdf: 'application/pdf',
        mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
        md: 'text/markdown', txt: 'text/plain'
    };
    return map[ext] || 'application/octet-stream';
}