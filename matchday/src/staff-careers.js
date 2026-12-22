import {skillFor} from '../public/development-rules.js';

// Only server-confirmed outcomes count. Keep the player keys out of market responses.
export function careerLedger(db){
  db.exec(`CREATE TABLE IF NOT EXISTS staff_results(
    candidate TEXT NOT NULL, milestone TEXT NOT NULL, session TEXT NOT NULL,
    points INTEGER NOT NULL, PRIMARY KEY(candidate,milestone), UNIQUE(candidate,session)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS staff_bookings(
    session TEXT PRIMARY KEY,contract TEXT NOT NULL,player TEXT NOT NULL,skill TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS staff_graduates(
    club TEXT NOT NULL,player TEXT NOT NULL,contract TEXT NOT NULL,skill TEXT NOT NULL,
    PRIMARY KEY(club,player)
  ) STRICT;`);
  const totals=db.prepare('SELECT candidate,sum(points) points FROM staff_results GROUP BY candidate');
  return ()=>new Map(totals.all().map(x=>[x.candidate,x.points]));
}

// Snapshot the active clinic at reservation. A later plan change or a substitute
// cannot redirect the result of a previously booked session.
export function clinicBooking(db,team,id,player,skill,now){
  if(!team.startsWith('office:'))return;
  const club=team.slice(7);
  const board=db.prepare("SELECT plans FROM facility_boards WHERE club=? AND kind='coaching'").get(club);
  const plan=board && JSON.parse(board.plans).find(x=>x.player===player && x.contract && skillFor(x.goal)===skill);
  if(!plan)return;
  db.prepare(`INSERT INTO staff_bookings SELECT ?,?, ?,? FROM staff_contracts
    WHERE number=? AND club=? AND starts<=? AND ends>?`).run(id,plan.contract,player,skill,plan.contract,club,now,now);
}

export function staffResult(db,team,session,p,skill,week,now){
  if(!team.startsWith('office:'))return;
  const club=team.slice(7);
  if(!db.prepare('SELECT 1 FROM training_progress WHERE event=? AND mint=? AND skillGain>0').get(session,p.mint))return;
  const coach=db.prepare('SELECT contract FROM staff_bookings WHERE session=? AND player=? AND skill=?')
    .get(session,p.player,skill);
  const scout=db.prepare('SELECT contract FROM staff_graduates WHERE club=? AND player=? AND skill=?')
    .get(club,p.player,skill);
  const add=db.prepare(`INSERT OR IGNORE INTO staff_results
    SELECT candidate,?,?,? FROM staff_contracts WHERE number=? AND club=?`);
  for(const source of [coach,scout]){
    if(!source)continue;
    const coached=source===coach;
    const key=coached?JSON.stringify([p.mint,week]):p.mint;
    if(add.run(key,session,coached?1:3,source.contract,club).changes){
      db.prepare("INSERT OR IGNORE INTO staff_contacts VALUES(?,'gain',?,'',?,?)")
        .run(source.contract,p.player,now,week);
    }
  }
}
