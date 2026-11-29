import { PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { verifyWagePayment } from './wage-payment.js';

// An address history can end silently at an RPC's retention boundary. On a
// pruned node, prove coverage back to creation of this market's legacy BB mint.
export async function cutoffPayments(rpc,terms,checkpoint,mintCreationSignature) {
  const options={commitment:'finalized',maxSupportedTransactionVersion:0};
  if (terms.genesis!==checkpoint.genesis || await rpc.getGenesisHash()!==terms.genesis)
    throw Error('The cutoff belongs to a different payroll network.');
  const header=await rpc.getBlock(checkpoint.slot,{...options,transactionDetails:'none',rewards:false});
  if (!header || header.blockhash!==checkpoint.blockhash || header.blockTime!==checkpoint.blockTime)
    throw Error('Restore the recorded finalized cutoff before settling the recall.');
  let start=0;
  if (mintCreationSignature) {
    const tx=await rpc.getParsedTransaction(mintCreationSignature,options);
    if (tx?.meta?.err!==null || tx.transaction.signatures[0]!==mintCreationSignature ||
        !Number.isSafeInteger(tx.slot) || tx.slot>checkpoint.slot || !tx.transaction.message.instructions.some(ix=>
          ix.programId.equals(TOKEN_PROGRAM_ID) && ['initializeMint','initializeMint2'].includes(ix.parsed?.type) &&
          ix.parsed.info.mint===terms.mint)) throw Error('Verify the finalized BB mint creation signature.');
    start=tx.slot;
  }
  async function requireHistory() {
    const floor=await rpc.getFirstAvailableBlock();
    if (!Number.isSafeInteger(floor) || floor<0 || floor>Math.max(1,start))
      throw Error('Restore payroll history through BB mint creation before settling the recall.');
  }
  await requireHistory();
  const payroll=new PublicKey(terms.payroll);
  const signatures=[];
  let before,previousSlot=Infinity;
  const cursors=new Set();
  for (;;) {
    const page=await rpc.getSignaturesForAddress(payroll,{before,limit:100,minContextSlot:checkpoint.slot},'finalized');
    for (const row of page) {
      if (!Number.isSafeInteger(row.slot) || row.slot>previousSlot) throw Error('Unordered finalized payroll history.');
      previousSlot=row.slot;
      if (row.slot<start || row.slot>checkpoint.slot || row.err) continue;
      const tx=await rpc.getParsedTransaction(row.signature,options);
      if (tx?.meta?.err!==null || tx.slot!==row.slot || tx.transaction.signatures[0]!==row.signature)
        throw Error('Missing finalized payroll history.');
      if (verifyWagePayment(terms,row.signature,tx,true)) signatures.push(row.signature);
    }
    if (!page.length || page.at(-1).slot<start) break;
    before=page.at(-1).signature;
    if (cursors.has(before)) throw Error('Finalized payroll history stopped advancing.');
    cursors.add(before);
  }
  await requireHistory();
  return signatures;
}
