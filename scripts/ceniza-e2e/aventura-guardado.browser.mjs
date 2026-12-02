// Prueba de navegador de la persistencia de la aventura de docs/index.html: avGuardar, avLeer, avBorrarGuardado y
// avPartidaInicial, con la clave de localStorage ceniza.aventura.v1 y su copia ceniza.aventura.v1.respaldo (guardado
// no válido, P1-#42). No entra en node --test: necesita Chromium.
// Ejecutar desde la raíz del repo: node scripts/ceniza-e2e/aventura-guardado.browser.mjs
// Sirve docs/ en local (127.0.0.1, puerto libre), carga los módulos 2D de la aventura y ejecuta en la página el bloque
// de guardado de docs/index.html (leído de ese archivo, no copiado). Un contexto nuevo de Playwright empieza con
// localStorage vacío, así que no quedan restos de otra ejecución.
// Sale con código 0 si todo pasa; si no, con código 1 y un mensaje por cada comprobación fallida.
// Requisitos: Playwright (require("playwright") desde cualquier directorio) y Chromium.
// Ruta de Chromium: variable CENIZA_CHROMIUM (opcional), después la de Playwright y /opt/pw-browsers/chromium.

import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DOCS = path.join(RAIZ, "docs");
const ARGS = ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
// Módulos 2D de la aventura, en el orden de AV_2D de docs/index.html.
const AV_2D = ["ceniza/datos.js", "ceniza/mundo.js", "ceniza/personaje-ui.js", "ceniza/aventura-nucleo.js", "ceniza/aventura-ui.js"];
const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
};

const resultados = [];
function registrar(ok, texto) {
  resultados.push({ ok, texto });
  console.log((ok ? "OK    " : "FALLO ") + texto);
}

// Sirve la carpeta docs/ por HTTP local. Solo entrega archivos que estén dentro de esa carpeta.
function servir(raiz) {
  return new Promise((resolver) => {
    const servidor = http.createServer((req, res) => {
      const ruta = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
      const archivo = path.join(raiz, ruta === "/" ? "index.html" : ruta);
      if (!archivo.startsWith(raiz + path.sep) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": TIPOS[path.extname(archivo)] || "application/octet-stream" });
      fs.createReadStream(archivo).pipe(res);
    });
    servidor.listen(0, "127.0.0.1", () => resolver(servidor));
  });
}

async function lanzarNavegador(chromium) {
  const candidatos = [{ nombre: "Playwright", opciones: {} }];
  if (process.env.CENIZA_CHROMIUM) candidatos.push({ nombre: "CENIZA_CHROMIUM", opciones: { executablePath: process.env.CENIZA_CHROMIUM } });
  if (fs.existsSync("/opt/pw-browsers/chromium")) candidatos.push({ nombre: "/opt/pw-browsers/chromium", opciones: { executablePath: "/opt/pw-browsers/chromium" } });
  const errores = [];
  for (const c of candidatos) {
    try {
      return await chromium.launch({ headless: true, args: ARGS, ...c.opciones });
    } catch (err) {
      errores.push(c.nombre + ": " + String(err.message).split("\n")[0]);
    }
  }
  throw new Error("No se pudo abrir Chromium (" + errores.join(" | ") + ")");
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
// El enlace de registro entra en el resumen 0,9 s después de la victoria (avAlGanar, setTimeout). Con la CPU cargada
// (CI) ese temporizador llega tarde: se espera a que aparezca, hasta 15 s, en vez de un tiempo fijo. Si no aparece,
// la comprobación siguiente falla igual.
const esperarRegistroEnResumen = (p) =>
  p.waitForFunction(() => {
    const reg = document.getElementById("reg");
    return !!reg && reg.classList.contains("show") && !!reg.closest(".av-resumen-registro");
  }, null, { timeout: 15000 }).catch(() => {});

async function recorridoFinal3D(navegador, origen) {
  const contexto = await navegador.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await contexto.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  await p.route((url) => url.origin !== origen, (ruta) => ruta.abort());
  await p.goto(origen + "/index.html?prueba=1");
  await p.evaluate(() => {
    globalThis.__f3d = { op: null, sector: "S1", fin: false, destruidos: 0, arranques: 0 };
    globalThis.Ceniza3D = {
      start(op) {
        const f = globalThis.__f3d;
        f.op = op; f.sector = op.sectorInicial; f.fin = false; f.arranques += 1;
        return {
          estado: () => ({ sector: f.sector, fase: null, terminado: f.fin }),
          pausar() {}, reanudar() {}, destruir() { f.destruidos += 1; },
        };
      },
    };
  });
  const modo = () => p.evaluate(() => globalThis.CENIZA_TEST.estado().modo);
  const pasarHasta = async (fin) => {
    for (let i = 0; i < 80; i++) {
      const m = await modo();
      if (fin(m)) return m;
      if (m === "historia") await p.keyboard.press("KeyE");
      else if (m === "ayuda") await p.keyboard.press("Escape");
      await esperar(40);
    }
    return modo();
  };
  await p.keyboard.press("KeyV");
  await p.waitForFunction(() => !!globalThis.CENIZA_TEST, null, { timeout: 20000 });
  await pasarHasta((m) => m === "juego");
  await p.evaluate(() => {
    const T = globalThis.CenizaMundo.TIPOS_ENEMIGO;
    globalThis.CENIZA_TEST.vencerJefe(Object.keys(T).find((id) => T[id].jefeX === true));
  });
  await pasarHasta((m) => m === "tres_d");
  await p.waitForFunction(() => globalThis.__f3d.arranques === 1, null, { timeout: 5000 }).catch(() => {});
  // Caída: durante la espera la fase 3D sigue montada; a los 4,5 s se vuelve a la fogata.
  await p.evaluate(() => { globalThis.__f3d.fin = true; globalThis.__f3d.op.onCaida({ resultado: "caida", tiempo: 10 }); });
  await esperar(2500);
  const durante = await p.evaluate(() => ({ modo: globalThis.CENIZA_TEST.estado().modo, destruidos: globalThis.__f3d.destruidos,
    visible: getComputedStyle(document.querySelector(".av-3d")).display !== "none" }));
  registrar(durante.modo === "tres_d" && durante.destruidos === 0 && durante.visible,
    "D17: 2,5 s después de caer en 3D la fase 3D sigue a la vista (modo " + durante.modo + ")");
  await esperar(2600);
  const tras = await pasarHasta((m) => m === "juego");
  const aviso = await p.evaluate(() => globalThis.CENIZA_TEST.estado().aviso);
  registrar(tras === "juego" && (await p.evaluate(() => globalThis.__f3d.destruidos)) === 1,
    "D17: a los 4,5 s se cierra la fase 3D y se vuelve a la fogata (modo " + tras + ")");
  await p.keyboard.press("Escape");
  const boton3d = p.getByRole("button", { name: "Volver a la fase 3D desde la pausa" });
  registrar(await boton3d.isVisible(), "la pausa 2D ofrece «Volver a la fase 3D» (aviso: " + aviso + ")");
  await boton3d.click();
  await pasarHasta((m) => m === "tres_d");
  registrar((await p.evaluate(() => globalThis.__f3d.arranques)) === 2, "«Volver a la fase 3D» de la pausa arranca la fase 3D");
  // Victoria: se guarda ya; a los 4,5 s el cuadro final; después, el resumen con el registro.
  await p.evaluate(() => {
    const f = globalThis.__f3d;
    f.sector = "COLOSO"; f.fin = true;
    f.op.onVictoria({ resultado: "victoria", tiempo: 60, enemigosDerrotados: 5, arma: "rifle", bajasPorArma: { rifle: 4, escopeta: 0, plasma: 0 } });
  });
  const guardada = await p.evaluate(() => JSON.parse(localStorage.getItem("ceniza.aventura.v1")).partida.faseActual);
  const marca = await p.evaluate(() => localStorage.getItem("ceniza.aventura.v1.registroPendiente"));
  registrar(guardada === "victoria" && marca === "1",
    "la victoria se guarda al momento, antes de la espera, con el registro pendiente (fase " + guardada + ", marca " + marca + ")");
  await esperar(4800);
  await pasarHasta((m) => m === "victoria");
  await esperarRegistroEnResumen(p);
  const resumen = await p.evaluate(() => {
    const reg = document.getElementById("reg");
    const panel = document.querySelector(".av-resumen");
    return {
      panel: !!panel && getComputedStyle(panel).display !== "none",
      texto: panel ? panel.textContent : "",
      enHueco: !!reg.closest(".av-resumen-registro"),
      visible: reg.classList.contains("show") && reg.getBoundingClientRect().width > 0,
      href: reg.href,
    };
  });
  registrar(resumen.panel && resumen.texto.includes("Arma favorita") && resumen.texto.includes("Rifle en la fase 3D"),
    "tras el cuadro final sale el resumen de la partida");
  registrar(resumen.enHueco && resumen.visible && resumen.href.includes("victoria"), "el enlace de registro está en el resumen");
  const marcaTras = await p.evaluate(() => localStorage.getItem("ceniza.aventura.v1.registroPendiente"));
  registrar(marcaTras === null, "con el resumen y el registro ofrecidos, la marca de registro pendiente se quita");
  await p.getByRole("button", { name: "Volver al título" }).click();
  await esperar(300);
  const titulo = await p.evaluate(() => {
    const reg = document.getElementById("reg");
    const r = reg.getBoundingClientRect();
    return { oculta: document.getElementById("aventura").hidden, mode: globalThis.__ceniza.mode,
      visible: getComputedStyle(reg).display !== "none" && r.width > 0, dentro: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      // Arriba a la izquierda (.en-titulo), como ♪ y GitHub a la derecha: no tapa los botones del título.
      arriba: Math.abs(r.left - 12) <= 1 && Math.abs(r.top - 10) <= 1 };
  });
  registrar(titulo.oculta && titulo.mode === "title" && titulo.visible && titulo.dentro && titulo.arriba,
    "Volver al título: la aventura se cierra y el registro de la victoria sigue visible en el título");
  await p.keyboard.press("Space");
  await esperar(300);
  const jugando = await p.evaluate(() => ({ mode: globalThis.__ceniza.mode, visible: getComputedStyle(document.getElementById("reg")).display !== "none" }));
  registrar(jugando.mode === "play" && !jugando.visible, "al jugar otra cosa (la arena), el registro de la victoria deja el título");
  registrar(errores.length === 0, "recorrido del final sin errores de página" + (errores.length ? " (" + errores.join(" | ") + ")" : ""));
  await contexto.close();
}

// Recargas de la página con la aventura en la fase 3D (Ceniza3D falso, ?prueba=1):
// a) partida guardada al entrar en la 3D: al reabrir, el viajero está en 2D en la fogata y un aviso fijo dice que la
//    partida sigue en la fase 3D y dónde está «Volver a la fase 3D»;
// b) recarga durante los 4,5 s de la caída del Coloso (victoria ya guardada): al reabrir salen el resumen y el registro.
async function recorridoRecargas3D(navegador, origen) {
  const contexto = await navegador.newContext({ viewport: { width: 1280, height: 720 } });
  await contexto.addInitScript(() => {
    globalThis.__f3d = { op: null, sector: "S1", fin: false, arranques: 0 };
    globalThis.Ceniza3D = {
      start(op) {
        const f = globalThis.__f3d;
        f.op = op; f.sector = op.sectorInicial; f.fin = false; f.arranques += 1;
        return { estado: () => ({ sector: f.sector, fase: null, terminado: f.fin }), pausar() {}, reanudar() {}, destruir() {} };
      },
    };
  });
  const p = await contexto.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  await p.route((url) => url.origin !== origen, (ruta) => ruta.abort());
  const modo = () => p.evaluate(() => globalThis.CENIZA_TEST.estado().modo);
  const pasarHasta = async (fin) => {
    for (let i = 0; i < 80; i++) {
      const m = await modo();
      if (fin(m)) return m;
      if (m === "historia") await p.keyboard.press("KeyE");
      else if (m === "ayuda") await p.keyboard.press("Escape");
      await esperar(40);
    }
    return modo();
  };
  const abrir = async () => {
    await p.goto(origen + "/index.html?prueba=1");
    await p.keyboard.press("KeyV");
    await p.waitForFunction(() => !!globalThis.CENIZA_TEST, null, { timeout: 20000 });
  };
  await abrir();
  await pasarHasta((m) => m === "juego");
  await p.evaluate(() => {
    const T = globalThis.CenizaMundo.TIPOS_ENEMIGO;
    globalThis.CENIZA_TEST.vencerJefe(Object.keys(T).find((id) => T[id].jefeX === true));
  });
  await pasarHasta((m) => m === "tres_d");
  // a) Recarga con la partida en la fase 3D.
  await abrir();
  const trasAbrir = await pasarHasta((m) => m === "juego");
  await esperar(6000);
  const a = await p.evaluate(() => {
    const e = globalThis.CENIZA_TEST.estado();
    return { fase: e.fase, aviso: e.aviso, hud: document.querySelector(".av-raiz").textContent };
  });
  registrar(trasAbrir === "juego" && a.fase === "3d" && /sigue en la fase 3D/.test(a.aviso) && /Volver a la fase 3D/.test(a.aviso) &&
    a.hud.includes("sigue en la fase 3D"),
    "partida reabierta en la fase 3D: a los 6 s el aviso fijo sigue diciendo dónde está «Volver a la fase 3D» (" + a.aviso + ")");
  // b) Volver a la 3D, vencer al Coloso y recargar antes de los 4,5 s.
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Volver a la fase 3D desde la pausa" }).click();
  await pasarHasta((m) => m === "tres_d");
  await p.evaluate(() => {
    const f = globalThis.__f3d;
    f.sector = "COLOSO"; f.fin = true;
    f.op.onVictoria({ resultado: "victoria", tiempo: 60, enemigosDerrotados: 5, arma: "rifle", bajasPorArma: { rifle: 0, escopeta: 4, plasma: 0 } });
  });
  await esperar(1000);
  await abrir();
  await pasarHasta((m) => m === "victoria");
  await esperarRegistroEnResumen(p);
  const b = await p.evaluate(() => {
    const reg = document.getElementById("reg");
    const panel = document.querySelector(".av-resumen");
    return {
      panel: !!panel && getComputedStyle(panel).display !== "none",
      texto: panel ? panel.textContent : "",
      registro: reg.classList.contains("show") && !!reg.closest(".av-resumen-registro") && reg.href.includes("victoria"),
      marca: localStorage.getItem("ceniza.aventura.v1.registroPendiente"),
    };
  });
  registrar(b.panel && b.texto.includes("Escopeta en la fase 3D") && b.registro && b.marca === null,
    "recarga durante la caída del Coloso: al reabrir salen el resumen (bajas 3D guardadas) y el registro, y la marca se quita");
  // Tras ofrecerlo, la siguiente apertura ya empieza otra partida.
  await p.getByRole("button", { name: "Volver al título" }).click();
  await esperar(300);
  await p.keyboard.press("KeyV");
  await esperar(500);
  const nueva = await p.evaluate(() => globalThis.CENIZA_TEST.estado().fase);
  registrar(nueva === "2d", "con el registro ya ofrecido, AVENTURA empieza otra partida (fase " + nueva + ")");
  registrar(errores.length === 0, "recargas en la fase 3D sin errores de página" + (errores.length ? " (" + errores.join(" | ") + ")" : ""));
  await contexto.close();
}

async function main() {
  let chromium;
  try {
    ({ chromium } = require("playwright"));
  } catch (err) {
    throw new Error("No se encuentra Playwright (require(\"playwright\")): " + err.message);
  }
  const servidor = await servir(DOCS);
  const origen = "http://127.0.0.1:" + servidor.address().port;
  const navegador = await lanzarNavegador(chromium);
  const errores = [];
  try {
    const contexto = await navegador.newContext();
    const pagina = await contexto.newPage();
    pagina.on("pageerror", (e) => errores.push("error de página: " + e.message));
    // Sin red externa: la página pide fuentes de Google, que aquí no hacen falta.
    await pagina.route((url) => url.origin !== origen, (ruta) => ruta.abort());
    await pagina.goto(origen + "/index.html");

    // El juego entero vive en un bloque privado (IIFE) de docs/index.html, así que sus funciones de guardado no son
    // globales. Se toma el bloque de código tal cual del propio index.html (de AV_CLAVE al arranque de Ceniza3D),
    // se inyecta en la página junto con los módulos 2D, en el mismo orden que cargarAventura2D, y se ejecuta allí.
    // DEMO es false: es la página sin ?demo, que es el caso que se prueba.
    const html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8");
    const inicio = html.indexOf("const AV_CLAVE = 'ceniza.aventura.v1';");
    const fin = html.indexOf("// Ceniza3D.start se llama de forma síncrona");
    if (inicio < 0 || fin < inicio) throw new Error("no encuentro el bloque de guardado en docs/index.html");
    for (const rel of AV_2D) await pagina.addScriptTag({ url: origen + "/" + rel });
    await pagina.addScriptTag({ content: "const DEMO = false;\n" + html.slice(inicio, fin) });
    const cargada = await pagina.evaluate(() => typeof avGuardar === "function" && !!globalThis.CenizaAventuraNucleo);
    registrar(cargada, "aventura: el bloque de guardado de docs/index.html y los módulos 2D cargan en la página");
    if (!cargada) throw new Error("no se pudo cargar el bloque de guardado; no hay nada que comprobar");

    // 1) avGuardar escribe en ceniza.aventura.v1 y avLeer devuelve la misma partida.
    const ida = await pagina.evaluate(() => {
      localStorage.removeItem(AV_CLAVE);
      const N = globalThis.CenizaAventuraNucleo;
      const p = N.crearPartida({ personaje: globalThis.CenizaDatos.personajePorDefecto(), semilla: 1234 });
      avGuardar(p);
      const texto = localStorage.getItem(AV_CLAVE);
      const leida = avLeer();
      return {
        clave: AV_CLAVE,
        escribeLoQueSerializa: texto === N.serializar(p),
        semilla: leida ? leida.semilla : null,
        idaYVuelta: leida !== null && N.serializar(leida) === texto,
      };
    });
    registrar(ida.clave === "ceniza.aventura.v1", "la clave de la aventura es ceniza.aventura.v1");
    registrar(ida.escribeLoQueSerializa, "avGuardar escribe en localStorage lo que devuelve serializar");
    registrar(ida.idaYVuelta && ida.semilla === 1234, "avLeer devuelve la partida guardada (semilla " + ida.semilla + ")");

    // 2) avBorrarGuardado borra la partida y no toca otras claves.
    const borrado = await pagina.evaluate(() => {
      localStorage.setItem("ceniza.prueba-otra-clave", "conservada");
      avBorrarGuardado();
      return {
        borrada: localStorage.getItem(AV_CLAVE) === null,
        leida: avLeer(),
        otra: localStorage.getItem("ceniza.prueba-otra-clave"),
      };
    });
    registrar(borrado.borrada && borrado.leida === null, "avBorrarGuardado quita ceniza.aventura.v1 y avLeer devuelve null");
    registrar(borrado.otra === "conservada", "avBorrarGuardado no toca otras claves de localStorage");

    // 3) Un guardado corrupto, vacío o sin versión no se usa: avLeer devuelve null y no lanza.
    const invalidos = await pagina.evaluate(() => {
      const salida = {};
      for (const [nombre, texto] of [["corrupto", "{no es json"], ["vacío", ""], ["sin versión", '{"partida":{}}']]) {
        localStorage.setItem(AV_CLAVE, texto);
        try {
          salida[nombre] = avLeer();
        } catch (e) {
          salida[nombre] = "lanzó: " + e.message;
        }
      }
      localStorage.removeItem(AV_CLAVE);
      localStorage.removeItem(AV_RESPALDO);   // cada guardado no válido deja su copia (paso 6)
      return salida;
    });
    for (const nombre of ["corrupto", "vacío", "sin versión"]) {
      registrar(invalidos[nombre] === null, "un guardado " + nombre + " se ignora y avLeer devuelve null (" + String(invalidos[nombre]) + ")");
    }

    // 4) Una partida ganada no se reanuda: avPartidaInicial empieza otra con el mismo personaje.
    //    Una partida en curso guardada sí se reanuda (misma semilla).
    const reanudar = await pagina.evaluate(() => {
      const N = globalThis.CenizaAventuraNucleo;
      const M = globalThis.CenizaMundo;
      const personaje = globalThis.CenizaDatos.personajePorDefecto();
      // Una partida ganada de verdad: jefe X vencido y registrarVictoria (deja colosoVencido, DEC-3).
      const jefeX = Object.keys(M.TIPOS_ENEMIGO).find((id) => M.TIPOS_ENEMIGO[id].jefeX === true);
      const en3d = N.registrarJefeVencido(N.crearPartida({ personaje, semilla: 555 }), jefeX).partida;
      const ganada = N.registrarVictoria(en3d).partida;
      const valida = N.deserializar(N.serializar(ganada)).ok && ganada.colosoVencido === true;
      avGuardar(ganada);
      const inicial = avPartidaInicial();
      // Con el registro pendiente (recarga durante la caída del Coloso) la partida ganada sí se reabre, para ofrecer
      // el resumen y el registro; avBorrarGuardado quita también la marca.
      avMarcarRegistro(true);
      const pendiente = avPartidaInicial();
      avBorrarGuardado();
      const marcaBorrada = localStorage.getItem(AV_REGISTRO) === null;
      const enCurso = N.crearPartida({ personaje, semilla: 777 });
      avGuardar(enCurso);
      const reanudada = avPartidaInicial();
      localStorage.removeItem(AV_CLAVE);
      return {
        valida,
        faseTrasGanar: inicial.faseActual,
        mismoPersonaje: JSON.stringify(inicial.personaje) === JSON.stringify(ganada.personaje),
        semillaTrasGanar: inicial.semilla,
        semillaEnCurso: reanudada.semilla,
        pendienteFase: pendiente.faseActual,
        pendienteSemilla: pendiente.semilla,
        marcaBorrada,
      };
    });
    registrar(reanudar.valida, "la partida ganada de la prueba es un guardado válido (jefe X vencido)");
    registrar(reanudar.faseTrasGanar !== "victoria", "una partida ganada no se reanuda (fase al abrir: " + reanudar.faseTrasGanar + ")");
    registrar(reanudar.mismoPersonaje, "tras ganar, la partida nueva conserva el personaje");
    registrar(reanudar.semillaTrasGanar !== 555, "tras ganar, la partida nueva es otra (semilla distinta de la ganada)");
    registrar(reanudar.semillaEnCurso === 777, "una partida en curso guardada se reanuda con su semilla (" + reanudar.semillaEnCurso + ")");
    registrar(reanudar.pendienteFase === "victoria" && reanudar.pendienteSemilla === 555 && reanudar.marcaBorrada,
      "con el registro pendiente la partida ganada se reabre (fase " + reanudar.pendienteFase + ") y avBorrarGuardado quita la marca");

    // 5) DEC-3: un guardado manipulado en "victoria" sin el Coloso vencido se reanuda en la fase 3D, no como ganado.
    const manipulada = await pagina.evaluate(() => {
      const N = globalThis.CenizaAventuraNucleo;
      const M = globalThis.CenizaMundo;
      const jefeX = Object.keys(M.TIPOS_ENEMIGO).find((id) => M.TIPOS_ENEMIGO[id].jefeX === true);
      const en3d = N.registrarJefeVencido(N.crearPartida({ semilla: 888 }), jefeX).partida;
      const texto = JSON.parse(N.serializar(en3d));
      texto.partida.faseActual = "victoria";
      localStorage.setItem(AV_CLAVE, JSON.stringify(texto));
      const inicial = avPartidaInicial();
      // Guardado de victoria anterior a colosoVencido y a los campos 3D (código viejo): reentra en el Coloso, el
      // último sector alcanzado (decisión 3), con S1-S3 y el Coloso ya cobrados (su XP no se repite).
      const vieja = JSON.parse(N.serializar(en3d));
      vieja.partida.faseActual = "victoria";
      for (const k of ["colosoVencido", "sector3d", "sectores3d", "tiempoJugado"]) delete vieja.partida[k];
      localStorage.setItem(AV_CLAVE, JSON.stringify(vieja));
      const deVieja = avPartidaInicial();
      localStorage.removeItem(AV_CLAVE);
      return {
        fase: inicial.faseActual, semilla: inicial.semilla, sector: inicial.sector3d, respaldo: localStorage.getItem(AV_RESPALDO),
        vieja: { fase: deVieja.faseActual, sector: deVieja.sector3d, superados: deVieja.sectores3d.join(",") },
      };
    });
    registrar(manipulada.fase === "3d" && manipulada.semilla === 888 && manipulada.sector === "S1",
      "una «victoria» sin colosoVencido se reanuda en la fase 3D en su punto de control (fase " + manipulada.fase +
      ", sector " + manipulada.sector + ", semilla " + manipulada.semilla + ")");
    registrar(manipulada.vieja.fase === "3d" && manipulada.vieja.sector === "COLOSO" && manipulada.vieja.superados === "S1,S2,S3,COLOSO",
      "una victoria del formato viejo (sin sector3d) reentra en el Coloso con S1-S3 y el Coloso ya cobrados (fase " + manipulada.vieja.fase +
      ", sector " + manipulada.vieja.sector + ", superados " + manipulada.vieja.superados + ")");
    registrar(manipulada.respaldo === null, "un guardado válido (normalizado) no crea respaldo");

    // 6) P1-#42: un guardado no válido se copia a .respaldo antes de que el siguiente guardado lo sobrescriba;
    //    REINICIAR PROGRESO (avBorrarGuardado) borra las dos claves.
    const respaldo = await pagina.evaluate(() => {
      const N = globalThis.CenizaAventuraNucleo;
      localStorage.removeItem(AV_RESPALDO);
      const roto = '{"version":"ceniza.aventura.v1","partida":{"nivel":"roto"}}';
      localStorage.setItem(AV_CLAVE, roto);
      const leida = avLeer();
      const nueva = N.crearPartida({ semilla: 4321 });
      avGuardar(nueva);
      const tras = { leida, principal: localStorage.getItem(AV_CLAVE), copia: localStorage.getItem(AV_RESPALDO) };
      avBorrarGuardado();
      return {
        leidaNull: tras.leida === null,
        principalNueva: tras.principal === N.serializar(nueva),
        copiaOriginal: tras.copia === roto,
        borradas: localStorage.getItem(AV_CLAVE) === null && localStorage.getItem(AV_RESPALDO) === null,
      };
    });
    registrar(respaldo.leidaNull && respaldo.principalNueva, "tras un guardado no válido, el siguiente guardado escribe la partida nueva");
    registrar(respaldo.copiaOriginal, "el guardado no válido queda copiado en ceniza.aventura.v1.respaldo");
    registrar(respaldo.borradas, "avBorrarGuardado borra la partida y su respaldo");

    for (const e of errores) registrar(false, "Error en la página: " + e);
    await contexto.close();

    // 7) Final de la fase 3D en la página real (?prueba=1), con un Ceniza3D falso (sin WebGL): la caída se ve 4,5 s
    //    antes de volver a la fogata (D17) y la pausa ofrece volver a la 3D; la victoria se guarda al momento, el
    //    resumen lleva el enlace de registro y, al volver al título, el enlace sigue allí hasta que se juega otra cosa.
    await recorridoFinal3D(navegador, origen);
    // 8) Recargas con la partida en la fase 3D y durante la caída del Coloso.
    await recorridoRecargas3D(navegador, origen);
  } finally {
    await navegador.close();
    servidor.close();
  }
  const fallos = resultados.filter((r) => !r.ok).length;
  console.log("Resultado: " + (resultados.length - fallos) + " de " + resultados.length + " comprobaciones correctas");
  if (fallos > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error("FALLO general: " + (err && err.message ? err.message : err));
  process.exitCode = 1;
});
