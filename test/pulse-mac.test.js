'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {worldTimes,localData}=require('../lib/local-display');
test('four cities, Pacific and UK DST, dates relative to Foshan',()=>{
  const samples=[
    ['2026-12-30T04:34Z',[1234,1714,1894,2254]],
    ['2026-07-01T15:30Z',[1950,2430,2550,2910]],
    ['2026-03-15T17:05Z',[605,1025,1205,1565]],
    ['2026-12-31T16:00Z',[480,960,1140,1500]]
  ];
  for(const [iso,expected] of samples)assert.deepEqual(worldTimes(Date.parse(iso)),expected);
});
test('idle rotates weather then clock and resumes from weather after work',()=>{
  const saved=process.env.TINY_MAC;
  process.env.TINY_MAC='1';
  try{
    const board={config:{clockStyle:'pulseLarge'},available:()=>[{id:'clock',seconds:8},{id:'weather',seconds:8,data:{city:'佛山',temp:25}}]};
    const packet=t=>localData(board,{state:'idle'},100,t);
    assert.equal(packet(0).pages[0].id,'weather');
    assert.equal(packet(7999).pages[0].id,'weather');
    assert.equal(packet(8000).world.length,4);
    localData(board,{state:'error'},100,9000);
    assert.equal(packet(9001).pages[0].id,'weather');
  }finally{if(saved===undefined)delete process.env.TINY_MAC;else process.env.TINY_MAC=saved}
});
test('phone origin follows the TLS connection',()=>{
  const {sameHost}=require('../lib/access');
  const req={socket:{encrypted:true,localAddress:'192.168.0.12',remoteAddress:'192.168.0.18',localPort:18765},headers:{host:'192.168.0.12:18765',origin:'https://192.168.0.12:18765'}};
  assert(sameHost(req));
  req.headers.origin='http://'+req.headers.host;assert(!sameHost(req));
});
test('a reset during a denied upgrade only closes that client',()=>{
  const {EventEmitter}=require('node:events');
  const server=new EventEmitter(),socket=new EventEmitter();
  let closed=false;
  socket.destroy=()=>{closed=true};
  socket.end=reply=>{
    assert.match(reply,/^HTTP\/1.1 403/);
    socket.emit('error',Object.assign(new Error('reset'),{code:'ECONNRESET'}));
  };
  require('../lib/access').access({app:{use(){}},server,wss:{},addresses:()=>[]});
  server.emit('upgrade',{socket:{remoteAddress:'192.168.0.12'},headers:{host:'other.invalid'},url:'/'},socket);
  assert(closed);
});
