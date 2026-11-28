/* Native saved-work transport. This module is deliberately independent of auth,
 * billing, browser UI, and app code, so the same validator runs in the gateway.
 * Only registered native keys and stores can cross this boundary. */
export const SCHEMA = 'cw-app-workspace';
export const LIMITS = Object.freeze({depth:32,nodes:250000,array:20000,string:2000000,jsonBytes:16000000,assets:1000,assetBytes:128*1024*1024,totalAssetBytes:512*1024*1024});
const FORBIDDEN = new Set(['__proto__','prototype','constructor']);
const encoder = new TextEncoder();
const own = (value,key) => Object.prototype.hasOwnProperty.call(value,key);
export const isPlain = value => !!value && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
export function expect(ok,message) { if (!ok) throw new Error(message); }
export function object(value,label='record') { expect(isPlain(value),`Invalid ${label}.`); return value; }
export function array(value,label='records',max=LIMITS.array) { expect(Array.isArray(value)&&value.length<=max,`Invalid ${label}.`); return value; }
export function string(value,label='text',max=LIMITS.string) { expect(typeof value==='string'&&value.length<=max,`Invalid ${label}.`); return value; }
export function fields(value,names,kind='string') { object(value); for (const key of names) if (own(value,key)) expect(typeof value[key]===kind,`Invalid ${key}.`); }
export function ids(records,label='records',required=true) { const seen=new Set(); for(const record of array(records,label)) { object(record,label); if (!required&&!own(record,'id')) continue; const id=string(record.id,`${label} id`,500); expect(id.length>0&&!seen.has(id),`Duplicate or missing ${label} id.`); seen.add(id); } }
function exactKeys(value,keys,label) { object(value,label); expect(Object.keys(value).length===keys.length&&keys.every(key=>own(value,key)),`Invalid ${label} fields.`); }
const MIME=/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*(?:;[a-z0-9!#$&^_.+="' ,:()/-]+)*$/i;
function marker(value) { return isPlain(value)&&own(value,'__cwAsset'); }
function validateAsset(value) {
  exactKeys(value,['__cwAsset'],'asset reference');
  const a=value.__cwAsset;
  exactKeys(a,['key','mime','name','size','encoding'],'asset metadata');
  expect(typeof a.key==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(a.key),'Invalid asset key.');
  expect(typeof a.mime==='string'&&a.mime.length<=160&&MIME.test(a.mime),'Invalid asset content type.');
  string(a.name,'asset filename',255);
  expect(Number.isSafeInteger(a.size)&&a.size>=0&&a.size<=LIMITS.assetBytes,'Invalid asset size.');
  expect(['blob','data-url','base64'].includes(a.encoding),'Invalid asset encoding.');
  return a;
}
/** Returns one immutable-by-convention descriptor per unique key. No file data. */
export function assetRefs(payload) {
  const refs=new Map();
  function walk(value) {
    if (value===null||typeof value!=='object') return;
    if(marker(value)) {
      const a=validateAsset(value), prior=refs.get(a.key);
      expect(!prior||['key','mime','name','size','encoding'].every(key=>prior[key]===a[key]),'An asset key has conflicting metadata.');
      if (!prior) refs.set(a.key,{...a});
      return;
    }
    for(const child of Object.values(value)) walk(child);
  }
  walk(payload);
  expect(refs.size<=LIMITS.assets,'This workspace contains too many files.');
  expect([...refs.values()].reduce((sum,a)=>sum+a.size,0)<=LIMITS.totalAssetBytes,'This workspace contains too much file data.');
  return [...refs.values()];
}
export const walkAssetRefs=assetRefs;
export function validateTree(value) {
  let nodes=0; const active=new WeakSet();
  function walk(v,depth) {
    expect(++nodes<=LIMITS.nodes&&depth<=LIMITS.depth,'This workspace is too deeply nested or too large.');
    if(v===null||typeof v==='boolean') return;
    if(typeof v==='number') { expect(Number.isFinite(v),'Invalid numeric value.'); return; }
    if(typeof v==='string') { string(v); return; }
    expect(typeof v==='object'&&!active.has(v),'Unsupported or cyclic workspace value.');
    expect(Array.isArray(v)||isPlain(v),'Unsupported workspace object.');
    active.add(v);
    if(Array.isArray(v)) array(v);
    else for(const key of Object.keys(v)) expect(!FORBIDDEN.has(key)&&key.length<=1024,'Unsafe workspace field.');
    if(marker(v)) validateAsset(v);
    for(const child of Object.values(v)) walk(child,depth+1);
    active.delete(v);
  }
  walk(value,0);
  expect(encoder.encode(JSON.stringify(value)).byteLength<=LIMITS.jsonBytes,'This workspace is too large.');
  assetRefs(value);
  return true;
}
function keyOK(key) { return (typeof key==='string'&&key.length>0&&key.length<=1024&&!FORBIDDEN.has(key))||(typeof key==='number'&&Number.isFinite(key)); }
const keyEqual=(a,b)=>typeof a===typeof b&&a===b;
export function storeKey(spec) { return `${spec.name}/${spec.store}`; }
function acceptsStoreKey(spec,key) { return keyOK(key)&&(!spec.keys||spec.keys.some(k=>keyEqual(k,key)))&&(!spec.keyPattern||spec.keyPattern.test(String(key))); }
function storageRule(def,key) { return def.storage?.[key]||def.dynamicStorage?.find(rule=>rule.pattern.test(key)); }
function storageKeys(def,storage) {
  const keys=new Set(Object.keys(def.storage||{}));
  if(def.dynamicStorage?.length) for(let i=0;i<storage.length;i++) { const key=storage.key(i); if(typeof key==='string'&&storageRule(def,key)) keys.add(key); }
  expect(keys.size<=2000,'This app has too many saved-work keys.');
  return [...keys].sort();
}
function checked(def,payload) {
  validateTree(payload);
  exactKeys(payload,['schema','version','appId','adapterId','adapterVersion','storage','databases'],'workspace');
  expect(payload.schema===SCHEMA&&payload.version===1&&payload.appId===def.appId&&payload.adapterId===def.id&&payload.adapterVersion===1,'This saved workspace belongs to a different app or version.');
  object(payload.storage,'local workspace'); object(payload.databases,'workspace databases');
  for(const key of Object.keys(def.storage||{})) expect(own(payload.storage,key),`Missing registered app data: ${key}.`);
  for(const [key,value] of Object.entries(payload.storage)) {
    const rule=storageRule(def,key);
    expect(rule,`Unregistered app data: ${key}.`);
    if(value!==null) {
      if(rule.encoding==='string') string(value,`${key} text`,rule.max||200000);
      rule.validate?.(value,key,payload);
    }
  }
  const specs=new Map((def.databases||[]).map(spec=>[storeKey(spec),spec]));
  expect(Object.keys(payload.databases).length===specs.size,'Missing or unexpected workspace database.');
  for(const [key,rows] of Object.entries(payload.databases)) {
    const spec=specs.get(key); expect(spec,`Unregistered workspace database: ${key}.`);
    const seen=new Set();
    for(const row of array(rows,`${key} records`,spec.maxRecords||LIMITS.array)) {
      exactKeys(row,['key','value'],'database row');
      expect(acceptsStoreKey(spec,row.key),'Unexpected database record key.');
      const signature=JSON.stringify([typeof row.key,row.key]); expect(!seen.has(signature),'Duplicate database record.'); seen.add(signature);
      if(spec.keyPath) { object(row.value,'database record'); expect(keyEqual(row.value[spec.keyPath],row.key),'Database record ID does not match its original key.'); }
      spec.validate?.(row.value,row.key,payload);
    }
  }
  def.validate?.(payload);
  return true;
}
function guard(context) { context.assertCurrent?.(); }
function nativeStorage(context) { const storage=context.storage||globalThis.localStorage; expect(storage&&typeof storage.getItem==='function','Browser storage is unavailable.'); return storage; }
function base64Bytes(text) {
  // A repeated four-character regex group overflows V8's regex stack on normal
  // multi-megabyte attachments. Keep validation linear with bounded padding.
  expect(typeof text==='string'&&text.length<=Math.ceil(LIMITS.assetBytes/3)*4&&text.length%4===0&&!/[^A-Za-z0-9+/=]/.test(text),'Invalid embedded file.');
  const padding=text.indexOf('=');
  expect(padding===-1||(padding>=text.length-2&&/^={1,2}$/.test(text.slice(padding))),'Invalid embedded file padding.');
  const binary=atob(text); const bytes=new Uint8Array(binary.length); for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i); return bytes;
}
function bytesBase64(bytes) { let out=''; const step=32768; for(let i=0;i<bytes.length;i+=step) out+=String.fromCharCode(...bytes.subarray(i,i+step)); return btoa(out); }
function fileName(parent,path) { const name=parent?.name||parent?.filename||parent?.fileName||path.split('.').at(-1)||'attachment'; return String(name).slice(0,255); }
async function packAssets(value,context,options={}) {
  const assets=[],byHash=new Map(); let serial=0,total=0;
  async function add(blob,encoding,name) {
    expect(blob.size<=LIMITS.assetBytes,'An attached file exceeds the workspace file limit.');
    const mime=blob.type||'application/octet-stream'; expect(MIME.test(mime),'An attached file has an invalid content type.');
    const bytes=new Uint8Array(await blob.arrayBuffer()); guard(context);
    let digest='';
    if(globalThis.crypto?.subtle) { digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join(''); guard(context); }
    const identity=digest&&JSON.stringify([digest,mime,name,encoding]);
    if(identity&&byHash.has(identity)) return {__cwAsset:{...byHash.get(identity)}};
    const key=`local-${++serial}-${digest||Date.now().toString(36)}`;
    const metadata={key,mime,name,size:blob.size,encoding};
    total+=blob.size; expect(total<=LIMITS.totalAssetBytes&&assets.length<LIMITS.assets,'This workspace has too much attached file data.');
    assets.push({localKey:key,blob,mime,name}); if(identity) byHash.set(identity,metadata);
    return {__cwAsset:{...metadata}};
  }
  const active=new WeakSet(); let count=0;
  async function walk(v,path='',parent=null,depth=0) {
    expect(++count<=LIMITS.nodes&&depth<=LIMITS.depth,'This workspace is too large.');
    if(typeof Blob!=='undefined'&&v instanceof Blob) return add(v,'blob',typeof v.name==='string'?v.name:fileName(parent,path));
    if(typeof v==='string') {
      if(/^data:/i.test(v)) {
        const match=/^data:([^,]*);base64,([\s\S]*)$/i.exec(v);
        if(match) return add(new Blob([base64Bytes(match[2])],{type:match[1]||'application/octet-stream'}),'data-url',fileName(parent,path));
      }
      if(options.rawBase64&&path.endsWith('.data')&&isPlain(parent)&&typeof parent.type==='string'&&MIME.test(parent.type)&&Number.isSafeInteger(parent.size)) {
        const bytes=base64Bytes(v); expect(bytes.length===parent.size,'An embedded file size does not match its bytes.');
        return add(new Blob([bytes],{type:parent.type}),'base64',fileName(parent,path));
      }
      string(v); return v;
    }
    if(v===null||typeof v==='number'||typeof v==='boolean') return v;
    expect(v&&typeof v==='object'&&!active.has(v)&&(Array.isArray(v)||isPlain(v)),'Unsupported native app data.');
    expect(!marker(v),'Native app data contains a reserved asset marker.');
    active.add(v); const out=Array.isArray(v)?[]:{};
    if(Array.isArray(v)) array(v);
    for(const [key,child] of Object.entries(v)) { expect(!FORBIDDEN.has(key),'Unsafe native app field.'); out[key]=await walk(child,`${path}.${key}`,v,depth+1); }
    active.delete(v); return out;
  }
  const payload=await walk(value); guard(context); return {payload,assets};
}
async function unpackAssets(payload,context) {
  const resolved=new Map();
  // Complete every fetch, byte-count check, and re-encoding before any native write.
  for(const ref of assetRefs(payload)) {
    expect(typeof context.assetBlob==='function','This workspace needs its attached files.');
    const blob=await context.assetBlob(ref.key); guard(context);
    expect(typeof Blob!=='undefined'&&blob instanceof Blob&&blob.size===ref.size,'An attached file is missing or has the wrong size.');
    const bytes=new Uint8Array(await blob.arrayBuffer()); guard(context);
    const value=ref.encoding==='blob'?new Blob([bytes],{type:ref.mime}):ref.encoding==='base64'?bytesBase64(bytes):`data:${ref.mime};base64,${bytesBase64(bytes)}`;
    resolved.set(ref.key,value);
  }
  function walk(v) { if(marker(v)) return resolved.get(v.__cwAsset.key); if(Array.isArray(v)) return v.map(walk); if(isPlain(v)) return Object.fromEntries(Object.entries(v).map(([key,child])=>[key,walk(child)])); return v; }
  return walk(payload);
}
function factory(context) { const idb=context.indexedDB||globalThis.indexedDB; expect(idb&&typeof idb.open==='function','IndexedDB is unavailable in this browser.'); return idb; }
function requestResult(request) { return new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||new Error('Could not read app storage.'));}); }
function transactionDone(transaction) { return new Promise((resolve,reject)=>{transaction.oncomplete=()=>resolve();transaction.onabort=transaction.onerror=()=>reject(transaction.error||new Error('Could not update app storage.'));}); }
async function openNative(spec,context,create=false) {
  const idb=factory(context); guard(context);
  if(typeof idb.databases==='function') {
    const databases=await idb.databases(); guard(context);
    if(!databases.some(item=>item.name===spec.name)&&!create) return null;
  }
  return new Promise((resolve,reject)=>{
    let absent=false,created=false,settled=false;
    const req=idb.open(spec.name);
    req.onblocked=()=>{settled=true;reject(new Error('Close another tab using this app before restoring.'));};
    req.onupgradeneeded=()=>{
      if(settled){req.transaction.abort();return;}
      if(!create) {absent=true;req.transaction.abort();return;}
      try {
        guard(context); expect(spec.version===1,'This app needs its native database initializer before restore.');
        req.result.createObjectStore(spec.store,spec.keyPath?{keyPath:spec.keyPath}:undefined);
        for(const index of spec.indexes||[]) req.transaction.objectStore(spec.store).createIndex(index.name,index.keyPath,index.options);
        created=true;
      } catch(error) { req.transaction.abort(); settled=true;reject(error); }
    };
    req.onerror=()=>{if(settled)return;settled=true;absent?resolve(null):reject(req.error||new Error('Could not open app storage.'));};
    req.onsuccess=()=>{
      const db=req.result;
      if(settled) {db.close();return;}
      try {
        guard(context);
        expect(db.version===spec.version&&db.objectStoreNames.contains(spec.store),'The app database version is unsupported.');
        const store=db.transaction(spec.store,'readonly').objectStore(spec.store);
        expect((store.keyPath||null)===(spec.keyPath||null),'The app database schema has changed.');
        settled=true;resolve({db,created});
      } catch(error) {db.close();settled=true;reject(error);}
    };
  });
}
async function readNative(spec,context) {
  if(context.databaseNames?.[spec.name]) spec={...spec,name:context.databaseNames[spec.name]};
  if(context.databaseIO) {const result=await context.databaseIO.read(spec);guard(context);return result;}
  const opened=await openNative(spec,context);guard(context); if(!opened) return {exists:false,rows:[]};
  const {db}=opened;
  try {
    const tx=db.transaction(spec.store,'readonly'), done=transactionDone(tx), store=tx.objectStore(spec.store);
    const [keys,values]=await Promise.all([requestResult(store.getAllKeys()),requestResult(store.getAll()),done]);guard(context);
    if(spec.strictKeys) expect(keys.every(key=>acceptsStoreKey(spec,key)),'This app has a file record with an unsupported key; its original storage was left unchanged.');
    return {exists:true,rows:keys.map((key,i)=>({key,value:values[i]})).filter(row=>acceptsStoreKey(spec,row.key))};
  } finally {db.close();}
}
async function writeNative(spec,snapshot,context,{rollback=false}={}) {
  if(context.databaseNames?.[spec.name]) spec={...spec,name:context.databaseNames[spec.name]};
  const current=rollback?{...context,assertCurrent:undefined}:context;
  guard(current);
  if(current.databaseIO) {await current.databaseIO.write(spec,snapshot);guard(current);return;}
  if(!snapshot.exists) {
    const existing=await openNative(spec,current);guard(current); if(!existing) return;
    existing.db.close();
    // This branch is used only to undo a database created by this restore.
    const req=factory(current).deleteDatabase(spec.name);
    await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve();req.onerror=()=>reject(req.error||new Error('Could not remove the incomplete restored database.'));req.onblocked=()=>reject(new Error('Close other app tabs before recovering the incomplete restore.'));});guard(current);return;
  }
  const opened=await openNative(spec,current,true);guard(current);
  const {db}=opened;
  let tx,done;
  try {
    guard(current); tx=db.transaction(spec.store,'readwrite');done=transactionDone(tx);done.catch(()=>{});const store=tx.objectStore(spec.store);
    // Delete only registered rows. Shared stores may contain unrelated app data.
    const keys=await requestResult(store.getAllKeys());
    guard(current);
    if(spec.strictKeys)expect(keys.every(key=>acceptsStoreKey(spec,key)),'This app has a file record with an unsupported key; its original storage was left unchanged.');
    for(const key of keys) if(acceptsStoreKey(spec,key)){guard(current);store.delete(key);}
    for(const row of snapshot.rows){guard(current);spec.keyPath?store.put(row.value):store.put(row.value,row.key);}
    await done;guard(current);
  } catch(error) {try{tx?.abort();}catch{}await done?.catch(()=>{});throw error;} finally {db.close();}
}
export function makeAdapter(definition) {
  const def={...definition};
  const adapter={
    id:def.id,appId:def.appId,label:def.label,version:1,
    ready:false,
    scope:Object.freeze({implementation:'complete-native-saved-work',activation:'requires-deployed-verification',reloadAfterRestore:true,...def.scope}),
    storageKeys:Object.freeze(Object.keys(def.storage||{})),
    databaseStores:Object.freeze((def.databases||[]).map(storeKey)),
    validate(payload){return checked(def,payload);},
    async capture(context={}) {
      if(def.runtime) context=def.runtime(context);
      guard(context); const storage=nativeStorage(context),native={schema:SCHEMA,version:1,appId:def.appId,adapterId:def.id,adapterVersion:1,storage:{},databases:{}};
      // Apps can flush an explicitly registered draft hook before capture.
      if(context.flush) {await context.flush(def.id);guard(context);}
      let cleanup;
      try {
        if(def.beforeCapture) {cleanup=await def.beforeCapture(context);guard(context);}
        for(const key of storageKeys(def,storage)) {
          guard(context); const raw=storage.getItem(key),rule=storageRule(def,key);
          if(raw===null) native.storage[key]=null;
          else if(rule.encoding==='string') native.storage[key]=raw;
          else {try {native.storage[key]=JSON.parse(raw);} catch {throw new Error(`This app's saved data is not readable: ${key}.`);}}
        }
        for(const spec of def.databases||[]) {const snapshot=await readNative(spec,context);guard(context);native.databases[storeKey(spec)]=snapshot.rows;}
        const result=await packAssets(native,context,{rawBase64:def.rawBase64});guard(context);
        checked(def,result.payload); return result;
      } finally {
        // A native bridge may stage one-shot records for deliberate capture.
        // Its exact-value cleanup also runs if validation or the guard fails.
        if(typeof cleanup==='function') {await cleanup();guard(context);}
      }
    },
    async restore(payload,context={}) {
      if(def.runtime) context=def.runtime(context);
      checked(def,payload);guard(context);
      const native=await unpackAssets(payload,context);guard(context);
      const storage=nativeStorage(context), beforeStorage=new Map(), beforeDB=new Map(), changedDB=[];
      const allKeys=new Set([...storageKeys(def,storage),...Object.keys(native.storage)]);
      for(const key of allKeys) {guard(context);beforeStorage.set(key,storage.getItem(key));}
      for(const spec of def.databases||[]) {beforeDB.set(storeKey(spec),await readNative(spec,context));guard(context);}
      // Serialization and quota-sized values are prepared before the first write.
      const updates=[...allKeys].map(key=>{const value=native.storage[key]??null;return [key,value===null?null:storageRule(def,key).encoding==='string'?value:JSON.stringify(value)];});
      let storageStarted=false;
      try {
        for(const spec of def.databases||[]) {
          guard(context); const key=storeKey(spec),rows=native.databases[key],prior=beforeDB.get(key);
          if(!prior.exists&&!rows.length) continue;
          // Add before awaiting: even a completed transaction can fail its guard.
          changedDB.push(spec);await writeNative(spec,{exists:true,rows},context);guard(context);
        }
        for(const [key,value] of updates) {guard(context);storageStarted=true;value===null?storage.removeItem(key):storage.setItem(key,value);}
        guard(context);
        return {restored:true,reloadRequired:true,appId:def.appId,adapterId:def.id};
      } catch(cause) {
        const rollbackErrors=[];
        if(storageStarted) for(const [key,value] of beforeStorage) {try {value===null?storage.removeItem(key):storage.setItem(key,value);}catch(error){rollbackErrors.push(error);}}
        for(const spec of changedDB.reverse()) {try {await writeNative(spec,beforeDB.get(storeKey(spec)),context,{rollback:true});}catch(error){rollbackErrors.push(error);}}
        if(rollbackErrors.length) {const error=new Error('Restore stopped. Some local data could not be rolled back; keep the recovery copy before continuing.',{cause});error.rollbackErrors=rollbackErrors;error.recoveryRequired=true;throw error;}
        throw cause;
      }
    },
    summary(payload) {checked(def,payload);return def.summary?def.summary(payload):{title:def.label,detail:'Complete saved workspace',assets:assetRefs(payload).length};}
  };
  return Object.freeze(adapter);
}
