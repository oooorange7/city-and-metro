'use strict';
// London objectives describe a connected service corridor, not a compulsory single line.
(function (CM) {
  const T = CM.Tasks, M = CM.Metro, U = CM.U, Q = CM.Community;
  const types = { direct: 'connect', lineRiders: 'networkRiders', lineLoad: 'networkLoad',
    lineCost: 'networkCost', lineSpeed: 'networkSpeed', lineTrain: 'networkTrain' };
  T.relaxLondonTask = function (task, g) {
    if (g?.mapId !== 'ld' || ['done', 'failed', 'withdrawn'].includes(task.status) || task.ldNetworkRevision >= 1) return false;
    let changed = false;
    const visit = p => { if (types[p.type]) { p.type = types[p.type]; changed = true; } for (const child of p.parts || []) visit(child); };
    visit(task);
    if (changed) {
      task.ldNetworkRevision = 1;
      task.definitionNote = (task.definitionNote ? task.definitionNote + '；' : '') + '伦敦连接目标允许多线换乘；客流、拥挤、造价、速度与编组按连接走廊核算。';
      delete task.progress; delete task.evaluatedYM;
    }
    return changed;
  };
  const withPlan = T.withPlan;
  T.withPlan = function (g, h) {
    const value = withPlan(g, h);
    if (g.mapId !== 'ld') return value;
    const t = JSON.parse(JSON.stringify(value)); T.relaxLondonTask(t, g); return t;
  };

  // Reuse operated track topology and actual transfer edges. Same station names do not join graphs.
  T.networkCorridor = function (g, anchors, year, byCost) {
    const C = g.compiled, net = g.net || C.net, acc = g.model.net?.C === C ? g.model.net.acc : null;
    if (!anchors?.length || !C.stations.length) return null;
    const graph = C.stations.map(() => []), usable = i => i != null && (!C.serviced || C.serviced[i]);
    const rawTransfers = new Map((Q.state(net)?.transfers || []).map(t => [t.id, t]));
    const stationCost = i => M.stationCost(C.stations[i].type, C.stations[i].size, year);
    const link = (a, b, edge) => { if (usable(a) && usable(b)) graph[a].push({ ...edge, to: b }); };
    for (const cs of C.segs.values()) {
      const a = C.sIndex.get(cs.seg.a), b = C.sIndex.get(cs.seg.b), key = 'track:' + M.trackKey(cs.seg);
      const edge = { key, cs, cost: byCost ? M.trackCost(cs.g, cs.seg.type, year) : 0, distance: cs.g.lenM };
      link(a, b, edge); link(b, a, edge);
    }
    for (const t of acc?.transfers || []) {
      const raw = rawTransfers.get(t.id) || (Q.state(net)?.transfers || []).find(q => q.a === C.stations[t.a]?.id && q.b === C.stations[t.b]?.id || q.b === C.stations[t.a]?.id && q.a === C.stations[t.b]?.id);
      let cost = 0;
      if (byCost && t.inside && raw) {
        const v = raw.kind === 'vertical' ? Q.verticalInfo(net, raw) : null;
        cost = v ? Q.verticalConstructionCost(v.rise, v.horizontal, year) : Q.transferConstructionCost(raw.type, Q.pathLength(raw.pts), year);
      }
      link(t.a, t.b, { key: 'transfer:' + (raw?.id || [t.a, t.b].sort((a, b) => a - b).join(':')), cost, distance: t.distanceM ?? t.m ?? 1 });
    }
    const sets = anchors.map(a => C.stations.map((s, i) => usable(i) && U.dist(s.x, s.y, a.x, a.y) <= (a.r || 3) ? i : -1).filter(i => i >= 0));
    if (sets.some(s => !s.length) || !new T().evaluate({ type: 'connect', anchors }, g).ok) return null;
    const stations = new Set(), edges = new Map(), lines = new Set(), stages = [];
    let starts = new Map(sets[0].map(i => [i, byCost ? stationCost(i) : 0]));
    for (let pair = 1; pair < sets.length; pair++) {
      const dist = new Float64Array(C.stations.length).fill(Infinity), pred = new Array(C.stations.length), heap = new U.Heap(128);
      for (const [s, cost] of starts) { dist[s] = cost; heap.push(cost, s); }
      while (heap.n) {
        const from = heap.pop(), d = heap.lastKey; if (d !== dist[from]) continue;
        for (const edge of graph[from]) {
          const value = d + (byCost ? edge.cost + stationCost(edge.to) : Math.max(.1, edge.distance));
          if (value < dist[edge.to]) { dist[edge.to] = value; pred[edge.to] = { from, edge }; heap.push(value, edge.to); }
        }
      }
      starts = new Map(sets[pair].filter(i => Number.isFinite(dist[i])).map(i => [i, dist[i]]));
      if (!starts.size) return null;
      stages.push(pred);
    }
    let end = [...starts].sort((a, b) => a[1] - b[1])[0][0];
    stations.add(end);
    // Carry anchor choices through the entire journey, including overlapping catchments.
    for (let stage = stages.length - 1; stage >= 0; stage--) while (stages[stage][end]) {
      const { from, edge } = stages[stage][end]; stations.add(from); edges.set(edge.key, edge); if (edge.cs) lines.add(edge.cs.seg.line); end = from;
    }
    return { stations, edges, lines, cost: byCost ? [...stations].reduce((n, i) => n + stationCost(i), 0) + [...edges.values()].reduce((n, e) => n + e.cost, 0) : 0 };
  };
  const evaluate = T.prototype.evaluatePart;
  T.prototype.evaluatePart = function (t, g) {
    if (!Object.values(types).filter(x => x !== 'connect').includes(t.type)) return evaluate.call(this, t, g);
    const path = T.networkCorridor(g, t.anchors, t.y0 || g.clock.y, t.type === 'networkCost');
    if (!path) return { ok: false, value: 0, text: t.type === 'networkCost' ? '连通后核算走廊造价（目标 ≤ ' + U.fmtMoney(t.budget) + '）' : '目标地点接入同一运营线网后统计（允许换乘）' };
    const atMost = (value, target) => U.clamp(target / Math.max(1e-6, value), 0, 1);
    if (t.type === 'networkCost') return { ok: path.cost <= t.budget, value: atMost(path.cost, t.budget), text: '连接走廊造价 ' + U.fmtMoney(path.cost) + ' / 目标 ≤ ' + U.fmtMoney(t.budget) + '（允许换乘）' };
    if (t.type === 'networkRiders') {
      let riders = 0, km = 0; for (const [id, stats] of T.lineStats(g)) if (path.lines.has(id)) { riders += stats.riders; km += stats.km; }
      const value = riders / Math.max(.1, km);
      return { ok: value >= t.perKm, value: value / t.perKm, text: '连接走廊所用线路每公里日客流 ' + U.fmtPeople(value) + ' / 目标 ' + U.fmtPeople(t.perKm) + ' 人次（允许换乘）' };
    }
    if (t.type === 'networkLoad') {
      const rows = T.crowdOf(g).filter(r => path.lines.has(r.lid));
      if (!rows.length || rows.some(r => r.noTrain)) return { ok: false, value: 0, text: '连接走廊尚无可用的早高峰运营结果' };
      const value = Math.max(...rows.map(r => r.lf));
      return { ok: value <= t.target, value: atMost(value, t.target), text: '连接走廊最高满载率 ' + U.fmtPct(value) + ' / 目标 ≤ ' + U.fmtPct(t.target) + '（允许换乘）' };
    }
    const routes = g.compiled.routes.filter(r => !r.svc && path.lines.has(r.lineId));
    if (!routes.length) return { ok: false, value: 0, text: '连接走廊没有运营线路' };
    if (t.type === 'networkSpeed') { const value = Math.min(...routes.map(r => r.kmh)); return { ok: value >= t.kmh, value: value / t.kmh, text: '连接走廊最低线路速度 ' + value + ' km/h / 目标 ≥ ' + t.kmh + ' km/h' }; }
    const min = Math.min(...routes.map(r => r.cars)), max = Math.max(...routes.map(r => r.cars)), ok = (!t.min || min >= t.min) && (!t.max || max <= t.max);
    return { ok, value: ok ? 1 : t.min ? min / t.min : atMost(max, t.max), text: '连接走廊编组 ' + min + (min === max ? '' : '–' + max) + ' 节 / 目标 ' + (t.min ? '≥ ' + t.min : '≤ ' + t.max) + ' 节' };
  };
})(window.CM);
