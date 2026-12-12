import {readFileSync} from 'node:fs';
import {openLoanDesk} from '../src/loan-desk.js';

const [operator,file]=process.argv.slice(2);
if (!operator || !file) throw Error('Use rule-role-evidence.mjs operator.json ruling.json');
const desk=openLoanDesk(operator);
try {console.log(JSON.stringify(desk.training.rule(JSON.parse(readFileSync(file,'utf8')))));}
finally {desk.close();}
