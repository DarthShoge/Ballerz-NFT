const byId=id=>document.getElementById(id);
function add(parent,tag,text){
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
}
const date=t=>new Date(t).toLocaleString('en-GB',{timeZone:'UTC'})+' UTC';
try{
  const response=await fetch('/api/loans/free-agents',{cache:'no-store'});
  if(!response.ok)throw Error();
  const {players,draws}=await response.json();
  byId('status').textContent=players.length?'Treasury registrations':'No free agents available.';
  for(const p of players){
    const card=add(byId('pool'),'section','');
    add(card,'h2',p.name);
    add(card,'p',p.close?(Date.now()<p.close?'Closes '+date(p.close):'Closed · awaiting settlement'):'First funded claim opens a 24-hour window.');
    add(card,'p',p.amount.toLocaleString('en-GB')+' test BB reserved · '+p.entries+' funded claims');
    add(card,'p','Seven-day sale and loan lock. Earliest release · '+date(p.earliestRelease));
    if(p.commitment)add(card,'p','Seed commitment · '+p.commitment);
    add(card,'p','Title · '+p.mint);
  }
  if(!draws.length)add(byId('draws'),'p','No completed draws yet.');
  for(const d of draws){
    const card=add(byId('draws'),'section','');
    add(card,'p','Title · '+d.mint);
    add(card,'p','Winning club ID · '+(d.proof.winner??'No eligible claim'));
    add(card,'p','Commitment · '+d.proof.commit);
    add(card,'p','Revealed seed · '+d.proof.seed);
    add(card,'p','Entries · '+d.proof.clubs.map((c,i)=>c?c+((d.proof.mask&(1<<i))?' eligible':' ineligible'):'empty').join(' / '));
    add(card,'p','Finalized transaction · '+d.signature);
  }
}catch{byId('status').textContent='The free-agent desk is offline. Try again later.';}
