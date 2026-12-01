import { pathToFileURL } from 'node:url';
import { referencePlayer,developWeek,exposure,fixtureWeeks } from './calibrate-careers.mjs';
import { eliteYears } from '../src/elite-succession.js';
import { serviceChecks } from '../src/retirement.js';

// A matched cohort of established players, for sensitivity testing only.
export function compareEliteAccess() {
  const rows=[];
  for (const position of ['winger','keeper']) {
    const fields=position==='keeper'?['reflexes','handling','positioning','decisions']:['pace','crossing','offBall','decisions'];
    const match=exposure(position,90),idle=exposure(position,0);
    let players=0,serviceEligible=0,eliteEligible=0;
    for (const startingAge of [24,28,32]) {
      for (const ability of [650,700,750]) {
        for (let seed=1;seed<=16;seed++) {
          const profile=referencePlayer(position,seed),readings=[];
          let skills=Object.fromEntries(fields.map(f=>[f,ability/4]));
          for (let age=startingAge;age<profile.retirementAge;age++) {
            for (let w=1;w<=52;w++) {
              const week=readings.length+1;
              readings.push({week,ability:Math.round(Object.values(skills).reduce((sum,n)=>sum+n,0))});
              skills=developWeek(skills,profile,age+(w-1)/52,true,fixtureWeeks.includes(w)?match:idle,undefined,900);
            }
          }
          const years=readings.length/52,appearances=years*fixtureWeeks.length;
          players++;
          if (!serviceChecks(years,appearances,years,appearances*90*60000).qualifies) continue;
          serviceEligible++;
          if (eliteYears(readings).length>=2) eliteEligible++;
        }
      }
    }
    rows.push({position,players,serviceEligible,eliteEligible});
  }
  return rows;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(compareEliteAccess(),null,2));
