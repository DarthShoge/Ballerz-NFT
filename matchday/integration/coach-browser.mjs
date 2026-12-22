import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {clubPlaytest} from './club-playtest.mjs';
import {coachConsent} from '../src/coach-market.js';

test('signed mobile appointment, desktop rental, private delivery and restart',async t=>{
  const {manager,file,origin,restart}=await clubPlaytest(t,undefined,{playtest:true});
  const host=await manager('Vale United',360),guest=await manager('Ridge Town',1280);
  const db=new DatabaseSync(file);
  try{
    db.prepare('INSERT INTO office_payroll_links VALUES(?,?)').run(host.id,'northbank');
    db.exec("INSERT INTO sporting_players VALUES('northbank-7','retired-7','demo','bb','pilot')");
    db.prepare('INSERT INTO career_year_ends VALUES(?,1,40,100,1,?)')
      .run('retired-7',JSON.stringify({club:'northbank',appearances:75,years:6}));
    coachConsent(db,'northbank-7',true);
  }finally{db.close();}
  const open=async (who,reconnect=false)=>{
    const url=origin+'/club.html#coaches-'+who.id;
    if(who.page.url()===url)await who.page.reload();
    else await who.page.goto(url);
    if(reconnect)await who.page.getByRole('button',{name:/Connect Solflare/}).click();
    await who.page.locator('.coach-exchange h3').first().waitFor();
  };
  async function approve(who,operation,match){
    const box=who.page.locator('.coach-exchange');
    const select=box.locator('select');
    const value=await select.locator('option').filter({hasText:match}).first().getAttribute('value');
    await select.selectOption(value);
    assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const reply=who.page.waitForResponse(r=>r.url().endsWith('/api/office') && r.request().method()==='POST');
    await box.getByText('Review in wallet').click();
    assert.equal((await reply).status(),200);
    await who.page.locator('#status').filter({hasText:'Club office updated'}).waitFor();
    assert.equal(who.signed.at(-1).params.operation,operation);
  }
  await open(host);
  await approve(host,'appoint',/Appoint as coach/);
  await approve(host,'list',/List for rental.*250 test BB/);
  await open(guest);
  await approve(guest,'rent',/Reserve this coach/);
  await guest.page.getByText(/750 test BB available · 250 test BB held/).waitFor();
  await approve(guest,'deliver',/Collect report/);
  await guest.page.locator('.coach-exchange blockquote').waitFor();
  await restart();
  await open(host,true);
  assert.match(await host.page.locator('.coach-exchange h3').first().textContent(),/1225 test BB available/);
  assert.equal(await host.page.locator('.coach-exchange blockquote').count(),0);
  await open(guest,true);
  assert.match(await guest.page.locator('.coach-exchange blockquote').innerText(),/youngest available/);
});
