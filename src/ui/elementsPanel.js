import { ICONS } from './icons.js';

export class ElementsPanel {
    constructor({ bodyEl, workspace, onMutate }) {
        this.bodyEl = bodyEl;
        this.workspace = workspace;
        this.onMutate = onMutate;
        this.collapsedGroups = new Set();
        this.renderVersion = 0;
        this.thumbnailBoard = null;
        this.pendingThumbnails = new Map();
    }

    render() {
        const version = ++this.renderVersion;
        const board = this.workspace?.board;
        if (this.thumbnailBoard !== board) {
            this.thumbnailBoard = board;
            this.pendingThumbnails = new Map();
        }
        if (!board) {
            this.bodyEl.replaceChildren();
            return;
        }

        // Build the whole hierarchy synchronously, offscreen. Thumbnails never
        // delay or append rows; a refresh replaces the previous tree atomically.
        const fragment = document.createDocumentFragment();
        const context = { board, version };
        const selectedGroups = this.workspace.selectedGroupIds || new Set();
        const looseStrokes = (board.strokes || []).filter(s => !s.groupId);

        // 1. Ink & Highlights Layer Row
        const inkVisible = this.workspace.getSettings().inkVisible !== false;
        const inkRow = document.createElement('div');
        inkRow.dataset.elementKind = 'ink';
        inkRow.className = `element-row ${looseStrokes.length && looseStrokes.every(s=>this.workspace.ink.selectedStrokeIds.has(s.id)) ? 'selected' : ''} ${inkVisible ? '' : 'dimmed'}`;
        inkRow.innerHTML = `
      <span class="element-thumb kind-icon">${ICONS.pen}</span>
      <span class="element-name">Ink &amp; Highlights (${looseStrokes.length})</span>
    `;
        const inkEye = this._makeEyeBtn(inkVisible, () => {
            this.workspace.updateSetting('inkVisible', !inkVisible);
            this.render();
            this.onMutate?.();
        });
        inkRow.appendChild(inkEye);
        inkRow.onclick = () => {
            this.workspace.clearSelection ? this.workspace.clearSelection() : this.workspace.selectedIds.clear();
            this.workspace.ink.selectedStrokeIds = new Set(looseStrokes.map(s => s.id));
            this.workspace._syncDom();
            this.workspace.ink.render();
            this.workspace._notifyCombinedSelection();
            this.render();
        };
        fragment.appendChild(inkRow);

        // Group containers and their members share a single hierarchy.
        const renderedGroups = new Set();
        const items = [...new Map((board.items || []).map(item => [item.id, item])).values()];
        const groups = new Map((board.groups || []).map(group => [group.id, group]));
        const reversedItems = items.reverse();
        const membersByGroup = new Map();
        for (const item of reversedItems) {
            if (!groups.has(item.groupId)) continue;
            if (!membersByGroup.has(item.groupId)) membersByGroup.set(item.groupId, []);
            membersByGroup.get(item.groupId).push(item);
        }
        const renderGroup = group => {
            renderedGroups.add(group.id);
            const members = membersByGroup.get(group.id) || [];
            const strokes = (board.strokes || []).filter(s => s.groupId === group.id);
            const all = [...members,...strokes];
            const collapsed = this.collapsedGroups.has(group.id);
            const row = document.createElement('div');
            row.dataset.groupId = group.id;
            row.className = 'element-row group-row' + (selectedGroups.has(group.id) ? ' selected' : '');
            const button = (icon, title, action) => {
                const btn = document.createElement('button');
                btn.className = 'element-mini-btn';
                btn.innerHTML = ICONS[icon];
                btn.title = title;
                btn.onclick = e => { e.stopPropagation(); action(); };
                return btn;
            };
            const chev = button(collapsed ? 'chevronRight' : 'chevronDown', 'Expand / collapse group', () => {
                if (collapsed) this.collapsedGroups.delete(group.id);
                else this.collapsedGroups.add(group.id);
                this.render();
            });
            const icon = document.createElement('span');
            icon.className = 'element-thumb kind-icon';
            icon.innerHTML = ICONS.group;
            const name = document.createElement('span');
            name.className = 'element-name';
            name.textContent = `${group.title} (${all.length})`;
            const rename = button('rename', 'Rename group', () => {
                const title = prompt('Group name', group.title)?.trim();
                if (title) { group.title = title; this.workspace._emitChange(); }
            });
            const add = button('group', 'Add selection to this group', () => this.workspace.addSelectionToGroup(group.id));
            const remove = button('trash', 'Delete group', () => this.workspace.requestGroupDeletion([group.id]));
            const eye = this._makeEyeBtn(group.visible !== false, () => {
                group.visible = group.visible === false;
                this.workspace._syncDom();
                this.workspace.ink.render();
                this.workspace._emitChange();
            });
            row.append(chev, icon, name, rename, add, remove, eye);
            row.onclick = e => this.workspace.selectGroup(group.id, e.shiftKey);
            fragment.appendChild(row);
            if (!collapsed) {
                for (const stroke of strokes) fragment.appendChild(this._buildStrokeRow(stroke));
                for (const member of members) fragment.appendChild(this._buildEntityRow(member, true, context));
            }
        };
        for (const item of reversedItems) {
            const group = groups.get(item.groupId);
            if (!group) fragment.appendChild(this._buildEntityRow(item, false, context));
            else if (!renderedGroups.has(group.id)) renderGroup(group);
        }
        for (const group of groups.values()) {
            if (!renderedGroups.has(group.id)) renderGroup(group);
        }
        this.bodyEl.replaceChildren(fragment);
    }

    _buildEntityRow(ent, indented, context) {
        const isSel = this.workspace.selectedIds.has(ent.id);
        const visible = ent.visible !== false;

        const row = document.createElement('div');
        row.dataset.itemId = ent.id;
        row.className = `element-row ${isSel ? 'selected' : ''} ${indented ? 'indented' : ''} ${visible ? '' : 'dimmed'}`;

        const thumb = document.createElement('span');
        thumb.className = 'element-thumb';

        const icon = ent.kind === 'text' ? ICONS.text
            : ent.kind === 'pdf' ? ICONS.exportPdf
            : ent.kind === 'video' ? ICONS.video
            : ICONS.image;
        thumb.classList.add('kind-icon');
        thumb.innerHTML = icon;

        const hash = ent.kind === 'video' ? ent.posterHash
            : ent.kind !== 'text' && ent.kind !== 'pdf' ? ent.proxyHash || ent.blobHash
            : null;
        if (hash) this._loadThumbnail(hash, thumb, context);

        const name = document.createElement('span');
        name.className = 'element-name';
        name.textContent = ent.name || ent.title || 'Item';

        const lockBtn = document.createElement('button');
        lockBtn.className = `element-mini-btn ${ent.locked ? 'active-lock' : ''}`;
        lockBtn.title = ent.locked ? 'Unlock' : 'Lock';
        lockBtn.innerHTML = ICONS.lock;
        lockBtn.onclick = (e) => {
            e.stopPropagation();
            ent.locked = !ent.locked;
            this.workspace._syncDom();
            this.workspace._emitChange();
            this.render();
            this.onMutate?.();
        };

        const eyeBtn = this._makeEyeBtn(visible, () => {
            ent.visible = !visible;
            this.workspace._syncDom();
            this.workspace._emitChange();
            this.render();
            this.onMutate?.();
        });

        row.append(thumb, name, lockBtn, eyeBtn);
        row.onclick = (e) => {
            this.workspace.selectEntityById(ent.id, e.shiftKey, true);
            this.render();
        };
        return row;
    }

    _buildStrokeRow(stroke) {
        const row = document.createElement('div');
        row.dataset.strokeId = stroke.id;
        row.className = 'element-row indented' + (this.workspace.ink.selectedStrokeIds.has(stroke.id) ? ' selected' : '') + (stroke.visible === false ? ' dimmed' : '');
        const icon = document.createElement('span');
        icon.className = 'element-thumb kind-icon';
        icon.innerHTML = ICONS.pen;
        const name = document.createElement('span');
        name.className = 'element-name';
        name.textContent = stroke.tool === 'shape' ? 'Shape' : stroke.tool === 'highlighter' ? 'Highlight' : 'Ink stroke';
        const eye = this._makeEyeBtn(stroke.visible !== false, () => {
            stroke.visible = stroke.visible === false;
            this.workspace.ink.render();
            this.workspace._emitChange();
        });
        row.append(icon, name, eye);
        row.onclick = e => this.workspace.selectStrokeById(stroke.id,e.shiftKey);
        return row;
    }

    _loadThumbnail(hash, thumb, { board, version }) {
        // Share unresolved reads across consecutive refresh requests. Keep a
        // fallback icon when a blob is missing or a read fails.
        const pool = this.pendingThumbnails;
        let pending = pool.get(hash);
        if (!pending) {
            pending = Promise.resolve().then(() => {
                if (this.workspace.board !== board) return null;
                return this.workspace._getBlobUrl(hash);
            }).catch(() => null).finally(() => pool.delete(hash));
            pool.set(hash, pending);
        }
        pending.then(url => {
            if (!url || this.renderVersion !== version || this.workspace.board !== board) return;
            const img = document.createElement('img');
            img.alt = '';
            img.src = url;
            thumb.classList.remove('kind-icon');
            thumb.replaceChildren(img);
        });
    }

    _makeEyeBtn(visible, onToggle) {
        const btn = document.createElement('button');
        btn.className = `element-mini-btn ${visible ? '' : 'off'}`;
        btn.title = visible ? 'Hide Element' : 'Show Element';
        btn.innerHTML = visible ? ICONS.eye : ICONS.eyeOff;
        btn.onclick = (e) => {
            e.stopPropagation();
            onToggle();
        };
        return btn;
    }
}