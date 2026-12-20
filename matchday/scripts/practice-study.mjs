// Local only. Compare like-for-like seeds, with 4-4-2 and no human commands.
import {draw,recruitedOpponent} from '../src/recruitment-pool.js';
import {defaultPlan} from '../src/football.js';
import {matchRatings,practiceSide,friendlyPlan} from '../src/friendly-ratings.js';
import {preset,squad} from '../public/recruitment-rules.js';
import {playTrial} from './coast-study.mjs';

const trials=Number(process.argv[2]??100);
if(!Number.isSafeInteger(trials)||trials<1||trials>10000)throw Error('Choose 1–10000 starts.');
const away={id:'exhibition',name:'Harbour Vale',friendlyMovement:2,squad:recruitedOpponent('exhibition',7)};
for(const template of ['free','spread']){
  for(const setup of ['old','practice','managed','high line','old high line']){
    const result={template,setup,trials,wins:0,losses:0,heavy:0,scored:0,conceded:0,offsides:0};
    for(let i=1;i<=trials;i++){
      const id='practice-'+i;
      const players=squad(draw(id),preset(template));
      const execution=setup.startsWith('old')?0:1;
      const home={id,name:id,squad:players,friendlyMovement:2,execution};
      const high=setup.endsWith('high line');
      const opponent={...away,execution,squad:high||!execution?away.squad:practiceSide(players,matchRatings(players),away.squad)};
      const plan=defaultPlan(home,'4-4-2');
      if(high)Object.assign(plan,{tempo:'quick',buildUp:'direct'});
      const coach=high||setup==='managed';
      const other=coach?{...friendlyPlan(opponent),tactic:high?'gegenpress':'balanced'}:
        defaultPlan(opponent,'4-4-2',execution?'balanced':'wing');
      const {score:[a,b],stats}=playTrial([home,opponent],[plan,other],i,coach?1:null);
      result.scored+=a;result.conceded+=b;result.offsides+=stats.offsides[0];
      result.wins+=Number(a>b);result.losses+=Number(a<b);result.heavy+=Number(b-a>=3);
    }
    console.log(JSON.stringify(result));
  }
}
