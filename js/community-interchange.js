'use strict';
// Physical platform decks, vertical circulation and explicit shared islands.
(function(CM){
  const C=CM.Community,M=CM.Metro,U=CM.U,CFG=CM.CFG;
  const gap=(a,b)=>{const d=Math.abs(a-b)%Math.PI;return Math.min(d,Math.PI-d);};
  C.interchangeGroups=function(net){
    const groups=new Map(),parent=new Map(),find=id=>{let p=parent.get(id)||id;if(p!==id)p=find(p);parent.set(id,p);return p;};
    M.withSegIndex([net],()=>{for(const t of C.transfers(net)){const a=net.stations[t.a],b=net.stations[t.b];if(!a||!b||C.pathLength(t.pts)>C.MANUAL_TRANSFER_M+.001||M.stationLines(net,a.id).some(l=>M.stationLines(net,b.id).includes(l)))continue;parent.set(find(b.id),find(a.id));}});
    for(const id of parent.keys()){const key=find(id);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(id);}for(const [key,ids]of groups)groups.set(key,M.sortIds(ids));return groups;
  };
  C.syncInterchangeNames=function(net,old){
    if(!C.state(net)?.enabled)return;
    for(const members of C.interchangeGroups(net).values()){
      const order=M.sortIds(members).sort((a,b)=>Number(!net.stations[a].built)-Number(!net.stations[b].built)||Number(!(old?.stations[a]))-Number(!(old?.stations[b]))||Number(net.stations[a].name===net.stations[a].autoName)-Number(net.stations[b].name===net.stations[b].autoName)),anchor=net.stations[order[0]];
      for(const id of order.slice(1)){const s=net.stations[id];if(!s.autoName||s.name!==s.autoName||s.portal)continue;const lines=M.stationLines(net,id);if(members.some(other=>other!==id&&net.stations[other].name===anchor.name&&M.stationLines(net,other).some(l=>lines.includes(l))))continue;s.name=s.autoName=anchor.name;s.nameFrom=anchor.id;}
    }
  };
  C.mapNameGroups=function(net){const result=new Map();for(const members of C.interchangeGroups(net).values()){const byName=new Map();for(const id of members){const name=net.stations[id].name;if(!byName.has(name))byName.set(name,[]);byName.get(name).push(id);}for(const ids of byName.values())for(const id of ids)result.set(id,ids);}return result;};
  C.platformLabelRows=function(net,ids){const rows=[],seen=new Set();for(const id of ids)for(const p of M.platformLayout(net,net.stations[id])){const key=p.shared?id+'|'+p.shared:id+'|'+p.lid;if(seen.has(key))continue;seen.add(key);const lines=p.shared?M.stationLines(net,id).filter(l=>net.stations[id].plats?.[l]?.shared===p.shared):[p.lid];rows.push(lines.map(l=>net.lines[l]?.name||'').join(' / ')+' · '+M.deckName(net.stations[id],p.lid)+(p.shared?' · 同台':''));}return rows;};
  M.platDeck=(s,l)=>Math.max(0,Math.min(3,Math.round(s?.plats?.[l]?.deck||0)));
  M.platElevation=(s,l)=>CFG.metro.levelM[M.platType(s,l)]+(M.platType(s,l)==='underground'?-7:M.platType(s,l)==='elevated'?7:0)*M.platDeck(s,l);
  M.platH=(s,l)=>M.typeH(M.platType(s,l))+(M.platType(s,l)==='underground'?-.05:M.platType(s,l)==='elevated'?.05:0)*M.platDeck(s,l);
  M.deckName=(s,l)=>M.platType(s,l)==='underground'?'地下 B'+(M.platDeck(s,l)+1):M.platType(s,l)==='elevated'?'高架 L'+(M.platDeck(s,l)+1):'地面';
  M.platformLayout=function(net,s){
    const groups=[],lines=M.stationLines(net,s.id);
    for(const lid of lines.length?lines:[null]){
      const t=M.platType(s,lid),a=M.platformDir(net,s.id,lid)||0,deck=M.platDeck(s,lid),shared=s.plats?.[lid]?.shared||null;
      let gr=groups.find(g=>g.t===t&&g.deck===deck&&g.shared===shared&&gap(g.a,a)<.21);
      if(!gr)groups.push(gr={t,a,deck,shared,lines:[]});gr.lines.push(lid);
    }
    const out=[];for(const [gi,g]of groups.entries())for(const [i,lid]of g.lines.entries()){
      const off=(i-(g.lines.length-1)/2)*(g.shared ? .08 : ({underground:.14,surface:.17,elevated:.21}[g.t]));
      const trackX=s.x-Math.sin(g.a)*off,trackY=s.y+Math.cos(g.a)*off,x=g.shared?s.x:trackX,y=g.shared?s.y:trackY;
      out.push({sid:s.id,lid,t:g.t,a:g.a,deck:g.deck,shared:g.shared,off,x,y,trackX,trackY,h:M.platH(s,lid),elevation:M.platElevation(s,lid),lead:i===0,first:gi===0&&i===0,cars:M.platformCars(s,lid),half:M.platformHalf(s,lid),poly:C.rect(x,y,M.platformHalf(s,lid)*2,g.shared?16:18,g.a)});
    }return out;
  };
  M.platformOf=(net,sid,lid)=>net.stations[sid]&&M.platformLayout(net,net.stations[sid]).find(p=>p.lid===lid);
  M.stationRailPoint=function(net,sid,lid){const s=net.stations[sid],p=s.plats&&M.platformOf(net,sid,lid);return p?[p.trackX,p.trackY]:[s.x,s.y];};
  M.segmentLevels=function(net,seg){const a=net.stations[seg.a],b=net.stations[seg.b],aM=M.platElevation(a,seg.line),bM=M.platElevation(b,seg.line),same=M.platType(a,seg.line)===seg.type&&M.platType(b,seg.line)===seg.type&&aM===bM;return {aM,bM,sM:same?aM:CFG.metro.levelM[seg.type],a:M.platH(a,seg.line),b:M.platH(b,seg.line),s:same?M.platH(a,seg.line):M.typeH(seg.type)};};
  C.platformIntersection=function(a,b){
    let out=a.map(p=>p.slice());const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
    for(let i=0;i<b.length&&out.length;i++){const A=b[i],B=b[(i+1)%b.length],input=out;out=[];for(let j=0;j<input.length;j++){const p=input[j],q=input[(j+1)%input.length],cp=cross(A,B,p),cq=cross(A,B,q),pin=cp>=-1e-8,qin=cq>=-1e-8;if(pin)out.push(p);if(pin!==qin){const t=cp/(cp-cq);out.push([U.lerp(p[0],q[0],t),U.lerp(p[1],q[1],t)]);}}}
    if(out.length<3)return null;let area=0;for(let i=0;i<out.length;i++)area+=out[i][0]*out[(i+1)%out.length][1]-out[(i+1)%out.length][0]*out[i][1];
    return Math.abs(area)<1e-7?null:{poly:out,anchor:[out.reduce((s,p)=>s+p[0],0)/out.length,out.reduce((s,p)=>s+p[1],0)/out.length]};
  };
  C.verticalInfo=function(net,t){
    const a=M.platformOf(net,t.a,t.aLine),b=M.platformOf(net,t.b,t.bLine);if(!a||!b||Math.abs(a.elevation-b.elevation)<3)return null;
    const hit=C.platformIntersection(a.poly,b.poly);if(!hit)return null;
    const horizontal=(U.dist(a.x,a.y,...hit.anchor)+U.dist(b.x,b.y,...hit.anchor))*CFG.CELL_M;
    return {a,b,anchor:hit.anchor,horizontal,rise:Math.abs(a.elevation-b.elevation),minutes:horizontal/CFG.walk.mPerMin+Math.abs(a.elevation-b.elevation)/30+.2};
  };
  C.bestVertical=function(net,a,b){let best=null;for(const A of M.platformLayout(net,net.stations[a]))for(const B of M.platformLayout(net,net.stations[b])){if(A.lid===B.lid)continue;const t={a,b,aLine:A.lid,bLine:B.lid},v=C.verticalInfo(net,t);if(v&&(!best||v.minutes<best.minutes))best={...t,...v};}return best;};
  C.platformPairKey=(a,b)=>[a.sid+'|'+a.lid,b.sid+'|'+b.lid].sort().join('~');
  C.platformConnections=function(net){
    const out=[],seen=new Set(),put=(a,b,kind,v)=>{const key=C.platformPairKey(a,b);if(!seen.has(key)){seen.add(key);out.push({a,b,kind,key,...v});}};
    for(const s of Object.values(net.stations)){const ps=M.platformLayout(net,s);for(let i=0;i<ps.length;i++)for(let j=i+1;j<ps.length;j++){const a=ps[i],b=ps[j];if(a.shared&&a.shared===b.shared&&a.elevation===b.elevation&&gap(a.a,b.a)<.21)put(a,b,'cross',{minutes:Math.max(.2,20/CFG.walk.mPerMin),anchor:[s.x,s.y]});else{const v=C.verticalInfo(net,{a:s.id,b:s.id,aLine:a.lid,bLine:b.lid});if(v)put(a,b,'vertical',v);}}}
    for(const t of C.transfers(net))if(t.kind==='vertical'){const v=C.verticalInfo(net,t);if(v)put(v.a,v.b,'vertical',v);}
    return out;
  };
  C.setPlatformDeck=function(net,sid,lid,deck){const s=net.stations[sid];if(!s||!M.stationLines(net,sid).includes(lid))return{error:'线路不经过本站'};if(M.platType(s,lid)==='surface'&&+deck!==0)return{error:'地面站台只有一层；请先选择地下或高架'};const shared=s.plats?.[lid]?.shared;if(shared)C.unsharePlatform(net,sid,shared);s.plats={...s.plats,[lid]:{cars:s.plats?.[lid]?.cars,deck:Math.max(0,Math.min(3,+deck||0))}};delete s.platformMergeIssue;return{ok:true};};
  C.sharePlatform=function(net,sid,a,b){
    const s=net.stations[sid],A=M.platformOf(net,sid,a),B=M.platformOf(net,sid,b);if(!A||!B||a===b)return{error:'请选择本站的两条不同线路'};
    if(A.t!==B.t||A.elevation!==B.elevation)return{error:'同台换乘需要两线位于同一层，请先调整站台楼层'};
    if(gap(A.a,B.a)>.21)return{error:'两线站台方向需平行（夹角不超过 12°），交叉站台请使用上下换乘'};
    if(A.cars!==B.cars||A.half!==B.half)return{error:'请先把两条线路的站台调成相同长度'};
    const group='island:'+M.sortIds([a,b]).join(':');
    if([a,b].some(l=>s.plats?.[l]?.shared&&s.plats[l].shared!==group))return{error:'所选线路已有同台组，请先解除后再重组'};
    s.plats={...s.plats};for(const lid of [a,b]){s.plats[lid]={...s.plats[lid],deck:M.platDeck(s,lid),shared:group,auto:false};M.setPlatformDir(net,sid,lid,A.a);}return{ok:true};
  };
  C.unsharePlatform=function(net,sid,group){for(const p of Object.values(net.stations[sid]?.plats||{}))if(p.shared===group)delete p.shared;};
  C.syncPlatformKeys=function(net){
    for(const seg of Object.values(net.segments)){const A=net.stations[seg.a],B=net.stations[seg.b];if(!A||!B)continue;const p=M.stationRailPoint(net,A.id,seg.line),q=M.stationRailPoint(net,B.id,seg.line),lv=M.segmentLevels(net,seg),base=CFG.metro.levelM[seg.type];
      if(lv.aM!==base||lv.bM!==base||p[0]!==A.x||p[1]!==A.y||q[0]!==B.x||q[1]!==B.y){seg.platformKey=[lv.aM,lv.bM,p[0]-A.x,p[1]-A.y,q[0]-B.x,q[1]-B.y].map(v=>v.toFixed(4)).join(',');}else delete seg.platformKey;
    }
  };
  C.preparePlatformLayout=function(net,old){
    if(!C.state(net)?.enabled)return;
    M.withSegIndex([net,old],()=>{
      const all=Object.values(net.stations);
      for(const s of all){const lines=M.stationLines(net,s.id),before=old.stations[s.id],oldLines=before?M.stationLines(old,s.id):[];
        if(lines.length>1&&lines.some(l=>!oldLines.includes(l))){s.plats={...s.plats};for(const l of lines)if(!s.plats[l])s.plats[l]={deck:0,auto:true};}
        for(const lid of lines){const p=s.plats?.[lid];if(p&&!p.auto)continue;if(before&&oldLines.includes(lid)&&s.x===before.x&&s.y===before.y)continue;if(M.platType(s,lid)==='surface')continue;
          const near=all.filter(o=>Math.abs(o.x-s.x)<2&&Math.abs(o.y-s.y)<2&&(o.id===s.id||C.state(net).autoTransferM>0&&!M.stationLines(net,o.id).includes(lid)));
          for(let attempt=0;attempt<4;attempt++){const A=M.platformOf(net,s.id,lid);if(!A)break;let clash=false;for(const o of near)for(const B of M.platformLayout(net,o)){if(B.sid===A.sid&&B.lid===A.lid||A.elevation!==B.elevation||A.shared&&A.shared===B.shared)continue;if(C.platformIntersection(A.poly,B.poly))clash=true;}
            if(!clash)break;const deck=M.platDeck(s,lid);if(deck>=3)break;s.plats={...s.plats,[lid]:{...s.plats?.[lid],deck:deck+1,auto:true}};
          }
        }
      }
    });C.syncPlatformKeys(net);
  };
  const sync=C.syncAutoTransfers;
  C.syncAutoTransfers=function(net,old,city,all){
    C.preparePlatformLayout(net,old);const result=sync(net,old,city,all),state=C.state(net);
    if(state?.enabled&&state.autoTransferM>0)M.withSegIndex([net,old],()=>{const stations=Object.values(net.stations),exclude=new Set(state.autoTransferExcluded||[]);for(let i=0;i<stations.length;i++)for(let j=i+1;j<stations.length;j++){
      const a=stations[i],b=stations[j],oa=old.stations[a.id],ob=old.stations[b.id];if(Math.abs(a.x-b.x)>2||Math.abs(a.y-b.y)>2||!all&&oa&&ob&&a.x===oa.x&&a.y===oa.y&&b.x===ob.x&&b.y===ob.y&&JSON.stringify(a.plats)===JSON.stringify(oa.plats)&&JSON.stringify(b.plats)===JSON.stringify(ob.plats))continue;
      if(exclude.has(C.transferPair(a.id,b.id))||M.linkBetween(net,a.id,b.id)||M.stationLines(net,a.id).some(l=>M.stationLines(net,b.id).includes(l)))continue;
      if(C.bestVertical(net,a.id,b.id)){const r=C.newTransfer(net,a.id,b.id,'underground',[],true);if(r.ok){net.links[r.id].auto=true;result.created++;}}
    }});C.syncPlatformKeys(net);C.syncInterchangeNames(net,old);return result;
  };
  const transfer=C.newTransfer;
  C.newTransfer=function(net,a,b,type,bends,automatic){const r=transfer(net,a,b,type,bends,automatic);if(r.ok&&!(bends?.length)){const v=C.bestVertical(net,a,b);if(v){const t=net.links[r.id];Object.assign(t,{kind:'vertical',aLine:v.a.lid,bLine:v.b.lid,anchor:v.anchor});}}return r;};
  C.transferTime=function(net,t){
    if(t.kind==='vertical')return C.verticalInfo(net,t)?.minutes??Infinity;
    const passage=CFG.metro.levelM[t.type],riseAt=(sid,lid)=>{const s=net.stations[sid];if(!s)return Infinity;const lines=lid&&M.stationLines(net,sid).includes(lid)?[lid]:M.stationLines(net,sid);return lines.length?Math.min(...lines.map(l=>Math.abs(M.platElevation(s,l)-passage))):Math.abs(M.platElevation(s)-passage);};
    const rise=riseAt(t.a,t.aLine)+riseAt(t.b,t.bLine);
    return C.pathLength(t.pts)/CFG.link.speed[t.w==='wide'?'wide':'std']+rise/30+(rise>.1?.2:0);
  };
  C.decorateAccess=function(model,compiled,acc){
    const valid=compiled.links||[],keys=new Set(valid.flatMap(t=>[t.sa+'|'+t.sb,t.sb+'|'+t.sa]));
    acc.transfers=acc.transfers.filter(t=>!keys.has(compiled.stations[t.a].id+'|'+compiled.stations[t.b].id));
    for (const [i, t] of valid.entries()) {
      if (!compiled.serviced[t.a] || !compiled.serviced[t.b]) continue;
      for (const [a,b] of [[t.a,t.b],[t.b,t.a]]) acc.transfers.push({ a,b,m:t.t*CFG.walk.mPerMin,distanceM:t.lenM,rise:t.rise,minutes:t.t,
        inside:true,kind:t.kind,id:t.id,directOnly:t.kind==='vertical',link:i });
    }
    return acc;
  };
  C.passageDaily=function(model,a,b){
    const net=model.net,key=(a<b?a+':'+b:b+':'+a),snapshot=model.results||model.ctxs;let cache=model._communityPassageDaily;
    if(cache?.net!==net||cache.snapshot!==snapshot){cache=model._communityPassageDaily={net,snapshot,flows:new Map()};const edges=[];for(let e=0;e<net.nE;e++)if(net.eType[e]===3&&net.eInside[e])edges.push(e);
      for(const e of edges){const from=net.eFrom[e],to=net.eTo[e],pair=from<to?from+':'+to:to+':'+from;let total=0;for(const dt of ['wd','we']){const per=model.resultsFor(dt).per;for(let p=0;p<per.length;p++)total+=(per[p].load[e]||0)*model.pHours[p]*(p===3?.9:1)*CFG.trips.weekWeights[dt];}cache.flows.set(pair,(cache.flows.get(pair)||0)+total);}}
    return cache.flows.get(key)||0;
  };
  C.passagePeak = function(model, index) {
    const net=model.net, cap=net.C.links?.[index]?.cap, edges=net.linkEdges?.[index];
    if (!cap || !edges?.length) return 0;
    let peak=0;
    for (const day of ['wd','we']) for (const period of model.resultsFor(day).per) {
      peak=Math.max(peak, edges.reduce((sum,e)=>sum+(period.load[e]||0),0));
    }
    return peak/cap;
  };
  C.stationPairExempt=function(net,a,b){if(M.stationLines(net,a).some(l=>M.stationLines(net,b).includes(l)))return false;return (C.transfers(net)).some(t=>t.kind==='vertical'&&((t.a===a&&t.b===b)||(t.b===a&&t.a===b))&&C.verticalInfo(net,t));};
  C.buildPlatformEdges=function(compiled,platBase,push,E){
    const extra=compiled.routes.map(()=>[]),kinds=[],keys=[];
    if(C.state(compiled.net)?.enabled)for(const link of C.platformConnections(compiled.net))for(const [a,b]of [[link.a,link.b],[link.b,link.a]]){
      for(let i=0;i<compiled.routes.length;i++){const src=compiled.routes[i],k=src.stIds.indexOf(a.sid);if(src.lineId!==a.lid||k<0)continue;
        for(let j=0;j<compiled.routes.length;j++){const dst=compiled.routes[j],q=dst.stIds.indexOf(b.sid);if(dst.lineId!==b.lid||q<0)continue;const e=push(platBase[i]+k,platBase[j]+q,0,j,q,0,compiled.sIndex.get(b.sid),0,link.minutes,0);extra[j].push(e);kinds[e]=link.kind==='cross'?2:1;keys[e]=JSON.stringify([src.lineId,src.svc||'',src.stIds,k,dst.lineId,dst.svc||'',dst.stIds,q,kinds[e]]);}
      }
    }return {extra,kinds,keys};
  };
  const compile=M.compile;
  M.compile=function(net,city){
    if(C.state(net)?.enabled)C.syncPlatformKeys(net);
    const compiled=compile(net,city);
    compiled.links=[];
    for (const t of C.transfers(net)) {
      const a=compiled.sIndex.get(t.a), b=compiled.sIndex.get(t.b);
      if (a===undefined || b===undefined) continue;
      const vertical=t.kind==='vertical'?C.verticalInfo(net,t):null;
      const minutes=C.transferTime(net,t);
      if (!Number.isFinite(minutes)) continue;
      const w=t.w==='wide'?'wide':'std';
      compiled.links.push({id:t.id,a,b,sa:t.a,sb:t.b,kind:t.kind||'passage',w,t:minutes,
        lenM:vertical?.horizontal ?? C.pathLength(t.pts),rise:vertical?.rise||0,cap:CFG.link.cap[w]});
    }
    return compiled;
  };
  const oldEval=C.evaluateNet;
  C.evaluatePlatforms=function(net,old,city,year,ev){
    if(!C.state(net)?.enabled)return;const pi=U.priceIndex(year,CFG.cost.inflation,CFG.econBase||1990),changed=s=>{const o=old.stations[s.id];return !o||s.x!==o.x||s.y!==o.y||s.type!==o.type||M.platformHalf(s)!==M.platformHalf(o)||JSON.stringify(s.plats)!==JSON.stringify(o.plats)||JSON.stringify(s.pd)!==JSON.stringify(o.pd)||M.stationLines(net,s.id).join()!==M.stationLines(old,s.id).join();};
    const ps=[],changedPlatforms=new Set();for(const s of Object.values(net.stations)){const rows=M.platformLayout(net,s);ps.push(...rows);if(s.platformMergeIssue)C.conflict(ev,s.name+'：贯通前站台楼层不一致，请重新选择楼层',s.x,s.y,{kind:'station',ref:s.id});
      if(!changed(s))continue;const previous=old.stations[s.id],oldFloors=new Set(previous?M.stationLines(old,s.id).map(l=>M.platType(previous,l)+':'+M.platDeck(previous,l)):[]),floors=new Set(),shared=new Set();
      const oldRows=previous?M.platformLayout(old,previous):[];
      for(const p of rows){
        const prior=oldRows.find(q=>q.lid===p.lid);
        if(!prior||prior.half!==p.half||prior.elevation!==p.elevation||prior.x!==p.x||prior.y!==p.y||gap(prior.a,p.a)>.0001||prior.shared!==p.shared)changedPlatforms.add(p);
        const key=p.t+':'+p.deck;if(p.deck>0&&!oldFloors.has(key)&&!floors.has(key)){floors.add(key);C.item(ev,'construction',s.name+' · '+M.deckName(s,p.lid)+'新增站台层',M.stationCost(p.t,s.size,year)*.55,s.id);ev.changes.mod.push(s.name+'新增 '+M.deckName(s,p.lid));}
        if(p.shared&&!shared.has(p.shared)&&!Object.values(previous?.plats||{}).some(x=>x.shared===p.shared)){shared.add(p.shared);C.item(ev,'construction',s.name+' · 双线同台站台与导向改建',M.stationCost(p.t,s.size,year)*.15,s.id);ev.changes.mod.push(s.name+'设置同台换乘');}
      }
    }
    const reported=new Set();for(let i=0;i<ps.length;i++)for(let j=i+1;j<ps.length;j++){const a=ps[i],b=ps[j],A=net.stations[a.sid],B=net.stations[b.sid];if(!changedPlatforms.has(a)&&!changedPlatforms.has(b)||Math.abs(a.x-b.x)>2||Math.abs(a.y-b.y)>2||Math.abs(a.elevation-b.elevation)>=3||a.shared&&a.shared===b.shared&&a.sid===b.sid)continue;if(!C.platformIntersection(a.poly,b.poly))continue;const key=C.platformPairKey(a,b);if(reported.has(key))continue;reported.add(key);C.conflict(ev,A.name+' / '+B.name+'站台同层重叠，请将其中一线改为上下层；平行双线可设置同台换乘',a.x,a.y,{kind:'station',ref:a.sid});}
    for(const t of C.transfers(net))if(t.kind==='vertical'){const v=C.verticalInfo(net,t);if(!v){C.conflict(ev,'竖向换乘需要站台平面重叠且高程不同，请调整楼层或改建普通通道',net.stations[t.a]?.x,net.stations[t.a]?.y,{kind:'transfer',ref:t.id});continue;}const before=M.links(old)[t.id],updated={...t,anchor:v.anchor};t.anchor=v.anchor;t.length=v.horizontal;if(before&&JSON.stringify(before)===JSON.stringify(updated))continue;C.item(ev,'construction','竖向换乘楼梯 / 扶梯 · 高差 '+v.rise+' m',C.verticalConstructionCost(v.rise,v.horizontal,year),t.id);const shaftType=(v.a.elevation>v.b.elevation?v.a:v.b).t,shaft=C.space(city,C.rect(...v.anchor,8,8,0),shaftType,0,true);for(const issue of shaft.issues)C.conflict(ev,'竖向换乘井：'+issue.msg,issue.x,issue.y,{kind:'transfer',ref:t.id});if(shaft.demolition)C.item(ev,'demolition','竖向换乘井 · 用地与拆迁',shaft.demolition*pi,t.id);ev.changes[before?'mod':'add'].push('竖向换乘 '+net.stations[t.a].name+'—'+net.stations[t.b].name);}
  };
  C.evaluateNet=function(net,old,city,year,ev){oldEval(net,old,city,year,ev);C.evaluatePlatforms(net,old,city,year,ev);};
})(window.CM);
