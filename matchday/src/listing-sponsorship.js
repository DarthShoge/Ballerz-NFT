import { ACCOUNT_SIZE, MULTISIG_SIZE } from '@solana/spl-token';
import { Keypair, SystemInstruction } from '@solana/web3.js';
import { cancelListingVersion, publishListing } from './player-transfer.js';

function lamports(value) {
  if (!Number.isSafeInteger(value) || value<0) throw Error('A verified cost in whole lamports is required.');
  return value;
}

export async function listingSponsorship(db,rpc,market,configuredCap) {
  const payer=market.sponsor.toBase58();
  db.exec(`CREATE TABLE IF NOT EXISTS listing_budgets(
    sponsor TEXT PRIMARY KEY, genesis TEXT NOT NULL, cap INTEGER NOT NULL CHECK(cap>=0)) STRICT;
    CREATE TABLE IF NOT EXISTS listing_sponsor_charges(
    sig TEXT PRIMARY KEY, sponsor TEXT NOT NULL, lamports INTEGER NOT NULL CHECK(lamports>=0)) STRICT;`);
  const previous=db.prepare('SELECT * FROM listing_budgets WHERE sponsor=?').get(payer);
  if (previous && previous.genesis!==market.genesis) throw Error('Listing budget belongs to another network.');
  // An existing isolated pilot fee account starts with its funded balance. A
  // deposit or process restart never silently increases this recorded allowance.
  const cap=lamports(configuredCap ?? previous?.cap ?? await rpc.getBalance(market.sponsor,'finalized'));
  db.prepare(`INSERT INTO listing_budgets VALUES(?,?,?) ON CONFLICT(sponsor) DO NOTHING`).run(payer,market.genesis,cap);
  if (!db.prepare('SELECT 1 FROM listing_budgets WHERE sponsor=? AND genesis=?').get(payer,market.genesis))
    throw Error('Listing budget belongs to another network.');
  if (configuredCap!==undefined) db.prepare('UPDATE listing_budgets SET cap=? WHERE sponsor=?').run(cap,payer);
  const ledger=db.prepare(`SELECT cap,COALESCE((SELECT SUM(lamports) FROM listing_sponsor_charges WHERE sponsor=b.sponsor),0) AS committed
    FROM listing_budgets b WHERE sponsor=?`);
  const seller=Keypair.generate().publicKey,version=Keypair.generate().publicKey;
  async function fee(tx) {
    return lamports((await rpc.getFeeForMessage(tx.compileMessage(),'confirmed')).value);
  }
  async function rates() {
    const [block,publishRent,cancelRent,balance,payerFloor]=await Promise.all([
      rpc.getLatestBlockhash('confirmed'),rpc.getMinimumBalanceForRentExemption(MULTISIG_SIZE),
      rpc.getMinimumBalanceForRentExemption(ACCOUNT_SIZE),rpc.getBalance(market.sponsor,'confirmed'),
      rpc.getMinimumBalanceForRentExemption(0)]);
    // web3.js also returns zero when the rent RPC responds with an error.
    if (![publishRent,cancelRent,payerFloor].every(n=>Number.isSafeInteger(n) && n>0))
      throw Error('A positive rent quote is required for every sponsor account.');
    const sample={...market,...block,seller,version,price:1,wages:0,disclosures:''};
    const [listingFee,cancelFee]=await Promise.all([fee(publishListing(sample,lamports(publishRent))),fee(cancelListingVersion(sample))]);
    return {list:lamports(listingFee+publishRent),cancel:lamports(cancelFee+lamports(cancelRent)),
      cancelRent,publishRent,spendable:Math.max(0,lamports(balance)-lamports(payerFloor))};
  }
  function available(costs,requests) {
    const {cap,committed}=ledger.get(payer);
    const remaining=Math.max(0,cap-committed);
    const funds=Math.min(remaining,costs.spendable);
    return {cap,committed,remaining,list:requests>=2 && funds>=lamports(costs.list+costs.cancel),
      cancel:requests>=1 && funds>=costs.cancel};
  }
  async function price(tx,action,costs) {
    const rent=action==='list'?SystemInstruction.decodeCreateAccount(tx.instructions[0]).lamports:costs.cancelRent;
    if (action==='list' && rent<costs.publishRent) throw Error('The reviewed listing no longer covers account rent.');
    return lamports(await fee(tx)+lamports(rent));
  }
  function charge(sig,amount) {
    db.prepare('INSERT INTO listing_sponsor_charges VALUES(?,?,?)').run(sig,payer,amount);
  }
  return {rates,available,price,charge};
}
