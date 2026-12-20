// Keep media by hash. View changes and playback are deliberately outside edit history.
function snapshot(b) {
    return JSON.stringify({items:b.items.map(({lastTime,...i})=>i), strokes:b.strokes,
        groups:b.groups,settings:b.settings, bookmarks:b.bookmarks||[]});
}
export function selection(w) {
    return [[...w.selectedIds],[...w.ink.selectedStrokeIds],[...w.selectedGroupIds]];
}
export function reselect(w,[items,ink,groups]) {
    w.selectedIds=new Set(items);
    w.ink.selectedStrokeIds=new Set(ink);
    w.selectedGroupIds=new Set(groups);
}
export class EditHistory {
    boards=new Map();
    reset(){this.boards.clear()}
    start(w){
        const b=w.board, data=snapshot(b);
        let h=this.boards.get(b.id);
        if(!h || h.entries[h.index].data!==data){
            h={entries:[{data,name:'Opened board',sel:selection(w)}],index:0};
            this.boards.set(b.id,h);
        }
        this.current=h;
        this.before=selection(w);
    }
    capture(w){this.before=selection(w)}
    commit(w,name){
        const h=this.current;
        if(!h || w.dragState || w.ink.activeStroke || w.ink.lassoMoveState)return;
        const data=snapshot(w.board), prev=h.entries[h.index];
        if(prev.data===data)return;
        const prior=JSON.parse(prev.data);
        if(!name){
            const keys=['groups','items','strokes','bookmarks'];
            const changes=keys.filter(k=>prior[k].length!==(w.board[k]||[]).length);
            const k=changes[0];
            name=k ? ((prior[k].length>(w.board[k]||[]).length?'Remove ':'Add ')+changes.join(' + ')) :
                JSON.stringify(prior.settings)!==JSON.stringify(w.board.settings)?'Board settings':'Edit selection';
        }
        prev.leave=this.before;
        h.entries.splice(++h.index,Infinity,{data,name,sel:selection(w)});
        this.capture(w);
        let bytes=h.entries.reduce((n,e)=>n+2*e.data.length,0);
        while(h.index && (h.entries.length>81 || bytes>33554432)){
            bytes-=h.entries.shift().data.length*2;
            h.index--;
        }
    }
    roots(){
        const roots=new Set();
        for(const h of this.boards.values()) for(const e of h.entries)
            for(const i of JSON.parse(e.data).items) for(const k of ['blobHash','proxyHash','posterHash']) if(i[k])roots.add(i[k]);
        return roots;
    }
    async go(w,index){
        const h=this.current,e=h.entries[index];
        if(!e || this.busy || index===h.index || w.dragState || w.ink.activeStroke)return;
        this.busy=true;
        try{
            const sel=index<h.index?e.leave||e.sel:e.sel;
            const times=new Map(w.board.items.map(i=>[i.id,i.lastTime]));
            h.index=index;
            Object.assign(w.board,JSON.parse(e.data));
            for(const i of w.board.items)if(times.has(i.id))i.lastTime=times.get(i.id);
            await w.setBoard(w.board);
            w.onHistoryRestore?.();reselect(w,sel);
            await w._syncDom(); w.ink.render(); w._notifyCombinedSelection();
            this.capture(w); w._emitChange();
        } finally {this.busy=false}
    }
}
