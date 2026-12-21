import {ART,BIOS,readPrivate,readArt,readBios} from './private-index.mjs?v=side1';
import {nextRun} from './continuation.mjs?v=profile2';
import {albumKey,publishedCover} from './cover-lookup.mjs?v=profile2';
import {folderId,listFiles,tag,shuffled,activeLine,mergeLegacy,tagLength,MAX_TAG} from './core.mjs?v=side1';
import {coverCard,embeddedCard,sessionRecord} from './display.mjs?v=album3';

import {createCatalog} from './catalog.mjs?v=credit1';

const $=id=>document.getElementById(id);
let audio=$('audio'),spare=document.createElement('audio');
const retry=$('retry'),remember=$('remember');
spare.preload='metadata';spare.controls=true;
const decks=[audio,spare];
function onAudio(event,handler){for(const deck of decks)deck.addEventListener(event,e=>{if(deck===audio)handler(e);});}
let blend=null,skippedGeneration=-1,fadeSeconds=5;const fadeSetting='volna.crossfade.v1';
try{const v=localStorage.getItem(fadeSetting);if(v!==null&&/^([0-9]|10)$/.test(v))fadeSeconds=Number(v);}catch{}
const fadeRange=$('fadeRange'),fadeValue=$('fadeValue');
function showFade(){fadeRange.value=fadeSeconds;fadeValue.textContent=fadeSeconds?fadeSeconds+' с':'Выкл.';}
function cleanupDeck(deck,src){deck.onloadedmetadata=null;deck.onerror=null;deck.pause();deck.removeAttribute('src');deck.load();if(src)URL.revokeObjectURL(src);try{deck.volume=1;}catch{}}
function stopBlend(block=false){
 const b=blend;if(!b)return;blend=null;clearInterval(b.clock);cleanupDeck(b.deck,b.url);
 try{audio.volume=b.level;}catch{}if(block)skippedGeneration=generation;
}
function mixTick(){
 const b=blend;if(!b||!b.started)return;
 if(document.hidden||b.g!==generation||audio.error||b.deck.error||(b.deck.paused&&!b.deck.ended)){stopBlend(true);return;}
 const t=Math.max(0,Math.min(1,(audio.currentTime-b.start)/b.length));
 try{audio.volume=b.level*Math.cos(t*Math.PI/2);b.deck.volume=b.level*Math.sin(t*Math.PI/2);}catch{stopBlend(true);}
}
function tryIncoming(b){
 if(blend!==b||b.starting||!Number.isFinite(b.deck.duration)||b.deck.duration<=0)return;
 const left=audio.duration-audio.currentTime;
 if(left>Math.min(fadeSeconds,audio.duration/2,b.deck.duration/2))return;
 if(audio.paused||audio.seeking||audio.ended||document.hidden||left<.12){stopBlend();return;}
 b.starting=true;b.deck.play().then(()=>{
  if(blend!==b)return;
  if(audio.paused||audio.seeking||audio.ended||document.hidden){stopBlend(true);return;}
  b.start=audio.currentTime;b.length=Math.max(0.05,audio.duration-b.start);b.started=true;b.clock=setInterval(mixTick,45);mixTick();
 }).catch(()=>{if(blend===b)stopBlend(true);});
}
function startBlend(){
 if(blend){tryIncoming(blend);return;}
 if(!fadeSeconds||skippedGeneration===generation||document.hidden||audio.paused||audio.seeking||audio.ended||audio.error||!url||!Number.isFinite(audio.duration))return;
 const left=audio.duration-audio.currentTime,window=Math.min(fadeSeconds,audio.duration/2);
 if(left>window||left<0.24)return;
 const f=queue[order[cursor+1]??futureRun()[0]];
 const blob=f?.file||(pendingNext?.file===f&&pendingNext.blob);
 if(!f||!blob||f===queue[order[cursor]])return;
 // Some mobile browsers ignore programmatic volume. Never play two full-volume tracks there.
 const level=audio.volume;try{spare.volume=0;if(spare.volume!==0){skippedGeneration=generation;return;}}catch{skippedGeneration=generation;return;}
 const b={deck:spare,blob,file:f,url:URL.createObjectURL(blob),g:generation,level,started:false,clock:null};
 blend=b;spare.playbackRate=audio.playbackRate;spare.muted=audio.muted;
 spare.onloadedmetadata=()=>tryIncoming(b);spare.onerror=()=>{if(blend===b)stopBlend(true);};
 spare.src=b.url;spare.load();
}
function finishBlend(){
 const b=blend;
 if(!b||!b.started||b.deck.paused||b.deck.ended||b.deck.error||queue[order[cursor+1]??futureRun()[0]]!==b.file){stopBlend();return null;}
 blend=null;clearInterval(b.clock);b.deck.onloadedmetadata=null;b.deck.onerror=null;try{b.deck.volume=b.level;}catch{}
 return b;
}
fadeRange.oninput=()=>{stopBlend();fadeSeconds=Number(fadeRange.value);try{localStorage.setItem(fadeSetting,String(fadeSeconds));}catch{}skippedGeneration=-1;showFade();};
showFade();
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopBlend();});
onAudio('timeupdate',startBlend);onAudio('seeking',()=>stopBlend());onAudio('pause',()=>{if(!audio.ended)stopBlend();});

const scope='https://www.googleapis.com/auth/drive.readonly';
const media=navigator.mediaSession;
const storageKey='volna.settings';
let token='', expires=0, queue=[], order=[], cursor=-1, mix=false;
let url='', abort, generation=0, timed=[], active=-1, scan, connectedFolder='', connectedClient='';
let continuation=null,pendingNext, expiryTimer, albumOnly=false, localEpoch=0, trackButtons=new Map(), renderedCurrent=-1;
const catalog=createCatalog({api,onPlayAlbum:playAlbum,onPlayFile:playFromLibrary,getSearch:()=>$('search').value,
 thumbnail:cover=>embeddedCard(cover,192),onViewChange:view=>{if(view==='tracks')render();}});
async function folderBundle(folder,signal){
 const listed=[],rows=await listFiles(folder,api,signal,f=>listed.push(f));
 const [art,bios]=await Promise.all([readPrivate(listed,ART,api,signal),readPrivate(listed,BIOS,api,signal)]);
 return {rows,art:readArt(art,rows),bios:readBios(bios)};
}
function librarySync(bundle=null){
 const scope=connectedFolder&&connectedClient?connectedClient+':'+connectedFolder:'local:'+localEpoch;
 catalog.setFiles(queue,scope,queue.length>0&&!!connectedFolder&&!!remember?.checked);
 if(bundle)catalog.setCompanions(bundle.art,bundle.bios);
 if(!catalog.activeIsArtists()&&!catalog.activeIsAlbums())render();
}
function playAlbum(ids,start=0){
 const pos=new Map(queue.map((f,i)=>[f.id,i]));const selected=ids.map(id=>pos.get(id)).filter(i=>i!==undefined);
 if(!selected.length)return;const first=selected[Math.max(0,Math.min(start,selected.length-1))];
 albumOnly=true;order=mix?[first,...shuffled(selected.length,true).map(i=>selected[i]).filter(i=>i!==first)]:selected;
 play(order.indexOf(first));
}
function playFromLibrary(id,startPaused=false){
 const i=queue.findIndex(f=>f.id===id);if(i<0)return;
 if(albumOnly||!order.includes(i)){albumOnly=false;order=shuffled(queue.length,mix);}
 play(order.indexOf(i),null,startPaused);
}
function updateCurrent(){
 const index=cursor<0?-1:order[cursor];
 if(renderedCurrent!==index){trackButtons.get(renderedCurrent)?.setAttribute('aria-current','false');
 trackButtons.get(index)?.setAttribute('aria-current','true');renderedCurrent=index;}
 catalog.setCurrent(queue[index]?.id??'');
}

const tabKey='volna:v2:tab-session';
function forgetSession(){try{sessionStorage.removeItem(tabKey);}catch{}}
function saveSession(){
 if(!$('keepSession').checked||!token||!connectedFolder||!connectedClient){forgetSession();return;}
 try{sessionStorage.setItem(tabKey,JSON.stringify({token,expires,folder:connectedFolder,cid:connectedClient}));}
 catch{forgetSession();}
}
$('keepSession').onchange=saveSession;
const status=s=>$('status').textContent=s;
const expiredMessage='Сессия истекла. Подключи Диск снова.';

function saveSettings(){
  try{
    if(remember?.checked){
      localStorage.setItem(storageKey,JSON.stringify({cid:$('cid').value.trim(),folder:$('folder').value.trim()}));
    }else if(remember)localStorage.removeItem(storageKey);
  }catch{}
}
try{
  if(remember){
    const saved=JSON.parse(localStorage.getItem(storageKey)||'null');
    if(saved){
      $('cid').value=saved.cid||$('cid').value;
      $('folder').value=saved.folder||$('folder').value;
      remember.checked=true;
    }
    remember.onchange=()=>{saveSettings();librarySync();};
    for(const id of ['cid','folder'])$(id).addEventListener('change',saveSettings);
  }
}catch{}

function clearToken(){
  forgetSession();
  token='';
  expires=0;
  clearTimeout(expiryTimer);
}
function checkExpiry(){
  if(token&&Date.now()>=expires){
    clearToken();
    status(expiredMessage);
  }
}
function setToken(accessToken,lifetime){
  clearToken();
  token=accessToken;
  expires=Date.now()+1000*(Number(lifetime)||3600)-10000;
  expiryTimer=setTimeout(checkExpiry,Math.max(0,expires-Date.now()));
}
document.addEventListener('visibilitychange',checkExpiry);
window.addEventListener('focus',checkExpiry);

async function api(path,signal,range){
  if(!token||Date.now()>=expires)throw Error(expiredMessage);
  const requestToken=token;
  const r=await fetch('https://www.googleapis.com/drive/v3/'+path,{
    cache:'no-store',headers:{Authorization:'Bearer '+requestToken,...(range?{Range:range}:{})},signal
  });
  if(r.status===401){
    if(token===requestToken){
      clearToken();
      status(expiredMessage);
    }
    throw Error(expiredMessage);
  }
  if(!r.ok){
    let detail='';
    try{
      const e=(await r.json()).error||{};
      const why=e.errors?.map(x=>x.reason)||[];
      for(const x of (e.details||[]))if(x.reason)why.push(x.reason);
      detail=[e.status,[...new Set(why)].join(', '),e.message].filter(Boolean).join(' — ').slice(0,650);
    }catch{}
    throw Error('Google Drive: HTTP '+r.status+(detail?' — '+detail:' (ответ без подробностей).'));
  }
  return r;
}

async function loadTrack(file,signal){
  return file.file||(await api('files/'+encodeURIComponent(file.id)+'?alt=media',signal)).blob();
}
function forgetNext(){
  pendingNext?.controller.abort();
  pendingNext=undefined;
}
function futureRun(){
 if(!continuation&&cursor>=0&&queue.length)continuation=nextRun(queue.length,order[cursor],albumOnly?order:[],mix,i=>albumKey(catalog.libraryMeta(queue[i]?.id)));
 return continuation||[];
}
function prepareNext(){
  const file=queue[order[cursor+1]??futureRun()[0]];
  if(pendingNext?.file===file)return;
  forgetNext();
  if(!file||file.file||cursor<0||!token||Date.now()>=expires)return;
  const controller=new AbortController();
  const entry={file,controller,blob:null,promise:null};
  pendingNext=entry;
  entry.promise=loadTrack(file,controller.signal).then(blob=>{
    entry.blob=blob;
    return blob;
  }).catch(error=>{
    if(pendingNext===entry)pendingNext=undefined;
    throw error;
  });
  // Обработчик нужен и когда пользователь пока не выбрал следующий трек.
  entry.promise.catch(()=>{});
}
function takeNext(file){
  if(pendingNext?.file!==file){forgetNext();return null;}
  const entry=pendingNext;
  pendingNext=undefined;
  return entry;
}

function release(){
  stopBlend();audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if(url)URL.revokeObjectURL(url);
  url='';
}
function retryVisible(visible){if(retry)retry.hidden=!visible;}
if(retry)retry.onclick=()=>play(cursor);
function renderCredit(node,name){
 node.textContent=name;node.hidden=!name;node.onclick=name?()=>catalog.jumpArtist(name,node):null;
 if(name)node.setAttribute('aria-label','Об исполнителе: '+name);else node.removeAttribute('aria-label');
}
function clearCredits(){renderCredit($('playingArtist'),'');renderCredit($('miniSub'),'');$('lyricHint').hidden=true;}
function clearPlayer(){continuation=null;clearCredits();
  $('art').removeAttribute('src'); $('art').hidden=true; $('album').textContent=''; $('artNote').textContent='';
  retryVisible(false);
  forgetNext();
  ++generation;
  abort?.abort();
  release();
  cursor=-1;
  timed=[];
  active=-1;
  $('now').textContent='Ничего не играет';
  $('lyrics').textContent='Здесь появится текст из MP3.';
  if(media){media.metadata=null;media.playbackState='none';}
  if($('mini'))$('mini').hidden=true; updateTransport();
}
function setQueue(items){
  albumOnly=false;
  clearPlayer();
  queue=items;
  order=shuffled(queue.length,mix);
  render();updateTransport();
}
function refreshQueue(items){stopBlend();continuation=null;
  // Сохраняем идентичность файлов, очередь и позицию при обновлении той же папки.
  const current=queue[order[cursor]];
  const byId=new Map(items.map(item=>[item.id,item]));
  const retained=queue.filter(item=>byId.has(item.id));
  for(const item of retained)Object.assign(item,byId.get(item.id));
  const retainedIds=new Set(retained.map(item=>item.id));
  const updated=retained.concat(items.filter(item=>!retainedIds.has(item.id)));
  const positions=new Map(updated.map((item,index)=>[item.id,index]));
  const previous=order.map(index=>positions.get(queue[index].id)).filter(index=>index!==undefined);
  const used=new Set(previous);
  queue=updated;
  if(current&&!positions.has(current.id)){
    clearPlayer();albumOnly=false;
    order=shuffled(queue.length,mix);
  }else{
    order=albumOnly?previous:previous.concat(shuffled(queue.length,mix).filter(index=>!used.has(index)));
    cursor=current?order.indexOf(positions.get(current.id)):-1;
    prepareNext();
  }
  render();
}
function render(){
  const q=$('search').value.toLocaleLowerCase().trim(), box=$('tracks'), frag=document.createDocumentFragment();
  catalog.resetRows();trackButtons=new Map();let n=0;
  for(let i=0;i<queue.length;i++){
    const f=queue[i], meta=catalog.libraryMeta(f.id), name=f.name.replace(/\.mp3$/i,'');
    if(q&&!(name+' '+(meta?.artist||'')+' '+(meta?.title||'')+' '+(meta?.album||'')).toLocaleLowerCase().includes(q))continue;
    n++;const b=document.createElement('button');b.className='track-row';b.type='button';
    const number=document.createElement('span');number.className='track-number';number.textContent=String(i+1).padStart(2,'0');number.setAttribute('aria-hidden','true');
    const label=document.createElement('span');label.className='track-label';label.textContent=meta?.title||name;
    if(meta?.album){const sub=document.createElement('small');sub.className='track-sub';sub.textContent=meta.album;label.append(sub);}
    b.append(number,label); b.setAttribute('aria-current',String(order[cursor]===i)); b.onclick=()=>playFromLibrary(f.id);
    const wrap=document.createElement('div'),c=document.createElement('button'),pic=document.createElement('span');
    wrap.className='queue-entry';c.className='credit-link row-credit';c.type='button';renderCredit(c,meta?.artist||'');pic.className='queue-art';pic.textContent='♪';pic.setAttribute('aria-hidden','true');
    b.insertBefore(pic,label);wrap.append(b,c);frag.append(wrap);trackButtons.set(i,b);
    catalog.attachRow(pic,f,d=>{renderCredit(c,d.artist||'');if(d.title)label.firstChild?label.firstChild.textContent=d.title:label.append(d.title);});
  }
  if(!n){const note=document.createElement('p');note.className='library-empty';note.textContent=queue.length?'Совпадений нет. Попробуй другое название.':'Твоя музыкальная библиотека появится здесь после подключения.';frag.append(note);}
  box.replaceChildren(frag);renderedCurrent=cursor<0?-1:order[cursor];
  $('count').textContent=q?n+' из '+queue.length+' треков':queue.length+' треков';
}
function draw(data){
  timed=data.timed||[];
  active=-1;
  const l=$('lyrics');
  l.replaceChildren();
  l.scrollTop=0;
  const hint=$('lyricHint');hint.hidden=!timed.length&&!data.plain;hint.textContent=timed.length?'Нажми строку, чтобы перейти к ней.':'В этом тексте нет отметок времени: перейти по строке нельзя.';
  if(timed.length){
    for(const x of timed){
      const row=document.createElement('button');row.type='button';row.className='lyric-line';row.textContent=x.line;
      row.setAttribute('aria-label',mmss(x.ms/1000)+' · '+x.line);
      row.onclick=()=>{const at=x.ms/1000;if(!url||!Number.isFinite(at)||at<0||!Number.isFinite(audio.duration)||at>=audio.duration)return;
       audio.currentTime=at;syncLyrics();updateTransport();};
      l.append(row);
    }
    syncLyrics();
  }else l.textContent=data.plain||'В этом файле распознаваемый встроенный текст не найден.';
}
async function readTag(blob){
 const n=tagLength(new Uint8Array(await blob.slice(0,10).arrayBuffer()));
 const data=n&&n<=MAX_TAG?tag(new Uint8Array(await blob.slice(0,n).arrayBuffer())):{plain:'',timed:[]};
 if((!data.album||!data.artist||!data.title)&&blob.size>=128)return mergeLegacy(data,new Uint8Array(await blob.slice(-128).arrayBuffer()));
 return data;
}
function showCard(title,artist,album,png,note,source=null){
 $('now').textContent=title;
 renderCredit($('playingArtist'),artist);$('album').textContent=album||'Альбом не указан';
 $('artNote').textContent=note;if(source){const a=document.createElement('a');a.textContent=source.text+' ↗';a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';$('artNote').append(' · ',a);}
 $('miniTitle').textContent=title;
 renderCredit($('miniSub'),artist);
 const miniArt=$('miniArt');if(png){miniArt.src=png;miniArt.hidden=false;}else{miniArt.hidden=true;miniArt.removeAttribute('src');}
 const img=$('art'); if(png){img.src=png;img.hidden=false;}else{img.removeAttribute('src');img.hidden=true;}
 if(media&&'MediaMetadata'in window)try{media.metadata=new MediaMetadata({title,artist,album,artwork:png?[{src:png,sizes:'512x512',...(png.startsWith('data:image/png')?{type:'image/png'}:{})}]:[]});}catch{}
}
async function applyCard(file,data,g){
 const filename=file.name.replace(/\.mp3$/i,''), title=data.title||filename, artist=data.artist||'', album=data.album||'';
 const fallback=()=>coverCard(artist+'\n'+(album||filename),album||title);
 let png=null;
 if(data.cover)try{png=await embeddedCard(data.cover);}catch{}
 if(g!==generation)return;
 let note=png?'Обложка из файла':'Обложка не найдена · оформление плеера';
 if(png)catalog.rememberCover(file.id,data,png,'embedded');
 const real=!!png;
 if(!png)try{png=fallback();}catch{}
 showCard(title,artist,album,png,note);
 if(!real){
  const signal=abort.signal;
  try{
   let actual=await catalog.siblingCover(file.id,data,signal),kind='local';
   let privateSource=null;
   if(!actual&&!signal.aborted){privateSource=await catalog.mappedCover(file,signal);if(privateSource){actual=privateSource.src;kind='sidecar';}}
   if(!actual&&artist&&!signal.aborted){actual=await publishedCover(data,signal);kind='remote';}
   if(!actual||g!==generation||signal.aborted)return;
   if(kind!=='sidecar')catalog.rememberCover(file.id,data,actual,kind);showCard(title,artist,album,actual,kind==='sidecar'?'Обложка из справочника папки':kind==='remote'?'Обложка релиза · Cover Art Archive':'Обложка из другого трека этого альбома',privateSource);
  }catch{/* A cover outage never interrupts the playing track. */}
 }
}
async function play(i,adopt=null,startPaused=false){
  if(i<0||i>=order.length)return;
  continuation=null;retryVisible(false);
  abort?.abort();
  const controller=new AbortController();
  abort=controller;
  const g=++generation;
  const previous=audio;release();
  if(adopt){
   previous.removeAttribute('id');previous.replaceWith(adopt.deck);adopt.deck.id='audio';audio=adopt.deck;spare=previous;
   // Return the previous master level for a later ordinary transition.
   try{spare.volume=adopt.level;}catch{}
  }
  cursor=i;clearCredits();
  const f=queue[order[i]];
  const prefetched=takeNext(f);
  if(prefetched)controller.signal.addEventListener('abort',()=>prefetched.controller.abort(),{once:true});
  $('art').hidden=true; $('art').removeAttribute('src'); $('artNote').textContent=''; $('album').textContent='';
  $('now').textContent=f.name;
  $('miniTitle').textContent=f.name.replace(/\.mp3$/i,'');if($('miniSub'))$('miniSub').textContent='';
  $('miniArt').hidden=true;$('miniArt').removeAttribute('src');$('mini').hidden=false;updateTransport();
  $('lyrics').textContent='Читаю MP3…';
  timed=[];
  active=-1;
  updateCurrent();
  if(media){
    media.playbackState=adopt?'playing':'none';
    if('MediaMetadata'in window)try{media.metadata=new MediaMetadata({title:f.name.replace(/\.mp3$/i,'')});}catch{}
  }
  try{
    // Когда файл готов заранее или локальный, play() вызывается в обработчике жеста.
    const blob=adopt?.blob||f.file||prefetched?.blob||await (prefetched?.promise||loadTrack(f,controller.signal));
    if(g!==generation)return;
    url=adopt?.url||URL.createObjectURL(blob);
    if(!adopt){audio.src=url;
    if(!startPaused)audio.play().catch(()=>{
      if(g===generation&&!controller.signal.aborted&&!audio.error){
        status('Если трек не стартовал сам, нажми ▶ в плеере.');
      }
    });}else{installRemote();updateTransport();}
    if(startPaused&&media)media.playbackState='paused';status((startPaused?'На паузе: ':'Воспроизведение: ')+f.name);
    prepareNext();
    try{
      const parsed=await readTag(blob);
      if(g===generation){catalog.notePlayed(f.id,parsed);draw(parsed);await applyCard(f,parsed,g);}
    }catch{
      if(g===generation){$('lyrics').textContent='Не удалось прочитать встроенный текст MP3.';await applyCard(f,{},g);}
    }
  }catch(e){
    if(g===generation){
      retryVisible(true);
      status(e.message);
      $('lyrics').textContent='Не удалось прочитать файл.';
    }
  }
}
function move(d,adopt=null,startPaused=false){
  if(!order.length)return;
  if(d===1&&cursor>=0&&cursor===order.length-1){
   const tail=futureRun();if(!tail.length)return;
   // Preserve the recent history for "Назад" without unbounded growth across cycles.
   const history=order.slice(-queue.length);order=history.concat(tail);cursor=history.length-1;
   albumOnly=false;continuation=null;
  }
  const n=cursor<0?0:cursor+d;
  if(n>=0&&n<order.length)play(n,adopt,startPaused);
}
onAudio('ended',()=>{
  if(audio.ended&&!audio.error&&url&&audio.currentSrc===url)move(1,finishBlend());
});
function syncLyrics(){
  if(!timed.length)return;
  const n=activeLine(timed,audio.currentTime);
  if(n===active)return;
  const l=$('lyrics');
  l.children[active]?.classList.remove('active');l.children[active]?.removeAttribute('aria-current');
  active=n;
  const row=l.children[n];
  if(row){
    row.classList.add('active');row.setAttribute('aria-current','true');
    l.scrollTop=Math.max(0,row.offsetTop-l.clientHeight/3);
  }
}
for(const event of ['timeupdate','seeked'])onAudio(event,syncLyrics);
$('prev').onclick=previousRemote;$('miniPrev').onclick=previousRemote;
$('next').onclick=()=>move(1);
$('shuffle').onclick=()=>{stopBlend();continuation=null;
  const history=order.slice(0,cursor+1);
  const played=new Set(history);
  mix=!mix;
  const tail=albumOnly?order.filter(i=>!played.has(i)):queue.map((f,i)=>i).filter(i=>!played.has(i));
  order=history.concat(shuffled(tail.length,mix).map(index=>tail[index]));
  prepareNext();
  $('shuffle').setAttribute('aria-pressed',String(mix));
  $('shuffle').setAttribute('aria-label',mix?'Выключить перемешивание':'Перемешать');
  render();
};
$('search').oninput=()=>{render();catalog.searchChanged();};
// The OS owns the Control Center layout. Advertise queue navigation, not
// podcast-style time jumps. Re-register after media element/session changes.
function previousRemote(){
 if(!queue.length)return;
 const paused=!!url&&audio.paused&&!audio.ended;
 if(cursor>0){move(-1,null,paused);return;}
 if(order.length>1){play(order.length-1,null,paused);return;}
 if(queue.length>1&&cursor>=0){const prev=(order[cursor]-1+queue.length)%queue.length;playFromLibrary(queue[prev].id,paused);return;}
 if(cursor<0)play(0);else if(url)audio.currentTime=0;
}
function installRemote(){
 if(!media)return;
 const seekto=details=>{if(!url||!Number.isFinite(details?.seekTime)||!Number.isFinite(audio.duration))return;
  const t=Math.max(0,Math.min(audio.duration,details.seekTime));if(details.fastSeek&&typeof audio.fastSeek==='function')audio.fastSeek(t);else audio.currentTime=t;};
 for(const [action,fn] of [
    ['seekbackward',null],['seekforward',null],
    ['play',()=>{if(!url||audio.error)play(Math.max(0,cursor));else audio.play().catch(()=>status('Нажми ▶ в плеере.'));}],
    ['pause',()=>{stopBlend();audio.pause();}],['seekto',seekto],
    ['previoustrack',previousRemote],['nexttrack',()=>{if(cursor<0&&order.length)play(0);else move(1);}]
 ])try{media.setActionHandler(action,fn);}catch{/* One unsupported action must not suppress the rest. */}
}
if(media){
  installRemote();for(const event of ['playing','loadedmetadata'])onAudio(event,installRemote);
  const playbackState=()=>{
    media.playbackState=url?(audio.paused?'paused':'playing'):'none';
  };
  for(const event of ['play','pause','ended'])onAudio(event,playbackState);
}
// Keep Google authorization and the selected folder independent. A fresh
// standalone install does not share this page's local/session storage with Safari.
const installed=()=>navigator.standalone===true||window.matchMedia?.('(display-mode: standalone)').matches===true;
const connectLabel=v=>{$('connect').textContent=v;};
const feedback=(msg,help=false)=>{
  $('authMessage').textContent=msg;$('authFeedback').hidden=!msg;$('safariHelp').hidden=!help;
  $('copyResult').textContent='';$('safariURL').hidden=true;if(msg)status(msg);
};
const publicPlayerURL=()=>new URL('./',location.href).href; // origin + directory; never credentials, folder, query or fragment
$('copySafari').onclick=async()=>{
 const link=publicPlayerURL();try{await navigator.clipboard.writeText(link);$('copyResult').textContent='Ссылка скопирована. Вставь её в Safari.';}
 catch{const box=$('safariURL');box.value=link;box.hidden=false;box.focus();box.select();$('copyResult').textContent='Скопируй выделенную ссылку и вставь в Safari.';}
};
let waiting=null,temporaryGrant=null,grantTimer=0,sdkCheck=0,tryReloadSDK=false;
function stopWait(){if(waiting)clearTimeout(waiting.timer);waiting=null;}
function forgetGrant(){clearTimeout(grantTimer);temporaryGrant=null;}
function resetAuthUI(){stopWait();forgetGrant();clearInterval(sdkCheck);sdkCheck=0;feedback('');connectLabel('Подключить Диск');}
function waitHelp(){
 if(!waiting||waiting.s.aborted||Date.now()-waiting.started<5500)return;
 $('connect').disabled=false;connectLabel('Повторить вход');feedback('Если окно Google уже открыто, заверши вход там. Если окна нет, нажми «Повторить вход».',true);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)waitHelp();});
function sdkMissing(){
 if(sdkCheck)return;feedback('Загружаем официальный модуль входа Google. После загрузки нажми кнопку ещё раз.',installed());
 // Retry a failed SDK load via the same first-party URL, never by opening
 // a popup later from a timer (that would lose the user's click).
 if(tryReloadSDK){const script=document.createElement('script');script.id='googleIdentity';script.async=true;script.referrerPolicy='strict-origin-when-cross-origin';
  script.src='https://accounts.google.com/gsi/client';const prev=$('googleIdentity');if(prev)prev.replaceWith(script);else document.head.append(script);}
 const start=Date.now();sdkCheck=setInterval(()=>{
  const ready=!!window.google?.accounts?.oauth2?.initTokenClient;
  if(!ready&&Date.now()-start<5500)return;
  clearInterval(sdkCheck);sdkCheck=0;tryReloadSDK=!ready;$('connect').disabled=false;connectLabel(ready?'Подключить Диск':'Повторить загрузку Google');
  feedback(ready?'Google готов. Нажми «Подключить Диск», чтобы открыть окно входа.':'Модуль входа Google не загрузился. Повтори загрузку или открой плеер в Safari.',!ready);
 },250);
}
function authError(e){
 const reason=e?.type||e?.error;
 if(reason==='popup_failed_to_open')return 'Окно входа Google не открылось. Нажми «Повторить вход» или открой плеер в Safari.';
 if(reason==='popup_closed')return 'Окно Google закрылось до завершения входа. Нажми «Повторить вход», если хочешь подключить Диск.';
 if(reason==='access_denied')return 'Доступ к Диску не предоставлен. Музыка и настройки не изменены.';
 return 'Google не завершил вход. Повтори попытку или открой плеер в Safari.';
}
$('connection').addEventListener('toggle',()=>{if($('connection').open&&installed()&&!$('authMessage').textContent&&!token)feedback('Это отдельная версия с экрана «Домой». Здесь может понадобиться снова войти в Google и указать папку.');});
$('local').onchange=()=>{
  resetAuthUI();
  localEpoch++;catalog.clear();
  scan?.abort();
  $('connect').disabled=false;
  connectedFolder='';
  connectedClient='';
  clearToken();
  setQueue([...$('local').files].map((file,i)=>({id:'local-'+i,name:file.name,file})));
  librarySync();status('Локальные файлы: '+queue.length);
};
$('disconnect').onclick=()=>{
  resetAuthUI();
  catalog.clear();
  scan?.abort();
  $('connect').disabled=false;
  connectedFolder='';
  connectedClient='';
  clearToken();
  setQueue([]);
  status('Сессия плеера закрыта; разрешение Google можно отдельно отозвать в настройках аккаунта.');
};
$('connect').onclick=()=>{
  const raw=$('folder').value.trim(),cid=$('cid').value.trim();let id='';
  if(raw)try{id=folderId(raw);}catch{feedback('Нужна ссылка на папку Google Диска или её ID, не ссылка на отдельный трек.');$('folder').focus();return;}
  if(!/^[\w-]+\.apps\.googleusercontent\.com$/.test(cid)){feedback('Укажи идентификатор приложения OAuth (Client ID), не секретный ключ.');$('cid').focus();return;}
  const grant=temporaryGrant?.cid===cid&&temporaryGrant.until>Date.now()?temporaryGrant:null;
  if(grant&&!id){feedback('Вход в Google подтверждён. Теперь вставь ссылку на папку с музыкой и нажми «Открыть папку».');$('folder').focus();return;}
  if(!grant&&!window.google?.accounts?.oauth2?.initTokenClient){sdkMissing();return;}
  clearInterval(sdkCheck);sdkCheck=0;saveSettings();stopWait();scan?.abort();
  const ctrl=new AbortController();scan=ctrl;const s=ctrl.signal;let settled=false;
  $('connect').disabled=true;
  const fail=(e,apiFailure=false)=>{
   if(s.aborted)return;stopWait();$('connect').disabled=false;connectLabel(apiFailure?'Подключить Диск':'Повторить вход');
   feedback(apiFailure?(e?.message||'Не удалось прочитать папку.'):authError(e),!apiFailure);
  };
  const authorized=async r=>{
    if(s.aborted||settled)return;settled=true;stopWait();
    if(!r?.access_token||r.error){fail(r);return;}
    const duration=Number(r.expires_in);if(!Number.isFinite(duration)||duration<=10){fail({});return;}
    if(!id){
     forgetGrant();const ttl=Math.min(duration-10,300)*1000;
     temporaryGrant={cid,access:r.access_token,until:Date.now()+ttl,expiresAt:Date.now()+duration*1000};
     grantTimer=setTimeout(()=>{if(temporaryGrant){forgetGrant();connectLabel('Подключить Диск');feedback('Время выбора папки истекло. Вставь ссылку на папку и подключи Диск снова.');}},ttl);
     $('connect').disabled=false;connectLabel('Открыть папку');feedback('Вход в Google подтверждён. Вставь ссылку на папку с музыкой и нажми «Открыть папку».');
     return;
    }
    try{
     feedback('Доступ Google получен. Открываем папку…');const sameFolder=id===connectedFolder&&cid===connectedClient;
     if(!sameFolder){catalog.clear();clearPlayer();connectedFolder='';connectedClient='';queue=[];order=[];render();}
     setToken(r.access_token,duration);
     const bundle=await folderBundle(id,s),rows=bundle.rows;if(s.aborted)return;
     if(sameFolder)refreshQueue(rows);else setQueue(rows);
     connectedFolder=id;connectedClient=cid;saveSession();librarySync(bundle);$('connect').disabled=false;connectLabel('Подключить Диск');
     feedback(rows.length?'Google Drive: '+rows.length+' MP3.':'В этой папке нет MP3 (подпапки не сканируются).');
    }catch(e){fail(e,true);}
  };
  if(grant){forgetGrant();authorized({access_token:grant.access,expires_in:Math.floor((grant.expiresAt-Date.now())/1000)});return;}
  forgetGrant();connectLabel('Ожидаем Google…');feedback('Открываем окно входа Google…',installed());
  waiting={s,started:Date.now(),timer:setTimeout(waitHelp,6000)};
  try{
   // No promise, fetch, setTimeout or await before requesting the popup:
   // requestAccessToken must run in this trusted click's activation stack.
   google.accounts.oauth2.initTokenClient({client_id:cid,scope,
     error_callback:e=>{if(settled||s.aborted)return;settled=true;fail(e);},callback:authorized
   }).requestAccessToken({prompt:''});
  }catch(e){if(!settled){settled=true;fail(e);}}
};
onAudio('error',()=>{
  if(audio.error&&audio.getAttribute('src')){
    retryVisible(true);
    status('Не удалось декодировать аудио. Проверь файл и формат.');
  }
});

async function restoreTab(){
 let raw='';try{raw=sessionStorage.getItem(tabKey);}catch{return;}
 if(!raw)return;
 const saved=sessionRecord(raw,Date.now());
 if(!saved){forgetSession();status(expiredMessage);return;}
 // No popup, credential refresh or new grant: use only the same unexpired tab grant.
 $('keepSession').checked=true;$('folder').value=saved.folder;$('cid').value=saved.cid;
 token=saved.token;expires=saved.expires;expiryTimer=setTimeout(checkExpiry,Math.max(0,expires-Date.now()));
 scan?.abort();const ctrl=new AbortController();scan=ctrl;$('connect').disabled=true;
 status('Восстанавливаю подключение этой вкладки…');
 try{
  const bundle=await folderBundle(saved.folder,ctrl.signal),rows=bundle.rows;if(ctrl.signal.aborted)return;
  connectedFolder=saved.folder;connectedClient=saved.cid;setQueue(rows);librarySync(bundle);
  status('Google Drive: '+rows.length+' MP3. Подключение восстановлено.');
 }catch(e){if(!ctrl.signal.aborted){clearToken();status(e.message);}}
 finally{if(scan===ctrl)$('connect').disabled=false;}
}
function mmss(t){if(!Number.isFinite(t)||t<0)return '0:00';return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');}
function updateTransport(){
 const playing=!!audio.getAttribute('src')&&!audio.paused,have=queue.length>0, valid=Number.isFinite(audio.duration)&&audio.duration>0;
 for(const id of ['mainToggle','miniToggle']){const el=$(id);if(!el)continue;el.disabled=!have;el.dataset.playing=String(playing);el.setAttribute('aria-label',playing?'Пауза':'Воспроизвести');}
 if($('miniPrev'))$('miniPrev').disabled=cursor<0||queue.length<2;
 if($('miniNext'))$('miniNext').disabled=cursor<0||queue.length===0;
 if($('seek')){$('seek').disabled=!valid;$('seek').max=valid?audio.duration:100;$('seek').value=valid?audio.currentTime:0;
 const p=valid?Math.max(0,Math.min(100,audio.currentTime/audio.duration*100)):0;$('seek').style.setProperty('--progress',p+'%');$('seek').setAttribute('aria-valuetext',mmss(audio.currentTime)+' / '+mmss(audio.duration));}
 if($('elapsed'))$('elapsed').textContent=mmss(audio.currentTime);if($('duration'))$('duration').textContent=mmss(audio.duration);
}
function toggle(){if(!audio.getAttribute('src')||audio.error){if(queue.length)play(cursor<0?0:cursor);}else if(audio.paused)audio.play().catch(()=>status('Не удалось начать. Нажми «Воспроизвести» ещё раз.'));else audio.pause();}
for(const id of ['mainToggle','miniToggle'])if($(id))$(id).onclick=toggle;
if($('miniNext'))$('miniNext').onclick=()=>move(1);
if($('seek'))$('seek').oninput=()=>{if(Number.isFinite(audio.duration))audio.currentTime=Math.max(0,Math.min(audio.duration,Number($('seek').value)));};
for(const name of ['loadedmetadata','durationchange','emptied','timeupdate','seeked','play','playing','pause','ended'])onAudio(name,updateTransport);
if($('mainToggle')&&$('seek'))$('mainToggle').closest('.transport')?.classList.add('enhanced');
updateTransport();render();restoreTab();
