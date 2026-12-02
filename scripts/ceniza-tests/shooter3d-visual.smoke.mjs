// Prueba visual del Coloso (docs/ceniza/shooter3d.js, plan Fase 4) sin navegador.
// Ejecutar desde la raíz del repo: node --test scripts/ceniza-tests/*.mjs
// Como shooter3d.smoke.mjs: three.min.js r160 y el juego en vm, sin WebGL. Aquí además se envuelve THREE.Scene para
// leer la escena y comprobar, paso a paso, que lo que se ve está donde golpea la lógica (vista().coloso.partes):
// el ojo, cada mano y el núcleo a ≤ 0,3 m de su esfera durante 600 pasos de cada fase; las manos visibles desde el
// primer paso de la fase 2; el giro de la cabeza ≤ ±6°; y en la fase 3 nada visible del Coloso es transparente.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ARCHIVO_THREE = path.join(RAIZ, "docs", "ceniza", "vendor", "three.min.js");
const ARCHIVO_JUEGO = path.join(RAIZ, "docs", "ceniza", "shooter3d.js");

class ElementoFalso {
  constructor(tag) {
    this.tagName = tag;
    this.className = "";
    this.textContent = "";
    this.style = {};
    this.hijos = [];
    this.parentNode = null;
    this.oyentes = [];
    this.clientWidth = 800;
    this.clientHeight = 450;
  }
  appendChild(h) { h.parentNode = this; this.hijos.push(h); return h; }
  removeChild(h) { this.hijos = this.hijos.filter((x) => x !== h); h.parentNode = null; return h; }
  addEventListener(tipo, fn) { this.oyentes.push([tipo, fn]); }
  removeEventListener() {}
  setAttribute() {}
  getContext() { return null; }
  requestPointerLock() {}
}

function buscar(el, pred) {
  if (pred(el)) return el;
  for (const h of el.hijos || []) {
    const r = buscar(h, pred);
    if (r) return r;
  }
  return null;
}

// Carga el juego con THREE.Scene envuelta: devuelve el control, la ventana falsa y las escenas creadas.
function nuevoJuego(opciones) {
  const ventana = {
    devicePixelRatio: 1,
    oyentes: [],
    addEventListener(tipo, fn) { this.oyentes.push([tipo, fn]); },
    removeEventListener() {},
    emitir(tipo, ev) { for (const [t, f] of this.oyentes.slice()) if (t === tipo) f(ev); },
  };
  const documento = {
    pointerLockElement: null,
    head: new ElementoFalso("head"),
    createElement: (tag) => new ElementoFalso(tag),
    addEventListener() {},
    removeEventListener() {},
    exitPointerLock() {},
  };
  const contexto = { window: ventana, document: documento, console: { log() {}, warn() {}, error: (...a) => console.error(...a) } };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(ARCHIVO_THREE, "utf8"), contexto, { filename: "three.min.js" });
  const escenas = [];
  const Escena = contexto.THREE.Scene;
  contexto.THREE.Scene = function () { const s = new Escena(); escenas.push(s); return s; };
  vm.runInContext(fs.readFileSync(ARCHIVO_JUEGO, "utf8"), contexto, { filename: "shooter3d.js" });
  const contenedor = new ElementoFalso("div");
  const juego = contexto.Ceniza3D.start({ contenedor, semilla: 7, prueba: true, sectorInicial: "COLOSO", ...opciones });
  return { juego, ventana, contenedor, escena: escenas[0], T: contexto.THREE };
}

function porNombre(escena, nombre) {
  let r = null;
  escena.traverse((o) => { if (!r && o.name === nombre) r = o; });
  return r;
}

// Visible de verdad: ella y toda su cadena de padres.
function seVe(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

// Centro en el mundo de la caja de la geometría de una malla.
function centroMundo(T, malla) {
  const g = malla.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  return g.boundingBox.getCenter(new T.Vector3()).applyMatrix4(malla.matrixWorld);
}

const SENSIBILIDAD_CURSOR = 0.0022;
const ALTURA_OJOS_BOT = 1.6;
const GIRO_MAX = (6 * Math.PI) / 180;

// Recorre la pelea con el bot de shooter3d.smoke.mjs (apunta a la parte activa y dispara el rifle) y llama a
// comprobar(v, paso) después de cada paso de simulación. Al empezar se desplaza 4 s a la derecha (D), para que la
// cabeza quiera girar más de 6° hacia el viajero.
function pelear(comprobar, pasosMaximos = 30000) {
  const { juego, ventana, contenedor, escena, T } = nuevoJuego({ bonos: { vida: 100000 } });
  const lienzo = buscar(contenedor, (el) => el.className === "ceniza3d-canvas");
  const tecla = (code) => ventana.emitir("keydown", { code, preventDefault() {} });
  juego.reanudar();
  const cursor = { x: 640, y: 360 };
  ventana.emitir("mousemove", { clientX: cursor.x, clientY: cursor.y });
  let disparando = false;
  const pulsar = (si) => {
    if (si === disparando) return;
    disparando = si;
    if (si) lienzo.oyentes.filter(([t]) => t === "mousedown").forEach(([, f]) => f({ button: 0, preventDefault() {} }));
    else ventana.emitir("mouseup", { button: 0, preventDefault() {} });
  };
  tecla("Digit1");
  tecla("KeyD");
  let e = juego.estado();
  for (let paso = 0; !e.terminado && paso < pasosMaximos; paso++) {
    if (paso === 240) ventana.emitir("keyup", { code: "KeyD", preventDefault() {} });
    const v = juego.vista();
    if (paso % 12 === 0 && v.coloso) {
      const c = v.coloso;
      const obj = c.fase === 2 ? c.partes.find((p) => p.id.startsWith("brazo")) || c.partes.find((p) => p.id === "ojo")
        : c.partes.find((p) => p.id === (c.fase === 1 ? "ojo" : "nucleo"));
      if (obj) {
        const j = v.jugador, dx = obj.x - j.x, dy = obj.y - (j.y + ALTURA_OJOS_BOT), dz = obj.z - j.z;
        const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
        cursor.x -= Math.atan2(Math.sin(yaw - j.yaw), Math.cos(yaw - j.yaw)) / SENSIBILIDAD_CURSOR;
        cursor.y -= (pitch - j.pitch) / SENSIBILIDAD_CURSOR;
        ventana.emitir("mousemove", { clientX: cursor.x, clientY: cursor.y });
      }
      if (e.municion && e.municion.cargador === 0) tecla("KeyR");
      pulsar(!!obj && obj.activa);
    }
    e = juego.step(1);
    const despues = juego.vista();
    if (!despues.coloso) break;
    escena.updateMatrixWorld(true);
    if (comprobar(despues, paso, { escena, T }) === false) break;
  }
  pulsar(false);
  return { juego, e };
}

test("Coloso visual: ojo, manos y núcleo a ≤ 0,3 m de sus esferas en 600 pasos de cada fase; cabeza ≤ ±6°", () => {
  const medidos = { 1: 0, 2: 0, 3: 0 };
  const maximo = { ojo: 0, mano: 0, nucleo: 0 };
  let giroMax = 0, faseAnterior = 1, primerPasoF2 = null;
  pelear((v, paso, { escena, T }) => {
    const c = v.coloso;
    const ojo = porNombre(escena, "coloso-ojo"), nucleo = porNombre(escena, "coloso-nucleo"), cabeza = porNombre(escena, "coloso-cabeza");
    const manos = [porNombre(escena, "coloso-mano-0"), porNombre(escena, "coloso-mano-1")];
    assert.ok(ojo && nucleo && cabeza && manos[0] && manos[1], "el Coloso tiene ojo, núcleo, cabeza y dos manos con nombre");
    giroMax = Math.max(giroMax, Math.abs(cabeza.rotation.y));
    if (c.fase === 2 && faseAnterior === 1) {
      primerPasoF2 = paso;
      for (const m of manos) assert.ok(seVe(m), "las manos se ven desde el primer paso de la fase 2 (paso " + paso + ")");
    }
    faseAnterior = c.fase;
    if (medidos[c.fase] >= 600) return c.fase < 3;
    medidos[c.fase] += 1;
    const parte = (id) => c.partes.find((p) => p.id === id);
    const dist = (m, p) => centroMundo(T, m).distanceTo(new T.Vector3(p.x, p.y, p.z));
    if (c.fase < 3) {
      assert.ok(seVe(ojo), "el ojo se ve en la fase " + c.fase);
      const d = dist(ojo, parte("ojo"));
      maximo.ojo = Math.max(maximo.ojo, d);
      assert.ok(d <= 0.3, `ojo a ${d.toFixed(3)} m de su esfera (fase ${c.fase}, paso ${paso})`);
    }
    if (c.fase === 2) {
      ["brazoI", "brazoD"].forEach((id, i) => {
        const p = parte(id);
        assert.equal(seVe(manos[i]), !!p, `la mano ${i} se ve solo mientras su brazo está vivo (paso ${paso})`);
        if (!p) return;
        const d = dist(manos[i], p);
        maximo.mano = Math.max(maximo.mano, d);
        assert.ok(d <= 0.3, `mano ${i} a ${d.toFixed(3)} m de su esfera (paso ${paso})`);
      });
    } else {
      for (const m of manos) assert.equal(seVe(m), false, "las manos de la fase 2 no se ven en la fase " + c.fase);
    }
    if (c.fase === 3) {
      assert.ok(seVe(nucleo), "el núcleo se ve en la fase 3");
      const d = dist(nucleo, parte("nucleo"));
      maximo.nucleo = Math.max(maximo.nucleo, d);
      assert.ok(d <= 0.3, `núcleo a ${d.toFixed(3)} m de su esfera (paso ${paso})`);
      // Material espejo: la transparencia que la lógica pone en matCuerpo no llega a nada visible.
      porNombre(escena, "coloso").traverse((o) => {
        if (o.isMesh && seVe(o)) assert.equal(o.material.opacity, 1, "en la fase 3 nada visible del Coloso es transparente");
      });
    } else {
      assert.equal(seVe(nucleo), false, "el núcleo no se ve antes de la fase 3");
    }
    return true;
  });
  assert.deepEqual(medidos, { 1: 600, 2: 600, 3: 600 }, "se miden 600 pasos de cada fase");
  assert.ok(primerPasoF2 !== null, "la pelea llega a la fase 2");
  assert.ok(giroMax <= GIRO_MAX + 1e-9, `giro de la cabeza ${((giroMax * 180) / Math.PI).toFixed(2)}° ≤ 6°`);
  assert.ok(giroMax >= GIRO_MAX * 0.8, `la cabeza llega a girar hacia el viajero (${((giroMax * 180) / Math.PI).toFixed(2)}°)`);
  assert.ok(maximo.ojo <= 0.3 && maximo.mano <= 0.3 && maximo.nucleo <= 0.3);
});

test("Coloso visual: cuerpo sin metal ni emisivo propio (matCuerpo y mats), ojo y núcleo fuera de mats", () => {
  const { juego, escena } = nuevoJuego({});
  const grupo = porNombre(escena, "coloso");
  const ojo = porNombre(escena, "coloso-ojo"), nucleo = porNombre(escena, "coloso-nucleo");
  grupo.traverse((o) => {
    if (!o.isMesh || !o.material.isMeshStandardMaterial) return;
    assert.ok(o.material.metalness <= 0.1, "metalness ≤ 0,1 (sin envMap el metal se ve negro)");
    assert.equal(o.material.emissive.getHex(), 0, "sin emisivo en el cuerpo");
  });
  assert.ok(ojo.material.isMeshBasicMaterial && nucleo.material.isMeshBasicMaterial, "ojo y núcleo con luz propia");
  juego.destruir();
});

test("Coloso visual: calidad alta y baja dan la misma vista() y estado() paso a paso (D6)", () => {
  const partidas = ["alta", "baja"].map((calidad) => nuevoJuego({ calidad, bonos: { vida: 100000 } }));
  for (const p of partidas) p.juego.reanudar();
  for (let i = 0; i < 900; i++) {
    const [a, b] = partidas.map((p) => { p.juego.step(1); return JSON.stringify([p.juego.vista(), p.juego.estado()]); });
    assert.equal(a, b, "paso " + i);
  }
  for (const p of partidas) p.juego.destruir();
});
