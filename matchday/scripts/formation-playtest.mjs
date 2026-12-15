// Offline playtest only. One seed is 28 × 28 matches including the return legs.
import {pathToFileURL} from 'node:url';
import {formationGames,summary} from './benchmark-clubs.mjs';

export function compare(rows) {
  const all=summary(rows);
  const teams=new Map();
  for(const row of rows){
    if(row.status!=='complete')continue;
    for(const [team,opponent] of [[row.home,row.away],[row.away,row.home]]){
      const name=team.formation;
      if(!teams.has(name))teams.set(name,{appearances:0,wins:0,draws:0,goals:0,shots:0,conceded:0});
      const line=teams.get(name);
      line.appearances++;
      line.wins+=Number(team.goals>opponent.goals);
      line.draws+=Number(team.goals===opponent.goals);
      line.goals+=team.goals;
      line.shots+=team.shots;
      line.conceded+=opponent.goals;
    }
  }
  return {all,formations:Object.fromEntries(teams)};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [model,amount='1']=process.argv.slice(2);
  if(process.argv.length>4 || !/^(?:[1-9]|10)$/.test(amount))throw Error('Use 1 to 10 seeds.');
  const games=[];
  for(let index=1;index<=Number(amount);index++)games.push(...formationGames(model,index));
  console.log(JSON.stringify({model,...compare(games)},null,2));
}
