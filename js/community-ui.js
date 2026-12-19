'use strict';
// Desktop community UI. Reuses original components, icons, palette, Canvas and art.
(function (CM) {
  const C=CM.Community,U=CM.U,h=U.h,M=CM.Metro,CFG=CM.CFG,UI=CM.UI;
  const button=(text,fn,primary)=>h('button',{class:'btn sm'+(primary?' primary':''),onclick:fn},text);
  const note=text=>h('div',{class:'note'},text);
  const field=(text,input)=>{input.setAttribute('aria-label',text);return h('label',{class:'mg-field'},h('span',null,text),input);};
  const select=(rows,value)=>h('select',null,rows.map(r=>h('option',{value:r[0],selected:String(value)===String(r[0])},r[1])));
  const commit=(ui,fn)=>{const r=ui.g().edit(fn);if(r.error)ui.toast(r.error,'bad');else{ui.toast('已加入草案，可预览费用并整批撤销','info');ui.markUnsaved();ui.rerenderPage();}return r;};
  const netOf=g=>g.draft?g.draft.net:g.net;
  UI.prototype.platformControl=function(id){
    const ui=this,g=ui.g(),net=netOf(g),s=net.stations[id],lines=M.stationLines(net,id);
    const choice=ui.communityPlatformSelection;
    const lid=choice?.sid===id&&lines.includes(choice.lid)?choice.lid:lines[0];
    const group=h('div',{class:'field'},h('label',null,'站台长度'));
    if(lines.length>1){
      const picker=h('div',{class:'seg-ctl mg-platform-lines','role':'group','aria-label':'选择站台线路'});
      for(const line of lines)picker.append(h('button',{class:lid===line?'on':'','aria-pressed':String(lid===line),onclick:()=>{
        ui.communityPlatformSelection={sid:id,lid:line};ui.rerenderPage();
        document.querySelector('[aria-label="选择站台线路"] button.on')?.focus();
      }},h('span',{class:'dot',style:{background:net.lines[line].color}}),net.lines[line].name));
      group.append(picker);
    }
    const row=h('div',{class:'seg-ctl','role':'group','aria-label':'设置站台长度'});
    for(const cars of [4,6,8])row.append(h('button',{class:M.platformCars(s,lid)===cars?'on':'','aria-pressed':String(M.platformCars(s,lid)===cars),
      onclick:()=>commit(ui,n=>M.setPlatformCars(n,id,lid,cars))},cars+' 节'));
    group.append(row);
    if(s.plats?.[lid]?.shared)group.append(note('两条线路共用站台，长度同步调整。'));
    return group;
  };
  const stationBuild=UI.prototype.stationBuild;
  UI.prototype.stationBuild=function(id){const el=stationBuild.call(this,id);el.prepend(this.platformControl(id));el.append(button('从本站设置换乘通道',()=>{this.communityStation=id;this.openPage('community');}));return el;};
  UI.prototype.showCommunityBatch=function(kind,ids,refresh){
    const ui=this,g=ui.g(),size=select([['','保持站厅规模'],...C.SIZES.map(k=>[k,CFG.metro.sizeName[k]])],''),cars=select([['','保持站台长度'],[4,'4 节'],[6,'6 节'],[8,'8 节']],''),type=select([['','保持建设方式'],['underground','地下'],['surface','地面'],['elevated','高架']],''),speed=select([['','保持速度'],...CFG.metro.speedGrades.map(v=>[v.kmh,v.kmh+' km/h'])],''),body=h('div',{class:'mg-form'}),pv=h('div',{class:'batch-pv'});
    const change=n=>{for(const id of ids){if(kind==='stations'){const s=n.stations[id];if(!s)return{error:'部分选中车站已不存在，请重新选择'};if(size.value)s.size=size.value;if(cars.value)M.setPlatformCars(n,id,null,+cars.value);if(type.value)s.type=type.value;}else{const line=n.lines[id];if(!line)return{error:'部分线路已不存在'};if(speed.value)line.speed=+speed.value;if(cars.value)for(const sid of M.lineTopo(n,id).stations||[])M.setPlatformCars(n,sid,id,+cars.value);if(type.value)for(const seg of M.lineSegs(n,id))seg.type=type.value;}}M.normalizeLevels(n);};
    const render=()=>{const result=C.preview(g,change);if(result.error){pv.textContent=result.error;return;}const existing=g.draft?g.draftEval().total:0;pv.replaceChildren(h('b',null,'本批选择 '+ids.length+' 项'),h('div',null,'新增投资约 '+U.fmtMoney(Math.max(0,result.ev.total-existing))+' · 整份草案 '+U.fmtMoney(result.ev.total)),h('div',{class:result.ev.conflicts.length?'bad':'muted'},result.ev.conflicts.length?'草案共有 '+result.ev.conflicts.length+' 处冲突；加入后可继续在地图调整':'未发现新增建设冲突'),note('这一步只加入草案，不立即购买或确认建设；Ctrl+Z 一次撤销整批。'));};
    if(kind==='stations')body.append(field('站厅规模',size));else body.append(field('运行速度',speed));
    body.append(field(kind==='stations'?'站台长度':'沿线站台长度',cars),field('建设方式',type),pv);for(const input of [size,cars,type,speed])input.onchange=render;render();
    ui.confirm('地铁芯 · 批量'+(kind==='stations'?'车站改建':'线路设置'),body,'加入草案',()=>{const r=commit(ui,change);if(!r.error&&refresh)refresh();});
  };
  UI.prototype.communityFleetTable=function(){
    const ui=this,g=ui.g(),F=CM.Fleet,chosen=new Set(),box=h('section',{class:'mc-card mc-pad'}),q=h('input',{type:'search',placeholder:'搜索编号、车型或线路','aria-label':'搜索列车'}),filter=select([['all','全部列车'],['idle','仅闲置'],...Object.values(g.net.lines).map(l=>[l.id,l.name])],'all'),dest=select([['','转为闲置'],...Object.values(g.net.lines).map(l=>[l.id,l.name])],''),actions=h('div',{class:'mg-batch-bar'}),host=h('div'),pager=h('div',{class:'mc-pager'});let page=0;
    const preview=type=>{
      const ids=[...chosen],trains=g.fleet.trains.filter(t=>chosen.has(t.id));if(!ids.length)return;
      const lid=dest.value,route=lid&&g.compiled.routes.find(r=>r.lineId===lid),svc=route?F.svcId(route,0):null;
      if(type==='move'){const p=C.trainEligibility(g,ids,lid,svc);if(p.error){ui.toast(p.error,'bad');return;}}
      const active=trains.filter(t=>t.line).length,value=trains.reduce((n,t)=>n+F.residual(g,t),0);
      ui.confirm(type==='sell'?'批量出售 '+ids.length+' 列车':'批量调配 '+ids.length+' 列车',note(type==='sell'?'其中 '+active+' 列正在配属线路，出售会减少可用运力；预计回收 '+U.fmtMoney(value)+'。':'目标：'+(lid?g.net.lines[lid].name:'闲置车队')+'。其中 '+active+' 列当前配属线路；调出后原线路供给可能减少。'),type==='sell'?'确认出售':'确认调配',()=>{
        if(type==='move'){const p=C.trainEligibility(g,ids,lid,svc);if(p.error){ui.toast(p.error,'bad');return;}F.move(g,ids,lid,svc);}
        else F.sell(g,ids);chosen.clear();ui.markUnsaved();ui.scheduleAutosave();fill();
      },type==='sell');
    };
    const fill=()=>{
      for(const id of chosen)if(!g.fleet.trains.some(t=>t.id===id))chosen.delete(id);
      const text=q.value.trim().toLowerCase(),list=g.fleet.trains.filter(t=>(filter.value==='all'||filter.value==='idle'&&!t.line||t.line===filter.value)&&(!text||(t.id+' '+F.nameOf(F.model(t.model))+' '+(g.net.lines[t.line]?.name||'闲置')).toLowerCase().includes(text))),pages=Math.max(1,Math.ceil(list.length/50));page=Math.min(page,pages-1);const hidden=[...chosen].filter(id=>!list.some(t=>t.id===id)).length;
      actions.replaceChildren(h('b',null,'已选 '+chosen.size+' 列'),hidden?h('span',null,'含筛选外 '+hidden+' 列'):h('span'),button('全选筛选结果 '+list.length+' 列',()=>{list.forEach(t=>chosen.add(t.id));fill();}),button('清空',()=>{chosen.clear();fill();}),dest,button('预览调配',()=>preview('move')),button('预览出售',()=>preview('sell')));
      host.replaceChildren(h('div',{class:'tbl-wrap'},h('table',{class:'mc-table'},h('thead',null,h('tr',null,['选择','编号','车型','编组','当前配属','车龄','残值'].map(x=>h('th',null,x)))),h('tbody',null,list.slice(page*50,(page+1)*50).map(t=>h('tr',{class:chosen.has(t.id)?'mg-selected':''},h('td',null,h('input',{type:'checkbox',checked:chosen.has(t.id),'aria-label':'选择列车 '+t.id,onchange:()=>{chosen.has(t.id)?chosen.delete(t.id):chosen.add(t.id);fill();}})),h('td',null,t.id),h('td',null,F.nameOf(F.model(t.model))),h('td',null,t.cars+' 节'),h('td',null,g.net.lines[t.line]?.name||'闲置'),h('td',null,F.age(g,t).toFixed(1)+' 年'),h('td',null,U.fmtMoney(F.residual(g,t)))))))));
      pager.replaceChildren(button('上一页',()=>{page=Math.max(0,page-1);fill();}),h('span',null,(page+1)+' / '+pages),button('下一页',()=>{page=Math.min(pages-1,page+1);fill();}));
    };q.oninput=()=>{page=0;fill();};filter.onchange=()=>{page=0;fill();};box.append(h('div',{class:'mg-fleet-tools'},q,filter),actions,host,pager);fill();return box;
  };
  UI.prototype.startCommunityPlacement=function(spec){this.closePanel();this.tools.setTool('select');this.tools.communityPlacement=spec;this.toast('点击添加通道折点，Enter 或右键完成，Esc 取消','info');};
  UI.prototype.finishCommunityPlacement=function(){const p=this.tools.communityPlacement;if(!p)return;const ui=this,g=ui.g();let r;
    if(p.kind==='transfer')r=commit(ui,n=>C.newTransfer(n,p.a,p.b,p.type,p.bends));
    if(!r||!r.error){this.tools.communityPlacement=null;this.openPage('community');}
  };
  UI.prototype.capitalBudgetCard=function(compact,staticRender){
    const ui=this,g=this.g(),info=C.budgetInfo(g);if(!info)return null;
    const q=info.quote,pillCls=info.state==='conflict'?'bad':info.state==='exhausted'?'warn':'good',pillText=info.state==='conflict'?'有冲突':info.state==='exhausted'?'本期已用尽':'可申请';
    const box=h('section',{class:'mg-card mg-capital','aria-label':'建设专项申请与时间'},h('div',{class:'mg-head'},h('h3',null,CM.icon('bank',18),'建设专项 · 申请与时间'),h('span',{class:'mg-pill '+pillCls},pillText)));
    box.append(h('div',{class:'mg-capital-status '+(info.state==='exhausted'||info.state==='conflict'?'warn':'good'),role:'status'},info.message));
    box.append(h('div',{class:'mg-capital-period'},h('b',null,'本期 '+info.period),h('span',null,'下期 '+info.next+' · 还有 '+info.months+' 个月')));
    if(!compact){
      box.append(this.kv([['已到账未使用',U.fmtMoney(g.econ.capex)],['本期已拨额度',U.fmtMoney(info.plan.used)],['本期剩余可申请',U.fmtMoney(info.remaining)]]));
      if(info.startupAmount>0)box.append(note('首线启动专项 '+U.fmtMoney(info.startupAmount)+' 已计入本期已拨额度；用完后不会每月重复发放。'));
      box.append(h('ol',{class:'mg-capital-steps'},h('li',null,'先画建设或改建草案，解决冲突。'),h('li',null,'点击“申请专项”，按工程缺口和本期剩余额度立即拨款。'),h('li',null,'确认建设，优先使用已到账专项，不足部分由经营资金支付。')));
      box.append(note('本期有剩余额度即可申请，不必等到下一年；可分多次申请。下期日期是额度重置时间，具体金额届时按财力等核定，不会自动到账。'));
    }
    if(g.draft){const ev=g.draftEval(),selfPay=Math.max(0,ev.total-g.econ.capex-(q.ok?q.amount:0));box.append(note('当前草案 '+U.fmtMoney(ev.total)+'；'+(q.ok?'申请后':'按现有专项')+'需经营资金支付 '+U.fmtMoney(selfPay)+'。'));}
    const apply=button(q.ok?'申请专项 '+U.fmtMoney(q.amount):'申请专项',()=>ui.requestCommunityBudget(),true);apply.disabled=!q.ok;apply.title=q.error||'立即拨入建设专项，之后仍需确认建设';
    box.append(h('div',{class:'row'},apply,compact?button('查看额度与申请说明',()=>ui.openPage('finance','ov',{root:true})):null));
    if(!staticRender&&this.live){let key=info.key+'|'+g.econ.capex;this.live.push(()=>{if(!box.isConnected)return;const current=C.budgetInfo(g),next=current?.key+'|'+g.econ.capex;if(next===key)return;key=next;const fresh=this.capitalBudgetCard(compact,true);if(fresh)box.replaceChildren(...fresh.childNodes);});}
    return box;
  };
  const financeOverview=UI.prototype.finOverview;
  UI.prototype.finOverview=function(el,mv){financeOverview.call(this,el,mv);const card=this.capitalBudgetCard();if(card)el.prepend(card);};
  const buildPage=UI.prototype.page_build;
  UI.prototype.page_build=function(){const page=buildPage.call(this),card=this.capitalBudgetCard(true);if(card)page.el.prepend(card);return page;};
  UI.prototype.page_community=function(){
    const ui=this,g=ui.g(),net=netOf(g),state=C.state(net),live=C.state(g.net),el=h('div',{class:'mg-community'});if(!state)return{title:'社区设施',el:note('请重新加载社区版进度')};
    const card=(iconName,title,...nodes)=>h('section',{class:'mg-card'},h('h3',null,iconName?CM.icon(iconName,17):null,title),...nodes);
    el.append(note('Metro Game 社区实验版 '+C.VERSION+' · 原作与美术 © VinsonFung，参考 NACHN 社区改版。保留非商业许可。'),h('div',{class:'row'},button('原作',()=>window.open('https://github.com/VinsonFung/city-and-metro','_blank','noopener')),button('参考改版',()=>window.open('https://github.com/NACHN/city-and-metro','_blank','noopener')),button('政府合同',()=>ui.openPage('tasks','ppp'))));
    const f=live.monthly.at(-1),budgetCard=this.capitalBudgetCard();if(budgetCard)el.append(budgetCard);
    el.append(card('wallet','经营资金与补偿',h('b',null,'经营资金 '+U.fmtMoney(g.econ.funds)),
      f?note('本月合理运营成本基准 '+U.fmtMoney(f.benchmark)+'；约定经常收入 '+U.fmtMoney(f.revenue)+'；经营补偿 '+U.fmtMoney(f.support)+'。'):note('进入下一个结算月后显示本月经营补偿。'),
      note(live.finance?'经营补偿与建设专项分开核算；建设专项不能用于日常运营。':'当前使用原版财政规则或无限资金。')));
    const stationRows=Object.values(net.stations).map(s=>[s.id,s.name]),first=ui.communityStation||stationRows[0]?.[0],a=select(stationRows,first),to=select(stationRows,stationRows.find(r=>r[0]!==first)?.[0]),type=select([['underground','地下'],['surface','地面'],['elevated','高架']],'underground');
    const transferList=h('div',{class:'mg-list'},C.transfers(net).map(t=>h('div',{class:'mg-list-row'},h('div',{class:'grow'},h('b',null,(net.stations[t.a]?.name||'已移除')+'—'+(net.stations[t.b]?.name||'已移除')),h('small',null,(t.kind==='vertical'?'上下换乘':CFG.metro.typeName[t.type]+'通道'+(t.w==='wide'?'（加宽）':''))+' · '+Math.round(t.kind==='vertical'?(C.verticalInfo(net,t)?.rise||0):C.pathLength(t.pts))+(t.kind==='vertical'?' m 高差':' m')+' · 走行 '+C.transferTime(net,t).toFixed(1)+' 分钟')),t.kind!=='vertical'&&t.w!=='wide'?button('加宽并装自动步道',()=>commit(ui,n=>{n.links[t.id].w='wide';})):null,button('拆除',()=>ui.confirm('拆除换乘通道？','乘客将改走其他通道或站外路径；建设费不退。','加入拆除草案',()=>commit(ui,n=>{C.removeTransfer(n,t.id);}),true)))));
    el.append(card('route','换乘通道',note('手动通道实际路径最多 '+C.MANUAL_TRANSFER_M+' m，自动连接仍按所选距离。走行、高差和工程拆迁费用照常计算。'),field('起点站',a),field('终点站',to),field('通道层次',type),h('div',{class:'row'},button('预览直连通道',()=>commit(ui,n=>C.newTransfer(n,a.value,to.value,type.value,[]))),button('在地图绘制折点',()=>ui.startCommunityPlacement({kind:'transfer',a:a.value,b:to.value,type:type.value,bends:[]}))),transferList));
    const lineSelect=select(Object.values(g.net.lines).map(l=>[l.id,l.name]),Object.keys(g.net.lines)[0]);
    el.append(card('train','配车与经营建议',field('线路',lineSelect),button('查看配车建议',()=>ui.communityFleetAdvice(lineSelect.value)),note('先利用合适的闲置车，再提出采购。系统不擅自购买，仍检查站台长度和列车速度。')));
    el.append(card('timer','通勤图怎么看',note('地图为工作日早高峰、从交通小区出发的混合方式平均通勤；固定色标 10–60 分钟。它不是地铁行车时间，也不是修线节省的时间。'),note('建设效果请打开草案预测：同一时点的基础方案与草案方案对照；不要把城市多年变化全部归因于线路。')));
    return{title:'设施与经营',el};
  };
  UI.prototype.requestCommunityBudget=function(){const r=C.requestBudget(this.g());this.toast(r.error||'建设专项增加 '+U.fmtMoney(r.amount),r.error?'warn':'good');this.renderDraftbar();this.rerenderPage();if(!r.error){this.markUnsaved();this.scheduleAutosave();}return r;};
  UI.prototype.communityFleetAdvice=function(lid){
    const ui=this,g=ui.g(),F=CM.Fleet;if(!lid||!g.fleet)return ui.toast('先建设运营线路','info');const list=F.lineInfo(g,lid)||[],idle=g.fleet.trains.filter(t=>!t.line),actions=[],body=h('div');let price=0,total=0;
    for(const x of list){const desired=Math.max(x.peakNeed,1),spare=Math.max(1,Math.ceil(desired*.1)),target=desired+spare,missing=Math.max(0,target-x.avail),use=[];let short=missing;
      for(let i=idle.length-1;i>=0&&short;i--){const t=idle[i];if(!C.trainEligibility(g,[t.id],lid,x.id).error){use.push(t.id);idle.splice(i,1);short--;}}
      const model=F.recommend(g.mapId,g.clock.y,x.rt.kmh),cars=Math.min(x.rt.cars,model.max),cost=short*F.price(g,model,cars,g.clock.y);price+=cost;total+=short;actions.push({svc:x.id,use,n:short,model:model.id,cars});
      body.append(note(x.name+'：高峰需 '+desired+' 列，备用建议 '+spare+' 列；已有 '+x.avail+' 列，可调入 '+use.length+' 列，建议购买 '+short+' 列 '+cars+' 节编组。'));
    }
    const ok=g.econ.canAffordBuild(price);body.append(note('新增采购 '+U.fmtMoney(price)+(ok?'。':'；预算不足，本次不会执行。')),note('按高峰需求建议配车，含 10% 备用；可自行调整车型、编组与数量。'));
    ui.confirm('配车建议 · '+g.net.lines[lid].name,body,ok?'接受并采购':'返回调整',()=>{if(!ok)return;const r=C.applyFleetAdvice(g,lid,actions);if(r.error)ui.toast(r.error,'bad');else{ui.markUnsaved();ui.scheduleAutosave();}ui.rerenderPage();});
  };
  const onClick=CM.Tools.prototype.onClick;
  CM.Tools.prototype.onClick=function(sx,sy,mod,multi){const p=this.communityPlacement;if(!p)return onClick.call(this,sx,sy,mod,multi);const w=this.world(sx,sy,M.typeH(p.type)),sid=this.R.pickStation(sx,sy);if(sid===p.b)this.ui.finishCommunityPlacement();else{p.bends.push([w.x,w.y]);this.ui.toast('已加折点；Enter 完成','info');}};
  const onKey=CM.Tools.prototype.onKey;
  CM.Tools.prototype.onKey=function(e){if(this.communityPlacement&&(e.key==='Enter'||e.key==='Escape')){e.preventDefault();if(e.key==='Escape'){this.communityPlacement=null;this.ui.toast('已取消设施绘制','info');}else this.ui.finishCommunityPlacement();return;}return onKey.call(this,e);};
  const onRight=CM.Tools.prototype.onRight;
  CM.Tools.prototype.onRight=function(e){if(this.communityPlacement){e.preventDefault();this.ui.finishCommunityPlacement();return;}return onRight.call(this,e);};
  const overlay=CM.Tools.prototype.drawOverlay;
  CM.Tools.prototype.drawOverlay=function(ctx,R){overlay.call(this,ctx,R);const p=this.communityPlacement;if(!p)return;const net=this.net(),a=net.stations[p.a],b=net.stations[p.b];if(a&&b)C.drawPath(ctx,R,[[a.x,a.y],...p.bends,[b.x,b.y]],M.typeH(p.type),'#2e75b5',true);};
  C.drawPath=function(ctx,R,pts,z,color,dashed){ctx.save();ctx.strokeStyle=color;ctx.lineWidth=2;ctx.setLineDash(dashed?[5,4]:[]);ctx.beginPath();pts.forEach((p,i)=>{const q=R.P(p[0],p[1],z);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.stroke();ctx.restore();};
  const metroDraw=CM.Renderer.prototype.drawMetro;
  CM.Renderer.prototype.drawMetro=function(ctx,ui){metroDraw.call(this,ctx,ui);const g=this.game;if(!g)return;const net=netOf(g),state=C.state(net);if(!state||!state.enabled)return;const dark=document.documentElement.dataset.theme==='dark',ink=dark?'#bac9d8':'#23394e';
    ctx.save();
    for(const t of C.transfers(net))if(t.kind!=='vertical')C.drawPath(ctx,this,t.pts,M.typeH(t.type),dark?'#d2af66':'#9b722d',!!g.draft);
    const key=g.netVersion+':'+(g.draft?g.draft.ver:'live');if(!this._communityPlatforms||this._communityPlatforms.net!==net||this._communityPlatforms.key!==key){const entries=[];M.withSegIndex([net],()=>{for(const s of Object.values(net.stations))for(const p of CM.Renderer.platformsOf(net,s,M.stationLines(net,s.id))){const x=s.x-Math.sin(p.a)*p.off,y=s.y+Math.cos(p.a)*p.off;entries.push({sid:s.id,lid:p.lid,z:M.typeH(p.t),poly:C.rect(x,y,M.platformHalf(s,p.lid)*2,18,p.a)});}});this._communityPlatforms={net,key,entries};}
    if(!C.drawInterchangePlatforms&&this.z>=14)for(const p of this._communityPlatforms.entries){const q=p.poly.map(v=>this.P(v[0],v[1],p.z));if(q.every(v=>v.x<-30||v.x>this.w+30||v.y<-30||v.y>this.h+30))continue;ctx.beginPath();q.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));ctx.closePath();ctx.fillStyle=dark?'#263849':'#f6f7f5';ctx.fill();ctx.strokeStyle=p.lid?CM.Accessibility.line(net.lines[p.lid]):ink;ctx.lineWidth=2;ctx.stroke();}
    ctx.restore();
  };
  const pickStation=CM.Renderer.prototype.pickStation;
  CM.Renderer.prototype.pickStation=function(sx,sy){const original=pickStation.call(this,sx,sy);if(original||this.z<14||!C.enabled(this.game))return original;const net=netOf(this.game);if(this._communityPlatforms?.net!==net)return null;for(const p of this._communityPlatforms.entries){const poly=p.poly.map(v=>this.P(v[0],v[1],p.z));let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++)if((poly[i].y>sy)!==(poly[j].y>sy)&&sx<(poly[j].x-poly[i].x)*(sy-poly[i].y)/(poly[j].y-poly[i].y)+poly[i].x)inside=!inside;if(inside)return p.sid;}return null;};
  const setTool=CM.Tools.prototype.setTool;
  CM.Tools.prototype.setTool=function(){this.communityPlacement=null;return setTool.apply(this,arguments);};
})(window.CM);
