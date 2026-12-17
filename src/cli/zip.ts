import { deflateRawSync } from "node:zlib"

const CRC = Array.from({ length: 256 }, (_, byte) => {
  let value = byte
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  return value >>> 0
})

function crc32(data: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of data) crc = (crc >>> 8) ^ CRC[(crc ^ byte) & 0xff]!
  return (crc ^ 0xffffffff) >>> 0
}

/** The date every file in the archive carries (1980-01-01), so the same files make the same archive. */
const DATE = 0x21

/** A zip archive of the files, in the order given. Names use `/` between directories. */
export function zip(files: { name: string; data: Uint8Array }[]): Buffer {
  const parts: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const { name, data } of files) {
    const path = Buffer.from(name, "utf8")
    const packed = deflateRawSync(data, { level: 9 })
    // What both records of a file say about it: needs zip 2.0, name in UTF-8, deflated.
    const about = Buffer.alloc(26)
    about.writeUInt16LE(20, 0)
    about.writeUInt16LE(0x0800, 2)
    about.writeUInt16LE(8, 4)
    about.writeUInt16LE(0, 6)
    about.writeUInt16LE(DATE, 8)
    about.writeUInt32LE(crc32(data), 10)
    about.writeUInt32LE(packed.length, 14)
    about.writeUInt32LE(data.length, 18)
    about.writeUInt16LE(path.length, 22)
    about.writeUInt16LE(0, 24)

    const local = Buffer.alloc(4)
    local.writeUInt32LE(0x04034b50, 0)
    parts.push(local, about, path, packed)

    const central = Buffer.alloc(6)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    const where = Buffer.alloc(14)
    where.writeUInt32LE(offset, 10)
    directory.push(central, about, where, path)

    offset += 4 + about.length + path.length + packed.length
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, ...directory, end])
}
