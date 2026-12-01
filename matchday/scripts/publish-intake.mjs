import { existsSync,readFileSync } from 'node:fs';
import { dirname,resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Connection,PublicKey } from '@solana/web3.js';
import { DEVNET_GENESIS } from '../src/devnet-settlement.js';
import { intakeReports } from '../src/intake-supply.js';
import { treasuryInventory } from '../src/intake-inventory.js';

const [file,manifest,...rest]=process.argv.slice(2);
if (!file || !manifest || rest.length) throw Error('Use publish-intake.mjs operator.json intake.json.');
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const config=read(file),input=read(manifest),base=dirname(file);
if ('expansion' in input) throw Error('Select a configured expansion budget by its approval reference.');
if ('expansionApproval' in input) {
  const budgets=config.youthIntake.expansionBudgets ?? {};
  if (typeof input.expansionApproval!=='string' || !Object.hasOwn(budgets,input.expansionApproval))
    throw Error('Unknown expansion approval.');
  input.expansion={approval:input.expansionApproval,mix:budgets[input.expansionApproval]};
}
const sportFile=resolve(base,config.youthIntake.sporting),saleFile=resolve(base,config.ledger);
if (!existsSync(sportFile) || !existsSync(saleFile)) throw Error('Use the existing sporting and sale registers.');
const owner=new PublicKey(config.youthIntake.treasuryWallet);
const endpoint=process.env.BALLERZ_DEVNET_RPC || 'https://api.devnet.solana.com';
const genesis=['127.0.0.1','localhost','[::1]'].includes(new URL(endpoint).hostname) && config.validatorGenesis || DEVNET_GENESIS;
const catalogue=read(resolve(base,config.youthIntake.catalogue));
const snapshot=await treasuryInventory(new Connection(endpoint,'finalized'),owner,genesis,catalogue);
const db=new DatabaseSync(sportFile);
try {
  db.exec('PRAGMA busy_timeout=5000');
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='career_year_ends' AND type='table'").get())
    throw Error('Choose the sporting register used for year-end retirement checks.');
  db.prepare('ATTACH DATABASE ? AS sales').run(saleFile);
  const reports=intakeReports(db);
  console.log(JSON.stringify(reports.publish(input,snapshot),null,2));
} finally {db.close();}
