import { readFileSync } from 'node:fs';
import { openLoanDesk } from '../src/loan-desk.js';

const [action,operator,input]=process.argv.slice(2);
if (!['assess','capture','due','estimate','evidence'].includes(action) || !operator || (action==='due' ? input!==undefined : !input))
  throw Error('Use observe-wages.mjs due operator.json, or assess|capture|estimate|evidence operator.json INPUT.');
const desk=openLoanDesk(operator);
try {
  const book=desk.wageObservations();
  let result;
  if (action==='due') result=book.captureDue();
  else if (action==='estimate') result=book.estimate(input);
  else result=book[action](JSON.parse(readFileSync(input,'utf8')));
  console.log(JSON.stringify(result,null,2));
} finally {desk.close();}
