// Browser fixture only. Exercise the same journal projection as the HTTP server.
// Signed treasury operations are exercised separately by treasury-runtime and the validator.
import {createHash} from 'node:crypto';
import {PublicKey} from '@solana/web3.js';
import {wageAllocation} from '../src/founder-admission.js';

const hash=value=>new PublicKey(createHash('sha256').update(JSON.stringify(value)).digest()).toBase58();

export function fundedReceipts(db,club,network={},seat={}){
  const post=(signature,entry)=>db.prepare("INSERT INTO treasury_postings VALUES('test',?,?)")
    .run(signature,JSON.stringify({network:'test',fee:0,rent:0,signature,...network,...entry}));
  if(seat)post('founder-seat-'+club,{id:club,action:'activate',group:'browser-trial',version:0,rank:2,...seat});
  const recipient=hash(['recipient',club]);
  return (item,wage)=>{
    const {mint}=item;
    const purpose=wage?'founderWage':'founderStarter';
    const amount=wage?item.wage:item.fee;
    const id=wage?wageAllocation(club,recipient,amount,{mint,year:1}):hash(['starter',mint]);
    const reference=hash(['founder-product',club,purpose,wage?mint+'-1':mint]);
    const common={id,recipient,amount};
    post('open-'+id,{...common,action:'open',club,purpose,unit:amount,source:'initial',funder:'pilot'});
    for(const action of ['reserve','accrue','pay']){
      const delivery=action==='pay' && !wage?mint:undefined;
      post(action+'-'+id,{...common,reference,action,delivery});
    }
  };
}
