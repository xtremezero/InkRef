const TOOL_HINTS = {
    select: [
        ['Click', 'Select Item / Ink'],
        ['Drag', 'Marquee Area'],
        ['Shift', 'Extend'],
        ['Space+Drag', 'Pan'],
        ['Arrows', 'Nudge (+Shift 10px)'],
        ['Del', 'Delete']
    ],
    boxSelect: [
        ['Drag', 'Box Select Items & Ink'],
        ['Shift+Drag', 'Extend'],
        ['Drag Sel', 'Move'],
        ['Arrows', 'Nudge'],
        ['Esc', 'Select Mode']
    ],
    lasso: [
        ['Draw Loop', 'Select Ink'],
        ['Drag Box', 'Move Ink'],
        ['Ctrl+C', 'Copy SVG+PNG'],
        ['Del', 'Delete'],
        ['Esc', 'Select Mode']
    ],
    pen: [
        ['Drag', 'Pressure Ink'],
        ['[ / ]', 'Size -/+'],
        ['Y', 'Stylus-Only'],
        ['U', 'Video Timecode Anchor'],
        ['Ctrl+Z', 'Undo']
    ],
    tiltPen: [
        ['Drag', 'Pressure + Tilt Ink'],
        ['[ / ]', 'Size -/+'],
        ['K', 'Invert Ink'],
        ['Ctrl+Z', 'Undo']
    ],
    highlighter: [
        ['Drag', 'Non-Overlapping Highlight'],
        ['[ / ]', 'Width -/+'],
        ['Ctrl+Z', 'Undo']
    ],
    eraser: [
        ['Drag', 'Erase Strokes'],
        ['[ / ]', 'Radius -/+'],
        ['Ctrl+Z', 'Undo']
    ],
    shape: [
        ['Drag', 'Draw Shape'],
        ['[ / ]', 'Stroke Width'],
        ['Ctrl+Z', 'Undo']
    ],
    eyedropper: [
        ['Hover', 'Sample HEX / RGB / HSV + Pixel (x,y)'],
        ['Click', 'Pick & Copy HEX'],
        ['Esc', 'Cancel']
    ]
};

export class StatusBar {
    constructor(containerEl) {
        this.containerEl = containerEl;
        this.tool = 'select';
        this.cursor = { x: 0, y: 0 };
        this.zoom = 1;
        this.selectionText = 'None';
        this._buildDom();
        this.renderHints();
    }

    _buildDom() {
        this.containerEl.innerHTML = '';

        this.hintsEl = document.createElement('div');
        this.hintsEl.className = 'statusbar-hints';

        this.metaEl = document.createElement('div');
        this.metaEl.className = 'statusbar-meta';

        this.selEl = document.createElement('span');
        this.coordEl = document.createElement('span');
        this.zoomEl = document.createElement('span');

        this.metaEl.append(this.selEl, this.coordEl, this.zoomEl);
        this.containerEl.append(this.hintsEl, this.metaEl);
        this._updateMeta();
    }

    setTool(tool) {
        this.tool = tool;
        this.renderHints();
    }

    setCursor(x, y) {
        this.cursor = { x: Math.round(x), y: Math.round(y) };
        this._updateMeta();
    }

    setZoom(zoom) {
        this.zoom = zoom || 1;
        this._updateMeta();
    }

    setSelection(itemCount, strokeCount) {
        const parts = [];
        if (itemCount) parts.push(`${itemCount} item(s)`);
        if (strokeCount) parts.push(`${strokeCount} stroke(s)`);
        this.selectionText = parts.length ? parts.join(' + ') : 'None';
        this._updateMeta();
    }

    renderHints() {
        const list = TOOL_HINTS[this.tool] || TOOL_HINTS.select;
        this.hintsEl.innerHTML = list
            .map(([k, label]) => `<span class="hint-chip"><kbd>${k}</kbd> ${label}</span>`)
            .join('');
    }

    _updateMeta() {
        this.selEl.textContent = `Sel: ${this.selectionText}`;
        this.coordEl.textContent = `X: ${this.cursor.x}  Y: ${this.cursor.y}`;
        this.zoomEl.textContent = `${Math.round(this.zoom * 100)}%`;
    }
}