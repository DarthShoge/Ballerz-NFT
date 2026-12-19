// Local single-club rehearsal only. Never copy a WAL by hand, copy the payer,
// publish from a checkpoint or automatically replace the live sporting record.
import {backup,DatabaseSync} from 'node:sqlite';
import {closeSync,lstatSync,mkdirSync,openSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const check=value=>{if(!value)throw Error('Unverified Coast recovery copy.');};
const stat=path=>lstatSync(path,{throwIfNoEntry:false});
const fileId=path=>{
  const entry=stat(path);
  check(entry?.isFile() && !entry.isSymbolicLink() && entry.nlink===1);
  return [entry.dev,entry.ino].join('/');
};
function fingerprint(path){
  const id=fileId(path),entry=stat(path);
  return [id,entry.size,entry.mtimeMs,entry.ctimeMs].join('/');
}
const day=86400000;
const identifier=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
function inspect(file,wallet,signer,prepare=false){
  fileId(file);
  const db=new DatabaseSync(file,{readOnly:!prepare});
  try{
    // A checkpoint must stand on its own, including after a machine restart.
    if(prepare)check(db.prepare('PRAGMA journal_mode=DELETE').get().journal_mode==='delete');
    check(db.prepare('PRAGMA quick_check').get().quick_check==='ok');
    const save=db.prepare('SELECT * FROM division_save WHERE id=1').get();
    check(save?.wallet===wallet && save.signer===signer);
    const world=JSON.parse(save.doc);
    const {season,completed,order,games,teams}=world;
    check(world.recruitment===true && typeof season==='string' && identifier.test(season) &&
      Number.isInteger(completed) && completed>=0 && completed<=18 && games.length===90 && order.length===10);
    const receipts=db.prepare('SELECT round,payload,hash,signature,slot FROM division_receipts ORDER BY round').all();
    check(receipts.length===completed+1);
    for(const [round,r] of receipts.entries()){
      check(r.round===round && createHash('sha256').update(r.payload).digest('hex')===r.hash);
      const payload=JSON.parse(r.payload);
      if(!round){
        const original=games.map(({final,fixture,...g})=>g);
        check(isDeepStrictEqual(payload,{season,teams,order,games:original,rules:'coast-draft-v1'}));
      }else{
        const rows=games.filter(g=>g.round===round);
        check(rows.length===5 && rows.every(g=>g.final));
        const results=rows.map(g=>[g.id,g.final.score,g.final.kind??null]);
        check(isDeepStrictEqual(payload,{season,round,previous:receipts[round-1].hash,results}));
      }
    }
    check(games.filter(g=>g.final).length===completed*5);
    return {season,completed,receipts};
  }finally{db.close();}
}

// A rollback must not overwrite a copy with more ledger evidence.
function follows(previous,next){
  check(previous.season===next.season && previous.completed<=next.completed);
  previous.receipts.forEach((r,i)=>{
    const n=next.receipts[i];
    check(n.hash===r.hash && (!r.signature||r.signature===n.signature) && (r.slot===null||r.slot===n.slot));
  });
}

export function coastRecovery(root,wallet,signer,clock=Date.now){
  const live=join(root,'recruitment.sqlite');
  const dest=join(root,'recovery');
  let running,version,reader,verified,source,previous,problem=false;
  const status=()=>({state:problem?'warning':verified?'verified':'pending',...verified});
  async function run(){
    let temp;
    try{
      source??=fileId(live);
      check(fileId(live)===source);
      reader??=new DatabaseSync(live,{readOnly:true});
      const current=reader.prepare('PRAGMA data_version').get().data_version;
      const now=clock();
      if(!stat(dest))mkdirSync(dest,{mode:0o700});
      const folder=stat(dest);
      check(folder.isDirectory()&&!folder.isSymbolicLink());
      if(current===version && Math.floor(verified.at/day)===Math.floor(now/day) && !problem &&
        stat(previous.path) && fingerprint(previous.path)===previous.id)return;
      const candidate=join(dest,'.'+randomUUID()+'.part');
      const handle=openSync(candidate,'wx',0o600);
      temp=candidate;
      closeSync(handle);
      await backup(reader,temp);
      check(fileId(live)===source);
      const after=stat(dest);
      check(after.isDirectory()&&!after.isSymbolicLink() && folder.dev===after.dev && folder.ino===after.ino);
      const next=inspect(temp,wallet,signer,true);
      const slot=join(dest,next.season+'-'+new Date(now).getUTCDay()+'.sqlite');
      if(previous)follows(previous.record,next);
      // Across a restart the most recent copy can have a different weekday.
      // Check the fixed seven slots before accepting the first replacement.
      if(!previous || previous.path!==slot || problem){
        for(let weekday=0;weekday<7;weekday++){
          const path=join(dest,next.season+'-'+weekday+'.sqlite');
          if(stat(path))follows(inspect(path,wallet,signer),next);
        }
      }else if(stat(slot))follows(inspect(slot,wallet,signer),next);
      renameSync(temp,slot);
      temp=null;
      previous={path:slot,id:fingerprint(slot),record:next};
      problem=false;version=current;
      verified={at:now,round:next.completed};
    }catch{
      problem=true;
    }finally{
      if(temp)for(const ext of ['','-wal','-shm','-journal']){
        try{rmSync(temp+ext,{force:true});}catch{/* Never touch another snapshot. */}
      }
    }
  }
  return {
    status,
    tick(){
      if(!running)running=run().finally(()=>{running=null;});
      return running;
    },
    async close(){await running;reader?.close();reader=null;}
  };
}
