// Smoke de docs/ceniza/aventura-ui.js (CenizaAventuraUI).
// Ejecutar desde la raíz del repo: node --test scripts/ceniza-tests/aventura-ui.smoke.mjs
// Sin jsdom: el repo no tiene node_modules, así que el DOM es mínimo y solo cubre lo que usa la interfaz.
// Los scripts se cargan con vm.runInContext en un mismo contexto, como scripts clásicos del navegador:
// datos.js, mundo.js, personaje-ui.js, aventura-nucleo.js, historia.js y aventura-ui.js.
// El contexto no tiene requestAnimationFrame, así que no hay bucle de pantalla: el tiempo lo avanza avanzar().
// Las teclas se despachan con doc.dispatch("keydown", ...) y los botones con sus oyentes de clic.
// La fase 3D se prueba con un Ceniza3D falso (estado() y pausar/reanudar), así que no hace falta WebGL.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const leer = (rel) => fs.readFileSync(path.join(RAIZ, rel), "utf8");

const SIN_PRUEBA = "http://localhost/aventura";
const CON_PRUEBA = "http://localhost/aventura?prueba=1";

// Contexto de dibujo que acepta cualquier llamada y cualquier asignación. La interfaz no lee propiedades del contexto.
function contextoDeDibujo() {
  const estado = {};
  return new Proxy(estado, {
    get(objetivo, clave) {
      if (clave in objetivo) return objetivo[clave];
      if (typeof clave === "symbol") return undefined;
      return () => {};
    },
    set(objetivo, clave, valor) {
      objetivo[clave] = valor;
      return true;
    },
  });
}

// Elemento del DOM mínimo: hijos, atributos, texto, estilo, oyentes y canvas de prueba.
class Elemento {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.hijos = [];
    this.parentNode = null;
    this.atributos = {};
    this.oyentes = {};
    this.style = {};
    this.textoPropio = "";
    this.contexto = null;
    if (this.tagName === "CANVAS") {
      this.width = 300;
      this.height = 150;
    }
  }
  get firstChild() {
    return this.hijos[0] || null;
  }
  get textContent() {
    return this.textoPropio + this.hijos.map((h) => h.textContent).join("");
  }
  set textContent(t) {
    for (const h of this.hijos) h.parentNode = null;
    this.hijos = [];
    this.textoPropio = String(t);
  }
  appendChild(h) {
    if (h.parentNode) h.parentNode.removeChild(h);
    h.parentNode = this;
    this.hijos.push(h);
    return h;
  }
  removeChild(h) {
    if (!this.hijos.includes(h)) throw new Error("El nodo no es hijo de este elemento");
    this.hijos = this.hijos.filter((x) => x !== h);
    h.parentNode = null;
    return h;
  }
  setAttribute(k, v) {
    this.atributos[k] = String(v);
  }
  getAttribute(k) {
    return Object.prototype.hasOwnProperty.call(this.atributos, k) ? this.atributos[k] : null;
  }
  addEventListener(tipo, fn) {
    (this.oyentes[tipo] = this.oyentes[tipo] || []).push(fn);
  }
  removeEventListener(tipo, fn) {
    this.oyentes[tipo] = (this.oyentes[tipo] || []).filter((f) => f !== fn);
  }
  focus() {
    this.ownerDocument.activeElement = this;
  }
  // Desplazamiento hasta el elemento: se anota en el documento (doc.vistos) para comprobar qué paneles se muestran.
  scrollIntoView(opciones) {
    this.ownerDocument.vistos.push({ elemento: this, opciones });
  }
  getContext(tipo) {
    if (tipo !== "2d") return null;
    if (!this.contexto) this.contexto = contextoDeDibujo();
    return this.contexto;
  }
}

// Documento mínimo: guarda los oyentes de teclado para poder despacharlos desde la prueba.
class Documento {
  constructor() {
    this.activeElement = null;
    this.oyentes = {};
    this.vistos = [];
  }
  createElement(tag) {
    return new Elemento(tag, this);
  }
  addEventListener(tipo, fn) {
    (this.oyentes[tipo] = this.oyentes[tipo] || []).push(fn);
  }
  removeEventListener(tipo, fn) {
    this.oyentes[tipo] = (this.oyentes[tipo] || []).filter((f) => f !== fn);
  }
  dispatch(tipo, datos) {
    const e = { key: "", repeat: false, target: this.activeElement, preventDefault() {}, ...datos };
    for (const f of this.oyentes[tipo] || []) f(e);
  }
}

// Crea un contexto de navegador con los scripts de la aventura cargados en orden.
// opciones.tactil: true simula una pantalla táctil (navigator.maxTouchPoints > 0).
function cargar(url, opciones = {}) {
  const contexto = vm.createContext({
    location: { href: url },
    navigator: opciones.tactil ? { maxTouchPoints: 5 } : {},
    // Con opciones.bucle, hay requestAnimationFrame: cada petición queda en opciones.bucle.pendiente y la prueba
    // decide cuándo corre ese fotograma de pantalla (el bucle cuadro() de aventura-ui.js).
    ...(opciones.bucle ? {
      requestAnimationFrame: (fn) => { opciones.bucle.pendiente = fn; return 1; },
      cancelAnimationFrame: () => { opciones.bucle.pendiente = null; },
    } : {}),
  });
  for (const rel of [
    "docs/ceniza/datos.js",
    "docs/ceniza/mundo.js",
    "docs/ceniza/personaje-ui.js",
    "docs/ceniza/aventura-nucleo.js",
    "docs/ceniza/historia.js",
    "docs/ceniza/aventura-ui.js",
  ]) {
    vm.runInContext(leer(rel), contexto, { filename: rel });
  }
  return contexto;
}

// Monta la aventura con una partida nueva y registra cada llamada de retorno.
// Por defecto el despertar (inicio), la zona 1 y el cuadro de controles ya están vistos (si no, sus cuadros
// abren al montar). Opciones: sinInicio, sinZona1, sinControles (no marcarlos), nucleos, usos (parcial),
// armas, semilla, vida, xp (sin cambiar el nivel), historia (claves ya vistas), consumibles y ventana (objeto con addEventListener que hace
// de window: recibe el blur). registro.guardados guarda cada partida que llega a onGuardar (la copia tal como la
// recibe la página) y registro.victoria la partida de onVictoria.
function montarEn(contexto, extra = {}) {
  const doc = new Documento();
  if (extra.ventana) doc.defaultView = extra.ventana;
  const contenedor = doc.createElement("div");
  const N = contexto.CenizaAventuraNucleo;
  const D = contexto.CenizaDatos;
  let partida = N.crearPartida({ personaje: D.personajePorDefecto(), semilla: extra.semilla ?? 42 });
  if (!extra.sinInicio) partida = N.marcarHistoria(partida, "inicio");
  if (!extra.sinZona1) partida = N.marcarHistoria(partida, "zona:1");
  if (!extra.sinControles) partida = N.marcarAyuda(partida, "controles");
  if (extra.nucleos !== undefined) partida.nucleos = extra.nucleos;
  if (extra.usos) Object.assign(partida.usos, extra.usos);
  if (extra.armas) partida.armas = extra.armas.slice();
  if (extra.vida !== undefined) partida.vida = extra.vida;
  if (extra.xp !== undefined) partida.xp = extra.xp;
  for (const clave of extra.historia || []) partida = N.marcarHistoria(partida, clave);
  if (extra.consumibles) Object.assign(partida.consumibles, extra.consumibles);
  for (const j of extra.jefes || []) partida = N.registrarJefeVencido(partida, j).partida;
  const registro = { onGuardar: 0, onFase3D: 0, onVictoria: 0, onSalir: 0, guardados: [], salas: [], victoria: null };
  const control = contexto.CenizaAventuraUI.montar({
    contenedor,
    partida,
    onGuardar: (p) => {
      registro.onGuardar += 1;
      registro.guardados.push(p);
    },
    onSala: (salaId) => { registro.salas.push(salaId); },
    onFase3D: () => { registro.onFase3D += 1; },
    onVictoria: (p) => { registro.onVictoria += 1; registro.victoria = p; },
    onSalir: () => { registro.onSalir += 1; },
  });
  return { doc, contenedor, control, registro };
}

// Monta la aventura con una partida ya existente, como tras una recarga de la página.
function montarCon(contexto, partida) {
  const doc = new Documento();
  const contenedor = doc.createElement("div");
  const control = contexto.CenizaAventuraUI.montar({ contenedor, partida, onGuardar: () => {} });
  return { doc, contenedor, control };
}

// Búsqueda en el árbol del DOM mínimo.
function todos(nodo, pred, acum = []) {
  if (pred(nodo)) acum.push(nodo);
  for (const h of nodo.hijos) todos(h, pred, acum);
  return acum;
}

const porClase = (nodo, clase) => todos(nodo, (n) => n.atributos.class === clase)[0];
const botonPorEtiqueta = (nodo, etiqueta) =>
  todos(nodo, (n) => n.tagName === "BUTTON" && n.atributos["aria-label"] === etiqueta)[0];
const botonPorTexto = (nodo, texto) =>
  todos(nodo, (n) => n.tagName === "BUTTON" && n.textoPropio === texto)[0];
const pulsar = (boton) => boton.oyentes.click.forEach((f) => f({}));
const dialogoAbierto = (contenedor) => porClase(contenedor, "av-historia").style.display === "flex";

// Copia en JSON: los arrays creados dentro del contexto vm son de otro realm y deepStrictEqual no los acepta.
const plano = (x) => JSON.parse(JSON.stringify(x));

// Pulsa Continuar `veces` veces: cierra solo las líneas de un momento, sin encadenar el siguiente.
function pulsarHistoria(contenedor, veces) {
  for (let i = 0; i < veces; i++) pulsar(botonPorTexto(contenedor, "Continuar"));
}

// Pasa todas las líneas del cuadro de historia con su botón Continuar (encadena los momentos pendientes).
function cerrarHistoria(contenedor) {
  for (let i = 0; i < 20 && dialogoAbierto(contenedor); i++) pulsar(botonPorTexto(contenedor, "Continuar"));
  assert.equal(dialogoAbierto(contenedor), false, "el cuadro de historia debe cerrarse");
}

// Ceniza3D falso: start() guarda las opciones y devuelve un control con estado() leído por la prueba.
function con3DFalso(contexto) {
  const f = { sector: "S1", fase: null, terminado: false, pausas: 0, reanudas: 0, destruidos: 0, op: null };
  contexto.Ceniza3D = {
    start(op) {
      f.op = op;
      f.sector = op.sectorInicial || "S1";   // el sector de arranque es el punto de control que pide la aventura
      return {
        estado: () => ({ sector: f.sector, fase: f.fase, terminado: f.terminado }),
        pausar() { f.pausas += 1; },
        reanudar() { f.reanudas += 1; },
        destruir() { f.destruidos += 1; },
      };
    },
  };
  return f;
}

test("montar crea el canvas de 960 x 540 dentro del contenedor", () => {
  const contexto = cargar(SIN_PRUEBA);
  const { contenedor, control } = montarEn(contexto);
  const canvas = todos(contenedor, (n) => n.tagName === "CANVAS");
  assert.equal(canvas.length, 1, "debe haber exactamente un canvas");
  assert.equal(canvas[0].width, 960);
  assert.equal(canvas[0].height, 540);
  control.destruir();
});

test("CENIZA_TEST solo existe con prueba=1 en la URL y tiene los ganchos documentados", () => {
  const sinPrueba = cargar(SIN_PRUEBA);
  const a = montarEn(sinPrueba);
  assert.equal(sinPrueba.CENIZA_TEST, undefined, "sin prueba=1 no debe existir el gancho");
  a.control.destruir();

  const conPrueba = cargar(CON_PRUEBA);
  const b = montarEn(conPrueba);
  const gancho = conPrueba.CENIZA_TEST;
  assert.equal(typeof gancho, "object", "con prueba=1 debe existir el gancho");
  for (const nombre of ["estado", "avanzar", "entrarSala", "matarEnemigosDeSala", "vencerJefe", "enemigos", "secretosDisponibles", "colocar"]) {
    assert.equal(typeof gancho[nombre], "function", `falta CENIZA_TEST.${nombre}`);
  }
  b.control.destruir();
  assert.equal(conPrueba.CENIZA_TEST, undefined, "destruir debe retirar el gancho");
});

test("G6-01 (DEC-7, P1-#97): CENIZA_TEST exige el parámetro prueba exactamente igual a \"1\"", () => {
  const casos = [
    ["http://localhost/aventura?noprueba=10", false],
    ["http://localhost/aventura?prueba=10", false],
    ["http://localhost/aventura?prueba=0", false],
    ["http://localhost/aventura?x=1#prueba=1", false],
    ["http://localhost/aventura?sector=S1&prueba=1", true],
    ["http://localhost/aventura?prueba=1#ancla", true],
  ];
  // Con URLSearchParams (como en el navegador) y sin él (el contexto vm no lo trae: rama de reserva).
  for (const conParams of [true, false]) {
    for (const [url, espera] of casos) {
      const contexto = cargar(url);
      if (conParams) contexto.URLSearchParams = URLSearchParams;
      const { control } = montarEn(contexto);
      assert.equal(typeof contexto.CENIZA_TEST === "object", espera, `${url} (URLSearchParams: ${conParams})`);
      control.destruir();
    }
  }
});

test("avanzar(10) simula diez segundos de juego sin lanzar", () => {
  const contexto = cargar(CON_PRUEBA);
  const { control } = montarEn(contexto);
  const estado = contexto.CENIZA_TEST.avanzar(10);
  assert.equal(estado.tiempo, 10, "10 s de simulación a 1/60 s por fotograma");
  assert.equal(estado.sala, "Z1.1");
  assert.equal(estado.modo, "juego");
  control.destruir();
});

test("entrarSala a una sala no alcanzable devuelve error", () => {
  const contexto = cargar(CON_PRUEBA);
  const { control } = montarEn(contexto);
  const inexistente = contexto.CENIZA_TEST.entrarSala("Z9.9");
  assert.equal(inexistente.ok, false);
  assert.equal(typeof inexistente.error, "string");
  assert.ok(inexistente.error.length > 0, "el error debe explicar el motivo");
  // Z2.1 existe, pero no hay puerta desde Z1.1 hacia ella: también debe fallar.
  const lejana = contexto.CENIZA_TEST.entrarSala("Z2.1");
  assert.equal(lejana.ok, false);
  control.destruir();
});

test("onSala avisa de la sala nueva al cruzar una puerta, y no avisa si el cruce falla", () => {
  const contexto = cargar(CON_PRUEBA);
  const { control, registro } = montarEn(contexto);
  assert.equal(contexto.CENIZA_TEST.entrarSala("Z9.9").ok, false);
  assert.deepEqual(registro.salas, [], "un cruce fallido no avisa");
  assert.equal(contexto.CENIZA_TEST.entrarSala("Z1.2").ok, true);
  assert.deepEqual(registro.salas, ["Z1.2"], "avisa una vez con la sala nueva");
  control.destruir();
});

test("vencerJefe del guardian de chatarra: cuadros de caída y de entrada en 3D, y pasa a fase 3d", () => {
  const contexto = cargar(CON_PRUEBA);
  const { contenedor, control, registro } = montarEn(contexto);
  let resultado;
  assert.doesNotThrow(() => {
    resultado = contexto.CENIZA_TEST.vencerJefe("guardian-chatarra");
  });
  assert.equal(resultado.ok, true);
  assert.equal(resultado.faseActual, "3d");
  // La caída abre su cuadro antes de entrar en 3D: onFase3D todavía no se ha llamado.
  assert.equal(contexto.CENIZA_TEST.estado().modo, "historia");
  assert.equal(registro.onFase3D, 0, "onFase3D va después del cuadro de caída");
  pulsarHistoria(contenedor, 2);   // las dos líneas de la caída (alCaer y trasJefe)
  // Tras el cuadro: onFase3D una vez, y los cuadros de entrada (3d:entrada y 3d:S1) antes de Ceniza3D.
  assert.equal(registro.onFase3D, 1, "onFase3D debe llamarse una vez al entrar en 3D");
  assert.equal(contexto.CENIZA_TEST.estado().modo, "historia");
  pulsarHistoria(contenedor, 2);   // 3d:entrada y 3d:S1
  // Ceniza3D no está cargado en esta prueba: la interfaz avisa y vuelve a 2D sin fallar.
  const estado = contexto.CENIZA_TEST.estado();
  assert.equal(estado.fase, "3d");
  assert.equal(estado.modo, "juego");
  assert.ok(estado.aviso.includes("3D"), "el aviso debe explicar que la fase 3D no está cargada");
  control.destruir();
});

test("historia: el cuadro de zona sale una sola vez y no vuelve a salir", () => {
  const contexto = cargar(CON_PRUEBA);
  const { contenedor, control } = montarEn(contexto, { sinZona1: true });
  const gancho = contexto.CENIZA_TEST;
  // Al montar, la zona 1 se muestra: dos líneas y el título de la zona.
  let estado = gancho.estado();
  assert.equal(estado.modo, "historia", "el cuadro de entrada pausa la aventura");
  assert.equal(estado.dialogo.titulo, "Zona 1 · Duna tibia");
  assert.equal(estado.dialogo.total, 2, "la entrada de zona tiene dos líneas");
  assert.ok(estado.dialogo.texto.includes("traje de"), "el traje sale con su nombre en español");
  assert.ok(!estado.dialogo.texto.includes("{"), "no deben quedar marcadores sin sustituir");
  assert.equal(dialogoAbierto(contenedor), true, "el cuadro es visible");
  assert.equal(porClase(contenedor, "av-historia").getAttribute("role"), "dialog");
  cerrarHistoria(contenedor);
  estado = gancho.estado();
  assert.equal(estado.modo, "juego");
  assert.deepEqual(plano(estado.historia), ["inicio", "zona:1"], "las claves quedan guardadas");
  // Mismas zonas, otra entrada: nada de cuadros.
  gancho.entrarSala("Z1.2");
  assert.equal(gancho.estado().modo, "juego");
  control.destruir();
  // Una partida que ya tiene la clave no abre el cuadro al montar.
  const otra = montarEn(contexto, {});
  assert.equal(contexto.CENIZA_TEST.estado().modo, "juego");
  otra.control.destruir();
});

test("historia: Enter, Espacio y E pasan la línea (Enter y Espacio no pasan dos veces sobre el botón)", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control } = montarEn(contexto, { sinZona1: true });
  const gancho = contexto.CENIZA_TEST;
  assert.equal(gancho.estado().dialogo.pagina, 1);
  // Sin botón enfocado, Enter y Espacio son del cuadro.
  doc.activeElement = null;
  doc.dispatch("keydown", { key: "Enter" });
  assert.equal(gancho.estado().dialogo.pagina, 2, "Enter pasa a la segunda línea");
  doc.activeElement = null;
  doc.dispatch("keydown", { key: " " });
  assert.equal(gancho.estado().modo, "juego", "Espacio cierra la última línea");
  assert.equal(dialogoAbierto(contenedor), false);
  // Con el botón Continuar enfocado, Enter lo activa el navegador (clic): el teclado no suma otro paso.
  const ctx2 = cargar(CON_PRUEBA);
  const otra = montarEn(ctx2, { sinZona1: true });
  const boton = botonPorTexto(otra.contenedor, "Continuar");
  otra.doc.dispatch("keydown", { key: "Enter", target: boton });
  assert.equal(ctx2.CENIZA_TEST.estado().dialogo.pagina, 1, "Enter sobre el botón lo deja al clic");
  pulsar(boton);
  assert.equal(ctx2.CENIZA_TEST.estado().dialogo.pagina, 2, "el clic pasa una sola línea");
  otra.doc.dispatch("keydown", { key: "e" });
  assert.equal(ctx2.CENIZA_TEST.estado().modo, "juego", "E cierra el cuadro desde el botón");
  control.destruir();
  otra.control.destruir();
});

test("armas bloqueadas: teclas 1 a 4 sin compra no cambian el arma; el HUD marca las bloqueadas", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  assert.deepEqual(plano(gancho.estado().armas), ["hoja"], "solo la hoja al empezar");
  doc.dispatch("keydown", { key: "2" });
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().arma, "hoja", "el arco sin comprar no se equipa");
  assert.ok(gancho.estado().aviso.includes("bloqueada"), "el aviso explica el bloqueo");
  doc.dispatch("keydown", { key: "4" });
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().arma, "hoja");
  doc.dispatch("keydown", { key: "3" });
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().arma, "hoja", "el martillo sin comprar tampoco se equipa");
  doc.dispatch("keydown", { key: "1" });
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().arma, "hoja", "la tecla 1 deja la hoja, que es la única desbloqueada");
  // El HUD se actualiza en cada fotograma de pantalla: aquí se fuerza con un fotograma de dibujo (cuadro).
  const botonArco = botonPorTexto(contenedor, "2 Arco · bloqueado");
  assert.ok(botonArco, "el botón del arco aparece como bloqueado");
  assert.equal(botonArco.disabled, true, "el botón del arco está deshabilitado");
  control.destruir();
});

test("compra en la fogata: descuenta núcleos consolidados, guarda y desbloquea el arma", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control, registro } = montarEn(contexto, { nucleos: 150 });
  const gancho = contexto.CENIZA_TEST;
  // E junto a la fogata de Z1.1: primero el cuadro de su momento (fogata:1), luego el panel.
  doc.dispatch("keydown", { key: "e" });
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().modo, "historia", "la primera fogata abre su cuadro");
  assert.equal(gancho.estado().dialogo.titulo, "Fogata · Duna tibia");
  cerrarHistoria(contenedor);
  assert.equal(gancho.estado().modo, "fogata", "tras el cuadro se abre el panel");
  // Arco: 100 núcleos, con 150 consolidados se puede comprar.
  const comprar = botonPorEtiqueta(contenedor, "Arco: Comprar");
  assert.ok(comprar, "el botón de compra del arco existe");
  assert.equal(comprar.disabled, false);
  const guardadosAntes = registro.onGuardar;
  pulsar(comprar);
  const estado = gancho.estado();
  assert.ok(estado.armas.includes("arco"), "el arco queda comprado");
  assert.equal(estado.nucleos, 50, "se descuentan 100 núcleos");
  assert.ok(registro.onGuardar > guardadosAntes, "la compra guarda la partida");
  assert.equal(botonPorEtiqueta(contenedor, "Arco: Comprada").disabled, true);
  assert.equal(botonPorEtiqueta(contenedor, "Martillo: Faltan núcleos").disabled, true, "220 > 50");
  // Cerrar la fogata y equipar el arco con su tecla.
  pulsar(botonPorEtiqueta(contenedor, "Cerrar la fogata"));
  assert.equal(gancho.estado().modo, "juego");
  doc.dispatch("keydown", { key: "2" });
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().arma, "arco", "con el arco comprado, la tecla 2 lo equipa");
  control.destruir();
});

test("la maestría sube con los usos: 30 por nivel, máximo 3", () => {
  const contexto = cargar(CON_PRUEBA);
  const { control } = montarEn(contexto, { usos: { arco: 30, martillo: 90, lanza: 500 } });
  const m = contexto.CENIZA_TEST.estado().maestria;
  assert.equal(m.arco, 1, "30 usos dan maestría 1");
  assert.equal(m.martillo, 3, "90 usos dan maestría 3");
  assert.equal(m.lanza, 3, "el tope es 3");
  assert.equal(m.hoja, 0, "sin usos, maestría 0");
  control.destruir();
});

test("un secreto se recoge una vez: da su recompensa y deja de aparecer", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, control, registro } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  // Z1.3 tiene el secreto de pieza (mundo.js) en (560, 250).
  assert.equal(gancho.entrarSala("Z1.2").ok, true);
  assert.equal(gancho.entrarSala("Z1.3").ok, true);
  assert.ok(gancho.secretosDisponibles().includes("Z1.3"), "el secreto de Z1.3 está disponible");
  gancho.colocar(560, 250);
  doc.dispatch("keydown", { key: "e" });
  gancho.avanzar(1 / 60);
  const estado = gancho.estado();
  assert.match(estado.aviso, /^Secreto: pieza común de accesorio [12]\.$/, "el aviso anuncia la pieza y su ranura");
  assert.deepEqual(plano(estado.secretos), ["Z1.3"]);
  assert.ok(!gancho.secretosDisponibles().includes("Z1.3"), "ya no aparece como disponible");
  // Otra vez con E: no se repite.
  doc.dispatch("keydown", { key: "e" });
  gancho.avanzar(1 / 60);
  assert.deepEqual(plano(gancho.estado().secretos), ["Z1.3"], "no se repite");
  assert.ok(registro.onGuardar >= 1, "el secreto se guarda");
  control.destruir();
});

test("enemigos() y secretosDisponibles() responden (solo lectura)", () => {
  const contexto = cargar(CON_PRUEBA);
  const { control } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  const vivos = gancho.enemigos();
  assert.ok(Array.isArray(vivos), "enemigos() devuelve una lista");
  assert.equal(vivos.length, 2, "Z1.1 tiene dos areneros");
  for (const e of vivos) {
    assert.equal(e.tipo, "arenero");
    assert.equal(typeof e.x, "number");
    assert.equal(typeof e.y, "number");
    assert.equal(typeof e.vida, "number");
  }
  vivos.push({ tipo: "falso" });
  assert.equal(gancho.enemigos().length, 2, "la lista devuelta es una copia");
  assert.deepEqual(plano(gancho.secretosDisponibles()), ["Z1.3", "Z2.2", "Z3.1", "Z4.2"], "los cuatro secretos del mundo");
  control.destruir();
});

test("fase 3D: cuadros de sector y del Coloso al cambiar, con pausa y reanudación; la victoria abre el final", () => {
  const contexto = cargar(CON_PRUEBA);
  const f = con3DFalso(contexto);
  const { contenedor, control, registro } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  gancho.vencerJefe("guardian-chatarra");
  cerrarHistoria(contenedor);   // caída
  cerrarHistoria(contenedor);   // entrada y S1
  assert.equal(gancho.estado().modo, "tres_d", "la fase 3D está activa");
  assert.ok(f.op, "Ceniza3D.start recibió sus opciones");
  assert.equal(f.op.sectorInicial, "S1", "el arranque va al punto de control (S1 en una partida nueva)");
  assert.equal(f.op.semilla, 42, "semilla de la partida + muertes (0)");
  // Cambio a S2 en mitad de la fase: se pausa, sale el cuadro y al cerrar se reanuda.
  f.sector = "S2";
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().modo, "historia");
  assert.equal(f.pausas, 1, "la fase 3D se pausa mientras hay cuadro");
  assert.equal(gancho.estado().dialogo.titulo, "Fase 3D · " + "Taller de drones");
  cerrarHistoria(contenedor);
  assert.equal(f.reanudas, 1, "al cerrar, la fase 3D se reanuda");
  assert.equal(gancho.estado().modo, "tres_d");
  // Sin cambio de sector, ningún cuadro nuevo.
  gancho.avanzar(1);
  assert.equal(gancho.estado().modo, "tres_d");
  // Coloso: fase 1 (Ojo expuesto) y fase 2 (Brazos).
  f.sector = "COLOSO";
  f.fase = 1;
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().dialogo.titulo, "Fase 3D · Coloso final: Ojo expuesto");
  cerrarHistoria(contenedor);
  f.fase = 2;
  gancho.avanzar(1 / 60);
  assert.ok(gancho.estado().dialogo.titulo.includes("Brazos"), "la fase 2 del Coloso se llama Brazos");
  cerrarHistoria(contenedor);
  // Victoria: la caída del Coloso se ve 4,5 s (D17) y después el final sale antes de cerrar la fase 3D y de avisar a
  // la página.
  f.op.onVictoria({ resultado: "victoria" });
  assert.equal(gancho.estado().modo, "tres_d", "la fase 3D sigue a la vista al caer el Coloso");
  gancho.avanzar(4.4);
  assert.equal(gancho.estado().modo, "tres_d");
  assert.equal(f.destruidos, 0, "la fase 3D sigue montada durante la espera");
  gancho.avanzar(0.2);
  assert.equal(gancho.estado().modo, "historia", "el final abre su cuadro");
  assert.equal(gancho.estado().dialogo.total, 3, "dos líneas del final y la pregunta");
  assert.equal(registro.onVictoria, 0, "onVictoria va después del cuadro");
  cerrarHistoria(contenedor);
  assert.equal(f.destruidos, 1, "al cerrar el final se destruye la fase 3D");
  assert.equal(registro.onVictoria, 1, "onVictoria se llama una vez");
  assert.equal(gancho.estado().modo, "victoria");
  control.destruir();
});

test("botón Arma táctil: salta las armas bloqueadas", () => {
  const contexto = cargar(CON_PRUEBA, { tactil: true });
  const { contenedor, control } = montarEn(contexto, { armas: ["hoja", "martillo"] });
  const gancho = contexto.CENIZA_TEST;
  const cambiar = botonPorEtiqueta(contenedor, "Cambiar de arma");
  assert.ok(cambiar, "en pantalla táctil aparece el botón Arma");
  pulsar(cambiar);
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().arma, "martillo", "el arco (bloqueado) se salta");
  pulsar(cambiar);
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().arma, "hoja", "vuelve a la hoja");
  control.destruir();
});

test("un enemigo vencido con la hoja cuenta usos de la hoja (arma del último golpe)", () => {
  const contexto = cargar(CON_PRUEBA);
  // 29 usos de la hoja: el siguiente enemigo vencido con ella sube la maestría a 1 (umbral 30).
  const { doc, control } = montarEn(contexto, { usos: { hoja: 29 } });
  const gancho = contexto.CENIZA_TEST;
  assert.equal(gancho.estado().maestria.hoja, 0);
  const vivosAntes = gancho.enemigos().length;
  gancho.colocar(400, 440);
  for (let i = 0; i < 12 && gancho.enemigos().length === vivosAntes; i++) {
    doc.dispatch("keydown", { key: "j" });
    gancho.avanzar(0.3);
  }
  assert.equal(gancho.enemigos().length, vivosAntes - 1, "la hoja vence al arenero");
  assert.equal(gancho.estado().maestria.hoja, 1, "la muerte cuenta un uso de la hoja");
  control.destruir();
});

test("guardado: cada guardado lleva sala = última fogata (guardarProgreso); la partida en memoria sigue en su sala", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, control, registro } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  assert.equal(gancho.entrarSala("Z1.2").ok, true);
  assert.equal(gancho.entrarSala("Z1.3").ok, true);
  // El secreto de Z1.3 se guarda desde Z1.3, pero la fogata encendida es la de Z1.1.
  gancho.colocar(560, 250);
  doc.dispatch("keydown", { key: "e" });
  gancho.avanzar(1 / 60);
  assert.deepEqual(plano(gancho.estado().secretos), ["Z1.3"], "el secreto queda recogido");
  const guardado = plano(registro.guardados[registro.guardados.length - 1]);
  assert.equal(guardado.sala, "Z1.1", "el guardado va a la última fogata, no a Z1.3");
  assert.equal(guardado.ultimaFogata, "Z1.1");
  assert.deepEqual(guardado.secretos, ["Z1.3"], "el guardado ya incluye el secreto");
  assert.equal(gancho.estado().sala, "Z1.3", "la partida en memoria no cambia de sala");
  control.destruir();
});

test("recarga: tras cuadros de historia en otra sala, la partida vuelve a la última fogata con historia y secretos marcados", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control, registro } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  gancho.entrarSala("Z1.2");
  gancho.entrarSala("Z1.3");
  gancho.colocar(560, 250);
  doc.dispatch("keydown", { key: "e" });
  gancho.avanzar(1 / 60);
  gancho.entrarSala("Z1.JEFE");          // cuadro del jefe antes del combate (jefe:guardian-duna)
  cerrarHistoria(contenedor);
  gancho.vencerJefe("guardian-duna");    // cuadro de la caída (jefe:guardian-duna:caida)
  cerrarHistoria(contenedor);
  const ultimo = plano(registro.guardados[registro.guardados.length - 1]);
  assert.equal(ultimo.sala, "Z1.1", "el último guardado apunta a la fogata");
  control.destruir();

  // Recarga de la página con ese guardado.
  const recarga = cargar(CON_PRUEBA);
  const otra = montarCon(recarga, ultimo);
  const estado = recarga.CENIZA_TEST.estado();
  assert.equal(estado.sala, "Z1.1", "vuelve a la última fogata, no a Z1.JEFE");
  assert.equal(estado.jugador.x, 96, "de pie junto a la fogata");
  assert.equal(estado.modo, "juego", "no repite cuadros ya vistos");
  for (const clave of ["inicio", "zona:1", "jefe:guardian-duna", "jefe:guardian-duna:caida"]) {
    assert.ok(estado.historia.includes(clave), `la historia guarda ${clave}`);
  }
  assert.deepEqual(estado.secretos, ["Z1.3"], "el secreto sigue marcado");
  assert.deepEqual(estado.jefesVencidos, ["guardian-duna"], "el jefe sigue vencido");
  otra.control.destruir();
});

test("inicio: una partida nueva abre el despertar antes de moverse, lo marca con su guardado y no lo repite", () => {
  const contexto = cargar(CON_PRUEBA);
  const { contenedor, control, registro } = montarEn(contexto, { sinInicio: true });
  const gancho = contexto.CENIZA_TEST;
  let estado = gancho.estado();
  assert.equal(estado.modo, "historia", "el despertar pausa la aventura al empezar");
  assert.equal(estado.dialogo.titulo, "Acto I · Despertar");
  assert.equal(estado.dialogo.total, 3, "el despertar tiene tres líneas");
  assert.ok(estado.dialogo.texto.includes("«viajero»"), "sin nombre escrito, {nombre} sale como viajero");
  const x = estado.jugador.x;
  gancho.avanzar(1);
  assert.equal(gancho.estado().jugador.x, x, "con el cuadro abierto el viajero no se mueve");
  cerrarHistoria(contenedor);
  estado = gancho.estado();
  assert.equal(estado.modo, "juego", "al cerrar, la aventura sigue");
  assert.ok(estado.historia.includes("inicio"), "la clave queda marcada");
  const guardado = plano(registro.guardados[registro.guardados.length - 1]);
  assert.ok(guardado.historia.includes("inicio"), "el guardado incluye el despertar");
  assert.equal(guardado.sala, "Z1.1");
  control.destruir();
  // Una partida que ya tiene el despertar no lo vuelve a mostrar.
  const ctx2 = cargar(CON_PRUEBA);
  const otra = montarCon(ctx2, guardado);
  assert.equal(ctx2.CENIZA_TEST.estado().modo, "juego", "el despertar visto no se repite");
  otra.control.destruir();
});

test("muerte: al volver a la fogata sale su cuadro (fogata:morir) y el viajero recupera la vida", () => {
  const contexto = cargar(CON_PRUEBA);
  // Con una sola vida, el contacto con el arenero del suelo de Z1.1 deja al viajero caído. Antes se espera a que
  // pase la invulnerabilidad de entrada (0,5 s, AV-14) y se coloca al viajero sobre el arenero.
  const { contenedor, control } = montarEn(contexto, { vida: 1 });
  const gancho = contexto.CENIZA_TEST;
  gancho.avanzar(0.6);
  gancho.colocar(gancho.enemigos().find((e) => e.y === 440).x, 440);
  for (let i = 0; i < 60 && !gancho.estado().muerto; i++) gancho.avanzar(0.1);
  assert.equal(gancho.estado().muerto, true, "el contacto con el arenero mata al viajero");
  // Pantalla de caída (1,5 s) y vuelta a la última fogata: el cuadro sale al volver.
  gancho.avanzar(2);
  let estado = gancho.estado();
  assert.equal(estado.modo, "historia", "al volver sale el cuadro de la fogata");
  assert.equal(estado.dialogo.titulo, "Fogata · De vuelta");
  assert.equal(estado.sala, "Z1.1", "vuelve a la fogata encendida");
  cerrarHistoria(contenedor);
  estado = gancho.estado();
  assert.equal(estado.muerto, false);
  assert.equal(estado.vida, estado.vidaMax, "vuelve con la vida al máximo");
  assert.ok(estado.historia.includes("fogata:morir"), "el cuadro queda marcado");
  control.destruir();
});

test("fogata: encender una fogata en otra zona guarda esa sala; el guardado al entrar en la zona va a la fogata anterior", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control, registro } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  // Ruta: Z1.1 (fogata) → Z1.2 → Z1.3 → Z1.JEFE (vencer al guardián) → Z2.1 (fogata de la zona 2).
  gancho.entrarSala("Z1.2");
  gancho.entrarSala("Z1.3");
  gancho.entrarSala("Z1.JEFE");
  cerrarHistoria(contenedor);
  gancho.vencerJefe("guardian-duna");
  cerrarHistoria(contenedor);
  assert.equal(gancho.entrarSala("Z2.1").ok, true, "la puerta se abre con el jefe vencido");
  cerrarHistoria(contenedor);   // cuadro de la zona 2
  const alEntrar = plano(registro.guardados.find((g) => g.historia.includes("zona:2")));
  assert.equal(alEntrar.sala, "Z1.1", "el guardado de la entrada en Z2 apunta a la fogata de Z1");
  // Junto a la fogata de Z2.1: E la enciende (AV-05: guarda ya con la sala real) y abre su cuadro (fogata:2) y
  // luego el panel.
  gancho.colocar(96, 440);
  doc.dispatch("keydown", { key: "e" });
  gancho.avanzar(1 / 60);
  const alPulsarE = plano(registro.guardados.find((g) => g.ultimaFogata === "Z2.1"));
  assert.equal(alPulsarE.sala, "Z2.1", "E enciende la fogata y guarda en ella, sin pasar por Descansar");
  assert.equal(gancho.estado().dialogo.titulo, "Fogata · Ciudad de cristal");
  cerrarHistoria(contenedor);
  assert.equal(gancho.estado().modo, "fogata");
  pulsar(botonPorEtiqueta(contenedor, "Descansar y guardar en la fogata"));
  const encendido = plano(registro.guardados[registro.guardados.length - 1]);
  assert.equal(encendido.sala, "Z2.1", "encender la fogata guarda la sala real");
  assert.equal(encendido.ultimaFogata, "Z2.1");
  assert.equal(gancho.estado().sala, "Z2.1");
  control.destruir();
});

test("fogata: la pista de E dice «encender» en una fogata apagada y «descansar» en la ya encendida", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control } = montarEn(contexto);
  const g = contexto.CENIZA_TEST;
  for (const s of ["Z1.2", "Z1.3", "Z1.JEFE"]) g.entrarSala(s);
  cerrarHistoria(contenedor);
  g.vencerJefe("guardian-duna");
  cerrarHistoria(contenedor);
  assert.equal(g.entrarSala("Z2.1").ok, true);
  cerrarHistoria(contenedor);
  g.matarEnemigosDeSala();
  g.colocar(96, 440);
  g.avanzar(1 / 60);
  assert.equal(porClase(contenedor, "av-solo-lector").textContent, "E: encender fogata", "Z2.1 aún no encendida");
  doc.dispatch("keydown", { key: "e" });
  g.avanzar(1 / 60);
  cerrarHistoria(contenedor);
  assert.equal(g.estado().modo, "fogata");
  doc.dispatch("keydown", { key: "Escape", code: "Escape" });
  g.avanzar(1 / 60);
  assert.equal(g.estado().modo, "juego");
  g.avanzar(1 / 60);
  assert.equal(porClase(contenedor, "av-solo-lector").textContent, "E: descansar", "Z2.1 ya encendida");
  control.destruir();
});

// CA-03 con el juego real (docs 7.5). Cada fotograma se pulsa J y se avanza 1/60 s. Un ataque se reconoce
// porque el cooldown del viajero (cooldownArma) salta hacia arriba: el valor tras un ataque es el nuevo cooldown.
const FOTOGRAMAS_DE_PRUEBA = 600; // 10 s a 60 Hz
function fotogramasDeAtaque(gancho, doc, tecla) {
  const ataques = [];
  let previo = gancho.cooldownArma();
  for (let f = 0; f < FOTOGRAMAS_DE_PRUEBA; f++) {
    doc.dispatch("keydown", { key: tecla });
    gancho.avanzar(1 / 60);
    const ahora = gancho.cooldownArma();
    if (ahora > previo) ataques.push(f);
    previo = ahora;
  }
  return ataques;
}

test("CA-03 con el juego real a 60 Hz: el arco nunca supera el 95 % de la hoja con maestría 0 a 3", () => {
  const cuadros = { hoja: [], arco: [] };
  for (let m = 0; m <= 3; m++) {
    const contexto = cargar(CON_PRUEBA);
    const D = contexto.CenizaDatos;
    const { doc, control } = montarEn(contexto, { armas: ["hoja", "arco"], usos: { hoja: 30 * m, arco: 30 * m }, vida: 1e6 });
    const gancho = contexto.CENIZA_TEST;
    assert.equal(gancho.estado().maestria.hoja, m, `maestría de la hoja ${m}`);
    // Hoja: los golpes de la combinación, de tres en tres. Ciclo medido entre el primero y el último completo.
    const ataquesHoja = fotogramasDeAtaque(gancho, doc, "j");
    const k = Math.floor((ataquesHoja.length - 1) / 3);
    assert.ok(k >= 3, "se miden al menos tres ciclos de la hoja");
    const cicloHoja = (ataquesHoja[3 * k] - ataquesHoja[0]) / k;
    // Arco: el espaciado medio entre ráfagas.
    doc.dispatch("keydown", { key: "2" });
    gancho.avanzar(1 / 60);
    assert.equal(gancho.estado().arma, "arco", "el arco está equipado");
    const ataquesArco = fotogramasDeAtaque(gancho, doc, "j");
    assert.ok(ataquesArco.length >= 10, "se miden al menos diez ráfagas del arco");
    const espaciadoArco = (ataquesArco[ataquesArco.length - 1] - ataquesArco[0]) / (ataquesArco.length - 1);
    assert.equal(cicloHoja, 56, `ciclo de la hoja a 60 Hz, maestría ${m}`);
    assert.equal(espaciadoArco, [10, 18, 26, 26][m], `espaciado de la ráfaga a 60 Hz, maestría ${m}`);
    const d = plano(D.danoHoja(m));
    const dpsHoja = (d.golpes.reduce((s, x) => s + x, 0) + d.onda) / (cicloHoja / 60);
    const dpsArco = (D.MULTIDISPARO_ARCO[m] * D.danoPorGolpe("arco", m)) / (espaciadoArco / 60);
    const porcentaje = (100 * dpsArco) / dpsHoja;
    cuadros.hoja.push(Math.round(dpsHoja * 100) / 100);
    cuadros.arco.push(Math.round(dpsArco * 100) / 100);
    assert.ok(porcentaje <= 95, `maestría ${m}: el arco llega al ${porcentaje.toFixed(2)} % de la hoja`);
    assert.equal(gancho.estado().maestria.arco, m, `maestría del arco ${m}`);
    control.destruir();
  }
  assert.deepEqual(cuadros.hoja, [67.5, 72.86, 81.43, 87.86], "DPS de la hoja a 60 Hz (docs 7.5)");
  // DEC-4: con maestría 0 el arco pasa de 38,57 (57 %) a 54,0 (80 % de la hoja a 60 Hz).
  assert.deepEqual(cuadros.arco, [54, 66.67, 76.15, 83.08], "DPS del arco a 60 Hz (docs 7.5)");
});

// Escape y P con un cuadro de sector abierto en la fase 3D. shooter3d.js escucha Escape y P en window y alterna
// su pausa (y reanuda si estaba pausada). Aquí ese oyente se simula: recibe la tecla solo si la capa 2D no la
// detuvo con stopPropagation, que es lo que hace el documento real al bajar desde el elemento hasta window.
test("fase 3D: Escape y P con un cuadro de sector abierto no reanudan la fase 3D; al cerrar el cuadro sí", () => {
  const contexto = cargar(CON_PRUEBA);
  const f = { sector: "S1", fase: null, terminado: false, pausado: false, reanudas: 0, alternadasPorTecla: 0 };
  contexto.Ceniza3D = {
    start() {
      return {
        estado: () => ({ sector: f.sector, fase: f.fase, terminado: f.terminado }),
        pausar() { f.pausado = true; },
        reanudar() { f.pausado = false; f.reanudas += 1; },
        destruir() {},
      };
    },
  };
  const { doc, contenedor, control } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  // Documento con su oyente de window (shooter3d): el mismo orden de llamadas que el navegador.
  doc.dispatch = (tipo, datos) => {
    let detenida = false;
    const e = { key: "", repeat: false, target: doc.activeElement, preventDefault() {}, stopPropagation() { detenida = true; }, ...datos };
    for (const fn of doc.oyentes[tipo] || []) fn(e);
    const esPausa = e.code === "Escape" || e.code === "KeyP";
    if (tipo === "keydown" && esPausa && !detenida && !e.repeat) {
      f.alternadasPorTecla += 1;
      if (f.pausado) { f.pausado = false; f.reanudas += 1; } else f.pausado = true;
    }
  };
  gancho.vencerJefe("guardian-chatarra");
  cerrarHistoria(contenedor);   // caída
  cerrarHistoria(contenedor);   // entrada y S1
  assert.equal(gancho.estado().modo, "tres_d");
  // Cambio a S2: la fase 3D se pausa con el cuadro abierto.
  f.sector = "S2";
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().modo, "historia");
  assert.equal(f.pausado, true, "la fase 3D está pausada mientras hay cuadro");
  for (const tecla of [{ key: "Escape", code: "Escape" }, { key: "p", code: "KeyP" }]) {
    doc.dispatch("keydown", tecla);
    gancho.avanzar(1 / 60);
    assert.equal(gancho.estado().modo, "historia", `${tecla.key}: el cuadro sigue abierto`);
    assert.equal(f.pausado, true, `${tecla.key}: la fase 3D sigue pausada`);
  }
  assert.equal(f.alternadasPorTecla, 0, "con el cuadro abierto, Escape y P no llegan a la fase 3D");
  assert.equal(f.reanudas, 0, "ninguna reanudación antes de cerrar el cuadro");
  cerrarHistoria(contenedor);
  assert.equal(f.reanudas, 1, "al cerrar el cuadro, la fase 3D se reanuda una vez");
  assert.equal(f.pausado, false);
  assert.equal(gancho.estado().modo, "tres_d");
  // Sin cuadro, Escape sigue pausando la fase 3D como antes.
  doc.dispatch("keydown", { key: "Escape", code: "Escape" });
  gancho.avanzar(1 / 60);
  assert.equal(f.pausado, true, "Escape en la fase 3D pausa");
  assert.equal(f.alternadasPorTecla, 1);
  assert.equal(gancho.estado().modo, "tres_d", "la capa 2D sigue en la fase 3D");
  control.destruir();
});

// ----------------------------------------------------------------- ayudas: cuadro de controles y pistas
const leyendaAbierta = (contenedor) => porClase(contenedor, "av-historia av-leyenda").style.display === "flex";
const textosDe = (nodo, tag) => todos(nodo, (n) => n.tagName === tag).map((n) => n.textContent);
const botonEntendido = (contenedor) => botonPorEtiqueta(contenedor, "Entendido: cerrar los controles");
const panelPausaAbierto = (contenedor) =>
  todos(contenedor, (n) => n.atributos["aria-label"] === "Pausa")[0].style.display === "block";

test("controles: una partida nueva abre el cuadro al empezar y no mueve al viajero; una guardada con la ayuda vista no", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control, registro } = montarEn(contexto, { sinControles: true });
  const gancho = contexto.CENIZA_TEST;
  assert.equal(gancho.estado().modo, "ayuda", "la partida nueva abre el cuadro de controles");
  assert.equal(leyendaAbierta(contenedor), true, "el cuadro es visible");
  const x = gancho.estado().jugador.x;
  gancho.avanzar(1);
  assert.equal(gancho.estado().jugador.x, x, "con el cuadro abierto el viajero no se mueve");
  // Enter fuera de un botón lo cierra; el cierre marca «controles» y guarda la partida.
  doc.activeElement = contenedor;
  doc.dispatch("keydown", { key: "Enter" });
  assert.equal(gancho.estado().modo, "juego", "al cerrar, la aventura sigue");
  assert.ok(gancho.estado().ayudas.includes("controles"), "la ayuda queda vista");
  const guardado = plano(registro.guardados[registro.guardados.length - 1]);
  assert.ok(guardado.ayudas.includes("controles"), "el guardado lleva la ayuda vista");
  control.destruir();
  // Recarga con esa partida: el cuadro no vuelve a salir.
  const ctx2 = cargar(CON_PRUEBA);
  const otra = montarCon(ctx2, guardado);
  assert.equal(ctx2.CENIZA_TEST.estado().modo, "juego", "la ayuda vista no se repite");
  assert.equal(leyendaAbierta(otra.contenedor), false);
  otra.control.destruir();
});

test("controles: Enter, Espacio y Escape cierran el cuadro fuera de un botón; P no lo cierra ni pausa; Entendido cierra", () => {
  for (const tecla of [{ key: "Enter" }, { key: " " }, { key: "Escape" }]) {
    const contexto = cargar(CON_PRUEBA);
    const { doc, contenedor, control } = montarEn(contexto, { sinControles: true });
    assert.equal(contexto.CENIZA_TEST.estado().modo, "ayuda");
    doc.activeElement = contenedor;   // foco fuera de un botón: la tecla es la del cuadro
    doc.dispatch("keydown", tecla);
    assert.equal(contexto.CENIZA_TEST.estado().modo, "juego", `${tecla.key} cierra el cuadro`);
    assert.equal(leyendaAbierta(contenedor), false, `${tecla.key}: el cuadro se oculta`);
    control.destruir();
  }
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control } = montarEn(contexto, { sinControles: true });
  doc.activeElement = contenedor;
  doc.dispatch("keydown", { key: "p", code: "KeyP" });
  assert.equal(contexto.CENIZA_TEST.estado().modo, "ayuda", "P no cierra el cuadro");
  assert.equal(panelPausaAbierto(contenedor), false, "P no abre la pausa");
  // El botón Entendido cierra por clic (con el foco en el botón, Enter y Espacio llegan así).
  pulsar(botonEntendido(contenedor));
  assert.equal(contexto.CENIZA_TEST.estado().modo, "juego", "Entendido cierra el cuadro");
  assert.equal(contexto.CENIZA_TEST.estado().ayudas.includes("controles"), true);
  control.destruir();
});

test("controles: «Controles» en el menú de pausa reabre el cuadro; al cerrarlo vuelve a la pausa", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  doc.dispatch("keydown", { key: "Escape", code: "Escape" });
  assert.equal(gancho.estado().modo, "pausa");
  assert.equal(panelPausaAbierto(contenedor), true, "la pausa está abierta");
  pulsar(botonPorTexto(contenedor, "Controles"));
  assert.equal(gancho.estado().modo, "ayuda", "Controles abre la leyenda");
  assert.equal(leyendaAbierta(contenedor), true);
  assert.equal(panelPausaAbierto(contenedor), false, "la pausa se oculta mientras hay leyenda");
  pulsar(botonEntendido(contenedor));
  assert.equal(gancho.estado().modo, "pausa", "al cerrar, vuelve a la pausa");
  assert.equal(panelPausaAbierto(contenedor), true, "la pausa vuelve a verse");
  // Escape cierra la leyenda abierta desde la pausa: vuelve a la pausa, no reanuda la partida.
  pulsar(botonPorTexto(contenedor, "Controles"));
  doc.dispatch("keydown", { key: "Escape", code: "Escape" });
  assert.equal(gancho.estado().modo, "pausa", "Escape cierra el cuadro y se queda en la pausa");
  control.destruir();
});

test("controles en táctil: la leyenda usa los nombres de los botones táctiles", () => {
  const contexto = cargar(CON_PRUEBA, { tactil: true });
  const { contenedor, control } = montarEn(contexto, { sinControles: true });
  const nombres = textosDe(contenedor, "DT");
  for (const nombre of ["Izquierda y Derecha", "Saltar", "Atacar", "Esquivar", "Arma", "E", "Curar", "Bomba", "||"]) {
    assert.ok(nombres.includes(nombre), `falta el botón «${nombre}» en la leyenda`);
  }
  assert.ok(!nombres.includes("A / D o flechas"), "en táctil no se listan las teclas");
  assert.ok(todos(contenedor, (n) => n.atributos.class === "av-leyenda-nota")[0].textContent.includes("Toca Entendido"));
  control.destruir();
});

test("pistas: llegar a la fogata avisa una sola vez, se guarda y no cuenta el aparecer junto a ella", () => {
  const contexto = cargar(CON_PRUEBA);
  const { control, registro } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  gancho.matarEnemigosDeSala();   // sin enemigos ni cofre cerca: solo puede salir la pista de la fogata
  gancho.colocar(700, 440);
  gancho.avanzar(0.1);
  assert.equal(gancho.estado().pista, "", "lejos de la fogata no hay pista");
  gancho.colocar(96, 440);        // la fogata de Z1.1 está en x 96
  gancho.avanzar(0.1);
  assert.equal(gancho.estado().pista, "E enciende la fogata: guarda. Descansar cura y hace volver a los enemigos.");
  assert.ok(gancho.estado().ayudas.includes("fogata"), "la pista queda marcada");
  const guardado = plano(registro.guardados[registro.guardados.length - 1]);
  assert.ok(guardado.ayudas.includes("fogata"), "el guardado lleva la pista vista");
  gancho.avanzar(7);
  assert.equal(gancho.estado().pista, "", "la pista sale del HUD tras su tiempo");
  gancho.colocar(700, 440);
  gancho.avanzar(0.1);
  gancho.colocar(96, 440);
  gancho.avanzar(0.1);
  assert.equal(gancho.estado().pista, "", "la pista de la fogata sale una sola vez");
  control.destruir();
});

test("pistas: cerca del cofre sale «E abre el cofre», una vez; el enemigo a la vez espera su turno", () => {
  const contexto = cargar(CON_PRUEBA);
  const { control } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  // Cofre de Z1.1 en x 330; el enemigo del suelo (x 450) también queda a menos de 200 px.
  gancho.colocar(300, 440);
  gancho.avanzar(0.1);
  assert.equal(gancho.estado().pista, "E abre el cofre.", "el cofre va primero");
  assert.equal(gancho.estado().ayudas.includes("ataque"), false, "la pista del enemigo espera su turno");
  gancho.avanzar(7);
  assert.equal(gancho.estado().pista, "", "la pista del cofre sale del HUD");
  gancho.colocar(300, 440);
  gancho.avanzar(0.1);
  assert.equal(gancho.estado().pista, "", "el cofre no vuelve a avisar");
  assert.equal(gancho.estado().ayudas.includes("cofre"), true);
  control.destruir();
});

test("pistas: un enemigo cerca avisa de J con teclado y del botón Atacar en táctil", () => {
  for (const [tactil, esperado] of [
    [false, "J ataca con el arma activa."],
    [true, "Botón Atacar: ataca con el arma activa."],
  ]) {
    const contexto = cargar(CON_PRUEBA, { tactil });
    const { control } = montarEn(contexto);
    const gancho = contexto.CENIZA_TEST;
    // Sobre la plataforma de x 560 a 760, junto al enemigo de x 620; el cofre (x 330) y el enemigo del suelo quedan lejos.
    gancho.colocar(640, 280);
    gancho.avanzar(0.1);
    assert.equal(gancho.estado().pista, esperado, `pista de ataque (táctil: ${tactil})`);
    control.destruir();
  }
});

test("pistas: solo salen en la primera zona", () => {
  const contexto = cargar(CON_PRUEBA);
  const { contenedor, control } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  gancho.matarEnemigosDeSala();
  for (const sala of ["Z1.2", "Z1.3", "Z1.JEFE"]) gancho.entrarSala(sala);
  cerrarHistoria(contenedor);     // antes del combate con el guardián de duna
  gancho.vencerJefe("guardian-duna");
  cerrarHistoria(contenedor);     // caída del guardián
  gancho.entrarSala("Z2.1");
  cerrarHistoria(contenedor);     // entrada en la zona 2
  assert.equal(gancho.estado().zona, 2);
  gancho.colocar(700, 440);
  gancho.avanzar(0.1);
  gancho.colocar(96, 440);        // fogata de Z2.1
  gancho.avanzar(0.1);
  assert.equal(gancho.estado().pista, "", "en la zona 2 no hay pistas");
  assert.equal(gancho.estado().ayudas.includes("fogata"), false, "la pista de la zona 1 no se marca aquí");
  control.destruir();
});

test("armas bloqueadas: el aviso dice dónde y cuánto cuesta desbloquear el arma", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, control } = montarEn(contexto);
  const gancho = contexto.CENIZA_TEST;
  doc.dispatch("keydown", { key: "2", code: "Digit2" });
  gancho.avanzar(1 / 60);
  const aviso = gancho.estado().aviso;
  assert.ok(aviso.includes("Se compra en una fogata"), `aviso: ${aviso}`);
  assert.ok(aviso.includes("100 núcleos"), `aviso: ${aviso}`);
  control.destruir();
});

test("ayudas: una partida antigua sin el campo carga (valor por defecto) y un campo no válido se rechaza", () => {
  const contexto = cargar(CON_PRUEBA);
  const N = contexto.CenizaAventuraNucleo;
  let p = N.crearPartida({ personaje: contexto.CenizaDatos.personajePorDefecto(), semilla: 42 });
  p = N.marcarHistoria(N.marcarHistoria(p, "inicio"), "zona:1");
  p = N.marcarAyuda(p, "fogata");
  const texto = N.serializar(p);
  // Guardado de antes de las ayudas: sin el campo, carga con [] y el cuadro de controles sale una vez.
  const antiguo = JSON.parse(texto);
  delete antiguo.partida.ayudas;
  const r = N.deserializar(JSON.stringify(antiguo));
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(plano(r.partida.ayudas), []);
  const ui = montarCon(contexto, r.partida);
  assert.equal(contexto.CENIZA_TEST.estado().modo, "ayuda", "la partida antigua no vio los controles");
  ui.control.destruir();
  // Campos no válidos: un id desconocido, uno repetido, o no ser una lista.
  for (const malo of [["basura"], ["controles", "controles"], "fogata", [7]]) {
    const o = JSON.parse(texto);
    o.partida.ayudas = malo;
    const m = N.deserializar(JSON.stringify(o));
    assert.equal(m.ok, false, "ayudas no válidas: " + JSON.stringify(malo));
    assert.match(m.error, /ayudas/);
  }
  assert.throws(() => N.marcarAyuda(p, "inventada"), (e) => e.name === "RangeError", "un id desconocido no se marca");
});

// Cadencia del arco en el bucle de pantalla real (cuadro() de aventura-ui.js): con la J pulsada en cada fotograma,
// los fotogramas entre dos flechas son los que cuenta restarFotograma para la maestría de la partida (docs 7.5).
// La maestría se fija con los usos del arco (un nivel por cada 30 usos, decisión D9 del núcleo).
// La prueba «CA-03 con el juego real a 60 Hz» mide lo mismo con avanzar(); esta es la única que pasa por el
// acumulador de cuadro(), con el que el juego convierte el tiempo de pantalla en pasos.
test("cadencia del arco en el bucle de pantalla: fotogramas entre flechas para maestría 0 a 3 (CA-03)", () => {
  // Un poco más que 1/60 s (16,7 ms): cada fotograma da exactamente un paso de simulación, sin depender del
  // redondeo de coma flotante del acumulador (con 1000/60 algún fotograma daba dos pasos).
  const CUADRO_MS = 16.7;
  for (let m = 0; m <= 3; m++) {
    const bucle = {};
    const contexto = cargar(CON_PRUEBA, { bucle });
    const D = contexto.CenizaDatos;
    // Fotogramas que tarda en llegar a cero un cooldown: la misma cuenta que tickTimers (restarFotograma a 1/60 s).
    const fotogramasHastaCero = (cooldown) => {
      let restante = cooldown;
      let n = 0;
      do {
        restante = D.restarFotograma(restante, 1 / 60);
        n++;
      } while (restante > 0);
      return n;
    };
    const { doc } = montarEn(contexto, { armas: ["hoja", "arco"], usos: { arco: m * 30 } });
    const gancho = contexto.CENIZA_TEST;
    assert.equal(gancho.estado().arma, "hoja", "la partida empieza con la hoja");
    doc.dispatch("keydown", { key: "2" });
    const disparos = [];
    for (let k = 0; k < 4000 && disparos.length < 4; k++) {
      doc.dispatch("keydown", { key: "j" });
      const antes = gancho.cooldownArma();
      bucle.pendiente(k * CUADRO_MS);
      if (gancho.cooldownArma() > antes) disparos.push(k);
    }
    assert.equal(gancho.estado().arma, "arco", `maestría ${m}: el arco está en la mano`);
    assert.equal(disparos.length, 4, `maestría ${m}: cuatro flechas en el bucle`);
    const intervalos = disparos.slice(1).map((k, i) => k - disparos[i]);
    const esperado = fotogramasHastaCero(D.cooldownArco(m));
    assert.deepEqual(intervalos, [esperado, esperado, esperado], `maestría ${m}: fotogramas entre flechas`);
    assert.equal(esperado, [10, 18, 26, 26][m], `maestría ${m}: el cooldown del arco a 60 Hz de docs 7.5`);
  }
});

// ----------------------------------------------------------------- G4: núcleo, reglas y guardado de la 2D

// Segundos que la fase 3D sigue a la vista tras la caída o la victoria (FISICA.finalVistaT, D17).
const FINAL_VISTA_T = 4.5;

// Cuadros ya vistos para que la fase 3D arranque sin diálogos (así se cuentan los guardados uno a uno).
const HISTORIA_3D = ["jefe:guardian-chatarra:caida", "3d:entrada", "3d:S1", "3d:S2", "3d:S3", "fogata:1", "fogata:morir"];

// Desde la fogata de Z1.1: E la enciende y abre el panel; «Volver a la fase 3D» arranca la fase 3D otra vez.
function volverA3d(doc, contenedor, gancho) {
  gancho.colocar(96, 440);
  doc.dispatch("keydown", { key: "e" });
  gancho.avanzar(1 / 60);
  assert.equal(gancho.estado().modo, "fogata", "la fogata está abierta");
  pulsar(botonPorEtiqueta(contenedor, "Volver a la fase 3D"));
  assert.equal(gancho.estado().modo, "tres_d", "vuelve a la fase 3D");
}

test("partida reabierta en la fase 3D: aviso fijo con dónde está «Volver a la fase 3D»; uno nuevo no", () => {
  const contexto = cargar(CON_PRUEBA);
  con3DFalso(contexto);
  const { control } = montarEn(contexto, { jefes: ["guardian-chatarra"], historia: HISTORIA_3D });
  const g = contexto.CENIZA_TEST;
  assert.equal(g.estado().fase, "3d");
  assert.equal(g.estado().modo, "juego", "se reabre en 2D, en la última fogata");
  assert.match(g.estado().aviso, /sigue en la fase 3D/);
  assert.match(g.estado().aviso, /Volver a la fase 3D/);
  g.avanzar(10);
  assert.match(g.estado().aviso, /sigue en la fase 3D/, "el aviso sigue a los 10 s");
  control.destruir && control.destruir();
  // Una partida en la fase 2D no muestra ese aviso.
  const otro = cargar(CON_PRUEBA);
  montarEn(otro);
  assert.doesNotMatch(otro.CENIZA_TEST.estado().aviso, /fase 3D/);
});

test("cambio de sector y caída entre dos sondeos de vigilar3d: el sector superado cuenta (punto de control y XP)", () => {
  for (const fin of ["caida", "salida"]) {
    const contexto = cargar(CON_PRUEBA);
    const f = con3DFalso(contexto);
    const { control } = montarEn(contexto, { historia: HISTORIA_3D });
    const g = contexto.CENIZA_TEST;
    g.vencerJefe("guardian-chatarra");
    assert.equal(g.estado().modo, "tres_d");
    const xp0 = g.estado().xp;
    for (let i = 0; i < 16; i++) f.op.onXP(5, "dron");   // 80 de XP en S1
    // S1 -> S2 y el intento termina en S2 en el mismo fotograma: vigilar3d no llega a ver el cambio.
    f.sector = "S2";
    if (fin === "caida") {
      f.op.onCaida({ resultado: "caida", sector: "S2", tiempo: 40 });
      g.avanzar(FINAL_VISTA_T);
    } else {
      f.op.onSalir({ resultado: "salida", sector: "S2", tiempo: 40 });
    }
    assert.equal(g.estado().sector3d, "S2", fin + ": el punto de control pasa a S2");
    assert.equal(g.estado().xp, xp0 + 80, fin + ": la XP de S1 se cobra");
    assert.deepEqual(plano(g.estado().sectores3d), ["S1"]);
    control.destruir();
  }
});

test("G4-02/03/05/12: punto de control 3D, XP de sector solo al superarlo (caer y salir valen igual) y autoguardados", () => {
  const contexto = cargar(CON_PRUEBA);
  const f = con3DFalso(contexto);
  const { doc, contenedor, control, registro } = montarEn(contexto, { historia: HISTORIA_3D });
  const g = contexto.CENIZA_TEST;
  const antes = registro.onGuardar;
  g.vencerJefe("guardian-chatarra");
  assert.equal(g.estado().modo, "tres_d");
  assert.equal(registro.onGuardar - antes, 2, "un guardado al vencer al jefe (con su cuadro ya visto) y otro al entrar en 3D");
  const trasJefe = plano(registro.guardados[antes]);
  assert.ok(trasJefe.jefesVencidos.includes("guardian-chatarra"), "el autoguardado del jefe lo incluye");
  // AV-10: el cofre del jefe X se abre solo al vencerlo, con su recompensa en el aviso y en el guardado.
  assert.ok(trasJefe.cofresAbiertos.includes("Z4.JEFE#0"), "el cofre de Z4.JEFE queda abierto");
  assert.ok(trasJefe.inventario.length >= 1, "su pieza está en el inventario");
  // Los núcleos del cofre se consolidan ya (se entra en la 3D sin cruzar puerta): una caída en la 3D no los borra.
  const nucleosCofre = g.estado().nucleos;
  assert.ok(nucleosCofre > 0, "el cofre del jefe X da núcleos");
  assert.equal(g.estado().nucleosSala, 0, "sin núcleos por consolidar al entrar en la 3D");
  assert.equal(trasJefe.nucleosSala, 0, "el autoguardado del jefe ya los lleva consolidados");
  assert.equal(trasJefe.nucleos, nucleosCofre);
  const xp0 = g.estado().xp;
  assert.equal(f.op.sectorInicial, "S1");
  assert.equal(f.op.semilla, 42);
  assert.match(f.op.avisoCaida, /XP del sector a medias se pierde/, "el panel «Has caído» avisa de la XP que no se conserva");
  // a) S1 a medias y caída: la XP del sector no se cobra (antes subía 90 en cada intento: FL-10).
  for (let i = 0; i < 18; i++) f.op.onXP(5, "dron");
  assert.equal(g.estado().xp, xp0, "la XP 3D espera al final del sector");
  f.op.onCaida({ resultado: "caida", tiempo: 30 });
  g.avanzar(FINAL_VISTA_T);   // la caída se ve 4,5 s antes de volver a la fogata (D17)
  assert.equal(g.estado().modo, "juego");
  assert.equal(g.estado().xp, xp0, "caer en S1 no cobra la XP de S1");
  assert.equal(g.estado().nucleos, nucleosCofre, "caer en la 3D no borra los núcleos del cofre del jefe X");
  // b) Reentrada en S1 con otra disposición (semilla + muertes). Salir vale lo mismo que caer (AV-13) y guarda.
  volverA3d(doc, contenedor, g);
  assert.equal(f.op.sectorInicial, "S1");
  assert.equal(f.op.semilla, 43, "semilla de la partida + 1 muerte (BAL-11)");
  for (let i = 0; i < 18; i++) f.op.onXP(5, "dron");
  const g1 = registro.onGuardar;
  f.op.onSalir({ resultado: "salida", tiempo: 20 });
  assert.equal(g.estado().modo, "pausa");
  assert.equal(g.estado().xp, xp0, "salir en S1 tampoco cobra la XP");
  assert.equal(registro.onGuardar - g1, 1, "salir guarda");
  control.reanudar();
  // c) Superar S1: se cobra una vez, el punto de control pasa a S2 y se guarda (un guardado por sector).
  volverA3d(doc, contenedor, g);
  assert.equal(f.op.semilla, 43, "salir no cuenta como muerte");
  for (let i = 0; i < 18; i++) f.op.onXP(5, "dron");
  const g2 = registro.onGuardar;
  f.sector = "S2";
  g.avanzar(1 / 60);
  assert.equal(g.estado().xp, xp0 + 90, "S1 se cobra al superarlo");
  assert.equal(g.estado().sector3d, "S2");
  assert.deepEqual(plano(g.estado().sectores3d), ["S1"]);
  assert.equal(registro.onGuardar - g2, 1, "un guardado al cambiar de sector");
  assert.equal(plano(registro.guardados[registro.guardados.length - 1]).sector3d, "S2");
  // d) S2 a medias y caída: la reentrada empieza en S2.
  f.op.onXP(10, "elite");
  f.op.onCaida({ resultado: "caida", tiempo: 15 });
  g.avanzar(FINAL_VISTA_T);
  assert.equal(g.estado().xp, xp0 + 90);
  volverA3d(doc, contenedor, g);
  assert.equal(f.op.sectorInicial, "S2", "punto de control en S2");
  assert.equal(f.op.semilla, 44);
  // e) Pasar a S3 y caer: «Volver a la fase 3D» arranca en S3 (con las armas previas, que entrega Ceniza3D).
  f.op.onXP(10, "elite");
  f.sector = "S3";
  g.avanzar(1 / 60);
  assert.equal(g.estado().xp, xp0 + 100);
  f.op.onCaida({ resultado: "caida", tiempo: 12 });
  g.avanzar(FINAL_VISTA_T);
  volverA3d(doc, contenedor, g);
  assert.equal(f.op.sectorInicial, "S3", "tras pasar a S3 y caer, se vuelve a S3");
  assert.equal(f.op.semilla, 45);
  control.destruir();
});

test("G4-04: tiempoJugado suma la 2D y todos los intentos 3D (caída incluida); la victoria lo entrega a la página", () => {
  const contexto = cargar(CON_PRUEBA);
  const f = con3DFalso(contexto);
  const { doc, contenedor, control, registro } = montarEn(contexto, { historia: HISTORIA_3D.concat(["final"]) });
  const g = contexto.CENIZA_TEST;
  g.avanzar(10);
  g.vencerJefe("guardian-chatarra");
  f.op.onCaida({ resultado: "caida", tiempo: 50.5 });
  g.avanzar(FINAL_VISTA_T);
  // El guardado de la vuelta a la fogata ya lleva la 2D y el intento 3D caído.
  const trasCaer = plano(registro.guardados[registro.guardados.length - 1]);
  assert.equal(trasCaer.tiempoJugado, Math.floor(g.estado().tiempo + 50.5 + 1e-6), "la caída 3D cuenta en el guardado");
  g.avanzar(5);
  volverA3d(doc, contenedor, g);
  f.sector = "COLOSO";
  f.op.onVictoria({ resultado: "victoria", tiempo: 70.25 });
  g.avanzar(FINAL_VISTA_T);
  assert.equal(registro.onVictoria, 1);
  const ganada = plano(registro.victoria);
  const total = g.estado().tiempo + 50.5 + 70.25;
  assert.equal(ganada.tiempoJugado, Math.floor(total + 1e-6), `2D ${g.estado().tiempo} s + 3D 120,75 s`);
  assert.equal(ganada.faseActual, "victoria");
  assert.equal(ganada.colosoVencido, true, "la victoria deja rastro (DEC-3)");
  control.destruir();
});

test("G4-08 búfer de salto: W pulsada 1 a 7 fotogramas antes de aterrizar salta al aterrizar; 9 antes, no", () => {
  // Monta, deja al viajero en el suelo de Z1.1 sin enemigos y salta. Devuelve el gancho tras el primer salto.
  const saltar = () => {
    const contexto = cargar(CON_PRUEBA);
    const { doc, control } = montarEn(contexto);
    const g = contexto.CENIZA_TEST;
    g.matarEnemigosDeSala();
    g.colocar(700, 440);
    g.avanzar(2 / 60);
    assert.equal(g.estado().jugador.enSuelo, true);
    doc.dispatch("keydown", { key: "w" });
    return { g, doc, control };
  };
  // Referencia: fotogramas hasta volver a pisar.
  const ref = saltar();
  let L = 0;
  do {
    ref.g.avanzar(1 / 60);
    L++;
  } while (!ref.g.estado().jugador.enSuelo && L < 120);
  ref.control.destruir();
  assert.ok(L > 30 && L < 60, `el salto dura ${L} fotogramas`);
  const saltaAlAterrizar = (n) => {
    const { g, doc, control } = saltar();
    for (let p = 1; p <= L + 1; p++) {
      if (p === L - n + 1) doc.dispatch("keydown", { key: "w" });
      g.avanzar(1 / 60);
    }
    const y = g.estado().jugador.y;
    control.destruir();
    return y < 440;
  };
  for (let n = 1; n <= 7; n++) assert.equal(saltaAlAterrizar(n), true, `W ${n} fotogramas antes de aterrizar`);
  assert.equal(saltaAlAterrizar(9), false, "W 9 fotogramas (0,15 s) antes: el búfer de 0,12 s ya caducó");
});

test("G4-08 coyote: W hasta 6 fotogramas (0,10 s) después de dejar una plataforma salta; 7 después, no", () => {
  const prueba = (k) => {
    const contexto = cargar(CON_PRUEBA);
    const { doc, control } = montarEn(contexto);
    const g = contexto.CENIZA_TEST;
    g.matarEnemigosDeSala();
    g.colocar(330, 360);   // plataforma de Z1.1 de x 180 a 340, y 360
    g.avanzar(2 / 60);
    assert.equal(g.estado().jugador.y, 360);
    doc.dispatch("keydown", { key: "d" });
    for (let i = 0; i < 60 && g.estado().jugador.enSuelo; i++) g.avanzar(1 / 60);
    assert.equal(g.estado().jugador.enSuelo, false, "deja de pisar la plataforma andando");
    for (let i = 1; i < k; i++) g.avanzar(1 / 60);
    const yAntes = g.estado().jugador.y;
    doc.dispatch("keydown", { key: "w" });
    g.avanzar(1 / 60);
    const sube = g.estado().jugador.y < yAntes;
    control.destruir();
    return sube;
  };
  assert.equal(prueba(1), true, "W en el primer fotograma en el aire");
  assert.equal(prueba(5), true, "W 5 fotogramas después");
  assert.equal(prueba(6), true, "W 6 fotogramas (0,10 s) después: el coyote dura 6 fotogramas");
  assert.equal(prueba(7), false, "W 7 fotogramas después: el coyote de 0,10 s caducó");
});

test("G4-08 búfer de ataque: J a 0,1 s del fin del enfriamiento ataca al terminar; a 0,2 s, no", () => {
  const prueba = (esperaFotogramas) => {
    const contexto = cargar(CON_PRUEBA);
    const { doc, control } = montarEn(contexto);
    const g = contexto.CENIZA_TEST;
    g.matarEnemigosDeSala();
    g.colocar(700, 440);
    g.avanzar(2 / 60);
    doc.dispatch("keydown", { key: "j" });
    g.avanzar(1 / 60);
    assert.equal(g.cooldownArma(), 0.25, "primer golpe de la hoja");
    for (let i = 0; i < esperaFotogramas; i++) g.avanzar(1 / 60);
    doc.dispatch("keydown", { key: "j" });
    let ataques = 0;
    let previo = g.cooldownArma();
    for (let i = 0; i < 20; i++) {
      g.avanzar(1 / 60);
      if (g.cooldownArma() > previo) ataques++;
      previo = g.cooldownArma();
    }
    control.destruir();
    return ataques;
  };
  assert.equal(prueba(9), 1, "J con 0,1 s de enfriamiento por delante: el golpe sale al terminar");
  assert.equal(prueba(3), 0, "J con 0,2 s por delante: el búfer de 0,15 s caduca antes");
});

test("G4-09 doble KO (B16, «enemigo primero»): el jefe cuenta (150 XP, puerta) y el viajero cae después", () => {
  const contexto = cargar(CON_PRUEBA);
  const { contenedor, control } = montarEn(contexto);
  const g = contexto.CENIZA_TEST;
  for (const s of ["Z1.2", "Z1.3", "Z1.JEFE"]) g.entrarSala(s);
  cerrarHistoria(contenedor);
  const v = g.estado().jugador;
  const jefe = g.enemigos().find((e) => e.tipo === "guardian-duna");
  const xpAntes = g.estado().xp;
  assert.equal(g.preparar({
    jefeVida: 1,
    vulnerable: true,
    proyectil: { origen: "enemigo", tipo: "bola", x: v.x, y: v.y - 30, vx: 0, vy: 0, ancho: 14, alto: 14, dano: 9999, vida: 3 },
  }), true);
  g.preparar({ proyectil: { origen: "jugador", tipo: "flecha", x: jefe.x, y: jefe.y - 30, vx: 0, vy: 0, ancho: 20, alto: 3, dano: 50, vida: 3, arma: "arco" } });
  g.avanzar(1 / 60);
  let e = g.estado();
  assert.deepEqual(plano(e.jefesVencidos), ["guardian-duna"], "la muerte del jefe se aplica antes que el daño");
  assert.equal(e.xp, xpAntes + 150, "se cobran los 150 XP del jefe");
  assert.equal(e.muerto, true, "el viajero cae después");
  assert.equal(e.modo, "muerte");
  g.avanzar(2);
  e = g.estado();
  assert.equal(e.dialogo.titulo, "Jefe · " + contexto.CenizaHistoria.nombres.jefes["guardian-duna"], "el cuadro de la caída del jefe sale al volver");
  cerrarHistoria(contenedor);
  e = g.estado();
  assert.equal(e.sala, "Z1.1");
  assert.deepEqual(plano(e.jefesVencidos), ["guardian-duna"], "el jefe sigue vencido tras la caída");
  assert.equal(e.xp, xpAntes + 150);
  control.destruir();
});

test("G4-11 (AV-02): el cofre de jefe con el jefe vivo no se abre, se ve sellado y la pista lo dice", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control } = montarEn(contexto);
  const g = contexto.CENIZA_TEST;
  for (const s of ["Z1.2", "Z1.3", "Z1.JEFE"]) g.entrarSala(s);
  cerrarHistoria(contenedor);
  g.colocar(780, 440);   // cofre de jefe de Z1.JEFE
  g.avanzar(1 / 60);
  assert.equal(porClase(contenedor, "av-solo-lector").textContent, "Sellado: vence al jefe");
  doc.dispatch("keydown", { key: "e" });
  g.avanzar(1 / 60);
  assert.equal(g.estado().cofresAbiertos, 0, "con el jefe vivo no se abre");
  assert.match(g.estado().aviso, /Vence al jefe/);
  assert.notEqual(g.estado().modo, "cofre");
  g.vencerJefe("guardian-duna");
  cerrarHistoria(contenedor);
  g.colocar(780, 440);
  doc.dispatch("keydown", { key: "e" });
  g.avanzar(1 / 60);
  assert.equal(g.estado().cofresAbiertos, 1, "con el jefe vencido, sí");
  control.destruir();
});

test("G4-13 (AV-05): E en la fogata consolida los núcleos de la sala y la recarga aparece en ella sin descansar", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control, registro } = montarEn(contexto, { historia: ["fogata:1"] });
  const g = contexto.CENIZA_TEST;
  g.colocar(330, 440);   // cofre de Z1.1: sus núcleos quedan sin consolidar
  doc.dispatch("keydown", { key: "e" });
  g.avanzar(1);
  const sinConsolidar = g.estado().nucleosSala;
  assert.ok(sinConsolidar > 0, "el cofre da núcleos de la sala");
  g.colocar(96, 440);
  doc.dispatch("keydown", { key: "e" });
  g.avanzar(1 / 60);
  assert.equal(g.estado().modo, "fogata");
  assert.equal(g.estado().nucleosSala, 0, "E consolida los núcleos");
  assert.equal(g.estado().nucleos, sinConsolidar);
  pulsar(botonPorEtiqueta(contenedor, "Cerrar la fogata"));
  const ultimo = plano(registro.guardados[registro.guardados.length - 1]);
  assert.equal(ultimo.nucleos, sinConsolidar, "el guardado ya lleva los núcleos consolidados");
  control.destruir();
});

test("G4-15 (B07): las ondas del martillo nacen a la altura del viajero y no bajan de su plataforma", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, control } = montarEn(contexto, { armas: ["hoja", "martillo"] });
  const g = contexto.CENIZA_TEST;
  doc.dispatch("keydown", { key: "3" });
  g.colocar(330, 360);   // plataforma de x 180 a 340; el arenero del suelo patrulla a la derecha (x 450)
  g.avanzar(2 / 60);
  assert.equal(g.estado().arma, "martillo");
  assert.equal(g.estado().jugador.y, 360);
  const delSuelo = () => g.enemigos().find((e) => e.y === 440);
  const vidaAntes = delSuelo().vida;
  doc.dispatch("keydown", { key: "j" });
  for (let i = 0; i < 90; i++) g.avanzar(1 / 60);
  assert.ok(delSuelo(), "el enemigo del suelo sigue vivo");
  assert.equal(delSuelo().vida, vidaAntes, "la onda no baja de la plataforma al suelo");
  control.destruir();

  // A su altura: sobre la plataforma alta (x 560 a 760, y 280), la onda alcanza al arenero de esa plataforma,
  // fuera del radio del golpe (84 px). Con la onda en el suelo (antes) pasaba por debajo.
  const ctx2 = cargar(CON_PRUEBA);
  const m2 = montarEn(ctx2, { armas: ["hoja", "martillo"] });
  const g2 = ctx2.CENIZA_TEST;
  m2.doc.dispatch("keydown", { key: "3" });
  g2.avanzar(0.6);
  const arriba = () => g2.enemigos().find((e) => e.y === 280);
  // Se espera a que el arenero patrulle hacia el extremo derecho y el viajero se pone en el izquierdo.
  for (let i = 0; i < 600 && arriba().x < 700; i++) g2.avanzar(1 / 60);
  const x = 565;
  g2.colocar(x, 280);
  g2.avanzar(2 / 60);
  assert.ok(Math.abs(arriba().x - x) > 84 + 17, "fuera del radio del golpe de área");
  const vida2 = arriba().vida;
  m2.doc.dispatch("keydown", { key: "j" });
  for (let i = 0; i < 30; i++) g2.avanzar(1 / 60);
  assert.ok(!arriba() || arriba().vida < vida2, "la onda daña al enemigo de la misma plataforma");
  m2.control.destruir();

  // Solo sobre su superficie: desde la plataforma de Z1.JEFE (x 200 a 340, y 340), la onda acaba en el borde y no
  // alcanza al Guardián de duna (130 px de alto, en el suelo en x 480), aunque a esa altura lo tocaría.
  const ctx3 = cargar(CON_PRUEBA);
  const m3 = montarEn(ctx3, { armas: ["hoja", "martillo"] });
  const g3 = ctx3.CENIZA_TEST;
  for (const sala of ["Z1.2", "Z1.3", "Z1.JEFE"]) g3.entrarSala(sala);
  cerrarHistoria(m3.contenedor);
  m3.doc.dispatch("keydown", { key: "3" });
  g3.colocar(330, 340);
  g3.avanzar(2 / 60);
  const jefe = () => g3.enemigos().find((e) => e.tipo === "guardian-duna");
  const vidaJefe = jefe().vida;
  m3.doc.dispatch("keydown", { key: "j" });
  for (let i = 0; i < 40; i++) g3.avanzar(1 / 60);
  assert.equal(jefe().vida, vidaJefe, "la onda no sigue más allá del borde de la plataforma");
  m3.control.destruir();
});

test("DEC-4: un golpe de martillo junto a un jefe hace golpe + una onda (34 + 12), no las dos ondas", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control } = montarEn(contexto, { armas: ["hoja", "martillo"] });
  const g = contexto.CENIZA_TEST;
  for (const s of ["Z1.2", "Z1.3", "Z1.JEFE"]) g.entrarSala(s);
  cerrarHistoria(contenedor);
  doc.dispatch("keydown", { key: "3" });
  g.colocar(450, 440);   // pegado al Guardián de duna (x 480, 110 px de ancho): las dos ondas nacen sobre él
  g.avanzar(2 / 60);
  const vida = () => g.enemigos().find((e) => e.tipo === "guardian-duna").vida;
  const antes = vida();
  doc.dispatch("keydown", { key: "j" });
  g.avanzar(0.3);
  const D = contexto.CenizaDatos;
  assert.equal(antes - vida(), D.danoPorGolpe("martillo", 0) + D.ARMAS.martillo.danoOnda, "golpe de área + una onda");
  control.destruir();
});

test("G4-16 (B08): el salto del Forjador cae donde está el viajero, que lo recibe aunque esté en una plataforma", () => {
  const contexto = cargar(CON_PRUEBA);
  const { contenedor, control } = montarEn(contexto, { vida: 100 });
  const g = contexto.CENIZA_TEST;
  for (const jefe of ["guardian-duna", "centinela-cristal"]) {
    g.vencerJefe(jefe);
    cerrarHistoria(contenedor);
  }
  for (const s of ["Z1.2", "Z1.3", "Z1.JEFE", "Z2.1", "Z2.2", "Z2.3", "Z2.JEFE", "Z3.1", "Z3.2", "Z3.3", "Z3.JEFE"]) {
    assert.equal(g.entrarSala(s).ok, true, s);
    if (dialogoAbierto(contenedor)) cerrarHistoria(contenedor);
  }
  const forjador = () => g.enemigos().find((e) => e.tipo === "forjador");
  assert.equal(forjador().x, 480);
  g.colocar(260, 330);   // plataforma de x 200 a 360, a 220 px del Forjador (fuera del radio de 150 del salto)
  const vidaAntes = g.estado().vida;
  const xs = new Set();
  for (let i = 0; i < 8 * 60; i++) {
    g.avanzar(1 / 60);
    xs.add(Math.round(forjador().x));
  }
  assert.ok(xs.size > 1, "el Forjador se desplaza (antes siempre en x 480)");
  assert.ok(Math.abs(forjador().x - 260) < 60, `cae junto al viajero (x ${forjador().x})`);
  assert.ok(g.estado().vida < vidaAntes, "el salto alcanza al viajero en la plataforma");
  control.destruir();
});

test("G4-17 (AV-11): la caída del martillo usa su arma aunque se pulse otra en el aire", () => {
  // Caída sobre el Guardián de duna: el daño no cambia al pulsar 2 (arco en maestría 3) en el aire.
  const caida = (cambiar) => {
    const contexto = cargar(CON_PRUEBA);
    const { doc, contenedor, control } = montarEn(contexto, { armas: ["hoja", "arco", "martillo"], usos: { arco: 90 } });
    const g = contexto.CENIZA_TEST;
    for (const s of ["Z1.2", "Z1.3", "Z1.JEFE"]) g.entrarSala(s);
    cerrarHistoria(contenedor);
    doc.dispatch("keydown", { key: "3" });
    g.colocar(400, 440);
    g.avanzar(2 / 60);
    const vidaJefe = () => g.enemigos().find((e) => e.tipo === "guardian-duna").vida;
    const antes = vidaJefe();
    doc.dispatch("keydown", { key: "w" });
    g.avanzar(15 / 60);
    doc.dispatch("keydown", { key: "j" });
    g.avanzar(1 / 60);   // empieza la caída
    if (cambiar) doc.dispatch("keydown", { key: "2" });
    const armas = [];
    for (let i = 0; i < 40; i++) {
      g.avanzar(1 / 60);
      armas.push(g.estado().arma);
    }
    const r = { dano: antes - vidaJefe(), armaAlFinal: g.estado().arma, armas };
    control.destruir();
    return r;
  };
  const sin = caida(false);
  const con = caida(true);
  assert.ok(sin.dano > 0, "la caída golpea al jefe");
  assert.equal(con.dano, sin.dano, `con el cambio en el aire el daño es el del martillo (${sin.dano}), no el del arco en maestría 3`);
  assert.equal(con.armas[0], "martillo", "durante la caída no se cambia de arma");
  assert.equal(con.armaAlFinal, "arco", "el cambio se aplica al aterrizar");

  // La muerte por la caída cuenta para el martillo (ultimoGolpePor), no para el arma pulsada en el aire.
  const contexto = cargar(CON_PRUEBA);
  const { doc, control } = montarEn(contexto, { armas: ["hoja", "arco", "martillo"], usos: { arco: 90 } });
  const g = contexto.CENIZA_TEST;
  g.avanzar(0.6);
  doc.dispatch("keydown", { key: "3" });
  const arenero = g.enemigos().find((e) => e.y === 440);
  g.colocar(arenero.x, 440);
  g.avanzar(1 / 60);
  doc.dispatch("keydown", { key: "w" });
  g.avanzar(12 / 60);
  doc.dispatch("keydown", { key: "j" });
  g.avanzar(1 / 60);
  doc.dispatch("keydown", { key: "2" });
  g.avanzar(1);
  const usos = plano(g.estado().usos);
  assert.equal(usos.martillo, 1, "la muerte cuenta para el martillo");
  assert.equal(usos.arco, 90, "y no para el arco");
  control.destruir();
});

test("G4-18 (AV-14): al entrar en una sala hay 0,5 s de invulnerabilidad", () => {
  const contexto = cargar(CON_PRUEBA);
  const { control } = montarEn(contexto);
  const g = contexto.CENIZA_TEST;
  g.avanzar(0.6);
  // El arenero del suelo de Z1.1 se lleva junto a la puerta derecha (el viajero vuelve de Z1.2 en x 904).
  const indice = g.enemigos().findIndex((e) => e.y === 440);
  assert.equal(g.preparar({ enemigo: { indice, x: 904 } }), true);
  g.entrarSala("Z1.2");
  g.entrarSala("Z1.1");
  assert.equal(g.estado().jugador.x, 904);
  const vida = g.estado().vida;
  assert.equal(g.estado().jugador.invulnerable, true);
  g.avanzar(0.45);
  assert.equal(g.estado().vida, vida, "0 de daño en los primeros 0,5 s");
  g.avanzar(0.1);
  assert.equal(g.estado().jugador.invulnerable, false, "la invulnerabilidad termina");
  control.destruir();
});

test("G4-19 (AV-15): cada cofre tiene su tirada: el mismo botín en cualquier orden y tras recargar", () => {
  // Orden 1: el cofre de Z1.1 primero.
  const c1 = cargar(CON_PRUEBA);
  const a = montarEn(c1);
  a.doc.dispatch("keydown", { key: "e" });   // nada al alcance todavía
  c1.CENIZA_TEST.colocar(330, 440);
  a.doc.dispatch("keydown", { key: "e" });
  c1.CENIZA_TEST.avanzar(1 / 60);
  const primero = c1.CENIZA_TEST.estado().aviso;
  assert.match(primero, /^Cofre: /);
  a.control.destruir();
  // Orden 2: antes el cofre de Z1.2; se recarga desde el guardado y después se abre el de Z1.1.
  const c2 = cargar(CON_PRUEBA);
  const b = montarEn(c2);
  const g = c2.CENIZA_TEST;
  g.entrarSala("Z1.2");
  g.colocar(760, 440);
  b.doc.dispatch("keydown", { key: "e" });
  g.avanzar(1);
  assert.equal(g.estado().cofresAbiertos, 1, "cofre de Z1.2 abierto");
  g.entrarSala("Z1.1");
  g.colocar(96, 440);
  b.doc.dispatch("keydown", { key: "e" });   // E en la fogata: guarda con el cofre de Z1.2 abierto
  g.avanzar(1 / 60);
  if (dialogoAbierto(b.contenedor)) cerrarHistoria(b.contenedor);
  pulsar(botonPorEtiqueta(b.contenedor, "Cerrar la fogata"));
  const guardado = plano(b.registro.guardados[b.registro.guardados.length - 1]);
  b.control.destruir();
  const c3 = cargar(CON_PRUEBA);
  const otra = montarCon(c3, guardado);
  c3.CENIZA_TEST.avanzar(0.6);
  c3.CENIZA_TEST.colocar(330, 440);
  otra.doc.dispatch("keydown", { key: "e" });
  c3.CENIZA_TEST.avanzar(1 / 60);
  assert.equal(c3.CENIZA_TEST.estado().aviso, primero, "el cofre de Z1.1 da lo mismo abierto después y tras recargar");
  otra.control.destruir();
  // Orden 3: Z1.2 y luego Z1.1 en la misma sesión (sin recargar): mismo botín para Z1.1.
  const c4 = cargar(CON_PRUEBA);
  const d = montarEn(c4);
  const g4 = c4.CENIZA_TEST;
  g4.entrarSala("Z1.2");
  g4.colocar(760, 440);
  d.doc.dispatch("keydown", { key: "e" });
  g4.avanzar(1);
  g4.entrarSala("Z1.1");
  g4.avanzar(0.6);
  g4.colocar(330, 440);
  d.doc.dispatch("keydown", { key: "e" });
  g4.avanzar(1 / 60);
  assert.equal(g4.estado().aviso, primero, "el orden de apertura dentro de la sesión no cambia el botín");
  d.control.destruir();
});

test("G4-20 (B13): perder el foco en el cofre o en la caída pausa al volver a juego", () => {
  const ventana = { oyentes: {}, addEventListener(t, fn) { (this.oyentes[t] = this.oyentes[t] || []).push(fn); }, removeEventListener() {} };
  const blur = () => (ventana.oyentes.blur || []).forEach((fn) => fn({}));
  const contexto = cargar(CON_PRUEBA);
  const { doc, control } = montarEn(contexto, { ventana, historia: ["fogata:morir"] });
  const g = contexto.CENIZA_TEST;
  g.colocar(330, 440);
  doc.dispatch("keydown", { key: "e" });
  g.avanzar(1 / 60);
  assert.equal(g.estado().modo, "cofre");
  blur();
  assert.equal(g.estado().modo, "cofre", "la animación del cofre sigue");
  g.avanzar(1);
  assert.equal(g.estado().modo, "pausa", "al terminar el cofre queda en pausa (antes seguía en juego)");
  control.reanudar();
  // Caída: muere con una vida y pierde el foco durante la pantalla de caída.
  g.avanzar(0.6);
  const ctx2 = cargar(CON_PRUEBA);
  const ventana2 = { oyentes: {}, addEventListener(t, fn) { (this.oyentes[t] = this.oyentes[t] || []).push(fn); }, removeEventListener() {} };
  const m = montarEn(ctx2, { ventana: ventana2, vida: 1, historia: ["fogata:morir"] });
  const g2 = ctx2.CENIZA_TEST;
  g2.avanzar(0.6);
  g2.colocar(g2.enemigos().find((e) => e.y === 440).x, 440);
  for (let i = 0; i < 60 && !g2.estado().muerto; i++) g2.avanzar(0.05);
  assert.equal(g2.estado().modo, "muerte");
  (ventana2.oyentes.blur || []).forEach((fn) => fn({}));
  g2.avanzar(3);
  assert.equal(g2.estado().modo, "pausa", "al volver a la fogata queda en pausa");
  m.control.destruir();
  control.destruir();
});

test("G4-21 (AV-01, B11): Q usa una curación y R una bomba que daña a un enemigo a 80 px", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, control } = montarEn(contexto, { vida: 50, consumibles: { curacion: 1, bomba: 1 } });
  const g = contexto.CENIZA_TEST;
  doc.dispatch("keydown", { key: "q" });
  g.avanzar(1 / 60);
  assert.equal(g.estado().vida, 90, "50 + 40 % de 100");
  assert.equal(g.estado().consumibles.curacion, 0, "baja el contador");
  doc.dispatch("keydown", { key: "q" });
  g.avanzar(1 / 60);
  assert.match(g.estado().aviso, /No te quedan curaciones/);
  g.avanzar(0.6);
  const arenero = g.enemigos().find((e) => e.y === 440);
  const vivos = g.enemigos().length;
  g.colocar(arenero.x - 80, 440);
  g.avanzar(1 / 60);
  doc.dispatch("keydown", { key: "r" });
  g.avanzar(1 / 60);
  assert.equal(g.estado().consumibles.bomba, 0);
  assert.equal(g.enemigos().length, vivos - 1, "la bomba (60 de daño) vence al arenero a 80 px");
  control.destruir();
});

test("física: el salto real del motor sube ≈ 116,7 px (saltoV 700; la réplica de mundo.test.mjs usa la misma física)", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, control } = montarEn(contexto);
  const g = contexto.CENIZA_TEST;
  g.matarEnemigosDeSala();
  g.colocar(700, 440);
  g.avanzar(2 / 60);
  doc.dispatch("keydown", { key: "w" });
  let min = 440;
  for (let i = 0; i < 60; i++) {
    g.avanzar(1 / 60);
    min = Math.min(min, g.estado().jugador.y);
  }
  assert.ok(Math.abs(440 - min - 116.67) < 0.02, `altura ${440 - min}`);
  control.destruir();
});

// ----------------------------------------------------------------- G5: interfaz, fogata, móvil y textos de la 2D

// Contexto de dibujo espía: guarda cada relleno y trazo con su color y las órdenes del trazado en curso.
function contextoEspia() {
  const ops = [];
  let trazado = [];
  const ctx = {
    fillStyle: "#000", strokeStyle: "#000", globalAlpha: 1, lineWidth: 1, font: "", textAlign: "left",
    beginPath() { trazado = []; },
    moveTo() { trazado.push("moveTo"); },
    lineTo() { trazado.push("lineTo"); },
    quadraticCurveTo() { trazado.push("quad"); },
    arc() { trazado.push("arc"); },
    ellipse() { trazado.push("ellipse"); },
    closePath() {},
    fill() { ops.push({ op: "fill", color: ctx.fillStyle, alpha: ctx.globalAlpha, trazado: trazado.slice() }); },
    stroke() { ops.push({ op: "stroke", color: ctx.strokeStyle, alpha: ctx.globalAlpha, trazado: trazado.slice() }); },
    fillRect(x, y, w, h) { ops.push({ op: "fillRect", color: ctx.fillStyle, x, y, w, h }); },
    strokeRect() {},
    fillText() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
  };
  return { ctx, ops };
}
const COLORES_LLAMA = ["#fff0d0", "#e06b2d", "#b3262b"];
const rellenosLlama = (ops) => ops.filter((o) => o.op === "fill" && o.trazado.includes("quad") && COLORES_LLAMA.includes(o.color));
const chispas = (ops) => ops.filter((o) => o.op === "fill" && o.trazado.includes("arc") && o.color === "#ffcf8a");

test("G5-01 (DEC-2): fogata encendida con leños, llama en 3 capas, chispas y brillo; apagada con brasas y humo, sin llama", () => {
  const contexto = cargar(SIN_PRUEBA);
  // Las chispas no usan Math.random (ni los generadores de la partida): una llamada lo rompería.
  vm.runInContext("Math.random = () => { throw new Error('Math.random en el dibujo de la fogata'); };", contexto);
  const UI = contexto.CenizaAventuraUI;
  const f = { x: 96, y: 440 };
  const encendida = contextoEspia();
  UI.dibujarFogata(encendida.ctx, f, true, 3.2);
  const llama = rellenosLlama(encendida.ops);
  assert.ok(llama.length >= 3, `rellenos de llama: ${llama.length}`);
  for (const c of COLORES_LLAMA) assert.ok(llama.some((o) => o.color === c), `capa ${c}`);
  // Orden de las capas: puntas rojas, cuerpo naranja y núcleo claro encima.
  const orden = llama.map((o) => o.color);
  assert.ok(orden.lastIndexOf("#b3262b") < orden.indexOf("#e06b2d") && orden.indexOf("#e06b2d") < orden.indexOf("#fff0d0"));
  assert.ok(chispas(encendida.ops).length >= 6, "6 a 10 chispas");
  assert.ok(encendida.ops.some((o) => o.op === "fill" && o.trazado.includes("ellipse")), "brillo elíptico en el suelo");
  assert.equal(encendida.ops.filter((o) => o.op === "fillRect" && o.color === "#5a3a26").length, 2, "dos leños cruzados");
  assert.ok(encendida.ops.some((o) => o.op === "stroke" && o.color === "#2f1d12"), "los leños tienen veta");
  // La llama se mueve con el tiempo; con el mismo tiempo, el dibujo es idéntico (semilla propia de la fogata).
  const otraVez = contextoEspia();
  UI.dibujarFogata(otraVez.ctx, f, true, 3.2);
  assert.deepEqual(plano(otraVez.ops), plano(encendida.ops));
  const despues = contextoEspia();
  UI.dibujarFogata(despues.ctx, f, true, 3.45);
  assert.notDeepEqual(plano(despues.ops), plano(encendida.ops), "la llama y las chispas se mueven");
  // Apagada: sin llama ni chispas, con brasas (arcos) y un hilo de humo.
  const apagada = contextoEspia();
  UI.dibujarFogata(apagada.ctx, f, false, 3.2);
  assert.equal(rellenosLlama(apagada.ops).length, 0, "apagada no tiene llama");
  assert.equal(chispas(apagada.ops).length, 0);
  assert.ok(apagada.ops.filter((o) => o.op === "fill" && o.trazado.includes("arc")).length >= 3, "brasas");
  assert.ok(apagada.ops.some((o) => o.op === "stroke" && o.trazado.includes("quad") && o.color === "#b9b2a6"), "humo");
  assert.equal(apagada.ops.filter((o) => o.op === "fillRect" && o.color === "#5a3a26").length, 2, "los leños siguen");
});

test("G6-08: con el tiempo congelado (cuadro de historia) el viajero invulnerable se dibuja; en juego, parpadea", () => {
  const contexto = cargar(SIN_PRUEBA);
  const UI = contexto.CenizaAventuraUI;
  const v = { x: 120, y: 440, invT: 0.5, esquivaT: 0, dir: 1 };
  const cuerpo = (ops) => ops.filter((o) => o.op === "fillRect" && o.w === UI.VIAJERO.ancho && o.h === UI.VIAJERO.alto);
  // Tiempo 0 (el despertar): antes el parpadeo quedaba fijo en «oculto» durante todo el cuadro.
  const congelado = contextoEspia();
  UI.dibujarViajero(congelado.ctx, v, 0, false);
  assert.equal(cuerpo(congelado.ops).length, 1, "con el reloj parado el viajero se ve");
  const enJuego = contextoEspia();
  UI.dibujarViajero(enJuego.ctx, v, 0, true);
  assert.equal(cuerpo(enJuego.ops).length, 0, "en juego, a t = 0 toca la fase oculta del parpadeo");
  const enJuego2 = contextoEspia();
  UI.dibujarViajero(enJuego2.ctx, v, 0.05, true);
  assert.equal(cuerpo(enJuego2.ops).length, 1, "y a t = 0,05 la visible");
  // Al montar, el despertar se abre con la invulnerabilidad de entrada: la vista dice que no parpadee.
  const c2 = cargar(CON_PRUEBA);
  const { control } = montarEn(c2, { sinInicio: true });
  assert.equal(c2.CENIZA_TEST.estado().modo, "historia");
  control.destruir();
});

test("G5-05 (CTL-12): la 2D lee las teclas por posición (e.code): AZERTY salta con la Z y Mayús+1 cambia de arma", () => {
  const contexto = cargar(CON_PRUEBA);
  const { doc, contenedor, control } = montarEn(contexto, { armas: ["hoja", "arco"] });
  const g = contexto.CENIZA_TEST;
  assert.match(porClase(contenedor, "av-leyenda-nota").textContent, /posición en un teclado QWERTY/,
    "la leyenda de teclado avisa de que las teclas van por posición");
  g.matarEnemigosDeSala();
  g.colocar(700, 440);
  g.avanzar(2 / 60);
  // AZERTY: la tecla física de la W escribe «z».
  doc.dispatch("keydown", { code: "KeyW", key: "z" });
  g.avanzar(10 / 60);
  assert.ok(g.estado().jugador.y < 440, "salta");
  g.avanzar(1);
  // «2» en AZERTY sin Mayús es «é»; con Mayús, «1» (Digit1).
  doc.dispatch("keydown", { code: "Digit2", key: "é" });
  g.avanzar(1 / 60);
  assert.equal(g.estado().arma, "arco");
  doc.dispatch("keydown", { code: "Digit1", key: "1", shiftKey: true });
  g.avanzar(1 / 60);
  assert.equal(g.estado().arma, "hoja", "Mayús+1 cambia a la hoja");
  // KeyA mantenida mueve a la izquierda aunque escriba «q», y se suelta por su código.
  const x0 = g.estado().jugador.x;
  doc.dispatch("keydown", { code: "KeyA", key: "q" });
  g.avanzar(0.3);
  doc.dispatch("keyup", { code: "KeyA", key: "q" });
  const x1 = g.estado().jugador.x;
  assert.ok(x1 < x0 - 20, `se mueve a la izquierda (${x0} → ${x1})`);
  g.avanzar(0.3);
  assert.ok(Math.abs(g.estado().jugador.x - x1) < 1, "al soltar se para");
  // La Q física (en AZERTY escribe «a») no mueve: es la curación, no la izquierda.
  doc.dispatch("keydown", { code: "KeyQ", key: "a" });
  g.avanzar(0.3);
  assert.ok(Math.abs(g.estado().jugador.x - x1) < 1);
  control.destruir();
});

test("G5-06 (DEC-11, FL-12, D17): la caída 3D se ve 4,5 s antes de volver a la fogata; la pausa ofrece volver a la 3D", () => {
  const contexto = cargar(CON_PRUEBA);
  const f = con3DFalso(contexto);
  const { contenedor, control } = montarEn(contexto, { historia: HISTORIA_3D });
  const g = contexto.CENIZA_TEST;
  const host3d = porClase(contenedor, "av-3d");
  // Sin fase 3D pendiente, la pausa no ofrece el botón.
  g.avanzar(1 / 60);
  control.pausar();
  assert.equal(botonPorEtiqueta(contenedor, "Volver a la fase 3D desde la pausa").style.display, "none");
  control.reanudar();
  g.vencerJefe("guardian-chatarra");
  assert.equal(g.estado().modo, "tres_d");
  f.op.onCaida({ resultado: "caida", tiempo: 20 });
  assert.equal(g.estado().esperaFinal, 4.5);
  g.avanzar(4.4);
  assert.equal(g.estado().modo, "tres_d", "durante 4,4 s sigue la fase 3D (su panel «Has caído»)");
  assert.equal(f.destruidos, 0, "el contenedor 3D sigue montado");
  assert.equal(host3d.style.display, "block");
  assert.equal(g.estado().muerto, false, "la muerte se aplica al volver");
  g.avanzar(0.2);
  assert.equal(g.estado().modo, "juego", "a 4,6 s se vuelve a la fogata");
  assert.equal(f.destruidos, 1);
  assert.equal(host3d.style.display, "none");
  assert.equal(g.estado().sala, "Z1.1");
  assert.match(g.estado().aviso, /«Volver a la fase 3D» está en la fogata y en la pausa/);
  // La pausa ofrece volver a la fase 3D y la arranca en el punto de control.
  control.pausar();
  const boton3d = botonPorEtiqueta(contenedor, "Volver a la fase 3D desde la pausa");
  assert.equal(boton3d.style.display, "inline-block");
  pulsar(boton3d);
  assert.equal(g.estado().modo, "tres_d");
  assert.equal(f.op.sectorInicial, "S1");
  control.destruir();
});

test("G5-06: sin bucle de pantalla también se cumple la espera con los fotogramas del bucle 2D (requestAnimationFrame)", () => {
  const bucle = { pendiente: null };
  const contexto = cargar(CON_PRUEBA, { bucle });
  const f = con3DFalso(contexto);
  const { control } = montarEn(contexto, { historia: HISTORIA_3D });
  const g = contexto.CENIZA_TEST;
  g.vencerJefe("guardian-chatarra");
  f.op.onCaida({ resultado: "caida", tiempo: 5 });
  // Fotogramas de pantalla de 1/60 s: 4,5 s son 270.
  let t = 1000;
  for (let i = 0; i < 268; i++) { t += 1000 / 60; bucle.pendiente(t); }
  assert.equal(g.estado().modo, "tres_d");
  for (let i = 0; i < 4; i++) { t += 1000 / 60; bucle.pendiente(t); }
  assert.equal(g.estado().modo, "juego");
  control.destruir();
});

test("G5-07 (DEC-6, P1-#14, FL-13): tras la victoria, resumen con tiempo, bajas, armas favoritas, XP y nivel; epílogo y título", () => {
  const contexto = cargar(CON_PRUEBA);
  const f = con3DFalso(contexto);
  const { doc, contenedor, control, registro } = montarEn(contexto, { historia: HISTORIA_3D, usos: { hoja: 12, arco: 3 } });
  const g = contexto.CENIZA_TEST;
  g.vencerJefe("guardian-chatarra");
  // Un intento anterior (salida) con sus bajas: el resumen cuenta todos los intentos, no solo el último (G5-07).
  f.op.onSalir({ resultado: "salida", sector: "S1", tiempo: 20, bajasPorArma: { rifle: 5, escopeta: 0, plasma: 20 } });
  control.reanudar();
  volverA3d(doc, contenedor, g);
  f.sector = "COLOSO";
  const guardados = registro.onGuardar;
  f.op.onVictoria({ resultado: "victoria", tiempo: 300, enemigosDerrotados: 31, arma: "rifle", bajasPorArma: { rifle: 10, escopeta: 18, plasma: 2 } });
  assert.equal(registro.onGuardar - guardados, 1, "la victoria se guarda ya, antes de la espera");
  assert.equal(plano(registro.guardados[registro.guardados.length - 1]).faseActual, "victoria");
  g.avanzar(4.6);
  assert.equal(g.estado().modo, "historia", "el cuadro final");
  cerrarHistoria(contenedor);
  assert.equal(g.estado().modo, "victoria");
  assert.equal(registro.onVictoria, 1);
  const panel = porClase(contenedor, "av-panel av-resumen");
  assert.equal(panel.style.display, "block", "el resumen se ve");
  assert.equal(doc.activeElement, panel, "y recibe el foco");
  const r = g.estado().resumen;
  assert.equal(r.bajas2d, 15, "bajas de la aventura: las de usos");
  assert.equal(r.bajas3d, 55, "bajas de todos los intentos 3D (25 + 30, sin el Coloso)");
  assert.equal(r.arma2d, "Hoja");
  assert.equal(r.arma3d, "Plasma", "la 3D con más bajas en todos los intentos (22 frente a 18 de la escopeta)");
  assert.equal(r.jefes, 1, "solo se ha vencido al jefe X en esta prueba");
  assert.ok(r.tiempo >= 300, "el tiempo jugado incluye el intento 3D");
  const texto = panel.textContent;
  for (const parte of ["Tiempo", "Bajas", "15 en la aventura y 1 jefe", "55 en la fase 3D (todos los intentos)", "Arma favorita", "Hoja en la aventura", "Plasma en la fase 3D", "Nivel " + g.estado().nivel, g.estado().xp + " XP"]) {
    assert.ok(texto.includes(parte), `el resumen dice «${parte}»`);
  }
  assert.ok(porClase(contenedor, "av-resumen-registro"), "hueco para el enlace de registro de la página");
  // Epílogo: la pregunta del final.
  const epilogo = porClase(contenedor, "av-epilogo");
  assert.equal(epilogo.style.display, "none");
  pulsar(botonPorTexto(contenedor, "Epílogo"));
  assert.equal(epilogo.style.display, "block");
  assert.match(epilogo.textContent, /^¿Se apagó la forja/);
  // Escape y P no pausan: llevan el foco a «Volver al título».
  doc.dispatch("keydown", { key: "Escape", code: "Escape" });
  assert.equal(g.estado().modo, "victoria");
  assert.equal(doc.activeElement, botonPorTexto(contenedor, "Volver al título"));
  doc.dispatch("keydown", { key: "p", code: "KeyP" });
  assert.equal(g.estado().modo, "victoria");
  assert.equal(registro.onSalir, 0);
  pulsar(botonPorTexto(contenedor, "Volver al título"));
  assert.equal(registro.onSalir, 1, "Volver al título cierra la aventura (la página vuelve al título)");
  control.destruir();
});

test("G5-07 con el cuadro «final» ya visto (guardado de victoria antiguo): el modo es victoria y Escape lleva a «Volver al título»", () => {
  const contexto = cargar(CON_PRUEBA);
  const f = con3DFalso(contexto);
  const { doc, contenedor, control, registro } = montarEn(contexto, { historia: HISTORIA_3D.concat(["final", "3d:coloso:1"]) });
  const g = contexto.CENIZA_TEST;
  g.vencerJefe("guardian-chatarra");
  cerrarHistoria(contenedor);
  f.sector = "COLOSO";
  f.op.onVictoria({ resultado: "victoria", tiempo: 300, enemigosDerrotados: 31, arma: "rifle", bajasPorArma: { rifle: 10 } });
  g.avanzar(4.6);
  assert.equal(dialogoAbierto(contenedor), false, "sin cuadro: «final» ya estaba visto");
  const panel = porClase(contenedor, "av-panel av-resumen");
  assert.equal(panel.style.display, "block", "el resumen se ve");
  assert.equal(g.estado().modo, "victoria", "antes se quedaba en tres_d");
  assert.equal(registro.onVictoria, 1);
  assert.equal(porClase(contenedor, "av-3d").style.display, "none", "la fase 3D se cierra");
  doc.dispatch("keydown", { key: "Escape", code: "Escape" });
  assert.equal(doc.activeElement, botonPorTexto(contenedor, "Volver al título"), "Escape enfoca «Volver al título»");
  control.destruir();
});

test("partida ganada reabierta (registro pendiente: recarga durante la caída del Coloso): cuadro final, resumen y onVictoria", () => {
  const contexto = cargar(CON_PRUEBA);
  const N = contexto.CenizaAventuraNucleo;
  const D = contexto.CenizaDatos;
  let p = N.crearPartida({ personaje: D.personajePorDefecto(), semilla: 9 });
  for (const k of ["inicio", "zona:1"].concat(HISTORIA_3D)) p = N.marcarHistoria(p, k);
  p = N.marcarAyuda(p, "controles");
  p = N.registrarJefeVencido(p, "guardian-chatarra").partida;
  p = N.sumarBajas3d(p, { rifle: 4, escopeta: 9, plasma: 1 });
  p = N.registrarVictoria(p).partida;
  // Tal como la deja la página: serializada y leída de nuevo.
  const leida = N.deserializar(N.serializar(p));
  assert.equal(leida.ok, true, leida.error);
  assert.equal(leida.partida.faseActual, "victoria");
  const doc = new Documento();
  const contenedor = doc.createElement("div");
  const victorias = [];
  const control = contexto.CenizaAventuraUI.montar({ contenedor, partida: leida.partida, onVictoria: (q) => victorias.push(q) });
  const g = contexto.CENIZA_TEST;
  assert.equal(g.estado().modo, "historia", "el cuadro «final» no se había visto");
  cerrarHistoria(contenedor);
  assert.equal(g.estado().modo, "victoria");
  assert.equal(porClase(contenedor, "av-panel av-resumen").style.display, "block", "el resumen se ofrece");
  assert.equal(victorias.length, 1, "onVictoria: la página ofrece el registro");
  const r = g.estado().resumen;
  assert.equal(r.bajas3d, 14, "las bajas 3D vienen del guardado (todos los intentos)");
  assert.equal(r.arma3d, "Escopeta");
  control.destruir();
});

test("paneles 2D: fogata, pausa y resumen se desplazan a la vista al abrirse; al cerrarse, la escena vuelve a su sitio", () => {
  const contexto = cargar(CON_PRUEBA);
  const f = con3DFalso(contexto);
  const { doc, contenedor, control } = montarEn(contexto, { historia: HISTORIA_3D });
  const g = contexto.CENIZA_TEST;
  const pausa = todos(contenedor, (n) => n.atributos["aria-label"] === "Pausa")[0];
  const fogata = todos(contenedor, (n) => n.atributos["aria-label"] === "Fogata")[0];
  const resumen = porClase(contenedor, "av-panel av-resumen");
  const vistos = () => doc.vistos.map((v) => v.elemento);
  contenedor.scrollTop = 7;
  g.avanzar(1 / 60);
  control.pausar();
  assert.deepEqual(vistos(), [pausa], "la pausa se desplaza a la vista");
  assert.equal(doc.vistos[0].opciones.block, "nearest");
  control.pausar();   // ya abierta: no vuelve a desplazar
  assert.equal(doc.vistos.length, 1);
  contenedor.scrollTop = 250;
  control.reanudar();
  assert.equal(contenedor.scrollTop, 7, "al reanudar vuelve al desplazamiento previo");
  doc.dispatch("keydown", { key: "e" });
  g.avanzar(1 / 60);
  assert.equal(g.estado().modo, "fogata");
  assert.deepEqual(vistos(), [pausa, fogata], "la fogata se desplaza a la vista");
  contenedor.scrollTop = 400;
  doc.dispatch("keydown", { key: "Escape", code: "Escape" });
  assert.equal(g.estado().modo, "juego");
  assert.equal(contenedor.scrollTop, 7, "al cerrar la fogata vuelve al desplazamiento previo");
  g.vencerJefe("guardian-chatarra");
  cerrarHistoria(contenedor);
  f.sector = "COLOSO";
  f.op.onVictoria({ resultado: "victoria", tiempo: 30 });
  g.avanzar(4.6);
  cerrarHistoria(contenedor);
  assert.equal(resumen.style.display, "block");
  assert.deepEqual(vistos(), [pausa, fogata, resumen], "el resumen se desplaza a la vista");
  control.destruir();
});

test("doble KO con el jefe X: tras la caída y sus cuadros se entra en la fase 3D (antes quedaba en 3D sin entrar ni avisar)", () => {
  const contexto = cargar(CON_PRUEBA);
  const f = con3DFalso(contexto);
  const { contenedor, control, registro } = montarEn(contexto);
  const g = contexto.CENIZA_TEST;
  for (const j of ["guardian-duna", "centinela-cristal", "forjador"]) {
    g.vencerJefe(j);
    cerrarHistoria(contenedor);
  }
  for (const s of ["Z1.2", "Z1.3", "Z1.JEFE", "Z2.1", "Z2.2", "Z2.3", "Z2.JEFE", "Z3.1", "Z3.2", "Z3.3", "Z3.JEFE", "Z4.1", "Z4.2", "Z4.3", "Z4.JEFE"]) {
    assert.equal(g.entrarSala(s).ok, true, "entra en " + s);
    cerrarHistoria(contenedor);
  }
  const v = g.estado().jugador;
  const jefe = g.enemigos().find((e) => e.tipo === "guardian-chatarra");
  assert.equal(g.preparar({
    jefeVida: 1,
    vulnerable: true,
    proyectil: { origen: "enemigo", tipo: "bola", x: v.x, y: v.y - 30, vx: 0, vy: 0, ancho: 14, alto: 14, dano: 9999, vida: 3 },
  }), true);
  g.preparar({ proyectil: { origen: "jugador", tipo: "flecha", x: jefe.x, y: jefe.y - 30, vx: 0, vy: 0, ancho: 20, alto: 3, dano: 50, vida: 3, arma: "arco" } });
  g.avanzar(1 / 60);
  let e = g.estado();
  assert.ok(e.jefesVencidos.includes("guardian-chatarra"));
  assert.equal(e.modo, "muerte");
  assert.equal(e.fase, "3d");
  const fase3dAntes = registro.onFase3D;
  g.avanzar(2);
  cerrarHistoria(contenedor);
  e = g.estado();
  assert.equal(e.modo, "tres_d", "tras los cuadros arranca la fase 3D");
  assert.equal(registro.onFase3D - fase3dAntes, 1);
  assert.ok(f.op, "Ceniza3D arrancado");
  control.destruir();
});

test("G5-08 (AV-06): al subir de nivel sale el aviso y el HUD muestra los puntos libres", () => {
  const contexto = cargar(CON_PRUEBA);
  const N = contexto.CenizaAventuraNucleo;
  const D = contexto.CenizaDatos;
  const umbral = N.resumen(N.crearPartida({ personaje: D.personajePorDefecto(), semilla: 1 })).xpSiguiente;
  const { doc, contenedor, control } = montarEn(contexto, { xp: umbral - 1 });
  const g = contexto.CENIZA_TEST;
  const hud = porClase(contenedor, "av-hud");
  assert.ok(!hud.textContent.includes("puntos)"), "sin puntos libres no se dice nada");
  const vivos = g.enemigos().length;
  g.colocar(400, 440);
  for (let i = 0; i < 12 && g.enemigos().length === vivos; i++) {
    doc.dispatch("keydown", { key: "j" });
    g.avanzar(0.3);
    if (g.enemigos().length < vivos) break;
  }
  assert.equal(g.enemigos().length, vivos - 1);
  assert.equal(g.estado().nivel, 2);
  assert.equal(g.estado().aviso, "¡Nivel 2! +3 puntos: gástalos en una fogata.");
  assert.ok(hud.textContent.includes("Nivel 2 (+3 puntos)"), hud.textContent);
  control.destruir();
});

test("G5-09 (AV-01): el HUD cuenta curaciones y bombas; los botones táctiles Curar y Bomba hacen lo mismo que Q y R", () => {
  const contexto = cargar(CON_PRUEBA, { tactil: true });
  const { contenedor, control } = montarEn(contexto, { vida: 50, consumibles: { curacion: 2, bomba: 1 } });
  const g = contexto.CENIZA_TEST;
  const hud = porClase(contenedor, "av-hud");
  g.avanzar(1 / 60);
  assert.ok(hud.textContent.includes("Curaciones 2 · Bombas 1"), hud.textContent);
  const curar = botonPorEtiqueta(contenedor, "Curar: usar una curación");
  const bomba = botonPorEtiqueta(contenedor, "Bomba: lanzar una bomba");
  assert.ok(curar && bomba, "botones táctiles de consumibles");
  curar.oyentes.pointerdown.forEach((fn) => fn({}));
  g.avanzar(1 / 60);
  assert.equal(g.estado().vida, 90);
  assert.ok(hud.textContent.includes("Curaciones 1 · Bombas 1"), "el contador sigue a la partida");
  g.avanzar(0.6);
  const arenero = g.enemigos().find((e) => e.y === 440);
  const vivos = g.enemigos().length;
  g.colocar(arenero.x - 80, 440);
  g.avanzar(1 / 60);
  bomba.oyentes.pointerdown.forEach((fn) => fn({}));
  g.avanzar(1 / 60);
  assert.equal(g.enemigos().length, vivos - 1, "la bomba táctil daña igual que R");
  assert.ok(hud.textContent.includes("Curaciones 1 · Bombas 0"));
  // Con teclado, el HUD dice la tecla de cada consumible.
  control.destruir();
  const contexto2 = cargar(CON_PRUEBA);
  const m2 = montarEn(contexto2, { consumibles: { curacion: 1, bomba: 3 } });
  assert.ok(porClase(m2.contenedor, "av-hud").textContent.includes("Curaciones (Q) 1 · Bombas (R) 3"));
  m2.control.destruir();
});
