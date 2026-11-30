'use strict';
// Community desktop construction UI. Hall control and layer dock follow NACHN's layout;
// original artwork, icons, palette and non-commercial attribution are retained.
(function(CM){
  const C=CM.Community,M=CM.Metro,U=CM.U,h=U.h,UI=CM.UI,CFG=CM.CFG;
  const netOf=g=>g.draft?g.draft.net:g.net;
  const btn=(text,fn,primary)=>h('button',{class:'btn sm'+(primary?' primary':''),onclick:fn},text);
  const note=text=>h('div',{class:'note'},text);
  const field=(text,input)=>{input.setAttribute('aria-label',text);return h('label',{class:'mg-field'},h('span',null,text),input);};
  const select=(rows,value)=>h('select',null,rows.map(([id,label])=>h('option',{value:id,selected:String(value)===String(id)},label)));

  // Permanent layer buttons, as in the reference fork. The original tools popover remains available.
  const buildChrome=UI.prototype.buildChrome;
  UI.prototype.buildChrome=function(){
    buildChrome.call(this);const ui=this,items=[this.tbtns.view,this.tbtns.under,this.tbtns.netmap];this.layerShortcuts={};let group;
    for(const L of UI.LAYERS){if(L.group!==group){items.push(h('div',{class:'dock-sep thin'}));group=L.group;}
      const b=h('button',{class:'dockbtn layer','aria-label':L.name,'aria-pressed':'false','data-layer':L.id,'data-side':'right','data-tip':L.name+' · '+L.desc,onclick:()=>ui.setLayer(ui.layer===L.id?'none':L.id)},CM.icon(L.icon),h('span',{class:'lb'},L.name));b.style.setProperty('--lc',L.color);this.layerShortcuts[L.id]=b;items.push(b);
    }
    items.push(h('div',{class:'dock-sep'}),this.layerBtn,this.zoomCtl);this.dock.replaceChildren(...items);this.dock.classList.add('mg-map-dock');this.dock.setAttribute('aria-label','地图图层与视图');
  };
  const renderDock=UI.prototype.renderDock;
  UI.prototype.renderDock=function(){renderDock.call(this);for(const[id,b]of Object.entries(this.layerShortcuts||{})){const on=this.layer===id;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));}this.layerBtn.replaceChildren(CM.icon('gear'),h('span',{class:'lb'},'工具'));this.layerBtn.setAttribute('aria-label','更多地图工具');this.layerBtn.setAttribute('data-tip','更多地图工具：网格、测距、线路标注与任务标记');this.layerBtn.classList.remove('on');};

  // NACHN: compact five-way selector + 5×5 capacity grid + actual construction/upgrade note.
  UI.prototype.sizeCards=function(opts){
    const g=this.g(),ord=C.SIZES,mc=CFG.metro,wrap=h('div',{class:'mg-hall-control'}),ctl=h('div',{class:'seg-ctl','role':'group','aria-label':'站厅规模'});
    for(const size of ord)ctl.append(h('button',{class:opts.cur===size?'on':'','aria-pressed':String(opts.cur===size),'data-size':size,'data-tip':mc.sizeName[size]+'站厅 · '+U.fmtInt(mc.stationCap[size])+' 人次/时',onclick:()=>{if(opts.cur!==size)opts.onPick(size);}},mc.sizeName[size]));
    const cap=mc.stationCap[opts.cur],filled=Math.max(1,Math.round(25*cap/mc.stationCap.XXL)),svg=h('div',{class:'st-hallgrid',html:'<svg viewBox="0 0 100 100" width="44" height="44" role="img" aria-label="站厅容量">'+Array.from({length:25},(_,i)=>'<rect x="'+(i%5*20+3)+'" y="'+(Math.floor(i/5)*20+3)+'" width="14" height="14" rx="2.5" style="fill:'+(i<filled?'var(--accent)':'var(--surface-3)')+'"/>').join('')+'</svg>'});
    const cost=sz=>M.stationCost(opts.type,sz,g.clock.y);let message;
    if(!opts.base||opts.rebuild)message=(opts.rebuild?'改建 ':'建设 ')+U.fmtMoney(cost(opts.cur));
    else if(opts.cur===opts.base)message='已建规模';else if(ord.indexOf(opts.cur)>ord.indexOf(opts.base))message='升级 '+U.fmtMoney((cost(opts.cur)-cost(opts.base))*CFG.cost.upgradeFactor);else message='缩减 · 不退款';
    wrap.append(ctl,h('div',{class:'st-hall'},svg,h('div',{class:'st-hallmeta'},h('b',null,U.fmtInt(cap)+' 人次/时'),h('div',{class:'tiny muted'},mc.sizeName[opts.cur]+'站厅 · 档位 '+(ord.indexOf(opts.cur)+1)+'/5'))),note(message+' · 运营 '+U.fmtMoney(CFG.ops.stationDaily[opts.cur]*g.econ.opsIndex(g.clock.y))+'/日。站台 4/6/8 节独立设置。'));return wrap;
  };

  const thresholds=[[0,'关闭（手动连接）'],[100,'100 米以内'],[150,'150 米以内'],[200,'200 米以内'],[250,'250 米以内'],[300,'300 米以内']];
  const communityPage=UI.prototype.page_community;
  UI.prototype.page_community=function(){
    const page=communityPage.call(this),g=this.g(),net=netOf(g),state=C.state(net),ui=this;if(!state)return page;
    const cards=[...page.el.querySelectorAll('.mg-card')],transfer=cards.find(c=>c.querySelector('h3')?.textContent==='换乘通道');
    if(transfer){const ctl=select(thresholds,C.state(g.net).autoTransferM||0);ctl.onchange=()=>{const r=C.configureAutoTransfers(g,+ctl.value);ui.toast(r.error||('自动换乘已设置'+(r.created?'，'+r.created+' 条通道已加入草案':r.removed?'，已移除 '+r.removed+' 条超出阈值的未建通道':r.skipped?'，'+r.skipped+' 条直连路径受用地限制，可手绘绕行':'，后续建站和移动时生效')),r.error?'bad':'good');ui.markUnsaved();ui.scheduleAutosave();ui.rerenderPage();};transfer.insertBefore(h('div',{class:'mg-auto-transfer'},field('自动连接距离',ctl),note('不同线路的车站在阈值内时，合法直连通道自动加入草案；工程和拆迁仍计费。关闭自动连接保留已建通道。')),transfer.children[1]);}
    return page;
  };
  const applyFix=UI.prototype.applyFix;
  UI.prototype.applyFix=function(fix){if(fix.op==='removeTransfer'){this.g().edit(n=>{n.community.transfers=n.community.transfers.filter(t=>t.id!==fix.id);});return;}return applyFix.call(this,fix);};
})(window.CM);
