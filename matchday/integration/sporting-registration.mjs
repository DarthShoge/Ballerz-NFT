import {walletLogin} from './wallet-login.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { execFile,spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { GAME_WEEK_MS } from '../src/world-clock.js';
import { managerLoanJourney } from './manager-loan-browser.mjs';
import {signRolePromise} from './sign-development-promise.mjs';
import { playDueFixtures } from '../src/fixtures.js';
import { openStore } from '../src/local-store.js';
import { approveFixture } from '../src/fixture-appearance.js';
import {leagueExperience} from '../src/league-experience.js';
import { treasuryAddresses } from '../src/devnet-settlement.js';
import { buyerMessage } from '../public/buyer-message.js';
import { ed25519 } from '@noble/curves/ed25519';
import { DatabaseSync,backup } from 'node:sqlite';
import { loanAgreements } from '../src/loan-agreements.js';
import { loanApi } from '../src/loan-desk.js';
import { loanTraining } from '../src/loan-training.js';
import {trainingAccess,trainingOrder} from '../public/training-message.js';
import { recallMessage } from '../public/loan-message.js';

export async function registrationJourney(rpc,world,trial,journal,settle,managers) {
  const fixtureDb=join(world,'sporting.sqlite'), configFile=join(world,'sporting.json');
  const config={fixtureDb,saleLedger:join(world,'grants.sqlite'),validatorGenesis:await rpc.getGenesisHash(),sponsor:trial.listing.sponsor,
    bbMint:trial.listing.bbMint,players:{[trial.listing.playerMint]:'northbank-7'},
    wallets:{[trial.listing.seller]:'northbank',[trial.buyer]:'eastport'},journals:[journal]};
  const write=()=>writeFileSync(configFile,JSON.stringify(config));
  write();
  const env={...process.env,BALLERZ_DEVNET_RPC:rpc.rpcEndpoint,FIXTURE_DB:fixtureDb,
    BALLERZ_LOAN_OPERATOR:configFile,PORT:'0',HOST:'127.0.0.1',WORLD_START_UTC:new Date(Date.now()-50*GAME_WEEK_MS).toISOString()};
  const index=async()=>JSON.parse((await promisify(execFile)(process.execPath,
    [fileURLToPath(new URL('../scripts/register-transfers.mjs',import.meta.url)),configFile],{env})).stdout);
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{env,stdio:['ignore','pipe','pipe']});
  const closed=once(server,'exit');
  let browser;
  try {
    const [output]=await once(server.stdout,'data');
    const origin=String(output).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const login=await walletLogin(origin,managers.borrower);
    const parentLogin=await walletLogin(origin,managers.parent);
    async function api(path,token,body) {
      const response=await login.request(origin+'/api/fixtures'+path,{method:body===undefined?'GET':'POST',
        headers:token?{authorization:'Bearer '+token}:{},body:JSON.stringify(body)});
      const data=await response.json();assert.ok(response.ok,data.error);return data;
    }
    const {id,key}=await api('',null,{kickoffAt:Date.now()+3600000});
    const fixture=await api('/'+id,key);
    const away=await api('/'+id+'/join',fixture.invite,{});
    const [pending]=await index();
    assert.equal(pending.status,'pending');
    const currency=config.bbMint;
    config.bbMint=trial.listing.playerMint;
    write();
    await assert.rejects(index(),/different registration network, currency or sponsor/);
    config.bbMint=currency;
    write();
    assert.equal((await api('/'+id,key)).transfers[0].reference,pending.reference);
    browser=await chromium.launch();
    const page=await login.page(browser);
    await page.addInitScript(({id,key,wallet})=>sessionStorage.setItem('ballerz.'+wallet+'.fixture.'+id,key),{id,key:away.key,wallet:login.wallet});
    await page.goto(origin+'/?fixture='+id);
    const registration=page.locator('section.registration');
    await registration.getByText(/Awaiting finalized settlement/).waitFor();
    assert.equal(await registration.locator('code').textContent(),pending.reference);
    const receipt=await settle();
    // A restart can resume by reference alone, even if a wallet mapping changed
    // or the private financial journal is no longer available to this reader.
    config.journals=[];config.wallets={};write();
    const [final]=await index();
    assert.equal(final.reference,receipt.signature);
    assert.equal(final.effectiveAt,receipt.blockTime*1000);
    assert.equal(final.firstFixture,id);
    await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../scripts/enrol-retirement.mjs',import.meta.url)),
      fixtureDb,String(trial.listing.playerMint),'1','34'],{env});
    await registration.getByText(/First eligible fixture is this match/).waitFor();
    await page.getByLabel('Starting player').selectOption('eastport-7');
    await page.getByRole('button',{name:/Start Jude Kavan in place of/}).click();
    await page.getByLabel('Starting player').selectOption('northbank-7');
    await page.getByRole('button',{name:'View profile'}).click();
    await page.getByRole('dialog').getByText(/Year 1 retirement chance: 20%/).waitFor();
    await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();
    const submitted=page.waitForResponse(r=>r.url().endsWith('/ready') && r.request().method()==='POST');
    await page.getByRole('button',{name:'Submit team sheet'}).click();
    assert.equal((await submitted).status(),200);
    const sheet=await api('/'+id,away.key);
    assert.ok(sheet.plans[1].xi.includes('northbank-7'));
    assert.equal(sheet.transfers.length,1);
    const proposalFile=join(world,'proposed-loan.json');
    const startAt=Date.now()+3600000;
    writeFileSync(proposalFile,JSON.stringify({player:'northbank-7',borrower:'northbank',
      startAt,endAt:startAt+6*GAME_WEEK_MS,arrearsRecall:true}));
    const {stdout}=await promisify(execFile)(process.execPath,
      [fileURLToPath(new URL('../scripts/review-loan.mjs',import.meta.url)),configFile,proposalFile],{env});
    const proposal=JSON.parse(stdout);
    assert.equal(proposal.status,'proposal');
    assert.equal(proposal.parent,'eastport');
    assert.equal(proposal.ownerWallet,String(trial.buyer));
    assert.equal(proposal.ownershipReference,receipt.signature);
    assert.equal(proposal.borrowerWageBps,10000);
    assert.deepEqual((await api('/'+id,away.key)).plans,sheet.plans);
    config.loanManagers={eastport:String(managers.parent.publicKey),northbank:String(managers.borrower.publicKey)};
    config.wallets=Object.fromEntries(Object.entries(config.loanManagers).map(([club,wallet])=>[wallet,club]));
    write();
    // A title can only carry one signed role. Exercise the other choice on an isolated
    // copy of the same finalized purchase, still verifying against the real validator.
    const source=new DatabaseSync(fixtureDb,{readOnly:true}),copy=join(world,'playing-time.sqlite');
    try {await backup(source,copy);} finally {source.close();}
    const playingDb=new DatabaseSync(copy);
    try {
      const settings={...JSON.parse(JSON.stringify(config)),genesis:await rpc.getGenesisHash()};
      const training=loanTraining(playingDb,()=>settings,Date.now,rpc);
      await signRolePromise(browser,origin,managers.parent,receipt.signature,training);
    } finally {playingDb.close();}
    const promiseId=await signRolePromise(browser,origin,managers.parent,receipt.signature);
    const issue=()=>promisify(execFile)(process.execPath,
      [fileURLToPath(new URL('../scripts/propose-loan.mjs',import.meta.url)),configFile,proposalFile],{env});
    const agreement=JSON.parse((await issue()).stdout);
    assert.equal(agreement.terms.developmentPromise,promiseId);
    assert.equal(JSON.stringify(agreement).includes('Qualifying focused skill'),false);
    const rateFile=join(world,'winger-rate.json');
    const assessmentFile=join(world,'wage-assessment.json');
    writeFileSync(assessmentFile,JSON.stringify({mint:trial.listing.playerMint,ability:250,reference:'validator-mint-assessment'}));
    await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../scripts/observe-wages.mjs',import.meta.url)),
      'assess',configFile,assessmentFile],{env});
    writeFileSync(rateFile,JSON.stringify({mint:trial.listing.playerMint,year:1,annualBB:5000}));
    const publishRate=()=>promisify(execFile)(process.execPath,
      [fileURLToPath(new URL('../scripts/publish-wage-rate.mjs',import.meta.url)),configFile,rateFile],{env});
    assert.deepEqual((await publishRate()).stdout,(await publishRate()).stdout);
    // The running matchday service samples newly registered titles without
    // manager traffic or an operator submitting a weekly file.
    const sampleDb=new DatabaseSync(fixtureDb,{readOnly:true});
    try {
      const sample=sampleDb.prepare('SELECT source FROM wage_sample_sources WHERE mint=? AND week=51');
      const deadline=Date.now()+75000;
      while (!sample.get(String(trial.listing.playerMint)) && Date.now()<deadline)
        await new Promise(resolve=>setTimeout(resolve,250));
      assert.equal(sample.get(String(trial.listing.playerMint))?.source,'mint assessment');
    } finally { sampleDb.close(); }
    writeFileSync(rateFile,JSON.stringify({mint:trial.listing.playerMint,year:2}));
    const published=JSON.parse((await publishRate()).stdout);
    assert.equal(published.annualBB,5000);
    assert.deepEqual(published.evidence.readings.map(r=>r.week),[51]);
    assert.equal(published.evidence.readings[0].reference,'validator-mint-assessment');
    assert.deepEqual(JSON.parse((await publishRate()).stdout),published);
    assert.equal(JSON.parse((await issue()).stdout).terms.id,agreement.terms.id);
    const kickoffAt=startAt+3600000;
    const loanGame=await api('',null,{kickoffAt});
    const path='/'+loanGame.id;
    const previous=await api(path,loanGame.key);
    const parent=await api(path+'/join',previous.invite,{});
    const parentXI={...previous.defaults[1],xi:previous.defaults[1].xi.map(p=>p==='eastport-7'?'northbank-7':p)};
    assert.ok((await api(path+'/ready',parent.key,parentXI)).ready[1]);
    await managerLoanJourney(browser,origin,agreement,managers,async()=>{
      assert.deepEqual((await api(path,parent.key)).plans[1],parentXI);
    },async()=>{
      const ledger=new DatabaseSync(fixtureDb,{readOnly:true});
      let session;
      try {
        session=ledger.prepare("SELECT id FROM focused_sessions WHERE mint=? AND skill='passing' AND status='reserved'")
          .get(String(trial.listing.playerMint)).id;
      } finally { ledger.close(); }
      const file=join(world,'passing-result.json');
      writeFileSync(file,JSON.stringify({session,mint:String(trial.listing.playerMint),weight:100,beforeAbility:250,ability:250,
        skillChange:{skill:'passing',beforeMilli:15000,afterMilli:15250}}));
      await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../scripts/finish-training.mjs',import.meta.url)),
        configFile,session,'completed',file],{env});
    });
    const recovered=JSON.parse((await issue()).stdout);
    assert.equal(recovered.terms.id,agreement.terms.id);
    assert.equal(recovered.status,'scheduled');
    assert.ok(recovered.parentApproved && recovered.borrowerApproved && recovered.confirmedAt);
    const borrowerView=await api(path,loanGame.key);
    assert.equal(borrowerView.ready[1],false);
    assert.ok(borrowerView.clubs[0].squad.some(p=>p.id==='northbank-7'));
    assert.ok(!JSON.stringify(borrowerView).includes(agreement.terms.id));
    assert.deepEqual((await api('/'+id,away.key)).plans,sheet.plans);
    const borrowerPage=await login.page(browser);
    await borrowerPage.addInitScript(({id,key,wallet})=>sessionStorage.setItem('ballerz.'+wallet+'.fixture.'+id,key),{...loanGame,wallet:login.wallet});
    await borrowerPage.goto(origin+'/?fixture='+loanGame.id);
    await borrowerPage.getByText(/On loan to Northbank Athletic for this fixture/).waitFor();
    const ready=borrowerPage.waitForResponse(r=>r.url().endsWith('/ready') && r.request().method()==='POST');
    await borrowerPage.getByRole('button',{name:'Submit team sheet'}).click();
    assert.equal((await ready).status(),200);
    assert.ok((await api(path,loanGame.key)).plans[0].xi.includes('northbank-7'));
    await borrowerPage.close();
    const accounts=await treasuryAddresses(trial.listing.sponsor,[managers.borrower.publicKey,managers.parent.publicKey]);
    const store=openStore(fixtureDb);
    try {
      approveFixture(store,accounts,loanGame.id,Date.now(),{league:true});
      await api(path+'/ready',parent.key,borrowerView.defaults[1]);
      const row=store.read(loanGame.id);
      assert.ok(store.update(loanGame.id,row.version,{...JSON.parse(row.state),matchSeed:42}));
      await playDueFixtures(store,kickoffAt);
      await playDueFixtures(store,kickoffAt+900000);
      const result=JSON.parse(store.read(loanGame.id).state).result;
      const minutes=result.performances[0].find(p=>p.playerId==='northbank-7').minutes;
      assert.ok(minutes>0);
      const ledger=new DatabaseSync(fixtureDb);
      try {
        const epoch=store.worldStart();
        const week=epoch+Math.floor((kickoffAt-epoch)/GAME_WEEK_MS)*GAME_WEEK_MS;
        const experience=leagueExperience(ledger).week(String(trial.listing.playerMint),week);
        assert.equal(Math.round(experience.playedMs/60000),minutes);
        assert.equal(experience.creditedMs,Math.min(experience.playedMs,5400000));
        assert.ok(experience.roles.every(r=>r.skills.includes('decisions') || r.skills.includes('offBall')));
        const page=await parentLogin.page(browser);
        try {
          const manager=managers.parent, wallet=String(manager.publicKey);
          await page.exposeFunction('signExperienceReport',bytes=>{
            const text=Buffer.from(bytes).toString();
            assert.ok(text.startsWith('View my Ballerz training report\n'+origin+'\nWallet: '+wallet+'\n'));
            assert.ok(text.endsWith('Read-only access to training, skill changes and credited league minutes.'));
            return [...ed25519.sign(Uint8Array.from(bytes),manager.secretKey.slice(0,32))];
          });
          await page.goto(origin+'/training.html');
          await page.evaluate(wallet=>{
            window.solflare={publicKey:wallet,connect:async()=>({publicKey:wallet}),
              signMessage:async bytes=>Uint8Array.from(await window.signExperienceReport([...bytes]))};
          },wallet);
          await page.getByRole('button',{name:'Open training report with Solflare'}).click();
          await page.locator('#roles li').first().waitFor();
          assert.equal(await page.locator('#roles li').count(),experience.roles.length);
          assert.ok((await page.locator('#minutes').textContent()).startsWith(
            (experience.creditedMs/60000).toLocaleString('en-US',{maximumFractionDigits:1})+' of 90'));
          assert.equal(await page.locator('#loan-work').isVisible(),false);
          // The fixture worker above ran at the future kickoff. Read the same
          // SQLite report after that final whistle, while the loan is active.
          const settings={...JSON.parse(JSON.stringify(config)),genesis:await rpc.getGenesisHash()};
          const training=loanTraining(ledger,()=>settings,()=>kickoffAt+900000);
          const borrowingWallet=String(managers.borrower.publicKey);
          const sign=text=>Buffer.from(ed25519.sign(Buffer.from(text),managers.borrower.secretKey.slice(0,32))).toString('base64');
          const ticket=training.challenge(borrowingWallet,origin);
          const borrowingReport=training.read({wallet:borrowingWallet,nonce:ticket.nonce,
            signature:sign(trainingAccess(origin,borrowingWallet,ticket))},origin);
          const player=borrowingReport.players.find(p=>p.mint===String(trial.listing.playerMint));
          const order={action:'book',id:randomUUID(),wallet:borrowingWallet,club:borrowingReport.club,
            genesis:borrowingReport.genesis,sponsor:borrowingReport.sponsor,week:borrowingReport.week,
            player:player.player,mint:player.mint,authority:player.authority,skill:'passing'};
          training.submit(order,sign(trainingOrder(origin,order)),origin);
          assert.equal(training.finish(order.id,'completed').status,'completed');
          await page.route('**/api/loans/training**',async route=>{
            const req=route.request();
            const response=await loanApi(new Request(req.url(),{method:req.method(),headers:{...await req.allHeaders(),host:new URL(origin).host},
              body:req.postData()}),{training});
            await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
          });
          await page.getByRole('button',{name:'Open training report with Solflare'}).click();
          const elapsed=(experience.playedMs/60000).toLocaleString('en-US',{maximumFractionDigits:1});
          await page.getByText(elapsed+' league minutes across 1 appearance.').waitFor();
          await page.getByText(/Unused substitute in 0 recorded league fixtures/).waitFor();
          await page.getByText('1 completed session across 1 training week.').waitFor();
          // This session is before the signed window opens next game week.
          await page.getByText(/Passing · 0 qualifying weeks recorded towards 4/).waitFor();
          await page.getByText('Compare a development remedy',{exact:true}).click();
          await page.getByLabel('Weeks still owed when the loan started').fill('1');
          await page.getByRole('checkbox',{name:'Passing',exact:true}).check();
          await page.getByText('0 qualifying weeks recorded. 1 week remains.').waitFor();
          await page.getByRole('checkbox',{name:/Week starting .*Passing/}).check();
          await page.getByText('1 qualifying week recorded. The scenario target is covered.').waitFor();
          await page.getByText('Compare a playing-time remedy',{exact:true}).click();
          await page.getByLabel('Minutes still owed when the loan started').fill('1');
          const cutoff=page.getByLabel('Original review cutoff');
          const fillCutoff=async ms=>cutoff.fill(await page.evaluate(value=>{
            const input=document.createElement('input');input.type='datetime-local';input.valueAsNumber=value;
            return input.value;
          },ms));
          await fillCutoff(kickoffAt-1);
          assert.match(await page.locator('#remedy-result').textContent(),/^1 minute/);
            await page.getByLabel('Minutes still owed when the loan started').fill('0');
            await page.getByLabel('Additional seconds owed').fill('0.001');
            await page.getByText('Less than 1 minute remains at this cutoff.').waitFor();
          await fillCutoff(kickoffAt);
          await page.getByText('Recorded loan minutes cover the scenario target by this cutoff.').waitFor();
          await page.getByRole('button',{name:'Close report'}).click();
          assert.equal(await page.locator('#loan-play').textContent(),'');
          assert.equal(await cutoff.inputValue(),'');
          assert.equal(await page.locator('#qualifying-weeks').textContent(),'');
          assert.equal(await page.locator('#weeks-result').textContent(),'');
            assert.equal(await page.getByLabel('Additional seconds owed').inputValue(),'');
          assert.equal(await page.locator('#remedy-result').textContent(),'');
        } finally {await page.close();}
      } finally {ledger.close();}
      const url=origin+'/api/loans/'+agreement.terms.id;
      assert.equal((await (await login.request(url)).json()).matchMinutes,minutes);
    } finally {store.close();}
    const buyerPage=await login.page(browser);
    await buyerPage.goto(origin);
    await buyerPage.getByRole('link',{name:'Transfer listings'}).click();
    await buyerPage.getByRole('link',{name:'Review loan and suspension terms'}).click();
    await buyerPage.getByText(/Inherited parent wage share 0%/).waitFor();
    await buyerPage.getByText(/Arrears recall clause/).waitFor();
    const acknowledge=buyerPage.getByRole('button',{name:'Acknowledge terms with Solflare'});
    assert.equal(await acknowledge.isDisabled(),true);
    await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../scripts/record-suspension.mjs',import.meta.url)),
      configFile,String(trial.listing.playerMint),'1'],{env});
    await buyerPage.getByRole('button',{name:'Refresh review'}).click();
    await buyerPage.getByText(/1 match.*Verified/).waitFor();
    let [{report}]=await (await login.request(origin+'/api/buyer-reviews')).json();
    await buyerPage.getByText(/Year 1 retirement chance: 20%.*A buyer starts a new service spell/).waitFor();
    const wallet=String(managers.borrower.publicKey);
    await buyerPage.exposeFunction('reviewSignature',bytes=>{
      assert.equal(Buffer.from(bytes).toString(),buyerMessage(report,wallet));
      return [...ed25519.sign(Uint8Array.from(bytes),managers.borrower.secretKey.slice(0,32))];
    });
    await buyerPage.evaluate(wallet=>{
      window.solflare={publicKey:wallet,connect:async()=>({publicKey:wallet}),
        signMessage:async bytes=>Uint8Array.from(await window.reviewSignature([...bytes]))};
    },wallet);
    await acknowledge.click();
    await buyerPage.getByText('Sporting terms acknowledged for '+wallet+'.').waitFor();
    assert.ok(!JSON.stringify(report).includes(agreement.terms.id));

    const staleSignature=Buffer.from(ed25519.sign(Buffer.from(buyerMessage(report,wallet)),
      managers.borrower.secretKey.slice(0,32))).toString('base64');
    const servingKickoff=kickoffAt+GAME_WEEK_MS;
    const serving=await api('',null,{kickoffAt:servingKickoff});
    const servingPath='/'+serving.id;
    const opponent=await api(servingPath+'/join',(await api(servingPath,serving.key)).invite,{});
    const matchStore=openStore(fixtureDb);
    try {
      approveFixture(matchStore,accounts,serving.id);
      const suspendedPage=await login.page(browser);
      await suspendedPage.addInitScript(({id,key,wallet})=>sessionStorage.setItem('ballerz.'+wallet+'.fixture.'+id,key),{...serving,wallet:login.wallet});
      await suspendedPage.goto(origin+'/?fixture='+serving.id);
      await suspendedPage.getByText(/Suspended for this fixture/).waitFor();
      await suspendedPage.close();
      const view=await api(servingPath,serving.key);
      assert.ok(view.clubs.every(club=>club.squad.every(p=>p.id!=='northbank-7')));
      await api(servingPath+'/ready',serving.key,view.defaults[0]);
      await api(servingPath+'/ready',opponent.key,view.defaults[1]);
      const row=matchStore.read(serving.id);
      assert.ok(matchStore.update(serving.id,row.version,{...JSON.parse(row.state),matchSeed:42}));
      await playDueFixtures(matchStore,servingKickoff);
      await playDueFixtures(matchStore,servingKickoff+900000);
      const final=JSON.parse(matchStore.read(serving.id).state).result;
      assert.ok(final.engineVersion && !final.kind);
      assert.ok(final.performances.flat().every(p=>p.playerId!=='northbank-7'));
    } finally {matchStore.close();}
    const staleReview=await login.request(origin+'/api/buyer-reviews/acknowledge',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet,mint:trial.listing.playerMint,signature:staleSignature})});
    assert.equal(staleReview.status,409);
    [{report}]=await (await login.request(origin+'/api/buyer-reviews')).json();
    assert.equal(report.suspension.remaining,0);
    await buyerPage.getByRole('button',{name:'Refresh review'}).click();
    await buyerPage.getByText(/0 matches · Verified/).waitFor();
    // Run the real API and validator with a game clock at the four-week boundary.
    // Seed a closed wage balance in this disposable fixture, as payroll settlement
    // and partial/full repayment are exercised separately in wage-payroll.mjs.
    const db=new DatabaseSync(fixtureDb), recallPage=await parentLogin.page(browser);
    try {
      const now=startAt+4*GAME_WEEK_MS;
      const settings={...JSON.parse(JSON.stringify(config)),genesis:await rpc.getGenesisHash()};
      const desk=loanAgreements(db,rpc,()=>settings,()=>now);
      db.prepare('INSERT INTO wage_closings VALUES(?,?,?,?,?,?,?,?)').run('northbank',1,'100','40','60','0',receipt.slot,now);
      const endpoint='/api/loans/'+agreement.terms.id;
      await recallPage.route('**'+endpoint+'**',async route=>{
        const input=route.request();
        const response=await loanApi(new Request(input.url(),{method:input.method(),headers:input.headers(),
          body:input.postData()??undefined}),desk);
        await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
      });
      const parentKey=String(managers.parent.publicKey);
      const offer=desk.get(agreement.terms.id).recall;
      await recallPage.exposeFunction('signRecall',bytes=>{
        assert.equal(Buffer.from(bytes).toString(),recallMessage(agreement.terms,offer.parent,offer.expiresAt));
        return [...ed25519.sign(Uint8Array.from(bytes),managers.parent.secretKey.slice(0,32))];
      });
      await recallPage.addInitScript(address=>{
        window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
          signMessage:async bytes=>Uint8Array.from(await window.signRecall([...bytes]))};
      },parentKey);
      await recallPage.goto(origin+agreement.reviewPath);
      await recallPage.getByRole('button',{name:'Connect Solflare'}).click();
      await recallPage.getByRole('button',{name:'Request recall'}).click();
      await recallPage.getByText(/Recall requested. The loan continues/).waitFor();
      const checkpoint=await desk.captureRecallCutoff();
      assert.equal(checkpoint.captured,1);
      assert.equal(checkpoint.blockhash,(await rpc.getBlock(checkpoint.slot,{
        commitment:'finalized',transactionDetails:'none',rewards:false,maxSupportedTransactionVersion:0})).blockhash);
      assert.deepEqual(await desk.captureRecallCutoff(),{captured:0});
      await recallPage.reload();
      await recallPage.getByText('Recall requested. Checking wage payments through finalized Solana slot '+checkpoint.slot+'. The loan continues.').waitFor();
      assert.equal(desk.get(agreement.terms.id).status,'active');
      assert.equal(desk.buyers.list()[0].report.loans[0].recallPending,true);
    } finally {await recallPage.close();db.close();}
    // The pending request changes the inherited terms and requires a fresh acknowledgement.
    const beforeRecall=buyerMessage(report,wallet);
    [{report}]=await (await login.request(origin+'/api/buyer-reviews')).json();
    assert.notEqual(buyerMessage(report,wallet),beforeRecall);
    await buyerPage.getByRole('button',{name:'Refresh review'}).click();
    await buyerPage.getByText(/Recall requested/).waitFor();
    const refreshed=buyerPage.waitForResponse(r=>r.url().endsWith('/acknowledge'));
    await acknowledge.click();
    assert.equal((await refreshed).status(),200);
    await buyerPage.close();
    return receipt;
  } finally {
    try { await browser?.close(); } finally { server.kill(); await closed; }
  }
}
