import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {exportBoardRegionToCanvas} from '../src/media/exporter.js';
import {SpatialWorkspace} from '../src/canvas/spatialWorkspace.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('toolbar keeps its row and reserves the same selection width',()=>{
    const css=read('styles.css');
    assert.match(css,/\.contextbar\s*\{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto/);
    assert.match(css,/#selCountLabel\s*\{[^}]*width: 58px/);
    assert.match(read('index.html'),/<fieldset id="selectionBar"[^>]*disabled>/);
    assert.doesNotMatch(read('src/app.js'),/selectionBar\.classList\.toggle/);
});
test('outside pointer ends editing even if canvas blocks browser focus',()=>{
    const w=Object.create(SpatialWorkspace.prototype);
    let blurs=0;
    const editor={classList:{contains:n=>n==='text-label-editor'},contains:t=>t===editor,blur(){blurs++}};
    w.stageEl={contains:t=>t===editor};
    globalThis.document={activeElement:editor};
    w._finishOutsideTextEdit(editor);assert.equal(blurs,0);
    w._finishOutsideTextEdit(w.stageEl);assert.equal(blurs,1);
});
test('raster reference frames have no opaque layer or shadow',()=>{
    const css=read('styles.css');
    assert.match(css,/\.canvas-item\.image-reference\s*\{[^}]*background: transparent;[^}]*box-shadow: none/);
    assert.match(read('src/canvas/spatialWorkspace.js'),/item.kind === 'image'\) el.classList.add\('image-reference'\)/);
});
test('PNG round trip preserves empty, translucent, and opaque pixels',async t=>{
    let mod;
    try{mod=createRequire(import.meta.url)('@napi-rs/canvas')}catch{return t.skip('Install @napi-rs/canvas for pixel checks')}
    const {createCanvas,loadImage}=mod;
    globalThis.document={createElement:()=>createCanvas(3,1)};
    globalThis.createImageBitmap=async blob=>{
        const img=await loadImage(Buffer.from(await blob.arrayBuffer()));
        img.close=()=>{};return img;
    };
    const src=createCanvas(3,1),g=src.getContext('2d');
    g.fillStyle='#ff000080';g.fillRect(1,0,1,1);g.fillStyle='blue';g.fillRect(2,0,1,1);
    const storage={getBlobRecord:async()=>({mime:'image/png',bytes:src.toBuffer('image/png')})};
    const region={x:0,y:0,width:3,height:1};
    const board={items:[{...region,kind:'image',blobHash:'ref'}],strokes:[]};
    for(const [background,expected] of [[undefined,[0,128,255]],['#141414',[255,255,255]]]){
        const out=await exportBoardRegionToCanvas({board,storage,region,scale:1,background});
        const check=createCanvas(3,1).getContext('2d');
        check.drawImage(await loadImage(out.toBuffer('image/png')),0,0);
        assert.deepEqual([...check.getImageData(0,0,3,1).data].filter((_,i)=>i%4===3),expected);
    }
});
