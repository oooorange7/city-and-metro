import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const context = { console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator:{ hardwareConcurrency:4 }, matchMedia:()=>({matches:false}),
  localStorage:{ getItem:()=>null, setItem(){}, removeItem(){} } };
context.window = context;
vm.createContext(context);
const load = async file => {
  let source = await readFile(new URL(file, root), 'utf8');
  if (file === 'js/sim.js') source = source.replace('  function metroLoadTemp(',
    '  CM.routesForTest = { metroTree, metroLoadBlock, metroLoadTemp };\n  function metroLoadTemp(');
  vm.runInContext(source, context, { filename:file });
};
for (const [,file] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  await load(file);
  if (file === 'js/save.js') break;
}
const C = context.CM, M = C.Metro;

// A later train can reach the same destination, and walking alternatives do not consume rail demand.
const edges = [[0,2,0,1], [2,3,2,3], [3,1,1,0], [0,4,0,2], [4,5,2,4], [5,1,1,0], [0,1,3,7]];
const nNodes = 6, N = 2;
const adjacency = side => {
  const lists = Array.from({length:nNodes},(_,node)=>edges.flatMap((e,i)=>e[side]===node?[i]:[]));
  const start = [0];
  for (const list of lists) start.push(start.at(-1)+list.length);
  return [Int32Array.from(start),Int32Array.from(lists.flat())];
};
const [outStart,outEdge] = adjacency(0), [inStart,inEdge] = adjacency(1);
const G = { N,nNodes,nE:edges.length,outStart,outEdge,inStart,inEdge,
  eFrom:Int32Array.from(edges,e=>e[0]),eTo:Int32Array.from(edges,e=>e[1]),
  eType:Uint8Array.from(edges,e=>e[2]),eKm:Float32Array.from(edges,e=>e[2]===2?2:0) };
const { metroTree, metroLoadBlock, metroLoadTemp } = C.routesForTest;
const cost = Float32Array.from(edges,e=>e[3]);
const work = { dist:new Float64Array(nNodes),dtm:new Float32Array(nNodes),dkm:new Float32Array(nNodes) };
const store = { gt:new Float32Array(N*N),tm:new Float32Array(N*N),km:new Float32Array(N*N),
  distances:new Float32Array(N*nNodes),order:new Uint16Array(N*nNodes),nOrd:new Int32Array(N) };
const scratch=metroLoadTemp(nNodes,edges.length);
const assign = gap => {
  metroTree(G,cost,cost,0,work,store,new C.U.Heap(8),0);
  const result={load:new Float32Array(edges.length),stIn:new Float32Array(N),stOut:new Float32Array(N)};
  metroLoadBlock(G,cost,new Float32Array([0,100,0,0]),0,store.distances,store.order,store.nOrd,0,0,1,result,scratch,.3,gap);
  return result;
};
const divided=assign(12);
assert.ok(divided.load[1]>divided.load[4]&&divided.load[4]>0);
assert.ok(Math.abs(divided.load[1]+divided.load[4]-100)<.001);
assert.equal(divided.load[6],0);
assert.equal(divided.stOut[1],100);
assert.equal(assign(1).load[4],0);
cost[4]=1e30;
assert.equal(assign(12).load[4],0);
console.log('PASS two parallel lines share riders, slow or closed paths get no riders, no walk-only rail trips');

C.UI=function(){};
for (const file of ['settings','corp','fleet']) await load('js/'+file+'.js');
C.useMap('tutorial');
const game=C.Game.create({mode:'free',seed:20000101,community:{autoTransferM:0}});
let red,green,hub,redSegment,greenSegment;
assert.equal(game.edit(net=>{
  red=M.newLine(net,'红线'); green=M.newLine(net,'绿线');
  const station=(x,y,cars)=>M.addStation(net,x,y,{type:'underground',size:'M',platformCars:cars},game.city);
  const west=station(8,8,8),east=station(16,8,8),north=station(12,4,4),south=station(12,12,4);
  hub=station(12,8,4);
  redSegment=M.addSegment(net,red,west,hub,[],'underground').id;
  M.addSegment(net,red,hub,east,[],'underground');
  greenSegment=M.addSegment(net,green,north,hub,[],'underground').id;
  M.addSegment(net,green,hub,south,[],'underground');
  C.Community.setPlatformDeck(net,hub,green,1);
}).error,undefined);
assert.equal(game.canConfirm().ok,true,JSON.stringify(game.draftEval().conflicts));
assert.equal(game.confirmDraft().ok,true);
const before=game.compiled.segs.get(greenSegment).g.pts;
assert.equal(game.edit(net=>M.setPlatformCars(net,hub,red,8)).error,undefined);
const draft=game.draft.net,preview=game.draftEval();
assert.equal(M.platformCars(draft.stations[hub],red),8);
assert.equal(M.platformCars(draft.stations[hub],green),4);
assert.equal(M.platformHalf(draft.stations[hub],red),80);
assert.equal(M.platformHalf(draft.stations[hub],green),40);
assert.equal(preview.items.filter(i=>i.ref===hub&&i.kind==='upgrade'&&i.amount>0).length,1);
assert.ok(preview.items.some(i=>i.ref===hub&&i.label.includes('红线')));
assert.ok(!preview.affectedLines.has(green));
assert.equal(JSON.stringify(M.segGeom(draft,draft.segments[greenSegment],game.city).pts),JSON.stringify(before));
assert.ok(M.segGeom(draft,draft.segments[redSegment],game.city));
game.undo();assert.equal(M.platformCars(game.draft.net.stations[hub],red),4);
game.redo();assert.equal(game.canConfirm().ok,true,JSON.stringify(game.draftEval().conflicts));
assert.equal(game.confirmDraft().ok,true);
const restored=C.Game.restore(JSON.parse(JSON.stringify(game.serialize())));
assert.equal(restored.compiled.routes.find(r=>r.lineId===red).cars,8);
assert.equal(restored.compiled.routes.find(r=>r.lineId===green).cars,4);
assert.equal(M.platDeck(restored.net.stations[hub],green),1);
console.log('PASS per-line geometry, quote, undo/redo, old platform settings and save round trip');
