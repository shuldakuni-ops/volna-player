// Optional private folder companions. Only exact, ordinary Drive files from the
// requested folder are read. Nothing here writes to Drive or exports a catalog.
export const ART='.volna-artwork-v1.json', BIOS='.volna-artists-v1.json', LIMIT=2*1024*1024;
const idOK=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{10,180}$/.test(s);
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const https=s=>{if(typeof s!=='string'||s.length>1800)return null;try{const u=new URL(s);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password?u:null;}catch{return null;}};
const sub=(h,domain)=>h===domain||h.endsWith('.'+domain);
const uuid='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
export function imageURL(s){
 const u=https(s);if(!u||u.search||u.hash)return '';
 const h=u.hostname,p=u.pathname;
 if(h==='music-bandlink.s3.yandex.net'&&/^\/img\/bandlinks\/[A-Za-z0-9_-]+\.(?:jpeg|jpg|png)$/i.test(p))return u.href;
 if(h==='f4.bcbits.com'&&/^\/img\/a\d+(?:_\d+)?\.(?:jpg|jpeg|png)$/i.test(p))return u.href;
 if(h==='coverartarchive.org'&&new RegExp('^/(?:release|release-group)/'+uuid+'/(?:front(?:-(?:250|500|1200))?|[0-9]+-(?:250|500|1200)\\.(?:jpg|jpeg|png))$','i').test(p))return u.href;
 if((h==='gr-oborona.ru'||h==='www.gr-oborona.ru')&&/^\/alboms\/[\w-]+\/cover\.(?:jpe?g|png)$/i.test(p))return u.href;
 return '';
}
const sourceHosts=['band.link','bandcamp.com','musicbrainz.org','open.spotify.com','music.apple.com','zvuk.com','gr-oborona.ru','the-flow.ru','wikipedia.org','g59records.com','billboard.com','pitchfork.com','rollingstone.com','grammy.com','umg-russia.ru','npr.org','complex.com','allmusic.com','ria.ru','tass.ru','meduza.io','afisha.ru','daily.afisha.ru','theguardian.com','bbc.com','bbc.co.uk','nytimes.com','gq.com','xxlmag.com','intermedia.ru','universalmusic.com','republicrecords.com'];
export function sourceURL(s){const u=https(s);if(!u||u.search||!sourceHosts.some(h=>sub(u.hostname,h)))return '';return u.href;}
const videoHosts=['youtube.com','www.youtube.com','m.youtube.com'];
const editorialHosts=['forbes.ru','bg.ru','effective-records.com','i-m-i.ru','interscope.com','srsly.ru','dazeddigital.com','34mag.net','qobuz.com','rbc.ru','tv.apple.com','onefiinix.com','music.amazon.com','huckmag.com','gatamagazine.com'];
function bioSourceURL(s){const u=https(s);if(!u)return '';
 if(videoHosts.includes(u.hostname)&&u.pathname==='/watch'&&/^\?v=[a-zA-Z0-9_-]{11}$/.test(u.search)&&!u.hash)return u.href;
 if(!u.search&&editorialHosts.some(h=>sub(u.hostname,h)))return u.href;
 return sourceURL(s);
}
const label=(v,max)=>typeof v==='string'&&v.trim().length<=max?v.trim().replace(/\s+/gu,' '):'';
const stamp=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT/.test(s)?Date.parse(s):NaN;
function revision(f,n,s,t){return !!f&&typeof n==='string'&&n===f.name&&s!=null&&/^\d{1,15}$/.test(String(s))&&String(s)===String(f.size)&&stamp(t)===stamp(f.modifiedTime);}
export function readArt(doc,files){
 const map=new Map(),byId=new Map(files.map(f=>[f.id,f]));if(doc?.version!==1||!plain(doc.entries))return map;
 if(Object.keys(doc.entries).length>6000)return map;
 for(const [id,row] of Object.entries(doc.entries)){
  const f=byId.get(id);if(!idOK(id)||!plain(row)||!revision(f,row.name,row.size,row.modifiedTime))continue;
  const url=sourceURL(row.sourceUrl),text=label(row.sourceLabel,140);if(!url||!text)continue;
  const pic=imageURL(row.coverUrl),donor=byId.get(row.donorFileId);
  const pinned=donor&&donor.id!==id&&idOK(donor.id)&&revision(donor,row.donorName,row.donorSize,row.donorModifiedTime)&&/^[a-f0-9]{64}$/i.test(row.expectedArtworkSha256||'');
  if(!pic&&!pinned)continue;
  map.set(id,{pic,url,text,donor:pinned?donor:null,sha:pinned?row.expectedArtworkSha256.toLowerCase():'',album:row.editionKnown===true?label(row.album,220):''});
 }
 return map;
}
const fold=s=>s.trim().replace(/\s+/gu,' ').normalize('NFC').toLowerCase();
export function readBios(doc){
 const map=new Map(),clashes=new Set();if(doc?.version!==1||!Array.isArray(doc.artists)||doc.artists.length>3000)return map;
 for(const r of doc.artists){
  if(!plain(r)||(own(r,'confidence')&&r.confidence!=='high'))continue;
  const name=label(r.name,160),text=label(r.bio,1500),links=Array.isArray(r.sources)?r.sources.slice(0,8).flatMap(s=>{const u=bioSourceURL(s?.url),l=label(s?.label,140);return u&&l?[[l,u]]:[];}):[];
  if(!name||text.length<35||!links.length)continue;
  const record={text,links};const keys=new Set([name,...(Array.isArray(r.aliases)?r.aliases.slice(0,25).map(v=>label(v,160)):[])].filter(Boolean).map(fold));
  for(const key of keys){if(clashes.has(key))continue;if(map.has(key)){map.delete(key);clashes.add(key);}else map.set(key,record);}
 }
 return map;
}
export async function boundedJSON(response,max=LIMIT){
 if(!response.ok||Number(response.headers.get('content-length'))>max)throw Error('size');
 const stream=response.body?.getReader();if(!stream)throw Error('stream');
 const d=new TextDecoder('utf-8',{fatal:true});let n=0,s='';
 try{for(;;){const {value,done}=await stream.read();if(done)break;n+=value.length;if(n>max)throw Error('size');s+=d.decode(value,{stream:true});}s+=d.decode();return JSON.parse(s);}
 catch(e){try{await stream.cancel();}catch{}throw e;}finally{try{stream.releaseLock();}catch{}}
}
export async function readPrivate(list,name,api,signal){
 const eligible=list.filter(f=>f.name===name);if(eligible.length!==1||signal?.aborted)return null;
 const f=eligible[0];if(!idOK(f.id)||!['application/json','text/plain','application/octet-stream'].includes(f.mimeType)||!/^\d{1,9}$/.test(String(f.size))||+f.size<=0||+f.size>LIMIT)return null;
 const ctrl=new AbortController(),cancel=()=>ctrl.abort();signal?.addEventListener('abort',cancel,{once:true});const timer=setTimeout(cancel,4000);
 try{return await boundedJSON(await api('files/'+encodeURIComponent(f.id)+'?alt=media',ctrl.signal));}catch{return null;}finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
export async function checkPicture(bytes,want){
 if(!globalThis.crypto?.subtle||!bytes||!want)return false;
 const buf=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(buf)].map(n=>n.toString(16).padStart(2,'0')).join('')===want;
}
