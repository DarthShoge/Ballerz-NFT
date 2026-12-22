// #285. Disposable SPL accounts on a fresh loopback Agave validator only.
// Replay the signed trial journal. This is not a funded custody program.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomInt} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {Connection,Keypair,SystemProgram,Transaction} from '@solana/web3.js';
import {ACCOUNT_SIZE,MINT_SIZE,TOKEN_PROGRAM_ID,createInitializeMintInstruction,
  createInitializeAccountInstruction,createMintToInstruction,createTransferCheckedInstruction} from '@solana/spl-token';
import bs58 from 'bs58';
import {scenario} from '../test-support/coach-market.mjs';
import {a,b} from '../test-support/club-office.mjs';

test('rental refund and delivery split reconcile after a lost RPC reply and restart',{timeout:180000},async t=>{
  const {ctx,act,db,id,market}=scenario(t);
  const dir=mkdtempSync(join(tmpdir(),'ballerz-coach-')),port=randomInt(21000,25000);
  const payer=Keypair.generate(),mint=Keypair.generate(),vault=Keypair.generate(),platform=Keypair.generate();
  const validator=spawn(process.env.SOLANA_TEST_VALIDATOR,[
    '--ledger',join(dir,'ledger'),'--bind-address','127.0.0.1','--rpc-port',String(port),
    '--faucet-port',String(port+2),'--gossip-port',String(port+3),'--dynamic-port-range',(port+4)+'-'+(port+45),
    '--quiet','--mint',String(payer.publicKey),'--bpf-program',String(TOKEN_PROGRAM_ID),
    join(process.env.SOLANA_TEST_PROGRAM_DIR,'spl_token.so')],{stdio:['ignore','ignore','inherit']});
  const stopped=once(validator,'close');stopped.catch(()=>{});
  t.after(async()=>{validator.kill();await stopped.catch(()=>{});rmSync(dir,{recursive:true,force:true});});
  const connect=()=>new Connection('http://127.0.0.1:'+port,'finalized');
  let rpc=connect();
  for(let i=0;;i++){
    assert.ok(i<120 && validator.exitCode===null && !validator.signalCode,'Validator startup failed');
    try{if(await rpc.getSlot()>=2)break;}catch{}
    await delay(500);
  }
  const genesis=await rpc.getGenesisHash();
  const accounts=new Map([[id(a),a],[id(b),b],['hold',vault],['platform',platform]]
    .map(([key,authority])=>[key,{authority,token:Keypair.generate()}]));
  const token=key=>accounts.get(key).token.publicKey;
  async function submit(tx,signers,lost=false){
    tx.feePayer=payer.publicKey;
    tx.recentBlockhash=(await rpc.getLatestBlockhash()).blockhash;
    tx.sign(payer,...signers);
    const sig=bs58.encode(tx.signature),file=join(dir,'pending');
    writeFileSync(file,tx.serialize());
    await rpc.sendRawTransaction(tx.serialize());
    if(lost){
      ctx.restart();rpc=connect();
      assert.equal(await rpc.getGenesisHash(),genesis);
      const saved=Transaction.from(readFileSync(file));
      assert.ok(saved.verifySignatures());
      assert.equal(bs58.encode(saved.signature),sig);
      // Retry only the exact signed bytes, never a replacement payment.
      assert.equal(await rpc.sendRawTransaction(saved.serialize(),{skipPreflight:true}),sig);
    }
    for(let i=0;;i++){
      assert.ok(i<90,'Receipt did not finalize');
      const [status]=(await rpc.getSignatureStatuses([sig],{searchTransactionHistory:true})).value;
      if(status)assert.equal(status.err,null);
      if(status?.confirmationStatus==='finalized')break;
      await delay(500);
    }
    const receipt=await rpc.getTransaction(sig,{commitment:'finalized'});
    assert.equal(receipt.meta.err,null);
    assert.equal(receipt.transaction.signatures[0],sig);
  }
  const create=async (key,space)=>SystemProgram.createAccount({fromPubkey:payer.publicKey,
    newAccountPubkey:key.publicKey,space,lamports:await rpc.getMinimumBalanceForRentExemption(space),programId:TOKEN_PROGRAM_ID});
  const init=new Transaction().add(await create(mint,MINT_SIZE),
    createInitializeMintInstruction(mint.publicKey,0,payer.publicKey,null));
  const signers=[mint];
  for(const {authority,token:account} of accounts.values()){
    signers.push(account);
    init.add(await create(account,ACCOUNT_SIZE),createInitializeAccountInstruction(account.publicKey,mint.publicKey,authority.publicKey));
  }
  init.add(createMintToInstruction(mint.publicKey,token(id(b)),payer.publicKey,1000));
  await submit(init,signers);
  act(a,'appoint');act(a,'list',100);act(b,'rent');act(b,'cancel');
  act(a,'list',250);act(b,'rent');
  function transfers(kinds){
    const tx=new Transaction(),keys=new Set();
    const entries=db.prepare('SELECT * FROM coach_journal ORDER BY id').all().filter(row=>kinds.includes(row.kind));
    assert.deepEqual(entries.map(r=>r.kind),kinds);
    for(const r of entries){
      const key=accounts.get(r.source).authority;
      keys.add(key);
      tx.add(createTransferCheckedInstruction(token(r.source),mint.publicKey,token(r.destination),key.publicKey,r.amount,0));
    }
    return [tx,[...keys]];
  }
  await submit(...transfers(['reserve','refund','reserve']));
  const amount=async key=>Number((await rpc.getTokenAccountBalance(token(key))).value.amount);
  assert.equal(await amount('hold'),market(b).held);
  act(b,'deliver');
  await submit(...transfers(['income','platform']),true);
  const e=market(a).economy;
  assert.deepEqual(await Promise.all([id(b),id(a),'hold','platform'].map(amount)),[750,225,0,25]);
  assert.equal(e.income+e.platform+e.refunds+e.held,e.reserved);
  assert.equal(await amount(id(a)),e.income);
  assert.equal(await amount(id(b)),market(b).available);
  assert.equal(await amount('platform'),e.platform);
});
