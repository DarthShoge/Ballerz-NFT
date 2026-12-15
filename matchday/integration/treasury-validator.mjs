import {createAssociatedTokenAccountIdempotentInstruction as setup} from '@solana/spl-token';
import {award,payments} from '../src/league.js';
import {strict as assert} from 'node:assert';
import {once} from 'node:events';
import {spawn,execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {ed25519} from '@noble/curves/ed25519';
import {Connection,Transaction,Keypair,sendAndConfirmTransaction} from '@solana/web3.js';
import {openStore} from '../src/local-store.js';
import {clubMessage} from '../public/club-message.js';
import {walletLogin} from './wallet-login.mjs';
import {treasuryWorld,freshId} from './treasury-world.mjs';
import {appearanceOrder,treasury} from '../src/treasury.js';
import {verifyPosting,reconcile} from '../src/treasury-journal.js';

export function register(store,key,preferred='Chestnut Vale'){
  const wallet=String(key.publicKey),origin='http://localhost:4173';
  const sign=(action,params)=>{
    const order={origin,wallet,action,params,id:'',rev:0,epoch:0,nonce:randomBytes(24).toString('hex'),expires:Date.now()+60000};
    const signature=Buffer.from(ed25519.sign(Buffer.from(clubMessage(order)),key.secretKey.slice(0,32))).toString('base64');
    store.office.submit(wallet,origin,{order,signature});
  };
  sign('reserve',{name:preferred});
  const {handle,name,expires}=store.office.view(wallet).hold;
  sign('confirm',{handle,name,expires});
  return store.office.view(wallet).clubs.find(c=>c.role==='owner');
}
async function browserReceipt(file,key,signature,debit){
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:file},stdio:['ignore','pipe','inherit']});
  const stopped=once(server,'close');
  let browser;
  try{
    const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Startup failed.');})]);
    const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const login=await walletLogin(origin,key),spectator=await walletLogin(origin);
    assert.ok(!(await (await spectator.request(origin+'/api/office')).text()).includes(signature));
    browser=await chromium.launch(process.env.BALLERZ_TEST_BROWSER?{channel:process.env.BALLERZ_TEST_BROWSER}:{});
    const page=await login.page(browser,{viewport:{width:390,height:850}});
    await page.exposeFunction('approveCash',bytes=>{
      const tx=Transaction.from(Buffer.from(bytes));
      assert.equal(tx.instructions.length,1);
      assert.equal(tx.instructions[0].data[0],12);
      assert.equal(tx.instructions[0].data.readBigUInt64LE(9),500n);
      tx.partialSign(key);
      return [...tx.serialize({requireAllSignatures:false})];
    });
    await page.addInitScript(address=>{
      window.solflare={publicKey:address,connect:async()=>({publicKey:address}),signMessage:async()=>{throw Error('transaction required');},
        signTransaction:async tx=>solanaWeb3.Transaction.from(Uint8Array.from(await window.approveCash([...tx.serialize({requireAllSignatures:false})])))};
    },login.wallet);
    page.setDefaultTimeout(8000);
    await page.goto(origin);
    const finance=page.locator('#finance');
    await finance.getByText('Available to withdraw',{exact:true}).waitFor();
    if(debit){
      await finance.getByText('Finalized payments (2)').press('Enter');
      await finance.getByRole('combobox',{name:'Payment type'}).selectOption('withdrawals');
      await finance.getByRole('searchbox',{name:'Find payment'}).fill(debit.signature);
      await finance.getByText('Owner withdrawal · 500 test BB',{exact:true}).waitFor();
      await finance.getByText('After payment · 7,500 test BB',{exact:true}).waitFor();
      assert.equal(await finance.locator('.payments article').count(),1);
      assert.ok(!(await (await spectator.request(origin+'/api/office')).text()).includes(debit.signature));
      return;
    }
    await finance.getByRole('link',{name:'Open owner controls'}).press('Enter');
    await page.getByText('8,000 test BB received').waitFor();
    await page.getByText('Payment receipts').click();
    await page.getByText('8,000 test BB / appearance').waitFor();
    await page.getByText(signature,{exact:false}).waitFor();
    await page.getByText('What carries over?').click();
    await page.getByText(/0 live BB from testing/).waitFor();
    await page.getByText('Available to withdraw 8,000 test BB').waitFor();
    await page.getByLabel('Withdraw test BB').fill('500');
    await page.getByRole('button',{name:'Review withdrawal'}).click();
    await page.getByText(/Vault after payment 7,500/).waitFor();
    await page.getByRole('button',{name:'Sign withdrawal in Solflare'}).click();
    await page.getByText(/Withdrawal awaiting settlement/).waitFor();
    await page.goto(origin);
    await finance.getByText(/Withdrawal pending/).waitFor();
    assert.equal(await finance.getByText('Available to withdraw',{exact:true}).count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }finally{await browser?.close();server.kill();await stopped;}
}

export async function treasuryJourney(t,validatorFor){
  const dir=mkdtempSync(join(tmpdir(),'budget-')),file=join(dir,'game.sqlite');
  let store=openStore(file);
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
  const owner=Keypair.generate(),identity=register(store,owner);
  const world=treasuryWorld();
  const {bank,manifest,a,league,first,other,base,signers,approvals,ix,send}=world;
  const club=world.club(owner,identity.handle,identity.id,false);
  send([club.instruction('register',null,owner.publicKey,identity),club.setup(world.bb)],[owner]);
  send(setup(league.publicKey,bank.account(owner.publicKey),owner.publicKey,world.bb));
  const rpc=await validatorFor(t,world);
  const opening={lamports:await rpc.getBalance(league.publicKey),bb:{[String(owner.publicKey)]:0,[String(a.publicKey)]:100000,[String(club.address)]:0}};
  const open={...base,amount:16000,club:identity.id,recipient:club.address};
  const approved={book:String(bank.book),fixture:'scheduled-final',sides:[
    {club:identity.id,pool:first,group:'home'},{club:world.buyer.read().id,pool:freshId(),group:'away'}]};
  const final={budgetApproval:approved,schedule:{deadlineAt:10},plans:[{},{}],receivedAt:[1,2],result:{engineVersion:'pilot',score:[1,0]}};
  const job=(action,id,terms)=>({action,id,terms,setup:action==='open',approvals:['open','move'].includes(action)?approvals:[]});
  function build(j){
    const tx=new Transaction();
    if(j.setup)tx.add(bank.setup(j.id));
    return tx.add(ix(j.action,j.id,j.terms,j.approvals));
  }
  async function settle(j,extra=[]){
    const sig=await sendAndConfirmTransaction(rpc,build(j),[league,...extra],{commitment:'finalized'});
    return store.treasury.recover(rpc,manifest,j,sig);
  }
  async function reject(tx,extra=[]){
    tx.feePayer=league.publicKey;tx.recentBlockhash=(await rpc.getLatestBlockhash()).blockhash;
    tx.sign(league,...extra);
    await assert.rejects(rpc.sendRawTransaction(tx.serialize()),/simulation failed/i);
  }
  const firstJob=job('open',first,open);
  const insufficient=build(firstJob);
  insufficient.instructions[1].keys.find(k=>k.pubkey.equals(signers[1].publicKey)).isSigner=false;
  await reject(insufficient,[a,signers[0]]);
  const restricted=build(firstJob);
  restricted.instructions[1].data[74]=2;restricted.instructions[1].data[75]=1;
  await reject(restricted,[a,...signers]);
  await Promise.all([settle(firstJob,[a,...signers]),settle(job('open',other,open),[a,...signers])]);
  const launch=treasury({...manifest,network:'launch'});
  await reject(new Transaction().add(launch.setup(first),launch.instruction('open',first,open,approvals)),[a,...signers]);
  const pool=store.treasury.ledger('test').pools.get(first);
  const terms={...appearanceOrder(final,approved.fixture,pool,0),recipient:club.address};
  await settle(job('reserve',first,terms));
  await reject(build(job('move',first,{reference:freshId(),amount:16000,to:other})),signers);
  await settle(job('move',first,{reference:freshId(),amount:8000,to:other}),signers);
  await settle(job('accrue',first,terms));
  const accrued=store.treasury.ledger('test');
  assert.equal(accrued.pools.get(first).accrued,8000);
  const pay=job('pay',first,terms);
  const signature=await sendAndConfirmTransaction(rpc,build(pay),[league],{commitment:'finalized'});
  // Simulate process loss between finalization and the first journal write.
  store.close();store=openStore(file);
  const restart=new Connection(rpc.rpcEndpoint,'finalized');
  const recover=()=>store.treasury.recover(restart,manifest,pay,signature);
  const receipt=await recover();
  assert.deepEqual(await recover(),receipt);
  await reject(build(pay));
  const result=await restart.getTransaction(signature,{commitment:'finalized'});
  assert.throws(()=>verifyPosting(bank,{...pay,terms:{...terms,amount:1}},signature,result));
  assert.throws(()=>verifyPosting(treasury({...manifest,network:'launch'}),pay,signature,result));
  assert.throws(()=>verifyPosting(bank,pay,signature,{...result,meta:{...result.meta,fee:1}}));
  assert.throws(()=>verifyPosting(bank,pay,signature,{...result,meta:{...result.meta,postTokenBalances:result.meta.preTokenBalances}}));
  const ledger=store.treasury.ledger('test');
  assert.equal(ledger.receipts.length,1);
  assert.equal(store.treasury.ledger('launch').pools.size,0);
  const summary=await reconcile(restart,manifest,ledger,opening);
  assert.ok(summary.fees>0 && summary.rent>0 && summary.settled===1);
  await assert.rejects(reconcile(restart,manifest,ledger,{...opening,lamports:opening.lamports+1}));
  const config=join(dir,'audit.json');
  writeFileSync(config,JSON.stringify({port:Number(new URL(rpc.rpcEndpoint).port),manifest,opening}));
  const tool=fileURLToPath(new URL('../scripts/treasury-audit.mjs',import.meta.url));
  const report=JSON.parse(execFileSync(process.execPath,[tool,file,config],{timeout:15000}));
  assert.equal(report.balances.find(p=>p.id===first).paid,8000);
  assert.equal(report.fees,summary.fees);
  const cfg={network:'test',genesis:await rpc.getGenesisHash(),program:String(bank.programId),league:String(league.publicKey),bb:String(bank.bb)};
  const cash=store.office.finance;
  await cash.refresh(rpc,cfg,identity.id);
  await browserReceipt(file,owner,signature);
  // Lose the RPC response after broadcast and recover only the exact signed message.
  const lost=Object.create(rpc);
  lost.sendRawTransaction=async bytes=>{
    const sig=await rpc.sendRawTransaction(bytes);
    await rpc.confirmTransaction(sig,'finalized');
    throw Error('response lost');
  };
  await assert.rejects(cash.relay(lost,cfg,identity.id,league),/response lost/);
  store.close();store=openStore(file);
  const debit=await store.office.finance.relay(restart,cfg,identity.id,league);
  assert.equal(debit.amount,500);assert.equal(debit.after,7500);
  assert.equal(await store.office.finance.relay(restart,cfg,identity.id,league),null);
  assert.equal((await rpc.getTokenAccountBalance(bank.account(owner.publicKey))).value.amount,'500');
  assert.equal(store.treasury.ledger('test').cashouts.length,1);
  await store.office.finance.refresh(restart,cfg,identity.id);
  await browserReceipt(file,owner,signature,debit);
  // Exercise the real reserve/accrue/pay jobs with the same finalized ledger as season close.
  const awards=[award(identity.id,'result','league-final',500),
    award(identity.id,'rank','opening',14000),award(identity.id,'completion','opening',20000)];
  await Promise.all(awards.map(({amount})=>settle(job('open',freshId(),{
    ...open,purpose:'prize',unit:amount,amount}),[a,...signers])));
  const progress=()=>payments(awards,store.treasury.ledger('test'),String(bank.book));
  for(const action of ['reserve','accrue','pay']){
    const {jobs,missing}=progress();
    assert.equal(missing.length,0);assert.equal(jobs.length,3);
    for(const j of jobs)assert.equal(j.action,action);
    const posted=await Promise.all(jobs.map(j=>settle(j)));
    if(action==='pay'){
      await reject(build(jobs[1]));
      await store.treasury.recover(restart,manifest,jobs[0],posted[0].signature);
    }
  }
  assert.equal(progress().paid,34500);
  assert.equal(progress().jobs.length,0);
  assert.equal((await reconcile(restart,manifest,store.treasury.ledger('test'),opening)).settled,4);
}
