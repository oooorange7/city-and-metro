import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const errors = [];
const ctx = {
  console: { ...console, warn: (...args) => errors.push(args), error: (...args) => errors.push(args) },
  performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
};
ctx.window = ctx;
vm.createContext(ctx);
const load = async src => vm.runInContext(await readFile(new URL(src, root), 'utf8'), ctx, { filename: src });
for (const [, src] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  await load(src);
  if (src === 'js/save.js') break;
}
const CM = ctx.CM;
CM.UI = function () {};
for (const name of ['settings', 'corp', 'fleet']) await load('js/' + name + '.js');
CM.useMap('mi');
const g = CM.Game.create({ preset: 'normal', seed: 19800101 });
const initialCapital = g.econ.capex;
const originalMonth = g.monthGen;
let failures = 2, settledMonths = 0, retries = 0, report;
const originalPopulation = g.city.pop[0];
g.net.community.services = [{ id: 'checkpoint-fixture', lastPaid: null }];
g.monthGen = function* () {
  yield* originalMonth.call(this);
  if (failures > 0) {
    failures--;
    this.econ.income('grant', 984321);
    this.econ.log('grant', 984321, 'gen', 'Interrupted settlement fixture');
    this.city.pop[0] += 1000000;
    this.net.community.services[0].lastPaid = this.ym();
    throw new Error('Simulated interruption after month journal');
  }
};
g.on('month', () => settledMonths++);
g.on('settlementError', () => retries++);
g.on('jumpDone', value => { report = value; });

const drain = () => { while (g.jumping) g.stepJump(); };
const start = [g.clock.y, g.clock.m, g.clock.d];
assert.equal(g.startJump(1), true);
const target = Array.from(g.jumping.target);
drain();
assert.equal(retries, 1);
assert.equal(settledMonths, 0, 'Rolled-back events must not be published');
assert.equal(g.clock.d, CM.U.daysInMonth(start[0], start[1]));
assert.equal(g.econ.cur.m, start[1]);
assert.equal(g.econ.cur.days, g.clock.d - 1, 'Month-end day is still unpaid');
assert.equal(g.econ.cur.closed, undefined);
assert.equal(g.econ.ledger.length, 0);
assert.equal(g.econ.capex, initialCapital);
assert.equal(g.city.pop[0], originalPopulation);
assert.equal(g.net.community.services[0].lastPaid, null);
assert.ok(g.model.trafficReady(), String(g.settlementError?.stack || 'Traffic is not ready after rollback'));
g.retrySettlement();
assert.deepEqual(Array.from(g.jumping.target), target);
drain();
assert.deepEqual([g.clock.y, g.clock.m, g.clock.d], target);
assert.deepEqual(Array.from(report.from), start);
assert.equal(settledMonths, 1);
assert.equal(g.econ.ledger.length, 1);
assert.equal(g.econ.ledger[0].days, CM.U.daysInMonth(start[0], start[1]));
assert.equal(g.econ.flow.filter(o => o.kind === 'grant' && o.amount === 984321).length, 0);
assert.equal(g.econ.capex, initialCapital);
assert.ok(Number.isFinite(g.econ.funds));
assert.ok(g.model.trafficReady());
console.log('PASS two interrupted settlements, rollback of city, capital, operating ledger and service contracts, and retry to the original target', errors.length);
