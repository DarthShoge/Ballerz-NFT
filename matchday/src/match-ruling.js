// A ruling changes league points. It must never become a player's goal.
export const scorePair=score=>Array.isArray(score) && score.length===2 &&
  [0,1].every(i=>Number.isSafeInteger(score[i]) && score[i]>=0);

export const MINIMUM_PLAYERS=7;
export const keepsBase=({active,dismissed})=>active>=MINIMUM_PLAYERS || active+dismissed<MINIMUM_PLAYERS;

export const hasStoppage=result=>result.playedScore!==undefined || result.stoppage!==undefined ||
  result.abandonmentEligible!==undefined;

export function validStoppage(result){
  if(!scorePair(result.playedScore) || result.playerOfTheMatch!==undefined ||
     !Array.isArray(result.abandonmentEligible) || result.abandonmentEligible.length!==2 ||
     ![0,1].every(i=>typeof result.abandonmentEligible[i]==='boolean'))return false;
  const counts=result.stoppage;
  if(!Array.isArray(counts) || counts.length!==2 || ![0,1].every(i=>{
    const side=counts[i];
    return side && [side.active,side.dismissed].every(n=>Number.isInteger(n) && n>=0) &&
      side.active+side.dismissed<=11 && keepsBase(side)===result.abandonmentEligible[i];
  }))return false;
  const short=counts.map(side=>side.active<MINIMUM_PLAYERS);
  if(result.kind==='double-abandonment')return result.score===null && short.every(Boolean);
  if(result.kind!=='abandoned' || !scorePair(result.score))return false;
  const winner=result.score[0]>result.score[1]?0:1;
  if(short[winner] || !short[1-winner])return false;
  const kept=result.playedScore[winner]-result.playedScore[1-winner]>=3;
  return result.score[winner]===(kept?result.playedScore[winner]:3) &&
    result.score[1-winner]===(kept?result.playedScore[1-winner]:0);
}
