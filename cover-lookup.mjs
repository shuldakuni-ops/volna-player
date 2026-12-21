// Display-time discovery, not a bulk library lookup. Only request a release
// when playing an uncovered track. No Drive IDs, files, tokens or referrers.
const clean=s=>String(s||'').normalize('NFC').trim().replace(/\s+/gu,' ');
const fold=s=>clean(s).toLowerCase();
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const safe=s=>{const v=clean(s);return v&&v.length<=150&&!/[|\u0000-\u001f]/u.test(v)?v:'';};
export const albumKey=d=>d?.album&&(d.albumArtist||d.artist)?JSON.stringify([fold(d.album),fold(d.albumArtist||d.artist)]):'';
export function exactGroup(rows,title,artist,single=false){
 const eligible=(rows||[]).filter(r=>uuid.test(r.id)&&fold(r.title)===fold(title)&&(!single||r['primary-type']==='Single')&&
  fold((r['artist-credit']||[]).map(c=>(c.name||c.artist?.name||'')+(c.joinphrase||'')).join(''))===fold(artist));
 return eligible.length===1?eligible[0].id:null;
}
const hits=new Map();let nextQuery=0;
function save(key,value,ttl){if(hits.size>=96)hits.delete(hits.keys().next().value);hits.set(key,{value,until:Date.now()+ttl});return value;}
const escape=s=>s.replace(/([+\-&|!(){}\[\]^"~*?:\\/])/g,'\\$1');
export async function publishedCover(d,signal){
 const title=safe(d.album||d.title),artist=safe(d.albumArtist||d.artist);
 if(!title||!artist||signal.aborted)return '';
 const key=JSON.stringify([fold(title),fold(artist),!d.album]);
 const hit=hits.get(key);if(hit&&hit.until>Date.now())return hit.value;
 // Global paced requests: skipping rapidly must not generate a burst or a playlist scan.
 const delay=Math.max(0,nextQuery-Date.now());nextQuery=Date.now()+delay+1100;
 if(delay)await new Promise(r=>setTimeout(r,delay));if(signal.aborted)return '';
 const ctrl=new AbortController(),cancel=()=>ctrl.abort();signal.addEventListener('abort',cancel,{once:true});
 const timer=setTimeout(cancel,6000);
 try{
  const q='releasegroup:"'+escape(title)+'" AND artist:"'+escape(artist)+'"';
  const u='https://musicbrainz.org/ws/2/release-group/?'+new URLSearchParams({query:q,fmt:'json',limit:'12'});
  const response=await fetch(u,{signal:ctrl.signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)return '';
  const data=await response.json(), id=exactGroup(data['release-groups'],title,artist,!d.album);
  if(!id)return save(key,'',600000);
  const url='https://coverartarchive.org/release-group/'+id+'/front-500';
  const image=new Image();image.referrerPolicy='no-referrer';
  const ok=await new Promise(resolve=>{const stop=()=>finish(false);function finish(v){image.onload=image.onerror=null;ctrl.signal.removeEventListener('abort',stop);resolve(v);}
   if(ctrl.signal.aborted)return finish(false);ctrl.signal.addEventListener('abort',stop,{once:true});
   image.onload=()=>finish(image.naturalWidth>0);image.onerror=()=>finish(false);image.src=url;});
  if(ctrl.signal.aborted)return '';return save(key,ok?url:'',ok?86400000:600000);
 }catch{return '';}finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}
}
