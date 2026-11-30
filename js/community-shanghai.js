'use strict';
// Shanghai large-map adaptation. Runs before Traits.compile; generated source remains intact.
(function(CM){
 const small=CM.MAP_LIST.find(m=>m.id==='sh'),large=CM.MAP_LIST.find(m=>m.id==='sh2');if(!small||!large)return;
 const clone=x=>JSON.parse(JSON.stringify(x)),A=small.data,B=large.data,P=small.geo.proj,Q=large.geo.proj;
 const point=(x,y)=>[(P.lon0+x/P.kx-Q.lon0)*Q.kx,(Q.lat0-P.lat0+y/P.ky)*Q.ky];
 const project=o=>{if(o&&Number.isFinite(o.x)&&Number.isFinite(o.y))[o.x,o.y]=point(o.x,o.y);return o;};
 const regions={huangpu:['bund','renmin'],jingan:['jingansi','zhabei'],xuhui:['xujiahui'],pdriver:['lujiazui','huamu','sanlin'],hqcbd:['hongqiao_biz'],jinqiao:['jinqiao','zhangjiang'],beicai:['sanlin','huamu'],pudong:['zhoukang','chuansha'],minhang:['jiangchuan','pujiang'],jiading:['nanxiang','jiading'],dachang:['dachang','gucun']};
 const ids=id=>regions[id]||[id],weights=obj=>{const out={};for(const [k,v]of Object.entries(obj||{}))for(const id of ids(k))out[id]=v;return out;};
 B.eras=clone(A.eras).map(e=>{
  for(const key of ['grow','relocate'])if(e[key])for(const kind of ['pop','jobs'])if(e[key][kind])e[key][kind]=weights(e[key][kind]);
  e.corridors=(e.corridors||[]).flatMap(c=>ids(c.a).flatMap(a=>ids(c.b).map(b=>({...c,a,b}))));
  // New stage goals use network connectivity; the existing h1–h7 task definitions are untouched.
  for(const g of e.goals||[]){g.id='sh2-'+g.id;for(const a of g.anchors||[])project(a);}
  if(e.id==='sh-e4'){
   e.grow.pop.songjiang=1.3;e.grow.pop.jiuting=1.3;e.grow.jobs.songjiang=1.3;
   e.corridors.push({a:'songjiang',b:'xujiahui',f:1.15},{a:'nanxiang',b:'hongqiao_biz',f:1.15});
  }
  return e;
 });
 B.stages=clone(A.stages);B.stageLast=A.stageLast;B.riverName=A.riverName;B.seaName=A.seaName;B.hsrYear=A.hsrYear;
 // Match names explicitly, preserving existing large-map IDs used by saves and tasks.
 const aliases={'上海站':'上海火车站','虹桥站':'虹桥火车站','虹桥机场':'虹桥国际机场','浦东机场（川沙接驳）':'浦东国际机场'};
 const canon=n=>String(n||'').replace(/国际|火车|（.*?）/g,'');
 const match=(n,list,key)=>list.find(o=>o[key]===(aliases[n]||n))||list.find(o=>canon(o[key])===canon(aliases[n]||n));
 const lmMap={};
 for(const lm of A.landmarks||[]){
  const target=match(lm.name,B.landmarks,'name'),copy=project(clone(lm));
  if(target){lmMap[lm.id]=target.id;Object.assign(target,copy,{id:target.id});}
  else {lmMap[lm.id]='base_'+lm.id;B.landmarks.push({...copy,id:lmMap[lm.id]});}
 }
 const population=(cfg,y)=>CM.U.interp(cfg.growth.popCurve,y),ratio=y=>population(large.cfg,y)/population(small.cfg,y);
 // Equivalent POIs often have different labels. Match by explicit identity, not type or proximity.
 const facilityAliases={
  '上海迪士尼乐园':'上海迪士尼','上海交通大学（徐汇）':'上海交通大学',
  '陆家嘴金融贸易区':'陆家嘴商务区','南京东路':'南京东路商圈','淮海中路':'淮海路商圈',
  '五角场':'五角场商圈','张江高科技园区':'张江科学城','2010 年上海世博会':'世博园区',
  '上海新国际博览中心':'新国际博览中心','中国馆（中华艺术宫）':'中华艺术宫','豫园':'豫园·城隍庙'
 };
 B.originalFacilityMap={};
 const matched=new Set();
 const outside=at=>at&&(at[0]<0||at[1]<0||at[0]>=large.cfg.W||at[1]>=large.cfg.H);
 for(const f of A.facilities||[]){
  const nameKey=facilityAliases[f.n]||f.n;
  const candidates=B.facilities.filter(q=>!matched.has(q.id));
  let target=candidates.find(q=>q.id===f.id||q.n===(aliases[nameKey]||nameKey));
  if(!target&&!/[（(]/.test(f.n))target=match(nameKey,candidates,'n');
  if(!target){target={id:B.facilities.some(q=>q.id===f.id)?'base_'+f.id:f.id,n:f.n};B.facilities.push(target);}
  const src=clone(f),name=target.n,id=target.id;B.originalFacilityMap[f.id]=id;
  matched.add(id);
  if(src.at)src.at=point(...src.at);
  if(src.lm)src.lm=lmMap[src.lm];
  if(src.rw)src.rw=src.rw.map(p=>point(...p));
  // The large map contains the airport itself, never inherit the small map's external portal.
  if(src.t==='air'){
   if(target.lm){src.lm=target.lm;delete src.at;}
   else {delete src.lm;src.at=clone(target.at);}
   delete src.ext;delete src.gate;
   src.pax=f.pax.map(([y,v])=>[y,+(v*ratio(y)).toFixed(4)]);
   if(f.id==='sh_pvgair'){src.y0=[1999,9];src.note='图内完整机场；市内接驳需求按原版口径及大图人口比例估算，不等同机场总吞吐量。';}
  }
  const landmark=src.lm && B.landmarks.find(l=>l.id===src.lm);
  const at=src.at || (landmark&&[landmark.x,landmark.y]);
  if(outside(at)){
   const [x,y]=at, dir=x<0?'W':x>=large.cfg.W?'E':y<0?'N':'S';
   const tx=CM.U.clamp(x,1.5,large.cfg.W-1.5),ty=CM.U.clamp(y,1.5,large.cfg.H-1.5);
   src.at=[tx,ty];src.ext=[dir,Math.max(.1,Math.round(CM.U.dist(x,y,tx,ty)*CM.CFG.CELL_M/100)/10)];
   if(src.y0==null&&landmark)src.y0=landmark.year;
   delete src.lm;
  }
  for(const key of Object.keys(target))delete target[key];Object.assign(target,src,{id,n:name});
 }
 // Calibrate the airport landmark too, including two Hongqiao runways.
 const hq=match('虹桥机场',B.facilities,'n');if(hq?.lm){const lm=B.landmarks.find(l=>l.id===hq.lm),orig=A.facilities.find(f=>f.id==='sh_hqair');if(lm&&orig?.at)[lm.x,lm.y]=point(...orig.at);}
 B.airport={...clone(A.airport),name:'虹桥国际机场'};
 if(B.airport.runway)B.airport.runway=B.airport.runway.map(p=>point(...p));
 B.runways=(A.runways||[]).map(r=>({...clone(r),a:point(...r.a),b:point(...r.b)}));
 // Different geometry remains, but named roads and crossings follow the same chronology.
 B.roadYears={...B.roadYears,...clone(A.roadYears)};
 for(const [name,year]of Object.entries(A.roadYears))if(/桥|隧道/.test(name))B.bridgeYears[name]=year;
 B.bridgeDefaultYear=A.bridgeDefaultYear;
 B.traits=clone(A.traits);
 for(const t of B.traits){
  if(t.region)t.region=ids(t.region).length===1?ids(t.region)[0]:ids(t.region);
  if(t.guards)t.guards=t.guards.map(g=>typeof g==='string'?lmMap[g]:{...g,lm:lmMap[g.lm]});
  if(t.foresight){t.foresight.id='sh2-'+t.foresight.id;t.foresight.at=lmMap[t.foresight.at];t.foresight.region=ids(t.foresight.region);}
  if(t.replan)t.replan=t.replan.flatMap(r=>ids(r.region).map(region=>({...r,region})));
 }
 // Keep old event indices: append new events and merge same-date equivalent entries in place.
 for(const src of A.events||[]){
  if(src.y===1990&&src.m===1)continue;
  let e=B.events.find(e=>e.y===src.y&&e.m===src.m&&(e.title===src.title||canon(e.title)===canon(src.title)));
  const copy=clone(src);
  if(copy.fx?.grow)copy.fx.grow.region=[].concat(copy.fx.grow.region).flatMap(ids);
  if(copy.task?.fac)copy.task.fac=B.originalFacilityMap[copy.task.fac];
  if(e)Object.assign(e,copy);else B.events.push(copy);
 }
 // Align construction and operating parameters; scale the city's financial capacity by population.
 large.econ=clone(small.econ);
 for(const key of ['cost','economy','macro'])large.cfg[key]=clone(small.cfg[key]);
 const scale=ratio(1990);large.cfg.economy.startFunds*=scale;large.cfg.economy.debtLimit*=scale;
 large.cfg.economy.grantBase=small.cfg.economy.grantBase.map(([y,v])=>[y,Math.round(v*ratio(y))]);
 large.cfg.macro.gdp0*=scale;large.cfg.macro.area='上海大图：中心城区、浦东与嘉定、松江、闵行等外围镇街';
 large.cfg.growth.jobsRatio=clone(small.cfg.growth.jobsRatio);
 B.scenarioRevision=4;large.mapVersion=4;
 large.migrate=function(payload,from=payload.meta.mapVersion||1){payload.mapUpgrade={from,to:4,displayOnly:true,scenarioOnly:true,note:'上海大图已同步新版设施与出行参数，保留原线网、车辆和历史账目'};};
 large.features[0]=['map','60 × 48 km 大图','2880 km² 边界范围，保留外围镇街并接入上海城市发展阶段'];
 large.features[3]=['chart','城市发展与经营','世博筹备、车牌拍卖、工业转型与分阶段增长'];
})(window.CM);
