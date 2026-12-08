import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const guard = resolve("scripts/leak-guard.mjs");

describe("leak guard", () => {
  it("passes on this repository", () => {
    const run = spawnSync("node", [guard, ".", "--exclude", "package-lock.json"], {
      encoding: "utf8",
    });
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });

  it("fails on a forbidden account name and on a key-shaped value", () => {
    const dir = mkdtempSync(join(tmpdir(), "guard-"));
    writeFileSync(join(dir, "a.txt"), `owner: ${"bayer" + "ali"}\n`);
    expect(spawnSync("node", [guard, dir]).status).toBe(1);
    const dir2 = mkdtempSync(join(tmpdir(), "guard-"));
    writeFileSync(join(dir2, "b.txt"), `const ${"api" + "Key"} = "${"x".repeat(24)}";\n`);
    expect(spawnSync("node", [guard, dir2]).status).toBe(1);
  });
});
