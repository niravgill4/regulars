// A zip file of a few text files (https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT).
// No ZIP64: each file and the whole thing must stay under 4 GB.
import { crc32, deflateRawSync } from 'node:zlib';

/** Version 2.0, the UTF-8 names flag, and deflate. */
const VERSION = 20, UTF8 = 0x0800, DEFLATE = 8;

/** The time the way MS-DOS wrote it, which zip still does. */
const stamp = (at: Date) => [
  (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
  ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
] as const;

export function zip(files: { name: string; content: string }[], at: Date): Buffer {
  const [time, date] = stamp(at);
  const bodies: Buffer[] = [], list: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name), plain = Buffer.from(file.content), packed = deflateRawSync(plain);
    // The part both headers share: version needed, flags, method, time, date, checksum, both sizes, name length.
    const shared = Buffer.alloc(24);
    [VERSION, UTF8, DEFLATE, time, date].forEach((v, i) => shared.writeUInt16LE(v, i * 2));
    shared.writeUInt32LE(crc32(plain), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(plain.length, 18);
    shared.writeUInt16LE(name.length, 22);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    shared.copy(local, 4);
    bodies.push(local, name, packed);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(VERSION, 4);
    shared.copy(entry, 6);
    entry.writeUInt32LE(offset, 42);
    list.push(entry, name);
    offset += local.length + name.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...bodies, directory, end]);
}
