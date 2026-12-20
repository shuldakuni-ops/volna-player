import {folderId,listFiles,tag,shuffled,activeLine} from './core.mjs';

const $=id=>document.getElementById(id);
const audio=$('audio'), retry=$('retry'), remember=$('remember');
const scope='https://www.googleapis.com/auth/drive.readonly';
const media=navigator.mediaSession;
const storageKey='volna.settings';
let token='', expires=0, queue=[], order=[], cursor=-1, mix=false;
let url='', abort, generation=0, timed=[], active=-1, scan, connectedFolder='', connectedClient='';
let pendingNext, expiryTimer;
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
    remember.onchange=saveSettings;
    for(const id of ['cid','folder'])$(id).addEventListener('change',saveSettings);
  }
}catch{}

function clearToken(){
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

async function api(path,signal){
  if(!token||Date.now()>=expires)throw Error(expiredMessage);
  const requestToken=token;
  const r=await fetch('https://www.googleapis.com/drive/v3/'+path,{
    cache:'no-store',headers:{Authorization:'Bearer '+requestToken},signal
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
function prepareNext(){
  const file=queue[order[cursor+1]];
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
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if(url)URL.revokeObjectURL(url);
  url='';
}
function retryVisible(visible){if(retry)retry.hidden=!visible;}
if(retry)retry.onclick=()=>play(cursor);
function clearPlayer(){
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
}
function setQueue(items){
  clearPlayer();
  queue=items;
  order=shuffled(queue.length,mix);
  render();
}
function refreshQueue(items){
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
    clearPlayer();
    order=shuffled(queue.length,mix);
  }else{
    order=previous.concat(shuffled(queue.length,mix).filter(index=>!used.has(index)));
    cursor=current?order.indexOf(positions.get(current.id)):-1;
    prepareNext();
  }
  render();
}
function render(){
  const q=$('search').value.toLocaleLowerCase().trim();
  const box=$('tracks'), frag=document.createDocumentFragment();
  let n=0;
  for(let i=0;i<queue.length;i++){
    if(!queue[i].name.toLocaleLowerCase().includes(q))continue;
    n++;
    const b=document.createElement('button');
    b.textContent=queue[i].name;
    b.setAttribute('aria-current',String(order[cursor]===i));
    b.onclick=()=>play(order.indexOf(i));
    frag.append(b);
  }
  box.replaceChildren(frag);
  $('count').textContent=n+' из '+queue.length+' треков';
}
function draw(data){
  timed=data.timed;
  active=-1;
  const l=$('lyrics');
  l.replaceChildren();
  l.scrollTop=0;
  if(timed.length){
    for(const x of timed){
      const row=document.createElement('div');
      row.textContent=x.line;
      l.append(row);
    }
    syncLyrics();
  }else l.textContent=data.plain||'В этом файле распознаваемый встроенный текст не найден.';
}
async function readTag(blob){
  const header=new Uint8Array(await blob.slice(0,10).arrayBuffer());
  if(header.length<10||header[0]!==73||header[1]!==68||header[2]!==51||
    ![3,4].includes(header[3])||header.subarray(6).some(byte=>byte>=128))return {plain:'',timed:[]};
  const length=(header[6]<<21)|(header[7]<<14)|(header[8]<<7)|header[9];
  return tag(new Uint8Array(await blob.slice(0,10+length).arrayBuffer()));
}
async function play(i){
  if(i<0||i>=order.length)return;
  retryVisible(false);
  abort?.abort();
  const controller=new AbortController();
  abort=controller;
  const g=++generation;
  release();
  cursor=i;
  const f=queue[order[i]];
  const prefetched=takeNext(f);
  if(prefetched)controller.signal.addEventListener('abort',()=>prefetched.controller.abort(),{once:true});
  $('now').textContent=f.name;
  $('lyrics').textContent='Читаю MP3…';
  timed=[];
  active=-1;
  render();
  if(media){
    media.playbackState='none';
    if('MediaMetadata'in window)media.metadata=new MediaMetadata({title:f.name.replace(/\.mp3$/i,'')});
  }
  try{
    // Когда файл готов заранее или локальный, play() вызывается в обработчике жеста.
    const blob=f.file||prefetched?.blob||await (prefetched?.promise||loadTrack(f,controller.signal));
    if(g!==generation)return;
    url=URL.createObjectURL(blob);
    audio.src=url;
    audio.play().catch(()=>{
      if(g===generation&&!controller.signal.aborted&&!audio.error){
        status('Если трек не стартовал сам, нажми ▶ в плеере.');
      }
    });
    status('Воспроизведение: '+f.name);
    prepareNext();
    try{
      const parsed=await readTag(blob);
      if(g===generation)draw(parsed);
    }catch{
      if(g===generation)$('lyrics').textContent='Не удалось прочитать встроенный текст MP3.';
    }
  }catch(e){
    if(g===generation){
      retryVisible(true);
      status(e.message);
      $('lyrics').textContent='Не удалось прочитать файл.';
    }
  }
}
function move(d){
  if(!order.length)return;
  const n=cursor<0?0:cursor+d;
  if(n>=0&&n<order.length)play(n);
}
audio.addEventListener('ended',()=>{
  if(audio.ended)move(1);
});
function syncLyrics(){
  if(!timed.length)return;
  const n=activeLine(timed,audio.currentTime);
  if(n===active)return;
  const l=$('lyrics');
  l.children[active]?.classList.remove('active');
  active=n;
  const row=l.children[n];
  if(row){
    row.classList.add('active');
    l.scrollTop=Math.max(0,row.offsetTop-l.clientHeight/3);
  }
}
for(const event of ['timeupdate','seeked'])audio.addEventListener(event,syncLyrics);
$('prev').onclick=()=>move(-1);
$('next').onclick=()=>move(1);
$('shuffle').onclick=()=>{
  const history=order.slice(0,cursor+1);
  const played=new Set(history);
  mix=!mix;
  order=history.concat(shuffled(queue.length,mix).filter(i=>!played.has(i)));
  prepareNext();
  $('shuffle').setAttribute('aria-pressed',String(mix));
  $('shuffle').textContent=mix?'Перемешивание включено':'Перемешать';
  render();
};
$('search').oninput=render;
if(media){
  for(const [action,fn] of [
    ['previoustrack',()=>move(-1)],['nexttrack',()=>move(1)],
    ['play',()=>{if(!url||audio.error)play(Math.max(0,cursor));else audio.play().catch(()=>status('Нажми ▶ в плеере.'));}],
    ['pause',()=>audio.pause()],
    ['seekto',details=>{if(Number.isFinite(details.seekTime)&&url)audio.currentTime=details.seekTime;}]
  ])try{media.setActionHandler(action,fn);}catch{}
  const playbackState=()=>{
    media.playbackState=url?(audio.paused?'paused':'playing'):'none';
  };
  for(const event of ['play','pause','ended'])audio.addEventListener(event,playbackState);
}
$('local').onchange=()=>{
  scan?.abort();
  $('connect').disabled=false;
  connectedFolder='';
  connectedClient='';
  clearToken();
  setQueue([...$('local').files].map((file,i)=>({id:'local-'+i,name:file.name,file})));
  status('Локальные файлы: '+queue.length);
};
$('disconnect').onclick=()=>{
  scan?.abort();
  $('connect').disabled=false;
  connectedFolder='';
  connectedClient='';
  clearToken();
  setQueue([]);
  status('Сессия плеера закрыта; разрешение Google можно отдельно отозвать в настройках аккаунта.');
};
$('connect').onclick=()=>{
  let id;
  try{id=folderId($('folder').value);}catch(e){status(e.message);return;}
  const cid=$('cid').value.trim();
  if(!/^[\w-]+\.apps\.googleusercontent\.com$/.test(cid)){status('Вставь OAuth Client ID из консоли (не Client Secret).');return;}
  if(!window.google?.accounts?.oauth2){status('Библиотека Google не загрузилась; проверь интернет или попробуй локальные MP3.');return;}
  saveSettings();
  scan?.abort();
  scan=new AbortController();
  const s=scan.signal;
  $('connect').disabled=true;
  status('Ожидаю разрешение Google…');
  const err=e=>{
    if(!s.aborted){
      status(e?.error_description||e?.error||e?.type||e?.message||'Вход не завершён.');
      $('connect').disabled=false;
    }
  };
  try{
    google.accounts.oauth2.initTokenClient({
      client_id:cid,scope,error_callback:err,
      callback:async r=>{
        if(s.aborted)return;
        if(!r.access_token){err(r);return;}
        try{
          const sameFolder=id===connectedFolder&&cid===connectedClient;
          if(!sameFolder){
            clearPlayer();
            connectedFolder='';
            connectedClient='';
            queue=[];
            order=[];
            render();
          }
          setToken(r.access_token,r.expires_in);
          const rows=await listFiles(id,api,s);
          if(!s.aborted){
            if(sameFolder)refreshQueue(rows);
            else setQueue(rows);
            connectedFolder=id;
            connectedClient=cid;
            status(rows.length?'Google Drive: '+rows.length+' MP3.':'В этой папке нет MP3 (подпапки не сканируются).');
            $('connect').disabled=false;
          }
        }catch(e){err(e);}
      }
    }).requestAccessToken({prompt:''});
  }catch(e){err(e);}
};
audio.addEventListener('error',()=>{
  if(audio.error&&audio.getAttribute('src')){
    retryVisible(true);
    status('Не удалось декодировать аудио. Проверь файл и формат.');
  }
});
