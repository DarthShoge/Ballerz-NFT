import {evaluateOffer,negotiationTerms} from '../public/staff-negotiation.js';
import {GAME_WEEK_MS} from './world-clock.js';
import {requireClub as check} from './club-names.js';
import {staffWelfare} from './staff-welfare.js';
import {careerLedger} from './staff-careers.js';
import {career,candidates,payrollCap,hireTerms,restriction} from '../public/staff-market-rules.js';

// Report the strongest advantage without revealing a rival's identity or terms.
function reasonFor(winner,other){
  if(!other)return 'Only qualifying offer';
  if(winner.score===other.score){
    if(winner.incumbent!==other.incumbent)return 'Tie settled by continuity';
    return winner.submitted===other.submitted?'Equal offers':'Earlier offer won the tie';
  }
  const a=JSON.parse(winner.terms).factors,b=JSON.parse(other.terms).factors;
  if(!a || !b)return 'Best overall fit';
  const [best]=Object.keys(a).sort((x,y)=>(a[y]-b[y])-(a[x]-b[x]));
  return 'Strongest advantage of the winning offer · '+best;
}

// Active and pre-signed deals use half-open intervals on the server clock.
export function staffMarket(db,prestige){
  db.exec(`CREATE TABLE IF NOT EXISTS staff_contracts(
    number INTEGER PRIMARY KEY,club TEXT NOT NULL,candidate TEXT NOT NULL,
    starts INTEGER NOT NULL,ends INTEGER NOT NULL,terms TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS staff_bids(
    source INTEGER NOT NULL REFERENCES staff_contracts(number),club TEXT NOT NULL,
    version INTEGER NOT NULL,terms TEXT NOT NULL,score INTEGER NOT NULL,
    incumbent INTEGER NOT NULL,submitted INTEGER NOT NULL,outcome TEXT,
    PRIMARY KEY(source,club)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS pending_staff_bids ON staff_bids(outcome,source);
  CREATE INDEX IF NOT EXISTS staff_bidders ON staff_bids(club,outcome);
  CREATE INDEX IF NOT EXISTS staff_expiry ON staff_contracts(ends);
  CREATE INDEX IF NOT EXISTS staff_history ON staff_contracts(club,number);`);
  const scores=careerLedger(db),welfare=staffWelfare(db);
  const active=db.prepare('SELECT * FROM staff_contracts WHERE ends>? ORDER BY number');
  const latest=db.prepare('SELECT max(number) n FROM staff_contracts WHERE club=?');
  const insert=db.prepare('INSERT INTO staff_contracts(club,candidate,starts,ends,terms) VALUES(?,?,?,?,?)');

  const pending=db.prepare(`SELECT b.*,c.ends deadline FROM staff_bids b JOIN staff_contracts c ON b.source=c.number
    WHERE b.outcome IS NULL AND c.ends<=?
    ORDER BY b.source,b.score DESC,b.incumbent DESC,b.submitted,b.club`);
  const decide=db.prepare("UPDATE staff_bids SET outcome=?,terms=json_set(terms,'$.reason',?) WHERE source=? AND club=?");
  const own=db.prepare(`SELECT b.terms,b.version,b.outcome,c.ends deadline FROM staff_bids b
    JOIN staff_contracts c ON b.source=c.number WHERE b.club=? ORDER BY c.ends DESC`);
  const previous=db.prepare(`SELECT starts FROM staff_contracts WHERE candidate=? AND club=? AND ends=?
    AND NOT EXISTS(SELECT 1 FROM staff_responses WHERE contract=staff_contracts.number AND choice='release')`);
  const bid=db.prepare(`INSERT INTO staff_bids VALUES(?,?,1,?,?,?,?,NULL)
    ON CONFLICT(source,club) DO UPDATE SET version=version+1,terms=excluded.terms,
    score=excluded.score,submitted=excluded.submitted`);

  // Every live offer reserves its full cost. Settle once inside the office write
  // transaction, including after downtime, with no dependence on reader order.
  function settle(now){
    const rows=pending.all(now);
    let winner;
    for(const [index,row] of rows.entries()){
      const won=winner?.source!==row.source;
      if(won){
        winner=row;
        const {factors,...p}=JSON.parse(row.terms);
        insert.run(row.club,p.id,row.deadline,row.deadline+p.weeks*GAME_WEEK_MS,JSON.stringify(p));
      }
      const other=won?rows[index+1]:row;
      const reason=reasonFor(winner,other?.source===row.source?other:null);
      decide.run(won?'Accepted':'Declined',reason,row.source,row.club);
    }
  }
  function view(id,now){
    settle(now);
    const bids=[],decisions=[],service={};
    for(const row of own.all(id)){
      if(row.outcome && decisions.length>=5)continue;
      const {factors,...p}=JSON.parse(row.terms);
      if(row.outcome)decisions.push({name:p.name,wage:p.wage,at:row.deadline,outcome:row.outcome,reason:p.reason});
      else bids.push({...p,version:row.version,starts:row.deadline,ends:row.deadline+p.weeks*GAME_WEEK_MS});
    }
    const contracts=[],incoming=[],taken=[],windows={},points=scores();
    const offers=candidates.map(p=>career(p,points.get(p.id)??0));
    const rows=active.all(now);
    const queued=new Set(rows.filter(r=>r.starts>now).map(r=>r.candidate));
    let available=payrollCap;
    for(const row of rows){
      const future=row.starts>now;
      if(!future && row.ends-now<=GAME_WEEK_MS && !queued.has(row.candidate))windows[row.candidate]=row.ends;
      if(row.club!==id){taken.push(row.candidate);continue;}
      if(!future){
        let start=row.starts,prior;
        while((prior=previous.get(row.candidate,id,start)))start=prior.starts;
        service[row.candidate]=Math.floor((row.ends-start)/GAME_WEEK_MS);
      }
      const signed=JSON.parse(row.terms),profile=offers.find(p=>p.id===signed.id);
      const person={...signed,points:profile.points,reputation:profile.reputation,next:profile.next,
        qualification:profile.qualification,level:profile.level,
        ...(signed.skills?{skills:profile.skills}:{hours:profile.hours}),
        contract:String(row.number),starts:row.starts,ends:row.ends};
      if(future)incoming.push(person);
      else{
        contracts.push(person);
        available-=person.wage;
      }
    }
    return {contracts,incoming,offers,bids,decisions,service,prestige:prestige(id,now),taken:[...new Set(taken)],windows,now,available,revision:latest.get(id).n??0};
  }
  function hire(id,p,now,site){
    const person=site.staff?.offers.find(x=>x.id===p.candidate);
    check(person,'Activate a squad and select a listed candidate.');
    const starts=site.staff.windows[person.id],negotiated=p.asking!==undefined;
    const wage=Number(p.wage);
    check(Number.isSafeInteger(wage) && wage>0 && wage<=payrollCap,'Invalid weekly wage.');
    check(!starts || negotiated,'Approach window changed. Refresh the market.');
    const terms=negotiated?negotiationTerms(person,site,wage):hireTerms(person,site.staff);
    check(Object.entries(terms).every(([k,v])=>p[k]===v),
      'Terms or payroll changed. Refresh the staff market.');
    const offer={...person,wage};
    const reason=restriction(offer,site);
    check(!reason,reason);
    const fit=evaluateOffer(person,site,wage);
    check(wage>=fit.minimum,'Counteroffer required. Review staff preferences.');
    if(!starts){
      insert.run(id,person.id,now,now+person.weeks*GAME_WEEK_MS,JSON.stringify(offer));
      return;
    }
    const source=active.all(now).find(r=>r.candidate===person.id && r.ends===starts);
    check(source,'Contract no longer open.');
    const factors={prestige:fit.prestige*100,facilities:fit.facilities*100,loyalty:fit.loyalty*100};
    factors.wages=fit.score-factors.prestige-factors.facilities-factors.loyalty;
    bid.run(source.number,id,JSON.stringify({...offer,factors}),fit.score,Number(source.club===id),now);
  }
  return {view,hire,welfare};
}
