'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const https = require('node:https');
const secureMac=process.env.TINY_MAC==='1'||fs.existsSync(path.join(__dirname,'../.runtime/lan.crt')) && require.main?.filename===path.join(__dirname,'../server.js');
const QRCode = require('qrcode-terminal/vendor/QRCode');
const levels = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');

const isLocal = req => ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const privateIP = ip => net.isIPv4(ip) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);
function sameHost(req) {
  const host = req.headers.host || '';
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== (req.socket.encrypted?'https://':'http://')+host) return false;
  if (req.headers['sec-fetch-site']==='cross-site' && req.method!=='GET') return false;
  if (isLocal(req)) return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
  return host===req.socket.localAddress+':'+req.socket.localPort ||
    (req.socket.localPort===80 && host===req.socket.localAddress);
}
function viewer(req,config) {
  if (!sameHost(req)) return false;
  if (isLocal(req)) return true;
  if (!config || typeof config.code!=='string' || !/^[a-f0-9]{24}$/.test(config.code) ||
      req.socket.localAddress!==config.ip || !privateIP(req.socket.remoteAddress)) return false;
  const protocol = req.headers['sec-websocket-protocol'] || '';
  const supplied = req.headers['x-tinyscreen-view'] || (protocol.startsWith('ts.') ? protocol.slice(3) : '');
  return /^[a-f0-9]{24}$/.test(supplied) &&
    crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(config.code));
}
function summary(status,remote,details) {
  return remote && !details ? {...status,task:''} : status;
}
function access({app,server,wss,addresses,folder}) {
  const file = folder && path.join(folder,'viewer.json');
  const choices = () => addresses().map(n=>n.address).filter(privateIP);
  let config=null, listener=null, changing=false, problem='';
  const port = () => server.address().port;
  const pairProof=secureMac?crypto.createHmac('sha256',fs.readFileSync(require('./paths').key)).update('screen-access-v1').digest():null;
  const tls=secureMac?{
    key:fs.readFileSync(path.join(folder,'lan.key')),
    cert:fs.readFileSync(path.join(folder,'lan.crt')),
    minVersion:'TLSv1.2',ecdhCurve:'X25519:prime256v1',
    ciphers:'ECDHE-ECDSA-AES128-GCM-SHA256',secureOptions:crypto.constants.SSL_OP_NO_TICKET
  }:null;
  function upgrade(req,socket,head) {
    // HTTP has relinquished this socket, even when we reject the upgrade.
    socket.on('error',()=>socket.destroy());
    let allowed=viewer(req,config);
    if(secureMac && !isLocal(req)){
      if(req.url==='/mg01'){
        const pair=req.headers['x-tinyscreen-pair']||'';
        allowed=!!config && sameHost(req) && privateIP(req.socket.remoteAddress) &&
          req.socket.localAddress===config.ip && /^[a-f0-9]{64}$/i.test(pair) &&
          crypto.timingSafeEqual(Buffer.from(pair,'hex'),pairProof);
      }
      if(!req.socket.encrypted)allowed=false;
    }
    if (!['/','/mg01'].includes(req.url) || !allowed) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
  }
  server.on('upgrade',upgrade);
  function stop() {
    for (const ws of wss.clients) if (ws.remote) ws.terminate();
    if (listener) {
      listener.close();
      listener.closeAllConnections();
    }
    listener=null;
    config=null;
  }
  server.on('close',()=>{stop();wss.close();});
  async function start(next) {
    if (!choices().includes(next.ip) || typeof next.code!=='string' || !/^[a-f0-9]{24}$/.test(next.code))
      throw Error('请重新选择可用的局域网地址');
    const lan=secureMac?https.createServer(tls,app):http.createServer(app);
    // The ESP8266 has a small BearSSL receive buffer.
    if(secureMac)lan.on('secureConnection',socket=>socket.setMaxSendFragment(1024));
    lan.on('upgrade',upgrade);
    await new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('地址不可用或端口被占用'));
      lan.once('error',fail);
      lan.listen(port(),next.ip,()=>{lan.off('error',fail);resolve();});
    });
    lan.on('error',()=>{stop();problem='局域网连接中断，请重新开启';});
    listener=lan;
    config=next;
  }
  async function restoreListener(){
    if(!server.listening || changing || listener || !file || !fs.existsSync(file))return;
    changing=true;
    try {await start(JSON.parse(fs.readFileSync(file,'utf8')));problem='';}
    catch {problem='等待局域网地址恢复，将自动重试';}
    finally {changing=false;}
  }
  server.once('listening',restoreListener);
  if(process.env.TINY_MAC==='1'){
    const retry=setInterval(restoreListener,15000);
    retry.unref();
    server.once('close',()=>clearInterval(retry));
  }

  // Check the transport before parsing payloads or sending the first status frame.
  app.use((req,res,next)=>{
    res.set({'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'});
    if (!sameHost(req)) return res.sendStatus(403);
    if (isLocal(req)) return next();
    if (secureMac && !req.socket.encrypted) return res.sendStatus(403);
    if (!config || req.socket.localAddress!==config.ip || !privateIP(req.socket.remoteAddress))
      return res.sendStatus(403);
    const api=(req.method==='GET' && req.path==='/api/status') ||
      (req.method==='POST' && req.path==='/api/reset');
    if (api && viewer(req,config)) return next();
    if (req.method==='GET' && ['/', '/index.html', '/app.js', '/style.css','/manifest.json'].includes(req.path))
      return next();
    return res.sendStatus(403);
  });

  function mount() {
    // Mounted after the loopback-only /manage guard.
    app.get('/manage/access',(req,res)=>{
      const data={addresses:choices(),problem,ip:config?.ip||'',details:config?.details===true};
      if (config) {
        const qr = new QRCode(-1,levels.M);
        data.code=config.code;
        if(secureMac)data.fingerprint=new crypto.X509Certificate(tls.cert).fingerprint256;
        data.url=(secureMac?'https://':'http://')+config.ip+':'+port()+'/#view='+config.code;
        qr.addData(data.url);
        qr.make();
        data.qr=qr.modules;
      }
      res.json(data);
    });
    app.post('/manage/access',async(req,res)=>{
      const {action,ip,details}=req.body||{};
      if (changing || [...wss.clients].some(ws=>ws.otaAck || ws.ack)) return res.sendStatus(409);
      if (!['enable','disable','rotate'].includes(action) || (action!=='disable' && !choices().includes(ip)))
        return res.sendStatus(400);
      changing=true;
      try {
        const code=action==='enable' && config ? config.code : crypto.randomBytes(12).toString('hex');
        stop();
        problem='';
        if (file) fs.rmSync(file,{force:true});
        if (action!=='disable') {
          await start({ip,code,details:details===true});
          if (file) {
            fs.mkdirSync(folder,{recursive:true});
            fs.writeFileSync(file,JSON.stringify(config),{flag:'wx',mode:0o600});
          }
        }
        res.json({ok:true});
      } catch {
        stop();
        problem='操作失败，请检查端口、网络地址和配置目录权限';
        res.status(500).json({error:problem});
      } finally {changing=false;}
    });
  }
  return {mount, active:()=>config ? [config.ip+':'+port()] : [], project:(s,remote)=>summary(s,remote,config?.details===true)};
}
module.exports={access,isLocal,viewer,privateIP,summary,sameHost};
