import {getWallets} from '/vendor/wallet-standard.js';

const {wallet,expires}=document.body.dataset;
const exit=document.getElementById('sign-out');
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('ballerz-session'):null;
let closing=false;
function hide(){document.documentElement.hidden=true;}
// A fixture can keep running while this browser is disconnected. Hide its
// private state until a fresh document request can recheck both permissions.
const reconnect=document.getElementById('fixture-reconnect');
let paused=false;
function pauseMatch(){
  if(closing || !reconnect || !new URLSearchParams(location.search).has('fixture'))return false;
  if(!paused){
    paused=true;
    for(const modal of document.querySelectorAll('dialog[open]'))modal.close();
    for(const child of document.body.children)if(child!==reconnect){
      child.hidden=true;
      child.inert=true;
    }
    document.body.classList.add('match-paused');
    reconnect.hidden=false;
    document.documentElement.hidden=false;
    reconnect.querySelector('button').focus();
  }
  return true;
}
if(reconnect){
  addEventListener('offline',pauseMatch);
  addEventListener('online',()=>{if(paused)check();});
  reconnect.querySelector('button').onclick=check;
}
async function logout(){
  if(closing)return;
  closing=true;
  hide();
  try{
    const reply=await fetch('/api/auth/logout',{method:'POST',keepalive:true});
    if(!reply.ok)throw Error();
    channel?.postMessage('logout');
    location.reload();
  }catch{
    document.body.classList.remove('match-paused');
    document.body.replaceChildren(exit);
    exit.hidden=false;
    exit.inert=false;
    exit.textContent='Sign-out failed. Retry';
    // Keep session checks paused until a deliberate sign-out retry.
    exit.onclick=()=>{closing=false;logout();};
    document.documentElement.hidden=false;
  }
}
async function check(){
  if(closing)return;
  try{
    const response=await fetch('/api/auth/session',{cache:'no-store'});
    if(response.status>=500 && pauseMatch())return;
    const current=response.ok && await response.json();
    if(closing)return;
    if(paused || current.wallet!==wallet || String(current.expires)!==expires){
      hide();location.reload();return;
    }
    document.documentElement.hidden=false;
  }catch{
    if(!closing && !pauseMatch()){hide();location.reload();}
  }
}
exit.onclick=logout;exit.disabled=false;
if(channel)channel.onmessage=()=>{hide();location.reload();};
addEventListener('pagehide',hide);
addEventListener('pageshow',event=>{if(event.persisted)check();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});
setTimeout(()=>{hide();location.reload();},Math.max(0,Number(expires)-Date.now()+250));
setInterval(check,30000);
const registry=getWallets();
function watch(...wallets){
  for(const item of wallets){
    if(item.name!=='Solflare')continue;
    if(item.accounts[0] && item.accounts[0].address!==wallet)logout();
    item.features['standard:events']?.on('change',change=>{
      if(change.accounts && change.accounts[0]?.address!==wallet)logout();
    });
  }
}
watch(...registry.get());
registry.on('register',watch);
registry.on('unregister',(...items)=>{if(items.some(item=>item.name==='Solflare'))logout();});
const injected=window.solflare?.publicKey;
if(injected && (injected.toBase58?.()??injected)!==wallet)logout();
window.solflare?.on?.('disconnect',logout);
window.solflare?.on?.('accountChanged',key=>{
  if((key?.toBase58?.()??key)!==wallet)logout();
});
