// Two isolated connections are opened before either worker is released.
import {parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {recoveryStudy} from '../studies/staff/recovery.mjs';
const {file,device,request}=workerData;
const db=new DatabaseSync(file);
const study=recoveryStudy(db);
parentPort.once('message',()=>{
  let result;
  try{result={receipt:study.act(device,request)}}
  catch(error){result={error:error.message}}
  finally{db.close()}
  parentPort.postMessage(result);
});
parentPort.postMessage('ready');
