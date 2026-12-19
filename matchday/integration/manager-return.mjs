import assert from 'node:assert/strict';
import test from 'node:test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {walletLogin} from './wallet-login.mjs';
import {serverEnv} from '../test-support/isolated-server.js';
import {setup,activeClub,a,b,m,addr,tradingClubs,day} from '../test-support/club-office.mjs';
import {squadPath,marketPath} from '../public/squad-links.js';
import {marketTerms} from '../public/market-terms.js';
import {clubPlaytest} from './club-playtest.mjs';

test('offline observer · a break never counts as admin or returning, and a privacy problem stops timing',async t=>{
  const browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:640},offline:true});
  const problems=[];
  page.on('pageerror',e=>problems.push(e.message));
  page.on('request',r=>{if(!r.url().startsWith('file:'))problems.push(r.url());});
  await page.addInitScript(()=>{
    let ms=0;
    Object.defineProperty(performance,'now',{value:()=>ms});
    window.advance=n=>{ms+=n;};
  });
  await page.goto(new URL('../../docs/studio/coast-session.html',import.meta.url).href);
  const use=name=>page.getByRole('button',{name,exact:true}).press('Enter');
  const advance=ms=>page.evaluate(n=>window.advance(n),ms);
  const summary=()=>page.locator('#summary').innerText();
  assert.match(await summary(),/Return unscored/);
  await use('Time admin');
  await advance(600000);
  await use('Pause');
  await advance(1000000);
  await use('Time return');
  await advance(120000);
  for(const id of ['explained','alone','next'])await page.check('#'+id);
  await use('Pause');
  assert.match(await summary(),/Admin 10:00 within time · Return 02:00 within time/);
  assert.match(await summary(),/Return target met/);
  await use('Time return');
  await advance(1000);
  await use('Pause');
  assert.match(await summary(),/Return target missed/);
  await use('Time admin');
  await page.getByLabel('Wrong club').check();
  assert.match(await summary(),/Stopped for review/);
  assert.equal(await page.locator('#phase').innerText(),'Paused');
  assert.ok(await page.getByRole('button',{name:'Time admin'}).isDisabled());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(problems,[]);
});

test('free club · save a private comparison, leave, check the actual friendly and prepare the next XI',async t=>{
  const {origin,manager,store,restart}=await clubPlaytest(t,undefined,{playtest:true});
  const own=await manager('Loch Vale',390),rival=await manager('Stonebridge',1360);
  const {page}=own;
  const button=name=>page.getByRole('button',{name,exact:true});
  const reason='Start the reserve to see how he handles crosses';
  const play=async()=>{
    await page.goto(origin+'/matches.html#club='+own.id);
    await button('Play club friendly').press('Enter');
    await button('Compare starters').waitFor();
    return new URL(page.url()).searchParams.get('fixture');
  };
  const save=async text=>{
    await page.getByLabel('Private reason').fill(text);
    const reply=page.waitForResponse(r=>r.url().includes('/api/selection?')&&r.request().method()==='POST');
    await page.getByRole('button',{name:/^Save decision · /}).press('Enter');
    const response=await reply;
    assert.equal(response.status(),200);
    await page.locator('.comparison-room').waitFor({state:'detached'});
    return (await response.json()).note;
  };
  const fixture=await play(),url=page.url();
  const read=id=>JSON.parse(store.read(id).state);
  await button('Compare starters').press('Enter');
  await page.locator('.comparison-room button').filter({hasText:/^Try /}).press('Enter');
  const note=await save(reason);
  assert.ok(!read(fixture).plans[0]);
  const path='/api/selection?club='+own.id+'&fixture='+fixture;
  for(const club of [own,rival]){
    const result=await club.request(origin+path);
    assert.equal(result.status,club===own?200:409);
    assert.equal((await result.text()).includes(reason),club===own);
  }
  // Simulate returning without browser-local edits. The server-held XI is
  // available only after reviewing it and does not sign or lock a sheet.
  await page.evaluate(()=>localStorage.clear());
  await page.reload();
  await button('Compare starters').press('Enter');
  await page.getByText(reason,{exact:true}).waitFor();
  // A save from a different tab after opening review must invalidate the
  // preview even if the same players are still eligible.
  const current=await (await own.request(origin+path)).json();
  const {version,revision}=current;
  const {chosen,alternative,plan}=note;
  const revised=reason+' today';
  assert.equal((await own.request(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({version,revision,chosen,alternative,plan,reason:revised})})).status,200);
  await page.locator('.recover-sheet summary').press('Enter');
  await button('Restore saved XI').press('Enter');
  await button('Reload match').waitFor();
  assert.equal(await button('Undo restore').count(),0);
  await button('Reload match').press('Enter');
  await button('Compare starters').press('Enter');
  await page.getByText(revised,{exact:true}).waitFor();
  for(let i=0;i<2;i++){
    await page.locator('.recover-sheet summary').press('Enter');
    await button('Restore saved XI').press('Enter');
    await button('Undo restore').waitFor();
    assert.ok(!read(fixture).plans[0]);
    if(!i){
      await button('Undo restore').press('Enter');
      await button('Compare starters').press('Enter');
    }
  }
  await page.getByRole('button',{name:/Lock team sheet/}).press('Enter');
  for(let i=0;i<24;i++){
    const response=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/fast-forward'));
    await page.locator('[data-action="fast-forward"]').click();
    if((await (await response).json()).result)break;
  }
  await button('Selection review').waitFor();
  const game=read(fixture);
  assert.ok(game.result && game.plans[0].xi.includes(note.chosen));
  assert.ok(!JSON.stringify(game).includes(reason));
  await page.goto('about:blank');
  await restart();
  assert.equal((await own.request(origin+path)).status,401);
  await page.goto(url);
  await page.getByRole('button',{name:/Connect Solflare/}).click();
  await button('Selection review').press('Enter');
  const first=page.locator('.selection-evidence .evidence').first();
  await first.getByText('Started',{exact:true}).waitFor();
  const player=own.current().squad.players.find(p=>p.id===note.chosen);
  assert.equal(await first.locator('h3').innerText(),player.name);
  const line=own.current().form.find(g=>g.fixture===fixture).players.find(p=>p.id===note.chosen);
  assert.ok((await first.innerText()).includes(line.minutes+' minutes'));
  await button('Close').press('Enter');
  const next=await play();
  assert.notEqual(next,fixture);
  await button('Compare starters').press('Enter');
  await page.locator('.prior-note').getByText(revised,{exact:true}).waitFor();
  assert.ok((await page.getByRole('link',{name:'View evidence'}).getAttribute('href')).includes(fixture));
  await button('Keep '+player.name).press('Enter');
  await button('Compare starters').press('Enter');
  const follow=await save('Give him another chance after his first start');
  assert.equal(follow.chosen,note.chosen);
  assert.ok(!read(next).plans[0]);
  assert.deepEqual(own.signed,[]);
  assert.ok(own.current().squad.players.every(p=>!p.mint));
});

test('missed striker · a closed link gives only the buying club a read-only path back to cover',async t=>{
  const cleanup=[];
  const {ctx,seller,buyer,market,command}=tradingClubs({after:fn=>cleanup.push(fn)},{start:Date.now()-2*day-1000});
  try{
    const {origin,browser}=await clubPlaytest(t,ctx.file);
    const target=ctx.find(a,seller.id).squad.players.find(p=>p.position==='FW');
    const terms=marketTerms(target,seller,145000,market().now+day);
    command(a,'marketList',terms);
    const listing=market(b).listings[0].listing;
    const path=origin+marketPath(buyer.id,null,listing);
    const login=await walletLogin(origin,b);
    const page=await login.page(browser,{viewport:{width:390,height:844}});
    const unexpected=[];
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>unexpected.push(e.message));
    page.on('request',r=>{if(r.method()!=='GET')unexpected.push(r.method());});
    await page.goto(path);
    await page.getByText('Compare cover costs').click();
    await page.getByLabel('Your wage share').selectOption('0');
    await page.getByText(/rounded up · 0 BB/).waitFor();
    await page.getByLabel('Example loan length').selectOption('13');
    await page.getByLabel('Your wage share').selectOption('75');
    await page.getByText(/Permanent · Price and annual reserve/).waitFor();
    command(b,'marketInterest',{listing,...terms});
    command(a,'marketCancel',{listing});
    // Even a new listing for the same player must not inherit the old link.
    command(a,'marketList',{...terms,price:'165000'});
    const version=market(b).version;
    await page.reload();
    const panel=page.locator('#lost-targets');
    await panel.getByText(target.name+' · FW · Interest ended',{exact:true}).waitFor();
    assert.equal(await page.locator('#market-search').isVisible(),false);
    assert.equal(await page.getByText('Sign purchase interest').count(),0);
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await panel.getByRole('button',{name:/My squad · FW/}).press('Enter');
    assert.equal(await page.inputValue('#position'),'FW');
    assert.ok((await page.locator('#results button').allTextContents()).every(text=>text.includes('FW')));
    assert.ok(await page.locator('#results button').count()>0);
    await panel.getByRole('button',{name:/Other clubs · FW/}).press('Enter');
    await page.locator('#detail').filter({hasText:'165,000 BB'}).waitFor();
    assert.equal(market(b).version,version);
    assert.deepEqual(unexpected,[]);
    const other=await walletLogin(origin,a);
    assert.equal((await other.request(origin+'/api/office/market?club='+buyer.id)).status,403);
    assert.equal(market().closed,undefined);
  }finally{t.after(()=>{for(const fn of cleanup)fn();});}
});

test('manager home · selected appointment, deadlines, reload, stale links, revocation and wallet disconnect',async t=>{
  const ctx=setup(t,Date.now());
  const own=activeClub(ctx,a,'Gable Park'),other=activeClub(ctx,b,'Hill Lane');
  ctx.act(b,'appoint',{role:'manager',wallet:addr(a)},other.id);
  ctx.act(a,'join',{role:'manager'},other.id);
  const server=spawn(process.execPath,['server.js'],{
    env:{...serverEnv(),FIXTURE_DB:ctx.file},stdio:['ignore','pipe','inherit']});
  const done=once(server,'close');
  let browser;
  try{
    const [line]=await Promise.race([once(server.stdout,'data'),done.then(()=>{throw Error('No server.');})]);
    const url=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
    const login=await walletLogin(url,a);
    const page=await login.page(browser,{viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(10000);
    const current=club=>page.locator('#identity').filter({hasText:club.name}).waitFor();
    const signIn=()=>page.getByText('Manager sign-in',{exact:true}).waitFor();
    await page.goto(url);
    await current(own);
    await page.getByLabel('Current club').selectOption(other.id);
    await current(other);
    await page.getByRole('button',{name:'Brief',exact:true}).press('Enter');
    await page.locator('#important').filter({hasText:/Team sheet locks/}).waitFor();
    assert.ok(await page.locator('#messages').isVisible());
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await page.reload();
    await current(other);
    assert.equal(await page.locator('#view [aria-pressed=true]').innerText(),'Brief');
    assert.equal(await page.locator('#changes').innerText(),'');
    const player=other.squad.players[0];
    const roster=url+squadPath(other.id,player.id);
    await page.goto(roster);
    await page.locator('#profile h2').filter({hasText:player.name}).waitFor();
    await page.goto(url+squadPath(other.id,'departed'));
    await page.getByText('Player unavailable').waitFor();
    await page.goto(url+squadPath('expired',player.id));
    await page.getByText(/No available squad/).waitFor();
    assert.equal(await page.locator('#rows tr').count(),0);
    await page.goto(url);
    await current(other);
    assert.equal(await page.locator('#team-nav a').first().getAttribute('href'),squadPath(other.id));
    ctx.advance(5000);
    ctx.act(b,'appoint',{role:'manager',wallet:''},other.id);
    assert.equal((await login.request(url+'/api/office')).status,401);
    await page.reload();
    await signIn();
    assert.equal(await page.locator('#dashboard').count(),0);
    const newLogin=await walletLogin(url,a);
    const fresh=await newLogin.page(browser);
    await fresh.goto(roster);
    await fresh.getByText(/No available squad/).waitFor();
    assert.equal(await fresh.locator('#rows tr').count(),0);
    await fresh.addInitScript(()=>{
      window.solflare={on:(name,cb)=>{if(name==='disconnect')window.testDisconnect=cb;}};
    });
    await fresh.goto(url);
    await fresh.locator('#identity').filter({hasText:own.name}).waitFor();
    assert.equal(await fresh.getByLabel('Current club').count(),0);
    await fresh.evaluate(()=>window.testDisconnect());
    await fresh.getByText('Manager sign-in',{exact:true}).waitFor();
    assert.equal((await newLogin.request(url+'/api/office')).status,401);
    const newcomer=await (await walletLogin(url,m)).page(browser);
    await newcomer.goto(url);
    await newcomer.getByText('No new notices').waitFor();
    assert.equal(await newcomer.locator('#important a').count(),0);
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();server.kill();await done;
  }
});
