import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ElementsPanel } from '../src/ui/elementsPanel.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const html = read('index.html');
const css = read('styles.css');
const app = read('src/app.js');
const sw = read('sw.js');
const panel = read('src/ui/elementsPanel.js');

assert.equal(typeof ElementsPanel, 'function');
assert.match(html, /<span>Elements<\/span>/);
assert.match(app, /label: 'Elements'/);
assert.match(html, /Toggle Properties &amp; Elements Dock/);
assert.match(panel, /Hide Element/);
assert.match(panel, /Show Element/);
for (const id of ['elementsBody','elementAddGroupBtn','elementAddTextBtn','elementGroupBtn','elementFwdBtn','elementBackBtn','elementDelBtn']) {
    assert.equal((html.match(new RegExp('id="' + id + '"','g')) || []).length,1, id + ' must exist once');
    assert.ok(app.includes("getElementById('" + id + "')"), id + ' must be wired');
}
for (const cls of ['element-row','element-thumb','element-name','element-mini-btn','elements-list','elements-footer']) {
    assert.ok(css.includes('.' + cls), cls + ' must be styled');
    assert.ok(panel.includes(cls) || html.includes(cls), cls + ' must be used');
}
assert.ok(app.includes("from './ui/elementsPanel.js'"));
assert.ok(sw.includes("'./src/ui/elementsPanel.js'"));
assert.ok(!sw.includes('layersPanel.js'));
assert.ok(!existsSync(new URL('../src/ui/layersPanel.js',import.meta.url)));
const shell = sw.split('const SHELL_ASSETS = [')[1].split('];')[0];
for (const [,asset] of shell.matchAll(/'([^']+)'/g)) {
    assert.ok(existsSync(new URL('../'+asset,import.meta.url)), 'Missing offline shell asset: '+asset);
}
for (const text of [html,app,panel,css,sw]) {
    assert.doesNotMatch(text, /\bLayersPanel\b|\blayersPanel\b|\blayersBody\b|>Layers<|Hide Layer|Show Layer|Add Rich Note|Add Study Sheet/);
}
console.log('PASS: Elements title/menu/tooltips, unique controls, matching styles, renamed module and complete service-worker shell.');

// Group delete is a real three-way dialog, not a destructive default.
assert.match(html, /<dialog id="groupDeleteDialog"/);
assert.match(html, /<form method="dialog"/);
for (const value of ['cancel','group','all']) assert.match(html, new RegExp('value="'+value+'"'));
assert.match(app,/onConfirmGroupDelete: confirmGroupDeletion/);
assert.match(app,/dialog\.showModal\(\)/);
assert.match(panel,/requestGroupDeletion\(\[group\.id\]\)/);
assert.doesNotMatch(panel,/Enter group|Exit group|group-exit|enterGroup|exitGroup/);
console.log('PASS: group deletion dialog has cancel, group-only, and all-children choices; no group edit mode.');
