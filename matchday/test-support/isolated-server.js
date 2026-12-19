// These browsers exercise disposable local fixtures. Never inherit an
// operator, listing signer, network setting, preload or live database path.
export function serverEnv(source=process.env){
  const env={HOST:'127.0.0.1',PORT:'0'};
  for(const key of ['SystemRoot','TEMP','TMP','TMPDIR','TZ']){
    if(source[key]!==undefined)env[key]=source[key];
  }
  return env;
}
