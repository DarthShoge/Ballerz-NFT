import {preference} from './manager-context.js';
import {linkedSquad} from './squad-links.js';
import {readOffice} from './player-ratings.js';
import {clubMessage} from './club-message.js';
import {connectLoanWallet} from './loan-wallet.js';

export async function workspace(){
  const wallet=document.body.dataset.wallet;
  const selection=preference(wallet);
  const params=new URLSearchParams(location.hash.slice(1));
  if(['club','player'].some(k=>params.getAll(k).length>1))throw Error('Choose a single club and player.');
  const res=await fetch('/api/office',{cache:'no-store'});
  if(res.status===401)location.reload();
  if(!res.ok)throw Error('Club office unavailable. Refresh to try again.');
  const data=readOffice(await res.json());
  if(data.wallet!==wallet){location.reload();throw Error('Sign in again.');}
  const found=linkedSquad(data,params,selection.read());
  if(!found || (params.has('player') && !found.player)){
    throw Error('This club or player is unavailable. Return to Manager home to choose a current squad.');
  }
  if(!found.club.squad.active)throw Error('Activate your first squad in Club office before continuing.');
  selection.set(found.club.id);
  return {data,club:found.club,player:params.has('player')?found.player:null};
}

// Sign only a single office action. A missing response must never trigger a repost.
export async function signClubAction(data,club,action,params){
  const {address,sign}=await connectLoanWallet();
  if(address!==data.wallet)throw Error('Sign in with your club wallet.');
  const nonce=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
  const order={origin:location.origin,wallet:address,epoch:data.epoch,action,id:club.id,rev:club.rev,
    params,nonce,expires:Date.now()+90000};
  const signature=btoa(String.fromCharCode(...await sign(new TextEncoder().encode(clubMessage(order)))));
  let response;
  try{
    response=await fetch('/api/office',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({order,signature})});
    if(response.status===401)location.reload();
    if(response.status>=500)throw Error();
    const reply=await response.json();
    if(response.ok && reply.ok===true)return;
    if(!response.ok && reply.error)throw new Rejected(reply.error);
  }catch(e){if(e instanceof Rejected)throw e;}
  throw new Unconfirmed('The response was lost. Reload club status before signing again.');
}
export class Unconfirmed extends Error{}
class Rejected extends Error{}

export async function startFriendly(clubId){
  const res=await fetch('/api/fixtures',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({clubId,opponent:'computer'})});
  if(!res.ok)throw Error('Check club access before starting a friendly.');
  location.assign('/?fixture='+encodeURIComponent((await res.json()).id)+'&club=1');
}
