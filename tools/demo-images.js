// Render only synthetic packets. No access to running tasks, user profiles or network.
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const {renderPacket}=require('../lib/settings-preview');
const {worldTimes}=require('../lib/local-display');
const fs=require('node:fs');
process.env.TINY_MAC='1';
const now=Date.parse('2026-12-30T04:34:00Z');
const common={theme:'pulseLarge',agent:'codex',title:'整理项目发布清单',marker:1};
const working={...common,state:'working',stats:{speed:'26.0',cache:'98%'},limit:{label:'本周',pct:80}};
const done={...common,state:'your_turn',reason:'done'};
const idle={theme:'pulseLarge',state:'idle',date:'12/30'};
const clock={...idle,pages:[{id:'clock'}],world:worldTimes(now)};
const weather={...idle,pages:[{id:'weather',city:'佛山',temp:22,code:2,rain:10,high:25,low:16}]};
(async()=>{
 const panel=createCanvas(1020,264),ctx=panel.getContext('2d');
 ctx.fillStyle='#161921';ctx.fillRect(0,0,1020,264);
 for(const [i,data] of [working,done,weather,clock].entries()){
   renderPacket(data,now-4000);
   const frame=await loadImage(renderPacket(data,now));
   ctx.drawImage(frame,12+252*i,12);
 }
 fs.writeFileSync('docs/pulse.png',panel.toBuffer('image/png'));
})();
