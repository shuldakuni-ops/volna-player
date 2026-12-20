import { tag, tagLength, mergeLegacy, MAX_TAG } from './core.mjs?v=artists1';

const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
const tidy = s => typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '';
const norm = s => tidy(s).normalize('NFC').toLowerCase();
const number = (s, fallback) => {
  const match = /^\s*(\d+)(?:\s*\/|\s*$)/.exec(String(s ?? ''));
  const n = match ? Number(match[1]) : 0;
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
};

export function groupAlbums(files, entries) {
  const byKey = new Map(), unknown = [];
  let pending = 0, error = 0;
  for (const file of files) {
    const data = entries.get(file.id);
    if (!data) { pending++; continue; }
    if (data.error) { error++; continue; }
    const title = tidy(data.album);
    if (!title) { unknown.push(file); continue; }
    const artist = tidy(data.albumArtist) || tidy(data.artist);
    const key = JSON.stringify(artist ? [norm(title), norm(artist)] : [norm(title), '', file.id]);
    let row = byKey.get(key);
    if (!row) {
      row = { key, title, artist, files: [], coverId: null };
      byKey.set(key, row);
    }
    row.files.push(file);
  }
  const albums = [...byKey.values()];
  for (const album of albums) {
    album.files.sort((a, b) => {
      const x = entries.get(a.id), y = entries.get(b.id);
      return number(x.disc, 1) - number(y.disc, 1)
        || number(x.track, Infinity) - number(y.track, Infinity)
        || collator.compare(a.name, b.name)
        || collator.compare(a.id, b.id);
    });
    album.coverId = album.files.find(f => entries.get(f.id).hasCover)?.id ?? null;
  }
  albums.sort((a, b) => collator.compare(a.title, b.title) || collator.compare(a.artist, b.artist)
    || (a.key < b.key ? -1 : Number(a.key > b.key)));
  return { albums, unknown, pending, error };
}

async function part(file, api, signal, start, end, suffix = false) {
  if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
  const limit = suffix ? end : end - start + 1;
  if (file.file) {
    const blob = suffix ? file.file.slice(-end) : file.file.slice(start, end + 1);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
    return bytes;
  }
  const range = suffix ? 'bytes=-' + end : 'bytes=' + start + '-' + end;
  const response = await api('files/' + encodeURIComponent(file.id) + '?alt=media', signal, range);
  const cancel = async () => { try { await response.body?.cancel(); } catch {} };
  if (response.status !== 206) {
    await cancel();
    throw new Error('Expected HTTP 206 for ' + range);
  }
  const declared = Number(response.headers?.get('content-length'));
  if (declared > limit) { await cancel(); throw new Error('Range larger than requested'); }
  // Content-Length is not always exposed cross-origin. Enforce the limit
  // while reading too, so a nonconforming response cannot buffer the MP3.
  const reader = response.body?.getReader();
  if (!reader) throw new Error('No response body for ' + range);
  const buffer = new Uint8Array(limit);
  let length = 0;
  try {
    while (true) {
      if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
      const chunk = await reader.read();
      if (chunk.done) break;
      if (length + chunk.value.length > limit) throw new Error('Range larger than requested');
      buffer.set(chunk.value, length);
      length += chunk.value.length;
    }
  } catch (e) {
    try { await reader.cancel(); } catch {}
    throw e;
  } finally { reader.releaseLock(); }
  if (signal?.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
  return buffer.subarray(0, length);
}

export async function readEntry(file, api, signal, wantCover = false) {
  let head = await part(file, api, signal, 0, 16383);
  const length = tagLength(head);
  if (length > MAX_TAG) throw new Error('ID3 tag is too large');
  if (length > head.length) {
    const rest = await part(file, api, signal, head.length, length - 1);
    if (head.length + rest.length !== length) throw new Error('Truncated ID3 tag');
    const all = new Uint8Array(length);
    all.set(head); all.set(rest, head.length); head = all;
  }
  let decoded = length ? tag(head) : {};
  if (!decoded.album || !decoded.artist || !decoded.title) decoded = mergeLegacy(decoded, await part(file, api, signal, 0, 128, true));
  const result = {
    album: tidy(decoded.album), artist: tidy(decoded.artist), albumArtist: tidy(decoded.albumArtist),
    title: tidy(decoded.title), disc: number(decoded.disc, 0), track: number(decoded.track, 0),
    hasCover: Boolean(decoded.cover), genres: decoded.genres || []
  };
  if (wantCover && decoded.cover) result.cover = decoded.cover;
  return result;
}
