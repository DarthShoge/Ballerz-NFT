import {localTime} from './club-time.js';
import {destination} from './manager-context.js';
import {plannerPath,squadPath,marketPath,matchesPath} from './squad-links.js';
import {reportPath} from './club-form.js';
import {friendlyPath,friendlyStatus,resumeFriendly,scoreFor} from './club-calendar.js';

// Browser-local hints only. Scope by active appointment and world. Store a
// timestamp and opaque event keys, never the messages, standings or player data.
export async function visitScope(office,club,season=''){
  if(!globalThis.crypto?.subtle)return null;
  const scope=[office.wallet,office.epoch,club?.id,club?.role,season];
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(scope)));
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
export function visit(scope,now,save){
  if(!scope)return null;
  try{
    const key='ballerz.visit.'+scope;
    const last=Number(localStorage.getItem(key));
    if(save && (!Number.isSafeInteger(last)||last<=now||last>now+86400000))localStorage.setItem(key,String(now));
    if(Number.isSafeInteger(last)&&last>0&&last<=now)return last;
  }catch{/* No storage. All notices are still available. */}
  return null;
}

export function deadlines(office,club){
  const result=[],hold=office.hold;
  function add(label,href,at){result.push({label,href,at});}
  if(hold){
    const owner=office.clubs.find(c=>c.role==='owner'&&c.id===hold.club);
    if(!hold.club||owner)add('@'+hold.handle+' · '+(hold.ticket?'Review hold':'Reservation')+' expires '+localTime(hold.expires),
      owner?destination(owner,'rename'):'/club.html#registration',hold.expires);
  }
  for(const c of office.clubs)if(c.pending && (c.pending.target || ['owner','guardian'].includes(c.role)))
    add(c.name+' · Ownership change '+(c.pending.due>office.now?'can be accepted from '+localTime(c.pending.due):'available for acceptance'),destination(c),c.pending.due);
  if(!club || club.frozen || !['owner','manager'].includes(club.role))return result;
  const {squad,id}=club,sheet=squad?.sheet;
  if(sheet&&!sheet.result)add(sheet.opponent+' · Team sheet '+(sheet.deadline>office.now?'locks '+localTime(sheet.deadline):'locked'),
    destination(club,'squad'),sheet.deadline);
  const draw=squad?.draw;
  for(const [at,text] of [[draw?.closes,'Recruitment closes'],[draw?.approvalUntil,'Approval expires']])
    if(at>office.now)add(text+' '+localTime(at),destination(club,'recruit'),at);
  if(club.cash?.arrears || squad?.incoming==='banned')add('Unpaid wages · Incoming transfers blocked',destination(club,'wallet'));
  if(squad?.incoming==='awaiting reconciliation')add('Transfers paused · Wage reconciliation pending',destination(club,'wallet'));
  for(const invitation of club.friendlies??[])if(invitation.incoming && invitation.expires>office.now)
    add(invitation.name+' · Friendly invitation expires '+localTime(invitation.expires),matchesPath(id),invitation.expires);
  for(const sale of club.market?.sales??[])if(sale.until>office.now)
    add((squad.players.find(p=>p.id===sale.player)?.name??'Listing')+' · Sale closes '+localTime(sale.until),marketPath(id,sale.player),sale.until);
  for(const request of club.market?.requests??[])if(request.selected && request.until>office.now)
    add(request.name+' · Purchase closes '+localTime(request.until),marketPath(id,null,request.listing),request.until);
  return result;
}

export function briefing(office,club,since,work){
  const updates=[],deadlinesDue=deadlines(office,club);
  const changed=at=>since && at>since && at<=office.now;
  const notices=(office.notices??[]).filter(n=>changed(n.at));
  if(notices.length)updates.push({label:notices.length===1?'New office notice':notices.length+' new office notices',href:'/club.html#alerts'});
  const info={updates,deadlines:deadlinesDue};
  if(!club?.squad || club.frozen || !['owner','manager'].includes(club.role))return info;
  const {squad,id}=club;
  const game=club.form?.[0],sheet=squad.sheet;
  if(game){
    info.result={label:(game.kind==='friendly'?'Friendly · ':'')+(game.score?.join('–')??'No score')+' vs '+game.opponent,
      href:reportPath(id,game.kind,game.fixture)};
    if(changed(game.at))updates.push(info.result);
  }else if(sheet?.result)info.result={label:scoreFor(sheet)+' vs '+sheet.opponent,href:destination(club,'squad')};
  const match=resumeFriendly(club.matches);
  if(match)info.friendly={label:'Resume friendly · '+friendlyStatus(match),href:friendlyPath(match)};
  if(changed(squad.recruitment?.at))updates.push({label:'Squad signed',href:squadPath(id)});
  if(changed(squad.rolePlan?.savedAt))updates.push({label:squad.rolePlan.formation+' saved',href:plannerPath(id)});
  if(squad.planStale)deadlinesDue.push({label:'Squad changed · Review the saved XI',href:plannerPath(id)});
  if(work?.report?.some(r=>changed(r.recordedAt??r.createdAt)))updates.push({label:'New training report',href:'/weekly.html'});
  return info;
}
