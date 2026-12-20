import { ICONS } from './icons.js';

export class PropertiesPanel {
    constructor({ headerTitleEl, bodyEl, workspace, onAction }) {
        this.headerTitleEl = headerTitleEl;
        this.bodyEl = bodyEl;
        this.workspace = workspace;
        this.onAction = onAction;
        this.lastRenderKey = '';
    }

    render(force = false) {
        const board = this.workspace?.board;
        if (!board) return;

        const selected = this.workspace._getSelectedEntities();
        const strokeCount = this.workspace.ink.selectedStrokeIds.size;
        const groupCount = this.workspace.selectedGroupIds?.size || 0;
        const key = `${board.id}:${selected.map((s) => s.id).join(',')}:${strokeCount}:${groupCount}`;

        if (!force && key === this.lastRenderKey) {
            this.syncLiveValues(selected);
            return;
        }
        this.lastRenderKey = key;

        if (selected.length === 1 && !strokeCount && !groupCount) {
            this._renderSingleEntity(selected[0]);
        } else if (selected.length || strokeCount > 0 || groupCount) {
            this._renderMultiSelection(selected, strokeCount);
        } else {
            this._renderBoardProperties(board);
        }
    }

    syncLiveValues(selected) {
        if (selected.length !== 1) return;
        const ent = selected[0];
        const setIfIdle = (id, val) => {
            const inp = document.getElementById(id);
            if (inp && document.activeElement !== inp) inp.value = String(val);
        };
        setIfIdle('propX', Math.round(ent.x));
        setIfIdle('propY', Math.round(ent.y));
        setIfIdle('propW', Math.round(ent.width));
        setIfIdle('propH', Math.round(ent.height));
        setIfIdle('propRot', Math.round(ent.rotation || 0));
    }

    _renderSingleEntity(ent) {
        const label = ent.name || ent.title || ent.kind || 'Item';
        this.headerTitleEl.innerHTML = `
      <input id="propNameInput" class="prop-title-input" value="${escapeAttr(label)}" />
      <button id="propLockBtn" class="icon-btn ${ent.locked ? 'active' : ''}" title="Toggle Lock">${ICONS.lock}</button>
    `;

        document.getElementById('propNameInput').onchange = (e) => {
            const v = e.target.value.trim();
            if (!v) return;
            ent.name = v;
            this.workspace._syncDom();
            this.workspace._emitChange();
            this.onAction?.();
        };
        document.getElementById('propLockBtn').onclick = () => {
            ent.locked = !ent.locked;
            this.workspace._syncDom();
            this.workspace._emitChange();
            this.render(true);
            this.onAction?.();
        };

        const isItem = true;
        const opacityPct = Math.round((ent.opacity ?? 1) * 100);

        this.bodyEl.innerHTML = `
      <div class="prop-section">
        <div class="prop-sec-title">${(ent.kind || 'Object').toUpperCase()}</div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Location</span>
          <div class="prop-pair">
            <label class="num-box"><span>X</span><input id="propX" type="number" value="${Math.round(ent.x)}" /></label>
            <label class="num-box"><span>Y</span><input id="propY" type="number" value="${Math.round(ent.y)}" /></label>
          </div>
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Dimensions</span>
          <div class="prop-pair">
            <label class="num-box"><span>W</span><input id="propW" type="number" min="20" value="${Math.round(ent.width)}" /></label>
            <label class="num-box"><span>H</span><input id="propH" type="number" min="20" value="${Math.round(ent.height)}" /></label>
          </div>
        </div>
        ${isItem ? `
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Rotation</span>
          <div class="prop-single">
            <label class="num-box"><span>&deg;</span><input id="propRot" type="number" value="${Math.round(ent.rotation || 0)}" /></label>
          </div>
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Opacity</span>
          <div class="prop-slider-wrap">
            <input id="propOpacity" type="range" min="0.1" max="1" step="0.05" value="${ent.opacity ?? 1}" />
            <span id="propOpacityVal">${opacityPct}%</span>
          </div>
        </div>` : ''}
      </div>

      ${isItem ? `
      <div class="prop-section">
        <div class="prop-sec-title">Appearance &amp; Filters</div>
        <div class="prop-btn-grid">
          <button id="propGrayBtn" class="btn small ${ent.grayscale ? 'primary' : ''}">Grayscale</button>
          <button id="propInvertBtn" class="btn small ${ent.invert ? 'primary' : ''}">Dark Invert</button>
          ${ent.kind === 'image' ? `
          <button id="propCropBtn" class="btn small">Crop…</button>
          <button id="propCropResetBtn" class="btn small">Reset Crop</button>` : ''}
        </div>
      </div>` : ''}

      ${ent.kind === 'pdf' ? `
      <div class="prop-section">
        <div class="prop-sec-title">Document</div>
        <div class="prop-meta-line">Page ${ent.currentPage || 1} of ${ent.pageCount || '?'}</div>
      </div>` : ''}

      ${ent.kind === 'video' ? `
      <div class="prop-section">
        <div class="prop-sec-title">Video Clip</div>
        <div class="prop-meta-line">Rate: ${ent.speed || 1}x &middot; Loop: ${ent.loop !== false ? 'On' : 'Off'}</div>
      </div>` : ''}
    `;

        const bindNum = (id, prop, min = -99999) => {
            const inp = document.getElementById(id);
            if (!inp) return;
            inp.oninput = () => {
                const v = Number(inp.value);
                if (!Number.isFinite(v)) return;
                ent[prop] = Math.max(min, Math.round(v));
                this.workspace._fastUpdatePositions();
                this.workspace._applyViewport();
                this.workspace._emitChange();
            };
        };
        bindNum('propX', 'x');
        bindNum('propY', 'y');
        bindNum('propW', 'width', 20);
        bindNum('propH', 'height', 20);
        bindNum('propRot', 'rotation');

        const opInp = document.getElementById('propOpacity');
        if (opInp) {
            opInp.oninput = () => {
                ent.opacity = Number(opInp.value);
                document.getElementById('propOpacityVal').textContent = `${Math.round(ent.opacity * 100)}%`;
                this.workspace._fastUpdatePositions();
                this.workspace._emitChange();
            };
        }

        document.getElementById('propGrayBtn')?.addEventListener('click', () => {
            this.workspace.toggleItemFilter('grayscale');
            this.render(true);
        });
        document.getElementById('propInvertBtn')?.addEventListener('click', () => {
            this.workspace.toggleItemFilter('invert');
            this.render(true);
        });
        document.getElementById('propCropBtn')?.addEventListener('click', () => document.getElementById('crop15Btn').click());
        document.getElementById('propCropResetBtn')?.addEventListener('click', () => document.getElementById('cropResetBtn').click());
    }

    _renderMultiSelection(selected, strokeCount) {
        this.headerTitleEl.innerHTML = `<span class="prop-title-static">${selected.length} item(s), ${strokeCount} stroke(s)</span>`;
        this.bodyEl.innerHTML = `
      <div class="prop-section">
        <div class="prop-sec-title">Batch Actions</div>
        <div class="prop-btn-grid">
          <button id="mGroupBtn" class="btn small">Group</button>
          <button id="mUngroupBtn" class="btn small">Ungroup</button>
          <button id="mPackBtn" class="btn small">Auto-Pack</button>
          <button id="mCopyBtn" class="btn small">Copy</button>
          <button id="mDelBtn" class="btn small danger">Delete</button>
        </div>
      </div>
    `;
        document.getElementById('mGroupBtn').onclick = () => this.workspace.groupSelected();
        document.getElementById('mUngroupBtn').onclick = () => this.workspace.ungroupSelected();
        document.getElementById('mPackBtn').onclick = () => this.workspace.autoArrange();
        document.getElementById('mCopyBtn').onclick = () => document.getElementById('copyBtn').click();
        document.getElementById('mDelBtn').onclick = () => this.workspace.deleteSelected();
    }

    _renderBoardProperties(board) {
        const s = this.workspace.getSettings();
        this.headerTitleEl.innerHTML = `<span class="prop-title-static">${escapeHtml(board.title || 'Board')}</span>`;

        this.bodyEl.innerHTML = `
      <div class="prop-section">
        <div class="prop-sec-title">Canvas &amp; Grid</div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Grid Style</span>
          <select id="pGridSelect" class="ctx-select" style="width:100%">
            <option value="dotted" ${s.gridType === 'dotted' ? 'selected' : ''}>Dotted</option>
            <option value="line" ${s.gridType === 'line' ? 'selected' : ''}>Lines</option>
            <option value="isometric" ${s.gridType === 'isometric' ? 'selected' : ''}>Isometric</option>
            <option value="none" ${s.gridType === 'none' ? 'selected' : ''}>None</option>
          </select>
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Grid Step</span>
          <label class="num-box"><span>px</span><input id="pGridSize" type="number" min="10" max="200" value="${s.gridSize || 40}" /></label>
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Snap</span>
          <input id="pSnapChk" type="checkbox" ${s.snapEnabled ? 'checked' : ''} />
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Rulers</span>
          <input id="pRulersChk" type="checkbox" ${s.showRulers !== false ? 'checked' : ''} />
        </div>
      </div>

      <div class="prop-section">
        <div class="prop-sec-title">Reference Ergonomics</div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Ref Opacity</span>
          <div class="prop-slider-wrap">
            <input id="pRefOp" type="range" min="0.15" max="1" step="0.05" value="${s.refOpacity ?? 1}" />
            <span id="pRefOpVal">${Math.round((s.refOpacity ?? 1) * 100)}%</span>
          </div>
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Click-Through</span>
          <input id="pClickThrough" type="checkbox" ${s.clickThroughRefs ? 'checked' : ''} />
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Grayscale</span>
          <input id="pGray" type="checkbox" ${s.globalGrayscale ? 'checked' : ''} />
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Dark Invert</span>
          <input id="pInvert" type="checkbox" ${s.globalInvert ? 'checked' : ''} />
        </div>
      </div>

      <div class="prop-section">
        <div class="prop-sec-title">Ink &amp; Stylus</div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Stylus-Only</span>
          <input id="pStylusOnly" type="checkbox" ${this.workspace.ink.stylusOnly ? 'checked' : ''} />
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Invert Ink</span>
          <input id="pInvertInk" type="checkbox" ${s.invertInk ? 'checked' : ''} />
        </div>
        <div class="prop-row">
          <span class="prop-lbl"><i class="pdot"></i>Video Anchor</span>
          <input id="pAnchorVid" type="checkbox" ${this.workspace.ink.anchorToVideo ? 'checked' : ''} />
        </div>
      </div>
    `;

        document.getElementById('pGridSelect').onchange = (e) => this.workspace.updateSetting('gridType', e.target.value);
        document.getElementById('pGridSize').onchange = (e) => this.workspace.updateSetting('gridSize', Math.max(10, Number(e.target.value) || 40));
        document.getElementById('pSnapChk').onchange = (e) => this.workspace.updateSetting('snapEnabled', e.target.checked);
        document.getElementById('pRulersChk').onchange = (e) => this.workspace.updateSetting('showRulers', e.target.checked);
        document.getElementById('pRefOp').oninput = (e) => {
            const v = Number(e.target.value);
            document.getElementById('pRefOpVal').textContent = `${Math.round(v * 100)}%`;
            this.workspace.updateSetting('refOpacity', v);
        };
        document.getElementById('pClickThrough').onchange = (e) => this.workspace.updateSetting('clickThroughRefs', e.target.checked);
        document.getElementById('pGray').onchange = (e) => this.workspace.updateSetting('globalGrayscale', e.target.checked);
        document.getElementById('pInvert').onchange = (e) => this.workspace.updateSetting('globalInvert', e.target.checked);
        document.getElementById('pStylusOnly').onchange = (e) => {
            this.workspace.ink.setStylusOnly(e.target.checked);
            document.getElementById('stylusOnlyBtn')?.classList.toggle('active', e.target.checked);
        };
        document.getElementById('pInvertInk').onchange = (e) => this.workspace.updateSetting('invertInk', e.target.checked);
        document.getElementById('pAnchorVid').onchange = (e) => {
            this.workspace.ink.anchorToVideo = e.target.checked;
            document.getElementById('anchorVideoBtn')?.classList.toggle('active', e.target.checked);
        };
    }
}

function escapeAttr(str) {
    return String(str).replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
function escapeHtml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}