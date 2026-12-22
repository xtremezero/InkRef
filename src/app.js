import {panel,node,button} from './ui/tools.js';
function choose(title,description,options){
    const d=panel(title);
    if(description)d.append(node('p',description));
    const list=node('section',undefined,'studio-choices');
    options.forEach((label,n)=>list.append(button(label,()=>d.close(String(n+1)))));
    d.append(list,button('Cancel',()=>d.close()));
    return new Promise(resolve=>d.onclose=()=>resolve(d.returnValue));
}
async function projectOperation(title,fn){
    const dialog=panel(title);dialog.querySelector('header button').remove();
    dialog.oncancel=e=>e.preventDefault();
    try{await flush();await fn()}
    catch(e){notify(title+' failed · '+e.message)}
    finally{dialog.close()}
}
import {EditHistory} from './core/history.js';
import {installStudio} from './ui/studio.js';
const history=new EditHistory();
let studio,dirty,writing,needsCheckpoint=false;
window.addEventListener('beforeunload',e=>{
    if(dirty){flush().catch(()=>{});e.preventDefault();e.returnValue=''}
});
async function flush(){
    clearTimeout(saveDebounce);
    if(!dirty)return writing;
    const b=dirty; dirty=null;
    const label=document.getElementById('saveState');
    const pending=writing=storage.saveBoard(b);
    try{
        await pending;
        if(pending===writing && !dirty)label.textContent='Saved locally';
    }catch(err){
        dirty ||= b;
        label.textContent='Save failed';
        notify('Save failed. Export a backup before leaving.');
        throw err;
    }
}
window.addEventListener('pagehide',()=>flush());
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});
async function recover(){
    await flush();
    const copies=await storage.recovery();
    if(!copies.length)return notify('No checkpoints yet');
    const choice=await choose('Restore workspace','The current workspace will be saved as a local checkpoint first.',copies.map(c=>c.label+' · '+new Date(c.date).toLocaleString()));
    const copy=copies[Number(choice)-1];
    if(!copy)return;
    await projectOperation('Restore',async()=>{
        await storage.checkpoint('Before restore');
        await storage.replace(copy.project,copy.boards);
        history.reset();await refreshWorkspaceUI();
    });
}
async function boardList(){
    await flush();
    const boards=await storage.getAllBoards();
    const n=await choose('Boards','Choose a board to open or switch to it.',boards.map(b=>b.title+' · '+b.items.length+' items'+(b.closed?' · Closed':'')));
    const board=boards[Number(n)-1];if(!board||board.id===workspace.board.id)return;
    board.closed=false;await storage.saveBoard(board);
    await storage.saveMeta('project',{...await storage.getMeta('project'),activeBoardId:board.id});
    await refreshWorkspaceUI();
}
import { strokeRect } from './core/groups.js';
import { WorkspaceStorage } from './core/storage.js';
import { ShortcutManager, renderShortcutsCheatSheet } from './core/shortcuts.js';
import { applyButtonIcons } from './ui/icons.js';
import { MenuBar } from './ui/menuBar.js';
import { StatusBar } from './ui/statusBar.js';
import { PropertiesPanel } from './ui/propertiesPanel.js';
import { ElementsPanel } from './ui/elementsPanel.js';
import { SpatialWorkspace } from './canvas/spatialWorkspace.js';
import { generateImageProxy } from './media/imageProcessor.js';
import { exportBoardRegionToCanvas, exportCanvasesToPdfBlob } from './media/exporter.js';
import { generateVideoPosterBlob } from './media/videoItemView.js';
import { ClipboardBridge } from './io/clipboardBridge.js';
import { EncryptedWebDavSync } from './sync/e2eeSync.js';

const storage = new WorkspaceStorage();
let workspace = null;
let statusBar = null;
let propertiesPanel = null;
let elementsPanel = null;
let saveDebounce = null;
let deferredInstallPrompt = null;

const els = {
    projectName: document.getElementById('projectNameInput'),
    offlineBadge: document.getElementById('offlineBadge'),
    installBtn: document.getElementById('installBtn'),
    fullscreenBtn: document.getElementById('fullscreenBtn'),
    embedInput: document.getElementById('embedInput'),
    addGroupBtn: document.getElementById('addGroupBtn'),
    autoArrangeBtn: document.getElementById('autoArrangeBtn'),
    slideshowBtn: document.getElementById('slideshowBtn'),
    pipBtn: document.getElementById('pipBtn'),
    saveBtn: document.getElementById('saveRefinkBtn'),
    loadInput: document.getElementById('loadRefinkInput'),
    shortcutsBtn: document.getElementById('shortcutsBtn'),
    toggleRulersBtn: document.getElementById('toggleRulersBtn'),
    toggleDockBtn: document.getElementById('toggleDockBtn'),
    newBtn: document.getElementById('newProjectBtn'),
    addBoardBtn: document.getElementById('addBoardBtn'),
    boardTabs: document.getElementById('boardTabs'),
    boardList: document.getElementById('boardList'),
    storageStats: document.getElementById('storageStats'),
    dropZone: document.getElementById('dropZone'),
    stage: document.getElementById('stage'),
    toast: document.getElementById('toast'),
    gridSelect: document.getElementById('gridSelect'),
    snapBtn: document.getElementById('snapBtn'),
    lockWindowBtn: document.getElementById('lockWindowBtn'),
    clickThroughBtn: document.getElementById('clickThroughBtn'),
    opacitySlider: document.getElementById('opacitySlider'),
    globalGrayBtn: document.getElementById('globalGrayBtn'),
    globalInvertBtn: document.getElementById('globalInvertBtn'),
    selectionBar: document.getElementById('selectionBar'),
    selCountLabel: document.getElementById('selCountLabel'),
    groupBtn: document.getElementById('groupBtn'),
    ungroupBtn: document.getElementById('ungroupBtn'),
    itemLockBtn: document.getElementById('itemLockBtn'),
    itemGrayBtn: document.getElementById('itemGrayBtn'),
    itemInvertBtn: document.getElementById('itemInvertBtn'),
    crop15Btn: document.getElementById('crop15Btn'),
    cropResetBtn: document.getElementById('cropResetBtn'),
    forwardBtn: document.getElementById('forwardBtn'),
    deleteBtn: document.getElementById('deleteBtn'),
    zoomOutBtn: document.getElementById('zoomOutBtn'),
    zoomReadout: document.getElementById('zoomReadout'),
    zoomInBtn: document.getElementById('zoomInBtn'),
    slideshowHud: document.getElementById('slideshowHud'),
    slidePrevBtn: document.getElementById('slidePrevBtn'),
    slidePlayBtn: document.getElementById('slidePlayBtn'),
    slideNextBtn: document.getElementById('slideNextBtn'),
    slideExitBtn: document.getElementById('slideExitBtn'),
    storageModal: document.getElementById('storageModal'),
    syncModal: document.getElementById('syncModal'),
    shortcutsModal: document.getElementById('shortcutsModal')
};

function notify(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(notify._t);
    notify._t = setTimeout(() => els.toast.classList.add('hidden'), 3000);
}

function confirmGroupDeletion(groups, count) {
    const dialog = document.getElementById('groupDeleteDialog');
    if (dialog.open) return Promise.resolve('cancel');
    document.getElementById('groupDeleteTitle').textContent = groups.length === 1
        ? `Delete "${groups[0].title}"?` : `Delete ${groups.length} groups?`;
    document.getElementById('groupDeleteMessage').textContent =
        `Delete the container only and keep its ${count} child element(s), or delete the container and every child (including ink and locked elements).`;
    return new Promise(resolve => {
        dialog.returnValue = 'cancel';
        dialog.addEventListener('close', () => resolve(dialog.returnValue), {once:true});
        dialog.showModal();
    });
}

function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1048576).toFixed(2)} MB`;
}

async function registerPWA() {
    if ('serviceWorker' in navigator) {
        try {
            await navigator.serviceWorker.register('./sw.js');
            updateConnectionBadge();
        } catch {
            els.offlineBadge.textContent = 'SW Unavailable';
        }
    }
    window.addEventListener('online', updateConnectionBadge);
    window.addEventListener('offline', updateConnectionBadge);

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        els.installBtn.classList.remove('hidden');
    });

    els.installBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        els.installBtn.classList.add('hidden');
    });

    if ('launchQueue' in window) {
        window.launchQueue.setConsumer(async (launchParams) => {
            if (!launchParams.files?.length) return;
            await handleLoadRefinkFile(await launchParams.files[0].getFile());
        });
    }
}

function updateConnectionBadge() {
    els.offlineBadge.textContent = navigator.onLine ? 'Offline Ready' : 'Offline';
    els.offlineBadge.className = navigator.onLine ? 'badge ok' : 'badge offline';
}

function syncSubbarUI() {
    if (!workspace?.board) return;
    const s = workspace.getSettings();
    const zoom = workspace.board.viewport?.zoom || 1;

    els.gridSelect.value = s.gridType;
    els.snapBtn.classList.toggle('active', s.snapEnabled);
    els.lockWindowBtn.classList.toggle('active', s.windowLocked);
    els.clickThroughBtn.classList.toggle('active', s.clickThroughRefs);
    els.opacitySlider.value = String(s.refOpacity ?? 1);
    els.globalGrayBtn.classList.toggle('active', s.globalGrayscale);
    els.globalInvertBtn.classList.toggle('active', s.globalInvert);
    els.toggleRulersBtn.classList.toggle('active', s.showRulers !== false);
    document.getElementById('invertInkBtn')?.classList.toggle('active', Boolean(s.invertInk));

    els.zoomReadout.textContent = `${Math.round(zoom * 100)}%`;
    statusBar?.setZoom(zoom);
}

async function refreshSidebarStats(summary) {
    const { boards, blobCount, totalBlobBytes } = summary||await storage.getProjectSummary();
    els.storageStats.innerHTML = `
    <span>${boards.length} board(s)</span>
    <span>${blobCount} blob(s)</span>
    <span>${formatBytes(totalBlobBytes)}</span>
  `;
}

async function refreshWorkspaceUI() {
    await flush();
    const { project, boards,blobCount,totalBlobBytes } = await storage.getProjectSummary();
    els.projectName.value = project.name;

    els.boardTabs.innerHTML = '';
    els.boardList.innerHTML = '';

    for (const board of boards) {
        const isActive = board.id === project.activeBoardId;

        if(board.closed && !isActive)continue;
        const tab = document.createElement('div');
        tab.className = `doc-tab ${isActive ? 'active' : ''}`;
        const titleSpan = document.createElement('span');
        titleSpan.textContent = board.title;
        tab.appendChild(titleSpan);

        tab.onclick = async () => {
            if (isActive) return;
            await storage.saveMeta('project', { ...await storage.getMeta('project'), activeBoardId: board.id });
            await refreshWorkspaceUI();
        };
        tab.ondblclick = async () => {
            const nextName = prompt('Rename board:', board.title);
            if (nextName && nextName.trim()) {
                await flush();
                const latest=await storage.getBoard(board.id);
                latest.title=nextName.trim();await storage.saveBoard(latest);
                await refreshWorkspaceUI();
            }
        };

        const remaining=boards.filter(b=>b.id!==board.id && !b.closed);
        tab.oncontextmenu=async e=>{
            e.preventDefault();
            const action=await choose(board.title,'',['Duplicate','Rename','Delete with checkpoint']);
            if(action==='2')return tab.ondblclick();
            if(!['1','3'].includes(action))return;
            await flush();
            const latest=await storage.getBoard(board.id);
            const meta=await storage.getMeta('project');
            if(action==='1'){
                latest.id=crypto.randomUUID();latest.title+=' copy';await storage.saveBoard(latest);meta.activeBoardId=latest.id;
            }else{
                if(!remaining.length)return notify('Open another board before deleting this one');
                if(!confirm('Delete '+board.title+'? A recovery checkpoint will be saved.'))return;
                await storage.checkpoint('Before deleting '+board.title);
                const tx=storage.db.transaction(['boards','meta'],'readwrite');
                tx.objectStore('boards').delete(board.id);
                if(isActive)meta.activeBoardId=remaining[0].id;
                tx.objectStore('meta').put(meta);
                await new Promise((res,rej)=>{tx.oncomplete=res;tx.onabort=rej});
            }
            await storage.saveMeta('project',meta);await refreshWorkspaceUI();
        };
        if (remaining.length) {
            const closeBtn=document.createElement('button');
            closeBtn.className='doc-tab-close';closeBtn.textContent='×';closeBtn.title='Close board · reopen in Boards';
            closeBtn.onclick=async e=>{
                e.stopPropagation();await flush();
                await storage.saveBoard({...await storage.getBoard(board.id),closed:true});
                if(isActive)await storage.saveMeta('project',{...await storage.getMeta('project'),activeBoardId:remaining[0].id});
                await refreshWorkspaceUI();
            };
            tab.appendChild(closeBtn);
        }
        els.boardTabs.appendChild(tab);

        const btn = document.createElement('button');
        btn.className = `board-btn ${isActive ? 'active' : ''}`;
        btn.textContent = `${board.title} (${board.items.length})`;
        btn.onclick = async () => {
            await storage.saveMeta('project', { ...await storage.getMeta('project'), activeBoardId: board.id });
            await refreshWorkspaceUI();
        };
        els.boardList.appendChild(btn);
    }

    await refreshSidebarStats({boards,blobCount,totalBlobBytes});

    const activeBoard = boards.find((b) => b.id === project.activeBoardId) || boards[0];
    const boardLoad = workspace.setBoard(activeBoard);
    // Populate the Elements panel immediately; don't wait for canvas media decoding.
    elementsPanel?.render();
    await boardLoad;
    history.start(workspace);studio?.boardChanged();
    syncSubbarUI();
    propertiesPanel?.render(true);
    await elementsPanel?.render();
}

async function embedFiles(fileList, targetPoint = null) {
    let dedupCount = 0;
    const newItems = [];

    const originalBoard=workspace.board;
    const failures=[];
    for (const file of fileList) {
        try {
        if(fileList.length>1)notify('Reading '+(newItems.length+failures.length+1)+' / '+fileList.length);
        if(/\.(txt|md)$/i.test(file.name)){
            newItems.push({id:crypto.randomUUID(),kind:'text',name:file.name,text:await file.text(),width:380,height:240,x:0,y:0});
            continue;
        }
        if (file.name.toLowerCase().endsWith('.refink')) {
            await handleLoadRefinkFile(file);
            return;
        }

        const info = await storage.putBlobFromFile(file);
        if (info.deduplicated) dedupCount++;

        const kind = info.mime.startsWith('video/')
            ? 'video'
            : info.mime === 'application/pdf' ? 'pdf' : 'image';

        let naturalWidth,naturalHeight;
        let proxyHash = null;
        let posterHash = null;

        if (kind === 'image') {
            const proxyRes = await generateImageProxy(file, 1600);
            naturalWidth=proxyRes?.naturalWidth;naturalHeight=proxyRes?.naturalHeight;
            if (proxyRes?.proxyBlob) {
                const proxyInfo = await storage.putBlobFromFile(proxyRes.proxyBlob, `proxy_${info.name}.webp`);
                proxyHash = proxyInfo.hash;
            }
        } else if (kind === 'video') {
            const posterBlob = await generateVideoPosterBlob(file, 640);
            if (posterBlob) {
                const posterInfo = await storage.putBlobFromFile(posterBlob, `poster_${info.name}.webp`);
                posterHash = posterInfo.hash;
            }
        }

        newItems.push({
            id: crypto.randomUUID(),
            kind,
            name: info.name,
            blobHash: info.hash,
            proxyHash,
            posterHash,
            mime: info.mime,
            crop: { x: 0, y: 0, w: 1, h: 1 },
            x: 0,
            y: 0,
            width: kind === 'pdf' ? 420 : 340,
            naturalWidth,naturalHeight,
            height: kind === 'pdf' ? 540 : naturalWidth?Math.max(1,Math.round(340*naturalHeight/naturalWidth)):250,
            rotation: 0,
            opacity: 1,
            grayscale: false,
            invert: false,
            locked: false
        });
        }catch(err){failures.push(file.name)}
    }
    if(workspace.board!==originalBoard)return notify('Board changed during import. Retry on the intended board.');
    if(!newItems.length)return notify('No supported files imported');
    await workspace.addEmbeddedItems(newItems, targetPoint);
    await refreshSidebarStats();
    await elementsPanel?.render();
    if(failures.length)return notify('Skipped '+failures.length+' files · '+failures[0]);
    notify(dedupCount ? `Embedded ${newItems.length} (${dedupCount} deduplicated)` : `Embedded ${newItems.length} item(s)`);
}

async function handleSaveRefink() {
    const liveBoard=structuredClone(workspace.board);
    await flush().catch(()=>{});
    const project = await storage.getMeta('project');
    const safeName = (project.name || 'workspace').replace(/[^a-z0-9-_]+/gi, '_');
    const bundleBlob = await storage.exportRefinkBundle(liveBoard);

    if ('showSaveFilePicker' in window) {
        try {
            const handle = await window.showSaveFilePicker({
                suggestedName: `${safeName}.refink`,
                types: [{ description: 'RefInk Bundle', accept: { 'application/vnd.refink.bundle+zip': ['.refink'] } }]
            });
            const w = await handle.createWritable();
            await w.write(bundleBlob);
            await w.close();
            notify(`Saved ${safeName}.refink (${formatBytes(bundleBlob.size)})`);
            return;
        } catch (err) {
            if (err.name === 'AbortError') return;
        }
    }

    const url = URL.createObjectURL(bundleBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.refink`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    notify(`Downloaded ${safeName}.refink (${formatBytes(bundleBlob.size)})`);
}

async function handleLoadRefinkFile(file) {
    const choice=await choose('Open '+file.name,'A local checkpoint will be saved first.',['Merge as new boards','Replace workspace']);
    if(!['1','2'].includes(choice))return;
    await projectOperation('Import',async()=>{
        await storage.importRefinkBundle(file,choice==='1');
        history.reset();
        await refreshWorkspaceUI();
        notify('Loaded '+file.name);
    });
}

async function openFloatingPiP() {
    if (!('documentPictureInPicture' in window)) {
        notify('Always-on-Top Document PiP requires Chrome/Edge desktop. Use Lock (F) here.');
        return;
    }
    try {
        const pipWin = await window.documentPictureInPicture.requestWindow({ width: 460, height: 340 });
        const style = pipWin.document.createElement('style');
        style.textContent = `
      body { margin: 0; background: #141414; color: #e4e4e4; font-family: system-ui; display: flex; flex-direction: column; height: 100vh; }
      header { display:flex; gap:6px; align-items:center; padding:6px 10px; background:#1e1e1e; font-size:12px; border-bottom:1px solid #2e2e2e; }
      .grid { flex:1; overflow:auto; padding:8px; display:grid; grid-template-columns:repeat(auto-fill,minmax(140px,1fr)); gap:8px; }
      img, video { width:100%; height:130px; object-fit:contain; } video { background:#0c0c0c; }
    `;
        pipWin.document.head.appendChild(style);

        const header = pipWin.document.createElement('header');
        header.innerHTML = `<strong>RefInk Floating</strong><span style="margin-left:auto">Always-on-Top</span>`;
        const grid = pipWin.document.createElement('div');
        grid.className = 'grid';

        for (const item of workspace.selectedIds.size?workspace._getSelectedEntities():workspace.board.items) {
            if(!workspace.isEntityVisible(item))continue;
            if (item.kind !== 'image' && item.kind !== 'video') continue;
            const rec = await storage.getBlobRecord(item.blobHash);
            if (!rec) continue;
            const url = URL.createObjectURL(new Blob([rec.bytes], { type: rec.mime }));
            const el = pipWin.document.createElement(item.kind === 'video' ? 'video' : 'img');
            el.src = url;
            pipWin.addEventListener('pagehide',()=>URL.revokeObjectURL(url),{once:true});
            if (item.kind === 'video') { el.controls = true; el.muted = true; }
            grid.appendChild(el);
        }
        pipWin.document.body.append(header, grid);
    } catch (err) {
        notify(`Could not open Floating PiP: ${err.message}`);
    }
}

async function boot() {
    applyButtonIcons();
    const strip = els.selectionBar.parentElement;
    strip?.addEventListener('wheel', event => {
        if (event.ctrlKey || event.metaKey || event.deltaX || strip.scrollWidth <= strip.clientWidth) return;
        strip.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : 1);
        event.preventDefault();
    }, { passive: false });
    await registerPWA();
    await storage.init();

    statusBar = new StatusBar(document.getElementById('statusBar'));

    workspace = new SpatialWorkspace({
        stageEl: els.stage,
        storage,
        onBoardChange: (board,reason) => {
            syncSubbarUI();
            propertiesPanel?.render(false);
            if (!workspace.dragState && reason!=='viewport') elementsPanel?.render();
            clearTimeout(saveDebounce);
            dirty=board;
            document.getElementById('saveState').textContent='Saving…';
            if(!workspace.dragState&&!workspace.ink.activeStroke){
                const name=workspace.editName;workspace.editName=null;
                if(reason!=='viewport')needsCheckpoint=true;
                if(reason!=='viewport')queueMicrotask(()=>{if(board===workspace.board && !history.busy)history.commit(workspace,name||reason)});
                saveDebounce=setTimeout(()=>flush().catch(()=>{}),180);
            }
        },
        onSelectionChange: (selectedItems, strokeCount = 0) => {
            const groupCount = workspace.selectedGroupIds?.size || 0;
            const total = selectedItems.length + strokeCount + groupCount;
            els.selectionBar.disabled = total === 0;
            const parts = [];
            if (groupCount) parts.push(`${groupCount}g`);
            if (selectedItems.length) parts.push(`${selectedItems.length}i`);
            if (strokeCount) parts.push(`${strokeCount}s`);
            els.selCountLabel.textContent = parts.join('+') || '0';
            els.selCountLabel.title = els.selCountLabel.textContent;

            statusBar.setSelection(selectedItems.length, strokeCount);
            propertiesPanel?.render(true);
            elementsPanel?.render();
        },
        onNotify: notify,
        onConfirmGroupDelete: confirmGroupDeletion
    });

    propertiesPanel = new PropertiesPanel({
        headerTitleEl: document.getElementById('propItemBar'),
        bodyEl: document.getElementById('propertiesBody'),
        workspace,
        onAction: () => elementsPanel.render()
    });

    elementsPanel = new ElementsPanel({
        bodyEl: document.getElementById('elementsBody'),
        workspace,
        onMutate: () => propertiesPanel.render(true)
    });

    workspace.onCursorMove = (pt) => statusBar.setCursor(pt.x, pt.y);
    workspace.onColorSampled = (sample) => {
        document.getElementById('inkColorInput').value = sample.hex;
        statusBar.setTool(workspace.ink.tool);
    };

    await refreshWorkspaceUI();

    // Elements footer quick-actions
    const addTextBtn = document.getElementById('addTextBtn');
    document.getElementById('elementAddGroupBtn').onclick = () => els.addGroupBtn.click();
    document.getElementById('elementAddTextBtn').onclick = () => addTextBtn.click();
    document.getElementById('elementGroupBtn').onclick = () => els.groupBtn.click();
    document.getElementById('elementFwdBtn').onclick = () => { workspace.bringForward(); elementsPanel.render(); };
    document.getElementById('elementBackBtn').onclick = () => { workspace.sendBackward(); elementsPanel.render(); };
    document.getElementById('elementDelBtn').onclick = () => els.deleteBtn.click();

    // Zoom, Rulers & Dock controls
    const zoomBy = (factor) => {
        const vp = workspace.board.viewport;
        const rect = els.stage.getBoundingClientRect();
        const cx = rect.width / 2, cy = rect.height / 2;
        const nextZoom = Math.min(8, Math.max(0.1, vp.zoom * factor));
        vp.x = cx - (cx - vp.x) * (nextZoom / vp.zoom);
        vp.y = cy - (cy - vp.y) * (nextZoom / vp.zoom);
        vp.zoom = nextZoom;
        workspace._applyViewport();
        workspace._emitChange();
    };
    els.zoomOutBtn.addEventListener('click', () => zoomBy(0.8));
    els.zoomInBtn.addEventListener('click', () => zoomBy(1.25));
    els.zoomReadout.addEventListener('click', () => {
        workspace._animateViewportTo({ x: 80, y: 80, zoom: 1 });
    });

    els.toggleRulersBtn.addEventListener('click', () => {
        workspace.toggleSetting('showRulers');
        syncSubbarUI();
        propertiesPanel.render(true);
    });

    els.toggleDockBtn.addEventListener('click', () => {
        if (window.innerWidth <= 820) {
            const open = els.dropZone.classList.toggle('dock-mobile-open');
            els.toggleDockBtn.classList.toggle('active', open);
        } else {
            const collapsed = els.dropZone.classList.toggle('dock-collapsed');
            els.toggleDockBtn.classList.toggle('active', !collapsed);
        }
        workspace._applyViewport();
    });

    els.fullscreenBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
        else document.exitFullscreen?.();
    });

    // Topbar & Board bindings
    els.projectName.addEventListener('change', async () => {
        const p = await storage.getMeta('project');
        await storage.saveMeta('project', { ...p, name: els.projectName.value.trim() || 'Untitled RefInk' });
        notify('Project renamed');
    });

    els.embedInput.addEventListener('change', async (e) => {
        if (e.target.files?.length) await embedFiles(e.target.files);
        e.target.value = '';
    });

    els.addGroupBtn.addEventListener('click', () => workspace.addGroup());
    els.autoArrangeBtn.addEventListener('click', () => workspace.autoArrange());
    els.pipBtn.addEventListener('click', openFloatingPiP);
    els.saveBtn.addEventListener('click',()=>handleSaveRefink().catch(e=>notify('Export failed · '+e.message)));
    els.loadInput.addEventListener('change', async (e) => {
        if (e.target.files?.[0]) await handleLoadRefinkFile(e.target.files[0]);
        e.target.value = '';
    });

    els.addBoardBtn.addEventListener('click', async () => {
        await flush();
        const project = await storage.getMeta('project');
        const boards = await storage.getAllBoards();
        const id = crypto.randomUUID();
        await storage.saveBoard({
            id,
            title: `Board ${boards.length + 1}`,
            folder: '/',
            viewport: { x: 80, y: 80, zoom: 1 },
            items: [],
            strokes: [],
            groups: [],
            createdAt: Date.now(),
            updatedAt: Date.now()
        });
        await storage.saveMeta('project', { ...project, activeBoardId: id });
        await refreshWorkspaceUI();
    });

    els.newBtn.addEventListener('click', async () => {
        if(!confirm('Reset all boards? InkRef will save a local recovery checkpoint first.'))return;
        await projectOperation('Reset',async()=>{
            await storage.clearWorkspace();history.reset();
            await refreshWorkspaceUI();
            notify('Workspace reset');
        });
    });

    // Context Strip bindings
    els.gridSelect.addEventListener('change', () => workspace.updateSetting('gridType', els.gridSelect.value));
    els.snapBtn.addEventListener('click', () => { workspace.toggleSetting('snapEnabled'); syncSubbarUI(); });
    els.lockWindowBtn.addEventListener('click', () => { workspace.toggleSetting('windowLocked'); syncSubbarUI(); });
    els.clickThroughBtn.addEventListener('click', () => { workspace.toggleSetting('clickThroughRefs'); syncSubbarUI(); });
    els.opacitySlider.addEventListener('input', () => workspace.updateSetting('refOpacity', Number(els.opacitySlider.value)));
    els.globalGrayBtn.addEventListener('click', () => { workspace.toggleSetting('globalGrayscale'); syncSubbarUI(); });
    els.globalInvertBtn.addEventListener('click', () => { workspace.toggleSetting('globalInvert'); syncSubbarUI(); });

    // Selection Inspector bindings
    els.groupBtn.addEventListener('click', () => workspace.groupSelected());
    els.ungroupBtn.addEventListener('click', () => workspace.ungroupSelected());
    els.itemLockBtn.addEventListener('click', () => workspace.toggleLockSelected());
    els.itemGrayBtn.addEventListener('click', () => workspace.toggleItemFilter('grayscale'));
    els.itemInvertBtn.addEventListener('click', () => workspace.toggleItemFilter('invert'));
    els.forwardBtn.addEventListener('click', () => workspace.bringForward());
    els.deleteBtn.addEventListener('click', () => workspace.deleteSelected());

    els.crop15Btn.addEventListener('click',()=>studio.crop());
    els.cropResetBtn.addEventListener('click', () => workspace.setCropOnSelected({ x: 0, y: 0, w: 1, h: 1 }));

    // Ink Tool Rail, Swatches & Popover bindings
    const toolBtns = document.querySelectorAll('.tool-btn');
    const selectTool = (toolName, shapeKind = null) => {
        if (workspace.eyedropper.active) workspace.eyedropper.setActive(false);
        toolBtns.forEach((b) => {
            const match = b.dataset.tool === toolName && (!shapeKind || b.dataset.shape === shapeKind);
            b.classList.toggle('active', match);
        });
        workspace.ink.setTool(toolName, shapeKind);
        statusBar.setTool(toolName);
    };

    toolBtns.forEach((btn) => {
        btn.addEventListener('click', () => selectTool(btn.dataset.tool, btn.dataset.shape || null));
    });

    addTextBtn.addEventListener('click', () => {
        selectTool('select');
        workspace.addTextLabel();
    });

    const inkPopover = document.getElementById('inkPopover');
    const inkPopoverBtn = document.getElementById('inkPopoverBtn');
    const inkSizeSlider = document.getElementById('inkSizeSlider');
    const inkSizeVal = document.getElementById('inkSizeVal');
    const hlColorInput = document.getElementById('hlColorInput');
    const inkColorInput = document.getElementById('inkColorInput');

    inkPopoverBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        inkPopover.classList.toggle('hidden');
    });
    window.addEventListener('pointerdown', (e) => {
        if (!inkPopover.contains(e.target) && e.target !== inkPopoverBtn) {
            inkPopover.classList.add('hidden');
        }
    });

    inkColorInput.addEventListener('input', (e) => {
        workspace.ink.color = e.target.value;
    });
    hlColorInput.addEventListener('input', (e) => {
        workspace.ink.highlighterColor = e.target.value;
    });

    document.querySelectorAll('#swatchPresets .preset-dot').forEach((dot) => {
        dot.addEventListener('click', () => {
            const col = dot.dataset.color;
            inkColorInput.value = col;
            workspace.ink.color = col;
            if (workspace.ink.tool === 'highlighter') {
                hlColorInput.value = col;
                workspace.ink.highlighterColor = col;
            }
        });
    });

    const syncSizeUI = (sz) => {
        inkSizeSlider.value = String(sz);
        inkPopoverBtn.textContent = `${sz}px`;
        inkSizeVal.textContent = `${sz}px`;
    };
    inkSizeSlider.addEventListener('input', (e) => {
        const sz = Number(e.target.value);
        workspace.ink.size = sz;
        syncSizeUI(sz);
    });

    const stylusBtn = document.getElementById('stylusOnlyBtn');
    stylusBtn.addEventListener('click', () => {
        const next = !workspace.ink.stylusOnly;
        workspace.ink.setStylusOnly(next);
        stylusBtn.classList.toggle('active', next);
        propertiesPanel.render(true);
    });

    const invertInkBtn = document.getElementById('invertInkBtn');
    invertInkBtn.addEventListener('click', () => {
        workspace.toggleSetting('invertInk');
        syncSubbarUI();
        propertiesPanel.render(true);
    });

    const undoBtn = document.getElementById('undoBtn');
    const redoBtn = document.getElementById('redoBtn');
    undoBtn.addEventListener('click', () => history.go(workspace,history.current.index-1));
    redoBtn.addEventListener('click', () => history.go(workspace,history.current.index+1));

    const eyedropperBtn = document.getElementById('eyedropperBtn');
    eyedropperBtn.addEventListener('click', () => {
        const next = !workspace.eyedropper.active;
        workspace.eyedropper.setActive(next);
        statusBar.setTool(next ? 'eyedropper' : workspace.ink.tool);
    });

    const anchorBtn = document.getElementById('anchorVideoBtn');
    anchorBtn.addEventListener('click', () => {
        workspace.ink.anchorToVideo = !workspace.ink.anchorToVideo;
        anchorBtn.classList.toggle('active', workspace.ink.anchorToVideo);
        propertiesPanel.render(true);
        notify(workspace.ink.anchorToVideo ? 'Drawing over videos now anchors to timecode' : 'Drawing static canvas ink');
    });

    document.getElementById('anchorDurSelect').addEventListener('change', (e) => {
        workspace.ink.anchorDuration = Number(e.target.value);
    });

    const exportPngBtn = document.getElementById('exportPngBtn');
    const exportPdfBtn = document.getElementById('exportPdfBtn');

    exportPngBtn.addEventListener('click', async () => {
        const region = workspace.getExportRegion();
        const canvas = await exportBoardRegionToCanvas({ board: workspace.board, storage, region, scale: 2 });
        const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'refink-export.png';
        a.click();
        notify('Exported annotated PNG');
    });

    exportPdfBtn.addEventListener('click', async () => {
        const regions = workspace.getGroupRegions();
        const loose = [...workspace.board.items.filter(i => !i.groupId && i.visible !== false), ...workspace.board.strokes.filter(s=>!s.groupId && s.visible!==false).map(s=>strokeRect(s,workspace.board)).filter(Boolean)];
        if (regions.length && loose.length) {
            const b = workspace._computeBounds(loose);
            regions.push({ x: b.minX, y: b.minY, width: b.width, height: b.height });
        }
        const targets = regions.length ? regions : [workspace.getExportRegion()];
        const canvases = [];
        for (const r of targets) {
            canvases.push(await exportBoardRegionToCanvas({ board: workspace.board, storage, region: r, scale: 1.5, background: "#141414" }));
        }
        const pdfBlob = await exportCanvasesToPdfBlob(canvases);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(pdfBlob);
        a.download = 'refink-export.pdf';
        a.click();
        notify(`Exported ${canvases.length}-page annotated PDF`);
    });

    const clipboard = new ClipboardBridge({
        workspace,
        storage,
        onEmbedFiles: (files, pt) => embedFiles(files, pt),
        onNotify: notify
    });
    const pasteBtn = document.getElementById('pasteBtn');
    const copyBtn = document.getElementById('copyBtn');
    pasteBtn.addEventListener('click', () => clipboard.pasteFromAsyncClipboard());
    const cutBtn=document.getElementById('cutBtn');
    const duplicateBtn=document.getElementById('duplicateBtn');
    cutBtn.addEventListener('click',()=>clipboard.copy(true));
    duplicateBtn.addEventListener('click',()=>clipboard.duplicate());
    copyBtn.addEventListener('click',()=>clipboard.copy());

    const storageBtn = document.getElementById('storageModalBtn');
    const renderStorageModal = async () => {
        const b = await storage.getStorageBreakdown();
        document.getElementById('storageBreakdown').innerHTML = `
      <div>Total Deduplicated Blobs: <strong>${b.totalBlobs}</strong></div>
      <div>Original Media Blobs: <strong>${formatBytes(b.originalsBytes)}</strong></div>
      <div>Working Image Proxies: <strong>${formatBytes(b.proxiesBytes)}</strong></div>
      <div>Video Posters: <strong>${formatBytes(b.postersBytes)}</strong></div>
      <div>Orphan Blobs: <strong>${b.orphanCount} (${formatBytes(b.orphanBytes)})</strong></div>
    `;
    };
    storageBtn.addEventListener('click', async () => {
        await renderStorageModal();
        els.storageModal.classList.remove('hidden');
    });
    document.getElementById('closeStorageBtn').addEventListener('click', () => els.storageModal.classList.add('hidden'));
    document.getElementById('runGcBtn').addEventListener('click', async () => {
        await flush();const res = await storage.collectGarbage([...history.roots(),...clipboard.roots()]);
        await renderStorageModal();
        await refreshSidebarStats();
        notify(`Reclaimed ${formatBytes(res.reclaimedBytes)} across ${res.removedCount} orphan blob(s)`);
    });

    const syncBtn = document.getElementById('syncModalBtn');
    const syncStatus = document.getElementById('syncStatusText');
    const davSync = new EncryptedWebDavSync({
        storage,
        onStatus: (msg) => { syncStatus.textContent = msg; },
        onMerged: () => refreshWorkspaceUI()
    });

    syncBtn.addEventListener('click', () => els.syncModal.classList.remove('hidden'));
    document.getElementById('closeSyncBtn').addEventListener('click', () => els.syncModal.classList.add('hidden'));
    document.getElementById('runSyncBtn').addEventListener('click', async () => {
        try {
            await flush();await storage.checkpoint("Before sync");
            const res = await davSync.syncNow({
                baseUrl: document.getElementById('davUrlInput').value.trim(),
                username: document.getElementById('davUserInput').value.trim(),
                password: document.getElementById('davPassInput').value,
                passphrase: document.getElementById('vaultPassInput').value,
                meteredDeferLarge: document.getElementById('meteredSyncCheck').checked
            });
            syncStatus.textContent = `Synced ${res.boardsSynced} board(s). Deferred large blobs: ${res.deferredLargeBlobs}`;
            notify('Encrypted sync complete');
        } catch (err) {
            syncStatus.textContent = `Sync error: ${err.message}`;
        }
    });

    renderShortcutsCheatSheet(document.getElementById('shortcutsCheatSheet'));
    els.shortcutsBtn.addEventListener('click', () => els.shortcutsModal.classList.toggle('hidden'));
    document.getElementById('closeShortcutsBtn').addEventListener('click', () => els.shortcutsModal.classList.add('hidden'));

    els.slideshowBtn.addEventListener('click', () => {
        if (workspace.slideshow.active) els.slideExitBtn.click();
        else if (workspace.startSlideshow()) els.slideshowHud.classList.remove('hidden');
    });
    els.slidePrevBtn.addEventListener('click', () => workspace.stepSlideshow(-1));
    els.slideNextBtn.addEventListener('click', () => workspace.stepSlideshow(1));
    els.slidePlayBtn.addEventListener('click', () => {
        const playing = workspace.toggleSlideshowAutoplay();
        els.slidePlayBtn.textContent = playing ? 'Pause' : 'Auto-Play';
    });
    els.slideExitBtn.addEventListener('click', () => {
        workspace.stopSlideshow();
        els.slidePlayBtn.textContent = 'Auto-Play';
        els.slideshowHud.classList.add('hidden');
    });

    const adjustInkSize = (delta) => {
        const next = Math.min(18, Math.max(1, workspace.ink.size + delta));
        workspace.ink.size = next;
        syncSizeUI(next);
        notify(`Ink size: ${next}px`);
    };

    const adjustRefOpacity = (delta) => {
        const cur = workspace.getSettings().refOpacity ?? 1;
        const next = Math.round(Math.min(1, Math.max(0.15, cur + delta)) * 20) / 20;
        workspace.updateSetting('refOpacity', next);
        syncSubbarUI();
    };

    const cycleGrid = () => {
        const order = ['dotted', 'line', 'isometric', 'none'];
        const cur = workspace.getSettings().gridType || 'dotted';
        const next = order[(order.indexOf(cur) + 1) % order.length];
        workspace.updateSetting('gridType', next);
        syncSubbarUI();
        notify(`Grid: ${next}`);
    };

    // Top Studio Menu Bar
    const menu = new MenuBar(document.getElementById('menuBarNav'), [
        {
            label: 'File',
            items: [
                { label: 'New Board', shortcut: 'Alt+N', action: () => els.addBoardBtn.click() },
                { label: 'Embed Files...', shortcut: 'Alt+E', action: () => els.embedInput.click() },
                '---',
                { label: 'Save .refink...', shortcut: 'Ctrl+S', action: () => els.saveBtn.click() },
                { label: 'Load .refink...', shortcut: 'Ctrl+O', action: () => els.loadInput.click() },
                '---',
                { label: 'Export PNG', shortcut: 'Ctrl+E', action: () => exportPngBtn.click() },
                { label: 'Export PDF', shortcut: 'Ctrl+Shift+E', action: () => exportPdfBtn.click() },
                '---',
                { label: 'Storage & Orphan GC...', shortcut: 'Alt+B', action: () => storageBtn.click() },
                { label: 'Reset Workspace', shortcut: 'Alt+Shift+R', action: () => els.newBtn.click() }
            ]
        },
        {
            label: 'Edit',
            items: [
                { label: 'Undo', shortcut: 'Ctrl+Z', action: () => undoBtn.click() },
                { label: 'Redo', shortcut: 'Ctrl+Shift+Z', action: () => redoBtn.click() },
                '---',
                { label: 'Cut Selection', shortcut: 'Ctrl+X', action: () => cutBtn.click() },
                { label: 'Duplicate selection', shortcut: 'Ctrl+D', action: () => duplicateBtn.click() },
                { label: 'Copy Selection', shortcut: 'Ctrl+C', action: () => copyBtn.click() },
                { label: 'Copy as Image', shortcut: 'Ctrl+Shift+C', action: () => clipboard.copyAsImage() },
                { label: 'Paste', shortcut: 'Ctrl+V', action: () => pasteBtn.click() },
                { label: 'Delete Selected', shortcut: 'Del', action: () => els.deleteBtn.click() }
            ]
        },
        {
            label: 'Elements',
            items: [
                { label: 'Add Group', shortcut: 'Shift+S', action: () => els.addGroupBtn.click() },
                { label: 'Add Text / Label', shortcut: 'N', action: () => addTextBtn.click() },
                '---',
                { label: 'Group Selected', shortcut: 'Ctrl+G', action: () => els.groupBtn.click() },
                { label: 'Ungroup Selected', shortcut: 'Ctrl+Shift+G', action: () => els.ungroupBtn.click() },
                { label: 'Bring Forward', shortcut: 'Alt+]', action: () => els.forwardBtn.click() },
                { label: 'Send Backward', shortcut: '', action: () => { workspace.sendBackward(); elementsPanel.render(); } },
                { label: 'Lock / Unlock Item', shortcut: 'Ctrl+L', action: () => els.itemLockBtn.click() }
            ]
        },
        {
            label: 'Select',
            items: [
                { label: 'Select / Pan', shortcut: 'V', action: () => selectTool('select') },
                { label: 'Box Select (Area)', shortcut: 'M', action: () => selectTool('boxSelect') },
                { label: 'Lasso Select', shortcut: 'L', action: () => selectTool('lasso') }
            ]
        },
        {
            label: 'View',
            items: [
                { label: 'Cycle Grid Style', shortcut: 'G', action: () => cycleGrid() },
                { label: 'Toggle Snap', shortcut: 'Shift+G', action: () => els.snapBtn.click() },
                { label: 'Toggle Rulers', shortcut: 'Alt+R', action: () => els.toggleRulersBtn.click() },
                { label: 'Auto-Pack Items', shortcut: 'Alt+A', action: () => els.autoArrangeBtn.click() },
                '---',
                { label: 'Global Grayscale', shortcut: 'Shift+M', action: () => els.globalGrayBtn.click() },
                { label: 'Global Dark Invert', shortcut: 'Shift+I', action: () => els.globalInvertBtn.click() },
                { label: 'Invert Ink', shortcut: 'K', action: () => invertInkBtn.click() },
                '---',
                { label: 'Slideshow Mode', shortcut: 'Alt+P', action: () => els.slideshowBtn.click() }
            ]
        },
        {
            label: 'Window',
            items: [
                { label: 'Lock Board', shortcut: 'F', action: () => els.lockWindowBtn.click() },
                { label: 'Click-Through Refs', shortcut: 'T', action: () => els.clickThroughBtn.click() },
                { label: 'Toggle Inspector Dock', shortcut: '', action: () => els.toggleDockBtn.click() },
                { label: 'Float Always-on-Top PiP', shortcut: 'Alt+W', action: () => els.pipBtn.click() },
                { label: 'Encrypted WebDAV Sync...', shortcut: 'Alt+Y', action: () => syncBtn.click() }
            ]
        },
        {
            label: 'Help',
            items: [
                { label: 'Keyboard Shortcuts', shortcut: '?', action: () => els.shortcutsBtn.click() }
            ]
        }
    ]);

    const shortcuts = new ShortcutManager({
        'v': () => selectTool('select'),
        '1': () => selectTool('select'),
        'm': () => selectTool('boxSelect'),
        '2': () => selectTool('boxSelect'),
        'p': () => selectTool('pen'),
        '3': () => selectTool('pen'),
        'b': () => selectTool('tiltPen'),
        '4': () => selectTool('tiltPen'),
        'h': () => selectTool('highlighter'),
        '5': () => selectTool('highlighter'),
        'e': () => selectTool('eraser'),
        '6': () => selectTool('eraser'),
        'l': () => selectTool('lasso'),
        '7': () => selectTool('lasso'),
        'r': () => selectTool('shape', 'rect'),
        '8': () => selectTool('shape', 'rect'),
        'o': () => selectTool('shape', 'ellipse'),
        '9': () => selectTool('shape', 'ellipse'),
        'a': () => selectTool('shape', 'arrow'),
        '0': () => selectTool('shape', 'arrow'),
        'n': () => addTextBtn.click(),
        'i': () => eyedropperBtn.click(),
        '[': () => adjustInkSize(-1),
        ']': () => adjustInkSize(1),
        'y': () => stylusBtn.click(),
        'k': () => invertInkBtn.click(),
        'u': () => anchorBtn.click(),
        'ctrl+z': () => undoBtn.click(),
        'ctrl+shift+z': () => redoBtn.click(),
        'ctrl+y': () => redoBtn.click(),
        'alt+shift+i': () => { if (!els.installBtn.classList.contains('hidden')) els.installBtn.click(); },
        'alt+e': () => els.embedInput.click(),
        'shift+s': () => els.addGroupBtn.click(),
        'alt+a': () => els.autoArrangeBtn.click(),
        'alt+p': () => els.slideshowBtn.click(),
        'alt+w': () => els.pipBtn.click(),
        'ctrl+s': () => els.saveBtn.click(),
        'ctrl+o': () => els.loadInput.click(),
        'alt+n': () => els.addBoardBtn.click(),
        'alt+shift+r': () => els.newBtn.click(),
        'g': cycleGrid,
        'shift+g': () => els.snapBtn.click(),
        'alt+r': () => els.toggleRulersBtn.click(),
        'f': () => els.lockWindowBtn.click(),
        't': () => els.clickThroughBtn.click(),
        'alt+arrowup': () => adjustRefOpacity(0.1),
        'alt+arrowdown': () => adjustRefOpacity(-0.1),
        'shift+m': () => els.globalGrayBtn.click(),
        'shift+i': () => els.globalInvertBtn.click(),
        'ctrl+g': () => els.groupBtn.click(),
        'ctrl+shift+g': () => els.ungroupBtn.click(),
        'ctrl+l': () => els.itemLockBtn.click(),
        'alt+g': () => els.itemGrayBtn.click(),
        'alt+d': () => els.itemInvertBtn.click(),
        'alt+c': () => els.crop15Btn.click(),
        'alt+shift+c': () => els.cropResetBtn.click(),
        'alt+]': () => els.forwardBtn.click(),
        'delete': () => els.deleteBtn.click(),
        'backspace': () => els.deleteBtn.click(),
        'ctrl+e': () => exportPngBtn.click(),
        'ctrl+shift+e': () => exportPdfBtn.click(),
        'alt+b': () => storageBtn.click(),
        'alt+y': () => syncBtn.click(),
        '?': () => els.shortcutsBtn.click(),
        'arrowleft': () => {
            if (workspace.slideshow.active) els.slidePrevBtn.click();
            else workspace.nudgeSelection(-1, 0);
        },
        'arrowright': () => {
            if (workspace.slideshow.active) els.slideNextBtn.click();
            else workspace.nudgeSelection(1, 0);
        },
        'arrowup': () => workspace.nudgeSelection(0, -1),
        'arrowdown': () => workspace.nudgeSelection(0, 1),
        'shift+arrowleft': () => workspace.nudgeSelection(-10, 0),
        'shift+arrowright': () => workspace.nudgeSelection(10, 0),
        'shift+arrowup': () => workspace.nudgeSelection(0, -10),
        'shift+arrowdown': () => workspace.nudgeSelection(0, 10),
        'space': () => { if (workspace.slideshow.active) els.slidePlayBtn.click(); },
        'shift+space': () => workspace.getSelectedVideoView()?.togglePlay(),
        ',': () => workspace.getSelectedVideoView()?.stepFrame(-1),
        '.': () => workspace.getSelectedVideoView()?.stepFrame(1),
        'escape': () => {
            if (!inkPopover.classList.contains('hidden')) { inkPopover.classList.add('hidden'); return true; }
            if (!els.shortcutsModal.classList.contains('hidden')) { els.shortcutsModal.classList.add('hidden'); return true; }
            if (!els.storageModal.classList.contains('hidden')) { els.storageModal.classList.add('hidden'); return true; }
            if (!els.syncModal.classList.contains('hidden')) { els.syncModal.classList.add('hidden'); return true; }
            if (workspace.slideshow.active) { els.slideExitBtn.click(); return true; }
            if (workspace.eyedropper.active) {
                workspace.eyedropper.setActive(false);
                statusBar.setTool(workspace.ink.tool);
                return true;
            }
            if (workspace.selectedGroupIds.size || workspace.selectedIds.size || workspace.ink.selectedStrokeIds.size) { workspace.clearSelection(); workspace._syncDom(); workspace.ink.render(); workspace._notifyCombinedSelection(); return true; }
            if (workspace.ink.tool !== 'select') { selectTool('select'); return true; }
            return false;
        }
    });

    els.dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        els.dropZone.classList.add('drag-over');
    });
    workspace.ink.unifiedHistory=true;
    studio=installStudio({w:workspace,clipboard,history,menu,shortcuts,notify,storage,flush,recover,boardList,elementsPanel,embedFiles});
    document.getElementById('boardsBtn').onclick=boardList;
    setInterval(async()=>{
        if(!needsCheckpoint || workspace.dragState || workspace.ink.activeStroke || history.busy || document.querySelector('dialog[open],.modal:not(.hidden),.studio-hud'))return;
        needsCheckpoint=false;
        try{await flush();await storage.checkpoint('Automatic')}
        catch{needsCheckpoint=true;notify('Automatic checkpoint failed. Check free storage.')}
    },300000);
    els.dropZone.addEventListener('dragleave', () => els.dropZone.classList.remove('drag-over'));
    els.dropZone.addEventListener('drop', async (e) => {
        e.preventDefault();
        els.dropZone.classList.remove('drag-over');
        if (e.dataTransfer?.files?.length) {
            const pt = workspace.screenToWorld(e.clientX, e.clientY);
            await embedFiles(e.dataTransfer.files, pt);
        }
    });
}

boot();