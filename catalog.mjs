import {groupAlbums,readEntry} from './album-library.mjs?v=album3';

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
    const r=st.get([scope,f.id]);r.onsuccess=()=>{const v=r.result;if(v?.ver===ver&&v.at>Date.now()-CACHE_AGE&&v.meta)out.push([f.id,v.meta]);};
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
const noAlbum=Symbol('unknown album');

export function createCatalog({api,onPlayAlbum,onPlayFile,getSearch,thumbnail,onViewChange}){
 const tracksTab=$('tracksTab'),albumsTab=$('albumsTab'),trackView=$('trackView'),albumView=$('albumView');
 const grid=$('albumGrid'),detail=$('albumDetail'),body=$('albumBody'),back=$('backAlbums'),progress=$('albumProgress'),count=$('albumCount');
 tracksTab.parentElement?.setAttribute('role','tablist');
 for(const [tab,panel] of [[tracksTab,trackView],[albumsTab,albumView]]){tab.setAttribute('role','tab');panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);}
 const audit=$('audit'),auditState=$('auditState'),rememberSetting=$('remember');
 let files=[], byId=new Map(), fileRevisions=new Map(), entries=new Map(), tiles=new Map(), thumbs=new Map(), thumbCalls=new Map();
 let folder=null, remember=false, controller=new AbortController(), scanController=null, cache=null, cacheReady=null;
 let inAlbums=false, selected=null, current=null, hadScan=false, stopped=false, truncated=false;
 let maxTiles=48, repaintTimer, cacheTimer, pendingCache=[], lastDetailSignature='';
 let analysis=null, analysisDirty=true, detailNodes=new Map(), headerArt=null, headerCoverId=null;
 const pendingThumbs=new Set();let coverWorkers=0;
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(es=>{
  for(const e of es)if(e.isIntersecting&&e.target.coverId){observer.unobserve(e.target);queueThumb(e.target.coverId);}
 },{rootMargin:'180px'}):null;
 const endButton=button('album-more','Показать ещё');
 endButton.addEventListener('click',()=>{maxTiles+=48;paint();});
 const empty=make('div','catalog-empty'); const emptyTitle=make('h3'),emptyNote=make('p');
 empty.append(emptyTitle,emptyNote);

 function cacheFlush(){clearTimeout(cacheTimer);cacheTimer=undefined;const batch=pendingCache;pendingCache=[];if(remember)writeCached(cache,folder,batch);}
 function stopScan(){scanController?.abort();scanController=null;}
 function reset(){
  cacheFlush(); controller.abort(); stopScan(); controller=new AbortController();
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
  if(inAlbums)startAudit();
  paint();
 }
 function clear(){reset();folder=null;files=[];byId.clear();fileRevisions.clear();remember=false;inAlbums=false;switchTab(false,false);}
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
      const clean={album:String(data.album||''),artist:String(data.artist||''),albumArtist:String(data.albumArtist||''),title:String(data.title||''),disc:data.disc,track:data.track,hasCover:!!data.hasCover};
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
 function stopAudit(){if(inAlbums||!scanController)return;stopped=true;stopScan();paint();}
 audit?.addEventListener('click',()=>{if(scanController&&!inAlbums)stopAudit();else startAudit();});
 function result(){if(analysisDirty){analysis=groupAlbums(files,entries);analysisDirty=false;}return analysis;}
 function coverOf(box,id){
  if(box.coverId!==id){observer?.unobserve(box);box.coverId=id;box.coverArt?.remove();box.coverArt=null;const mark=box.querySelector('.tile-fallback');if(mark)mark.hidden=false;}
  const src=id&&thumbs.get(id);
  if(src){if(!box.coverArt){const img=make('img');img.alt='';img.decoding='async';img.src=src;box.prepend(img);box.coverArt=img;const mark=box.querySelector('.tile-fallback');if(mark)mark.hidden=true;}return;}
  if(!id||thumbs.has(id))return;
  if(observer)observer.observe(box);else queueThumb(id);
 }
 function queueThumb(id){
  if(!inAlbums||!byId.has(id)||thumbs.has(id)||thumbCalls.has(id))return;
  pendingThumbs.add(id);pumpThumb();
 }
 function pumpThumb(){
  if(!inAlbums||coverWorkers>=1||!pendingThumbs.size)return;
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
  coverOf(n,row.coverId);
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
 function openDetail(key){selected=key;lastDetailSignature='';paint();back?.focus();}
 function showDetail(){
  const a=findRow();if(!a){selected=null;return false;}
  grid.hidden=true;detail.hidden=false;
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
    if(data?.artist)n.append(make('small','track-sub',data.artist));
    n.setAttribute('aria-current',String(f.id===current));n.addEventListener('click',()=>play(findRow()||a,(findRow()||a).files.findIndex(x=>x.id===f.id)));
    detailNodes.set(f.id,n);list.append(n);
   }
   body.replaceChildren(hdr,list);
  }
  coverOf(headerArt,headerCoverId);return true;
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
  if(audit){audit.textContent=scanController?(inAlbums?'Проверка выполняется':'Остановить проверку'):'Проверить альбомы и обложки';audit.disabled=!!scanController&&inAlbums;}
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
  inAlbums=next; trackView.hidden=next;albumView.hidden=!next;
  tracksTab.setAttribute('aria-selected',String(!next));albumsTab.setAttribute('aria-selected',String(next));
  tracksTab.setAttribute('aria-pressed',String(!next));albumsTab.setAttribute('aria-pressed',String(next));
  tracksTab.tabIndex=next?-1:0;albumsTab.tabIndex=next?0:-1;
  if(next)startAudit();paint();if(notify)onViewChange?.(next?'albums':'tracks');
 }
 tracksTab.addEventListener('click',()=>switchTab(false));albumsTab.addEventListener('click',()=>switchTab(true));
 for(const b of [tracksTab,albumsTab])b.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();
  const next=e.key==='Home'?false:e.key==='End'?true:!inAlbums;
  switchTab(next);(next?albumsTab:tracksTab).focus();
 });
 back?.addEventListener('click',()=>{const n=tiles.get(selected);selected=null;paint();(n||albumsTab).focus();});
 function searchChanged(){maxTiles=48;if(inAlbums&&selected!==null)selected=null;paint();}
 function setCurrent(id){detailNodes.get(current)?.setAttribute('aria-current','false');current=id;detailNodes.get(current)?.setAttribute('aria-current','true');}
 switchTab(false,false);
 return {setFiles,searchChanged,clear,selectTracks:()=>switchTab(false),activeIsAlbums:()=>inAlbums,setCurrent,libraryMeta:id=>entries.get(id),startAudit,stopAudit};
}
