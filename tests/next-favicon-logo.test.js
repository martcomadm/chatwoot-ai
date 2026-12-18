import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// 15-dic: el logo de MARTCOM aparece en la pestaña de Operations y del Inspector.
const read = p => fs.readFileSync(new URL(p, import.meta.url), "utf8");

test("Operations e Inspector declaran el icono de la pestaña y los archivos existen", () => {
  assert.match(read("../src/operations/ui/app.html"), /<link rel="icon" type="image\/png" sizes="32x32" href="\/operations\/pwa\/favicon-32\.png">/);
  assert.match(read("../src/inspector/mia-ui/mia.html"), /<link rel="icon" type="image\/png" sizes="32x32" href="\/inspector\/assets\/favicon-32\.png">/);
  assert.match(read("../src/inspector/page.js"), /\/inspector\/assets\/favicon-32\.png/);
  assert.match(read("../src/operations/operations-router.js"), /"favicon-32\.png": "image\/png"/);
  for (const f of ["../src/operations/ui/pwa/favicon-32.png", "../src/operations/ui/pwa/favicon-16.png", "../src/operations/ui/pwa/favicon.ico", "../src/inspector/public/favicon-32.png", "../src/inspector/public/favicon.ico"]) {
    const bytes = fs.readFileSync(new URL(f, import.meta.url));
    assert.ok(bytes.length > 200, f);
  }
  const png = fs.readFileSync(new URL("../src/operations/ui/pwa/favicon-32.png", import.meta.url));
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 32);
});
