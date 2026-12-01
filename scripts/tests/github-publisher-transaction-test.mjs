import { buildMediaAssets } from '../../supabase/functions/question-media-build/build.ts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { validateGithubBatch, publishGithubBatch } from '../../worker/githubBankPublisher.ts'
import { createBankWorker } from '../../worker/index.ts'
import { editBankQuestion, readEditableBank } from '../../src/lib/questionBankEditor.ts'
import { decryptToText, deriveKeyBytes, sourceInfo, toSearchQuestions } from '../../supabase/functions/_shared/bankCodec.ts'
import { GITHUB_BANK_ROOT, GITHUB_BANK_MANIFEST, GITHUB_BANK_RELEASE, GITHUB_BANK_FILES, githubAssetPath } from '../../supabase/functions/_shared/githubBankSource.ts'
const manifest=JSON.parse(await readFile('supabase/functions/_shared/github-bank-manifest.json','utf8'))
const path=process.env.HYPERION_TEST_BANK || 'deck/oic_nw_c1.csv.enc'
const malformedRowsByPath = {
 'deck/oic_nw_c3.csv.enc': '297,Legacy scan?,Port,Starboard,Ahead,Astern,invalid answer,shifted eighth cell,extra field,A\n428,Legacy plot?,Port,Starboard,Ahead,Astern,,shifted eighth cell,extra field,B\n',
 'deck/oic_nw_c5.csv.enc': '117,Legacy incomplete row?,Port,Starboard,Ahead,A\n',
 'deck/oic_nw_c12.csv.enc': '57,Legacy question?,Fragment one,Fragment two,Fragment three,Retain onboard,Shifted non-key,Shifted eighth cell,Other option,A\n',
}
const malformedRows = malformedRowsByPath[path] ?? ''
const gmdss = path.startsWith('gmdss/')
const track = sourceInfo(path).track
const radioHeader = 'Question,Type,Option1,Option2,Option3,Option4,Option5,Option6,Explanation,Answer,Point,Section'
const originalHeader=path==='deck/oic_nw_c1.csv.enc' ? 'No,Question,A,B,C,D,Ans' : 'No,Question,A,B,C,D,Ans,Explanation'
const text=gmdss ? [radioHeader,
 'First synthetic question?,Choice,Port,Starboard,Ahead,Astern,North,South,Existing answer rationale one,F,1,General',
 'Second synthetic question?,Choice,Port,Starboard,Ahead,Astern,North,South,Existing answer rationale two,A,1,General'
].join('\n') : originalHeader+'\n1,First synthetic question?,Port,Starboard,Ahead,Astern,A,Existing answer rationale one\n2,Second synthetic question?,Port,Starboard,Ahead,Astern,A,Existing answer rationale two\n'+malformedRows
const iv=crypto.getRandomValues(new Uint8Array(12)), key=await crypto.subtle.importKey('raw',deriveKeyBytes(),'AES-GCM',false,['encrypt','decrypt']), encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(text)))
const original=new Uint8Array(12+encrypted.length);original.set(iv);original.set(encrypted,12)
const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',typeof value==='string'?new TextEncoder().encode(value):value))].map(x=>x.toString(16).padStart(2,'0')).join('')
Object.assign(manifest.files.find(file=>file.path===path),{bytes:original.length,sha256:await hash(original)})
const initialPointer={version:1,revision:'0'.repeat(40),manifestSha256:await hash(JSON.stringify(manifest)),publishedAt:'2026-11-03T00:00:00Z',publicationId:'fixture-initial',inputDigest:'f'.repeat(64)}
const appendSlot = path === 'deck/oic_nw_c3.csv.enc' ? 429 : 118
const next=gmdss ? text.replace(/Existing answer rationale (?:one|two)/g, '') +
 '\nPublisher synthetic append question?,Choice,Port,Starboard,Ahead,Astern,North,South,,E,1,General'
 : 'No,Question,A,B,C,D,Ans,Explanation\n1,First synthetic question?,Port,Starboard,Ahead,Astern,A,\n2,Second synthetic question?,Port,Starboard,Ahead,Astern,A,\n'+malformedRows+appendSlot+',Publisher synthetic append question?,Port,Starboard,Ahead,Astern,A,\n'
const input={requestId:'synthetic-publish-123',files:[{path,format:'csv',content:next}]}
function repository({race=false,lostResponse=false,unselectedCorrupt=false}={}){
 let bankEntries=[], blobContents=[], head='1'.repeat(40),posts=0,sourceReads=0,stagedManifest='',pointer=null,blobBytes=null,treeCalls=0,commitCalls=0,admin=true
 const fetcher=async(input,options={})=>{
  const u=new URL(typeof input==='string'?input:input.url),method=options.method||'GET',body=options.body?JSON.parse(options.body):null
  if(u.hostname.endsWith('.supabase.co'))return Response.json(admin?{allowed:true,access:'admin'}:{allowed:false},{status:admin?200:403})
  assert.equal(u.hostname,'api.github.com');sourceReads++
  assert.equal(new Headers(options.headers||(typeof input==='object'?input.headers:undefined)).get('Authorization'),'Bearer synthetic-server-token')
  const p=u.pathname.split('/repos/Nhyle-zunne/hyperion-reviewer/')[1]
  if(method==='GET'&&p==='git/ref/heads/main')return Response.json({object:{sha:head}})
  if(method==='GET'&&p.startsWith('git/commits/'))return Response.json({tree:{sha:(p.endsWith('0'.repeat(40))?'6':'2').repeat(40)}})
  if(method==='GET'&&p.startsWith('git/trees/'))return Response.json({truncated:false,tree:[...GITHUB_BANK_FILES.map(file=>({path:`${GITHUB_BANK_ROOT}/${githubAssetPath(file.path)}`,type:'blob',mode:'100644',sha:(unselectedCorrupt&&p.includes('2'.repeat(40))&&file.path==='engine_ew/ew_c2.csv.enc'?'f':'8').repeat(40)})),{path:`${GITHUB_BANK_ROOT}/${GITHUB_BANK_MANIFEST}`,type:'blob',mode:'100644',sha:'9'.repeat(40)}]})
  if(method==='GET'&&p===`contents/${GITHUB_BANK_ROOT}/${GITHUB_BANK_MANIFEST}`)return new Response(head==='b'.repeat(40)?stagedManifest:JSON.stringify(manifest))
  if(method==='GET'&&p===`contents/${GITHUB_BANK_ROOT}/${GITHUB_BANK_RELEASE}`)return Response.json(head==='b'.repeat(40)&&pointer?pointer:initialPointer)
  if(method==='GET'&&p===`contents/${GITHUB_BANK_ROOT}/${githubAssetPath(path)}`)return new Response(original)
  if(method!=='GET')posts++
  if(p==='git/blobs'){blobContents.push(body.content);assert.equal(body.encoding,'base64');blobBytes=Buffer.from(body.content,'base64');return Response.json({sha:'3'.repeat(40)})}
  if(p==='git/trees'){
   treeCalls++
   if(treeCalls===1){bankEntries=body.tree;assert.equal(body.base_tree,'2'.repeat(40));stagedManifest=body.tree.find(x=>x.path.endsWith('/'+GITHUB_BANK_MANIFEST)).content;assert.equal(body.tree[0].path,`${GITHUB_BANK_ROOT}/${githubAssetPath(path)}`)}
   else pointer=JSON.parse(body.tree[0].content)
   return Response.json({sha:(treeCalls===1?'4':'5').repeat(40)})
  }
  if(p==='git/commits'){commitCalls++;return Response.json({sha:(commitCalls===1?'a':'b').repeat(40)})}
  if(p==='git/refs/heads/main'){
   assert.equal(body.force,false);assert.equal(body.sha,'b'.repeat(40))
   if(race){head='c'.repeat(40);return Response.json({message:'conflict'},{status:422})}
   head=body.sha;if(lostResponse){lostResponse=false;throw Error('Synthetic lost response after successful ref update')}
   return Response.json({object:{sha:head}})
  }
  throw Error('Unexpected GitHub operation '+method+' '+p)
 }
 return {fetcher,get bankEntries(){return bankEntries},get blobContents(){return blobContents},get head(){return head},get posts(){return posts},get sourceReads(){return sourceReads},get blobBytes(){return blobBytes},get pointer(){return pointer},setAdmin:v=>{admin=v}}
}
const repo=repository();const preview=await validateGithubBatch(input,repo.fetcher,'synthetic-server-token');assert.equal(repo.posts,0,'Validation never writes GitHub');assert.equal(preview.files[0].appended,1)
const publish={...input,expectedHead:preview.baseHead,validationId:preview.validationId}
const result=await publishGithubBatch(publish,repo.fetcher,'synthetic-server-token');assert.equal(repo.head,result.commit);assert.equal(repo.pointer.revision,result.revision);const publishedQuestions=toSearchQuestions(path,await decryptToText(repo.blobBytes));assert.equal(publishedQuestions.length,preview.files[0].questionCount);assert.deepEqual(publishedQuestions.slice(0,2).map(q=>q.explanation),['Existing answer rationale one','Existing answer rationale two']);assert.equal(preview.files[0].explanationsPreserved,2)
if(malformedRows) {
 const publishedCsv=await decryptToText(repo.blobBytes)
 for(const rawRow of malformedRows.trim().split('\n')) assert.ok(publishedCsv.split(/\r?\n/).includes(rawRow),'Publication preserves malformed legacy rows verbatim')
}
assert.notEqual(repo.blobBytes.toString('utf8'),next,'GitHub stores encrypted data, never raw CSV')
const posts=repo.posts;assert.equal((await publishGithubBatch(publish,repo.fetcher,'synthetic-server-token')).alreadyPublished,true);assert.equal(repo.posts,posts)
const raced=repository({race:true});const rp=await validateGithubBatch(input,raced.fetcher,'synthetic-server-token');await assert.rejects(()=>publishGithubBatch({...input,expectedHead:rp.baseHead,validationId:rp.validationId},raced.fetcher,'synthetic-server-token'),/branch changed/i);assert.equal(raced.head,'c'.repeat(40))
const lost=repository({lostResponse:true});const lp=await validateGithubBatch(input,lost.fetcher,'synthetic-server-token');const retry={...input,expectedHead:lp.baseHead,validationId:lp.validationId};await assert.rejects(()=>publishGithubBatch(retry,lost.fetcher,'synthetic-server-token'),/retry/i);assert.equal((await publishGithubBatch(retry,lost.fetcher,'synthetic-server-token')).alreadyPublished,true)
const denied=repository();denied.setAdmin(false);const worker=createBankWorker(denied.fetcher);const env={ASSETS:{fetch:async()=>Response.json({supabaseUrl:'https://evnjoezffghtrzqacwcj.supabase.co',supabaseAnonKey:'synthetic-anon'})},GITHUB_BANK_WRITE_TOKEN:'synthetic-server-token',GITHUB_BANK_READ_TOKEN:'synthetic-server-token'}
let response=await worker(new Request('https://hyperionmaritime.org/api/question-bank/admin',{method:'POST',body:'not JSON'}),env);assert.equal(response.status,401);assert.equal(denied.sourceReads,0)
response=await worker(new Request('https://hyperionmaritime.org/api/question-bank/admin',{method:'POST',headers:{Authorization:'Bearer not-admin'},body:JSON.stringify({action:'publish',...publish})}),env);assert.equal(response.status,403);assert.equal(denied.sourceReads,0)
denied.setAdmin(true);response=await worker(new Request('https://hyperionmaritime.org/api/question-bank/admin',{method:'POST',headers:{Authorization:'Bearer admin'},body:JSON.stringify({action:'inventory'})}),env);assert.equal(response.status,200);const inventory=await response.text();assert.equal(inventory.includes('synthetic-server-token'),false);assert.equal(JSON.parse(inventory).configured,true)
const corruptRepo=repository({unselectedCorrupt:true});await assert.rejects(()=>validateGithubBatch(input,corruptRepo.fetcher,'synthetic-server-token'),/unpublished|integrity|outside/i,'Unselected out-of-band corruption must not enter a new release');assert.equal(corruptRepo.posts,0)
console.log('PASS: validation-only preview, encrypted atomic publication, non-forced concurrency, idempotent lost-response retry, admin denial and secret isolation.')

if (path === 'deck/oic_nw_c1.csv.enc') {
 const bank = readEditableBank(path, text)
 const edited = editBankQuestion(bank, 2, { ...bank.questions[1], retired: true })
 const olderEditorDraft = edited.replace(',Explanation,HYPERION_STATUS', ',,HYPERION_STATUS')
 for (const content of [edited, olderEditorDraft]) {
  const syntheticRepo = repository()
  const retirement = { requestId: 'synthetic-retirement', files: [{ path, format: 'csv', content }] }
  const validated = await validateGithubBatch(retirement, syntheticRepo.fetcher, 'synthetic-server-token')
  assert.equal(syntheticRepo.posts, 0, 'Validating a retirement is read-only')
  assert.equal(validated.files[0].changed, 1)
  assert.equal(validated.files[0].appended, 0)
  const [correction] = validated.files[0].corrections
  assert.equal(correction.number, 2)
  assert.deepEqual(correction.after, { ...correction.before, isRetired: true })
  await publishGithubBatch({ ...retirement, expectedHead: validated.baseHead, validationId: validated.validationId },
    syntheticRepo.fetcher, 'synthetic-server-token')
  const published = toSearchQuestions(path, await decryptToText(syntheticRepo.blobBytes))
  assert.deepEqual(published, toSearchQuestions(path, text).map((question, index) =>
    index === 1 ? { ...question, isRetired: true } : question))
 }
 console.log('PASS: a direct retirement on a legacy C1 CSV validates and publishes only the synthetic status change.')
}

// Referenced images must join the same bank commit as binary encrypted blobs.
const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0])
const imageRef={sha256:await hash(png),mime:'image/png',placement:'question',alt:'Synthetic diagram'}
const mediaCell='"'+JSON.stringify([imageRef]).replaceAll('"','""')+'"'
const imageCsv=next.trim().split('\n').map((row,index)=>{
 const cells=row.split(',')
 cells.splice(gmdss ? 12 : 8,0,index===0?'HYPERION_MEDIA':index===1?mediaCell:'')
 return cells.join(',')
}).join('\n')
const imageInput={...input,requestId:'synthetic-with-images',files:[{path,format:'csv',content:imageCsv}]}
const imageRepo=repository(), imagePreview=await validateGithubBatch(imageInput,imageRepo.fetcher,'synthetic-server-token')
assert.equal(imageRepo.posts,0)
const imagePublish={...imageInput,expectedHead:imagePreview.baseHead,validationId:imagePreview.validationId}
await assert.rejects(()=>publishGithubBatch(imagePublish,imageRepo.fetcher,'synthetic-server-token'),/bundled/)
assert.equal(imageRepo.posts,0)
let bundles=0
const bundle=async refs=>{bundles++;assert.deepEqual(refs,[{track,sha256:imageRef.sha256,mime:imageRef.mime}]);return (await buildMediaAssets(refs,async()=>new Blob([png]))).assets}
const imageResult=await publishGithubBatch(imagePublish,imageRepo.fetcher,'synthetic-server-token',bundle)
assert.equal(bundles,1)
assert.ok(imageRepo.bankEntries.some(entry=>entry.path===`app/src/main/assets/question-media/${track}/${imageRef.sha256}.png.enc`&&entry.sha==='3'.repeat(40)&&entry.content===undefined))
const imageBytes=Buffer.from(imageRepo.blobContents[1],'base64')
assert.equal(imageBytes.length,png.length+28)
assert.deepEqual(new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:imageBytes.subarray(0,12)},key,imageBytes.subarray(12))),png)
assert.equal((await publishGithubBatch(imagePublish,imageRepo.fetcher,'synthetic-server-token',bundle)).alreadyPublished,true)
assert.equal(bundles,1,'Idempotent retry does not re-export images')
assert.equal(imageRepo.head,imageResult.commit)
const badMediaRepo=repository(), badPreview=await validateGithubBatch(imageInput,badMediaRepo.fetcher,'synthetic-server-token')
await assert.rejects(()=>publishGithubBatch({...imageInput,expectedHead:badPreview.baseHead,validationId:badPreview.validationId},badMediaRepo.fetcher,'synthetic-server-token',async()=>[]),/incomplete/)
assert.equal(badMediaRepo.posts,0,'Failed media verification never writes GitHub objects')
console.log('PASS: media bundled into atomic bank tree as binary blobs; missing/corrupt export blocks writes; idempotent retries skip export.')
