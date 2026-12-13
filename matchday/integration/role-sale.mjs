import {walletLogin} from './wallet-login.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {writeFileSync} from 'node:fs';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {chromium} from 'playwright';
import {reviewGrantPurchase} from '../src/purchase-sponsorship.js';
import {openGrantLedger} from '../src/grant-ledger.js';
import {fixedMint,signTrial,settleTrial} from '../scripts/transfer-trial.mjs';
import {openStore} from '../src/local-store.js';
import {indexTransfers} from '../src/registration-index.js';
import {loanAgreements} from '../src/loan-agreements.js';
import {retirementPilot} from '../src/retirement.js';
import {wageObservations} from '../src/wage-observations.js';
import {buyerMessage} from '../public/buyer-message.js';
import {contract} from '../src/role-register.js';
import {GAME_WEEK_MS as day} from '../src/world-clock.js';

export async function roleSale(rpc,payer,world) {
  const [a,b,treasury]=Array.from({length:3},()=>Keypair.generate());
  const [bbMint,playerMint]=await Promise.all([
    fixedMint(rpc,payer,'role-sale-bb',[[a.publicKey,150000n],[b.publicKey,150000n]]),
    fixedMint(rpc,payer,'role-sale-player',[[a.publicKey,1n]])]);
  const mint=String(playerMint),sponsor=payer.publicKey,genesis=await rpc.getGenesisHash();
  const fixtureDb=join(world,'roles.sqlite'),saleLedger=join(world,'role-sales.sqlite'),file=join(world,'roles.json');
  const cfg={fixtureDb,saleLedger,validatorGenesis:genesis,genesis,sponsor:String(sponsor),bbMint:String(bbMint),
    players:{[mint]:'northbank-7'},wallets:{[a.publicKey]:'northbank',[b.publicKey]:'eastport'},
    loanManagers:{northbank:String(a.publicKey),eastport:String(b.publicKey)},roleGroups:{northbank:'A',eastport:'B'}};
  const ledger=openGrantLedger(saleLedger,{genesis,treasury:treasury.publicKey,controlGroups:new Map([[String(a.publicKey),'A'],[String(b.publicKey),'B']])});
  const store=openStore(fixtureDb),db=new DatabaseSync(fixtureDb);
  const purchase=async(from,to)=>{
    const reviewedTerms=await reviewGrantPurchase(rpc,ledger,{playerMint,bbMint,sponsor,seller:from.publicKey,price:10000,wages:30000},to.publicKey);
    const trial=await signTrial(rpc,payer,from,to,{playerMint,bbMint},{ledger,reviewedTerms});
    const receipt=await settleTrial(rpc,trial,ledger);
    assert.equal(receipt.buyerTitle.after,'1');
    assert.equal(receipt.sellerTitle.after,'0');
    await indexTransfers(rpc,store.registration,cfg,[trial]);
    await indexTransfers(rpc,store.registration,cfg,[trial]);
    return receipt;
  };
  let server,browser;
  try {
    const epoch=Date.now()-day;
    store.worldStart(epoch);
    await ledger.register({playerMint,bbMint,sponsor,seller:a.publicKey},0);
    await purchase(a,b);
    const desk=loanAgreements(db,rpc,()=>cfg);
    retirementPilot(db).enrol(mint,1,20);
    wageObservations(db,()=>cfg).assess({mint,ability:250,reference:'verified-role-opening'});
    desk.roles.operate({mint,action:'enrol',expires:Date.now()+20*day});
    writeFileSync(file,JSON.stringify(cfg));
    server=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{stdio:['ignore','pipe','inherit'],
      env:{...process.env,BALLERZ_DEVNET_RPC:rpc.rpcEndpoint,FIXTURE_DB:fixtureDb,BALLERZ_LOAN_OPERATOR:file,
        HOST:'127.0.0.1',PORT:'0',WORLD_START_UTC:new Date(epoch).toISOString()}});
    const [output]=await once(server.stdout,'data'),origin=String(output).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    browser=await chromium.launch();
    async function signRole(key,action) {
      const page=await (await walletLogin(origin,key)).page(browser,{viewport:{width:390,height:850}}),wallet=String(key.publicKey);
      let expected;
      try {
        await page.exposeFunction('approveRoleMessage',bytes=>{
          const data=Buffer.from(bytes);
          if (!data.toString().startsWith('View my Ballerz training report\n'+origin+'\nWallet: '+wallet+'\n'))
            assert.equal(data.toString(),expected);
          return [...ed25519.sign(data,key.secretKey.slice(0,32))];
        });
        await page.addInitScript(address=>{
          window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
            signMessage:async bytes=>Uint8Array.from(await window.approveRoleMessage([...bytes]))};
        },wallet);
        await page.goto(origin+'/training.html');
        await page.getByRole('button',{name:'Open training report with Solflare'}).click();
        await page.getByLabel('Offered role').selectOption({label:'regular'});
        await page.getByText('360 minutes in 6 eligible fixtures',{exact:true}).waitFor();
        assert.ok(await page.locator('body').evaluate(body=>body.scrollWidth<=window.innerWidth));
        await page.getByText('Check exact role terms',{exact:true}).click();
        expected=await page.locator('#contracts pre').textContent();
        assert.ok(expected.includes('Action: '+action+'\n') && expected.includes('360 minutes'));
        const reply=page.waitForResponse(r=>r.url().endsWith('/training/role'));
        await page.getByRole('button',{name:'Sign role terms with Solflare'}).click();
        const response=await reply;assert.equal(response.status(),200);
        await page.getByText(/Role approval recorded/).waitFor();
        assert.equal(await page.locator('#contracts').textContent(),'');
        return (await response.json()).id;
      } finally {await page.close();}
    }
    const original=await signRole(b,'initial');
    assert.equal(contract(db,mint).root,original);
    desk.buyers.record({mint,remaining:0});
    const [{report}]=desk.buyers.list(),wallet=String(a.publicKey);
    const signature=Buffer.from(ed25519.sign(Buffer.from(buyerMessage(report,wallet)),a.secretKey.slice(0,32))).toString('base64');
    desk.buyers.acknowledge({mint,wallet,signature});
    await assert.rejects(purchase(b,a),/signed role/);
    desk.roles.operate({mint,action:'invite',club:'northbank'});
    const next=await signRole(a,'purchase');
    const receipt=await purchase(b,a);
    assert.notEqual(next,original);
    assert.equal(contract(db,mint).root,next);
    assert.equal(contract(db,mint).reference,receipt.signature);
    assert.equal(db.prepare('SELECT count(*) AS n FROM role_spells').get().n,2);
  } finally {
    server?.kill();await browser?.close();db.close();store.close();ledger.close();
  }
}
