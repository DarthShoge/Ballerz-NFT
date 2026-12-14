import {developmentAbility} from './development-ability.js';
import {GAME_YEAR_MS} from './world-clock.js';
import {requireClub as check} from './club-names.js';
import {digest,ensure,estimate,replay,rules} from './prospect.js';

export function scouting(db,clock=Date.now){
  developmentAbility(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS prospect_issues(
      mint TEXT PRIMARY KEY,ref TEXT UNIQUE NOT NULL,profile TEXT NOT NULL,ceiling INTEGER NOT NULL,
      salt TEXT NOT NULL,commitment TEXT UNIQUE NOT NULL,wire TEXT NOT NULL,slot INTEGER,
      batch TEXT UNIQUE NOT NULL,request TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS prospect_anchors(
      mint TEXT NOT NULL,events INTEGER NOT NULL,hash TEXT NOT NULL,ref TEXT UNIQUE NOT NULL,
      wire TEXT NOT NULL,slot INTEGER,PRIMARY KEY(mint,events)) STRICT;
    CREATE TABLE IF NOT EXISTS scout_orders(club TEXT PRIMARY KEY,mint TEXT NOT NULL,since INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS scout_evidence(club TEXT NOT NULL,mint TEXT NOT NULL,fixture TEXT NOT NULL,
      observed INTEGER NOT NULL,PRIMARY KEY(club,mint,fixture)) STRICT;
    CREATE TABLE IF NOT EXISTS scout_reports(club TEXT NOT NULL,mint TEXT NOT NULL,issued INTEGER NOT NULL,
      version TEXT NOT NULL,estimate TEXT NOT NULL,PRIMARY KEY(club,mint)) STRICT;
    CREATE INDEX IF NOT EXISTS scout_active ON scout_orders(mint);
    CREATE UNIQUE INDEX IF NOT EXISTS one_pending_prospect_anchor ON prospect_anchors(mint) WHERE slot IS NULL;
    CREATE TRIGGER IF NOT EXISTS prospect_registration BEFORE INSERT ON sporting_players
    WHEN EXISTS(SELECT 1 FROM prospect_issues WHERE mint=new.mint AND
      (slot IS NULL OR json_extract(profile,'$.chain')<>new.genesis))
    BEGIN SELECT RAISE(ABORT,'Await finalized issuance on this network.'); END;
    CREATE TRIGGER IF NOT EXISTS prospect_age BEFORE INSERT ON career_enrolments
    WHEN EXISTS(SELECT 1 FROM prospect_issues WHERE mint=new.mint AND
      (new.keeper<>(json_extract(profile,'$.position')='GK') OR new.firstAge<>json_extract(profile,'$.age')+
        new.firstYear-1-CAST((json_extract(profile,'$.at')-(SELECT start_at FROM world_clock WHERE id=1))/${GAME_YEAR_MS} AS INTEGER)))
    BEGIN SELECT RAISE(ABORT,'Use the committed age and position.'); END;
    CREATE TRIGGER IF NOT EXISTS prospect_sale BEFORE UPDATE OF status ON sporting_sales
    WHEN new.status='finalized' AND EXISTS(SELECT 1 FROM prospect_issues i JOIN sporting_players p USING(mint)
      WHERE p.player=new.player AND (new.slot IS NULL OR new.slot<=i.slot OR i.slot IS NULL))
    BEGIN SELECT RAISE(ABORT,'Sale must follow the finalized title.'); END;
    CREATE TRIGGER IF NOT EXISTS prospect_skill BEFORE INSERT ON development_skill_changes
    WHEN EXISTS(SELECT 1 FROM prospect_issues i, json_each(i.profile,'$.skills') s
      WHERE i.mint=new.mint AND lower(json_extract(s.value,'$[0]'))=lower(new.skill)
      AND json_extract(s.value,'$[1]')*1000<>new.beforeMilli)
      AND NOT EXISTS(SELECT 1 FROM development_skill_changes WHERE mint=new.mint AND skill=new.skill)
    BEGIN SELECT RAISE(ABORT,'Use the committed starting attribute.'); END;
    CREATE TRIGGER IF NOT EXISTS prospect_growth BEFORE INSERT ON development_results
    WHEN EXISTS(SELECT 1 FROM prospect_issues WHERE mint=new.mint AND (slot IS NULL OR ceiling<new.ability))
      OR EXISTS(SELECT 1 FROM prospect_issues JOIN career_year_ends USING(mint) WHERE mint=new.mint AND retired=1)
    BEGIN SELECT RAISE(ABORT,'Reconcile development evidence.'); END;
    CREATE TRIGGER IF NOT EXISTS prospect_sample BEFORE INSERT ON wage_weekly_ability
    WHEN EXISTS(SELECT 1 FROM prospect_issues WHERE mint=new.mint AND (slot IS NULL OR ceiling<new.ability))
    BEGIN SELECT RAISE(ABORT,'Reconcile weekly evidence.'); END;
    CREATE TRIGGER IF NOT EXISTS prospect_retirement AFTER INSERT ON career_year_ends WHEN new.retired=1
    BEGIN DELETE FROM scout_orders WHERE mint=new.mint; END;
  `);
  function record(id){
    const row=db.prepare('SELECT * FROM prospect_issues WHERE mint=? AND slot IS NOT NULL').get(id);
    check(row,'Choose a published footballer.');
    const profile=JSON.parse(row.profile);
    ensure(profile.id===id && profile.rules===rules && digest([rules,profile,row.ceiling,row.salt])===row.commitment);
    return {...row,profile};
  }
  function report(id){
    const {profile,commitment,slot,ref,salt,ceiling}=record(id);
    const rows=db.prepare(`SELECT 'training' type,d.recordedAt at,d.session input,d.beforeAbility prior,d.ability,
      c.skill,c.beforeMilli,c.afterMilli,2 priority,d.rowid seq
      FROM development_results d LEFT JOIN development_skill_changes c USING(session,mint) WHERE d.mint=?
      UNION ALL SELECT 'reading',w.recordedAt,CAST(w.week AS TEXT),null,w.ability,null,null,null,1,w.week
      FROM wage_weekly_ability w LEFT JOIN wage_sample_sources s USING(mint,week)
      WHERE w.mint=? AND s.week IS NULL ORDER BY at,priority,seq`).all(id,id);
    let current=profile.ability;
    const events=rows.map(r=>{
      const entry={version:rules,type:r.type,source:digest([id,r.type,r.input]),at:r.at,
        before:r.prior??current,after:r.ability};
      if(r.skill)entry.skill={name:r.skill,from:r.beforeMilli,to:r.afterMilli};
      current=r.ability;
      return entry;
    });
    const retirement=db.prepare(`SELECT year,start_at FROM career_year_ends JOIN world_clock ON id=1
      WHERE mint=? AND retired=1`).get(id);
    let reveal;
    if(retirement){
      const at=retirement.start_at+retirement.year*GAME_YEAR_MS;
      ensure(at<=clock());
      events.push({version:rules,type:'retirement',source:digest([id,'year',retirement.year]),at,before:current,after:current});
      reveal={ceiling,salt};
    }
    const {peak,hash,hashes}=replay(profile,commitment,events,reveal);
    const checkpoints=db.prepare('SELECT events,hash,ref,slot FROM prospect_anchors WHERE mint=? AND slot IS NOT NULL ORDER BY events').all(id);
    for(const point of checkpoints)ensure(hashes[point.events]===point.hash);
    return {profile,commitment,slot,ref,events,checkpoints,hash,current,peak,...(reveal && {reveal})};
  }
  function order(id,mint,now){
    if(mint===''){
      check(db.prepare('DELETE FROM scout_orders WHERE club=?').run(id).changes);return;
    }
    const p=record(mint);
    check(now>=p.profile.opens && !db.prepare('SELECT 1 FROM career_year_ends WHERE mint=? AND retired=1').get(mint),
      'Scouting opens after recruitment and closes at retirement.');
    check(!db.prepare('SELECT 1 FROM scout_orders WHERE club=?').get(id),'End your current assignment first.');
    check(count(id,mint)<3,'Your report is already complete.');
    db.prepare('INSERT INTO scout_orders VALUES(?,?,?)').run(id,mint,now);
  }
  function count(club,mint){
    return db.prepare('SELECT COUNT(*) n FROM scout_evidence WHERE club=? AND mint=?').get(club,mint).n;
  }
  function view(wallet){
    const clubs=[];
    for(const {doc} of db.prepare('SELECT doc FROM office_clubs').all()){
      const c=JSON.parse(doc);
      if(c.owner!==wallet && c.manager!==wallet)continue;
      const active=db.prepare('SELECT mint FROM scout_orders WHERE club=?').get(c.id)?.mint;
      const progress=db.prepare(`SELECT mint,COUNT(*) appearances,MAX(observed) at FROM scout_evidence
        WHERE club=? GROUP BY mint`).all(c.id);
      for(const p of progress)if(p.appearances===3){
        const dated=db.prepare('SELECT * FROM scout_reports WHERE club=? AND mint=?').get(c.id,p.mint);
        p.range=JSON.parse(dated.estimate);p.at=dated.issued;p.version=dated.version;
      }
      clubs.push({id:c.id,name:c.name,rev:c.rev,frozen:!!c.pending,active,progress});
    }
    const reports=db.prepare('SELECT mint FROM prospect_issues WHERE slot IS NOT NULL ORDER BY rowid').all().map(row=>report(row.mint));
    return {now:clock(),clubs,reports};
  }
  return {view,order,report};
}

// Called in the same transaction as the first official result. A late signing
// cannot claim a match in progress, even when the match report is delayed.
export function observeScouts(db,fixture,deadline,now){
  if(!Number.isSafeInteger(deadline)||now<deadline ||
    !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='scout_orders'").get())return;
  db.prepare(`INSERT INTO scout_evidence
    SELECT DISTINCT o.club,t.mint,t.fixture,? FROM league_role_time t JOIN scout_orders o USING(mint)
    WHERE t.fixture=? AND o.since<? AND t.playedMs>0
    ON CONFLICT DO NOTHING`).run(now,fixture,deadline);
  const complete=db.prepare(`SELECT o.club,o.mint,p.ceiling FROM scout_orders o JOIN prospect_issues p USING(mint)
    WHERE (SELECT COUNT(*) FROM scout_evidence WHERE club=o.club AND mint=o.mint)>=3`).all();
  for(const {club,mint,ceiling} of complete){
    db.prepare('INSERT INTO scout_reports VALUES(?,?,?,?,?)').run(club,mint,now,rules,JSON.stringify(estimate(ceiling)));
    db.prepare('DELETE FROM scout_orders WHERE club=?').run(club);
  }
}

export function intakeProfile(db,mint,market,opensAt,closesAt){
  if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='prospect_issues'").get())return;
  const row=db.prepare('SELECT * FROM prospect_issues WHERE mint=?').get(mint);
  if(!row)return;
  const p=JSON.parse(row.profile);
  ensure(row.slot!==null && p.id===mint && p.chain===market.genesis && p.authority===market.treasury &&
    p.at<=opensAt && p.opens>=closesAt && digest([rules,p,row.ceiling,row.salt])===row.commitment);
  return {mint,name:p.name,position:p.position,ability:p.ability,fee:p.fee,wages:p.wages,
    scoutingReport:'Estimated ceiling '+p.range.join('–')+' · '+p.skills.map(s=>s.join(' ')).join(' · '),
    commitment:row.commitment};
}
