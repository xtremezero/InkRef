import { detach, points } from '../core/geometry.js';
import { exportBoardRegionToCanvas } from '../media/exporter.js';

// Store immutable source coordinates and media references. Each insertion gets fresh IDs.
export function snapshotSelection(w) {
    const board=w.board;
    const groups=board.groups.filter(g=>w.selectedGroupIds.has(g.id));
    const included=o=>w.selectedGroupIds.has(o.groupId);
    const items=board.items.filter(i=>w.selectedIds.has(i.id)||included(i));
    const ids=new Set(items.map(i=>i.id));
    const strokes=board.strokes.filter(s=>w.ink.selectedStrokeIds.has(s.id)||included(s)||ids.has(s.anchor?.assetId));
    if(!items.length&&!strokes.length&&!groups.length)return null;
    const data=structuredClone({items,strokes,groups,source:board.id,region:w.getExportRegion()});
    for(const s of data.strokes){
        if(!s.anchor||ids.has(s.anchor.assetId))continue;
        const asset=board.items.find(i=>i.id===s.anchor.assetId);
        if(!asset)throw Error('Missing source media for selected ink');
        detach(s,asset);
    }
    if(!items.length&&!strokes.length&&groups.length){
        const g=groups[0];
        data.region={x:g.x??0,y:g.y??0,width:g.width||160,height:g.height||64};
    }
    return data;
}

export function insertSelection(w,data,dx,dy,name){
    const {items,groups,strokes}=structuredClone(data);
    const board=w.board, target=w.activeGroupId;
    const remap=new Map([...groups,...items,...strokes].map(o=>[o.id,crypto.randomUUID()]));
    const shift=p=>{p.x+=dx;p.y+=dy};
    for(const g of groups){
        g.id=remap.get(g.id);
        if(Number.isFinite(g.x))shift(g);
    }
    for(const obj of [...items,...strokes]){
        obj.id=remap.get(obj.id);
        const parent=remap.get(obj.groupId) || target ||
            (board.id===data.source&&board.groups.some(g=>g.id===obj.groupId)?obj.groupId:null);
        if(parent)obj.groupId=parent;else delete obj.groupId;
    }
    for(const item of items)shift(item);
    for(const s of strokes){
        if(s.anchor)s.anchor.assetId=remap.get(s.anchor.assetId);
        else points(s).forEach(shift);
    }
    w.clearSelection();
    for(const [list,destination,selection] of [[items,board.items,w.selectedIds],[groups,board.groups,w.selectedGroupIds],[strokes,board.strokes,w.ink.selectedStrokeIds]]){
        for(const o of list){destination.push(o);selection.add(o.id);w.isolated?.add(o.id)}
    }
    refresh(w,name);
}

function refresh(w,name){
    w.editName=name;
    w._syncDom();
    w.ink.render();
    w._notifyCombinedSelection();
    w._emitChange();
}

export class ClipboardBridge {
    constructor({workspace,storage,onEmbedFiles,onNotify}){
        Object.assign(this,{workspace,storage,onEmbedFiles,onNotify});
        this._bindEvents();
    }

    _blocked(target){
        const w=this.workspace;
        return !w.board || w.dragState || w.ink.activeStroke || target?.isContentEditable ||
            ['INPUT','TEXTAREA','SELECT'].includes(target?.tagName) ||
            document.querySelector('dialog[open],.modal:not(.hidden),.studio-hud');
    }

    _bindEvents(){
        const w=this.workspace;
        w.stageEl.addEventListener('pointermove',e=>{
            this.cursor={x:e.clientX,y:e.clientY,board:w.board};
        });
        // After switching apps or copying in an editor, give native paste first chance.
        window.addEventListener('blur',()=>{if(this.local)this.local.externalPossible=true});
        for(const type of ['copy','cut']){
            window.addEventListener(type,e=>{
                if(this._blocked(e.target)||window.getSelection?.()?.toString()){
                    if(this.local)this.local.externalPossible=true;
                    return;
                }
                this.copy(type==='cut',e);
            });
        }
        window.addEventListener('paste',e=>{
            if(this._blocked(e.target))return;
            this.handlePasteEvent(e).catch(err=>this.onNotify?.(err.message));
        });
    }

    _getPlacementPoint(){
        const w=this.workspace,r=w.stageEl.getBoundingClientRect(),p=this.cursor;
        if(p?.board===w.board&&p.x>=r.left&&p.y>=r.top&&p.x<r.left+r.width&&p.y<r.top+r.height)
            return w.screenToWorld(p.x,p.y);
        return w.screenToWorld(r.left+r.width/2,r.top+r.height/2);
    }

    roots(){
        return (this.local?.data?.items||[]).flatMap(i=>[i.blobHash,i.proxyHash,i.posterHash]).filter(Boolean);
    }

    duplicate(){
        const w=this.workspace;
        if(w.getSettings().windowLocked)return this.onNotify?.('Unlock board first');
        const data=snapshotSelection(w);
        if(!data)return this.onNotify?.('Select elements to duplicate');
        const offset=24/w.board.viewport.zoom;
        insertSelection(w,data,offset,offset,'Duplicate');
    }

    copy(cut=false,event=null){
        const w=this.workspace;
        const data=snapshotSelection(w);
        if(!data){if(!event)this.onNotify?.('Select elements first');return}
        if(cut&&(w.getSettings().windowLocked||[...data.items,...data.strokes,...data.groups].some(o=>o.locked))){
            this.onNotify?.('Unlock the board and selected elements before cutting');return;
        }
        const entry=this.local={data,serial:crypto.randomUUID(),count:0};
        // A token identifies our own editable selection without interpreting arbitrary pasted JSON.
        entry.text=data.items.length===1&&data.items[0].kind==='text'&&!data.strokes.length
            ? data.items[0].text||' ' : JSON.stringify({refinkClipboard:entry.serial});
        if(event?.clipboardData){
            event.preventDefault();
            event.clipboardData.setData('text/plain',entry.text);
        }else this._publish(entry);
        if(cut){
            for(const key of ['items','strokes','groups']){
                const ids=new Set(data[key].map(o=>o.id));
                w.board[key]=w.board[key].filter(o=>!ids.has(o.id));
            }
            w.clearSelection();refresh(w,'Cut');
        }
        this.onNotify?.(cut?'Cut to InkRef clipboard':'Copied selection');
    }

    async _renderPng(data){
        const {region}=data;
        const scale=Math.min(2,8192/Math.max(1,region.width,region.height),Math.sqrt(16000000/Math.max(1,region.width*region.height)));
        const board={...data,settings:{...this.workspace.board.settings}};
        const canvas=await exportBoardRegionToCanvas({board,storage:this.storage,region,scale});
        return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG unavailable')),'image/png'));
    }

    async copyAsImage(){
        const previous=this.local;
        let entry;
        try{
            const data=snapshotSelection(this.workspace);
            if(!data||(!data.items.length&&!data.strokes.length)){
                this.onNotify?.('Select elements to copy as an image');
                return;
            }
            const png=this._renderPng(data);
            entry=this.local={png,count:0};
            // Start the browser write inside the keyboard or menu gesture.
            let write=Promise.resolve(false);
            if(globalThis.navigator?.clipboard?.write&&typeof ClipboardItem!=='undefined'){
                try{
                    const image=new ClipboardItem({'image/png':png});
                    write=navigator.clipboard.write([image]).then(()=>true,()=>false);
                }catch{ /* The internal snapshot remains available. */ }
            }
            await png;
            const published=await write;
            if(this.local===entry)this.onNotify?.(published?'Copied PNG snapshot':'PNG snapshot available inside InkRef only');
        }catch(error){
            if(this.local===entry)this.local=previous;
            this.onNotify?.('Snapshot failed · '+error.message);
        }
    }

    async _publish(entry){
        const {data,text}=entry;
        try{
            if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')return;
            const {items,strokes,region}=data;
            const png=async()=>{
                if(items.length===1&&items[0].kind==='video'){
                    const frame=await this._captureVideoFrame(items[0],true);
                    if(frame)return frame;
                }
                return this._renderPng(data);
            };
            const payload={'text/plain':new Blob([text],{type:'text/plain'})};
            if(items.length||strokes.length){
                payload['image/png']=png();
                payload['image/png'].catch(()=>{});
            }
            if(!items.length&&strokes.length&&ClipboardItem.supports?.('image/svg+xml')){
                const svg=this._strokesToSvg(strokes,{minX:region.x,minY:region.y,maxX:region.x+region.width,maxY:region.y+region.height});
                payload['image/svg+xml']=new Blob([svg],{type:'image/svg+xml'});
            }
            await navigator.clipboard.write([new ClipboardItem(payload)]);
        }catch{
            // Browser clipboard permission is optional for all in-app operations.
            if(this.local===entry)this.onNotify?.('Selection available inside InkRef only');
        }
    }

    async pasteLocal(){
        if(!this.local)return this.onNotify?.('Copy or cut elements in InkRef first');
        const w=this.workspace,entry=this.local;
        if(w.getSettings().windowLocked)return this.onNotify?.('Unlock board first');
        const p=this._getPlacementPoint();
        const key=[w.board.id,p.x,p.y].join('/');
        if(entry.position!==key){entry.count=0;entry.position=key}
        const offset=entry.count++*24/w.board.viewport.zoom;
        if(entry.png){
            const board=w.board;
            try{
                const blob=await entry.png;
                if(w.board!==board)return;
                const file=new File([blob],'InkRef snapshot.png',{type:'image/png'});
                await this.onEmbedFiles([file],{x:p.x+offset,y:p.y+offset});
            }catch(error){this.onNotify?.('Could not paste snapshot · '+error.message)}
            return;
        }
        const {data}=entry,r=data.region;
        insertSelection(w,data,p.x-r.x-r.width/2+offset,p.y-r.y-r.height/2+offset,'Paste');
        this.onNotify?.('Pasted editable selection');
    }

    async handlePasteEvent(e){
        const dt=e.clipboardData;
        if(!dt)return;
        e.preventDefault();
        const text=dt.getData('text/plain')?.trim()||'';
        if(this.local?.text!=null&&text===this.local.text.trim())return this.pasteLocal();
        const files=Array.from(dt.files||[]);
        if(!files.length)for(const item of dt.items||[]){
            const file=item.kind==='file'&&item.getAsFile();
            if(file)files.push(file);
        }
        return this._external(text,files);
    }

    async _external(text,files){
        const w=this.workspace;
        if(w.getSettings().windowLocked)return this.onNotify?.('Unlock board first');
        if(files.length)return this.onEmbedFiles(files,this._getPlacementPoint());
        if(!text)return this.pasteLocal();
        if(text.startsWith('{"refinkClipboard":'))return this.onNotify?.('Copy the elements again in this window');
        return w.addEmbeddedItems([{id:crypto.randomUUID(),kind:'text',name:'Pasted Text',text,
            x:0,y:0,width:280,height:170,rotation:0,opacity:1,locked:false}],this._getPlacementPoint());
    }

    async pasteFromAsyncClipboard(){
        if(this.local&&!this.local.externalPossible)return this.pasteLocal();
        const board=this.workspace.board;
        let text='';
        const files=[];
        try{
            const entries=await navigator.clipboard.read();
            for(const item of entries){
                if(item.types.includes('text/plain')){
                    text=(await (await item.getType('text/plain')).text()).trim();
                    if(this.local?.text!=null&&text===this.local.text.trim()&&board===this.workspace.board)return this.pasteLocal();
                }
                const type=item.types.find(t=>t.startsWith('image/'));
                if(type)files.push(new File([await item.getType(type)],'clipboard.'+type.split('/')[1],{type}));
            }
        }catch{
            if(board!==this.workspace.board)return;
            if(this.local)return this.pasteLocal();
            return this.onNotify?.('Use Ctrl+V or Cmd+V to paste from another app');
        }
        if(board===this.workspace.board)return this._external(text,files);
    }

    async _captureVideoFrame(vidItem, withOverlays) {
        const videoEl = document.querySelector(`[data-id="${vidItem.id}"] video`);
        if (!videoEl || !videoEl.videoWidth) return null;

        const c = document.createElement('canvas');
        c.width = videoEl.videoWidth;
        c.height = videoEl.videoHeight;
        const ctx = c.getContext('2d');
        ctx.drawImage(videoEl, 0, 0, c.width, c.height);

        if (withOverlays) {
            const curTime = videoEl.currentTime || 0;
            for (const s of this.workspace.board.strokes || []) {
                if (!s.anchor || s.anchor.assetId !== vidItem.id) continue;
                if (curTime < s.anchor.tStart || curTime > s.anchor.tEnd) continue;
                ctx.save();
                ctx.strokeStyle = s.color;
                ctx.lineWidth = Math.max(2, s.size * (c.width / Math.max(1, vidItem.width)));
                ctx.lineCap = 'round';
                ctx.beginPath();
                s.points?.forEach((pt, idx) => {
                    const x = pt.u * c.width;
                    const y = pt.v * c.height;
                    if (idx === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                });
                ctx.stroke();
                ctx.restore();
            }
        }
        return new Promise((r) => c.toBlob(r, 'image/png'));
    }

    _strokesToSvg(strokes, bounds) {
        const w = Math.ceil(bounds.maxX - bounds.minX);
        const h = Math.ceil(bounds.maxY - bounds.minY);
        const paths = strokes.map((s) => {
            if (s.tool === 'shape') {
                return `<line x1="${s.start.x - bounds.minX}" y1="${s.start.y - bounds.minY}" x2="${s.end.x - bounds.minX}" y2="${s.end.y - bounds.minY}" stroke="${s.color}" stroke-width="${s.size}" stroke-linecap="round"/>`;
            }
            const d = (s.points || []).map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x - bounds.minX).toFixed(1)} ${(p.y - bounds.minY).toFixed(1)}`).join(' ');
            return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.size}" stroke-linecap="round" stroke-linejoin="round" opacity="${s.opacity ?? 1}"/>`;
        }).join('\n  ');
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n  ${paths}\n</svg>`;
    }

}
