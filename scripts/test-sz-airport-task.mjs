import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),copy=v=>JSON.parse(JSON.stringify(v));
const c={console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout,navigator:{hardwareConcurrency:4},matchMedia:()=>({matches:false}),localStorage:{getItem:()=>null,setItem(){},removeItem(){}}};c.window=c;vm.createContext(c);
for(const[,src]of(await readFile(new URL('index.html',root),'utf8')).matchAll(/<script src="([^"]+)"/g)){vm.runInContext(await readFile(new URL(src,root),'utf8'),c,{filename:src});if(src==='js/save.js')break;}
const C=c.CM,M=C.Metro,T=C.Tasks;C.useMap('sz');
const city=new C.City();city.generate(20000101,2006);
const g={mapId:'sz',city,clock:{y:2006,m:3},year:()=>2006+2/12,econ:{fare:{mode:'flat',flat:2}},model:{trafficReady:()=>true,facIndex:()=>-1,facStats:()=>null}};
const definition=C.DATA.histTasks.find(t=>t.id==='sz4'),fresh=copy(T.withPlan(g,definition));
Object.assign(fresh,{kind:'hist',status:'active'});T.prepare(fresh,g);
assert.deepEqual(copy(fresh.anchors.map(a=>a.name)),['机场东','宝安中心']);
assert.equal(fresh.parts.find(p=>p.type==='facShare').target,.1);
for(const a of fresh.anchors)assert.equal(M.checkSite(city,a.x,a.y,'underground').ok,true,a.name+' must be buildable when issued');
// Real map geometry and compiled line: no station at sea is needed for the core objective.
const net=M.empty(),line=M.newLine(net),ids=fresh.anchors.map(a=>M.addStation(net,a.x,a.y,{size:'M',type:'underground',platformCars:6},city));
M.addSegment(net,line,ids[0],ids[1],[],'underground');g.net=net;g.compiled=M.compile(net,city);g.model.net={C:g.compiled,acc:{transfers:[]}};
const tasks=new T(),ev=tasks.evaluate(fresh,g);assert.equal(ev.coreOk,true);assert.equal(ev.ok,false);
assert.ok(ev.parts.some(p=>p.kind==='ops'&&!p.ok));
// Saved in-progress task: preserve accounting, fare baseline, extended deadline and reward.
const P=C.GEO.proj,q={name:'前海湾',x:+((113.8928-P.lon0)*P.kx).toFixed(2),y:+((P.lat0-22.5403)*P.ky).toFixed(2),r:3};
const old=copy(fresh);delete old.revision;old.anchors.push(q);old.desc='连接机场东、宝安中心与前海湾，让机场不再只靠公路。';old.deadline=[2012,6];old.reward=129100;old.evaluatedYM=24074;old.progress={coreOk:false,value:0};
const oldParts=JSON.stringify(old.parts),done={...copy(old),status:'done'},failed={...copy(old),status:'failed'},history=JSON.stringify({done,failed});
const restored=T.restore({active:[old],done:[done],failed:[failed],issued:{sz4:1}},g),a=restored.active[0];
assert.deepEqual(copy(a.anchors.map(a=>a.name)),['机场东','宝安中心']);
assert.equal(a.reward,129100);assert.deepEqual(a.deadline,[2012,6]);assert.equal(JSON.stringify(a.parts),oldParts);
assert.equal(a.evaluatedYM,undefined);assert.equal(a.progress,undefined);assert.ok(a.definitionNote.includes('前海湾'));
assert.equal(JSON.stringify({done:restored.done[0],failed:restored.failed[0]}),history);
const snapshot=JSON.stringify(restored);T.prepare(a,g);T.prepare(a,g);assert.equal(JSON.stringify(restored),snapshot);
assert.ok(C.DATA.histTasks.find(t=>t.id==='sz8').anchors.some(a=>a.name==='前海湾'));
assert.ok(C.DATA.histTasks.find(t=>t.id==='sz10').anchors.some(a=>a.name==='前海湾'));
console.log('PASS 2006 buildable airport anchors, core connectivity without Qianhai, airport 10% retained, active-save migration, reward/deadline/fare baseline preserved, settled history and idempotence');
