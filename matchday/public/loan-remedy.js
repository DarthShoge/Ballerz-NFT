import {roleTargets} from './role-capacity.js';

export function compareLoanTraining(training,owed,weeks,skills) {
  if (!Number.isInteger(owed) || owed<1 || owed>roleTargets.development)
    throw Error('Enter 1 to 4 outstanding training weeks.');
  const eligible=new Set(weeks);
  if (eligible.size>6 || weeks.some(w=>!Number.isSafeInteger(w)))
    throw Error('Select at most six eligible game weeks from the original review.');
  if (!skills.length) throw Error('Select the skills that qualify for this promise.');
  const credited=new Set(training.filter(row=>eligible.has(row.week) && skills.includes(row.skill) &&
    Number.isSafeInteger(row.sessions) && row.sessions>0).map(row=>row.week)).size;
  return {credited,remaining:Math.max(0,owed-credited)};
}

export function compareLoanMinutes(fixtures,role,owed,cutoff,extraSeconds='') {
  if (typeof extraSeconds!=='string' || (extraSeconds!=='' && !/^\d{1,2}(\.\d{1,3})?$/.test(extraSeconds)))
    throw Error('Enter additional seconds from 0 to 59.999.');
  const [seconds,fraction='']=extraSeconds.split('.');
  if (Number(seconds)>=60) throw Error('Enter additional seconds from 0 to 59.999.');
  const owedMs=owed*60000+Number(seconds)*1000+Number(fraction.padEnd(3,'0'));
  if (!['rotation','regular'].includes(role) || !Number.isInteger(owed) || owed<0 || owedMs<1 || owedMs>roleTargets[role]*60000)
    throw Error('Enter the minutes still owed at the start of the loan, up to the role target.');
  if (!Number.isSafeInteger(cutoff)) throw Error('Enter the original review cutoff in UTC.');
  let playedMs=0;
  for (const fixture of fixtures) {
    if (!Number.isSafeInteger(fixture.kickoffAt) || !Number.isSafeInteger(fixture.playedMs) || fixture.playedMs<=0)
      throw Error('A fixture is missing verified timing. The comparison is unavailable.');
    if (fixture.kickoffAt<=cutoff) playedMs+=fixture.playedMs;
  }
  return {playedMs,remainingMs:Math.max(0,owedMs-playedMs)};
}
