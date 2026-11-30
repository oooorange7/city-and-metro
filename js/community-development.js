'use strict';
// Transit-led development allocates existing city growth; it does not print population or money.
(function (CM) {
  const CFG = CM.CFG, Dev = CM.Development = {};
  Dev.settings = { radius: 6, years: 4, populationShare: .7, jobShare: .65, carryYears: 8 };
  Dev.focus = function (city, year, current) {
    if (!current) return null;
    const p = Float32Array.from(current.pop, x => Math.max(0, x - 1));
    const j = Float32Array.from(current.jobs, x => Math.max(0, x - 1));
    // Recent development opportunities decay gradually rather than disappearing at a phase boundary.
    for (const age of [2, 4, 6]) {
      const f = CM.Eras.regionFactors(city, year - age), keep = 1 - age / Dev.settings.carryYears;
      for (let r = 0; r < p.length; r++) {
        p[r] = Math.max(p[r], (f.pop[r] - 1) * keep);
        j[r] = Math.max(j[r], (f.jobs[r] - 1) * keep);
      }
    }
    CM.Eras.regionFactors(city, year);
    return { pop: Float32Array.from(p, (v, r) => Math.min(1, Math.max(v, .5 * j[r]))),
      jobs: Float32Array.from(j, (v, r) => Math.min(1, Math.max(v, .5 * p[r]))) };
  };

  const metroPull = CM.Game.prototype.metroPull;
  CM.Game.prototype.metroPull = function () {
    const model = this.model, n = model.net, C = n?.C, city = this.city;
    // The same field is also drawn every frame by the development layer.
    const key = [this.clock.y, this.clock.m, city.version, model.version, this.fleet?.ver, model.dailyStale].join(':');
    if (this._developmentPull?.net === n && this._developmentPull.city === city && this._developmentPull.key === key) return this._developmentPull.value;
    const old = metroPull.call(this);
    if (!old || !C?.stations.length) return old;
    const count = C.stations.length, parent = Int32Array.from({ length: count }, (_, i) => i);
    const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    const join = (a, b) => { parent[find(b)] = find(a); };
    const P = model.ctxs?.wd?.per[0], frequency = new Float32Array(count), lines = C.stations.map(() => new Set());
    for (const route of C.routes) {
      const f = P?.freq?.[route.id] || 0;
      if (!(f > 0)) continue;
      for (const si of route.stIdx) { frequency[si] = Math.max(frequency[si], f); lines[si].add(route.lineId); join(route.stIdx[0], si); }
    }
    for (const t of n.acc.transfers || []) if (t.inside && frequency[t.a] > 0 && frequency[t.b] > 0) join(t.a, t.b);
    // Count paid-area station groups once. Ordinary walking proximity does not create a hub bonus.
    const hubParent = Int32Array.from({ length: count }, (_, i) => i), hubFind = x => { while (hubParent[x] !== x) { hubParent[x] = hubParent[hubParent[x]]; x = hubParent[x]; } return x; };
    for (const t of n.acc.transfers || []) if (t.inside && frequency[t.a] > 0 && frequency[t.b] > 0) hubParent[hubFind(t.b)] = hubFind(t.a);
    const groups = new Map(), components = new Map(), R = Dev.settings.radius;
    for (let si = 0; si < count; si++) {
      if (!frequency[si] || C.serviced && !C.serviced[si]) continue;
      const s = C.stations[si], key = hubFind(si), component = find(si);
      if (!groups.has(key)) groups.set(key, { members: [], lines: new Set() });
      const group = groups.get(key); group.members.push(si); for (const l of lines[si]) group.lines.add(l);
      if (!components.has(component)) components.set(component, new Set());
      const cells = components.get(component);
      for (let y = Math.max(0, Math.floor(s.y - R)); y <= Math.min(city.H - 1, Math.ceil(s.y + R)); y++)
        for (let x = Math.max(0, Math.floor(s.x - R)); x <= Math.min(city.W - 1, Math.ceil(s.x + R)); x++)
          if (Math.hypot(x + .5 - s.x, y + .5 - s.y) < R) cells.add(y * city.W + x);
    }
    const reachableJobs = new Map();
    for (const [key, cells] of components) { let jobs = 0; for (const i of cells) jobs += city.jobs[i]; reachableJobs.set(key, jobs); }
    const field = new Float32Array(city.N), now = this.clock.y + (this.clock.m - 1) / 12, strengths = [];
    for (const group of groups.values()) {
      // A corridor group uses its nearest platform, not one cumulative bonus per platform record.
      const local = new Map();
      for (const si of group.members) {
        const s = C.stations[si], st = this.net.stations[s.id];
        const age = st.built ? Math.max(0, now - st.built[0] - (st.built[1] - 1) / 12) : Dev.settings.years;
        const ramp = .2 + .8 * (1 - Math.pow(1 - Math.min(1, age / Dev.settings.years), 2));
        const access = .25 + .75 * Math.min(1, Math.sqrt((reachableJobs.get(find(si)) || 0) / 50000));
        const service = Math.min(1, frequency[si] / 6);
        const sd = !model.dailyStale && model.stDailyWk, flow = sd ? sd.inn[si] + sd.out[si] + sd.xfer[si] : 0;
        const k = ramp * service * access * (.75 + .2 * Math.min(1, flow / CFG.metroLed.flowFull) + .2 * Math.min(2, group.lines.size - 1) + .2 * (CFG.metroLed.tod[st.tod || 0] || 0));
        strengths.push({ name: st.name, x: s.x, y: s.y, k });
        for (let y = Math.max(0, Math.floor(s.y - R)); y <= Math.min(city.H - 1, Math.ceil(s.y + R)); y++)
          for (let x = Math.max(0, Math.floor(s.x - R)); x <= Math.min(city.W - 1, Math.ceil(s.x + R)); x++) {
            const d = Math.hypot(x + .5 - s.x, y + .5 - s.y);
            if (d >= R) continue;
            const value = Math.min(1, k * (d <= 2 ? 1 - .15 * d : .7 * Math.pow((R - d) / (R - 2), 1.5))), i = y * city.W + x;
            local.set(i, Math.max(local.get(i) || 0, value));
          }
      }
      for (const [i, value] of local) field[i] = 1 - (1 - field[i]) * (1 - value);
    }
    strengths.sort((a, b) => b.k - a.k);
    const value = { ...old, field, all: strengths, top: strengths.slice(0, 24), development: true };
    this._developmentPull = { net: n, city, key, value };
    return value;
  };
})(window.CM);
