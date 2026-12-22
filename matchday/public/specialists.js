import {withBar} from './rating-bar.js';
import {signClubAction} from './club-workspace.js';
import {squadPath,trainingPath,plannerPath} from './squad-links.js';
import {reportPath} from './club-form.js';
import {quote,filters,instructions,rates} from './staff-terms.js';

const node=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const button=(text,css)=>Object.assign(node('button',text,css),{type:'button'});
const when=time=>new Date(time).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});

function link(parent,title,href){
  parent.append(Object.assign(node('a',title),{href}));
}
function showReport(parent,club,report){
  parent.append(node('p',report.text));
  for(const p of report.shortlist??[]){
    const stars=p.potentialStars?' · Technical '+p.technical+'/5 ★ · Potential '+[...new Set(p.potentialStars)].join('–')+'/5 ★':'';
    parent.append(withBar(node('p',p.name+' · '+p.age+' · '+p.role+' · '+p.cost+' BB · '+p.traits.join(', ')+stars),p.potentialStars,5));
  }
  for(const p of report.players)link(parent,p.name,squadPath(club.id,p.id));
  for(const g of report.sources??[])link(parent,g.opponent+' · '+g.score.join('–'),reportPath(club.id,g.kind,g.fixture));
  if(report.draft){
    parent.append(node('p','Draft for review · '+report.draft));
    if(report.skill)link(parent,'Review training',trainingPath(club.id,report.players[0].id));
    else if(report.players.length)link(parent,'Review roles',plannerPath(club.id,report.players[0].id));
  }
}

function careerPanel(offer){
  const c=offer.career;
  const detail=node('details','','coach-career');
  detail.append(node('summary','Club history · '+c.reputation),
    node('strong',c.specialism+' · '+c.qualification),
    node('p',c.appointments+' appointments · '+c.delivered+' reports · '+c.trained+' completed sessions'),
    node('p',c.experience+' verified weeks'+(c.next?' · next level at '+c.next:' · highest trial level')),
    node('small','One credit per completed, uncancelled week with a competitive match or a verified named session.'));
  if(c.recent.length){
    detail.append(node('p','Recent appointments'),
      node('small','Stars show the estimated squad at hiring. Results show team form during the appointment and cannot prove coaching impact.'));
    for(const row of c.recent){
      const {wins,draws,losses}=row.results;
      const item=node('div','','coach-entry');
      item.append(node('strong',when(row.at)),node('p',row.duty+' · '+row.status+' · '+
        (row.stars?'Squad '+row.stars+'/5 ★':'Squad unrated')),
        node('small',row.reports+' delivered · '+(row.session?'Session completed · ':'')+
          (wins+draws+losses?'W '+wins+' · D '+draws+' · L '+losses:'No competitive result')+
          (row.credit?' · Week credited':'')));
      detail.append(item);
    }
  }
  return detail;
}

export function specialistPanel(data,club,work){
  const market=club.specialists;
  const box=node('div','','specialist-shop');
  const browse=button('Browse specialists · '+market.available+' test BB left','solid');
  const dialog=node('dialog','','staff-directory');
  dialog.setAttribute('aria-label','Hire a specialist');
  const top=node('header'),close=button('Close','exit');
  top.append(node('h2','Hire a specialist'),close);
  close.onclick=()=>dialog.close();
  const budget=node('p',market.available+' of '+market.allowance+' test BB left · Resets '+when(market.end),'staff-balance');
  const offers=node('div','','staff-offers');
  const status=node('p');
  status.setAttribute('role','status');
  const order=node('div','','staff-order'),controls=node('div','','staff-controls');
  const summary=node('p'),approve=button('Review in wallet','solid');
  order.append(controls,summary,approve);
  order.hidden=true;
  const cap=Object.assign(node('input'),{type:'number',min:'0',max:'1000',value:String(market.cap),required:true});
  const limit=node('label','Weekly limit · 0–1,000 test BB ');
  const save=button('Sign limit','choose');
  limit.append(cap);
  const base={version:market.offers[0].terms.version,week:String(market.week)};
  function submit(control,parent,action,params){
    const note=node('p','Review in your wallet.');
    note.setAttribute('role','status');parent.append(note);control.disabled=true;
    signClubAction(data,club,action,params).then(()=>location.reload()).catch(e=>{
      note.textContent=e.message+' ';
      link(note,'Reload Staff Room',location.href);
      note.lastChild.onclick=e=>{e.preventDefault();location.reload();};
    });
  }
  save.onclick=()=>{if(cap.reportValidity())submit(save,limit,'squadStaffCap',{...base,cap:cap.value});};
  dialog.append(top,budget,limit,save,node('p','One contract per specialist per game week (24 hours). A weekly bundle saves 10% on two reports. Season comparison only, 52 days at 20% off. No real funds or automatic renewals.'),offers,order,status);
  browse.onclick=()=>dialog.showModal();
  const reports=market.offers.filter(o=>o.report);
  if(market.paused)box.append(node('p','New staff spending is paused. Check payroll and pending payments.'));
  if(market.spent || market.archive.length){
    box.append(node('h3','Weekly staff statement'),node('p',market.completed+' reports · '+market.spent+
      ' test BB spent · '+market.reserved+' held · '+market.available+' left · ends '+when(market.end)));
    const s=market.service;
    box.append(node('small',s.contracts+' contracts · '+s.completed+' of '+s.requested+' reports delivered · '+
      s.averageFee+' test BB per delivery · '+s.released+' released · '+s.modelCalls+' model calls'));
  }
  if(work?.staffWait)box.append(node('p','First team coach · '+work.staffWait));
  for(const row of work?.report??[])if(row.specialist && row.week===market.week){
    link(box,row.name+' · '+row.skill+' · '+row.status+' · '+row.note,trainingPath(club.id,row.trainingId??row.playerId));
  }
  if(club.squad.sheet && !club.squad.sheet.receipt && !club.squad.sheet.result)
    box.append(node('p','Confirm your team sheet by '+when(club.squad.sheet.deadline)+'. Staff cannot sign it.'));
  for(const offer of reports){
    const detail=node('details');
    const c=offer.contract;
    detail.append(node('summary',offer.role+' · '+offer.name+' · '+offer.status));
    showReport(detail,club,offer.report);
    detail.append(node('small',c.duty+' · '+c.fee+' test BB · '+when(offer.delivered)+' · receipt '+c.id.slice(0,10)));
    if(offer.followup){
      detail.append(node('h4','Follow-up · '+when(c.updated)+' · '+c.fee+' test BB'));
      showReport(detail,club,offer.followup);
    }
    function action(operation,label){
      const b=button(label,'choose');
      b.onclick=()=>submit(b,detail,'squadStaffChange',{...base,ref:c.id,operation});
      detail.append(b);return b;
    }
    if(c.reserved){
      box.append(node('p',offer.name+' · collect between '+when(c.due)+' and '+when(market.end)+
        ' or '+c.reserved+' test BB will be released.'));
      const collect=action('collect','Collect follow-up · '+c.reserved+' test BB');
      collect.disabled=data.now<c.due || market.paused;
      if(collect.disabled && !market.paused)setTimeout(()=>{
        if(!box.isConnected)return;
        collect.disabled=false;
        const alert=node('p',offer.name+' · follow-up ready. Collect before '+when(market.end)+'.');
        alert.setAttribute('role','status');box.prepend(alert);
      },c.due-data.now);
    }else if(c.cancelled){
      detail.append(node('small','Cancelled '+when(c.cancelled)+' · '+(c.maximum-c.fee*(offer.followup?2:1))+' test BB released'));
    }
    if(!c.cancelled && (c.reserved||c.duty==='delegate'||c.scouting))
      action('cancel',c.scouting&&!c.reserved?'End scouting · no refund':'Cancel remaining work · release '+c.reserved+' test BB');
    box.append(detail);
  }
  if(market.archive.length){
    const log=node('details');
    log.append(node('summary','Earlier receipts'));
    for(const entry of market.archive)log.append(node('p',entry.id+' · '+when(entry.at)+' · '+entry.earned+
      ' test BB paid · '+entry.released+' released · '+entry.ref.slice(0,10)));
    box.append(log);
  }
  box.append(browse,dialog);
  const choices=[];
  let terms;
  for(const offer of market.offers){
    const card=node('article'),available=offer.status==='Available';
    const choose=button(available?'Select · '+offer.fee+' test BB':offer.status+' · '+offer.fee+' test BB','choose');
    choose.disabled=!available;
    choose.setAttribute('aria-pressed','false');
    choose.setAttribute('aria-label',offer.name+' · '+choose.textContent);
    choices.push(choose);
    card.append(node('small',offer.role),node('h3',offer.name),node('p',offer.job),
      node('span',offer.style+' · '+offer.shape+' · '+offer.risk+' risk'),node('span',offer.evidence),
      node('span',rates(offer.fee).week+' weekly · '+rates(offer.fee).season+' season estimate'),careerPanel(offer),choose);
    if(offer.packages)choose.before(node('p',offer.career.qualification+' · '+offer.terms.coverage+' scouting included. '+
      'Qualified at 3 verified weeks includes good scouting. Senior at 8 unlocks the optional generational bot.'));
    choose.onclick=()=>{
      for(const option of choices)option.setAttribute('aria-pressed',String(option===choose));
      const values={...instructions,...(offer.packages && {coverage:offer.terms.coverage})};
      function update(){
        terms=quote(offer,values);
        const left=market.available-Number(terms.maximum);
        const target=market.targets.find(p=>p.id===values.player);
        const invalid=values.duty==='delegate'&&!target;
        approve.disabled=invalid||left<0;
        summary.textContent=offer.name+' · '+offer.job+' · '+values.duty+' · maximum '+terms.maximum+' test BB. '+
          (values.term==='week'?'Half now, half on collection midway through the remaining week. ':'One report now. ')+
          (values.duty==='delegate'?(invalid?'Choose a player. ':'One '+values.skill+' session for '+target.name+
            ' if eligible. Fee covers the report even if training is blocked. '):'No automatic action. ')+
          (left<0?'Over budget. ':left+' test BB remaining. ')+'Expires '+when(market.end)+'.';
        if(offer.packages)summary.textContent+=' '+terms.qualification+' · '+terms.coverage+' scouting for the shortlist and squad through this game week. '+
          (terms.coverage==='generational'?'The bot reveals exact current skills of free players to authorised club readers. ':
            'Example for a free player with skill 47 — free assistant 40–60, mid 45–55, good 45–50. Developing players have wider ranges. Matches and private sessions narrow them. ')+
          'Potential remains an estimate.';
      }
      function configure(){
        controls.replaceChildren();
        function field(key,title,items=filters[key]){
          const label=node('label',title),select=node('select');
          select.setAttribute('aria-label',title);
          for(const item of items){
            const [value,text]=Array.isArray(item)?item:[item,item];
            select.add(new Option(text,value));
          }
          select.value=values[key];
          select.onchange=()=>{
            values[key]=select.value;
            if(key==='term' && offer.packages)configure();
            if(key==='player'){values.skill='passing';configure();}
            update();
          };
          label.append(select);controls.append(label);
        }
        field('term','Duration',[['job','One report'],['week','Rest of week · two reports']]);
        field('duty','Permission',offer.id==='patel'?['advise','prepare','delegate']:['advise','prepare']);
        if(offer.id==='diallo'){
          field('coverage','Scouting quality',offer.packages.map(({coverage,fee})=>
            [coverage,(coverage==='generational'?'Generational bot · exact skills':coverage)+' · '+rates(fee)[values.term]+' test BB']));
          field('position','Position');field('role','Role');field('age','Maximum age');field('budget','Maximum BB');field('trait','Trait');
        }
        if(offer.id==='patel'){
          field('player','Player',[['','Suggest a midfielder'],...market.targets.map(p=>[p.id,p.name])]);
          const target=market.targets.find(p=>p.id===values.player);
          if(target)field('skill','Focus',target.skills);
          field('minutes','Max minutes in last 3 matches');field('rest','Rest day (0 for none)');
        }
      }
      configure();update();
      order.hidden=false;
      controls.querySelector('select').focus();
    };
    offers.append(card);
  }
  approve.onclick=async()=>{
    if(!terms||approve.disabled)return;
    for(const select of controls.querySelectorAll('select'))select.disabled=true;
    save.disabled=true;
    for(const option of choices)option.disabled=true;
    approve.disabled=true;
    close.disabled=true;
    dialog.oncancel=e=>e.preventDefault();
    status.textContent='Check the specialist and fee in your club wallet.';
    try{
      await signClubAction(data,club,'squadSpecialist',terms);
      location.reload();
    }catch(e){
      const reload=node('a','Reload Staff Room');
      reload.href=location.href;
      reload.onclick=event=>{event.preventDefault();location.reload();};
      close.disabled=false;
      dialog.oncancel=null;
      status.replaceChildren(e.message+' ',reload);
      status.scrollIntoView({block:'nearest'});
    }
  };
  return box;
}
