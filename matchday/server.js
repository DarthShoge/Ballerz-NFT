import {trainingApi} from './src/weekly-training.js';
import {officeApi} from './src/club-office.js';
import http from 'node:http';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname, join, relative } from 'node:path';
import { fixtureApi, playDueFixtures } from './src/fixtures.js';
import { openStore } from './src/local-store.js';
import { createRequire } from 'node:module';
import { Connection, Keypair } from '@solana/web3.js';
import { listingApi, openListingDesk } from './src/manager-listings.js';
import { loanApi, openLoanDesk } from './src/loan-desk.js';
import { buyerReviewApi } from './src/buyer-review.js';
import { walletAccess } from './src/wallet-access.js';
import { readDemoKey } from './scripts/devnet-demo-key.mjs';
import {coastRecovery} from './src/coast-recovery.js';

const configuredEpoch = process.env.WORLD_START_UTC;
const configuredStart = configuredEpoch === undefined ? null : Date.parse(configuredEpoch);
if (configuredEpoch !== undefined && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(configuredEpoch) || !Number.isFinite(configuredStart))) {
  throw new Error('WORLD_START_UTC must be an ISO date and time in UTC, ending in Z.');
}
const dataDir = new URL('./data/', import.meta.url);
mkdirSync(dataDir, {recursive:true});
const divisionDir=process.env.BALLERZ_DIVISION_DIR;
const divisionWallet=process.env.BALLERZ_DIVISION_MANAGER;
if(divisionDir || divisionWallet){
  if(!divisionDir || !divisionWallet || process.env.FIXTURE_DB || process.env.BALLERZ_LOAN_OPERATOR ||
    process.env.BALLERZ_LISTING_SPONSOR || (process.env.HOST || '127.0.0.1')!=='127.0.0.1')
    throw Error('Use an isolated loopback division with a dedicated directory and manager.');
}
const recruitment=process.env.BALLERZ_COAST_RECRUITMENT==='1';
if(recruitment && !divisionDir)throw Error('Recruitment requires an isolated Coast League.');
const fixtureFile = divisionDir?join(divisionDir,recruitment?'recruitment.sqlite':'division.sqlite'):
  process.env.FIXTURE_DB || fileURLToPath(new URL('fixtures.sqlite', dataDir));
const db = openStore(fixtureFile);
const divisionPayer=divisionDir && readDemoKey(divisionDir,'payer');
const recovery=recruitment && coastRecovery(divisionDir,divisionWallet,divisionPayer.publicKey.toBase58());
const division=divisionDir && db.division({wallet:divisionWallet,recruitment,payer:divisionPayer,
  recoveryStatus:recovery?recovery.status:null,
  rpc:new Connection('https://api.devnet.solana.com',{commitment:'finalized',disableRetryOnRateLimit:true})});
if(division){
  if(recovery){
    await recovery.tick();
    setInterval(()=>recovery.tick(),30000).unref();
  }
  const publish=()=>division.publish().catch(()=>console.warn('Division receipt pending. Will reconcile on Devnet.'));
  publish();
  setInterval(publish,10000).unref();
}
const loanDesk = process.env.BALLERZ_LOAN_OPERATOR ? openLoanDesk(process.env.BALLERZ_LOAN_OPERATOR,fixtureFile) : null;
const sponsorFile = process.env.BALLERZ_LISTING_SPONSOR;
let listingDesk;
function getListingDesk() {
  if (!sponsorFile) return null;
  listingDesk ??= Promise.resolve().then(() => openListingDesk(
    new Connection(process.env.BALLERZ_DEVNET_RPC || 'https://api.devnet.solana.com','finalized'),
    Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(sponsorFile,'utf8')))),
    process.env.BALLERZ_LISTING_DB || fileURLToPath(new URL('listings.sqlite',dataDir)), undefined,
    Number(process.env.BALLERZ_LISTING_REQUEST_LIMIT ?? 12),
    process.env.BALLERZ_LISTING_BUDGET_LAMPORTS===undefined ? undefined : Number(process.env.BALLERZ_LISTING_BUDGET_LAMPORTS)
  )).catch(() => { listingDesk=undefined; return null; });
  return listingDesk;
}
const worldStart = db.worldStart(configuredStart);
if (worldStart!==null) {
  const settleCareers=()=>{
    if (Date.now()<worldStart) return;
    try { db.careers.settleDue(); }
    catch (error) { console.error('Retirement pilot settlement failed:',error.message); }
  };
  settleCareers();
  setInterval(settleCareers,60000).unref();
}
if (loanDesk && worldStart!==null) {
  const wages=loanDesk.wageObservations();
  function captureWeeklyAbility() {
    if (Date.now()<worldStart) return;
    try {
      const {missing}=wages.captureDue();
      if (missing) console.warn('Weekly ability capture is waiting for verified ability for %d registered players.',missing);
    } catch (error) { console.error('Weekly ability capture failed:',error.message); }
  }
  captureWeeklyAbility();
  setInterval(captureWeeklyAbility,60000).unref();
}
if(loanDesk)db.training.useMarket(loanDesk.training.trainingPool);
function runTraining(){
  try{db.training.tick();}
  catch{console.error('Weekly training rolled back. Will retry on the next tick.');}
}
runTraining();
setInterval(runTraining,15000).unref();
const playtest = process.env.BALLERZ_PLAYTEST_CONTROLS === '1';
const publicDir = new URL('./public/', import.meta.url);
const types = { '.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.png':'image/png', '.webp':'image/webp' };
const assets = new Map(readdirSync(publicDir, {recursive:true, withFileTypes:true}).filter(x => x.isFile()).map(entry => {
  const path = fileURLToPath(publicDir);
  const file = join(entry.parentPath, entry.name);
  const url = '/' + relative(path, file).replaceAll('\\', '/');
  return [url, {data:readFileSync(file), type:types[extname(entry.name)] || 'application/octet-stream'}];
}));

const web3 = createRequire(import.meta.url).resolve('@solana/web3.js');
assets.set('/vendor/wallet-standard.js',{data:readFileSync(new URL('wallets.js',import.meta.resolve('@wallet-standard/app'))),type:'application/javascript'});
assets.set('/vendor/solana.js',{data:readFileSync(join(web3,'..','index.iife.min.js')),type:'application/javascript'});

const access=walletAccess(Date.now,db.office.version,divisionWallet);
const entryAssets=new Set(['/sign-in.css','/sign-in.js','/sign-in-message.js','/loan-wallet.js',
  '/listing-wallet.js','/vendor/solana.js','/vendor/wallet-standard.js']);
const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; connect-src 'self'; object-src 'none'");
  try {
    const context=access.inspect(req,server.address().port);
    if(!context){res.writeHead(403).end();return;}
    const {session}=context;
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const signing=url.pathname.startsWith('/api/auth/');
      if(!session && !signing){
        res.writeHead(401,{'Content-Type':'application/json'}).end(JSON.stringify({error:'Sign in with your Ballerz wallet.'}));
        return;
      }
      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 8192) { res.writeHead(413).end(); return; }
        parts.push(part);
      }
      // A sign-out or expiry while reading the body must invalidate the request.
      const current=access.inspect(req,server.address().port);
      if(current.session!==session){res.writeHead(401).end();return;}
      if(signing){
        const response=current.auth(url.pathname,Buffer.concat(parts).toString('utf8'));
        res.writeHead(response.status,Object.fromEntries(response.headers)).end(await response.text());
        return;
      }
      const headers=new Headers(req.headers);
      headers.delete('cookie');
      const request = new Request(url, {method:req.method, headers, body: parts.length ? Buffer.concat(parts) : undefined});
      if(url.pathname==='/api/division' || url.pathname==='/api/division/draft'){
        if(!division){res.writeHead(404).end();return;}
        const reply=await division.api(request,session);
        res.writeHead(reply.status,Object.fromEntries(reply.headers)).end(await reply.text());
        return;
      }
      if(url.pathname==='/api/listings' && url.searchParams.has('seller') && url.searchParams.get('seller')!==session.wallet){
        res.writeHead(403).end();return;
      }
      if(request.method==='POST' && /^\/api\/(loans|listings|buyer-reviews)(\/|$)/.test(url.pathname)){
        const data=await request.clone().json().catch(()=>null);
        const signers=[data?.wallet,data?.seller,data?.quote?.seller,data?.order?.wallet,data?.promise?.wallet,data?.offer?.wallet];
        if(signers.some(w=>w!==undefined && w!==session.wallet)){
          res.writeHead(403,{'Content-Type':'application/json'}).end(JSON.stringify({error:'Use the wallet that signed in.'}));
          return;
        }
      }
      const career=/^\/api\/careers\/([a-z]+-\d+)$/.exec(url.pathname);
      const response = url.pathname==='/api/training' ? await trainingApi(request,db.training,session)
        : url.pathname==='/api/selection' ? await db.selectionNotes(request,session)
        : ['/api/office','/api/office/market','/api/office/report','/api/office/settlement','/api/office/withdrawal'].includes(url.pathname) ? await officeApi(request,db.office,session) : career ? (req.method==='GET' ?
        Response.json(db.careers.player(career[1]),{headers:{'Cache-Control':'no-store'}}) : new Response(null,{status:405}))
        : url.pathname==='/api/scouting' ? (req.method==='GET' ?
          Response.json(db.office.scouts(session.wallet),{headers:{'Cache-Control':'no-store'}}) : new Response(null,{status:405}))
        : url.pathname==='/api/intake' ? (req.method==='GET' ?
          Response.json(intakeView(session.wallet),{headers:{'Cache-Control':'no-store'}}) : new Response(null,{status:405}))
        : url.pathname.startsWith('/api/listings')
        ? await listingApi(request,await getListingDesk())
        : url.pathname.startsWith('/api/buyer-reviews') ? await buyerReviewApi(request,loanDesk)
        : url.pathname.startsWith('/api/loans/') ? await loanApi(request,loanDesk)
        : await fixtureApi(request, db, {worldStart, playtest, wallet:session.wallet});
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
      return;
    }
    let path=['/','/desk.html'].includes(url.pathname)?'/index.html':url.pathname;
    // Preserve match and invitation links issued before manager home.
    if(path==='/index.html' && url.searchParams.has('fixture'))path='/practice.html';
    if(recruitment && path==='/index.html')path='/desk.html';
    if(!session && !entryAssets.has(path)){
      if(!path.endsWith('.html')){res.writeHead(401).end();return;}
      path='/sign-in.html';
    }
    const asset = assets.get(path);
    if (!asset || !['GET','HEAD'].includes(req.method)) { res.writeHead(404).end(); return; }
    let data=asset.data;
    if(session && asset.type==='text/html' && path!=='/sign-in.html'){
      const {wallet,expires}=session;
      const local=['/index.html','/stadium.html','/facilities.html','/club.html','/squad.html','/role-planner.html','/market.html','/matches.html'].includes(path);
      const coast=recruitment && ['/desk.html','/division.html','/stadium.html','/facilities.html','/club.html','/squad.html','/role-planner.html',
        '/weekly.html','/market.html','/matches.html','/recruit.html','/practice.html'].includes(path);
      const shell=coast?'<link rel="stylesheet" href="/club-shell.css"><script type="module" src="/club-shell.js"></script>':'';
      const bar='<link rel="stylesheet" href="/session.css"><script type="module" src="/session.js"></script>'+shell+'</head>'+
        '<body data-wallet="'+wallet+'" data-expires="'+expires+'"><aside id="wallet-session">'+
        (division?'<a href="/division.html" id="division-link">Devnet league</a>':'')+
        '<span>'+(local?'Local test':'Devnet')+'</span><span title="'+wallet+'">'+wallet.slice(0,5)+'…'+wallet.slice(-5)+'</span>'+
        '<button type="button" id="sign-out" disabled>Sign out</button></aside>';
      data=data.toString().replace(/<\/head>\s*<body>/i,bar);
    }
    res.writeHead(200, {'Content-Type':asset.type});
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (err) {
    console.error(err.message);
    if (!res.headersSent) res.writeHead(500, {'Content-Type':'application/json'});
    res.end(JSON.stringify({error:'The fixture service encountered an error.'}));
  }
});
function intakeView(wallet) {
  const supply=db.currentRankingSupply() ?? db.intake.next();
  const ranking=supply && db.intakeDraw(supply.opensAt,wallet);
  return ranking ? {...supply,ranking} : supply;
}
const port = Number(process.env.PORT || 4173), host = process.env.HOST || '127.0.0.1';
{
  let running = false;
  async function runKickoffs() {
    if (running) return;
    running = true;
    try {
      await playDueFixtures(db);
      division?.settle();
      db.office.starters.due();
      db.office.league.due();
    } catch (error) {
      console.error('Scheduled kickoff failed:', error.message);
    } finally {
      running = false;
    }
  }
  setInterval(runKickoffs, 1000).unref();
  await runKickoffs();
}
server.listen(port, host, () => console.log(`Ballerz Matchday http://${host}:${server.address().port}`));
