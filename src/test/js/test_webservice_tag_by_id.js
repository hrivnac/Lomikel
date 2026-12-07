'use strict';
// "Tag" on a TAG collection (OCol with classifier TAG): the same dialog as the object-vertex Tag, but with an
// empty, editable object id, posted to TagObject.jsp with "create": true (the server adds an object that is
// not yet in the graph when Fink knows it).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const web = path.resolve(__dirname, '../../webservice');
const read = file => fs.readFileSync(path.join(web, file), 'utf8');
// Tag names change: take them from TagNames.txt (same rules as TagObject.jsp), never hard-code them.
const TAG_NAMES = [...new Set(fs.readFileSync(path.resolve(__dirname, '../../java/com/astrolabsoftware/FinkBrowser/Januser/TagNames.txt'), 'utf8')
  .split(/\r?\n/).map(line => line.replace(/#.*/, '').trim()).filter(name => /^[A-Za-z0-9_.-]{1,64}$/.test(name)))];
assert.ok(TAG_NAMES.length >= 1);
const LAST = TAG_NAMES[TAG_NAMES.length - 1];

// 1. Graph: TAG OCols get one Tag action routing the "tagid" sentinel; other OCols and objects are unchanged.
function element(tag) {
  return {tag, children: [], attributes: {}, listeners: {}, textContent: '', value: '', className: '',
    appendChild(c) { this.children.push(c); return c; }, replaceChildren(...c) { this.children = c; },
    setAttribute(k, v) { this.attributes[k] = v; }, addEventListener(k, fn) { this.listeners[k] = fn; }};
}
function graphContext() {
  const controls = Object.fromEntries(['vis','filter','add2graph','clusterize','zoom','stabilize','commands',
    'physics','glayout','glayout_direction','glayout_method','expandTo','expandFrom','removeOld','select']
    .map(id => [id, element(id)]));
  const loads = [];
  const context = vm.createContext({
    document: {getElementById: id => controls[id] || null, createElement: element,
      createTextNode: text => ({tag: '#text', textContent: text})},
    vis: {Network: class {constructor() {this.listeners = {};} on(n, fn) {this.listeners[n] = fn;}
      once() {} isCluster() {return false;} cluster() {} setData() {} setOptions() {} destroy() {}}},
    loadPane: (...args) => loads.push(args), options4Graph: {physics: {enabled: true}}, console, URL, URLSearchParams,
    location: {href: 'https://fink.example/FinkBrowser/index.jsp'}});
  context.window = context;
  for (const file of ['StylesheetDefault.js', 'Stylesheet.js', 'SurveyStylesheet.js', 'GraphView.js'])
    vm.runInContext(read(file), context, {filename: file});
  // Keep the REAL action lists; only replace Gremlin-backed lookups, which need a live server.
  for (const name of ['OCol', 'object']) {
    const node = context.stylesheet.nodes[name];
    node.properties = {};
    for (const key of Object.keys(node.graphics)) if (node.graphics[key] && node.graphics[key].gremlin) node.graphics[key] = ' ';
    node.actions = node.actions.map(a => a.url && a.url.gremlin ? {...a, url: 'Node.jsp?id=1'} : a);
  }
  return {context, controls, loads};
}
function clickVertex(vertex) {
  const g = graphContext();
  g.context.show([vertex]);
  g.context.network.listeners.click({nodes: [vertex.id], edges: []});
  return {...g, tags: g.controls.commands.children.filter(c => c.tag === 'a' && c.textContent === 'Tag')};
}
const ocol = (id, classifier, cls) => ({type: 'vertex', id, label: 'OCol', element: [{key: 'lbl', value: 'OCol'},
  {key: 'classifier', value: classifier}, {key: 'cls', value: cls}, {key: 'flavor', value: ''}, {key: 'survey', value: 'ANY'}]});
{
  const {tags, loads, context} = clickVertex(ocol(11, 'TAG', LAST));
  assert.equal(tags.length, 1, 'a TAG collection has one Tag action');
  assert.equal(tags[0].href, '#');
  assert.notEqual(tags[0].className, 'ws-external-link');
  tags[0].listeners.click({preventDefault() {}});
  assert.deepEqual(loads.map(x => Array.from(x)), [['tag', 'tagid']], 'the click only routes the static sentinel');
  assert.equal(context.nodes[0].label, LAST, 'the collection label is its tag name');
}
for (const classifier of ['FINK', 'FEATURES', '', 'TAG2', 'tag']) {
  const {tags} = clickVertex(ocol(12, classifier, 'x'));
  assert.equal(tags.length, 0, 'no Tag on a ' + classifier + ' collection');
}
{
  const {tags, loads} = clickVertex({type: 'vertex', id: 13, label: 'object', element: [{key: 'lbl', value: 'object'},
    {key: 'objectId', value: '313761043604045880'}]});
  tags[0].listeners.click({preventDefault() {}});
  assert.deepEqual(loads.map(x => Array.from(x)), [['tag', 'tag']], 'object vertices keep their own Tag');
}
// The whitelist accepts "tagid" only for target "tag".
{
  const {context} = graphContext();
  assert.deepEqual({...context.safeGraphAction({name: 'Tag', target: 'tag'}, 'tagid')}, {name: 'Tag', url: 'tagid', target: 'tag'});
  for (const target of ['result', 'table', 'plot', 'external']) assert.equal(context.safeGraphAction({name: 'Tag', target}, 'tagid'), null, target);
  for (const bad of ['tagid?x', 'tagidx', 'TAGID', 'tag id']) assert.equal(context.safeGraphAction({name: 'Tag', target: 'tag'}, bad), null, bad);
  assert.equal(context.finkTagOColAction(null), '');
  assert.equal(context.finkTagOColAction(' TAG '), 'tagid');
}

// 2. workspace.js routes "tagid" to runById, "tag" to run, anything else nowhere.
{
  const calls = [];
  const window = {tagGraphState: {run: () => (calls.push('run'), 'r'), runById: () => (calls.push('runById'), 'b')}};
  const document = {getElementById: () => null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => []};
  window.loadPane = () => calls.push('legacy');
  vm.runInNewContext(read('workspace.js'), {window, document, $() {}, URL, URLSearchParams});
  assert.equal(window.loadPane('tag', 'tagid'), 'b');
  assert.equal(window.loadPane('tag', 'tag'), 'r');
  assert.equal(window.loadPane('tag', 'Node.jsp'), false);
  assert.deepEqual(calls, ['runById', 'run'], 'never the legacy loader');
}

// 3. tag-graph.js runById: editable empty id, convention check, create:true.
function domElement(tag) {
  return {tag, children: [], attributes: {}, listeners: {}, textContent: '', value: '', parentNode: null, open: false, focused: false,
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    removeChild(child) { this.children = this.children.filter(c => c !== child); child.parentNode = null; },
    setAttribute(k, v) { this.attributes[k] = String(v); }, addEventListener(k, fn) { this.listeners[k] = fn; },
    focus() { this.focused = true; }, showModal() { this.open = true; }, close() { this.open = false; if (this.listeners.close) this.listeners.close(); }};
}
function find(node, test) {
  if (test(node)) return node;
  for (const child of node.children || []) { const hit = find(child, test); if (hit) return hit; }
  return null;
}
function tagContext({label = LAST, fill, responder} = {}) {
  const messages = [], requests = [], dialogs = [];
  const selected = {id: 21, label};
  const body = domElement('body');
  const context = vm.createContext({
    console, setTimeout, clearTimeout, AbortController,
    selectedNode: selected, nodes: [selected],
    skyGraphState: {getId: () => null},
    feedbackLine: message => messages.push(message),
    document: {createElement: domElement, body},
    fetch: async (target, options) => {
      requests.push({target, options});
      if (options.method === 'GET') return {ok: true, status: 200, json: async () => ({tags: TAG_NAMES})};
      const sent = JSON.parse(options.body);
      const custom = responder ? await responder(sent) : undefined;
      const reply = custom !== undefined ? custom : {ok: true, survey: sent.objectId.startsWith('ZTF') ? 'ZTF' : 'LSST',
        objectId: sent.objectId, tag: sent.tag, value: sent.value, entries: 1, ocolCreated: false,
        objectCreated: true, finkKind: sent.objectId.startsWith('ZTF') ? 'ZTF' : 'DIA', site: 'CC'};
      return {ok: reply.http === undefined, status: reply.http || 200, json: async () => reply};
    }});
  context.window = context;
  vm.runInContext(read('tag-graph.js'), context, {filename: 'tag-graph.js'});
  const realAppend = body.appendChild.bind(body);
  body.appendChild = child => {
    realAppend(child);
    if (child.tag === 'dialog') {
      dialogs.push(child);
      Promise.resolve().then(() => {
        const field = name => find(child, n => n.attributes.name === name);
        const action = fill ? fill(field, child) : 'submit';
        if (action === 'cancel') find(child, n => n.textContent === 'Cancel').listeners.click();
        else if (action !== 'leave') find(child, n => n.tag === 'form').listeners.submit({preventDefault() {}});
      });
    }
    return child;
  };
  return {context, messages, requests, dialogs, posts: () => requests.filter(r => r.options.method === 'POST')};
}
(async () => {
  // The dialog: empty editable object id (focused), the collection's tag preselected, usual defaults.
  {
    let seen;
    const t = tagContext({fill: (field, dialog) => { const id = field('objectId'); seen = {id, readonly: id.attributes.readonly,
      required: id.attributes.required, value: id.value, focused: id.focused, tag: field('tag').value,
      tagValue: field('value').value, title: find(dialog, n => n.tag === 'h2').textContent}; return 'cancel'; }});
    assert.equal(await t.context.tagGraphState.runById(), false);
    assert.equal(seen.readonly, undefined, 'object id is editable');
    assert.equal(seen.required, 'required');
    assert.equal(seen.value, '', 'object id starts empty');
    assert.equal(seen.focused, true, 'the object id gets the focus');
    assert.equal(seen.tag, LAST, "the collection's own tag is preselected");
    assert.equal(seen.tagValue, '1.0');
    assert.equal(seen.title, 'Tag object', 'the same dialog');
    assert.equal(t.posts().length, 0);
    assert.ok(t.messages.some(m => /cancelled; nothing was written/.test(m)));
  }
  // A label that is not a configured tag name falls back to the first name.
  {
    let tag;
    const t = tagContext({label: 'NotConfigured' + TAG_NAMES.join(''), fill: field => { tag = field('tag').value; return 'cancel'; }});
    await t.context.tagGraphState.runById();
    assert.equal(tag, TAG_NAMES[0]);
  }
  // Typed IDs are trimmed and posted with create:true (ZTF, LSST DIA and LSST SS IDs).
  for (const [typed, id, survey, kind] of [['  ZTF21aaxtctv ', 'ZTF21aaxtctv', 'ZTF', 'a ZTF object'],
                                           ['313761043604045880', '313761043604045880', 'LSST', 'an LSST DIA object'],
                                           ['21163637480633927', '21163637480633927', 'LSST', 'an LSST Solar System object']]) {
    const t = tagContext({fill: field => { field('objectId').value = typed; field('value').value = '0.5'; field('author').value = 'me'; },
      responder: sent => ({ok: true, survey, objectId: sent.objectId, tag: sent.tag, value: sent.value, entries: 1,
        objectCreated: true, finkKind: / Solar System /.test(kind) ? 'SS' : / DIA /.test(kind) ? 'DIA' : 'ZTF', site: 'CC'})});
    assert.equal(await t.context.tagGraphState.runById(), true, typed);
    assert.equal(t.posts().length, 1);
    const {target, options} = t.posts()[0];
    assert.equal(target, 'TagObject.jsp');
    assert.equal(options.headers['X-Fink-Tag'], '1');
    assert.deepEqual(JSON.parse(options.body), {objectId: id, tag: LAST, value: 0.5, author: 'me', annotation: '', ref: '', create: true});
    assert.ok(t.messages.some(m => m.includes(`${id} was not in the graph yet; Fink knows it as ${kind}, so it was added. ${id} is now tagged "${LAST}" (0.5) in the ${survey} graph by the CC server (verified, 1 entry`)), t.messages.join(' | '));
  }
  // An object already in the graph is just tagged.
  {
    const t = tagContext({fill: field => { field('objectId').value = '313761043604045880'; },
      responder: sent => ({ok: true, survey: 'LSST', objectId: sent.objectId, tag: sent.tag, entries: 3, objectCreated: false, finkKind: null})});
    assert.equal(await t.context.tagGraphState.runById(), true);
    assert.ok(t.messages.some(m => /^Tag: 313761043604045880 is now tagged/.test(m) && !/not in the graph yet/.test(m)), t.messages.join(' | '));
  }
  // IDs not following the naming conventions keep the dialog open and post nothing.
  for (const bad of ['', 'ZTF21AAXTCTV', 'ZTF21aaxtct', 'ZTF21aaxtctvv', 'ztf21aaxtctv', '0313761043604045880', '12ab',
                     '1'.repeat(20), "1');g.V().drop();//", '3137 61043604045880']) {
    let dialogRef;
    const t = tagContext({fill: (field, dialog) => { field('objectId').value = bad; dialogRef = dialog; return 'submit-then-check'; }});
    const running = t.context.tagGraphState.runById();
    await new Promise(r => setImmediate(r));
    assert.match(find(dialogRef, n => n.attributes.class === 'tag-dialog-error').textContent, /must be a ZTF object id .* LSST diaObjectId or ssObjectId/, bad);
    assert.equal(dialogRef.open, true, 'dialog stays open for ' + JSON.stringify(bad));
    find(dialogRef, n => n.textContent === 'Cancel').listeners.click();
    assert.equal(await running, false);
    assert.equal(t.posts().length, 0, bad);
  }
  // Refusals of the owner (unknown to Fink, Fink unreachable) say that nothing was written.
  for (const [reply, pattern] of [[{http: 404, error: 'Object 313761043604045881 is not known to Fink (LSST)'}, /Tag failed for 313761043604045881: Object 313761043604045881 is not known to Fink \(LSST\); nothing was written/],
                                  [{http: 503, error: 'The Fink ZTF API could not be asked whether object ZTF21aaxtctv exists'}, /could not be asked whether object ZTF21aaxtctv exists; nothing was written/],
                                  [{http: 400, error: 'Object ID is neither a ZTF nor an LSST object ID'}, /neither a ZTF nor an LSST object ID; nothing was written/]]) {
    const typed = /ZTF21/.test(pattern.source) ? 'ZTF21aaxtctv' : '313761043604045881';
    const t = tagContext({fill: field => { field('objectId').value = typed; }, responder: () => reply});
    assert.equal(await t.context.tagGraphState.runById(), false);
    assert.ok(t.messages.some(m => pattern.test(m)), t.messages.join(' | '));
  }
  // A reply about another object is not trusted.
  {
    const t = tagContext({fill: field => { field('objectId').value = 'ZTF21aaxtctv'; },
      responder: sent => ({ok: true, survey: 'ZTF', objectId: 'ZTF21aaaaaaa', tag: sent.tag, entries: 1})});
    assert.equal(await t.context.tagGraphState.runById(), false);
    assert.ok(t.messages.some(m => /Unexpected tag response/.test(m)));
  }
  // No live selection: nothing is asked or sent.
  {
    const t = tagContext(); t.context.nodes.length = 0;
    assert.equal(await t.context.tagGraphState.runById(), false);
    assert.equal(t.requests.length, 0);
    assert.ok(t.messages.some(m => /select a live TAG collection/.test(m)));
  }
  // One dialog at a time across both Tag variants.
  {
    const t = tagContext({fill: () => 'leave'});
    const first = t.context.tagGraphState.runById();
    await new Promise(r => setImmediate(r));
    assert.equal(await t.context.tagGraphState.runById(), false);
    assert.equal(await t.context.tagGraphState.run(), false);
    find(t.dialogs[0], n => n.textContent === 'Cancel').listeners.click();
    assert.equal(await first, false);
  }
  assert.match(read('GraphView.jsp'), /tag-graph\.js\?v=tag-dialog-5/);
  assert.match(read('GraphView.jsp'), /SurveyStylesheet\.js\?v=survey-colors-6/);
  assert.match(read('GraphView.jsp'), /GraphView\.js\?v=canonical-9/);
  assert.match(read('index.jsp'), /workspace\.js\?v=canonical-4/);
  console.log('Tag on TAG collections: editable object id, naming conventions, create:true posted to TagObject.jsp');
})().catch(error => { console.error(error); process.exit(1); });
