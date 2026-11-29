import { openLoanDesk } from '../src/loan-desk.js';

const [file,action,id,...extra]=process.argv.slice(2);
if (!file || extra.length || (action!==undefined && (action!=='settle' || !id)))
  throw Error('Use capture-recall-cutoff.mjs operator.json [settle AGREEMENT].');
const desk=openLoanDesk(file);
try {
  const result=action?await desk.settleRecall(id):await desk.captureRecallCutoff();
  console.log(JSON.stringify(result,null,2));
} finally {desk.close();}
