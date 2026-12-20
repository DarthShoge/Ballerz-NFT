// #227. Reproducible private playtest. No SQLite, wallet or network access.
// Compare the four registration templates against the same nine opponents,
// using the same season, shape and kick-off seed in every treatment.
import {pathToFileURL} from 'node:url';
import {draw,recruitedOpponent} from '../src/recruitment-pool.js';
import {preset,squad,shapes,lineup,tactics} from '../public/recruitment-rules.js';
import {matchTeams} from '../src/football.js';
import {formationSlots} from '../src/match-formations.js';
import {digest} from '../src/starter-stock.js';
import {advanceMatch,matchResult,startMatch} from '../src/match-engine.js';
import {friendlyPlan} from '../src/friendly-ratings.js';
import {manageComputerTeam} from '../src/computer-manager.js';

const styles=['press','balanced','counter','possession','gegenpress','tiki','vertical','wing','direct'];
const presets=['free','spread','finish','back'];
const pairKeys=['score','shots','onTarget','xg','saves','possession','subs'];
const sum=xs=>xs[0]+xs[1];
const round=n=>Math.round(n*1000)/1000;
const sample=()=>({games:0,abandoned:0,blank:0,points:0,ballInPlaySeconds:0,
  ...Object.fromEntries(pairKeys.map(k=>[k,[0,0]]))});

export function playTrial(teams,plans,seed,coach=1){
  const game=startMatch(matchTeams(plans,teams),()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296));
  if(coach!==null)game.teams[coach].manualSubstitutions=true;
  advanceMatch(game,Infinity,{onAction:coach===null?undefined:state=>manageComputerTeam(state,coach)});
  return matchResult(game);
}
export function addResult(total,r,side=0){
  if(!r.score){total.abandoned++;return;}
  const [a,b]=[r.score[side],r.score[1-side]];
  total.games++;
  total.points+=a===b?1:a>b?3:0;
  total.blank+=Number(a+b===0);
  total.ballInPlaySeconds+=r.ballInPlaySeconds;
  const subs=['home','away'].map(s=>r.timeline.filter(e=>e.type==='substitution'&&e.side===s).length);
  for(const k of pairKeys){
    const pair=k==='score'?r.score:k==='subs'?subs:r.stats[k];
    total[k][0]+=pair[side];total[k][1]+=pair[1-side];
  }
}
export function summarize(t){
  if(!t.games)return {games:0,abandoned:t.abandoned};
  const n=t.games,goals=sum(t.score)/n,shots=sum(t.shots)/n,nil=t.blank/n;
  return {games:n,abandoned:t.abandoned,goals:round(goals),shotsCombined:round(shots),
    nilPercent:round(nil*100),withinTarget:goals>=2&&goals<=3&&shots>=18&&shots<=30&&nil<.2,
    pointsPerGame:round(t.points/n),minutesInPlay:round(t.ballInPlaySeconds/n/60),
    ...Object.fromEntries(pairKeys.map(k=>[k,t[k].map(v=>round(v/n))]))};
}
export function study({runs=1,set='control',allStyles=false,mirror=false,peers=false,rotate=false,noCoach=false,execution=false}={}){
  if(!Number.isInteger(runs)||runs<1||runs>1000||!['control','holdout'].includes(set)||peers&&rotate)throw Error('Invalid study settings.');
  const groups=new Map();
  const add=(name,r,side)=>{
    if(!groups.has(name))groups.set(name,sample());
    addResult(groups.get(name),r,side);
  };
  for(let n=0;n<runs;n++){
    const seed=digest('coast-study-v1',set,n);
    const stock=draw(seed);
    for(let i=0;i<styles.length;i++){
      const id=digest(seed,i).slice(0,16);
      const peerStock=peers||rotate?draw(id):null;
      const away={id,name:'Opponent',squad:recruitedOpponent(id,i),friendlyMovement:2,...(execution&&{execution:1})};
      const ai={...friendlyPlan(away),tactic:styles[i]};
      for(const shape of shapes)for(const type of presets){
        const players=squad(stock,preset(type,shape));
        const home={id:seed,name:'Manager',squad:players,friendlyMovement:2,...(execution&&{execution:1})};
        const xi=lineup(shape,formationSlots).xi.map(j=>players[j].id);
        // Rotation holds the budget template constant but varies the opposing
        // shape independently of ours. Across three draws each style starts
        // in each shape, using the corresponding registered players.
        const otherShape=rotate?shapes[(n+i)%shapes.length]:shape;
        const rival=peerStock?{...away,squad:squad(peerStock,preset(type,otherShape))}:away;
        const peerXI=peerStock?lineup(otherShape,formationSlots).xi.map(j=>rival.squad[j].id):null;
        for(const tactic of allStyles?Object.keys(tactics):['balanced']){
          const plan={xi,formation:shape,tactic};
          // Matched opening selections, with independent names, attributes and ages.
          // Keep the live computer manager's touchline decisions and substitutions.
          const opposing=peerStock?{xi:peerXI,formation:otherShape,tactic:peers?tactic:styles[i]}:ai;
          const kick=parseInt(digest(seed,i,'kick').slice(0,8),16);
          for(const side of mirror?[0,1]:[0]){
            const r=playTrial(side?[rival,home]:[home,rival],side?[opposing,plan]:[plan,opposing],kick,noCoach?null:1-side);
            if(rotate)add('shapes/'+shape+'/'+otherShape,r,side);
            for(const group of ['all','template/'+type,'formation/'+shape,'tactic/'+tactic,'opponent/'+opposing.tactic,
              'side/'+side,'strategy/'+type+'/'+shape+'/'+tactic])add(group,r,side);
          }
        }
      }
    }
    if(runs>=5 && (n+1)%5===0)console.error(set,n+1,'of',runs,JSON.stringify(summarize(groups.get('all'))));
  }
  return {version:1,...(execution&&{execution:1}),set,runs,allStyles,mirror,peers,rotate,noCoach,groups:Object.fromEntries(Array.from(groups,([k,v])=>[k,summarize(v)]))};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(JSON.stringify(study({runs:Number(process.argv[2]??1),set:process.argv[3]??'control',
    allStyles:process.argv.includes('--styles'),mirror:process.argv.includes('--mirror'),peers:process.argv.includes('--peers'),
    execution:process.argv.includes('--execution'),rotate:process.argv.includes('--rotate'),noCoach:process.argv.includes('--no-coach')})));
}
