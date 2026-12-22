import {arrange,center,transform} from '../core/geometry.js';
import {exportBoardRegionToCanvas} from '../media/exporter.js';

export function node(tag,text,cls){
    const el=document.createElement(tag);
    if(text!==undefined)el.textContent=text;
    if(cls)el.className=cls;
    return el;
}
export function button(name,fn){
    const b=node('button',name);b.onclick=fn;return b;
}
export function panel(title){
    const d=node('dialog',undefined,'studio-dialog');
    const head=node('header',title);
    const close=button('×',()=>d.close());close.ariaLabel='Close';
    head.append(close);d.append(head);
    document.body.append(d);d.addEventListener('close',()=>d.remove());
    d.showModal();return d;
}
function fields(d,spec,update){
    const values={};
    const form=node('section',undefined,'studio-fields');
    for(const [key,label,initial,options,min,max,step] of spec){
        const wrap=node('label',label);
        const select=Array.isArray(options);
        const input=node(select?'select':'input');
        if(select)for(const v of options)input.add(new Option(v,v));
        else Object.assign(input,{type:options||'number',min:min??0,max:max??10000,step:step||1});
        input.value=initial;
        const read=()=>{values[key]=select?input.value:Math.min(input.max,Math.max(input.min,+input.value))};
        read();input.oninput=()=>{read();update(values)};
        input.onchange=()=>input.value=values[key];
        wrap.append(input);form.append(wrap);
    }
    d.append(form);return values;
}
function finish(d,apply,cancel,name='Apply'){
    const foot=node('footer'),ok=button(name,()=>{
        if(apply()===false)return;
        d.close('apply');
    });
    ok.className='accept';
    foot.append(button('Cancel',()=>d.close()),ok);d.append(foot);
    d.onclose=()=>{if(d.returnValue!=='apply')cancel?.()};
}
export function tools({w,notify,storage,items,strokes,redraw,commit,bounds,flush}){
    const images=()=>items().filter(i=>i.kind==='image');
    function preview(targets){
        flush().catch(()=>{});
        cancelAnimationFrame(w.animFrame);
        const orig=structuredClone(targets);
        return ()=>targets.forEach((i,n)=>{
            for(const k of Object.keys(i))if(!(k in orig[n]))delete i[k];
            Object.assign(i,structuredClone(orig[n]));
        });
    }
    function layout(){
        const list=items();
        if(list.length<2)return notify('Select at least two unlocked items');
        const d=panel('Arrange · '+list.length+' items'),reset=preview(list);
        d.classList.add('side');
        const last=JSON.parse(localStorage.getItem('ink-layout')||'{}');
        const update=v=>{
            reset();
            const sorted=[...list];
            if(v.order==='name')sorted.sort((a,b)=>(a.name||'').localeCompare(b.name||''));
            if(v.order==='aspect')sorted.sort((a,b)=>a.width/a.height-b.width/b.height);
            if(v.order==='size')sorted.sort((a,b)=>b.width*b.height-a.width*a.height);
            arrange(sorted,v.mode,v.gap,Math.round(v.columns),v.normalize);
            redraw();
        };
        const v=fields(d,[
            ['mode','Layout',last.mode||'pack',['pack','grid','masonry','row','column','circle']],
            ['normalize','Match first',last.normalize||'none',['none','width','height','area']],
            ['order','Sort by',last.order||'selection',['selection','name','aspect','size']],
            ['columns','Columns',Math.min(last.columns||Math.ceil(Math.sqrt(list.length)),list.length),null,1,list.length],
            ['gap','Gap (px)',last.gap??24,null,0,2000]
        ],update);
        update(v);finish(d,()=>{localStorage.setItem('ink-layout',JSON.stringify(v));commit('Arrange · '+v.mode)},()=>{reset();redraw()});
    }
    function adjust(){
        const list=images();
        if(!list.length)return notify('Select an unlocked image');
        const reset=preview(list), d=panel('Image adjustments');d.classList.add('side');
        const a=list[0].adjust||{};
        const update=({opacity,...adjust})=>{
            for(const i of list)Object.assign(i,{adjust,opacity:opacity/100});redraw();
        };
        const v=fields(d,[['brightness','Brightness',a.brightness??100,'range',0,250],
            ['contrast','Contrast',a.contrast??100,'range',0,250],['saturation','Saturation',a.saturation??100,'range',0,300],
            ['hue','Hue',a.hue||0,'range',-180,180],['blur','Blur',a.blur||0,'range',0,20,.25],
            ['opacity','Opacity',(list[0].opacity??1)*100,'range',0,100]],update);
        finish(d,()=>{update(v);commit('Adjust images')},()=>{reset();redraw()});
    }
    function crop(){
        const list=images(),i=list[0],src=w.itemDomPool.get(i?.id)?.querySelector('.crop-viewport img');
        if(!src)return notify('Select an unlocked image');
        const d=panel('Crop · '+list.length+' image(s)');
        const area=node('div',undefined,'studio-crop'),img=node('img'),box=node('div');
        img.src=src.src;
        area.append(img,box);d.append(area);
        let c={...i.crop||{x:0,y:0,w:1,h:1}};
        function draw(){
            Object.assign(box.style,{left:c.x*100+'%',top:c.y*100+'%',width:c.w*100+'%',height:c.h*100+'%'});
        }
        for(const dir of ['nw','ne','sw','se','n','s','e','w']){
            const h=node('i');h.dataset.dir=dir;
            Object.assign(h.style,{left:dir.includes('w')?'0':dir.includes('e')?'100%':'50%',top:dir.includes('n')?'0':dir.includes('s')?'100%':'50%',cursor:dir+'-resize'});
            box.append(h);
        }
        const clamp=(x,l,r)=>Math.max(l,Math.min(r,x));
        box.onpointerdown=e=>{
            e.preventDefault();box.setPointerCapture(e.pointerId);
            const dir=e.target.dataset.dir,r=area.getBoundingClientRect(),{x,y,w,h}=c;
            box.onpointermove=m=>{
                const dx=(m.clientX-e.clientX)/r.width,dy=(m.clientY-e.clientY)/r.height;
                if(!dir)c={x:clamp(x+dx,0,1-w),y:clamp(y+dy,0,1-h),w,h};
                else{
                    const l=dir.includes('w')?clamp(x+dx,0,x+w-.02):x;
                    const t=dir.includes('n')?clamp(y+dy,0,y+h-.02):y;
                    c={x:l,y:t,w:(dir.includes('e')?clamp(x+w+dx,x+.02,1):x+w)-l,h:(dir.includes('s')?clamp(y+h+dy,y+.02,1):y+h)-t};
                }
                draw();
            };
            box.onlostpointercapture=()=>box.onpointermove=null;
        };
        draw();d.append(button('Full image',()=>{c={x:0,y:0,w:1,h:1};draw()}));
        finish(d,()=>{for(const item of list)item.crop={...c};commit('Crop images')});
    }
    function modal(mode,start){
        const list=items(),ink=strokes();
        if(!list.length&&!ink.length)return notify('Select unlocked objects first');
        const pivot=center(bounds(true)),reset=preview([...list,...ink]);
        const bar=node('div',undefined,'studio-hud');document.body.append(bar);
        const ac=new AbortController(),opts={capture:true,signal:ac.signal};
        const rect=w.stageEl.getBoundingClientRect(),vp=w.board.viewport;
        const px=rect.left+vp.x+pivot.x*vp.zoom,py=rect.top+vp.y+pivot.y*vp.zoom;
        const origin=start||{clientX:px+100,clientY:py};
        let axis='',entry='',cur=origin;
        function update(){
            reset();
            let v=entry?Number(entry):null;
            if(!Number.isFinite(v))v=null;
            const speed=cur.shiftKey?.1:1;
            let dx=(cur.clientX-origin.clientX)/vp.zoom*speed,dy=(cur.clientY-origin.clientY)/vp.zoom*speed;
            let args,label;
            if(mode==='move'){
                if(v!==null){dx=v;dy=v}
                if(cur.ctrlKey&&v===null){dx=Math.round(dx/10)*10;dy=Math.round(dy/10)*10}
                if(axis==='y')dx=0;else if(axis==='x'||v!==null)dy=0;
                args={dx,dy};label=dx.toFixed(1)+', '+dy.toFixed(1)+' px';
            }else if(mode==='rotate'){
                let angle=v??((Math.atan2(cur.clientY-py,cur.clientX-px)-Math.atan2(origin.clientY-py,origin.clientX-px))*180/Math.PI*speed);
                if(cur.ctrlKey&&v===null)angle=Math.round(angle/15)*15;
                args={angle};label=angle.toFixed(1)+'°';
            }else{
                let f=Math.hypot(cur.clientX-px,cur.clientY-py)/Math.max(1,Math.hypot(origin.clientX-px,origin.clientY-py));
                f=Math.min(100,Math.max(.01,v??(1+(f-1)*speed)));
                args={scale:f};label=f.toFixed(3)+'×';
            }
            transform(list,ink,w.board,pivot,args);
            redraw();
            bar.textContent=mode.toUpperCase()+' '+axis.toUpperCase()+'  ·  '+label+'  |  '+(entry||'Type a value')+(mode==='move'?'   X / Y':'')+'   Enter ✓   Esc ×';
        }
        function stop(ok){
            ac.abort();bar.remove();
            if(ok)commit(mode);else{reset();redraw()}
        }
        window.addEventListener('pointermove',e=>{cur=e;update()},opts);
        window.addEventListener(start?.target?'pointerup':'pointerdown',e=>{e.stopImmediatePropagation();e.preventDefault();stop(e.button===0)},opts);
        window.addEventListener('wheel',e=>{e.preventDefault();e.stopImmediatePropagation()},{...opts,passive:false});
        window.addEventListener('blur',()=>stop(false),opts);
        window.addEventListener('pointercancel',()=>stop(false),opts);
        window.addEventListener('keydown',e=>{
            e.preventDefault();e.stopImmediatePropagation();
            const k=e.key.toLowerCase();
            if(k==='escape'||k==='enter')return stop(k==='enter');
            if(mode==='move'&&['x','y'].includes(k))axis=k===axis?'':k;
            if(k==='backspace')entry=entry.slice(0,-1);
            if(/^[0-9.\-]$/.test(k)&&/^-?\d*\.?\d*$/.test(entry+k)&&entry.length<9)entry+=k;
            update();
        },opts);update();
    }
    function output(){
        const d=panel('Export image');
        const v=fields(d,[['scope','Region','selection',['selection','viewport','board']],['format','Format','png',['png','jpeg','webp']],['background','Background','transparent',['transparent','dark','white']],['scale','Scale',1,null,.1,4,.1],['layers','Content','all',['all','references','ink']]],()=>{});
        finish(d,async()=>{
            try{
                const vp=w.board.viewport,stage=w.stageEl;
                const region=v.scope==='viewport'?{x:-vp.x/vp.zoom,y:-vp.y/vp.zoom,width:stage.clientWidth/vp.zoom,height:stage.clientHeight/vp.zoom}:bounds(v.scope==='selection');
                if(!region || region.width*region.height*v.scale**2>40000000 || Math.max(region.width,region.height)*v.scale>16000)throw Error('Empty or oversized region. Select objects or reduce scale.');
                const board=structuredClone(w.board);
                for(const i of board.items)if(v.layers==='ink'||(v.scope==='selection'&&!w.selectedIds.has(i.id)))i.omitPaint=true;
                if(v.layers==='references')board.strokes=[];
                else if(v.scope==='selection')board.strokes=board.strokes.filter(s=>w.ink.selectedStrokeIds.has(s.id)||w.selectedIds.has(s.anchor?.assetId));
                const background=v.background==='white'?'#ffffff':
                    v.format==='jpeg'||v.background==='dark'?'#141414':null;
                const canvas=await exportBoardRegionToCanvas({board,storage,region,scale:v.scale,background});
                const blob=await new Promise(r=>canvas.toBlob(r,'image/'+v.format,.94));
                const a=node('a');a.href=URL.createObjectURL(blob);a.download=board.title+'.'+v.format;a.click();
                setTimeout(()=>URL.revokeObjectURL(a.href),3000);
            }catch(e){notify(e.message)}
        },null,'Export');
    }
    return {layout,adjust,crop,modal,output};
}
