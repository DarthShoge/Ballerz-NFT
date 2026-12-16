import {randomBytes} from 'node:crypto';
import {signInMessage} from '../public/sign-in-message.js';
import bs58 from 'bs58';
import {ed25519} from '@noble/curves/ed25519';

const nonce=()=>randomBytes(32).toString('hex');
const lifetime=3600, challengeSeconds=120;

export function walletAccess(clock=Date.now,version=()=>0,manager){
  const challenges=new Map(),sessions=new Map();
  function prune(map,now){
    for(const [key,item] of map){
      if(item.expires>now)break;
      map.delete(key);
    }
  }
  function inspect(req,port){
    const host=req.headers.host;
    if(!['localhost:'+port,'127.0.0.1:'+port].includes(host))return null;
    const origin='http://'+host;
    if((req.headers.origin!==undefined || !['GET','HEAD'].includes(req.method)) && req.headers.origin!==origin)return null;
    if(req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site']) &&
      !(req.method==='GET' && req.headers['sec-fetch-mode']==='navigate'))return null;
    const now=clock();
    prune(challenges,now);prune(sessions,now);
    const name='ballerz_'+port;
    function read(key){
      const parts=(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(key+'='));
      return parts.length===1?parts[0].slice(key.length+1):undefined;
    }
    const token=read(name),current=sessions.get(token);
    const session=current?.origin===origin && current.expires>now && current.epoch===version(current.wallet)?current:null;
    const pending=name+'_challenge',ticket=read(pending);
    function auth(path,body){
      const deny=(status=401)=>Response.json({error:'Sign in with your Ballerz wallet.'},{status});
      const cookie=(key,value,seconds)=>key+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+seconds;
      if(path==='/api/auth/session' && req.method==='GET')
        return session?Response.json({wallet:session.wallet,expires:session.expires}):deny();
      if(req.method!=='POST')return deny(405);
      if(path==='/api/auth/logout'){
        if(session)sessions.delete(token);
        challenges.delete(ticket);
        return Response.json({ok:true},{headers:{'Set-Cookie':cookie(name,'',0)}});
      }
      if(req.headers['content-type']?.split(';')[0]!=='application/json')return deny(415);
      try{
        const data=JSON.parse(body);
        if(path==='/api/auth/challenge'){
          const wallet=data.wallet;
          if(manager && wallet!==manager)return deny(403);
          if(typeof wallet!=='string' || wallet.length<32 || wallet.length>44)return deny(400);
          const key=bs58.decode(wallet);
          if(key.length!==32 || ed25519.ExtendedPoint.fromHex(key,false).isSmallOrder())return deny(400);
          challenges.delete(ticket);
          if(challenges.size>=512)return deny(429);
          const id=nonce(),handle=nonce(),issued=clock(),expires=issued+challengeSeconds*1000;
          const message=signInMessage(origin,wallet,id,issued,expires);
          challenges.set(handle,{origin,wallet,key,message,expires,epoch:version(wallet)});
          return Response.json({id,issued,expires},{headers:{'Set-Cookie':cookie(pending,handle,challengeSeconds)}});
        }
        if(path!=='/api/auth/verify')return deny(404);
        const challenge=challenges.get(ticket);
        challenges.delete(ticket);
        if(!challenge || challenge.epoch!==version(challenge.wallet) || challenge.origin!==origin || challenge.expires<=clock() ||
           data.wallet!==challenge.wallet || typeof data.signature!=='string')return deny();
        const sig=Buffer.from(data.signature,'base64');
        if(sig.length!==64 || sig.toString('base64')!==data.signature ||
           !ed25519.verify(sig,Buffer.from(challenge.message),challenge.key,{zip215:false}))return deny();
        if(sessions.size>=2048 && !session)return deny(429);
        if(session)sessions.delete(token);
        const fresh=nonce(),expires=clock()+lifetime*1000;
        sessions.set(fresh,{origin,wallet:data.wallet,expires,epoch:challenge.epoch});
        return Response.json({wallet:data.wallet,expires},{headers:{'Set-Cookie':cookie(name,fresh,lifetime)}});
      }catch{return deny(400);}
    }
    return {session,auth};
  }
  return {inspect};
}
