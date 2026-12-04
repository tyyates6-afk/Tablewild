const http = require('node:http');
const { spawn } = require('node:child_process');
const { readFile, rm } = require('node:fs/promises');
const { resolve } = require('node:path');
const base = process.cwd(), chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = resolve(base, `.__friends-macros-profile-${process.pid}`);
const friendState = { logged: false, handle: null, friends: [{ id: 'incoming-1', handle: 'ExactFriend', direction: 'incoming', status: 'pending' }] };
let calls = [];
const upstream = 'http://127.0.0.1:4182';
const proxy = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.hostname === 'ulmohuyglnwvyrwktqfz.supabase.co') { res.writeHead(451).end('blocked'); return; }
  if (url.pathname === '/functions/v1/tablewild-accounts') {
    const action = url.searchParams.get('action'); calls.push(action);
    let body = {}; try { body = req.method === 'POST' ? JSON.parse(await new Promise((resolveBody) => { let s=''; req.on('data',c=>s+=c); req.on('end',()=>resolveBody(s)); })) : {}; } catch {}
    const answer = (status, payload) => { res.writeHead(status, { 'content-type':'application/json','access-control-allow-origin':'*' }).end(JSON.stringify(payload)); };
    if (action === 'sign-in') { friendState.logged = true; return answer(200,{session:{email:body.email,accessToken:'fake',refreshToken:'fake',expiresAt:Date.now()/1000+3600}}); }
    if (action === 'sign-up') return answer(200,{});
    if (action === 'session') return friendState.logged ? answer(200,{email:'qa@example.test'}) : answer(401,{error:'Signed out'});
    if (action === 'friends') return answer(200,{profile:friendState.handle?{handle:friendState.handle}:null,friends:friendState.friends});
    if (action === 'set-handle') { friendState.handle=body.handle; return answer(200,{}); }
    if (action === 'respond-friend') { friendState.friends=friendState.friends.map(f=>f.id===body.id?{...f,status:body.action==='accept'?'accepted':'removed'}:f); return answer(200,{}); }
    if (action === 'sign-out') { friendState.logged=false; return answer(200,{}); }
    if (action === 'request-friend') return answer(200,{});
    return answer(400,{error:'Unknown test action'});
  }
  const request = http.request(upstream + req.url, { method:req.method, headers:req.headers }, response => {
    const chunks=[]; response.on('data',chunk=>chunks.push(chunk)); response.on('end',()=>{
      let data=Buffer.concat(chunks);
      if(url.pathname==='/src/account-api.js') data=Buffer.from(data.toString().replace('https://ulmohuyglnwvyrwktqfz.supabase.co/functions/v1/tablewild-accounts','http://127.0.0.1:4183/functions/v1/tablewild-accounts'));
      res.writeHead(response.statusCode,response.headers);res.end(data);
    });
  });
  req.pipe(request);
});
const chrome = spawn(chromePath,['--headless=new','--no-sandbox','--disable-gpu','--remote-allow-origins=*','--remote-debugging-port=0',`--user-data-dir=${profile}`,`http://127.0.0.1:4183/?qa=${Date.now()}`],{stdio:'ignore'});
let ws;
async function main(){
 await new Promise((resolveListen,reject)=>proxy.listen(4183,'127.0.0.1',resolveListen).on('error',reject));
 const until=Date.now()+15000; let cdpPort;
 while(Date.now()<until){try{cdpPort=Number((await readFile(resolve(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]);break}catch{await new Promise(r=>setTimeout(r,100))}}
 if(!cdpPort)throw Error('Chrome DevTools did not start');
 const target=(await fetch(`http://127.0.0.1:${cdpPort}/json`).then(r=>r.json())).find(t=>t.type==='page'); ws=new WebSocket(target.webSocketDebuggerUrl); await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
 let seq=0;const pending=new Map();ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
 const cdp=(method,params={})=>new Promise(resolveCall=>{let id=++seq;pending.set(id,resolveCall);ws.send(JSON.stringify({id,method,params}))});
 const ev=async expression=>(await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result?.result?.value;
 const click=async selector=>ev(`document.querySelector(${JSON.stringify(selector)})?.click()`);
 const wait=ms=>ev(`new Promise(r=>setTimeout(r,${ms}))`);
 await cdp('Runtime.enable'); await cdp('Network.enable'); await cdp('Network.setBlockedURLs',{urls:['*supabase.co*']}); await wait(800);
 const out={};
 out.appBoot=await ev(`({title:document.title,errors:document.querySelector('#home-error')?.textContent,dialog:!!document.querySelector('#friends-dialog'),macro:!!document.querySelector('#macros-mount .macros-panel')})`);
 await click('#friends-open');await wait(100);out.friendsSignedOut=await ev(`document.querySelector('#friends-dialog').innerText`);
 await ev(`(()=>{let f=document.querySelector('.friends-auth-form'); f.querySelector('[name=email]').value='qa@example.test';f.querySelector('[name=password]').value='password123';f.requestSubmit()})()`); await wait(200);
 out.signedInNoHandle=await ev(`document.querySelector('#friends-dialog').innerText`);
 await ev(`(()=>{let f=document.querySelector('.friends-handle-form');f.querySelector('[name=handle]').value='TestHandle';f.requestSubmit()})()`); await wait(250);out.handleSet=await ev(`document.querySelector('#friends-dialog').innerText`);
 await click('.friends-row .primary'); await wait(250);out.incomingAccepted=await ev(`document.querySelector('#friends-dialog').innerText`);
 await click('.friends-signout'); await wait(250);out.signedOut=await ev(`document.querySelector('#friends-dialog').innerText`);
 await click('#friends-dialog .friends-tab');await wait(50);
 await click('#new-campaign'); await ev(`document.querySelector('#campaign-name').value='Macro QA';document.querySelector('#create-campaign').click()`);await wait(700);out.workspace=await ev(`({hidden:document.querySelector('.workspace').hidden,macros:!!document.querySelector('#macros-mount .macros-panel')})`);
 await click('#macros-mount .button'); await wait(50);out.macroPanel=await ev(`document.querySelector('#macros-mount').innerText`);
 return {out,calls};
}
main().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error.stack);process.exitCode=1}).finally(()=>{try{ws?.close()}catch{}chrome.kill();proxy.close();setTimeout(()=>rm(profile,{recursive:true,force:true}).catch(()=>{}),1000)});
