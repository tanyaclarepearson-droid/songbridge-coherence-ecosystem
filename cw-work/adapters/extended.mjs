import {expect,object,array,string,fields,ids,isPlain} from './engine.mjs';
import {json,raw,requiredText,version,textList,plainRecords,itemRecords,primitiveMap,file,summary,count} from './catalog.mjs';
import {leadershipRawKeys,leadershipJSONKeys,leadershipCollections} from './leadership-keys.mjs';

function soundboardSongs(v){ids(v,'personal songs');for(const s of v){requiredText(s,['id','title']);fields(s,['artist','collection','contributor','link','mood','story']);if(s.moments)textList(s.moments);}}
function soundboardMedia(v,key){expect(v?.__cwAsset?.encoding==='blob'&&/^[A-Za-z0-9._-]{1,180}:(audio|cover)$/.test(key),'Invalid Soundboard media record.');}
const soundboardStorage={
  sb_music_personal_v5:json(soundboardSongs),sb_music_custom_tags_v8:json(textList),
  sb_music_mix_round_v9:json(v=>expect(isPlain(v)||Array.isArray(v),'Invalid saved mix.')),
  sb_music_mix_settings_v9:json(object),sb_original_cover_choices_v20:json(object),sb_original_moments_v35:json(object),
  sb_school_soundscapes_v10:json(object),sb_walkon_contribution_queue_v72:json(itemRecords),sb_walkon_contributions_v11:json(itemRecords),
  'songbridge-walk-reveal-v52':json(object),
  songbridge_stories_dictation_language_v3:raw(undefined,100),songbridge_stories_remember_dictation_v3:raw(v=>expect(['true','false'].includes(v),'Invalid dictation preference.'),10)
};

function plc(v){object(v);expect(['school','team','individual'].includes(v.level),'Invalid PLC planning level.');array(v.teams,'PLC teams',2000);ids(v.teams,'PLC teams');object(v.notes);object(v.memory);if(v.generalMemory)object(v.generalMemory);if(v.cycles)ids(v.cycles,'PLC cycles');if(v.implementationGuides)object(v.implementationGuides);if(v.cycleDraft)object(v.cycleDraft);}
function notebookLinks(v){object(v);for(const link of Object.values(v))requiredText(link,['url','name']);}
function mtss(v){
  object(v);expect(v.schema===1,'Invalid MTSS workspace version.');ids(array(v.cycles,'support cycles',1000));array(v.links,'support links',1000);
  for(const c of v.cycles){requiredText(c,['id','title','scope','domain','tier','status']);expect(['1','2','3'].includes(c.tier)&&['active','closed'].includes(c.status),'Invalid support cycle.');ids(array(c.entries,'evidence entries',10000));ids(array(c.reviews,'cycle reviews',10000));}
  for(const key of ['practiceMaps','captures'])if(v[key]!==undefined)ids(v[key],key);
  if(v.surveys!==undefined){array(v.surveys,'survey rounds',1000);const seen=new Set();for(const round of v.surveys){object(round);object(round.config);string(round.config.id,'survey ID',200);expect(!seen.has(round.config.id),'Duplicate survey round.');seen.add(round.config.id);if(round.responses!==undefined)array(round.responses);}}
  if(v.pilot!==undefined)object(v.pilot);
}
function restorativeDocument(v){ids(v,'care documents');for(const r of v){requiredText(r,['id','title','kind','band']);object(r.template);array(r.template.sections);object(r.answers);for(const value of Object.values(r.answers))string(value);if(r.threadId!==undefined)string(r.threadId);}}
function careWorkspace(v){version(v,1,'connected care workspace');string(v.activeThreadId);for(const t of array(v.threads))requiredText(t,['ref','alias']);for(const p of array(v.planners)){string(p.threadId);ids(p.milestones);ids(p.ideas);}}
function sourceFile(v){requiredText(v,['id','name','type','addedAt']);expect(Number.isSafeInteger(v.size)&&v.size>=0&&v.file?.__cwAsset?.size===v.size&&v.file.__cwAsset.encoding==='blob','A source file is incomplete.');}
function moments(v){object(v);expect([7,8,9].includes(v.version)&&typeof v.enabled==='boolean','Invalid saved learner moments.');object(v.records);for(const r of Object.values(v.records))object(r);}
function design(v){object(v);expect(v.format==='mwwks-design-local'&&[8,9].includes(v.version),'Invalid saved design.');object(v.design);}
function captures(v,key){version(v,1,'capture library');expect(v.format==='mwwks-captures-local'&&v.scope===key&&typeof v.enabled==='boolean','Invalid capture library scope.');ids(array(v.records,'capture records',100));if(v.draft!==null)object(v.draft);}
function leadershipValue(value,key){
  const name=key.slice(4);
  if(leadershipCollections.includes(name)){plainRecords(value);for(const row of value)fields(row,['id']);}
  else if(name==='pilot_visible_modules')textList(value);
  else object(value);
}
const leadershipStorage={
  ...Object.fromEntries(leadershipRawKeys.map(key=>[`pld_${key}`,raw(undefined,200000)])),
  ...Object.fromEntries(leadershipJSONKeys.map(key=>[`pld_${key}`,json(leadershipValue)]))
};
const leadershipSpec={
  storage:leadershipStorage,
  databases:[{name:'pld_capture_media_v1',version:1,store:'media',keyPath:'id',indexes:[{name:'captureId',keyPath:'captureId',options:{unique:false}}],validate:v=>{requiredText(v,['id','captureId']);file(v);}}],
  scope:{included:['all 282 registered planning fields','21 saved record collections','profile and workspace settings','capture originals and links','local update-request history'],excluded:['auth state','device permission acknowledgments','import recovery records and verification claims','temporary demo safety copies']},
  summary:p=>summary('Leadership workspace',{'captures':count(p.storage.pld_captures),'actions':count(p.storage.pld_actions),'projects':count(p.storage.pld_project_items),'practice cycles':count(p.storage.pld_practice_cycles)},p)
};
// Current songs.js retains IDs 0–28 even when curation changes display order.
// Native My picks uses numbers; playlist/queue membership uses canonical strings.
const songIds=new Set(Array.from({length:29},(_,id)=>id));
const songReflectionPages=new Set(['on-the-way','in-the-classroom','with-your-team','in-community','deeper-inquiry']);
function songFields(v,required,optional=[]){object(v);expect(required.every(key=>Object.hasOwn(v,key))&&Object.keys(v).every(key=>required.includes(key)||optional.includes(key)),'Invalid SongBridge record fields.');}
function songMembership(v,numeric=false){
  array(v,'SongBridge song selections',songIds.size);const seen=new Set();
  for(const id of v){
    const valid=numeric?Number.isInteger(id)&&songIds.has(id):typeof id==='string'&&String(Number(id))===id&&songIds.has(Number(id));
    expect(valid,'A SongBridge selection does not match a song in this edition.');
    expect(!seen.has(id),'Duplicate SongBridge song selection.');seen.add(id);
  }
}
function songPlaylists(v){
  songFields(v,['version','lists']);version(v,1,'SongBridge playlists');ids(v.lists,'SongBridge playlists');
  for(const list of v.lists){songFields(list,['id','name','ids','repeat']);requiredText(list,['id','name'],500);expect(list.name.length>0&&list.name.length<=60&&list.name===list.name.trim(),'Invalid SongBridge playlist name.');songMembership(list.ids);expect(['off','all','one'].includes(list.repeat),'Invalid SongBridge playlist repeat setting.');}
}
function listeningQueue(v){
  songFields(v,['ids','index','repeat','playlistId'],['workspaceDraftName']);songMembership(v.ids);
  expect(Number.isInteger(v.index)&&(v.ids.length?v.index>=0&&v.index<v.ids.length:v.index===-1),'Invalid SongBridge queue position.');
  expect(['off','all','one'].includes(v.repeat),'Invalid SongBridge queue repeat setting.');string(v.playlistId,'SongBridge playlist link',500);
  if(v.workspaceDraftName!==undefined)string(v.workspaceDraftName,'SongBridge playlist name draft',60);
}
function songReflections(v){
  songFields(v,['format','version','reflections']);version(v,1,'SongBridge Ways reflections');expect(v.format==='songbridge-ways-reflections','Invalid SongBridge Ways reflection format.');object(v.reflections);
  for(const [page,text] of Object.entries(v.reflections)){expect(songReflectionPages.has(page),'Unknown SongBridge reflection page.');string(text,'SongBridge reflection');}
}
function validateSongStorage(storage){
  songFields(storage,['songbridge-picks','songbridge-playlists','songbridge-listening-queue','songbridge-ways-reflections-v1']);const picks=storage['songbridge-picks'],lists=storage['songbridge-playlists'],queue=storage['songbridge-listening-queue'],reflections=storage['songbridge-ways-reflections-v1'];
  if(picks!==null)songMembership(picks,true);if(lists!==null)songPlaylists(lists);if(queue!==null)listeningQueue(queue);if(reflections!==null)songReflections(reflections);
  if(queue?.playlistId){
    const selected=lists?.lists.find(list=>list.id===queue.playlistId);
    expect(selected,'The SongBridge queue refers to a missing saved playlist.');
    expect(selected.repeat===queue.repeat&&JSON.stringify(selected.ids)===JSON.stringify(queue.ids),'The SongBridge queue and its saved playlist do not match.');
  }
}

export const extendedDefinitions=[
  {id:'soundboard',appId:'soundboard',label:'SongBridge Soundboard',storage:soundboardStorage,
    dynamicStorage:[{pattern:/^sb_story_v1_[A-Za-z0-9._-]{1,180}$/,encoding:'json',validate:v=>{object(v);fields(v,['story','notes']);}},{pattern:/^sb_soundboard_lyrics_v24_[A-Za-z0-9._-]{1,180}$/,encoding:'json',validate:v=>{object(v);string(v.text);if(v.cues!==null)array(v.cues);}}],
    databases:[{name:'SongBridgePersonalMediaV5',version:1,store:'media',keyPattern:/^[A-Za-z0-9._-]{1,180}:(audio|cover)$/,strictKeys:true,validate:soundboardMedia}],
    scope:{included:['personal music and original audio','covers and original artwork choices','stories, notes, lyrics, and cue maps','mix, school soundscape, and walk-on collections','contribution queue and reveal settings'],excluded:['temporary microphone input','unsaved music forms']},
    summary:p=>summary('Soundboard workspace',{'personal songs':count(p.storage.sb_music_personal_v5),'walk-on contributions':count(p.storage.sb_walkon_contributions_v11)},p)},
  {id:'plc',appId:'plc',label:'Conditions Field PLC',storage:{'plc-development-nested-v2':json(plc),'conditionsFieldTeamFoundations-v1':json(primitiveMap),'conditionsFieldNotebooks-v1':json(notebookLinks),'conditionsFieldCampusFavorites-v1':json(v=>{array(v);v.forEach(x=>expect(typeof x==='string'||isPlain(x),'Invalid PLC favorite.'));})},
    dynamicStorage:[{pattern:/^conditionsFieldSummaryDraft-v1:(?:school|individual|team%3[Aa][A-Za-z0-9._~%-]{1,200})$/,encoding:'json',validate:v=>{requiredText(v,['text','date']);object(v.selected);expect(typeof v.edited==='boolean'&&typeof v.pending==='boolean','Invalid PLC summary draft.');}}],
    databases:[{name:'plc-development-exemplars-v1',version:1,store:'files',keyPath:'id',validate:v=>{string(v.id);file(v);}}],
    scope:{included:['school, team, and individual planning','implementation guides','cycles, memory, actions, and notes','linked notebooks and summary drafts','exemplar original files'],excluded:['team access credentials','server-side team membership and shared cloud snapshots']},
    summary:p=>summary('Conditions Field PLC workspace',{'planning teams':count(p.storage['plc-development-nested-v2']?.teams),'cycles':count(p.storage['plc-development-nested-v2']?.cycles),'exemplars':count(p.databases['plc-development-exemplars-v1/files'])},p)},
  {id:'mtss',appId:'mtss',label:'MTSS · Connected Support',storage:{'cw-mtss-team-pilot-v1':json(mtss),'cw-mtss-team-pilot-v1-demo':json(mtss),'cw-mtss-team-pilot-v1-mode':raw(v=>expect(['own','demo'].includes(v),'Invalid MTSS workspace mode.'),20),'cw-mtss-team-pilot-v1-start-page':raw(undefined,100)},
    scope:{included:['own support cycles and linked work','evidence, reviews, and practice maps','capture photos and attached practice evidence','pilot planning and survey definitions/results already in the workspace','separate fictional demo workspace'],excluded:['participant survey draft pages','access tokens','native recovery snapshots']},
    summary:p=>summary('MTSS workspace',{'support cycles':count(p.storage['cw-mtss-team-pilot-v1']?.cycles),'practice maps':count(p.storage['cw-mtss-team-pilot-v1']?.practiceMaps),'captures':count(p.storage['cw-mtss-team-pilot-v1']?.captures)},p)},
  {id:'restorative',appId:'restorative',label:'A Community of Care',storage:{
      commonGroundPracticeList:json(v=>{array(v);v.forEach(x=>expect(typeof x==='string'||typeof x==='number','Invalid saved practice ID.'));}),commonGroundQuickLinks:json(plainRecords),commonGroundQuickLinksMigrated_v1:raw(undefined,20),commonGroundSavedForms_v1:json(plainRecords),commonGroundStudentSupportChart_v1:json(itemRecords),commonGroundSupportDirectory_v1:json(plainRecords),commonGroundTextScale_v1:raw(undefined,20),commonGroundDocuments_v1:json(restorativeDocument),commonGroundDocumentAudience_v1:raw(undefined,100),commonGroundWorkspace_v1:json(careWorkspace)
    },databases:[{name:'commonGroundSources',version:1,store:'sources',keyPath:'id',validate:sourceFile}],
    scope:{included:['practice bookmarks and quick links','saved page forms and care documents','support chart and directory','connected threads, milestones, and plans','original files in My sources'],excluded:['unsaved document dialogs','live team permissions']},
    summary:p=>summary('Community of Care workspace',{'care documents':count(p.storage.commonGroundDocuments_v1),'support entries':count(p.storage.commonGroundStudentSupportChart_v1),'source files':count(p.databases['commonGroundSources/sources'])},p)},
  {id:'manyways',appId:'manyways',label:'Many Ways We Know and Show',storage:{
      'many-ways-v9-moments':json(moments),'many-ways-v8-moments':json(moments),'many-ways-v7-moments':json(moments),
      'many-ways-v9-design':json(design),'many-ways-v8-design':json(design),
      'mwwks-cultivation-v1':json(v=>{object(v);expect(v.format==='mwwks-cultivation-local'&&typeof v.enabled==='boolean','Invalid opportunity map.');object(v.map);}),
      'mwwks-personal-shortcuts-v1':json(v=>{version(v,1,'personal shortcuts');expect(v.format==='mwwks-personal-shortcuts'&&typeof v.enabled==='boolean','Invalid personal shortcuts.');object(v.grid);}),
      'mwwks-impact-hypothesis-v1':json(v=>{version(v,1,'impact hypothesis');expect(v.format==='mwwks-impact-hypothesis','Invalid impact hypothesis.');primitiveMap(v.draft);for(const value of Object.values(v.draft))string(value,'hypothesis field',2400);})
    },databases:[{name:'mwwks-notes-traces-v1',version:1,store:'libraries',keys:['workspace'],validate:captures,maxRecords:1}],
    beforeCapture:async context=>{const bridge=context.nativeBridge||globalThis.CWNativeWorkspaceBridge?.manyways;expect(bridge&&typeof bridge.flush==='function','The Many Ways planning bridge is not loaded. Reopen the current app before saving.');return await bridge.flush(context.assertCurrent||(()=>{}));},
    scope:{included:['current main-workspace learner moments','private design and unfinished proposal','opportunity map, draft, and saved templates','personal shortcuts','main workspace capture library, draft, and retained review photos','impact hypothesis through the explicit workspace bridge','original browser-saving preferences'],excluded:['separate learner invitation responses and capture libraries']},
    summary:p=>summary('Many Ways workspace',{'saved design':p.storage['many-ways-v9-design']||p.storage['many-ways-v8-design']?1:0,'opportunity map':p.storage['mwwks-cultivation-v1']?1:0,'captures':count(p.databases['mwwks-notes-traces-v1/libraries'][0]?.value.records)},p)},
  {id:'leadership',appId:'leadership',label:'Leadership Dashboard',...leadershipSpec},
  {id:'leadership.pilot',appId:'leadership',label:'Leadership Dashboard Pilot',...leadershipSpec},
  {id:'song',appId:'song',label:'SongBridge',storage:{'songbridge-picks':json(v=>songMembership(v,true)),'songbridge-playlists':json(songPlaylists),'songbridge-listening-queue':json(listeningQueue),'songbridge-ways-reflections-v1':json(songReflections)},
    beforeCapture:async context=>{const bridge=context.nativeBridge||globalThis.CWNativeWorkspaceBridge?.song;expect(bridge&&typeof bridge.flush==='function','The complete SongBridge workspace bridge is not loaded. Reopen the current app before saving.');return await bridge.flush(context.assertCurrent||(()=>{}),validateSongStorage);},
    validate:p=>validateSongStorage(p.storage),
    scope:{included:['My picks with original numeric song IDs','named playlists, original playlist IDs, song order, and repeat settings','current listening queue and track index','unfinished playlist name without committing or renaming its saved list','all five integrated Ways reflections, including the current text field'],excluded:['temporary audition audio','imported lyric cue maps','live playback time, volume, mute, and playback session','unsubmitted resource handoff dialogs','public song, recording, cover, lyric, and curation assets already delivered with the app']},
    summary:p=>summary('SongBridge workspace',{'saved songs':count(p.storage['songbridge-picks']),'playlists':count(p.storage['songbridge-playlists']?.lists),'Ways reflections':Object.values(p.storage['songbridge-ways-reflections-v1']?.reflections||{}).filter(text=>text.trim()).length},p)},
  {id:'song.world',appId:'song',label:'SongBridge In the World (legacy standalone)',storage:{'songbridge-world-picks-v1':json(textList)},scope:{activation:'legacy-source-not-in-current-launch',included:['saved song selections in the legacy standalone source'],excluded:['temporary playback position','current main SongBridge integrated Ways work'],productScope:'song-selections-only',legacySource:true},summary:p=>summary('Legacy SongBridge In the World',{'saved songs':count(p.storage['songbridge-world-picks-v1'])},p)}
];
