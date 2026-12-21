export const roleTargets=Object.freeze({regular:360,rotation:180,development:4});
export function windowText(row) {
  return (row.role==='development'?'Weeks ':'Fixtures ')+row.start+'–'+(row.start+5);
}
const lines=['GK','DF','MF','FW'];
const visibleSkills={GK:['handling','reflexes','oneOnOnes'],DF:['tackling','aerial','decisions'],
  MF:['passing','vision','decisions'],FW:['finishing','offBall','composure']};

function visibleRating(player) {
  const skills=visibleSkills[player.position];
  return skills.reduce((sum,key)=>sum+player.attributes[key],0)/skills.length;
}

// A transparent signing playtest, distinct from the contractual eight-week renewal rule.
export function roleOptions(player,squad,age) {
  const score=visibleRating(player);
  const peers=squad.filter(p=>p.id!==player.id && p.position===player.position).map(visibleRating).sort((a,b)=>a-b);
  const n=peers.length,median=n?(peers[Math.floor((n-1)/2)]+peers[Math.floor(n/2)])/2:null;
  const roles=['regular','rotation'];
  if (n && (score<median || (Number.isInteger(age) && age>=1 && age<=21 && score<peers[n-1]))) roles.push('development');
  return {score,median,skills:visibleSkills[player.position],roles:player.offeredRoles??roles};
}

// Residual paths can move a versatile player's minutes to another eligible line
// when a teammate has only one position available.
function maxAssigned(rows,shape,training,cushion) {
  const graph=new Map();
  function edge(a,b,capacity) {
    if (!graph.has(a)) graph.set(a,[]);
    if (!graph.has(b)) graph.set(b,[]);
    const forward={to:b,left:capacity},back={to:a,left:0};
    forward.reverse=back;back.reverse=forward;
    graph.get(a).push(forward);graph.get(b).push(back);
  }
  const periods=new Set();
  for (const [i,row] of rows.entries()) {
    edge('source',i,roleTargets[row.role]+cushion);
    for (let t=row.start;t<row.start+6;t++) {
      periods.add(t);
      if (training) edge(i,'week-'+t,1);
      else {
        const playerFixture='player-'+i+'-fixture-'+t;
        edge(i,playerFixture,90);
        for (const pos of row.positions) edge(playerFixture,pos+t,90);
      }
    }
  }
  for (const t of periods) {
    if (training) edge('week-'+t,'end',6);
    else for (const pos of lines) edge(pos+t,'end',90*shape[pos]);
  }
  let assigned=0;
  while (graph.has('source')) {
    const seen=new Map([['source',null]]),queue=['source'];
    for (let i=0;i<queue.length && !seen.has('end');i++) {
      for (const entry of graph.get(queue[i])) {
        if (!entry.left || seen.has(entry.to)) continue;
        seen.set(entry.to,entry);queue.push(entry.to);
      }
    }
    if (!seen.has('end')) break;
    const path=[];
    for (let v='end';v!=='source';) {
      const entry=seen.get(v);path.push(entry);v=entry.reverse.to;
    }
    const amount=Math.min(...path.map(e=>e.left));
    for (const e of path) {e.left-=amount;e.reverse.left+=amount;}
    assigned+=amount;
  }
  return assigned;
}

export function capacityPlan(rows,shape) {
  if (!Array.isArray(rows) || rows.length>48 || !shape || shape.GK!==1 ||
      !lines.every(pos=>Number.isInteger(shape[pos]) && shape[pos]>=0) || lines.reduce((n,pos)=>n+shape[pos],0)!==11)
    throw Error('Select a legal eleven-player formation and at most 48 promises.');
  const windows=new Map();
  for (const row of rows) {
    if (!row || typeof row.id!=='string' || !row.id || typeof row.role!=='string' || !Object.hasOwn(roleTargets,row.role) ||
        !Number.isInteger(row.start) || row.start<1 || row.start>52 || !Array.isArray(row.positions) ||
        !row.positions.length || row.positions.length>lines.length || !Array.from(row.positions).every(pos=>lines.includes(pos)) ||
        new Set(row.positions).size!==row.positions.length)
      throw Error('Choose a player, role, position and starting period from 1 to 52.');
    const prior=windows.get(row.id) ?? [];
    // There is no fixture-to-week calendar in an unsigned reference plan.
    if (prior.some(p=>(p.role==='development')!==(row.role==='development')))
      throw Error('Remove this player’s existing draft role before switching between weeks and fixtures.');
    if (prior.some(p=>Math.abs(p.start-row.start)<6)) throw Error('This player already has a promise in that review window.');
    prior.push(row);windows.set(row.id,prior);
  }
  const result={};
  for (const training of [false,true]) {
    const promises=rows.filter(row=>(row.role==='development')===training);
    const required=promises.reduce((sum,row)=>sum+roleTargets[row.role],0);
    const assigned=maxAssigned(promises,shape,training,0);
    const tight=assigned===required && required>0 && maxAssigned(promises,shape,training,1)<required+promises.length;
    result[training?'training':'minutes']={required,assigned,tight};
  }
  return result;
}
