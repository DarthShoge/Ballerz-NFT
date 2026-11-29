import { readFileSync } from 'node:fs';
import { openLoanDesk } from '../src/loan-desk.js';

const [action,operator,input]=process.argv.slice(2);
if (!['assess','capture','estimate','evidence'].includes(action) || !operator || !input)
  throw Error('Use observe-wages.mjs assess|capture|estimate|evidence operator.json INPUT (a mint for estimate, a JSON file otherwise).');
const desk=openLoanDesk(operator);
try {
  const book=desk.wageObservations();
  const result=action==='estimate' ? book.estimate(input) : book[action](JSON.parse(readFileSync(input,'utf8')));
  console.log(JSON.stringify(result,null,2));
} finally {desk.close();}
