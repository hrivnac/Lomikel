'use strict';
// "Selection actions": links applied to all visible graph elements of the selected element's type
// (Table, SkyView, Cutouts) carry the table symbol; actions on the selected element only (Show,
// LightCurve, Venn, Tag) and external links (arrow) do not.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const web = path.resolve(__dirname, '../../webservice');
const read = file => fs.readFileSync(path.join(web, file), 'utf8');
function element(tag) {
  return {tag, children: [], attributes: {}, listeners: {}, textContent: '', value: '', className: '',
    appendChild(c) { this.children.push(c); return c; }, replaceChildren(...c) { this.children = c; },
    setAttribute(k, v) { this.attributes[k] = v; }, addEventListener(k, fn) { this.listeners[k] = fn; }};
}
const loaded = [];
const controls = Object.fromEntries(['vis','filter','add2graph','clusterize','zoom','stabilize','commands',
  'physics','glayout','glayout_direction','glayout_method','expandTo','expandFrom','removeOld','select']
  .map(id => [id, element(id)]));
const context = vm.createContext({
  document: {getElementById: id => controls[id] || null, createElement: element,
    createTextNode: text => ({tag: '#text', textContent: text})},
  vis: {Network: class {constructor() {this.listeners = {};} on(n, fn) {this.listeners[n] = fn;}
    once() {} isCluster() {return false;} cluster() {} setData() {} setOptions() {} destroy() {}}},
  loadPane(pane, url) { loaded.push([pane, url]); }, options4Graph: {physics: {enabled: true}}, console, URL,
  URLSearchParams, location: {href: 'https://fink.example/FinkBrowser/index.jsp'}});
context.window = context;
for (const file of ['StylesheetDefault.js', 'Stylesheet.js', 'SurveyStylesheet.js', 'GraphView.js'])
  vm.runInContext(read(file), context, {filename: file});
// Keep the REAL object action list; only replace Gremlin-backed lookups, which need a live server.
const node = context.stylesheet.nodes.object;
node.properties = {};
Object.assign(node.graphics, {label: 'lbl', title: 'title', subtitle: 'subtitle', group: 'group'});
node.actions = node.actions.map(a => a.url && a.url.gremlin ?
  {...a, url: a.url.gremlin.match(/"(\w+\.jsp\?id=)/)[1] + '1'} : a);
const DIA = '313761043604045880';
context.show([{type: 'vertex', id: 1, label: 'object', element: [{key: 'lbl', value: 'object'},
  {key: 'objectId', value: DIA}, {key: 'title', value: DIA}, {key: 'group', value: 'g'}]}]);
context.network.listeners.click({nodes: [1], edges: []});
const links = controls.commands.children.filter(c => c.tag === 'a');
const byName = Object.fromEntries(links.map(l => [l.textContent, l]));
for (const name of ['Table', 'SkyView', 'Cutouts']) {
  assert.ok(byName[name], name + ' is offered');
  assert.equal(byName[name].className, 'ws-group-action', name + ' carries the table symbol');
  assert.match(byName[name].attributes['aria-label'], /all visible elements of this type/);
  assert.equal(byName[name].href, '#', name + ' stays inside the application');
}
for (const name of ['Show', 'LightCurve', 'Tag'])
  assert.equal(byName[name].className, '', name + ' acts on the selected element only');
for (const link of links.filter(l => l.target === '_blank'))
  assert.equal(link.className, 'ws-external-link', 'external links keep only the arrow');
// The click still routes to the same pane and URL as before.
byName.Table.listeners.click({preventDefault() {}});
byName.SkyView.listeners.click({preventDefault() {}});
assert.deepEqual(loaded.map(x => Array.from(x)), [['table', 'Nodes.jsp?id=1'], ['skyview', 'd3/skyview.jsp']]);

// Edge actions: the edge Table is a same-label table, Venn is about the selected edge only.
const edge = (name, url, target) => context.safeGraphAction({name, url, target}, url);
assert.equal(edge('Table', 'Edges.jsp?id=5', 'table').group, true);
assert.equal(edge('Venn', 'Venn.jsp?id=5', 'plot').group, undefined);
assert.equal(edge('Show', 'Edge.jsp?id=5', 'result').group, undefined);
assert.equal(edge('LightCurve', 'lightcurve', 'plot').group, undefined);
assert.equal(edge('Info', 'https://example.org/', 'external').group, undefined);
// A stylesheet may state the scope explicitly.
assert.equal(context.safeGraphAction({name: 'X', target: 'result', scope: 'group'}, 'Result.jsp').group, true);
assert.equal(context.safeGraphAction({name: 'X', target: 'table', scope: 'selected'}, 'Nodes.jsp?id=1').group,
  undefined);

// The symbol is four small squares drawn from CSS at the top-right of the link text.
const css = read('panels.css');
const rule = css.match(/a\.ws-group-action::after\s*\{([^}]*)\}/);
assert.ok(rule, 'table-symbol rule exists');
assert.match(rule[1], /vertical-align:super/);
assert.equal((rule[1].match(/linear-gradient\(currentColor, currentColor\)/g) || []).length, 4);
assert.match(read('index.jsp'), /panels\.css\?v=group-actions-1/);
assert.match(read('GraphView.jsp'), /GraphView\.js\?v=canonical-8/);
console.log('Selection actions: Table/SkyView/Cutouts carry the table symbol; selected-only actions do not');
