# InkRef Studio • first implementation build

This is a development update to InkRef Selection Update. It includes source code and the original Haxe launcher sources. No native executable is included.

## Run locally

Back up important boards as a .refink file in your existing app before upgrading. Extract the whole ZIP to a new folder. From the folder containing index.html, run the following command on Windows.

    py -m http.server 8000 --bind 127.0.0.1

On Linux or macOS use python3 instead of py. Open http://localhost:8000/ in a current desktop browser. A different hostname, port or profile has separate browser storage. To try an independent test workspace use port 8011 instead. The app uses ES modules and IndexedDB and needs a local web server. If a previous PWA shell appears, close previous tabs and reload after the service worker updates. Avoid clearing site data.

## First five minutes

1. Import two images. Imported raster images now use their aspect ratio. Newly embedded objects are selected.
2. Press F9, try a masonry layout, match heights and adjust spacing. Apply or cancel. F9 opens arrangement with saved settings.
3. Press F3, type “align” and choose a result. Star an action to pin it in Q. Right-click the canvas for a filtered action list. Search “Customize shortcuts” for extra bindings.
4. Use Ctrl+Alt+G, X, 200, Enter to move the selection 200 board units right. Ctrl+Alt+R rotates in degrees. Ctrl+Alt+S accepts a scale factor. Escape cancels. Search “Toggle Blender keymap” to use plain G/R/S instead. The original tools remain accessible through numeric keys and menus.
5. Draw over an image. Box-select the image and ink. Drag right to enclose, left to intersect. Use F3 → Attach ink to image. Move or resize the image. To release the ink select its strokes and use Detach selected ink.
6. Press Home to frame all, Numpad decimal to frame selection, / to isolate, Shift+B for bookmarks, Shift+J for the navigator, and Shift+Tab for canvas-only mode. Alt+Left and Alt+Right revisit recorded views if available in your browser.
7. Use Ctrl+Z and Ctrl+Shift+Z. Search “Edit history” to jump to a previous board edit. Shift+D duplicates with an offset. Ctrl+A, Ctrl+Shift+A and Ctrl+I select, clear and invert.

## Finding the other tools

Search in F3 for the following actions.

- **Image** — Crop images, Image adjustments, Flip, Reset adjustments, Rotate, Normalize. Crop changes the part of the original shown inside the existing frame. The preview uses the source or its proxy.
- **Study** — Compare two references using split, side by side, difference, blink or onion skin. Timed reference study cycles selected images. These tools use original views or proxies and ignore board crop and filters.
- **Color** — Extract dominant palette uses a small sampled image and quantized RGB bins. Click a swatch for ink or copy CSS.
- **Ink and text** — Brush settings and presets, Recolor selected strokes, Set selected stroke size, Format selected labels. Lasso includes visible unlocked items whose centers fall inside it.
- **Video** — Set frame rate for time-based stepping, Video markers, Capture frame as image. Frame stepping is approximate for variable frame rates.
- **Assets** — Import folder, Find duplicate references by content hash, Edit reference metadata. Filter Elements by name, type, tag, notes or source. Expand collapsed groups before searching their children. Plain text and Markdown imports become plain labels.
- **Project** — Export image options offers PNG, JPG or WebP and selection, viewport or board regions. Separate ink and references or include both. Original PNG and PDF commands are still available.
- **Floating references** — PiP uses selected media when available and skips hidden objects. Requires Document Picture-in-Picture support.

## Storage and recovery

The × closes a tab. Use Boards to reopen it. Right-click a tab to duplicate, rename or delete it. Loading a bundle offers merge or replace. A merge assigns new board IDs. Reset, deletion, restore, sync and project imports take local checkpoints. The F3 recovery commands create or restore checkpoints. The latest eight are kept, with up to three automatic checkpoints taken at five-minute intervals when edits are pending and the workspace is idle at the check.

Session history is per board, with a limit of 80 prior edits and an approximate 32 MiB snapshot budget per board, excluding the minimum current snapshot. Checkpoints persist locally and share stored media. Reset retains recovery data. Garbage collection protects checkpoint and history references. Recovery is local to one browser profile and origin. Export separate .refink backups. Avoid editing the same workspace in multiple tabs.

## Verification

Run node --test tests/*.mjs with Node 24. Tests cover model operations, mocked application startup and controls, group behavior, geometry, history, recovery retention, archive round trips, validation and shell wiring. Browser rendering, IndexedDB durability, WebDAV, PiP, PDF and hardware input require additional checks.

An optional Playwright smoke test is in tests/browser.py. It uses an isolated profile with a test workspace. Start the server on localhost:8011, install Python Playwright and its Chromium browser, then run python tests/browser.py. This test was prepared but could not be run here.

## Roadmap still open

This build starts the roadmap. The following work remains, including additional refinements to the features above.

- M01–M04 — crash simulation and quota recovery, configurable history budgets, geometry-aware shape rotation, individual pivots, full stroke/selection filters, and history for project-wide operations. Current rectangle and ellipse ink shapes are described by two points and cannot represent arbitrary rotation faithfully.
- M05–M10 — draggable navigator, multi-level isolation, general repeat/adjust-last, full keymap editing, pie menus, additional packing and snapping modes, crop presets and straightening, nested groups and draggable hierarchy.
- M11–M15 — automatic attachment while drawing, annotation layers, a live mirrored reference window, advanced brush and eraser engines, image-space alignment, calibrated comparison and artist overlays. Attached ink follows frame geometry, independent of crop and mirror changes.
- M16–M20 — launcher, templates, cross-board transfers, full asset browser, relinking, animation timelines, onion skin across video frames, batch export, artboards and dockable layouts.
- M21–M25 — expanded touch gestures, conflict resolution and offline sync queues, 3D calibration, presentation paths, onboarding, full accessibility audit, large-board benchmarks and real-device regression testing.

The original PDF integration still depends on the PDF.js runtime that was not bundled with the input. The supplied Haxe launcher has not been built or tested. Browser-reserved shortcuts can vary. Use the Commands button if a key is intercepted.
