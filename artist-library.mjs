import { artistKeyOf } from './artist-info.mjs?v=profile2';
import { groupAlbums } from './album-library.mjs?v=artists1';

const nameOf = value => typeof value === 'string' ? value.trim().replace(/\s+/g,' ').normalize('NFC') : '';
const keyOf = value => nameOf(value).toLowerCase();
const order = new Intl.Collator('ru', { sensitivity:'base', numeric:true });
const compare = (a,b) => order.compare(a,b) || (a < b ? -1 : Number(a > b));

export function groupArtists(files, entries, albumIndex = null) {
  const byKey = new Map(), fileToArtist = new Map(), unknown = [];
  let pending = 0, error = 0;
  for (const file of files) {
    const data = entries.get(file.id);
    if (!data) { pending++; continue; }
    if (data.error) { error++; continue; }
    const name = nameOf(data.artist);
    if (!name) { unknown.push(file); continue; }
    const key = artistKeyOf(name);
    let artist = byKey.get(key);
    if (!artist) {
      artist = { key, name, files:[], albums:[], genres:new Map(), coverId:null, remaining:[] };
      byKey.set(key, artist);
    }
    fileToArtist.set(file.id, artist);
    artist.remaining.push(file);
    for (const value of (Array.isArray(data.genres) ? data.genres : [])) {
      const genre = nameOf(value), id = keyOf(genre);
      if (genre && !artist.genres.has(id)) artist.genres.set(id, genre);
    }
  }
  const inAlbum = new Set();
  for (const album of (albumIndex || groupAlbums(files, entries)).albums) {
    const byArtist = new Map();
    for (const file of album.files) {
      const artist = fileToArtist.get(file.id);
      if (!artist) continue;
      inAlbum.add(file.id);
      let members = byArtist.get(artist);
      if (!members) { members=[]; byArtist.set(artist,members); }
      members.push(file);
    }
    for (const [artist, members] of byArtist) {
      const coverId = members.find(file => entries.get(file.id)?.hasCover)?.id || album.coverId;
      artist.albums.push({ ...album, files:members, coverId });
      artist.files.push(...members);
    }
  }
  const artists = [...byKey.values()].map(({ remaining, ...artist }) => {
    const loose = remaining.filter(file => !inAlbum.has(file.id));
    loose.sort((a,b) => compare(entries.get(a.id)?.title || a.name, entries.get(b.id)?.title || b.name)
      || compare(a.id,b.id));
    artist.files.push(...loose);
    artist.coverId = artist.files.find(file => entries.get(file.id)?.hasCover)?.id
      || artist.albums.find(album => album.coverId)?.coverId || null;
    artist.genres = [...artist.genres.values()].sort(compare);
    return artist;
  });
  artists.sort((a,b) => compare(a.name,b.name) || compare(a.key,b.key));
  return { artists, unknown, pending, error };
}

