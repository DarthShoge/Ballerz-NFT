export function signInMessage(origin,wallet,id,issued,expires){
  return [
    new URL(origin).host+' wants you to sign in with your Solana account:',
    wallet,'','Sign in to Ballerz. This message authorizes no payments or transfers.','',
    'URI: '+origin+'/', 'Version: 1','Chain ID: solana:devnet','Nonce: '+id,
    'Issued At: '+new Date(issued).toISOString(),'Expiration Time: '+new Date(expires).toISOString()
  ].join('\n');
}
