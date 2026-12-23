import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handler } from '../supabase/functions/tablewild-tabletop/service.js';
import { connected } from '../supabase/functions/tablewild-tabletop/world-map.js';

const rooms = new Map();
const moves = [];
const service = handler({
  async create(code,state){ rooms.set(code,{ state:structuredClone(state), revision:0 }); },
  async read(code){ return structuredClone(rooms.get(code)); },
  async commit(code,revision,state){
    if(rooms.get(code).revision!==revision) return false;
    rooms.set(code,{ state:structuredClone(state), revision:revision+1 });
    return true;
  }
});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.glb':'model/gltf-binary'};
const server=createServer(async(req,res)=>{
  const path=req.url.split('?')[0];
  if(path==='/test-api'){
    const data=[];for await(const chunk of req)data.push(chunk);
    const body=Buffer.concat(data);
    const action=JSON.parse(body);
    const response=await service(new Request('http://local.test',{method:'POST',headers:req.headers,body}));
    if(action.type!=='sync') moves.push({type:action.type,status:response.status});
    res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
    return;
  }
  const file=path==='/'?'/index.html':path;
  try{
    let data=file==='/build-info.json'?'{"frontendRevision":"720e3b8","local":true,"dirty":true}':await readFile('.'+file);
    if(file==='/src/tabletop-api.js') data=String(data).replace(/https:\/\/[^']+\/functions\/v1\/tablewild-tabletop/,'/test-api');
    res.writeHead(200,{'content-type':types[file.slice(file.lastIndexOf('.'))]??'application/octet-stream'}).end(data);
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'tablewild-browser-'));
const chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',[
  '--headless','--no-first-run','--disable-background-networking','--enable-unsafe-swiftshader','--use-angle=swiftshader',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding',
  '--remote-debugging-port=0','--window-size=1440,1000','--user-data-dir='+profile,'about:blank'
],{stdio:['ignore','ignore','pipe']});
const clients=[];
try{
  const address=await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Chrome could not start')),12000);
    chrome.stderr.on('data',chunk=>{const match=/DevTools listening on ws:\/\/([^/]+)/.exec(String(chunk));if(match){clearTimeout(timeout);resolve(match[1]);}});
    chrome.once('error',reject);
  });
  async function tab(path,patch=false){
    const target=await(await fetch('http://'+address+'/json/new?about:blank',{method:'PUT'})).json();
    const ws=new WebSocket(target.webSocketDebuggerUrl);
    clients.push(ws);
    await new Promise(r=>ws.addEventListener('open',r,{once:true}));
    let id=0;
    const pending=new Map();
    ws.onmessage=({data})=>{const m=JSON.parse(data);pending.get(m.id)?.(m);pending.delete(m.id);};
    const call=(method,params={})=>new Promise(resolve=>{pending.set(++id,resolve);ws.send(JSON.stringify({id,method,params}));});
    await call('Page.enable');
    const run=async expression=>{
      const response=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      assert.ok(!response.result?.exceptionDetails,JSON.stringify(response.result));
      return response.result?.result?.value;
    };
    if(patch) await call('Page.addScriptToEvaluateOnNewDocument',{source:`
      Object.defineProperty(document,'hidden',{get:()=>false});
      window.addEventListener('error',event=>(window.runtimeErrors??=[]).push(event.message));
      window.addEventListener('unhandledrejection',event=>(window.runtimeErrors??=[]).push(String(event.reason)));
    `});
    await call('Page.navigate',{url:origin+path});
    return {call,run};
  }
  async function until(client,expression,timeout=8000){
    for(let start=Date.now();Date.now()-start<timeout;){
      const value=await client.run(expression);if(value)return value;
      await new Promise(r=>setTimeout(r,75));
    }
    throw Error('Timed out on '+expression+' '+JSON.stringify(await client.run('[document.querySelector("#notice")?.textContent,document.querySelector("#status")?.textContent,document.querySelector("#answers")?.textContent,window.runtimeErrors]')));
  }
  const a=await tab('/tabletop.html',true);
  await until(a,'document.querySelector("#game").options.length>1');
  await a.run(`document.querySelector('#game').value='conquest'; document.querySelector('#game').onchange();
    document.querySelector('#conquest-format').value='quick';document.querySelector('#name').value='Alice';document.querySelector('#enter').click()`);
  const code=await until(a,'location.hash.slice(7)');
  const b=await tab('/tabletop.html#table='+code,true);
  await until(b,'document.querySelector("#enter").textContent==="Join room"');
  await b.run(`document.querySelector('#name').value='Bob';document.querySelector('#enter').click()`);
  await until(a,'!document.querySelector("#start").disabled');
  await a.run('document.querySelector("#start").click()');
  await until(a,'document.querySelector("#status").textContent.includes("Territory draft")');
  const state=()=>rooms.get(code).state;
  const actor=()=>state().match.actor===state().players[0].id?a:b;
  for(let i=0;i<3;i++){
    const participant=actor();
    const count=42-i;
    await until(participant,`document.querySelectorAll('.province:not(:disabled)').length===${count}`);
    await participant.run("document.querySelector('.province:not(:disabled)').click()");
    await until(participant,`document.querySelector('#answers').textContent.includes('${i+1}/28')`);
  }
  assert.ok(await until(a,'document.querySelector("#round").textContent.includes("Quick Conquest")'));
  await b.call('Page.reload');
  await until(b,'document.querySelector("#answers").textContent.includes("3/28")');
  assert.equal(state().match.drafted,3);
  await a.run('document.querySelector(".rulebook-trigger").click()');
  assert.ok(await a.run('document.querySelector(".rulebook").open && document.querySelector(".rulebook").textContent.includes("Fortification")'));
  await a.run('document.querySelector(".rulebook-head button").click()');

  // A prepared board reaches the battle controls quickly after proving the real draft and reload.
  const prepared=structuredClone(state());
  const match=prepared.match;
  const [alice,bob]=prepared.players;
  const rim=match.lands.findIndex(land=>land.name==='Pacific Rim');
  assert.ok(connected(42,0,rim));
  match.lands.forEach((land,i)=>Object.assign(land,{owner:i===rim?bob.id:alice.id,troops:i===0?14:i===rim?2:1}));
  Object.assign(match,{stage:'attack',actor:alice.id,turn:crypto.randomUUID(),scores:{[alice.id]:41,[bob.id]:1}});
  alice.appearance={body:'rose'};bob.appearance={body:'aqua'};
  rooms.set(code,{ state:prepared, revision:rooms.get(code).revision+1 });
  await a.call('Page.bringToFront');
  await a.run('document.dispatchEvent(new Event("visibilitychange"))');
  await until(a,'document.querySelector("#status").textContent==="Attack · Your turn"');
  await a.run(`document.querySelectorAll('.province')[0].click();document.querySelectorAll('.province')[${rim}].click();
    document.querySelector('.conquest-amount input').value='3';document.querySelector('.conquest-amount button').click()`);
  await b.call('Page.bringToFront');
  await b.run('document.dispatchEvent(new Event("visibilitychange"))');
  await until(b,'document.querySelector("#status").textContent==="Defense · Your turn"');
  for (const c of [a,b]) await c.run(`window.captions=[];
    new MutationObserver(()=>window.captions.push(document.querySelector('#dice-tray output').textContent))
      .observe(document.querySelector('#dice-tray output'),{childList:true,subtree:true});
    true`);
  await b.run('document.querySelector(".conquest-amount button").click()');
  for(const c of [b,a]){
    await c.call('Page.bringToFront');
    await c.run('document.dispatchEvent(new Event("visibilitychange"))');
    await until(c,'document.querySelectorAll(".conquest-battle-dice b").length===5');
    const info=await c.run(`[...document.querySelectorAll('.conquest-battle-side')].map(row=>
      ({ dice:[...row.querySelectorAll('b')].map(d=>+d.textContent), color:row.querySelector('b').style.getPropertyValue('--battle-die') }))`);
    const event=state().match.rolls.at(-1);
    assert.deepEqual(info,[event.attack,event.defense].map(side=>({dice:[...side.dice].sort((a,b)=>b-a),color:side.color})));
    await until(c,'window.captions.some(caption=>caption.includes("Attack") && caption.includes("Defense"))');
    if (c===b) {
      const image=await c.call('Page.captureScreenshot',{format:'png'});
      await writeFile('.tablewild-work/tw-battle-qa.png',Buffer.from(image.result.data,'base64'));
    }
  }
  assert.ok(await a.run('!window.runtimeErrors?.length'));
  assert.ok(await b.run('!window.runtimeErrors?.length'));
  console.log('Tabletop browser: two guests drafted, reloaded, restored the same turn, chose attack and defense dice, and saw identical colored results.');

  const r=await tab('/?reduced-fixture');
  await until(r,'Boolean(document.querySelector("#dice-panel"))');
  const quantity=await r.run(`(async()=>{
    // Use the real Dice panel and event handlers with a local authoritative callback.
    const {setupDice,evaluateRoll}=await import('/src/dice.js');
    const old=document.querySelector('#dice-panel');
    const panel=old.cloneNode(true);old.replaceWith(panel);
    const rollInputs=[];
    const results=[];
    setupDice({panel,onRoll:async expression=>{rollInputs.push(expression);return evaluateRoll(expression,{random:()=>.5});},onChange:history=>results.push(history.length)});
    const get=id=>panel.querySelector(id);
    const input=get('#dice-quantity');
    const plus=get('[data-quantity-step="1"]'),minus=get('[data-quantity-step="-1"]');
    const d20=get('[data-die="20"]');
    const defaultValue=input.value;
    plus.click();d20.click();
    minus.click();d20.click();d20.click();
    plus.dispatchEvent(new MouseEvent('click',{shiftKey:true}));
    const shifted=input.value;
    input.value='999';d20.click();
    input.value='';d20.click();
    input.value='-4';input.dispatchEvent(new Event('change'));
    await new Promise(r=>setTimeout(r,260));
    return {defaultValue,shifted,finalValue:input.value,rollInputs,results};
  })()`);
  assert.deepEqual(quantity,{defaultValue:'1',shifted:'11',finalValue:'1',rollInputs:['2d20','d20','d20','100d20','d20'],results:[1,2,3,4,5]});
  console.log('TTRPG browser: quantity default, click, Shift-click, direct typing, clamping, grouped dice, and independent history entries passed.');
  console.log(JSON.stringify(moves));
  await a.call('Browser.close');
}finally{for(const ws of clients)ws.close();chrome.kill();server.close();}
