'use strict';
// A bounded snapshot of readings. The board owns rotation, layout and all animation.
const {readings}=require('./work');
const two=n=>String(n).padStart(2,'0');
const zones=['America/Los_Angeles','Europe/London','Africa/Nairobi','Asia/Tokyo','Asia/Shanghai'];
const formats=zones.map(timeZone=>new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
function worldTimes(now){
  const readings=formats.map(fmt=>{
    const p=Object.fromEntries(fmt.formatToParts(now).map(o=>[o.type,o.value]));
    return {day:Date.UTC(+p.year,p.month-1,+p.day),minutes:+p.hour*60 + +p.minute};
  });
  return readings.slice(0,4).map(r=>r.minutes+1440+(r.day-readings[4].day)/60000);
}
function measurement({id,seconds,data:d},now){
  const p={id,seconds};
  if(id==='network'){
    p.up=d.up;p.down=d.down;
    p.trend=d.trend.slice(-42).map(Math.round);
  }else if(id==='weather'){
    for(const k of ['city','code','high','low','temp','rain'])p[k]=d[k];
  }else if(id==='codex'||id==='agy'){
    const main=d.windows.find(w=>w.label==='5H')||d.windows.find(w=>w.label==='WEEK')||d.windows[0];
    const other=d.secondary?.[0]||d.windows.find(w=>w!==main);
    p.label=main.label;p.pct=main.pct;
    if(other){p.other=d.secondary?.length?'Claude / GPT':other.label;p.remaining=other.pct;}
    else{
      const t=new Date(main.reset||d.at||now);
      p.reset=!!main.reset;p.time=two(t.getMonth()+1)+'/'+two(t.getDate())+' '+t.toTimeString().slice(0,5);
    }
  }
  return p;
}
function localData(board,s,brightness,now,preview,style){
  const date=new Date(now),{clockStyle,warn,danger}=board.config;
  const {state,kind,reason,version,elapsed,agent,startedAt,index,count,task,headline}=s;
  const data={state,kind,reason,version,elapsed,agent,startedAt,index,count,task:[...(task||'')].slice(0,300).join(''),
    headline,brightness,warn,danger,stacked:!['pulse','pulseLarge'].includes(style||clockStyle),
    theme:style||clockStyle,year:date.getFullYear(),zone:-date.getTimezoneOffset(),
    date:two(date.getMonth()+1)+'/'+two(date.getDate()),day:date.getDay()};
  if(process.env.TINY_MAC==='1' && !preview && state!=='idle')board.idleSet=null;
  if(state==='idle'){
    const pages=Array.isArray(preview)?preview:preview?[preview]:board.available(now);
    if(process.env.TINY_MAC==='1' && !preview && pages.length>1){
      const stamp=pages.map(p=>p.id).join('/');
      if(stamp!==board.idleSet || now>=board.changePage){
        const first=!board.idleSet;
        board.idleSet=stamp;
        const other=pages.filter(p=>p.id!==board.idlePage);
        const pick=(first && data.theme==='pulseLarge' && pages.find(p=>p.id==='weather')) || other[Math.floor(Math.random()*other.length)];
        board.idlePage=pick.id;board.changePage=now+pick.seconds*1000;
      }
      data.pages=[measurement(pages.find(p=>p.id===board.idlePage),now)];
    }else data.pages=pages.length?pages.map(p=>measurement(p,now)):[{id:'clock'}];
    if(data.theme==='pulseLarge' && data.pages.some(p=>p.id==='clock'))data.world=worldTimes(now);
  }else if(state==='working' || (data.theme==='pulseLarge' && !preview && board.names?.has(board.sessions?.selected))){
    const t=preview?s:board.sessions?.panelTasks(now).find(t=>t.agent===agent)||s;
    data.stats=readings(t);
    data.limit=preview?{label:'5h 剩余',pct:68}:board.metrics.workQuota(t,now);
    if(data.theme==='pulseLarge' && !preview){
      // Only the displayed fields are needed. Do not copy token totals to the panel.
      const {speed,cache}=data.stats;
      data.stats={speed,cache};
    }
  }
  return data;
}
function identify(board,data){
  const key=board.sessions?.selected;
  const meta=board.names?.get(key);
  if(!meta || !key.startsWith(data.agent+'/') || data.state==='idle' || data.theme!=='pulseLarge')return;
  const clip=(s,n)=>[...s].length>n?[...s].slice(0,n-3).join('')+'...':s;
  const duplicate=[...board.names].some(([k,v])=>k!==key && v.title===meta.title &&
    v.project===meta.project && board.sessions.entries.get(k)?.state!=='idle');
  data.marker=meta.marker;
  data.project=clip(meta.project,24);
  data.title=(duplicate?'#'+key.slice(-4)+' ':'')+clip(meta.title,duplicate?54:60);
}
function pushLocal(board,ws,s,brightness,force,now,preview,style){
  // Older local renderers interpret an unknown theme as Pulse.
  if((style||board.config.clockStyle)==='retroLarge' && !ws.retroLarge)style='retro';
  if((style||board.config.clockStyle)==='pulseLarge' && !ws.pulseLarge)style='pulse';
  const data=localData(board,s,brightness,now,preview,style);
  if(ws.paired && ws._socket?.encrypted){
    if(!preview)identify(board,data);
    else if(preview.demoTitle)Object.assign(data,{title:preview.demoTitle,project:'屏幕测试',marker:preview.demoMarker});
    if(data.theme==='pulseLarge' && ws.info?.firmware==='5.3.4-sign'){
      delete data.stats;
      delete data.limit;
    }
  }
  const date=new Date(now),state=data.state;
  const key=JSON.stringify(data);
  if(force||ws.frame!==key){
    const payload=JSON.stringify({type:'status',local:1,clock:date.toTimeString().slice(0,5),
      clockSecond:date.getSeconds(),clockWeather:board.clockWeather(now),data});
    ws.send(payload);
    ws.statusAt=now;ws.frame=key;
    if(ws.info)ws.info.local={bytes:Buffer.byteLength(payload),state,packets:(ws.info.local?.packets||0)+1};
  }
  return true;
}
module.exports={pushLocal,localData,identify,worldTimes};
