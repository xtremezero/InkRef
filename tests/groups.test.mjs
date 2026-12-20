import assert from 'node:assert/strict';
import { normalizeGroups, groupMembers, nextGroupTitle } from '../src/core/groups.js';
import { SpatialWorkspace } from '../src/canvas/spatialWorkspace.js';

const board = {
    sheets: [{id:'old',title:'Sheet 1',x:0,y:0,width:100,height:100,preset:'A4 Portrait'}],
    items: [{id:'a',x:10,y:10,width:20,height:20},{id:'b',x:200,y:200,width:10,height:10,groupId:'existing'}]
};
normalizeGroups(board);
assert(!('sheets' in board));
assert.equal(board.groups.length,2);
assert.equal(board.groups[0].title,'Group 1');
assert.equal(board.items[0].groupId,'old');
assert.equal(board.items[1].groupId,'existing');
assert.equal(nextGroupTitle(board),'Group 3');
normalizeGroups(board);
assert.equal(board.groups.length,2);
const ws = Object.create(SpatialWorkspace.prototype);
Object.assign(ws,{board,selectedIds:new Set(['a','b']),ink:{selectedStrokeIds:new Set(),render(){}},_renderSelectionOverlay(){},_emitChange(){},_syncDom(){},_notifyCombinedSelection(){}});
const group = ws.addGroup();
assert.equal(groupMembers(board,group.id).length,2);
assert.equal(board.groups.length,1);
assert.deepEqual(ws.getGroupRegions(),[{x:10,y:10,width:200,height:200}]);
ws.ungroupSelected();
assert.equal(board.groups.length,0);
assert(board.items.every(i=>!i.groupId));
ws.selectedIds.clear();
const empty = ws.addGroup();
assert.equal(groupMembers(board,empty.id).length,0);
ws.selectedIds.add('a');
ws.addSelectionToGroup(empty.id);
assert.equal(board.items[0].groupId,empty.id);
ws.removeGroup(empty.id);
assert.equal(board.items.length,2);
assert(!board.items[0].groupId);
console.log('Group migration, creation, bounds, membership, ungroup and empty group tests passed.');
