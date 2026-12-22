import {matchIdentity} from './club-identity.js';
import {randomUUID,randomBytes} from 'node:crypto';
import {requireClub as check} from './club-names.js';
import {sql} from './store.js';
import {friendlySetup} from './friendly-ratings.js';

// Called inside the signed office transaction. Only the two clubs see an
// invitation. Both current squads are read together when the guest accepts.
export function clubFriendlies(db,club,starters,ground){
  db.exec(`CREATE TABLE IF NOT EXISTS club_friendlies(
    ticket TEXT PRIMARY KEY,home TEXT NOT NULL,away TEXT NOT NULL,
    hostRev INTEGER NOT NULL,guestRev INTEGER NOT NULL,expires INTEGER NOT NULL,
    UNIQUE(home,away)) STRICT;
    CREATE INDEX IF NOT EXISTS friendly_away ON club_friendlies(away);
    CREATE INDEX IF NOT EXISTS office_away_fixture ON fixtures(json_extract(state,'$.awayClub'))
      WHERE json_extract(state,'$.awayClub') IS NOT NULL;`);
  const pending=db.prepare('SELECT * FROM club_friendlies WHERE home=? OR away=?');
  const remove=db.prepare('DELETE FROM club_friendlies WHERE ticket=?');
  const insert=db.prepare('INSERT INTO club_friendlies VALUES(?,?,?,?,?,?)');
  const create=db.prepare(sql.create);
  function separate(a,b){
    return a && b && a.id!==b.id && !a.pending && !b.pending &&
      ![a.owner,a.manager].some(w=>w && (w===b.owner || w===b.manager));
  }
  function active(current,now){
    const result=[];
    for(const row of pending.all(current.id,current.id)){
      const home=club(row.home),away=club(row.away);
      if(row.expires<=now || !separate(home,away) || home.rev!==row.hostRev || away.rev!==row.guestRev){
        remove.run(row.ticket);
        continue;
      }
      const incoming=row.away===current.id,opponent=incoming?home:away;
      result.push({ticket:row.ticket,incoming,opponent:opponent.id,handle:opponent.handle,
        name:opponent.name,expires:row.expires});
    }
    return result;
  }
  const ready=id=>!!db.prepare("SELECT 1 FROM starter_teams WHERE club=? AND json_extract(doc,'$.active')=1").get(id);
  function act(current,action,p,now){
    const other=club(p.opponent);
    check(separate(current,other) && ready(current.id) && ready(other.id) &&
      p.handle===other.handle && p.revision===String(other.rev),'Choose another active club with separate managers.');
    const items=active(current,now);
    if(action==='friendlyInvite'){
      check(items.filter(x=>!x.incoming).length<5 && !items.some(x=>x.opponent===other.id),
        'Check pending invitations. You can send up to five at once.');
      insert.run(randomUUID(),current.id,other.id,current.rev,other.rev,now+86400000);
      return;
    }
    const found=items.find(x=>x.ticket===p.ticket && x.opponent===other.id);
    check(found,'This friendly invitation is no longer active.');
    remove.run(found.ticket);
    if(action==='friendlyDismiss')return;
    check(action==='friendlyAccept' && found.incoming);
    const id=randomUUID();
    const [home,away]=[other,current].map(c=>{
      const {selection,active,squad,ratings}=starters.friendly(c.id,id);
      check(active);
      return {selection,ratings,team:{id:c.id,name:c.name,...matchIdentity(c),active,squad}};
    });
    const ids=[...home.team.squad,...away.team.squad].map(x=>x.id);
    check(new Set(ids).size===ids.length,'Check player registrations before kick-off.');
    create.run(id,JSON.stringify({ground:ground(other.id),officeClub:other.id,awayClub:current.id,officeHome:home.team,officeAway:away.team,
      friendlyRatings:friendlySetup(home.ratings,away.ratings),
      officeSelection:home.selection,awaySelection:away.selection,managers:[null,null],invite:null,plans:[null,null],
      result:null,formationVersion:2,matchSeed:randomBytes(4).readUInt32LE()}));
  }
  return {act,active};
}
