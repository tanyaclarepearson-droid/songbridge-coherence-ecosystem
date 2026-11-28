import {makeAdapter,expect,object,array,string,fields,ids,isPlain,assetRefs} from './engine.mjs';

// These keys come from the packaged app sources, not a scan of a user's origin.
const json=validate=>({encoding:'json',validate});
const raw=(validate,max=200000)=>({encoding:'string',validate,max});
const requiredText=(v,keys,max=100000)=>{object(v);for(const key of keys)string(v[key],key,max);};
const version=(v,n,label)=>{object(v,label);expect(v.version===n,`Unsupported ${label} version.`);};
const textList=v=>{for(const text of array(v))string(text);};
const plainRecords=v=>{array(v);for(const record of v)object(record);};
const itemRecords=v=>{plainRecords(v);ids(v);};
const primitiveMap=v=>{object(v);for(const value of Object.values(v))expect(['string','boolean','number'].includes(typeof value)||value===null,'Invalid saved field.');};
const file=(v,encoding='blob')=>{object(v,'file');requiredText(v,['name','type'],255);expect(Number.isSafeInteger(v.size)&&v.size>=0,'Invalid file size.');const a=v.blob?.__cwAsset;expect(a&&a.encoding===encoding&&a.size===v.size,'Missing original file.');};
const summary=(title,counts,payload)=>({title,detail:Object.entries(counts).map(([key,n])=>`${n} ${key}`).join(' · ').slice(0,500)||'Saved workspace',counts,assets:assetRefs(payload).length});
const count=v=>Array.isArray(v)?v.length:0;
const state=p=>p.storage;

function validateGrowth(v,child){
  version(v,1,'practice growth');expect(v.format==='conditions-growth'&&v.app===child,'This growth collection belongs to another practice app.');
  ids(array(v.cards,'practice cards',3000),'practice cards');ids(array(v.reflections,'reflections',5000),'reflections');
  for(const r of v.cards)fields(r,['sourceId','createdAt','updatedAt','title','inspiration','invitation','changes','notice','preserve','open','credit']);
  for(const r of v.reflections){object(r.answers);object(r.notAsked);for(const k of ['belonging','agency','joy','stewardship']){string(r.answers[k]??'',k,6000);expect(typeof r.notAsked[k]==='boolean','Invalid reflection response.');}}
}
function validateEvidence(v){
  requiredText(v,['id','title','date','context','entryId','source','note','url','createdAt']);
  expect(['participant','observer','other'].includes(v.source),'Invalid evidence source.');
  for(const f of array(v.files,'evidence files',20))file(f);
}
function validateInspiration(v){
  version(v,1,'inspiration');expect(v.format==='conditions-inspiration','Invalid inspiration collection.');ids(array(v.records,'inspiration records',2000),'inspiration records');
  for(const r of v.records){
    requiredText(r,['title','source','url','kind','summary','invitation','access','credit','reuse','checkedOn','note']);
    textList(r.conditions);expect(typeof r.saved==='boolean','Invalid inspiration saved state.');plainRecords(r.pins);
    if(r.image!=null){const a=r.image.data?.__cwAsset;expect(a&&a.encoding==='base64'&&a.size===r.image.size&&a.mime===r.image.type,'Invalid inspiration image.');requiredText(r.image,['name','alt','credit','rights']);}
  }
}
const joyFields=['title','context','date','observed','voice','perspective','interpretation','conditions','access','doorway','move','plan','lookFor','returnDate'];
const stewardshipFields=['title','date','context','observed','voice','inspiration','sparkedBy','originLinks','dream','dreamAuthor','dreamDate','intentions','process','conditions','legacy','sharedHolding','contactName','contactEmail','contactPhone','contactRole','contactCapacity','plan','lookFor','returnDate','practiceId'];
function practiceEntry(e,child){
  requiredText(e,['id',...(child==='joy'?joyFields:stewardshipFields)],15000);
  expect(e.id.length>0&&Number.isInteger(e.step)&&e.step>=0&&e.step<4,'Invalid practice entry.');
  const returnKeys=['date','observed','voice',child==='joy'?'decision':'learning','next'];
  for(const r of array(e.returns,'practice returns',1000))requiredText(r,returnKeys,15000);requiredText(e.returnDraft,returnKeys,15000);
  if(child==='joy')textList(e.signals);else {array(e.contactPreferences,'contact preferences',4);expect(e.contactPreferences.every(v=>['updates','reflections','questions','collaboration'].includes(v)),'Invalid contact preference.');}
}
function practiceState(v,child){version(v,1,'practice');practiceEntry(v.draft,child);ids(array(v.entries,'practice entries',10000));for(const e of v.entries)practiceEntry(e,child);}
function developmentRecord(v,required=true){object(v);if(required)expect(typeof v.id==='string'&&v.id.length>0,'Missing practice record ID.');fields(v,['id','entryId','saved','created','updated','condition','context','note','interpretation','state','hypothesis','practice','practiceCategory','practiceWhy','adaptation','returnWhen','lookFor','additionalLookFor','goal','possibilityGoal','frequency','customFrequency','timeframe','checkInDate','guardrail','fidelityGuardrail','travelDestination','lastStep','status','linkedFrom','threadRoot','continuationMode','continuedTo']);}
const cultivationStorage={
  joy:{'cw-joy-practice-v1':json(v=>practiceState(v,'joy'))},
  belonging:{'songbridgeBelongingArchiveV02':json(v=>{ids(v);v.forEach(r=>developmentRecord(r));}),'songbridgeBelongingDraftV01':json(v=>developmentRecord(v,false))},
  agency:{'agencyV03':json(v=>{ids(v);v.forEach(r=>developmentRecord(r));}),'agencyCurrentDraftV01':json(v=>developmentRecord(v,false))},
  stewardship:{'cw-stewardship-practice-v1':json(v=>practiceState(v,'stewardship'))}
};
export const cultivationDefinitions=['joy','belonging','agency','stewardship'].map(child=>({
  id:`cultivation.${child}`,appId:'cultivation',label:`${child[0].toUpperCase()+child.slice(1)} in Practice`,rawBase64:true,
  storage:{...cultivationStorage[child],[`cw-practice-growth-v1-${child}`]:json(v=>validateGrowth(v,child))},
  databases:[
    {name:`conditions-evidence-${child}`,version:1,store:'records',keyPath:'id',validate:validateEvidence,maxRecords:10000},
    {name:'cw-field-inspiration-v1',version:1,store:'collection',keys:['current'],validate:validateInspiration,maxRecords:1}
  ],
  scope:{included:['saved practices','current saved draft','returns and linked threads','practice growth and reflections','inspiration and original images','evidence and original attachments'],excluded:['unsaved dialog edits','group permissions']},
  summary:p=>summary(`${child[0].toUpperCase()+child.slice(1)} workspace`,{
    'practice entries':count(p.storage[`cw-${child}-practice-v1`]?.entries??p.storage[child==='agency'?'agencyV03':'songbridgeBelongingArchiveV02']),
    'growth cards':count(p.storage[`cw-practice-growth-v1-${child}`]?.cards),
    'evidence records':count(p.databases[`conditions-evidence-${child}/records`]),
    'inspiration records':count(p.databases['cw-field-inspiration-v1/collection'][0]?.value.records)
  },p)
}));

function talkSession(s){requiredText(s,['id','name','date']);object(s.durations);for(const role of ['teacher','student','unassigned'])expect(typeof s.durations[role]==='number'&&s.durations[role]>=0,'Invalid conversation timing.');array(s.notices,'notices',500);array(s.phraseHits,'phrase hits',50);object(s.reflection);object(s.plan);}
function talkState(v){version(v,1,'Talk Tuner');expect(v.schema==='talk-tuner','Invalid Talk Tuner workspace.');object(v.draft);ids(array(v.sessions,'sessions',200));v.sessions.forEach(talkSession);if(v.current!==null)talkSession(v.current);expect(typeof v.clear==='boolean','Invalid conversation state.');}
function conversationShelf(v){const records=Array.isArray(v)?v:(version(v,2,'conversation shelf'),[...array(v.plans),...array(v.drafts)]);for(const r of records){requiredText(r,['id','title']);object(r.plan);}if(!Array.isArray(v)){ids(v.plans);ids(v.drafts);}}
function recordingReviews(v){object(v);ids(array(v.reviews,'recording reviews',2000));for(const r of v.reviews){version(r,1,'recording review');expect(r.schema==='talk-tuner-recording','Invalid recording review.');requiredText(r,['id','title','fileName','fileType','createdAt','notes']);array(r.segments);array(r.blocks);array(r.questions);object(r.range);expect(typeof r.duration==='number'&&r.duration>=0,'Invalid recording duration.');}}

function metrics(v){
  version(v,1,'Material Metrics');requiredText(v,['name','goal','goalNote']);object(v.mapNotes);array(v.groups,'groups',20);
  for(const [key,max] of [['areas',100],['evidence',2000],['reviews',1000],['practices',100]])ids(array(v[key],key,max),key);
  for(const a of v.areas){requiredText(a,['id','title']);expect(typeof a.enabled==='boolean','Invalid metric area.');}
  for(const p of v.practices){requiredText(p,['id','name']);array(p.cells);expect(p.cells.length===v.groups.length&&p.cells.every(c=>['Not yet reviewed','Beginning','Recurring','Established'].includes(c)),'Invalid practice map.');}
  for(const e of v.evidence)requiredText(e,['id','title']);
  for(const r of v.reviews){requiredText(r,['id','title']);if(r.evidence)textList(r.evidence);if(r.areas)textList(r.areas);if(r.snapshots)for(const snap of array(r.snapshots,'snapshots',200)){requiredText(snap,['id','label','at']);object(snap.data);object(snap.data.inquiry);for(const k of ['evidence','areas','practices','groups'])array(snap.data[k]);}}
  for(const key of ['localMeasures','leverageRecords','learningThreads','calibrationRecords'])if(v[key]!=null)plainRecords(v[key]);
  if(v.cellStories!=null)object(v.cellStories);
}
function score(v){
  ids(array(v,'scored sessions',10000));for(const s of v){version(s,6,'scored session');requiredText(s,['id','title','created']);array(s.lanes);array(s.marks);array(s.tags);expect(typeof s.seconds==='number'&&s.seconds>=0,'Invalid scored duration.');
    for(const lane of s.lanes){array(lane);expect(lane.length===3&&lane.every(x=>typeof x==='string'),'Invalid scoring lane.');}
    for(const mark of s.marks){object(mark);expect(Number.isInteger(mark.lane)&&mark.lane>=0&&mark.lane<s.lanes.length&&typeof mark.start==='number'&&(mark.end===null||(typeof mark.end==='number'&&mark.end>=mark.start)),'Invalid scoring mark.');}
  }
}

function readingWorkspace(v){
  object(v);ids(array(v.projects,'reading projects',2000));string(v.activeId,'active project',200);string(v.theme,'theme',30);
  for(const p of v.projects){requiredText(p,['id','title','essentialQuestion','sourceLanguage','reflection','updatedAt']);object(p.versions);object(p.responses);for(const value of Object.values(p.responses))string(value,'reading response',100000);
    for(const versions of Object.values(p.versions)){object(versions);for(const reading of Object.values(versions)){requiredText(reading,['title']);ids(array(reading.paragraphs,'paragraphs',100));for(const paragraph of reading.paragraphs)requiredText(paragraph,['id','text']);}}
    expect(p.versions[p.sourceLanguage]?.original,'A reading project is missing its original text.');
    ids(array(p.supports,'reading supports',200));ids(array(p.vocabulary,'vocabulary',100));
    for(const word of p.vocabulary){requiredText(word,['id','term','translation','definition','definitionEs','illustration']);if(word.imageUrl!=null)expect(word.imageUrl?.__cwAsset?.encoding==='data-url'&&word.imageUrl.__cwAsset.mime.startsWith('image/'),'Invalid vocabulary image.');}
  }
}
function portfolio(v){version(v,2,'Portfolio Studio');ids(v.portfolios,'portfolios');ids(v.entries,'portfolio entries');array(v.collectives);string(v.activePortfolioId,'active portfolio',500);for(const entry of v.entries){object(entry);fields(entry,['id','title','portfolioId']);}}
async function flushPortfolio(context){
  const bridge=context.nativeBridge||globalThis.CWNativeWorkspaceBridge?.portfolio;
  expect(bridge&&typeof bridge.flush==='function','The Portfolio Studio saving bridge is not loaded. Reopen the current app before saving.');
  await bridge.flush(context.assertCurrent||(()=>{}));
}

export const coreDefinitions=[
  {id:'talk',appId:'talk',label:'Talk Tuner',storage:{'coherence-talk-tuner-v18':json(talkState),'talk-tuner-conversation-shelf-v1':json(conversationShelf),'coherence-talk-tuner-recordings-v1':json(recordingReviews)},scope:{included:['current saved conversation','saved sessions and timing','conversation plans and drafts','recording review text, timing, and annotations'],excluded:['temporary source audio/video','voice model profiles','unsaved review dialogs']},summary:p=>summary('Talk Tuner workspace',{'saved sessions':count(state(p)['coherence-talk-tuner-v18']?.sessions),'conversation plans':count(state(p)['talk-tuner-conversation-shelf-v1']?.plans),'recording reviews':count(state(p)['coherence-talk-tuner-recordings-v1']?.reviews)},p)},
  {id:'metrics',appId:'metrics',label:'Material Metrics',storage:{'material-metrics-v1':json(metrics),'material-metrics-v1-undo':json(metrics)},scope:{included:['own workspace and undo','evidence','practice maps','inquiries, linked threads, and snapshots','measures and calibration'],excluded:['fictional school sandbox workspaces','unsaved inquiry dialogs']},summary:p=>summary('Material Metrics workspace',{'evidence records':count(state(p)['material-metrics-v1']?.evidence),'inquiries':count(state(p)['material-metrics-v1']?.reviews),'practice maps':count(state(p)['material-metrics-v1']?.practices)},p)},
  {id:'score',appId:'score',label:'Score the Field',storage:{'score_the_field_songbridge_v6':json(score)},scope:{included:['saved observation sessions','custom lanes','marks, tags, notes, and timing'],excluded:['temporary source video','unsaved observation session']},summary:p=>summary('Score the Field workspace',{'scored sessions':count(state(p)['score_the_field_songbridge_v6'])},p)},
  {id:'mariposa',appId:'mariposa',label:'Mariposa Phoenix Spark',storage:{'mariposa-seed':json(v=>{requiredText(v,['note','prompt']);expect(['draw','words','together'].includes(v.prompt),'Invalid Mariposa prompt.');}),'mariposa-sharing-card':json(v=>requiredText(v,['title','name','context','response'])),'mariposa-project-choice':raw(v=>string(v,'project choice',200),200),'mariposa-language':raw(v=>expect(['en','es'].includes(v),'Invalid Mariposa language.'),10)},scope:{included:['saved idea','saved sharing card','selected project and language'],excluded:['unsaved activity or inquiry form fields','public community publishing']},summary:p=>summary('Mariposa workspace',{'saved ideas':state(p)['mariposa-seed']?1:0,'sharing cards':state(p)['mariposa-sharing-card']?1:0},p)},
  {id:'mariposa.reader',appId:'mariposa',label:'Mariposa Reading Room',storage:{'mariposa-language':raw(v=>string(v,'reading language',20),20),'mariposa-page':raw(v=>string(v,'reading page',100),100),'mariposa-last-read':raw(v=>string(v,'last read',100),100)},scope:{included:['reading position and language'],excluded:['book files already delivered publicly'],productScope:'reading-progress-only'},summary:p=>summary('Mariposa Reading Room',{'saved reading position':state(p)['mariposa-page']?1:0},p)},
  {id:'reading',appId:'reading',label:'Reading Studio',storage:{'coherence-reading-studio-v1':json(readingWorkspace),'reading-studio-first-lesson-v1':raw(undefined,100)},scope:{included:['authored reading projects','all language and level versions','paragraph IDs and reading supports','vocabulary and embedded images','own project responses and reflections'],excluded:['separate learner assignment response keys','classroom credentials','unsaved changes still awaiting native save']},summary:p=>summary('Reading Studio workspace',{'reading projects':count(state(p)['coherence-reading-studio-v1']?.projects)},p)},
  {id:'portfolio',appId:'portfolio',label:'Portfolio Studio',storage:{},databases:[{name:'coherence-portfolio-studio',version:1,store:'studio',keys:['state'],validate:portfolio,maxRecords:1}],beforeCapture:flushPortfolio,scope:{included:['portfolios and current story title/intro','entries and revisions','collectives','original embedded image/audio/video/PDF files','cover and collage media'],excluded:['unsaved entry dialogs']},summary:p=>{const v=p.databases['coherence-portfolio-studio/studio'][0]?.value;return summary('Portfolio Studio workspace',{'portfolios':count(v?.portfolios),'entries':count(v?.entries)},p);}}
];

export const buildCatalogAdapters=definitions=>definitions.map(makeAdapter);
export {json,raw,requiredText,version,textList,plainRecords,itemRecords,primitiveMap,file,summary,count};
