import {existsSync} from 'node:fs';
import {openStore} from '../src/local-store.js';
import {openLoanDesk} from '../src/loan-desk.js';

const [file,mint,week,reason,operator]=process.argv.slice(2);
if(!file || !existsSync(file) || !mint || !/^\d+$/.test(week) || !['injury','protected rest','fit'].includes(reason))
  throw Error('Use training-absence.mjs database permanent-id week-start-ms "protected rest"|injury|fit [operator.json]');
const store=openStore(file);
let desk;
try{
  if(operator){
    desk=openLoanDesk(operator,file);
    store.training.useMarket(desk.training.trainingPool);
  }
  store.training.absence(mint,Number(week),reason);
  console.log('Training availability recorded.');
}finally{
  desk?.close();store.close();
}
