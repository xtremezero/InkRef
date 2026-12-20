import {referenceTools} from './reference.js';
import {tools,node,button,panel} from './tools.js';
import {align,attach,detach,transform} from '../core/geometry.js';
import {strokeRect} from '../core/groups.js';
import {selection,reselect} from '../core/history.js';

export function installStudio(ctx){
    const {w,history,menu,shortcuts,notify,storage,flush,recover,boardList,elementsPanel}=ctx;
    const $=id=>document.getElementById(id);
    let previous,back=[],forward=[],mouse,blender=localStorage.getItem('ink-blender')==='yes';
    const items=()=>w._getSelectedEntities().filter(i=>!i.locked&&w.isEntityVisible(i));
    const strokes=()=>w._getSelectedStrokes().filter(i=>!i.locked&&w.isEntityVisible(i));
    function bounds(selected){
        const list=[...w.board.items.filter(i=>!selected||w.selectedIds.has(i.id)).filter(i=>w.isEntityVisible(i)),
            ...w.board.strokes.filter(s=>(!selected||w.ink.selectedStrokeIds.has(s.id))&&w.isEntityVisible(s)&&w.getSettings().inkVisible!==false).map(s=>strokeRect(s,w.board)).filter(Boolean)];
        if(!list.length)return null;
        const b=w._computeBounds(list);
        return {x:b.minX,y:b.minY,width:b.width,height:b.height};
    }
    function redraw(){w._syncDom();w.ink.render();mapDraw()}
    function refresh(){redraw();w._notifyCombinedSelection()}
    function commit(name){w.editName=name;refresh();w._emitChange()}
    const t=tools({...ctx,items,strokes,bounds,redraw,commit});
    w.openLayout=t.layout;
    function frame(selected){
        const b=bounds(selected);if(!b)return notify('Nothing visible to frame');
        back.push({...w.board.viewport});forward=[];w.fitCameraTo(b);
    }
    w.frameSelection=()=>frame(true);
    function navigate(source,target){
        if(source.length){target.push({...w.board.viewport});w._animateViewportTo(source.pop())}
    }
    function select(kind){
        previous=selection(w);w.clearSelection();
        for(const [data,ids,old] of [[w.board.items,w.selectedIds,previous[0]],[w.board.strokes,w.ink.selectedStrokeIds,previous[1]]]){
            for(const i of data){
                if(i.locked||!w.isEntityVisible(i)||(!i.kind&&!w.getSettings().inkVisible))continue;
                if(kind==='all'||kind===(i.kind||'ink')||(kind==='invert'&&!old.includes(i.id)))ids.add(i.id);
            }
        }
        refresh();
    }
    function duplicate(){
        const list=items(),ink=strokes();
        if(!list.length&&!ink.length)return;
        const ids=new Map(),groups=new Map();
        for(const g of [...w.board.groups])if(w.selectedGroupIds.has(g.id)){
            const id=crypto.randomUUID();groups.set(g.id,id);
            w.board.groups.push({...g,id,title:g.title+' copy'});
        }
        w.clearSelection();
        for(const [arr,out,set] of [[list,w.board.items,w.selectedIds],[ink,w.board.strokes,w.ink.selectedStrokeIds]]){
            for(const obj of arr){
                const clone=structuredClone(obj);clone.id=crypto.randomUUID();ids.set(obj.id,clone.id);
                if(groups.has(obj.groupId))clone.groupId=groups.get(obj.groupId);
                if(ids.has(clone.anchor?.assetId))clone.anchor.assetId=ids.get(clone.anchor.assetId);
                out.push(clone);set.add(clone.id);
            }
        }
        w.selectedGroupIds=new Set(groups.values());
        if(w.isolated)for(const id of ids.values())w.isolated.add(id);
        transform(items(),strokes(),w.board,{x:0,y:0},{dx:24,dy:24});commit('Duplicate');
    }
    function isolate(){
        if(w.isolated){
            w.isolated=null;w._animateViewportTo(w.preIsolation);
        }else{
            if(!bounds(true))return notify('Select objects to isolate');
            w.preIsolation={...w.board.viewport};w.isolated=new Set([...w.selectedIds,...w.ink.selectedStrokeIds]);
            for(const s of w.board.strokes)if(w.selectedIds.has(s.anchor?.assetId))w.isolated.add(s.id);
            frame(true);
        }
        $('commandsBtn').textContent=w.isolated?'Isolated   /':'Commands　F3';refresh();
    }
    function bookmarks(){
        const d=panel('Camera bookmarks');
        for(const b of w.board.bookmarks||[]){
            const row=node('div',undefined,'studio-row');
            row.append(button(b.name,()=>{d.close();back.push({...w.board.viewport});forward=[];w._animateViewportTo(b.view)}),
                button('Remove',()=>{w.board.bookmarks=w.board.bookmarks.filter(i=>i!==b);row.remove();commit('Remove bookmark')}));
            d.append(row);
        }
        d.append(button('+ Save current view',()=>{
            const name=prompt('Bookmark name');if(!name)return;
            (w.board.bookmarks||=[]).push({name,view:{...w.board.viewport}});commit('Save bookmark');d.close();
        }));
    }
    function showHistory(){
        const d=panel('Edit history · current board');
        const h=history.current;
        h.entries.forEach((entry,index)=>d.prepend(button((index===h.index?'●  ':'')+index+'   '+entry.name,()=>{d.close();history.go(w,index)})));
        d.prepend(d.querySelector('header'));
    }
    const commands=[];
    function add(group,name,key,fn){
        commands.push({group,name,key,fn});
    }
    const view=(n,k,f)=>add('View',n,k,f);
    view('Frame all','Home',()=>frame(false));
    view('Frame selection','Numpad .',()=>frame(true));
    view('Isolate / restore selection','/',isolate);
    view('Previous view','Alt+Left',()=>navigate(back,forward));
    view('Next view','Alt+Right',()=>navigate(forward,back));
    view('Camera bookmarks','Shift+B',bookmarks);
    view('Toggle navigator','Shift+J',()=>{map.hidden=!map.hidden;mapDraw()});
    view('Distraction-free canvas','Shift+Tab',()=>{document.body.classList.toggle('studio-focus');requestAnimationFrame(()=>w._applyViewport())});
    add('Project','Open board list','',boardList);
    add('Project','Create recovery checkpoint','',async()=>{
        const label=prompt('Checkpoint name','Manual checkpoint');if(!label)return;
        await flush();await storage.checkpoint(label);notify('Checkpoint saved locally');
    });
    add('Project','Restore recovery checkpoint','',recover);
    add('Project','Export image options','',t.output);
    add('Edit','Edit history','',showHistory);
    add('Edit','Duplicate selection','Shift+D',duplicate);
    add('Edit','Toggle Blender keymap (G / R / S)','',()=>{
        blender=!blender;localStorage.setItem('ink-blender',blender?'yes':'no');notify(blender?'Blender keymap · G move, R rotate, S scale':'Original InkRef keymap');
    });
    for(const [k,n,key] of [['all','Select all','Ctrl+A'],['none','Clear selection','Ctrl+Shift+A'],['invert','Invert selection','Ctrl+I'],['image','Select images'],['text','Select text'],['ink','Select ink'],['video','Select videos'],['pdf','Select PDFs']])
        add('Select',n,key,()=>select(k));
    add('Select','Restore previous selection','',()=>{if(previous){const old=selection(w);reselect(w,previous);previous=old;refresh()}});
    for(const [mode,key] of [['move','G'],['rotate','R'],['scale','S']])
        add('Transform',mode[0].toUpperCase()+mode.slice(1)+' selection','Ctrl+Alt+'+key,()=>t.modal(mode,mouse));
    add('Layout','Arrange selection…','F9',t.layout);
    for(const [axis,names] of [['x',['Left','Horizontal center','Right','Distribute horizontally']],['y',['Top','Vertical center','Bottom','Distribute vertically']]]){
        names.forEach((n,i)=>add('Layout',i===3?n:'Align '+n,'',()=>{
            const list=items();if(list.length<2)return notify('Select two or more unlocked items');
            align(list,axis,i===3?null:i/2);commit(n);
        }));
    }
    for(const axis of ['width','height','area'])add('Layout','Normalize '+axis,'',()=>{
        const list=items(),size=i=>axis==='area'?Math.sqrt(i.width*i.height):i[axis];
        for(const i of list){const ratio=size(list[0])/size(i);i.width*=ratio;i.height*=ratio}
        commit('Normalize '+axis);
    });
    add('Image','Crop images…','',t.crop);add('Image','Image adjustments…','',t.adjust);
    for(const [name,fn] of [
        ['Flip horizontal',i=>i.flipX=!i.flipX],['Flip vertical',i=>i.flipY=!i.flipY],
        ['Rotate clockwise',i=>i.rotation=(i.rotation||0)+90],['Rotate counterclockwise',i=>i.rotation=(i.rotation||0)-90],
        ['Reset rotation',i=>i.rotation=0],['Reset adjustments',i=>{delete i.adjust;i.opacity=1;i.grayscale=i.invert=i.flipX=i.flipY=false}]
    ])add('Image',name,'',()=>{items().filter(i=>i.kind==='image').forEach(fn);commit(name)});
    add('Ink','Attach ink to image','',()=>{
        const list=items().filter(i=>i.kind==='image'),ink=strokes().filter(s=>!s.anchor);
        if(list.length!==1||!ink.length)return notify('Box-select one image and free ink');
        for(const s of ink)attach(s,list[0]);commit('Attach ink');
    });
    add('Ink','Detach selected ink','',()=>{
        for(const s of strokes()){const i=w.board.items.find(i=>i.id===s.anchor?.assetId);if(i)detach(s,i)}
        commit('Detach ink');
    });
    add('Ink','Recolor selected strokes','',()=>{for(const s of strokes())s.color=w.ink.color;commit('Recolor ink')});
    add('Ink','Set selected stroke size','',()=>{
        const v=Number(prompt('Stroke width in pixels','4'));if(v>0&&v<=500){for(const s of strokes())s.size=v;commit('Resize ink')}
    });
    add('Elements','Expand all groups','',()=>{elementsPanel.collapsedGroups.clear();elementsPanel.render()});
    add('Elements','Collapse all groups','',()=>{elementsPanel.collapsedGroups=new Set(w.board.groups.map(g=>g.id));elementsPanel.render()});
    referenceTools({...ctx,items,commit,add,refresh});
    for(const m of menu.menus)for(const entry of m.items)if(entry.action)commands.push({group:m.label,name:entry.label,key:entry.shortcut,fn:entry.action,original:true});
    const custom=JSON.parse(localStorage.getItem('ink-keys')||'{}');
    add('Edit','Customize shortcuts','',()=>{
        const d=panel('Additional keyboard shortcuts');
        const select=node('select');select.ariaLabel='Command';
        for(const c of commands)select.add(new Option(c.group+' · '+c.name,c.name));
        const input=node('input');input.placeholder='Press a key combination';input.ariaLabel=input.placeholder;input.readOnly=true;
        const status=node('span');
        select.onchange=()=>{input.value=custom[select.value]||'';status.textContent=''};
        input.onkeydown=e=>{
            if(['Escape','Tab'].includes(e.key))return;
            e.preventDefault();e.stopPropagation();
            if(['Control','Shift','Meta','Alt'].includes(e.key))return;
            const key=shortcuts._comboFromEvent(e);
            if(['q','g','r','s','f3','?','space','enter','alt+arrowleft','alt+arrowright'].includes(key)||
                shortcuts.bindings[key]||e.code==='NumpadDecimal'||commands.some(c=>c.key?.toLowerCase()===key || (c.name!==select.value && custom[c.name]===key))){
                status.textContent='Already assigned or reserved';input.value='';return;
            }
            status.textContent='Browser and operating system shortcuts may take precedence.';
            input.value=key;
        };
        const save=()=>{localStorage.setItem('ink-keys',JSON.stringify(custom));d.close()};
        d.append(select,input,status,button('Assign',()=>{if(input.value){custom[select.value]=input.value;save()}}),button('Remove binding',()=>{delete custom[select.value];save()}));
        select.onchange();
    });
    const favorites=new Set(JSON.parse(localStorage.getItem('ink-favorites')||'[]'));
    let recent=JSON.parse(localStorage.getItem('ink-recent')||'[]');
    async function run(c){
        recent=[c.name,...recent.filter(n=>n!==c.name)].slice(0,8);localStorage.setItem('ink-recent',JSON.stringify(recent));
        try{await c.fn()}catch(e){notify(e.message)}
    }
    function palette(mode='all'){
        const d=panel(mode==='favorites'?'Quick favorites':mode==='context'?'Canvas actions':'Commands');
        const input=node('input');input.placeholder='Search tools and actions…';input.type='search';input.ariaLabel='Search commands';
        const list=node('section',undefined,'studio-actions');d.append(input,list);
        let index=0,rows=[];
        function highlight(){
            [...list.children].forEach((r,n)=>r.classList.toggle('current',index===n));
            list.children[index]?.scrollIntoView({block:'nearest'});
        }
        function render(){
            list.replaceChildren();index=0;
            const q=input.value.trim().toLowerCase();
            const hasSelection=!!bounds(true);const score=c=>{
                const s=(c.name+' '+c.group).toLowerCase();
                let at=-1;
                for(const ch of q){at=s.indexOf(ch,at+1);if(at<0)return -1}
                return (q&&s.startsWith(q)?100:q&&s.includes(q)?60:0)+(favorites.has(c.name)?25:0)+(recent.includes(c.name)?10-recent.indexOf(c.name):0);
            };
            rows=commands.filter(c=>score(c)>=0 && (q||mode==='all'||(mode==='favorites'?favorites.has(c.name):
                (hasSelection?['Image','Transform','Ink','Layout','Edit','Elements','View']:['File','View','Select']).includes(c.group)))).sort((a,b)=>score(b)-score(a));
            for(const c of rows){
                const row=node('div',undefined,'studio-row');
                const action=button(c.name,()=>{d.close();run(c)});action.prepend(node('small',c.group));action.append(node('kbd',custom[c.name]||c.key||''));
                const star=button(favorites.has(c.name)?'★':'☆',()=>{
                    if(!favorites.delete(c.name))favorites.add(c.name);
                    localStorage.setItem('ink-favorites',JSON.stringify([...favorites]));render();input.focus();
                });star.title='Toggle favorite';row.append(action,star);list.append(row);
            }
            if(!rows.length)list.textContent=mode==='favorites'?'Search and star commands to pin them here.':'No matches';
            highlight();
        }
        input.oninput=render;input.onkeydown=e=>{
            if(!rows.length)return;
            if(e.key==='Enter'){e.preventDefault();d.close();run(rows[index]);return}
            if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();index=(index+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;highlight()}
        };
        render();input.focus();
    }
    $('commandsBtn').onclick=()=>palette();
    const find=$('findElement');
    function filter(){
        const q=find.value.toLowerCase();
        const byId=new Map(w.board.items.map(i=>[i.id,i]));
        for(const r of $('elementsBody').children){
            const i=byId.get(r.dataset.itemId);
            r.style.display=[r.textContent,i?.kind,i?.tags,i?.notes,i?.source].join(' ').toLowerCase().includes(q)?'':'none';
        }
    }
    find.oninput=filter;
    new MutationObserver(filter).observe($('elementsBody'),{childList:true});
    const map=node('canvas',undefined,'studio-map');map.width=360;map.height=220;map.hidden=true;
    document.body.append(map);let mapping;
    function mapDraw(){
        if(map.hidden)return;
        const g=map.getContext('2d'),vp=w.board.viewport;
        g.clearRect(0,0,360,220);
        const viewport={x:-vp.x/vp.zoom,y:-vp.y/vp.zoom,width:w.stageEl.clientWidth/vp.zoom,height:w.stageEl.clientHeight/vp.zoom};
        const b=w._computeBounds([bounds(false)||viewport,viewport]);
        const f=Math.min(340/b.width,200/b.height),x=180-(b.minX+b.width/2)*f,y=110-(b.minY+b.height/2)*f;
        mapping={x,y,f};
        for(const i of w.board.items)if(w.isEntityVisible(i)){
            g.fillStyle=w.selectedIds.has(i.id)?'#ffcf76':'#6d839d';g.fillRect(x+i.x*f,y+i.y*f,i.width*f,i.height*f);
        }
        g.strokeStyle='#92c5ff';g.lineWidth=3;g.strokeRect(x+viewport.x*f,y+viewport.y*f,viewport.width*f,viewport.height*f);
    }
    map.onclick=e=>{
        const r=map.getBoundingClientRect(),{x,y,f}=mapping,z=w.board.viewport.zoom;
        back.push({...w.board.viewport});forward=[];
        w._animateViewportTo({x:w.stageEl.clientWidth/2-(e.offsetX*360/r.width-x)/f*z,y:w.stageEl.clientHeight/2-(e.offsetY*220/r.height-y)/f*z,zoom:z});
    };
    w.onMapDraw=mapDraw;
    const blocked=()=>document.querySelector('dialog[open],.modal:not(.hidden)');
    window.addEventListener('pointerdown',e=>{
        if(history.busy){e.stopImmediatePropagation();return}
        if(!blocked())history.capture(w);
        const mode=e.target.closest('[data-transform]')?.dataset.transform;
        if(mode){e.preventDefault();e.stopImmediatePropagation();t.modal(mode,e)}
    },true);
    w.stageEl.addEventListener('pointermove',e=>mouse={clientX:e.clientX,clientY:e.clientY});
    w.stageEl.addEventListener('contextmenu',e=>{
        if(e.target.closest('textarea,input,video'))return;
        e.preventDefault();const id=e.target.closest('[data-entity]')?.dataset.id;
        if(id&&!w.selectedIds.has(id))w.selectEntityById(id);
        palette('context');
    });
    window.addEventListener('keydown',e=>{
        if(blocked()||shortcuts._isTypingTarget(e.target))return;
        if(history.busy||w.dragState||w.ink.activeStroke){e.stopImmediatePropagation();return}
        history.capture(w);
        const key=shortcuts._comboFromEvent(e);
        let fn=key==='f3'?()=>palette():key==='q'?()=>palette('favorites'):null;
        if(e.code==='NumpadDecimal')fn=()=>frame(true);
        if(blender&&['g','r','s'].includes(key))fn=()=>t.modal({g:'move',r:'rotate',s:'scale'}[key],mouse);
        const cmd=commands.find(c=>custom[c.name]===key)||commands.find(c=>!c.original&&c.key?.toLowerCase().replace('+left','+arrowleft').replace('+right','+arrowright')===key);
        if(cmd)fn=()=>run(cmd);
        if(fn){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)fn()}
    },true);
    w.onHistoryRestore=()=>{$('commandsBtn').textContent='Commands　F3'};
    w.ink.onLasso=poly=>{
        w.selectedIds.clear();w.selectedGroupIds.clear();
        for(const i of w.board.items)if(!i.locked&&w.isEntityVisible(i)&&w.ink._pointInPolygon({x:i.x+i.width/2,y:i.y+i.height/2},poly))w.selectedIds.add(i.id);
        redraw();
    };
    function boardChanged(){previous=null;back=[];forward=[];find.value='';filter();mapDraw();$('commandsBtn').textContent='Commands　F3'}
    return {...t,boardChanged};
}
