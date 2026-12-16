import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {render,publicHandout} from '../studies/relationships/build.mjs';

test('private study supports keyboard review and its separate public handout omits private records',async t=>{
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  for (const width of [320,390,1280]) {
    const p=await browser.newPage({viewport:{width,height:820}});
    const errors=[];
    p.on('request',request=>errors.push(request.url()));
    p.on('pageerror',err=>errors.push(err.message));
    await p.setContent(render());
    const controls=p.locator('main > details > summary');
    assert.equal(await controls.count(),6);
    await p.keyboard.press('Tab');
    assert.ok(await controls.first().evaluate(node=>node===document.activeElement));
    for (let i=1;i<6;i++) await controls.nth(i).press('Enter');
    for(const option of await p.locator('details details summary').all()) await option.press('Space');
    assert.equal(await p.locator('details[open]').count(),9);
    const body=await p.locator('main').innerText();
    for(const text of ['354 of 360','360 of 360','No talk','Debut · Season 1','Insufficient notice',
      'Refusal possible at expiry','one meeting · Playing time · Fixture 6']) assert.ok(body.includes(text),text);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    assert.doesNotMatch(render(),/privateNote|Former club confidential|naturalLoyalty|ambition|<script/i);
    const released=publicHandout();
    assert.doesNotMatch(released,/Sol Vale|Ari Cole|Ben Cole|Leo Reed|assessSeason|Debut|confidential|meeting|captain|promise|<script/i);
    await p.setContent(released);
    assert.equal(await p.locator('details').count(),0);
    assert.match(await p.locator('main').innerText(),/selection has not been announced/);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    assert.deepEqual(errors,[]);
    await p.close();
  }
});
