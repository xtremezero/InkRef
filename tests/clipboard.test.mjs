import test from 'node:test';
import assert from 'node:assert/strict';
import {ClipboardBridge} from '../src/io/clipboardBridge.js';
import {SpatialWorkspace} from '../src/canvas/spatialWorkspace.js';
import {EditHistory} from '../src/core/history.js';
const noop=()=>{};
globalThis.window=new EventTarget();
globalThis.document={querySelector:()=>null};
function fixture(){
    const board={id:'a',viewport:{zoom:1,x:0,y:0},settings:{},groups:[{id:'g',title:'Reference'}],
        items:[{id:'i',groupId:'g',kind:'image',blobHash:'media',crop:{x:0},x:0,y:0,width:100,height:100},
            {id:'t',groupId:'g',kind:'text',text:'Editable',x:100,y:0,width:100,height:50}],
        strokes:[{id:'s',size:4,anchor:{assetId:'i',refWidth:100,still:true},points:[{u:.5,v:.5,p:1}]},
            {id:'f',size:4,points:[{x:10,y:10}],groupId:'g'}]};
    const stageEl=Object.assign(new EventTarget(),{getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})});
    const hist=new EditHistory();
    const w=Object.assign(Object.create(SpatialWorkspace.prototype),{board,stageEl,selectedIds:new Set(),selectedGroupIds:new Set(),
        ink:{selectedStrokeIds:new Set(),render:noop},setBoard:noop,_notifyCombinedSelection:noop,_syncDom:noop,
        _emitChange(){hist.commit(w,w.editName)}});
    w._addGroupSelection('g');hist.start(w);
    const files=[];
    const bridge=new ClipboardBridge({workspace:w,onEmbedFiles:f=>files.push(...f)});
    return {w,board,bridge,hist,files};
}
test('mixed clipboard prefers editable content over PNG and remaps parent IDs',async()=>{
    const {board,bridge,w,files}=fixture();
    bridge.copy();
    const event={preventDefault:noop,clipboardData:{getData:()=>bridge.local.text,files:[{}]}};
    await bridge.handlePasteEvent(event);
    assert.equal(files.length,0);
    assert.equal(board.groups.length,2);
    assert.equal(board.items[2].groupId,board.groups[1].id);
    assert.equal(board.strokes[2].anchor.assetId,board.items[2].id);
    assert.equal(board.strokes[3].groupId,board.groups[1].id);
    assert.equal(w.selectedIds.size,2);assert.equal(w.ink.selectedStrokeIds.size,2);
    board.items[2].crop.x=.5;
    bridge.pasteLocal();
    assert.equal(board.items[4].crop.x,0);
    assert.equal(board.items[4].x-board.items[2].x,24);
    assert.equal(new Set(board.items.map(i=>i.id)).size,6);
});
test('cut and paste can each be undone separately, including group membership',async()=>{
    const {board,w,bridge,hist}=fixture();
    bridge.copy(true);assert.equal(board.items.length+board.groups.length+board.strokes.length,0);
    assert.deepEqual(bridge.roots(),['media']);
    bridge.pasteLocal();assert.equal(board.items.length,2);
    await hist.go(w,1);assert.equal(board.items.length,0);
    await hist.go(w,0);assert.equal(board.items[0].id,'i');assert.equal(board.strokes[0].anchor.assetId,'i');
});
test('locked selection blocks cut without disturbing the previous copy',()=>{
    const {board,w,bridge}=fixture();
    w.clearSelection();w.selectedIds.add('t');bridge.copy();const previous=bridge.local;
    w._addGroupSelection('g');board.items[0].locked=true;bridge.copy(true);
    assert.equal(board.items.length,2);assert.equal(bridge.local,previous);
});
test('standalone attached ink transfers as editable world points across boards',async()=>{
    const {w,bridge}=fixture();
    w.clearSelection();w.ink.selectedStrokeIds.add('s');bridge.copy();
    w.board={id:'other',groups:[],items:[],strokes:[],viewport:{x:0,y:0,zoom:1}};
    w.clearSelection();w._emitChange=noop;
    await bridge.pasteFromAsyncClipboard();
    const s=w.board.strokes[0];assert.equal(s.anchor,undefined);assert.equal(s.points[0].x,400);
    assert.ok(w.ink.selectedStrokeIds.has(s.id));
});
test('duplicate preserves clipboard and handles shapes, video and PDF',()=>{
    const {w,board,bridge}=fixture();
    bridge.copy();const previous=bridge.local;
    board.items[0].kind='video';board.items[1].kind='pdf';
    board.strokes[1]={id:'f',tool:'shape',groupId:'g',start:{x:0,y:5},end:{x:10,y:25}};
    bridge.duplicate();
    assert.equal(bridge.local,previous);assert.equal(board.items[2].kind,'video');assert.equal(board.items[3].kind,'pdf');
    assert.equal(board.strokes[3].end.y,49);assert.equal(w.selectedGroupIds.size,1);
});
test('external file paste remains available and editing targets use native clipboard',async()=>{
    const {bridge,files}=fixture();
    bridge.copy();
    await bridge.handlePasteEvent({preventDefault:noop,clipboardData:{getData:()=>'',files:['pic']}});
    assert.deepEqual(files,['pic']);
    for(const tagName of ['INPUT','TEXTAREA','SELECT'])assert.ok(bridge._blocked({tagName}));
    assert.ok(bridge._blocked({isContentEditable:true}));
});

test('Copy as Image writes only PNG, pastes one file and keeps transparency',async t=>{
    const {createRequire}=await import('node:module');
    let canvas;
    try{canvas=createRequire(import.meta.url)('@napi-rs/canvas')}catch{return t.skip('Install @napi-rs/canvas')}
    const {bridge,files,board,w}=fixture();
    w.clearSelection();w.selectedIds.add('t');
    board.items[1].text='Label';
    const original=structuredClone(board);
    const fakeDocument={...document,createElement(){
        const c=canvas.createCanvas(1,1);
        c.toBlob=cb=>cb(new Blob([c.toBuffer('image/png')],{type:'image/png'}));
        return c;
    }};
    const payloads=[];
    const mock=(key,value)=>{
        const desc=Object.getOwnPropertyDescriptor(globalThis,key);
        Object.defineProperty(globalThis,key,{configurable:true,value});
        t.after(()=>desc?Object.defineProperty(globalThis,key,desc):delete globalThis[key]);
    };
    mock('document',fakeDocument);
    mock('ClipboardItem',class{constructor(data){this.data=data}});
    mock('navigator',{clipboard:{async write([item]){payloads.push(item.data)}}});
    await bridge.copyAsImage();
    await bridge.pasteLocal();
    assert.deepEqual(Object.keys(payloads[0]),['image/png']);
    assert.equal(files.length,1);
    assert.equal(files[0].type,'image/png');
    const image=await canvas.loadImage(Buffer.from(await files[0].arrayBuffer()));
    const ctx=canvas.createCanvas(image.width,image.height).getContext('2d');
    ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,image.width,image.height).data;
    assert.ok(pixels.some((v,i)=>i%4===3&&v>0));
    assert.equal(pixels.at(-1),0);
    assert.deepEqual(board,original);
    assert.deepEqual(bridge.roots(),[]);
    navigator.clipboard.write=async()=>{throw Error('Blocked')};
    await bridge.copyAsImage();await bridge.pasteFromAsyncClipboard();
    assert.equal(files.length,2);
    assert.equal(files[1].type,'image/png');
});
test('empty selection and failed snapshot retain the earlier clipboard',async()=>{
    const {bridge,w}=fixture();
    bridge.copy();const before=bridge.local;
    bridge._renderPng=async()=>{throw Error('Rendering failed')};
    await bridge.copyAsImage();assert.equal(bridge.local,before);
    w.clearSelection();await bridge.copyAsImage();assert.equal(bridge.local,before);
});
