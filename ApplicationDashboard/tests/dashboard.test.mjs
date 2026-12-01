import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");

test("next.config.ts enables static export", () => {
  const config = fs.readFileSync(path.join(root, "next.config.ts"), "utf8");
  assert.match(config, /output:\s*"export"/);
  assert.match(config, /unoptimized:\s*true/);
});

test("all referenced public images exist", () => {
  const data = fs.readFileSync(
    path.join(root, "src/data/dashboard.ts"),
    "utf8",
  );
  const matches = [...data.matchAll(/["'](\/images\/[^"']+)["']/g)].map(
    (m) => m[1],
  );
  assert.ok(matches.length >= 6, "Expected at least 6 image references");
  for (const rel of matches) {
    const fullPath = path.join(root, "public", rel.slice(1));
    assert.ok(fs.existsSync(fullPath), `Missing image asset: ${rel}`);
  }
});

test("both live applications and YouTube demo URL are configured", () => {
  const data = fs.readFileSync(
    path.join(root, "src/data/dashboard.ts"),
    "utf8",
  );
  assert.match(data, /https:\/\/aeroboard\.pages\.dev\//);
  assert.match(data, /https:\/\/genx0\.pages\.dev\//);
  assert.match(data, /P30ILzDYK1E/);
});
