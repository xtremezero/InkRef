export const SHORTCUT_GROUPS = [
    { title:'Studio',items:[
        ['F3 / Q','Commands / Favorites · star to pin'],
        ['Home / Numpad .','Frame all / selection'],
        ['Shift+B / Shift+J','Camera bookmarks / Navigator'],
        ['/ / Shift+Tab','Isolation / Distraction-free canvas'],
        ['Ctrl+A / Ctrl+Shift+A / Ctrl+I','Select all / Clear / Invert'],
        ['Ctrl+D / Shift+D','Duplicate selection'],
        ['F9','Arrange selection'],
        ['Ctrl+Alt+G / R / S','Move / Rotate / Scale'],
        ['X or Y / Enter / Esc','Move axis / Confirm / Cancel'],
        ['F3 → Toggle Blender keymap','Enable G, R, S transform shortcuts'],
        ['F3 → Customize shortcuts','Assign additional key bindings']
    ]},
    {
        title: 'Tools & Ink',
        items: [
            ['V / 1', 'Select / Pan'],
            ['M / 2', 'Box Select (Area)'],
            ['P / 3', 'Pen'],
            ['B / 4', 'Tilt Pen'],
            ['H / 5', 'Highlighter'],
            ['E / 6', 'Eraser'],
            ['L / 7', 'Lasso'],
            ['R / 8', 'Rectangle'],
            ['O / 9', 'Ellipse'],
            ['A / 0', 'Arrow'],
            ['N', '+ Text / Label'],
            ['I', 'Eyedropper'],
            ['[ / ]', 'Ink Size - / +'],
            ['Y', 'Toggle Stylus-Only (Palm Reject)'],
            ['K', 'Invert Ink'],
            ['U', 'Anchor Ink to Video Timecode'],
            ['Ctrl+Z', 'Undo'],
            ['Ctrl+Shift+Z / Ctrl+Y', 'Redo']
        ]
    },
    {
        title: 'Canvas & Display',
        items: [
            ['Shift+S', '+ Group'],
            ['G', 'Cycle Grid Style'],
            ['Shift+G', 'Toggle Snap'],
            ['Alt+R', 'Toggle Canvas Rulers'],
            ['F', 'Lock / Unlock Board'],
            ['T', 'Click-Through Reference Layer'],
            ['Alt+Up / Alt+Down', 'Reference Opacity +/- 10%'],
            ['Shift+M', 'Global Grayscale'],
            ['Shift+I', 'Global Dark Invert'],
            ['Alt+A', 'Auto-Pack Items'],
            ['Alt+P', 'Start / Exit Slideshow'],
            ['Alt+W', 'Float Always-on-Top PiP']
        ]
    },
    {
        title: 'Selection, Video & Clipboard',
        items: [
            ['Arrows / +Shift', 'Nudge Selected 1px / 10px'],
            ['Ctrl+G / Ctrl+Shift+G', 'Group / Ungroup'],
            ['Click group / Esc', 'Select group / deselect'],
            ['Double-click text', 'Edit label'],
            ['Ctrl+L', 'Lock / Unlock Selected Item'],
            ['Alt+G / Alt+D', 'Item Grayscale / Item Invert'],
            ['Alt+C / Alt+Shift+C', 'Crop… / Reset Crop'],
            ['Alt+]', 'Bring Forward'],
            ['Delete / Backspace', 'Delete Selected Items & Ink'],
            ['Ctrl+Shift+C', 'Copy as Image (PNG snapshot)'],
            ['Ctrl+X / Ctrl+C / Ctrl+V', 'Cut / Copy / Paste Selection'],
            ['Shift+Space', 'Play / Pause Selected Video'],
            [', / .', 'Video Step -1f / +1f'],
            ['Left / Right / Space', 'Slideshow Prev / Next / Auto-Play']
        ]
    },
    {
        title: 'Project, Export & Sync',
        items: [
            ['Ctrl+S', 'Save .refink'],
            ['Ctrl+O', 'Load .refink'],
            ['Alt+E', '+ Embed Files'],
            ['Alt+N', '+ New Board'],
            ['Ctrl+E / Ctrl+Shift+E', 'Export PNG / Export PDF'],
            ['Alt+B', 'Storage / Orphan GC Modal'],
            ['Alt+Y', 'E2EE WebDAV Sync Modal'],
            ['Alt+Shift+I', 'Install PWA'],
            ['Alt+Shift+R', 'Reset Workspace'],
            ['? / Esc', 'Shortcuts Help / Close or Exit Mode']
        ]
    }
];

export function renderShortcutsCheatSheet(container) {
    container.innerHTML = SHORTCUT_GROUPS.map((g) => `
    <div style="margin-bottom:10px">
      <div style="font-weight:600;color:#e4e4e4;margin-bottom:4px;font-size:12px">${g.title}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px 12px;font-size:11.5px">
        ${g.items.map(([k, desc]) =>
        `<div><kbd style="background:#141414;border:1px solid #353f54;border-radius:4px;padding:1px 5px;color:#8bb0ff;font-size:10.5px">${k}</kbd> <span style="color:#9aa4b8">${desc}</span></div>`
    ).join('')}
      </div>
    </div>
  `).join('');
}

export class ShortcutManager {
    constructor(bindings) {
        this.bindings = bindings;
        this._onKeyDown = (e) => this._handleKeyDown(e);
        window.addEventListener('keydown', this._onKeyDown);
    }

    _isTypingTarget(target) {
        if (!target) return false;
        const tag = target.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    }

    _comboFromEvent(e) {
        const parts = [];
        if (e.ctrlKey || e.metaKey) parts.push('ctrl');
        if (e.altKey) parts.push('alt');
        if (e.shiftKey) parts.push('shift');

        let key = e.key.toLowerCase();
        if (key === ' ') key = 'space';
        if (key === '?') key = '?';
        parts.push(key);
        return parts.join('+');
    }

    _handleKeyDown(e) {
        if (document.querySelector('dialog[open]')) return;
        if (e.key === 'Escape') {
            if (this.bindings.escape?.(e)) e.preventDefault();
            return;
        }

        if (this._isTypingTarget(e.target)) return;

        if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            this.bindings['?']?.(e);
            return;
        }

        const combo = this._comboFromEvent(e);
        const handler = this.bindings[combo];
        if (handler) {
            e.preventDefault();
            handler(e);
        }
    }
}