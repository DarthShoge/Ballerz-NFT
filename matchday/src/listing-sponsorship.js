import { ACCOUNT_SIZE, MULTISIG_SIZE } from '@solana/spl-token';
import { Keypair, SystemInstruction } from '@solana/web3.js';
import { cancelListingVersion, publishListing } from './player-transfer.js';

function lamports(value) {
  if (!Number.isSafeInteger(value) || value<0) throw Error('A verified cost in whole lamports is required.');
  return value;
}

export function verifiedRent(value) {
  if (!Number.isSafeInteger(value) || value<=0) throw Error('A positive rent quote is required for every sponsor account.');
  return value;
}

export async function messageFee(rpc,tx) {
  return lamports((await rpc.getFeeForMessage(tx.compileMessage(),'confirmed')).value);
}

export async function listingSponsorship(db,rpc,market,configuredCap,{configure=true}={}) {
  const payer=market.sponsor.toBase58();
  db.exec(`CREATE TABLE IF NOT EXISTS listing_budgets(
    sponsor TEXT PRIMARY KEY, genesis TEXT NOT NULL, cap INTEGER NOT NULL CHECK(cap>=0)) STRICT;
    CREATE TABLE IF NOT EXISTS listing_sponsor_charges(
    sig TEXT PRIMARY KEY, sponsor TEXT NOT NULL, lamports INTEGER NOT NULL CHECK(lamports>=0)) STRICT;
    CREATE TABLE IF NOT EXISTS purchase_sponsorship(
      purchase TEXT PRIMARY KEY, publication TEXT NOT NULL, sponsor TEXT NOT NULL, mint TEXT NOT NULL,
      operation TEXT, journal TEXT NOT NULL, pending INTEGER NOT NULL CHECK(pending IN (0,1))) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS active_purchase_operation ON purchase_sponsorship(sponsor,mint,operation)
      WHERE pending=1 AND operation IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS first_purchase_operation ON purchase_sponsorship(sponsor,mint,operation)
      WHERE operation='first-transfer-v1';`);
  const previous=db.prepare('SELECT * FROM listing_budgets WHERE sponsor=?').get(payer);
  if (previous && previous.genesis!==market.genesis) throw Error('Listing budget belongs to another network.');
  // An existing isolated pilot fee account starts with its funded balance. A
  // deposit or process restart never silently increases this recorded allowance.
  const cap=lamports(configuredCap ?? previous?.cap ?? await rpc.getBalance(market.sponsor,'finalized'));
  db.prepare(`INSERT INTO listing_budgets VALUES(?,?,?) ON CONFLICT(sponsor) DO NOTHING`).run(payer,market.genesis,cap);
  if (!db.prepare('SELECT 1 FROM listing_budgets WHERE sponsor=? AND genesis=?').get(payer,market.genesis))
    throw Error('Listing budget belongs to another network.');
  if (configure && configuredCap!==undefined) db.prepare('UPDATE listing_budgets SET cap=? WHERE sponsor=?').run(cap,payer);
  const ledger=db.prepare(`SELECT cap,COALESCE((SELECT SUM(lamports) FROM listing_sponsor_charges WHERE sponsor=b.sponsor),0) AS committed
    FROM listing_budgets b WHERE sponsor=?`);
  const seller=Keypair.generate().publicKey,version=Keypair.generate().publicKey;
  const fee=tx=>messageFee(rpc,tx);
  async function rates() {
    const [block,publishRent,cancelRent,balance,payerFloor]=await Promise.all([
      rpc.getLatestBlockhash('confirmed'),rpc.getMinimumBalanceForRentExemption(MULTISIG_SIZE),
      rpc.getMinimumBalanceForRentExemption(ACCOUNT_SIZE),rpc.getBalance(market.sponsor,'confirmed'),
      rpc.getMinimumBalanceForRentExemption(0)]);
    // web3.js also returns zero when the rent RPC responds with an error.
    [publishRent,cancelRent,payerFloor].forEach(verifiedRent);
    const sample={...market,...block,seller,version,price:1,wages:0,disclosures:''};
    const [listingFee,cancelFee]=await Promise.all([fee(publishListing(sample,lamports(publishRent))),fee(cancelListingVersion(sample))]);
    return {list:lamports(listingFee+publishRent),cancel:lamports(cancelFee+lamports(cancelRent)),
      cancelRent,publishRent,spendable:Math.max(0,lamports(balance)-lamports(payerFloor))};
  }
  function capacity(costs) {
    const entry=ledger.get(payer);
    const cap=configure ? entry.cap : Math.min(entry.cap,configuredCap ?? entry.cap);
    const {committed}=entry;
    const remaining=Math.max(0,cap-committed);
    const outstanding=db.prepare(`SELECT COALESCE(SUM(lamports),0) AS n FROM listing_sponsor_charges WHERE sponsor=?
      AND sig IN (SELECT purchase FROM purchase_sponsorship WHERE pending=1
        UNION SELECT publication FROM purchase_sponsorship WHERE pending=1)`).get(payer).n;
    return {cap,committed,remaining,funds:Math.min(remaining,Math.max(0,costs.spendable-outstanding))};
  }
  function available(costs,requests) {
    const {cap,committed,remaining,funds}=capacity(costs);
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
  return {rates,available,capacity,price,charge};
}
