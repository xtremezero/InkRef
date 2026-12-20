import assert from 'node:assert/strict';
import { ElementsPanel } from '../src/ui/elementsPanel.js';

// Minimal DOM fixture: the test controls asynchronous thumbnail completion
// independently of browser image decoding or IndexedDB.
class Node {
    constructor(tag) {
        this.tagName = tag;
        this.children = [];
        this.dataset = {};
        this.className = '';
        this.classList = {
            add: name => { if (!this.className.split(' ').includes(name)) this.className += ' ' + name; },
            remove: name => { this.className = this.className.split(' ').filter(x => x !== name).join(' '); }
        };
    }
    set innerHTML(value) { this.html = value; this.children = []; }
    get innerHTML() { return this.html; }
    appendChild(child) {
        if (child.tagName === '#fragment') this.children.push(...child.children);
        else this.children.push(child);
        return child;
    }
    append(...children) { children.forEach(child => this.appendChild(child)); }
    replaceChildren(...children) { this.children = []; this.append(...children); }
}
globalThis.document = {
    createElement: tag => new Node(tag),
    createDocumentFragment: () => new Node('#fragment')
};
const tick = () => new Promise(resolve => setImmediate(resolve));
const jobs = new Map();
let readCount = 0;
const mkItem = (id, kind = 'text', extra = {}) => ({ id, kind, name: id, ...extra });
const firstBoard = {
    id: 'one',
    items: [mkItem('image-1', 'image', {blobHash: 'one'}), mkItem('label'), mkItem('video', 'video', {posterHash: 'poster',groupId:'g'})],
    groups: [{id:'g', title:'Group 1'}, {id:'empty',title:'Empty'}],
    strokes: []
};
const bodyEl = new Node('body');
const workspace = {
    board: firstBoard, selectedIds: new Set(), ink: {selectedStrokeIds: new Set(), render() {}},
    getSettings: () => ({}),
    _getBlobUrl(hash) {
        ++readCount;
        return new Promise((resolve, reject) => jobs.set(hash, {resolve, reject}));
    },
    _syncDom() {}, _emitChange() { panel.render(); }, _notifyCombinedSelection() {},
    selectEntityById(id) { this.selectedIds = new Set([id]); panel.render(); },
    selectGroup() {}
};
const panel = new ElementsPanel({bodyEl,workspace});
const ids = () => bodyEl.children.map(row => row.dataset.itemId || row.dataset.groupId || row.dataset.elementKind);
const row = id => bodyEl.children.find(row => row.dataset.itemId === id || row.dataset.groupId === id);
const event = {stopPropagation(){}, shiftKey:false};
const expected = ['ink','g','video','label','image-1','empty'];

// Rows exist immediately even if media has not loaded.
panel.render();
assert.deepEqual(ids(),expected);
await tick();
const staleImageThumb = row('image-1').children[0];
for(let i=0;i<100;i++) panel.render();
assert.deepEqual(ids(),expected);
assert.equal(readCount,2,'overlapping renders reuse pending image/poster reads');

// Selection state refreshes before image reads resolve.
row('label').onclick(event);
assert.match(row('label').className,/selected/);
assert.deepEqual(ids(),expected);
jobs.get('poster').resolve('blob:poster');
await tick();
assert.equal(row('video').children[0].children[0].src,'blob:poster');

// Collapse and expand, with no leftover rows.
row('g').children[0].onclick(event);
assert.deepEqual(ids(),['ink','g','label','image-1','empty']);
row('g').children[0].onclick(event);
assert.deepEqual(ids(),expected);

// Remove the image and add a PDF while the old read is pending.
firstBoard.items = firstBoard.items.filter(i=>i.id!=='image-1');
firstBoard.items.push(mkItem('pdf','pdf'));
panel.render();
assert.deepEqual(ids(),['ink','pdf','g','video','label','empty']);
jobs.get('one').resolve('blob:obsolete');
await tick();
assert.equal(staleImageThumb.children.length,0);
assert.equal(row('image-1'),undefined);

// Switch boards with a thumbnail request in flight, then resolve it late.
const staleBoardGroup = row('g');
workspace.board = {id:'two', items:[mkItem('new','image',{blobHash:'new'})],groups:[],strokes:[]};
panel.render();
assert.deepEqual(ids(),['ink','new']);
await tick();
const staleNew = row('new').children[0];
workspace.board = {id:'three', items:[mkItem('current','image',{blobHash:'current'}),mkItem('same'),mkItem('same')],groups:[],strokes:[]};
panel.render();
assert.deepEqual(ids(),['ink','same','current']);
await tick();
jobs.get('new').resolve('blob:old-board');
jobs.get('current').reject(new Error('missing blob'));
await tick();
assert.equal(staleNew.children.length,0);
assert.equal(row('current').children[0].children.length,0,'fallback icon remains');
assert(!bodyEl.children.includes(staleBoardGroup));
assert.deepEqual(ids(),['ink','same','current']);

workspace.board = null;
panel.render();
assert.deepEqual(ids(),[]);
console.log('PASS: 100 overlapping refreshes, immediate rows, selection, collapse/expand, deletion, stale board thumbnails, duplicate IDs, failed media read, empty workspace.');
