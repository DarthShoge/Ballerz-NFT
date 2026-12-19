import {rounds} from './desk-model.js';
import {reportPath} from './club-form.js';
import {squadPath,plannerPath} from './squad-links.js';
import {friendlyPath} from './club-calendar.js';

const objectives=[
  ['Pick a spine','Choose your goalkeeper, creator and goalscorer. Compare a starter with a reserve before locking the next XI.','View squad'],
  ['Set a training focus','Find a weakness from the opening matches. Choose a player, one skill and an optional backup.','Plan training'],
  ['Give a reserve a chance','Check who has played the least. Decide whether a substitute deserves a start.','Check minutes'],
  ['Prepare for the return legs','Use round nine to finish the first half of the season. Check your first meeting before playing an opponent again.','Read reports'],
  ['Try a tactical change','Review both shapes. Make one change during a match, then check the chances before and after it.','Review tactics'],
  ['Review the investment','Compare the roles of your costliest picks with the minutes and contributions they have earned.','Review recruitment costs'],
  ['Finish the season','Settle your final XI. Then check the table, your leading scorer and the players who broke through.','See season record']
];

export function stages(m){
  if(!m.ready)return [];
  const destinations=[squadPath(m.club.id),'/weekly.html','/#season',m.history,plannerPath(m.club.id),'/#finances','/#season'];
  return objectives.map(([title,description,label],i)=>{
    const start=(rounds[i-1]??0)+1,end=rounds[i];
    const games=m.calendar.filter(g=>g.round>=start&&g.round<=end).map(g=>{
      const played=g.round<=m.completed&&!!g.final;
      const current=g.round===m.completed+1;
      const meeting=m.calendar.find(p=>p.round<g.round&&p.round<=m.completed&&p.final&&p.opponentId===g.opponentId);
      return {game:g,played,current,href:played?reportPath(m.club.id,'division',g.fixture):
        current&&g.fixture?friendlyPath({id:g.fixture}):'/division.html#round-'+g.round,
        previous:meeting?{title:meeting.line,href:reportPath(m.club.id,'division',meeting.fixture)}:null};
    });
    const done=games.filter(g=>g.played).length;
    return {title,description,label,day:i+1,start,end,games,done,href:destinations[i],
      active:start<=m.completed+1&&end>=m.completed+1,complete:done===end-start+1};
  });
}

export function suggestedDay(m){
  if(!m.ready)return null;
  const next=rounds.findIndex(n=>n>m.completed);
  return next===-1?7:next+1;
}
