# Group container update
- Select images/text and ink with Box Select (M), then Ctrl+G creates a named container. You can also group ink-only selections.
- Drag the group header to move its contents as one unit. Click its header or Elements row to select the group directly. No separate edit mode; the rest of the board stays visible. Click outside or press Esc to deselect.
- Draw, paste, or add labels/media while a group is selected to put them into that group.
- Expand a group in Elements to see its individual items and strokes. Click a child to select it directly.
- New text labels open inline editing immediately. Double-click existing labels to edit. Click outside or Ctrl+Enter to finish.
- The group's eye button hides the entire container. Delete a selected group or click its trash button to choose group-only deletion or deleting all children. Ungroup still keeps the children.
- Groups are single-level containers in this release; nested groups are not implemented.

Existing strokes can be grouped manually; pre-existing free ink is not automatically assigned by position.

## Run on Windows
Stop your old Python HTTP server, extract the archive, open a terminal in the extracted directory, and run:
```
py -m http.server 8000
```
Open http://localhost:8000/ (use your existing host and port if you want access to the same browser-stored workspace). If an old PWA service worker still serves stale assets, use the browser's developer tools to unregister the service worker and reload; do not clear IndexedDB/site data unless you have a backup.

## Automated checks (Node.js 22+)
```
node tests/groups.test.mjs
node tests/elements-refresh.test.mjs
node tests/container-and-text.test.mjs
node tests/project-wiring.test.mjs
```
These cover model and simulated-DOM behavior, not a real browser end-to-end test.
