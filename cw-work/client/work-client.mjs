// Explicit, account-bound workspace snapshots. Browser sessions never grant access;
// the API verifies identity, effective rights, revisions and every asset reference.
const VALID_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256=/^[a-f0-9]{64}$/;
const MAX_ASSET_CACHE=2000;
const clone=value=>structuredClone(value);
const stale=()=>Object.assign(new Error('Your account changed. No saved work was opened.'),{stale:true,code:'account_changed'});
const safeText=(value,max=100)=>typeof value==='string'?value.trim().slice(0,max):'';
const baseMime=value=>typeof value==='string'?value.split(';')[0].trim().toLowerCase():'';
const assetIdentity=(sha256,mime,bytes)=>JSON.stringify([sha256,baseMime(mime),bytes]);
const byteSize=value=>value>=1048576?(value/1048576).toFixed(value%1048576===0?0:2)+' MiB':value.toLocaleString()+' bytes';
const fileLabel=asset=>'“'+safeText(asset.name||asset.localKey||'Attached file',120).replace(/[\u0000-\u001f]/g,' ')+'”';
export function assetReferences(value,result=[]) {
  if(!value||typeof value!=='object')return result;
  if(value.__cwAsset){result.push(value.__cwAsset);return result;}
  for(const child of Object.values(value))assetReferences(child,result);
  return result;
}
export function validateApiURL(value,local=false) {
  let url;try{url=new URL(value);}catch{throw new Error('The account saving address is not configured.');}
  if(url.username||url.password||url.search||url.hash||!(url.protocol==='https:'||(local&&url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))))throw new Error('Use a verified account saving address.');
  return url.href;
}
export function trustedStorageURL(value,supabaseURL) {
  let url,base;try{url=new URL(value);base=new URL(supabaseURL);}catch{throw new Error('The private file address could not be verified.');}
  if(url.origin!==base.origin||url.protocol!=='https:'||url.username||url.password||!url.pathname.startsWith('/storage/v1/'))throw new Error('The private file address could not be verified.');
  return url.href;
}
async function digest(blob,cryptoAPI) {
  const bytes=await blob.arrayBuffer();
  return [...new Uint8Array(await cryptoAPI.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
function boundedJson(response,max=8*1024*1024) {
  return readBytes(response,max).then(bytes=>{try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw new Error('The account response could not be read.');}});
}
async function readBytes(response,max) {
  const advertised=Number(response.headers.get('content-length'));
  if(advertised>max)throw new Error('The response is larger than the supported limit.');
  const reader=response.body?.getReader();if(!reader)return new Uint8Array();
  const parts=[];let count=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>max){await reader.cancel();throw new Error('The response is larger than the supported limit.');}parts.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(count);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}return bytes;
}
export class WorkspaceClient {
  constructor({apiURL,adapter,auth,fetcher=(...args)=>globalThis.fetch(...args),storage,databases,cryptoAPI=globalThis.crypto,recovery,onChange=()=>{},local=false}) {
    this.apiURL=validateApiURL(apiURL,local);this.adapter=adapter;this.auth=auth;this.fetcher=fetcher;this.storage=storage;this.databases=databases;this.crypto=cryptoAPI;this.recovery=recovery;this.onChange=onChange;
    this.session=null;this.generation=0;this.controllers=new Set();this.config=null;this.access=null;this.verifiedAt=0;this.records=[];this.binding=null;this.pending=null;this.busy=false;this.sawAuth=false;this.authEvents=0;this.authAction=0;
    this.assetCache=new Map();this.assetCacheScope='';
  }
  emit(){this.onChange(this.state());}
  state(){return {userId:this.session?.user?.id||'',email:this.session?.user?.email||'',configured:this.config?.configured===true,enabled:this.config?.enabled===true,access:this.access,verifiedAt:this.verifiedAt,records:[...this.records],binding:this.binding?{...this.binding}:null,busy:this.busy};}
  bindKey(){return this.session?.user?.id?'cw-work-binding-v1:'+this.adapter.id+':'+this.session.user.id:'';}
  assetCacheKey(){return this.session?.user?.id?'cw-work-assets-v1:'+JSON.stringify([this.apiURL,this.config?.supabase?.url||'',this.config?.mode||'',this.adapter.appId,this.session.user.id]):'';}
  loadAssetCache(){
    const scope=this.assetCacheKey();if(scope===this.assetCacheScope)return;
    this.assetCache.clear();this.assetCacheScope=scope;if(!scope)return;
    try{
      const raw=this.storage?.getItem(scope);if(!raw||raw.length>1048576)return;const saved=JSON.parse(raw);
      if(saved?.version!==1||!Array.isArray(saved.entries)||saved.entries.length>MAX_ASSET_CACHE)return;
      for(const item of saved.entries){
        if(!VALID_ID.test(item?.id||'')||!SHA256.test(item?.sha256||'')||typeof item.contentType!=='string'||item.contentType.length>200||!baseMime(item.contentType)||!Number.isSafeInteger(item.bytes)||item.bytes<0||item.bytes>104857600)continue;
        const entry={id:item.id.toLowerCase(),sha256:item.sha256,contentType:baseMime(item.contentType),bytes:item.bytes};
        this.assetCache.set(entry.id,{...entry,key:assetIdentity(entry.sha256,entry.contentType,entry.bytes)});
      }
    }catch{}
  }
  persistAssetCache(){
    try{const scope=this.assetCacheKey();if(scope&&scope===this.assetCacheScope)this.storage?.setItem(scope,JSON.stringify({version:1,entries:[...this.assetCache.values()].map(({id,sha256,contentType,bytes})=>({id,sha256,contentType,bytes}))}));}catch{}
  }
  readyAssetMatches(asset,metadata){return metadata?.state==='ready'&&metadata.id===asset.id&&metadata.appId===this.adapter.appId&&metadata.sha256===asset.sha256&&metadata.bytes===asset.blob.size&&baseMime(metadata.contentType)===baseMime(asset.mime||asset.blob.type||'application/octet-stream');}
  rememberAsset(asset,metadata,operation){
    operation.check();if(!this.readyAssetMatches(asset,metadata))return false;
    this.loadAssetCache();this.assetCache.delete(asset.id);
    const item={id:asset.id,sha256:asset.sha256,contentType:baseMime(metadata.contentType),bytes:metadata.bytes};
    this.assetCache.set(item.id,{...item,key:assetIdentity(item.sha256,item.contentType,item.bytes)});
    while(this.assetCache.size>MAX_ASSET_CACHE)this.assetCache.delete(this.assetCache.keys().next().value);
    this.persistAssetCache();return true;
  }
  forgetAsset(id){this.assetCache.delete(id);this.persistAssetCache();}
  useSession(session){
    const old=this.session?.user?.id||'',next=session?.user?.id||'';
    if(next!==old){this.generation++;for(const controller of this.controllers)controller.abort();this.controllers.clear();this.access=null;this.verifiedAt=0;this.records=[];this.binding=null;this.pending=null;this.busy=false;this.assetCache.clear();this.assetCacheScope='';}
    this.session=session;
    this.loadAssetCache();
    if(next!==old&&next){try{const saved=JSON.parse(this.storage?.getItem(this.bindKey())||'null');if(VALID_ID.test(saved?.id||'')&&Number.isSafeInteger(saved.revision)&&saved.revision>0)this.binding={id:saved.id,revision:saved.revision};}catch{}}
    this.emit();
  }
  async initialize(){
    const url=new URL(this.apiURL);url.searchParams.set('action','config');url.searchParams.set('appId',this.adapter.appId);
    const response=await this.fetcher(url.href,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});
    const config=await boundedJson(response,100000);if(!response.ok)throw new Error(config.message||config.error||'Account saving is not available yet.');
    this.config=config;
    if(!this.auth){this.emit();return config;}
    const version=this.generation;
    const subscription=this.auth.onAuthStateChange((event,session)=>{this.sawAuth=true;this.authEvents++;this.useSession(session);});
    this.subscription=subscription?.data?.subscription||subscription?.subscription;
    const {data,error}=await this.auth.getSession();
    if(!error&&!this.sawAuth&&version===this.generation)this.useSession(data?.session||null);
    this.emit();return config;
  }
  attachAuth(auth){this.auth=auth;}
  snapshot(){
    if(!VALID_ID.test(this.session?.user?.id||'')||!this.session?.access_token)throw Object.assign(new Error('Sign in to your account to continue.'),{status:401});
    const generation=this.generation,userId=this.session.user.id;
    return {generation,userId,check:()=>{if(generation!==this.generation||userId!==this.session?.user?.id)throw stale();}};
  }
  async request(action,body={},operation=this.snapshot()) {
    operation.check();const controller=new AbortController();this.controllers.add(controller);const timer=setTimeout(()=>controller.abort(),30000);
    try{
      const response=await this.fetcher(this.apiURL,{method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json','Authorization':'Bearer '+this.session.access_token},body:JSON.stringify({...body,action,appId:this.adapter.appId,expectedUserId:operation.userId}),signal:controller.signal});
      operation.check();const result=await boundedJson(response,Math.max(8*1024*1024,Number(this.config?.limits?.dataBytes)||0)+100000);operation.check();
      if(!response.ok){const text=response.status===409&&!action.startsWith('asset-')?'This saved workspace changed on another device. Open its latest version or save your work as a new copy.':result.message||result.error||'The account connection did not finish. Your work stays on this device.';throw Object.assign(new Error(text),{status:response.status,code:result.code||result.error});}
      if(result.userId&&result.userId!==operation.userId)throw stale();
      if(result.access){this.access=result.access;this.verifiedAt=Date.now();}
      return result;
    }catch(error){operation.check();if(error.name==='AbortError')throw new Error('The connection took too long. Your work is still on this device. Retry the same save to check its result.');throw error;}
    finally{clearTimeout(timer);this.controllers.delete(controller);}
  }
  async refresh(){const operation=this.snapshot(),records=[];let result;for(let offset=0;offset<500;offset+=100){result=await this.request('list',{adapterId:this.adapter.id,limit:100,offset},operation);operation.check();const page=Array.isArray(result.records)?result.records:[];records.push(...page);if(page.length<100)break;}this.records=records;if(this.binding&&!this.records.some(r=>r.id===this.binding.id)){this.binding=null;this.rememberBinding();}this.emit();return {...result,records};}
  rememberBinding(){try{const key=this.bindKey();if(key){if(this.binding)this.storage?.setItem(key,JSON.stringify(this.binding));else this.storage?.removeItem(key);}}catch{}}
  async run(callback){if(this.busy)throw new Error('Wait for the current save or restore to finish.');const operation=this.snapshot();this.busy=true;this.emit();try{return await callback(operation);}finally{if(operation.generation===this.generation){this.busy=false;this.emit();}}}
  context(operation){return {storage:this.storage,indexedDB:this.databases,expectedUserId:operation?.userId||'',assertCurrent:operation?.check||(()=>{})};}
  async capture(operation){const snapshot=await this.adapter.capture(this.context(operation));operation?.check();return snapshot;}
  async signIn(email,password){if(!this.auth)throw new Error('Account access is not configured.');const action=++this.authAction,events=this.authEvents;const {data,error}=await this.auth.signInWithPassword({email:safeText(email,320),password});if(action!==this.authAction)throw stale();if(error)throw new Error('Sign-in did not finish. Check your email and password, or use account recovery.');if(events===this.authEvents)this.useSession(data?.session||null);else if(this.session?.user?.id!==data?.session?.user?.id)throw stale();return this.refresh();}
  async signOut(){this.authAction++;this.useSession(null);if(this.auth){const {error}=await this.auth.signOut({scope:'local'});if(error)throw new Error('The session could not be closed. Please try signing out again.');}}
  checkWorkspaceSize(data){
    const configured=Number(this.config?.limits?.recordBytes),limit=Number.isSafeInteger(configured)&&configured>0?Math.min(configured,4194304):4194304;
    const bytes=new TextEncoder().encode(JSON.stringify(data)).byteLength;
    if(bytes>limit)throw new Error('This workspace is '+byteSize(bytes)+', above the current account limit of '+byteSize(limit)+'. Keep an editable device backup. No files have been uploaded by this save.');
  }
  async prepare(snapshot,title,asNew,operation){
    this.loadAssetCache();
    this.checkWorkspaceSize(snapshot.payload);
    const configured=Number(this.config?.limits?.assetBytes??this.config?.limits?.fileBytes),fileLimit=Number.isSafeInteger(configured)&&configured>0?Math.min(configured,104857600):104857600;
    for(const asset of snapshot.assets||[]){if(!(asset.blob instanceof Blob))throw new Error(fileLabel(asset)+' could not be prepared. Keep the original file.');if(asset.blob.size>fileLimit)throw new Error(fileLabel(asset)+' is '+byteSize(asset.blob.size)+', above the current file limit of '+byteSize(fileLimit)+'. Keep the original and an editable device backup. No files have been uploaded by this save.');}
    const assetInfo=[];
    for(const asset of snapshot.assets||[]){operation.check();let sha256;try{sha256=await digest(asset.blob,this.crypto);}catch(error){operation.check();throw new Error(fileLabel(asset)+' could not be read. Keep the original file and try again.',{cause:error});}operation.check();assetInfo.push({...asset,sha256});}
    const link=!asNew&&this.binding;
    const fingerprint=JSON.stringify([operation.userId,this.adapter.id,title,link?.id||'',link?.revision||0,snapshot.payload,assetInfo.map(a=>[a.localKey,a.sha256,a.mime,a.blob.size])]);
    if(this.pending?.fingerprint===fingerprint){this.checkWorkspaceSize(this.pending.body.data);return this.pending;}
    const data=clone(snapshot.payload),assetIds=[],assets=[],used=new Map(),references=assetReferences(data);
    for(const asset of assetInfo){
      const refs=references.filter(ref=>ref.key===asset.localKey);
      if(!refs.length)throw new Error('An attached file has no workspace reference. Your work has not been uploaded.');
      const key=assetIdentity(asset.sha256,asset.mime||asset.blob.type||'application/octet-stream',asset.blob.size);
      const signature=JSON.stringify([refs[0].mime,refs[0].name,refs[0].encoding]);
      if(refs.some(ref=>JSON.stringify([ref.mime,ref.name,ref.encoding])!==signature||ref.size!==asset.blob.size))throw new Error('An attached file has inconsistent workspace metadata. Your work has not been uploaded.');
      // Content can be reused across record copies or renamed files. Within one
      // payload, keep different native name/encoding descriptors on distinct
      // UUIDs so a single marker key always has unambiguous restore metadata.
      const same=assets.find(item=>item.cacheKey===key&&item.signature===signature);
      const cached=[...this.assetCache.values()].reverse().find(item=>item.key===key&&(!used.has(item.id)||used.get(item.id)===key+signature));
      const id=same?.id||cached?.id||this.crypto.randomUUID();
      if(!used.has(id)){used.set(id,key+signature);assetIds.push(id);assets.push({...asset,id,cacheKey:key,signature,complete:false});}
      for(const ref of refs)ref.key=id;
    }
    if(assetReferences(data).some(ref=>!assetIds.includes(ref.key)))throw new Error('A saved file reference could not be matched. Your work has not been uploaded.');
    this.checkWorkspaceSize(data);
    this.pending={fingerprint,body:{id:link?.id||this.crypto.randomUUID(),title,data,assetIds,expectedRevision:link?.revision||0},assets};return this.pending;
  }
  replacePendingAsset(asset,pending){
    const previous=asset.id;this.forgetAsset(previous);asset.id=this.crypto.randomUUID();asset.complete=false;
    for(const ref of assetReferences(pending.body.data))if(ref.key===previous)ref.key=asset.id;
    pending.body.assetIds=[...new Set(pending.assets.map(item=>item.id))];
  }
  async uploadAsset(asset,operation,pending=this.pending){
    let reserved;
    for(let attempt=0;attempt<2;attempt++){
      try{reserved=await this.request('asset-reserve',{id:asset.id,contentType:asset.mime||asset.blob.type||'application/octet-stream',bytes:asset.blob.size,sha256:asset.sha256},operation);operation.check();}
      catch(error){operation.check();if(attempt===0&&pending&&[404,409].includes(error.status)){this.replacePendingAsset(asset,pending);continue;}throw error;}
      if(reserved.asset?.state!=='ready')break;
      if(this.rememberAsset(asset,reserved.asset,operation)){asset.complete=true;return;}
      if(attempt===0&&pending){this.replacePendingAsset(asset,pending);continue;}
      throw new Error('The saved file identity could not be verified. Your original file stays on this device.');
    }
    const upload=reserved.upload;
    if(!upload?.url)throw new Error('The upload could not be prepared. Your original file stays on this device.');
    const url=trustedStorageURL(upload.url,this.config?.supabase?.url),controller=new AbortController();this.controllers.add(controller);const timer=setTimeout(()=>controller.abort(),180000);
    try{
      const response=await this.fetcher(url,{method:upload.method||'PUT',credentials:'omit',headers:{'Content-Type':asset.mime||asset.blob.type||'application/octet-stream','x-upsert':'false'},body:asset.blob,signal:controller.signal});operation.check();
      // An interrupted response may leave the immutable object in storage. The
      // server checks its actual metadata before accepting an upload retry.
      if(!response.ok&&![400,409].includes(response.status))throw new Error('The file upload did not finish. Retry this save to continue.');
      const completed=await this.request('asset-complete',{id:asset.id},operation);operation.check();
      if(!this.rememberAsset(asset,completed.asset,operation))throw new Error('The completed file identity could not be verified. Your original file stays on this device.');
      asset.complete=true;
    }finally{clearTimeout(timer);this.controllers.delete(controller);}
  }
  async save(title,{asNew=false}={}){return this.run(async operation=>{
    title=safeText(title);if(!title)throw new Error('Give this saved workspace a title.');
    const status=await this.request('status',{},operation);if(status.access?.writable!==true&&status.access?.canWrite!==true)throw new Error('Account saving is not active for this app. Review your account options to continue.');
    const snapshot=await this.capture(operation),pending=await this.prepare(snapshot,title,asNew,operation);
    // Even cached and pending-ready files are revalidated against the current
    // owner/app/mode before every record save. The server protects references.
    for(const asset of pending.assets){try{await this.uploadAsset(asset,operation,pending);}catch(error){operation.check();throw Object.assign(new Error(fileLabel(asset)+' could not be saved: '+error.message+' Your original file and device workspace are kept.',{cause:error}),{status:error.status,code:error.code});}}
    const result=await this.request('save',pending.body,operation);operation.check();const record=result.record;
    if(!VALID_ID.test(record?.id||'')||!Number.isSafeInteger(record.revision)||record.revision<1)throw new Error('The save response was incomplete. Retry this save to check the result.');
    this.binding={id:record.id,revision:record.revision};this.rememberBinding();this.pending=null;this.records=[record,...this.records.filter(r=>r.id!==record.id)];this.emit();return record;
  });}
  async downloadAsset(key,expected,operation){
    const result=await this.request('asset-download',{id:key},operation);operation.check();const url=trustedStorageURL(result.download?.url||result.url,this.config?.supabase?.url);
    const response=await this.fetcher(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(60000)});operation.check();if(!response.ok)throw new Error('An original file could not be downloaded. Your current workspace has not been replaced.');
    const bytes=await readBytes(response,Math.min(Number(expected?.size)||100*1024*1024,100*1024*1024));operation.check();
    if(Number.isSafeInteger(expected?.size)&&bytes.length!==expected.size)throw new Error('A saved file is incomplete. Your current workspace has not been replaced.');
    const blob=new Blob([bytes],{type:expected?.mime||result.asset?.contentType||'application/octet-stream'});
    if(result.asset?.sha256){const sha256=await digest(blob,this.crypto);operation.check();if(sha256!==result.asset.sha256)throw new Error('A saved file failed its integrity check. Your current workspace has not been replaced.');this.rememberAsset({id:key,sha256,mime:blob.type,blob},result.asset,operation);}
    operation.check();return blob;
  }
  async open(recordId){return this.run(async operation=>{
    if(!this.recovery)throw new Error('Recovery storage is unavailable. Keep a backup before opening another workspace.');
    const result=await this.request('get',{id:recordId},operation),record=result.record;operation.check();
    if(record?.data?.adapterId!==this.adapter.id)throw new Error('Open this saved work in its original app.');
    const current=await this.capture(operation);await this.recovery.put(operation.userId,this.adapter.id,current);operation.check();
    const refs=assetReferences(record.data),cache=new Map();
    for(const ref of refs)if(!cache.has(ref.key))cache.set(ref.key,await this.downloadAsset(ref.key,ref,operation));
    operation.check();await this.adapter.restore(record.data,{...this.context(operation),assetBlob:async key=>{operation.check();const blob=cache.get(key);if(!blob)throw new Error('A saved file is missing.');return blob;}});operation.check();
    this.binding={id:record.id,revision:record.revision};this.rememberBinding();this.pending=null;return record;
  });}
  async recover(){return this.run(async operation=>{const saved=await this.recovery?.get(operation.userId,this.adapter.id);operation.check();if(!saved)throw new Error('There is no previous device workspace to restore.');const assets=new Map((saved.assets||[]).map(a=>[a.localKey,a.blob]));await this.adapter.restore(saved.payload,{...this.context(operation),assetBlob:async key=>{operation.check();return assets.get(key);}});operation.check();this.binding=null;this.rememberBinding();return true;});}
  async remove(record){return this.run(async operation=>{await this.request('delete',{id:record.id,expectedRevision:record.revision},operation);operation.check();this.records=this.records.filter(r=>r.id!==record.id);if(this.binding?.id===record.id){this.binding=null;this.rememberBinding();}this.emit();});}
  async listUnusedAssets(){return this.run(async operation=>{
    const assets=[],seen=new Set();let offset=0;
    const configured=Number(this.config?.limits?.assetsPerAccount),maximum=Number.isSafeInteger(configured)&&configured>0?Math.min(configured,10000):10000;
    while(offset<maximum){
      const limit=Math.min(100,maximum-offset),result=await this.request('assets-list',{limit,offset},operation);operation.check();
      if(!Array.isArray(result.assets))throw new Error('The unused-file list could not be read.');
      for(const asset of result.assets){if(!VALID_ID.test(asset?.id||'')||asset.appId!==this.adapter.appId)throw new Error('The unused-file list contains an unexpected file.');if(!seen.has(asset.id)){seen.add(asset.id);assets.push(asset);}}
      if(result.nextOffset===null||result.assets.length<limit)break;
      const next=result.nextOffset===undefined?offset+limit:result.nextOffset;
      if(!Number.isSafeInteger(next)||next<=offset||next>10000)throw new Error('The unused-file list could not be continued.');offset=next;
    }
    return assets;
  });}
  async removeUnusedAsset(id){return this.run(async operation=>{
    if(!VALID_ID.test(id||''))throw new Error('Choose an unused file from this account.');
    const result=await this.request('asset-delete',{id},operation);operation.check();
    if(result.deleted!==true)throw new Error('File cleanup has not finished. Please try again.');
    this.forgetAsset(id);if(this.pending?.assets.some(asset=>asset.id===id))this.pending=null;return result;
  });}
  async exportRecord(recordId){return this.run(async operation=>{const {record}=await this.request('get',{id:recordId},operation);const assets=[];for(const ref of assetReferences(record.data)){if(assets.some(a=>a.localKey===ref.key))continue;assets.push({localKey:ref.key,mime:ref.mime,name:ref.name,blob:await this.downloadAsset(ref.key,ref,operation)});}return {payload:record.data,assets};});}
  destroy(){this.generation++;for(const c of this.controllers)c.abort();this.controllers.clear();this.subscription?.unsubscribe();this.session=null;this.pending=null;this.records=[];this.assetCache.clear();this.assetCacheScope='';}
}
export class BrowserRecovery {
  constructor(indexedDB){this.indexedDB=indexedDB;}
  async database(){if(!this.indexedDB)throw new Error('This browser cannot keep a recovery copy. Your current workspace has not been replaced.');return new Promise((resolve,reject)=>{const request=this.indexedDB.open('cw-work-recovery-v1',1);request.onupgradeneeded=()=>request.result.createObjectStore('checkpoints');request.onerror=()=>reject(new Error('A recovery copy could not be kept. Free some device storage before opening another workspace.'));request.onsuccess=()=>resolve(request.result);request.onblocked=()=>reject(new Error('Close another app tab before opening a workspace.'));});}
  async put(userId,adapterId,snapshot){const db=await this.database();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('checkpoints','readwrite');tx.objectStore('checkpoints').put({createdAt:new Date().toISOString(),...snapshot},userId+':'+adapterId);tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(new Error('A recovery copy could not be kept. Your current workspace has not been replaced.'));});}finally{db.close();}}
  async get(userId,adapterId){const db=await this.database();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('checkpoints','readonly'),request=tx.objectStore('checkpoints').get(userId+':'+adapterId);request.onsuccess=()=>resolve(request.result||null);request.onerror=()=>reject(new Error('The previous workspace could not be read.'));});}finally{db.close();}}
}
