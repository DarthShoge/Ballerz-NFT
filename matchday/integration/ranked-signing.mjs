import assert from 'node:assert/strict';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {execFile,spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {walletLogin} from './wallet-login.mjs';
import {promisify} from 'node:util';
import {Keypair,PublicKey,SystemProgram,Transaction,sendAndConfirmTransaction} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID,getAccount,getAssociatedTokenAddressSync as ata} from '@solana/spl-token';
import {rankingFixture} from './ranking-fixture.mjs';
import {openGrantLedger} from '../src/grant-ledger.js';
import {reviewGrantPurchase} from '../src/purchase-sponsorship.js';
import {fixedMint,signTrial,settleTrial} from '../scripts/transfer-trial.mjs';

async function checkInbox(f,buyer,prospect){
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:f.file},stdio:['ignore','pipe','inherit']});
  const stopped=once(server,'close');
  let browser;
  try{
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Startup failed.');})]);
    const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const owner=await walletLogin(origin,buyer),other=await walletLogin(origin,f.keys.eastport);
    assert.equal((await (await other.request(origin+'/api/intake')).json()).ranking.mine,undefined);
    const report=await (await owner.request(origin+'/api/intake')).json();
    assert.equal(report.ranking.mine.length,2);
    assert.ok(!JSON.stringify(report).includes(f.claims[0]));
    browser=await chromium.launch();
    const page=await owner.page(browser,{viewport:{width:390,height:840}});
    await page.goto(origin+'/intake.html');
    await page.locator('#holds').getByText(/Signed and registered/).waitFor({timeout:10000});
    assert.ok((await page.locator('#holds').textContent()).includes(prospect.name));
    await page.locator('#holds').getByText(/No award/).waitFor();
  }finally{
    try{await browser?.close();}finally{server.kill();await stopped;}
  }
}

export async function rankedSigningJourney(t,rpc,payer){
  const buyer=Keypair.generate(),seller=Keypair.generate(),wallet=String(buyer.publicKey);
  const genesis=await rpc.getGenesisHash(),sponsor=payer.publicKey;
  const send=(tx,signers)=>sendAndConfirmTransaction(rpc,tx,signers,{commitment:'finalized'});
  const [bbMint]=await Promise.all([
    fixedMint(rpc,payer,'ranked-bb',[[buyer.publicKey,600000n]]),
    send(new Transaction().add(SystemProgram.transfer({fromPubkey:sponsor,toPubkey:buyer.publicKey,lamports:30000000})),[payer])
  ]);
  const balance=async()=>Number((await getAccount(rpc,ata(bbMint,buyer.publicKey),'finalized')).amount);
  // Advance the game calendar only. All custody, payment and title evidence comes from the validator.
  const f=rankingFixture(t,Date.now()-120000,genesis,{seller:seller.publicKey,buyer,bb:String(bbMint),sponsor:String(sponsor)});
  const {desk,config,opensAt,closesAt,db}=f;
  config.rehearsal=false;
  const seeds=new Map();
  for(const [i,p] of f.catalogue.entries()){
    const seed='ranked-prospect-'+i;
    p.mint=String(await PublicKey.createWithSeed(sponsor,seed,TOKEN_PROGRAM_ID));
    p.fee=250000+4000*i;p.wages=30000;
    seeds.set(p.mint,seed);
  }
  f.manifest.wonderkids=f.catalogue.map(p=>p.mint);
  const pool=f.publish();
  const choices=pool.prospects.filter(p=>pool.reserved.includes(p.mint)).sort((a,b)=>a.fee-b.fee);
  const first=choices[0],second=choices[1];
  const playerMint=await fixedMint(rpc,payer,seeds.get(first.mint),[[seller.publicKey,1n]]);
  const [claim,miss]=f.claims;
  f.time(opensAt);
  const win=f.signed(claim,[first.mint,second.mint]),lose=f.signed(miss,[first.mint]);
  assert.throws(()=>desk.submit(win,config),/verified joint/);
  const fund=async r=>send(await desk.fund(r,config,rpc),[buyer]);
  await Promise.all([fund(win),fund(lose)]);
  const held=600000-first.afterCredit-second.afterCredit;
  assert.equal(await balance(),held);
  await assert.rejects(fund(win));
  assert.equal(await balance(),held);
  for(const r of [win,lose,win])assert.deepEqual(await desk.submitFunded(r,config,rpc),{revision:1});
  await assert.rejects(desk.refund({...lose,wallet},config,rpc),/allocation/);
  f.time(closesAt);
  const result=desk.allocate(opensAt,config);
  assert.equal(result.picks[0].claim,claim);
  assert.equal(result.carried[0].claim,miss);
  await assert.rejects(desk.refund({...win,wallet},config,rpc),/winning/);
  const operator=join(f.dir,'operator.json'),request=join(f.dir,'refund.json');
  writeFileSync(operator,JSON.stringify({ledger:f.ledger,validatorGenesis:genesis,controlGroups:config.controlGroups,
    youthIntake:{...config,sporting:f.file}}));
  writeFileSync(request,JSON.stringify({...lose,wallet}));
  const release=await promisify(execFile)(process.execPath,[
    fileURLToPath(new URL('../scripts/ranked-intake.mjs',import.meta.url)),'refund',operator,request],
    {env:{...process.env,BALLERZ_DEVNET_RPC:rpc.rpcEndpoint}});
  const refund=Transaction.from(Buffer.from(JSON.parse(release.stdout).transaction,'base64'));
  assert.equal(String(refund.feePayer),wallet);
  await send(refund,[buyer,payer]);
  assert.equal(await balance(),600000-second.afterCredit);
  await assert.rejects(desk.refund({...lose,wallet},config,rpc));
  const old=process.env.BALLERZ_LISTING_DB;
  process.env.BALLERZ_LISTING_DB=f.ledger;
  const options={genesis,treasury:f.treasury,controlGroups:new Map(Object.entries(config.controlGroups)),
    youthIntake:{...config,sporting:f.file,players:{[playerMint]:'eastport-10'}}};
  const terms={sponsor,seller:seller.publicKey,bbMint,playerMint};
  const intake={club:'northbank',fee:first.fee,wages:first.wages,opensAt:closesAt,closesAt:Date.now()+600000};
  let ledger=openGrantLedger(f.ledger,options);
  try{
    await assert.rejects(ledger.register(terms,0),/allocation/);
    await assert.rejects(ledger.register({...terms,intake:{...intake,club:'eastport'}},0),/winning/);
    await ledger.register({...terms,intake},0);
    assert.throws(()=>ledger.quote({...terms,creditMint:miss},buyer.publicKey),/winning/);
    const review=await reviewGrantPurchase(rpc,ledger,{...terms,creditMint:claim},buyer.publicKey);
    assert.equal(review.grant.intakeHold.bb,second.afterCredit);
    const trial=await signTrial(rpc,payer,seller,buyer,{bbMint,playerMint},{ledger,reviewedTerms:review});
    await assert.rejects(settleTrial(rpc,trial,{...ledger,finalize(){throw Error('lost ranked receipt');}}),/lost ranked receipt/);
    ledger.close();ledger=openGrantLedger(f.ledger,options);
    const receipt=await settleTrial(rpc,trial,ledger);
    assert.deepEqual(await settleTrial(rpc,trial,ledger),receipt);
    await assert.rejects(desk.refund({...win,wallet},config,rpc),/winning/);
    assert.equal(receipt.excessBB,second.afterCredit-first.afterCredit);
    assert.equal(receipt.feeHold.after,'0');
    assert.equal(receipt.buyerTitle.after,'1');
    assert.equal(receipt.wageReserve.after,'30000');
    assert.equal(receipt.sellerBB.after,String(first.afterCredit));
    assert.equal(await balance(),600000-first.afterCredit-30000);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sales.youth_credit_uses').get().n,1);
    const path=join(f.dir,'index.json');
    writeFileSync(path,JSON.stringify({fixtureDb:f.file,validatorGenesis:genesis,sponsor:String(sponsor),
      bbMint:String(bbMint),players:{[playerMint]:'eastport-10'},wallets:{[wallet]:'northbank'},
      youthTreasuryWallet:config.treasuryWallet,grantLedger:f.ledger}));
    const script=fileURLToPath(new URL('../scripts/register-transfers.mjs',import.meta.url));
    for(let i=0;i<2;i++)await promisify(execFile)(process.execPath,[script,path],{
      env:{...process.env,BALLERZ_DEVNET_RPC:rpc.rpcEndpoint}});
    assert.equal(desk.publicView(opensAt,wallet).mine.find(r=>r.mint===first.mint).status,'registered');
    const row=db.prepare('SELECT * FROM sporting_sales WHERE reference=?').get(receipt.signature);
    assert.equal(row.buyer,'northbank');assert.equal(row.status,'finalized');
    await checkInbox(f,buyer,first);
  }finally{
    ledger.close();
    if(old===undefined)delete process.env.BALLERZ_LISTING_DB;else process.env.BALLERZ_LISTING_DB=old;
  }
}
