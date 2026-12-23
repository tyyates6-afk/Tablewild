import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const before = process.argv.includes('--before');
const modules = ['dice-tray', 'dice-model', 'dice-collisions'];
const originals = new Map(before ? modules.map(id => ['/src/'+id+'.js', execFileSync('git',['show','HEAD:src/'+id+'.js'])]) : []);
const page = '<style>body{margin:0;background:#493867} #dice-tray{position:fixed;inset:0} canvas{width:100%;height:100%;position:absolute} output{position:absolute;bottom:4%;color:white}</style><div id=dice-tray hidden><canvas></canvas><output></output></div>';
const server = createServer(async (req,res) => {
  const path = req.url.split('?')[0];
  try {
    const data = path === '/' ? page : originals.get(path) ?? await readFile('.'+path);
    res.writeHead(200,{'content-type':path === '/' ? 'text/html' : path.endsWith('.js') ? 'text/javascript' : 'model/gltf-binary'}).end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const profile = await mkdtemp(join(tmpdir(),'tablewild-profile-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless','--disable-background-networking','--no-first-run','--enable-unsafe-swiftshader',
  '--use-angle=swiftshader','--remote-debugging-port=0','--window-size=1280,800','--user-data-dir='+profile,'about:blank'
], {stdio:['ignore','ignore','pipe']});
try {
  const address = await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Chrome could not start')),12000);
    chrome.stderr.on('data',chunk=>{
      const match=/DevTools listening on ws:\/\/([^/]+)/.exec(String(chunk));
      if (match) {clearTimeout(timeout);resolve(match[1]);}
    });
    chrome.once('error',reject);
  });
  const tabs = await (await fetch('http://'+address+'/json/list')).json();
  const ws = new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise(r=>ws.addEventListener('open',r,{once:true}));
  let id=0;
  const pending=new Map();
  ws.onmessage=({data})=>{const message=JSON.parse(data);pending.get(message.id)?.(message);pending.delete(message.id);};
  const call=(method,params={})=>new Promise(resolve=>{pending.set(++id,resolve);ws.send(JSON.stringify({id,method,params}));});
  await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port});
  const result=await call('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async()=>{
    const {setupDiceTray}=await import('/src/dice-tray.js');
    const el=document.getElementById('dice-tray');
    const tray=setupDiceTray(el);
    tray.warm();
    await new Promise(r=>setTimeout(r,2200));
    let frames=[], current, started;
    const raf=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=callback=>raf(now=>{
      current={t:now-started,ms:0,copies:0,copyMs:0,draws:0};
      const before=performance.now();callback(now);
      current.ms=performance.now()-before;frames.push(current);current=null;
    });
    const proto=CanvasRenderingContext2D.prototype, draw=proto.drawImage;
    proto.drawImage=function(source,...args){
      const before=performance.now();
      draw.call(this,source,...args);
      if(current && source instanceof HTMLCanvasElement && source.width===192){
        current.copies++;current.copyMs+=performance.now()-before;
      }
    };
    const gl=WebGLRenderingContext.prototype, drawElements=gl.drawElements;
    gl.drawElements=function(...args){if(current) current.draws++;return drawElements.apply(this,args);};
    const output=[];
    for(const groups of [[3],[3,3,3],[12]]){
      frames=[];
      started=performance.now();
      for(const [i,count] of groups.entries()) tray.play({dice:Array.from({length:count},(_,i)=>({sides:6,value:i%6+1})),total:count,color:['#76d9ed','#ef976f','#a9d88f'][i]});
      await new Promise(r=>setTimeout(r,2900));
      const run=frames.filter(f=>f.t>200&&f.t<1600);
      const stats=series=>{series.sort((a,b)=>a-b);return [series[Math.floor(series.length*.5)],series[Math.floor(series.length*.95)],series.at(-1)].map(n=>+n.toFixed(2));};
      const settle=frames.find(f=>f.t>=1310);
      output.push({groups,frames:run.length,intervalMs:stats(run.slice(1).map((f,i)=>f.t-run[i].t)),cpuMs:stats(run.map(f=>f.ms)),copyMs:stats(run.map(f=>f.copyMs)),maxCopies:Math.max(...run.map(f=>f.copies)),maxDraws:Math.max(...run.map(f=>f.draws)),settle});
      tray.hide();
    }
    return output;
  })()`});
  console.log(JSON.stringify(result.result,null,2));
  await call('Browser.close');ws.close();
} finally {chrome.kill();server.close();}
