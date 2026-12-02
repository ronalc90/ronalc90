// Smoke de docs/ceniza/shooter3d.js (Ceniza3D) con three.min.js r160.
// Ejecutar desde la raíz del repo: node --test scripts/ceniza-tests/*.mjs
// Sin jsdom: el repo no tiene node_modules, así que el DOM es mínimo y solo cubre lo que usa el script.
// Sin WebGL (getContext devuelve null): el render se omite y la simulación corre igual con step().
// Los archivos se cargan con vm.runInContext, como scripts clásicos del navegador.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ARCHIVO_THREE = path.join(RAIZ, "docs", "ceniza", "vendor", "three.min.js");
const ARCHIVO_JUEGO = path.join(RAIZ, "docs", "ceniza", "shooter3d.js");

// Elemento del DOM mínimo.
class ElementoFalso {
  constructor(tag) {
    this.tagName = tag;
    this.className = "";
    this.textContent = "";
    this.style = {};
    this.hijos = [];
    this.parentNode = null;
    this.oyentes = [];
    this.atributos = {};
    this.clientWidth = 800;
    this.clientHeight = 450;
  }
  appendChild(h) { h.parentNode = this; this.hijos.push(h); return h; }
  removeChild(h) { this.hijos = this.hijos.filter((x) => x !== h); h.parentNode = null; return h; }
  addEventListener(tipo, fn) { this.oyentes.push([tipo, fn]); }
  removeEventListener(tipo, fn) {
    this.oyentes = this.oyentes.filter(([t, f]) => !(t === tipo && f === fn));
  }
  setAttribute(k, v) { this.atributos[k] = String(v); }
  getContext() { return null; } // sin WebGL: el script debe seguir funcionando sin render
  requestPointerLock() {}
}

// Ventana y documento mínimos. La ventana guarda sus oyentes para simular teclas y clics.
function crearEntorno() {
  const ventana = {
    devicePixelRatio: 1,
    oyentes: [],
    addEventListener(tipo, fn) { this.oyentes.push([tipo, fn]); },
    removeEventListener(tipo, fn) {
      this.oyentes = this.oyentes.filter(([t, f]) => !(t === tipo && f === fn));
    },
    emitir(tipo, ev) {
      for (const [t, f] of this.oyentes.slice()) if (t === tipo) f(ev);
    },
  };
  const documento = {
    pointerLockElement: null,
    head: new ElementoFalso("head"),
    createElement: (tag) => new ElementoFalso(tag),
    addEventListener() {},
    removeEventListener() {},
    exitPointerLock() {},
  };
  return { ventana, documento };
}

// Carga three.min.js y shooter3d.js en un mismo contexto, como en el navegador.
// href opcional: URL de la página (location.href) para probar el gancho "prueba=1".
// transformar opcional: cambia el código fuente en memoria antes de ejecutarlo (el archivo no se toca).
function cargarJuego(href, transformar) {
  const { ventana, documento } = crearEntorno();
  const contexto = {
    window: ventana,
    document: documento,
    console: { log() {}, warn() {}, error: (...a) => console.error(...a) },
  };
  if (href !== undefined) contexto.location = { href };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(ARCHIVO_THREE, "utf8"), contexto, { filename: "three.min.js" });
  const fuente = fs.readFileSync(ARCHIVO_JUEGO, "utf8");
  vm.runInContext(transformar ? transformar(fuente) : fuente, contexto, { filename: "shooter3d.js" });
  return { contexto, ventana, documento };
}

// Añade control.__ev(código): un eval directo dentro de start() para preparar escenarios que la API pública no
// alcanza (fijar el pool del Coloso, crear un enemigo en un punto, contar impactos). Solo en memoria y solo en las
// pruebas que lo piden; el juego publicado no tiene este gancho.
const ANCLA_INTERNA = "    return control;\n  }\n\n  globalThis.Ceniza3D";
function conGanchoInterno(fuente) {
  if (fuente.split(ANCLA_INTERNA).length !== 2) throw new Error("no encuentro el final de start() en shooter3d.js");
  return fuente.replace(ANCLA_INTERNA, "    control.__ev = function (codigo) { return eval(codigo); };\n" + ANCLA_INTERNA);
}

const plano = (x) => JSON.parse(JSON.stringify(x));

// Busca dentro del DOM falso el primer elemento que cumpla el predicado.
function buscar(el, pred) {
  if (pred(el)) return el;
  for (const h of el.hijos || []) {
    const r = buscar(h, pred);
    if (r) return r;
  }
  return null;
}

// Por defecto en modo de prueba (prueba: true), que es el que expone step y vista.
function nuevoJuego(opciones = {}, { interno = false } = {}) {
  const { contexto, ventana, documento } = cargarJuego(undefined, interno ? conGanchoInterno : undefined);
  const contenedor = new ElementoFalso("div");
  const juego = contexto.Ceniza3D.start({ contenedor, semilla: 7, prueba: true, ...opciones });
  return { juego, contenedor, ventana, documento, C: contexto.Ceniza3D, T: contexto.THREE, ev: interno ? juego.__ev : null };
}

const tecla = (ventana, code, tipo = "keydown") => ventana.emitir(tipo, { code, preventDefault() {} });

test("three.min.js es r160 y shooter3d.js define Ceniza3D.start como función", () => {
  const { contexto } = cargarJuego();
  assert.equal(contexto.THREE.REVISION, "160");
  assert.equal(typeof contexto.Ceniza3D.start, "function");
  assert.equal(contexto.Ceniza3D.version, "0.1.0");
});

test("datos del contrato: orden de sectores, minutos y armas 3D (docs/ceniza-diseno.md, 6.2)", () => {
  const { C } = nuevoJuego();
  assert.deepEqual(plano(C.ORDEN), ["S1", "S2", "S3", "COLOSO"]);
  // Minutos medidos (G6-06), los mismos que CenizaDatos.SECTORES.
  assert.deepEqual(plano(C.SECTORES).map((s) => s.minutos), [0.5, 0.5, 0.6, 6]);
  assert.deepEqual(plano(C.SECTORES).map((s) => s.oleadas), [3, 3, 2, 0]);
  assert.equal(C.ARMAS.rifle.dano / C.ARMAS.rifle.cadencia, 90);
  assert.ok(Math.abs((C.ARMAS.escopeta.perdigones * C.ARMAS.escopeta.dano) / C.ARMAS.escopeta.cadencia - 88.9) < 0.1);
  assert.ok(Math.abs(C.ARMAS.plasma.dano / C.ARMAS.plasma.cadencia - 75) < 1e-9);
});

test("start sin contenedor o sin opciones lanza un error claro", () => {
  const { contexto } = cargarJuego();
  assert.throws(() => contexto.Ceniza3D.start({}), (err) => err.name === "TypeError");
  assert.throws(() => contexto.Ceniza3D.start(), (err) => err.name === "TypeError");
});

test("arranque en S1: pausado, con rifle, vida completa y sin WebGL", () => {
  const { juego } = nuevoJuego();
  const e = juego.estado();
  assert.equal(e.sector, "S1");
  assert.equal(e.pausado, true);
  assert.equal(e.webgl, false);
  assert.deepEqual(plano(e.armas), ["rifle"]);
  assert.equal(e.arma, "rifle");
  assert.deepEqual(plano(e.municion), { cargador: 30, reserva: 90 });
  assert.equal(e.vida, 100);
  assert.equal(e.enemigosVivos, 0);
  juego.destruir();
});

test("caminar hasta la primera puerta de S1 crea la oleada de 4 exploradores", () => {
  const { juego, ventana } = nuevoJuego();
  juego.reanudar();
  tecla(ventana, "KeyW");
  const e = juego.step(240);
  tecla(ventana, "KeyW", "keyup");
  assert.equal(e.enemigosVivos, 4);
  assert.match(e.objetivo, /^Elimina a los enemigos: 4$/);
  assert.equal(e.terminado, false);
  juego.destruir();
});

test("S2 crea su oleada con torreta (3 exploradores y 1 torreta)", () => {
  const { juego, ventana } = nuevoJuego({ sectorInicial: "S2" });
  juego.reanudar();
  tecla(ventana, "KeyW");
  const e = juego.step(240);
  tecla(ventana, "KeyW", "keyup");
  assert.equal(e.sector, "S2");
  assert.equal(e.enemigosVivos, 4);
  juego.destruir();
});

test("armas: al entrar en S2 hay rifle y escopeta; la 3 no se puede usar hasta S3", () => {
  const { juego, ventana } = nuevoJuego({ sectorInicial: "S2" });
  juego.reanudar();
  assert.deepEqual(plano(juego.estado().armas), ["rifle", "escopeta"]);
  tecla(ventana, "Digit3");
  assert.equal(juego.estado().arma, "escopeta");
  tecla(ventana, "Digit1");
  assert.equal(juego.estado().arma, "rifle");
  juego.destruir();
});

test("S3 entrega las tres armas", () => {
  const { juego } = nuevoJuego({ sectorInicial: "S3" });
  const e = juego.estado();
  assert.deepEqual(plano(e.armas), ["rifle", "escopeta", "plasma"]);
  assert.equal(e.arma, "plasma");
  juego.destruir();
});

test("sin disparar, los exploradores matan al viajero parado: una sola llamada a onCaida", () => {
  const llamadas = [];
  const { juego, ventana } = nuevoJuego({ onCaida: (r) => llamadas.push(r) });
  juego.reanudar();
  tecla(ventana, "KeyW");
  juego.step(240);
  tecla(ventana, "KeyW", "keyup");
  juego.step(60 * 60);
  const e = juego.estado();
  assert.equal(e.terminado, true);
  assert.equal(e.resultado, "caida");
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0].resultado, "caida");
  assert.equal(llamadas[0].sector, "S1");
  const tiempo = e.tiempo;
  juego.step(600);
  assert.equal(juego.estado().tiempo, tiempo, "tras terminar, la simulación se detiene");
  assert.equal(llamadas.length, 1);
  juego.destruir();
});

test("pausa con Escape y con P; step ignora la pausa", () => {
  const { juego, ventana } = nuevoJuego();
  juego.reanudar();
  tecla(ventana, "Escape");
  assert.equal(juego.estado().pausado, true);
  const t0 = juego.estado().tiempo;
  juego.step(60);
  assert.ok(juego.estado().tiempo > t0, "step avanza aunque esté en pausa");
  tecla(ventana, "KeyP");
  assert.equal(juego.estado().pausado, false);
  juego.destruir();
});

test("el botón Salir del menú de pausa llama a onSalir con resultado salida", () => {
  const salidas = [];
  const { juego, contenedor } = nuevoJuego({ onSalir: (r) => salidas.push(r) });
  const boton = buscar(contenedor, (el) => el.className === "ceniza3d-boton ceniza3d-boton-2");
  assert.ok(boton, "existe el botón Salir");
  boton.oyentes.filter(([t]) => t === "click").forEach(([, f]) => f());
  assert.equal(salidas.length, 1);
  assert.equal(salidas[0].resultado, "salida");
  juego.destruir();
});

test("el Coloso final arranca en fase 1 y la simulación corre sin errores con el viajero blindado", () => {
  const { juego } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 100000 } });
  let e = juego.estado();
  assert.equal(e.sector, "COLOSO");
  assert.equal(e.fase, 1);
  assert.equal(e.enemigosVivos, 1);
  e = juego.step(60 * 90);
  assert.equal(e.fase, 1);
  assert.equal(e.terminado, false);
  juego.destruir();
});

// ---------------------------------------------------------------- Coloso: pelea con un bot de prueba
// El bot usa solo la API pública del modo de prueba: vista() para las partes, estado() para la munición, step() para
// avanzar y los mismos eventos que un jugador (mousemove, mousedown en el lienzo, mouseup, teclas 1 y R).
// Fase 1: apunta al ojo y dispara solo mientras está abierto. Fase 2: apunta a un brazo (siempre expuesto).
// Fase 3: apunta al núcleo. Sin disparar (opción disparar: false), el Coloso acaba derribando al viajero.
const SENSIBILIDAD_CURSOR = 0.0022; // la misma que shooter3d.js: cada píxel de cursor gira este ángulo
const ALTURA_OJOS_BOT = 1.6;        // altura de la mirada del viajero (ALTURA_OJOS de shooter3d.js)
const PASOS_POR_TURNO = 12;         // 0,2 s de juego por decisión del bot

// Gira la mira hacia un punto con el mismo camino que el cursor en modo de prueba (sin puntero bloqueado).
function apuntarA(ventana, cursor, jugador, punto) {
  const dx = punto.x - jugador.x, dy = punto.y - (jugador.y + ALTURA_OJOS_BOT), dz = punto.z - jugador.z;
  const yawObjetivo = Math.atan2(-dx, -dz), pitchObjetivo = Math.atan2(dy, Math.hypot(dx, dz));
  const giroYaw = Math.atan2(Math.sin(yawObjetivo - jugador.yaw), Math.cos(yawObjetivo - jugador.yaw));
  // yaw -= (x - x previa) * sensibilidad: el desplazamiento exacto de cursor deja la mira en el objetivo.
  cursor.x -= giroYaw / SENSIBILIDAD_CURSOR;
  cursor.y -= (pitchObjetivo - jugador.pitch) / SENSIBILIDAD_CURSOR;
  ventana.emitir("mousemove", { clientX: cursor.x, clientY: cursor.y });
}

// Juega contra el Coloso hasta el final (victoria, caída o el límite de pasos). Devuelve el control y lo observado:
// fases en orden de aparición y, en cada cambio de fase, la vida antes del paso y después del cambio.
function pelearColoso(opciones = {}, { disparar = true, pasosMaximos = 20000 } = {}) {
  const { juego, ventana, contenedor } = nuevoJuego({ sectorInicial: "COLOSO", ...opciones });
  const lienzo = buscar(contenedor, (el) => el.className === "ceniza3d-canvas");
  juego.reanudar();
  const cursor = { x: 640, y: 360 };
  ventana.emitir("mousemove", { clientX: cursor.x, clientY: cursor.y }); // fija la posición previa del cursor
  let disparando = false;
  const pulsarBoton = (pulsado) => {
    if (pulsado === disparando) return;
    disparando = pulsado;
    if (pulsado) lienzo.oyentes.filter(([t]) => t === "mousedown").forEach(([, f]) => f({ button: 0, preventDefault() {} }));
    else ventana.emitir("mouseup", { button: 0, preventDefault() {} });
  };
  const fases = [];
  const cambios = [];
  let e = juego.estado();
  let vidaAntesDelPaso = e.vida;
  let faseAnterior = null;
  tecla(ventana, "Digit1");
  for (let paso = 0; !e.terminado && paso < pasosMaximos; paso++) {
    const v = juego.vista();
    if (v.coloso && v.coloso.fase !== faseAnterior) {
      if (faseAnterior !== null) {
        cambios.push({ de: faseAnterior, a: v.coloso.fase, vidaAntes: vidaAntesDelPaso, vidaDespues: e.vida, vidaMax: e.vidaMax });
      }
      fases.push(v.coloso.fase);
      faseAnterior = v.coloso.fase;
    }
    let objetivo = null;
    if (v.coloso) {
      const c = v.coloso;
      if (c.fase === 2) objetivo = c.partes.find((p) => p.id.startsWith("brazo")) || c.partes.find((p) => p.id === "ojo");
      else if (c.fase === 1) objetivo = c.partes.find((p) => p.id === "ojo");
      else objetivo = c.partes.find((p) => p.id === "nucleo");
    }
    if (objetivo) apuntarA(ventana, cursor, v.jugador, objetivo);
    if (e.arma !== "rifle" && e.armas.includes("rifle")) tecla(ventana, "Digit1");
    if (e.municion && e.municion.cargador === 0) tecla(ventana, "KeyR");
    pulsarBoton(disparar && !!objetivo && objetivo.activa);
    vidaAntesDelPaso = e.vida;
    e = juego.step(PASOS_POR_TURNO);
  }
  pulsarBoton(false);
  return { juego, ventana, e, fases, cambios };
}

test("Coloso: pasa de la fase 1 a la 2 y de la 2 a la 3 en ese orden, y termina con la victoria", () => {
  const { juego, fases, cambios, e } = pelearColoso({ bonos: { vida: 100000 } });
  assert.deepEqual(fases, [1, 2, 3]);
  assert.deepEqual(cambios.map((c) => [c.de, c.a]), [[1, 2], [2, 3]]);
  assert.equal(e.terminado, true);
  assert.equal(e.resultado, "victoria");
  juego.destruir();
});

test("Coloso: al cambiar de fase el viajero recupera la vida completa (D13), después de haber recibido daño", () => {
  const { juego, cambios } = pelearColoso({ bonos: { vida: 100000 } });
  assert.equal(cambios.length, 2, "hay dos cambios de fase");
  for (const c of cambios) {
    assert.ok(c.vidaAntes < c.vidaMax, `antes del cambio ${c.de}→${c.a} el viajero había perdido vida (${c.vidaAntes} de ${c.vidaMax})`);
    assert.equal(c.vidaDespues, c.vidaMax, `tras el cambio ${c.de}→${c.a} la vida vuelve al máximo`);
  }
  juego.destruir();
});

test("Coloso: la victoria llama a onVictoria una sola vez y el estado queda fijo al terminar", () => {
  const victorias = [];
  const caidas = [];
  const { juego, e } = pelearColoso({ bonos: { vida: 100000 }, onVictoria: (r) => victorias.push(r), onCaida: (r) => caidas.push(r) });
  assert.equal(e.resultado, "victoria");
  assert.equal(victorias.length, 1, "onVictoria se llama una vez");
  assert.equal(caidas.length, 0, "onCaida no se llama");
  assert.equal(victorias[0].resultado, "victoria");
  assert.equal(victorias[0].sector, "COLOSO");
  assert.equal(juego.vista().coloso, null, "el Coloso derrotado ya no aparece en la vista");
  const antes = juego.estado();
  juego.step(60 * 60);
  const despues = juego.estado();
  assert.equal(victorias.length, 1, "tras la victoria, más pasos no vuelven a llamar onVictoria");
  assert.equal(caidas.length, 0);
  assert.equal(despues.vida, antes.vida, "la vida no cambia tras terminar");
  assert.equal(despues.xp, antes.xp, "la XP no cambia tras terminar");
  assert.equal(despues.tiempo, antes.tiempo, "la simulación se detiene tras terminar");
  juego.destruir();
});

test("Coloso: si el viajero cae, onCaida se llama una sola vez y onVictoria no", () => {
  const victorias = [];
  const caidas = [];
  const { juego, e } = pelearColoso({ onVictoria: (r) => victorias.push(r), onCaida: (r) => caidas.push(r) }, { disparar: false });
  assert.equal(e.resultado, "caida");
  assert.equal(caidas.length, 1, "onCaida se llama una vez");
  assert.equal(victorias.length, 0, "onVictoria no se llama");
  assert.equal(caidas[0].resultado, "caida");
  assert.equal(caidas[0].sector, "COLOSO");
  const tiempo = juego.estado().tiempo;
  juego.step(600);
  assert.equal(juego.estado().tiempo, tiempo, "tras terminar, la simulación se detiene");
  assert.equal(caidas.length, 1);
  juego.destruir();
});

test("destruir no lanza excepciones y estado sigue respondiendo", () => {
  const { juego } = nuevoJuego();
  juego.destruir();
  juego.destruir();
  assert.equal(typeof juego.estado().vida, "number");
});

// Toque simulado: llama a los oyentes de ese tipo registrados en el elemento falso.
const toque = (el, tipo, datos = {}) => {
  const ev = { pointerId: 1, pointerType: "touch", clientX: 0, clientY: 0, preventDefault() {}, ...datos };
  for (const [t, f] of el.oyentes.slice()) if (t === tipo) f(ev);
};
// Busca el elemento cuya clase contiene el texto dado (las clases táctiles son compuestas).
const conClase = (contenedor, texto) =>
  buscar(contenedor, (el) => typeof el.className === "string" && el.className.indexOf(texto) >= 0);

test("gancho de prueba: step y vista solo existen con opciones.prueba o con prueba=1 en la URL", () => {
  const sinPrueba = cargarJuego("file:///pagina.html").contexto.Ceniza3D.start({ contenedor: new ElementoFalso("div") });
  assert.deepEqual(Object.keys(sinPrueba).sort(), ["destruir", "estado", "pausar", "reanudar"]);
  sinPrueba.destruir();
  const conUrl = cargarJuego("file:///pagina.html?prueba=1").contexto.Ceniza3D.start({ contenedor: new ElementoFalso("div") });
  assert.deepEqual(Object.keys(conUrl).sort(), ["destruir", "estado", "pausar", "reanudar", "step", "vista"]);
  conUrl.destruir();
  const conOpcion = nuevoJuego({ prueba: true }).juego;
  assert.equal(typeof conOpcion.vista, "function");
  conOpcion.destruir();
});

test("G6-01 (DEC-7, P1-#97): el modo de prueba exige el parámetro prueba exactamente igual a \"1\"", () => {
  const casos = [
    ["file:///pagina.html?noprueba=10", false],
    ["file:///pagina.html?prueba=10", false],
    ["file:///pagina.html?x=1#prueba=1", false],
    ["file:///pagina.html?sector=S1&prueba=1&semilla=7", true],
  ];
  for (const conParams of [true, false]) {
    for (const [href, espera] of casos) {
      const { contexto } = cargarJuego(href);
      if (conParams) contexto.URLSearchParams = URLSearchParams;
      const juego = contexto.Ceniza3D.start({ contenedor: new ElementoFalso("div") });
      assert.equal(typeof juego.step === "function", espera, `${href} (URLSearchParams: ${conParams})`);
      juego.destruir();
    }
  }
});

test("vista (modo de prueba) da posiciones de los enemigos y del Coloso en solo lectura", () => {
  const { juego, ventana } = nuevoJuego();
  juego.reanudar();
  tecla(ventana, "KeyW");
  juego.step(240);
  tecla(ventana, "KeyW", "keyup");
  const v = juego.vista();
  assert.equal(v.sector, "S1");
  assert.equal(v.oleadaActiva, 0);
  assert.equal(v.zonaPuerta, -22);
  assert.equal(v.enemigos.length, 4);
  assert.ok(v.enemigos.every((e) => e.tipo === "explorador" && e.oleada === 0 && e.radio === 0.7));
  assert.equal(v.coloso, null);
  juego.destruir();
});

test("modo de prueba: el giro sigue el cursor (sin puntero bloqueado) y se pausa al pulsar Escape", () => {
  const { juego, ventana } = nuevoJuego();
  juego.reanudar();
  assert.equal(juego.estado().pausado, false);
  ventana.emitir("mousemove", { clientX: 500, clientY: 300 });
  const yaw0 = juego.vista().jugador.yaw;
  ventana.emitir("mousemove", { clientX: 540, clientY: 300 });
  assert.ok(Math.abs(juego.vista().jugador.yaw - (yaw0 - 40 * 0.0022)) < 1e-9, "40 px a la derecha giran -0,088 rad");
  tecla(ventana, "Escape");
  assert.equal(juego.estado().pausado, true);
  juego.destruir();
});

test("API: Ceniza3D y el control devuelven las claves documentadas en la cabecera", () => {
  const { juego, C } = nuevoJuego();
  assert.deepEqual(Object.keys(C).sort(), ["ARMAS", "ORDEN", "SECTORES", "start", "version"]);
  assert.deepEqual(Object.keys(juego).sort(), ["destruir", "estado", "pausar", "reanudar", "step", "vista"]);
  assert.deepEqual(Object.keys(juego.estado()).sort(), [
    "armaNombre", "armas", "arma", "enemigosDerrotados", "enemigosVivos", "fase", "municion", "objetivo",
    "pausado", "resultado", "sector", "sectorNombre", "terminado", "tiempo", "vida", "vidaMax", "webgl", "xp",
  ].sort());
  juego.destruir();
});

test("controles táctiles: la capa solo aparece en pantallas táctiles", () => {
  const { juego, contenedor, ventana } = nuevoJuego();
  const raiz = contenedor.hijos[0];
  assert.equal(raiz.className, "ceniza3d-raiz");
  ventana.emitir("pointerdown", { pointerType: "mouse", pointerId: 1, preventDefault() {} });
  assert.equal(raiz.className, "ceniza3d-raiz", "un ratón no activa los controles");
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 2, preventDefault() {} });
  assert.equal(raiz.className, "ceniza3d-raiz ceniza3d-raiz-tactil");
  juego.destruir();
});

test("joystick táctil: empujar hacia arriba avanza como W y crea la oleada de la primera puerta", () => {
  const { juego, contenedor, ventana } = nuevoJuego();
  juego.reanudar();
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 2, preventDefault() {} });
  const zona = conClase(contenedor, "ceniza3d-tactil-mover");
  assert.ok(zona, "existe la zona del joystick");
  toque(zona, "pointerdown", { pointerId: 3, clientX: 100, clientY: 300 });
  toque(zona, "pointermove", { pointerId: 3, clientX: 100, clientY: 150 }); // 150 px arriba: se recorta al radio
  const e = juego.step(240);
  toque(zona, "pointerup", { pointerId: 3, clientX: 100, clientY: 150 });
  assert.equal(e.enemigosVivos, 4);
  assert.match(e.objetivo, /^Elimina a los enemigos: 4$/);
  juego.destruir();
});

test("botón DISPARAR táctil: dispara mientras se mantiene pulsado", () => {
  const { juego, contenedor, ventana } = nuevoJuego();
  juego.reanudar();
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 2, preventDefault() {} });
  const boton = conClase(contenedor, "ceniza3d-tactil-disparo");
  toque(boton, "pointerdown", { pointerId: 4 });
  let e = juego.step(1);
  assert.equal(e.municion.cargador, 29);
  toque(boton, "pointerup", { pointerId: 4 });
  e = juego.step(120);
  assert.equal(e.municion.cargador, 29, "al soltar no sigue disparando");
  juego.destruir();
});

test("botones ARMA y pausa táctiles: cambian de arma y pausan y reanudan", () => {
  const { juego, contenedor, ventana } = nuevoJuego({ sectorInicial: "S2" });
  juego.reanudar();
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 2, preventDefault() {} });
  const antes = juego.estado().arma;
  const arma = conClase(contenedor, "ceniza3d-tactil-arma");
  toque(arma, "pointerdown", { pointerId: 5 });
  assert.notEqual(juego.estado().arma, antes);
  toque(arma, "pointerdown", { pointerId: 5 });
  assert.equal(juego.estado().arma, antes);
  const pausa = conClase(contenedor, "ceniza3d-tactil-pausa");
  toque(pausa, "pointerdown", { pointerId: 6 });
  assert.equal(juego.estado().pausado, true);
  toque(pausa, "pointerdown", { pointerId: 7 });
  assert.equal(juego.estado().pausado, false);
  juego.destruir();
});

test("panel «Has caído»: muestra opciones.avisoCaida (la aventura avisa de la XP que se pierde); sin la opción, sin aviso", () => {
  for (const aviso of ["La XP del sector a medias se pierde.", undefined]) {
    const { juego, ev } = nuevoJuego(aviso ? { avisoCaida: aviso } : {}, { interno: true });
    juego.reanudar();
    ev("daniarJugador(1e9);");
    juego.step(1);
    assert.equal(juego.estado().resultado, "caida");
    assert.equal(ev("hud.pausaTitulo.textContent"), "Has caído");
    assert.match(ev("hud.pausaTexto.textContent"), /XP: \d+/);
    if (aviso) {
      assert.equal(ev("hud.pausaAviso.textContent"), aviso);
      assert.equal(ev("hud.pausaAviso.style.display"), "");
    } else {
      assert.equal(ev("hud.pausaAviso.style.display"), "none");
    }
    juego.destruir();
  }
});

test("botón II táctil: el click que sigue al toque cae en la capa de pausa y NO reanuda; un toque en la capa sí", () => {
  const { juego, contenedor, ventana } = nuevoJuego({ sectorInicial: "S2" });
  juego.reanudar();
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 2, preventDefault() {} });
  const capa = conClase(contenedor, "ceniza3d-pausa");
  const boton = conClase(contenedor, "ceniza3d-tactil-pausa");
  // Secuencia real de un tap en el móvil: pointerdown en II (pausa) y, al levantar el dedo, click en la capa.
  toque(boton, "pointerdown", { pointerId: 8 });
  assert.equal(juego.estado().pausado, true);
  toque(capa, "click", { pointerId: 8, target: capa });
  assert.equal(juego.estado().pausado, true, "el click del mismo tap no reanuda");
  juego.step(30);
  assert.equal(juego.estado().pausado, true);
  // Un tap nuevo que empieza y acaba en la capa sí reanuda.
  toque(capa, "pointerdown", { pointerId: 9, target: capa });
  toque(capa, "click", { pointerId: 9, target: capa });
  assert.equal(juego.estado().pausado, false, "tocar la capa reanuda");
  juego.destruir();
});

// ---------------------------------------------------------------- G1: reglas, bugs y exploits de la fase 3D
// Las pruebas con { interno: true } usan control.__ev (ver conGanchoInterno) para montar el escenario exacto.

// Gira la mira del viajero hacia un punto (escribe yaw y pitch como haría el ratón).
function mirarA(ev, p) {
  ev(`(function () {
    const dx = ${p.x} - jugador.pos.x, dy = ${p.y} - (jugador.pos.y + ALTURA_OJOS), dz = ${p.z} - jugador.pos.z;
    jugador.yaw = Math.atan2(-dx, -dz);
    jugador.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  })()`);
}

// Un disparo: F pulsada durante un fotograma.
function dispararUnaVez(juego, ventana) {
  tecla(ventana, "KeyF");
  juego.step(1);
  tecla(ventana, "KeyF", "keyup");
}

// Coloso preparado para una prueba: sin intro y sin ataques propios (los temporizadores no llegan a cero).
function colosoQuieto(ev, fase) {
  ev("coloso.intro = 0;");
  for (let f = 1; f < fase; f++) ev("avanzarFaseColoso(coloso);");
  ev("coloso.ataque = 1e9; coloso.pulso = 1e9; coloso.misil = 1e9; coloso.barrido = 1e9; coloso.ciclo = 1e9;");
}

// Centro de una parte del Coloso dentro de s segundos de juego (el Coloso oscila en x e y).
function parteColosoEn(ev, id, s) {
  const off = { ojo: [0, 0.6, 2.9], brazoI: [-1.1, 0.4, 3.0], brazoD: [1.1, 0.4, 3.0], nucleo: [0, 0, 0], cuerpo: [0, 0, 0] }[id];
  return JSON.parse(ev(`(function () {
    const t = tiempo + ${s};
    return JSON.stringify({ x: Math.sin(t * 0.6) * 1.4 + ${off[0]}, y: COLOSO_Y + Math.sin(t * 1.3) * 0.25 + ${off[1]}, z: COLOSO_Z + ${off[2]} });
  })()`));
}

const ZONA_LIBRE = "{ zmin: -1000, zmax: 1000 }";

test("G1-01 táctil: con DISPARAR mantenido el cargador vacío se recarga solo y se siguen derrotando enemigos (ARM-01, FL-01)", () => {
  const { juego, contenedor, ventana } = nuevoJuego({ bonos: { vida: 100000 } });
  juego.reanudar();
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 2, preventDefault() {} });
  const mover = conClase(contenedor, "ceniza3d-tactil-mover");
  const mirar = conClase(contenedor, "ceniza3d-tactil-mirar");
  const boton = conClase(contenedor, "ceniza3d-tactil-disparo");
  const dedo = { x: 600, y: 200 };
  toque(mirar, "pointerdown", { pointerId: 9, clientX: dedo.x, clientY: dedo.y });
  // Gira arrastrando el dedo en la mitad derecha (0,0032 rad por píxel, SENSIBILIDAD_TACTIL).
  const girarHacia = (j, yaw, pitch) => {
    const dYaw = Math.atan2(Math.sin(yaw - j.yaw), Math.cos(yaw - j.yaw));
    dedo.x -= dYaw / 0.0032;
    dedo.y -= (pitch - j.pitch) / 0.0032;
    toque(mirar, "pointermove", { pointerId: 9, clientX: dedo.x, clientY: dedo.y });
  };
  let avanzando = false, fuego = false, vaciadoEn = null, derrotadosAlVaciar = 0, recargado = false;
  for (let f = 0; f < 60 * 30; f++) {
    const v = juego.vista();
    const j = v.jugador;
    if (v.enemigos.length) {
      let o = v.enemigos[0];
      for (const e of v.enemigos) if (Math.hypot(e.x - j.x, e.z - j.z) < Math.hypot(o.x - j.x, o.z - j.z)) o = e;
      const dx = o.x - j.x, dy = o.y - (j.y + 1.6), dz = o.z - j.z;
      girarHacia(j, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
      if (avanzando) { toque(mover, "pointerup", { pointerId: 3 }); avanzando = false; }
      if (!fuego) { toque(boton, "pointerdown", { pointerId: 4 }); fuego = true; }
    } else {
      girarHacia(j, 0, 0);
      if (fuego) { toque(boton, "pointerup", { pointerId: 4 }); fuego = false; }
      if (!avanzando) {
        toque(mover, "pointerdown", { pointerId: 3, clientX: 100, clientY: 300 });
        toque(mover, "pointermove", { pointerId: 3, clientX: 100, clientY: 200 });
        avanzando = true;
      }
    }
    const e = juego.step(1);
    if (vaciadoEn === null && e.municion.cargador === 0) { vaciadoEn = e.tiempo; derrotadosAlVaciar = e.enemigosDerrotados; }
    if (vaciadoEn !== null && e.municion.cargador === 30) recargado = true;
  }
  const e = juego.estado();
  assert.ok(vaciadoEn !== null, "el cargador llega a vaciarse");
  assert.ok(recargado, "sin tecla R, el cargador vuelve a 30");
  assert.ok(e.enemigosDerrotados > derrotadosAlVaciar, `tras vaciarlo se siguen derrotando enemigos (${derrotadosAlVaciar} → ${e.enemigosDerrotados})`);
  juego.destruir();
});

test("G1-01 recarga automática: al gastar la última bala empieza la recarga y R sigue funcionando", () => {
  const { juego, ventana } = nuevoJuego();
  juego.reanudar();
  tecla(ventana, "KeyF");
  let e = juego.step(12 * 29 + 1);
  assert.equal(e.municion.cargador, 0, "30 disparos en 29 esperas de 12 fotogramas");
  tecla(ventana, "KeyF", "keyup");
  e = juego.step(1);
  assert.match(e.objetivo, /Avanza/);
  e = juego.step(Math.round(1.4 * 60));
  assert.equal(e.municion.cargador, 30, "la recarga de 1,4 s empezó sola al vaciarlo");
  tecla(ventana, "KeyF");
  juego.step(1);
  tecla(ventana, "KeyF", "keyup");
  tecla(ventana, "KeyR");
  tecla(ventana, "KeyR", "keyup");
  e = juego.step(Math.round(1.4 * 60));
  assert.equal(e.municion.cargador, 30, "R recarga un cargador a medias");
  juego.destruir();
});

test("G1-02 cadencia con arrastre: rifle cada 12 fotogramas (60 disparos y 90 de DPS en 12 s), escopeta 54 y plasma 36 (ARM-02, B10)", () => {
  for (const [arma, sector, esperado] of [["rifle", "S1", 12], ["escopeta", "S2", 54], ["plasma", "S3", 36]]) {
    const { juego, ventana, ev } = nuevoJuego({ sectorInicial: sector, bonos: { vida: 100000 } }, { interno: true });
    juego.reanudar();
    ev(`armaActual = "${arma}"; municion["${arma}"].cargador = 1e6;`);
    // Blanco fijo de mucha vida delante del viajero para medir el DPS en juego.
    ev(`globalThis.__blanco = crearEnemigo("torreta", 0, ALTURA_OJOS, jugador.pos.z - 6, -1, ${ZONA_LIBRE}); __blanco.vida = 1e9; __blanco.inactivo = 1e9;`);
    ev("jugador.yaw = 0; jugador.pitch = 0;");
    tecla(ventana, "KeyF");
    const disparos = [];
    let previo = 1e6;
    for (let f = 1; f <= 720; f++) {
      juego.step(1);
      const c = ev(`municion["${arma}"].cargador`);
      if (c < previo) disparos.push(f);
      previo = c;
    }
    tecla(ventana, "KeyF", "keyup");
    const intervalos = new Set(disparos.slice(1).map((f, i) => f - disparos[i]));
    assert.deepEqual([...intervalos], [esperado], `${arma}: un disparo cada ${esperado} fotogramas`);
    if (arma === "rifle") {
      assert.equal(disparos.length, 60, "60 disparos en 12 s");
      const dps = (1e9 - ev("__blanco.vida")) / 12;
      assert.ok(Math.abs(dps - 90) <= 0.5, `DPS del rifle en juego ${dps.toFixed(2)} (90 ± 0,5)`);
    }
    juego.destruir();
  }
});

test("G1-02 cadencia con arrastre a 144 Hz: el rifle mantiene 5 disparos por segundo (300 en 60 s, intervalos de 28 y 29 fotogramas)", () => {
  // A 144 Hz la cadencia de 0,2 s son 28,8 fotogramas. Sin arrastre (cadencia = A.cadencia al disparar) cada disparo
  // espera 29 fotogramas y en 60 s salen 298; con arrastre se alternan 28 y 29 y salen los 300 de la hoja.
  const { juego, ventana, ev } = nuevoJuego({ bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  ev(`armaActual = "rifle"; municion.rifle.cargador = 1e6;`);
  ev("jugador.yaw = 0; jugador.pitch = 0;");
  tecla(ventana, "KeyF");
  const r = JSON.parse(ev(`(() => {
    const disparos = [];
    let previo = municion.rifle.cargador;
    for (let f = 1; f <= 144 * 60; f++) {
      avanzar(1 / 144);
      if (municion.rifle.cargador < previo) disparos.push(f);
      previo = municion.rifle.cargador;
    }
    const intervalos = [...new Set(disparos.slice(1).map((f, i) => f - disparos[i]))].sort();
    return JSON.stringify({ n: disparos.length, en12: disparos.filter((f) => f <= 144 * 12).length, intervalos });
  })()`));
  tecla(ventana, "KeyF", "keyup");
  assert.equal(juego.estado().terminado, false);
  assert.equal(r.en12, 60, "60 disparos en 12 s");
  assert.equal(r.n, 300, "300 disparos en 60 s (sin arrastre serían 298)");
  assert.deepEqual(r.intervalos, [28, 29], "intervalos de 28 y 29 fotogramas: el sobrante pasa al siguiente disparo");
  juego.destruir();
});

test("G1-02 cadencia: tras un rato sin disparar no sale una ráfaga y un dt grande no adelanta disparos", () => {
  const { juego, ventana, ev } = nuevoJuego({}, { interno: true });
  juego.reanudar();
  juego.step(600);
  dispararUnaVez(juego, ventana);
  assert.equal(juego.estado().municion.cargador, 29);
  tecla(ventana, "KeyF");
  juego.step(11);
  assert.equal(juego.estado().municion.cargador, 29, "el segundo disparo espera los 12 fotogramas completos");
  juego.step(1);
  assert.equal(juego.estado().municion.cargador, 28);
  // Un fotograma de 0,5 s (pestaña lenta) solo deja un disparo, no tres.
  ev("avanzar(0.5);");
  assert.equal(juego.estado().municion.cargador, 27);
  tecla(ventana, "KeyF", "keyup");
  juego.destruir();
});

test("G1-03 correa: en S3, quieto a 1, 2, 3 y 4 m dentro de la línea de entrada o junto a la puerta del fondo, el viajero recibe daño en 30 s (ARM-06, EN-01, FL-02, BAL-01, B01)", () => {
  // 21,2 m: pegado a la puerta del fondo (zG + 0,8), el otro extremo de la correa.
  for (const m of [1, 2, 3, 4, 21.2]) {
    const { juego, ventana } = nuevoJuego({ sectorInicial: "S3", bonos: { vida: 100000 } });
    juego.reanudar();
    tecla(ventana, "KeyW");
    for (let i = 0; i < 600 && juego.vista().oleadaActiva < 0; i++) juego.step(1);
    tecla(ventana, "KeyW", "keyup");
    // Colocarse a m metros de la línea (z = -m) con W y S, como un jugador.
    for (let i = 0; i < 300; i++) {
      const z = juego.vista().jugador.z;
      if (Math.abs(z + m) < 0.08) break;
      tecla(ventana, z > -m ? "KeyW" : "KeyS");
      juego.step(1);
      tecla(ventana, "KeyW", "keyup");
      tecla(ventana, "KeyS", "keyup");
    }
    assert.ok(Math.abs(juego.vista().jugador.z + m) < 0.1, `colocado a ${m} m`);
    const vida0 = juego.estado().vida;
    const e = juego.step(60 * 30);
    assert.ok(e.vida < vida0, `a ${m} m de la entrada el viajero recibe daño (${vida0 - e.vida})`);
    juego.destruir();
  }
});

test("G1-04 puerta trasera: con la oleada 2 de S1 activa no se vuelve más de 1 m detrás de su línea y la puerta anterior se cierra (FL-03, B02, EN-05)", () => {
  const { juego, ventana, ev } = nuevoJuego({ bonos: { vida: 100000 } }, { interno: true });
  juego.reanudar();
  tecla(ventana, "KeyW");
  for (let i = 0; i < 600 && juego.vista().oleadaActiva !== 0; i++) juego.step(1);
  ev("enemigos.forEach(function (e) { e.muerto = true; });");
  for (let i = 0; i < 900 && juego.vista().oleadaActiva !== 1; i++) juego.step(1);
  tecla(ventana, "KeyW", "keyup");
  assert.equal(juego.vista().oleadaActiva, 1);
  assert.equal(ev("puertas[0].cerrada"), true, "la puerta de atrás está cerrada durante la oleada");
  assert.equal(ev("puertas[0].z"), -22, "la puerta de atrás sigue en su sitio para la lógica");
  assert.equal(ev("puertas[0].malla.position.z"), -22 + 1.6, "y se dibuja detrás de donde llegan el viajero y los asaltos (zE + 1,6)");
  assert.equal(ev("puertas[1].malla.position.z"), -44, "la puerta del fondo se dibuja en su sitio");
  tecla(ventana, "KeyS");
  juego.step(600);
  tecla(ventana, "KeyS", "keyup");
  const zE = -22;
  assert.ok(juego.vista().jugador.z <= zE + 1 + 1e-9, `z = ${juego.vista().jugador.z.toFixed(2)} no pasa de zE + 1 = ${zE + 1}`);
  ev("enemigos.forEach(function (e) { e.muerto = true; });");
  juego.step(1);
  assert.equal(juego.vista().oleadaActiva, -1);
  assert.equal(ev("puertas[0].cerrada"), false, "al terminar la oleada la puerta de atrás se abre");
  assert.equal(ev("puertas[0].malla.position.z"), -22, "y vuelve a dibujarse en su sitio");
  tecla(ventana, "KeyS");
  juego.step(120);
  tecla(ventana, "KeyS", "keyup");
  assert.ok(juego.vista().jugador.z > zE + 1, "sin oleada se puede volver atrás");
  juego.destruir();
});

test("G1-05 misiles de 6 s: en la fase 2, quieto en el borde (0; 21,6) durante 60 s, los misiles alcanzan al viajero (COL-02, FL-04, BAL-04, B03)", () => {
  const { juego, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  // Sin el barrido de la fase 2 (G2): solo cuentan los misiles.
  ev("coloso.intro = 0; avanzarFaseColoso(coloso); coloso.barrido = 1e9; jugador.pos.set(0, 0, 21.6);");
  const vida0 = juego.vista().jugador.vida;
  juego.step(60 * 60);
  const j = juego.vista().jugador;
  assert.ok(Math.abs(j.z - 21.6) < 1e-9, "el viajero no se ha movido");
  const impactos = Math.round((vida0 - j.vida) / 15);
  assert.ok(impactos > 0, `impactos de misil en el borde: ${impactos}`);
  juego.destruir();
});

test("G1-06 plasma: explota con área al tocar el suelo y al agotar el alcance; el proyectil no baja de y = 0 (ARM-08)", () => {
  {
    const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "S3" }, { interno: true });
    juego.reanudar();
    ev(`[[-1.5, -6], [1.5, -6], [0, -8]].forEach(function (p) {
      crearEnemigo("asalto", p[0], TIPOS.asalto.altura, p[1], -1, ${ZONA_LIBRE}).inactivo = 1e9;
    });`);
    ev("jugador.yaw = 0; jugador.pitch = Math.atan2(-ALTURA_OJOS, 10);"); // al suelo, 10 m por delante (z = -6)
    dispararUnaVez(juego, ventana);
    let yMin = Infinity;
    for (let i = 0; i < 120; i++) {
      juego.step(1);
      yMin = Math.min(yMin, ev("plasmas.reduce(function (m, p) { return Math.min(m, p.pos.y); }, Infinity)"));
    }
    const vidas = juego.vista().enemigos.map((e) => e.vida);
    assert.equal(vidas.length, 3);
    assert.ok(vidas.every((v) => v < 90), `los tres asaltos reciben el área del suelo (${vidas.join("/")})`);
    assert.ok(yMin >= 0, `el proyectil no atraviesa el suelo (y mínima ${yMin})`);
    juego.destruir();
  }
  {
    const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "S3" }, { interno: true });
    juego.reanudar();
    // 50 m de alcance desde z = 4: se agota en z = -46. El asalto queda fuera de la trayectoria pero dentro del área.
    ev(`crearEnemigo("asalto", 2.2, TIPOS.asalto.altura, -46, -1, ${ZONA_LIBRE}).inactivo = 1e9;`);
    ev("jugador.yaw = 0; jugador.pitch = 0;");
    dispararUnaVez(juego, ventana);
    juego.step(100);
    assert.ok(juego.vista().enemigos[0].vida < 90, "el plasma explota al agotar el alcance");
    juego.destruir();
  }
});

test("G1-07 ventana del ojo contada en el disparo: un plasma lanzado 0,05 s antes de cerrarse el ojo, desde 30 m, cuenta (ARM-07)", () => {
  const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  colosoQuieto(ev, 1);
  ev("jugador.pos.set(0, 0, COLOSO_Z + 2.9 + 30);");
  tecla(ventana, "Digit3");
  ev("coloso.ventana = 0.05;");
  mirarA(ev, parteColosoEn(ev, "ojo", 0.75));
  const pool0 = juego.vista().coloso.pool;
  dispararUnaVez(juego, ventana);
  juego.step(5);
  assert.equal(juego.vista().coloso.ventana, 0, "el ojo se cierra antes de que llegue el plasma");
  juego.step(55);
  assert.equal(juego.vista().coloso.pool, pool0 - 45, "el impacto directo cuenta");
  assert.doesNotMatch(String(ev("mensajeTexto")), /bloqueado/);
  juego.destruir();
});

test("G1-08 área del plasma sobre el Coloso: como máximo 2 partes por explosión contando la directa (DEC-1, COL-06, P1-#35)", () => {
  const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  colosoQuieto(ev, 2);
  ev("coloso.ventana = 30; jugador.pos.set(0, 0, COLOSO_Z + 3 + 15);");
  ev(`globalThis.__partes = [];
    (function () {
      const original = aplicarImpacto;
      aplicarImpacto = function (e, parte) {
        const r = original.apply(null, arguments);
        if (r && e === coloso) globalThis.__partes.push(parte.id);
        return r;
      };
    })();`);
  tecla(ventana, "Digit3");
  mirarA(ev, parteColosoEn(ev, "brazoD", 15 / 40 + 1 / 60));
  dispararUnaVez(juego, ventana);
  juego.step(60);
  const partes = plano(ev("globalThis.__partes"));
  assert.equal(partes[0], "brazoD", "impacto directo en el brazo derecho");
  assert.ok(partes.length <= 2, `partes dañadas: ${partes.join("+")}`);
  assert.equal(new Set(partes).size, partes.length);
  juego.destruir();
});

test("G1-09 fases selladas: el plasma que cierra la fase 1 no daña la 2 con su área (COL-07, BAL-08)", () => {
  const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  colosoQuieto(ev, 1);
  ev("coloso.ventana = 30; coloso.pool = 30; jugador.pos.set(0, 0, COLOSO_Z + 2.9 + 15);");
  tecla(ventana, "Digit3");
  mirarA(ev, parteColosoEn(ev, "ojo", 15 / 40));
  dispararUnaVez(juego, ventana);
  juego.step(60);
  const c = juego.vista().coloso;
  assert.equal(c.fase, 2);
  assert.equal(c.pool, 7000);
  assert.deepEqual(plano(ev("coloso.brazos.map(function (b) { return b.vida; })")), [3500, 3500]);
  juego.destruir();
});

test("G1-09 fases selladas: los perdigones que siguen al que cierra la fase 1 no dañan la fase 2", () => {
  const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  colosoQuieto(ev, 1);
  ev("coloso.ventana = 30; coloso.pool = 15; jugador.pos.set(0, 0, COLOSO_Z + 2.9 + 6);");
  tecla(ventana, "Digit2");
  mirarA(ev, parteColosoEn(ev, "ojo", 0));
  dispararUnaVez(juego, ventana);
  const c = juego.vista().coloso;
  assert.equal(c.fase, 2);
  assert.equal(c.pool, 7000);
  assert.deepEqual(plano(ev("coloso.brazos.map(function (b) { return b.vida; })")), [3500, 3500]);
  juego.destruir();
});

test("G1-09 fases selladas: al cambiar de fase desaparecen balas y avisos de pulso sin hacer daño", () => {
  const { juego, ev } = nuevoJuego({ sectorInicial: "COLOSO" }, { interno: true });
  juego.reanudar();
  colosoQuieto(ev, 1);
  ev("telegrafoPulso(); disparoBarrido(coloso);");
  assert.equal(juego.vista().telegrafos.length, 1);
  assert.equal(juego.vista().balas.length, 3);
  ev("avanzarFaseColoso(coloso); coloso.misil = 1e9; coloso.barrido = 1e9;");
  const v = juego.vista();
  assert.equal(v.telegrafos.length, 0);
  assert.equal(v.balas.length, 0);
  const vida0 = juego.estado().vida;
  juego.step(120);
  assert.equal(juego.estado().vida, vida0, "el pulso de la fase 1 no explota en la 2");
  juego.destruir();
});

test("G1-10 fase 2: romper los dos brazos con el rifle deja 1750 de pool, el ojo queda expuesto y hace x2 con la ventana (ARM-10, COL-05, COL-08)", () => {
  const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  colosoQuieto(ev, 2);
  ev("jugador.pos.set(0, 0, 4); municion.rifle.cargador = 1e6;");
  tecla(ventana, "Digit1");
  tecla(ventana, "KeyF");
  let mensajeAmbos = "";
  for (let i = 0; i < 60 * 120; i++) {
    const brazo = juego.vista().coloso.partes.find((p) => p.id.startsWith("brazo"));
    if (!brazo) break;
    mirarA(ev, parteColosoEn(ev, brazo.id, 0));
    juego.step(1);
    mensajeAmbos = ev("mensajeTexto");
  }
  tecla(ventana, "KeyF", "keyup");
  let c = juego.vista().coloso;
  assert.equal(c.fase, 2, "romper los brazos no cierra la fase");
  assert.equal(c.partes.filter((p) => p.id.startsWith("brazo")).length, 0);
  assert.ok(Math.abs(c.pool - 1750) < 1e-6, `pool tras romper los dos brazos: ${c.pool}`);
  assert.equal(mensajeAmbos, "Ambos brazos rotos: ojo expuesto");
  assert.ok(c.ventana > 0);
  juego.step(12);
  mirarA(ev, parteColosoEn(ev, "ojo", 0));
  const pool0 = juego.vista().coloso.pool;
  dispararUnaVez(juego, ventana);
  assert.equal(pool0 - juego.vista().coloso.pool, 36, "el ojo con ventana recibe el doble (18 x 2)");
  ev("coloso.ventana = 0;");
  c = juego.vista().coloso;
  assert.ok(c.partes.find((p) => p.id === "ojo").activa, "con los dos brazos rotos el ojo sigue expuesto sin ventana");
  assert.ok(c.partes.find((p) => p.id === "cuerpo").activa);
  juego.destruir();
});

test("G1-11 botiquín: con la vida llena se queda en el suelo; con 80/100 se recoge (+20) (FL-06, B14, ARM-15)", () => {
  const { juego, ev } = nuevoJuego({}, { interno: true });
  juego.reanudar();
  const hay = () => juego.vista().pickups.some((p) => p.tipo === "botiquin" && Math.abs(p.z + 11) < 1e-6);
  assert.ok(hay());
  ev("jugador.pos.set(0, 0, -11);");
  juego.step(1);
  assert.ok(hay(), "con 100/100 el botiquín sigue ahí");
  assert.equal(juego.estado().vida, 100);
  ev("jugador.vida = 80;");
  juego.step(1);
  assert.ok(!hay(), "con 80/100 se recoge");
  assert.equal(juego.estado().vida, 100);
  juego.destruir();
});

test("G1-12 caja de munición: llena el cargador de todas las armas y termina la recarga (ARM-09, FL-07, BAL-10, B15)", () => {
  const { juego, ev } = nuevoJuego({ sectorInicial: "S3" }, { interno: true });
  juego.reanudar();
  ev("municion.rifle.cargador = 3; municion.escopeta.cargador = 1; municion.plasma.cargador = 2; recargar();");
  assert.ok(ev("recargaT") > 0, "recarga en curso");
  ev("soltarPickupEn('municion', jugador.pos.x, jugador.pos.z);");
  juego.step(1);
  assert.deepEqual(plano(JSON.parse(ev("JSON.stringify([municion.rifle.cargador, municion.escopeta.cargador, municion.plasma.cargador])"))), [30, 6, 20]);
  assert.equal(ev("recargaT"), 0);
  // El mensaje puede esperar en la cola (G3-14) detrás del nombre del sector y de las armas: se ve en los 6 s siguientes.
  let visto = ev("mensajeTexto") === "Munición: cargadores llenos";
  for (let f = 0; f < 360 && !visto; f++) {
    juego.step(1);
    visto = ev("tiempo < mensajeHasta && mensajeTexto === 'Munición: cargadores llenos'");
  }
  assert.ok(visto, "se ve el mensaje «Munición: cargadores llenos»");
  assert.equal(typeof juego.estado().municion.reserva, "number", "estado().municion.reserva se conserva");
  juego.destruir();
});

test("G1-13 doble KO: si el Coloso cae en el mismo paso en que una bala deja al viajero a 0, gana la victoria (rifle, escopeta y plasma) (B16)", () => {
  for (const arma of ["rifle", "escopeta", "plasma"]) {
    const victorias = [], caidas = [];
    const { juego, ventana, ev } = nuevoJuego({
      sectorInicial: "COLOSO", onVictoria: (r) => victorias.push(r), onCaida: (r) => caidas.push(r),
    }, { interno: true });
    juego.reanudar();
    colosoQuieto(ev, 3);
    ev("jugador.pos.set(coloso.grupo.position.x, 0, COLOSO_Z + 8);");
    tecla(ventana, { rifle: "Digit1", escopeta: "Digit2", plasma: "Digit3" }[arma]);
    ev("coloso.pool = 1; jugador.vida = 1;");
    // Bala de 20 a 0,3 m del torso: alcanza al viajero en el próximo paso.
    ev("(function () { const t = torso(); dispararEnemigo(new THREE.Vector3(t.x, t.y, t.z - 0.3), t, 9, 20, 0xff0000, false); })();");
    if (arma === "plasma") {
      // Plasma a 1,6 m del núcleo: lo alcanza en el próximo paso, después de la bala.
      ev("(function () { const c = coloso.grupo.position; lanzarPlasma(new THREE.Vector3(c.x, c.y, c.z + 1.6), new THREE.Vector3(0, 0, -1)); })();");
      juego.step(1);
    } else {
      mirarA(ev, parteColosoEn(ev, "nucleo", 0));
      dispararUnaVez(juego, ventana);
    }
    const e = juego.estado();
    assert.equal(e.resultado, "victoria", `${arma}: doble KO = victoria`);
    assert.equal(victorias.length, 1);
    assert.equal(caidas.length, 0);
    juego.destruir();
  }
});

test("G1-13 caída pendiente: con la vida a 0 no se recogen botiquines y la partida acaba en caída al final del paso", () => {
  const caidas = [];
  const { juego, ev } = nuevoJuego({ onCaida: (r) => caidas.push(r) }, { interno: true });
  juego.reanudar();
  ev("jugador.vida = 5; soltarPickupEn('botiquin', jugador.pos.x, jugador.pos.z);");
  ev("(function () { const t = torso(); dispararEnemigo(new THREE.Vector3(t.x, t.y, t.z - 0.3), t, 9, 20, 0xff0000, false); })();");
  const e = juego.step(1);
  assert.equal(e.resultado, "caida");
  assert.equal(e.vida, 0, "el botiquín no la levanta");
  assert.equal(caidas.length, 1);
  juego.destruir();
});

test("G1-14 colisiones: el viajero no atraviesa columnas ni el Coloso (CTL-08)", () => {
  {
    const { juego, ventana, ev } = nuevoJuego({}, { interno: true });
    juego.reanudar();
    ev("jugador.pos.set(6.3, 0, 8); jugador.yaw = 0;");
    tecla(ventana, "KeyW");
    let dMin = Infinity;
    for (let i = 0; i < 90; i++) {
      juego.step(1);
      const j = juego.vista().jugador;
      dMin = Math.min(dMin, Math.hypot(j.x - 6.3, j.z - 6));
    }
    tecla(ventana, "KeyW", "keyup");
    assert.ok(dMin >= 0.95 - 1e-9, `distancia mínima a la columna (6,3; 6): ${dMin.toFixed(3)} (radio 0,6 + 0,35)`);
  }
  {
    const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
    juego.reanudar();
    ev("jugador.pos.set(0, 0, 0); jugador.yaw = 0;");
    tecla(ventana, "KeyW");
    let dMin = Infinity, zMin = Infinity;
    for (let i = 0; i < 60 * 5; i++) {
      juego.step(1);
      const v = juego.vista();
      const cuerpo = v.coloso.partes.find((p) => p.id === "cuerpo");
      dMin = Math.min(dMin, Math.hypot(v.jugador.x - cuerpo.x, v.jugador.z - cuerpo.z));
      if (i < 120) zMin = Math.min(zMin, v.jugador.z);
    }
    tecla(ventana, "KeyW", "keyup");
    // El Coloso se mueve en x después de colocar al viajero en cada paso: margen de un fotograma (0,02 m).
    assert.ok(dMin >= 3.55 - 0.02, `distancia mínima al centro del Coloso: ${dMin.toFixed(3)} (3,2 + 0,35)`);
    assert.ok(zMin >= -12.45 - 0.02, `de frente, z no pasa de -12,45 (${zMin.toFixed(3)})`);
  }
});

test("G1-14 columnas del pasillo: paran balas enemigas y rayos del viajero (ARM-12, EN-08)", () => {
  // Bala de torreta tapada por la columna (6,3; -16) de S2. Control: la misma bala por x = 3 sí acierta.
  for (const [x, tapada] of [[6.3, true], [3, false]]) {
    const { juego, ev } = nuevoJuego({ sectorInicial: "S2" }, { interno: true });
    juego.reanudar();
    ev(`segSiguiente = 99; jugador.pos.set(${x}, 0, -12);`);
    ev(`dispararEnemigo(new THREE.Vector3(${x}, 1.6, -20), torso(), 22, 10, 0xff6b6b, false);`);
    juego.step(60);
    assert.equal(juego.estado().vida, tapada ? 100 : 90, tapada ? "la columna para la bala" : "sin columna la bala acierta");
    juego.destruir();
  }
  // Rayo del rifle contra un explorador escondido detrás de la columna (6,3; 6) de S1. Control: sin columna, acierta.
  for (const [x, tapado] of [[6.3, true], [3, false]]) {
    const { juego, ventana, ev } = nuevoJuego({}, { interno: true });
    juego.reanudar();
    ev(`jugador.pos.set(${x}, 0, 10); crearEnemigo("explorador", ${x}, ALTURA_OJOS, 2, -1, ${ZONA_LIBRE}).inactivo = 1e9;`);
    mirarA(ev, { x, y: 1.6, z: 2 });
    const vida0 = juego.vista().enemigos[0].vida;
    dispararUnaVez(juego, ventana);
    assert.equal(juego.vista().enemigos[0].vida, tapado ? vida0 : vida0 - 18, tapado ? "la columna para el rayo" : "sin columna el rayo acierta");
    juego.destruir();
  }
  // Plasma contra el mismo explorador tras la columna (6,3; 6) de S1: la columna lo para y explota en ella (a más de
  // radioArea del explorador). Control: sin columna, impacto directo (45).
  for (const [x, tapado] of [[6.3, true], [3, false]]) {
    const { juego, ventana, ev } = nuevoJuego({}, { interno: true });
    juego.reanudar();
    ev(`concederArma("plasma");`);
    ev(`jugador.pos.set(${x}, 0, 10); globalThis.__b = crearEnemigo("explorador", ${x}, ALTURA_OJOS, 2, -1, ${ZONA_LIBRE}); __b.inactivo = 1e9; __b.vida = 1000;`);
    mirarA(ev, { x, y: 1.6, z: 2 });
    const vida0 = juego.vista().enemigos[0].vida;
    dispararUnaVez(juego, ventana);
    juego.step(60);
    assert.equal(ev("plasmas.length"), 0, "el proyectil ya no vuela");
    assert.equal(juego.vista().enemigos[0].vida, tapado ? vida0 : vida0 - 45, tapado ? "la columna para el plasma" : "sin columna el plasma acierta");
    if (tapado) assert.ok(ev("columnaEnSegmento(new THREE.Vector3(6.3, 1.6, 10), new THREE.Vector3(6.3, 1.6, 2))") < 1, "el plasma iba tapado por la columna");
    juego.destruir();
  }
});

test("G1-14 torretas: ninguna nace junto a una columna ni tapada por ella desde la línea de entrada (50 semillas)", () => {
  const columnasZ = [];
  for (let z = 6; z > 12 - (22 * 3 + 14); z -= 11) columnasZ.push(z);
  let torretas = 0;
  for (let semilla = 1; semilla <= 50; semilla++) {
    const { juego, ev } = nuevoJuego({ sectorInicial: "S2", semilla }, { interno: true });
    for (const k of [0, 1]) {
      ev(`activarOleada(${k});`);
      for (const e of juego.vista().enemigos.filter((x) => x.tipo === "torreta" && x.oleada === k)) {
        torretas += 1;
        const cerca = columnasZ.filter((z) => Math.abs(z - e.z) < 1.2 - 1e-9);
        assert.deepEqual(cerca, [], `semilla ${semilla}: torreta en z = ${e.z.toFixed(2)} junto a la columna de z = ${cerca[0]}`);
        // Desde la línea de entrada (x = -4, 0 y 4) la torreta se ve: ninguna columna para el disparo.
        for (const x of [-4, 0, 4]) {
          const tapada = ev(`columnaEnSegmento(new THREE.Vector3(${x}, 1.6, ${-22 * k - 1}), new THREE.Vector3(${e.x}, ${e.y}, ${e.z})) !== Infinity`);
          assert.equal(tapada, false, `semilla ${semilla}: torreta en z = ${e.z.toFixed(2)} tapada desde x = ${x}`);
        }
      }
    }
    juego.destruir();
  }
  assert.equal(torretas, 100);
});

test("G1-15 exploradores: no se quedan pegados a la pared (menos del 15 % del tiempo y rachas de menos de 5 s, 30 semillas) (EN-06)", () => {
  let pegados = 0, total = 0, rachaMax = 0;
  for (let semilla = 1; semilla <= 30; semilla++) {
    const { juego, ev } = nuevoJuego({ semilla, bonos: { vida: 1e9 } }, { interno: true });
    juego.reanudar();
    ev("jugador.pos.set(0, 0, -11);"); // centro del primer tramo
    juego.step(1);
    const racha = [0, 0, 0, 0];
    for (let f = 0; f < 60 * 40; f++) {
      juego.step(1);
      juego.vista().enemigos.forEach((e, i) => {
        total += 1;
        if (Math.abs(Math.abs(e.x) - 6.7) < 1e-6) {
          pegados += 1;
          racha[i] += 1;
          rachaMax = Math.max(rachaMax, racha[i]);
        } else racha[i] = 0;
      });
    }
    juego.destruir();
  }
  assert.ok(pegados / total < 0.15, `fotogramas contra la pared: ${(100 * pegados / total).toFixed(1)} %`);
  assert.ok(rachaMax / 60 < 5, `racha máxima contra la pared: ${(rachaMax / 60).toFixed(1)} s`);
});

test("G1-16 separación: los asaltos de la oleada 3 de S1, más 2 nacidos encima del primero, nunca quedan a menos de 1 m entre sí (EN-07)", () => {
  for (const semilla of [1, 2, 3, 4, 5]) {
    const { juego, ev } = nuevoJuego({ semilla, bonos: { vida: 1e9 } }, { interno: true });
    juego.reanudar();
    ev("segSiguiente = 2; jugador.pos.set(0, 0, -46.5);");
    juego.step(2);
    assert.equal(juego.vista().oleadaActiva, 2);
    // La oleada trae 4 asaltos (G2); se añaden 2 en el mismo punto que el primero: 6, y dos solapes exactos.
    ev(`(function () {
      const a = enemigos.find(function (e) { return e.tipo === "asalto"; }), q = a.grupo.position;
      for (let i = 0; i < 2; i++) crearEnemigo("asalto", q.x, q.y, q.z, 2, a.zona).inactivo = a.inactivo;
    })()`);
    assert.equal(juego.vista().enemigos.filter((e) => e.tipo === "asalto").length, 6);
    let dMin = Infinity;
    for (let f = 0; f < 600; f++) {
      juego.step(1);
      const as = juego.vista().enemigos.filter((e) => e.tipo === "asalto");
      for (let i = 0; i < as.length; i++) {
        for (let k = i + 1; k < as.length; k++) dMin = Math.min(dMin, Math.hypot(as[i].x - as[k].x, as[i].z - as[k].z));
      }
    }
    assert.ok(dMin >= 1.0, `semilla ${semilla}: distancia mínima entre asaltos ${dMin.toFixed(2)} m`);
    juego.destruir();
  }
});

test("G1-17 golpe con preparación: el asalto no daña en los primeros 0,35 s y falla si el viajero se aparta 2,2 m (EN-03)", () => {
  {
    const { juego, ev } = nuevoJuego({}, { interno: true });
    juego.reanudar();
    ev(`crearEnemigo("asalto", 0, TIPOS.asalto.altura, jugador.pos.z - 1.5, -1, ${ZONA_LIBRE});`);
    juego.step(21);
    assert.equal(juego.estado().vida, 100, "nada de daño en los primeros 0,35 s");
    juego.step(39);
    assert.equal(juego.estado().vida, 85, "golpea tras prepararse");
  }
  {
    const { juego, ev } = nuevoJuego({}, { interno: true });
    juego.reanudar();
    ev(`globalThis.__a = crearEnemigo("asalto", 0, TIPOS.asalto.altura, jugador.pos.z - 1.5, -1, ${ZONA_LIBRE});`);
    let preparando = false;
    for (let i = 0; i < 120 && !preparando; i++) {
      juego.step(1);
      preparando = ev("__a.prep > 0");
    }
    assert.ok(preparando, "el asalto empieza a prepararse");
    ev("jugador.pos.z += 2.2;");
    juego.step(30);
    assert.equal(juego.estado().vida, 100, "el golpe preparado falla si el viajero se aparta");
  }
});

test("G1-18 carga del élite: se prepara 0,6 s quieto y desde 6 m hace como mucho 25 de daño en 1,5 s (EN-04)", () => {
  const { juego, ev } = nuevoJuego({ sectorInicial: "S3" }, { interno: true });
  juego.reanudar();
  ev(`globalThis.__e = crearEnemigo("elite", 0, TIPOS.elite.altura, jugador.pos.z - 6, -1, ${ZONA_LIBRE}); __e.cargaT = 0;`);
  juego.step(1);
  const p0 = juego.vista().enemigos[0];
  juego.step(30);
  const p1 = juego.vista().enemigos[0];
  assert.ok(Math.hypot(p1.x - p0.x, p1.z - p0.z) < 1e-9, "quieto durante la preparación de la carga");
  juego.step(59);
  const dano = 100 - juego.estado().vida;
  assert.ok(dano > 0 && dano <= 25, `daño en 1,5 s: ${dano}`);
  juego.destruir();
});

test("G1-19 aparición: el primer daño llega 1,5 s o más después de activar cada oleada de S1 a S3 (20 semillas) (EN-10)", () => {
  // El viajero cruza la línea y sigue andando 1 s hacia los enemigos, sin disparar.
  let peor = Infinity;
  for (const [sector, n] of [["S1", 3], ["S2", 3], ["S3", 2]]) {
    for (let semilla = 1; semilla <= 20; semilla++) {
      const { juego, ventana, ev } = nuevoJuego({ sectorInicial: sector, semilla, bonos: { vida: 1e9 } }, { interno: true });
      juego.reanudar();
      for (let k = 0; k < n; k++) {
        ev("enemigos.forEach(function (e) { e.muerto = true; }); balas.forEach(function (b) { b.muerta = true; });");
        juego.step(1);
        ev(`jugador.pos.set(0, 0, ${-22 * k - 2.1}); jugador.yaw = 0;`);
        juego.step(1);
        assert.equal(juego.vista().oleadaActiva, k);
        // Nacen en la mitad lejana del tramo: z entre zG + 3,5 y zG + 11.
        for (const e of juego.vista().enemigos) {
          assert.ok(e.z >= -22 * (k + 1) + 3.5 - 1e-9 && e.z <= -22 * (k + 1) + 11 + 1e-9, `${sector} oleada ${k + 1}: ${e.tipo} nace en z = ${e.z.toFixed(2)}`);
        }
        const t0 = juego.estado().tiempo, vida0 = juego.vista().jugador.vida;
        tecla(ventana, "KeyW");
        for (let f = 0; f < 150; f++) {
          if (f === 60) tecla(ventana, "KeyW", "keyup");
          juego.step(1);
          if (juego.vista().jugador.vida < vida0) {
            peor = Math.min(peor, juego.estado().tiempo - t0);
            break;
          }
        }
        tecla(ventana, "KeyW", "keyup");
      }
      juego.destruir();
    }
  }
  assert.ok(peor >= 1.5, `primer daño más temprano: ${peor.toFixed(2)} s`);
});

test("G1-20 cadencia por arma: tras un disparo de escopeta, el rifle dispara en 0,2 s o menos (ARM-13)", () => {
  const { juego, ventana } = nuevoJuego({ sectorInicial: "S2" });
  juego.reanudar();
  tecla(ventana, "Digit2");
  dispararUnaVez(juego, ventana);
  assert.equal(juego.estado().municion.cargador, 5);
  tecla(ventana, "Digit1");
  tecla(ventana, "KeyF");
  let fotogramas = 0;
  while (juego.estado().municion.cargador === 30 && fotogramas < 120) {
    juego.step(1);
    fotogramas += 1;
  }
  tecla(ventana, "KeyF", "keyup");
  assert.ok(fotogramas <= 12, `el rifle dispara a los ${fotogramas} fotogramas`);
  juego.destruir();
});

// ---------------------------------------------------------------- G2: balance medido con los bots de la auditoría

test("G2-02 fase 2: además de los misiles cada 3 s, un barrido cada 6 s, 1,5 s después de un par de misiles (COL-01, BAL-04)", () => {
  const { juego, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  ev("coloso.intro = 0; avanzarFaseColoso(coloso); jugador.pos.set(0, 0, 10);");
  // Disparos del Coloso por tipo y momento (los misiles son guiados; el barrido, tres balas rectas).
  ev(`globalThis.__tiros = [];
    (function () {
      const original = dispararEnemigo;
      dispararEnemigo = function (o, d, v, dano, color, guiado) {
        globalThis.__tiros.push({ t: Math.round(tiempo * 60), guiado: !!guiado, v: v });
        return original.apply(null, arguments);
      };
    })();`);
  const t0 = Math.round(juego.estado().tiempo * 60);
  juego.step(60 * 13);
  const tiros = plano(ev("globalThis.__tiros")).map((x) => ({ ...x, t: x.t - t0 }));
  const misiles = [...new Set(tiros.filter((x) => x.guiado).map((x) => x.t))];
  const barridos = [...new Set(tiros.filter((x) => !x.guiado).map((x) => x.t))];
  assert.deepEqual(misiles, [150, 330, 510, 690], "misiles a 2,5 s y cada 3 s");
  assert.deepEqual(barridos, [240, 600], "barrido a 4 s y cada 6 s");
  assert.equal(tiros.filter((x) => !x.guiado).length, 6, "tres balas por barrido");
  assert.ok(tiros.filter((x) => !x.guiado).every((x) => x.v === 18));
  juego.destruir();
});

test("G2-03 barrido con adelanto: apunta al 60 % de donde estará el viajero; quieto, a él (COL-04, B03)", () => {
  const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  colosoQuieto(ev, 1);
  ev("jugador.pos.set(0, 0, 10); jugador.yaw = 0;");
  const direccionCentral = () => JSON.parse(ev(`(function () {
    balas.length = 0;
    disparoBarrido(coloso);
    const b = balas[1];
    return JSON.stringify({ vx: b.vel.x / b.velocidad, vz: b.vel.z / b.velocidad, ox: b.pos.x, oy: b.pos.y, oz: b.pos.z,
      jx: jugador.pos.x, jy: jugador.pos.y, jz: jugador.pos.z, velX: jugador.velX, velZ: jugador.velZ });
  })()`));
  const esperada = (r, k) => {
    const tx = r.jx, ty = r.jy + 1, tz = r.jz;
    const vuelo = Math.hypot(tx - r.ox, ty - r.oy, tz - r.oz) / 18;
    const dx = tx + r.velX * vuelo * k - r.ox, dy = ty - r.oy, dz = tz + r.velZ * vuelo * k - r.oz;
    const n = Math.hypot(dx, dy, dz);
    return { vx: dx / n, vz: dz / n };
  };
  // Quieto: sin adelanto.
  juego.step(2);
  let r = direccionCentral();
  assert.equal(r.velX, 0);
  assert.ok(Math.abs(r.vx - esperada(r, 0).vx) < 1e-9);
  // Corriendo hacia la derecha (D, 4,2 m/s): la bala central va al 60 % del adelanto exacto.
  tecla(ventana, "KeyD");
  juego.step(30);
  r = direccionCentral();
  assert.ok(Math.abs(r.velX - 4.2) < 1e-6, `velocidad medida ${r.velX}`);
  const con = esperada(r, 0.6), sin = esperada(r, 0);
  assert.ok(Math.abs(r.vx - con.vx) < 1e-9 && Math.abs(r.vz - con.vz) < 1e-9, "dirección con el 60 % de adelanto");
  assert.ok(r.vx - sin.vx > 0.05, `apunta por delante del viajero (${r.vx.toFixed(3)} frente a ${sin.vx.toFixed(3)})`);
  tecla(ventana, "KeyD", "keyup");
  juego.destruir();
});

test("G2-04 debilidades: un plasma directo quita 90 de escudo al élite y un escopetazo a 5 m hace 120 a una torreta (ARM-05)", () => {
  {
    const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "S3" }, { interno: true });
    juego.reanudar();
    ev(`crearEnemigo("elite", 0, ALTURA_OJOS, jugador.pos.z - 8, -1, ${ZONA_LIBRE}).inactivo = 1e9;`);
    tecla(ventana, "Digit3");
    ev("jugador.yaw = 0; jugador.pitch = 0;");
    dispararUnaVez(juego, ventana);
    juego.step(30);
    let e = juego.vista().enemigos[0];
    assert.equal(e.escudo, 60, "45 de plasma gastan 90 de escudo");
    assert.equal(e.vida, 400);
    // El rifle no tiene la debilidad: 18 de escudo por disparo.
    tecla(ventana, "Digit1");
    juego.step(12);
    dispararUnaVez(juego, ventana);
    e = juego.vista().enemigos[0];
    assert.equal(e.escudo, 42);
    // Cuando el plasma rompe el escudo, lo que sobra pasa a la vida a ritmo normal: 42 de escudo = 21 de plasma.
    tecla(ventana, "Digit3");
    juego.step(40);
    dispararUnaVez(juego, ventana);
    juego.step(30);
    e = juego.vista().enemigos[0];
    assert.equal(e.escudo, 0);
    assert.equal(e.vida, 400 - (45 - 21));
    juego.destruir();
  }
  {
    const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "S2" }, { interno: true });
    juego.reanudar();
    ev(`crearEnemigo("torreta", 0, ALTURA_OJOS, jugador.pos.z - 5, -1, ${ZONA_LIBRE}).inactivo = 1e9;`);
    ev("jugador.yaw = 0; jugador.pitch = 0;");
    tecla(ventana, "Digit2");
    dispararUnaVez(juego, ventana);
    assert.equal(juego.vista().enemigos[0].vida, 150 - 8 * 10 * 1.5, "8 perdigones de 10 x 1,5");
    tecla(ventana, "Digit1");
    juego.step(12);
    dispararUnaVez(juego, ventana);
    assert.equal(juego.vista().enemigos[0].vida, 30 - 18, "el rifle hace su daño normal a la torreta");
    juego.destruir();
  }
});

test("G2-05 asalto a 4,0 m/s y como mucho 3 cuerpo a cuerpo preparándose a la vez; el resto espera a 3-4 m (EN-02)", () => {
  {
    const { juego, ev } = nuevoJuego({}, { interno: true });
    juego.reanudar();
    ev(`globalThis.__a = crearEnemigo("asalto", 0, TIPOS.asalto.altura, jugador.pos.z - 15, -1, ${ZONA_LIBRE});`);
    const z0 = ev("__a.grupo.position.z");
    juego.step(30);
    assert.ok(Math.abs(ev("__a.grupo.position.z") - z0 - 2.0) < 1e-9, "15 m → 13 m en 0,5 s");
    juego.destruir();
  }
  for (const semilla of [1, 2, 3]) {
    const { juego, ev } = nuevoJuego({ semilla, bonos: { vida: 1e9 } }, { interno: true });
    juego.reanudar();
    ev("jugador.pos.set(0, 0, -11);");
    ev(`for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      crearEnemigo("asalto", 2.5 * Math.cos(a), TIPOS.asalto.altura, -11 + 2.5 * Math.sin(a), -1, ${ZONA_LIBRE}).vida = 1e9;
    }`);
    let maxPrep = 0, golpes = 0;
    const vida0 = juego.estado().vida;
    for (let f = 0; f < 60 * 10; f++) {
      juego.step(1);
      maxPrep = Math.max(maxPrep, ev("enemigos.filter(function (e) { return e.prep > 0; }).length"));
    }
    golpes = Math.round((vida0 - juego.estado().vida) / 15);
    assert.ok(maxPrep <= 3, `semilla ${semilla}: ${maxPrep} preparándose a la vez`);
    assert.ok(maxPrep >= 1 && golpes > 0, "los que tienen turno sí golpean");
    const esperan = plano(JSON.parse(ev(`JSON.stringify(enemigos.filter(function (e) { return !e.turno; }).map(function (e) {
      return Math.hypot(e.grupo.position.x - jugador.pos.x, e.grupo.position.z - jugador.pos.z);
    }))`)));
    assert.equal(esperan.length, 3, "tres esperan turno");
    for (const d of esperan) assert.ok(d >= 2.5 && d <= 4.5, `semilla ${semilla}: espera a ${d.toFixed(2)} m`);
    juego.destruir();
  }
});

test("G2-06 S2: la primera ráfaga de cada torreta llega 1 s más tarde (2,6 s o más tras activar la oleada, 20 semillas) (BAL-02, FL-09)", () => {
  let primero = Infinity;
  for (let semilla = 1; semilla <= 20; semilla++) {
    for (const k of [0, 1]) {
      const { juego, ev } = nuevoJuego({ sectorInicial: "S2", semilla, bonos: { vida: 1e9 } }, { interno: true });
      juego.reanudar();
      ev(`jugador.pos.set(0, 0, ${-22 * k - 1}); segSiguiente = 99; activarOleada(${k});
        enemigos.forEach(function (e) { if (e.tipo !== "torreta") e.muerto = true; });`);
      const t0 = juego.estado().tiempo;
      for (let f = 0; f < 60 * 4 && !juego.vista().balas.length; f++) juego.step(1);
      assert.ok(juego.vista().balas.length > 0, "la torreta acaba disparando");
      primero = Math.min(primero, juego.estado().tiempo - t0);
      juego.destruir();
    }
  }
  // 0,8 s de aparición + (0,8 a 2,0 s) de espera inicial + 1 s.
  assert.ok(primero >= 2.6 - 1e-9, `primera bala de torreta más temprana: ${primero.toFixed(2)} s`);
});

test("G2-07 arena: botiquín en (8; 4); al recogerlo vuelve a salir al otro lado 60 s después (FL-05)", () => {
  const { juego, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  colosoQuieto(ev, 1);
  const botiquines = () => plano(juego.vista().pickups.filter((p) => p.tipo === "botiquin").map((p) => [p.x, p.z]));
  assert.deepEqual(botiquines(), [[8, 4]]);
  ev("jugador.vida = jugador.vida - 40; jugador.pos.set(8, 0, 4);");
  const vida0 = juego.estado().vida;
  juego.step(1);
  assert.equal(juego.estado().vida, vida0 + 25, "+25 de vida");
  assert.deepEqual(botiquines(), []);
  ev("jugador.pos.set(0, 0, 10);");
  juego.step(60 * 60 - 2);
  assert.deepEqual(botiquines(), [], "aún no ha vuelto");
  juego.step(2);
  assert.deepEqual(botiquines(), [[-8, 4]], "vuelve al otro lado a los 60 s");
  juego.destruir();
});

test("G2-07 palancas del Coloso: el pulso avisa 1,5 s antes de golpear y la fase 3 ataca cada 3,0 s / 1,25 = 2,4 s (BAL-05, BAL-06)", () => {
  {
    const { juego, ev } = nuevoJuego({ sectorInicial: "COLOSO" }, { interno: true });
    juego.reanudar();
    colosoQuieto(ev, 1);
    ev("jugador.pos.set(0, 0, 10); telegrafoPulso();");
    juego.step(89);
    assert.equal(juego.estado().vida, 100, "a los 1,48 s el pulso aún no ha golpeado");
    juego.step(2); // 1,5 - 90/60 deja un residuo de coma flotante: golpea en el fotograma 90 o 91
    assert.equal(juego.estado().vida, 70, "a los 1,5 s golpea (30)");
    juego.destruir();
  }
  {
    const { juego, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
    juego.reanudar();
    colosoQuieto(ev, 3);
    ev("coloso.ciclo = 0; coloso.patron = 1; jugador.pos.set(0, 0, 10);");
    ev(`globalThis.__ataques = [];
      (function () {
        const m = disparoMisiles, p = telegrafoPulso;
        disparoMisiles = function (c) { __ataques.push(Math.round(tiempo * 60)); return m(c); };
        telegrafoPulso = function () { __ataques.push(Math.round(tiempo * 60)); return p(); };
      })();`);
    juego.step(60 * 5);
    const t = plano(ev("__ataques"));
    assert.ok(t.length >= 2);
    assert.equal(t[1] - t[0], 144, "2,4 s entre ataques (144 fotogramas)");
    juego.destruir();
  }
});

test("G2 sin refugio tras la línea: quieto 1 m detrás de la línea de entrada (lo más atrás que deja la oleada), asaltos y élites llegan (5 semillas)", () => {
  for (const [sector, k] of [["S1", 2], ["S2", 2], ["S3", 0], ["S3", 1]]) {
    for (let semilla = 1; semilla <= 5; semilla++) {
      const { juego, ev } = nuevoJuego({ sectorInicial: sector, semilla, bonos: { vida: 1e9 } }, { interno: true });
      juego.reanudar();
      ev(`segSiguiente = ${k}; jugador.pos.set(0, 0, ${-22 * k - 2.1});`);
      juego.step(1);
      assert.equal(juego.vista().oleadaActiva, k);
      ev(`enemigos.forEach(function (e) { if (e.tipo !== "asalto" && e.tipo !== "elite") e.muerto = true; });
        jugador.pos.set(0, 0, ${-22 * k + 1});`);
      const vida0 = juego.estado().vida;
      juego.step(60 * 30);
      assert.ok(Math.abs(juego.vista().jugador.z - (-22 * k + 1)) < 1e-9);
      assert.ok(juego.estado().vida < vida0, `${sector} oleada ${k + 1}, semilla ${semilla}: sin daño en 30 s`);
      juego.destruir();
    }
  }
});

// ---------------------------------------------------------------- G3: pantalla, controles y HUD de la fase 3D
// No cambian la simulación (salvo qué hace Espacio). Las pruebas que necesitan otro entorno (ResizeObserver,
// matchMedia, navigator, un documento con oyentes o una página sin modo de prueba) lo preparan con juegoEn().

// Carga el juego con el gancho interno y deja preparar el contexto antes de start(): preparar(contexto, ventana,
// documento). href: URL de la página (sin «prueba=1» el juego no está en modo de prueba).
function juegoEn({ opciones = {}, href, preparar } = {}) {
  const { contexto, ventana, documento } = cargarJuego(href, conGanchoInterno);
  documento.oyentes = [];
  documento.addEventListener = (tipo, fn) => documento.oyentes.push([tipo, fn]);
  documento.removeEventListener = (tipo, fn) => {
    documento.oyentes = documento.oyentes.filter(([t, f]) => !(t === tipo && f === fn));
  };
  documento.emitir = (tipo, ev) => { for (const [t, f] of documento.oyentes.slice()) if (t === tipo) f(ev); };
  if (preparar) preparar(contexto, ventana, documento);
  const contenedor = new ElementoFalso("div");
  const base = href === undefined ? { semilla: 7, prueba: true } : { semilla: 7 };
  const juego = contexto.Ceniza3D.start({ contenedor, ...base, ...opciones });
  return { juego, contenedor, ventana, documento, contexto, ev: juego.__ev, raiz: contenedor.hijos[0] };
}

const clic = (el, tipo = "click", datos = {}) => {
  for (const [t, f] of el.oyentes.slice()) if (t === tipo) f({ button: 0, preventDefault() {}, ...datos });
};
// FOV horizontal (grados) a partir del vertical y el aspecto.
const fovH = (fovV, aspecto) => (2 * Math.atan(Math.tan((fovV * Math.PI) / 360) * aspecto) * 180) / Math.PI;

test("G3-01 tamaño: la cámara mide la raíz (no el contenedor) y el ResizeObserver observa la raíz (CTL-01)", () => {
  const observados = [];
  const { juego, ev, raiz, contenedor, ventana } = juegoEn({
    preparar(contexto) {
      contexto.ResizeObserver = class { constructor(fn) { this.fn = fn; } observe(el) { observados.push(el); } disconnect() {} };
    },
  });
  assert.deepEqual(observados, [raiz], "el observador vigila la raíz");
  // El caso de la aventura publicada: contenedor de 928 x 360 (min-height) y raíz de 928 x 240.
  contenedor.clientWidth = 928; contenedor.clientHeight = 360;
  raiz.clientWidth = 928; raiz.clientHeight = 240;
  ventana.emitir("resize", {});
  assert.ok(Math.abs(ev("camara.aspect") - 928 / 240) < 1e-9, `aspecto de la cámara ${ev("camara.aspect")} (la raíz da 3,87)`);
  raiz.clientWidth = 1280; raiz.clientHeight = 720;
  ventana.emitir("resize", {});
  assert.ok(Math.abs(ev("camara.aspect") - 16 / 9) < 1e-9);
  juego.destruir();
});

test("G3-02 FOV Hor+: en vertical (390x844) se ven 90° en horizontal; en 16:9 y 844x390, 72° en vertical (CTL-11)", () => {
  const { juego, ev, raiz, ventana } = juegoEn();
  const medir = (w, h) => {
    raiz.clientWidth = w; raiz.clientHeight = h;
    ventana.emitir("resize", {});
    return { v: ev("camara.fov"), h: fovH(ev("camara.fov"), w / h) };
  };
  const vertical = medir(390, 844);
  assert.ok(vertical.h >= 89 && vertical.h <= 91, `FOV horizontal a 390x844: ${vertical.h.toFixed(1)}° (hoy 37°)`);
  assert.equal(medir(1280, 720).v, 72);
  const horizontal = medir(844, 390);
  assert.equal(horizontal.v, 72);
  assert.ok(horizontal.h > 110 && horizontal.h < 120, `FOV horizontal a 844x390: ${horizontal.h.toFixed(1)}°`);
  // Sin saltos al girar el móvil: alrededor del cambio de régimen el FOV es continuo.
  assert.ok(Math.abs(medir(1376, 1000).v - medir(1377, 1000).v) < 0.2);
  juego.destruir();
});

test("G3-03 Espacio solo salta, una vez por pulsación; F y J disparan; SALTAR táctil igual (CTL-03, B09, COL-11)", () => {
  const { juego, ventana, contenedor } = nuevoJuego();
  juego.reanudar();
  const contarSaltos = (fotogramas, cadaFotograma) => {
    let saltos = 0, enAire = juego.vista().jugador.y > 0;
    for (let f = 0; f < fotogramas; f++) {
      if (cadaFotograma) cadaFotograma(f);
      juego.step(1);
      const aire = juego.vista().jugador.y > 0;
      if (aire && !enAire) saltos += 1;
      enAire = aire;
    }
    return saltos;
  };
  // Un toque de Espacio: 1 salto y ninguna bala.
  let saltos = contarSaltos(60, (f) => {
    if (f === 0) tecla(ventana, "Space");
    if (f === 1) tecla(ventana, "Space", "keyup");
  });
  assert.equal(saltos, 1);
  assert.equal(juego.estado().municion.cargador, 30, "Espacio no dispara");
  // Espacio mantenido 3 s, con la repetición automática del sistema: 1 salto y ninguna bala (antes 5 y 14).
  saltos = contarSaltos(180, (f) => ventana.emitir("keydown", { code: "Space", repeat: f > 0, preventDefault() {} }));
  tecla(ventana, "Space", "keyup");
  assert.equal(saltos, 1);
  assert.equal(juego.estado().municion.cargador, 30);
  // J mantenida dispara (y F, en las pruebas de G1).
  tecla(ventana, "KeyJ");
  juego.step(13);
  tecla(ventana, "KeyJ", "keyup");
  assert.equal(juego.estado().municion.cargador, 28, "J mantenida 13 fotogramas: 2 disparos");
  // SALTAR táctil mantenido 3 s: un salto.
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 2, preventDefault() {} });
  const boton = conClase(contenedor, "ceniza3d-tactil-salto");
  saltos = contarSaltos(180, (f) => { if (f === 0) toque(boton, "pointerdown", { pointerId: 8 }); });
  toque(boton, "pointerup", { pointerId: 8 });
  assert.equal(saltos, 1);
  juego.destruir();
});

test("G3-04 fuentes de disparo separadas: con el clic mantenido, un toque de F no corta el fuego (CTL-04)", () => {
  const { juego, ventana, contenedor } = nuevoJuego();
  const lienzo = buscar(contenedor, (el) => el.className === "ceniza3d-canvas");
  juego.reanudar();
  clic(lienzo, "mousedown");
  juego.step(1);
  tecla(ventana, "KeyF");
  juego.step(1);
  tecla(ventana, "KeyF", "keyup");
  const antes = juego.estado().municion.cargador;
  juego.step(60);
  assert.ok(juego.estado().municion.cargador < antes, `el clic sigue disparando tras soltar F (${antes} → ${juego.estado().municion.cargador})`);
  ventana.emitir("mouseup", { button: 0 });
  const tras = juego.estado().municion.cargador;
  juego.step(60);
  assert.equal(juego.estado().municion.cargador, tras, "al soltar el clic deja de disparar");
  juego.destruir();
});

test("G3-05 bloqueo del puntero rechazado: vuelve a la pausa con aviso y un clic en el lienzo lo vuelve a pedir (CTL-06, B12)", async () => {
  let peticiones = 0;
  const { juego, contenedor, documento, ev } = juegoEn({
    href: "file:///pagina.html",
    preparar(contexto) {
      // Solo el lienzo de esta prueba: el navegador rechaza el bloqueo (promesa rechazada, como Chromium tras Esc).
      const crear = contexto.document.createElement;
      contexto.document.createElement = (tag) => {
        const el = crear(tag);
        if (tag === "canvas") el.requestPointerLock = () => { peticiones += 1; return Promise.reject(new Error("rechazado")); };
        return el;
      };
    },
  });
  assert.equal(typeof juego.step, "undefined", "la página no está en modo de prueba");
  juego.reanudar();
  assert.equal(peticiones, 1);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(juego.estado().pausado, true, "la partida vuelve a la pausa");
  assert.match(ev("hud.pausaAviso.textContent"), /Haz clic para volver a mirar/);
  assert.notEqual(ev("hud.pausaAviso.style.display"), "none");
  // pointerlockerror (sin promesa) hace lo mismo.
  ev("avisoPausa = ''; pausado = false; ocultarPausa();");
  documento.emitir("pointerlockerror", {});
  assert.equal(juego.estado().pausado, true);
  // Reanudar quita el aviso; un mousedown en el lienzo sin bloqueo lo vuelve a pedir, pero no mientras la petición
  // anterior sigue en curso (doble clic: Chromium rechazaría la segunda y la partida volvería a la pausa).
  ev("canvas.requestPointerLock = function () { globalThis.__pedido = (globalThis.__pedido || 0) + 1; };");
  juego.reanudar();
  assert.equal(ev("avisoPausa"), "", "reanudar quita el aviso");
  assert.equal(ev("globalThis.__pedido"), 1);
  const lienzo = buscar(contenedor, (el) => el.className === "ceniza3d-canvas");
  clic(lienzo, "mousedown");
  assert.equal(ev("globalThis.__pedido"), 1, "con la petición en curso, el clic no pide otra");
  assert.equal(juego.estado().pausado, false, "y la partida no vuelve a la pausa");
  ev("bloqueoPedidoEn -= 1000;");   // el navegador no respondió en 1 s
  clic(lienzo, "mousedown");
  assert.equal(ev("globalThis.__pedido"), 2, "Continuar y el clic en el lienzo piden el bloqueo");
  // pointerlockerror cierra la petición en curso: el siguiente clic (tras la pausa) vuelve a pedir al momento.
  documento.emitir("pointerlockerror", {});
  assert.equal(juego.estado().pausado, true);
  clic(lienzo, "mousedown");
  assert.equal(ev("globalThis.__pedido"), 3, "tras el rechazo, el clic reanuda y vuelve a pedir");
  juego.destruir();
});

test("G3-06 táctil: arrastrar el dedo sobre DISPARAR gira la cámara mientras dispara (CTL-07)", () => {
  const { juego, contenedor, ventana } = nuevoJuego();
  juego.reanudar();
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 2, preventDefault() {} });
  const boton = conClase(contenedor, "ceniza3d-tactil-disparo");
  const yaw0 = juego.vista().jugador.yaw;
  toque(boton, "pointerdown", { pointerId: 4, clientX: 300, clientY: 700 });
  toque(boton, "pointermove", { pointerId: 4, clientX: 400, clientY: 700 });
  const e = juego.step(1);
  assert.ok(Math.abs(juego.vista().jugador.yaw - (yaw0 - 0.32)) < 1e-9, "100 px giran 0,32 rad");
  assert.equal(e.municion.cargador, 29, "y dispara a la vez");
  toque(boton, "pointermove", { pointerId: 5, clientX: 600, clientY: 700 });
  assert.ok(Math.abs(juego.vista().jugador.yaw - (yaw0 - 0.32)) < 1e-9, "otro dedo no gira con el botón");
  toque(boton, "pointerup", { pointerId: 4 });
  juego.destruir();
});

test("G3-07 capa táctil: solo con puntero táctil o tras un toque real; un ratón la oculta (CTL-10)", () => {
  // Portátil con pantalla táctil: maxTouchPoints > 0 pero puntero fino.
  let { juego, raiz, ventana } = juegoEn({
    preparar(contexto, v) {
      contexto.navigator = { maxTouchPoints: 10 };
      v.matchMedia = (q) => ({ matches: q === "(pointer: fine)" });
    },
  });
  assert.equal(raiz.className, "ceniza3d-raiz", "sin capa hasta un toque");
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 1 });
  assert.equal(raiz.className, "ceniza3d-raiz ceniza3d-raiz-tactil");
  ventana.emitir("mousemove", { clientX: 5, clientY: 5 }); // ratón emulado tras un toque: no la oculta
  assert.equal(raiz.className, "ceniza3d-raiz ceniza3d-raiz-tactil");
  // El pointermove de ratón falso que el navegador manda al cargar (sin desplazamiento) tampoco.
  ventana.emitir("pointermove", { type: "pointermove", pointerType: "mouse", pointerId: 1, clientX: 0, clientY: 0, movementX: 0, movementY: 0 });
  assert.equal(raiz.className, "ceniza3d-raiz ceniza3d-raiz-tactil");
  ventana.emitir("pointermove", { type: "pointermove", pointerType: "mouse", pointerId: 1, clientX: 10, clientY: 10, movementX: 10, movementY: 10 });
  assert.equal(raiz.className, "ceniza3d-raiz", "un ratón que se mueve de verdad oculta la capa");
  ventana.emitir("pointerdown", { type: "pointerdown", pointerType: "touch", pointerId: 3 });
  ventana.emitir("pointerdown", { type: "pointerdown", pointerType: "mouse", pointerId: 1 });
  assert.equal(raiz.className, "ceniza3d-raiz", "y un clic de ratón también");
  juego.destruir();
  // Móvil: «pointer: coarse» la muestra desde el principio, y un ratón no la oculta.
  ({ juego, raiz, ventana } = juegoEn({ preparar(contexto, v) { v.matchMedia = (q) => ({ matches: q === "(pointer: coarse)" }); } }));
  assert.equal(raiz.className, "ceniza3d-raiz ceniza3d-raiz-tactil");
  ventana.emitir("pointermove", { type: "pointermove", pointerType: "mouse", pointerId: 1, movementX: 30, movementY: 0 });
  ventana.emitir("pointerdown", { type: "pointerdown", pointerType: "mouse", pointerId: 1 });
  assert.equal(raiz.className, "ceniza3d-raiz ceniza3d-raiz-tactil", "con puntero táctil principal, el ratón no la oculta");
  juego.destruir();
});

test("G3-08 una tecla mantenida durante la pausa cuenta al reanudar; blur las suelta (CTL-13)", () => {
  const { juego, ventana } = nuevoJuego();
  juego.reanudar();
  tecla(ventana, "KeyW");
  juego.step(10);
  tecla(ventana, "Escape");
  assert.equal(juego.estado().pausado, true);
  const z0 = juego.vista().jugador.z;
  juego.step(30);
  assert.equal(juego.vista().jugador.z, z0, "en pausa (step del modo de prueba) no se mueve");
  juego.reanudar();
  juego.step(30);
  assert.ok(juego.vista().jugador.z < z0 - 1, "W sigue pulsada al reanudar: avanza");
  // W pulsada durante la pausa también cuenta.
  tecla(ventana, "KeyW", "keyup");
  tecla(ventana, "Escape");
  tecla(ventana, "KeyD");
  juego.reanudar();
  const x0 = juego.vista().jugador.x;
  juego.step(30);
  assert.ok(juego.vista().jugador.x > x0 + 1, "D pulsada en la pausa: se mueve al reanudar");
  // blur: se pierden los keyup, así que se sueltan todas.
  ventana.emitir("blur", {});
  juego.reanudar();
  const x1 = juego.vista().jugador.x;
  juego.step(30);
  assert.equal(juego.vista().jugador.x, x1, "tras blur no queda ninguna tecla pegada");
  juego.destruir();
});

test("G3-09 botón RECARGAR táctil y textos sin «pulsa R» con la capa táctil (ARM-01, FL-01)", () => {
  const { juego, contenedor, ventana, ev } = nuevoJuego({}, { interno: true });
  ventana.emitir("pointerdown", { pointerType: "touch", pointerId: 2, preventDefault() {} });
  juego.reanudar();
  const boton = conClase(contenedor, "ceniza3d-tactil-recargar");
  assert.ok(boton, "existe el botón RECARGAR");
  assert.equal(boton.textContent, "Recargar");
  ev("municion.rifle.cargador = 5;");
  toque(boton, "pointerdown", { pointerId: 6 });
  assert.ok(ev("recargaT") > 0, "al pulsarlo empieza la recarga");
  juego.step(90);
  assert.equal(juego.estado().municion.cargador, 30);
  juego.pausar();
  const textos = [];
  const recoger = (el) => { if (el.textContent) textos.push(el.textContent); (el.hijos || []).forEach(recoger); };
  recoger(contenedor);
  assert.ok(textos.every((t) => !/pulsa r\b/i.test(t)), "ningún texto dice «pulsa R»");
  assert.match(ev("hud.pausaTexto.textContent"), /RECARGAR/);
  assert.doesNotMatch(ev("hud.pausaTexto.textContent"), /R recarga/, "con la capa táctil la pausa no habla de la tecla R");
  assert.doesNotMatch(ev("intentarDisparo.toString() + recargar.toString()"), /pulsa R/i);
  juego.destruir();
});

test("G3-10 pausa: textos al día (Espacio salta, Shift corre, Pulsa Empezar) y un clic en la capa reanuda (CTL-12, BAL-06, CTL-03)", () => {
  const { juego, ev } = nuevoJuego({}, { interno: true });
  const texto = ev("hud.pausaTexto.textContent");
  assert.match(texto, /Pulsa Empezar/);
  assert.match(texto, /Espacio salta/);
  assert.match(texto, /Shift corre/);
  assert.match(texto, /Clic, F o J dispara/);
  assert.match(texto, /R recarga/);
  assert.doesNotMatch(texto, /Espacio\/F disparan|Clic para jugar/);
  assert.equal(ev("hud.botonContinuar.textContent"), "Empezar");
  clic(ev("hud.pausa"));
  assert.equal(juego.estado().pausado, true, "un click sin pointerdown en la capa (el del tap de II) no reanuda");
  clic(ev("hud.pausa"), "pointerdown");
  clic(ev("hud.pausa"));
  assert.equal(juego.estado().pausado, false, "un clic en la capa de pausa reanuda");
  juego.pausar();
  assert.match(ev("hud.pausaTexto.textContent"), /Pulsa Continuar/);
  // El clic en Salir no reanuda antes de salir (el botón se ocupa de su clic).
  clic(ev("hud.pausa"), "click", { target: { closest: (sel) => (sel.includes("button") ? {} : null) } });
  assert.equal(juego.estado().pausado, true);
  juego.destruir();
});

test("decisión 9: ninguna letra de la hoja de estilos de la fase 3D baja de 12 px (incluido el botón RECARGAR)", () => {
  const fuente = fs.readFileSync(ARCHIVO_JUEGO, "utf8");
  const tamanos = [...fuente.matchAll(/font-size:\s*([\d.]+)px|font:[^;"]*?\b([\d.]+)px/g)].map((m) => Number(m[1] || m[2]));
  assert.ok(tamanos.length >= 10, `se leen los tamaños de letra de la hoja (${tamanos.length})`);
  assert.deepEqual(tamanos.filter((t) => t < 12), [], "tamaños por debajo de 12 px");
  assert.match(fuente, /\.ceniza3d-tactil-recargar\{[^}]*font-size:12px/, "RECARGAR a 12 px");
});

test("G3-11 escopeta: la mira se atenúa si el blanco está a más de 14 m (ARM-04, aviso de alcance)", () => {
  const { juego, ev } = nuevoJuego({ sectorInicial: "S2" }, { interno: true });
  juego.reanudar();
  ev("armaActual = 'escopeta'; jugador.yaw = 0; jugador.pitch = 0;");
  const mira = () => ev("hud.mira.className");
  ev(`globalThis.__b = crearEnemigo("explorador", 0, ALTURA_OJOS, jugador.pos.z - 20, -1, ${ZONA_LIBRE}); __b.inactivo = 1e9;`);
  juego.step(1);
  assert.equal(mira(), "ceniza3d-mira ceniza3d-mira-lejos", "a 20 m la mira está atenuada");
  ev("__b.grupo.position.z = jugador.pos.z - 10;");
  juego.step(1);
  assert.equal(mira(), "ceniza3d-mira", "a 10 m no");
  ev("armaActual = 'rifle'; __b.grupo.position.z = jugador.pos.z - 20;");
  juego.step(1);
  assert.equal(mira(), "ceniza3d-mira", "con el rifle (60 m) no se atenúa");
  // Apuntar al vacío con un enemigo vivo a un lado: la mira no se atenúa (antes, con alcance Infinity, una parte
  // fallada daba t = Infinity <= Infinity y contaba como blanco lejano).
  ev("armaActual = 'escopeta'; __b.grupo.position.set(6, ALTURA_OJOS, jugador.pos.z);");
  juego.step(1);
  assert.equal(mira(), "ceniza3d-mira", "apuntando al vacío con un enemigo a un lado: sin atenuar");
  juego.destruir();
});

test("G3-12 barra del Coloso: sigue al pool de la fase, con la vida de los brazos en la fase 2; fuera de la arena no se ve (ARM-11, COL-10)", () => {
  let { juego, ev } = nuevoJuego({}, { interno: true });
  juego.step(1);
  assert.equal(ev("hud.coloso.style.display"), "none", "en S1 no hay barra del Coloso");
  juego.destruir();
  ({ juego, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true }));
  colosoQuieto(ev, 1);
  juego.step(1);
  assert.equal(ev("hud.coloso.style.display"), "block");
  assert.equal(ev("hud.colosoRelleno.style.width"), "100.0%");
  assert.match(ev("hud.colosoTitulo.textContent"), /fase 1 de 3 · 100 %/);
  ev("coloso.pool = 2000;");
  juego.step(1);
  assert.equal(ev("hud.colosoRelleno.style.width"), ((juego.vista().coloso.pool / 6000) * 100).toFixed(1) + "%");
  assert.equal(ev("hud.colosoBrazos.textContent"), "");
  ev("avanzarFaseColoso(coloso); coloso.brazos[0].vida = 1750; coloso.pool = 3500;");
  juego.step(1);
  assert.match(ev("hud.colosoTitulo.textContent"), /fase 2 de 3 · 50 %/);
  assert.equal(ev("hud.colosoRelleno.style.width"), "50.0%");
  assert.equal(ev("hud.colosoBrazos.textContent"), "Brazo izq. 50 % · Brazo der. 100 %");
  ev("romperBrazo(coloso, coloso.brazos[1]);");
  juego.step(1);
  assert.equal(ev("hud.colosoBrazos.textContent"), "Brazo izq. 50 % · Brazo der. roto");
  juego.destruir();
});

test("G3-13 aviso de bloqueo: «Ojo cerrado» con el ojo del Coloso; en la fase 2 dice que hay que romper un brazo (ARM-07)", () => {
  const { juego, ventana, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  colosoQuieto(ev, 1);
  ev("coloso.ventana = 0; coloso.ventanaT = 1e9; colaMensajes = []; mensajeTexto = ''; jugador.pos.set(0, 0, 4);");
  tecla(ventana, "Digit1");
  juego.step(70);
  mirarA(ev, parteColosoEn(ev, "ojo", 0));
  dispararUnaVez(juego, ventana);
  assert.equal(ev("mensajeTexto"), "Ojo cerrado: espera a que se abra");
  ev("avanzarFaseColoso(coloso); coloso.ataque = 1e9; coloso.misil = 1e9; coloso.barrido = 1e9; coloso.barridoF2 = 1e9; coloso.ventana = 0; colaMensajes = []; mensajeTexto = ''; avisoBloqueoT = -10;");
  assert.equal(ev("avisoBloqueo(coloso, { id: 'ojo' }), mensajeTexto"), "Ojo cerrado: rompe un brazo para abrirlo");
  ev("avisoBloqueoT = -10; mensajeTexto = '';");
  assert.equal(ev("avisoBloqueo({ tipo: 'torreta' }, { id: 'cuerpo' }), mensajeTexto"), "Bloqueado");
  juego.destruir();
});

test("G3-14 mensajes en cola: al empezar en el Coloso, «Armas: rifle, escopeta y plasma» se ve 2 s o más (informe B7)", () => {
  const { juego, ev } = nuevoJuego({ sectorInicial: "COLOSO", bonos: { vida: 1e9 } }, { interno: true });
  juego.reanudar();
  const vistos = {};
  for (let f = 0; f < 60 * 8; f++) {
    const t = ev("tiempo < mensajeHasta ? mensajeTexto : ''");
    if (t) vistos[t] = (vistos[t] || 0) + 1;
    juego.step(1);
  }
  assert.ok((vistos["Armas: rifle, escopeta y plasma"] || 0) >= 120, `visible ${((vistos["Armas: rifle, escopeta y plasma"] || 0) / 60).toFixed(2)} s`);
  assert.ok((vistos["Coloso final"] || 0) >= 60, "el nombre del sector se ve al menos 1 s");
  assert.ok(!Object.keys(vistos).some((t) => t.startsWith("Arma nueva")), "no salen tres «Arma nueva» pisándose");
  juego.destruir();
  // Al pasar de S1 a S2, «Arma nueva: Escopeta» ya no la tapa el nombre del sector.
  const s2 = nuevoJuego({ sectorInicial: "S1" }, { interno: true });
  s2.juego.reanudar();
  s2.juego.step(120);
  s2.ev("siguienteSector();");
  let escopeta = 0;
  for (let f = 0; f < 60 * 6; f++) {
    if (s2.ev("tiempo < mensajeHasta && mensajeTexto === 'Arma nueva: Escopeta'")) escopeta += 1;
    s2.juego.step(1);
  }
  assert.ok(escopeta >= 120, `«Arma nueva: Escopeta» visible ${(escopeta / 60).toFixed(2)} s`);
  s2.juego.destruir();
});

// ---------------------------------------------------------------- G5: resumen de la fase 3D para la aventura
test("G5-07: el resumen lleva las bajas por arma (solo lectura) y suman los enemigos derrotados", () => {
  const salidas = [];
  const { juego, contenedor, ventana } = nuevoJuego({ sectorInicial: "S2", bonos: { vida: 100000 }, onSalir: (r) => salidas.push(r) });
  const lienzo = buscar(contenedor, (el) => el.className === "ceniza3d-canvas");
  juego.reanudar();
  const cursor = { x: 640, y: 360 };
  ventana.emitir("mousemove", { clientX: cursor.x, clientY: cursor.y });
  let disparando = false;
  const gatillo = (si) => {
    if (si === disparando) return;
    disparando = si;
    if (si) lienzo.oyentes.filter(([t]) => t === "mousedown").forEach(([, f]) => f({ button: 0, preventDefault() {} }));
    else ventana.emitir("mouseup", { button: 0, preventDefault() {} });
  };
  // Primera mitad con el rifle (1) y segunda con la escopeta (2): cada baja cuenta para el arma que la hizo.
  let e = juego.estado();
  for (let turno = 0; turno < 400 && !e.terminado; turno++) {
    const arma = turno < 200 ? "Digit1" : "Digit2";
    tecla(ventana, arma);
    const v = juego.vista();
    const j = v.jugador;
    if (v.enemigos.length) {
      let o = v.enemigos[0];
      for (const x of v.enemigos) if (Math.hypot(x.x - j.x, x.z - j.z) < Math.hypot(o.x - j.x, o.z - j.z)) o = x;
      tecla(ventana, "KeyW", "keyup");
      apuntarA(ventana, cursor, j, o);
      gatillo(true);
    } else {
      gatillo(false);
      apuntarA(ventana, cursor, j, { x: 0, y: j.y + ALTURA_OJOS_BOT, z: j.z - 10 });
      tecla(ventana, "KeyW");
    }
    e = juego.step(PASOS_POR_TURNO);
  }
  gatillo(false);
  juego.pausar();
  const salir = buscar(contenedor, (el) => el.className === "ceniza3d-boton ceniza3d-boton-2");
  salir.oyentes.filter(([t]) => t === "click").forEach(([, f]) => f());
  assert.equal(salidas.length, 1);
  const r = salidas[0];
  const b = plano(r.bajasPorArma);
  assert.deepEqual(Object.keys(b).sort(), ["escopeta", "plasma", "rifle"]);
  assert.equal(b.rifle + b.escopeta + b.plasma, r.enemigosDerrotados, "las bajas por arma suman los derrotados");
  assert.ok(b.rifle > 0, `bajas con el rifle: ${b.rifle}`);
  assert.ok(b.escopeta > 0, `bajas con la escopeta: ${b.escopeta}`);
  assert.equal(b.plasma, 0, "el plasma no se ha usado");
  juego.destruir();
});
