import assert from 'node:assert/strict';
import {artistKeyOf,readResult,resolveArtist,createArtistInfo,artistCredit} from './artist-info.mjs';
import {exactGroup,albumKey} from './cover-lookup.mjs';
const wiki=(pages,redirects=[])=>({query:{pages,redirects}});
const page=(title,extract,extra={})=>({ns:0,title,extract,...extra});
const hit=wiki([page('Volna Fixture (singer)','Volna Fixture is a singer and songwriter.')]);
const alias=wiki([page('Другой псевдоним','Другой псевдоним — российский рэпер и композитор.')],[{from:'Артист',to:'Другой псевдоним'}]);
assert.match(readResult(hit,'Volna Fixture','en').text,/вокал, автор песен/);
assert.match(readResult(alias,'Артист','ru').links[0][1],/^https:\/\/ru\.wikipedia.org\/wiki\//);
assert.equal(readResult(wiki([page('X','X is a singer.',{pageprops:{disambiguation:''}})]),'X','en'),null);
assert.equal(readResult(wiki([page('X','X is an album by rapper Y.')]),'X','en'),null);
assert.equal(readResult(wiki([page('X','X is a rapper.'),page('X (singer)','X is a singer.')]),'X','en'),null);
assert.equal(readResult(wiki([page('Y','Y is a singer.')]),'X','en'),null);
let calls=[];globalThis.fetch=async (url,options)=>{calls.push({url,options});return {ok:true,json:async()=>url.includes('en.wikipedia.org')?hit:wiki([])};};
const el=tag=>({tag,children:[],textContent:'',append(...kids){this.children.push(...kids);},setAttribute(){}});
globalThis.document={createElement:el};
for(const name of ['163ONMYNECK','163 on my neck','163 он май нек','163 Он Май Нэк']){
 const card=createArtistInfo(name);assert.equal(artistKeyOf(name),'163onmyneck');assert.match(card.children[1].textContent,/No Offence/);assert.match(card.children[2].children[0].href,/the-flow\.ru/);
}assert.equal(calls.length,0);
const both=await Promise.all([resolveArtist('Volna Fixture'),resolveArtist('Volna Fixture')]);assert.equal(both[0],both[1]);assert.match(both[0].text,/автор песен/);assert.equal(calls.length,2);
assert.equal((await resolveArtist('Volna Fixture')).text,both[0].text);assert.equal(calls.length,2);
assert.ok(calls.every(({options})=>options.credentials==='omit'&&options.referrerPolicy==='no-referrer'));
globalThis.fetch=async()=>{throw Error('offline')};assert.deepEqual(await resolveArtist('No connection fixture'),{offline:true});
const id='98761234-1234-1234-abcd-123456789abc', release={id,title:'A','artist-credit':[{name:'B'}],'primary-type':'Single'};
assert.equal(exactGroup([release],'A','B',true),id);assert.equal(exactGroup([release],'A','C'),null);assert.equal(exactGroup([release,release],'A','B'),null);assert.equal(exactGroup([{...release,'primary-type':'Album'}],'A','B',true),null);
assert.notEqual(albumKey({artist:'A',album:'1'}),albumKey({artist:'B',album:'1'}));assert.equal(albumKey({artist:'A'}),'');
console.log('PASS: instant artist profile, aliases, single-flight cache, name-only request, disambiguation, provider failure, strict artwork identity.');

const {nextRun}=await import('./continuation.mjs');assert.deepEqual(nextRun(4,1,[0,1],false,i=>i===2?'same':i===3?'other':'same'),[3,2,0,1]);assert.deepEqual(nextRun(2,1,[0,1],false),[0,1]);assert.deepEqual(nextRun(1,0,[0],false),[0]);assert.equal(nextRun(4,1,[0,1],true,i=>i===3?'B':'A',()=>0)[0],3);
console.log('PASS: end of album prefers another release, handles shuffle and tiny libraries.');

assert.ok(readResult(wiki([page('Synthetic','Synthetic was a French electronic music duo.')]),'Synthetic','en'));assert.ok(readResult(wiki([page('Пример','Пример — французский электронный дуэт.')]),'Пример','ru'));

for(const n of ['$uicideboy$','Suicideboys','Suicideboy$'])assert.match(createArtistInfo(n).children[1].textContent,/Ruby da Cherry/);
const duo=createArtistInfo('163ONMYNECK feat. $uicideboy$');assert.match(duo.children[1].textContent,/Совместная запись/);assert.equal(duo.children[2].children.length,2);

const mixed=wiki([page('Mixed','Mixed is a singer and songwriter.')]);
assert.equal(readResult(mixed,'Mixed','ru'),null);
assert.ok(!readResult(mixed,'Mixed','en').text.includes('Mixed is a singer'));
const mapped=wiki([page('Public Fixture','Public Fixture is a composer.',{langlinks:[{lang:'ru',title:'Публичный пример'}]})]);
globalThis.fetch=async url=>({ok:true,json:async()=>url.includes('en.wikipedia')?mapped:decodeURIComponent(url).includes('Публичный+пример')?wiki([page('Публичный пример','Публичный пример — российский композитор и музыкант.')]):wiki([])});
assert.match((await resolveArtist('Public Fixture')).text,/российский композитор/);
assert.match((await resolveArtist('163ONMYNECK')).text,/по смыслу — «Без обид»/);
assert.match((await resolveArtist('$uicideboy$')).text,/Руби да Черри/);
assert.match((await resolveArtist('$uicideboy$')).text,/буквально — «Я хочу умереть в Новом Орлеане»/);
const foreign=new Map([['foreign fixture',{text:'This is a fictional artist with an English introduction only.',links:[]}]]);
assert.notEqual(createArtistInfo('Foreign Fixture',foreign).children[1].textContent,foreign.get('foreign fixture').text);
assert.deepEqual(await resolveArtist('private@example.com'),{missing:true});
console.log('PASS: Russian editorial and sidecar guard, alternate Russian interwiki, Russian-only English fallback and name privacy.');

// Synthetic credits only: real private sidecars / library metadata never go in this repo.
const bio=n=>({text:'Проверенная справка об отдельном участнике для этого теста: '+n,links:[['Источник','https://musicbrainz.org/']]});
const leadBio=bio('Первый'),guestBio=bio('Второй'),shortBio=bio('Третий'),other=bio('Четвёртый');
const dictionary=new Map([['stage, second',leadBio],['stage',shortBio],['guest',guestBio],['alias',guestBio],['next',other]]);
const exact=artistCredit('Stage, Second',dictionary);
assert.equal(exact.kind,'single');assert.equal(exact.profile,leadBio);
const full=artistCredit('Stage, Second, Guest',dictionary);assert.equal(full.kind,'group');assert.deepEqual(full.people.map(x=>x.profile),[leadBio,guestBio]);assert.deepEqual(full.missing,[]);
assert.deepEqual(artistCredit('Stage,Second feat. Guest',dictionary).people.map(x=>x.profile),[leadBio,guestBio]);
assert.deepEqual(artistCredit('Stage, Second ( feat Guest)',dictionary).people.map(x=>x.profile),[leadBio,guestBio]);
const missing=artistCredit('Stage, Second feat. Unverified',dictionary);assert.deepEqual(missing.people.map(x=>x.profile),[leadBio]);assert.deepEqual(missing.missing,['Unverified']);
const part=artistCredit('Stage, Second, Guest, Unverified',dictionary);assert.deepEqual(part.people.map(x=>x.profile),[leadBio,guestBio]);assert.deepEqual(part.missing,['Unverified']);
assert.equal(artistCredit('Stage, Some Word',dictionary).kind,'unresolved'); // punctuation could belong to one stage name
assert.equal(artistCredit('Backstage feat. Guest',dictionary).people.length,1); // no substring match
const crossing=new Map([['x, y',leadBio],['y, z',guestBio],['z',shortBio],['x',other]]);
assert.equal(artistCredit('X, Y, Z',crossing).kind,'unresolved');
assert.equal(artistCredit('Guest feat. Alias',dictionary).people.length,1);
let outbound=0;globalThis.fetch=async()=>{outbound++;throw Error('not allowed');};
const partialCard=createArtistInfo('Stage, Second feat. Unverified',dictionary);
assert.equal(partialCard.children[2].children.length,2);assert.match(partialCard.children[2].children[1].textContent,/Без подтверждённой справки: Unverified/);
const ambiguous=createArtistInfo('X, Y, Z',crossing);assert.match(ambiguous.children[1].textContent,/без изменений/);assert.equal(outbound,0);
console.log('PASS: whole-name first; longest verified complete aliases; parenthesized features; partial, ambiguous and duplicate credits; no public lookup for composite credits.');
