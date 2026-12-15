// The same deadline should read the same way in the inbox, calendar and signing view.
// A zone label distinguishes the two occurrences of 01:30 when summer time ends.
export function clubTime(locale,timeZone){
  const format=new Intl.DateTimeFormat(locale,{
    day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',
    timeZone,timeZoneName:'short'
  });
  return ms=>Number.isSafeInteger(ms) && Number.isFinite(new Date(ms).getTime())?format.format(ms):'Time pending';
}

export const localTime=clubTime();
