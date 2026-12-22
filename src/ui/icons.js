const svg = (body) =>
    `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
    // Tools
    select: svg('<path d="M3 2l4.2 11.5 1.8-4.2 4.2-1.8z"/>'),
    boxSelect: svg('<rect x="2.5" y="2.5" width="11" height="11" stroke-dasharray="2.5 2"/>'),
    pen: svg('<path d="M11.8 2.2a1.6 1.6 0 0 1 2.2 2.2L5.5 13 2 14l1-3.5z"/><path d="M10 4l2 2"/>'),
    tiltPen: svg('<path d="M12.5 2l1.5 1.5-7 7L4 12l1.5-3z"/><path d="M2 14h6"/>'),
    highlighter: svg('<path d="M9.5 2.5l4 4-6.5 6.5-4-4z"/><path d="M2 13.5h5"/>'),
    eraser: svg('<path d="M6.5 3.5l6 6-4 4H4l-2-2z"/><path d="M7 13.5h7"/>'),
    lasso: svg('<ellipse cx="8" cy="7" rx="5.5" ry="4"/><path d="M6 10.8c0 1.8-1.5 2.7-2.8 2.7"/>'),
    rect: svg('<rect x="2.5" y="3.5" width="11" height="9" rx="1"/>'),
    ellipse: svg('<ellipse cx="8" cy="8" rx="5.5" ry="4.5"/>'),
    arrow: svg('<path d="M3 13L13 3"/><path d="M7.5 3H13v5.5"/>'),
    text: svg('<path d="M3 3.5h10v2"/><path d="M8 3.5v9.5"/><path d="M5.5 13h5"/>'),
    eyedropper: svg('<path d="M13 3a1.6 1.6 0 0 0-2.3 0L8.5 5.2l2.3 2.3L13 5.3A1.6 1.6 0 0 0 13 3z"/><path d="M8.5 5.2L3.5 10.2 3 13l2.8-.5 5-5"/>'),

    // Actions & Display
    embed: svg('<path d="M8 10V2.5"/><path d="M5 5.5L8 2.5l3 3"/><path d="M2.5 10.5v2.5h11v-2.5"/>'),
    save: svg('<path d="M3 2.5h8l2.5 2.5v8.5h-11z"/><path d="M5 2.5v4h5v-4"/><rect x="5" y="9" width="6" height="4.5"/>'),
    open: svg('<path d="M2 4.5h4.5l1.5 1.5h6v7.5H2z"/>'),
    undo: svg('<path d="M4 6.5H10.5a3 3 0 0 1 0 6H7"/><path d="M6.5 4L4 6.5 6.5 9"/>'),
    redo: svg('<path d="M12 6.5H5.5a3 3 0 0 0 0 6H9"/><path d="M9.5 4L12 6.5 9.5 9"/>'),
    snap: svg('<path d="M4 3v4a4 4 0 0 0 8 0V3"/><path d="M4 5.5h2M10 5.5h2"/>'),
    grid: svg('<path d="M2.5 6h11M2.5 10h11M6 2.5v11M10 2.5v11"/>'),
    lock: svg('<rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>'),
    clickThrough: svg('<path d="M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4z" stroke-dasharray="2 1.5"/><circle cx="8" cy="8" r="1.5"/>'),
    grayscale: svg('<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5v11"/>'),
    invert: svg('<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" stroke="none"/>'),
    autopack: svg('<rect x="2" y="2" width="5" height="5" rx="0.8"/><rect x="9" y="2" width="5" height="3" rx="0.8"/><rect x="9" y="7" width="5" height="7" rx="0.8"/><rect x="2" y="9" width="5" height="5" rx="0.8"/>'),
    slideshow: svg('<rect x="2" y="3" width="12" height="9" rx="1"/><path d="M6.8 5.5l3.5 2-3.5 2z" fill="currentColor" stroke="none"/>'),
    pip: svg('<rect x="2" y="3" width="12" height="10" rx="1"/><rect x="7.5" y="7.5" width="5" height="4" fill="currentColor" stroke="none"/>'),
    anchorVideo: svg('<rect x="2" y="3.5" width="12" height="9" rx="1"/><circle cx="8" cy="8" r="2"/>'),
    stylusOnly: svg('<path d="M11.5 2.5l2 2-6.5 6.5-2.5.5.5-2.5z"/><path d="M2 13.5h12" stroke-dasharray="2 2"/>'),
    invertInk: svg('<path d="M11 2.5l2.5 2.5-6 6-2.5-2.5z"/><circle cx="12" cy="12" r="2.2"/>'),
    exportPng: svg('<rect x="2" y="2.5" width="12" height="11" rx="1"/><path d="M3.5 11l3-3 2.5 2 2-2.5 2 3.5"/>'),
    exportPdf: svg('<path d="M4 2h5.5L13 5.5V14H4z"/><path d="M9.5 2v3.5H13"/><path d="M6 9.5h4M6 11.5h2.5"/>'),
    paste: svg('<rect x="4" y="3.5" width="8.5" height="10.5" rx="1"/><path d="M6 2.5h4.5v2H6z"/>'),
    cut: svg('<circle cx="4" cy="4" r="2.25"/><circle cx="4" cy="12" r="2.25"/><path d="M5.8 5.4L14 13M5.8 10.6L14 3"/>'),
    duplicate: svg('<rect x="5" y="5" width="9" height="9" rx="1"/><path d="M2 10V2h8M7 9.5h5M9.5 7v5"/>'),
    copy: svg('<rect x="5" y="5" width="8" height="8.5" rx="1"/><path d="M3 10.5V3h7.5"/>'),
    storage: svg('<ellipse cx="8" cy="4" rx="5" ry="2"/><path d="M3 4v4c0 1.1 2.2 2 5 2s5-.9 5-2V4"/><path d="M3 8v4c0 1.1 2.2 2 5 2s5-.9 5-2V8"/>'),
    sync: svg('<path d="M3.5 7.5A4.5 4.5 0 0 1 11 4.5l1.5 1.5"/><path d="M12.5 8.5A4.5 4.5 0 0 1 5 11.5L3.5 10"/><path d="M12.5 3.5V6H10"/><path d="M3.5 12.5V10H6"/>'),
    rename: svg('<path d="M3 10.5L10.5 3l2.5 2.5L5.5 13H3zM9.5 4l2.5 2.5"/>'),
    group: svg('<rect x="2.5" y="2.5" width="4.5" height="4.5"/><rect x="9" y="9" width="4.5" height="4.5"/><path d="M2 10.5V14h3.5M14 5.5V2h-3.5"/>'),
    ungroup: svg('<rect x="2.5" y="2.5" width="4.5" height="4.5"/><rect x="9" y="9" width="4.5" height="4.5"/><path d="M7 7l2 2" stroke-dasharray="1.5 1.5"/>'),
    crop: svg('<path d="M4.5 2v9.5H14"/><path d="M2 4.5h9.5V14"/>'),
    forward: svg('<rect x="2.5" y="5.5" width="7" height="7" rx="0.8"/><rect x="6.5" y="2.5" width="7" height="7" rx="0.8" fill="#1e1e1e"/>'),
    backward: svg('<rect x="6.5" y="2.5" width="7" height="7" rx="0.8"/><rect x="2.5" y="5.5" width="7" height="7" rx="0.8" fill="#1e1e1e"/>'),
    trash: svg('<path d="M3 4.5h10M6 4.5V3h4v1.5M5 4.5v8.5h6V4.5"/>'),
    zoomOut: svg('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4"/>'),
    zoomIn: svg('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4M7 5v4"/>'),
    help: svg('<circle cx="8" cy="8" r="6"/><path d="M6.3 6.2a1.8 1.8 0 0 1 3.4.8c0 1.2-1.7 1.4-1.7 2.5"/><circle cx="8" cy="11.8" r="0.5" fill="currentColor"/>'),
    fullscreen: svg('<path d="M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3"/>'),
    eye: svg('<path d="M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4-6.5-4-6.5-4z"/><circle cx="8" cy="8" r="1.8"/>'),
    eyeOff: svg('<path d="M2 2l12 12"/><path d="M6.5 4.2A7 7 0 0 1 8 4c4.1 0 6.5 4 6.5 4a11 11 0 0 1-2 2.4M4.3 5.7A11 11 0 0 0 1.5 8s2.4 4 6.5 4c1 0 1.9-.2 2.7-.5"/>'),
    chevronDown: svg('<path d="M4 6l4 4 4-4"/>'),
    chevronRight: svg('<path d="M6 4l4 4-4 4"/>'),
    video: svg('<rect x="2" y="3.5" width="12" height="9" rx="1"/><path d="M6.5 6l4 2-4 2z" fill="currentColor" stroke="none"/>'),
    image: svg('<rect x="2" y="3" width="12" height="10" rx="1"/><circle cx="5.5" cy="6" r="1" fill="currentColor" stroke="none"/><path d="M3 11.5l3-3 2.5 2.5 2-2 2.5 2.5"/>'),
    ruler: svg('<path d="M2 5h12v6H2z"/><path d="M5 5v3M8 5v2M11 5v3"/>'),
    panelRight: svg('<rect x="2" y="2.5" width="12" height="11" rx="1"/><path d="M10 2.5v11"/>')
};

export function applyButtonIcons(root = document) {
    root.querySelectorAll('[data-icon]').forEach((el) => {
        const key = el.dataset.icon;
        if (ICONS[key]) {
            el.innerHTML = ICONS[key];
        }
    });
}