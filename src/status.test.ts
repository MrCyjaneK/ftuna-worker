import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./index.ts";
import { archLabel, archOrder, archStates, findRecipe, parseHash, readCatalog, screenshotURLs, statusPage } from "./status.ts";

test("parseHash reads a version and a package name", () => {
  assert.deepEqual(parseHash("#5.1.0.11"), { version: "5.1.0.11", name: "" });
  assert.deepEqual(parseHash("#5.1.0.11/Exawake"), { version: "5.1.0.11", name: "Exawake" });
  assert.deepEqual(parseHash("#5.1.0.11/Go%201.27.3"), { version: "5.1.0.11", name: "Go 1.27.3" });
  assert.deepEqual(parseHash("#nope"), { version: "", name: "" });
  assert.deepEqual(parseHash("#nope/Exawake"), { version: "", name: "" });
});

test("findRecipe matches the recipe name", () => {
  const recipes = [{ name: "Exawake" }, { name: "Nanofiles" }];
  assert.equal(findRecipe(recipes, "Exawake"), recipes[0]);
  assert.equal(findRecipe(recipes, "missing"), undefined);
  assert.equal(findRecipe(recipes, ""), undefined);
  assert.equal(findRecipe(null, "Exawake"), undefined);
});

test("archOrder lists the source repository after the binaries", () => {
  const rpms = {
    src: [{ file: "github.com/example/app/app-1.src.rpm" }],
    i486: [{ file: "github.com/example/app/app-1.i486.rpm" }],
    aarch64: [{ file: "github.com/example/app/app-1.aarch64.rpm" }],
    noarch: [{ file: "github.com/example/app/doc-1.noarch.rpm" }],
    armv7hl: [{ file: "github.com/example/app/app-1.armv7hl.rpm" }],
  };
  assert.deepEqual(archOrder({ arches: ["aarch64", "armv7hl", "i486", "src"] }, rpms), [
    "aarch64",
    "armv7hl",
    "i486",
    "noarch",
    "src",
  ]);
  assert.deepEqual(archOrder({ arches: ["aarch64"] }, { src: rpms.src }), ["src"]);
  assert.deepEqual(archOrder({}, { aarch64: rpms.aarch64 }), ["aarch64"]);
  assert.deepEqual(archOrder(null, null), []);
  assert.equal(archLabel("src"), "source");
  assert.equal(archLabel("aarch64"), "aarch64");
});

test("archStates uses the per-arch record and falls back to the recipe state", () => {
  assert.deepEqual(
    archStates({
      state: "pending",
      arches: ["aarch64", "armv7hl", "i486", "aarch64", ""],
      arch_state: { aarch64: "built", armv7hl: "building" },
    }),
    [
      { arch: "aarch64", state: "built" },
      { arch: "armv7hl", state: "building" },
      { arch: "i486", state: "pending" },
    ],
  );
  assert.deepEqual(
    archStates({ state: "building", arches: ["aarch64", "armv7hl", "i486"] }),
    [
      { arch: "aarch64", state: "building" },
      { arch: "armv7hl", state: "building" },
      { arch: "i486", state: "building" },
    ],
  );
  assert.deepEqual(archStates({ state: "failed", arches: ["src"] }), [{ arch: "src", state: "failed" }]);
  assert.deepEqual(archStates({ state: "pending" }), []);
  assert.deepEqual(archStates(null), []);
});

test("screenshotURLs keeps http and https", () => {
  assert.deepEqual(
    screenshotURLs({
      screenshots: ["https://example.com/a.png", "http://example.com/b.png", "javascript:alert(1)", "not a url", ""],
    }),
    ["https://example.com/a.png", "http://example.com/b.png"],
  );
  assert.deepEqual(screenshotURLs({}), []);
  assert.deepEqual(screenshotURLs(null), []);
});

test("readCatalog reports download progress", async () => {
  const payload = JSON.stringify({ sfos: "5.1.0.11", recipes: [{ name: "Exawake" }] });
  const bytes = new TextEncoder().encode(payload);
  const mid = Math.ceil(bytes.length / 2);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.subarray(0, mid));
      controller.enqueue(bytes.subarray(mid));
      controller.close();
    },
  });
  const seen: [number, number | null][] = [];
  const data = await readCatalog(
    new Response(stream, { headers: { "content-length": String(bytes.length) } }),
    (loaded, total) => {
      seen.push([loaded, total]);
    },
  );
  assert.deepEqual(data, { sfos: "5.1.0.11", recipes: [{ name: "Exawake" }] });
  assert.deepEqual(seen[0], [mid, bytes.length]);
  assert.deepEqual(seen[seen.length - 1], [bytes.length, bytes.length]);

  const bare = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const open: [number, number | null][] = [];
  const again = await readCatalog(new Response(bare), (loaded, total) => {
    open.push([loaded, total]);
  });
  assert.deepEqual(again, data);
  assert.ok(open.length > 0);
  assert.equal(open[open.length - 1]?.[0], bytes.length);
  assert.equal(open[open.length - 1]?.[1], null);
});

test("status page follows accept", async () => {
  const html = await worker.fetch(
    new Request("https://repo-oss.ftuna.eu/status", { headers: { accept: "text/html" } }),
    {} as Env,
  );
  assert.equal(html.status, 200);
  assert.equal(html.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(html.headers.get("vary"), "accept");
  const page = await html.text();
  assert.match(page, /<script>/);
  const script = page.match(/<script>([\s\S]*)<\/script>/)?.[1] ?? "";
  assert.doesNotThrow(() => new Function(script));
  assert.match(script, /archLabel\(arch\)/);
  assert.match(script, /archStates\(recipe\)/);
  assert.match(script, /source/);

  const plain = await worker.fetch(new Request("https://repo-oss.ftuna.eu/status"), {} as Env);
  assert.equal(plain.headers.get("content-type"), "text/plain; charset=utf-8");
  const body = await plain.text();
  assert.equal(body.includes("<"), false);
  assert.ok(body.includes("https://repo-oss.ftuna.eu/status"));

  const head = await worker.fetch(
    new Request("https://repo-oss.ftuna.eu/status", { method: "HEAD", headers: { accept: "text/html" } }),
    {} as Env,
  );
  assert.equal(head.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(await head.text(), "");

  const slash = await worker.fetch(new Request("https://repo-oss.ftuna.eu/status/"), {} as Env);
  assert.equal(slash.status, 302);
  assert.equal(slash.headers.get("location"), "https://repo-oss.ftuna.eu/status");
});
