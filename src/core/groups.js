import {toWorld} from './geometry.js';
// Groups are logical containers; membership lives on each item.
export function normalizeGroups(board) {
    board.items ||= [];
    board.strokes ||= [];
    board.groups = Array.isArray(board.groups) ? board.groups : [];
    const ids = new Set(board.groups.map(g => g.id));
    // Compatibility with old boards: convert paper regions to logical groups.
    for (const old of board.sheets || []) {
        if (!ids.has(old.id)) {
            const title = old.title || '';
            board.groups.push({ id: old.id, title: /^Sheet \d+$/i.test(title) ? title.replace(/^Sheet/i, 'Group') : title || nextGroupTitle(board) });
            ids.add(old.id);
        }
        for (const item of board.items) {
            const cx = item.x + item.width / 2, cy = item.y + item.height / 2;
            if (!item.groupId && cx >= old.x && cx <= old.x + old.width && cy >= old.y && cy <= old.y + old.height) {
                item.groupId = old.id;
            }
        }
    }
    delete board.sheets;
    // Older Ctrl+G groups had only an ID, not a named container.
    for (const item of [...board.items, ...board.strokes]) {
        if (item.groupId && !ids.has(item.groupId)) {
            board.groups.push({ id: item.groupId, title: nextGroupTitle(board) });
            ids.add(item.groupId);
        }
    }
    return board;
}

export function nextGroupTitle(board) {
    const names = new Set((board.groups || []).map(g => g.title));
    let n = 1;
    while (names.has(`Group ${n}`)) n++;
    return `Group ${n}`;
}

export function groupMembers(board, id) {
    return (board.items || []).filter(i => i.groupId === id);
}

export function groupStrokes(board, id) {
    return (board.strokes || []).filter(s => s.groupId === id);
}
export function groupHasMembers(board, id) {
    return groupMembers(board, id).length + groupStrokes(board, id).length > 0;
}
export function strokeRect(stroke, board) {
    const pts = stroke.tool === 'shape' ? [stroke.start, stroke.end] : (stroke.points || []);
    const asset = stroke.anchor && board.items.find(i => i.id === stroke.anchor.assetId);
    const world = pts.map(p => asset ? toWorld(asset,p) : p).filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y));
    if (!world.length) return null;
    const pad = Math.max(2, (stroke.size || 4) / 2);
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for (const p of world) { minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y); }
    return {x:minX-pad,y:minY-pad,width:maxX-minX+2*pad,height:maxY-minY+2*pad};
}
