// Render the extension's two-stroke mark into the Chrome toolbar icon sizes.
import { deflateSync, crc32 } from "node:zlib";
import { writeFileSync } from "node:fs";
const word = (n) => {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(n);
  return buf;
};
const chunk = (type, bytes) => {
  const content = Buffer.concat([Buffer.from(type), bytes]);
  return Buffer.concat([word(bytes.length), content, word(crc32(content))]);
};
function distance(x, y, a, b, c, d) {
  const dx = c - a,
    dy = d - b,
    t = Math.min(
      1,
      Math.max(0, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)),
    );
  return Math.hypot(x - a - dx * t, y - b - dy * t);
}
for (const n of [16, 32, 48, 128]) {
  const rows = [];
  for (let j = 0; j < n; j++) {
    rows.push(0);
    for (let i = 0; i < n; i++) {
      let alpha = 0,
        mark = 0;
      for (let u = 0; u < 4; u++)
        for (let v = 0; v < 4; v++) {
          const x = ((i + (u + 0.5) / 4) * 32) / n,
            y = ((j + (v + 0.5) / 4) * 32) / n;
          if (
            Math.hypot(
              Math.max(Math.abs(x - 16) - 8, 0),
              Math.max(Math.abs(y - 16) - 8, 0),
            ) <= 8
          )
            alpha++;
          if (
            [
              [7, 22, 7, 9],
              [7, 9, 25, 9],
              [7, 22, 14, 15],
              [14, 15, 19, 20],
              [19, 20, 25, 13],
            ].some(([a, b, c, d]) => distance(x, y, a, b, c, d) < 1.45)
          )
            mark++;
        }
      rows.push(
        ...[8, 105, 87].map((c) => Math.round(c + ((255 - c) * mark) / 16)),
        Math.round((alpha * 255) / 16),
      );
    }
  }
  const header = Buffer.concat([
    word(n),
    word(n),
    Buffer.from([8, 6, 0, 0, 0]),
  ]);
  writeFileSync(
    "public/icon" + n + ".png",
    Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(Buffer.from(rows))),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}
