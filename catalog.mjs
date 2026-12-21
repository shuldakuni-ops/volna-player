import {checkPicture} from './private-index.mjs?v=side1';
import {albumKey} from './cover-lookup.mjs?v=profile2';
import {groupAlbums,readEntry} from './album-library.mjs?v=artists1';
import {groupArtists} from './artist-library.mjs?v=credit1';
import {createArtistInfo,artistKeyOf} from './artist-info.mjs?v=credit1';

const $=id=>document.getElementById(id);
const norm=s=>String(s??'').normalize('NFKC').toLocaleLowerCase().trim();
const make=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!=null)n.textContent=label;return n;};
const button=(cls,label)=>{const n=make('button',cls,label);n.type='button';return n;};
const revision=f=>f.file?'local:'+f.file.lastModified+':'+f.file.size:typeof f.modifiedTime==='string'?f.modifiedTime:'';
const dbName='volna-player-albums-v1';
const STORE='tags', CACHE_AGE=30*86400000;
function openCache(){
 if(!globalThis.indexedDB)return Promise.resolve(null);
 return new Promise(resolve=>{
  let req;
  try{req=indexedDB.open(dbName,1);}catch{resolve(null);return;}
  req.onupgradeneeded=()=>{req.result.createObjectStore(STORE);};
  req.onsuccess=()=>resolve(req.result);req.onerror=req.onblocked=()=>resolve(null);
 });
}
function readCached(db,rows,scope){
 if(!db)return Promise.resolve([]);
 return new Promise(resolve=>{
  const out=[];
  try{
   const tx=db.transaction(STORE,'readonly'),st=tx.objectStore(STORE);
   for(const f of rows){const ver=revision(f);if(f.file||!ver)continue;
    const r=st.get([scope,f.id]);r.onsuccess=()=>{const v=r.result;if(v?.ver===ver&&v.at>Date.now()-CACHE_AGE&&Array.isArray(v.meta?.genres))out.push([f.id,v.meta]);};
   }
   tx.oncomplete=()=>resolve(out);tx.onerror=tx.onabort=()=>resolve([]);
  }catch{resolve([]);}
 });
}
function writeCached(db,scope,rows){
 if(!db||!rows.length)return;
 try{
  const tx=db.transaction(STORE,'readwrite'),st=tx.objectStore(STORE);
  for(const [f,meta] of rows){const ver=revision(f);if(!f.file&&ver)st.put({meta,ver,at:Date.now()},[scope,f.id]);}
 }catch{}
}
function eraseCache(){
 // Explicit opt-out should remove any previous optional index, not retain it silently.
 try{globalThis.indexedDB?.deleteDatabase(dbName);}catch{}
}
const noAlbum=Symbol('unknown album'), noArtist=Symbol('unknown artist');

export function createCatalog({api,onPlayAlbum,onPlayFile,getSearch,thumbnail,onViewChange}){
 const tracksTab=$('tracksTab'),albumsTab=$('albumsTab'),trackView=$('trackView'),albumView=$('albumView');
 const grid=$('albumGrid'),detail=$('albumDetail'),body=$('albumBody'),back=$('backAlbums'),progress=$('albumProgress'),count=$('albumCount');
 const artistsTab=$('artistsTab'),artistView=$('artistView'),artistGrid=$('artistGrid'),artistDetail=$('artistDetail');
 const artistBody=$('artistBody'),artistBack=$('backArtists'),artistProgress=$('artistProgress'),artistCount=$('artistCount');
 const tabs=[[tracksTab,trackView,'tracks'],[albumsTab,albumView,'albums'],[artistsTab,artistView,'artists']];
 tracksTab.parentElement?.setAttribute('role','tablist');
 for(const [tab,panel] of tabs){tab.setAttribute('role','tab');panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);}
 const audit=$('audit'),auditState=$('auditState'),rememberSetting=$('remember');
 let files=[], byId=new Map(), fileRevisions=new Map(), entries=new Map(), tiles=new Map(), thumbs=new Map(), thumbCalls=new Map();
 let folder=null, remember=false, controller=new AbortController(), scanController=null, cache=null, cacheReady=null;
 let inArtists=false, artistKey=null, artistSignature='', artistAnalysis=null, artistAnalysisFor=null, artistMax=48, fromArtist=null;
 let returnView=null;
 let artistTiles=new Map(), artistNodes=new Map(), artistArt=null, infoKey=null, infoNode=null;
 let inAlbums=false, selected=null, current=null, hadScan=false, stopped=false, truncated=false;
 let maxTiles=48, repaintTimer, cacheTimer, pendingCache=[], lastDetailSignature='';
 let analysis=null, analysisDirty=true, detailNodes=new Map(), headerArt=null, headerCoverId=null;
 const displayCovers=new Map(); // Only real, resolved covers, no generated identities.
 function rememberCover(id,meta,src,note){if(!src)return;const key=albumKey(meta);
  if(key){if(displayCovers.size>=72)displayCovers.delete(displayCovers.keys().next().value);displayCovers.set(key,{src,note});}
  if(thumbs.size>=72)thumbs.delete(thumbs.keys().next().value);thumbs.set(id,src);
 }
 async function siblingCover(id,meta,signal){const key=albumKey(meta);if(!key)return '';
  await loadCache(signal);if(signal.aborted)return '';const saved=displayCovers.get(key);if((saved?.note==='embedded'||saved?.note==='local')&&saved.src)return saved.src;
  const peer=[...entries].find(([k,v])=>k!==id&&v.hasCover&&albumKey(v)===key);if(!peer)return '';
  if(thumbs.get(peer[0]))return thumbs.get(peer[0]);
  const f=byId.get(peer[0]);if(!f)return '';const d=await readEntry(f,api,signal,true);
  return d.cover&&!signal.aborted?await thumbnail(d.cover):'';
 }
 let artworkMap=new Map(),bioMap=new Map();const sideImages=new Map();
 function setCompanions(art,bios){artworkMap=art;bioMap=bios;sideImages.clear();infoKey=null;infoNode=null;artistSignature='';paint();}
 async function mappedCover(file,signal){
  const row=artworkMap.get(file.id);if(!row||signal.aborted)return null;
  if(sideImages.has(file.id))return sideImages.get(file.id);
  let src='';
  if(row.donor)try{
   const d=await readEntry(row.donor,api,signal,true);
   if(d.cover&&!signal.aborted&&await checkPicture(d.cover.bytes,row.sha))src=await thumbnail(d.cover);
  }catch{}
  if(!src&&row.pic&&!signal.aborted){const img=new Image();img.referrerPolicy='no-referrer';
   const ok=await new Promise(resolve=>{let done=false;const finish=v=>{if(done)return;done=true;clearTimeout(timer);img.onload=img.onerror=null;signal.removeEventListener('abort',cancel);resolve(v);};
    const cancel=()=>finish(false),timer=setTimeout(cancel,4000);signal.addEventListener('abort',cancel,{once:true});img.onload=()=>finish(img.naturalWidth>0);img.onerror=cancel;img.src=row.pic;});
   if(ok)src=row.pic;
  }
  if(signal.aborted||artworkMap.get(file.id)!==row)return null;
  const found=src?{src,url:row.url,text:row.text}:null;
  if(found){if(sideImages.size>=96)sideImages.delete(sideImages.keys().next().value);sideImages.set(file.id,found);}
  return found;
 }
 // Visible queue rows read local/Drive tags only. Never run web searches for the queue.
 let rowEpoch=0,rowBusy=0;const rowPending=new Map(),rowStates=new WeakMap();
 const rowObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(es=>{
  for(const e of es){const state=rowStates.get(e.target);if(!state)continue;
   if(e.isIntersecting&&e.target.isConnected){rowPending.set(e.target,state);}else rowPending.delete(e.target);
  }rowPump();
 },{root:$('tracks'),rootMargin:'32px'}):null;
 function resetRows(){rowEpoch++;rowPending.clear();rowObserver?.disconnect();}
 function attachRow(box,file,callback){
  const state={file,callback,epoch:rowEpoch,signal:controller.signal};rowStates.set(box,state);rowObserver?.observe(box);
 }
 function rowPump(){while(rowBusy<2&&rowPending.size){
  const [box,state]=rowPending.entries().next().value;rowPending.delete(box);if(state.signal.aborted||state.epoch!==rowEpoch||!box.isConnected)continue;
  rowObserver?.unobserve(box);rowBusy++;
  (async()=>{const {file,signal,callback}=state;let data=entries.get(file.id),src=thumbs.get(file.id);
   try{if(!data||(!src&&data.hasCover)){
    const d=await readEntry(file,api,signal,true);if(signal.aborted||state.epoch!==rowEpoch)return;
    const {cover,...meta}=d;data=meta;entries.set(file.id,data);analysisDirty=true;
    if(cover&&!src){src=await thumbnail(cover);if(!signal.aborted&&src)rememberCover(file.id,data,src,'embedded');}
   }
   if(!data||signal.aborted||state.epoch!==rowEpoch||!box.isConnected)return;
   callback(data);src=src||displayCovers.get(albumKey(data))?.src;
   if(!src)src=await siblingCover(file.id,data,signal);
   if(!src&&!signal.aborted)src=(await mappedCover(file,signal))?.src;
   if(signal.aborted||state.epoch!==rowEpoch||!box.isConnected)return;
   if(src){const im=make('img');im.alt='';im.decoding='async';im.referrerPolicy='no-referrer';im.src=src;box.replaceChildren(im);}
   }catch{/* An unreadable thumbnail does not disable playback. */}
  })().finally(()=>{rowBusy--;rowPump();});
 }}
 const pendingThumbs=new Set();let coverWorkers=0;
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(es=>{
  for(const e of es)if(e.isIntersecting&&e.target.coverId){observer.unobserve(e.target);queueThumb(e.target.coverId);}
 },{rootMargin:'180px'}):null;
 const endButton=button('album-more','Показать ещё');
 endButton.addEventListener('click',()=>{maxTiles+=48;paint();});
 const moreArtists=button('album-more','Показать ещё');
 moreArtists.addEventListener('click',()=>{artistMax+=48;paint();});
 const artistEmpty=make('div','catalog-empty'),artistEmptyTitle=make('h3'),artistEmptyNote=make('p');
 artistEmpty.append(artistEmptyTitle,artistEmptyNote);
 const empty=make('div','catalog-empty'); const emptyTitle=make('h3'),emptyNote=make('p');
 empty.append(emptyTitle,emptyNote);

 function cacheFlush(){clearTimeout(cacheTimer);cacheTimer=undefined;const batch=pendingCache;pendingCache=[];if(remember)writeCached(cache,folder,batch);}
 function stopScan(){scanController?.abort();scanController=null;}
 function reset(){
  resetRows();displayCovers.clear();cacheFlush(); controller.abort(); stopScan(); controller=new AbortController();
  artistTiles.clear();artistGrid.replaceChildren();artistBody.replaceChildren();artistKey=null;artistSignature='';artistMax=48;
  artistAnalysis=null;artistAnalysisFor=null;fromArtist=null;returnView=null;infoKey=null;infoNode=null;artistArt=null;artistNodes.clear();
  observer?.disconnect(); pendingThumbs.clear(); thumbCalls.clear(); thumbs.clear(); coverWorkers=0;
  entries=new Map(); tiles.clear(); grid.replaceChildren(); body.replaceChildren(); lastDetailSignature='';
  selected=null; current=null; analysis=null; analysisDirty=true; hadScan=false; stopped=false; truncated=false; maxTiles=48;
  cache?.close();cache=null;cacheReady=null; detailNodes.clear();headerArt=null;headerCoverId=null;
 }
 function setFiles(next,scope,keep,signal){
  if(signal?.aborted)return;
  const isSame=folder===scope&&next.length===files.length&&next.every((f,i)=>f.id===files[i].id&&revision(f)===fileRevisions.get(f.id)&&f.name===files[i].name&&f.file===files[i].file);
  if(!isSame){
   const prev=folder===scope?new Map(files.map(f=>[f.id,{revision:fileRevisions.get(f.id),meta:entries.get(f.id),file:f.file}])):null;
   reset();folder=scope;files=[...next];byId=new Map(files.map(f=>[f.id,f]));fileRevisions=new Map(files.map(f=>[f.id,revision(f)]));
   if(prev)for(const f of files){const was=prev.get(f.id);if(was?.meta&&!was.meta.error&&was.revision===revision(f)&&was.file===f.file)entries.set(f.id,was.meta);}
  }
  remember=!!(scope&&keep&&files.some(f=>!f.file));
  if(!remember&&cache){cache.close();cache=null;cacheReady=null;pendingCache=[];clearTimeout(cacheTimer);}
  if(inAlbums||inArtists)startAudit();
  paint();
 }
 function clear(){artworkMap=new Map();bioMap=new Map();sideImages.clear();reset();folder=null;files=[];byId.clear();fileRevisions.clear();remember=false;switchTab('tracks',false);}
 function volatileKeys(){const val=rememberSetting?.checked===true;if(!val){
  remember=false;cache?.close();cache=null;cacheReady=null;pendingCache=[];clearTimeout(cacheTimer);eraseCache();
 }else if(folder&&files.some(f=>!f.file)){remember=true;
  const own=controller.signal;
  const seed=files.flatMap(f=>{const e=entries.get(f.id);return e&&!e.error?[[f,e]]:[];});
  loadCache(controller.signal).then(()=>{if(remember&&!own.aborted)writeCached(cache,folder,seed);});
 }}
 rememberSetting?.addEventListener('change',volatileKeys);

 async function loadCache(signal){
  if(!remember)return;
  if(!cacheReady){cacheReady=(async()=>{const db=await openCache();if(signal.aborted||!remember){db?.close();return;}
   cache=db; const saved=await readCached(db,files,folder);if(signal.aborted||!remember)return;
   for(const [id,meta] of saved)if(!entries.has(id)&&byId.has(id))entries.set(id,meta);
   analysisDirty=true;schedulePaint();
  })();}
  await cacheReady;
 }
 function resumeScan(){
  if(!files.length||scanController)return;
  if(hadScan&&entries.size>=files.length)return;
  hadScan=true;stopped=false;
  const outer=controller.signal, ctrl=new AbortController();
  scanController=ctrl;outer.addEventListener('abort',()=>ctrl.abort(),{once:true});
  const run=async()=>{
   await loadCache(outer);
   if(ctrl.signal.aborted)return;
   const pending=files.filter(f=>!entries.has(f.id));let pos=0,stale=0;
   async function worker(){
    while(pos<pending.length&&!ctrl.signal.aborted){
     const f=pending[pos++];
     try{
      const data=await readEntry(f,api,ctrl.signal,false);if(ctrl.signal.aborted)break;
      const clean={album:String(data.album||''),artist:String(data.artist||''),albumArtist:String(data.albumArtist||''),title:String(data.title||''),disc:data.disc,track:data.track,genres:Array.isArray(data.genres)?data.genres.map(String).slice(0,40):[],hasCover:!!data.hasCover};
      entries.set(f.id,clean);stale=0;
      if(remember&&cache&&!f.file){pendingCache.push([f,clean]);if(pendingCache.length>30)cacheFlush();else if(!cacheTimer)cacheTimer=setTimeout(cacheFlush,1500);}
     }catch(e){if(ctrl.signal.aborted)break;
      const message=String(e?.message||'');
      if(/(?:доступ|сессия) ист[её]кл?а?|expired|HTTP 401/i.test(message)){stopped=true;truncated=true;ctrl.abort();break;}
      entries.set(f.id,{error:true});if(++stale>=20){stopped=true;truncated=true;ctrl.abort();}
     }
     analysisDirty=true;schedulePaint();
    }
   }
   // Two tag requests plus one visible cover request at most.
   await Promise.all([worker(),worker()]);
  };
  run().catch(()=>{stopped=true;}).finally(()=>{
   if(scanController===ctrl){scanController=null;cacheFlush();paint();}
  });
  paint();
 }
 function startAudit(){if(!files.length){if(auditState)auditState.textContent='Сначала подключи папку Google Диска или выбери MP3.';return;}if(!scanController)resumeScan();}
 function stopAudit(){if(inAlbums||inArtists||!scanController)return;stopped=true;stopScan();paint();}
 audit?.addEventListener('click',()=>{if(scanController&&!inAlbums&&!inArtists)stopAudit();else startAudit();});
 function result(){if(analysisDirty){analysis=groupAlbums(files,entries);analysisDirty=false;}return analysis;}
 function coverOf(box,id,meta=null){
  const found=!id&&meta?displayCovers.get(albumKey(meta)):null;
  if(found){if(box.coverArt?.src!==found.src){observer?.unobserve(box);box.coverArt?.remove();const im=make('img');im.alt='';im.referrerPolicy='no-referrer';im.src=found.src;box.prepend(im);box.coverArt=im;box.coverId='known:'+found.src;const mark=box.querySelector('.tile-fallback');if(mark)mark.hidden=true;}return;}

  if(box.coverId!==id){observer?.unobserve(box);box.coverId=id;box.coverArt?.remove();box.coverArt=null;const mark=box.querySelector('.tile-fallback');if(mark)mark.hidden=false;}
  const src=id&&thumbs.get(id);
  if(src){if(!box.coverArt){const img=make('img');img.alt='';img.decoding='async';img.src=src;box.prepend(img);box.coverArt=img;const mark=box.querySelector('.tile-fallback');if(mark)mark.hidden=true;}return;}
  if(!id||thumbs.has(id))return;
  if(observer)observer.observe(box);else queueThumb(id);
 }
 function queueThumb(id){
  if((!inAlbums&&!inArtists)||!byId.has(id)||thumbs.has(id)||thumbCalls.has(id))return;
  pendingThumbs.add(id);pumpThumb();
 }
 function pumpThumb(){
  if((!inAlbums&&!inArtists)||coverWorkers>=1||!pendingThumbs.size)return;
  const id=pendingThumbs.values().next().value;pendingThumbs.delete(id);
  const file=byId.get(id), signal=controller.signal;if(!file)return pumpThumb();
  coverWorkers++;thumbCalls.set(id,true);
  (async()=>{
   try{
    const data=await readEntry(file,api,signal,true);if(signal.aborted)return;
    const out=data.cover?await thumbnail(data.cover):'';
    if(signal.aborted)return;
    if(thumbs.size>=72)thumbs.delete(thumbs.keys().next().value);
    thumbs.set(id,out||'');schedulePaint();
   }catch{if(!signal.aborted){thumbs.set(id,'');}}
   finally{if(!signal.aborted){thumbCalls.delete(id);coverWorkers--;pumpThumb();}}
  })();
 }
 function info(row,unknown=false){
  if(unknown)return {key:noAlbum,title:'Альбом не указан',artist:'Треки без названия альбома',files:row,coverId:null};
  return row;
 }
 function play(row,index=0){const ids=row.files.map(f=>f.id);if(ids.length)onPlayAlbum(ids,index);}
 function art(className,label){
  const n=make('span',className,'◉');n.setAttribute('aria-hidden','true');
  if(label){let hash=0;for(const c of label)hash=(Math.imul(hash,31)+c.codePointAt(0))>>>0;n.style.setProperty('--tile-hue',String(hash%360));}
  return n;
 }
 function tile(row){
  let n=tiles.get(row.key);
  if(!n){n=button('album-tile');n.append(art('tile-fallback',row.title),make('strong'),make('small'));
   n.addEventListener('click',()=>openDetail(row.key));
   tiles.set(row.key,n);
  }
  n.querySelector('strong').textContent=row.title;
  n.querySelector('small').textContent=[row.artist,String(row.files.length)+' тр.'].filter(Boolean).join(' · ');
  coverOf(n,row.coverId,{album:row.title,artist:row.artist});
  return n;
 }
 function matches(q,row){
  if(!q)return true;
  return norm(row.title+' '+row.artist).includes(q)||row.files.some(f=>{
   const e=entries.get(f.id);
   return norm((e?.title||'')+' '+(e?.artist||'')+' '+f.name).includes(q);
  });
 }
 function findRow(){
  const m=result();return selected===noAlbum?(m.unknown.length?info(m.unknown,true):null):m.albums.find(a=>a.key===selected);
 }
 function openDetail(key){fromArtist=null;selected=key;lastDetailSignature='';paint();back?.focus();}
 function showDetail(){
  const a=findRow();if(!a){selected=null;return false;}
  grid.hidden=true;detail.hidden=false;
  const backLabel=fromArtist!==null?' К исполнителю':' К альбомам';
  if(back?.lastChild?.nodeType===3)back.lastChild.nodeValue=backLabel;
  back?.setAttribute('aria-label',backLabel.trim());
  const signature=JSON.stringify([a.title,a.artist,a.coverId,...a.files.map(f=>f.id)]);
  if(signature!==lastDetailSignature){
   lastDetailSignature=signature; const hdr=make('div','album-header'), text=make('div','album-header-text');
   headerArt=make('div','album-header-art');headerArt.append(art('tile-fallback',a.title));
   headerCoverId=a.coverId;
   const title=make('h2','',a.title),desc=make('p','',[a.artist,String(a.files.length)+' тр.'].filter(Boolean).join(' · '));
   const all=button('primary','Воспроизвести альбом');if(a.key===noAlbum)all.textContent='Воспроизвести все';
   all.addEventListener('click',()=>play(findRow()||a));
   text.append(title,desc,all);hdr.append(headerArt,text);
   const list=make('div','album-tracklist');detailNodes.clear();
   for(const [i,f] of a.files.entries()){
    const data=entries.get(f.id),n=button('album-track track-row'),label=make('span','track-label',data?.title||f.name.replace(/\.mp3$/i,''));
    n.append(make('span','track-number',String(data?.track||i+1).padStart(2,'0')),label);
    
    n.setAttribute('aria-current',String(f.id===current));n.addEventListener('click',()=>play(findRow()||a,(findRow()||a).files.findIndex(x=>x.id===f.id)));
    detailNodes.set(f.id,n);
    if(data?.artist){const wrap=make('div','queue-entry'),link=button('credit-link row-credit',data.artist);link.setAttribute('aria-label','Об исполнителе: '+data.artist);link.onclick=()=>jumpArtist(data.artist,link);wrap.append(n,link);list.append(wrap);}else list.append(n);
   }
   body.replaceChildren(hdr,list);
  }
  coverOf(headerArt,headerCoverId,{album:a.title,artist:a.artist});return true;
 }
 function artistResult(){
  const stamp=result();
  if(artistAnalysisFor!==stamp){artistAnalysis=groupArtists(files,entries,stamp);artistAnalysisFor=stamp;}
  return artistAnalysis;
 }
 function unknownArtist(rows){return {key:noArtist,name:'Исполнитель не указан',files:rows,albums:[],genres:[],coverId:null};}
 function findArtist(){
  const data=artistResult();return artistKey===noArtist?(data.unknown.length?unknownArtist(data.unknown):null):data.artists.find(a=>a.key===artistKey);
 }
 function openArtist(key){
  returnView=null;artistBack.lastChild.nodeValue=' Все исполнители';artistKey=key;artistSignature='';paint();artistBack.focus();
 }
 function jumpArtist(name,trigger){
  const key=artistKeyOf(name);if(!key||!artistResult().artists.some(r=>r.key===key))return;
  if(!inArtists||artistKey===null||artistKey!==key){
   returnView={kind:inArtists?'artists':inAlbums?'albums':'tracks',album:selected,artist:artistKey,from:fromArtist,trigger};
  }
  artistKey=key;artistSignature='';artistBack.lastChild.nodeValue=returnView?' Назад':' Все исполнители';
  switchTab('artists');artistBack.focus({preventScroll:true});artistDetail.scrollIntoView({block:'start'});
 }
 function notePlayed(id,d){
  if(!byId.has(id)||!d?.artist)return;
  // Playback already read these tags. Do not wait for a whole-library scan, and never cache lyrics/audio here.
  const prev=entries.get(id)||{};
  entries.set(id,{...prev,album:d.album||prev.album||'',title:d.title||prev.title||'',artist:d.artist,albumArtist:d.albumArtist||prev.albumArtist||'',disc:d.disc??prev.disc,track:d.track??prev.track,genres:d.genres||prev.genres||[],hasCover:!!d.cover||!!prev.hasCover});
  analysisDirty=true;schedulePaint();
 }
 function displayArtistTile(row){
  let n=artistTiles.get(row.key);
  if(!n){n=button('album-tile artist-tile');const mark=art('tile-fallback',row.name);
   mark.textContent=row.key===noArtist?'?':row.name.trim().split(/\s+/).slice(0,2).map(x=>Array.from(x)[0]).join('').toLocaleUpperCase();
   n.append(mark,make('strong'),make('small'));n.addEventListener('click',()=>openArtist(row.key));artistTiles.set(row.key,n);
  }
  n.querySelector('strong').textContent=row.name;
  n.querySelector('small').textContent=row.files.length+' тр.'+(row.albums.length?' · '+row.albums.length+' альб.':'');
  coverOf(n,row.coverId);return n;
 }
 function albumFromArtist(key){
  fromArtist=artistKey;selected=key;lastDetailSignature='';
  switchTab('albums');back.focus();
 }
 function showArtist(){
  const row=findArtist();if(!row){artistKey=null;return false;}
  artistGrid.hidden=true;artistDetail.hidden=false;
  const signature=JSON.stringify([row.name,row.coverId,row.genres,...row.albums.map(a=>[a.key,a.title]),...row.files.map(f=>f.id)]);
  if(signature!==artistSignature){
   artistSignature=signature;
   const hdr=make('div','album-header artist-header'),content=make('div','album-header-text');
   artistArt=make('div','album-header-art artist-avatar');artistArt.append(art('tile-fallback',row.name));
   const summary=make('p','artist-description','В медиатеке: '+row.files.length+' тр. · '+row.albums.length+' альб.');
   content.append(make('h2','',row.name),summary);
   if(row.genres.length)content.append(make('p','artist-description','Жанры из тегов: '+row.genres.join(' · ')));
   if(row.coverId)content.append(make('p','artist-cover-note','Иллюстрация: обложка релиза, не портрет.'));
   const all=button('primary','Воспроизвести все');all.addEventListener('click',()=>play(findArtist()||row));content.append(all);
   hdr.append(artistArt,content);
   const blocks=[hdr];
   if(row.key!==noArtist){
    if(infoKey!==row.key){infoKey=row.key;infoNode=createArtistInfo(row.name,bioMap);}
    if(infoNode)blocks.push(infoNode);
   }
   if(row.albums.length){
    const albums=make('section','artist-albums');albums.append(make('h3','','Альбомы'));
    const list=make('div','artist-album-links');
    for(const a of row.albums){const n=button('artist-album-link',a.title);n.addEventListener('click',()=>albumFromArtist(a.key));list.append(n);}
    albums.append(list);blocks.push(albums);
   }
   const tracks=make('section','artist-tracklist'),list=make('div','album-tracklist');tracks.append(make('h3','','Треки'));
   artistNodes.clear();
   for(const [i,f] of row.files.entries()){
    const data=entries.get(f.id),n=button('album-track track-row'),label=make('span','track-label',data?.title||f.name.replace(/\.mp3$/i,''));
    n.append(make('span','track-number',String(i+1).padStart(2,'0')),label);
    if(data?.album)n.append(make('small','track-sub',data.album));
    n.setAttribute('aria-current',String(f.id===current));n.addEventListener('click',()=>{const r=findArtist()||row,idx=r.files.findIndex(x=>x.id===f.id);if(idx>=0)play(r,idx);});
    artistNodes.set(f.id,n);list.append(n);
   }
   tracks.append(list);blocks.push(tracks);artistBody.replaceChildren(...blocks);
  }
  coverOf(artistArt,row.coverId);return true;
 }
 function paintArtists(line,total){
  const {artists,unknown}=artistResult();
  if(artistProgress)artistProgress.textContent=line;
  if(artistCount)artistCount.textContent=artists.length+' исп.';
  if(artistKey!==null&&showArtist())return;
  artistDetail.hidden=true;artistGrid.hidden=false;
  const q=norm(getSearch?.()), rows=[...artists];if(unknown.length)rows.push(unknownArtist(unknown));
  const found=rows.filter(row=>!q||norm(row.name).includes(q)||row.albums.some(a=>norm(a.title).includes(q))||
   row.genres.some(g=>norm(g).includes(q))||row.files.some(f=>norm((entries.get(f.id)?.title||'')+' '+f.name).includes(q)));
  const visible=found.slice(0,artistMax),keep=new Set(visible.map(a=>a.key));
  for(const [k,n] of artistTiles)if(!keep.has(k)){observer?.unobserve(n);artistTiles.delete(k);}
  const want=visible.map(displayArtistTile);if(found.length>artistMax)want.push(moreArtists);
  if(!want.length){
   artistEmptyTitle.textContent=!total?'Твоя коллекция ждёт':scanController?'Собираю исполнителей':q?'Ничего не найдено':'Исполнители не указаны';
   artistEmptyNote.textContent=!total?'Подключи Google Диск, чтобы открыть свою медиатеку.':scanController?'Карточки появятся по мере чтения тегов MP3.':q?'Попробуй имя, альбом, трек или жанр.':'Исполнители определяются только по тегам MP3.';
   want.push(artistEmpty);
  }
  for(const [i,n] of want.entries()){const at=artistGrid.children[i];if(at!==n)artistGrid.insertBefore(n,at||null);}
  while(artistGrid.children.length>want.length)artistGrid.lastElementChild.remove();
 }
 function paint(){
  clearTimeout(repaintTimer);repaintTimer=undefined;
  const {albums,unknown,pending,error}=result();
  const total=files.length, parsed=total-pending-error, withC=Array.from(entries.values()).filter(v=>v.hasCover&&!v.error).length;
  const line=!total?'Сначала подключи папку Google Диска или выбери MP3.':
   !hadScan?'Нажми «Проверить альбомы и обложки», чтобы прочитать теги.':
   (scanController?'Читаю теги':pending?'Проверка приостановлена':'Проверка завершена')+
   ': '+parsed+' из '+total+(pending?' · ждут '+pending:'')+(error?' · ошибок '+error:'')+
   ' · с обложкой '+withC+(truncated?' · проверь подключение Диска':'');
  if(progress)progress.textContent=line;
  if(count)count.textContent=albums.length+' альб.';
  if(auditState)auditState.textContent=hadScan?line:'';
  if(audit){audit.textContent=scanController?((inAlbums||inArtists)?'Проверка выполняется':'Остановить проверку'):'Проверить альбомы и обложки';audit.disabled=!!scanController&&(inAlbums||inArtists);}
  if(inArtists){paintArtists(line,total);return;}
  if(!inAlbums)return;
  if(selected!==null&&showDetail())return;
  detail.hidden=true;grid.hidden=false;
  const q=norm(getSearch?.()), rows=albums.filter(row=>matches(q,row));
  if(unknown.length){const unknownRow=info(unknown,true);if(matches(q,unknownRow))rows.push(unknownRow);}
  const keep=new Set(rows.slice(0,maxTiles).map(x=>x.key));
  for(const [k,n] of tiles)if(!keep.has(k)){observer?.unobserve(n);tiles.delete(k);}
  const want=rows.slice(0,maxTiles).map(tile);
  if(want.length<rows.length)want.push(endButton);
  if(!want.length){
   emptyTitle.textContent=!total?'Твоя коллекция ждёт':scanController?'Собираю альбомы':q?'Ничего не найдено':'Альбомов пока нет';
   emptyNote.textContent=!total?'Подключи Google Диск, чтобы открыть свою медиатеку.':scanController?'Альбомы будут появляться по мере чтения тегов.':q?'Попробуй другое название, исполнителя или трек.':'Известные альбомы появятся, когда будут прочитаны теги файлов.';
   want.push(empty);
  }
  for(const [i,n] of want.entries()){const at=grid.children[i];if(at!==n)grid.insertBefore(n,at||null);}
  while(grid.children.length>want.length)grid.lastElementChild.remove();
 }
 function schedulePaint(){if(!repaintTimer)repaintTimer=setTimeout(paint,320);}
 function switchTab(next,notify=true){
  inAlbums=next==='albums';inArtists=next==='artists';
  for(const [tab,panel,kind] of tabs){
   const active=next===kind;panel.hidden=!active;tab.setAttribute('aria-selected',String(active));tab.setAttribute('aria-pressed',String(active));tab.tabIndex=active?0:-1;
  }
  if(inAlbums||inArtists)startAudit();
  paint();pumpThumb();if(notify)onViewChange?.(next);
 }
 for(const [index,[tab,,kind]] of tabs.entries()){
  tab.addEventListener('click',()=>{if(kind==='albums')fromArtist=null;switchTab(kind);});
  tab.addEventListener('keydown',e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();
   const n=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
   if(tabs[n][2]==='albums')fromArtist=null;
   switchTab(tabs[n][2]);tabs[n][0].focus();
  });
 }
 back?.addEventListener('click',()=>{
  if(fromArtist!==null){artistKey=fromArtist;fromArtist=null;selected=null;switchTab('artists');artistBack.focus();return;}
  const n=tiles.get(selected);selected=null;paint();(n||albumsTab).focus();
 });
 artistBack.addEventListener('click',()=>{
  if(returnView){const v=returnView;returnView=null;selected=v.album;artistKey=v.artist;fromArtist=v.from;artistSignature='';artistBack.lastChild.nodeValue=' Все исполнители';switchTab(v.kind);
   if(v.trigger?.isConnected)v.trigger.focus();else (v.kind==='tracks'?tracksTab:v.kind==='albums'?albumsTab:artistsTab).focus();return;}
  const n=artistTiles.get(artistKey);artistKey=null;paint();(n||artistsTab).focus();});
 function searchChanged(){maxTiles=48;artistMax=48;if(inAlbums&&selected!==null){selected=null;fromArtist=null;}if(inArtists&&artistKey!==null)artistKey=null;paint();}
 function setCurrent(id){
  for(const nodes of [detailNodes,artistNodes]){nodes.get(current)?.setAttribute('aria-current','false');nodes.get(id)?.setAttribute('aria-current','true');}
  current=id;
 }
 switchTab('tracks',false);
 return {setFiles,setCompanions,mappedCover,resetRows,attachRow,siblingCover,rememberCover,jumpArtist,notePlayed,searchChanged,clear,selectTracks:()=>switchTab('tracks'),selectArtists:()=>switchTab('artists'),activeIsAlbums:()=>inAlbums,activeIsArtists:()=>inArtists,setCurrent,libraryMeta:id=>entries.get(id),startAudit,stopAudit};
}
