import {squadPath,plannerPath,marketPath,matchesPath} from './squad-links.js';
import {destination} from './manager-context.js';

// Only build shortcuts after an authenticated office read. These URLs select
// a club, never a wallet or permission. The destination checks access again.
export function clubNavigation(nav,club,current){
  nav.hidden=true;
  nav.replaceChildren();
  if(!club?.squad?.active || club.frozen || !['owner','manager'].includes(club.role))return;
  nav.className='team-nav';
  nav.setAttribute('aria-label',club.name+' team management');
  for(const [name,path] of [['First team',squadPath],['Role planner',plannerPath],
    ['Transfer market',marketPath],['Matches',matchesPath]]){
    const here=current===path;
    const item=document.createElement(here?'span':'a');
    if(here)item.setAttribute('aria-current','page');
    else item.href=path(club.id);
    item.textContent=name;
    nav.append(item);
  }
  nav.hidden=false;
  // On single-club screens the masthead should open the same office.
  if(current){
    const office=document.querySelector('.club-nav a[href^="/club.html"]');
    if(office)office.href=destination(club);
  }
}
