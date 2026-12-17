import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const repository='SHTFTV/weddings.io',site='weddings.io';
export async function inspectChecks(checks){
 const results=await Promise.allSettled(checks.map(async([name,check])=>({name,value:await check()})));
 return Object.fromEntries(results.map((r,i)=>[checks[i][0],r.status==='fulfilled'?{status:'passed',value:r.value.value}:{status:'failed',error:String(r.reason?.message||r.reason)}]));
}
export function evaluatePublisher(run,{now=Date.now(),maxAge=8*3600000}={}){
 if(!run)return 'Native scheduled publisher run missing';
 if(run.event!=='schedule')return 'Publisher run was not native scheduled execution';
 const age=now-Date.parse(run.updated_at);
 if(!Number.isFinite(age)||age<0||age>maxAge)return 'Publisher run is stale or has an invalid timestamp';
 if(run.status!=='completed'||run.conclusion!=='success')return 'Latest scheduled publisher is failed or incomplete';
 return null;
}
// The visual job and this supervisor share one workflow run. The run remains
// in_progress until the supervisor finishes, and its overall failure can come
// from publishing health rather than rendering. Inspect the exact visual job.
export function evaluateVisual(run,jobs,{now=Date.now(),maxAge=8*3600000}={}){
 if(!run)return 'Native scheduled visual run missing';
 if(run.event!=='schedule')return 'Visual run was not native scheduled execution';
 const age=now-Date.parse(run.updated_at);
 if(!Number.isFinite(age)||age<0||age>maxAge)return 'Visual run is stale or has an invalid timestamp';
 const job=jobs?.find(job=>job.run_id===run.id&&job.name==='visual');
 if(!job)return 'Exact visual job evidence missing from the scheduled run';
 if(job.status!=='completed'||job.conclusion!=='success')return 'Latest scheduled visual job is failed or incomplete';
 return null;
}
const actionsRoot = `https://api.github.com/repos/${repository}/actions/`;
export async function getJson(url, token=process.env.GH_TOKEN, fetcher=fetch) {
 const headers={'User-Agent':'Weddings-read-only-supervisor'};
 if (new URL(url).href.startsWith(actionsRoot) && token) headers.Authorization='Bearer '+token;
 const r=await fetcher(url,{headers,redirect:'error',signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error(`HTTP ${r.status} at ${new URL(url).pathname}`);
 return r.json();
}

// A release proves only the deployed commit, its publication and this run's
// visual job. It must never issue an unattended publisher health receipt.
export function releaseProblems(production, visual, sha, id) {
 const problems=[];
 if(!sha || production?.commitFull!==sha) problems.push('Production revision mismatch');
 if(!id || visual?.run_id!==Number(id) || visual?.name!=='visual' ||
    visual.status!=='completed' || visual.conclusion!=='success' || visual.head_sha!==sha)
    problems.push('Missing successful visual job for this release');
 return problems;
}
export async function run(){
 const posts=JSON.parse(await fs.readFile('src/lib/scheduledBlogPosts.json','utf8'));
 const latest=[...posts].sort((a,b)=>b.date.localeCompare(a.date))[0];
 const sot=await fs.readFile('docs/WEDDINGS-IO-SOT.md','utf8');
 const release=process.env.GITHUB_EVENT_NAME==='push';
 const runId=process.env.GITHUB_RUN_ID;
 const checks=[
  ['production',()=>getJson('https://weddings.io/build-info.json')],
  ...(release ? [['visualJob', async()=>{
   const response=await getJson(`${actionsRoot}runs/${runId}/jobs?filter=latest&per_page=100`);
   return response.jobs.find(job=>job.name==='visual')??null;
  }]] : [
  ['publisher',()=>getJson(`https://api.github.com/repos/${repository}/actions/workflows/editorial-publisher.yml/runs?event=schedule&per_page=5`)],
  ['visual',()=>getJson(`https://api.github.com/repos/${repository}/actions/workflows/hero-og-visual-diff.yml/runs?event=schedule&per_page=5`)],
  ]),
  ['publication',async()=>{
   if(!latest)throw Error('No published article identity in source');
   const slug=latest.slug,url=`https://weddings.io/blog/${slug}/`;
   const r=await fetch(url,{signal:AbortSignal.timeout(25000)}),html=await r.text();
   if(!r.ok||!html.includes(latest.title)||!html.includes('BlogPosting')||!html.includes(latest.image))throw Error('Actual article content/schema/image identity failed');
   for(const path of ['/rss.xml','/sitemap-posts.xml']){const feed=await fetch('https://weddings.io'+path,{signal:AbortSignal.timeout(20000)});if(!feed.ok||!(await feed.text()).includes('/blog/'+slug+'/'))throw Error('Article discovery missing in '+path);}
   return {url,httpStatus:r.status,discoveryVerified:true};
  }]
 ];
 const results=await inspectChecks(checks),blockers=[];
 for(const [name,r] of Object.entries(results))if(r.status!=='passed')blockers.push({check:name,reason:r.error});
 const runRef=runId?`https://github.com/${repository}/actions/runs/${runId}`:null;
 if(release){
   const sha=process.env.GITHUB_SHA;
   for(const reason of releaseProblems(results.production.value,results.visualJob.value,sha,runId))
     blockers.push({check:'release',reason});
   const report={site,repository,check:'release-verification',trigger:'push',runRef,sourceCommit:sha,
     status:blockers.length?'failed':'passed',checks:results,blockers,unattendedPublishingVerified:false};
   await fs.mkdir('tests/visual-regression/supervisor',{recursive:true});
   await fs.writeFile('tests/visual-regression/supervisor/release.json',JSON.stringify(report,null,2)+'\n');
   console.log(JSON.stringify(report));
   if(blockers.length)process.exitCode=1;
   return;
 }
 const publisher=results.publisher.value?.workflow_runs?.[0];
 const publisherReason=evaluatePublisher(publisher);if(publisherReason)blockers.push({check:'publisher-runtime',reason:publisherReason});
 const visual=results.visual.value?.workflow_runs?.[0];
 let visualJobs=[];
 if(visual){
  try{
   const response=await getJson(`https://api.github.com/repos/${repository}/actions/runs/${visual.id}/jobs?filter=latest&per_page=100`);
   visualJobs=response.jobs??[];
   results.visualJob={status:'passed',value:visualJobs.find(job=>job.run_id===visual.id&&job.name==='visual')??null};
  }catch(error){
   results.visualJob={status:'failed',error:String(error.message||error)};
   blockers.push({check:'visual-job-api',reason:results.visualJob.error});
  }
 }
 const visualReason=evaluateVisual(visual,visualJobs);if(visualReason)blockers.push({check:'visual-runtime',reason:visualReason});
 // A successful wrapper is not a matching actual publication/queue/SOT receipt.
 if(publisher)blockers.push({check:'worker-receipt',reason:'Provider run status alone is insufficient; approved SOT and durable publication/queue/isolation receipt adapter must match the actual worker run.'});
 if(!runRef||process.env.GITHUB_EVENT_NAME!=='schedule')blockers.push({check:'supervisor-runtime',reason:'This supervisor execution is not yet a native scheduled run.'});
 const receipt={site,repository,check:'role:supervisor',status:blockers.length?'blocked':'unknown',environment:'production',synthetic:false,observedAt:new Date().toISOString(),sourceCommit:results.production.value?.commitFull||null,observerSourceCommit:process.env.GITHUB_SHA||null,trigger:process.env.GITHUB_EVENT_NAME||'local',actorId:'weddings-read-only-supervisor',executionProvider:runRef?'github-actions':'local',schedulerIdentity:'.github/workflows/hero-og-visual-diff.yml',runRef,proofRef:runRef?runRef+'#artifacts':null,loadedRevision:process.env.GITHUB_SHA||null,loadedHash:createHash('sha256').update(sot).digest('hex'),sotSourceRef:'docs/WEDDINGS-IO-SOT.md',checkedWorkerRunRef:publisher?.html_url||null,checkedVisualRunRef:visual?.html_url||null,actualSourceApiDeploymentPublicationChecks:false,checks:results,blockers};
 await fs.mkdir('tests/visual-regression/supervisor',{recursive:true});await fs.writeFile('tests/visual-regression/supervisor/role-receipt.json',JSON.stringify(receipt,null,2)+'\n');
 console.log(JSON.stringify(receipt));if(blockers.length)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run();
