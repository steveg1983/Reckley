/**
 * Several files as one .zip, stored and not compressed: a picture and a PDF
 * are compressed already, so squeezing them again would cost time and save
 * nothing. The format's plain form, up to its 4 GB and 65,535 files.
 */

export interface ZipEntry {
  name: string;
  blob: Blob;
  date: Date;
}

const LIMIT = 0xffffffff;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

/** A header, field by field: [bytes, value]. Everything in a zip is little-endian. */
const header = (fields: ReadonlyArray<readonly [2 | 4, number]>): Uint8Array<ArrayBuffer> => {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
};

/** Two files in one zip may not share a name, so the second is "name (2).pdf". */
const distinctNames = (names: readonly string[]): string[] => {
  const taken = new Set<string>();
  return names.map(name => {
    const dot = name.lastIndexOf('.');
    const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let candidate = name;
    for (let count = 2; taken.has(candidate.toLowerCase()); count += 1) candidate = `${stem} (${count})${extension}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  });
};

export async function zipFiles(entries: readonly ZipEntry[]): Promise<Blob> {
  const names = distinctNames(entries.map(entry => entry.name));
  const files: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;

  for (const [index, { blob, date }] of entries.entries()) {
    const name = new Uint8Array(new TextEncoder().encode(names[index]));
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    // Version 2.0; bit 11 says the name is UTF-8; method 0 is "stored".
    const shared = [
      [2, 20], [2, 0x0800], [2, 0], [2, time], [2, day],
      [4, crc], [4, blob.size], [4, blob.size], [2, name.length], [2, 0]
    ] as const;
    const local = header([[4, 0x04034b50], ...shared]);
    const listed = header([[4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]);
    files.push(local, name, blob);
    directory.push(listed, name);
    offset += local.length + name.length + blob.size;
    directorySize += listed.length + name.length;
    if (offset + directorySize > LIMIT || entries.length > 0xffff) {
      throw new Error('That is more than one zip file can hold.');
    }
  }

  const end = header([
    [4, 0x06054b50], [2, 0], [2, 0], [2, entries.length], [2, entries.length],
    [4, directorySize], [4, offset], [2, 0]
  ]);
  return new Blob([...files, ...directory, end], { type: 'application/zip' });
}
