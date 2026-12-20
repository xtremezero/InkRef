import {node,button,panel} from './tools.js';
import {rgbToHex} from '../media/imageProcessor.js';

export function referenceTools({w,storage,notify,items,commit,add,refresh,embedFiles}){
    const images=()=>w._getSelectedEntities().filter(i=>i.kind==='image'&&w.isEntityVisible(i));
    const image=i=>w.itemDomPool.get(i.id)?.querySelector('.crop-viewport img');
    const video=()=>{
        const v=w.getSelectedVideoView();
        if(!v)notify('Select a video first');
        return v;
    };
    const text=(d,label,value)=>{
        const input=node('input');input.value=value;input.ariaLabel=label;
        const wrap=node('label',label+' ');wrap.append(input);d.append(wrap);return input;
    };
    add('Study','Compare two references','',()=>{
        const [a,b]=images();
        if(!b)return notify('Select two images');
        const d=panel('Compare originals');d.classList.add('studio-wide');
        const wrap=node('div',undefined,'studio-compare');
        const x=node('img'),y=node('img');
        x.src=image(a).src;y.src=image(b).src;
        wrap.append(x,y);
        const mode=node('select');mode.ariaLabel='Comparison mode';
        for(const n of ['Side by side','Split','Onion skin','Difference','Blink'])mode.add(new Option(n,n));
        const slider=node('input');slider.type='range';slider.ariaLabel='Divider or opacity';slider.value=50;
        const zoom=node('input');zoom.type='range';zoom.min=1;zoom.max=5;zoom.step=.1;zoom.value=1;zoom.ariaLabel='Shared zoom';
        let timer;
        function update(){
            clearInterval(timer);
            const n=mode.selectedIndex;
            wrap.classList.toggle('pair',!n);
            for(const img of [x,y])img.style.transform='scale('+zoom.value+')';
            y.style.opacity=n===2?slider.value/100:1;
            y.style.mixBlendMode=n===3?'difference':'normal';
            y.style.clipPath=n===1?'inset(0 0 0 '+slider.value+'%)':'none';
            slider.disabled=![1,2].includes(n);
            if(n===4)timer=setInterval(()=>y.style.opacity=y.style.opacity==='1'?0:1,550);
        }
        mode.onchange=slider.oninput=zoom.oninput=update;
        const controls=node('div',undefined,'studio-row');controls.append(mode,slider,'Zoom',zoom);
        d.append(wrap,controls);d.onclose=()=>clearInterval(timer);update();
    });
    add('Study','Timed reference study','',()=>{
        const list=images();
        if(!list.length)return notify('Select reference images first');
        const seconds=Number(prompt('Seconds per image','60'));if(!Number.isFinite(seconds)||seconds<1)return;
        const d=panel('Study');d.classList.add('studio-wide');
        const img=node('img',undefined,'study-image'),line=node('div',undefined,'studio-row'),status=node('span');
        let index=0,remaining=seconds,paused=false,timer;
        const show=()=>{img.src=image(list[index]).src;status.textContent=(index+1)+' / '+list.length+'　'+remaining+' s'};
        const next=()=>{if(index+1>=list.length){d.close();return}index++;remaining=seconds;show()};
        const pause=button('Pause',()=>{paused=!paused;pause.textContent=paused?'Resume':'Pause'});
        line.append(status,pause,button('Next',next),button('Shuffle',()=>{
            for(let n=list.length-1;n>0;n--){const j=Math.floor(Math.random()*(n+1));[list[n],list[j]]=[list[j],list[n]]}
            index=0;remaining=seconds;show();
        }));
        d.append(img,line);show();
        timer=setInterval(()=>{if(!paused){remaining--;if(remaining<=0)next();else show()}},1000);
        d.onclose=()=>clearInterval(timer);
    });
    add('Color','Extract dominant palette','',async()=>{
        const i=images()[0];if(!i)return notify('Select an image');
        const img=image(i);await img.decode();
        const c=node('canvas');c.width=c.height=96;
        const g=c.getContext('2d');g.drawImage(img,0,0,96,96);
        const p=g.getImageData(0,0,96,96).data,bins=new Map();
        for(let n=0;n<p.length;n+=4){
            if(p[n+3]<128)continue;
            const key=(p[n]>>5)*64+(p[n+1]>>5)*8+(p[n+2]>>5);
            const b=bins.get(key)||[0,0,0,0];
            for(let k=0;k<3;k++)b[k]+=p[n+k];
            b[3]++;bins.set(key,b);
        }
        const colors=[...bins.values()].sort((a,b)=>b[3]-a[3]).slice(0,10).map(b=>rgbToHex(...b.slice(0,3).map(v=>Math.round(v/b[3]))));
        const d=panel('Palette · click to use for ink');
        for(const hex of colors){
            const b=button(hex,()=>{w.ink.color=hex;w.onColorSampled({hex});d.close()});
            b.style.borderLeft='80px solid '+hex;d.append(b);
        }
        d.append(button('Copy CSS variables',async()=>{
            await navigator.clipboard.writeText(colors.map((c,n)=>'--swatch-'+(n+1)+': '+c+';').join('\n'));d.close();notify('Copied colors');
        }));
    });
    add('Video','Set frame rate','',()=>{
        const v=video();if(!v)return;
        const fps=Number(prompt('Frames per second for stepping',v.fps));
        if(fps>=1&&fps<=240){v.item.fps=v.fps=fps;commit('Set frame rate')}
    });
    add('Video','Capture frame as image','',async()=>{
        const v=video();if(!v)return;
        const c=node('canvas');c.width=v.video.videoWidth;c.height=v.video.videoHeight;
        if(!c.width||v.video.readyState<2)return notify('Load and pause a frame first');
        c.getContext('2d').drawImage(v.video,0,0);
        const file=new File([await new Promise(r=>c.toBlob(r))],'Frame-'+v.getCurrentTime().toFixed(3)+'.png',{type:'image/png'});
        await embedFiles([file]);
    });
    add('Video','Video markers','',()=>{
        const v=video();if(!v)return;
        const d=panel('Video markers');
        for(const m of v.item.markers||[]){
            const row=node('div',undefined,'studio-row');
            row.append(button(m.time.toFixed(3)+'s · '+m.name,()=>{v.video.currentTime=m.time;d.close()}),
                button('Remove',()=>{v.item.markers=v.item.markers.filter(x=>x!==m);row.remove();commit('Remove marker')}));
            d.append(row);
        }
        d.append(button('+ Add at current time',()=>{
            const name=prompt('Marker name');if(!name)return;
            (v.item.markers||=[]).push({name,time:v.getCurrentTime()});commit('Add marker');d.close();
        }));
    });
    add('Ink','Brush settings and presets','',()=>{
        const d=panel('Brush presets'),ink=w.ink;
        const presets=JSON.parse(localStorage.getItem('ink-brushes')||'[]');
        function apply(b){
            ink.size=b.size;ink.color=b.color;ink.stabilize=b.stabilize;ink.pressureExponent=b.pressureExponent;
            document.getElementById('inkSizeSlider').value=b.size;document.getElementById('inkSizeVal').textContent=b.size+'px';
            document.getElementById('inkPopoverBtn').textContent=b.size+'px';
            w.onColorSampled({hex:b.color});d.close();
        }
        for(const p of presets)d.append(button(p.name,()=>apply(p)));
        const name=text(d,'Preset name',''),size=text(d,'Size',ink.size),color=text(d,'Color',ink.color);
        color.type='color';
        const smooth=text(d,'Stabilization (0–90)',ink.stabilize||0),pressure=text(d,'Pressure exponent (0.2–3)',ink.pressureExponent||1);
        d.append(button('Apply and save named preset',()=>{
            const b={size:+size.value,color:color.value,stabilize:+smooth.value,pressureExponent:+pressure.value,name:name.value.trim()};
            if(!(b.size>=1&&b.size<=200&&b.stabilize>=0&&b.stabilize<=90&&b.pressureExponent>=.2&&b.pressureExponent<=3))return;
            if(b.name)localStorage.setItem('ink-brushes',JSON.stringify([b,...presets.filter(p=>p.name!==b.name)].slice(0,20)));
            apply(b);
        }));
    });
    add('Text','Format selected labels','',()=>{
        const list=items().filter(i=>i.kind==='text');if(!list.length)return notify('Select text labels');
        const d=panel('Text style');
        const size=text(d,'Font size',list[0].fontSize||18),color=text(d,'Color',list[0].fontColor||'#e4e4e4');
        color.type='color';
        const font=node('select');font.ariaLabel='Font family';
        for(const f of ['system-ui','serif','monospace','cursive'])font.add(new Option(f,f));
        font.value=list[0].fontFamily||'system-ui';
        d.append(font,button('Apply',()=>{
            if(!(Number(size.value)>=6&&Number(size.value)<=300))return;
            for(const i of list)Object.assign(i,{fontSize:+size.value,fontColor:color.value,fontFamily:font.value});
            d.close();commit('Format labels');
        }));
    });
    add('Assets','Find duplicate references','',()=>{
        const seen=new Set(),duplicate=new Set();
        for(const i of w.board.items)if(i.blobHash){if(seen.has(i.blobHash))duplicate.add(i.blobHash);seen.add(i.blobHash)}
        w.clearSelection();
        for(const i of w.board.items)if(duplicate.has(i.blobHash)&&w.isEntityVisible(i))w.selectedIds.add(i.id);
        refresh();notify(duplicate.size+' repeated assets on board');
    });
    add('Assets','Edit reference metadata','',()=>{
        const i=items()[0];if(!i)return notify('Select a reference');
        const d=panel('Reference details'),name=text(d,'Name',i.name||''),tags=text(d,'Tags',i.tags||''),source=text(d,'Source',i.source||''),notes=text(d,'Notes',i.notes||'');
        d.append(button('Save',()=>{Object.assign(i,{name:name.value,tags:tags.value,source:source.value,notes:notes.value});d.close();commit('Edit reference details')}));
    });
    add('Assets','Import folder','',()=>{
        const input=node('input');input.type='file';input.multiple=true;input.webkitdirectory=true;
        input.onchange=()=>embedFiles([...input.files].filter(f=>/^(image\/|video\/|application\/pdf|text\/)/.test(f.type)));
        input.click();
    });
}
