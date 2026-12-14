import {Keypair,PublicKey,SystemInstruction,SystemProgram,Transaction,TransactionInstruction} from '@solana/web3.js';
import {MINT_SIZE,TOKEN_PROGRAM_ID,AuthorityType,getAssociatedTokenAddressSync,
  createInitializeMint2Instruction,createMintToInstruction,createSetAuthorityInstruction,
  createAssociatedTokenAccountIdempotentInstruction} from '@solana/spl-token';
import bs58 from 'bs58';
import {createProspect,digest,ensure,replay,rules} from './prospect.js';
import {scouting} from './scouting.js';

const memo=new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
function note(fields){
  return new TransactionInstruction({programId:memo,keys:[],data:Buffer.from(JSON.stringify([rules,...fields]))});
}
export function issueTitle({profile,commitment},rent){
  const payer=new PublicKey(profile.authority),mint=new PublicKey(profile.id);
  const account=getAssociatedTokenAddressSync(mint,payer);
  return new Transaction().add(
    SystemProgram.createAccount({fromPubkey:payer,newAccountPubkey:mint,space:MINT_SIZE,lamports:rent,programId:TOKEN_PROGRAM_ID}),
    createInitializeMint2Instruction(mint,0,payer,null),
    createAssociatedTokenAccountIdempotentInstruction(payer,account,payer,mint),
    createMintToInstruction(mint,account,payer,1n),
    createSetAuthorityInstruction(mint,payer,AuthorityType.MintTokens,null),
    note(['issue',profile.id,digest(profile),commitment]));
}
export function checkpoint(id,count,hash){
  return new Transaction().add(note(['checkpoint',id,count,hash]));
}

function validate(tx,profile,commitment,point){
  const payer=new PublicKey(profile.authority);
  const expected=point?checkpoint(profile.id,point.events,point.hash):
    issueTitle({profile,commitment},SystemInstruction.decodeCreateAccount(tx.instructions[0]).lamports);
  expected.feePayer=payer;expected.recentBlockhash=tx.recentBlockhash;
  ensure(tx.verifySignatures() && tx.serializeMessage().equals(expected.serializeMessage()));
}
async function receipt(rpc,profile,commitment,ref,point){
  const record=await rpc.getTransaction(ref,{commitment:'finalized',maxSupportedTransactionVersion:0});
  if(!record)return null;
  const {transaction,meta,slot}=record;
  ensure(meta?.err===null && transaction.signatures[0]===ref && Number.isSafeInteger(slot));
  validate(Transaction.populate(transaction.message,transaction.signatures),profile,commitment,point);
  if(!point){
    const balance=meta.postTokenBalances.filter(t=>t.mint===profile.id);
    ensure(balance.length===1 && balance[0].owner===profile.authority &&
      balance[0].uiTokenAmount.amount==='1' && balance[0].uiTokenAmount.decimals===0);
  }
  return slot;
}

// Verify exported records against an independently selected issuer and network.
// Unanchored suffixes are reported explicitly, even if they replay consistently.
export async function verifyProspect(rpc,proof,issuer){
  const {profile,commitment,ref,events,reveal,checkpoints}=proof;
  ensure(profile.rules===rules && profile.authority===String(issuer) && profile.chain===await rpc.getGenesisHash());
  const state=replay(profile,commitment,events,reveal);
  ensure(state.retired===!!reveal && state.current===proof.current && state.peak===proof.peak && state.hash===proof.hash);
  let slot=await receipt(rpc,profile,commitment,ref);
  ensure(slot!==null && slot===proof.slot);
  let anchored=0;
  for(const point of checkpoints){
    ensure(Number.isSafeInteger(point.events) && point.events>anchored && point.events<=events.length &&
      state.hashes[point.events]===point.hash);
    const next=await receipt(rpc,profile,commitment,point.ref,point);
    ensure(next!==null && next>=slot && point.slot===next);
    anchored=point.events;slot=next;
  }
  return {id:profile.id,anchored,pending:events.length-anchored,peak:state.peak,revealed:state.retired};
}

export function prospectOperator(db,rpc,issuer,genesis,clock=Date.now){
  const desk=scouting(db,clock);
  const authority=String(issuer.publicKey);
  async function broadcast(row,profile,commitment,point){
    ensure(profile.authority===authority && profile.chain===genesis && genesis===await rpc.getGenesisHash());
    const {wire,ref}=row;
    const tx=Transaction.from(Buffer.from(wire,'base64'));
    validate(tx,profile,commitment,point);
    ensure(bs58.encode(tx.signature)===ref);
    let slot=await receipt(rpc,profile,commitment,ref,point);
    if(slot===null){
      const result=await rpc.sendRawTransaction(tx.serialize());
      ensure(result===ref);
      const status=await rpc.confirmTransaction(ref,'finalized');
      ensure(status.value.err===null);
      slot=await receipt(rpc,profile,commitment,ref,point);
    }
    ensure(slot!==null);
    return slot;
  }
  async function sign(tx,...keys){
    ensure(await rpc.getGenesisHash()===genesis);
    tx.feePayer=issuer.publicKey;
    tx.recentBlockhash=(await rpc.getLatestBlockhash('finalized')).blockhash;
    tx.sign(issuer,...keys);
    return [bs58.encode(tx.signature),tx.serialize().toString('base64')];
  }
  async function issue(batch,input){
    ensure(typeof batch==='string' && /^[a-z0-9-]{1,64}$/.test(batch));
    const find=()=>db.prepare('SELECT * FROM prospect_issues WHERE batch=?').get(batch);
    if(!find()){
      const key=Keypair.generate();
      const prospect=createProspect(input,key.publicKey,authority,genesis,clock());
      const {profile,ceiling,salt,commitment}=prospect;
      const rent=await rpc.getMinimumBalanceForRentExemption(MINT_SIZE);
      ensure(Number.isSafeInteger(rent) && rent>0);
      const [ref,wire]=await sign(issueTitle(prospect,rent),key);
      db.prepare(`INSERT INTO prospect_issues(batch,mint,ref,profile,ceiling,salt,commitment,wire,request)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(batch) DO NOTHING`)
        .run(batch,profile.id,ref,JSON.stringify(profile),ceiling,salt,commitment,wire,digest(input));
    }
    const row=find(),profile=JSON.parse(row.profile);
    ensure(row.request===digest(input) && row.mint===profile.id &&
      digest([rules,profile,row.ceiling,row.salt])===row.commitment);
    const slot=await broadcast(row,profile,row.commitment);
    db.exec('BEGIN IMMEDIATE');
    try{
      if(db.prepare('UPDATE prospect_issues SET slot=? WHERE mint=? AND slot IS NULL').run(slot,row.mint).changes){
        db.prepare('INSERT INTO wage_mint_assessments VALUES(?,?,?,?)').run(row.mint,profile.ability,row.ref,profile.at);
      }
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return desk.report(row.mint);
  }
  async function anchor(id){
    const proof=desk.report(id);
    await verifyProspect(rpc,proof,issuer.publicKey);
    const events=proof.events.length;
    if(!events)return proof;
    const pending=()=>db.prepare('SELECT * FROM prospect_anchors WHERE mint=? AND slot IS NULL ORDER BY events LIMIT 1').get(id);
    if(!pending() && proof.checkpoints.at(-1)?.events!==events){
      const [ref,wire]=await sign(checkpoint(id,events,proof.hash));
      db.prepare('INSERT OR IGNORE INTO prospect_anchors VALUES(?,?,?,?,?,NULL)').run(id,events,proof.hash,ref,wire);
    }
    const point=pending();
    if(point){
      ensure(replay(proof.profile,proof.commitment,proof.events,proof.reveal).hashes[point.events]===point.hash);
      const slot=await broadcast(point,proof.profile,proof.commitment,point);
      db.prepare('UPDATE prospect_anchors SET slot=? WHERE ref=? AND slot IS NULL').run(slot,point.ref);
    }
    return desk.report(id);
  }
  return {issue,anchor};
}
