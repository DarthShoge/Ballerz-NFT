import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {DatabaseSync} from 'node:sqlite';
import {marketTerms} from '../public/market-terms.js';
import {digest} from '../src/starter-stock.js';
import {fundedReceipts} from '../integration/starter-receipts.mjs';
import {clubMessage} from '../public/club-message.js';
import {openStore} from '../src/local-store.js';
import {fixtureApi} from '../src/fixtures.js';

const origin='http://localhost:4173',day=86400000;
const [a,b,g,m,k,x]=Array.from({length:6},()=>Keypair.generate());
const addr=key=>String(key.publicKey);
function setup(t,start=1711111111000){
  const dir=mkdtempSync(join(tmpdir(),'office-')),file=join(dir,'db');
  let now=start;
  const make=()=>openStore(file,()=>now);
  let store=make();
  // Node runs after hooks in registration order. Close any additional
  // SQLite connections before removing the test directory on Windows.
  const connections=[];
  function track(connection){connections.push(connection);return connection;}
  t.after(()=>{
    for(const connection of connections)connection.close();
    store.close();
    rmSync(dir,{recursive:true,force:true});
  });
  const view=key=>store.office.view(addr(key));
  const find=(key,id)=>view(key).clubs.find(c=>c.id===id);
  function signed(key,action,params={},id=''){
    if(action==='confirm')params={handle:params.handle,name:params.name,expires:params.expires};
    if(action==='release')params={handle:params.handle,expires:params.expires};
    const wallet=addr(key),epoch=store.office.version(wallet);
    const order={origin,wallet,epoch,action,id,rev:find(key,id)?.rev??0,params:{...params},nonce:randomBytes(24).toString('hex'),expires:now+90000};
    const signature=Buffer.from(ed25519.sign(Buffer.from(clubMessage(order)),key.secretKey.slice(0,32))).toString('base64');
    return {order,signature};
  }
  const submit=(key,data,site=origin)=>store.office.submit(addr(key),site,data);
  const act=(key,...args)=>submit(key,signed(key,...args));
  function register(key,name,id=''){
    act(key,'reserve',{name},id);
    act(key,'confirm',view(key).hold,id);
    return view(key).clubs.find(c=>c.role==='owner');
  }
  function fixture(key,path='',data){
    return fixtureApi(new Request(origin+'/api/fixtures'+path,{headers:{authorization:'Bearer club'},
      method:data?'POST':'GET',body:JSON.stringify(data)}),store,{wallet:addr(key)});
  }
  return {file,track,view,find,signed,submit,act,register,fixture,clock:()=>now,advance:ms=>{now+=ms;},
    restart(){store.close();store=make();},get office(){return store.office;},get training(){return store.training;}};
}

function activeClub(ctx,owner,name){
  const {id,squad}=ctx.register(owner,name);
  ctx.act(owner,'squadFree',{version:squad.version,offer:squad.free},id);
  return ctx.find(owner,id);
}

// Exercise real club registration, founder control, starter allocation and
// signed approvals. Only the finalized treasury journal is a local fixture.
function tradingClubs(t,options={}){
  const ctx=setup(t,options.start),{act,office,find,view}=ctx;
  const db=new DatabaseSync(ctx.file);
  const buyer=activeClub(ctx,b,'Vale Stars'),seller=ctx.register(a,'Ridge Lane');
  const admit=cmd=>office.admission.admin(cmd);
  const admin=cmd=>office.starters.admin(cmd);
  let trial;
  try{
    for(const [c,key,tag] of [[buyer,b,'a'],[seller,a,'b']]){
      act(key,'founderApply',{route:'manual'},c.id);
      const item=admit({action:'queue'}).find(row=>row.club===c.id);
      admit({...item,action:'verify',person:tag.repeat(64),controller:tag.repeat(64)});
    }
    trial=options.chain?.({db,a,b,seller,buyer});
    const network=trial?.network??{};
    for(const c of [buyer,seller]){
      for(const [purpose,unit,amount] of [['founderStarter',250000,5000000],['founderKit',5000,250000],['prize',1000,2700000]]){
        const id=c.id+purpose;
        db.prepare("INSERT INTO treasury_postings VALUES('test',?,?)").run(id,JSON.stringify({
          ...network,id,club:c.id,source:'initial',purpose,unit,amount,action:'open',network:'test',fee:0,rent:0,funder:'pilot'}));
      }
    }
    if(trial)db.prepare("INSERT INTO treasury_postings VALUES('test',?,?)").run('buyer-seat',JSON.stringify({
      ...network,id:buyer.id,action:'activate',version:0,network:'test',fee:0,rent:0,...trial.buyerSeat}));
    const starts=view(a).now+5*day;
    for(const [c,key,seat] of [[buyer,b,'home'],[seller,a,'away']]){
      const {token}=admit({action:'invite',starts,seat,round:'market'});
      act(key,'founderAccept',{token,version:office.admission.view(c.id).version},c.id);
    }
    const id='deals',secret='market-test';
    admin({action:'open',id,year:1,seed:'a'.repeat(64),commit:digest('reveal',secret),
      entries:[{club:buyer.id,tier:'lower'},{club:seller.id,tier:'upper'}]});
    ctx.advance(2*day);
    admin({action:'publish',id,secret});
    const team=()=>find(a,seller.id).squad;
    admin({action:'catalogue',titles:Object.fromEntries(team().offer.map((p,i)=>[p.id,i===0 && trial?String(trial.world.playerMint):addr(Keypair.generate())]))});
    const {draw,quote,version,offer}=team();
    act(a,'squadApprove',{version,round:id,order:draw.orderHash,fee:String(quote.fee),wages:String(quote.wage)},seller.id);
    const post=fundedReceipts(db,seller.id,network,trial?.sellerSeat);
    for(const p of offer){post(p,false);post(p,true);}
    admin({action:'confirm',club:seller.id});
  }finally{db.close();}
  const market=(key=a)=>ctx.office.transfers(addr(key),key===a?seller.id:buyer.id);
  const player=find(a,seller.id).squad.players[0];
  const command=(key,action,params)=>act(key,action,{version:market(key).version,...params},key===a?seller.id:buyer.id);
  const terms=marketTerms(player,seller,options.price??150000,market().now+day);
  const list=()=>{command(a,'marketList',terms);return market(b).listings[0].listing;};
  const update=(sql,...args)=>{
    const db=new DatabaseSync(ctx.file);
    try{db.prepare(sql).run(...args);}finally{db.close();}
  };
  return {ctx,trial,seller,buyer,market,player,terms,list,command,update};
}

export {origin,day,a,b,g,m,k,x,addr,setup,activeClub,tradingClubs};
