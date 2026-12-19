'use strict';
// Metro Game community systems. Original City and Metro © VinsonFung; non-commercial only.
(function (CM) {
  const C = CM.Community = {}, M = CM.Metro, U = CM.U, CFG = CM.CFG;
  C.VERSION = '1.0.0'; C.SIZES = ['S', 'M', 'L', 'XL', 'XXL'];C.MANUAL_TRANSFER_M=800;
  CFG.saves.prefix='metro-game.community.';CFG.saves.dbName='metro-game-community';
  C.PROFILES = { easy: { name: '简单', service: 1.3, funds: 1.25 }, normal: { name: '一般', service: 1.1, funds: 1 }, hard: { name: '困难', service: 1, funds: .85 }, real: { name: '真实', service: .95, funds: .75 } };
  C.preferences = { profile: 'normal', finance: true, autoTransferM:250 };
  C.normalize = function () {
    Object.assign(CFG.metro.sizeName, { XL: '超大型', XXL: '巨型' });
    Object.assign(CFG.metro.stationCap, { XL: 140000, XXL: 280000 });
    Object.assign(CFG.metro.carsBySize, { XL: 8, XXL: 8 });
    const fill = function (cost, ops) {
      for (const t of Object.keys(cost.station)) { const a = cost.station[t]; a.XL = a.L * 1.9; a.XXL = a.L * 3.6; }
      ops.stationDaily.XL = ops.stationDaily.L * 1.85; ops.stationDaily.XXL = ops.stationDaily.L * 3.4;
    };
    fill(CFG.cost, CFG.ops);
    for (const m of Object.values(CM.MAPS)) fill(m.cfg.cost, m.cfg.ops);
    Object.assign(CM.TOD.SIZE, { XL: 2.4, XXL: 3.8 });
  };
  M.sizeList=()=>C.SIZES.slice();
  C.normalize();
  const use = CM.useMap;
  CM.useMap = function (id) { const r = use(id); C.normalize(); return r; };
  C.state = function (net) { return net.community; };
  C.makeState = function (opts, legacy) {
    return { v: 2, enabled: !opts.tutorial, profile: opts.mode === 'free' ? 'sandbox' : (opts.profile || C.preferences.profile),
      finance: opts.mode !== 'free' && !opts.tutorial && (opts.finance == null ? C.preferences.finance : opts.finance),
      autoTransferM:legacy?0:(opts.autoTransferM==null?C.preferences.autoTransferM:opts.autoTransferM),autoTransferExcluded:[],
      legacy: !!legacy, financeYm: null, budget: {}, monthly: [], operatingBaseline: null };
  };
  C.initialize = function (g, opts) { g.net.community = C.makeState(Object.assign({}, opts, opts.community || {}), false); };
  C.restore = function (g, s) {
    C.migrateLinks(g.net);
    if (g.net.community) {const st=g.net.community;st.autoTransferM=st.autoTransferM||0;st.autoTransferExcluded=st.autoTransferExcluded||[];if(C.removeLegacyFacilities)C.removeLegacyFacilities(g,s);return;}
    const st = g.net.community = C.makeState({ mode: g.mode, tutorial: g.tutorial }, true);
    g.communityMigrated = st.enabled;
    st.migratedYm = g.ym();
    C.freezePlatforms(g.net);
  };
  C.bindEconomy = function (g) {
    g.model.communityCaps=g.caps;
    Object.defineProperty(g.econ, '_communityGame', { value: g, writable: true, configurable: true });
    const s=C.state(g.net);if(s&&!s.legacy&&!s.initialFunds){g.econ.funds*=g.caps?(g.caps.tuning.fundsMul||1):(C.PROFILES[s.profile]||C.PROFILES.normal).funds;g.econ.cur.start=g.econ.funds;s.initialFunds=true;}
    if(s?.started)C.applyStartupCapital(g);
  };
  C.enabled = function (g) { return !!(g && g.net.community && g.net.community.enabled); };
  C.freezePlatforms=function(net){if(!C.state(net)?.enabled)return;for(const s of Object.values(net.stations))if(s.platformCars==null){s.platformCars=M.platformCars(s);s.legacyPlatformCars=s.platformCars;}};
  C.referenceCost = function (g, days, year) {
    const comp = g.compiled, oi = g.econ.opsIndex(year==null?g.clock.y:year), H = [2, 9, 2, 5]; let daily = 0;
    daily += M.stationOpsBase(comp);
    // Base services only: more purchased cars or added express patterns cannot increase this allowance.
    for (const rt of comp.routes) if (!rt.svc) {
      let departures = 0; for (let p = 0; p < 4; p++) departures += CM.Model.serviceFloor(rt, p) * H[p];
      daily += 2 * rt.lenM / 1000 * Math.min(6, rt.cars) * departures * CFG.ops.carKmCost;
    }
    return daily * oi * days;
  };
  C.recurringRevenue = function (g, days) {
    const rows = g.econ.ledger.slice(-6).filter(x => x.days > 0);
    const rates = rows.map(x => ((x.fare || 0) + (x.commerce || 0) - (x.todCost || 0)) / x.days).sort((a, b) => a - b);
    const expected=(g.corp?.contracts||[]).filter(c=>c.phase==='ops').reduce((n,c)=>n+(c.opt.apM||0)*(c.kpi?.f==null?1:c.kpi.f),0),ppp=g.corp?.ym===g.ym()?(g.econ.cur.communityPppOps||0):expected;
    return (rates.length?rates[Math.floor(rates.length / 2)] * days:0)+ppp;
  };
  C.financeActive=g=>!!(C.enabled(g)&&C.state(g.net).finance&&!g.econ.isFree());
  // A finite first-line programme, priced in this city's starting-year currency.
  C.startupEstimate=function(g){
    const y=CFG.START.y,pi=g.econ.costIndex(y),F=CM.Fleet,model=F?.recommend(g.mapId,y,80),fleet=model?6*F.price(g,model,Math.min(6,model.max),y):0;
    const reference=(10*CFG.cost.trackPerKm.underground*pi+8*M.stationCost('underground','M',y)+fleet)*1.2;
    const multiplier=g.caps?(g.caps.tuning.fundsMul||1):(C.PROFILES[C.state(g.net).profile]||C.PROFILES.normal).funds;
    return Math.ceil(reference*multiplier/100)*100;
  };
  C.budgetPlan=function(g,y=g.clock.y,m=g.clock.m){
    const s=C.state(g.net),period=CM.CommunityRules?CM.CommunityRules.budgetYear(g,y):y,quota=g.econ.grantFor(y,m),previous=s.budget?.y===period?s.budget:{};
    return {y:period,monthlyQuota:quota,annualLimit:Math.max(quota*(g.caps?.batch?48:12),previous.annualLimit||0,s.startupCapital?.period===period?s.startupCapital.amount:0),used:previous.used||0};
  };
  C.applyStartupCapital=function(g){
    const s=C.state(g.net);if(!C.financeActive(g)||s.legacy||s.startupCapitalV)return 0;
    s.startupCapitalV=1;
    // Existing early community games receive only the missing opening allocation.
    // Original imports and established games retain their settled finances.
    const age=g.ym()-U.ymIndex(CFG.START.y,CFG.START.m);if(age<0||age>=12)return 0;
    const paid=s.monthly.reduce((v,r)=>v+(r.capital||0),0),amount=Math.max(0,C.startupEstimate(g)-paid),plan=C.budgetPlan(g);
    s.startupCapital={period:plan.y,amount:paid+amount};
    g.econ.capex+=amount;g.econ.cur.capitalGrant=(g.econ.cur.capitalGrant||0)+amount;
    s.budget={...plan,annualLimit:Math.max(plan.annualLimit,plan.used+amount),used:plan.used+amount};
    if(amount>0)g.econ.log('grant',amount,'capex','首线建设启动专项（一次性）');
    return amount;
  };
  C.serviceQuality=function(g){
    if(!g.fleet||!CM.Fleet)return 1;const plan=CM.Fleet.plan(g,{C:g.compiled}),lines=new Map(),hours=[2,9,2,5];
    for(let i=0;i<g.compiled.routes.length;i++){const rt=g.compiled.routes[i],fp=plan[i],cyc=(fp&&fp.cycleSec)||rt.cycleSec,r=lines.get(rt.lineId)||{need:0,done:0};for(let p=0;p<4;p++){if(!rt.svc)r.need+=CM.Model.serviceFloor(rt,p,cyc)*hours[p]*rt.lenM*(rt.loop?2:1);for(let d=0;d<(rt.loop?2:1);d++){const n=fp.manual?fp.manual[d][p]:fp.avail[d];r.done+=n*3600/Math.max(1,cyc)*hours[p]*rt.lenM;}}lines.set(rt.lineId,r);}
    let total=0,served=0;for(const r of lines.values()){total+=r.need;served+=Math.min(r.need,r.done);}return total>0?served/total:1;
  };
  C.estimateGrant=function(g,y,m){const s=C.state(g.net),days=U.daysInMonth(y,m),quota=g.econ.grantFor(y,m),benchmark=C.referenceCost(g,days,y),actual=C.recurringRevenue(g,days),baseline=s.operatingBaseline&&s.operatingBaseline.y===y?s.operatingBaseline.revenuePerDay*days:0,revenue=Math.max(actual,baseline),profile=g.caps?{service:g.caps.subsidyRate}:C.PROFILES[s.profile]||C.PROFILES.normal,quality=C.serviceQuality(g);return{quota,benchmark,revenue,quality,support:Math.min(quota,Math.max(0,benchmark*profile.service-revenue))*quality};};
  C.displayGrant=function(g,y,m){return C.financeActive(g)?C.estimateGrant(g,y,m).support:g.econ.grantFor(y,m);};
  const oldPayGrant = CM.Economy.prototype.payGrant;
  CM.Economy.prototype.payGrant = function (y, m) {
    const g = this._communityGame, s = g && C.state(g.net);
    if (!s || !s.enabled || !s.finance || this.isFree()) return oldPayGrant.call(this, y, m);
    const ym = U.ymIndex(y, m); if (s.financeYm === ym) return;
    const quota = this.grantFor(y, m), days = U.daysInMonth(y, m), benchmark = C.referenceCost(g, days), actual = C.recurringRevenue(g, days);
    // Annual reference is never reduced by a temporary fare cut. Settled history is untouched.
    if (!s.operatingBaseline || s.operatingBaseline.y !== y) s.operatingBaseline = { y: y, revenuePerDay: actual / days };
    s.operatingBaseline.revenuePerDay = Math.max(s.operatingBaseline.revenuePerDay, actual / days);
    const profile = g.caps ? {service:g.caps.subsidyRate} : C.PROFILES[s.profile] || C.PROFILES.normal;
    const revenue = s.operatingBaseline.revenuePerDay * days;
    const quality=C.serviceQuality(g),support = Math.min(quota, Math.max(0, benchmark * profile.service - revenue))*quality;
    this.income('grant', support);
    this.log('grant', support, 'gen', '公共服务购买：合理成本基准减约定收入', { y, m, d: 1 });
    s.financeYm = ym;
    s.budget=C.budgetPlan(g,y,m);
    // Later investment remains attached to real drafts and bounded by the period.
    let capital = 0;
    if (!s.started) { s.started = true; capital=C.applyStartupCapital(g); }
    const record = { ym, benchmark, revenue, support, capital, quota, quality };
    s.monthly.push(record); if (s.monthly.length > 120) s.monthly.shift();
  };
  C.quoteBudget = function (g) {
    const s = C.state(g.net), ev = g.draftEval();
    if (!C.financeActive(g)) return { error: '当前开局没有启用建设预算分账' };
    if (!ev || !ev.changed) return { error: '当前没有待建工程。先在地图规划新线路或改建，再申请对应预算。' };
    if (ev.conflicts.length) return { error: '请先解决草案冲突' };
    const plan=C.budgetPlan(g),need=Math.max(0,ev.total-g.econ.capex),remaining=Math.max(0,plan.annualLimit-plan.used),amount=Math.min(need,remaining);
    if(need<.5)return {error:'现有建设专项已覆盖当前草案，无需重复申请。'};
    if(remaining<.5)return {error:(g.caps?.batch?'本批次':'本年')+'建设额度已用完，可调整工程规模或筹资。'};
    return {ok:true,amount,need,remaining,plan};
  };
  // Planning information only: displaying this never requests money or changes the allowance.
  C.budgetInfo = function (g) {
    if (!C.financeActive(g)) return null;
    const plan = C.budgetPlan(g), quote = C.quoteBudget(g), years = g.caps?.batch ? 4 : 1;
    const remaining = Math.max(0, plan.annualLimit - plan.used), nextYear = plan.y + years;
    const period = years === 4 ? plan.y + '—' + (nextYear - 1) + '年' : plan.y + '年';
    const next = nextYear + '年1月', months = Math.max(0, U.ymIndex(nextYear, 1) - g.ym());
    const startup = C.state(g.net).startupCapital, startupAmount = startup?.period === plan.y ? startup.amount : 0;
    let state, message;
    if (remaining < .5) { state = 'exhausted'; message = g.econ.capex > .5 ? '本期额度已拨完，仍有 '+U.fmtMoney(g.econ.capex)+' 已到账专项可用' : '本期额度已拨完，' + next + '开放下一期'; }
    else if (quote.ok) { state = 'available'; message = '当前草案可申请 ' + U.fmtMoney(quote.amount); }
    else if (!g.draft) { state = 'plan'; message = '还可申请 ' + U.fmtMoney(remaining) + '，先画建设草案'; }
    else if (g.draftEval()?.conflicts.length) { state = 'conflict'; message = '先解决草案冲突，再申请专项'; }
    else { state = 'covered'; message = quote.error; }
    return { plan, quote, remaining, nextYear, next, months, period, startupAmount, state, message,
      key: [g.clock.y, g.clock.m, plan.annualLimit, plan.used, state, quote.amount].join(':') };
  };
  C.requestBudget = function (g) {
    const q=C.quoteBudget(g);if(q.error)return q;const s=C.state(g.net),amount=q.amount;s.budget=q.plan;
    g.econ.capex += amount; s.budget.used += amount; g.econ.cur.capitalGrant = (g.econ.cur.capitalGrant || 0) + amount;
    g.econ.log('grant', amount, 'capex', '项目建设预算（专款专用）');
    // Draft was cloned before authorization; preserve funding state when it is committed.
    g.touch(); g.emit('funds'); return { ok: true, amount };
  };
  C.committed = function (g, oldNet) {
    const before = oldNet.community, after = C.state(g.net); if (!after) return;
    if (before) for (const k of ['budget', 'monthly', 'operatingBaseline', 'financeYm', 'started','startupCapitalV','startupCapital']) after[k] = JSON.parse(JSON.stringify(before[k] == null ? null : before[k]));
    for (const link of C.transfers(g.net)) if (!Object.hasOwn(M.links(oldNet), link.id)) link.built = [g.clock.y, g.clock.m];
    for(const t of g.fleet?.trains||[])if(t.line&&!g.net.lines[t.line]&&after.lineAliases?.[t.line])t.line=C.resolveLine(g.net,t.line);
  };
  C.item = function (ev, kind, label, amount, ref) {
    if (!(amount >= 0) || !Number.isFinite(amount)) throw new Error('Invalid community construction cost');
    ev.items.push({ kind, label, amount, ref }); ev.total += amount; ev.byKind[kind] = (ev.byKind[kind] || 0) + amount;
  };
  C.conflict = function (ev, msg, x, y, meta) { ev.conflicts.push(Object.assign({ n: ev.conflicts.length + 1, type: 'community', kind: 'site', msg, how: '调整设施位置、路径或保障方案后再确认。', x, y,spatial:Number.isFinite(x)&&Number.isFinite(y), fixes: [] },meta)); };
  C.pathLength = function (pts) { let m = 0; for (let i = 1; i < pts.length; i++) m += U.dist(...pts[i - 1], ...pts[i]) * CFG.CELL_M; return m; };
  C.transfers = function (net) { return net.links ? Object.values(net.links) : (C.state(net)?.transfers || []); };
  C.migrateLinks = function (net) {
    const state = C.state(net);
    if (Array.isArray(state?.transfers)) {
      for (const link of state.transfers) {
        if (M.linkBetween(net, link.a, link.b)) continue;
        if (!net.links) net.links = {};
        let id = link.id;
        if (!/^c\d+$/.test(id) || Object.hasOwn(net.links, id)) {
          do { id = M.newId(net, 'k'); } while (Object.hasOwn(net.links, id));
        }
        net.links[id] = { ...link, id, w: link.w === 'wide' ? 'wide' : 'std' };
      }
      delete state.transfers;
      delete state.seq;
    }
    for (const link of C.transfers(net)) {
      if (!link.type) link.type = 'underground';
      if (!link.pts && net.stations[link.a] && net.stations[link.b]) {
        link.pts = [link.a, link.b].map(id => [net.stations[id].x, net.stations[id].y]);
        link.length = C.pathLength(link.pts);
      }
    }
  };
  C.removeTransfer = function (net, id) {
    const link = M.links(net)[id];
    if (!link) return;
    const state = C.state(net);
    const key = C.transferPair(link.a, link.b);
    state.autoTransferExcluded ||= [];
    if (!state.autoTransferExcluded.includes(key)) state.autoTransferExcluded.push(key);
    M.removeLink(net, id);
  };
  // Reference ratios preserve Guangzhou 1990 prices, while local construction rates carry
  // the currency and historical price base. Apply inflation once, after all base-price terms.
  C.transferConstructionCost = function (type, lengthM, year) {
    const share = { underground: .3, surface: 5 / 12, elevated: 5 / 12 }[type];
    if (share == null || !Number.isFinite(lengthM) || lengthM < 0) throw new Error('Invalid transfer construction geometry');
    return (lengthM / 1000 * CFG.cost.trackPerKm[type] * share + CFG.cost.station.underground.M * .024) * U.priceIndex(year, CFG.cost.inflation, CFG.econBase || 1990);
  };
  C.verticalConstructionCost = function (riseM, horizontalM, year) {
    if (![riseM, horizontalM].every(x => Number.isFinite(x) && x >= 0)) throw new Error('Invalid vertical transfer geometry');
    return (CFG.cost.station.underground.M * (.032 + riseM * .0036) + horizontalM / 1000 * CFG.cost.trackPerKm.underground / 15) * U.priceIndex(year, CFG.cost.inflation, CFG.econBase || 1990);
  };
  C.rect = function (x, y, lengthM, widthM, angle) { const a = angle || 0, c = Math.cos(a), s = Math.sin(a); return [[-1,-1],[1,-1],[1,1],[-1,1]].map(p => [x + (p[0] * lengthM * c - p[1] * widthM * s) / (2 * CFG.CELL_M), y + (p[0] * lengthM * s + p[1] * widthM * c) / (2 * CFG.CELL_M)]); };
  C.polygonsOverlap=function(a,b){for(const poly of [a,b])for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length],nx=q[1]-p[1],ny=p[0]-q[0],aa=a.map(v=>v[0]*nx+v[1]*ny),bb=b.map(v=>v[0]*nx+v[1]*ny);if(Math.max(...aa)<=Math.min(...bb)+1e-8||Math.max(...bb)<=Math.min(...aa)+1e-8)return false;}return true;};
  C.subtractSpace=function(area,oldArea){for(const[c,f]of oldArea.cells){const full=area.cells.get(c)||0,left=Math.max(0,full-f);area.cells.set(c,left);area.cellCosts.set(c,(area.cellCosts.get(c)||0)*left/Math.max(.0001,full));}return area;};
  C.space = function (city, pts, type, widthM, area, passage) {
    const cells = new Map(), errors = [], issues=[],seen = new Set();
    let protectedM = 0;
    const issue=(msg,x,y)=>{if(!seen.has(msg)){seen.add(msg);errors.push(msg);issues.push({msg,x,y});}};
    const at = function (x, y, fraction) {
      const c = city.cellAt(x, y); if (c < 0) { issue('超出地图',x,y); return; }
      const ck = M.checkSite(city, x, y, type, passage ? {passage:true} : null);
      if (!ck.ok) issue(ck.msg,x,y);
      const p = city.protectedId[c] - 1;
      if (passage && type === 'underground' && widthM > 0 && p >= 0 && CM.DATA.landmarks[p].kind !== 'campus' && city.inLandmarkSite(p,x,y)) protectedM += fraction * CFG.CELL_M * CFG.CELL_M / widthM;
      cells.set(c, Math.min(1, (cells.get(c) || 0) + fraction));
    };
    if (area) {
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), xmin = Math.min(...xs), xmax = Math.max(...xs), ymin = Math.min(...ys), ymax = Math.max(...ys), step = Math.max(.012, Math.min(.08,(xmax-xmin)/3,(ymax-ymin)/3));
      for (let y = ymin + step/2; y < ymax; y += step) for (let x = xmin + step/2; x < xmax; x += step) {
        let inside = false; for (let i=0,j=pts.length-1;i<pts.length;j=i++) if ((pts[i][1]>y)!==(pts[j][1]>y) && x<(pts[j][0]-pts[i][0])*(y-pts[i][1])/(pts[j][1]-pts[i][1])+pts[i][0]) inside=!inside;
        if (inside) at(x,y,step*step);
      }
    } else for (let k = 1; k < pts.length; k++) {
      const a=pts[k-1], b=pts[k], len=U.dist(...a,...b), n=Math.max(1,Math.ceil(len/.08));
      for(let i=0;i<n;i++) { const f=(i+.5)/n; at(U.lerp(a[0],b[0],f),U.lerp(a[1],b[1],f),len/n*widthM/CFG.CELL_M); }
    }
    let demolition = 0;
    for(const [c,fr] of cells) demolition += fr * M.devFactor(city,c) * CFG.cost.demolishPerCell * (type==='underground'?.08:type==='elevated'?.35:.8);
    const cellCosts=new Map();for(const[c,fr]of cells)cellCosts.set(c,fr*M.devFactor(city,c)*CFG.cost.demolishPerCell*(type==='underground'?.08:type==='elevated'?.35:.8));
    return { cells, cellCosts, errors, issues,demolition,protectedM };
  };
  // 通道是隧道，不在建筑下新设车站；下穿保护建筑另计加固费用。
  C.passageSpace = (city,pts,type) => C.space(city,pts,type,5,false,true);
  C.newTransfer = function (net, a, b, type, bends, automatic) {
    const check = M.canLink(net, a, b);
    if (!check.ok) return { error: check.msg };
    if (!C.state(net)) return { error: '当前网络没有社区设施状态' };
    const pts=[[net.stations[a].x,net.stations[a].y]].concat(bends||[],[[net.stations[b].x,net.stations[b].y]]);
    const length=C.pathLength(pts); if(length>C.MANUAL_TRANSFER_M+.001)return{error:'通道实际水平路径 '+Math.round(length)+' m，超过 '+C.MANUAL_TRANSFER_M+' m'};
    const result = M.addLink(net, a, b, 'std');
    Object.assign(net.links[result.id], { type, pts, length });
    if (!automatic && C.syncInterchangeNames) C.syncInterchangeNames(net);
    return result;
  };
  C.transferPair=(a,b)=>[a,b].sort().join('|');
  C.syncAutoTransfers=function(net,old,city,all){
    const s=C.state(net);if(!s?.enabled)return{created:0,skipped:0};
    const limit=Math.min(300,s.autoTransferM || 0);
    const built=new Set(C.transfers(old).map(t=>t.id));
    for (const t of C.transfers(net)) {
      if (!t.auto || built.has(t.id)) continue;
      const a=net.stations[t.a],b=net.stations[t.b];
      if (!limit || !a || !b || U.dist(a.x,a.y,b.x,b.y)*CFG.CELL_M>limit+.001) M.removeLink(net,t.id);
    }
    if (!limit) return {created:0,skipped:0};
    const excluded=new Set(s.autoTransferExcluded||[]),pairs=new Set(C.transfers(net).map(t=>C.transferPair(t.a,t.b))),items=[];let created=0,skipped=0;
    M.withSegIndex([net,old],()=>{
      for(const st of Object.values(net.stations)){const lines=M.stationLines(net,st.id);if(!lines.length)continue;const o=old.stations[st.id],changed=all||!o||st.x!==o.x||st.y!==o.y||lines.join()!==M.stationLines(old,st.id).join();items.push({st,lines,changed});}
      for(let i=0;i<items.length;i++)for(let j=i+1;j<items.length;j++){
        const a=items[i],b=items[j],key=C.transferPair(a.st.id,b.st.id);if(!a.changed&&!b.changed||pairs.has(key)||excluded.has(key)||a.lines.some(l=>b.lines.includes(l)))continue;
        const length=U.dist(a.st.x,a.st.y,b.st.x,b.st.y)*CFG.CELL_M;if(length>limit+.001)continue;
        const type=a.st.type===b.st.type?a.st.type:'underground',pts=[[a.st.x,a.st.y],[b.st.x,b.st.y]],space=C.passageSpace(city,pts,type);
        if(space.errors.length){skipped++;continue;}const r=C.newTransfer(net,a.st.id,b.st.id,type,[],true);if(r.ok){net.links[r.id].auto=true;created++;pairs.add(key);}
      }
    });return{created,skipped};
  };
  C.configureAutoTransfers=function(g,meters){
    if(![0,100,150,200,250,300].includes(meters))return{error:'自动换乘距离应在 100–300 m 之间，或关闭'};
    C.state(g.net).autoTransferM=meters;if(g.draft)C.state(g.draft.net).autoTransferM=meters;C.preferences.autoTransferM=meters;g.touch();
    let scan;
    const before = C.transfers(g.draft?.net || g.net);
    const result = C.preview(g,n=>{scan=C.syncAutoTransfers(n,g.net,g.city,true);});
    const after = C.transfers(result.net);
    const removed = before.filter(t=>!after.some(link=>link.id===t.id)).length;
    if(scan.created || removed)g.edit(n=>C.syncAutoTransfers(n,g.net,g.city,true));
    return{created:scan.created,removed,skipped:scan.skipped};
  };
  C.resolveLine=function(net,id){const seen=new Set();while(id&&!net.lines[id]&&C.state(net)?.lineAliases?.[id]&&!seen.has(id)){seen.add(id);id=C.state(net).lineAliases[id];}return id;};
  C.reconcileNet=function(net,old){
    const s=C.state(net);s.lineAliases=s.lineAliases||{};const tracks=new Map(Object.values(net.segments).map(seg=>[M.trackKey(seg),seg.line]));
    for(const lid of Object.keys(old.lines))if(!net.lines[lid]){const counts=new Map();for(const seg of M.lineSegs(old,lid)){const to=tracks.get(M.trackKey(seg));if(to)counts.set(to,(counts.get(to)||0)+1);}const to=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];if(to){s.lineAliases[lid]=to;}}
  };
  C.evaluateNet = function (draft, old, city, year, ev) {
    const s=C.state(draft);if(!s||!s.enabled)return;
    C.reconcileNet(draft,old);
    const before=C.transfers(old),pi=U.priceIndex(year,CFG.cost.inflation,CFG.econBase||1990),paid=new Map(ev.demolitions.map(d=>[d.c,d.frac]));
    const geometryCost=function(label,space,ref){
      const kind=draft.stations[ref]?'station':'transfer';
      for(const e of space.issues)C.conflict(ev,label+'：'+e.msg,e.x,e.y,{kind,ref,fixes:[]});
      let cost=0;for(const [c,f] of space.cells){const previous=paid.get(c)||0,extra=Math.max(0,f-previous);if(extra>0){paid.set(c,Math.max(previous,f));cost+=(space.cellCosts.get(c)||0)*extra/Math.max(.0001,f);}}
      if(cost)C.item(ev,'demolition',label+' · 用地与拆迁估算',cost*pi,ref);
    };
    for(const st of Object.values(draft.stations)){
      const prev=old.stations[st.id];
      if (prev && prev.platformCars===st.platformCars && JSON.stringify(prev.plats)===JSON.stringify(st.plats)) continue;
      const rows=M.platformLayout(draft,st), oldRows=prev?M.platformLayout(old,prev):[];
      for (const p of rows) {
        if (p.shared && !p.lead) continue;
        let oldP=oldRows.find(o=>o.lid===p.lid);
        if (!oldP && prev && p.lid) {
          const previousLines=new Set(M.lineSegs(draft,p.lid).filter(seg=>seg.a===st.id||seg.b===st.id).map(seg=>old.segments[seg.id]?.line));
          oldP=oldRows.find(o=>previousLines.has(o.lid));
        }
        const oldCars=oldP?.cars ?? (prev ? M.platformCars(prev) : 4);
        if (p.cars===oldCars) continue;
        const lines=p.shared?rows.filter(q=>q.shared===p.shared).map(q=>q.lid):[p.lid];
        const names=lines.map(lid=>draft.lines[lid]?.name).filter(Boolean);
        const label=st.name+(names.length?' · '+names.join(' / '):'')+' · 站台';
        for (const lid of lines) if (lid) ev.affectedLines.add(lid);
        if (p.cars<oldCars) {
          if(prev)ev.changes.mod.push(label+'缩短至 '+p.cars+' 节（不退款）');
          continue;
        }
        C.item(ev,'upgrade',label+' '+oldCars+'→'+p.cars+' 节',M.stationCost(p.t,'M',year)*(p.cars-oldCars)*.065,st.id);
        ev.changes.mod.push(label+'加长至 '+p.cars+' 节');
        const area=C.space(city,p.poly,p.t,18,true);
        if(prev){
          const oldPoly=oldP?.poly ?? C.rect(p.x,p.y,M.platformHalf(prev)*2,p.shared?16:18,p.a);
          C.subtractSpace(area,C.space(city,oldPoly,oldP?.t||p.t,18,true));
        }
        geometryCost(label,area,st.id);
      }
    }
    for(const seg of Object.values(draft.segments)){
      const {line}=seg,oldLine=old.segments[seg.id]?.line||line;
      const a=draft.stations[seg.a],b=draft.stations[seg.b],oa=old.stations[seg.a],ob=old.stations[seg.b];
      const pa=M.platformHalf(a,line),pb=M.platformHalf(b,line);
      const newLength=!oa||!ob||a.x!==oa.x||a.y!==oa.y||b.x!==ob.x||b.y!==ob.y||pa!==M.platformHalf(oa,oldLine)||pb!==M.platformHalf(ob,oldLine);
      if(!newLength)continue;
      const geom=M.segGeom(draft,seg,city),avail=geom.lenM-pa-pb;
      if(avail<20)C.conflict(ev,a.name+'—'+b.name+'站台端部净距不足 20 m，请拉开站距或缩短站台',a.x,a.y,{kind:'seg',ref:seg.id});
    }
    const changedPlatforms=new Set(Object.values(draft.stations).filter(st=>{const o=old.stations[st.id];return !o||st.x!==o.x||st.y!==o.y||st.type!==o.type||M.platformHalf(st)!==M.platformHalf(o);}).map(st=>st.id));
    if(!C.evaluatePlatforms&&changedPlatforms.size)M.withSegIndex([draft],()=>{
      const platforms=[];for(const st of Object.values(draft.stations)){const lines=M.stationLines(draft,st.id);for(const lid of lines.length?lines:[null])platforms.push({st,type:lid?M.platType(st,lid):st.type,poly:C.rect(st.x,st.y,M.platformHalf(st,lid)*2,18,lid?M.platformDir(draft,st.id,lid)||0:0)});}
      const reported=new Set();for(let i=0;i<platforms.length;i++)for(let j=i+1;j<platforms.length;j++){const a=platforms[i],b=platforms[j];if(a.st.id===b.st.id||a.type!==b.type||!changedPlatforms.has(a.st.id)&&!changedPlatforms.has(b.st.id)||Math.abs(a.st.x-b.st.x)>1||Math.abs(a.st.y-b.st.y)>1)continue;const key=[a.st.id,b.st.id].sort().join('|');if(!reported.has(key)&&C.polygonsOverlap(a.poly,b.poly)){reported.add(key);C.conflict(ev,a.st.name+'与'+b.st.name+'站台同层重叠，请移动车站、调整方向或使用不同层次',a.st.x,a.st.y);}}
    });
    for(const t of C.transfers(draft)){
      if(!draft.stations[t.a]||!draft.stations[t.b]){C.conflict(ev,'通道连接的车站已不存在',t.pts[0]?.[0],t.pts[0]?.[1],{kind:'transfer',ref:t.id,fixes:[{op:'removeTransfer',id:t.id,label:'移除失效通道'}]});continue;}
      if(t.kind==='vertical')continue;
      t.pts[0]=[draft.stations[t.a].x,draft.stations[t.a].y];t.pts[t.pts.length-1]=[draft.stations[t.b].x,draft.stations[t.b].y];
      const len=C.pathLength(t.pts);t.length=len;if(len>C.MANUAL_TRANSFER_M+.001)C.conflict(ev,'通道实际水平路径 '+Math.round(len)+' m 超过 '+C.MANUAL_TRANSFER_M+' m',...t.pts[0],{kind:'transfer',ref:t.id});
      const prev=before.find(x=>x.id===t.id);if(prev&&JSON.stringify(prev)===JSON.stringify(t))continue;
      if (prev && prev.w !== t.w && prev.type === t.type && JSON.stringify(prev.pts) === JSON.stringify(t.pts)) {
        if (t.w === 'wide') C.item(ev,'upgrade','换乘通道 · 加宽与自动步道',C.transferConstructionCost(t.type,len,year)*(CFG.link.wideK-1),t.id);
        ev.changes.mod.push('换乘通道 '+draft.stations[t.a].name+'—'+draft.stations[t.b].name+'调整规格');
        continue;
      }
      if(!['underground','surface','elevated'].includes(t.type)){C.conflict(ev,'通道建设方式无效',...t.pts[0]);continue;}
      const width = t.w==='wide' ? CFG.link.wideK : 1;
      C.item(ev,'construction','换乘通道 '+Math.round(len)+' m · '+CFG.metro.typeName[t.type],C.transferConstructionCost(t.type,len,year)*width,t.id);
      const space=C.passageSpace(city,t.pts,t.type);geometryCost('换乘通道',space,t.id);
      if(space.protectedM>0)C.item(ev,'construction','换乘通道 · 保护建筑下穿加固',space.protectedM/1000*CFG.cost.protectedPerKm*pi,t.id);
      ev.changes[prev?'mod':'add'].push('换乘通道 '+draft.stations[t.a].name+'—'+draft.stations[t.b].name);
    }
    for(const t of before)if(!C.transfers(draft).some(x=>x.id===t.id))ev.changes.del.push('拆除换乘通道（不退款）');
    // One fractional demolition per cell, including overlapping base-game works.
    for(const[c,f]of paid){const rows=ev.demolitions.filter(d=>d.c===c),base=rows.reduce((n,d)=>n+d.frac,0);if(f>base){ev.demolitions=ev.demolitions.filter(d=>d.c!==c);ev.demolitions.push({c,frac:f});}}
    ev.changed=ev.changes.add.length+ev.changes.mod.length+ev.changes.del.length>0;
  };
  C.preview = function (g, edit) { const net=M.clone(g.draft?g.draft.net:g.net);C.freezePlatforms(net);const r=edit(net);if(r&&r.error)return r;const ev=M.evaluate(net,g.net,g.city,g.clock.y);const proposal=Object.create(g);proposal.draft={net};proposal.draftCompiled=()=>M.compile(net,g.city);if(CM.Fleet&&g.fleet)CM.Fleet.draftExtra(proposal,ev);return{net,ev}; };
  C.trainEligibility=function(g,ids,lid,svc){
    const selected=g.fleet.trains.filter(t=>ids.includes(t.id));if(selected.length!==ids.length)return{error:'部分列车已不存在，请重新选择'};
    if(!lid)return{ok:true,selected};
    const routes=g.compiled.routes.filter(r=>r.lineId===lid),rt=routes.find(r=>CM.Fleet.svcId(r,svc==='ccw'?1:0)===svc)||routes[0];if(!rt)return{error:'目标线路没有可用交路'};
    const bad=[];
    for(const t of selected){if(t.cars>rt.cars)bad.push(t.id+' 编组超过 '+rt.cars+' 节站台');else if(rt.kmh>80&&CM.Fleet.model(t.model).kmh<rt.kmh)bad.push(t.id+' 速度不足');}
    return bad.length?{error:bad.slice(0,8).join('；')+(bad.length>8?'……':'')}:{ok:true,selected,rt};
  };
  C.installFleet=function(F){
    const buy=F.buy,move=F.move;
    F.buy=function(g,lid,svc,model,cars,n){if(!Number.isInteger(n)||n<1||n>1000||!Number.isInteger(cars)||cars<1||cars>8||(C.enabled(g)&&![4,6,8].includes(cars)))return{error:'请选择 4 / 6 / 8 节编组和有效的列车数量'};return buy.call(this,g,lid,svc,model,cars,n);};
    F.move=function(g,ids,lid,svc){if(C.enabled(g)){const p=C.trainEligibility(g,ids,lid,svc);if(p.error){if(CM.game===g&&CM.ui)CM.ui.toast(p.error,'bad');return 0;}}return move.call(this,g,ids,lid,svc);};
  };
  C.applyFleetAdvice=function(g,lid,actions){
    const snapshot={fleet:JSON.parse(JSON.stringify(g.fleet)),econ:JSON.parse(JSON.stringify(g.econ.serialize())),events:g.events.slice()};
    try{for(const a of actions){if(a.use.length&&CM.Fleet.move(g,a.use,lid,a.svc)!==a.use.length)throw Error('列车调配条件已变化');if(a.n){const r=CM.Fleet.buy(g,lid,a.svc,a.model,a.cars,a.n);if(r.error)throw Error(r.error);}}return{ok:true};}
    catch(e){g.fleet=snapshot.fleet;g.econ=CM.Economy.restore(snapshot.econ);C.bindEconomy(g);g.events=snapshot.events;g.model.applyFleet();g.emit('fleet');return{error:'方案未执行，已整体撤回：'+e.message};}
  };
  // Task precision follows judgement precision; settled task data are not rewritten.
  const evalTask=CM.Tasks.prototype.evaluate;
  CM.Tasks.prototype.evaluate=function(t,g){const r=evalTask.call(this,t,g);if(t.type==='facShare'&&r&&!r.dead){const f=CM.Fac.byId(t.fac),v=f&&CM.Tasks.facShareOf(g.model,f,t.basis);if(v){r.text=r.text.replace(/比例 [\d.]+% \/ 目标 [\d.]+%/, '比例 '+(v.share*100).toFixed(2)+'% / 目标 '+(t.target*100).toFixed(2)+'%');if(v.share<t.target)r.text+=' · 还差 '+((t.target-v.share)*100).toFixed(2)+' 个百分点';}}return r;};
})(window.CM);
