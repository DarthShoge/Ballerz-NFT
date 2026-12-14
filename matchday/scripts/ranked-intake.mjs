import { existsSync,readFileSync } from 'node:fs';
import { dirname,resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {Connection} from '@solana/web3.js';
import {loanNetwork} from '../src/loan-review.js';
import { rankedIntake } from '../src/ranked-intake.js';

const [action,file,inputFile,...rest]=process.argv.slice(2);
if (rest.length || !file || !inputFile || !['publish','review','fund','refund','submit','allocate','entitlements'].includes(action))
  throw Error('Use ranked-intake.mjs publish|review|fund|refund|submit|allocate|entitlements operator.json input.json.');
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const operator=read(file),input=read(inputFile);
const config={...operator.youthIntake,controlGroups:operator.controlGroups,reviewHolds:operator.reviewHolds};
const path=name=>resolve(dirname(file),name);
const sporting=path(config.sporting),sales=path(operator.ledger);
if (!existsSync(sporting) || !existsSync(sales)) throw Error('Select the existing intake registers.');
const db=new DatabaseSync(sporting);
try {
  db.exec('PRAGMA busy_timeout=5000');
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='intake_supply_reports'").get())
    throw Error('Publish the intake supply before the ranked draw.');
  db.prepare('ATTACH DATABASE ? AS sales').run(sales);
  const desk=rankedIntake(db);
  const endpoint=process.env.BALLERZ_DEVNET_RPC || 'https://api.devnet.solana.com';
  const rpc=new Connection(endpoint,'finalized');
  const pool=desk.publicView(input.opensAt);
  if(pool?.funding && pool.genesis!==loanNetwork(endpoint,operator.validatorGenesis))
    throw Error('Select the published draw network.');
  async function unsigned(tx){
    const value=await tx;
    return {feePayer:String(value.feePayer),lastValidBlockHeight:value.lastValidBlockHeight,
      transaction:value.serialize({requireAllSignatures:false}).toString('base64')};
  }
  const actions={
    fund:()=>unsigned(desk.fund(input,config,rpc)),
    refund:()=>unsigned(desk.refund(input,config,rpc)),
    allocate:()=>desk.allocate(input.opensAt,config),
    entitlements:()=>desk.entitlements(input.opensAt,config),
    publish:()=>desk.publish(input,read(path(config.catalogue)),config),
    review:()=>desk.review(input,config),
    submit:()=>desk.submitFunded(input,config,rpc)
  };
  const result=await actions[action]();
  console.log(action==='review'?result:JSON.stringify(result,null,2));
} finally {db.close();}
