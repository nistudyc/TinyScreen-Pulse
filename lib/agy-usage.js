'use strict';
const {execFile} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function windowsCli() {
  const local = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(),'AppData/Local'),'agy/bin/agy.exe');
  return fs.existsSync(local) ? local : 'agy.exe';
}

// On Windows the CLI can fail during shutdown after sending a complete reply.
function successfulUsage(output) {
  let reply;
  try { reply=JSON.parse(output); } catch { return false; }
  return reply?.status==='SUCCESS' && reply?.command?.name==='usage' &&
    Array.isArray(reply.command.data?.groups);
}

function readAgyUsage(launch=execFile,platform=process.platform) {
  if(platform==='darwin' && process.env.TINY_MAC==='1' && !process.env.PATH.split(':').some(d=>fs.existsSync(path.join(d,'agy')))){
    // Use the installed provider CLI. Ignore offline markers and unknown balances.
    return new Promise((resolve,reject)=>{
      const child=launch('/opt/homebrew/bin/codexbar',['usage','--provider','antigravity','--json-only','--json'],
        {shell:false,timeout:20000,maxBuffer:1024*1024},(err,stdout)=>{
          try{
            if(err)throw Error('无法获取 Antigravity 额度');
            const entry=JSON.parse(stdout).find(p=>p.provider==='antigravity')?.usage;
            const at=Date.parse(entry?.updatedAt);
            if(!Number.isFinite(at)||Date.now()-at>3600000)throw Error('Antigravity 额度尚未刷新');
            const rows=[...(entry.extraRateWindows||[])];
            for(const slot of ['primary','secondary','tertiary']){
              const window=entry[slot];
              if(window?.title)rows.push({title:window.title,window});
            }
            const groups=rows.filter(r=>r.usageKnown!==false&&r.window?.usageKnown!==false&&
                Number.isFinite(r.window?.usedPercent)&&/gemini|claude|gpt/i.test(r.title)&&!/offline/i.test(r.title))
              .map(r=>({name:r.title,buckets:[{remaining_fraction:1-r.window.usedPercent/100,window:'quota',reset_time:r.window.resetsAt}]}));
            if(!groups.length)throw Error('Antigravity 当前未提供可用额度');
            resolve(JSON.stringify({command:{data:{groups}}}));
          }catch(e){reject(Error('Antigravity 当前未提供可用额度'))}
        });
      child.stdin?.end();
    });
  }
  const windows=platform==='win32';
  const options={windowsHide:true,shell:false,timeout:23000,maxBuffer:1024*1024};
  // After 15 minutes agy's detached updater can launch a visible "agy --version".
  // windowsHide only covers our child. Skip updates for this query alone.
  if (windows) options.env={...process.env,AGY_CLI_DISABLE_AUTO_UPDATE:'true'};
  return new Promise((resolve,reject)=>{
    const child=launch(windows?windowsCli():'agy',['usage','--json'],options,(error,stdout)=>{
      if (!error || (windows && error.code!=='ERR_CHILD_PROCESS_STDIO_MAXBUFFER' && successfulUsage(stdout))) {
        resolve(stdout);
      } else reject(error);
    });
    child.stdin?.end();
  });
}
module.exports = {readAgyUsage};
