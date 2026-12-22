import { spawn } from 'node:child_process';
import { readFile, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { handler } from './supabase/functions/tablewild-tabletop/service.js';
const profiles = new Map();
const rooms = new Map();
const gameApi = handler({
  async create(code,state) { rooms.set(code,{state,revision:1}); },
  async read(code) { return structuredClone(rooms.get(code)); },
  async commit(code,revision,state) {
    if (rooms.get(code)?.revision !== revision) return false;
    if (!state.players.length) rooms.delete(code);
    else rooms.set(code,{state,revision:revision+1});
    return true;
  },
}, token => token === 'Bearer wildling-account' ? {id:'tester',appearance:profiles.get(token)} : null,
(token,look) => profiles.set(token,look));
const server=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'4197'},windowsHide:true,stdio:'inherit'});
const profile=await mkdtemp(join(tmpdir(),'tw-tabletop-'));
console.log(profile);
const chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-first-run','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
let port;
const tabs=[];
const errors=[];
async function open(width,url,signed=false){
  const t=await fetch('http://127.0.0.1:'+port+'/json/new?about:blank',{method:'PUT'}).then(r=>r.json());
  const ws=new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej});
  const queue=new Map();let seq=0;
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    queue.set(++seq,{resolve,reject});ws.send(JSON.stringify({method,id:seq,params}));
  });
  ws.onmessage=({data})=>{
    const {id,method,params,result,error}=JSON.parse(data);
    if(method==='Page.javascriptDialogOpening')call('Page.handleJavaScriptDialog',{accept:true});
    if(method==='Fetch.requestPaused') {
      const {requestId,request} = params;
      const args = {method:request.method,headers:request.headers};
      if (request.postData) args.body = request.postData;
      gameApi(new Request(request.url,args)).then(async response => call('Fetch.fulfillRequest',{
        requestId,responseCode:response.status,
        responseHeaders:[...response.headers].map(([name,value])=>({name,value})),
        body:Buffer.from(await response.arrayBuffer()).toString('base64'),
      })).catch(error=>errors.push(String(error)));
    }
    if(method==='Runtime.exceptionThrown')errors.push(params.exceptionDetails.exception?.description);
    if(id){let p=queue.get(id);if(error)p.reject(error);else p.resolve(result);queue.delete(id)}
  };
  const ev=async expression=>{
    const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  const click=selector=>ev("document.querySelector("+JSON.stringify(selector)+").click()");
  const front=()=>call('Page.bringToFront');
  const until=async expr=>{
    await front();
    for(let i=0;i<85;i++){if(await ev(expr))return;await wait(220)}
    throw Error(expr+' '+await ev('document.body.innerText')+' '+errors);
  };
  const shot=async name=>{
    await front();
    const data=(await call('Page.captureScreenshot',{format:'png'})).data;
    await writeFile(join(profile,name+'.png'),Buffer.from(data,'base64'));
    assert.ok(await ev('document.documentElement.scrollWidth<=innerWidth'),'width '+name);
  };
  await call('Page.enable');await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride',{width,height:width<700?640:920,deviceScaleFactor:1,mobile:width<700});
  await call('Fetch.enable',{patterns:[{urlPattern:'https://*.supabase.co/functions/v1/tablewild-tabletop'}]});
  if (signed) await call('Page.addScriptToEvaluateOnNewDocument',{source:"sessionStorage.setItem('tablewild-account-session',JSON.stringify({accessToken:'wildling-account',refreshToken:'fixture',expiresAt:Date.now()/1000+3600}))"});
  await call('Page.navigate',{url});
  await until("document.querySelector('#game')?.options.length===12");
  const tab={ev,click,until,shot,call,ws,front};
  tabs.push(tab);return tab;
}

try {
  for(let i=0;i<100;i++){try{port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\s/)[0];break}catch{await wait(120)}}
  assert.ok(port);
  const url='http://127.0.0.1:4197/tabletop.html';
  const desktop=await open(1300,url,true);
  await desktop.shot('entry');
  await desktop.click('#edit-wildling');
  await desktop.until("!document.querySelector('#wildling-save').disabled");
  await desktop.ev("document.querySelector('#wildling-fields select').value='orchid';document.querySelector('#wildling-fields select').onchange()");
  await desktop.click('#wildling-save');
  await desktop.until("!document.querySelector('#wildling-editor').open");
  await desktop.ev("document.querySelector('#name').value='Nova';document.querySelector('#game').value='chess';document.querySelector('#game').onchange()");
  await desktop.click('#enter');
  await desktop.until("!document.querySelector('#room').hidden");
  const invite=await desktop.ev("location.href");
  const mobile=await open(320,invite);
  await mobile.ev("document.querySelector('#name').value='Orbit'");
  await mobile.click('#enter');await mobile.until("document.querySelectorAll('.table-seat').length===2");
  await mobile.until("document.querySelector('#players').innerHTML.includes('#d295ed')");
  await mobile.click('#edit-wildling');
  await mobile.until("!document.querySelector('#wildling-save').disabled");
  await mobile.click('#wildling-random');await mobile.click('#wildling-reset');
  await mobile.ev("document.querySelector('#wildling-fields select').value='honey';document.querySelector('#wildling-fields select').onchange()");
  await mobile.shot('editor-phone');
  const sizing = await mobile.ev("(()=>{const fields=document.querySelector('#wildling-fields');fields.scrollTop=fields.scrollHeight;const save=document.querySelector('#wildling-save').getBoundingClientRect(), preview=document.querySelector('#wildling-preview').getBoundingClientRect();return { scrolled:fields.scrollTop, fields:fields.clientHeight, scroll:fields.scrollHeight, save:save.bottom, height:innerHeight, preview:preview.top }})()");
  assert.ok(sizing.scrolled>0 && sizing.save<=sizing.height && sizing.preview>=0,JSON.stringify(sizing));
  await mobile.click('#wildling-save');
  await desktop.until("document.querySelector('.seat-near.local-seat') && document.querySelector('#players').innerHTML.includes('#ffd184')");
  await desktop.click('.table-emotes summary');await desktop.click('#emote-buttons button');
  await mobile.until("document.querySelector('[data-gesture=wave]')");
  await desktop.click('#start');
  await desktop.until("document.querySelector('[data-square=e2]')");
  await desktop.click('[data-square=e2]');await desktop.click('[data-square=e4]');
  await mobile.until("document.querySelector('[data-square=e4] .white')");
  await mobile.shot('chess-phone');
  const code=new URL(invite).hash.split('=')[1];
  for(let i=1;i<=6;i++) {
    const response = await gameApi(new Request('http://test',{
      method:'POST',headers:{'x-tablewild-key':String(i).repeat(64)},body:JSON.stringify({code,type:'join',name:'Player '+i}),
    }));
    assert.equal(response.status,200);
  }
  await desktop.until("document.querySelectorAll('#players .table-seat').length===8");
  await desktop.shot('eight-wide');
  await mobile.until("document.querySelectorAll('#players .table-seat').length===8");
  await mobile.shot('eight-phone');
  await desktop.click('#manage');
  await desktop.ev("document.querySelector('#change').value='conquest';document.querySelector('#change').onchange()");
  await desktop.click('#switch');
  await desktop.until("document.querySelector('#title').textContent==='Conquest'");
  await desktop.click('#start');
  await mobile.until("document.querySelectorAll('.province').length===24");
  await mobile.shot('conquest-phone');
  await desktop.shot('conquest-wide');
  const leave = await gameApi(new Request('http://test',{
    method:'POST',headers:{'x-tablewild-key':'1'.repeat(64)},body:JSON.stringify({code,type:'leave'}),
  }));
  assert.equal(leave.status,200);
  await desktop.until("document.querySelectorAll('.table-seat').length===7");
  const reload=await open(780,url,true);
  await reload.click('#edit-wildling');
  await reload.until("document.querySelector('#wildling-fields select').value==='orchid'");
  assert.deepEqual(errors,[]);
  console.log('PASS desktop/mobile editor, account reload, guest customization, shared avatars and emotes, game switching, chess, Conquest, seat join and leave');
}finally{
 for (const t of tabs) t.ws.close();
 chrome.kill();server.kill();
}
