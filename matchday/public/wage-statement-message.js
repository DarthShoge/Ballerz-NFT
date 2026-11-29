export function wageStatementMessage(origin,wallet,{nonce,expiresAt,scope}) {
  return ['View my Ballerz club loan wages',origin,'Wallet: '+wallet,'Request: '+nonce,
    'Expires: '+new Date(expiresAt).toISOString(),'Wage year: '+scope,
    'Include published annual wages and next-year estimates for my registered players in the current statement.',
    'Read-only statement. No payment is authorized.'].join('\n');
}
