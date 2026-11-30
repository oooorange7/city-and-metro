'use strict';
// 背景交通线路（v2.9，通用机制「铁路与渡轮走廊」）：DATA.bg.lines 按真实线路声明普通铁路与渡轮——车站、走向（path，增量编码）、开停年月（y0 / y1）、
// 平均速度（km/h，含停站）、平均班次间隔（head，分钟，可为年份曲线）与票价类别（kind：rail / ferry，票价见 DATA.bg.fares）。
// 这些线路不归玩家经营，也不占道路。方式选择时，起终点附近有车站的出行可以改乘它们：步行或短途接驳到站、候车、乘车、换乘、票价合计为广义时间，
// 与开车按 Logit 分担（最多 bg.maxShare）；地铁再与「开车 + 背景交通」的混合成本比较。所以铁路和渡轮沿线的出行本来就有不错的选择，
// 地铁在这些走廊上要更快、更直接或更便宜才争得到乘客，在它们覆盖不到的地方潜力更大。
// 站到站的最短路只在主线程计算（每次交通刷新按当时的年份与时间价值重算，线路开停时立即刷新），方式选择线程只查表，结果与线程数无关。
(function (CM) {
  const U = CM.U, INF = 1e30, KA = 3;
  const BgNet = { KA: KA };
  CM.BgNet = BgNet;
  const yof = function (v) { return Array.isArray(v) ? v[0] + ((v[1] || 1) - 1) / 12 : v; };
  BgNet.yearOf = yof;
  // 只启用地图明确提供的铁路和渡轮线路。
  BgNet.lines = function () { return CM.DATA?.bg?.lines || null; };
  BgNet.active = function (L, t) { return (L.y0 == null || t >= yof(L.y0) - 1e-6) && (L.y1 == null || t < yof(L.y1) - 1e-6); };
  // 当年运营中的线路（比较这串字符就知道线网有没有变）
  BgNet.keyAt = function (t) { const ls = BgNet.lines(); if (!ls) return ''; let s = ''; for (const L of ls) s += BgNet.active(L, t) ? '1' : '0'; return s; };
  const headAt = function (L, t) { return Array.isArray(L.head) ? U.interp(L.head, t) : (L.head || 15); };

  // 站点：各线路的车站按名称合并（同名且相距 600 m 以内即同一座，可以换乘）。编号与年份无关，存档与求解数组长度不随线路开停变化
  const hubCache = new WeakMap();
  BgNet.hubs = function (ls) {
    ls = ls || BgNet.lines(); if (!ls) return null;
    let H = hubCache.get(ls); if (H) return H;
    const hubs = [], lineStops = [], lineGeo = [];
    ls.forEach(function (L) {
      const ids = [];
      for (const s of L.stops) {
        let k = -1; for (let i = 0; i < hubs.length; i++) if (hubs[i].name === s[0] && U.dist(hubs[i].x, hubs[i].y, s[1], s[2]) < 2.4) { k = i; break; }
        if (k < 0) { k = hubs.length; hubs.push({ name: s[0], x: s[1], y: s[2], lines: [], kinds: 0 }); }
        const h = hubs[k]; if (h.lines.indexOf(L) < 0) h.lines.push(L); h.kinds |= L.kind === 'ferry' ? 2 : 1;
        ids.push(k);
      }
      lineStops.push(ids);
      lineGeo.push(geoOf(L));
    });
    H = { hubs: hubs, lineStops: lineStops, lineGeo: lineGeo, NB: hubs.length };
    hubCache.set(ls, H); return H;
  };
  BgNet.ferries = function (t) {
    const ls = BgNet.lines(), H = BgNet.hubs(ls);
    return H ? ls.flatMap((L, i) => L.kind === 'ferry' && BgNet.active(L, t) ? [{ name: L.name, color: L.color, pts: H.lineGeo[i].pts, n: 1 }] : []) : [];
  };
  BgNet.size = function () { const H = BgNet.hubs(); return H ? H.NB : 0; };
  // 线路走向：有 path 时沿走向量车站之间的里程，没有时按直线 × 1.15
  function geoOf(L) {
    const raw = L.path && CM.Geo && CM.Geo.dec ? CM.Geo.dec(L.path) : null, pts = L.pts ? L.pts.map(function (p) { return [p[0], p[1]]; }) : [];
    if (raw && raw.length >= 4) for (let i = 0; i + 1 < raw.length; i += 2) pts.push([raw[i], raw[i + 1]]);
    const along = [];
    if (pts.length >= 2) {
      const cum = U.cumLen(pts);
      for (const s of L.stops) {
        let best = 1e18, at = 0;
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], LL = dx * dx + dy * dy || 1e-9, t = U.clamp(((s[1] - a[0]) * dx + (s[2] - a[1]) * dy) / LL, 0, 1);
          const x = a[0] + t * dx, y = a[1] + t * dy, d = (x - s[1]) * (x - s[1]) + (y - s[2]) * (y - s[2]);
          if (d < best) { best = d; at = cum[i] + t * Math.sqrt(LL); }
        }
        along.push(at);
      }
      return { pts: pts, cum: cum, along: along };
    }
    const p2 = L.stops.map(function (s) { return [s[1], s[2]]; });
    return { pts: p2, cum: U.cumLen(p2), along: null };
  }
  const segKm = function (G, L, j) {
    const a = L.stops[j], b = L.stops[j + 1], cell = CM.CFG.CELL_M / 1000;
    if (G.along) { const d = Math.abs(G.along[j + 1] - G.along[j]); if (d > 0.05) return d * cell; }
    return U.dist(a[1], a[2], b[1], b[2]) * cell * (L.kind === 'ferry' ? 1.2 : 1.15);
  };

  // 构建：t 年运营中的线路组成的网络，站到站的广义时间（含首次候车与票价）、实际时间、渡轮占乘车时间的比例、乘车里程与路径（供日汇总回溯）
  BgNet.build = function (t, prm) {
    const ls = BgNet.lines(); if (!ls) return null;
    const H = BgNet.hubs(ls), NB = H.NB, B = CM.DATA.bg;
    const nodeLine = [], nodeStop = [], nodeHub = [], lineBase = [];
    for (let k = 0; k < NB; k++) { nodeLine.push(-1); nodeStop.push(-1); nodeHub.push(k); }
    const act = ls.map(function (L) { return BgNet.active(L, t); });
    ls.forEach(function (L, li) { lineBase.push(nodeLine.length); if (!act[li]) return; H.lineStops[li].forEach(function (k, j) { nodeLine.push(li); nodeStop.push(j); nodeHub.push(k); }); });
    const nn = nodeLine.length, adj = []; for (let v = 0; v < nn; v++) adj.push([]);
    const waitCap = B.waitCap || 12, dwell = { rail: 0.5, ferry: 1 };
    ls.forEach(function (L, li) {
      if (!act[li]) return;
      // 候车：班次密时按半个班次；班次稀疏时乘客按时刻表到站，取 3 分钟 + 班次的两成（最多 waitCap）
      const hd = headAt(L, t), base = lineBase[li], ids = H.lineStops[li], G = H.lineGeo[li], w = Math.min(hd / 2, 3 + hd * 0.2, waitCap), v = L.speed || (L.kind === 'ferry' ? 18 : 40);
      for (let j = 0; j < ids.length; j++) {
        adj[ids[j]].push([base + j, prm.waitW * w + prm.tpen, w, 0, 0, 0]);   // 上车：候车 + 换乘惩罚（第一次上车的惩罚在最后扣回）
        adj[base + j].push([ids[j], 0, 0, 0, 0, 0]);                          // 下车
        if (j + 1 < ids.length) {
          const km = segKm(G, L, j), m = km / v * 60 + (dwell[L.kind] || 0.5), ferry = L.kind === 'ferry' ? m : 0;
          adj[base + j].push([base + j + 1, m, m, ferry, km, m]); adj[base + j + 1].push([base + j, m, m, ferry, km, m]);
        }
      }
    });
    const vot = prm.vot > 0 ? prm.vot : 1, fares = B.fares || {};
    const fRail = fares.rail ? U.interp(fares.rail, t) / vot * 60 : (prm.bgFare || 0) / vot * 60, fFerry = fares.ferry ? U.interp(fares.ferry, t) / vot * 60 : fRail;   // 没写票价时按地铁起步价
    const Gt = new Float32Array(NB * NB).fill(INF), At = new Float32Array(NB * NB), Ff = new Float32Array(NB * NB), KM = new Float32Array(NB * NB), pred = new Int32Array(NB * nn).fill(-1);
    const dist = new Float64Array(nn), dA = new Float64Array(nn), dF = new Float64Array(nn), dK = new Float64Array(nn), dR = new Float64Array(nn), done = new Uint8Array(nn);
    for (let s = 0; s < NB; s++) {
      if (!H.hubs[s].lines.some(function (L) { return act[ls.indexOf(L)]; })) continue;
      dist.fill(INF); done.fill(0); dist[s] = 0; dA[s] = 0; dF[s] = 0; dK[s] = 0; dR[s] = 0;
      const pb = s * nn;
      // 小图（几百个节点）：线性选点的 Dijkstra，顺序固定、结果确定
      for (;;) {
        let u = -1, du = INF;
        for (let v = 0; v < nn; v++) if (!done[v] && dist[v] < du) { du = dist[v]; u = v; }
        if (u < 0) break;
        done[u] = 1;
        for (const e of adj[u]) { const v = e[0], nd = du + e[1]; if (nd < dist[v] - 1e-9) { dist[v] = nd; dA[v] = dA[u] + e[2]; dF[v] = dF[u] + e[3]; dK[v] = dK[u] + e[4]; dR[v] = dR[u] + e[5]; pred[pb + v] = u; } }
      }
      for (let q = 0; q < NB; q++) {
        if (q === s || dist[q] >= INF || !(dK[q] > 0)) continue;
        Gt[s * NB + q] = dist[q] - prm.tpen + (dF[q] > 0 ? fFerry : fRail);
        At[s * NB + q] = dA[q]; Ff[s * NB + q] = dR[q] > 0 ? U.clamp(dF[q] / dR[q], 0, 1) : 0; KM[s * NB + q] = dK[q];
      }
    }
    return { t: t, NB: NB, nn: nn, G: Gt, A: At, F: Ff, KM: KM, pred: pred, nodeLine: Int16Array.from(nodeLine), nodeStop: Int16Array.from(nodeStop), nodeHub: Int32Array.from(nodeHub), act: act, max: B.maxShare != null ? B.maxShare : 0.9 };
  };

  // 小区到站：步行（直线 × 1.3，1.2 km 内）或短途接驳（公交、停车换乘，5 km 内，按候车 5 分钟、18 km/h、广义时间 ×1.4）；取广义时间最短的 3 个车站
  BgNet.access = function (model, net, prm) {
    const Z = model.Z, fn = model.fn, H = BgNet.hubs(), NB = H.NB, cell = CM.CFG.CELL_M / 1000;
    const zs = new Int16Array(Z * KA).fill(-1), zg = new Float32Array(Z * KA), zt = new Float32Array(Z * KA);
    const live = new Uint8Array(NB), ls = BgNet.lines();
    ls.forEach(function (L, li) { if (net.act[li]) for (const k of H.lineStops[li]) live[k] = 1; });
    const mpm = (CM.CFG.walk && CM.CFG.walk.mPerMin) || 75, cand = [];
    for (let z = 0; z < Z; z++) {
      const x = fn.nx[z], y = fn.ny[z]; cand.length = 0;
      for (let k = 0; k < NB; k++) {
        if (!live[k]) continue;
        const h = H.hubs[k], km = U.dist(x, y, h.x, h.y) * cell * 1.3;
        if (km > 5) continue;
        let t, gq;
        if (km <= 1.2) { t = km * 1000 / mpm; gq = prm.walkW * t; }
        else { t = 5 + km / 18 * 60; gq = t * 1.4; if (h.kinds === 2 && km > 3) continue; }
        cand.push([gq, t, k]);
      }
      cand.sort(function (a, b) { return a[0] - b[0] || a[2] - b[2]; });
      for (let i = 0; i < KA && i < cand.length; i++) { zs[z * KA + i] = cand[i][2]; zg[z * KA + i] = cand[i][0]; zt[z * KA + i] = cand[i][1]; }
    }
    return { zs: zs, zg: zg, zt: zt };
  };
  // 模型当前年份的网络（交通刷新时年份变化才重算；小区布局变化时重算接驳）
  BgNet.forModel = function (model, prm) {
    if (!BgNet.lines() || !model.fn) return null;
    const fares = CM.DATA.bg && CM.DATA.bg.fares;
    const bgFare = !(fares && fares.rail) && model.fareFor ? model.fareFor(0) : 0;
    const key = (CM.mapId || '') + ':' + model.year + ':' + (prm.vot || 0).toFixed(4) + ':' + model.Z + ':' + bgFare;
    const c = model._bgNet;
    if (c && c.key === key && c.fnKey === model.fn.key) return c;
    const net = BgNet.build(model.year, Object.assign({}, prm, { tpen: CM.CFG.choice.transferPen, bgFare: bgFare })); if (!net) return null;
    const a = BgNet.access(model, net, prm);
    net.zs = a.zs; net.zg = a.zg; net.zt = a.zt; net.key = key; net.fnKey = model.fn.key;
    model._bgNet = net;
    return net;
  };

  // 日汇总：各小区出发的铁路 / 渡轮出行、各线路上车人数与断面最大客流（按站到站需求沿最短路回溯）
  BgNet.daily = function (model) {
    const net = model._bgNet, ls = BgNet.lines(); if (!net || !ls) return null;
    const H = BgNet.hubs(ls), NB = net.NB, nn = net.nn, Z = model.Z, W = CM.CFG.trips.weekWeights;
    const one = function (per) {
      const o = { zR: new Float32Array(Z), zF: new Float32Array(Z), trips: new Float32Array(Z), board: new Float32Array(ls.length), pkm: new Float32Array(ls.length), seg: ls.map(function (L) { return new Float32Array(Math.max(1, L.stops.length - 1)); }), hub: new Float32Array(NB), total: 0, ferry: 0, ready: true };
      const pair = new Float64Array(NB * NB);
      for (let p = 0; p < per.length; p++) {
        const P = per[p], h = model.pHours[p];
        if (!P || !P.stats || !P.bgDS || P.bgDS.length !== NB * NB || !P.zBgR || P.zBgR.length !== Z) { o.ready = false; continue; }
        for (let z = 0; z < Z; z++) { o.zR[z] += P.zBgR[z] * h; o.zF[z] += P.zBgF[z] * h; o.trips[z] += P.zTrips[z] * h; }
        for (let i = 0; i < NB * NB; i++) if (P.bgDS[i] > 0) pair[i] += P.bgDS[i] * h;
      }
      for (let s = 0; s < NB; s++) for (let q = 0; q < NB; q++) {
        const d = pair[s * NB + q]; if (!(d > 0)) continue;
        o.total += d; o.hub[s] += d; o.ferry += d * net.F[s * NB + q];
        let v = q, guard = 0;
        while (v !== s && v >= 0 && guard++ < 400) {
          const u = net.pred[s * nn + v]; if (u < 0) break;
          const lu = net.nodeLine[u], lv = net.nodeLine[v];
          if (lu >= 0 && lu === lv) { const j = Math.min(net.nodeStop[u], net.nodeStop[v]); o.seg[lu][j] += d; o.pkm[lu] += d * segKm(H.lineGeo[lu], ls[lu], j); }
          else if (lu < 0 && lv >= 0) o.board[lv] += d;
          v = u;
        }
      }
      return o;
    };
    const wd = one(model.ctxs.wd.per), we = one(model.ctxs.we.per);
    const mix = function (a, b) { if (a instanceof Float32Array) { const r = new Float32Array(a.length); for (let i = 0; i < a.length; i++) r[i] = a[i] * W.wd + b[i] * W.we; return r; } return a * W.wd + b * W.we; };
    const avg = { zR: mix(wd.zR, we.zR), zF: mix(wd.zF, we.zF), trips: mix(wd.trips, we.trips), board: mix(wd.board, we.board), pkm: mix(wd.pkm, we.pkm), seg: wd.seg.map(function (a, i) { return mix(a, we.seg[i]); }), hub: mix(wd.hub, we.hub), total: mix(wd.total, we.total), ferry: mix(wd.ferry, we.ferry), ready: wd.ready && we.ready };
    return { wd: wd, we: we, avg: avg, t: net.t, act: net.act.slice() };
  };

})(window.CM);
