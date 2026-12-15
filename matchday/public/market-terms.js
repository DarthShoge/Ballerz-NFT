// A local negotiation has no on-chain authority. These are the only fields
// a manager signs. Money, mint and role checks are repeated by the office.
export const termFields=['player','name','mint','price','wage','grant','until','seller','handle'];
export function marketTerms(p,c,price,until){
  return {player:p.id,name:p.name,mint:p.mint,price:String(price),wage:String(p.wage),
    grant:String(p.fee),until:String(until),seller:c.id,handle:c.handle};
}
export const marketFields={
  marketList:['version',...termFields],
  marketCancel:['version','listing'],
  marketInterest:['version','listing',...termFields],
  marketWithdraw:['version','listing','interest'],
  marketSelect:['version','listing','interest','buyer','buyerHandle',...termFields],
  marketFollow:['version','player','name'],marketForget:['version','player']
};
