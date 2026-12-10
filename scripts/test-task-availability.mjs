import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const c = {
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
};
c.window = c;
vm.createContext(c);
for (const [, src] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  vm.runInContext(await readFile(new URL(src, root), 'utf8'), c, { filename: src });
  if (src === 'js/save.js') break;
}

const C = c.CM, T = C.Tasks, M = C.Metro;
const copy = value => JSON.parse(JSON.stringify(value));
C.useMap('tutorial');
const city = new C.City(), init = city.generateGen(1234, 2000);
init.next(); init.next(); init.return();

let site;
for (let y = 1; y < city.H - 1 && !site; y++) for (let x = 1; x < city.W - 1 && !site; x++) {
  if (M.checkSite(city, x + 0.5, y + 0.5, 'underground').ok) site = [x + 0.5, y + 0.5];
}
assert.ok(site);
C.DATA.facilities = [
  { id: 'future', n: '未来车站', t: 'rail', at: site, y0: [2004, 7] },
  { id: 'open', n: '现有车站', t: 'rail', at: site, y0: [2001, 1] },
];

const ym = C.U.ymIndex;
const g = { city, mapId: 'tutorial', clock: { y: 2003, m: 2 }, econ: { funds: 12345, mods: [] } };
const task = (id, fac, state = 'active') => ({
  id, title: id, type: 'facShare', fac, kind: 'dyn', status: state,
  deadline: [2003, 1], issuedAt: [2000, 7], months: 30, reward: 800, target: 0.05,
  ...(state === 'failed' ? { closedAt: [2003, 1] } : {}),
});
const active = task('active', 'future'), failed = task('reopen', 'future', 'failed');
const legitimateFailure = task('legitimate', 'open', 'failed');
const record = { active: [active], failed: [failed, legitimateFailure], done: [], offers: [] };
const penalty = T.failPenalty(failed);
g.econ.mods = [
  { kind: 'grant', until: ym(...failed.closedAt) + penalty.months - 1, reason: '任务未完成：reopen' },
  { kind: 'grant', until: ym(...failed.closedAt) + penalty.months - 1, reason: '任务未完成：legitimate' },
];

assert.equal(T.canOfferBy(g, active, ym(2004, 9)), false);
assert.equal(T.canOfferBy(g, active, ym(2004, 10)), true);
const result = T.restore(copy(record), g);
assert.deepEqual(copy(result.active.map(t => [t.id, t.deadline, t.reward, t.target])), [
  ['active', [2004, 10], 800, 0.05], ['reopen', [2004, 10], 800, 0.05],
]);
assert.deepEqual(copy(result.active[1].previousSettlement), { deadline: [2003, 1], closedAt: [2003, 1] });
assert.deepEqual(copy(result.failed.map(t => t.id)), ['legitimate']);
assert.deepEqual(g.econ.mods.map(m => m.reason), ['任务未完成：legitimate']);
assert.equal(g.econ.funds, 12345);
assert.deepEqual(copy(T.restore(copy(result.serialize()), g).serialize()), copy(result.serialize()));

// An anchor in a permanent exclusion area must never become an automatic penalty.
const impossible = { id: 'outside', title: '边界之外', kind: 'hist', type: 'connect', status: 'active',
  anchors: [{ name: '界外', x: -20, y: -20, r: 1 }], deadline: [2004, 1] };
assert.equal(T.canOfferBy(g, impossible, ym(2050, 1)), false);
const removed = T.restore(copy({ active: [impossible] }), g);
assert.equal(removed.active.length, 0);
assert.equal(removed.adjusted[0].status, 'withdrawn');
assert.equal(removed.failed.length, 0);
console.log('PASS delayed operation, timely release, active-save extension, proven failure recovery, unrelated penalties and permanent exclusions');
