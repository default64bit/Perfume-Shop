// Minimal ICO container writer: every image is an embedded PNG (supported since Windows Vista and by all browsers).
export interface IcoImage {
  size: number;
  png: Buffer;
}

const HEADER_BYTES = 6;
const ENTRY_BYTES = 16;

export function encodeIco(images: IcoImage[]): Buffer {
  if (images.length === 0) throw new Error("An ICO needs at least one image.");
  for (const { size } of images) {
    if (!Number.isInteger(size) || size < 1 || size > 256) throw new Error(`ICO image size must be 1-256, got ${size}.`);
  }
  const header = Buffer.alloc(HEADER_BYTES);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  const entries: Buffer[] = [];
  let offset = HEADER_BYTES + ENTRY_BYTES * images.length;
  for (const { size, png } of images) {
    const entry = Buffer.alloc(ENTRY_BYTES);
    entry.writeUInt8(size === 256 ? 0 : size, 0); // width (0 means 256)
    entry.writeUInt8(size === 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // palette colours
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((image) => image.png)]);
}
