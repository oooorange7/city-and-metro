'use strict';
// Presets and dependencies adapted from NACHN/city-and-metro.
// Original notices and non-commercial license remain in LICENSE.txt.
(function(CM){
  CM.SYSTEMS = [
    { id: 'budget', group: 'money', name: '有限资金', desc: '关掉＝资金无限（沙盒）。拨款、债券、利息、失败判定都依赖它。' },
    { id: 'batch', group: 'money', name: '建设批次', desc: '建设资金四年一批、运营按成本补贴；关掉则改为按月拨款、按城市财政比例。', needs: ['budget'] },
    { id: 'land', group: 'money', name: '地价与物业', desc: '地价、上盖开发、拆迁成本、容积率联动。关掉后城市不再有土地经济。', needs: ['budget'] },
    { id: 'tod', group: 'money', name: 'TOD 增值分成', desc: '站点周边地价上涨按比例分给运营方。', needs: ['land'] },
    { id: 'bonds', group: 'money', name: '债券融资', desc: '可以发地方债与城投债为建设筹资。', needs: ['budget'] },
    { id: 'failure', group: 'money', name: '经营失败', desc: '资金触底、债务逾期、满意度长期过低会结束游戏。', needs: ['budget'] },
    { id: 'rewards', group: 'money', name: '任务奖励', desc: '完成任务获得拨款与满意度加成；关掉后任务只剩提示。', needs: ['budget'] },
    { id: 'opsTasks', group: 'money', name: '运营任务', desc: '按客流与运营状况自动生成的任务。', needs: ['budget'] },
    { id: 'fareControl', group: 'money', name: '票价管制', desc: '票价由政府定价：三年才能调一次、单次最多 +1 元。', needs: ['budget'] },
    { id: 'timeCommute', group: 'world', name: '通勤时间口径', desc: '出行按广义时间衰减；关掉则按直线距离（长距离快线会被低估）。' },
    { id: 'jobAccess', group: 'world', name: '增长读就业可达', desc: '住宅增长看 45 分钟可达岗位；关掉只看步行到站与临街。' },
    { id: 'bus', group: 'world', name: '接驳巴士', desc: '底层能力，始终开启：给「最后一公里」这类任务兜底。', locked: true },
    { id: 'fleet', group: 'other', name: '车型与车队', desc: '车型选择与车辆购置（开发中）。', impl: false },
  ];
  // 预设：off 里列出的系统关掉，其余按默认开；tuning 是数值档。
  // 补贴率是实测定的：全系统打开时 0.5 已经要很小心地排建设节奏，所以 0.5 归「困难」。
  CM.PRESET_ORDER = ['sandbox', 'easy', 'normal', 'hard', 'real'];
  CM.PRESETS = {
    sandbox: {
      id: 'sandbox', name: '沙盒', badge: 'b-teal', icon: 'sparkle',
      desc: '资金无限，经营压力全关；专注设计与建造。',
      off: ['budget', 'batch', 'land', 'tod', 'bonds', 'failure', 'rewards', 'opsTasks', 'fareControl', 'timeCommute', 'jobAccess'],
      tuning: { subsidyRate: 0 },
    },
    easy: {
      id: 'easy', name: '简单', badge: 'b-green', icon: 'smile',
      desc: '政府承担全部运营成本，只需操心建设与债务。',
      off: ['batch', 'tod', 'fareControl', 'jobAccess'],
      tuning: { subsidyRate: 1.0, fundsMul: 1.2, debtMul: 1.5, bondMul: 1.3, negMonths: 36, satFail: 20, satFailMonths: 12 },
    },
    normal: {
      id: 'normal', name: '一般', badge: 'b-blue', icon: 'flag',
      desc: '建设四年一批、运营补贴 70%，地价与上盖可用。',
      off: ['tod', 'fareControl', 'jobAccess'],
      tuning: { subsidyRate: 0.7, fundsMul: 1.0, debtMul: 1.0, bondMul: 1.0, negMonths: 24, satFail: 25, satFailMonths: 12 },
    },
    hard: {
      id: 'hard', name: '困难', badge: 'b-orange', icon: 'bolt',
      desc: '补贴降到 50%，票价可自由调整，靠涨价自救。',
      off: ['fareControl', 'jobAccess'],
      tuning: { subsidyRate: 0.5, fundsMul: 0.85, debtMul: 0.8, bondMul: 0.8, negMonths: 18, satFail: 30, satFailMonths: 9 },
    },
    // 旧版口径：给「旧存档迁移」与「等价性校验」用，不出现在选择界面（不在 PRESET_ORDER 里）。
    // 除了 jobAccess 与 fareControl（这两个是本次拆开关时才有的行为),其余与旧 tycoon 相同。
    legacy: {
      id: 'legacy', name: '旧版口径', badge: 'b-slate', icon: 'clock', hidden: true,
      desc: '升级前的经营模式参数，仅用于兼容校验。',
      off: ['jobAccess', 'fareControl'],
      tuning: { subsidyRate: 0.5 },
    },
    real: {
      id: 'real', name: '真实', badge: 'b-red', icon: 'target',
      desc: '补贴 50% 但票价受管制（三年一次、最多 +1 元），增长也按就业可达。',
      off: [],
      tuning: { subsidyRate: 0.5, fundsMul: 0.8, debtMul: 0.7, bondMul: 0.7, negMonths: 12, satFail: 35, satFailMonths: 6 },
    },
  };
  // 由预设 + 玩家微调算出 caps。结构必须与旧 CM.MODES 的条目一致（budget/land/… ），
  // 这样 26 处 econ.caps.* 的调用点一个字都不用改。
  // tune：玩家自己拖的数值（覆盖预设的 tuning）；不传就完全按预设
  CM.capsFor = function (presetId, overrides, tune) {
    const P = CM.PRESETS[presetId] || CM.PRESETS.normal;
    const off = {};
    for (const id of (P.off || [])) off[id] = true;
    const tuning = Object.assign({}, P.tuning || {}, tune || {});
    const caps = { preset: P.id, tuning: tuning };
    const set = function (s) {
      const want = s.locked ? true : !off[s.id];
      caps[s.id] = want && (s.impl === false ? false : true);
    };
    for (const s of CM.SYSTEMS) set(s);
    if (overrides) for (const k in overrides) if (k in caps && typeof overrides[k] === 'boolean') caps[k] = overrides[k];
    // 依赖闭包：父系统关掉，子系统的开关失效（改两次以覆盖链式依赖）
    for (let pass = 0; pass < 2; pass++) {
      for (const s of CM.SYSTEMS) {
        if (!caps[s.id]) continue;
        for (const n of (s.needs || [])) if (!caps[n]) caps[s.id] = false;
      }
    }
    for (const s of CM.SYSTEMS) if (s.locked) caps[s.id] = true;
    caps.grants = !!caps.budget;          // 兼容旧字段
    caps.subsidyRate = (typeof tuning.subsidyRate === 'number') ? tuning.subsidyRate : null;
    return caps;
  };
  CM.presetName = function (id) { const P = CM.PRESETS[id]; return P ? P.name : '自定义'; };


  // Keep original-core systems visible but explicitly unavailable until their
  // full land-price/FAR accounting is ported; never present inert switches.
  for (const s of CM.SYSTEMS) if (s.id === 'land' || s.id === 'tod') {
    s.impl = false; s.desc += '（原作核心尚未接入改版土地市场；原作站点商业另行保留。）';
  }
  Object.assign(CM.SYSTEMS.find(s=>s.id==='fleet'), {impl:true,locked:true,desc:'保留原作车型与车队系统，建议配车后由玩家确认购买。'});
  Object.assign(CM.SYSTEMS.find(s=>s.id==='bus'),{locked:false,desc:'允许经营车站接驳巴士；班次、道路拥堵、运力与费用参与计算。城市背景公交仍保留。'});
  CM.SYSTEMS.push({id:'parkRide',group:'other',name:'P+R 停车换乘',desc:'允许在站外建设停车换乘场；车位有限，驾车接驳与停车费参与出行选择。'});
  CM.SYSTEMS.find(s=>s.id==='batch').desc='建设专项额度每四年重置，关掉后每年重置。先画草案再主动申请；首线启动专项计入首期额度。经营补偿独立结算。';
  CM.SYSTEMS.push(
    {id:'finance',group:'other',name:'建设与经营分账',desc:'建设专项按工程支出；经营补偿按合理成本减收入，避免后期空转积累拨款。',needs:['budget']}
  );
  CM.PRESETS.easy.desc='补偿基准 100%，初始资金 ×1.2，放宽债务和失败期限。';
  CM.PRESETS.normal.desc='补偿基准 70%，建设预算四年一批，保留原作车型与车队。';
  CM.PRESETS.hard.desc='补偿基准 50%，资金 ×0.85，收紧融资与亏损容忍。';
  CM.PRESETS.real.desc='补偿基准 50%，票价受管制，需求按时间、增长读就业可达。';
  const baseCaps=CM.capsFor;
  CM.capsFor=function(id,overrides,tune){
    const safe={...tune};for(const [k,min,max]of [['subsidyRate',0,1],['fundsMul',.5,2],['debtMul',.5,2],['bondMul',.5,2],['negMonths',6,48]])if(safe[k]!=null){if(!Number.isFinite(safe[k]))delete safe[k];else safe[k]=Math.min(max,Math.max(min,safe[k]));}
    const c=baseCaps(id,overrides,safe);for(const s of CM.SYSTEMS)if(s.impl===false)c[s.id]=false;return c;
  };
  const R=CM.CommunityRules={},CFG=CM.CFG,C=CM.Community,U=CM.U;
  R.prepare=function(g,opts){
    const rules=opts.rules||(opts.preset?{v:1,preset:opts.preset,systems:{...opts.systems},tune:{...opts.tune}}:null);
    if(rules?.systems){delete rules.systems.depots;delete rules.systems.commercial;}
    g.rules=rules;g.caps=rules?CM.capsFor(rules.preset,rules.systems,rules.tune):null;
    CFG.choice.impedance=g.caps?.timeCommute?'time':'distance';CFG.choice.jobAccess=!!g.caps?.jobAccess;
    if(opts.preset){g.mode=g.caps.budget?'challenge':'free';opts.mode=g.mode;opts.community={...opts.community,profile:rules.preset,finance:g.caps.finance};}
  };
  R.budgetYear=(g,y)=>g.caps?.batch?CFG.START.y+Math.floor((y-CFG.START.y)/4)*4:y;
  R.economy=function(e){const t=e._communityGame?.caps?.tuning;if(!t)return CFG.economy;return {...CFG.economy,debtLimit:CFG.economy.debtLimit*(t.debtMul||1),negMonthsLimit:t.negMonths??CFG.economy.negMonthsLimit,satFail:t.satFail??CFG.economy.satFail,satFailMonths:t.satFailMonths??CFG.economy.satFailMonths};};
  const bind=C.bindEconomy;
  C.bindEconomy=function(g){bind(g);g.econ.caps=g.caps;if(g.rules&&g.rules.fareLast==null)g.rules.fareLast=g.ym();};
  const borrow=CM.Economy.prototype.canBorrow,quota=CM.Economy.prototype.bondQuota;
  CM.Economy.prototype.canBorrow=function(){return this.caps?this.caps.bonds&&borrow.call(this):borrow.call(this);};
  CM.Economy.prototype.bondQuota=function(kind,y){return quota.call(this,kind,y)*(this.caps?.tuning.bondMul||1);};
  R.fareError=function(g,next){
    if(!g.caps?.fareControl)return null;const old=g.econ.fare;
    // Keep distance-fare structure fixed: changing slope/caps could otherwise
    // bypass the regulated +1 cap on distant journeys.
    for(const k of ['mode','km0','step','inc','cap'])if(next[k]!==old[k])return '票价管制：保持现有里程票制结构，只能调整起步票价';
    const delta=next.flat-old.flat;if(Math.abs(delta)<1e-7)return null;
    if(g.ym()-(g.rules.fareLast??g.ym())<36)return '票价管制：距离上次调整需满 36 个月';
    if(delta<0||delta>1+1e-7)return '票价管制：单次只允许上调 0–1 元';return null;
  };
  R.noteFare=function(g){if(g.rules)g.rules.fareLast=g.ym();};
})(window.CM);
