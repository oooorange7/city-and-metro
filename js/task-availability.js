'use strict';
(function (CM) {
  const T = CM.Tasks, U = CM.U, D = CM.DATA, M = CM.Metro;
  const ym = (y, m = 1) => U.ymIndex(y, m);
  const pair = m => [Math.floor(m / 12), m % 12 + 1];
  const words = m => pair(m).join(' 年 ') + ' 月';
  const BUILD_MONTHS = 12;
  const REGION_GOALS = new Set(['regionCov', 'regionShare', 'regionCommute', 'regionPull', 'todNet', 'xferShare', 'xferHub', 'hub', 'spacing']);

  function facilityRegion(city, f) {
    if (f.taskRegion) return city.regions.findIndex(r => r.id === f.taskRegion);
    if (f.ext || !Number.isFinite(f.x) || !Number.isFinite(f.y)) return -1;
    const cell = city.cellAt(f.x, f.y);
    if (cell < 0 || city.landFrac[cell] < 0.5 || !city.cellLocked(cell)) return -1;
    const k = city.lockRegion(cell), r = city.regions[k];
    return r.open != null && !r.empty && !r.hub ? k : -1;
  }

  // 检查建站半径内的实际用地。预计日期来自地图的建设锁区和历史岸线。
  function sites(city, x, y, radius, regionOnly) {
    let first = Infinity;
    const locks = city.lockState(), now = ym(city.terrainYear);
    function sample(px, py, cell) {
      const k = city.lockRegion(cell), rg = city.regions[k];
      if ((regionOnly != null && city.region[cell] !== regionOnly) || (rg.empty && !rg.hub) || rg.passOnly) return false;
      if (M.checkSite(city, px, py, 'underground').ok) { first = -Infinity; return true; }
      const water = city.waterAt(px, py);
      const fill = water >= 60001 ? D.reclaim?.[water - 60001]?.year : null;
      if ((!fill && city.waterDistAt(px, py) < 0.05 && !city.narrowWaterAt(px, py)) || city.landMax[cell] < 0.5) return false;
      let scenicOpen = now;
      if (city.regions[city.region[cell]].scenic && !M.scenicGate(city, px, py)) {
        scenicOpen = Infinity;
        for (const f of CM.Fac.list()) {
          if (f.ext || f.T.hub || f.open <= city.terrainYear || U.dist(px, py, f.x, f.y) > 2.4) continue;
          const site = city.cellAt(f.x, f.y);
          if (site >= 0 && city.regions[city.region[site]].scenic) scenicOpen = Math.min(scenicOpen, Math.ceil(f.open * 12 - 1e-6));
        }
        if (!Number.isFinite(scenicOpen)) return false;
      }
      if (city.protectedId[cell] > 0 && D.landmarks[city.protectedId[cell] - 1]?.kind !== 'campus' &&
          city.inLandmarkSite(city.protectedId[cell] - 1, px, py)) return false;
      let unlock = locks.mask[cell] ? ym(locks.year[cell] || (fill && rg.open) || Infinity) : now;
      if (rg.id === 'airport' && D.airport && !D.airport.buildable && D.airport.closeYear >= city.terrainYear) {
        unlock = Math.max(unlock, ym(D.airport.closeYear, 8));
      }
      const available = Math.max(unlock, scenicOpen, fill ? ym(fill) : now);
      if (available > now) first = Math.min(first, available);
      return false;
    }
    const c0 = city.cellAt(x, y);
    if (c0 >= 0 && sample(x, y, c0)) return first;
    const r2 = radius * radius + 1e-8;
    for (let j = Math.max(0, Math.floor(y - radius)); j < Math.min(city.H, Math.ceil(y + radius)); j++) {
      for (let i = Math.max(0, Math.floor(x - radius)); i < Math.min(city.W, Math.ceil(x + radius)); i++) {
        const c = j * city.W + i;
        if (city.landMax[c] < 0.5) continue;
        for (const dy of [0.25, 0.75]) for (const dx of [0.25, 0.75]) {
          if ((i + dx - x) ** 2 + (j + dy - y) ** 2 <= r2 && sample(i + dx, j + dy, c)) return first;
        }
        const px = U.clamp(x, i + 0.01, i + 0.99), py = U.clamp(y, j + 0.01, j + 0.99);
        if ((px - x) ** 2 + (py - y) ** 2 <= r2 && sample(px, py, c)) return first;
      }
    }
    return first;
  }

  function regionSites(city, ids) {
    const regions = new Set(ids);
    const locks = city.lockState();
    let first = Infinity, found = false;
    for (let c = 0; c < city.N; c++) {
      const rg = city.regions[city.region[c]];
      if (!regions.has(rg.id)) continue;
      found = true;
      if (city.landMax[c] < 0.5 || (rg.empty && !rg.hub) || rg.scenic || rg.passOnly) continue;
      const x = c % city.W + 0.5, y = Math.floor(c / city.W) + 0.5;
      if (!locks.mask[c] && M.checkSite(city, x, y, 'underground').ok) return -Infinity;
      first = Math.min(first, locks.year[c] ? ym(locks.year[c]) : sites(city, x, y, 0.4, city.region[c]));
    }
    return found ? first : -Infinity;
  }

  const buildOpening = (city, f) => {
    const k = facilityRegion(city, f), r = city.regions[k];
    return k >= 0 && !city.unlockAll && !city.regionOpen[k] && Number.isFinite(r.open) ? ym(r.open) : -Infinity;
  };
  T.facilityTaskReady = (city, f) => buildOpening(city, f) === -Infinity;

  function facilityDates(city, f) {
    const located = Number.isFinite(f.x) && Number.isFinite(f.y);
    const ground = f.ext || !located ? -Infinity : sites(city, f.x, f.y,
      (f.lmK >= 0 ? Math.max(D.landmarks[f.lmK]?.w || 0, D.landmarks[f.lmK]?.d || 0) / 2 / CM.CFG.CELL_M : Math.max(0.5, f.r || 0)) + 2.4);
    const index = located ? city.cellAt(f.x, f.y) : -1, water = index >= 0 && city.waterAt(f.x, f.y);
    const fill = !f.ext && index >= 0 && city.landFrac[index] < 0.3 && water >= 60001 ? D.reclaim?.[water - 60001]?.year : null;
    return {
      build: Math.max(ground, buildOpening(city, f)),
      operation: Math.max(f.open > -1e8 ? Math.ceil(f.open * 12 - 1e-6) : -Infinity, fill ? ym(fill) : -Infinity),
    };
  }

  // 输出每个受日期限制的条件。结算期限以最晚的要求为准。
  T.availabilityWindows = function (g, task) {
    const city = g.city;
    if (!city?.lockRegion || !city.terrainYear) return [];
    const out = [], seen = new Set();
    const add = (key, name, from, months, type) => {
      if (from !== -Infinity && !seen.has(key)) out.push({ name, from, months, type });
      seen.add(key);
    };
    const visit = p => {
      for (const raw of p.anchors || []) {
        const a = Array.isArray(raw) ? T.placeOf(raw[0]) : raw, r = (Array.isArray(raw) ? raw[1] : a?.r) || 3;
        if (a && Number.isFinite(a.x) && Number.isFinite(a.y)) {
          const key = [a.x, a.y, r].join(',');
          if (!seen.has(key)) add(key, a.name, sites(city, a.x, a.y, r), BUILD_MONTHS, 'build');
        }
      }
      if (['hub', 'spot'].includes(p.type) && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        add('at:' + p.x + ',' + p.y, p.place || task.title, sites(city, p.x, p.y, p.r || 3), BUILD_MONTHS, 'build');
      }
      if (REGION_GOALS.has(p.type) && p.regions?.length) {
        add('regions:' + p.regions.join(','), p.areaName || task.title, regionSites(city, p.regions), BUILD_MONTHS, 'build');
      }
      if (p.fac && (p.type === 'facShare' || p === task && task.coolKey === 'fac:' + p.fac)) {
        const f = CM.Fac.byId(p.fac);
        if (f) {
          const dates = facilityDates(city, f), duration = task.kind === 'dyn' && task.coolKey === 'fac:' + f.id ? task.months : null;
          add('build:' + f.id, f.name, dates.build, duration || BUILD_MONTHS, 'build');
          if (p.type === 'facShare') {
            const last = f.close != null ? Math.ceil(f.close * 12 - 1e-6) - 1 : Infinity;
            add('ops:' + f.id, f.name, dates.operation, Math.max(T.FAC_SETTLE, p.sustain || task.sustain || 0), 'operation');
            if (dates.build > last || dates.operation > last) out.push({ name: f.name, from: Infinity, type: 'operation' });
          }
        }
      }
      for (const part of p.parts || []) visit(part);
    };
    visit(task);
    return out;
  };

  T.canOfferBy = function (g, task, deadline) {
    return T.availabilityWindows(g, task).every(w => Number.isFinite(w.from) && w.from + w.months <= deadline);
  };

  T.alignAvailability = function (t, g, windows = T.availabilityWindows(g, t)) {
    if (!t.deadline) return true;
    const current = ym(...t.deadline);
    let latest = current, reason = null;
    for (const w of windows) {
      if (!Number.isFinite(w.from)) return false;
      const duration = w.months;
      if (w.from + duration > latest) {
        latest = w.from + duration;
        reason = w;
      }
    }
    if (reason) {
      latest = Math.max(latest, ym(g.clock.y, g.clock.m) + reason.months);
      t.deadline = pair(latest);
      t.facDelay = reason.name + '预计于 ' + words(reason.from) + (reason.type === 'build' ? '开放建设' : '启用') + '，任务截止顺延至 ' + words(latest);
    }
    return true;
  };

  T.withdrawUnavailable = function (tasks, t, g) {
    tasks.active.splice(tasks.active.indexOf(t), 1);
    t.status = 'withdrawn';
    t.closedAt = [g.clock.y, g.clock.m];
    t.why = '任务所需地点没有可建设的站址，或设施在可接入前已停用。';
    (tasks.adjusted ||= []).push(t);
  };

  // 从保存的开放日期还原结算月的建设范围。只在旧失败记录需要核验时生成。
  function historicCity(city, date, cache) {
    const [year] = pair(date);
    const open = Uint8Array.from(city.regions, (r, k) => {
      const opened = city.regionOpenDate?.[k];
      return opened ? ym(...opened) <= date : (r.open != null && ym(r.open) <= date);
    });
    const key = year + ':' + open.join('');
    if (cache.has(key)) return cache.get(key);
    const view = Object.create(city);
    Object.assign(view, { regionOpen: open, legacySeeds: null, _lk: null, terrainYear: year });
    if ((D.reclaim || []).some(r => r.year > Math.min(year, city.terrainYear) && r.year <= Math.max(year, city.terrainYear))) view.buildWater();
    cache.set(key, view);
    return view;
  }

  function hasTargets(t) {
    return t.anchors?.length || t.fac || t.regions?.length || (t.parts || []).some(hasTargets);
  }

  T.restoreAvailability = function (tasks, g) {
    if (!g.city?.lockRegion) return;
    for (const t of tasks.active.slice()) if (!T.alignAvailability(t, g)) T.withdrawUnavailable(tasks, t, g);
    tasks.offers = (tasks.offers || []).filter(t => T.availabilityWindows(g, t).every(w => Number.isFinite(w.from)));
    if (g.city.unlockAll) return;
    const historical = new Map(), now = ym(g.clock.y, g.clock.m);
    for (const t of tasks.failed.slice()) {
      if (!t.deadline || !t.closedAt || t.why || t.fareWhy || !hasTargets(t)) continue;
      const cutoff = ym(...t.closedAt);
      if (cutoff < ym(...t.deadline)) continue;
      const view = historicCity(g.city, cutoff, historical);
      const missed = T.availabilityWindows({ city: view }, t).filter(w => Number.isFinite(w.from) && w.from > cutoff);
      if (!missed.length) continue;
      const restored = T.availabilityWindows(g, t);
      if (restored.some(w => !Number.isFinite(w.from))) continue;
      const later = Math.max(...missed.map(w => Math.max(now, w.from) + w.months));
      tasks.failed.splice(tasks.failed.indexOf(t), 1);
      t.previousSettlement = { deadline: t.deadline, closedAt: t.closedAt };
      const f = t.type === 'facShare' ? CM.Fac.byId(t.fac) : null;
      if (f?.close != null && Math.ceil(f.close * 12 - 1e-6) <= now) {
        t.status = 'withdrawn';
        t.why = '原截止时设施尚未启用或无法建设，现已停用。';
        (tasks.adjusted ||= []).push(t);
      } else {
        t.status = 'active'; t.streak = 0; t.deadline = pair(later);
        delete t.closedAt; delete t.evaluatedYM; delete t.progress; delete t.samples; delete t.graced;
        t.facDelay = '原截止时，' + [...new Set(missed.map(w => w.name))].join('、') + '尚未开放建设或启用。任务已恢复，截止 ' + words(later);
        tasks.active.push(t);
        T.alignAvailability(t, g, restored);
      }
      // 取消尚在生效的同笔失败处罚，保留过去账目。日期与原因同时吻合才移除。
      const penalty = T.failPenalty(t);
      const expiry = t.kind === 'opt' ? { sat: cutoff + 5 } : { sat: cutoff + penalty.months - 1, grant: cutoff + penalty.months - 1 };
      const reason = (t.kind === 'opt' ? '可选挑战未完成：' : '任务未完成：') + t.title;
      if (g.econ?.mods) g.econ.mods = g.econ.mods.filter(m => m.reason !== reason || m.until !== expiry[m.kind] || m.until < now);
    }
  };
})(window.CM);
