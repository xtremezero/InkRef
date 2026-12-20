import test from 'node:test';
import assert from 'node:assert/strict';
import {arrange,align,transform,attach,detach,outer,toWorld} from '../src/core/geometry.js';
import {EditHistory} from '../src/core/history.js';
import {WorkspaceStorage} from '../src/core/storage.js';
import {packZip} from '../src/core/zip.js';
import {InkEngine} from '../src/ink/inkEngine.js';
const board=()=>({id:'test',items:[{id:'i',kind:'image',x:0,y:0,width:100,height:50,blobHash:'abc'}],strokes:[{id:'s',size:5,points:[{x:100,y:25,p:.8}]}],groups:[],viewport:{zoom:1},settings:{}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b);
test('rotation, scale, attached ink and pressure round trip',()=>{
    const b=board(),i=b.items[0],s=b.strokes[0];
    attach(s,i);
    transform([i],[s],b,{x:50,y:25},{scale:2,angle:90});
    const pt=toWorld(i,s.points[0]);near(pt.x,50);near(pt.y,125);
    near(outer(i).width,100);near(outer(i).height,200);
    detach(s,i);near(s.size,10);near(s.points[0].y,125);near(s.points[0].p,.8);
});
test('all layouts preserve proportions and valid coordinates',()=>{
    for(const mode of ['row','column','pack','grid','circle','masonry']){
        const list=Array.from({length:11},(_,n)=>({x:5,y:6,width:3*(n+1),height:n+1}));
        arrange(list,mode,10,3,'height');
        for(const item of list){near(item.height,1);near(item.width,3);assert.ok(Number.isFinite(item.x+item.y))}
        assert.equal(new Set(list.map(i=>[i.x,i.y].join())).size,11);
    }
});
test('distribution preserves endpoints and equal gaps',()=>{
    const list=[{x:10,width:20},{x:60,width:10},{x:90,width:30}];
    align(list,'x',null);near(list[1].x,55);near(list[2].x,90);
});
test('mixed undo, selection, viewport, history roots and redo invalidation',async()=>{
    const h=new EditHistory(),w={board:board(),selectedIds:new Set(['i']),selectedGroupIds:new Set(),ink:{selectedStrokeIds:new Set(['s']),render(){}},setBoard(){},_syncDom(){},_emitChange(){},_notifyCombinedSelection(){}};
    h.start(w);w.board.viewport.zoom=3;h.commit(w);assert.equal(h.current.index,0);
    w.board.items=[];w.board.strokes=[];w.selectedIds.clear();w.ink.selectedStrokeIds.clear();h.commit(w);
    assert.ok(h.roots().has('abc'));assert.equal(h.current.index,1);
    await h.go(w,0);assert.equal(w.board.strokes.length,1);assert.ok(w.selectedIds.has('i')&&w.ink.selectedStrokeIds.has('s'));assert.equal(w.board.viewport.zoom,3);
    await h.go(w,1);assert.equal(w.board.items.length,0);
    await h.go(w,0);w.board.groups.push({id:'g'});h.commit(w);
    assert.equal(h.current.entries.length,2);assert.equal(w.board.items.length,1);
    for(let k=0;k<125;k++){w.board.items[0].x=k;h.commit(w)}
    assert.equal(h.current.entries.length,81);
});
test('incomplete archives fail before replacing data',async()=>{
    const storage=new WorkspaceStorage();
    let touched=false;storage.replace=storage.checkpoint=()=>{touched=true};
    const manifest={format:'refink-bundle',version:1,boardIds:['test'],assets:{}};
    const zip=async list=>(await packZip(list.map(([name,obj])=>({name,data:new TextEncoder().encode(JSON.stringify(obj)),compress:false})))).buffer;
    const entries=[['manifest.json',manifest]];
    await assert.rejects(storage.importRefinkBundle(await zip(entries)),/Missing or duplicate/);
    entries.push(['boards/test.json',board()]);
    await assert.rejects(storage.importRefinkBundle(await zip(entries)),/Incomplete media/);
    manifest.assets.abc={};
    await assert.rejects(storage.importRefinkBundle(await zip(entries)),/Missing asset/);
    assert.equal(touched,false);
});
test('export, merge with new board IDs, and replace preserve media',async()=>{
    const storage=new WorkspaceStorage(),b=board(),bytes=new Uint8Array([3,2,1]);
    const {sha256Hex}=await import('../src/core/storage.js');
    const hash=await sha256Hex(bytes);b.items[0].blobHash=hash;
    let result;
    Object.assign(storage,{getMeta:async()=>({name:'Test',activeBoardId:b.id}),getAllBoards:async()=>[b],getBlobRecord:async()=>({bytes,size:3,mime:'image/png'}),getProjectSummary(){},checkpoint(){},replace(...args){result=args}});
    const archive=await storage.exportRefinkBundle();
    await storage.importRefinkBundle(archive,true);assert.equal(result[1].length,2);
    assert.notEqual(result[1][1].id,b.id);assert.equal(result[0].activeBoardId,result[1][1].id);
    await storage.importRefinkBundle(archive);assert.equal(result[1].length,1);assert.deepEqual(result[2][0].bytes,bytes);
});
test('directional ink selection skips hidden and locked strokes',()=>{
    const b=board();b.strokes[0].points.push({x:200,y:25});
    b.strokes.push({...b.strokes[0],id:'locked',locked:true},{...b.strokes[0],id:'hidden',visible:false});
    const ink=Object.assign(Object.create(InkEngine.prototype),{getBoard:()=>b,selectedStrokeIds:new Set(),render(){}});
    ink.selectStrokesInRect(90,0,130,90,true);assert.equal(ink.selectedStrokeIds.size,0);
    ink.selectStrokesInRect(90,0,130,90,false);assert.deepEqual([...ink.selectedStrokeIds],['s']);
});
test('rolling recovery keeps manual checkpoints and caps automatic copies',async()=>{
    const storage=new WorkspaceStorage();
    let copies=[];
    Object.assign(storage,{getMeta:async k=>k==='project'?{activeBoardId:'test'}:{copies},getAllBoards:async()=>[board()],saveMeta:async(k,v)=>{copies=v.copies}});
    await storage.checkpoint('Before reset');
    for(let n=0;n<10;n++)await storage.checkpoint('Automatic');
    assert.equal(copies.length,4);
    assert.equal(copies.at(-1).label,'Before reset');
    for(let n=0;n<10;n++)await storage.checkpoint('Checkpoint '+n);
    assert.equal(copies.length,8);assert.equal(copies[0].label,'Checkpoint 9');
});
