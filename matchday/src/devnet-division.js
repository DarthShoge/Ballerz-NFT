import {randomUUID,randomBytes} from 'node:crypto';
import {PublicKey} from '@solana/web3.js';
import {requireClub as check,ClubError} from './club-names.js';
import {clubStock,digest,draw} from './starter-stock.js';
import {divisionDraw,standings} from './league.js';
import {matchPlayer} from './squad-cover.js';
import {friendlyPlan,friendlySetup,playingRosters,rateSquad} from './friendly-ratings.js';
import {matchTeams} from './football.js';
import {simulateMatch} from './match-engine.js';
import {sql} from './store.js';
import {enqueue,receiptQueue} from './division-receipts.js';
import {recruitedOpponent} from './recruitment-pool.js';
import {seasonRecord} from './coast-record.js';

const names=['Alder Town','Beacon Vale','Carrick City','Dale Wanderers','Elmbridge',
  'Fenwick Albion','Grove Athletic','Harbour Vale','Ivybridge United'];
const seat='manager';
const styles=['press','balanced','counter','possession','gegenpress','tiki','vertical','wing','direct'];

function generate(){
  const season=randomUUID();
  const teams=names.map((name,i)=>({name,id:digest(season,i).slice(0,16),shortName:name.slice(0,3).toUpperCase(),style:styles[i]}));
  const order=draw(digest(season),[seat,...teams.map(t=>t.id)]);
  return {season,teams,order,games:divisionDraw(season,order),club:null,completed:0};
}
function bot(world,id){
  const team=world.teams.find(t=>t.id===id);
  if(world.recruitment){
    const squad=recruitedOpponent(id,world.teams.indexOf(team));
    return {team:{...team,squad},ratings:Object.fromEntries(squad.map(p=>[p.id,p.attributes]))};
  }
  const players=clubStock(team.id);
  return {team:{...team,squad:players.map(matchPlayer)},ratings:rateSquad(players)};
}
const plan=team=>({...friendlyPlan(team),tactic:team.style});
function simulate(world,game){
  const [a,b]=game.sides.map(id=>bot(world,id));
  const teams=playingRosters({officeClub:a.team.id,officeHome:{...a.team,active:true},
    computerAway:true,computerRoster:b.team,friendlyRatings:{...friendlySetup(a.ratings,b.ratings),...(world.recruitment&&{execution:1})}});
  let seed=parseInt(digest(world.season,game.id).slice(0,8),16);
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  return simulateMatch(matchTeams(teams.map(plan),teams),random);
}
const mine=(world,round)=>world.games.find(g=>g.round===round && g.sides.includes(seat));

export function devnetDivision(db,office,{wallet,payer,rpc,recruitment=false,recoveryStatus}){
  const signer=payer.publicKey.toBase58();
  check(new PublicKey(wallet).toBase58()===wallet && wallet!==signer);
  const receipts=receiptQueue(db,payer,rpc);
  db.exec(`CREATE TABLE IF NOT EXISTS division_save(
    id INTEGER PRIMARY KEY CHECK(id=1),wallet TEXT NOT NULL,signer TEXT NOT NULL,doc TEXT NOT NULL)`);
  function atomic(fn){
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=fn();
      db.exec('COMMIT');
      return result;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  const read=()=>JSON.parse(db.prepare('SELECT doc FROM division_save WHERE id=1').get().doc);
  const save=world=>db.prepare('UPDATE division_save SET doc=? WHERE id=1').run(JSON.stringify(world));
  atomic(()=>{
    const row=db.prepare('SELECT wallet,signer FROM division_save WHERE id=1').get();
    if(row){check(row.wallet===wallet && row.signer===signer && !!read().recruitment===recruitment);return;}
    check(!db.prepare('SELECT 1 FROM office_clubs UNION ALL SELECT 1 FROM office_holds UNION ALL SELECT 1 FROM fixtures').get(),
      'Use an empty playtest database.');
    const world=generate();
    if(recruitment){
      world.recruitment=true;
      db.prepare('INSERT INTO coast_intake VALUES (1,?)').run(world.season);
    }
    db.prepare('INSERT INTO division_save VALUES(1,?,?,?)').run(wallet,signer,JSON.stringify(world));
    const {season,teams,order,games}=world;
    enqueue(db,0,{season,teams,order,games,...(recruitment && {rules:'coast-draft-v1'})});
  });

  function manager(world){
    const row=db.prepare(`SELECT c.id,c.doc,json_extract(t.doc,'$.active') active FROM office_clubs c
      LEFT JOIN starter_teams t ON t.club=c.id WHERE c.owner=?`).get(wallet);
    check(!world.club || world.club===row?.id,'Return to the original club to continue.');
    if(!row)return null;
    const {name,pending}=JSON.parse(row.doc);
    return {id:row.id,name,active:!!row.active,frozen:!!pending};
  }
  function view(){
    const world=read(),club=manager(world);
    const current=mine(world,world.completed+1);
    const table=standings(world.order,world.games);
    const data={...world,club,table,signer,receipts:receipts.list(),fixture:current?.fixture};
    if(recruitment && recoveryStatus)data.recovery=recoveryStatus();
    if(recruitment && club?.active && !club.frozen && world.club===club.id){
      data.record=seasonRecord(world,club,office.starters.reports);
    }
    if(recruitment && current?.fixture && club && !club.frozen){
      // Only expose the lock bit for the current fixture, never the plans.
      const status=db.prepare(`SELECT json_extract(state,'$.plans[0].formation') IS NOT NULL locked FROM fixtures
        WHERE id=? AND json_extract(state,'$.division.round')=? AND json_extract(state,'$.officeClub')=?`)
        .get(current.fixture,current.round,club.id);
      if(status)data.sheetLocked=!!status.locked;
    }
    return data;
  }

  function open({season,round}){
    return atomic(()=>{
      const world=read(),club=manager(world);
      check(club?.active && !club.frozen && season===world.season && round===world.completed+1 &&
        round<=18,'Refresh the league and check your squad.');
      const game=mine(world,round);
      if(game.fixture)return game.fixture;
      const home=office.team(club.id,wallet,true);
      check(home);
      const id=randomUUID();
      const {selection,ratings,...squad}=office.starters.friendly(club.id,id);
      check(squad.active);
      if(recruitment)check(office.starters.ensure(club.id).recruitment?.receipt?.season===season);
      const other=bot(world,game.sides.find(x=>x!==seat));
      // Match centre keeps the manager on the left. The draw owns venue and score order.
      const state={...(game.sides[0]===seat && {ground:office.ground(club.id)}),
        division:{round,visitor:game.sides[1]===seat},officeClub:club.id,
        officeHome:{id:club.id,...home,...squad},officeSelection:selection,computerAway:true,
        computerRoster:other.team,friendlyRatings:{...friendlySetup(ratings,other.ratings),...(recruitment&&{execution:1})},
        managers:[null,null],invite:null,plans:[null,null],result:null,formationVersion:2,
        matchSeed:randomBytes(4).readUInt32LE()};
      if(state.ground)office.gates.lock(id,club.id,state.ground,1);
      state.plans[1]=plan(playingRosters(state)[1]);
      db.prepare(sql.create).run(id,JSON.stringify(state));
      world.club=club.id;
      game.fixture=id;
      save(world);
      return id;
    });
  }

  function result(world){
    const round=world.completed+1,game=mine(world,round);
    if(!game?.fixture)return;
    const row=db.prepare(`SELECT json_extract(state,'$.result') result FROM fixtures
      WHERE id=? AND json_extract(state,'$.division.round')=? AND json_extract(state,'$.officeClub')=?`)
      .get(game.fixture,round,world.club);
    if(row?.result)return JSON.parse(row.result);
  }
  function settle(){
    if(!result(read()))return;
    atomic(()=>{
      const world=read(),played=result(world);
      if(!played)return;
      office.gates.settle(mine(world,world.completed+1).fixture,played);
      const round=++world.completed;
      const games=world.games.filter(g=>g.round===round);
      for(const game of games){
        const {score,kind}=game.sides.includes(seat)?played:simulate(world,game);
        game.final={score:score && game.sides[1]===seat?score.slice().reverse():score,kind,eligible:[]};
      }
      standings(world.order,world.games);
      const previous=receipts.list().at(-1).hash;
      enqueue(db,round,{season:world.season,round,previous,results:games.map(g=>[g.id,g.final.score,g.final.kind??null])});
      save(world);
    });
  }
  async function api(request,session){
    if(session.wallet!==wallet)return new Response(null,{status:403});
    try{
      if(new URL(request.url).pathname==='/api/division/draft'){
        if(!recruitment)return new Response(null,{status:404});
        if(!['GET','POST'].includes(request.method))return new Response(null,{status:405});
        const body=request.method==='POST'?await request.json().catch(()=>null):undefined;
        return Response.json(atomic(()=>{
          const world=read(),club=manager(world);
          check(session.epoch===office.version(wallet) && club && !club.frozen && !club.active &&
            !world.club && !world.completed && body!==null,'Register a new club or return to your league.');
          return office.starters.draft(club.id,body);
        }));
      }
      if(request.method==='GET'){
        check(session.epoch===office.version(wallet),'Refresh the league.');
        return Response.json(view());
      }
      if(request.method!=='POST')return new Response(null,{status:405});
      const body=await request.json().catch(()=>null);
      check(body && session.epoch===office.version(wallet) &&
        Object.keys(body).sort().join(',')==='round,season','Refresh the league.');
      return Response.json({fixture:open(body)});
    }catch(e){
      if(e instanceof ClubError)return Response.json({error:e.message},{status:409});
      throw e;
    }
  }
  return {api,settle,publish:receipts.publish};
}
