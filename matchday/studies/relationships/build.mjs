// Render sample outcomes at build time. No browser script, RPC connection or live records.
import {pathToFileURL} from 'node:url';
import {meetings,pairStudy,promiseStudy,talkStudy} from './scenarios.mjs';
import {independentReports,pairedReports,selectiveReports} from './exposure.mjs';

const profiles=[
  ['Sol Vale','Youth prospect','Other players','Minutes with the first team',
    'Week 17 · Asked which matches might count towards his regular role promise.',
    'Review eligible minutes privately. An encouraging talk cannot add any.'],
  ['Ari Cole','Captain','Team leader','A clear succession plan',
    'Week 19 · Offered to explain a change of captain to the squad.',
    'Discuss responsibilities. A new captain can see an open team issue without seeing who reported it.'],
  ['Ben Cole','Reserve keeper','Influential','A route to starts',
    'Week 20 · Asked how cup selection works after six games on the bench.',
    'Review each eligible fixture. Clean sheets and squad membership alone cannot meet a minutes promise.'],
  ['Leo Reed','Returning forward','Highly influential','Playing for a familiar manager',
    'Week 21 · Recognised the manager who gave him his debut.',
    'Discuss a return after normal eligibility checks. Past trust creates no registration, transfer or renewal right.']
];
const clean=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const tag=s=>'<span class="tag">'+clean(s)+'</span>';
const cards=(items,view)=>'<div class="cards">'+items.map((item,i)=>'<article>'+view(item,i)+'</article>').join('')+'</div>';
const panel=(label,body,open=false)=>'<details'+(open?' open':'')+'><summary>'+clean(label)+'</summary>'+body+'</details>';
const statement='Harbour Vale completed the fixture. The next league selection has not been announced.';

// The public handout is built independently from fixed released copy only.
// A private study and a public handout must never share a generated document.
function layout(title,body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${clean(title)} · Ballerz</title><style>
*{box-sizing:border-box}body{margin:0;background:#f7f6ed;color:#132e24;font:17px/1.55 system-ui,sans-serif}
header{background:#103329;color:#fff;border-bottom:4px solid #d3f879;padding:16px max(5vw,calc((100% - 1080px)/2));font-size:14px}
header b{font:italic 900 28px Georgia;color:#ebffb3;margin-right:16px}
main{width:min(90%,1080px);margin:40px auto}h1,h2,h3{font-family:Georgia,serif;line-height:1.1;margin:.45em 0}
h1{font-size:clamp(37px,7vw,76px);letter-spacing:-.04em}h2{font-size:30px}h3{font-size:23px}
p{margin:10px 0;max-width:72ch}details{padding:15px 0;border-top:2px solid #16342c;margin-top:20px}
summary{cursor:pointer;font:700 clamp(21px,3vw,32px)/1.25 Georgia;padding:10px 0}
summary:focus-visible{outline:3px solid #126433;outline-offset:3px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,390px),1fr));gap:15px;margin:15px 0}
article{background:#fffef8;border:1px solid #b3c4b7;padding:22px}
.tag{display:inline-block;background:#e2efc1;font-size:13px;font-weight:700;border-radius:4px;padding:3px 9px;margin-bottom:6px}
small,footer{display:block;color:#415b50;font-size:15px}footer{margin:32px 0;border-top:1px solid;padding-top:12px}
aside{padding:14px;border-left:4px solid #508123;background:#edf2df;margin:14px 0}
</style></head><body><header><b>Ballerz.</b> Harbour Vale FC</header><main><h1>${clean(title)}</h1>${body}
<footer>Design study · Fictional records · No game state changes</footer></main></body></html>`;
}

export function publicHandout(){
  return layout('Club update','<p>'+clean(statement)+'</p><small>Source · Released fixture record</small>');
}

function talkPanel(choice,label) {
  const room=talkStudy();
  const result=room.speak('kim','interval',choice);
  return panel(label,cards(profiles,([name],i)=>'<h3>'+clean(name)+'</h3><p>'+clean(result.reactions[i])+'</p>'));
}
function evidencePanel() {
  const fixtures=minutes=>Array.from({length:6},()=>({kind:'played',minutes}));
  const first=fixtures(59),failed=[...first,...fixtures(0)],recovered=[...first,...fixtures(60)];
  const review=promiseStudy('regular',first);
  const examples=[
    ['A real opportunity',recovered,{}],
    ['Another loan without minutes',failed,{connected:true}],
    ['Only 71 hours of notice',failed,{noticeHours:71}]
  ];
  return '<p>Sol’s first six eligible fixtures produced '+review.windows[0].credit+' of '+review.target+
    ' promised minutes. He has six eligible fixtures to recover. A change of manager cannot clear the obligation.</p>'+
    cards(examples,([name,records,options])=>{
      const outcome=promiseStudy('regular',records,options);
      return tag(outcome.stage)+'<h3>'+clean(name)+'</h3><p>Remedy window · '+outcome.windows[1].credit+' of '+outcome.target+
        ' minutes.</p><p>'+(outcome.immediateClaim===false?'A connected club cannot reclaim the player immediately after refusal.':
          outcome.misses===0?'The remedy was met. The consecutive miss count is clear.':'Do not infer a refusal from this short notice.')+'</p>';
    })+'<aside>Refusal requires two consecutive misses, a full 72 real hours of notice and confirmed evidence at expiry. The current term continues until expiry.</aside>';
}
function groupPanel(){
  const report=(player,at)=>({player,at,topic:'minutes',club:'vale',verified:true});
  const first=report('sol',1);
  const cases=[['One repeated report',first],['Two different issues',{...report('ben',5),topic:'workload'}],
    ['Same issue at fixture six',report('ben',6)],['Same issue at fixture seven',report('ben',7)]];
  return cards(cases,([label,other])=>{
    const matches=meetings('vale','minutes',7,[first,other]);
    return '<h3>'+clean(label)+'</h3><p>'+(matches.length?'Captain may request one meeting · Playing time · Fixture '+matches[0].at:
      'No team meeting. Handle concerns privately.')+'</p>';
  })+'<p>Leadership is specific to this squad. When the captain leaves, a successor receives the open topic only. No meeting resolves an individual promise.</p>';
}
function opportunityPanel(){
  const percent=x=>(100*x).toFixed(1)+'%';
  const estimates=[3,6,18].map(n=>[n+' independent observations',independentReports(n,0.65,3)]);
  estimates.push(['Three pairs with a weaker second source',pairedReports(0.65,0.5,0)]);
  return '<p>Imagine two players with the same chance of a favourable report. One plays three times and the other plays eighteen. Should one be more likely to improve simply because more people observed them?</p>'+
    '<p>This study assumes a 65% chance of a favourable report and one point per three net signals. The weaker second source is a coin flip. These figures describe hypothetical groups, never an individual player.</p>'+
    cards(estimates,([label,row])=>tag(label)+'<h3>'+percent(row.gain)+' chance of a gain</h3>'+
      '<p>'+percent(row.flat)+' unchanged · '+percent(row.loss)+' chance of a loss</p>')+
    '<aside>At even odds, six independent reports produce a two-point change '+percent(pairedReports(0.5,0.5,0).two)+
      ' of the time. When each second report merely repeats its partner, this rises to '+percent(pairedReports(0.5,0.5,1).two)+
      '. Would the two reports be independent in a real club?</aside>'+
    '<h3>Who picks the evidence?</h3><p>At even odds, six reports fixed in advance give a '+percent(independentReports(6,0.5,3).gain)+
      ' chance of a gain. Keeping only the best six after seeing all eighteen raises that to '+percent(selectiveReports(0.5).gain)+'.</p>'+
    '<p>Try two planned observations in each six-fixture window. Treat missing evidence as an incomplete review. No player is changed by this example.</p>';
}
export function render(){
  return layout('Inside the dressing room',tag('Private manager rehearsal')+
    '<p>Four players face a difficult week in an alternative season. Choose how to speak to them, then check which commitments survive a loan, transfer or change of manager.</p>'+
    panel('01 · Who needs a conversation?',cards(profiles,([name,role,standing,preference,note,action])=>
      tag(role)+'<h2>'+clean(name)+'</h2><small>'+clean(standing)+'</small><h3>'+clean(preference)+'</h3><p>'+clean(note)+'</p><aside>'+clean(action)+'</aside>'),true)+
    panel('02 · Try a half-time talk','<p>Compare three alternative scenarios for the same fixture. Reactions are illustrative. No effect on score, time, pay or promises.</p>'+
      talkPanel('encourage','Encourage the team')+talkPanel('challenge','Ask for more')+talkPanel('skip','Skip the talk'))+
    panel('03 · Review a missed promise',evidencePanel())+
    panel('04 · Is it time for the captain to step in?',groupPanel())+
    panel('05 · Compare a reunion with a new appointment',cards(['kim','sam'],(manager,i)=>{
      const pair=pairStudy('leo',manager);
      return tag(pair.trust)+'<h3>'+(i?'New manager':'Manager who gave Leo his debut')+'</h3><p>'+clean(pair.reason)+'</p>';
    })+'<p>Neither appointment imports a former club’s private records. Club commitments continue independently of personal trust.</p>')+
    panel('06 · Respond to a press question','<p>“Which players went to the captain?”</p><aside>Withhold individual concerns, relationships and all private observations. A press officer can prepare a factual draft for the editor.</aside><p>'+clean(statement)+'</p>')+
    panel('07 · Does playing more skew a review?',opportunityPanel()));
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [audience,...extra]=process.argv.slice(2);
  if(extra.length || !['--private','--public'].includes(audience)){
    console.error('Choose exactly one audience, --private or --public.');
    process.exitCode=2;
  }else process.stdout.write(audience==='--public'?publicHandout():render());
}
