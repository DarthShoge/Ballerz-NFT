// #266, #271. Local browser fixture. No wallet, network or club writes.
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {formations,formationCoordinates,formationSlots} from '../src/match-formations.js';
import {tactics} from '../src/football.js';
import {draw} from '../src/recruitment-pool.js';
import {preset,squad} from '../public/recruitment-rules.js';
import {assistantXI} from '../src/coast-assistant.js';
import {officeView} from '../src/scout-view.js';
import {specialistDesk} from '../src/specialists.js';
import {startDraft,recruitment} from '../src/coast-recruitment.js';

const players=squad(draw('test'),preset('free')).map(p=>({...p,ability:200,profile:p.role,
  kind:'club-bound',wage:0,recruitmentBB:0,draftAttributes:p.attributes}));
const reasons=[];
const plan=assistantXI(players,{}, {formation:'4-4-2',tactic:'press'},{},reasons);
const club={id:'demo',role:'owner',name:'Demo',squad:{active:true,players,academy:[],
  recruitment:{season:1},assistant:'both',suggestedXI:{...plan,reasons}}};
const draft=recruitment({id:'demo',version:1,recruitment:startDraft(1),forecastKey:'test'},undefined,()=>{},'cheap');
const office=officeView({wallet:'demo',clubs:[structuredClone(club)]});
club.specialists=specialistDesk({active:true,version:1,recruitment:{season:'demo',receipt:{}}},
  'demo',0,0,Date.now(),office.clubs[0].squad.players,[]);
const pending={wallet:'demo',clubs:[{...club,squad:{recruitment:{season:1,pending:true},assistant:'scout'}}]};
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{});
try{
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const {pathname,origin}=new URL(route.request().url());
    if(origin!=='https://test.invalid')return route.abort();
    const send=(body,contentType='text/javascript')=>route.fulfill({body,contentType});
    if(pathname==='/')return send('<link rel="stylesheet" href="/desk.css"><body class="desk"></body>','text/html');
    if(pathname==='/api/formations')return route.fulfill({json:{formations,formationCoordinates,formationSlots,tactics}});
    if(pathname==='/api/division/draft')return route.fulfill({json:draft});
    if(pathname==='/api/office'){
      assert.equal(route.request().method(),'GET');
      return route.fulfill({json:page.url().includes('recruit.html')?pending:office});
    }
    if(pathname==='/loan-wallet.js')return send('export async function connectLoanWallet(){throw Error("Declined")}');
    if(pathname==='/vendor/solana.js')return send('');
    if(!/^\/[a-z-]+\.(js|css|html)$/.test(pathname))return route.abort();
    const file=await readFile(new URL('../public'+pathname,import.meta.url),'utf8');
    if(pathname.endsWith('.html'))return send(file.replace('<body>','<body data-wallet="demo">'),'text/html');
    return send(file,pathname.endsWith('.css')?'text/css':'text/javascript');
  });
  for(const width of [360,1280]){
    await page.setViewportSize({width,height:800});
    await page.goto('https://test.invalid/');
    const result=await page.evaluate(async club=>{
      const {staffPanel,scoutBrief}=await import('/assistant.js');
      const example={name:'A',range:[400,600],attributes:{passing:12}};
      document.body.append(staffPanel({},club,{players:[],report:[{week:1,assistant:true,name:'A',skill:'passing',
        status:'reserved',focus:{other:'firstTouch',development:true}}]},1));
      return [scoutBrief([example,{...example,name:'B',attributes:{passing:9}}],['passing']),
        scoutBrief([{...example,range:null}],['passing']),
        staffPanel({},{...club,role:'manager'}).querySelectorAll('button').length];
    },club);
    assert.match(result[0],/A leads/);
    assert.deepEqual(result.slice(1),['',0]);
    await page.locator('.staff > summary').press('Enter');
    assert.match(await page.locator('.staff').innerText(),/Development priority/);
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await page.getByText(/Browse specialists/).click();
    const dialog=page.getByRole('dialog');
    assert.equal(await dialog.locator('article').count(),7);
    const career=dialog.locator('.coach-career').first();
    await career.locator('summary').press('Enter');
    assert.match(await career.innerText(),/Forward selection · Trainee/);
    assert.match(await career.innerText(),/0 verified weeks/);
    await career.locator('summary').press('Enter');
    await dialog.getByRole('button',{name:/Amadou Diallo/}).click();
    await dialog.getByLabel('Scouting quality').selectOption('good');
    assert.match(await dialog.innerText(),/700 test BB remaining/);
    await dialog.getByLabel('Duration').selectOption('week');
    assert.match(await dialog.innerText(),/460 test BB remaining/);
    assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth));
    await dialog.getByRole('button',{name:/Rui Silva/}).click();
    assert.match(await dialog.innerText(),/650 test BB remaining/);
    await dialog.getByRole('button',{name:/Maya Patel/}).click();
    assert.match(await dialog.innerText(),/750 test BB remaining/);
    await dialog.getByLabel('Permission').selectOption('delegate');
    assert.ok(await dialog.getByText('Review in wallet').isDisabled());
    await dialog.getByLabel('Player',{exact:true}).selectOption({index:1});
    await dialog.getByLabel('Duration').selectOption('week');
    await dialog.getByLabel('Rest day',{exact:false}).selectOption('4');
    assert.match(await dialog.innerText(),/550 test BB remaining/);
    assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth));
    await dialog.getByText('Review in wallet').click();
    await dialog.getByText(/Declined/).waitFor();
    await dialog.getByText('Close').click();
    await page.locator('.staff > label select').selectOption('off');
    assert.match(await page.locator('.staff').innerText(),/manual training plans stay in place/);
    await page.getByText('Dismiss assistant').click();
    await page.getByText(/Declined Reload club/).waitFor();
    assert.ok(await page.getByRole('link',{name:'Reload club'}).evaluate(e=>e===document.activeElement));
    await page.getByText('Review in role planner').click();
    await page.getByText(/Try assistant XI/).click();
    assert.equal(await page.locator('#tactic').inputValue(),'press');
    assert.match(await page.locator('#saved').innerText(),/Unsaved changes/);
    assert.deepEqual((await page.locator('#shirts button').evaluateAll(bs=>bs.map(b=>b.dataset.player))).sort(),[...plan.xi].sort());
    await page.goto('https://test.invalid/squad.html#club=demo');
    await page.locator('#rows button').first().click();
    await page.locator('#profile .rating-profile').waitFor();
    assert.match(await page.locator('#profile .rating-profile').innerText(),/Technical ★/);
    assert.match(await page.locator('#profile .rating-profile').innerText(),/Potential ★/);
    assert.match(await page.locator('#profile .rating-profile dd span').first().textContent(),/\d+–\d+/);
    assert.equal(await page.locator('#profile meter').count(),0);
    await page.goto('https://test.invalid/recruit.html');
    await page.locator('#shortlist .scout-stars').first().waitFor();
    await page.locator('#shortlist .stat b .rating-band').first().waitFor();
    assert.equal(await page.locator('#shortlist .scout-stars').count(),6);
    assert.match(await page.locator('#shortlist .stat b').first().innerText(),/\d+–\d+/);
    await page.locator('#shortlist summary').first().click();
    assert.match(await page.locator('#shortlist .rating-profile').first().innerText(),/individual sessions/);
    await page.locator('#tiers button').nth(1).click();
    assert.equal(await page.locator('#shortlist .stat b .rating-band').count(),0);
    assert.doesNotMatch(await page.locator('#shortlist .stat b').first().innerText(),/–/);
    const readings=await page.evaluate(async()=>{
      const {skillText,readScout}=await import('/player-ratings.js');
      return [[40,60],[45,55],[45,50],[47]].map(passing=>{
        const player=readScout({assessment:{ranges:{passing}}});
        return skillText(player,'passing');
      });
    });
    assert.deepEqual(readings,['40–60','45–55','45–50','47']);
    assert.deepEqual(errors,[]);
    console.log('Staff Room passed at '+width+'px');
  }
}finally{await browser.close();}
