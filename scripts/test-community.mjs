// Isolated integration tests; never reads/writes browser or player save storage.
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),memory=new Map();
const c={console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout,navigator:{hardwareConcurrency:4,deviceMemory:4},matchMedia:()=>({matches:false}),localStorage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)}};c.window=c;vm.createContext(c);
const load=async src=>vm.runInContext(await readFile(new URL(src,root),'utf8'),c,{filename:src});
for(const[,src]of(await readFile(new URL('index.html',root),'utf8')).matchAll(/<script src="([^"]+)"/g)){await load(src);if(src==='js/save.js')break;}
const C=c.CM,M=C.Metro,X=C.Community,copy=x=>JSON.parse(JSON.stringify(x));C.UI=function(){};for(const name of ['settings','corp','fleet','opsapp'])await load('js/'+name+'.js');const F=C.Fleet;
assert.equal(C.CFG.saves.prefix,'metro-game.community.');memory.set('cm1.index','original-game-sentinel');
for(const map of Object.values(C.MAPS))for(const size of X.SIZES){for(const type of ['underground','surface','elevated'])assert.ok(Number.isFinite(map.cfg.cost.station[type][size]));assert.ok(Number.isFinite(map.cfg.ops.stationDaily[size]));}
C.useMap('tutorial');const g=C.Game.create({preset:'normal',seed:20000101,community:{finance:true}});g.econ.funds=1e8;F.ensure(g);let line,ids=[];
g.edit(n=>{line=M.newLine(n);for(const x of [8,12,16])ids.push(M.addStation(n,x,8,{size:'M',platformCars:6,type:'underground'},g.city));for(let i=1;i<ids.length;i++)M.addSegment(n,line,ids[i-1],ids[i],[],'underground');});assert.equal(g.canConfirm().ok,true);assert.equal(g.confirmDraft().ok,true);F.ensure(g);g.model.solveNow(2);assert.ok(g.fleet.trains.length);
const before=M.platformCars(g.net.stations[ids[0]]),hall=X.preview(g,n=>n.stations[ids[0]].size='XXL');assert.equal(M.platformCars(hall.net.stations[ids[0]]),before);assert.ok(hall.ev.total>0);g.edit(n=>{for(const id of ids)n.stations[id].size='XL';});g.undo();assert.equal(g.draft.net.stations[ids[0]].size,'M');g.redo();assert.equal(g.draft.net.stations[ids[0]].size,'XL');g.cancelDraft();
const length=X.preview(g,n=>n.stations[ids[0]].platformCars=8);assert.equal(M.platformHalf(length.net.stations[ids[0]]),80);assert.ok(length.ev.items.some(i=>i.label.includes('站台')));
const net=M.clone(g.net),near=M.addStation(net,8,9,{size:'M',platformCars:6,type:'elevated'},g.city);assert.equal(X.newTransfer(net,ids[0],near,'elevated',[]).ok,true);assert.equal(X.pathLength(Object.values(net.links||{})[0].pts),250);assert.ok(X.transferTime(net,Object.values(net.links||{})[0])>3);assert.ok(X.newTransfer(M.clone(g.net),ids[0],ids[1],'underground',[]).error.includes('800'));
console.log('PASS five hall costs, independent platforms, batch undo/redo and paid 800 m corridor rules');
const raw=copy(g.serialize());delete raw.net.community;raw.econ.funds=123456;const old=C.Game.restore(raw);assert.equal(old.econ.funds,123456);assert.equal(old.net.community.v,2);assert.equal(old.net.community.legacy,true);
const cash=g.econ.funds,quota=g.econ.grantFor(g.clock.y,g.clock.m);g.econ.payGrant(g.clock.y,g.clock.m);assert.equal(g.econ.funds,cash);g.edit(n=>n.stations[ids[0]].size='XXL');g.econ.capex=0;const remaining=X.budgetPlan(g).annualLimit-X.budgetPlan(g).used,grant=X.requestBudget(g);assert.equal(grant.ok,true);assert.ok(grant.amount<=remaining);assert.equal(g.econ.funds,cash);assert.ok(X.requestBudget(g).error);assert.equal(g.confirmDraft().ok,true);
const savedLedger=g.econ.ledger,savedCorp=g.corp;g.econ.ledger=[{days:30,fare:100,commerce:20,todCost:5}];g.corp={ym:g.ym(),contracts:[{phase:'ops',opt:{apM:999}}]};g.econ.cur.communityPppOps=50;assert.equal(X.recurringRevenue(g,30),165);g.econ.ledger=savedLedger;g.corp=savedCorp;delete g.econ.cur.communityPppOps;
const fleet=JSON.stringify(g.fleet),funds=g.econ.funds,actions=[{use:[],n:1,svc:F.svcId(g.compiled.routes[0],0),model:F.recommend(g.mapId,g.clock.y,80).id,cars:6},{use:['missing'],n:0}];assert.ok(X.applyFleetAdvice(g,line,actions).error);assert.equal(JSON.stringify(g.fleet),fleet);assert.equal(g.econ.funds,funds);
console.log('PASS restricted/idempotent project budgets, PPP revenue accounting, legacy balances and atomic fleet advice');
