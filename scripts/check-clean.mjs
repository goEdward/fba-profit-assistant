import { mkdtemp, cp, symlink, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
// Never clean or write the user's live, possibly symlinked, dist.
const cwd = await mkdtemp(join(tmpdir(), "fpa-check-"));
try {
  for (const file of [
    "src",
    "tests",
    "scripts",
    "public",
    "package.json",
    "tsconfig.json",
    "vite.config.ts",
    "index.html",
  ])
    await cp(file, join(cwd, file), { recursive: true });
  await symlink(resolve("node_modules"), join(cwd, "node_modules"), "junction");
  execFileSync(process.execPath, [process.env.npm_execpath, "run", "check"], {
    cwd,
    stdio: "inherit",
  });
  assert.deepEqual(
    JSON.parse(await readFile(join(cwd, "dist/local-rates.json"), "utf8")),
    {},
  );
  if (process.argv.includes("--release")) {
    const target = await mkdtemp(resolve("release-"));
    await cp(join(cwd, "dist"), target, { recursive: true });
    console.log(target);
  }
} finally {
  await rm(cwd, { recursive: true, force: true });
}
