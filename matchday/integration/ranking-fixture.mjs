import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Keypair } from '@solana/web3.js';
import { ed25519 } from '@noble/curves/ed25519';
import { openGrantLedger } from '../src/grant-ledger.js';
import { openStore } from '../src/local-store.js';
import { intakeReports } from '../src/intake-supply.js';
import { rankedIntake } from '../src/ranked-intake.js';
import { GAME_YEAR_MS,GAME_WEEK_MS } from '../src/world-clock.js';
import { developmentAbility } from '../src/development-ability.js';

export const signText=(text,key)=>Buffer.from(ed25519.sign(Buffer.from(text),key.secretKey.slice(0,32))).toString('base64');
export function rankingFixture(t,opensAt=Date.now()-2000,genesis='pilot',market={}) {
  const dir=mkdtempSync(join(tmpdir(),'ballerz-rank-')),file=join(dir,'sport.sqlite'),ledger=join(dir,'sales.sqlite');
  const closesAt=opensAt+90000,epoch=opensAt-8*GAME_YEAR_MS;
  let now=opensAt-500;
  const store=openStore(file,()=>now);
  store.worldStart(epoch);
  const db=new DatabaseSync(file);
  const treasury=Keypair.generate().publicKey,treasuryWallet=String(market.seller??treasury);
  const keys={northbank:market.buyer??Keypair.generate(),eastport:Keypair.generate()};
  const managers=Object.fromEntries(Object.entries(keys).map(([club,k])=>[club,String(k.publicKey)]));
  const controlGroups={[treasuryWallet]:'office',[managers.northbank]:'north',[managers.eastport]:'east'};
  openGrantLedger(ledger,{genesis,treasury,controlGroups:new Map(Object.entries(controlGroups))}).close();
  db.prepare('ATTACH DATABASE ? AS sales').run(ledger);
  t.after(()=>{db.close();store.close();rmSync(dir,{recursive:true,force:true});});
  const supply=intakeReports(db,()=>now),desk=rankedIntake(db,()=>now);
  const claims=[],titles=new Map(),successionHolds=[];
  developmentAbility(db);
  for (const [id,club,year] of [['northbank-9','northbank',5],['northbank-10','northbank',7],['eastport-9','eastport',7]]) {
    const mint=String(Keypair.generate().publicKey);
    titles.set(mint,{position:'FW',kind:'tradeable'});claims.push(mint);
    db.prepare('INSERT INTO sporting_players VALUES(?,?,?,?,?)').run(id,mint,genesis,market.bb??'bb',market.sponsor??'sponsor');
    db.prepare("INSERT INTO sporting_sales VALUES(?,?,?,?,?,'finalized',1,0,?,?)")
      .run('joining-'+mint,id,'treasury',club,'{}',epoch,epoch);
    const week=db.prepare('INSERT INTO wage_weekly_ability VALUES(?,?,750,?)');
    for (let i=0;i<26;i++) {
      week.run(mint,i+1,epoch+i*GAME_WEEK_MS);
      week.run(mint,i+53,epoch+(i+52)*GAME_WEEK_MS);
    }
    db.prepare('INSERT INTO career_year_ends VALUES(?,?,39,100,1,?)').run(mint,year,JSON.stringify({club,qualifies:true}));
    successionHolds.push({opensAt,club,claim:mint,wallet:managers[club],reference:'booking-'+mint,bb:200000});
  }
  const snapshot={genesis,treasury:treasuryWallet,titles,stock:[],slot:12};
  const previous=epoch+6*GAME_YEAR_MS;
  now=previous-1;
  supply.publish({opensAt:previous,throughYear:5},snapshot);
  now=opensAt-500;
  supply.publish({opensAt,throughYear:7,expansion:{approval:'pilot',mix:{GK:0,DF:0,MF:0,FW:8}}},snapshot);
  const config={treasuryWallet,managers,controlGroups,successionHolds,rehearsal:true};
  const catalogue=Array.from({length:10},(_,i)=>({mint:String(Keypair.generate().publicKey),name:'Prospect '+i,kind:'tradeable',
    wonderkid:true,position:'FW',ability:180+i,scoutingReport:'High potential',fee:100000+100*i,wages:1000}));
  const manifest={opensAt,closesAt,wonderkids:catalogue.map(p=>p.mint)};
  function signed(claim,choices,revision=1) {
    const {club}=successionHolds.find(h=>h.claim===claim);
    const request={opensAt,claim,club,choices,revision};
    return {...request,signature:signText(desk.review(request,config),keys[club])};
  }
  return {dir,file,ledger,db,treasury,desk,store,supply,snapshot,config,catalogue,manifest,opensAt,closesAt,previous,claims,keys,signed,
    time:instant=>{now=instant;},publish:()=>desk.publish(manifest,catalogue,config)};
}
