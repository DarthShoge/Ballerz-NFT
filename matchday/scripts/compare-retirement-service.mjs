import {serviceChecks} from '../src/retirement.js';

// Equally weighted workload scenarios, all with five uninterrupted Team years.
// A backup can start a full match or play in relief. Only actual minutes count.
for (const [role,minimumGames] of [['winger',10],['starting keeper',13],['backup keeper',8]]) {
  let base=0,withMinutes=0;
  for (let games=minimumGames;games<minimumGames+6;games++) {
    for (let mix=0;mix<6;mix++) {
      const starts=Math.floor(games*mix/5);
      const annualMinutes=role==='winger' ? games*(35+mix*5) :
        role==='starting keeper' ? games*(80+mix*2) : starts*90+(games-starts)*20;
      const result=serviceChecks(5,games*5,5,annualMinutes*5*60000);
      base+=Number(result.qualifies);
      withMinutes+=Number(result.qualifiesWithMinutes);
    }
  }
  console.log(JSON.stringify({role,scenarios:36,base,withMinutes}));
}
