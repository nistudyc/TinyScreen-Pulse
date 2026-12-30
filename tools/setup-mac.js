'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {generate}=require('./pairing');
const {defaults,settings}=require('../lib/dashboard');
process.chdir(path.join(__dirname,'..'));
process.umask(0o077);
const usable=Object.entries(os.networkInterfaces()).flatMap(([name,rows])=>rows
  .filter(r=>!r.internal && net.isIPv4(r.address) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(r.address))
  .map(r=>({name,ip:r.address})));
const physical=usable.filter(r=>/^en\d+$/.test(r.name));
const ip=process.argv[2] || (physical.length===1?physical[0].ip:null);
if(!usable.some(r=>r.ip===ip)) {
  console.error('请选小电视可达的 Mac 私网 IPv4，执行 npm run setup -- <IP>',usable);
  process.exit(1);
}
for(const dir of ['.runtime','firmware/private']){
  fs.mkdirSync(dir,{mode:0o700,recursive:true});
  if(fs.lstatSync(dir).isSymbolicLink())throw Error('拒绝使用符号链接目录');
  fs.chmodSync(dir,0o700);
}
const write=(p,data)=>fs.writeFileSync(p,data,{mode:0o600,flag:'wx'});
const key='firmware/private/control.key',crt='.runtime/lan.crt',tls='.runtime/lan.key';
if(!fs.existsSync(key))generate('firmware/private');
if(fs.readFileSync(key).length!==32 || !fs.existsSync('firmware/private/control.h'))throw Error('配对文件不完整，请从本机备份恢复');
if(!fs.existsSync(crt) && !fs.existsSync(tls)){
  const {privateKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  write(tls,privateKey.export({type:'pkcs8',format:'pem'}));
  try{
    const cfg='[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=TinyScreen Pulse\n[ext]\nsubjectAltName=IP:'+ip+'\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,digitalSignature,keyCertSign\nextendedKeyUsage=serverAuth\n';
    write(crt,execFileSync('openssl',['req','-new','-x509','-sha256','-days','3650','-key',tls,'-config','/dev/stdin'],{input:cfg}));
  }catch(e){fs.unlinkSync(tls);throw e}
}
const cert=new crypto.X509Certificate(fs.readFileSync(crt));
if(!cert.checkIP(ip) || !cert.checkPrivateKey(crypto.createPrivateKey(fs.readFileSync(tls))))throw Error('证书与地址或密钥不匹配。请恢复原 IP 和配对备份，未覆盖证书。');
const pub=cert.publicKey.export({type:'spki',format:'pem'});
const lan='static const char LanKey[]=R"PEM('+pub+')PEM";\nstatic const char LanCert[] PROGMEM=R"PEM('+fs.readFileSync(crt,'utf8')+')PEM";\n';
const header='firmware/private/lan.h';
if(!fs.existsSync(header))write(header,lan);
if(fs.readFileSync(header,'utf8')!==lan)throw Error('屏幕证书头与 Mac 证书不匹配，未覆盖');
if(!fs.existsSync('.runtime/viewer.json'))
  write('.runtime/viewer.json',JSON.stringify({ip,code:crypto.randomBytes(12).toString('hex'),details:false}));
if(!fs.existsSync('.runtime/settings.json')){
  const config=settings({...defaults,city:'佛山',clockStyle:'pulseLarge',
    pages:defaults.pages.map(p=>({...p,enabled:['clock','weather'].includes(p.id),seconds:8}))});
  write('.runtime/settings.json',JSON.stringify(config,null,2));
}
console.log('已准备本机配对。请保管 .runtime 和 firmware/private。');
console.log('Mac 局域网地址',ip,'证书 SHA-256',cert.fingerprint256);
