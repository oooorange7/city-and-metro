'use strict';
// Desktop setup cards adapted from NACHN/city-and-metro, with original UI components.
(function(CM){
const UI=CM.UI,U=CM.U,h=U.h,ic=CM.icon,snd=k=>CM.Sound&&CM.Sound.play(k);
  UI.prototype.showSetup = function (mapId) {
    const self = this;
    const mp = CM.MAPS[mapId] || CM.MAPS.gz;
    const y0 = mp.cfg.START.y;
    // 城市经济（macro）是资金类系统的前置：没有它就没有拨款与失败判定
    const ecoOk = !mp.tutorial && !!mp.cfg.macro;
    if (!this.setup || this.setup.map !== mapId) {
      this.setup = { map: mapId, preset: ecoOk ? 'normal' : 'sandbox', sys: {}, tune: {}, adv: false };
    }
    const st = this.setup;
    if (!ecoOk) st.preset = 'sandbox';
    if (!st.tune) st.tune = {};
    const caps = function () { return CM.capsFor(st.preset, st.sys, st.tune); };

    const start = function () {
      snd('build');
      CM.newGame({ map: mapId, preset: st.preset,
        systems: Object.keys(st.sys).length ? st.sys : null,
        tune: Object.keys(st.tune).length ? st.tune : null,
        startYear:st.preset==='sandbox'?st.year:null,unlockAll:st.preset==='sandbox'&&!!st.unlockAll,
        autoTransferM:st.autoTransferM??CM.Community.preferences.autoTransferM,
        name: CM.presetName(st.preset) + (Object.keys(st.tune).length ? '（自定义）' : '') + ' · ' + (mp.data.city || mp.name) + ' ' + y0 });
    };

    const card = h('div', { class: 'card setup' });

    /* ---- 头部 ---- */
    const head = h('div', { class: 'setup-head' },
      h('button', { class: 'iconbtn', 'data-tip': '返回选地图', onclick: function () { self.showMapSelect(mapId); } }, ic('back')),
      h('div', { class: 'grow' }, h('h2', null, '选择难度'),
        h('div', { class: 'setup-sub' }, (mp.title || mp.name) + ' · ' + y0 + ' 年起 · ' + (mp.data.city || '') + ' · ' + (mp.tutorial ? '教程' : (ecoOk ? '可开经营系统' : '本图只有沙盒')))),
      h('button', { class: 'iconbtn', 'data-tip': '关闭', 'data-key': 'Esc', onclick: function () { self.closeScreen(); self.showStart(); } }, ic('close')));
    card.appendChild(head);

    /* ---- 预设卡 ---- */
    const grid = h('div', { class: 'preset-grid' });
    const sumBox = h('div', { class: 'setup-sum' });
    const advBox = h('div', { class: 'setup-adv' });
    const drawPresets = function () {
      grid.innerHTML = '';
      for (const id of CM.PRESET_ORDER) {
        const P = CM.PRESETS[id];
        const on = st.preset === id;
        const blocked = !ecoOk && id !== 'sandbox';
        grid.appendChild(h('button', {
          class: 'preset' + (on ? ' on' : '') + (blocked ? ' off' : ''),
          disabled: blocked ? true : null,
          onclick: function () { if (blocked) return; st.preset = id; st.sys = {}; st.tune = {}; snd('soft'); drawAll(); },
        },
          h('span', { class: 'badge ' + P.badge }, ic(P.icon)),
          h('b', null, P.name),
          h('small', null, P.desc),
          blocked ? h('small', { class: 'muted' }, '本图不支持') : null));
      }
    };

    /* ---- 系统开关 ---- */
    const drawAdv = function () {
      advBox.innerHTML = '';
      const c = caps();
      const groupName = { world: '城市与出行', money: '钱与经营', other: '其他' };
      const toggleHead = h('button', { class: 'setup-advh', onclick: function () { st.adv = !st.adv; drawAdv(); } },
        ic('chev', 14, 'chev' + (st.adv ? ' open' : '')),
        h('b', null, '高级：系统开关'),
        h('span', { class: 'tiny muted' }, '共 ' + (CM.SYSTEMS.length+2) + ' 项，改动会覆盖当前预设'));
      advBox.appendChild(toggleHead);
      if (!st.adv) return;
      const box = h('div', { class: 'setup-sysbox' });
      for (const grp of ['world', 'money', 'other']) {
        const list = CM.SYSTEMS.filter(function (s) { return s.group === grp; });
        if (!list.length) continue;
        box.appendChild(h('div', { class: 'setup-grph' }, groupName[grp] || grp));
        for (const sy of list) {
          const on = !!c[sy.id];
          const needOff = (sy.needs || []).some(function (n) { return !c[n]; });
          const dead = sy.locked || sy.impl === false || needOff;
          const sw = h('button', {
            class: 'switch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': on ? 'true' : 'false',
            'aria-label':sy.name,
            disabled: dead ? true : null,
            'data-tip': dead ? (sy.locked ? '底层能力，不可关闭' : (sy.impl === false ? '开发中' : '依赖的系统已关闭')) : '点击切换',
            onclick: function () {
              if (dead) return;
              st.sys[sy.id] = !on;
              snd('soft'); drawAll();
            },
          }, h('i'));
          box.appendChild(h('div', { class: 'setup-sys' + (dead ? ' dead' : '') },
            h('div', { class: 'tx' }, h('b', null, sy.name + (sy.locked ? '（常开）' : '')), h('small', null, sy.desc)), sw));
        }
      }
      box.appendChild(h('div',{class:'setup-grph'},'建设与沙盒'));
      const auto=(st.autoTransferM??CM.Community.preferences.autoTransferM)>0,autoSwitch=h('button',{class:'switch'+(auto?' on':''),role:'switch','aria-label':'自动换乘通道','aria-checked':String(auto),onclick:()=>{if(auto){st.autoTransferLast=st.autoTransferM??CM.Community.preferences.autoTransferM;st.autoTransferM=0;}else st.autoTransferM=st.autoTransferLast||CM.Community.preferences.autoTransferM||250;drawAll();}},h('i'));
      box.append(h('div',{class:'setup-sys'},h('div',{class:'tx'},h('b',null,'自动换乘通道'),h('small',null,'在选定距离内自动提出建设草案；手动通道最长 '+CM.Community.MANUAL_TRANSFER_M+' 米。')),autoSwitch));
      const distance=h('div',{class:'seg-ctl setup-transfer-distance',role:'group','aria-label':'开局自动换乘距离'});
      for(const m of [100,150,200,250,300])distance.append(h('button',{class:st.autoTransferM===m||st.autoTransferM==null&&CM.Community.preferences.autoTransferM===m?'on':'','aria-pressed':String((st.autoTransferM??CM.Community.preferences.autoTransferM)===m),disabled:!auto,'data-distance':m,onclick:()=>{st.autoTransferM=m;drawAll();}},m+' 米'));
      box.append(distance);
      const sandbox=st.preset==='sandbox',value=h('b',null,(st.year||y0)+' 年'),year=h('input',{type:'range',min:y0,max:mp.cfg.growth.histEnd||2020,step:1,value:st.year||y0,disabled:!sandbox,'aria-label':'沙盒起始年份',oninput:()=>{st.year=U.clamp(+year.value,y0,mp.cfg.growth.histEnd||2020);value.textContent=st.year+' 年';}});
      box.append(h('div',{class:'setup-sys setup-year'+(sandbox?'':' dead')},h('div',{class:'tx'},h('b',null,'沙盒起始年份'),h('small',null,'仅沙盒：先推演城市，再从所选年份开始建设。'),year),value));
      const unlock=h('button',{class:'switch'+(st.unlockAll?' on':''),role:'switch','aria-label':'沙盒解锁全图','aria-checked':String(!!st.unlockAll),disabled:!sandbox,onclick:()=>{st.unlockAll=!st.unlockAll;drawAll();}},h('i'));
      box.append(h('div',{class:'setup-sys'+(sandbox?'':' dead')},h('div',{class:'tx'},h('b',null,'沙盒解锁全图'),h('small',null,'仅沙盒：忽略区域开放年份，允许在全图规划建设。')),unlock));
      advBox.appendChild(box);
    };

    /* ---- 数值微调：预设只是把滑条摆好，玩家可以自己拖 ---- */
    const TUNE_DEFS = [
      { k: 'subsidyRate', name: '运营补贴率', min: 0, max: 1, step: 0.05, fmt: function (v) { return Math.round(v * 100) + '%'; } },
      { k: 'fundsMul', name: '初始资金', min: 0.5, max: 2, step: 0.05, fmt: function (v) { return '×' + v.toFixed(2); } },
      { k: 'debtMul', name: '负债上限', min: 0.5, max: 2, step: 0.05, fmt: function (v) { return '×' + v.toFixed(2); } },
      { k: 'bondMul', name: '债券额度', min: 0.5, max: 2, step: 0.05, fmt: function (v) { return '×' + v.toFixed(2); } },
      { k: 'negMonths', name: '负余额月数上限', min: 6, max: 48, step: 1, fmt: function (v) { return v + ' 月'; } },
    ];
    const tuneBox = h('div', { class: 'setup-tune' });
    const drawTune = function () {
      tuneBox.innerHTML = '';
      const c = caps(), P = CM.PRESETS[st.preset] || {};
      const head = h('div', { class: 'setup-advh', style: { cursor: 'default' } },
        h('b', null, '数值微调'),
        h('span', { class: 'tiny muted' }, Object.keys(st.tune).length ? '已自定义（点预设可还原）' : '拖动即在预设基础上覆盖'));
      tuneBox.appendChild(head);
      const grid = h('div', { class: 'tune-grid' });
      for (const d of TUNE_DEFS) {
        const val = (c.tuning && typeof c.tuning[d.k] === 'number') ? c.tuning[d.k] : (P.tuning && P.tuning[d.k]);
        if (typeof val !== 'number') continue;
        const out = h('b', { class: 'tv' }, d.fmt(val));
        const inp = h('input', { type: 'range', min: d.min, max: d.max, step: d.step, value: val, 'aria-label': d.name });
        inp.disabled=!c.budget||(d.k==='subsidyRate'&&!c.finance);
        inp.addEventListener('input', function () {
          st.tune[d.k] = +inp.value;
          out.textContent = d.fmt(+inp.value);
          drawSum();                                  // 摘要实时跟手
          if (head.lastChild) head.lastChild.textContent = '已自定义（点预设可还原）';
        });
        inp.addEventListener('change', function () { drawAll(); });   // 松手后统一重绘（重建滑条）
        grid.appendChild(h('div', { class: 'tune-row' }, h('span', { class: 'tn' }, d.name), inp, out));
      }
      tuneBox.appendChild(grid);
    };

    /* ---- 影响摘要：把开关翻译成一句话 ---- */
    const drawSum = function () {
      sumBox.innerHTML = '';
      const c = caps();
      const item = function (k, v) { return h('span', null, h('em', null, k), h('b', null, v)); };
      sumBox.append(
        item('经营补偿基准', c.subsidyRate > 0 ? Math.round(c.subsidyRate * 100) + '% 合理成本，减约定收入' : (c.budget ? '无' : '不适用（资金不限）')),
        item('建设资金', !c.budget ? '不限' : !c.finance?'原作拨款':('首线专项计入首期 · '+(c.batch ? '四年项目预算' : '年度项目预算'))),
        item('经营失败', c.failure ? '开' : '关'),
        item('初始资金', (c.tuning && c.tuning.fundsMul && c.tuning.fundsMul !== 1) ? '×' + c.tuning.fundsMul : '标准'),
        item('负债上限', (c.tuning && c.tuning.debtMul && c.tuning.debtMul !== 1) ? '×' + c.tuning.debtMul : '标准'),
        item('票价', c.fareControl ? '受管制（三年一次、最多 +1 元）' : '可自由调整'),
        item('通勤口径', c.timeCommute ? '按时间' : '按距离'),
        item('增长', c.jobAccess ? '读就业可达' : '读步行到站'));
    };

    const goLabel = h('span', null, '开始游戏 · ' + CM.presetName(st.preset));
    const foot = h('div', { class: 'setup-foot' },
      h('button', { class: 'btn sm ghost', onclick: function () { self.showMapSelect(mapId); } }, '返回'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn primary startgo', onclick: start }, ic('play'), goLabel));

    const drawAll = function () {
      drawPresets(); drawTune(); drawSum(); drawAdv();
      goLabel.textContent = '开始游戏 · ' + CM.presetName(st.preset);
    };
    card.append(grid, tuneBox, sumBox, advBox, foot);
    drawAll();

    this.openScreen(card, function () { self.showMapSelect(mapId); }, 'setup-screen');
  };


})(window.CM);
