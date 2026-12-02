// Activos CC0 embebidos en docs/ceniza/shooter3d.js (bloque ACTIVOS, wow §8.3): cada base64 decodificado coincide byte a
// byte con su WebP de docs/ceniza/assets/ y con el SHA-256 del README; nadie edita a mano un activo embebido sin que
// se note. También: el bloque está dentro del IIFE, ningún URL.createObjectURL (blob: contaría como petición, CA-14)
// y el peso total queda por debajo de los 8 MB de D16.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { leerTabla, clave, bloque, INICIO, FIN, GRUPOS } from "../ceniza-arte/embeber.mjs";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ASSETS = path.join(RAIZ, "docs", "ceniza", "assets");
const TEXTO = fs.readFileSync(path.join(RAIZ, "docs", "ceniza", "shooter3d.js"), "utf8");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

test("activos: cada base64 embebido es su WebP de docs/ceniza/assets y su SHA-256 es el del README", () => {
  const tabla = leerTabla(fs.readFileSync(path.join(ASSETS, "README.md"), "utf8"));
  assert.ok(Object.keys(tabla).length >= 30, "el README lista los activos");
  const i = TEXTO.indexOf(INICIO), j = TEXTO.indexOf(FIN);
  assert.ok(i > 0 && j > i, "el bloque ACTIVOS existe");
  const trozo = TEXTO.slice(i, j);
  let grupo = null, vistos = 0;
  for (const l of trozo.split("\n")) {
    const g = l.match(/^    (\w+): congelar\(\{$/);
    if (g) { grupo = g[1]; continue; }
    const m = l.match(/^      "([^"]+)": "data:image\/webp;base64,([A-Za-z0-9+/=]+)",$/);
    if (!m) continue;
    assert.ok(GRUPOS.includes(grupo), "grupo conocido: " + grupo);
    const archivo = fs.readdirSync(path.join(ASSETS, grupo)).find((f) => f.endsWith(".webp") && clave(f) === m[1]);
    assert.ok(archivo, "hay WebP para " + grupo + "/" + m[1]);
    const bytes = Buffer.from(m[2], "base64"), disco = fs.readFileSync(path.join(ASSETS, grupo, archivo));
    assert.ok(bytes.equals(disco), grupo + "/" + archivo + ": el embebido coincide con el archivo");
    assert.equal(sha(bytes), tabla[grupo + "/" + archivo], grupo + "/" + archivo + ": SHA-256 del README");
    assert.equal(bytes.slice(0, 4).toString(), "RIFF", "es un WebP");
    vistos++;
  }
  assert.equal(vistos, Object.keys(tabla).length, "todos los activos del README están embebidos");
});

test("activos: el bloque está al día, dentro del IIFE, sin blob: y por debajo de 8 MB", () => {
  const i = TEXTO.indexOf(INICIO), j = TEXTO.indexOf(FIN);
  assert.equal(TEXTO.slice(i, j + FIN.length), bloque(), "el bloque coincide con lo que genera embeber.mjs");
  assert.ok(TEXTO.lastIndexOf("})();") > j, "ACTIVOS va antes del cierre del IIFE");
  assert.ok(!/createObjectURL\(/.test(TEXTO), "sin URL.createObjectURL (una URL blob: cuenta como petición ajena)");
  let total = 0;
  for (const g of GRUPOS) for (const f of fs.readdirSync(path.join(ASSETS, g))) total += fs.statSync(path.join(ASSETS, g, f)).size;
  assert.ok(total < 8e6, "activos por debajo de 8 MB: " + total);
});
