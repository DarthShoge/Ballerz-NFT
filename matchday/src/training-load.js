export const technicalSkills=position=>position==='GK'?['handling','reflexes','passing']:
  ['crossing','firstTouch','passing','finishing','dribbling','tackling'];
export const playerLimit=2,clubLimit=6;

export function trainingLoad(db){
  db.exec(`CREATE TABLE IF NOT EXISTS training_absences(
      mint TEXT NOT NULL,week INTEGER NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(mint,week)) STRICT;
    CREATE TABLE IF NOT EXISTS focused_sessions (
    id TEXT PRIMARY KEY, player TEXT NOT NULL, mint TEXT NOT NULL, week INTEGER NOT NULL,
    club TEXT NOT NULL, wallet TEXT NOT NULL, authority TEXT NOT NULL, skill TEXT NOT NULL,
    booking TEXT NOT NULL, status TEXT NOT NULL, weight INTEGER, createdAt INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS training_week ON focused_sessions(week,club,player);
  CREATE INDEX IF NOT EXISTS training_title ON focused_sessions(mint,week,status);
  CREATE INDEX IF NOT EXISTS completed_loan_training ON focused_sessions(authority,mint,week) WHERE status='completed';`);
  const used=db.prepare(`SELECT COUNT(*) n FROM focused_sessions WHERE mint=? AND week=?
    AND status IN ('reserved','completed')`);
  const links=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='office_payroll_links'").get();
  const alias=links?' OR club=(SELECT club FROM office_payroll_links WHERE payroll=:club)':'';
  const team=db.prepare(`SELECT COUNT(*) n FROM focused_sessions WHERE (club=:club${alias}) AND week=:week
    AND status IN ('reserved','completed')`);
  const completed=db.prepare(`SELECT COUNT(*) n FROM focused_sessions WHERE (club=:club${alias})
    AND week=:week AND status='completed'`);
  const done=db.prepare("SELECT COUNT(*) n FROM focused_sessions WHERE mint=? AND week=? AND status='completed'");
  return {
    absent:(mint,week)=>!!db.prepare('SELECT 1 FROM training_absences WHERE mint=? AND week=?').get(mint,week),
    remaining:(mint,week)=>Math.max(0,playerLimit-used.get(mint,week).n),
    canComplete:(club,week)=>completed.get({club,week}).n<clubLimit,
    slots:(club,week)=>Math.max(0,clubLimit-team.get({club,week}).n),
    weight(mint,week){
      const n=done.get(mint,week).n;
      if(n>=playerLimit)throw Error('Weekly player limit reached.');
      return n===0?100:50;
    }
  };
}
