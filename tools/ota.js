'use strict';
const fs=require('node:fs');
const url='http://127.0.0.1:'+(process.env.PORT||18765)+'/manage/';
async function install(){
  const img=fs.readFileSync(require('../lib/paths').firmware);
  const hash=require('../lib/ota').inspect(img,fs.readFileSync(require('../lib/paths').key));
  const state=async()=> (await fetch(url+'state')).json();
  const {device,linkState,update}=await state();
  if(update || linkState!=='push' || !device?.font || !device.tls || !device.sketch)throw Error('请确认仅一台已配对屏幕通过 TLS 在线，且字库有效');
  if(!img.includes(fs.readFileSync('.runtime/lan.crt')))throw Error('固件证书不匹配');
  if(device.sketch===hash)return console.log('当前已是这个版本');
  const response=await fetch(url+'ota/file',{method:'POST',body:img,headers:{'Content-Type':'application/octet-stream','X-TinyScreen':'settings'},signal:AbortSignal.timeout(450000)});
  const result=await response.json();
  if(!response.ok)throw Error(result.error);
  const after=(await state()).device;
  if(after?.sketch!==hash || !after?.tls || !after?.font)throw Error('尚未验证设备重新上线，请检查管理页');
  console.log(result.message,after.tls,after.cipher);
}
install().catch(e=>{console.error(e.message);process.exitCode=1});
