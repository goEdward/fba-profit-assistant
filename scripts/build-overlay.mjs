import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
await build({
  entryPoints: ["src/floating.tsx"],
  bundle: true,
  format: "iife",
  target: "chrome116",
  minify: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".css": "text" },
  outfile: "dist/floating.js",
});
// Private per-machine overrides are deliberately outside the source distribution.
const validPair = (v) =>
  v &&
  typeof v === "object" &&
  [v.ocean, v.air].every((n) => Number.isFinite(n) && n > 0);
try {
  const raw = JSON.parse(await readFile(".local-rates.json", "utf8"));
  if (!validPair(raw)) throw Error("Invalid freight rates");
  const out = { ocean: raw.ocean, air: raw.air };
  for (const m of ["DE", "UK"]) {
    if (raw[m] !== undefined) {
      if (!validPair(raw[m])) throw Error(`Invalid ${m} freight rates`);
      out[m] = { ocean: raw[m].ocean, air: raw[m].air };
    }
  }
  await writeFile("dist/local-rates.json", JSON.stringify(out));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
  await writeFile("dist/local-rates.json", "{}");
}
