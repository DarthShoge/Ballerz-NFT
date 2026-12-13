// Synthetic finalized rows for isolated SQLite season and browser tests only.
// treasury-validator exercises actual signed postings against Agave.
import {DatabaseSync} from 'node:sqlite';
import {Keypair,PublicKey} from '@solana/web3.js';
import {digest} from '../src/starter-stock.js';
import {day} from '../src/league.js';

export function leagueWorld(file,starts){
  const db=new DatabaseSync(file);
  const clubs=[],key=Keypair.generate();
  const exec=(q,...args)=>db.prepare(q).run(...args);
  function post(entry){
    const row={fee:0,rent:0,book:'season-book',network:'test',...entry};
    exec("INSERT INTO treasury_postings VALUES('test',?,?)",entry.signature,JSON.stringify(row));
  }
  db.exec('BEGIN');
  for(let i=0;i<80;i++){
    const id=String(new PublicKey(Buffer.from(digest('club',i),'hex')));
    const owner=i?'owner-'+i:String(key.publicKey),handle='test-'+i;
    clubs.push(id);
    const doc={id,name:'Town '+i,handle,owner,rev:1,metadata:'test'};
    exec('INSERT INTO office_clubs VALUES(?,?,?,?)',id,owner,handle,JSON.stringify(doc));
    exec(`INSERT INTO founder_entries(club,ticket,applied,route,state,controller,rank,started,frozen,used,activeUntil)
      VALUES(?,?,?,'manual','ranked',?,?,1,0,1,?)`,id,id,starts-day,id,i+1,starts+52*day);
    exec("INSERT INTO founder_offers VALUES(?,?,'open',?,?,?,'accepted',1)",id,id,id,starts,starts);
    for(const [purpose,unit,amount] of [['founderStarter',1,5000000],['founderMedia',1,250000],
      ['appearance',8000,2160000],['prize',500,300000],['prize',1000,240000],['prize',20000,20000],
      ...[2,3,5,6,8,9,10,12,14].map(n=>['prize',n*1000,n*1000])]){
      const pool=[id,purpose,unit].join('/');
      post({id:pool,signature:pool,club:id,source:'initial',purpose,unit,amount,action:'open',recipient:id,funder:'pilot'});
    }
  }
  db.exec('COMMIT');
  function pay(league){
    for(const action of ['reserve','accrue','pay']){
      const {jobs,missing}=league.admin({round:'open',action:'payments'});
      if(missing.length || jobs.some(j=>j.action!==action))throw Error('Unexpected ledger delta.');
      db.exec('BEGIN');
      for(const j of jobs)post({action,id:j.id,...j.terms,signature:action+'-'+j.terms.reference});
      db.exec('COMMIT');
    }
  }
  return {db,key,clubs,pay};
}
