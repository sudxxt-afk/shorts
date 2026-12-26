// node tests/effects.cjs — проверка контракта воркера без браузера.
// Для проверки растеризации можно подключить @napi-rs/canvas через FX_SKIA=1.
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const skia = process.env.FX_SKIA && require('@napi-rs/canvas');
let result, caption, depth = 0;
const ctx = {
  save() { depth++; },
  restore() { assert.ok(--depth>=0); },
  getTransform: () => ({a:.5}),
  createLinearGradient: () => ({addColorStop(){}}),
  createRadialGradient: () => ({addColorStop(){}}),
  getImageData: (x,y,w,h) => ({data:new Uint8ClampedArray(w*h*4)}),
  fillText(value) { caption=String(value); },
};
for(const name of ('arc arcTo beginPath clearRect clip closePath drawImage ellipse fill fillRect lineTo moveTo rect rotate roundRect scale setLineDash setTransform stroke strokeText translate').split(' ')) {
  ctx[name]=(...args)=>{
    for(const v of args) if(typeof v==='number' && !Number.isFinite(v)) throw Error(name+' nonfinite');
    if(name==='arc') assert.ok(args[2]>=0);
  };
}
global.self=global;
global.OffscreenCanvas=skia ? skia.Canvas : class { getContext(){return ctx;} };
global.importScripts=(...files)=>files.forEach(file=>require(path.join(root,file.split('?')[0])));
global.postMessage=msg=>{result=msg;};
require(path.join(root,'fx-worker.js'));
assert.equal(result.type,'ready');
assert.equal(new Set(FX.list.map(f=>f.id)).size,31);
assert.equal(FX.list.filter(f=>f.challenge).length,12);
FX.setPerf({glowScale:0,particleScale:.3,trailMax:6});
let total=0;
for(const fx of FX.list) {
  for(const [h,size,count] of [[384,.3,5],[768,1,40],[1152,2.5,200]]) {
    for(const story of [false,true]) {
      self.onmessage({data:{type:'reset'}});
      const settings={story,duration:12,count,multiplier:3,speed:1,size,
        color1:'#ff3b7a',color2:'#22d3ee',bg:'#0b1020'};
      let wins=0;
      for(const t of [0,.03,.06,.09,3,7,10,11.8,12,1]) {
        self.onmessage({data:{type:'render',effect:fx.id,scale:.25,w:1080,h,t,settings,progress:t/12}});
        assert.equal(result.type,'frame',fx.id+' '+result.error);
        assert.equal(result.buffer.byteLength,270*h);
        assert.equal(depth,0,fx.id);
        wins+=result.sounds.filter(e=>e.type==='win').length;
        if(!skia && story && t===12) {
          assert.ok(caption && !/NaN|undefined/.test(caption),fx.id);
          if(['grow','paint','fill','sand'].includes(fx.id)) assert.match(caption,/100%/);
          if(fx.id==='merge') assert.match(caption,/64 [/] 64/);
          if(fx.id==='knockout') assert.match(caption,/Победил/);
        }
        total++;
      }
      if(story && fx.challenge) assert.equal(wins,1,fx.id);
    }
  }
}
console.log(FX.list.length+' effects, '+total+' frames OK');
