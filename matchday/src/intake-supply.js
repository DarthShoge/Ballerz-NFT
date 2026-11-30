import { clubs } from './football.js';
import { realpathSync } from 'node:fs';
import { GAME_YEAR_MS } from './world-clock.js';

const positions=['GK','DF','MF','FW'];
const squad=new Map(clubs.flatMap(club=>club.squad.map(player=>[player.id,player.position])));
const empty=()=>Object.fromEntries(positions.map(p=>[p,0]));
function mix(value) {
  if (!value || Object.keys(value).length!==positions.length ||
      positions.some(p=>!Number.isSafeInteger(value[p]) || value[p]<0) ||
      !Number.isSafeInteger(positions.reduce((sum,p)=>sum+value[p],0))) throw Error('Supply a whole number for each position.');
  return Object.fromEntries(positions.map(p=>[p,value[p]]));
}

// Use existing titles before adding replacement supply. The operator chooses
// the mix when a positional shortage competes with surplus treasury stock.
export function planSupply(retirements,stock,replacementMix,expansionMix=empty()) {
  const retired=empty(),available=empty();
  for (const position of retirements) {
    if (!positions.includes(position)) throw Error('Unknown retiring position.');
    retired[position]++;
  }
  for (const {position} of stock) {
    if (!positions.includes(position)) throw Error('Unknown stock position.');
    available[position]++;
  }
  const replacements=mix(replacementMix ?? retired), expansion=mix(expansionMix);
  let used=0,places=0,expansionPlaces=0;
  const rows=positions.map(position=>{
    const replacement=replacements[position], extra=expansion[position], held=available[position];
    const fromStock=Math.min(replacement,held), expansionStock=Math.min(extra,held-fromStock);
    used+=fromStock;places+=replacement;expansionPlaces+=extra;
    return {position,retired:retired[position],held,replacement,fromStock,newReplacements:replacement-fromStock,
      expansion:extra,expansionStock,newExpansion:extra-expansionStock};
  });
  if (places!==retirements.length) throw Error('Replacement places must equal the number of tradeable retirements.');
  if (used<Math.min(stock.length,places)) throw Error('Adjust the replacement mix to use the available treasury stock first. Held '+
    JSON.stringify(available)+', retired '+JSON.stringify(retired)+'.');
  if (!Number.isSafeInteger(places+expansionPlaces)) throw Error('Intake size is too large.');
  return {retirements:places,availableStock:stock.length,newReplacements:places-used,expansionPlaces,rows};
}

export function intakeReports(db,clock=Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS intake_supply_reports(opensAt INTEGER PRIMARY KEY,request TEXT NOT NULL,report TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS intake_retirement_reviews(mint TEXT PRIMARY KEY,opensAt INTEGER NOT NULL,kind TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS intake_stock_places(mint TEXT PRIMARY KEY,opensAt INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS intake_supply_market(id INTEGER PRIMARY KEY CHECK(id=1),ledger TEXT NOT NULL,
      genesis TEXT NOT NULL,treasury TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS intake_expansion_budgets(approval TEXT PRIMARY KEY,opensAt INTEGER NOT NULL) STRICT;`);
  function publish(input,snapshot) {
    const {opensAt,throughYear}=input;
    if (!Number.isSafeInteger(opensAt) || !Number.isFinite(new Date(opensAt).getTime()) ||
        !Number.isSafeInteger(throughYear) || throughYear<1) throw Error('Supply a rankings opening time and closed game year.');
    const expansion=input.expansion;
    if (expansion && (typeof expansion.approval!=='string' || !expansion.approval || expansion.approval.trim()!==expansion.approval || expansion.approval.length>160))
      throw Error('Expansion needs a separate approval reference.');
    const replacementMix=input.replacementMix==null?null:mix(input.replacementMix);
    const extra=expansion ? mix(expansion.mix) : empty();
    const request=JSON.stringify({throughYear,replacementMix,extra,approval:expansion?.approval ?? null,
      treasury:snapshot.treasury,genesis:snapshot.genesis});
    db.exec('BEGIN IMMEDIATE');
    try {
      const ledger=db.prepare("SELECT file FROM pragma_database_list WHERE name='sales'").get()?.file;
      if (!ledger || db.prepare('SELECT genesis FROM sales.grant_market WHERE id=1').get()?.genesis!==snapshot.genesis)
        throw Error('Use the intake sale ledger for this network.');
      const path=realpathSync(ledger);
      const register=realpathSync(db.prepare("SELECT file FROM pragma_database_list WHERE name='main'").get().file);
      if (db.prepare('SELECT 1 FROM sales.treasury_youth_places WHERE register<>? LIMIT 1').get(register))
        throw Error('The sale ledger already uses a different sporting register.');
      db.exec(`CREATE TABLE IF NOT EXISTS sales.intake_supply_register(id INTEGER PRIMARY KEY CHECK(id=1),
        register TEXT NOT NULL,treasury TEXT NOT NULL) STRICT`);
      db.prepare('INSERT OR IGNORE INTO sales.intake_supply_register VALUES(1,?,?)').run(register,snapshot.treasury);
      if (!db.prepare('SELECT 1 FROM sales.intake_supply_register WHERE register=? AND treasury=?').get(register,snapshot.treasury))
        throw Error('The sale ledger already uses a different supply register or treasury.');
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='youth_credit_market'").get()) {
        const market=db.prepare('SELECT ledger,genesis,treasury FROM youth_credit_market WHERE id=1').get();
        if (!market || market.genesis!==snapshot.genesis || market.treasury!==snapshot.treasury ||
            realpathSync(market.ledger)!==path) throw Error('The youth credit market differs from the supply register.');
      }
      db.prepare('INSERT OR IGNORE INTO intake_supply_market VALUES(1,?,?,?)').run(path,snapshot.genesis,snapshot.treasury);
      if (!db.prepare('SELECT 1 FROM intake_supply_market WHERE ledger=? AND genesis=? AND treasury=?').get(path,snapshot.genesis,snapshot.treasury))
        throw Error('The supply register belongs to another market.');
      const existing=db.prepare('SELECT * FROM intake_supply_reports WHERE opensAt=?').get(opensAt);
      if (existing) {
        if (existing.request!==request) throw Error('A different supply report is already published for this opening.');
        db.exec('COMMIT');return JSON.parse(existing.report);
      }
      const now=clock(),epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
      if (!Number.isSafeInteger(epoch) || throughYear>Math.floor((now-epoch)/GAME_YEAR_MS) || opensAt<=now)
        throw Error('Publish after year-end and before rankings open.');
      if (db.prepare('SELECT 1 FROM sporting_players WHERE genesis<>? LIMIT 1').get(snapshot.genesis))
        throw Error('The sporting register belongs to another network.');
      if (db.prepare(`SELECT 1 FROM career_enrolments e WHERE firstYear<=? AND NOT EXISTS
        (SELECT 1 FROM career_year_ends y WHERE y.mint=e.mint AND (y.year=? OR (y.retired=1 AND y.year<=?))) LIMIT 1`)
        .get(throughYear,throughYear,throughYear)) throw Error('Settle the outstanding year-end checks first.');
      const outcomes=db.prepare(`SELECT y.mint,p.player FROM career_year_ends y JOIN sporting_players p USING(mint)
        WHERE y.retired=1 AND y.year<=? AND NOT EXISTS(SELECT 1 FROM intake_retirement_reviews r WHERE r.mint=y.mint)`).all(throughYear);
      const retirements=[];
      for (const {mint,player} of outcomes) {
        const entry=snapshot.titles.get(mint);
        if (!entry || entry.position!==squad.get(player)) throw Error('Reconcile the retiring player with the title catalogue.');
        if (entry.kind==='tradeable') retirements.push(entry.position);
      }
      const unavailable=db.prepare(`SELECT 1 FROM intake_stock_places WHERE mint=? UNION ALL
        SELECT 1 FROM career_year_ends WHERE mint=? AND retired=1 LIMIT 1`);
      const allocated=db.prepare('SELECT 1 FROM sales.treasury_youth_places WHERE mint=?');
      const soldOrPending=db.prepare(`SELECT 1 FROM sales.grant_sales WHERE mint=? AND receipt IS NULL UNION ALL
        SELECT 1 FROM sales.purchase_grants WHERE mint=? AND owner<>? LIMIT 1`);
      const stock=snapshot.stock.filter(({mint})=>!unavailable.get(mint,mint) && !allocated.get(mint) &&
        !soldOrPending.get(mint,mint,snapshot.treasury));
      const supply=planSupply(retirements,stock,replacementMix,extra);
      const report={opensAt,throughYear,publishedAt:now,inventorySlot:snapshot.slot,...supply};
      db.prepare('INSERT INTO intake_supply_reports VALUES(?,?,?)').run(opensAt,request,JSON.stringify(report));
      if (expansion) db.prepare('INSERT INTO intake_expansion_budgets VALUES(?,?)').run(expansion.approval,opensAt);
      const record=db.prepare('INSERT INTO intake_retirement_reviews VALUES(?,?,?)');
      for (const {mint} of outcomes) record.run(mint,opensAt,snapshot.titles.get(mint).kind);
      const earmark=db.prepare('INSERT INTO intake_stock_places VALUES(?,?)');
      for (const row of supply.rows) {
        const selected=stock.filter(s=>s.position===row.position).map(s=>s.mint).sort().slice(0,row.fromStock+row.expansionStock);
        for (const mint of selected) earmark.run(mint,opensAt);
      }
      db.exec('COMMIT');return report;
    } catch (error) {db.exec('ROLLBACK');throw error;}
  }
  function next() {
    const upcoming=db.prepare('SELECT report FROM intake_supply_reports WHERE opensAt>=? ORDER BY opensAt LIMIT 1').get(clock());
    const row=upcoming ?? db.prepare('SELECT report FROM intake_supply_reports ORDER BY opensAt DESC LIMIT 1').get();
    return row ? JSON.parse(row.report) : null;
  }
  return {publish,next};
}
