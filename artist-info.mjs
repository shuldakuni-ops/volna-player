// Public facts only. No library scan runs this module: the listener first
// explains what leaves the device, then sends one user-selected artist name.
const base = 'https://www.wikidata.org/w/api.php';
const seen = new Map(), selected = new Map();
const qid = /^Q[1-9]\d{0,15}$/;
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const clean = (x, max) => typeof x === 'string' ? x.replace(/\s+/g,' ').trim().slice(0,max) : '';
const add = (tag, cls, label) => {const e=document.createElement(tag);if(cls)e.className=cls;if(label)e.textContent=label;return e;};
const button = (label, cls) => {const b=add('button',cls,label);b.type='button';return b;};
const limited = (map,k,v) => {if(map.size>=60)map.delete(map.keys().next().value);map.set(k,v);};
export function searchURL(name) {
  const params=new URLSearchParams({action:'wbsearchentities',language:'ru',uselang:'ru',type:'item',limit:'7',format:'json',origin:'*',search:clean(name,220)});
  return base+'?'+params;
}
export function artistRows(data) {
  if(!Array.isArray(data?.search))return [];
  // Pure display strings only. Source URLs are constructed from validated IDs.
  const ids=new Set();
  return data.search.flatMap(r=>{
    if(!qid.test(r?.id)||ids.has(r.id))return [];
    const label=clean(r.label,160),description=clean(r.description,260);
    if(!label||!description)return [];
    // Exclude clearly different types even if they mention a singer in their description.
    if(/^(?:музыкальн\w* )?(?:альбом|концерт|фильм|песня|сингл|композиция|эпизод|саундтрек|дискография|studio album|album|song|single|film)\b/iu.test(description)||
      /^(?:альбом|концерт|фильм|песня|сингл|композиция|эпизод|саундтрек|дискография)(?:\s|$)/iu.test(description))return [];
    ids.add(r.id);return [{id:r.id,label,description}];
  });
}
export function confirmedArtist(data) {
  return (data?.claims?.P434||[]).some(c=>c.rank!=='deprecated'&&uuid.test(c?.mainsnak?.datavalue?.value||''));
}
async function request(url){
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),9000);
 try{
  const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:ctl.signal,cache:'no-store'});
  if(!r.ok)throw Error('http');
  const data=await r.json();if(data?.error)throw Error('service');return data;
 }finally{clearTimeout(timer);}
}
function link(text,href){
 const a=add('a','artist-info-source',text);a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';return a;
}
export function createArtistInfo(name){
 const artist=clean(name,220), card=add('section','artist-info'), head=add('h4','', 'Об исполнителе');
 const lead=add('p','artist-info-lead');
 const body=add('div','artist-info-results');
 card.append(head,lead,body);
 const lookup=button('Найти справку','artist-info-button');
 const web=()=>link('Поиск в Wikidata ↗','https://www.wikidata.org/wiki/Special:Search?search='+encodeURIComponent(artist));
 function initial(){
  lead.textContent='Справка из Wikidata по запросу. Сервис получит только имя «'+artist+'», без списка треков и данных Диска.';
  body.replaceChildren(lookup);
 }
 function show(r){
  lead.textContent=r.description[0].toLocaleUpperCase('ru')+r.description.slice(1);
  const change=button('Другой исполнитель','artist-info-button');
  change.onclick=()=>{selected.delete(artist);choose(seen.get(artist)||[]);};
  body.replaceChildren(link(r.label+' · Wikidata ↗','https://www.wikidata.org/wiki/'+r.id),change);
 }
 function choose(rows){
  lead.textContent=rows.length?'Выбери нужного исполнителя. Одноимённые записи не привязываются автоматически.':'Подходящая справка не нашлась. Треки и информация из твоих MP3 остаются доступны.';
  body.replaceChildren();
  for(const row of rows){
   const b=button(row.label+' · '+row.description,'artist-info-option');
   b.onclick=async()=>{
    body.replaceChildren();lead.textContent='Проверяю запись исполнителя…';
    try{
     const data=await request(base+'?'+new URLSearchParams({action:'wbgetclaims',entity:row.id,property:'P434',format:'json',origin:'*'}));
     if(confirmedArtist(data)){limited(selected,artist,row);show(row);return;}
     lead.textContent='В этой записи нет подтверждения, что это музыкальный исполнитель. Автоматически связывать её с треками не будем.';
     body.append(link('Проверить запись в Wikidata ↗','https://www.wikidata.org/wiki/'+row.id));
    }catch{lead.textContent='Справочник сейчас не ответил. Музыку можно слушать дальше.';}
    const back=button('Вернуться к вариантам','artist-info-button');back.onclick=()=>choose(rows);body.append(back);
   };
   body.append(b);
  }
  body.append(web());
 }
 lookup.onclick=async()=>{
  if(seen.has(artist)){choose(seen.get(artist));return;}
  lookup.disabled=true;lead.textContent='Ищу публичную справку…';
  try{const rows=artistRows(await request(searchURL(artist)));limited(seen,artist,rows);choose(rows);}
  catch{lead.textContent='Не удалось связаться с Wikidata. Можно повторить запрос или открыть справочник отдельно.';body.replaceChildren(lookup,web());}
  finally{lookup.disabled=false;}
 };
 if(selected.has(artist))show(selected.get(artist));else initial();
 return card;
}
