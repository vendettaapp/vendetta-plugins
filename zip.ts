import { Buffer } from "node:buffer";
import { crc32, deflateRawSync } from "node:zlib";

/** Creates a zip file. All dates are fixed, so that the same files always give the same checksum. */
export function createZip(files: [name: string, data: Uint8Array][]): Buffer {
  const entries: Buffer[] = [];
  const directoryEntries: Buffer[] = [];
  let offset = 0;
  for (const [fileName, data] of files) {
    const name = Buffer.from(fileName);
    const compressed = deflateRawSync(data, { level: 9 });
    const header = Buffer.alloc(26);
    header.writeUInt16LE(20, 0);
    // This flag marks the name as UTF-8. It isn't set for ASCII names, because that would change the checksums of published plugins.
    if (name.length !== fileName.length) header.writeUInt16LE(0x800, 2);
    header.writeUInt16LE(8, 4);
    header.writeUInt16LE(0x21, 8);
    header.writeUInt32LE(crc32(data), 10);
    header.writeUInt32LE(compressed.length, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt16LE(name.length, 22);
    const entry = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), header, name, compressed]);
    const attributes = Buffer.alloc(14);
    attributes.writeUInt32LE(offset, 10);
    directoryEntries.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), header, attributes, name]));
    entries.push(entry);
    offset += entry.length;
  }
  const directory = Buffer.concat(directoryEntries);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...entries, directory, end]);
}
