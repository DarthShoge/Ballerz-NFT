import {GAME_WEEK_MS} from './world-clock.js';

// #280. Freeze the rounded scouting impression at appointment time. No
// engine values, individual ratings, names or development ceilings are kept.
export function squadImpression(players){
  const stars=players.filter(p=>!p.unavailable).map(p=>p.assessment?.technical)
    .filter(n=>Number.isInteger(n)&&n>=1&&n<=5);
  if(stars.length<11)return null;
  return Math.round(stars.reduce((sum,n)=>sum+n,0)/stars.length);
}

// Each query is scoped to the club. Verify the exact signed appointment
// again before crediting a completed named session. Results are context only.
export function careerEvidence(db,club,owner,epoch,since,now){
  const matches=db.prepare(`SELECT fixture,at,json_extract(doc,'$.score[0]') ours,
    json_extract(doc,'$.score[1]') theirs FROM office_reports
    WHERE club=? AND kind IN ('division','cup','league') AND at>? AND at<=?
    AND json_extract(doc,'$.ruling') IS NULL ORDER BY at`).all(club,since,now);
  const sessions=db.prepare(`SELECT r.week,d.recordedAt AS at,json_extract(p.terms,'$.appointment') ref
    FROM training_plans p JOIN training_runs r ON r.plan=p.id
    JOIN focused_sessions s ON s.id=r.session AND s.mint=p.mint AND s.week=r.week
    JOIN development_results d ON d.session=s.id AND d.mint=s.mint
    WHERE p.team=? AND s.status='completed' AND s.wallet=? AND d.recordedAt BETWEEN ? AND ?
    AND json_extract(p.terms,'$.epoch')=? AND json_extract(p.terms,'$.specialist')=1
    AND json_extract(p.terms,'$.delegation.params.player')=s.player
    AND json_extract(p.terms,'$.delegation.params.skill')=s.skill`).all('office:'+club,owner,since,now,epoch);
  return {matches,sessions};
}

// #281. Trial qualifications describe experience only. No training, lineup,
// scouting, contract or simulation engine consumes these labels.
const paths={
  silva:'Forward selection',patel:'Individual development',diallo:'Recruitment',
  walker:'Youth development',bellini:'Match analysis',reed:'Workload management',santos:'Succession planning'
};
export function careerFor(id,orders,owner,epoch,now,{matches=[],sessions=[]}={}){
  const weeks=new Set(),refs=new Set(),rows=[];
  let experience=0,delivered=0,trained=0;
  for(const o of orders){
    if(o.id!==id || o.owner!==owner || o.epoch!==epoch || !o.ref || refs.has(o.ref) ||
      weeks.has(o.week) || o.at>now || o.at<o.week || o.at>=o.week+GAME_WEEK_MS)continue;
    weeks.add(o.week);refs.add(o.ref);
    const end=o.week+GAME_WEEK_MS;
    const until=Math.min(end,o.cancelled??end);
    const results={wins:0,draws:0,losses:0};
    const fixtures=new Set();
    for(const g of matches){
      if(!g.fixture || fixtures.has(g.fixture) || g.at<=o.at || g.at>=until || g.at>now ||
        ![g.ours,g.theirs].every(n=>Number.isSafeInteger(n)&&n>=0))continue;
      fixtures.add(g.fixture);
      results[g.ours>g.theirs?'wins':g.ours===g.theirs?'draws':'losses']++;
    }
    const session=id==='patel' && o.duty==='delegate' && sessions.some(s=>s.ref===o.ref &&
      s.week===o.week && s.at>=o.at && s.at<until && s.at<=now);
    const reports=o.followup && o.updated<=now?2:1;
    const credit=now>=end && !o.cancelled && (session || fixtures.size>0);
    if(credit)experience++;
    if(session)trained++;
    delivered+=reports;
    rows.push({at:o.at,duty:o.duty,stars:o.squadStars??null,reports,session,results,credit,
      status:o.cancelled?'Cancelled':now>=end?'Ended':'Active'});
  }
  return {specialism:paths[id],appointments:rows.length,delivered,trained,experience,
    reputation:experience<3?'Provisional':experience<8?'Established':'Experienced',
    qualification:experience<3?'Trainee':experience<8?'Qualified':'Senior',
    next:experience<3?3:experience<8?8:null,recent:rows.sort((a,b)=>b.at-a.at).slice(0,6)};
}
