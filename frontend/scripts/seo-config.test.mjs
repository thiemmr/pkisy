import { test } from "node:test";
import assert from "node:assert/strict";
import { validateSiteUrl } from "./seo-config.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("canonical origin is normalized without guessing www", () => {
  assert.equal(
    validateSiteUrl("https://www.piksy.party/"),
    "https://www.piksy.party",
  );
  assert.equal(validateSiteUrl("https://piksy.party"), "https://piksy.party");
});

test("actual build fails before rendering on missing config or failed registry export", () => {
  const script = fileURLToPath(new URL("./build.mjs", import.meta.url));
  for (const settings of [
    { PUBLIC_SITE_URL: "" },
    { PUBLIC_SITE_URL: "https://localhost" },
    { PUBLIC_SITE_URL: "https://www.piksy.party", PIKSY_CATALOG_FILE: "missing-catalog-for-build-test.json" },
  ]) {
    const result = spawnSync(process.execPath, [script], {
      env: { ...process.env, ...settings }, encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /PUBLIC_SITE_URL|ENOENT/);
  }
});

test("production cannot publish local, placeholder or malformed canonical URLs", () => {
  for (const url of [
    undefined,
    "",
    "www.piksy.party",
    "http://www.piksy.party",
    "https://localhost",
    "https://127.0.0.1",
    "https://[::1]",
    "https://game.test",
    "https://game.example.com",
    "https://example.org",
    "https://x.trycloudflare.com",
    "https://www.piksy.party/path",
    "https://www.piksy.party?x=1",
    "https://www.piksy.party#x",
    "https://user:pass@www.piksy.party",
    "https://www.piksy.party:8443",
  ]) {
    assert.throws(() => validateSiteUrl(url), /PUBLIC_SITE_URL/);
  }
});
