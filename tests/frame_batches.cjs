// Проверяем порядок, последний неполный пакет и отказ при ошибке подтверждения.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync(require.resolve('../app.js'),'utf8');
const code = src.slice(src.indexOf('  function batchFrameStream('),src.indexOf('  function nativeLayout('));
const createStream = new Function('fetch',code+';return batchFrameStream');
async function check() {
  let ack = 0, busy = false;
  const stream=createStream(async (url,req)=>{
    assert.equal(busy,false);
    busy=true;
    assert.equal(Number(req.headers['X-First-Frame']),ack);
    const bytes=new Uint8Array(await req.body.arrayBuffer());
    assert.ok(bytes.length<=4);
    for(const v of bytes) assert.equal(v,ack++);
    busy=false;
    return {ok:true,json:async()=>({ok:true,frames:ack})};
  })('test',1);
  for(let i=0;i<31;i++) await stream.write(Uint8Array.of(i));
  await stream.close();
  assert.equal(ack,31);
  const bad=createStream(async()=>({ok:true,json:async()=>({ok:true,frames:0})}))('fail',1);
  await bad.write(Uint8Array.of(1));
  await assert.rejects(bad.close(),/порядок/);
  await assert.rejects(stream.write(new Uint8Array(2)),/размер/);
  console.log('Frame batches OK');
}
check().catch(e=>{console.error(e);process.exitCode=1;});
