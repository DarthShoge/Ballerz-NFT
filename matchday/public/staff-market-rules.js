// Fictional local playtest offers. The weekly ceiling is shared by both departments.
export const payrollCap=5000;
const qualifications=['Foundation','Club certificate','Advanced diploma','Elite licence','Master licence'];
const pool=[
  ['Mara Holt','DF MF','Crossing',350,3],
  ['Ivo Costa','MF FW','Dribbling',425,4],
  ['Tess Ward','GK','Handling',600,5],
  ['Luis Vega','DF MF','First touch|Tackling',675,4],
  ['Noor Ali','MF FW','Dribbling|Finishing',900,6],
  ['Theo Park','DF MF FW','Crossing|First touch',950,7],
  ['Kira Finch','GK','Handling|Reflexes|Passing',1200,8],
  ['Owen Shaw','DF MF FW','Dribbling|Finishing|First touch',1350,6],
  ['Ada Silva','DF MF FW','Crossing|Dribbling|Passing|Tackling',1800,10],
  ['Ravi Singh','DF MF FW','Dribbling|Crossing|First touch|Finishing',2000,12]
];
const scouts=[
  ['Eli Fox','DF',275,3],['Alma Cruz','MF',325,4],
  ['Ari Chen','GK',450,4],['Nina Wells','FW',525,5],
  ['Joy King','DF MF',700,6],['Ren Mori','MF FW',800,5],
  ['Lea Novak','GK DF',1050,7],['Nico Rey','MF FW',1100,8],
  ['Eva Cole','GK DF MF',1550,9],['Max Diallo','DF MF FW',1700,10]
];
function profile(kind,i,name,positions,wage,weeks){
  const level=1+Math.floor(i/2);
  return {id:kind+'-'+i,kind,name,positions:positions.split(' '),wage,weeks,level,qualification:qualifications[level-1]};
}
export const candidates=[
  ...pool.map(([name,pos,goal,wage,weeks],i)=>({...profile('coaching',i,name,pos,wage,weeks),skills:goal.split('|')})),
  ...scouts.map(([name,pos,wage,weeks],i)=>({...profile('youth',i,name,pos,wage,weeks),hours:5-Math.floor(i/2)}))
];

const milestones=[3,7,12,18];
export function career(person,points){
  const steps=milestones.filter(n=>points>=n).length;
  const level=Math.min(5,person.level+steps);
  const reputation=['Newcomer','Proven','Respected','Renowned','Distinguished'][steps];
  const result={...person,level,points,reputation,qualification:qualifications[level-1],
    next:milestones[steps]??null,wage:person.wage+100*steps};
  if(person.skills){
    const drills=person.positions.includes('GK')?['Reflexes','Passing','Handling']:
      ['First touch','Passing','Tackling','Crossing','Dribbling','Finishing'];
    result.skills=[...new Set([...person.skills,...drills])].slice(0,person.skills.length+steps);
  }else result.hours=Math.max(1,person.hours-steps);
  return result;
}

export function hireTerms(person,market){
  const {id,name,kind,wage,weeks,level,qualification,positions,skills,hours}=person;
  return {candidate:id,name,kind,qualification,level:String(level),positions:positions.join(','),
    speciality:skills?.join(', ')??hours+'h reports',wage:String(wage),weeks:String(weeks),total:String(wage*weeks),
    revision:String(market.revision),available:String(market.available)};
}

// All scheduled starts are within one week and the shortest deal lasts three.
// Check every increase in commitments during the proposed deal.
export function capacity(person,staff){
  const start=staff.windows[person.id]??staff.now;
  const future=[...staff.incoming,...staff.bids.filter(b=>b.id!==person.id)];
  const work=[...staff.contracts,...future];
  let available=payrollCap,posts=0;
  for(const at of [start,...future.map(c=>c.starts).filter(t=>t>start)]){
    const overlap=work.filter(c=>c.starts<=at && at<c.ends);
    available=Math.min(available,payrollCap-overlap.reduce((sum,c)=>sum+c.wage,0));
    posts=Math.max(posts,overlap.filter(c=>c.kind===person.kind).length);
  }
  return {posts,available};
}

export function restriction(person,site){
  const {staff}=site;
  if(staff.incoming.some(c=>c.id===person.id))return 'Joining soon';
  if(!staff.windows[person.id]){
    if(staff.contracts.some(c=>c.id===person.id))return 'On staff';
    if(staff.taken.includes(person.id))return 'Hired elsewhere';
  }
  const level=site[person.kind].level;
  if(level<person.level)return 'Requires level '+person.level;
  const {posts,available}=capacity(person,staff);
  if(posts>=level)return 'All posts filled';
  if(person.wage>available)return 'Over weekly budget';
  return '';
}
