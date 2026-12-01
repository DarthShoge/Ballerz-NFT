import { existsSync,readFileSync } from 'node:fs';
import { dirname,resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { rankedIntake } from '../src/ranked-intake.js';

const [action,file,inputFile,...rest]=process.argv.slice(2);
if (rest.length || !file || !inputFile || !['publish','review','submit','allocate','entitlements'].includes(action))
  throw Error('Use ranked-intake.mjs publish|review|submit|allocate|entitlements operator.json input.json.');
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
  const actions={
    allocate:()=>desk.allocate(input.opensAt,config),
    entitlements:()=>desk.entitlements(input.opensAt,config),
    publish:()=>desk.publish(input,read(path(config.catalogue)),config),
    review:()=>desk.review(input,config),
    submit:()=>desk.submit(input,config)
  };
  const result=actions[action]();
  console.log(action==='review'?result:JSON.stringify(result,null,2));
} finally {db.close();}
