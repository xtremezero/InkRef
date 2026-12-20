export function rotate(p,c,degrees){
    const a=degrees*Math.PI/180, x=p.x-c.x,y=p.y-c.y;
    return {x:c.x+x*Math.cos(a)-y*Math.sin(a),y:c.y+x*Math.sin(a)+y*Math.cos(a)};
}
export const center=i=>({x:i.x+i.width/2,y:i.y+i.height/2});
export function outer(i){
    if(!i.rotation)return i;
    const a=i.rotation*Math.PI/180, c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
    const width=i.width*c+i.height*s,height=i.height*c+i.width*s;
    return {x:center(i).x-width/2,y:center(i).y-height/2,width,height};
}
export const points=s=>s.tool==='shape'?[s.start,s.end]:s.points||[];
export function toWorld(i,p){
    return rotate({x:i.x+p.u*i.width,y:i.y+p.v*i.height},center(i),i.rotation||0);
}
export function toLocal(i,p){
    const q=rotate(p,center(i),-(i.rotation||0));
    return {u:(q.x-i.x)/i.width,v:(q.y-i.y)/i.height};
}
export function detach(s,i){
    for(const p of points(s)){
        Object.assign(p,toWorld(i,p));delete p.u;delete p.v;
    }
    s.size*=i.width/(s.anchor.refWidth||i.width);
    delete s.anchor;
}
export function attach(s,i){
    for(const p of points(s))Object.assign(p,toLocal(i,p));
    s.anchor={assetId:i.id,refWidth:i.width,still:true};
}
export function transform(items,strokes,board,pivot,{dx=0,dy=0,angle=0,scale=1}){
    const map=p=>rotate({x:pivot.x+(p.x-pivot.x)*scale+dx,y:pivot.y+(p.y-pivot.y)*scale+dy},pivot,angle);
    for(const i of items){
        const c=map(center(i));
        i.width*=scale;i.height*=scale;
        i.x=c.x-i.width/2;i.y=c.y-i.height/2;
        i.rotation=((i.rotation||0)+angle)%360;
    }
    for(const s of strokes){
        const a=s.anchor && board.items.find(i=>i.id===s.anchor.assetId);
        if(a && items.includes(a))continue;
        s.size*=scale;
        for(const p of points(s))Object.assign(p,a?toLocal(a,map(toWorld(a,p))):map(p));
    }
}
export function arrange(list,mode,gap,cols,normalize){
    const first=list[0];
    const left=Math.min(...list.map(i=>i.x)),top=Math.min(...list.map(i=>i.y));
    if(normalize!=='none')for(const i of list){
        const size=j=>normalize==='area'?Math.sqrt(j.width*j.height):j[normalize];
        const f=size(first)/size(i);i.width*=f;i.height*=f;
    }
    if(mode==='row')cols=list.length;
    if(mode==='column')cols=1;
    if(mode==='circle'){
        const r=(Math.max(...list.map(i=>Math.hypot(i.width,i.height)))+gap)/(2*Math.sin(Math.PI/list.length));
        list.forEach((i,n)=>{const a=n*Math.PI*2/list.length;i.x=left+r*(1+Math.cos(a))-i.width/2;i.y=top+r*(1+Math.sin(a))-i.height/2});
        return;
    }
    const cell=Math.max(...list.map(i=>i.width))+gap;
    const heights=Array(cols).fill(top);
    let y=top,x=left,bottom=top;
    list.forEach((i,n)=>{
        if(mode==='masonry'){
            const col=heights.indexOf(Math.min(...heights));
            i.x=left+col*cell;i.y=heights[col];heights[col]+=i.height+gap;
        }else{
            if(n%cols===0){x=left;y=bottom}
            i.x=x;i.y=y;
            x+=mode==='grid'?cell:i.width+gap;
            bottom=Math.max(bottom,y+i.height+gap);
        }
    });
}
export function align(list,axis,fraction){
    const size=axis==='x'?'width':'height';
    const lo=Math.min(...list.map(i=>i[axis])),hi=Math.max(...list.map(i=>i[axis]+i[size]));
    if(fraction===null){
        const gap=(hi-lo-list.reduce((s,i)=>s+i[size],0))/(list.length-1);
        let pos=lo;
        for(const i of [...list].sort((a,b)=>a[axis]-b[axis])){i[axis]=pos;pos+=i[size]+gap}
    }else for(const i of list)i[axis]=lo+(hi-lo-i[size])*fraction;
}
export function effects(i){
    const a=i.adjust;
    return a?'brightness('+a.brightness+'%) contrast('+a.contrast+'%) saturate('+a.saturation+'%) hue-rotate('+a.hue+'deg) blur('+a.blur+'px)':'';
}
