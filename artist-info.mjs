// Look up only the artist whose card was opened. Never send album/file titles,
// playlists, Drive IDs, credentials or referrers to external reference sources.
const clean=s=>String(s??'').normalize('NFC').replace(/\s+/gu,' ').trim();
const fold=s=>clean(s).toLowerCase();
const special=/^163[\s_-]*(?:on[\s_-]*my[\s_-]*neck|он[\s_-]*май[\s_-]*н[еэ]к)$/iu;
export const artistKeyOf=s=>special.test(clean(s))?'163onmyneck':duoAlias(s)?'$uicideboy$':fold(s);
const featured={
 text:'163ONMYNECK (163 он май нек) — рэпер из объединения Melon Music («Мелон Мьюзик»). В феврале 2022 года он выпустил дебютный сольный альбом «No Offence» (по смыслу — «Без обид»). Многие песни он записал дома. В интервью артист рассказал, что трек «Коммерция» начитал на кухне, поставив ноутбук на подоконник.',
 links:[['Интервью с артистом · The Flow','https://the-flow.ru/new-flow/vol-7-163onmyneck'],['О дебютном альбоме · The Flow','https://the-flow.ru/releases/163onmyneck-no-offence']]
};
const duo={
 text:'$uicideboy$ («Суисайдбойз») — рэп-дуэт из Нового Орлеана. Его участники, Ruby da Cherry (Руби да Черри) и $crim (Скрим), — двоюродные братья. В их музыке мемфисский рэп 1990-х соседствует с поп-панком. В 2018 году они выпустили альбом о родном городе «I Want to Die in New Orleans» (буквально — «Я хочу умереть в Новом Орлеане»).',
 links:[['This Past Weekend · интервью с дуэтом','https://www.youtube.com/watch?v=esE635f-au8'],['Альбом на Apple Music','https://music.apple.com/us/album/i-want-to-die-in-new-orleans/1549337069']]
};
const duoAlias=s=>['$uicideboy$','suicideboys','$uicideboys','suicideboy$'].includes(fold(s));
const types={ru:['рэпер','певец','певица','музыкант','группа'],en:['rapper','singer','musician','band']};
const musical=/рэп[её]р|рэп[ -]исполнитель|хип-хоп[ -]исполнитель|музыкант|пев(?:ец|ица)|певц|вокалист|композитор|диджей|электронн\S* (?:музыкальн\S* )?(?:дуэт|проект)|(?:рок|поп|рэп|музыкальн\S*|хип-хоп|панк|метал|фолк)[ -](?:групп|дуэт|коллектив)|\b(?:rapper|singer|musician|band|(?:electronic (?:music )?|musical |hip hop |rock |pop )duo|composer|vocalist|record producer|DJ)\b/iu;
const wrong=/альбом|сингл|дискограф|фильм|песня|композиция|роман |одноим[её]н|значени[йя]|\b(?:album|song|single|film|discography|novel|disambiguation)\b/iu;
const source=(lang,title)=>'https://'+lang+'.wikipedia.org/wiki/'+encodeURIComponent(title.replace(/ /g,'_'));
const ruProse=s=>typeof s==='string'&&(s.match(/[А-Яа-яЁё]{2,}/gu)||[]).length>=4;
const safeTitle=s=>typeof s==='string'&&s.trim().length>0&&s.length<=120&&!/[|@\\/:<>\u0000-\u001f]/u.test(s);
function briefInRussian(desc,lead){
 // Accept a provider's short description or a simple subject–copula intro.
 // Do not infer identity or roles from collaborators mentioned later.
 const intro=lead.split(/(?<=[.!?])\s+/u)[0].match(/^[^.!?]{1,140}?\s+(?:is|was|are|were)\s+(?:an? |the )?([^.;:,(]{2,110})/iu)?.[1]||'';
 const d=(desc||intro).trim().toLowerCase().split(/\b(?:known for|from|formed|based in|with|best known|who|whose|of the|featuring|and member)\b/u)[0].trim();
 const rules=[[/\bduo\b/u,'дуэт'],[/\b(?:band|group)\b/u,'группа'],[/\brapper\b/u,'рэп-исполнитель'],[/\bcomposer\b/u,'композитор'],[/\b(?:singer|vocalist)\b/u,'вокал'],[/\bsongwriter\b/u,'автор песен'],[/\b(?:record|music) producer\b/u,'музыкальный продюсер'],[/\bdj\b/u,'диджей'],[/\bmusician\b/u,'музыкант']];
 if(!d||wrong.test(d))return 'Нашлась статья об исполнителе на английском. Подтверждённой биографии на русском пока нет.';
 const roles=rules.filter(([re])=>re.test(d)).map(([,v])=>v).slice(0,3);
 return roles.length?'Музыкальный профиль: '+roles.join(', ')+'. Подробная статья об исполнителе пока доступна только на английском.':'Нашлась статья об исполнителе на английском. Подтверждённой биографии на русском пока нет.';
}
export function buildUrl(name,lang){
 const names=[name,...types[lang].map(x=>name+' ('+x+')')];
 return 'https://'+lang+'.wikipedia.org/w/api.php?'+new URLSearchParams({action:'query',format:'json',formatversion:'2',origin:'*',prop:lang==='en'?'pageprops|extracts|langlinks':'pageprops|extracts',...(lang==='en'?{lllang:'ru',lllimit:'1'}:{}),exintro:'1',explaintext:'1',exchars:'650',exlimit:'max',redirects:'1',titles:names.join('|')});
}
export function readResult(data,name,lang){
 const q=data?.query;if(!q)return null;
 const titles=new Map([...(q.normalized||[]),...(q.redirects||[])].map(r=>[fold(r.from),fold(r.to)]));
 const match=new Set();
 for(const start of [name,...types[lang].map(t=>name+' ('+t+')')]){
  let s=fold(start);const visited=new Set();while(titles.has(s)&&!visited.has(s)){visited.add(s);s=titles.get(s);}match.add(s);
 }
 const rows=(q.pages||[]).filter(p=>{
  const extract=clean(p.extract);if(!p.title||p.missing||p.ns!==0||!match.has(fold(p.title))||!extract||p.pageprops?.disambiguation!==undefined)return false;
  const desc=clean(p.pageprops?.['wikibase-shortdesc']);
  const clause=(extract.split(/(?<=[.!?])\s+/u)[0]||'').slice(0,320);
  return (musical.test(desc)&&!wrong.test(desc))||(!wrong.test(desc)&&musical.test(clause)&&!wrong.test(clause));
 });
 if(rows.length!==1)return null; // No attaching a plausible but ambiguous namesake.
 const p=rows[0],txt=clean(p.extract);
 if(lang==='ru'){
  if(!ruProse(txt))return null;
  return {text:txt.length>550?(txt.slice(0,548).replace(/\s+\S*$/u,'')+'…'):txt,
   links:[['Русская Википедия · статья и авторы',source('ru',p.title)],['Лицензия CC BY-SA 4.0','https://creativecommons.org/licenses/by-sa/4.0/']]};
 }
 const ruTitle=p.langlinks?.find(l=>l.lang==='ru')?.title;
 return {text:briefInRussian(clean(p.pageprops?.['wikibase-shortdesc']),txt),
  links:[['Википедия · статья на английском',source('en',p.title)]],...(safeTitle(ruTitle)?{ruTitle}:{})};
}
const cache=new Map(),pending=new Map();
async function request(url){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),4500);
 try{
  const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:ctrl.signal});if(!res.ok)throw Error('http');
  const data=await res.json();if(!data.query||data.error)throw Error('service');return data;
 }finally{clearTimeout(timer);}
}
function fixed(name){return artistKeyOf(name)==='163onmyneck'?featured:duoAlias(name)?duo:null;}
export function resolveArtist(name){
 name=clean(name);const key=artistKeyOf(name);
 if(fixed(name))return Promise.resolve(fixed(name));
 if(!safeTitle(name))return Promise.resolve({missing:true});
 const hit=cache.get(key);if(hit&&hit.until>Date.now())return Promise.resolve(hit.value);
 if(pending.has(key))return pending.get(key);
 const work=(async()=>{
  let failed=false,result=null;
  for(const lang of ['ru','en']){
   try{result=readResult(await request(buildUrl(name,lang)),name,lang);
    if(result?.ruTitle){
     // English page names can differ from the Russian title. Follow the
     // interlanguage link only after positively matching the original musician.
     const t=result.ruTitle;try{const ru=readResult(await request(buildUrl(t,'ru')),t,'ru');if(ru)result=ru;}catch{}
    }
    if(result)break;
   }catch{failed=true;}
  }
  const value=result||(failed?{offline:true}:{missing:true});
  if(cache.size>=128)cache.delete(cache.keys().next().value);
  cache.set(key,{value,until:Date.now()+(result?86400000:failed?30000:600000)});return value;
 })().finally(()=>pending.delete(key));pending.set(key,work);return work;
}
const el=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label)n.textContent=label;return n;};
export function createArtistInfo(name,privateBios=null){
 const card=el('section','artist-info'),title=el('h3','','Об исполнителе'),lead=el('p','artist-info-lead'),body=el('div','artist-info-results');
 card.append(title,lead,body);lead.setAttribute('role','status');
 const show=r=>{
  if(r.text){lead.textContent=r.text;for(const [label,href] of r.links){const a=el('a','artist-info-source',label+' ↗');a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';body.append(a);}return;}
  lead.textContent=r.offline?'Справочник сейчас не ответил. Музыка и альбомы доступны ниже.':'Биографию под этим именем однозначно определить не удалось. Музыка и альбомы доступны ниже.';
 };
 const known=n=>{const f=fixed(n);if(f)return f;
  const entry=privateBios?.get(fold(n))||privateBios?.get(artistKeyOf(n));return ruProse(entry?.text)?entry:null;};
 const instant=known(name);
 if(instant)show(instant);
 else{
  // Never invent a group biography from several credits. Only split an exact
  // multi-value tag, or comma-separated credits when every part is known.
  const explicit=/\s+(?:feat\.?|ft\.?|featuring|\/)\s+|\s*;\s*/iu.test(name);
  const parts=name.split(explicit?/\s+(?:feat\.?|ft\.?|featuring|\/)\s+|\s*;\s*/iu:/\s*,\s*/u).map(clean).filter(Boolean);
  if(parts.length>1&&parts.length<=8&&parts.every(n=>known(n))){
   lead.textContent='Совместная запись. Об участниках:';for(const n of parts){const r=known(n),section=el('section','artist-member');
    section.append(el('h4','',n),el('p','artist-info-lead',r.text));for(const [label,href] of r.links){const a=el('a','artist-info-source',label+' ↗');a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';section.append(a);}body.append(section);}
  }else{lead.textContent='Загружаем биографию…';resolveArtist(name).then(show);}
 }
 return card;
}
