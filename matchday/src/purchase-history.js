// Until submission the first signature is still spending authority. Search by
// the listing's public version account before using a signature-based RPC.
export async function publishedPurchase(rpc,listing,reference) {
  let before;
  for (;;) {
    const rows=await rpc.getSignaturesForAddress(listing.version,{before,limit:100},'confirmed');
    if (rows.some(row=>row.signature===reference)) return true;
    if (rows.length<100) return false;
    const oldest=rows.at(-1).signature;
    if (!oldest || oldest===before) throw Error('Could not verify listing history.');
    before=oldest;
  }
}

// Settlement verifies this expiry against the operator's original journal.
// Once it passes on the finalized fork, direct history can recover an old
// receipt even if the RPC has pruned the listing account's signature index.
export async function expiredPurchase(rpc,listing,height) {
  return height>listing.lastValidBlockHeight &&
    !(await rpc.isBlockhashValid(listing.blockhash,{commitment:'finalized'})).value;
}
