const SONGBRIDGE_STORIES = {"0": "i-am-me", "1": "not-yet-still-here", "20": "not-yet-still-here", "2": "mariposa", "21": "mariposa", "22": "mariposa", "3": "every-voice-belongs", "4": "many-ways-forward", "23": "many-ways-forward", "5": "we-come-back-and-volvemos", "6": "breathe-me-back-to-center", "7": "brighter-than-before", "8": "pass-it-on", "9": "echo-of-my-name", "10": "the-language-dance", "11": "language-power", "12": "learnings-journey", "13": "joy-stays", "18": "belonging-is-the-compass", "24": "aqui-aqui-right-here", "25": "we-come-back-and-volvemos", "26": "we-begin-here", "27": "slow-and-fast-earth-in-motion"};
function storyLink(s){return SONGBRIDGE_STORIES[s.id]?`<a class="sb-story-link" href="stories/?song=${s.id}#${SONGBRIDGE_STORIES[s.id]}">Behind this song <span aria-hidden="true">↗</span></a>`:"";}
let lyricPDFPromise;
function loadLyricPDFs(){
  if(typeof LYRIC_PDFS !== 'undefined') return Promise.resolve(LYRIC_PDFS);
  if(lyricPDFPromise) return lyricPDFPromise;
  lyricPDFPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='lyrics-pdfs.js?v=20261025-lyric-layouts1';
    script.async=true;
    const fail=()=>{script.remove();lyricPDFPromise=null;reject(new Error('Lyric sheets could not load.'));};
    script.onload=()=>{if(typeof LYRIC_PDFS !== 'undefined')resolve(LYRIC_PDFS);else fail();};
    script.onerror=fail;
    document.head.appendChild(script);
  });
  return lyricPDFPromise;
}
const $=s=>document.querySelector(s), dialog=$('#songDialog');
const state={moment:'All songs',picks:false};let saved=[];try{saved=JSON.parse(localStorage.getItem('songbridge-picks')||'[]');if(!Array.isArray(saved))saved=[]}catch(e){}
let active=null,variant='',toastTimer;const recordings=new Map();
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
const moments=['All songs','Begin','Belong','Return to calm','Keep going','Play & imagine','Explore & discover','Grow community','Reflect & teach','Deeper inquiry'];
$('#moments').innerHTML=moments.map(m=>`<button data-moment="${m}" aria-pressed="${m===state.moment}" class="${m===state.moment?'active':''}">${m}</button>`).join('');
$('#features').innerHTML=[{id:0,label:'BEGIN TOGETHER',text:'A familiar refrain for belonging and small beginnings.'},{id:12,label:'KEEP GROWING',text:'For the times when returning helps us understand more.'},{id:7,label:'GROW COMMUNITY',text:'Gardens, shared tables, and a place coming alive.'}].map(x=>{const s=SONGS.find(s=>s.id===x.id);return `<button class="feature ${s.color} ${s.cover?'feature-art':''}" data-open="${s.id}">${s.cover?`<img class="feature-image" src="${s.cover}" alt="" loading="lazy">`:``}<small>${x.label}</small><span class="arrow" aria-hidden="true">↗</span><h3>${esc(s.title)}</h3><p>${x.text}</p></button>`}).join('');
function songCardHTML(s,extra=''){return `<article class="song-card ${s.color}" data-song-card-id="${s.id}"><button class="cover ${s.cover?'has-art':''}" data-open="${s.id}" aria-label="Explore ${esc(s.title)} · ${esc(s.language)}">${s.cover?`<img src="${s.cover}" alt="${esc(s.title)} — ${s.coverNote?'classroom artwork':'cover artwork'}" loading="lazy">`:`<small>SONGBRIDGE / ${String(s.id+1).padStart(2,'0')}</small><span class="motif" aria-hidden="true"></span><strong>${esc(s.title)}</strong><span class="language-tag">${s.bilingual?'ENGLISH + ESPAÑOL':'WORDS TO CARRY'}</span>`}</button><div class="song-info"><div class="sb-card-meta"><div class="sb-card-labels"><span class="tag">${s.moment}</span><span class="recording-language">${esc(s.language)}</span></div><button class="save" data-save="${s.id}" aria-label="${saved.includes(s.id)?'Remove':'Save'} ${esc(s.title)} ${saved.includes(s.id)?'from':'to'} my picks" aria-pressed="${saved.includes(s.id)}">${saved.includes(s.id)?'♥':'♡'}</button></div><h3>${esc(s.title)}</h3><p>${s.blurb}</p>${(window.SONGBRIDGE_AUDIO||{})[s.id]?`<audio data-sb-song-id="${s.id}" data-sb-title="${esc(s.title)}" data-sb-cover="${esc(s.cover||'')}" class="card-audio" controls preload="metadata" aria-label="Listen to ${esc(s.title)} · ${esc(s.language)}" src="${esc(window.SONGBRIDGE_AUDIO[s.id])}"></audio>`:''}<button class="open" data-open="${s.id}">Lyrics & a way to use it ↗</button><button class="open" data-display="${s.id}">Display lyrics ⤢</button>${storyLink(s)}${extra?`<div class="ways-song-notes">${extra}</div>`:''}</div></article>`;}
function render(){
  window.SongBridgePlayer?.preserve(document.getElementById('songGrid'));
  const q=$('#search').value.toLocaleLowerCase().trim(),aud=$('#audience').value,lang=$('#language').value;
  const ordered=window.SongBridgeCuration?window.SongBridgeCuration.recommend(SONGS,aud):SONGS;
  const found=ordered.filter(s=>(state.moment==='All songs'||s.moment===state.moment)&&(!state.picks||saved.includes(s.id))&&(!lang||s.language===lang)&&(!q||[s.title,s.blurb,s.moment,...Object.values(s.variants)].join(' ').toLocaleLowerCase().includes(q)));
  $('#resultCount').textContent=`${found.length} of ${SONGS.length} songs${state.picks?' · Your picks':''}`;
  const note=$('#curationNote');
  if(note) note.textContent=window.SongBridgeCuration?.description(aud)||'A starting mix for different listeners.';
  $('#pickCount').textContent=saved.length;
  $('#picksFilter').setAttribute('aria-pressed',state.picks);
  $('#songGrid').innerHTML=found.length?found.map(s=>songCardHTML(s)).join(''):`<div class="empty"><h3>${state.picks?(saved.length?'No saved songs match these choices yet.':'Your collection starts with a favorite.'):'No songs found just yet.'}</h3><p>${state.picks?(saved.length?'Try another audience, language, or moment, or reset to explore the full collection.':'Tap a heart on any song to keep it here.'):'Try another word or reset your filters.'}</p><button class="download" data-reset>Show all songs</button></div>`;
}
function notify(t){$('#toast').textContent=t;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),2500)}
function save(id){if(!SONGS.some(s=>s.id===id))return;saved=saved.includes(id)?saved.filter(x=>x!==id):[...saved,id];try{localStorage.setItem('songbridge-picks',JSON.stringify(saved))}catch(e){notify('Picks will stay for this visit only.')}render();document.dispatchEvent(new CustomEvent('songbridge:pickschange'));if(active!==null){const b=$('.detail-save');if(b)b.textContent=saved.includes(active)?'♥ In my picks':'♡ Save to my picks';}}
// Explicit account/backup capture reads live native work. Temporary staging is
// rolled back afterward; this does not turn tab-only reflection drafts into
// automatic browser saves or commit an unfinished playlist name.
function flushSongWorkspace(assertCurrent=()=>{},validateSnapshot=()=>{}){
  assertCurrent();
  const queue=window.SongBridgeQueue,ways=window.SongBridgeWays;
  if(typeof queue?.exportWorkspace!=='function'||typeof ways?.exportWorkspace!=='function')throw Error('SongBridge is still opening. Try saving again when playlists and Ways are available.');
  const snapshot=queue.exportWorkspace(),values={
    'songbridge-picks':[...saved],
    'songbridge-playlists':snapshot.playlists,
    'songbridge-listening-queue':snapshot.queue,
    'songbridge-ways-reflections-v1':ways.exportWorkspace()
  };
  validateSnapshot(values);assertCurrent();
  const prepared=Object.entries(values).map(([key,value])=>({key,raw:JSON.stringify(value),before:localStorage.getItem(key)})),changed=[];
  let cleaned=false;
  function cleanup(){
    if(cleaned)return;
    const failures=[];
    for(const item of [...changed].reverse())try{
      // A native edit or another tab may have saved a newer value meanwhile.
      if(localStorage.getItem(item.key)===item.raw){if(item.before===null)localStorage.removeItem(item.key);else localStorage.setItem(item.key,item.before);}
    }catch(error){failures.push(error);}
    if(failures.length){const error=new Error('SongBridge could not clear its temporary workspace snapshot. Keep this tab open and download a backup before closing.');error.recoveryRequired=true;error.rollbackErrors=failures;throw error;}
    cleaned=true;
  }
  try{
    for(const item of prepared){assertCurrent();changed.push(item);localStorage.setItem(item.key,item.raw);}
    assertCurrent();return cleanup;
  }catch(cause){try{cleanup();}catch(error){error.cause=cause;throw error;}throw cause;}
}
window.CWNativeWorkspaceBridge=Object.assign(window.CWNativeWorkspaceBridge||{},{song:Object.freeze({flush:flushSongWorkspace})});
function audioKey(){return `${active}:${variant}`}
function syncAudio(){const song=SONGS.find(s=>s.id===active),hosted=(window.SONGBRIDGE_AUDIO||{})[active];const rec=recordings.get(audioKey())||(hosted?{url:hosted,name:song.title}:null),area=$('#audioArea');area.replaceChildren();if(rec){const audio=document.createElement('audio');audio.controls=true;audio.src=rec.url;audio.preload='metadata';audio.dataset.sbSongId=String(active);audio.dataset.sbTitle=song.title;audio.dataset.sbCover=song.cover||'';audio.dataset.sbPersist='true';area.append(audio);$('#audioStatus').textContent=rec.name;}else $('#audioStatus').textContent='Recording coming soon.';}
function openSong(id){dialog.querySelectorAll('audio').forEach(a=>a.pause());active=id;const s=SONGS.find(s=>s.id===id);variant=Object.keys(s.variants)[0];dialog.setAttribute('aria-labelledby','detailTitle');$('#detail').innerHTML=`<div class="detail-heading"><span class="detail-tags">${s.moment} · ${s.audience} · ${esc(s.language)}</span><h2 id="detailTitle">${esc(s.title)}</h2><p>${s.blurb}</p>${storyLink(s)}</div><div class="detail-layout"><div>${s.cover?`<figure class="detail-art"><img id="detailCover" src="${s.cover}" alt="${esc(s.title)} cover artwork">${s.coverNote?`<figcaption>${s.coverNote}</figcaption>`:``}</figure>`:``}${SONGS.some(t=>t.family===s.family&&t.id!==s.id)?`<nav class="related-versions" aria-label="Other recordings"><h3>Other versions · Otras versiones</h3>${SONGS.filter(t=>t.family===s.family&&t.id!==s.id).map(t=>`<button data-open="${t.id}">${esc(t.title)} · ${esc(t.language)} ↗</button>`).join('')}</nav>`:''}<div class="quote ${s.color}">“${esc(s.quote)}”</div><div class="use"><h3>One way in</h3><p>${s.use}</p></div><div class="audio-box"><p id="audioStatus"></p><div id="audioArea"></div></div><button class="detail-save" data-save="${s.id}">${saved.includes(id)?'♥ In my picks':'♡ Save to my picks'}</button><button class="detail-save" id="sendSongStudio">Bring into my studio</button><button class="download" id="downloadLyrics">Download lyrics PDF ↓</button></div><div><div class="lyrics-header"><h3>Lyrics</h3><button class="download" data-display="${s.id}">Display lyrics ⤢</button><label><span class="sr">Lyric version</span><select id="variant">${Object.keys(s.variants).map(v=>`<option>${v}</option>`).join('')}</select></label></div><div id="lyrics" class="lyrics"></div><p class="lyric-source">Lyrics by Tanya Pearson · SongBridge</p></div></div>`;$('#sendSongStudio').onclick=()=>{try{dialog.querySelectorAll('audio').forEach(a=>a.pause());const clip=(v,n)=>typeof v==='string'?v.slice(0,n):'';window.CWStudioSend.open(window.CWResourceContract.packet('song',s.id,{title:clip(s.title,180),language:clip(s.language,80),moment:clip(s.moment,160),audience:clip(s.audience,160),use:clip(s.use,2000)},new Date().toISOString()));}catch{notify('This song card could not be prepared. Please reload SongBridge.');}};$('#lyrics').textContent=s.variants[variant];$('#lyrics').lang=s.language==='Español'?'es':'en';$('#variant').onchange=e=>{variant=e.target.value;$('#sendSongStudio').onclick=()=>{try{dialog.querySelectorAll('audio').forEach(a=>a.pause());const clip=(v,n)=>typeof v==='string'?v.slice(0,n):'';window.CWStudioSend.open(window.CWResourceContract.packet('song',s.id,{title:clip(s.title,180),language:clip(s.language,80),moment:clip(s.moment,160),audience:clip(s.audience,160),use:clip(s.use,2000)},new Date().toISOString()));}catch{notify('This song card could not be prepared. Please reload SongBridge.');}};$('#lyrics').textContent=s.variants[variant];if(s.coverVariants&&$('#detailCover'))$('#detailCover').src=s.coverVariants[variant]||s.cover;syncAudio()};$('#downloadLyrics').onclick=async e=>{const button=e.currentTarget,key=`${s.id}:${variant}`,label=button.textContent;button.disabled=true;button.textContent='Preparing lyric sheet…';try{const pdfs=await loadLyricPDFs();const pdf=pdfs[key];if(!pdf){notify('This lyric sheet is unavailable.');return}const bytes=Uint8Array.from(atob(pdf.data),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),a=document.createElement('a');a.href=url;a.download=pdf.filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}catch(error){notify('The lyric sheet could not load. Please try again.')}finally{button.disabled=false;button.textContent=label}};syncAudio();document.dispatchEvent(new CustomEvent('songbridge:songopen',{detail:{id}}));if(!dialog.open)dialog.showModal();dialog.scrollTop=0;}
function reset(){state.moment='All songs';state.picks=false;$('#search').value='';$('#audience').value='';$('#language').value='';updateChips();render()}
function updateChips(){document.querySelectorAll('[data-moment]').forEach(b=>{b.classList.toggle('active',b.dataset.moment===state.moment);b.setAttribute('aria-pressed',b.dataset.moment===state.moment)})}
document.addEventListener('click',e=>{const o=e.target.closest('[data-open]'),s=e.target.closest('[data-save]'),m=e.target.closest('[data-moment]');if(o)openSong(Number(o.dataset.open));if(s)save(Number(s.dataset.save));if(m){state.moment=m.dataset.moment;updateChips();render()}if(e.target.closest('[data-reset]'))reset()});$('#search').addEventListener('input',render);$('#audience').onchange=render;$('#language').onchange=render;$('#reset').onclick=reset;$('#picksFilter').onclick=()=>{state.picks=!state.picks;render()};$('#picksTop').onclick=()=>{window.SongBridgeShowCollection?.();reset();state.picks=true;render();$('#collection').scrollIntoView({behavior:'smooth'})};$('#closeDialog').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{dialog.querySelectorAll('audio').forEach(a=>a.pause());active=null});dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}});document.addEventListener('play',e=>{if(e.target.tagName==='AUDIO')document.querySelectorAll('audio').forEach(a=>{if(a!==e.target)a.pause()})},true);render();
