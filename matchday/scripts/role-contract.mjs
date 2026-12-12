import {readFileSync} from 'node:fs';
import {openLoanDesk} from '../src/loan-desk.js';
const [operator,file]=process.argv.slice(2);
if (!operator || !file) throw Error('Use role-contract.mjs operator.json action.json');
const desk=openLoanDesk(operator);
try {console.log(JSON.stringify(desk.roles.operate(JSON.parse(readFileSync(file,'utf8')))));}
finally {desk.close();}
