// Calidad automática de la fase 3D (D4, D16, wow §3.4; arte tanda 1, ronda 1, B2): escalonCalidad y ventanaCalidad
// son funciones puras de docs/ceniza/shooter3d.js; se extraen de su texto y se prueban con fotogramas simulados.
// Ejecutar desde la raíz del repo: node --test scripts/ceniza-tests/*.mjs

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const texto = fs.readFileSync(path.join(RAIZ, "docs", "ceniza", "shooter3d.js"), "utf8");
const extraer = (re) => { const m = texto.match(re); assert.ok(m, "no se encuentra " + re); return m[0]; };
const constantes = extraer(/const VENTANA_MS = [^\n]*\n/);
const escalonCalidad = new Function("return " + extraer(/function escalonCalidad\(nivel, lentas\) \{[\s\S]*?\n  \}/))();
const ventanaCalidad = new Function(constantes + "return " + extraer(/function ventanaCalidad\(acc, ahora, crudo\) \{[\s\S]*?\n  \}/))();

// Simula la partida fuera de prueba: un pintado cada `ms` durante `seg` segundos. Aplica lo mismo que el juego: el primer
// intervalo se descarta, dos ventanas lentas suben un escalón (al montar sector) y una muy lenta baja a «baja» ya.
function simular(ms, seg, opciones = {}) {
  const acc = { ms: [], t0: null, lentas: 0 };
  let nivel = 0, ahora = 0, previo = null, caliente = null, veredictos = 0;
  let cambioSector = opciones.cambioSector || Infinity;
  while (ahora <= seg * 1000) {
    const crudo = previo === null ? 0 : ahora - previo;
    previo = ahora;
    const r = ventanaCalidad(acc, ahora, crudo);
    if (r) {
      veredictos += 1;
      if (r.caliente && nivel < 2) { nivel = 2; caliente = ahora; }
    }
    if (ahora >= cambioSector && nivel < 2) {   // montarSector (una vez): revisarCalidad
      cambioSector = Infinity;
      nivel = escalonCalidad(nivel, acc.lentas).nivel; acc.lentas = 0; acc.ms.length = 0; acc.t0 = null;
    }
    ahora += ms;
  }
  return { nivel, caliente, veredictos };
}

test("escalonCalidad: 0 veredictos lentos es la alta completa; el 1.º escalón es 0,7 sin MSAA y 16 + 16 rayos", () => {
  assert.deepEqual(escalonCalidad(0, 0), { nivel: 0, escala: 1, samples: 4, rayos: 32 });
  assert.deepEqual(escalonCalidad(0, 1), { nivel: 0, escala: 1, samples: 4, rayos: 32 });
  assert.deepEqual(escalonCalidad(0, 2), { nivel: 1, escala: 0.7, samples: 0, rayos: 16 });
  assert.equal(escalonCalidad(1, 2).nivel, 2);
  assert.equal(escalonCalidad(1, 0).nivel, 1);
  assert.equal(escalonCalidad(2, 0).nivel, 2);
});

test("ventanaCalidad: los intervalos de 200 ms o más cuentan (antes se descartaban y la alta no bajaba nunca)", () => {
  const acc = { ms: [], t0: null, lentas: 0 };
  let r = null;
  for (let i = 1; i <= 12 && !r; i++) r = ventanaCalidad(acc, i * 400, 400);
  assert.ok(r, "con fotogramas de 400 ms la ventana se cierra (4 s y 8 fotogramas)");
  assert.equal(r.mediana, 400);
  assert.equal(r.caliente, true);
});

test("fotogramas de 400 ms: baja a «baja» (nivel 2) en caliente, en la primera ventana (< 5 s)", () => {
  const s = simular(400, 30);
  assert.equal(s.nivel, 2);
  assert.ok(s.caliente !== null && s.caliente <= 5000, "bajada a los " + s.caliente + " ms");
});

test("fotogramas de 1000 ms: baja a «baja» (nivel 2) en caliente, tras 8 fotogramas (≤ 9 s)", () => {
  const s = simular(1000, 30);
  assert.equal(s.nivel, 2);
  assert.ok(s.caliente !== null && s.caliente <= 9000, "bajada a los " + s.caliente + " ms");
});

test("fotogramas de 50 ms: no hay bajada en caliente; con dos ventanas lentas, el escalón 1 al montar el sector", () => {
  const s = simular(50, 9, { cambioSector: 8500 });
  assert.equal(s.caliente, null);
  assert.equal(s.nivel, 1);
});

test("fotogramas de 16,7 ms: la alta se queda", () => {
  const s = simular(16.7, 30, { cambioSector: 20000 });
  assert.equal(s.nivel, 0);
  assert.ok(s.veredictos >= 6);
});

test("el juego usa ventanaCalidad fuera de prueba, mide de pintado a pintado y aplica la bajada en caliente", () => {
  const medir = extraer(/function medirFotograma\(ahora\) \{[\s\S]*?\n    \}/);
  assert.ok(/if \(prueba \|\| calidad !== "alta"\) return;/.test(medir));
  assert.ok(/ventanaCalidad\(ventana, ahora, crudo\)/.test(medir));
  assert.ok(!/< 200/.test(medir), "sin filtro de 200 ms");
  assert.ok(/if \(r\.caliente\) bajarYa = true;/.test(medir));
  assert.ok(/if \(bajarYa\) \{ bajarYa = false; bajarEnCaliente\(ahora\); \}/.test(texto));   // ronda 4: reloj del bucle
  const revisar = extraer(/function revisarCalidad\(\) \{[\s\S]*?\n    \}/);
  assert.ok(/!prueba && calidad === "alta"/.test(revisar) && /escalonCalidad\(nivelEscalon, ventana\.lentas\)/.test(revisar));
  assert.ok(/uDosEscalas\.value = 0/.test(revisar), "el escalón 1 apaga la segunda escala de la materia (b1)");
});

test("fotogramas de 2000 ms (FOTO a DPR 2 sin GPU): baja en caliente con 4 fotogramas (≤ 9 s), sin esperar a 8", () => {
  const s = simular(2000, 40);
  assert.equal(s.nivel, 2);
  assert.ok(s.caliente !== null && s.caliente <= 9000, "bajada a los " + s.caliente + " ms");
});

test("fotogramas de 200 ms: la ventana sigue pidiendo 8 (no se cierra con 4 por debajo de 250 ms)", () => {
  const acc = { ms: [], t0: null, lentas: 0 };
  let r = null, n = 0;
  for (let i = 1; i <= 30 && !r; i++) { n = i; r = ventanaCalidad(acc, i * 200, 200); }
  assert.ok(r && n >= 20, "cerrada con " + n + " fotogramas (4 s)");
});
