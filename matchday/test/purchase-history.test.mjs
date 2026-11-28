import test from 'node:test';
import assert from 'node:assert/strict';
import { expiredPurchase,publishedPurchase } from '../src/purchase-history.js';

test('an unpublished signature stays private until finalized expiry; recovery can find an older address page',async()=>{
  const listing={version:'public-listing',blockhash:'approved-block',lastValidBlockHeight:900};
  let valid=true;
  const rpc={
    async isBlockhashValid(hash,{commitment}) {
      assert.equal(hash,listing.blockhash);assert.equal(commitment,'finalized');return {value:valid};
    },
    async getSignaturesForAddress(address,{before},commitment) {
      assert.equal(address,listing.version);assert.equal(commitment,'confirmed');
      return before?[{signature:'published'}]:Array.from({length:100},(_,i)=>({signature:String(i)}));
    }
  };
  assert.equal(await publishedPurchase(rpc,listing,'unsubmitted'),false);
  assert.equal(await publishedPurchase(rpc,listing,'published'),true);
  assert.equal(await expiredPurchase(rpc,listing,901),false);
  valid=false;
  assert.equal(await expiredPurchase(rpc,listing,900),false);
  assert.equal(await expiredPurchase(rpc,listing,901),true);
});
