import {fixtureRosters,validatePlan} from './football.js';
import {requireClub as check} from './club-names.js';

// S22-06/07. Private coaching notes live outside squad plans, fixture blobs,
// match reports and receipts. A note can never submit a team sheet.
const uuid=/^[a-f0-9-]{36}$/;
const exact=(obj,fields)=>obj && Object.getPrototypeOf(obj)===Object.prototype &&
  Object.keys(obj).length===fields.length && fields.every(key=>Object.hasOwn(obj,key));

export function selectionNotes(db,office,clock){
  db.exec(`CREATE TABLE IF NOT EXISTS selection_notes (
    wallet TEXT NOT NULL, epoch INTEGER NOT NULL, club TEXT NOT NULL,
    fixture TEXT NOT NULL, revision INTEGER NOT NULL, doc TEXT NOT NULL,
    PRIMARY KEY(wallet,epoch,club,fixture))`);
  const read=db.prepare('SELECT state FROM fixtures WHERE id=?');
  const find=db.prepare('SELECT revision,doc FROM selection_notes WHERE wallet=? AND epoch=? AND club=? AND fixture=?');
  const put=db.prepare('INSERT OR REPLACE INTO selection_notes VALUES(?,?,?,?,?,?)');
  const recent=db.prepare(`SELECT n.doc,n.fixture FROM selection_notes n
    JOIN office_reports r ON r.fixture=n.fixture AND r.club=n.club
    WHERE n.wallet=? AND n.epoch=? AND n.club=? AND n.fixture<>?
    ORDER BY r.at DESC,r.rowid DESC LIMIT 1`);
  const {reports}=office.starters;

  function resolve(session,club,id,body){
    const {wallet,epoch}=session;
    check(typeof wallet==='string' && Number.isSafeInteger(epoch) && epoch===office.version(wallet));
    check(typeof id==='string' && uuid.test(id) && typeof club==='string' && office.team(club,wallet,true));
    const row=read.get(id);
    check(row);
    const state=JSON.parse(row.state);
    const side=state.officeClub===club?0:state.awayClub===club?1:-1;
    check(side!==-1 && !state.schedule && state.officeHome?.active && (!state.awayClub || state.officeAway?.active));
    check(!state.awayClub || !office.team(side===0?state.awayClub:state.officeClub,wallet));
    const [us,them]=side===0?fixtureRosters(state):fixtureRosters(state).slice().reverse();
    check(us.id===club);
    const locked=!!(state.plans[side] || state.live || state.result);
    const team=office.starters.view(club);
    const key=[wallet,epoch,club,id];
    const prior=find.get(...key);
    let revision=prior?.revision??0,note=prior?JSON.parse(prior.doc):null;
    const eligible=new Set(team.players.filter(p=>!p.unavailable && !p.cover).map(p=>p.id));
    const registered=us.squad.filter(p=>eligible.has(p.id) && !p.cover);
    const allowed=new Set(registered.map(p=>p.id));
    if(body!==undefined){
      check(!locked && team.active && exact(body,['version','revision','chosen','alternative','reason','plan']));
      check(body.version===team.version && body.revision===revision);
      const {chosen,alternative,reason,plan}=body;
      check(typeof reason==='string' && reason.length<=180 && reason.trim() && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(reason));
      check(exact(plan,['xi','formation','defensiveFormation','tactic']) &&
        (plan.defensiveFormation===null || typeof plan.defensiveFormation==='string'));
      const submitted={xi:plan.xi,formation:plan.formation,tactic:plan.tactic};
      if(plan.defensiveFormation!==null)submitted.defensiveFormation=plan.defensiveFormation;
      check(!validatePlan(us,submitted,them) && plan.xi.every(p=>allowed.has(p)));
      const starter=registered.find(p=>p.id===chosen),reserve=registered.find(p=>p.id===alternative);
      check(starter && reserve && starter.position===reserve.position && plan.xi.includes(chosen) && !plan.xi.includes(alternative));
      note={chosen,alternative,reason:reason.trim(),plan,at:clock()};
      put.run(...key,++revision,JSON.stringify(note));
    }
    const kind=state.division?'division':'friendly';
    const report=note && state.result && reports.has(club,kind,id)?reports.get(club,kind,id):null;
    const previous=locked?null:recent.get(...key);
    const form=reports.form(club).slice(0,5);
    const drafts=team.planStale?[]:(team.rolePlan?.promises??[]).filter(p=>allowed.has(p.id))
      .map(({id,role,start})=>({id,role,start}));
    return {club,fixture:id,version:team.version,revision,note,locked,finished:!!state.result,
      ...(!locked&&drafts.length&&{roleDrafts:drafts}),
      available:[...allowed],form:form.map(g=>({at:g.at,players:g.players})),
      ...(previous && {previous:{fixture:previous.fixture,...JSON.parse(previous.doc)}}),
      ...(report && {evidence:[note.chosen,note.alternative].map(player=>{
        const line=report.players.find(p=>p.id===player);
        const substitutions=(state.result.timeline??[]).filter(e=>e.type==='substitution' &&
          e.side===(side?'away':'home') && (e.playerId===player || e.outgoingId===player))
          .map(e=>({on:e.playerId===player,minute:e.minute,added:e.addedMinute??0}));
        return {player,started:report.xi.includes(player),appearance:line??null,substitutions};
      })})};
  }

  return async (request,session)=>{
    if(!['GET','POST'].includes(request.method))return new Response(null,{status:405});
    const query=new URL(request.url).searchParams;
    const denied=()=>Response.json({error:'Check your current club, squad and team sheet before trying again.'},{status:409});
    if(query.size!==2 || !query.has('club') || !query.has('fixture'))return denied();
    const body=request.method==='POST'?await request.json().catch(()=>null):undefined;
    if(body===null)return denied();
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=resolve(session,query.get('club'),query.get('fixture'),body);
      db.exec('COMMIT');
      return Response.json(result,{headers:{'Cache-Control':'private, no-store'}});
    }catch{
      db.exec('ROLLBACK');
      return denied();
    }
  };
}
