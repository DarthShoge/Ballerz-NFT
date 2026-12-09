import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const context='Ballerz security review';
export function decision(comments,sha,canReview,unedited) {
  for (const c of [...comments].sort((a,b)=>b.id-a.id)) {
    if (c.user?.type!=='User' || c.created_at!==c.updated_at) continue;
    const [header,...lines]=(c.body??'').split(/\r?\n/);
    const pass=header==='Security review: PASS '+sha,block=header==='Security review: BLOCK '+sha;
    if ((!pass && !block) || !canReview(c.user.login) || !unedited(c)) continue;
    if (block) return {state:'failure',id:c.id};
    if (['Scope','Evidence','Findings'].every(label=>lines.some(l=>l.startsWith(label+': ') && l.slice(label.length+2).trim())))
      return {state:'success',id:c.id};
  }
  return {state:'pending'};
}

export function refresh({event,repo,github,runUrl,unedited}) {
  const n=event.issue.number;
  if (!event.issue.pull_request || !Number.isSafeInteger(n) || n<=0) return;
  const pr=github('GET','/pulls/'+n);
  if (pr.state!=='open' || pr.base.ref!=='main' || pr.base.repo.full_name!==repo || !/^[0-9a-f]{40}$/.test(pr.head.sha)) return;
  const sha=pr.head.sha;
  const cache=new Map();
  function canReview(login) {
    if (!cache.has(login)) {
      const p=github('GET','/collaborators/'+encodeURIComponent(login)+'/permission');
      cache.set(login,p.permission==='admin' || ['admin','maintain'].includes(p.role_name));
    }
    return cache.get(login);
  }
  const publish=(state,description,url)=>github('POST','/statuses/'+sha,{context,state,description,target_url:url});
  publish('pending','Checking the review for this commit',runUrl);
  const comments=[];
  for (let page=1;;page++) {
    const batch=github('GET','/issues/'+n+'/comments?per_page=100&page='+page);
    comments.push(...batch);
    if (batch.length<100) break;
  }
  const result=decision(comments,sha,canReview,unedited);
  publish(result.state,{success:'Security review recorded for this commit',failure:'Security review has blocking findings',
    pending:'Waiting for a maintainer review of this commit'}[result.state],
    result.id?'https://github.com/'+repo+'/pull/'+n+'#issuecomment-'+result.id:runUrl);
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const repo=process.env.GITHUB_REPOSITORY,event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH));
  const github=(method,path,body)=>JSON.parse(execFileSync('gh',['api','--method',method,'repos/'+repo+path,
    ...(body?['--input','-']:[])],{encoding:'utf8',input:body?JSON.stringify(body):undefined,maxBuffer:16*1024*1024}));
  const unedited=c=>{
    const {data}=JSON.parse(execFileSync('gh',['api','graphql','-f',
      'query=query($id:ID!){node(id:$id){... on IssueComment{lastEditedAt body}}}','-f','id='+c.node_id],{encoding:'utf8'}));
    return data.node?.lastEditedAt===null && data.node.body===c.body;
  };
  refresh({event,repo,github,unedited,runUrl:'https://github.com/'+repo+'/actions/runs/'+process.env.GITHUB_RUN_ID});
}
