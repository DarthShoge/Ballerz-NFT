import { openLoanDesk } from '../src/loan-desk.js';
import { readFileSync } from 'node:fs';

const [operator,id,outcome,resultFile]=process.argv.slice(2);
if (!operator || !id || !['completed','skipped'].includes(outcome))
  throw Error('Use finish-training.mjs operator.json reservation-id completed|skipped [settled-result.json].');
const desk=openLoanDesk(operator);
try {
  const result=resultFile===undefined ? undefined : JSON.parse(readFileSync(resultFile,'utf8'));
  console.log(JSON.stringify(desk.training.finish(id,outcome,result)));
}
finally {desk.close();}
