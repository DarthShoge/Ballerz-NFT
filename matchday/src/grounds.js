import {randomUUID} from 'node:crypto';
import {durations,hourMs,openLevels,sectionsFor,groundBudget,estimate,municipal,totals} from '../public/ground-rules.js';
import {cleanName,screening,requireClub as check} from './club-names.js';

export function grounds(db,clock=Date.now){
  db.exec(`
    CREATE TABLE IF NOT EXISTS club_grounds(
      venue TEXT PRIMARY KEY, club TEXT UNIQUE NOT NULL, version INTEGER NOT NULL,
      active INTEGER NOT NULL, design TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ground_spend(
      venue TEXT NOT NULL, version INTEGER NOT NULL, at INTEGER NOT NULL,
      build INTEGER NOT NULL, reserve INTEGER NOT NULL, levels TEXT NOT NULL,
      PRIMARY KEY(venue,version)
    ) STRICT;
  `);
  const row=db.prepare('SELECT * FROM club_grounds WHERE club=?');
  function site(c,now=clock()){
    const saved=row.get(c.id);
    if(!saved)return {id:'',version:0,active:false,works:[null,null,null,null],levels:[0,0,0,0],name:'Club Park',
      colour:c.identity?.primary??'#176553',roof:'Cantilever'};
    const design=JSON.parse(saved.design);
    // Deadlines are persisted, so no background worker or second payment is needed.
    const works=design.levels.map((_,i)=>design.works?.[i]?.opens>now?design.works[i]:null);
    return {id:saved.venue,version:saved.version,active:!!saved.active,...design,works};
  }
  function home(c){
    const s=site(c);
    if(!s.active)return municipal;
    const {id,name,colour,roof}=s;
    const levels=openLevels(s);
    if(!levels.some(Boolean))return municipal;
    return {id,name,levels,colour,roof,...(s.sections && {sections:s.sections}),capacity:totals(levels).capacity};
  }
  function account(c,now=clock()){
    const s=site(c,now);
    const receipts=db.prepare('SELECT version,at,build,reserve,levels FROM ground_spend WHERE venue=? ORDER BY version DESC').all(s.id);
    const repairs=db.prepare('SELECT coalesce(sum(budget),0) n FROM ground_repairs WHERE club=?').get(c.id).n;
    const remaining=groundBudget-repairs-receipts.reduce((sum,r)=>sum+r.build+r.reserve,0);
    return {...s,remaining,receipts};
  }
  // Called inside the office's immediate transaction after owner, revision and signature checks.
  function act(c,action,p,now){
    const s=account(c,now);
    check(s.id===p.venue && String(s.version)===p.version,'Ground changed. Reload before signing.');
    if(action==='chooseGround'){
      check(s.id && p.use===(s.active?'municipal':'owned'),'Select an available ground.');
      db.prepare('UPDATE club_grounds SET active=?,version=version+1 WHERE venue=?').run(Number(!s.active),s.id);
      return;
    }
    const custom=action==='buildStands';
    check((custom || (action==='buildGround' && !s.sections)) && /^[0-7](,[0-7]){3}$/.test(p.levels),'Choose four valid stands.');
    const levels=p.levels.split(',').map(Number);
    check(levels.every((v,i)=>v>=s.levels[i]),'Built stands cannot be removed.');
    const {name,colour,roof}=p;
    check(cleanName(name)===name && !screening(name,''),'Choose a different ground name.');
    check(/^#[a-f0-9]{6}$/.test(colour) && ['Open','Cantilever','Ring'].includes(roof),'Invalid ground design.');
    const q=estimate(s.levels,levels);
    check(q.capacity>0,'Build at least one stand.');
    const design={levels,name,colour,roof};
    let changed=false;
    if(custom){
      check(p.sections.length===4,'Review all four ends.');
      design.sections=p.sections.map(section=>{
        check(section && Object.getPrototypeOf(section)===Object.prototype &&
          Object.keys(section).sort().join(',')==='colour,decks,name,roof','Invalid stand details.');
        const {name,colour,roof,decks}=section;
        check(cleanName(name)===name && !screening(name,''),'Choose a different stand name.');
        check(typeof colour==='string' && /^#[a-f0-9]{6}$/.test(colour) &&
          ['Open','Cantilever','Ring'].includes(roof) && [1,2,3].includes(decks),'Invalid stand style.');
        return {name,colour,roof,decks};
      });
      changed=JSON.stringify(design.sections)!==JSON.stringify(sectionsFor(s));
    }
    const hours=durations(s,design);
    check(p.hours===hours.join(','),'Review construction times again.');
    const before=sectionsFor(s),after=sectionsFor(design);
    design.works=hours.map((duration,i)=>{
      if(s.works[i]){
        check(!duration && JSON.stringify(before[i])===JSON.stringify(after[i]),'Stand already under construction.');
        return s.works[i];
      }
      return duration?{start:now,opens:now+duration*hourMs,from:s.levels[i]}:null;
    });
    check(q.remaining>=0 && q.due<=s.remaining,'Insufficient construction budget.');
    check(String(q.build)===p.buildBB && String(q.reserve)===p.reserveBB,'Review construction and upkeep again.');
    check(q.due || changed || name!==s.name || colour!==s.colour || roof!==s.roof,'No design changes.');
    const id=s.id||randomUUID(),version=s.version+1;
    db.prepare(`INSERT INTO club_grounds VALUES(?,?,?,1,?)
      ON CONFLICT(club) DO UPDATE SET version=excluded.version,design=excluded.design`)
      .run(id,c.id,version,JSON.stringify(design));
    if(q.due)db.prepare('INSERT INTO ground_spend VALUES(?,?,?,?,?,?)').run(id,version,now,q.build,q.reserve,p.levels);
  }
  function progress(c,now){
    const s=site(c,now);
    if(!s.works.some(Boolean))return;
    return {name:s.name,levels:s.levels,works:s.works,active:s.active};
  }
  return {account,home,act,progress};
}
