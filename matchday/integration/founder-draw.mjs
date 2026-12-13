import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {founders} from '../src/founder-admission.js';
import {PublicKey} from '@solana/web3.js';
import {identity} from '../src/paid-term.js';

// Issue real bids from reviewed club records, then discover a shared controller.
export function overlappingBids(x,{a,b,send}){
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE office_clubs(id TEXT PRIMARY KEY,doc TEXT)');
    const desk=founders(db,Date.now),{admin}=desk;
    const title=String(x.market.mint),people=[a,b],groups=[],ids=[];
    for(const [i,k] of people.entries()){
      const id=String(new PublicKey(identity('club',i?'northbank':'eastport')));
      ids.push(id);
      db.prepare('INSERT INTO office_clubs VALUES(?,?)').run(id,JSON.stringify({id,owner:String(k.publicKey)}));
      desk.signed({id},'founderApply',{route:'manual'});
      const token=String(i+1).repeat(64);
      admin({...admin({action:'queue'})[i],action:'verify',person:token,controller:token});
      const {group}=admin({action:'draw',title,club:id,amount:5200,ref:'bid-'+i});
      groups.push(group);send(x.claim(k,{group}),[k]);
    }
    const review=()=>admin({action:'queue'})[1];
    admin({...review(),action:'link',related:ids[0],basis:'transfer-authority'});
    const state=x.read();
    assert.throws(()=>desk.withdrawal(x.api,state,'bid-0'));
    assert.throws(()=>desk.withdrawal(x.api,{...state,mint:ids[0]},'bid-1'));
    const release=desk.withdrawal(x.api,state,'bid-1');
    desk.signed({id:ids[1]},'founderAppeal',{version:String(review().version)});
    admin({...review(),action:'decide',controller:'2'.repeat(64)});
    const replacement=admin({action:'draw',title,club:ids[1],amount:5200,ref:'retry'});
    assert.equal(replacement.group,groups[1]);
    assert.throws(()=>desk.withdrawal(x.api,state,'bid-1'));
    return {release,groups};
  }finally{db.close();}
}
