import assert from 'node:assert/strict';
import { groupArtists } from './artist-library.mjs';
import { groupAlbums,readEntry } from './album-library.mjs';
const fs=['a','b','c','d','e','f','g','h','i'].map(id=>({id,name:id+'.mp3'}));
const entries=new Map([
 ['a',{artist:'Écho',albumArtist:'Various Artists',album:'Collection',track:2,genres:['Hip-Hop']}],
 ['b',{artist:'Луна',albumArtist:'Various Artists',album:'Collection',track:1,hasCover:true,genres:['Рэп']}],
 ['c',{artist:'E\u0301cho ',albumArtist:'Various Artists',album:'Collection',track:3,genres:['HIP-HOP','Rock']}],
 ['d',{artist:'Écho & Луна',album:'Single',genres:['Dance']}],
 ['e',{albumArtist:'Various Artists',album:'Collection'}],
 ['f',{artist:'Écho',title:'Solo',hasCover:true}],
 ['g',{error:true}],
 ['i',{artist:'Echo'}]
]);
const albums=groupAlbums(fs,entries);
const x=groupArtists(fs,entries,albums);
assert.deepEqual(x,groupArtists(fs,entries));
assert.equal(x.artists.length,4);assert.equal(x.pending,1);assert.equal(x.error,1);assert.deepEqual(x.unknown.map(f=>f.id),['e']);
const a=x.artists.find(a=>a.name==='Écho');
assert.deepEqual(a.files.map(f=>f.id),['a','c','f']);
assert.deepEqual(a.genres,['Hip-Hop','Rock']);
assert.equal(a.coverId,'f');
assert.deepEqual(a.albums[0].files.map(f=>f.id),['a','c']);
assert.equal(a.albums[0].key,albums.albums.find(a=>a.title==='Collection').key);
assert.equal(a.albums[0].coverId,'b');
assert.ok(x.artists.some(a=>a.name==='Écho & Луна'));
assert.ok(!x.artists.some(a=>a.name==='Various Artists'));
const b=Buffer.from,pack=Buffer.concat;
const syn=n=>b([n>>21&127,n>>14&127,n>>7&127,n&127]);
const uint=n=>b([n>>>24,n>>>16&255,n>>>8&255,n&255]);
for(const [v,id,raw,expected] of [
 [2,'TCO','(17)',['Rock']],[3,'TCON','(17)Alternative Rock',['Alternative Rock']],
 [4,'TCON','Рэп\0Hip-Hop\0HIP-HOP\0(RX)',['Рэп','Hip-Hop','Remix']],
 [4,'TCON','17\0(17)(8)\0(999)',['Rock','Jazz']]
]){
 const data=pack([b([3]),b(raw)]);
 const frame=pack([b(id),v===2?uint(data.length).subarray(1):v===3?uint(data.length):syn(data.length), v===2?b([]):b([0,0]),data]);
 const head=pack([b([73,68,51,v,0,0]),syn(frame.length),frame,b(new Uint8Array(180))]);
 const got=await readEntry({file:new Blob([head])},null,new AbortController().signal);
 assert.deepEqual(got.genres,expected);
}
const tail=Buffer.alloc(128);tail.write('TAG');tail.write('Old Record',63);
tail.write('Artiste',33);tail[40]=0xe9;tail.write('Legacy Title',3);tail[127]=17;
const old=await readEntry({file:new Blob([Buffer.alloc(1024),tail])},null,new AbortController().signal);
assert.deepEqual([old.title,old.artist,old.album,old.genres],['Legacy Title','Artisteé','Old Record',['Rock']]);
const primary=b([3,78,101,119]);
const frame=pack([b('TPE1'),syn(primary.length),b([0,0]),primary]);
const v2=pack([b([73,68,51,4,0,0]),syn(frame.length),frame,Buffer.alloc(128),tail]);
const mixed=await readEntry({file:new Blob([v2])},null,new AbortController().signal);
assert.equal(mixed.artist,'New');assert.equal(mixed.title,'Legacy Title');
console.log('PASS: artist identity, NFC/non-ASCII, literal collabs, compilation links, genre parsing and deduplication.');

