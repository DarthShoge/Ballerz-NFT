import {developmentAbility} from './development-ability.js';

// Pilot units are thousandths. Never infer an assessment for a registered title.
export function trainingProgress(db){
  const development=developmentAbility(db);
  db.exec(`CREATE TABLE IF NOT EXISTS training_progress(
    event TEXT PRIMARY KEY,mint TEXT NOT NULL,week INTEGER NOT NULL,club TEXT NOT NULL,
    gain INTEGER,carry INTEGER,skillGain INTEGER) STRICT;
    CREATE INDEX IF NOT EXISTS training_player_progress ON training_progress(mint);
    CREATE INDEX IF NOT EXISTS training_club_progress ON training_progress(club,week);`);
  const prior=db.prepare('SELECT carry FROM training_progress WHERE mint=? AND carry IS NOT NULL ORDER BY rowid DESC LIMIT 1');
  const issue=db.prepare('SELECT profile,ceiling FROM prospect_issues WHERE mint=? AND slot IS NOT NULL');
  const saved=db.prepare('SELECT 1 FROM training_progress WHERE event=?');
  const record=db.prepare('INSERT INTO training_progress VALUES(?,?,?,?,?,?,?)');
  function apply(p,week,now,row,weight=100){
    const {mint,club}=p;
    const event=row?.id??'team:'+mint+':'+week;
    if(saved.get(event))return;
    const prospect=issue.get(mint);
    const profile=prospect && JSON.parse(prospect.profile);
    if(p.starter && !prospect){
      db.prepare('INSERT OR IGNORE INTO wage_mint_assessments VALUES(?,?,?,?)')
        .run(mint,p.starter.ability,'starter:'+p.player,now);
    }
    const reading=development.current(mint);
    if(!reading || reading.recordedAt>now){
      record.run(event,mint,week,club,null,null,null);
      return;
    }
    const beforeAbility=reading.ability;
    const carry=prior.get(mint)?.carry??0;
    let ceiling=prospect?.ceiling??1000;
    if(p.starter?.draftAttributes){
      const limit=db.prepare('SELECT ceiling FROM coast_development WHERE player=?').get(mint);
      if(!limit || limit.ceiling<p.starter.range[0] || limit.ceiling>p.starter.range[1])
        throw Error('Missing or inconsistent drafted development limit.');
      ceiling=limit.ceiling;
    }
    const room=Math.max(0,(ceiling-beforeAbility)*1000-carry);
    const gain=Math.min(room,row?120*weight/100:360);
    const ability=beforeAbility+Math.floor((carry+gain)/1000);
    const result={session:event,mint,weight,beforeAbility,ability};
    let skillGain=null;
    if(row){
      const {skill}=row;
      const base=profile?.skills.find(([k])=>k.toLowerCase()===skill.toLowerCase())?.[1] ??
        p.attributes?.[skill] ?? Math.min(20,1+Math.floor(beforeAbility/50));
      // Draft rolls are stored as decimal points. Recover the original
      // integer thousandths before recording the first focused session.
      const beforeMilli=development.skill(mint,skill)??(p.starter?.draftAttributes?Math.round(base*1000):base*1000);
      skillGain=Math.min(gain,20000-beforeMilli);
      result.skillChange={skill,beforeMilli,afterMilli:beforeMilli+skillGain};
    }
    development.settle(row??{id:event,status:'reserved',mint},result,weight,now);
    record.run(event,mint,week,club,gain,(carry+gain)%1000,skillGain);
  }
  return {apply,ability:(mint,at)=>development.current(mint,at)?.ability};
}
