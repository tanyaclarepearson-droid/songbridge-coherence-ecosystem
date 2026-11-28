import {expect,object,array,string,ids,fields} from './engine.mjs';
import {json,version,requiredText,file,summary,count} from './catalog.mjs';
const KEY='cw-personal-workspace-v1',MEDIA='cw-planning-media-v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function studioState(v){version(v,1,'Personal Studio');for(const key of ['resources','experiments','plans'])ids(array(v[key],key,20000),key);if(v.studio!==undefined)object(v.studio);for(const plan of v.plans)fields(plan,['id','title']);}
function runtime(context){
  const membership=context.studioMembership||globalThis.CWStudioMembership;
  const namespace=context.studioStorage||globalThis.CWStudioStorage;
  expect(membership&&UUID.test(membership.userId||'')&&context.expectedUserId===membership.userId&&((membership?.active===true&&Date.parse(membership.currentPeriodEnd)>Date.now())||(membership?.complimentary?.studioActive===true&&membership.accessValidUntil>Date.now()))&&namespace?.key===`${KEY}:${membership.userId}`&&namespace?.media===`${MEDIA}:${membership.userId}`,'Open Personal Studio with the same verified, active member account before saving its workspace.');
  const storage=context.storage||globalThis.localStorage,physicalKey=namespace.key,owner=membership.userId;
  expect(storage&&typeof storage.getItem==='function','Studio browser storage is unavailable.');
  const originalGuard=context.assertCurrent;
  const guard=()=>{
    originalGuard?.();
    const current=context.studioMembership||globalThis.CWStudioMembership,currentNames=context.studioStorage||globalThis.CWStudioStorage;
    expect(current?.userId===owner&&context.expectedUserId===owner&&((current?.active===true&&Date.parse(current.currentPeriodEnd)>Date.now())||(current?.complimentary?.studioActive===true&&current.accessValidUntil>Date.now()))&&currentNames?.key===physicalKey&&currentNames?.media===namespace.media,'The Studio account or membership changed. Reopen the workspace before continuing.');
  };
  // Only this account's one native key is visible to the generic engine.
  const scoped={get length(){return 1;},key:i=>i===0?KEY:null,getItem:key=>{expect(key===KEY,'Unregistered Studio key.');return storage.getItem(physicalKey);},setItem:(key,value)=>{expect(key===KEY,'Unregistered Studio key.');storage.setItem(physicalKey,value);},removeItem:key=>{expect(key===KEY,'Unregistered Studio key.');storage.removeItem(physicalKey);}};
  return {...context,storage:scoped,databaseNames:{[MEDIA]:namespace.media},assertCurrent:guard};
}
export const personalStudioDefinition={
  id:'personal_studio',appId:'personal_studio',label:'Personal Studio',runtime,
  storage:{[KEY]:json(studioState)},
  databases:[{name:MEDIA,version:1,store:'attachments',keyPath:'id',indexes:[{name:'planId',keyPath:'planId',options:{unique:false}}],validate:v=>{requiredText(v,['id','planId','name','type','created']);expect(v.blob?.__cwAsset?.encoding==='blob','A plan attachment is incomplete.');}}],
  scope:{included:['all saved planning, resources, and experiments','studio preferences and intention','original plan attachments','reviewed app connections saved in plans'],excluded:['unsaved modal edits','credentials','other accounts or pre-membership legacy storage'],membershipRequired:true,accountScopedNativeStorage:true},
  summary:p=>{const v=p.storage[KEY];return summary('Personal Studio workspace',{'plans':count(v?.plans),'resources':count(v?.resources),'experiments':count(v?.experiments)},p);}
};
