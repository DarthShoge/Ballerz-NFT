import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as delay} from 'node:timers/promises';
import {enqueue,receiptQueue} from '../src/division-receipts.js';

export async function divisionValidator(rpc,payer){
  const db=new DatabaseSync(':memory:');
  try{
    const before=await rpc.getBalance(payer.publicKey);
    assert.ok(Number.isSafeInteger(before));
    const blocked=receiptQueue(db,payer,rpc);
    enqueue(db,0,{season:'local-validator'});
    await assert.rejects(blocked.publish(),/Unexpected division receipt/);
    assert.equal(blocked.list()[0].signature,null);
    // Only the cluster identifier is stubbed. Use the real local validator for every transaction call.
    const local={
      getGenesisHash:async()=>'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
      ...Object.fromEntries(['getLatestBlockhash','getBlockHeight','getFeeForMessage','sendRawTransaction','getTransaction']
        .map(name=>[name,rpc[name].bind(rpc)]))
    };
    const queue=receiptQueue(db,payer,local);
    await queue.publish();
    const [{signature}]=queue.list();
    assert.ok(signature);
    for(let n=0;n<90 && !queue.list()[0].slot;n++){
      await delay(1000);
      if(await rpc.getTransaction(signature,{commitment:'finalized'}))await queue.publish();
    }
    assert.ok(queue.list()[0].slot);
    await queue.publish();
    const confirmed=await rpc.getTransaction(signature,{commitment:'finalized'});
    assert.equal(before-await rpc.getBalance(payer.publicKey),confirmed.meta.fee);
    assert.ok(confirmed.meta.logMessages.some(line=>line.includes(queue.list()[0].hash)));
  }finally{db.close();}
}
