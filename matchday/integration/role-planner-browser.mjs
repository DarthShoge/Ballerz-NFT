import {walletLogin} from './wallet-login.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

test('a manager checks proposed keeper promises from Match centre and can revise the draft',async()=>{
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:':memory:'},stdio:['ignore','pipe','pipe']});
  const stopped=once(server,'close');
  let browser;
  try {
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Matchday startup failed.');})]);
    const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const login=await walletLogin(origin);
    browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
    for (const width of [390,1280]) {
      const page=await login.page(browser,{viewport:{width,height:844}});
      await page.goto(origin);await page.getByRole('link',{name:'Role planner'}).click();
      const add=page.getByRole('button',{name:'Add to draft'});
      const players=page.getByLabel('Player',{exact:true});
      const pitch=page.getByRole('group',{name:'Reference eleven'});
      const formation=page.getByLabel('Formation',{exact:true});
      const shapes=await formation.locator('option').allTextContents();
      const catalog=await (await page.request.get(origin+'/api/clubs')).json();
      for (const shape of shapes) {
        await formation.selectOption(shape);
        assert.equal(await page.locator('#pitch-shape').innerText(),shape);
        assert.equal(await pitch.getByRole('button').count(),11);
        const slots=await pitch.locator('.surname').allTextContents();
        assert.deepEqual(slots.map(text=>text.split(' · ')[0]).sort(),[...catalog.formationSlots[shape]].sort());
        for (const marker of await pitch.getByRole('button').all()) await marker.click({trial:true});
      }
      await formation.selectOption('4-4-2');
      const pitchBox=await pitch.boundingBox(),roleBox=await page.locator('.role-sheet').boundingBox();
      if (width===1280) assert.ok(pitchBox.x+pitchBox.width<=roleBox.x);
      else assert.ok(pitchBox.y+pitchBox.height<=roleBox.y);
      await pitch.getByRole('button',{name:'Leon Farrow, GK'}).click();
      assert.equal(await players.inputValue(),'northbank-1');
      const start=page.getByLabel('Promise starts at fixture',{exact:true});
      const range=page.locator('#window-range');
      assert.equal(await range.innerText(),'Review window: fixtures 1–6');
      await start.fill('3');
      assert.equal(await range.innerText(),'Review window: fixtures 3–8');
      const startBox=await start.boundingBox(),rangeBox=await range.boundingBox();
      assert.ok(rangeBox.x>=startBox.x+startBox.width && rangeBox.y<startBox.y+startBox.height);
      await start.fill('');
      assert.equal(await range.innerText(),'');
      assert.equal(await add.isDisabled(),true);
      await start.fill('1');
      await page.getByText('Fits your plan',{exact:true}).waitFor();
      await add.click();
      assert.equal(await add.isDisabled(),true);
      await page.getByRole('button',{name:'Review Leon Farrow · Fixtures 1–6'}).click();
      const outcome=page.locator('#review-outcome');
      const record=page.getByRole('button',{name:'Record fixture'});
      const progress=page.locator('#review-progress');
      await outcome.selectOption('injury');await record.click();
      assert.match(await progress.innerText(),/after 6 more eligible fixtures/);
      await outcome.selectOption('own-forfeit');
      for (let i=0;i<6;i++) await record.click();
      assert.match(await progress.innerText(),/Concern open. Remedy in progress/);
      await outcome.selectOption('played');
      for (let i=0;i<6;i++) {await page.getByLabel('Minutes played').fill('60');await record.click();}
      assert.match(await progress.innerText(),/Concern cleared/);
      await page.getByRole('button',{name:'Undo last entry'}).click();
      assert.match(await progress.innerText(),/Concern open.*300 of 360.*1 more eligible fixture\./);
      await page.getByRole('button',{name:'Finn Aubry, GK'}).click();
      assert.equal(await players.inputValue(),'northbank-12');
      assert.equal(await pitch.locator('[aria-pressed=true]').count(),0);
      await page.getByText('180 minutes short',{exact:true}).waitFor();
      assert.match(await page.locator('#explanation').textContent(),/540 of 720/);
      assert.equal(await add.isDisabled(),true);
      assert.equal(await page.locator('#promises li').count(),1);
      await page.getByRole('button',{name:'Try Rotation · 180 minutes'}).click();
      assert.equal(await page.getByRole('radio',{name:/Rotation/}).isChecked(),true);
      await page.getByText('Fits exactly').waitFor();
      await page.getByText('Your goalkeepers use all 540 minutes in fixtures 1–6.').waitFor();
      assert.equal(await page.locator('#promises li').count(),1);
      await add.click();
      assert.match(await page.locator('#summary').textContent(),/540 league minutes planned/);
      if (width===390) await page.getByRole('link',{name:'View planned promises'}).click();
      await page.getByLabel('Club',{exact:true}).selectOption('eastport');
      assert.equal(await progress.isVisible(),false);
      assert.equal(await progress.textContent(),'');
      assert.equal(await page.locator('#review-evidence li').count(),0);
      assert.equal(await page.locator('#review-history li').count(),0);
      assert.equal(await page.locator('#review-heading').textContent(),'');
      assert.equal(await pitch.getByRole('button',{name:'Leon Farrow, GK'}).count(),0);
      await page.getByText('Choose a player and add an accepted role to start your draft.').waitFor();
      await page.getByRole('radio',{name:/Regular/}).check();
      for (const id of catalog.defaults[1].xi.filter(id=>catalog.clubs[1].squad.find(p=>p.id===id).position==='FW')) {
        await players.selectOption(id);
        await add.click();
      }
      await formation.selectOption('4-2-3-1');
      await page.getByText('Draft exceeds capacity',{exact:true}).waitFor();
      assert.match(await page.locator('#explanation').innerText(),/540 of 720/);
      assert.equal(await add.isDisabled(),true);
      await page.getByLabel('Formation',{exact:true}).selectOption('3-5-2');
      await page.getByText(/is in your draft/).waitFor();
      await page.getByLabel('Club',{exact:true}).selectOption('northbank');
      assert.equal(await page.getByLabel('Formation',{exact:true}).inputValue(),'4-4-2');
      assert.equal(await page.locator('#promises li').count(),2);
      await page.getByRole('button',{name:'Review Leon Farrow · Fixtures 1–6'}).click();
      assert.match(await progress.innerText(),/Concern open.*300 of 360/);
      await page.getByRole('button',{name:'Remove Finn Aubry'}).click();
      await players.selectOption('northbank-12');
      assert.equal(await page.getByRole('button',{name:'Finn Aubry, GK'}).getAttribute('aria-pressed'),'true');
      await page.getByRole('radio',{name:/Development/}).check();
      await page.getByLabel('First training week').fill('3');
      await page.getByText('Review window: weeks 3–8',{exact:true}).waitFor();
      await add.click();
      assert.match(await page.locator('#summary').textContent(),/4 sessions/);
      await page.getByRole('button',{name:'Review Finn Aubry · Weeks 3–8'}).click();
      await page.getByLabel('Week 3 outcome').selectOption('trained');
      await page.getByRole('button',{name:'Record week'}).click();
      assert.match(await progress.innerText(),/1 of 4 training weeks.*5 more eligible weeks/);
      await page.getByText('Why these roles?',{exact:true}).click();
      await page.getByLabel('Age for this scenario').fill('101');
      assert.equal(await add.isDisabled(),true);
      await page.getByRole('button',{name:'Finn Aubry, GK'}).click();
      assert.equal(await page.getByLabel('Age for this scenario').inputValue(),'101');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.close();
    }
  } finally {
    try {await browser?.close();} finally {server.kill();await stopped;}
  }
});
