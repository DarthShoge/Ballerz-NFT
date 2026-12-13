import assert from 'node:assert/strict';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {signInMessage} from '../public/sign-in-message.js';

// Exercise the production challenge and signature path for every HTTP/browser journey.
export async function walletLogin(origin,manager=Keypair.generate()){
  const wallet=String(manager.publicKey);
  function post(path,data,cookie=''){
    return fetch(origin+'/api/auth/'+path,{method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify(data)});
  }
  const challenge=await post('challenge',{wallet});
  assert.equal(challenge.status,200);
  const {id,issued,expires}=await challenge.json();
  const signature=Buffer.from(ed25519.sign(Buffer.from(signInMessage(origin,wallet,id,issued,expires)),manager.secretKey.slice(0,32))).toString('base64');
  const signed=await post('verify',{wallet,signature},challenge.headers.get('set-cookie').split(';')[0]);
  assert.equal(signed.status,200);
  const cookie=signed.headers.get('set-cookie').split(';')[0];
  const [name,value]=cookie.split('=');
  return {wallet,cookie,
    request(url,init={}){
      assert.equal(new URL(url).origin,origin);
      return fetch(url,{...init,headers:{...init.headers,origin,cookie}});
    },
    async page(browser,options){
      const page=await browser.newPage(options);
      await page.context().addCookies([{url:origin,name,value,httpOnly:true,sameSite:'Strict'}]);
      return page;
    }
  };
}
