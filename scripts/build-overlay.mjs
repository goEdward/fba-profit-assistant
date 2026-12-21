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
try {
  const { ocean, air } = JSON.parse(
    await readFile(".local-rates.json", "utf8"),
  );
  if (![ocean, air].every((n) => Number.isFinite(n) && n > 0))
    throw Error("Invalid freight rates");
  await writeFile("dist/local-rates.json", JSON.stringify({ ocean, air }));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
  await writeFile("dist/local-rates.json", "{}");
}
