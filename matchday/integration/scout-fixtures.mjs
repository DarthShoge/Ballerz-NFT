import {Keypair} from '@solana/web3.js';
import {createProspect} from '../src/prospect.js';
import {leagueExperience} from '../src/league-experience.js';
import {observeScouts} from '../src/scouting.js';

export const key=()=>String(Keypair.generate().publicKey);
export const sample=(opens,name='Nico Alder')=>({name,age:17,position:'FW',ability:180,
  attributes:{Finishing:15,Pace:17,Movement:13},fee:100000,wages:30000,opens});

// Only isolated test books use synthetic issuance. Agave tests issue the actual SPL title.
export function fixtureProspect(db,at,name,ceiling=727){
  const id=key(),data=createProspect(sample(at+100,name),id,key(),key(),at,ceiling);
  db.prepare('INSERT INTO prospect_issues VALUES(?,?,?,?,?,?,?,?,?,?)').run(
    id,key(),JSON.stringify(data.profile),ceiling,data.salt,data.commitment,'fixture',10,id,'test');
  db.prepare('INSERT INTO wage_mint_assessments VALUES(?,?,?,?)').run(id,180,'initial',at);
  return data;
}
export function field(db,id,at){
  const player='northbank-7';
  db.prepare('INSERT INTO sporting_players VALUES(?,?,?,?,?)').run(player,id,
    JSON.parse(db.prepare('SELECT profile FROM prospect_issues WHERE mint=?').get(id).profile).chain,key(),key());
  db.prepare("INSERT INTO sporting_sales VALUES('sale',?,'eastport','northbank','{}','finalized',1,0,?,?)")
    .run(player,at,at);
}
export function match(db,fixture,deadlineAt,change=()=>{}){
  const player='northbank-7';
  const state={appearanceApproval:{},schedule:{competition:'league',kickoffAt:deadlineAt+1,deadlineAt},
    registrations:{[player]:{club:'northbank',reference:'sale'}},
    result:{engineVersion:7,score:[0,0],performances:[[{playerId:player,minutes:3,
      roleTimeMs:{'wideMidfield/winger':120000,'centralMidfield/central-midfielder':60000}}],[]]}};
  change(state);
  leagueExperience(db).record(fixture,state);
  observeScouts(db,fixture,deadlineAt,deadlineAt+5);
}
