"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const alertsView = path.resolve(__dirname, "..");

function loadUtils(overrides = {}) {
  const context = {
    URLSearchParams,
    canvas: {width: 3600, height: 1800},
    camera: {currentCenter: {ra: 180, dec: 0}, currentZoom: 1},
    fetchPeriod: 10,
    fetchStart: 48,
    nAlerts: 10,
    magMax: 6,
    fetchLSST: false,
    window: {location: {search: ""}},
    ...overrides,
  };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(alertsView, "utils.js"), "utf8"),
    context,
    {filename: "utils.js"},
  );
  return context;
}

test("sky projection uses one wrapped right-to-left RA convention", () => {
  const context = loadUtils();

  assert.equal(context.signedRaDelta(190, 180), 10);
  assert.equal(context.signedRaDelta(170, 180), -10);
  assert.equal(context.signedRaDelta(359, 1), -2);
  assert.equal(context.raDecToXY(190, 0).x, 1700);
  assert.equal(context.raDecToXY(170, 0).x, 1900);
});

test("screen positions repeat across the horizontal sky boundary", () => {
  const context = loadUtils({
    canvas: {width: 1200, height: 600},
    camera: {currentCenter: {ra: 180, dec: 0}, currentZoom: 1},
  });
  const positions = context.getWrappedScreenPositions({x: 1200, y: 300}, 20);
  const visited = [];
  context.forEachWrappedScreenPosition(
    {x: 1200, y: 300},
    20,
    (x, y) => visited.push([x, y]),
  );

  assert.deepEqual(Array.from(positions, point => point.x), [0, 1200]);
  assert.equal(positions.every(point => point.y === 300), true);
  assert.deepEqual(visited, [[0, 300], [1200, 300]]);
});

test("circular RA bounds keep a seam-crossing group compact", () => {
  const context = loadUtils();
  const bounds = context.getCircularRaBounds([359, 1]);

  assert.equal(bounds.span, 2);
  assert.equal(bounds.center, 0);
  assert.equal(context.interpolateRa(359, 1, 0.5), 0);
});

test("projected sky polylines split at the moving RA seam", () => {
  const context = loadUtils({
    camera: {currentCenter: {ra: 42, dec: 0}, currentZoom: 2},
    canvas: {width: 1200, height: 600},
  });
  const projected = [
    context.raDecToXY(221, 0),
    context.raDecToXY(223, 0),
  ];
  const segments = context.splitProjectedPolyline(projected, 1200);

  assert.equal(Math.abs(projected[1].x - projected[0].x) > 1200, true);
  assert.deepEqual(Array.from(segments, segment => segment.length), [1, 1]);
});

test("Fink start dates are formatted in UTC", () => {
  const context = loadUtils();
  const now = new Date("2026-07-01T12:00:00+02:00");

  assert.equal(context.formatStartDateUtc(48, now), "2026-06-29 10:00:00");
});

test("runtime alert settings accept only nonblank bounded integers", () => {
  const context = loadUtils();
  const valid = vm.runInContext(`parseAlertSettings({
    fetchPeriod: "15",
    fetchStart: "72",
    nAlerts: "20",
    magMax: "5"
  })`, context);

  assert.deepEqual(JSON.parse(JSON.stringify(valid)), {
    fetchPeriod: 15,
    fetchStart: 72,
    nAlerts: 20,
    magMax: 5,
  });
  const serverContext = loadUtils({latestAlertsAvailable: true});
  assert.deepEqual(
    JSON.parse(JSON.stringify(vm.runInContext(`parseAlertSettings({
      fetchPeriod: "0", fetchStart: "0", nAlerts: "10", magMax: "6"
    })`, serverContext))),
    {fetchPeriod: 0, fetchStart: 0, nAlerts: 10, magMax: 6},
  );
  assert.throws(
    () => vm.runInContext(`parseAlertSettings({
      fetchPeriod: "0", fetchStart: "0", nAlerts: "10", magMax: "6"
    })`, context),
    /fetchStart must be between 1 and 720/,
  );
  for (const candidate of [
    {fetchPeriod: "", fetchStart: "48", nAlerts: "10", magMax: "6"},
    {fetchPeriod: "1.5", fetchStart: "48", nAlerts: "10", magMax: "6"},
    {fetchPeriod: "-1", fetchStart: "48", nAlerts: "10", magMax: "6"},
    {fetchPeriod: "10", fetchStart: "-1", nAlerts: "10", magMax: "6"},
    {fetchPeriod: "10", fetchStart: "721", nAlerts: "10", magMax: "6"},
    {fetchPeriod: "10", fetchStart: "48", nAlerts: "101", magMax: "6"},
    {fetchPeriod: "10", fetchStart: "48", nAlerts: "10", magMax: "7"},
  ]) {
    context.candidate = candidate;
    assert.throws(() => vm.runInContext("parseAlertSettings(candidate)", context), /must be an integer|between/);
  }
});

test("safe standalone defaults are used before server capability detection", () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(alertsView, "params.js"), "utf8"), context, {filename: "params.js"});

  assert.equal(vm.runInContext("fetchPeriod", context), 10);
  assert.equal(vm.runInContext("fetchStart", context), 48);
  assert.equal(vm.runInContext("fetchLSST", context), false);
  assert.equal(vm.runInContext("latestAlertsAvailable", context), false);
});

test("portal links allow only known surveys and encode API object identifiers", () => {
  const context = loadUtils();
  const hostileId = 'bad\"><img src=x onerror=alert(1)>';

  assert.equal(
    context.getPortalUrl({survey: "ZTF", objectId: hostileId}),
    `https://ztf.fink-portal.org/${encodeURIComponent(hostileId)}`,
  );
  assert.equal(context.getPortalUrl({survey: "LSST", objectId: "123"}), "https://lsst.fink-portal.org/123");
  assert.equal(context.getPortalUrl({survey: "unknown", objectId: "123"}), null);
});

function loadDrawing(overrides = {}) {
  const noop = () => {};
  const legend = {replaceChildren: noop};
  const context = loadUtils({
    classes: {},
    flashes: [],
    document: {
      createElement: () => ({append: noop, style: {}}),
      getElementById: () => legend,
    },
    ctx: {
      arc: noop, beginPath: noop, closePath: noop, fill: noop,
      fillText: noop, lineTo: noop, moveTo: noop, restore: noop,
      save: noop, stroke: noop,
    },
    ...overrides,
  });
  for (const file of ["consts.js", "drawing.js"]) {
    vm.runInContext(
      fs.readFileSync(path.join(alertsView, file), "utf8"),
      context,
      {filename: file},
    );
  }
  return context;
}

test("static sky geometry is generated once and reused by draw calls", () => {
  const context = loadDrawing();
  const before = vm.runInContext("staticSkyGeometry", context);

  vm.runInContext("drawEcliptic(); drawEcliptic(); drawEclipticMonths(); drawGalacticPlane();", context);
  const after = vm.runInContext("staticSkyGeometry", context);

  assert.equal(after, before);
  assert.equal(before.ecliptic.length, 361);
  assert.equal(before.eclipticMonths.length, 12);
  assert.equal(before.galacticPlane.length, 361);
});

test("generated sky curves stay seam-safe across camera centers and zooms", () => {
  const context = loadDrawing();
  const curves = vm.runInContext("[staticSkyGeometry.ecliptic, staticSkyGeometry.galacticPlane]", context);

  for (const center of [0, 42, 90, 180, 270, 359]) {
    for (const zoom of [1, 2, 8]) {
      context.camera.currentCenter.ra = center;
      context.camera.currentZoom = zoom;
      for (const curve of curves) {
        context.curve = curve;
        const segments = vm.runInContext(
          "splitProjectedPolyline(curve.map(([ra, dec]) => raDecToXY(ra, dec)), canvas.width)",
          context,
        );
        for (const segment of segments) {
          for (let i = 1; i < segment.length; i++) {
            assert.equal(Math.abs(segment[i].x - segment[i - 1].x) < context.canvas.width / 2, true);
          }
        }
      }
    }
  }
});

test("reduced-motion stars do not sparkle between frames", () => {
  let now = 0;
  const points = [];
  const noop = () => {};
  const context = loadDrawing({
    Date: {now: () => now},
    ctx: {
      beginPath: noop, closePath: noop, fill: noop,
      lineTo: (x, y) => points.push([x, y]),
    },
  });

  vm.runInContext('drawStar(0, 0, 10, "255,255,255", 1, 0, 5, false);', context);
  const firstFrame = points.splice(0);
  now = 100;
  vm.runInContext('drawStar(0, 0, 10, "255,255,255", 1, 0, 5, false);', context);
  assert.deepEqual(points, firstFrame);
});

test("background stars repeat across the horizontal sky boundary", () => {
  const arcs = [];
  const noop = () => {};
  const context = loadDrawing({
    prefersReducedMotion: true,
    stars: [{ra: 0, dec: 0, r: 2, proper: "Boundary", alpha: 1, twinkleSpeed: 0}],
    ctx: {
      arc: (x, y) => arcs.push([x, y]),
      beginPath: noop, fill: noop, fillText: noop,
    },
    canvas: {width: 1200, height: 600},
    camera: {currentCenter: {ra: 180, dec: 0}, currentZoom: 1},
  });

  vm.runInContext("drawStars();", context);
  assert.deepEqual(Array.from(arcs, point => point[0]), [0, 1200]);
});

test("background stars keep their screen size when zooming", () => {
  const noop = () => {};
  const radii = zoom => {
    const arcs = [];
    const context = loadDrawing({
      prefersReducedMotion: true,
      stars: [{ra: 180, dec: 0, r: 2, proper: "Center", alpha: 1, twinkleSpeed: 0},
              {ra: 181, dec: 0.5, r: 0.8, proper: "Faint", alpha: 1, twinkleSpeed: 0}],
      ctx: {arc: (x, y, r) => arcs.push(r), beginPath: noop, fill: noop, fillText: noop},
      canvas: {width: 1200, height: 600},
      camera: {currentCenter: {ra: 180, dec: 0}, currentZoom: zoom},
    });
    vm.runInContext("drawStars();", context);
    return arcs;
  };
  for (const zoom of [1, 2, 8, 60]) assert.deepEqual(radii(zoom), [2, 0.8], `zoom ${zoom}`);
});

test("legend DOM is rebuilt only when the active classes change", () => {
  let replacements = 0;
  const legend = {
    replaceChildren(...children) {
      replacements += 1;
      this.children = children;
    },
  };
  const context = loadDrawing({
    classes: {A: "1,2,3", B: "4,5,6"},
    flashes: [{alert: {class: "A"}}],
    document: {
      createElement: tagName => ({tagName, append() {}, style: {}}),
      getElementById: () => legend,
    },
  });

  vm.runInContext("updateLegend(); updateLegend();", context);
  assert.equal(replacements, 1);
  vm.runInContext("flashes.push({alert: {class: 'B'}}); updateLegend();", context);
  assert.equal(replacements, 2);
  assert.equal(legend.children.length, 2);
});

function loadAppForInteraction({withUtils = false, war = false} = {}) {
  const noop = () => {};
  const listeners = new Map();
  const timers = new Map();
  let nextTimerId = 1;
  const makeElement = (tagName = 'div') => ({
    tagName: tagName.toUpperCase(),
    children: [],
    hidden: true,
    style: {},
    attributes: new Map(),
    eventListeners: new Map(),
    addEventListener(type, handler) {
      this.eventListeners.set(type, handler);
      listeners.set(type, handler);
    },
    append(...nodes) {
      for (const node of nodes) { node.parentElement = this; this.children.push(node); }
    },
    contains(node) {
      for (let current = node; current; current = current.parentElement) if (current === this) return true;
      return false;
    },
    focus() { context.document.activeElement = this; },
    emit(type, event = {}) { this.eventListeners.get(type)?.(event); },
    getAttribute(name) { return this.attributes.get(name) ?? null; },
    getBoundingClientRect: () => ({left: 0, top: 0, width: 1200, height: 600}),
    getContext: () => ({
      arc: noop, beginPath: noop, clearRect: noop, fill: noop, fillRect: noop,
      fillText: noop, lineTo: noop, moveTo: noop, restore: noop, save: noop,
      stroke: noop, strokeRect: noop,
    }),
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    },
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
  });
  const elements = new Map([
    ["sky", makeElement()], ["overview", makeElement()], ["tooltip", makeElement()],
    ["btnLSST", makeElement()], ["btnZTF", makeElement()],
    ["btnDynamic", makeElement()], ["btnWhole", makeElement()], ["btnAllAlerts", makeElement()],
    ["btnSsTrajectory", makeElement()], ["ssTrajectoryStatus", makeElement()],
    ["helpButton", makeElement()], ["logo-help", makeElement()],
    ["recentAlerts", makeElement()], ["viewInfo", makeElement()],
  ]);
  elements.get("sky").width = 1200;
  elements.get("sky").height = 600;
  elements.get("overview").width = 200;
  elements.get("overview").height = 100;
  const context = {
    Math, Date, URLSearchParams, AbortController,
    latestAlertsAvailable: war,
    initialRefreshPromise: Promise.resolve(),
    nAlerts: 3,
    fetchCalls: [],
    fetch(url) {
      context.fetchCalls.push(url);
      return Promise.resolve({ok: true, json: async () => ({ids: []})});
    },
    alertsPool: [], classes: {},
    clearTimeout: id => timers.delete(id),
    document: {
      addEventListener: noop,
      createElement: makeElement,
      createTextNode: text => ({textContent: text}),
      getElementById: id => elements.get(id) || makeElement(),
    },
    drawConstellationLabels: noop, drawConstellations: noop, drawEcliptic: noop,
    drawEclipticMonths: noop, drawGalacticPlane: noop, drawOverview: noop,
    drawSsTrajectories: noop, ssVisibleMarkers: [],
    drawStar: noop, drawStars: noop, getCircularRaBounds: () => ({center: 0, span: 0}),
    interpolateRa: (a, b) => b, normalizeRa: value => value,
    signedRaDelta: (ra, center) => ((ra - center + 540) % 360) - 180,
    raDecToXY: () => ({x: 0, y: 0}), requestAnimationFrame: noop,
    setTimeout(callback, delay) {
      const id = nextTimerId++;
      timers.set(id, {callback, delay});
      return id;
    },
    updateLegend: noop,
    window: {
      addEventListener: noop,
      innerHeight: 600,
      innerWidth: 1200,
      location: {search: ""},
      matchMedia: () => ({matches: false}),
    },
  };
  vm.createContext(context);
  if (withUtils) {
    vm.runInContext(fs.readFileSync(path.join(alertsView, "utils.js"), "utf8"), context, {filename: "utils.js"});
  }
  vm.runInContext(fs.readFileSync(path.join(alertsView, "trajectory.js"), "utf8"), context, {filename: "trajectory.js"});
  vm.runInContext(fs.readFileSync(path.join(alertsView, "app.js"), "utf8"), context, {filename: "app.js"});
  const runTimersAtDelay = delay => {
    const due = [...timers.entries()].filter(([, timer]) => timer.delay === delay);
    for (const [id, timer] of due) {
      timers.delete(id);
      timer.callback();
    }
  };
  return {context, elements, listeners, runTimersAtDelay, timers};
}

test("view and help controls expose their state to keyboard and assistive technology", () => {
  const {context, elements} = loadAppForInteraction();

  vm.runInContext('setCameraMode("whole");', context);
  assert.equal(elements.get("btnDynamic").getAttribute("aria-pressed"), "false");
  assert.equal(elements.get("btnWhole").getAttribute("aria-pressed"), "true");
  vm.runInContext("toggleHelp();", context);
  assert.equal(elements.get("logo-help").hidden, false);
  assert.equal(elements.get("helpButton").getAttribute("aria-expanded"), "true");
});

test("SS trajectory is WAR-only, on by default there, and only toggles drawing", async () => {
  const staticPage = loadAppForInteraction();
  await Promise.resolve();
  assert.equal(staticPage.elements.get("btnSsTrajectory").disabled, true);
  staticPage.elements.get("btnSsTrajectory").emit("click");
  assert.deepEqual(staticPage.context.fetchCalls, []);
  assert.equal(vm.runInContext("ssTrajectoryEnabled", staticPage.context), false);

  const serverPage = loadAppForInteraction({war: true});
  await Promise.resolve();
  const {context, elements} = serverPage;
  assert.equal(elements.get("btnSsTrajectory").disabled, false);
  assert.equal(elements.get("btnSsTrajectory").getAttribute("aria-pressed"), "true");
  assert.equal(vm.runInContext("ssTrajectoryEnabled", context), true);
  elements.get("btnSsTrajectory").emit("click");
  assert.equal(elements.get("btnSsTrajectory").getAttribute("aria-pressed"), "false");
  assert.equal(vm.runInContext("ssTrajectoryEnabled", context), false);
  assert.deepEqual(context.fetchCalls, [], "the button never loads data itself");
  assert.equal(elements.get("btnDynamic").getAttribute("aria-pressed"), "true");
  assert.equal(elements.get("btnAllAlerts").getAttribute("aria-pressed"), "false");
  elements.get("btnSsTrajectory").emit("click");
  assert.equal(elements.get("btnSsTrajectory").getAttribute("aria-pressed"), "true");
});

test("All alerts is an independent toggle alongside both camera modes", () => {
  const html = fs.readFileSync(path.join(alertsView, "index.html"), "utf8");
  assert.match(html, /id="btnAllAlerts"[^>]+aria-pressed="false"[^>]*>All alerts<\/button>/);
  const {context, elements} = loadAppForInteraction();
  const all = elements.get("btnAllAlerts");
  assert.equal(all.getAttribute("aria-pressed"), "false");
  all.emit("click");
  assert.equal(all.getAttribute("aria-pressed"), "true");
  elements.get("btnWhole").emit("click");
  assert.equal(elements.get("btnWhole").getAttribute("aria-pressed"), "true");
  assert.equal(all.getAttribute("aria-pressed"), "true");
  elements.get("btnDynamic").emit("click");
  assert.equal(elements.get("btnDynamic").getAttribute("aria-pressed"), "true");
  assert.equal(all.getAttribute("aria-pressed"), "true");
  all.emit("click");
  assert.equal(all.getAttribute("aria-pressed"), "false");
  assert.equal(elements.get("btnDynamic").getAttribute("aria-pressed"), "true");
  assert.equal(vm.runInContext("showAllAlerts", context), false);
});

test("LSST and ZTF toggles precede Follow alerts and both start switched on", () => {
  const html = fs.readFileSync(path.join(alertsView, "index.html"), "utf8");
  const controls = html.match(/<nav id="controls"[\s\S]*?<\/nav>/)[0];
  const ids = Array.from(controls.matchAll(/<button id="([^"]+)"/g), match => match[1]);
  assert.deepEqual(ids, ["btnLSST", "btnZTF", "btnDynamic", "btnWhole", "btnAllAlerts", "btnSsTrajectory"]);
  assert.match(controls, /id="btnLSST"[^>]+aria-pressed="true"[^>]*>LSST<\/button>/);
  assert.match(controls, /id="btnZTF"[^>]+aria-pressed="true"[^>]*>ZTF<\/button>/);
  const {context, elements} = loadAppForInteraction();
  assert.equal(elements.get("btnLSST").getAttribute("aria-pressed"), "true");
  assert.equal(elements.get("btnZTF").getAttribute("aria-pressed"), "true");
  assert.equal(vm.runInContext("isSurveyShown('LSST') && isSurveyShown('ZTF')", context), true);
});

test("survey toggles switch each survey's alerts off and on without touching other controls", () => {
  const {context, elements} = loadAppForInteraction({withUtils: true});
  const ztf = {"v:survey": "ZTF", "i:objectId": "ZTF-one", "i:jd": 1, "i:ra": 20, "i:dec": 0, "v:classification": "SN candidate"};
  const lsst = {"v:survey": "LSST", "r:diaObjectId": "LSST-two", "r:midpointMjdTai": 2, "r:ra": 21, "r:dec": 0, "v:classification": "LSST DIA source"};
  context.alertsPool = [ztf, lsst];
  const flashSurveys = () => Array.from(vm.runInContext("flashes.map(flash => flash.alert.survey)", context));
  const listed = () => elements.get("recentAlerts").children.map(item =>
    item.children.length ? item.children.map(child => child.textContent).join("") : item.textContent);
  vm.runInContext("addRecentAlert(alertFromRow(alertsPool[0])); addRecentAlert(alertFromRow(alertsPool[1]));" +
    "flashes.push(new Flash(alertFromRow(alertsPool[0])), new Flash(alertFromRow(alertsPool[1])));", context);
  assert.deepEqual(flashSurveys(), ["ZTF", "LSST"]);

  elements.get("btnZTF").emit("click");
  assert.equal(elements.get("btnZTF").getAttribute("aria-pressed"), "false");
  assert.equal(elements.get("btnLSST").getAttribute("aria-pressed"), "true");
  assert.deepEqual(flashSurveys(), ["LSST"], "a switched-off survey stops flashing at once");
  assert.deepEqual(listed(), ["LSST LSST-two — DIA"]);
  for (let i = 0; i < 30; i++) vm.runInContext("generateAlert()", context);
  assert.equal(flashSurveys().every(survey => survey === "LSST"), true, "new flashes come only from shown surveys");

  elements.get("btnAllAlerts").emit("click");
  const markerIds = () => Array.from(vm.runInContext("getVisibleAlerts().map(marker => marker.alert.objectId)", context));
  assert.deepEqual(markerIds(), ["LSST-two"]);
  assert.deepEqual(listed(), ["LSST LSST-two — DIA"]);
  elements.get("btnZTF").emit("click");
  assert.deepEqual(markerIds(), ["ZTF-one", "LSST-two"], "switching on restores the loaded alerts at once");
  assert.deepEqual(listed(), ["ZTF ZTF-one — SN candidate", "LSST LSST-two — DIA"]);

  elements.get("btnLSST").emit("click");
  elements.get("btnZTF").emit("click");
  assert.deepEqual(markerIds(), []);
  assert.deepEqual(listed(), ["Waiting for alerts…"]);
  assert.equal(vm.runInContext("updateCamera(); camera.targetZoom", context) >= 1, true);
  assert.equal(elements.get("btnAllAlerts").getAttribute("aria-pressed"), "true");
  assert.equal(elements.get("btnDynamic").getAttribute("aria-pressed"), "true");
  assert.deepEqual(context.fetchCalls, [], "toggles never load data themselves");
  // The full pool is kept, so nothing has to be refetched when a survey returns.
  assert.equal(context.alertsPool.length, 2);
  elements.get("btnLSST").emit("click");
  assert.deepEqual(markerIds(), ["LSST-two"]);
});

test("switching LSST off also hides SS trajectories and their camera anchors", () => {
  const {context, elements} = loadAppForInteraction({withUtils: true, war: true});
  context.trajectory = {objectId: "21164706692739143", latestMjd: 20, points: [
    {sourceId: "old-source", mjd: 10, ra: 100, dec: 0},
    {sourceId: "new-source", mjd: 20, ra: 101, dec: 0},
  ]};
  vm.runInContext(`ssTrajectoryEnabled = true;
    ssTrajectories.set(trajectory.objectId, trajectory);
    ssAlertCandidates = new Map([[trajectory.objectId, {objectId: trajectory.objectId, latestMjd: 20, fallback: null}]]);
    alertsPool = getSsAlertRows();`, context);
  elements.get("btnAllAlerts").emit("click");
  const shown = () => vm.runInContext(
    "[getVisibleSsTrajectories(getVisibleAlerts()).length, getSsTrajectoryCameraAnchors(getVisibleAlerts()).length]", context);
  assert.equal(shown()[0], 1);
  assert.equal(shown()[1] > 0, true);
  elements.get("btnLSST").emit("click");
  assert.deepEqual(Array.from(shown()), [0, 0]);
  elements.get("btnZTF").emit("click");
  elements.get("btnZTF").emit("click");
  assert.deepEqual(Array.from(shown()), [0, 0], "ZTF does not affect LSST SS histories");
  elements.get("btnLSST").emit("click");
  assert.equal(shown()[0], 1);
});

test("All alerts lists one row per SS alert, also when its marker overlaps a DIA alert", () => {
  const {context, elements} = loadAppForInteraction({withUtils: true, war: true});
  context.trajectory = {objectId: "21164706692739143", latestMjd: 20, points: [
    {sourceId: "old-source", mjd: 10, ra: 100, dec: 0},
    {sourceId: "new-source", mjd: 20, ra: 101, dec: 0},
  ]};
  vm.runInContext(`ssTrajectories.set(trajectory.objectId, trajectory);
    ssAlertCandidates = new Map([[trajectory.objectId, {objectId: trajectory.objectId, latestMjd: 20, fallback: null}]]);
    alertsPool = [{"v:survey": "LSST", "r:diaObjectId": "0", "r:midpointMjdTai": 20,
      "r:ra": 101, "r:dec": 0, "v:classification": "LSST DIA source"}, ...getSsAlertRows()];`, context);
  elements.get("btnAllAlerts").emit("click");
  const rows = () => elements.get("recentAlerts").children.map(item => item.children.map(child => child.textContent).join(""));
  assert.deepEqual(rows(), ["LSST 0 — DIA", "LSST 21164706692739143 — SS"]);
  assert.equal(elements.get("recentAlerts").children[1].className, "ss-trajectory-item");
  assert.equal(elements.get("recentAlerts").children[1].children.some(child => child.tagName === "A"), false);
  vm.runInContext('stopSsTrajectoryLoad(); renderRecentAlerts()', context);
  assert.deepEqual(rows(), ["LSST 0 — DIA", "LSST 21164706692739143 — SS"], "hiding histories keeps the SS alert");
});

test("list preserves ZTF and future LSST class names, while SS tooltips retain each MJD", () => {
  const {context, elements} = loadAppForInteraction({withUtils: true});
  context.alertsPool = [
    {"v:survey": "ZTF", "i:objectId": "ZTF-one", "i:jd": 1, "i:ra": 20, "i:dec": 0, "v:classification": "SN candidate"},
    {"v:survey": "LSST", "r:diaObjectId": "LSST-two", "r:midpointMjdTai": 2, "r:ra": 21, "r:dec": 0, "v:classification": "future_lsst_class"},
  ];
  elements.get("btnAllAlerts").emit("click");
  const rows = elements.get("recentAlerts").children.map(item => item.children.map(child => child.textContent).join(""));
  assert.deepEqual(rows, ["ZTF ZTF-one — SN candidate", "LSST LSST-two — future_lsst_class"]);
  const drawing = fs.readFileSync(path.join(alertsView, "drawing.js"), "utf8");
  assert.match(drawing, /jd: `MJD \$\{point\.mjd\} · source \$\{point\.sourceId\}`/);
  for (const mjd of [10, 20]) {
    context.ssAlert = {survey: "LSST", objectId: "123", class: "LSST SS source", jd: `MJD ${mjd} · source source-${mjd}`};
    vm.runInContext('showAlertTooltip({alert: ssAlert}, 10, 20)', context);
    assert.match(elements.get("tooltip").children[1].textContent, new RegExp(`MJD ${mjd} · source source-${mjd}`));
  }
});

test("All alerts grows as SS histories of arriving alerts load", async () => {
  const {context, elements} = loadAppForInteraction({withUtils: true, war: true});
  let releaseSecond;
  const calls = [];
  context.fetch = async url => {
    calls.push(url);
    if (url.includes('id=123')) return {ok: true, json: async () => ({objectId: '123', sources: [
      {sourceId: '1', mjd: 10, ra: 100, dec: 0},
    ]})};
    return new Promise(resolve => {
      releaseSecond = () => resolve({ok: true, json: async () => ({objectId: '456', sources: [
        {sourceId: '2', mjd: 11, ra: 101, dec: 0},
      ]})});
    });
  };
  vm.runInContext('function rebuildAlertsPool() { alertsPool = getSsAlertRows(); }', context);
  elements.get('btnAllAlerts').emit('click');
  const pending = vm.runInContext(`updateSsAlertCandidates([
    {objectId: "456", latestMjd: 11, fallback: null}, {objectId: "123", latestMjd: 10, fallback: null}])`, context);
  for (let i = 0; i < 20 && !releaseSecond; i++) await new Promise(resolve => setImmediate(resolve));
  const rows = () => (vm.runInContext('getVisibleAlerts()', context), elements.get('recentAlerts').children
    .map(item => item.children.map(child => child.textContent).join('')));
  assert.deepEqual(calls, ['SSTrajectory.jsp?id=456', 'SSTrajectory.jsp?id=123'].slice(0, calls.length));
  assert.equal(typeof releaseSecond, 'function');
  releaseSecond();
  await pending;
  assert.deepEqual(rows(), ['LSST 456 — SS', 'LSST 123 — SS']);
});

test("all-alert markers persist, refresh with the loaded pool, and remain interactive", () => {
  const {context, elements} = loadAppForInteraction({withUtils: true});
  const rows = [
    {"v:survey": "ZTF", "i:ra": 359, "i:dec": 10, "i:objectId": "ZTF-one", "i:jd": 1, "v:classification": "SN candidate"},
    {"v:survey": "LSST", "r:ra": 1, "r:dec": -10, "r:diaObjectId": "LSST-two", "r:midpointMjdTai": 2, "v:classification": "LSST DIA source"},
    {"v:survey": "ZTF", "i:ra": "invalid", "i:dec": 0, "i:objectId": "bad"},
    {"v:survey": "ZTF", "i:ra": "  ", "i:dec": 0, "i:objectId": "blank"},
  ];
  context.alertsPool = rows;
  elements.get("btnAllAlerts").emit("click");
  const result = vm.runInContext(`(() => {
    const markers = getVisibleAlerts();
    camera.mode = "dynamic";
    updateCamera();
    const follow = {...camera.targetCenter, zoom: camera.targetZoom};
    setCameraMode("whole"); // Whole sky resets the view to the full sky
    updateCamera();
    const whole = {...camera.targetCenter, zoom: camera.targetZoom};
    markers.forEach(marker => marker.draw());
    const first = markers[0];
    first.startTime = Date.now() - 60000;
    first.draw();
    return {ids: markers.map(marker => marker.alert.objectId), follow, whole,
      interactive: findFlashAt(first.pos.x, first.pos.y) === first,
      persisted: first.positions.length > 0};
  })()`, context);
  assert.deepEqual(Array.from(result.ids), ["ZTF-one", "LSST-two"]);
  assert.equal(result.follow.ra, 0);
  assert.equal(result.whole.ra, 180);
  assert.equal(result.whole.zoom, 1);
  assert.equal(result.interactive, true);
  assert.equal(result.persisted, true);
  context.alertsPool = [rows[1]];
  assert.deepEqual(Array.from(vm.runInContext("getVisibleAlerts().map(marker => marker.alert.objectId)", context)), ["LSST-two"]);
  elements.get("btnAllAlerts").emit("click");
  assert.equal(vm.runInContext("getVisibleAlerts() === flashes", context), true);
  // A cached pool must restore the full list when toggled on again.
  vm.runInContext('addRecentAlert(alertFromRow(alertsPool[0]))', context);
  assert.equal(elements.get("recentAlerts").children.length, 1);
  context.alertsPool = rows.slice(0, 2);
  elements.get("btnAllAlerts").emit("click");
  assert.equal(elements.get("recentAlerts").children.length, 2);
  elements.get("btnAllAlerts").emit("click");
  assert.equal(elements.get("recentAlerts").children.length, 1);
  elements.get("btnAllAlerts").emit("click");
  assert.equal(elements.get("recentAlerts").children.length, 2);
  assert.equal(elements.get("btnAllAlerts").getAttribute("aria-pressed"), "true");
});

test("all-alert follow bounds are cached until refresh and a focused link survives refresh", () => {
  const {context, elements} = loadAppForInteraction({withUtils: true});
  const row = {"v:survey": "ZTF", "i:ra": 12, "i:dec": 5, "i:objectId": "ZTF-focus", "i:jd": 1, "v:classification": "SN candidate"};
  const row2 = {...row, "i:ra": 14, "i:objectId": "ZTF-new"};
  let calculations = 0;
  context.getCircularRaBounds = () => { calculations++; return {center: 12, span: 2}; };
  context.alertsPool = [row];
  elements.get("btnAllAlerts").emit("click");
  const firstLink = elements.get("recentAlerts").children[0].children[0];
  firstLink.focus();
  vm.runInContext('updateCamera(); updateCamera();', context);
  assert.equal(calculations, 1);
  context.alertsPool = [row, row2];
  vm.runInContext('updateCamera();', context);
  assert.equal(calculations, 2);
  assert.notEqual(context.document.activeElement, firstLink);
  assert.equal(context.document.activeElement.href, firstLink.href);
  assert.equal(elements.get("recentAlerts").children.some(item => item.children.includes(context.document.activeElement)), true);
});

test("camera zooms out before crossing the RA seam so all active alerts stay visible", () => {
  const {context} = loadAppForInteraction();
  const positions = vm.runInContext(`(() => {
    interpolateRa = (current, target, amount) => ((current + ((((target - current) % 360) + 540) % 360 - 180) * amount) % 360 + 360) % 360;
    raDecToXY = (ra, dec) => {
      const dx = (((ra - camera.currentCenter.ra) % 360) + 540) % 360 - 180;
      return {
        x: canvas.width / 2 - dx / 360 * canvas.width * camera.currentZoom,
        y: canvas.height / 2 - (dec - camera.currentCenter.dec) / 180 * canvas.height * camera.currentZoom
      };
    };
    flashes = [
      {alert: {ra: 359, dec: 0}},
      {alert: {ra: 1, dec: 0}}
    ];
    camera.currentCenter = {ra: 180, dec: 0};
    camera.targetCenter = {ra: 0, dec: 0};
    camera.currentZoom = 8;
    camera.targetZoom = 8;
    smoothCamera();
    return flashes.map(flash => raDecToXY(flash.alert.ra, flash.alert.dec).x);
  })()`, context);

  assert.equal(positions.every(x => x >= 0 && x <= context.window.innerWidth), true);
});

test("alert markers draw and hit-test on both sides of the horizontal boundary", () => {
  const {context} = loadAppForInteraction();
  const result = vm.runInContext(`(() => {
    raDecToXY = () => ({x: canvas.width, y: 300});
    getWrappedScreenPositions = (position, padding) => [
      {...position, x: 0},
      position
    ];
    const flash = new Flash({survey: "ZTF", ra: 0, dec: 0, class: "SN candidate", objectId: "wrapped", jd: 1});
    flash.startTime = Date.now() - 1000;
    flash.draw();
    flashes = [flash];
    return {
      xs: flash.positions.map(position => position.x),
      hitLeft: findFlashAt(0, 300) === flash,
      hitRight: findFlashAt(canvas.width, 300) === flash
    };
  })()`, context);

  assert.deepEqual(Array.from(result.xs), [0, 1200]);
  assert.equal(result.hitLeft, true);
  assert.equal(result.hitRight, true);
});

test("Flash uses the real wrap helper for drawing and hit-testing", () => {
  const {context} = loadAppForInteraction({withUtils: true});
  const result = vm.runInContext(`(() => {
    camera.currentCenter = {ra: 180, dec: 0};
    camera.currentZoom = 1;
    const flash = new Flash({survey: "ZTF", ra: 0, dec: 0, class: "SN candidate", objectId: "integrated", jd: 1});
    flash.startTime = Date.now() - 1000;
    flash.draw();
    flashes = [flash];
    return {
      xs: flash.positions.map(position => position.x),
      hitLeft: findFlashAt(0, canvas.height / 2) === flash,
      hitRight: findFlashAt(canvas.width, canvas.height / 2) === flash
    };
  })()`, context);

  assert.deepEqual(Array.from(result.xs), [0, 1200]);
  assert.equal(result.hitLeft, true);
  assert.equal(result.hitRight, true);
});

test("pointer can move from a sky marker into the tooltip without hiding it", () => {
  const {elements, runTimersAtDelay} = loadAppForInteraction();
  const canvas = elements.get("sky");
  const tooltip = elements.get("tooltip");
  tooltip.style.display = "flex";

  canvas.emit("pointerleave", {pointerType: "mouse"});
  tooltip.emit("pointerenter");
  runTimersAtDelay(200);

  assert.equal(tooltip.style.display, "flex");
});

test("touch pointerleave keeps the tooltip available for a second tap", () => {
  const {elements, runTimersAtDelay} = loadAppForInteraction();
  const canvas = elements.get("sky");
  const tooltip = elements.get("tooltip");
  tooltip.style.display = "flex";

  canvas.emit("pointerleave", {pointerType: "touch"});
  runTimersAtDelay(200);

  assert.equal(tooltip.style.display, "flex");
});

async function loadData({failClasses = [], emptyClasses = [], search = "", jspMode = "available", tagListStatus = 200,
                         withTrajectory = false, ss = null} = {}) {
  const requests = [];
  const probeRequests = [];
  const replacedUrls = [];
  const elements = new Map();
  const timerState = {callback: null, delay: null, cleared: []};
  let probeTimeoutCallback = null;
  let activeTimeoutId = 0;
  const context = {
    AbortController, URLSearchParams,
    clearTimeout(id) { if (id === activeTimeoutId) probeTimeoutCallback = null; },
    clearInterval(id) { timerState.cleared.push(id); },
    console: {error() {}, log() {}},

    document: {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {innerHTML: "", textContent: ""});
        return elements.get(id);
      },
    },
    fetch: async (url, options = {}) => {
      if (url === "LSSTTags.lst") {
        if (tagListStatus === "timeout") {
          return new Promise((_resolve, reject) => {
            options.signal.addEventListener("abort", () => reject(new Error("aborted")));
          });
        }
        return {ok: tagListStatus === 200, status: tagListStatus,
          async text() {
            return fs.readFileSync(path.join(alertsView, "../../sh/cron/CC/LSSTTags.lst"), "utf8");
          }};
      }
      if (String(url).startsWith("LatestAlerts.jsp?probe=1")) {
        probeRequests.push(url);
        if (jspMode === "timeout") {
          return new Promise((_resolve, reject) => {
            options.signal.addEventListener("abort", () => reject(new Error("aborted")));
          });
        }
        if (jspMode === "network-error") throw new TypeError("Failed to fetch");
        if (jspMode === "missing") {
          return {ok: false, status: 404, async json() { return {}; }};
        }
        if (jspMode === "source") {
          return {
            ok: true,
            status: 200,
            async json() { throw new SyntaxError("Unexpected token '<'"); },
          };
        }
        return {
          ok: true,
          status: 200,
          async json() { return {latestAlerts: true}; },
        };
      }
      if (String(url).startsWith("LatestAlerts.jsp")) {
        requests.push(url);
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              mjdHits: [{_id: "lsst-dia-object", _source: {mjd: [61235.4]}}],
              radecDocs: [{
                _id: "lsst-dia-object",
                found: true,
                _source: {location: {lon: 133.1, lat: -24}},
              }],
              ...(ss && ss.error ? {ssError: ss.error} : {}),
              ...(ss && !ss.error ? {ssMjdHits: ss.hits(), ssRadecDocs: ss.radec ? ss.radec() : []} : {}),
            };
          },
        };
      }
      if (ss && String(url).startsWith("SSTrajectory.jsp")) {
        requests.push(url);
        const id = new URLSearchParams(String(url).split("?")[1]).get("id");
        return {ok: true, status: 200, async json() { return {objectId: id, sources: ss.histories[id] || []}; }};
      }
      if (!String(url).startsWith("http")) {
        return {
          ok: true,
          status: 200,
          async json() { return {features: []}; },
          async text() { return "ra,dec,mag,proper\n"; },
        };
      }
      requests.push(url);
      const parsed = new URL(url);
      const cls = parsed.searchParams.get("class") || parsed.searchParams.get("tag");
      if (!cls) throw new Error(`Unexpected tag or class request: ${url}`);
      if (failClasses.includes(cls)) {
        return {ok: false, status: 503, async json() { return []; }};
      }
      return {
        ok: true,
        status: 200,
        async json() {
          if (emptyClasses.includes(cls)) return [];
          return [{
            "i:objectId": `object-${cls}`,
            "i:jd": 2460000.5,
            "i:ra": 42,
            "i:dec": 10,
          }];
        },
      };
    },
    setInterval(callback, delay) {
      timerState.callback = callback;
      timerState.delay = delay;
      return 1;
    },
    setTimeout(callback, delay) {
      activeTimeoutId += 1;
      probeTimeoutCallback = callback;
      timerState.probeTimeoutDelay = delay;
      return activeTimeoutId;
    },
    window: {
      location: {search, pathname: "/AlertsView/", hash: ""},
      history: {replaceState(_state, _title, url) { replacedUrls.push(url); }},
    },
  };
  vm.createContext(context);
  for (const file of ["params.js", "utils.js", "update.js", "data.js", ...(withTrajectory ? ["trajectory.js"] : [])]) {
    vm.runInContext(
      fs.readFileSync(path.join(alertsView, file), "utf8"),
      context,
      {filename: file},
    );
  }
  if (tagListStatus === "timeout") {
    assert.equal(typeof probeTimeoutCallback, "function");
    const tagTimeout = probeTimeoutCallback;
    probeTimeoutCallback = null;
    tagTimeout();
  }
  if (jspMode === "timeout") {
    for (let attempt = 0; attempt < 10 && (activeTimeoutId < 2 || !probeTimeoutCallback); attempt++) {
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.ok(activeTimeoutId >= 2);
    assert.equal(typeof probeTimeoutCallback, "function");
    probeTimeoutCallback();
  }
  await vm.runInContext("initialRefreshPromise", context);
  return {context, elements, probeRequests, requests, timerCallback: timerState.callback, timerState, replacedUrls};
}

test("arriving SS alerts join the pool at their current paired source and refreshes follow new arrivals", async () => {
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve)); };
  let hits = [{_id: "111", _source: {mjd: [61350.1, 61359.2]}}];
  const ss = {
    hits: () => hits,
    radec: () => [{_id: "222", found: true, _source: {location: {lon: -170, lat: 5}}}],
    histories: {
      "111": [{sourceId: "11", mjd: 61350.1, ra: 10, dec: 1}, {sourceId: "12", mjd: 61359.2, ra: 11, dec: 1.5}],
      "333": [{sourceId: "31", mjd: 61359.3, ra: 50, dec: -2}],
    },
  };
  const {context, requests} = await loadData({withTrajectory: true, ss});
  await settle();
  const ssRows = () => JSON.parse(JSON.stringify(vm.runInContext(
    'alertsPool.filter(row => row["v:classification"] === "LSST SS source")', context)));
  assert.deepEqual(ssRows(), [{"v:survey": "LSST", "v:classification": "LSST SS source", "r:ssObjectId": "111",
    "r:diaSourceId": "12", "r:midpointMjdTai": 61359.2, "r:ra": 11, "r:dec": 1.5}]);
  assert.deepEqual(requests.filter(url => url.startsWith("SSTrajectory.jsp")), ["SSTrajectory.jsp?id=111"]);
  assert.equal(requests.some(url => url.includes("list=1")), false, "no fixed SS object list any more");

  // Next refresh: 111 is unchanged (cached), 333 arrives, 222 has one unambiguous ES position.
  hits = [{_id: "333", _source: {mjd: 61359.3}}, {_id: "111", _source: {mjd: [61350.1, 61359.2]}},
    {_id: "222", _source: {mjd: [61359.25]}}];
  await vm.runInContext("refreshEnabledSurveys()", context);
  await settle();
  assert.deepEqual(requests.filter(url => url.startsWith("SSTrajectory.jsp")),
    ["SSTrajectory.jsp?id=111", "SSTrajectory.jsp?id=333", "SSTrajectory.jsp?id=222"]);
  assert.deepEqual(ssRows().map(row => [row["r:ssObjectId"], row["r:ra"], row["r:dec"]]),
    [["333", 50, -2], ["111", 11, 1.5], ["222", 10, 5]]);

  // Departed objects disappear; a newer detection of a cached object reloads its history.
  hits = [{_id: "111", _source: {mjd: [61350.1, 61359.2, 61360.0]}}];
  ss.histories["111"].push({sourceId: "13", mjd: 61360.0, ra: 12, dec: 2});
  await vm.runInContext("refreshEnabledSurveys()", context);
  await settle();
  assert.equal(requests.filter(url => url === "SSTrajectory.jsp?id=111").length, 2);
  assert.deepEqual(ssRows().map(row => [row["r:ssObjectId"], row["r:diaSourceId"]]), [["111", "13"]]);

  // An SS-side failure keeps DIA alerts and the previous SS alerts, and is reported.
  ss.error = "Cannot load latest LSST SS alerts";
  await vm.runInContext("refreshEnabledSurveys()", context);
  await settle();
  assert.deepEqual(ssRows().map(row => row["r:ssObjectId"]), ["111"]);
  assert.equal(vm.runInContext("surveyStatus.LSST.state", context), "partial");
  assert.match(vm.runInContext("surveyStatus.LSST.errors.join()", context), /SS: Cannot load latest LSST SS alerts/);
  assert.equal(vm.runInContext('alertsPool.some(row => row["r:diaObjectId"] === "lsst-dia-object")', context), true);
});

test("startup installs the refresh timer before waiting for network data", () => {
  const source = fs.readFileSync(path.join(alertsView, "data.js"), "utf8");
  const initialize = source.slice(source.indexOf("async function initializeAlertsData"));
  const refreshStart = initialize.indexOf("const initialRefresh = refreshEnabledSurveys();");
  const schedule = initialize.indexOf("scheduleRefreshTimer();", refreshStart);
  const wait = initialize.indexOf("await initialRefresh;", schedule);
  assert.equal(refreshStart >= 0 && schedule > refreshStart && wait > schedule, true);
});

test("refresh scheduling calls ZTF once and leaves stopped LSST paused", async () => {
  const {context, requests, timerCallback} = await loadData({
    search: "?fetchPeriod=10&fetchStart=48&fetchLSST=false",
  });

  assert.equal(typeof timerCallback, "function");
  assert.equal(requests.length, 5);
  assert.equal(requests.every(url => url.includes("api.ztf.fink-portal.org")), true);
  assert.equal(vm.runInContext("surveyStatus.LSST.state", context), "paused");
  assert.equal(vm.runInContext("alertsPool.length", context), 5);
});

test("JSP capability enables default latest mode for both surveys", async () => {
  const {context, probeRequests, requests, timerCallback, timerState} = await loadData();
  const ztfRequests = requests.filter(url => String(url).includes("api.ztf.fink-portal.org"));
  const lsstRequests = requests.filter(url => String(url).startsWith("LatestAlerts.jsp"));

  assert.deepEqual(probeRequests, ["LatestAlerts.jsp?probe=1"]);
  assert.equal(ztfRequests.length, 5);
  assert.equal(ztfRequests.every(url => !new URL(url).searchParams.has("startdate")), true);
  assert.deepEqual(lsstRequests, ["LatestAlerts.jsp?n=10"]);
  assert.equal(timerCallback, null);
  assert.equal(timerState.delay, null);
  assert.equal(vm.runInContext("latestAlertsAvailable", context), true);
  assert.equal(vm.runInContext("fetchStart", context), 0);
  assert.equal(vm.runInContext("fetchPeriod", context), 0);
  assert.equal(vm.runInContext("fetchLSST", context), true);
  assert.equal(vm.runInContext("surveyStatus.LSST.state", context), "ready");
  assert.equal(vm.runInContext("alertsPool.length", context), 6);
});

test("LSST classifications come from the packaged list, while polling uses REST-supported tags only", async () => {
  const {context, requests} = await loadData({search: "?fetchStart=48&fetchLSST=true"});
  const expected = fs.readFileSync(path.join(alertsView, "../../sh/cron/CC/LSSTTags.lst"), "utf8")
    .trim().split("\n").map(line => line.slice("rubin.tag_".length));
  assert.deepEqual([...vm.runInContext("Object.keys(classesLSSTTags)", context)], expected);
  const lsstRequests = requests.filter(url => String(url).includes("api.lsst.fink-portal.org"));
  assert.equal(lsstRequests.length, 5);
  assert.equal(lsstRequests.every(url => expected.includes(new URL(url).searchParams.get("tag"))), true);
});

test("missing packaged list disables LSST polling and reports failure, but ZTF still refreshes", async () => {
  for (const tagListStatus of [404, "timeout"]) {
    const {context, requests} = await loadData({tagListStatus});
    assert.equal(vm.runInContext("fetchLSST", context), false);
    assert.equal(vm.runInContext("surveyStatus.LSST.state", context), "error");
    assert.equal(requests.length, 5);
    assert.equal(requests.every(url => url.includes("api.ztf.fink-portal.org")), true);
  }
});

test("missing or unexecuted JSP selects standalone timed defaults", async () => {
  for (const jspMode of ["missing", "source", "network-error", "timeout"]) {
    const {context, probeRequests, requests, timerCallback, timerState} = await loadData({jspMode});
    const ztfRequests = requests.filter(url => String(url).includes("api.ztf.fink-portal.org"));

    assert.deepEqual(probeRequests, ["LatestAlerts.jsp?probe=1"]);
    assert.equal(requests.some(url => String(url).startsWith("LatestAlerts.jsp")), false);
    assert.equal(ztfRequests.length, 5);
    assert.equal(ztfRequests.every(url => new URL(url).searchParams.has("startdate")), true);
    assert.equal(vm.runInContext("latestAlertsAvailable", context), false);
    assert.equal(vm.runInContext("fetchStart", context), 48);
    assert.equal(vm.runInContext("fetchPeriod", context), 10);
    assert.equal(vm.runInContext("fetchLSST", context), false);
    assert.equal(vm.runInContext("surveyStatus.LSST.state", context), "paused");
    assert.equal(timerState.delay, 10 * 60 * 1000);
    assert.equal(typeof timerCallback, "function");
  }
});

test("standalone mode replaces an unsupported zero look-back with 48 hours", async () => {
  const {context, requests, replacedUrls} = await loadData({
    jspMode: "missing",
    search: "?fetchStart=0&fetchPeriod=0&fetchLSST=false",
  });

  assert.equal(vm.runInContext("fetchStart", context), 48);
  assert.equal(vm.runInContext("fetchPeriod", context), 0);
  assert.equal(vm.runInContext("fetchLSST", context), false);
  assert.equal(requests.every(url => !String(url).startsWith("LatestAlerts.jsp")), true);
  assert.match(replacedUrls.at(-1), /fetchStart=48/);
});

test("detected mode updates the parameter controls and explanation", async () => {
  const server = await loadData();
  assert.equal(server.elements.get("fetchStartInput").min, "0");
  assert.match(server.elements.get("runtimeModeInfo").textContent, /latest alerts \(server\)/);
  assert.match(server.elements.get("fetchStartLabel").textContent, /0 = latest available/);

  const standalone = await loadData({jspMode: "missing"});
  assert.equal(standalone.elements.get("fetchStartInput").min, "1");
  assert.match(standalone.elements.get("runtimeModeInfo").textContent, /time window \(standalone\)/);
  assert.doesNotMatch(standalone.elements.get("fetchStartLabel").textContent, /0 = latest available/);
});

test("refresh replaces the survey snapshot instead of accumulating duplicates", async () => {
  const {context, requests, timerCallback} = await loadData({
    search: "?fetchPeriod=10&fetchStart=48&fetchLSST=false",
  });

  await timerCallback();
  assert.equal(requests.length, 10);
  assert.equal(vm.runInContext("alertsPool.length", context), 5);
});

test("simultaneous survey refreshes are coalesced", async () => {
  const {context, requests} = await loadData();
  const before = requests.length;

  const results = await vm.runInContext('Promise.all([fetchAlerts("ZTF"), fetchAlerts("ZTF")])', context);
  assert.deepEqual(Array.from(results), [true, false]);
  assert.equal(requests.length - before, 5);
});

test("runtime settings can rebuild stars and replace the refresh interval", async () => {
  const {context, timerState} = await loadData({
    search: "?fetchPeriod=10&fetchStart=48&fetchLSST=false",
  });
  const counts = vm.runInContext(`(() => {
    stellarCatalog.push(
      {ra: 15, dec: 1, mag: 3, proper: "bright"},
      {ra: 30, dec: 2, mag: 5, proper: "faint"}
    );
    magMax = 4;
    rebuildStars();
    const brightOnly = stars.length;
    magMax = 6;
    rebuildStars();
    fetchPeriod = 23;
    scheduleRefreshTimer();
    return [brightOnly, stars.length];
  })()`, context);

  assert.deepEqual(Array.from(counts), [1, 2]);
  assert.deepEqual(timerState.cleared, [1]);
  assert.equal(timerState.delay, 23 * 60 * 1000);
  assert.equal(typeof timerState.callback, "function");
});

test("changing parameters aborts and invalidates an in-flight alert refresh", async () => {
  const {context} = await loadData();
  let aborted = false;
  context.fetch = (_url, options = {}) => new Promise((resolve, reject) => {
    if (!options.signal) {
      reject(new Error("missing abort signal"));
      return;
    }
    options.signal.addEventListener("abort", () => {
      aborted = true;
      const error = new Error("aborted");
      error.name = "AbortError";
      reject(error);
    }, {once: true});
  });

  const pending = vm.runInContext('fetchAlerts("ZTF")', context);
  await Promise.resolve();
  vm.runInContext("invalidateAlertRefreshes()", context);
  const result = await pending;

  assert.equal(aborted, true);
  assert.equal(result, false);
  assert.equal(vm.runInContext("refreshInProgress.size", context), 0);
});

test("partial, empty, and failed API responses have distinct states", async () => {
  const classNames = [
    "Microlensing candidate",
    "Early SN Ia candidate",
    "SN candidate",
    "Solar System candidate",
    "Solar System MPC",
  ];
  const partial = await loadData({failClasses: [classNames[0]]});
  assert.equal(vm.runInContext("surveyStatus.ZTF.state", partial.context), "partial");
  assert.equal(vm.runInContext("surveyStatus.ZTF.count", partial.context), 4);

  const empty = await loadData({emptyClasses: classNames});
  assert.equal(vm.runInContext("surveyStatus.ZTF.state", empty.context), "empty");
  assert.equal(vm.runInContext("surveyStatus.ZTF.count", empty.context), 0);

  const failed = await loadData({failClasses: classNames});
  assert.equal(vm.runInContext("surveyStatus.ZTF.state", failed.context), "error");
  assert.equal(vm.runInContext("surveyStatus.ZTF.errors.length", failed.context), 5);
});

test("latest LSST payload joins stationary positions by object ID", async () => {
  const {context} = await loadData();
  context.latestPayload = {
    mjdHits: [
      {_id: "A", _source: {mjd: [10, 14, 12]}},
      {_id: "missing", _source: {mjd: [20]}},
    ],
    radecDocs: [
      {_id: "other", found: true, _source: {location: {lon: -40, lat: 3}}},
      {_id: "A", found: true, _source: {location: {lon: 179.5, lat: -24}}},
    ],
  };

  const rows = vm.runInContext("normalizeLatestLsstPayload(latestPayload)", context);
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [{
    "r:diaObjectId": "A",
    "r:midpointMjdTai": 14,
    "r:ra": 359.5,
    "r:dec": -24,
    "v:classification": "LSST DIA source",
  }]);
  context.latestPayload = {mjdHits: null, radecDocs: []};
  assert.throws(
    () => vm.runInContext("normalizeLatestLsstPayload(latestPayload)", context),
    /invalid latest LSST response/,
  );
});

test("same-origin LSST latest endpoint uses fixed read-only Elasticsearch indexes", () => {
  const endpointPath = path.join(alertsView, "LatestAlerts.jsp");
  assert.equal(fs.existsSync(endpointPath), true);
  const jsp = fs.readFileSync(endpointPath, "utf8");

  assert.match(jsp, /http:\/\/134\.158\.243\.139:24499/);
  for (const pathSuffix of ["dia_mjd/_search", "dia_radec/_mget", "ss_mjd/_search", "ss_radec/_mget"]) {
    assert.equal(jsp.includes(pathSuffix), true);
  }
  // SS objects are optional: their failure is reported without hiding DIA alerts.
  assert.match(jsp, /catch \(Exception ssError\)[\s\S]*ssError/);
  assert.doesNotMatch(jsp, /_update|_delete|_bulk|_doc\b/);
  assert.doesNotMatch(jsp, /SmallHttpClient/);
  assert.match(jsp, /HttpURLConnection/);
  assert.match(jsp, /setConnectTimeout\s*\(/);
  assert.match(jsp, /setReadTimeout\s*\(/);
  assert.match(jsp, /disconnect\s*\(\s*\)/);
  assert.match(jsp, /getParameter\s*\(\s*["']probe["']\s*\)/);
  assert.match(jsp, /put\s*\(\s*["']latestAlerts["']\s*,\s*true\s*\)/);
  assert.doesNotMatch(jsp, /getParameter\s*\(\s*["']server["']/);
  assert.match(jsp, /Math\.min\s*\(\s*100\s*,\s*Math\.max\s*\(\s*1/);
  assert.match(jsp, /application\/json/);
});

test("local AlertsView target runs the JSP-capable FinkBrowser WAR", () => {
  const build = fs.readFileSync(path.resolve(alertsView, "../../..", "ant/build.xml"), "utf8");
  const target = build.match(/<target name="start-AlertsView"[\s\S]*?<\/target>/)?.[0] || "";

  assert.match(target, /depends="war"/);
  assert.match(target, /FinkBrowser\.war/);
  assert.match(target, /\/FinkBrowser\/AlertsView/);
  assert.doesNotMatch(target, /http\.server/);
});

test("status code loads before data startup invokes it", () => {
  const html = fs.readFileSync(path.join(alertsView, "index.html"), "utf8");
  assert.equal(html.indexOf('src="update.js"') < html.indexOf('src="data.js"'), true);
});

test("displayed alert parameters open an accessible editing dialog", () => {
  const html = fs.readFileSync(path.join(alertsView, "index.html"), "utf8");
  assert.match(html, /id="paramsButton"[^>]+aria-haspopup="dialog"[^>]+aria-controls="paramsDialog"/);
  assert.match(html, /<dialog id="paramsDialog"[^>]+aria-labelledby="paramsHeading"/);
  assert.match(html, /<form id="paramsForm"/);
  for (const name of ["fetchPeriod", "fetchStart", "nAlerts", "magMax"]) {
    assert.match(html, new RegExp(`id="${name}Input"[^>]+name="${name}"`));
  }
  assert.match(html, /id="fetchPeriodInput"[^>]+min="0"/);
  assert.match(html, /0 = load once/);
  assert.match(html, /id="runtimeModeInfo"/);
  assert.match(html, /id="fetchStartLabel"/);
  assert.match(html, /id="fetchStartInput"[^>]*min="1"/);
  assert.match(html, /id="paramsError"[^>]+role="alert"/);
  assert.equal(html.indexOf('src="data.js"') < html.indexOf('src="settings.js"'), true);
  const settings = fs.readFileSync(path.join(alertsView, "settings.js"), "utf8");
  assert.match(settings, /paramsDialog\.addEventListener\("cancel"[\s\S]*preventDefault\(\)[\s\S]*paramsButton\.focus\(\)/);
});

function loadSettings() {
  const elements = new Map();
  const makeElement = () => ({
    hidden: true,
    textContent: "",
    value: "",
    listeners: new Map(),
    addEventListener(type, handler) { this.listeners.set(type, handler); },
    close() { this.open = false; },
    focus() {},
    showModal() { this.open = true; },
  });
  for (const id of [
    "paramsButton", "paramsDialog", "paramsForm", "paramsError", "paramsCancel",
    "fetchPeriodInput", "fetchStartInput", "nAlertsInput", "magMaxInput",
  ]) elements.set(id, makeElement());
  const calls = {invalidate: 0, rebuild: 0, schedule: 0, status: 0, refresh: 0, url: null};
  const context = {
    URLSearchParams,
    fetchPeriod: 10,
    fetchStart: 48,
    nAlerts: 10,
    magMax: 6,
    document: {getElementById: id => elements.get(id)},
    invalidateAlertRefreshes: () => { calls.invalidate += 1; },
    rebuildStars: () => { calls.rebuild += 1; },
    scheduleRefreshTimer: () => { calls.schedule += 1; },
    updateStatusPanel: () => { calls.status += 1; },
    refreshEnabledSurveys: async () => { calls.refresh += 1; },
    window: {
      history: {replaceState: (_state, _title, url) => { calls.url = url; }},
      location: {hash: "#sky", pathname: "/AlertsView/", search: "?fetchLSST=false"},
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(alertsView, "utils.js"), "utf8"), context, {filename: "utils.js"});
  vm.runInContext(fs.readFileSync(path.join(alertsView, "settings.js"), "utf8"), context, {filename: "settings.js"});
  return {calls, context, elements};
}

test("applying alert settings updates data, stars, timer, URL, and refresh", async () => {
  const {calls, context} = loadSettings();
  await vm.runInContext(`applyAlertSettings({
    fetchPeriod: "15", fetchStart: "72", nAlerts: "20", magMax: "5"
  })`, context);

  assert.equal(context.fetchPeriod, 15);
  assert.equal(context.fetchStart, 72);
  assert.equal(context.nAlerts, 20);
  assert.equal(context.magMax, 5);
  assert.deepEqual(calls, {
    invalidate: 1, rebuild: 1, schedule: 1, status: 1, refresh: 1,
    url: "/AlertsView/?fetchLSST=false&fetchPeriod=15&fetchStart=72&nAlerts=20&magMax=5#sky",
  });
});

test("page self-hosts scripts and exposes keyboard-accessible status and help", () => {
  const html = fs.readFileSync(path.join(alertsView, "index.html"), "utf8");
  const productionJs = ["app.js", "drawing.js", "update.js"]
    .map(file => fs.readFileSync(path.join(alertsView, file), "utf8"))
    .join("\n");

  assert.match(html, /name="viewport"/);
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.doesNotMatch(html, /<script[^>]+src="https?:/);
  assert.doesNotMatch(html, /d3(?:\.v|\.js|\.)/i);
  assert.doesNotMatch(fs.readFileSync(path.join(alertsView, "data.js"), "utf8"), /\bd3\./);
  assert.match(html, /id="sky"[^>]+role="img"/);
  assert.match(html, /id="btnDynamic"[^>]+aria-pressed="true"/);
  assert.match(html, /id="helpButton"[^>]+aria-expanded="false"/);
  assert.match(html, /id="statusPanel"[^>]+aria-live="polite"/);
  assert.match(html, /id="recentAlerts"/);
  assert.doesNotMatch(productionJs, /\.innerHTML\s*=/);

  const css = fs.readFileSync(path.join(alertsView, "style.css"), "utf8");
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media \(max-width: 700px\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test("bundled stellar catalogue is compact and magnitude limited", () => {
  const compactPath = path.join(alertsView, "hyg_v38_mag6.csv");
  const originalPath = path.join(alertsView, "hyg_v38.csv");

  assert.equal(fs.existsSync(originalPath), false);
  assert.equal(fs.statSync(compactPath).size < 200_000, true);
  const lines = fs.readFileSync(compactPath, "utf8").trim().split("\n");
  assert.equal(lines[0], "ra,dec,mag,proper");
  assert.equal(lines.length - 1, 5019);
  for (const line of lines.slice(1)) {
    const [ra, , mag] = line.split(",", 4);
    assert.notEqual(Number(ra), 0);
    assert.equal(Number(mag) < 6, true);
  }
});

test("the dynamic camera frames the whole SS trajectory of a visible SS alert", () => {
  const {context} = loadAppForInteraction({withUtils: true, war: true});
  context.alertsPool = [];
  assert.equal(vm.runInContext("getCameraBounds([])", context), null, "nothing to frame");
  context.trajectory = {objectId: "9", points: Array.from({length: 50}, (_, i) =>
    ({sourceId: String(i), mjd: 10 + i, ra: 100 + i * 0.4, dec: -10 + i * 0.2}))};
  vm.runInContext('ssTrajectories.set("9", trajectory); ssTrajectoryEnabled = true', context);
  assert.equal(vm.runInContext("getCameraBounds([])", context), null, "Follow: no flashing SS alert, no history");
  context.ssFlash = {alert: {survey: "LSST", class: "LSST SS source", objectId: "9", sourceId: "49",
    ra: 100 + 49 * 0.4, dec: -10 + 49 * 0.2}};
  const box = vm.runInContext("getCameraBounds([ssFlash])", context);
  assert.equal(Math.abs(box.raCenter - 109.8) < 0.5, true);
  assert.equal(box.minDec, -10);
  assert.equal(Math.abs(box.maxDec - (-10 + 49 * 0.2)) < 1e-9, true);
  context.alert = {alert: {ra: 200, dec: 30}};
  const withAlert = vm.runInContext("getCameraBounds([ssFlash, alert])", context);
  assert.equal(withAlert.maxDec, 30, "alerts and trajectory are framed together");
  assert.equal(withAlert.minDec, -10);
  vm.runInContext("ssTrajectoryEnabled = false", context);
  assert.equal(vm.runInContext("getCameraBounds([ssFlash])", context).minDec, ssFlashDec(context), "hidden history no longer moves the camera");
});
function ssFlashDec(context) { return context.ssFlash.alert.dec; }

test("Fink Portal links: DIA by object ID, SS by designation (the portal does not know ssObjectId)", () => {
  const context = loadUtils();
  const url = alert => vm.runInContext(`getPortalUrl(${JSON.stringify(alert)})`, context);
  assert.equal(url({survey: "LSST", objectId: "170595944958525459", class: "LSST DIA source"}),
    "https://lsst.fink-portal.org/170595944958525459");
  assert.equal(url({survey: "ZTF", objectId: "ZTF21aaxtctv", class: "SN candidate"}),
    "https://ztf.fink-portal.org/ZTF21aaxtctv");
  const ss = {survey: "LSST", objectId: "20892028060578637", class: "LSST SS source"};
  assert.equal(url({...ss, designation: "J90W03M"}), "https://lsst.fink-portal.org/J90W03M");
  assert.equal(url({...ss, designation: "1990 WM3"}), "https://lsst.fink-portal.org/1990%20WM3");
  assert.equal(url(ss), null, "never fall back to the unknown ssObjectId page");
  for (const bad of ["../x", "a/b", "x#y", "<b>", ""]) assert.equal(url({...ss, designation: bad}), null, bad);
});

test("SS rows and tooltips link to the portal once the designation is known", () => {
  const {context, elements} = loadAppForInteraction({withUtils: true, war: true});
  context.trajectory = {objectId: "20892028060578637", designation: "J90W03M", latestMjd: 20, points: [
    {sourceId: "a", mjd: 10, ra: 100, dec: 0}, {sourceId: "b", mjd: 20, ra: 101, dec: 0}]};
  vm.runInContext(`ssTrajectories.set(trajectory.objectId, trajectory);
    ssAlertCandidates = new Map([[trajectory.objectId, {objectId: trajectory.objectId, latestMjd: 20, fallback: null}]]);
    alertsPool = getSsAlertRows();`, context);
  elements.get("btnAllAlerts").emit("click");
  const row = elements.get("recentAlerts").children[0];
  const anchor = row.children.find(child => child.tagName === "A");
  assert.equal(anchor.href, "https://lsst.fink-portal.org/J90W03M");
  assert.equal(anchor.textContent, "LSST 20892028060578637");
  const marker = vm.runInContext("getVisibleAlerts()[0].alert", context);
  assert.equal(marker.sourceId, "b");
  assert.equal(marker.designation, "J90W03M");
  context.ssAlert = {survey: "LSST", objectId: "20892028060578637", class: "LSST SS source",
    designation: "J90W03M", jd: "MJD 10 · source a"};
  vm.runInContext("showAlertTooltip({alert: ssAlert}, 10, 20)", context);
  const link = elements.get("tooltip").children.find(child => child.tagName === "A");
  assert.equal(link.href, "https://lsst.fink-portal.org/J90W03M");
  const drawing = fs.readFileSync(path.join(alertsView, "drawing.js"), "utf8");
  assert.match(drawing, /designation: trajectory\.designation/);
});

function loadWholeSky() {
  const page = loadAppForInteraction({withUtils: true});
  const {context, elements} = page;
  const sky = elements.get("sky");
  sky.width = 1200; sky.height = 600; // loadAppForInteraction sizes the canvas from the window
  context.canvas = sky;
  const run = code => vm.runInContext(code, context);
  const wheel = (x, y, deltaY, deltaMode = 0) => {
    const event = {clientX: x, clientY: y, deltaY, deltaMode, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; }};
    sky.emit("wheel", event);
    return event;
  };
  const pointer = (type, x, y, extra = {}) => sky.emit(type, {clientX: x, clientY: y, pointerId: 1,
    pointerType: "mouse", button: 0, ...extra});
  return {page, context, elements, sky, run, wheel, pointer};
}

test("Whole sky: wheel zooms about the pointer and keeps the sky point under it", () => {
  const {elements, run, wheel} = loadWholeSky();
  elements.get("btnWhole").emit("click");
  run("camera.currentCenter = {ra: 180, dec: 0}; camera.currentZoom = 1;");
  const before = run("xyToRaDec(900, 150)");
  const event = wheel(900, 150, -300);
  assert.equal(event.defaultPrevented, true);
  const zoom = run("camera.currentZoom");
  assert.equal(zoom > 1.5, true);
  const after = run("xyToRaDec(900, 150)");
  assert.equal(Math.abs(after.ra - before.ra) < 1e-9 || Math.abs(Math.abs(after.ra - before.ra) - 360) < 1e-9, true);
  assert.equal(Math.abs(after.dec - before.dec) < 1e-9, true, "the point under the pointer did not move");
  // target equals current: no easing back towards the old view
  assert.equal(run("camera.targetZoom"), zoom);
  wheel(900, 150, 100000);
  assert.equal(run("camera.currentZoom"), 1, "cannot zoom out past the whole sky");
  for (let i = 0; i < 40; i++) wheel(900, 150, -1000);
  assert.equal(run("camera.currentZoom"), 60, "zoom-in is bounded");
});

test("Whole sky: wheel does nothing in Follow alerts mode and leaves the page scrollable", () => {
  const {elements, run, wheel} = loadWholeSky();
  elements.get("btnDynamic").emit("click");
  const event = wheel(600, 300, -500);
  assert.equal(event.defaultPrevented, false);
  assert.equal(run("camera.currentZoom"), 1);
});

test("Whole sky: dragging pans, small clicks do not, and tooltips stay quiet while dragging", () => {
  const {elements, run, pointer} = loadWholeSky();
  elements.get("btnWhole").emit("click");
  run("camera.currentCenter = {ra: 180, dec: 0}; camera.currentZoom = 4; camera.targetZoom = 4;");
  const grabbed = run("xyToRaDec(600, 300)");
  pointer("pointerdown", 600, 300);
  pointer("pointermove", 601, 301);
  assert.equal(run("camera.currentCenter.ra"), 180, "a 1 px jitter is a click, not a drag");
  pointer("pointermove", 700, 340);
  assert.equal(run("skyDrag.moved"), true);
  const under = run("xyToRaDec(700, 340)");
  assert.equal(Math.abs(under.ra - grabbed.ra) < 1e-9, true, "the grabbed sky point follows the pointer");
  assert.equal(Math.abs(under.dec - grabbed.dec) < 1e-9, true);
  assert.equal(run("camera.currentCenter.ra") > 180, true, "dragging right moves the sky right (RA grows leftwards, so the center RA grows)");
  assert.equal(run("camera.targetCenter.ra"), run("camera.currentCenter.ra"));
  assert.equal(elements.get("tooltip").style.display === "flex", false);
  pointer("pointerup", 700, 340);
  assert.equal(run("skyDrag"), null);
  const released = run("camera.currentCenter.ra");
  pointer("pointermove", 650, 300);
  assert.equal(run("camera.currentCenter.ra"), released, "no panning after release");
});

test("Whole sky: panning stops at the poles and ignores touch and other buttons", () => {
  const {elements, run, pointer} = loadWholeSky();
  elements.get("btnWhole").emit("click");
  run("camera.currentCenter = {ra: 180, dec: 0}; camera.currentZoom = 2; camera.targetZoom = 2;");
  pointer("pointerdown", 600, 100);
  pointer("pointermove", 600, 5000);
  assert.equal(Math.abs(run("camera.currentCenter.dec")) <= 45 + 1e-9, true, "limit is 90 - 90/zoom");
  pointer("pointerup", 600, 5000);
  run("camera.currentCenter = {ra: 180, dec: 0}");
  pointer("pointerdown", 600, 300, {pointerType: "touch"});
  assert.equal(run("skyDrag"), null);
  pointer("pointerdown", 600, 300, {button: 2});
  assert.equal(run("skyDrag"), null);
});

test("Choosing Whole sky again returns to the full sky; the view survives dynamic ticks only in dynamic mode", () => {
  const {elements, run, wheel} = loadWholeSky();
  elements.get("btnWhole").emit("click");
  wheel(300, 200, -800);
  const zoomed = run("camera.currentZoom");
  assert.equal(zoomed > 1, true);
  run("updateCamera()");
  assert.equal(run("camera.targetZoom"), zoomed, "whole-sky view is not overwritten each frame");
  elements.get("btnWhole").emit("click");
  assert.equal(run("camera.targetZoom"), 1);
  assert.equal(run("camera.targetCenter.ra"), 180);
  assert.equal(run("camera.targetCenter.dec"), 0);
  assert.equal(elements.get("btnWhole").getAttribute("aria-pressed"), "true");
});
