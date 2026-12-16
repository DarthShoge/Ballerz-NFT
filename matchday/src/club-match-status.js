// Return the manager's score first. Select just the clock, score and readiness
// flags from each checkpoint. No saved plans or private rating inputs leave it.
export function clubMatches(db,club) {
  const rows=db.prepare(`SELECT id,json_extract(state,'$.result') IS NOT NULL finished,
    json_extract(state,'$.officeClub') home,json_extract(state,'$.awayClub') away,
    json_extract(state,'$.result.score') finalScore,
    json_extract(state,'$.live.checkpoint.score') liveScore,
    json_extract(state,'$.live.checkpoint.period') period,
    json_extract(state,'$.live.checkpoint.second') second,
    json_extract(state,'$.live.checkpoint.periodStart') periodStart,
    json_extract(state,'$.live.halfTimeUntil') halfTimeUntil,
    json_extract(state,'$.plans[0].formation') IS NOT NULL homeReady,
    json_extract(state,'$.plans[1].formation') IS NOT NULL awayReady,
    EXISTS(SELECT 1 FROM office_reports r WHERE r.club=? AND r.kind='friendly' AND r.fixture=fixtures.id) report
    FROM fixtures WHERE json_extract(state,'$.division') IS NULL AND
    (json_extract(state,'$.officeClub')=? OR json_extract(state,'$.awayClub')=?) ORDER BY rowid DESC`);
  return (id,wallet)=>rows.all(id,id,id).flatMap(row=>{
    const visitor=row.away===id;
    const rival=row.away && club(visitor?row.home:row.away);
    // The fixture API denies a wallet that now controls both dugouts.
    if(rival && (rival.owner===wallet || rival.manager===wallet))return [];
    const ready=visitor?row.awayReady:row.homeReady;
    const goals=JSON.parse(row.finished?row.finalScore:row.liveScore);
    const phase=row.finished?'finished':row.period?
      (row.period===1 && row.halfTimeUntil!==null?'half-time':'live'):ready?'waiting':'selection';
    const minute=(row.period-1)*45+Math.min(45,Math.floor((row.second-row.periodStart)/60));
    return [{id:row.id,finished:row.finished,phase,...(phase==='live' && {minute}),
      ...(row.report && {report:true}),score:visitor && goals?goals.reverse():goals,
      ...(row.away && {visitor,opponent:rival?.name})}];
  });
}
