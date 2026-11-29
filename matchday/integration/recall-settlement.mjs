import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ed25519 } from '@noble/curves/ed25519';
import { PublicKey } from '@solana/web3.js';
import { openStore } from '../src/local-store.js';
import { loanAgreements } from '../src/loan-agreements.js';
import { clubLoanWages } from '../src/club-loan-wages.js';
import { loanTraining } from '../src/loan-training.js';
import { trainingAccess } from '../public/training-message.js';
import { loanMessage,recallMessage } from '../public/loan-message.js';
import { GAME_YEAR_MS } from '../src/world-clock.js';

// The same signed agreement in two disposable worlds, with a cutoff on
// either side of the second real BB payment in the payroll journey.
export async function recallSettlement(rpc,world,settings,epoch,title,parent,borrower) {
  const firstFile=join(world,'recall-partial.sqlite'),secondFile=join(world,'recall-full.sqlite');
  const mintHistory=await rpc.getSignaturesForAddress(new PublicKey(settings.bbMint),{limit:100},'finalized');
  const store=openStore(firstFile);
  const parentWallet=String(parent.publicKey),borrowerWallet=String(borrower.publicKey);
  const config={...settings,saleLedger:undefined,players:{[title]:'northbank-5'},
    loanManagers:{northbank:parentWallet,eastport:borrowerWallet},
    wageSettlement:{...settings.wageSettlement,mintCreationSignature:mintHistory.at(-1).signature}};
  let now=epoch-1;
  const clock=()=>now,sign=(key,msg)=>Buffer.from(ed25519.sign(Buffer.from(msg),key.secretKey.slice(0,32))).toString('base64');
  function open(file) {
    const db=new DatabaseSync(file);
    const desk=loanAgreements(db,rpc,()=>config,clock);
    const wages=clubLoanWages(db,()=>config,clock,rpc).settlement;
    return {db,desk,wages};
  }
  const first=open(firstFile);
  let second;
  function close() {second?.db.close();first.db.close();store.close();}
  try {
    store.worldStart(epoch);
    store.registration.observe({player:'northbank-5',mint:String(title),genesis:config.genesis,
      bb:config.bbMint,sponsor:config.sponsor,reference:'opening-title',seller:'eastport',buyer:'northbank',terms:{buyer:parentWallet}});
    store.registration.finalize('opening-title',{slot:1,position:0,effectiveAt:now},clock);
    const {terms}=await first.desk.propose({player:'northbank-5',borrower:'eastport',startAt:epoch,endAt:epoch+2*GAME_YEAR_MS,
      borrowerWageBps:10000,arrearsRecall:true});
    for (const key of [parent,borrower]) await first.desk.approve(terms.id,String(key.publicKey),sign(key,loanMessage(terms)));
    const legacy=first.db.prepare('INSERT INTO player_wage_rates VALUES(?,?,?,?)');
    legacy.run(String(title),1,epoch,100);
    legacy.run(String(title),2,epoch+GAME_YEAR_MS,520);
    now=Date.now();
    assert.equal((await first.wages.reconcile('eastport')).years[0].arrears,'100');
    const offer=first.desk.get(terms.id).recall;
    await first.desk.requestRecall(terms.id,{wallet:parentWallet,expiresAt:offer.expiresAt,
      signature:sign(parent,recallMessage(terms,offer.parent,offer.expiresAt))});
    first.db.prepare('VACUUM INTO ?').run(secondFile);
    second=open(secondFile);
    const operator=join(world,'recall-full.json');
    writeFileSync(operator,JSON.stringify({...config,fixtureDb:secondFile,validatorGenesis:config.genesis}));
    async function command(...args) {
      const worker=fileURLToPath(new URL('../scripts/capture-recall-cutoff.mjs',import.meta.url));
      const {stdout}=await promisify(execFile)(process.execPath,[worker,operator,...args],{
        env:{...process.env,BALLERZ_DEVNET_RPC:rpc.rpcEndpoint}});
      return JSON.parse(stdout);
    }
    return {close,async partialCutoff() {
      now=Date.now();assert.equal((await first.desk.captureRecallCutoff()).captured,1);
    },async settle(secondPayment) {
      now=Date.now();
      assert.equal((await command()).captured,1);
      // Import the later payment first into the earlier world. The other world
      // gets neither notification and must discover both finalized transfers.
      await first.wages.reconcile('eastport',secondPayment);
      for (const [copy,status,debt] of [[first,'recall confirmed','60'],[second,'cancelled after repayment','0']]) {
        const result=copy===first?await copy.desk.settleRecall(terms.id,copy.wages):await command('settle',terms.id);
        assert.equal(result.status,status);
        assert.equal((await copy.desk.settleRecall(terms.id,copy.wages)).status,status);
        assert.equal(copy.db.prepare('SELECT arrears FROM loan_recall_decisions WHERE agreement=?').get(terms.id).arrears,debt);
        assert.equal(copy.wages.closed('eastport',1).arrears,'0');
        assert.equal(copy.db.prepare('SELECT COUNT(*) AS n FROM wage_receipts').get().n,2);
        assert.equal(copy.desk.get(terms.id).status,copy===first?'ended':'active');
        assert.equal(copy.db.prepare('SELECT returned FROM sporting_loans WHERE agreement=?').get(terms.id).returned,copy===first?1:0);
        const training=loanTraining(copy.db,()=>config,clock),origin='http://localhost:4173';
        const ticket=training.challenge(parentWallet,origin);
        const squad=training.read({wallet:parentWallet,nonce:ticket.nonce,
          signature:sign(parent,trainingAccess(origin,parentWallet,ticket))},origin);
        assert.equal(squad.players[0].controller,copy===first?'northbank':'eastport');
      }
      const atReturn=first.desk.get(terms.id).wages.clubs;
      now+=GAME_YEAR_MS/52;
      const weekLater=first.desk.get(terms.id).wages.clubs;
      assert.deepEqual(weekLater.find(r=>r.club==='eastport'),atReturn.find(r=>r.club==='eastport'));
      assert.equal(BigInt(weekLater.find(r=>r.club==='northbank').wholeBB)-BigInt(atReturn.find(r=>r.club==='northbank').wholeBB),10n);
    }};
  } catch(error) {close();throw error;}
}
