import {connectLoanWallet} from './loan-wallet.js';
import {signInMessage} from './sign-in-message.js';

const button=document.querySelector('#connect'),status=document.querySelector('#status'),copy=document.querySelector('#copy');
async function post(path,body){
  const response=await fetch('/api/auth/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok)throw Error('Sign-in failed.');
  return response.json();
}
copy.onclick=async()=>{
  try{await navigator.clipboard.writeText(location.href);copy.textContent='Link copied';}
  catch{copy.textContent='Copy the address from the browser bar';}
};
button.onclick=async()=>{
  button.disabled=true;copy.hidden=true;
  status.textContent='Waiting for Solflare…';
  let started=false,changed=false,unwatch;
  try{
    const account=await connectLoanWallet();
    started=true;
    unwatch=account.watch(()=>{changed=true;});
    const wallet=account.address;
    const {id,issued,expires}=await post('challenge',{wallet});
    if(changed || !/^[0-9a-f]{64}$/.test(id) || expires-issued!==120000)throw Error();
    status.textContent='Review the sign-in message in Solflare.';
    const message=signInMessage(location.origin,wallet,id,issued,expires);
    const bytes=await account.sign(new TextEncoder().encode(message));
    if(changed)throw Error();
    const result=await post('verify',{wallet,signature:btoa(String.fromCharCode(...bytes))});
    if(changed || result.wallet!==wallet){await post('logout',{});throw Error();}
    const session=await fetch('/api/auth/session');
    if(!session.ok || (await session.json()).wallet!==wallet || changed){
      await post('logout',{});throw Error();
    }
    status.textContent='Signed in. Opening Ballerz…';
    if(location.pathname==='/sign-in.html')location.replace('/');
    else location.reload();
  }catch{
    status.textContent=started?'Sign-in was cancelled or expired. Check your account and try again.':
      'Open this link in your Ballerz Chrome profile. Unlock Solflare, select Devnet and approve the connection.';
    copy.hidden=started;
    button.disabled=false;
  }finally{unwatch?.();}
};
button.disabled=false;
