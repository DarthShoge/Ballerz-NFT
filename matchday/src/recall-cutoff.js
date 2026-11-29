import { PublicKey } from '@solana/web3.js';

// Capture the finalized head once for the entire batch. Requests received while
// the RPC is in flight belong to the next cutoff, even in the same millisecond.
export function recallCutoffs(db,rpc,loadConfig,clock,write) {
  db.exec(`CREATE TABLE IF NOT EXISTS loan_recall_cutoffs (
    agreement TEXT NOT NULL, signature TEXT NOT NULL, genesis TEXT NOT NULL,
    slot INTEGER NOT NULL, blockhash TEXT NOT NULL, blockTime INTEGER NOT NULL, capturedAt INTEGER NOT NULL,
    PRIMARY KEY(agreement,signature)) STRICT;
    CREATE INDEX IF NOT EXISTS recall_cutoff_slots ON loan_recall_cutoffs(genesis,slot)`);
  const outstanding=db.prepare(`SELECT r.agreement,r.signature,r.ownershipSlot,a.endAt,
      json_extract(a.terms,'$.genesis') AS genesis,json_extract(a.terms,'$.bbMint') AS bbMint,
      json_extract(a.terms,'$.sponsor') AS sponsor
    FROM loan_recall_requests r JOIN loan_agreements a ON a.id=r.agreement
    LEFT JOIN loan_recall_cutoffs c USING(agreement,signature)
    WHERE c.agreement IS NULL AND r.requestedAt<=? AND a.endAt>?`);
  const lookup=db.prepare(`SELECT genesis,slot,blockhash,blockTime,capturedAt
    FROM loan_recall_cutoffs WHERE agreement=? AND signature=?`);
  async function capture() {
    const startedAt=clock();
    const requests=outstanding.all(startedAt,startedAt);
    if (!requests.length) return {captured:0};
    const {genesis,bbMint,sponsor}=loadConfig();
    if (requests.some(r=>r.genesis!==genesis || r.bbMint!==bbMint || r.sponsor!==sponsor) ||
        await rpc.getGenesisHash()!==genesis) throw Error('Recall cutoff does not match the registered market.');
    const prior=db.prepare('SELECT MAX(slot) AS slot FROM loan_recall_cutoffs WHERE genesis=?').get(genesis);
    const payrollSlot=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='wage_credit' AND type='table'").get()
      ? db.prepare('SELECT MAX(slot) AS slot FROM wage_credit').get().slot : 0;
    const minContextSlot=requests.reduce((min,r)=>Math.max(min,r.ownershipSlot),Math.max(prior.slot??0,payrollSlot??0));
    const slot=await rpc.getSlot({commitment:'finalized',minContextSlot});
    if (!Number.isSafeInteger(slot) || slot<minContextSlot) throw Error('A current finalized slot is required.');
    const block=await rpc.getBlock(slot,{commitment:'finalized',transactionDetails:'none',rewards:false,maxSupportedTransactionVersion:0});
    if (!Number.isSafeInteger(block?.blockTime) || block.blockTime<=0 || typeof block.blockhash!=='string' ||
        new PublicKey(block.blockhash).toBase58()!==block.blockhash) throw Error('A finalized block header is required.');
    return write(()=>{
      const now=clock(),settings=loadConfig();
      if (now<startedAt || settings.genesis!==genesis || settings.bbMint!==bbMint || settings.sponsor!==sponsor)
        throw Error('The clock or registered market changed during cutoff capture.');
      if (db.prepare('SELECT 1 FROM loan_recall_cutoffs WHERE genesis=? AND (slot>? OR (slot=? AND (blockhash<>? OR blockTime<>?))) LIMIT 1')
        .get(genesis,slot,slot,block.blockhash,block.blockTime)) throw Error('Conflicting finalized checkpoint. Retry the cutoff.');
      const insert=db.prepare(`INSERT INTO loan_recall_cutoffs
        SELECT r.agreement,r.signature,?,?,?,?,? FROM loan_recall_requests r JOIN loan_agreements a ON r.agreement=a.id
        WHERE r.agreement=? AND r.signature=? AND a.endAt>? ON CONFLICT(agreement,signature) DO NOTHING`);
      let captured=0;
      for (const r of requests)
        captured+=insert.run(genesis,slot,block.blockhash,block.blockTime,now,r.agreement,r.signature,now).changes;
      return captured?{captured,slot,blockhash:block.blockhash,blockTime:block.blockTime,capturedAt:now}:{captured:0};
    });
  }
  return {capture,get:(agreement,signature)=>lookup.get(agreement,signature)};
}
