// Application-level smoke test with simulated DOM and in-memory storage.
// Browser-only canvas rendering, permissions and pointer capture require a browser.
import assert from 'node:assert/strict';
import {WorkspaceStorage} from '../src/core/storage.js';
const noop=()=>{};
const canvas=new Proxy({measureText:()=>({width:10})},{get:(o,k)=>o[k]||noop});
class Element extends EventTarget {
    constructor(tag='div'){
        super();this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.style={setProperty:noop};
        this.classList={contains:()=>false,add:noop,remove:noop,toggle:noop};this.value='';this.clientWidth=960;this.clientHeight=800;
    }
    getContext(){return canvas}
    appendChild(x){this.children.push(x);return x}
    append(...xs){this.children.push(...xs)}
    prepend(...xs){this.children.unshift(...xs)}
    replaceChildren(...xs){this.children=xs}
    getBoundingClientRect(){return {left:0,top:0,width:960,height:800}}
    querySelector(){return null}
    querySelectorAll(){return []}
    click(){this.onclick?.({stopPropagation:noop});this.dispatchEvent(new Event('click'))}
    showModal(){this.open=true}
    close(){this.open=false;this.dispatchEvent(new Event('close'))}
    setAttribute(){} select(){} remove(){} focus(){} scrollIntoView(){}
}
const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)};
const body=new Element();
Object.assign(globalThis,{window:new EventTarget(),document:Object.assign(new Element(),{body,getElementById:get,createElement:t=>new Element(t),createDocumentFragment:()=>new Element()}),localStorage:{getItem:()=>null,setItem:noop},requestAnimationFrame:noop,cancelAnimationFrame:noop,MutationObserver:class {observe(){}},ResizeObserver:class {observe(){}},Option:class {}});
const b={id:'a',title:'Test',viewport:{x:0,y:0,zoom:1},groups:[],items:[],strokes:[]};
const summary={project:{name:'Smoke',activeBoardId:'a'},boards:[b],blobCount:0,totalBlobBytes:0};
Object.assign(WorkspaceStorage.prototype,{init:async()=>summary,getProjectSummary:async()=>summary,saveBoard:async()=>{}});
globalThis.setInterval=noop;
await import('../src/app.js');
await new Promise(r=>setImmediate(r));
assert.equal(get('boardTabs').children.length,1);
get('commandsBtn').click();
const dialog=body.children.at(-1);
assert.equal(dialog.open,true);
const [,input,list]=dialog.children;
assert.ok(list.children.length>=60);
input.value='timed reference';input.oninput();
assert.match(list.children[0].children[0].textContent,/Timed reference study/);
console.log('Boot, workspace, command registry and palette filter passed.');
dialog.close();
const tick=()=>new Promise(r=>setImmediate(r));
get('addTextBtn').click();await tick();assert.equal(b.items.length,1);
get('undoBtn').click();await tick();assert.equal(b.items.length,0);
get('redoBtn').click();await tick();assert.equal(b.items.length,1);
function command(name){
    get('commandsBtn').click();const d=body.children.at(-1);
    const [,input,list]=d.children;input.value=name;input.oninput();
    assert.equal(list.children[0].children[0].textContent,name);
    list.children[0].children[0].click();
}
command('Duplicate selection');await tick();assert.equal(b.items.length,2);
command('Select all');await tick();command('Align Top');await tick();assert.equal(b.items[0].y,b.items[1].y);
get('undoBtn').click();await tick();assert.notEqual(b.items[0].y,b.items[1].y);
console.log('Text creation, undo, redo, duplication and alignment passed.');
function shortcut(key){
    const e=Object.assign(new Event('keydown',{cancelable:true}),{key,ctrlKey:true});
    window.dispatchEvent(e);
    assert.equal(e.defaultPrevented,true,key);
}
shortcut('c');shortcut('v');await tick();assert.equal(b.items.length,4);
shortcut('x');await tick();assert.equal(b.items.length,2);
get('pasteBtn').click();await tick();assert.equal(b.items.length,4);
shortcut('d');await tick();assert.equal(b.items.length,6);
get('cutBtn').click();await tick();assert.equal(b.items.length,4);
console.log('Keyboard and toolbar copy, paste, cut and duplicate passed with no OS clipboard.');
const {ClipboardBridge}=await import('../src/io/clipboardBridge.js');
let snapshotCalls=0;
ClipboardBridge.prototype.copyAsImage=()=>snapshotCalls++;
const capture=new Event('keydown',{cancelable:true});
Object.assign(capture,{key:'C',ctrlKey:true,shiftKey:true});
window.dispatchEvent(capture);
assert.ok(capture.defaultPrevented);
assert.equal(snapshotCalls,1);
command('Copy as Image');await tick();
assert.equal(snapshotCalls,2);
