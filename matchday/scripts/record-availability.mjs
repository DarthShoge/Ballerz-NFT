import {openLoanDesk} from '../src/loan-desk.js';

const [operator,fixture,mint,verdict,source,...extra]=process.argv.slice(2);
if (!operator || !source || extra.length) throw Error('Use record-availability.mjs operator.json fixture mint fit|injured evidence-reference');
const desk=openLoanDesk(operator);
try {console.log(JSON.stringify(desk.training.availability({fixture,mint,verdict,source})));}
finally {desk.close();}
