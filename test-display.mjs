import assert from 'node:assert/strict';
import {tag,tagLength,legacyAlbum,MAX_COVER} from './core.mjs';
import {sessionRecord} from './display.mjs';
const cat=parts=>Buffer.concat(parts), buf=(x,enc)=>Buffer.from(x,enc);
const syn=n=>buf([n>>21&127,n>>14&127,n>>7&127,n&127]),be=n=>buf([n>>>24,n>>>16&255,n>>>8&255,n&255]);
const names={APIC:'PIC',TALB:'TAL',TIT2:'TT2',TPE1:'TP1',USLT:'ULT'};
function frame(v,id,data){return v===2?cat([buf(names[id]),be(data.length).subarray(1),data]):cat([buf(id),v===4?syn(data.length):be(data.length),buf([0,0]),data]);}
function sample(v,frames){const body=cat(frames);return cat([buf([73,68,51,v,0,0]),syn(body.length),body]);}
const text16=s=>cat([buf([1,255,254]),buf(s,'utf16le')]);
const png=buf('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
const pic=(v,kind,data)=>cat([buf([1]),buf(v===2?'PNG':'image/png\0'),buf([kind,0,0]),data]);
for(const v of [2,3,4]){
 const b=sample(v,[frame(v,'TIT2',text16('Ночь')),frame(v,'TPE1',text16('Группа')),frame(v,'TALB',text16('Луна')),frame(v,'APIC',pic(v,4,png)),frame(v,'APIC',pic(v,3,png)),frame(v,'APIC',pic(v,0,png)),frame(v,'USLT',cat([buf([0,101,110,103,0]),buf('sample lyric')]))]);
 const t=tag(b);assert.equal(tagLength(b),b.length);assert.equal(t.album,'Луна');assert.equal(t.artist,'Группа');assert.equal(t.title,'Ночь');
 assert.equal(t.plain,'sample lyric');assert.equal(t.cover.kind,3);assert.equal(t.cover.mime,'image/png');assert.deepEqual([...t.cover.bytes],[...png]);
 for(const x of [buf('<svg onload="bad"></svg>'),buf('https://example.invalid/x.png')])assert.equal(tag(sample(v,[frame(v,'APIC',pic(v,3,x))])).cover,undefined);
 assert.equal(tag(sample(v,[frame(v,'APIC',pic(v,8,png))])).cover,undefined);
 for(let i=0;i<b.length;i+=7)assert.doesNotThrow(()=>tag(b.subarray(0,i)));
}
const tail=Buffer.alloc(128);tail.write('TAG');tail.write('Legacy Album',63);assert.equal(legacyAlbum(tail),'Legacy Album');
assert.equal(legacyAlbum(buf('bad')),'');assert.equal(tagLength(buf([73,68,51,4,0,0,128,0,0,0])),0);
const b=Buffer.alloc(MAX_COVER+5);png.copy(b);
assert.equal(tag(sample(3,[frame(3,'APIC',pic(3,3,b))])).cover,undefined);
const now=Date.now(),v={token:'synthetic-fixture-only',folder:'PrivateFixture123',cid:'fixture.apps.googleusercontent.com',expires:now+3600000};
assert.deepEqual(sessionRecord(JSON.stringify(v),now),v);
for(const patch of [{expires:now},{expires:now-1},{expires:now+8*86400000},{token:''},{cid:'other'},{folder:'a/b'}])assert.equal(sessionRecord(JSON.stringify({...v,...patch}),now),null);
assert.equal(sessionRecord('{',now),null);
console.log('PASS: ID3v2.2/.3/.4 album, artist, title, pictures, safe image allowlist, front priority, v1, limits, truncated frames and tab session validation.');