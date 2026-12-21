export function folderId(x){
 x=x.trim(); if(/^[\w-]{10,}$/.test(x))return x;
 try{const u=new URL(x); if(u.origin==='https://drive.google.com'){const id=u.pathname.match(/\/folders\/([\w-]+)/)?.[1]||u.searchParams.get('id'); if(id&&/^[\w-]{10,}$/.test(id))return id;}}catch{}
 throw Error('Нужна ссылка на папку Google Drive или её ID.');
}
export async function listFiles(id, api, signal, onCompanion=null){
 const found=new Map(), seen=new Set(); let page='';
 do{
  const p=new URLSearchParams({q:"'"+folderId(id)+"' in parents and trashed=false",fields:'nextPageToken,files(id,name,mimeType,modifiedTime,size)',pageSize:'1000',orderBy:'name_natural'});
  if(page)p.set('pageToken',page);
  const j=await (await api('files?'+p,signal)).json();
  for(const f of j.files||[]){
   if(f.name==='.volna-artwork-v1.json'||f.name==='.volna-artists-v1.json'){onCompanion?.(f);continue;}
   if(f.id&&(/\.mp3$/i.test(f.name)||f.mimeType==='audio/mpeg')&&f.mimeType!=='application/vnd.google-apps.folder')found.set(f.id,f);
  }
  page=j.nextPageToken||''; if(page&&seen.has(page))throw Error('Диск повторил страницу списка.'); seen.add(page);
 }while(page); return [...found.values()];
}
function unsync(b){
 const out=new Uint8Array(b.length);let n=0;
 for(let i=0;i<b.length;i++){out[n++]=b[i];if(b[i]===255&&b[i+1]===0)i++;}
 return out.subarray(0,n);
}
function sync(b,i){
 if(i+4>b.length||b.subarray(i,i+4).some(x=>x>=128))return -1;
 return (b[i]<<21)|(b[i+1]<<14)|(b[i+2]<<7)|b[i+3];
}
function uint(b,i){return new DataView(b.buffer,b.byteOffset+i,4).getUint32(0);}
// UTF-16 с BOM может сохранять порядок байтов между строками одного кадра.
function decoder(enc){
 let endian='utf-16le';
 return bytes=>{
  if(enc===0)return Array.from(bytes,x=>String.fromCharCode(x)).join('').replace(/\x00+$/g,'');
  if(enc===1){
   if(bytes[0]===254&&bytes[1]===255){endian='utf-16be';bytes=bytes.subarray(2);}
   else if(bytes[0]===255&&bytes[1]===254){endian='utf-16le';bytes=bytes.subarray(2);}
  }
  return new TextDecoder(enc===1?endian:enc===2?'utf-16be':'utf-8').decode(bytes).replace(/\x00+$/g,'');
 };
}
export const MAX_TAG=16*1024*1024, MAX_COVER=8*1024*1024;
export function tagLength(h){
 if(h.length<10||h[0]!==73||h[1]!==68||h[2]!==51||![2,3,4].includes(h[3]))return 0;
 const n=sync(h,6);return n<0?0:10+n;
}
function picture(f,v22){
 const enc=f[0];if(enc>3||f.length<6)return null;
 const split=v22?3:f.indexOf(0,1);if(split<1||split>128)return null;
 const kind=f[split+1];
 // Do not display external URLs, logos or artist portraits as album artwork.
 if(![0,3,4].includes(kind))return null;
 const width=enc===1||enc===2?2:1;
 let p=split+2;while(p+width<=f.length&&(f[p]!==0||(width===2&&f[p+1]!==0)))p+=width;
 const bytes=f.subarray(p+width);
 if(bytes.length<10||bytes.length>MAX_COVER)return null;
 let mime='';
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)mime='image/jpeg';
 else if(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)mime='image/png';
 else if(String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&String.fromCharCode(...bytes.subarray(8,12))==='WEBP')mime='image/webp';
 else if(['GIF87a','GIF89a'].includes(String.fromCharCode(...bytes.subarray(0,6))))mime='image/gif';
 return mime?{kind,mime,bytes}:null;
}
export function legacyMetadata(b){
 if(b.length!==128||String.fromCharCode(...b.subarray(0,3))!=='TAG')return {title:'',artist:'',album:'',genres:[]};
 const text=(from,to)=>decoder(0)(b.subarray(from,to)).replace(/\x00.*$/s,'').trim();
 const genre=genreCodes[b[127]];
 return {title:text(3,33),artist:text(33,63),album:text(63,93),genres:genre?[genre]:[]};
}
export function legacyAlbum(b){return legacyMetadata(b).album;}
export function mergeLegacy(data,b){
 const old=legacyMetadata(b);
 return {...data,title:data.title||old.title,artist:data.artist||old.artist,
  album:data.album||old.album,genres:data.genres?.length?data.genres:old.genres};
}
const genreCodes = ('Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|AlternRock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock').split('|');
function parseGenres(raw){
 const genres=new Map();
 const push=x=>{x=x.trim();if(x&&!genres.has(x.toLowerCase()))genres.set(x.toLowerCase(),x);};
 const code=x=>x==='RX'?'Remix':x==='CR'?'Cover':genreCodes[Number(x)]||'';
 for(let genre of raw.split('\x00')){
  genre=genre.trim();if(!genre)continue;
  if(/^\d+$/.test(genre)){push(code(genre));continue;}
  let match,codes=[];
  while((match=/^\((\d+|RX|CR)\)/.exec(genre))){
   codes.push(code(match[1]));genre=genre.slice(match[0].length).trim();
  }
  if(genre)push(genre.startsWith('((')?genre.slice(1):genre);
  else for(const value of codes)push(value);
 }
 return [...genres.values()];
}
export function tag(b){
 const out={plain:'',timed:[]};
 if(b.length<10||String.fromCharCode(...b.subarray(0,3))!=='ID3'||![2,3,4].includes(b[3]))return out;
 const major=b[3], flags=b[5], length=sync(b,6);
 if(length<0)return out;
 let body=b.subarray(10,Math.min(b.length,10+length));
 if(major<4&&(flags&128))body=unsync(body);
 if(major===4&&(flags&16)&&body.length===length&&body.length>=10&&String.fromCharCode(...body.subarray(body.length-10,body.length-7))==='3DI')body=body.subarray(0,body.length-10);
 let p=0;
 if(major===2&&(flags&64))return out;
 if(major>=3&&(flags&64)){if(body.length<4)return out;p=major===4?sync(body,0):4+uint(body,0);if(p<6||p>body.length)return out;}
 const v22=major===2, fh=v22?6:10, names={PIC:'APIC',TAL:'TALB',TT2:'TIT2',TP1:'TPE1',TP2:'TPE2',TPA:'TPOS',TRK:'TRCK',TCO:'TCON',ULT:'USLT',SLT:'SYLT'};
 while(p+fh<=body.length){
  const key=String.fromCharCode(...body.subarray(p,p+(v22?3:4)));if(!/^[A-Z0-9]+$/.test(key))break;
  const id=v22?names[key]:key;
  const size=v22?(body[p+3]*65536+body[p+4]*256+body[p+5]):major===4?sync(body,p+4):uint(body,p+4), format=v22?0:body[p+9];p+=fh;
  if(size<0||p+size>body.length)break;
  let f=body.subarray(p,p+size);p+=size;
  if(!['USLT','SYLT','APIC','TALB','TPE1','TIT2','TPE2','TPOS','TRCK','TCON'].includes(id))continue;
  if(major<4){if(format&0xc0)continue;if(format&32)f=f.subarray(1);}
  else{
   if(format&12)continue;
   if((flags&128)||(format&2))f=unsync(f);
   if(format&64)f=f.subarray(1);
   if(format&1){if(f.length<4||sync(f,0)<0)continue;f=f.subarray(4);}
  }
  if(id==='APIC'){
   const pic=picture(f,v22);if(pic&&(!out.cover||({3:3,0:2,4:1}[pic.kind]>{3:3,0:2,4:1}[out.cover.kind])))out.cover=pic;
   continue;
  }
  if(id==='TCON'){
   if(!out.genres&&f.length>1&&f.length<=65536&&f[0]<4)out.genres=parseGenres(decoder(f[0])(f.subarray(1)));
   continue;
  }
  if(['TALB','TIT2','TPE1','TPE2','TPOS','TRCK'].includes(id)){
   const key={TALB:'album',TIT2:'title',TPE1:'artist',TPE2:'albumArtist',TPOS:'disc',TRCK:'track'}[id];
   if(!out[key]&&f.length>1&&f.length<=65536&&f[0]<4)out[key]=decoder(f[0])(f.subarray(1)).split('\x00').filter(Boolean).join(' / ').trim();
   continue;
  }
  if(f.length<(id==='USLT'?5:7)||![0,1,2,3].includes(f[0]))continue;
  const enc=f[0], decode=decoder(enc), w=enc===1||enc===2?2:1;
  const z=start=>{for(let i=start;i+w<=f.length;i+=w)if(f[i]===0&&(w===1||f[i+1]===0))return i;return -1;};
  let start=id==='USLT'?4:6, stop=z(start);
  if(stop<0)continue;decode(f.subarray(start,stop));start=stop+w;
  if(id==='USLT'){if(!out.plain)out.plain=decode(f.subarray(start)).trim();continue;}
  if(f[4]!==2)continue;
  const rows=[];
  while(start<f.length&&(stop=z(start))>=0&&stop+w+4<=f.length){
   const line=decode(f.subarray(start,stop)).trim(), ms=uint(f,stop+w);
   if(line)rows.push({line,ms});start=stop+w+4;
  }
  if(rows.length&&!out.timed.length)out.timed=rows.sort((a,b)=>a.ms-b.ms);
 }
 return out;
}
export function shuffled(n,mix,random=Math.random){const order=Array.from({length:n},(_,i)=>i);if(mix)for(let i=n-1;i>0;i--){const j=Math.floor(random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}return order;}
export function activeLine(timed,seconds){let lo=0,hi=timed.length;while(lo<hi){const m=(lo+hi)>>1;if(timed[m].ms<=seconds*1000)lo=m+1;else hi=m;}return lo-1;}
