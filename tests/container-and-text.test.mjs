import assert from 'node:assert/strict';
import { SpatialWorkspace } from '../src/canvas/spatialWorkspace.js';
import { InkEngine } from '../src/ink/inkEngine.js';
import { normalizeGroups, groupStrokes } from '../src/core/groups.js';

const item = {id:'label',kind:'text',text:'Original',x:10,y:10,width:20,height:20};
const loose = {id:'loose',kind:'text',x:100,y:100,width:30,height:30};
const stroke = {id:'pen',tool:'pen',size:4,points:[{x:12,y:13},{x:35,y:40}]};
const board = normalizeGroups({items:[item,loose],strokes:[stroke],groups:[]});
const ink = Object.create(InkEngine.prototype);
Object.assign(ink,{getBoard:()=>board,selectedStrokeIds:new Set(['pen']),render(){},pushUndoSnapshot(){},setTool(){}});
const ws = Object.create(SpatialWorkspace.prototype);
Object.assign(ws,{board,ink,selectedIds:new Set(['label']),itemDomPool:new Map(),_syncDom(){},_applyViewport(){},_fastUpdatePositions(){},_renderSelectionOverlay(){},_notifyCombinedSelection(){},_emitChange(){},getSettings(){return {};}});
const group = ws.addGroup();
assert.equal(item.groupId,group.id);
assert.equal(stroke.groupId,group.id);
assert.equal(groupStrokes(board,group.id).length,1);
assert.deepEqual(ws.getGroupRegions(),[{x:10,y:10,width:27,height:32}]);
ws.clearSelection();
ws._selectStrokeWithGroup(stroke);
assert(ws.selectedIds.has(item.id));
assert(ws.selectedGroupIds.has(group.id));
ws.nudgeSelection(7,9);
assert.deepEqual([item.x,item.y,stroke.points[0].x,stroke.points[0].y],[17,19,19,22]);
ws.selectGroup(group.id);
assert.equal(ws.activeGroupId,group.id);
assert(ws.isEntityVisible(loose),'selection never isolates or hides other items');
ws.selectEntityById(item.id,false,true);
assert.equal(ink.selectedStrokeIds.size,0);
assert.equal(ws.selectedIds.size,1);
assert.equal(ws.selectedGroupIds.size,0);
assert.equal(ws.activeGroupId,group.id,'child selection still identifies destination group');

// Completing a newly drawn stroke while a group is selected persists membership.
ws.selectGroup(group.id);
Object.assign(ink,{getActiveGroup:()=>ws.activeGroupId,activeTouches:new Map(),activeStroke:{id:'drawn',tool:'pen',pointerId:1,points:[{x:5,y:5},{x:8,y:9}]},predictedPoints:[]});
ink._onPointerUp({pointerId:1});
assert.equal(board.strokes.at(-1).groupId,group.id);
ws.clearSelection();
assert.equal(ws.activeGroupId,null);
assert(ws.isEntityVisible(loose));

// Two pointer-up events from the same label must trigger editing even though
// the drag handler captured both pointer sequences on the stage.
let beginCount=0;
ws.itemDomPool.set(item.id,{beginTextEdit(){beginCount++;}});
const click = (time,x=20,endX=x) => {
    ws.itemClickCandidate={id:item.id,pointerId:7,x,y:20};
    ws._finishItemClick({type:'pointerup',pointerId:7,clientX:endX,clientY:20,timeStamp:time});
};
click(100); click(240);
assert.equal(beginCount,1);
click(800,20,50); click(900);
assert.equal(beginCount,1,'drag must not count as a click');
click(1600); click(2300);
assert.equal(beginCount,1,'slow clicks must not count as a double click');

// Test the actual inline editor's focus and saving logic with a small DOM fixture.
class FakeNode {
    constructor() {
        this.listeners={}; this.classes=new Set();
        this.classList={add:(x)=>this.classes.add(x),remove:(x)=>this.classes.delete(x),contains:(x)=>this.classes.has(x)};
    }
    set className(v){this.classes=new Set(v.split(' '));}
    setAttribute(){}
    addEventListener(name,fn){this.listeners[name]=fn;}
    append(...children){this.children=children;}
    focus(){this.focused=true;}
    select(){this.selected=true;}
    blur(){this.listeners.blur();}
}
globalThis.document={createElement:()=>new FakeNode()};
const el=new FakeNode(); ink.tool='select';
ws._renderTextLabelDom(el,item);
el.beginTextEdit();
const [view,editor]=el.children;
assert(editor.focused && editor.selected);
assert(!editor.classList.contains('hidden'));
assert.equal(ws.activeGroupId,group.id);
editor.value='Updated label';editor.listeners.input();editor.blur();
assert.equal(item.text,'Updated label');
assert.equal(view.textContent,'Updated label');
assert(editor.classList.contains('hidden'));

ws.clearSelection();
group.visible=false;
assert(!ws.isEntityVisible(item));
group.visible=true;
ws.removeGroup(group.id);
assert(!item.groupId && !stroke.groupId && !board.strokes.at(-1).groupId);
assert.equal(board.items.length,2);
assert.equal(board.strokes.length,2);
// Adding text creates a node first, then focuses the input automatically.
ws.stageEl={getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})};
ws.screenToWorld=(x,y)=>({x,y});
group.visible=true;
const newGroup=ws.addGroup();
ws.selectGroup(newGroup.id);
ws._syncDom=async()=>{
    for (const label of board.items) if (!ws.itemDomPool.has(label.id)) {
        const node=new FakeNode();ws._renderTextLabelDom(node,label);ws.itemDomPool.set(label.id,node);
    }
};
const label=await ws.addTextLabel();
assert.equal(label.groupId,newGroup.id);
assert(ws.itemDomPool.get(label.id).children[1].focused);
assert.equal(ws.activeGroupId,newGroup.id);

// Empty group deletion is possible; cancel and keep children are non-destructive.
ws.clearSelection();
const empty=ws.addGroup();
ws.onConfirmGroupDelete=async(groups,count)=>{assert.equal(groups[0].id,empty.id);assert.equal(count,0);return 'cancel';};
await ws.deleteSelected();
assert(board.groups.some(g=>g.id===empty.id));
ws.onConfirmGroupDelete=async()=> 'group';
await ws.deleteSelected();
assert(!board.groups.some(g=>g.id===empty.id));
ws.selectGroup(newGroup.id);
ws.onConfirmGroupDelete=async()=> 'group';
await ws.deleteSelected();
assert(board.items.includes(label) && !label.groupId);
assert(!board.groups.some(g=>g.id===newGroup.id));

// Delete all explicitly chosen children, including ink. Other elements survive.
ws.clearSelection();
ws.selectedIds.add(label.id);ink.selectedStrokeIds.add(stroke.id);
const doomed=ws.addGroup();
ws.onConfirmGroupDelete=async(groups,count)=>{assert.equal(groups[0].id,doomed.id);assert.equal(count,2);return 'all';};
await ws.deleteSelected();
assert(!board.items.includes(label));
assert(!board.strokes.includes(stroke));
assert(!board.groups.some(g=>g.id===doomed.id));
assert(board.items.includes(loose));
console.log('PASS: non-modal selection, mixed group motion, grouped ink, label double-click and immediate text focus, cancel, empty group deletion, keep children, delete all children.');
