import {PublicKey,Transaction,TransactionInstruction} from '@solana/web3.js';
import bs58 from 'bs58';
import {createHash} from 'node:crypto';

const memo=new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const devnet='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const check=value=>{if(!value)throw Error('Unexpected division receipt.');};

function message(payer,blockhash,hash){
  return new Transaction({feePayer:payer,recentBlockhash:blockhash}).add(
    new TransactionInstruction({keys:[],programId:memo,data:Buffer.from('ballerz:division:v1:'+hash)}));
}

// Only called from the server's season transaction. No user-provided memo, address or fee.
export function enqueue(db,round,record){
  const payload=JSON.stringify(record);
  const hash=createHash('sha256').update(payload).digest('hex');
  db.prepare('INSERT INTO division_receipts(round,hash,payload) VALUES(?,?,?)').run(round,hash,payload);
}

export function receiptQueue(db,payer,rpc){
  db.exec(`CREATE TABLE IF NOT EXISTS division_receipts(
    round INTEGER PRIMARY KEY CHECK(round BETWEEN 0 AND 18),hash TEXT UNIQUE NOT NULL,
    payload TEXT NOT NULL,raw BLOB,valid INTEGER,signature TEXT UNIQUE,slot INTEGER)`);
  const pending=db.prepare('SELECT * FROM division_receipts WHERE slot IS NULL ORDER BY round LIMIT 1');
  const list=db.prepare('SELECT round,hash,payload,signature,slot FROM division_receipts ORDER BY round');
  let publishing=false;
  async function publish(){
    if(publishing)return;
    publishing=true;
    try{
      const row=pending.get();
      if(!row)return;
      check(await rpc.getGenesisHash()===devnet);
      check(createHash('sha256').update(row.payload).digest('hex')===row.hash);
      if(!row.raw){
        const {blockhash,lastValidBlockHeight}=await rpc.getLatestBlockhash('finalized');
        const tx=message(payer.publicKey,blockhash,row.hash);
        const {value}=await rpc.getFeeForMessage(tx.compileMessage(),'finalized');
        check(Number.isSafeInteger(value) && value>0 && value<=10000);
        tx.sign(payer);
        row.raw=tx.serialize();
        row.valid=lastValidBlockHeight;
        row.signature=bs58.encode(tx.signature);
        // Commit before broadcast. Competing workers can only resend the winning bytes.
        if(!db.prepare(`UPDATE division_receipts SET raw=?,valid=?,signature=?
          WHERE round=? AND hash=? AND raw IS NULL`).run(row.raw,row.valid,row.signature,row.round,row.hash).changes)return;
      }
      const tx=Transaction.from(row.raw);
      const expected=message(payer.publicKey,tx.recentBlockhash,row.hash).serializeMessage();
      check(tx.verifySignatures() && bs58.encode(tx.signature)===row.signature && tx.serializeMessage().equals(expected));
      const receipt=await rpc.getTransaction(row.signature,{commitment:'finalized',maxSupportedTransactionVersion:0});
      if(receipt){
        check(receipt.meta?.err===null && receipt.transaction.signatures[0]===row.signature &&
          Buffer.from(receipt.transaction.message.serialize()).equals(expected));
        db.prepare('UPDATE division_receipts SET slot=? WHERE round=? AND signature=? AND slot IS NULL')
          .run(receipt.slot,row.round,row.signature);
        return;
      }
      // Never issue a replacement signature after an ambiguous timeout or expiry.
      if(await rpc.getBlockHeight('finalized')>row.valid)throw Error('Check the expired division receipt on Devnet.');
      check(await rpc.sendRawTransaction(Buffer.from(row.raw),{maxRetries:2,preflightCommitment:'finalized'})===row.signature);
    }finally{publishing=false;}
  }
  return {publish,list:()=>list.all()};
}
