import assert from 'node:assert/strict';
import test from 'node:test';
import {bookingPreview,progress,reportLine} from '../public/training-review.js';

const starter={name:'Reid',remaining:2,ability:200},backup={name:'Omar',remaining:1};
const booking={primary:starter,backup,skill:'firstTouch',other:'passing',repeat:true,team:{available:4}};
test('show conditional session weights, both skills, limits and repeat term before requesting a signature',()=>{
  const view=bookingPreview(booking);
  assert.equal(view.block,'');
  assert.match(view.preview.join(' '),/Reid · First touch · 100%.*Omar · Passing · 50% if the earlier session completes.*Repeat.*3 of 6.*1 of 2/);
  assert.equal(booking.team.available,4);
  assert.equal(starter.remaining,2);
  const absent=bookingPreview({...booking,primary:{...starter,absence:'injury'},backup:null,repeat:false});
  assert.match(absent.preview.join(' '),/No backup.*This week only.*Will skip/);
  for(const override of [{primary:{...starter,remaining:0}},{team:{available:0}},{primary:{...starter,absence:'Transfer pending'}}])
    assert.ok(bookingPreview({...booking,...override}).block);
});
test('past and current runs distinguish reassignment, skipped work and missing measurements',()=>{
  const event={name:'Omar',plannedName:'Reid',skill:'passing',plannedSkill:'firstTouch',weight:50,status:'completed',
    gain:60,skillGain:60,drafted:true,backupUsed:true,note:'injury · backup Omar'};
  const report=reportLine(event);
  assert.equal(report.title,'Omar · Passing');
  assert.match(report.details.join(' '),/Reid · First touch \(injury\).*50%.*Passing \+0\.300 \/ 100.*Ability \+0\.060/);
  assert.match(reportLine({...event,drafted:false}).details.at(-1),/0\.060 \/ 20/);
  assert.match(reportLine({...event,gain:null}).details.at(-1),/Waiting/);
  assert.deepEqual(reportLine({...event,status:'skipped',note:'Weekly allowance full'}).details,['Weekly allowance full']);
  const team={plans:[booking],report:['completed','skipped','released','cancelled','reserved'].map(status=>({week:4,status}))};
  team.report.push({status:'completed',week:3});
  assert.deepEqual(progress(team,4),['1 completed','1 reserved','3 unused','1 repeating']);
});
