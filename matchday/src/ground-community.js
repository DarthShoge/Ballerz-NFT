import {GAME_WEEK_MS} from './world-clock.js';
import {requireClub as check} from './club-names.js';

const week=now=>Math.floor(now/GAME_WEEK_MS);
const staff=c=>[c.owner,c.manager,c.coach,c.guardian,c.pending?.wallet];
export function community(db){
  db.exec(`CREATE TABLE IF NOT EXISTS ground_visitors(
    club TEXT NOT NULL,wallet TEXT NOT NULL,firstWeek INTEGER NOT NULL,lastWeek INTEGER NOT NULL,
    following INTEGER NOT NULL,visits INTEGER NOT NULL,PRIMARY KEY(club,wallet)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS landmark_visits(
    venue TEXT NOT NULL,wallet TEXT NOT NULL,earned INTEGER NOT NULL,PRIMARY KEY(venue,wallet)
  ) STRICT`);
  const row=db.prepare('SELECT * FROM ground_visitors WHERE club=? AND wallet=?');
  const last=db.prepare(`SELECT json_extract(snapshot,'$.attendance') crowd
    FROM match_gates WHERE club=? AND json_extract(result,'$.played')=1 ORDER BY rowid DESC LIMIT 1`);
  const all=db.prepare('SELECT * FROM ground_visitors WHERE club=?');
  function act(c,w,p,now,ground,state){
    const n=week(now),old=row.get(c.id,w);
    check(p.week===String(n) && p.handle===c.handle,'Refresh the ground before signing.');
    if(p.choice==='unfollow'){
      check(old?.following);
      db.prepare('UPDATE ground_visitors SET following=0 WHERE club=? AND wallet=?').run(c.id,w);
      return;
    }
    check(!staff(c).includes(w) && !c.pending,'Visit a different club.');
    check(p.choice==='follow'?!old?.following:p.choice==='visit' && old?.lastWeek!==n,'Already recorded.');
    if(ground.id && old?.lastWeek!==n && view(c,w,now,ground,state).prestige>=50){
      db.prepare('INSERT OR IGNORE INTO landmark_visits VALUES(?,?,?)').run(ground.id,w,n);
    }
    db.prepare(`INSERT INTO ground_visitors VALUES(?,?,?,?,?,1)
      ON CONFLICT(club,wallet) DO UPDATE SET visits=visits+(lastWeek<>excluded.lastWeek),
      lastWeek=excluded.lastWeek,following=max(following,excluded.following)`)
      .run(c.id,w,n,n,Number(p.choice==='follow'));
  }
  function view(c,w,now,ground,{condition,fans}){
    const n=week(now),members=staff(c),visitors=all.all(c.id).filter(v=>!members.includes(v.wallet));
    const recent=visitors.filter(v=>v.lastWeek>n-7);
    const followers=visitors.filter(v=>v.following).length;
    const returns=recent.filter(v=>v.visits>1).length;
    const me=visitors.find(v=>v.wallet===w);
    // Capacity alone contributes at most 15 points. No visibility input affects a payment or match.
    const prestige=Math.min(15,Math.floor(Math.sqrt(ground.capacity/200)))+
      (ground.municipal?5:Math.floor(condition/5))+
      Math.min(25,followers*5)+Math.min(25,returns*5)+Math.min(15,recent.length*3);
    const landmark=!!(ground.id && db.prepare('SELECT 1 FROM landmark_visits WHERE venue=? AND wallet=?').get(ground.id,w));
    return {fans,followers,returns,landmark,lastCrowd:last.get(c.id)?.crowd,visitors:recent.length,prestige,week:n,
      stamps:me?.visits??0,following:!!me?.following,visited:me?.lastWeek===n,canVisit:!members.includes(w)&&!c.pending};
  }
  return {act,view};
}
