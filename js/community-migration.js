'use strict';
// Read old community saves once; no physical yard systems exist in current play.
(function(CM){
  const C=CM.Community,M=CM.Metro,U=CM.U,CFG=CM.CFG;
  const removed=['depots','strictDepots','commercial','legacyCapacity','capacityInitialized','facilityMonth','monthYm'];
  C.cleanLegacyFleet=function(g){for(const t of g.fleet?.trains||[])delete t.homeLine;};
  function retiredArea(city,net,d,version){
    if(!Number.isFinite(d.x)||!Number.isFinite(d.y))return new Map();
    const parking=d.kind==='parking',length=d.layout===2?d.cars*20+(parking?160:360):d.cars*20+180,width=d.layout===2?(parking?90:220)+d.slots*(parking?7:8):d.slots*9+120;
    const cells=C.space(city,C.rect(d.x,d.y,length,width,d.angle),'surface',0,true).cells;
    let path=d.pts||[];const st=net.stations[d.station];
    if(version>=.4&&st&&net.lines[d.line]){
      const ca=Math.cos(d.angle||0),sa=Math.sin(d.angle||0),dir=d.gateEnd||Math.sign((st.x-d.x)*ca+(st.y-d.y)*sa)||1,world=(x,y)=>[d.x+(ca*x-sa*y)/CFG.CELL_M,d.y+(sa*x+ca*y)/CFG.CELL_M];
      const gate=d.layout===2?world(dir*length*.48,0):[d.x,d.y],end=M.stationRailPoint(net,st.id,d.line),angle=M.platformDir(net,st.id,d.line)||0,prev=path.length>2?path[path.length-2]:gate,sign=Math.sign((prev[0]-end[0])*Math.cos(angle)+(prev[1]-end[1])*Math.sin(angle))||1,half=M.platformHalf(st,d.line)/CFG.CELL_M,approach=[end[0]+Math.cos(angle)*sign*half,end[1]+Math.sin(angle)*sign*half];
      const ax=((approach[0]-d.x)*ca+(approach[1]-d.y)*sa)*CFG.CELL_M,ay=(-(approach[0]-d.x)*sa+(approach[1]-d.y)*ca)*CFG.CELL_M,bends=path.slice(1,-1),leadX=dir*(length/2+60),route=d.layout===2?[gate,world(leadX,0)]:[gate];
      if(bends.length)route.push(...bends);else if(d.layout===2&&ax*dir<length/2+60){const y=(Math.sign(ay)||1)*(width/2+80);route.push(world(leadX,y),world(U.clamp(ax,-length/2-80,length/2+80),y));}
      const ctrl=[...route,approach,end].filter((p,i,a)=>i===0||U.dist(...p,...a[i-1])>1e-7);ctrl.plat=true;path=M.geomFromControl(ctrl,'surface',city).pts;
    }
    for(const [c,f]of C.space(city,path,'surface',10).cells)cells.set(c,Math.max(cells.get(c)||0,f));
    return cells;
  }
  C.removeLegacyFacilities=function(g,payload){
    const state=C.state(g.net),old=state?.depots||[];if(!state)return;
    for(const key of removed)delete state[key];state.v=2;
    if(!old.length)return;
    // Release old occupied ground without undoing residents/jobs already cleared
    // in settled history, or freeing land needed by current metro infrastructure.
    const keep=new Map(),net=M.clone(g.net),ev=M.evaluate(net,M.empty(),g.city,g.clock.y);
    for(const d of ev.demolitions)keep.set(d.c,Math.min(1,(keep.get(d.c)||0)+d.frac));
    const retired=new Map(),version=parseFloat(payload?.meta?.communityVersion)||0;
    for(const d of old)for(const [c,f]of retiredArea(g.city,g.net,d,version))retired.set(c,Math.min(1,(retired.get(c)||0)+f));
    let changed=false;for(const [c,f]of retired){const before=g.city.taken[c],after=Math.min(before,Math.max(keep.get(c)||0,before-f));if(after<before-1e-8){g.city.taken[c]=after;g.city.dirty.add(c);changed=true;}}
    if(changed)g.city.version++;
  };
})(window.CM);
