export function careerOutlook(view) {
  if (!view) return 'Retirement playtest: no verified age on file.';
  const {year,age,service} = view;
  const risk = view.status==='retired' ? 'Retired in the playtest at the end of year '+year+', age '+age+'.' :
    view.percent===null ? 'A prior year-end check is pending.' :
    'Year '+year+' retirement chance: '+view.percent+'% (age '+age+' at year-end).';
  if (!service) return risk+' No registered club service.';
  const earned = service.qualifies ? (view.status==='retired'
    ? 'This retirement earned the club one regular youth signing credit (25% of the fee, up to 100,000 BB).'
    : 'Meets the service test for a 25% youth signing credit capped at 100,000 BB.') :
    'Below the five-year, 60-appearance, three-season service threshold.';
  return 'Retirement playtest · '+risk+' '+service.club+' service: '+service.years+' full years, '+
    service.appearances+' verified league appearances across '+service.seasons+' seasons. '+earned+
    ' Minutes comparison: '+Math.floor(service.playedMs/60000)+' of 2,700.';
}
