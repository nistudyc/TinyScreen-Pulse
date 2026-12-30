const {createCanvas,loadImage}=require('@napi-rs/canvas'),fs=require('fs');
(async()=>{
const icons=['codex','antigravity','dsh'].map(name=>'firmware/private/'+name+'.png');
const colors=[0x0052bd,0x006858,0x4e34ad];
let header='#pragma once\n#ifdef ARDUINO\n#define LOGO_MEM PROGMEM\n#else\n#define LOGO_MEM\n#endif\n';
header+='static const unsigned brandColors[3]={'+colors.join(',')+'};\nstatic const uint16_t logos[3][64*64] LOGO_MEM={\n';
for(const [i,icon] of icons.entries()){
 const ctx=createCanvas(64,64).getContext('2d');
 if(fs.existsSync(icon)){
   ctx.drawImage(await loadImage(icon),0,0,64,64);
 }else{
   ctx.fillStyle='#101828';ctx.beginPath();ctx.roundRect(2,2,60,60,15);ctx.fill();
   ctx.strokeStyle=['#80cfff','#69efc4','#cbadff'][i];ctx.lineWidth=5;
   ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();
   if(i===0){ctx.moveTo(16,21);ctx.lineTo(27,32);ctx.lineTo(16,43);ctx.moveTo(33,43);ctx.lineTo(47,43)}
   if(i===1){ctx.moveTo(15,44);ctx.lineTo(32,17);ctx.lineTo(49,44);ctx.moveTo(26,38);ctx.lineTo(38,38)}
   if(i===2){ctx.moveTo(19,17);ctx.lineTo(19,47);ctx.lineTo(31,47);ctx.bezierCurveTo(54,47,54,17,31,17);ctx.closePath()}
   ctx.stroke();
 }
 const data=ctx.getImageData(0,0,64,64).data;
 let buf=[];for(let j=0;j<data.length;j+=4)buf.push(data[j+3]<100?0xF81F:((data[j]&248)<<8)|((data[j+1]&252)<<3)|(data[j+2]>>3));
 header+='{'+buf.join(',')+'},\n';
}
fs.writeFileSync('firmware/src/app_logos.h',header+'};\n');
})();
