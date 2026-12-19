'use strict';
(function(CM){
  const C=CM.Community,M=CM.Metro,UI=CM.UI,U=CM.U,h=U.h,netOf=g=>g.draft?g.draft.net:g.net;
  const note=t=>h('div',{class:'note'},t),button=(t,fn)=>h('button',{class:'btn sm',onclick:fn},t);
  const commit=(ui,fn)=>{const r=ui.g().edit(fn);if(r?.error)ui.toast(r.error,'warn');else{ui.markUnsaved();ui.rerenderPage();}return r;};
  const select=(options,value,label)=>h('select',{'aria-label':label},options.map(([v,t])=>h('option',{value:v,selected:String(v)===String(value)},t)));
  CM.Renderer.prototype.railDisplayH=function(h){return h<0?h*U.smooth(this.cam.under)*CM.RENDER_CONST.UNDER_DEPTH:h;};
  const stationBuild=UI.prototype.stationBuild;
  UI.prototype.stationBuild=function(id){
    const el=stationBuild.call(this,id),ui=this,net=netOf(this.g()),s=net.stations[id],lines=M.stationLines(net,id),box=h('section',{class:'mg-platform-settings'},h('h3',null,CM.icon('layers',16),'站台楼层与换乘'),note('地下 / 高架每层间距 7 m；站台重叠时可在交叠处上下换乘。地面仅一层。'));
    for(const lid of lines){const name=net.lines[lid].name,type=M.platType(s,lid),levels=h('div',{class:'seg-ctl',role:'group','aria-label':name+'站台楼层'});
      for(const deck of type==='surface'?[0]:[0,1,2,3]){const active=M.platDeck(s,lid)===deck,label=type==='surface'?'地面':(type==='underground'?'B':'L')+(deck+1);levels.append(h('button',{class:active?'on':'','aria-pressed':String(active),'data-deck':deck,onclick:()=>{if(!active)commit(ui,n=>C.setPlatformDeck(n,id,lid,deck));}},label));}
      box.append(h('div',{class:'mg-platform-level'},h('b',null,name),h('span',{class:'tiny muted'},M.deckName(s,lid)+' · 轨面 '+M.platElevation(s,lid)+' m'),levels));}
    if(lines.length>1||lines.some(l=>M.platDeck(s,l)>0))box.append(button('查看楼层剖面',()=>{ui.R.cam.view=1;ui.R.setUnder(true);ui.flyTo(s.x,s.y,Math.max(100,Math.min(180,ui.R.z)));ui.renderToolbar();}));
    const links=C.platformConnections(net).filter(l=>l.a.sid===id||l.b.sid===id);
    for(const link of links)box.append(h('div',{class:'mg-interchange-summary'},h('b',null,link.kind==='cross'?'同台换乘':'上下换乘'),h('span',null,(net.lines[link.a.lid]?.name||'')+' ↔ '+(net.lines[link.b.lid]?.name||'')),h('small',null,'站台间约 '+Math.round(link.minutes*60)+' 秒 · 另计候车')));
    if(lines.length>=2){const a=select(lines.map(l=>[l,net.lines[l].name]),lines[0],'同台线路一'),b=select(lines.map(l=>[l,net.lines[l].name]),lines[1],'同台线路二');box.append(h('h4',null,'双线同台换乘'),note('两线需同层且平行，设置后共用岛式站台，两侧各一条轨道。'),h('div',{class:'row'},a,b,button('设置同台换乘',()=>commit(ui,n=>C.sharePlatform(n,id,a.value,b.value)))));
      const groups=new Set(Object.values(s.plats||{}).map(p=>p.shared).filter(Boolean));for(const group of groups)box.append(button('解除同台换乘',()=>commit(ui,n=>C.unsharePlatform(n,id,group))));
    }else box.append(note('要设置同台换乘，先让另一条线路接入本站，并将两线站台方向设为平行。'));
    el.prepend(box);return el;
  };
  const platforms=CM.Renderer.platformsOf;
  CM.Renderer.platformsOf=function(net,s,lines){return C.state(net)?.enabled?M.platformLayout(net,s):platforms(net,s,lines);};
  C.platformLabelBounds=function(R,net){const bounds=new Map();if(!C.state(net)?.enabled)return bounds;M.withSegIndex([net],()=>{for(const s of Object.values(net.stations))for(const p of M.platformLayout(net,s)){const points=p.poly.map(v=>R.P(...v,R.railDisplayH(p.h))),b={x0:Math.min(...points.map(q=>q.x))-3,y0:Math.min(...points.map(q=>q.y))-3,x1:Math.max(...points.map(q=>q.x))+3,y1:Math.max(...points.map(q=>q.y))+3},old=bounds.get(s.id);bounds.set(s.id,old?{x0:Math.min(old.x0,b.x0),y0:Math.min(old.y0,b.y0),x1:Math.max(old.x1,b.x1),y1:Math.max(old.y1,b.y1)}:b);}});return bounds;};
  C.drawInterchangePlatforms=function(ctx,R){
    const g=R.game;if(!C.enabled(g)||R.z<14)return;const net=netOf(g),key=g.netVersion+':'+(g.draft?g.draft.ver:'live');
    if(!R._communityPlatforms?.physical||R._communityPlatforms.net!==net||R._communityPlatforms.key!==key){const entries=[];M.withSegIndex([net],()=>{for(const s of Object.values(net.stations))for(const p of M.platformLayout(net,s))entries.push({...p,z:p.h});});R._communityPlatforms={net,key,physical:true,entries,links:C.platformConnections(net)};}
    const dark=document.documentElement.dataset.theme==='dark',entries=R._communityPlatforms.entries.slice().sort((a,b)=>a.h-b.h||R.P(a.x,a.y,0).y-R.P(b.x,b.y,0).y),drawn=new Set();ctx.save();
    for(const p of entries){const s=net.stations[p.sid],id=p.shared?p.sid+'|'+p.shared:p.sid+'|'+p.lid;if(drawn.has(id))continue;drawn.add(id);const displayH=R.railDisplayH(p.h),poly=p.poly.map(q=>R.P(q[0],q[1],displayH));if(poly.every(q=>q.x<-40||q.x>R.w+40||q.y<-40||q.y>R.h+40))continue;
      if(R.tEase>.05)R.box3(ctx,p.poly,displayH-.012,displayH,dark?[52,68,87]:[163,178,190],dark?[70,89,106]:[242,243,236]);
      ctx.beginPath();poly.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.closePath();ctx.fillStyle=dark?'#34495b':'#f8f8ee';ctx.fill();ctx.strokeStyle=p.lid?CM.Accessibility.line(net.lines[p.lid]):'#768391';ctx.lineWidth=2;ctx.stroke();
      if(p.shared){const mate=entries.find(q=>q.sid===p.sid&&q.shared===p.shared&&q.lid!==p.lid);if(mate){ctx.strokeStyle=CM.Accessibility.line(net.lines[mate.lid]);ctx.beginPath();ctx.moveTo(poly[2].x,poly[2].y);ctx.lineTo(poly[3].x,poly[3].y);ctx.stroke();}}
    }
    for(const link of R._communityPlatforms.links)if(link.kind==='vertical'){
      const a=R.P(...link.anchor,R.railDisplayH(link.a.h)),b=R.P(...link.anchor,R.railDisplayH(link.b.h));ctx.strokeStyle=dark?'#e1bc71':'#b17f31';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.strokeStyle=dark?'#fff1d0':'#fff8e8';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(a.x-2,a.y);ctx.lineTo(b.x-2,b.y);ctx.moveTo(a.x+2,a.y);ctx.lineTo(b.x+2,b.y);ctx.stroke();
    }ctx.restore();
  };
  const overlay=UI.prototype.drawOverlay;UI.prototype.drawOverlay=function(ctx,R){overlay.call(this,ctx,R);C.drawInterchangePlatforms(ctx,R);};
  const pick=CM.Renderer.prototype.pickStation;
  CM.Renderer.prototype.pickStation=function(x,y){if(C.enabled(this.game)&&this._communityPlatforms?.physical){const entries=this._communityPlatforms.entries.slice().sort((a,b)=>b.h-a.h);for(const p of entries){const poly=p.poly.map(q=>this.P(q[0],q[1],this.railDisplayH(p.h)));let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++)if((poly[i].y>y)!==(poly[j].y>y)&&x<(poly[j].x-poly[i].x)*(y-poly[i].y)/(poly[j].y-poly[i].y)+poly[i].x)inside=!inside;if(inside)return p.sid;}}return pick.call(this,x,y);};
})(window.CM);
