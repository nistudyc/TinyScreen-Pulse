'use strict';
const {spawn,execFile}=require('node:child_process');
const {createInterface}=require('node:readline');
const path=require('node:path');
const os=require('node:os');

function observe(sessions,board,update) {
  let stopping=false,child,again;
  const last=new Map();
  board.names=new Map();
  function receive(row) {
    const {agent,id,state,started,at,usage,quota}=row;
    if(!['dsh','codex','antigravity'].includes(agent)||!/^[a-f0-9]{12}$/.test(id)||!Number.isSafeInteger(started)||!Number.isSafeInteger(at))return;
    const key=agent+'/'+id, before=sessions.entries.get(key);
    last.set(key,Date.now());
    if(state==='idle')board.names.delete(key);
    else if(typeof row.project==='string' && typeof row.title==='string')
      board.names.set(key,{project:row.project,title:row.title,marker:parseInt(id.slice(0,6),16)});
    if(before?.dismissed && before.started===started && state==='approval')return;
    const fresh=!before || before.started!==started;
    if(quota && agent==='codex'){
      const minutes=quota.label.includes('本周')?10080:300;
      board.metrics.capture({primary:{window_minutes:minutes,used_percent:100-quota.pct}},at);
    }
    update({agent,sessionId:id,turnId:String(started),state,observedAt:at,
      event:fresh?'LogStart':'',task:''});
    const current=sessions.entries.get(key);
    if(!current || current.turn!==String(started))return;
    current.started=started;
    current.lastSeen=Date.now();
    if(usage){
      current.usage={...usage,at};
      if(current.state==='working' && sessions.selected===key)sessions.visible.startedAt=started;
    }
  }
  function run(){
    child=spawn(process.env.TINY_PYTHON||'python3',['-B','-u',path.join(__dirname,'../watch.py')],{stdio:['ignore','pipe','inherit']});
    createInterface({input:child.stdout}).on('line',line=>{
      try{ receive(JSON.parse(line)); }catch(e){console.error('Monitor input:',e.message)}
    });
    child.on('error',e=>console.error('Monitor:',e.code));
    child.on('close',()=>{if(!stopping)again=setTimeout(run,5000)});
  }
  run();
  const cleanup=setInterval(()=>{
    for(const [key,t] of last)if(Date.now()-t>65000){
      last.delete(key);
      if(!sessions.entries.has(key)||sessions.entries.get(key).state==='idle')board.names.delete(key);
      const s=sessions.entries.get(key);
      if(s && (s.state==='working'||s.reason==='approval')){s.state='idle';s.reason='';s.dirty=true;}
    }
  },10000);
  process.once('exit',()=>{stopping=true;clearInterval(cleanup);clearTimeout(again);child?.kill()});
}

function network(metrics){
  let prev,at,previousInterface,busy=false;
  const sample=()=>{
    if(busy)return;
    const addr=Object.entries(os.networkInterfaces()).find(([name,rows])=>/^en\d+$/.test(name)&&rows.some(r=>r.family==='IPv4'&&!r.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(r.address)));
    if(!addr)return;
    busy=true;
    execFile('/usr/sbin/netstat',['-ibn'],{timeout:2200},(err,text)=>{
      busy=false;
      if(err||!text)return;
      // The physical interface may show transmit-only counters while TUN is on.
      // Select one interface for both directions. Never add tunneled traffic twice.
      const rows=text.split('\n').filter(l=>l.includes('<Link#')).map(l=>l.trim().split(/\s+/));
      const usable=r=>r && Number(r.at(-5))>0 && Number(r.at(-2))>0;
      const physical=rows.find(r=>r[0]===addr[0]);
      const row=usable(physical)?physical:rows.find(r=>/^utun\d+$/.test(r[0]) && usable(r));
      if(!row){metrics.errors.network='当前网络没有完整的收发计数';return;}
      const value=[+row.at(-5),+row.at(-2)];
      if(previousInterface!==row[0]){prev=null;previousInterface=row[0];}
      metrics.sampledInterface=row[0];
      const now=Date.now(),dt=(now-at)/1000;
      if(prev && dt>0 && dt<5){
        const [down,up]=value.map((v,i)=>Math.max(0,Math.round((v-prev[i])/dt)));
        metrics.history.push({at:now,down,up});
        if(metrics.history.length>42)metrics.history.shift();
        delete metrics.errors.network;
      }
      prev=value;at=now;
    });
  };
  const timer=setInterval(sample,1000);
  timer.unref();
  metrics.worker={kill(){clearInterval(timer);metrics.worker=null}};
  sample();
}
module.exports={observe,network};
