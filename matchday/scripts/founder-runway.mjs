import {runway,expansion,stress} from '../src/founder-runway.js';

const pilot=runway({count:80}),cohort=runway();
const proposal={reserve:900000000,committed:636000000,divisions:1,firstRank:81,feesReady:true,
  operationsReady:true,seasonReconciled:true,ready:64};
const eligible=expansion(proposal);
console.log(JSON.stringify({pilot,cohort,eligible,twoSeasonsOnly:expansion({...proposal,reserve:proposal.committed+eligible.twoSeasons}),
  shock:stress(),noAcademy:stress(6,0),supplySensitivity:[1e12,1e14,1e15].map(supply=>({
    supply,atReferenceUSD:supply/100000,unallocatedBB:runway({supply}).headroom
  }))},null,2));
