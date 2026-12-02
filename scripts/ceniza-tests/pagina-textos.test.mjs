// Textos de la página (docs/): nombres de menús y del arcade (decisión 10 del dueño).
// Ejecutar desde la raíz del repo: node --test scripts/ceniza-tests/pagina-textos.test.mjs
// Sin navegador: lee los archivos publicados como texto.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DOCS = path.join(RAIZ, "docs");
const INDEX = fs.readFileSync(path.join(DOCS, "index.html"), "utf8");

// Archivos de texto publicados en docs/ (html, js y md), sin las librerías de terceros.
function textosDeDocs(dir = DOCS, acum = []) {
  for (const nombre of fs.readdirSync(dir)) {
    const ruta = path.join(dir, nombre);
    if (fs.statSync(ruta).isDirectory()) {
      if (nombre !== "vendor") textosDeDocs(ruta, acum);
    } else if (/\.(html|js|md)$/.test(nombre)) {
      acum.push(ruta);
    }
  }
  return acum;
}

test("G5-10 (DEC-10, P1-#152): el árbol se llama igual en todas partes: «ÁRBOL DE HABILIDADES»", () => {
  const conNombreViejo = textosDeDocs().filter((f) => fs.readFileSync(f, "utf8").includes("ÁRBOL Y ARMAS"));
  assert.deepEqual(conNombreViejo.map((f) => path.relative(RAIZ, f)), []);
  // El botón del título y el de la pantalla de caída llevan el mismo nombre que el título de la pantalla del árbol.
  const etiquetas = [...INDEX.matchAll(/id: 'tree',[^}]*label: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(etiquetas.length >= 2, "botón del árbol en el título y al caer");
  for (const e of etiquetas) assert.equal(e, "ÁRBOL DE HABILIDADES");
  assert.match(INDEX, /ctx\.fillText\('ÁRBOL DE HABILIDADES'/, "título de la pantalla del árbol");
});

test("G5-11 (DEC-10, P1-#163): el jefe del arcade es el TITÁN DE ÓXIDO, sin chocar con la Centinela de la aventura", () => {
  assert.ok(!INDEX.includes("CENTINELA"), "ningún nombre visible de la arena dice CENTINELA");
  const tipos = INDEX.slice(INDEX.indexOf("const MB_TYPES"), INDEX.indexOf("];", INDEX.indexOf("const MB_TYPES")));
  const nombres = [...tipos.matchAll(/name: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(nombres, ["TITÁN DE ÓXIDO", "MADRE ENJAMBRE", "EL FORJADOR"]);
});

test("G6-01 (DEC-7, P1-#97): window.__ceniza solo se crea con el parámetro prueba exactamente igual a \"1\"", () => {
  assert.match(INDEX, /const PRUEBA = QS\.get\('prueba'\) === '1';/);
  const asignaciones = [...INDEX.matchAll(/window\.__ceniza\s*=/g)];
  assert.equal(asignaciones.length, 1, "una sola asignación de window.__ceniza");
  const linea = INDEX.slice(INDEX.lastIndexOf("\n", asignaciones[0].index) + 1, asignaciones[0].index);
  assert.equal(linea.trim(), "if (PRUEBA)", "la asignación va condicionada a PRUEBA");
  // Ningún archivo publicado decide el modo de prueba buscando «prueba=1» dentro de la URL.
  const conInclude = textosDeDocs().filter((f) => /includes\(["']prueba=1["']\)/.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(conInclude.map((f) => path.relative(RAIZ, f)), []);
});

test("P1-#86: el botón de sonido dice para qué sirve (aria-label y title «Sonido: activado/desactivado»)", () => {
  assert.match(INDEX, /<button id="mute" aria-label="Sonido: activado" title="Sonido: activado">♪ ON<\/button>/);
  const ini = INDEX.indexOf("const setMuteLabel");
  const cuerpo = INDEX.slice(ini, INDEX.indexOf("};", ini));
  assert.match(cuerpo, /muted \? 'Sonido: desactivado' : 'Sonido: activado'/);
  assert.match(cuerpo, /setAttribute\('aria-label', nombre\)/, "setMuteLabel actualiza aria-label");
  assert.match(cuerpo, /muteBtn\.title = nombre/, "y title");
});

test("P1-#44 (10.3): con una partida de la aventura guardada, REINICIAR PROGRESO avisa de exportar antes al viajero", () => {
  const ini = INDEX.indexOf("function titleReset()");
  const cuerpo = INDEX.slice(ini, INDEX.indexOf("\n}\n", ini));
  assert.match(cuerpo, /avHayGuardado\(\)/);
  assert.match(cuerpo, /Antes: fogata → EXPORTAR/);
  assert.match(INDEX, /function avHayGuardado\(\) \{\n\s*try \{ return localStorage\.getItem\(AV_CLAVE\) !== null; \} catch \{ return false; \}/);
});
