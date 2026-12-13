import {walletLogin} from '../integration/wallet-login.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, PublicKey, Transaction } from '@solana/web3.js';
import * as web3 from '@solana/web3.js';
import { reviewedListing } from '../public/reviewed-listing.js';
import { AccountLayout, MintLayout, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { openListingDesk, listingApi } from '../src/manager-listings.js';
import { publishListing } from '../src/player-transfer.js';
import bs58 from 'bs58';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

test('seller approval is bound to terms, title, network, revision and the last valid block',async t=>{
  const sponsor=Keypair.generate(), seller=Keypair.generate();
  const mint=await PublicKey.createWithSeed(sponsor.publicKey,'ballerz-transfer-winger-v1',TOKEN_PROGRAM_ID);
  const ata=getAssociatedTokenAddressSync(mint,seller.publicKey);
  let height=90, owned=true, status=null, delegate;
  let balance=1000000, unitFee=5000, rent=1234, missingSize;
  const wires=new Set();
  const blockhash=Keypair.generate().publicKey.toBase58();
  function data(layout,fields) {
    const bytes=Buffer.alloc(layout.span);const defaults=layout.decode(bytes);
    layout.encode({...defaults,...fields},bytes);return {owner:TOKEN_PROGRAM_ID,data:bytes};
  }
  const rpc={
    getGenesisHash:async()=>'local',getBlockHeight:async()=>height,
    getBalance:async()=>balance,getFeeForMessage:async msg=>({value:unitFee===null ? null : unitFee*msg.header.numRequiredSignatures}),
    getLatestBlockhash:async()=>({blockhash,lastValidBlockHeight:height+10}),
    getMinimumBalanceForRentExemption:async size=>size===missingSize?0:rent,
    getSignatureStatuses:async()=>({value:[status]}),
    sendRawTransaction:async wire=>wires.add(wire.toString('base64')),
    getAccountInfo:async key=>key.equals(mint)?data(MintLayout,{supply:1n,isInitialized:true}):
      owned && key.equals(ata)?data(AccountLayout,{mint,owner:seller.publicKey,amount:1n,state:1,
        ...(delegate && {delegate,delegateOption:1,delegatedAmount:1n})}):null
  };
  await assert.rejects(openListingDesk(rpc,sponsor,':memory:','wrong'),/network/);
  const dir=mkdtempSync(join(tmpdir(),'listing-policy-')), file=join(dir,'desk.db');
  const desk=await openListingDesk(rpc,sponsor,file,'local',3);
  t.after(()=>{desk.close();rmSync(dir,{recursive:true,force:true});});
  const terms={action:'list',seller:seller.publicKey.toBase58(),price:100000,revision:0};
  async function signed() {
    const packet=await desk.prepare(terms);
    const tx=Transaction.from(Buffer.from(packet.quote.wire,'base64'));
    tx.partialSign(seller);
    return {...packet,signed:tx.serialize({requireAllSignatures:false}).toString('base64')};
  }
  const a=await signed(),b=await signed();
  assert.match(a.quote.policy.risk,/retirement outlook/);
  const oldQuote={...a.quote,policy:{...a.quote.policy,risk:'Previous policy'}};
  const oldSeal=createHmac('sha256',sponsor.secretKey).update('Ballerz manager listing v1\n'+JSON.stringify(oldQuote)).digest('hex');
  await assert.rejects(desk.approve({...a,quote:oldQuote,seal:oldSeal}),/disclosures changed/);
  const market=await desk.view(terms.seller);
  await reviewedListing(web3,a.quote,market,terms);
  await assert.rejects(reviewedListing(web3,a.quote,market,{...terms,price:1}),/reviewed/);
  await assert.rejects(reviewedListing(web3,{...a.quote,wire:b.quote.wire},market,terms),/reviewed/);
  assert.equal(a.quote.net,100000);assert.equal(a.quote.total,130000);
  assert.equal(a.quote.sponsorLamports,16234);
  for (missingSize of [355,165,0]) {
    assert.ok((await desk.view()).sponsorship.unavailable);
    await assert.rejects(desk.approve(a),/could not be verified/);
  }
  missingSize=undefined;
  rent++;
  await assert.rejects(desk.approve(a),/rent/);
  assert.equal((await desk.view()).sponsorship.committed,0);
  rent--;
  unitFee=null;
  assert.ok((await desk.view()).sponsorship.unavailable);
  await assert.rejects(desk.approve(a),/could not be verified/);
  unitFee=5001;await assert.rejects(desk.approve(a),/costs changed/);unitFee=5000;
  balance=1234+16234+11234-1;
  const paused=await desk.view();
  assert.equal(paused.sponsorship.list,false);
  assert.equal(paused.sponsorship.cancel,true);
  await assert.rejects(desk.prepare(terms),/budget/);
  await assert.rejects(desk.approve(a),/budget/);
  assert.equal(wires.size,0);
  assert.equal(paused.sponsorship.committed,0);
  balance++;
  owned=false;await assert.rejects(desk.approve(a),/Ownership/);owned=true;
  height=101;await assert.rejects(desk.approve(a),/expiry/);
  height=100;
  const [first,second]=await Promise.allSettled([desk.approve(a),desk.approve(b)]);
  assert.equal([first,second].filter(x=>x.status==='fulfilled').length,1);
  assert.equal(wires.size,1);
  assert.equal((await desk.view()).sponsorship.committed,16234);
  height=101;
  status={confirmationStatus:'confirmed',err:null};
  assert.equal((await desk.view()).last.state,'pending');
  status=null;
  assert.equal((await desk.view()).last.state,'expired');
  assert.equal((await desk.view()).active,null);
  assert.equal(wires.size,1);
  terms.revision=(await desk.view()).revision;
  const publish=await signed();
  const replay=await Promise.all([desk.approve(publish),desk.approve(publish)]);
  assert.deepEqual(replay[0],replay[1]);
  delegate=new PublicKey(publish.quote.version);
  status={confirmationStatus:'finalized',err:null};
  height=publish.quote.expiry+1;
  const expired=await desk.view(terms.seller);
  assert.equal(expired.active,null);assert.equal(expired.delegated.version,publish.quote.version);
  // Simulate reopening a journal that predates the current policy.
  const journal=new DatabaseSync(file);
  try {
    const version=Keypair.generate(), oldDigest='a'.repeat(64);
    const historical=publishListing({sponsor:sponsor.publicKey,seller:seller.publicKey,playerMint:mint,
      bbMint:new PublicKey(market.bbMint),version:version.publicKey,blockhash,lastValidBlockHeight:publish.quote.expiry,
      price:terms.price,wages:publish.quote.wages,disclosures:oldDigest},rent);
    historical.sign(sponsor,seller,version);
    journal.prepare('UPDATE manager_listings SET wire=?,sig=?,version=? WHERE version=?').run(
      historical.serialize().toString('base64'),bs58.encode(historical.signature),version.publicKey.toBase58(),publish.quote.version);
    delegate=version.publicKey;
    assert.equal((await desk.view()).delegated.disclosures,oldDigest);
  } finally {journal.close();}
  await assert.rejects(desk.prepare({...terms,revision:expired.revision}),/budget/);
  const cancelIntent={...terms,action:'cancel',revision:expired.revision};
  const revoke=await desk.prepare(cancelIntent);
  const cancelTx=await reviewedListing(web3,revoke.quote,await desk.view(terms.seller),cancelIntent);
  cancelTx.partialSign(seller);
  await desk.approve({...revoke,signed:cancelTx.serialize({requireAllSignatures:false}).toString('base64')});
  assert.equal((await desk.view()).last.action,'cancel');
  assert.equal((await desk.view()).sponsorship.committed,2*16234+11234);
});

test('an unconfigured market reports its availability to the manager',async()=>{
  assert.equal((await listingApi(new Request('http://local/api/listings'),null)).status,503);
});

test('match centre serves the wallet page and stays available when sponsorship is offline',{timeout:15000},async t=>{
  const server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,HOST:'127.0.0.1',PORT:'0',FIXTURE_DB:':memory:',BALLERZ_LISTING_SPONSOR:'missing-pilot-sponsor.json'},
    stdio:['ignore','pipe','pipe']
  });
  const stopped=once(server,'close');
  t.after(async()=>{server.kill();await stopped;});
  const [line]=await once(server.stdout,'data');
  const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const login=await walletLogin(origin);
  assert.match(await (await login.request(origin)).text(),/href="\/listings.html"/);
  assert.equal((await login.request(origin+'/api/listings')).status,503);
  const game=await login.request(origin+'/api/fixtures',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({opponent:'computer'})});
  assert.equal(game.status,201);
  const {id,key}=await game.json();
  const view=await (await login.request(origin+'/api/fixtures/'+id,{headers:{authorization:'Bearer '+key}})).json();
  const sheet=await login.request(origin+'/api/fixtures/'+id+'/ready',{method:'POST',
    headers:{authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(view.defaults[0])});
  assert.equal(sheet.status,200);
  assert.ok((await sheet.json()).live);
  assert.match(await (await login.request(origin+'/listings.html')).text(),/Connect Solflare/);
  assert.match((await login.request(origin+'/vendor/solana.js')).headers.get('content-type'),/javascript/);
});
