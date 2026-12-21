// Descriptive readings from the manager's own XI, no hidden opposition data.
export function technicalFit(players,tempo,passing,offsides=0){
  const outfield=players.filter(p=>p.position!=='GK' && p.attributes);
  if(!outfield.length)return '';
  const mean=skill=>Math.round(5*outfield.reduce((sum,p)=>sum+p.attributes[skill],0)/outfield.length);
  const touch=mean('firstTouch'),delivery=mean('passing'),decisions=mean('decisions');
  const lines=[(outfield.some(p=>p.assessment?.ranges)?'Estimated outfield averages':'Outfield averages')+
    ' / 100 · Passing '+delivery+' · First touch '+touch+' · Decisions '+decisions+'.'];
  if(tempo==='quick'){
    const weak=outfield.filter(p=>p.attributes.firstTouch<12).sort((a,b)=>a.attributes.firstTouch-b.attributes.firstTouch)[0];
    lines.push(weak?weak.name+' may struggle to control quick passes under pressure. Try standard tempo if you lose the ball.':
      'Quick releases need accurate passes and a clean first touch under pressure.');
  }
  if(offsides>=4)lines.push(offsides+' offsides so far. Try shorter passes to feet before looking behind the defence.');
  else if(passing==='direct')lines.push('Direct play needs vision to time the pass and movement to stay onside.');
  else if(tempo!=='quick')lines.push('Check who can take a touch and find the next pass before the press arrives.');
  return lines.join(' ');
}
