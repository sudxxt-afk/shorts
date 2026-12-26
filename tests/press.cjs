// Проверка отрисовки, звуков и перемотки в режиме экспорта.
// Запуск с установленным @napi-rs/canvas: node tests/press.cjs
const assert=require('node:assert/strict');
const {Canvas}=require('@napi-rs/canvas');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
global.self=global;global.OffscreenCanvas=Canvas;
global.importScripts=(...names)=>names.forEach(n=>require(path.join(root,n.split('?')[0])));
let msg;
global.postMessage=m=>{msg=m};
require('../fx-worker.js');
const {ids,groups,items,pick,timing}=PressItems;
assert.equal(ids.length,25);
assert.deepEqual(Object.values(groups).flat().sort(),[...ids].sort());
const series=seed=>ids.map((_,i)=>pick('mix',i,ids.length,seed));
for(const seed of [0,1,1455,4294967294]) {
  const order=series(seed);
  assert.deepEqual(order,series(seed));
  assert.equal(order.at(-1),'gem');
  assert.deepEqual([...order].sort(),[...ids].sort());
}
assert.notDeepEqual(series(0),series(1455));
assert.equal(timing({story:false,pressMaterial:'mix'}).count,25);
assert.equal(timing({story:false,pressMaterial:'pig'}).count,1);
assert.equal(timing({story:true,duration:16}).count,5);
const settings={story:true,duration:19,count:40,size:1,color1:'#ff3b7a',color2:'#22d3ee',
  bg:'#0b1020',pressCycles:5,pressSlow:true,pressMaterial:'mix'};
FX.setPerf({glowScale:0,detail:.6});
const events=new Set();
function render(i,scale=.5) {
  self.onmessage({data:{type:'render',effect:'press',t:i/30,w:1080,h:628,scale,
    progress:i/569,settings}});
  assert.equal(msg.type,'frame',msg.error);
  for(const s of msg.sounds) events.add(s.type);
  return Buffer.from(msg.buffer);
}
const samples=new Map();
for(let i=0;i<570;i++) {
  const pixels=render(i);
  if([71,85,157,287,306,414,540,556].includes(i)) samples.set(i,pixels);
}
for(const type of ['hydraulic','stress','crack','rattle','splat','zap','coins','win'])
  assert.ok(events.has(type),type);
for(const [i,pixels] of [...samples].reverse()) assert.equal(Buffer.compare(pixels,render(i)),0,'seek '+i);
for(const id of ids) {
  events.clear();
  settings.pressCycles=1;settings.pressMaterial=id;settings.pressSlow=false;
  const m=items[id],stop=id==='jelly'?.946:m.limit+.19;
  const frame=k=>Math.round(569*timing(settings).end*k/stop);
  render(0,.35);render(frame(.26),.35);
  const intact=render(frame(m.limit-.01),.35);
  const split=render(frame(m.limit+.055),.35);
  assert.notEqual(Buffer.compare(intact,split),0,id);
  assert.ok(events.has(m.sound),id+' '+m.sound);
  render(frame(m.limit+.14),1);
  render(569,.35);
  assert.equal(Buffer.compare(split,render(frame(m.limit+.055),.35)),0,'seek '+id);
}
// После перемотки в перемешанной серии кадр идентичен первому проходу.
settings.pressCycles=25;settings.pressSeed=1455;settings.pressMaterial='mix';settings.pressSlow=true;
const frames=ids.map((_,i)=>Math.round((i+.67)/25*569*timing(settings).end));
const pixels=frames.map(i=>render(i,.25));
FX.reset();
for(const i of ids.keys())assert.equal(Buffer.compare(pixels[i],render(frames[i],.25)),0,'shuffle '+i);
console.log('Press: 570 frames, 25 materials, 33 exact seeks, shuffled export and sound events OK');
