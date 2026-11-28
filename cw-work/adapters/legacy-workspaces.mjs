// Additive, full native workspace snapshots. The older source-record cloud IDs,
// revisions, and entitlement gates remain in their existing app paths.
import {expect,object,array,string,fields,ids} from './engine.mjs';
import {json,requiredText,version,plainRecords,summary,count} from './catalog.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function runtime(id,context){
  const bridge=context.nativeBridge||(id==='frame'?globalThis.FrameWorkspaceSaving:globalThis.PauseNoticeWorkspaceBridge);
  expect(UUID.test(context.expectedUserId||'')&&bridge&&typeof bridge.assertCurrentOwner==='function'&&typeof bridge.flush==='function',`Open ${id==='frame'?'Frame Studio':'Pause & Notice'} with the same signed-in account before saving this workspace.`);
  const owner=context.expectedUserId,original=context.assertCurrent;
  const assertCurrent=()=>{original?.();bridge.assertCurrentOwner(owner);};assertCurrent();
  return {...context,nativeBridge:bridge,assertCurrent};
}
function frames(v){version(v,2,'Frame Studio');expect(v.schema==='frame-studio','Invalid Frame Studio workspace.');ids(array(v.lessons,'frame sets',1000),'frame sets');string(v.activeLesson,'active frame set',100);string(v.activeVersion,'active frame version',100);for(const lesson of v.lessons){fields(lesson,['id','title']);ids(array(lesson.versions,'frame versions',1000),'frame versions');}}
function practice(v){version(v,1,'Frame practice');expect(v.schema==='frame-studio-practice','Invalid Frame practice workspace.');ids(array(v.plans,'practice plans',300));ids(array(v.reflections,'practice reflections',600));plainRecords(array(v.receipts,'contribution receipts',600));if(v.survey!==null)object(v.survey);}
function pauseProject(v){object(v);expect(['pause-notice-project-v1','pause-notice-project-v2','pause-notice-project-v3'].includes(v.format),'Invalid Pause & Notice project.');fields(v,['title','purpose','sourceKind','sourceUrl','sourceFileName']);ids(v.cues,'pause cues');if(v.scenes!==undefined)ids(v.scenes,'scene sequence');for(const cue of v.cues){fields(cue,['id','sceneId','prompt']);if(cue.time!==undefined)expect(typeof cue.time==='number'&&cue.time>=0,'Invalid cue time.');}}
function sourceLibrary(v){plainRecords(v);const seen=new Set();for(const source of v){requiredText(source,['key','url','label','kind']);expect(!seen.has(source.key),'Duplicate saved media source.');seen.add(source.key);}}
function pauseMedia(v,key){
  requiredText(v,['id','sceneId','projectSignature','name','type']);
  expect((key==='video'||/^image:[A-Za-z0-9._:-]{1,180}$/.test(key))&&v.blob?.__cwAsset?.encoding==='blob','Invalid original Pause media.');
  expect(Number.isFinite(v.lastModified)&&v.lastModified>=0,'Invalid original media date.');
}
export const legacyWorkspaceDefinitions=[
  {id:'frame',appId:'frame',label:'Frame Studio',runtime:context=>runtime('frame',context),beforeCapture:context=>context.nativeBridge.flush(context.expectedUserId),
    storage:{'coherence-frame-studio-v2':json(frames),'frame-studio-practice-v1':json(practice)},
    scope:{included:['all native frame sets and versions','current frame selection','practice starting-point survey','plans, reflections, and linked frame IDs','local contribution receipts'],excluded:['unsaved practice modal forms','account credentials and cloud-response caches'],additiveToExistingCloudRecords:true},
    summary:p=>summary('Frame Studio workspace',{'frame sets':count(p.storage['coherence-frame-studio-v2']?.lessons),'practice plans':count(p.storage['frame-studio-practice-v1']?.plans),'reflections':count(p.storage['frame-studio-practice-v1']?.reflections)},p)},
  {id:'pause',appId:'pause',label:'Pause & Notice',runtime:context=>runtime('pause',context),beforeCapture:context=>context.nativeBridge.flush(context.expectedUserId),
    storage:{'pause-notice-studio-v3':json(pauseProject),'pause-notice-studio-v2':json(pauseProject),'pause-notice-studio-v1':json(pauseProject),'pause-notice-source-library-v1':json(sourceLibrary)},
    databases:[{name:'pause-notice-workspace-media-v1',version:1,store:'assets',keyPath:'id',keyPattern:/^(?:video|image:[A-Za-z0-9._:-]{1,180})$/,strictKeys:true,validate:pauseMedia}],
    scope:{included:['complete current lesson, cues, annotations, captions, and generated scenes','math tasks and drafts','saved linked-source library','current original local video and image files through the native media bridge','legacy local project formats'],excluded:['account credentials and cloud-response caches','unsaved cue dialog edits'],additiveToExistingCloudRecords:true},
    summary:p=>{const v=p.storage['pause-notice-studio-v3']||p.storage['pause-notice-studio-v2']||p.storage['pause-notice-studio-v1'];return summary('Pause & Notice workspace',{'pause cues':count(v?.cues),'scenes':count(v?.scenes),'original files':count(p.databases['pause-notice-workspace-media-v1/assets'])},p);}}
];
