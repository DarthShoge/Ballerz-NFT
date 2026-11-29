import { PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { verifyWagePayment } from './wage-payment.js';

// Every eligible transferChecked instruction names the BB mint. Scan that
// address so the mint's own initialization is a positive end-of-history marker.
function createsMint(tx,mint) {
  const instructions=[...tx.transaction.message.instructions,
    ...(tx.meta.innerInstructions??[]).flatMap(group=>group.instructions)];
  return instructions.some(ix=>ix.programId.equals(TOKEN_PROGRAM_ID) &&
    ['initializeMint','initializeMint2'].includes(ix.parsed?.type) && ix.parsed.info.mint===mint);
}
export async function cutoffPayments(rpc,terms,checkpoint,mintCreationSignature) {
  const options={commitment:'finalized',maxSupportedTransactionVersion:0};
  if (terms.genesis!==checkpoint.genesis || await rpc.getGenesisHash()!==terms.genesis)
    throw Error('The cutoff belongs to a different payroll network.');
  const header=await rpc.getBlock(checkpoint.slot,{...options,transactionDetails:'none',rewards:false});
  if (!header || header.blockhash!==checkpoint.blockhash || header.blockTime!==checkpoint.blockTime)
    throw Error('Restore the recorded finalized cutoff before settling the recall.');
  let start;
  if (mintCreationSignature) {
    const tx=await rpc.getParsedTransaction(mintCreationSignature,options);
    if (tx?.meta?.err!==null || tx.transaction.signatures[0]!==mintCreationSignature ||
        !Number.isSafeInteger(tx.slot) || tx.slot>checkpoint.slot || !createsMint(tx,terms.mint))
      throw Error('Verify the finalized BB mint creation signature.');
    start=tx.slot;
  }
  async function requireHistory() {
    const floor=await rpc.getFirstAvailableBlock();
    if (!Number.isSafeInteger(floor) || floor<0 || floor>(start??checkpoint.slot))
      throw Error('Restore payroll history through BB mint creation before settling the recall.');
  }
  await requireHistory();
  const mint=new PublicKey(terms.mint);
  const signatures=[];
  let before,previousSlot=Infinity,seenCreation=false;
  const cursors=new Set();
  for (;;) {
    const page=await rpc.getSignaturesForAddress(mint,{before,limit:100,minContextSlot:checkpoint.slot},'finalized');
    for (const row of page) {
      if (!Number.isSafeInteger(row.slot) || row.slot>previousSlot) throw Error('Unordered finalized payroll history.');
      previousSlot=row.slot;
      if ((start!==undefined && row.slot<start) || row.slot>checkpoint.slot || row.err) continue;
      const tx=await rpc.getParsedTransaction(row.signature,options);
      if (tx?.meta?.err!==null || tx.slot!==row.slot || tx.transaction.signatures[0]!==row.signature)
        throw Error('Missing finalized payroll history.');
      if (verifyWagePayment(terms,row.signature,tx,true)) signatures.push(row.signature);
      if ((!mintCreationSignature || row.signature===mintCreationSignature) && createsMint(tx,terms.mint)) {
        if (start!==undefined && start!==row.slot) throw Error('Conflicting BB mint creation evidence.');
        start=row.slot;
        seenCreation=true;
      }
    }
    if (!page.length || (start!==undefined && page.at(-1).slot<start)) break;
    before=page.at(-1).signature;
    if (cursors.has(before)) throw Error('Finalized payroll history stopped advancing.');
    cursors.add(before);
  }
  if (!seenCreation) throw Error('Restore finalized address history through BB mint creation before settling the recall.');
  await requireHistory();
  return signatures;
}
