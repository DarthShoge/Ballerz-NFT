import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {developmentAbility} from '../src/development-ability.js';
import {officePlayers} from '../src/office-players.js';
import {matchPlayer} from '../src/squad-cover.js';
import {clubStock,stock} from '../src/starter-stock.js';

function setup(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE sporting_players(mint TEXT);
    CREATE TABLE starter_titles(mint TEXT,player TEXT);
    CREATE TABLE career_year_ends(mint TEXT,retired INTEGER);
    CREATE TABLE prospect_issues(mint TEXT,slot TEXT);`);
  return {db,read:officePlayers(db)};
}
test('paid squad identity requires delivery and stops at retirement or sporting registration',t=>{
  const {db,read}=setup(t);
  const player={...stock().squads[0][0],mint:'paid'};
  const view=()=>read({roster:[player],absence:{}},100);
  db.prepare("INSERT INTO starter_titles VALUES('different',?)").run(player.id);
  assert.equal(view().absence[player.id],'Delivery pending');
  db.exec("UPDATE starter_titles SET mint='paid'");
  assert.equal(view().roster[0].trainingId,'paid');
  db.exec("INSERT INTO prospect_issues VALUES('paid',NULL)");
  assert.equal(view().absence[player.id],'Awaiting registration');
  db.exec("UPDATE prospect_issues SET slot='verified'; INSERT INTO sporting_players VALUES('paid')");
  assert.equal(view().absence[player.id],'Moved to sporting register');
  assert.equal(view().roster[0].trainingId,undefined);
  db.exec("INSERT INTO career_year_ends VALUES('paid',1)");
  assert.equal(view().absence[player.id],'Retired');
});
test('match attributes use settled, whole skill gains through the specified cutoff, once',t=>{
  const {db,read}=setup(t),development=developmentAbility(db);
  const p=clubStock('local')[0],team={roster:[p],absence:{}};
  const mint=p.id;
  db.prepare("INSERT INTO wage_mint_assessments VALUES(?,200,'seed',1)").run(mint);
  const at=time=>read(team,time).roster[0];
  const passing=time=>matchPlayer(at(time),0).attributes.passing;
  const base=passing(1);
  const settle=(time,beforeMilli,afterMilli)=>{
    const id='event'+time,skill='passing';
    development.settle({id,mint,skill,status:'reserved'},{mint,session:id,weight:100,
      beforeAbility:200,ability:200,skillChange:{skill,beforeMilli,afterMilli}},100,time);
  };
  settle(10,5000,5999);settle(20,5999,6000);settle(20,5999,6000);
  assert.equal(passing(9),base);
  assert.equal(at(19).skillGains.passing,999);
  assert.equal(passing(19),base);
  assert.equal(passing(20),base+1);
  settle(30,6000,20000);
  assert.equal(passing(30),20);
  assert.equal(passing(20),base+1);
});
