import assert from 'node:assert/strict';
import {groupAlbums,readEntry} from './album-library.mjs';

const file = (id, name = id+'.mp3') => ({id, name});
const files = [
  file('1'),file('2'),file('3'),file('4'),file('5'),file('6'),
  file('7','Track 2.mp3'),file('8','Track 10.mp3'),file('9'),file('10'),
  file('11'),file('12')
];
const entries = new Map([
 ['1',{album:' Greatest  Hits ',artist:'Band A',disc:'2/2',track:'1/8'}],
 ['2',{album:'greatest hits',artist:'Band A',disc:1,track:3,hasCover:true}],
 ['3',{album:'Greatest Hits',artist:'Band B'}],
 ['4',{album:'Collection',artist:'Performer A',albumArtist:'Various Artists',track:'12'}],
 ['5',{album:'Collection',artist:'Performer B',albumArtist:'VARIOUS ARTISTS',track:'2',hasCover:true}],
 ['6',{album:'Collection',artist:'Performer B',track:'1'}],
 ['7',{album:'Numbers',artist:'Name'}],['8',{album:'Numbers',artist:'Name'}],
 ['9',{album:'  '}],['10',{error:true}],
 ['12',{album:'greatest hits',artist:'Band A',track:'2'}]
]);
const all=groupAlbums(files,entries);
assert.equal(all.albums.length,5);
const band=all.albums.find(a=>a.artist==='Band A');
assert.deepEqual(band.files.map(f=>f.id),['12','2','1']);
assert.equal(band.coverId,'2');
assert.equal(all.albums.find(a=>a.artist==='Band B').files.length,1);
assert.deepEqual(all.albums.find(a=>/various/i.test(a.artist)).files.map(f=>f.id),['5','4']);
assert.deepEqual(all.albums.find(a=>a.title==='Numbers').files.map(f=>f.id),['7','8']);
assert.deepEqual(all.unknown.map(f=>f.id),['9']);
assert.equal(all.pending,1);assert.equal(all.error,1);

const b=Buffer.from,pack=Buffer.concat;
const syn=n=>b([n>>21&127,n>>14&127,n>>7&127,n&127]);
const uint=n=>b([n>>>24,n>>>16&255,n>>>8&255,n&255]);
const frame=(id,data)=>pack([b(id),uint(data.length),b([0,0]),data]);
const txt=(id,value)=>frame(id,pack([b([3]),b(value)]));
const picture=Buffer.alloc(50000);b([255,216,255,224]).copy(picture);
const body=pack([txt('TALB','Moon'),txt('TPE1','Performer'),txt('TIT2','Sound'),
 txt('TPE2','Producer'),txt('TRCK','3/7'),txt('TPOS','2/2'),
 frame('APIC',pack([b([0]),b('image/jpeg\0'),b([3,0]),picture]))]);
const tagged=pack([b([73,68,51,3,0,0]),syn(body.length),body]);
const mp3=Buffer.alloc(8*1024*1024);tagged.copy(mp3);
const requests=[];
const mocked=source=>async (path,signal,range)=>{
  requests.push(range);
  assert.equal(path,'files/mock?alt=media');assert.ok(range);
  const m=/^bytes=(\d*)-(\d+)$/.exec(range);assert.ok(m);
  const start=m[1]?Number(m[1]):Math.max(0,source.length-Number(m[2]));
  const end=m[1]?Number(m[2])+1:source.length;
  return new Response(source.subarray(start,end), {status:206});
};
const ctrl=new AbortController();
const remote={id:'mock'};
const row=await readEntry(remote,mocked(mp3),ctrl.signal);
assert.equal(row.album,'Moon');assert.equal(row.title,'Sound');assert.equal(row.artist,'Performer');assert.equal(row.hasCover,true);
assert.equal('cover' in row,false);
assert.deepEqual(requests,['bytes=0-16383','bytes=16384-'+(tagged.length-1)]);
const covered=await readEntry(remote,mocked(mp3),ctrl.signal,true);
assert.equal(covered.cover.mime,'image/jpeg');assert.equal(covered.cover.bytes.length,50000);
assert.deepEqual(await readEntry({file:new Blob([mp3])},null,ctrl.signal),row);
const legacy=Buffer.alloc(1024*1024);
legacy.write('TAG',legacy.length-128);legacy.write('Old Record',legacy.length-128+63);
requests.length=0;
assert.equal((await readEntry(remote,mocked(legacy),ctrl.signal)).album,'Old Record');
assert.deepEqual(requests,['bytes=0-16383','bytes=-128']);
await assert.rejects(readEntry(remote,()=>new Response('no-range'),ctrl.signal),/206/);
await assert.rejects(readEntry(remote,()=>new Response('bad',{status:206,headers:{'content-length':'50000'}}),ctrl.signal),/larger/);
await assert.rejects(readEntry(remote,mocked(tagged.subarray(0,-1)),ctrl.signal),/Truncated/);
let called=false;ctrl.abort();
await assert.rejects(readEntry(remote,()=>{called=true;},ctrl.signal),{name:'AbortError'});
assert.equal(called,false);
console.log('PASS: album/artist grouping, compilation grouping, natural disc/track order, bounded ID3-only reads, embedded artwork and cancellation');
