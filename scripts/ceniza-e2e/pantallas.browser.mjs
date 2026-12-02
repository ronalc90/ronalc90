// Prueba de navegador del tamaño de pantalla de la fase 3D dentro de la aventura publicada (docs/index.html).
// No entra en node --test: necesita Chromium. Ejecutar desde la raíz del repo: node scripts/ceniza-e2e/pantallas.browser.mjs
// Sirve docs/ en 127.0.0.1 (puerto libre, o CENIZA_PUERTO), abre index.html?prueba=1, entra en la aventura, vence al
// jefe X con CENIZA_TEST.vencerJefe y pasa los cuadros de historia hasta que arranca la fase 3D. Después mide, a
// 1280x720 (escritorio), 390x844 y 844x390 (móvil táctil):
//   - CTL-01: el lienzo ocupa la ventana entera (±2 px) y su búfer es el tamaño CSS por la densidad de píxeles (sin
//     la franja de 240 px aplastada x1,5 de antes); al cambiar el tamaño de la ventana, lo sigue.
//   - CTL-11: FOV Hor+ (en vertical se ven 90° en horizontal; en apaisado, 72° en vertical). La cámara no está a la
//     vista, así que se lee de PerspectiveCamera.updateProjectionMatrix (envoltura instalada en la página).
//   - La capa táctil solo en los móviles, y sus botones no tapan la mira; el botón Empezar cabe en la pantalla.
// Y en la 2D (también a 667x375, sin fase 3D):
//   - CTL-02 (G5-02): en horizontal (844x390 y 667x375) los botones táctiles de la aventura caben en la ventana sin
//     desplazarse y se ve ≥ 90 % del lienzo; en vertical (390x844) siguen debajo de la escena, como antes.
//   - DEC-9 (G5-03): el HUD de la aventura no baja de 12 px; a 390 px el lienzo de la arena deja 16 ± 1 px a cada lado,
//     su HUD (y la pausa compacta) no baja de 12 px CSS (__ceniza.hudFuentePx) y los botones del título miden ≥ 44 px.
//   - CTL-05 (G5-04): en la arena, D mantenida + pérdida del foco + reanudar sin teclas: el viajero no se mueve.
// Y los paneles de la aventura (a 1280x720, 390x844 y 844x390, con un Ceniza3D falso para llegar al resumen):
//   - pausa (P), fogata (E) y resumen de la victoria (DEC-6): al abrirse se desplazan a la vista. La pausa y el
//     resumen caben enteros con todos sus botones; la fogata empieza dentro de la ventana con su primer botón
//     (Descansar) visible. Al cerrar la pausa y la fogata, #aventura vuelve a su desplazamiento de antes. Antes se
//     abrían por debajo del borde (fogata en y 691 de 720, resumen en 720) sin desplazar.
// Y el modo de prueba (DEC-7, G6-01): window.__ceniza y CENIZA_TEST solo existen si el parámetro prueba vale "1"
// (?prueba=1, también junto a otros parámetros); sin él, con ?noprueba=10 o con ?prueba=10 no existen.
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
const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
};
// Pantallas: escritorio con ratón y dos móviles táctiles (en vertical y en apaisado), con densidades distintas.
// solo2d: sin la fase 3D (la de 844x390 ya cubre el apaisado).
const PANTALLAS = [
  { nombre: "1280x720", viewport: { width: 1280, height: 720 }, movil: false, dpr: 1 },
  { nombre: "390x844", viewport: { width: 390, height: 844 }, movil: true, dpr: 2 },
  { nombre: "844x390", viewport: { width: 844, height: 390 }, movil: true, dpr: 3 },
  { nombre: "667x375", viewport: { width: 667, height: 375 }, movil: true, dpr: 2, solo2d: true },
];
const TOLERANCIA_PX = 2;

const resultados = [];
function registrar(ok, texto) {
  resultados.push({ ok, texto });
  console.log((ok ? "OK    " : "FALLO ") + texto);
}

// Sirve la carpeta docs/ por HTTP local. Solo entrega archivos que estén dentro de esa carpeta.
function servir(raiz) {
  return new Promise((resolver, rechazar) => {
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
    servidor.on("error", rechazar);
    servidor.listen(Number(process.env.CENIZA_PUERTO) || 0, "127.0.0.1", () => resolver(servidor));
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

const modo = (p) => p.evaluate(() => globalThis.CENIZA_TEST.estado().modo);

// Cierra cuadros de historia (E), de controles (Escape) y la pausa 2D hasta volver al juego o llegar a la fase 3D.
async function pasarCuadros(p, hasta, intentos = 60) {
  for (let i = 0; i < intentos; i++) {
    if (await hasta()) return true;
    const m = await modo(p);
    if (m === "historia") await p.keyboard.press("KeyE");
    else if (m === "ayuda" || m === "pausa") await p.keyboard.press("Escape");
    await p.waitForTimeout(40);
  }
  return hasta();
}

// Abre la aventura con V desde el título y pasa los cuadros hasta el modo juego.
async function abrirAventura(p) {
  await p.keyboard.press("KeyV");
  await p.waitForFunction(() => !!globalThis.CENIZA_TEST, null, { timeout: 20000 });
  const enJuego = await pasarCuadros(p, async () => (await modo(p)) === "juego");
  if (!enJuego) throw new Error("la aventura no llega al modo juego (modo " + (await modo(p)) + ")");
  await p.waitForTimeout(200);
}

// G5-02 y G5-03 en la aventura 2D: lienzo visible, botones táctiles en la ventana y letra del HUD.
async function comprobarAventura2D(p, pant) {
  const d = await p.evaluate(() => {
    const caja = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const tactil = document.querySelector(".av-tactil");
    const visibles = (sel) => Array.from(document.querySelectorAll(sel)).filter((e) => e.getBoundingClientRect().width > 0);
    return {
      vw: innerWidth, vh: innerHeight,
      lienzo: caja(document.querySelector(".av-canvas")),
      botones: tactil ? Array.from(tactil.querySelectorAll(".av-boton")).map((b) => ({ texto: b.textContent, ...caja(b) })) : [],
      posicionTactil: tactil ? getComputedStyle(tactil).position : null,
      desplazado: document.getElementById("aventura").scrollTop,
      fuenteHud: Math.min(...visibles(".av-hud span, .av-hud .av-boton").map((e) => parseFloat(getComputedStyle(e).fontSize))),
    };
  });
  const n = pant.nombre;
  registrar(d.fuenteHud >= 12, `${n}: el HUD de la aventura no baja de 12 px (${d.fuenteHud} px)`);
  if (!pant.movil) return;
  const L = d.lienzo;
  const ancho = Math.max(0, Math.min(L.right, d.vw) - Math.max(L.left, 0));
  const alto = Math.max(0, Math.min(L.bottom, d.vh) - Math.max(L.top, 0));
  const visible = (ancho * alto) / (L.width * L.height);
  const fuera = d.botones.filter((b) => b.left < 0 || b.top < 0 || b.right > d.vw || b.bottom > d.vh).map((b) => b.texto);
  registrar(d.botones.length >= 8, `${n}: botones táctiles de la aventura (${d.botones.length}: ${d.botones.map((b) => b.texto).join(", ")})`);
  if (pant.viewport.width > pant.viewport.height) {
    registrar(fuera.length === 0 && d.desplazado === 0,
      `${n}: los ${d.botones.length} botones táctiles caben sin desplazar${fuera.length ? " (fuera: " + fuera.join(", ") + ")" : ""}`);
    registrar(visible >= 0.9, `${n}: se ve el ${(visible * 100).toFixed(1)} % del lienzo 2D (${L.width.toFixed(0)}x${L.height.toFixed(0)})`);
  } else {
    // En vertical, como antes: la fila de botones va en el flujo, debajo de la escena.
    registrar(d.posicionTactil === "static" && d.botones.every((b) => b.top >= L.bottom),
      `${n}: los botones táctiles siguen debajo de la escena (posición ${d.posicionTactil})`);
  }
}

// G5-03 y G5-04 en la arena (otra carga de la página: __ceniza.step deja el bucle en modo manual).
async function comprobarArena(p, pant, origen) {
  await p.goto(origen + "/index.html?prueba=1");
  await p.waitForTimeout(300);
  const n = pant.nombre;
  const t = await p.evaluate(() => {
    const r = document.getElementById("c").getBoundingClientRect();
    return { izq: r.left, der: innerWidth - r.right, zonas: globalThis.__ceniza.zonasTitulo() };
  });
  if (pant.viewport.width < 700 && pant.viewport.width < pant.viewport.height) {
    // En vertical manda el ancho: 16 px por lado (en horizontal manda el alto y sobra a los lados).
    registrar(Math.abs(t.izq - 16) <= 1 && Math.abs(t.der - 16) <= 1, `${n}: la arena deja 16 ± 1 px a cada lado (${t.izq.toFixed(1)} y ${t.der.toFixed(1)})`);
  }
  const bajas = t.zonas.filter((z) => z.alto < 44 - 1e-6);
  registrar(bajas.length === 0, `${n}: botones del título con zona de ≥ 44 px CSS${bajas.length ? " (bajos: " + bajas.map((z) => z.id + " " + z.alto.toFixed(1)).join(", ") + ")" : ""}`);
  await p.evaluate(() => { globalThis.__ceniza.go("play"); globalThis.__ceniza.step(2); });
  const fuenteJuego = await p.evaluate(() => globalThis.__ceniza.hudFuentePx);
  registrar(fuenteJuego >= 12 - 1e-6, `${n}: HUD de la arena con letra mínima de ${fuenteJuego.toFixed(2)} px CSS (≥ 12)`);
  // CTL-05: D mantenida, la ventana pierde el foco (pausa) y se reanuda con P sin volver a tocar D.
  await p.keyboard.down("KeyD");
  const xa = await p.evaluate(() => globalThis.__ceniza.S.p.x);
  await p.evaluate(() => globalThis.__ceniza.step(20));
  const xb = await p.evaluate(() => globalThis.__ceniza.S.p.x);
  await p.evaluate(() => window.dispatchEvent(new Event("blur")));
  const enPausa = await p.evaluate(() => { globalThis.__ceniza.step(1); return globalThis.__ceniza.mode; });
  const fuentePausa = await p.evaluate(() => globalThis.__ceniza.hudFuentePx);
  registrar(fuentePausa >= 12 - 1e-6, `${n}: con la pausa encima, la letra mínima sigue en ${fuentePausa.toFixed(2)} px CSS`);
  await p.keyboard.press("KeyP");
  // Medio segundo para que se frene la inercia que traía; después no debe moverse en otro medio segundo.
  const x1 = await p.evaluate(() => { globalThis.__ceniza.step(32); return globalThis.__ceniza.S.p.x; });
  const sigue = await p.evaluate(() => { globalThis.__ceniza.step(30); return { x: globalThis.__ceniza.S.p.x, mode: globalThis.__ceniza.mode }; });
  await p.keyboard.up("KeyD");
  registrar(xb > xa + 5 && enPausa === "pause" && sigue.mode === "play" && Math.abs(sigue.x - x1) < 1,
    `${n}: arena, D mantenida y pérdida del foco: al reanudar no anda sola (x ${xa.toFixed(0)} → ${xb.toFixed(0)}; pausa «${enPausa}»; tras reanudar ${x1.toFixed(1)} → ${sigue.x.toFixed(1)})`);
}

// Vence al jefe X y pasa los cuadros hasta que Ceniza3D monta su raíz (con la aventura ya abierta).
async function entrar3D(p) {
  const jefe = await p.evaluate(() => {
    const T = globalThis.CenizaMundo.TIPOS_ENEMIGO;
    return Object.keys(T).find((id) => T[id].jefeX === true) || "guardian-chatarra";
  });
  const r = await p.evaluate((j) => globalThis.CENIZA_TEST.vencerJefe(j), jefe);
  if (!r || !r.ok || r.faseActual !== "3d") throw new Error("vencerJefe no pasa a la fase 3D: " + JSON.stringify(r));
  // El guardado del cuadro de caída ya pide three.js y shooter3d.js: se esperan antes de cerrar los cuadros, para que
  // la fase 3D arranque (si no, la aventura avisa y vuelve a 2D). En cuanto están, se envuelve la cámara.
  await p.waitForFunction(() => !!(globalThis.Ceniza3D && globalThis.THREE), null, { timeout: 30000 });
  await p.evaluate(() => {
    const P = globalThis.THREE.PerspectiveCamera.prototype;
    if (P.__envuelto) return;
    const original = P.updateProjectionMatrix;
    P.updateProjectionMatrix = function () {
      globalThis.__camara = { fov: this.fov, aspect: this.aspect };
      return original.apply(this, arguments);
    };
    P.__envuelto = true;
  });
  const montada = await pasarCuadros(p, () => p.evaluate(() => !!document.querySelector(".ceniza3d-raiz")));
  if (!montada) throw new Error("la fase 3D no se monta (modo " + (await modo(p)) + ")");
  await p.waitForTimeout(300);
}

// Medidas del lienzo, de la cámara, de la mira y de los botones táctiles.
function medir(p) {
  return p.evaluate(() => {
    const cv = document.querySelector(".ceniza3d-canvas");
    const r = cv.getBoundingClientRect();
    const raiz = document.querySelector(".ceniza3d-raiz");
    const mira = document.querySelector(".ceniza3d-mira").getBoundingClientRect();
    const tactil = raiz.classList.contains("ceniza3d-raiz-tactil");
    const botones = Array.from(document.querySelectorAll(".ceniza3d-tactil-btn")).map((b) => {
      const q = b.getBoundingClientRect();
      return { texto: b.textContent, left: q.left, top: q.top, right: q.right, bottom: q.bottom, visible: q.width > 0 && q.height > 0 };
    });
    const empezar = document.querySelector(".ceniza3d-boton").getBoundingClientRect();
    return {
      vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
      css: { left: r.left, top: r.top, width: r.width, height: r.height },
      buf: { width: cv.width, height: cv.height },
      camara: globalThis.__camara || null,
      mira: { left: mira.left, top: mira.top, right: mira.right, bottom: mira.bottom },
      tactil, botones,
      empezar: { top: empezar.top, bottom: empezar.bottom, left: empezar.left, right: empezar.right },
      pausaVisible: getComputedStyle(document.querySelector(".ceniza3d-pausa")).display !== "none",
    };
  });
}

// Caja de un panel de la aventura visible (por su aria-label) y de sus botones, con el desplazamiento de #aventura.
function medirPanel(p, etiqueta) {
  return p.evaluate((et) => {
    const panel = Array.from(document.querySelectorAll(".av-panel")).find((e) => e.getAttribute("aria-label") === et);
    const caja = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
    const visible = !!panel && getComputedStyle(panel).display !== "none";
    return {
      visible, vw: innerWidth, vh: innerHeight, scrollTop: document.getElementById("aventura").scrollTop,
      caja: visible ? caja(panel) : null,
      botones: visible ? Array.from(panel.querySelectorAll("button")).filter((b) => b.getBoundingClientRect().height > 0)
        .map((b) => ({ texto: b.textContent, ...caja(b) })) : [],
    };
  }, etiqueta);
}
const dentro = (c, d) => c.top >= -0.5 && c.bottom <= d.vh + 0.5 && c.left >= -0.5 && c.right <= d.vw + 0.5;

// Pausa, fogata y resumen de la victoria (ver la cabecera). Otra carga de la página con un Ceniza3D falso.
async function comprobarPaneles(navegador, origen, pant) {
  const n = pant.nombre;
  const contexto = await navegador.newContext({
    viewport: pant.viewport, deviceScaleFactor: pant.dpr, isMobile: pant.movil, hasTouch: pant.movil,
  });
  const p = await contexto.newPage();
  const errores = [];
  p.on("pageerror", (e) => errores.push(e.message));
  await p.route((url) => url.origin !== origen, (ruta) => ruta.abort());
  try {
    await p.goto(origen + "/index.html?prueba=1");
    await p.evaluate(() => {
      globalThis.__f3d = { op: null, sector: "S1", fin: false };
      globalThis.Ceniza3D = {
        start(op) {
          const f = globalThis.__f3d;
          f.op = op;
          f.sector = op.sectorInicial;
          return { estado: () => ({ sector: f.sector, fase: null, terminado: f.fin }), pausar() {}, reanudar() {}, destruir() {} };
        },
      };
    });
    await p.waitForTimeout(200);
    await abrirAventura(p);
    // Pausa: entera y con sus botones en la ventana; al cerrarla, el desplazamiento vuelve.
    const antes = await p.evaluate(() => document.getElementById("aventura").scrollTop);
    await p.keyboard.press("KeyP");
    await p.waitForTimeout(150);
    const pausa = await medirPanel(p, "Pausa");
    const pausaFuera = pausa.botones.filter((b) => !dentro(b, pausa)).map((b) => b.texto);
    registrar(pausa.visible && dentro(pausa.caja, pausa) && pausaFuera.length === 0,
      `${n}: el panel de pausa se ve entero (y ${pausa.caja && pausa.caja.top.toFixed(0)}-${pausa.caja && pausa.caja.bottom.toFixed(0)} de ${pausa.vh}, ` +
      `${pausa.botones.length} botones${pausaFuera.length ? "; fuera: " + pausaFuera.join(", ") : ""})`);
    await p.keyboard.press("KeyP");
    await p.waitForTimeout(150);
    const trasPausa = await p.evaluate(() => document.getElementById("aventura").scrollTop);
    registrar(trasPausa === antes, `${n}: al cerrar la pausa, #aventura vuelve a su desplazamiento (${antes} → ${trasPausa})`);
    // Fogata de Z1.1: E junto a ella, su cuadro y el panel.
    await p.evaluate(() => globalThis.CENIZA_TEST.colocar(110, 430));
    await p.waitForTimeout(150);
    await p.keyboard.press("KeyE");
    await pasarCuadros(p, async () => (await modo(p)) === "fogata");
    await p.waitForTimeout(150);
    const fogata = await medirPanel(p, "Fogata");
    const primero = fogata.botones[0];
    registrar(fogata.visible && fogata.caja.top >= -0.5 && fogata.caja.top < fogata.vh && primero && dentro(primero, fogata),
      `${n}: el panel de fogata empieza en la ventana (y ${fogata.caja && fogata.caja.top.toFixed(0)} de ${fogata.vh}) y se ve «${primero && primero.texto}»`);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(150);
    const trasFogata = await p.evaluate(() => ({ st: document.getElementById("aventura").scrollTop, m: globalThis.CENIZA_TEST.estado().modo }));
    registrar(trasFogata.m === "juego" && trasFogata.st === antes, `${n}: al cerrar la fogata, #aventura vuelve a su desplazamiento (${trasFogata.st})`);
    // Resumen: jefe X, fase 3D falsa, victoria, 4,5 s de espera (D17) y el cuadro final.
    await p.evaluate(() => {
      const T = globalThis.CenizaMundo.TIPOS_ENEMIGO;
      globalThis.CENIZA_TEST.vencerJefe(Object.keys(T).find((id) => T[id].jefeX === true));
    });
    await pasarCuadros(p, async () => (await modo(p)) === "tres_d" && (await p.evaluate(() => !!globalThis.__f3d.op)));
    await p.evaluate(() => {
      const f = globalThis.__f3d;
      f.sector = "COLOSO";
      f.fin = true;
      f.op.onVictoria({ resultado: "victoria", tiempo: 60, enemigosDerrotados: 5, arma: "rifle", bajasPorArma: { rifle: 4, escopeta: 0, plasma: 0 } });
    });
    await p.waitForTimeout(4700);
    await pasarCuadros(p, async () => (await modo(p)) === "victoria");
    await p.waitForTimeout(200);
    const resumen = await medirPanel(p, "Resumen de la partida");
    const resumenFuera = resumen.botones.filter((b) => !dentro(b, resumen)).map((b) => b.texto);
    const nombres = resumen.botones.map((b) => b.texto);
    registrar(resumen.visible && dentro(resumen.caja, resumen) && nombres.includes("Epílogo") && nombres.includes("Volver al título") && resumenFuera.length === 0,
      `${n}: el resumen de la victoria se ve entero con «Epílogo» y «Volver al título» (y ${resumen.caja && resumen.caja.top.toFixed(0)}-` +
      `${resumen.caja && resumen.caja.bottom.toFixed(0)} de ${resumen.vh}${resumenFuera.length ? "; fuera: " + resumenFuera.join(", ") : ""})`);
    registrar(errores.length === 0, `${n}: paneles sin errores de página${errores.length ? " (" + errores.join(" | ") + ")" : ""}`);
  } catch (err) {
    registrar(false, `${n}: paneles: ${err.message}`);
  } finally {
    await contexto.close();
  }
}

const cerca = (a, b) => Math.abs(a - b) <= TOLERANCIA_PX;
const fovHorizontal = (fov, aspect) => (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * aspect) * 180) / Math.PI;
const solapan = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function comprobarTamano(nombre, d) {
  registrar(cerca(d.css.left, 0) && cerca(d.css.top, 0) && cerca(d.css.width, d.vw) && cerca(d.css.height, d.vh),
    `${nombre}: el lienzo ocupa la ventana (${d.css.width}x${d.css.height} en ${d.vw}x${d.vh}, desde ${d.css.left},${d.css.top})`);
  const k = Math.min(d.dpr, 2); // shooter3d.js limita la densidad a 2
  const kx = d.buf.width / d.css.width, ky = d.buf.height / d.css.height;
  registrar(Math.abs(kx - k) < 0.01 && Math.abs(ky - k) < 0.01,
    `${nombre}: búfer ${d.buf.width}x${d.buf.height} = CSS x ${k} en los dos ejes (x${kx.toFixed(3)}, x${ky.toFixed(3)}; sin aplastar)`);
}

// G6-01 (DEC-7, P1-#97): los ganchos de prueba de la arena (window.__ceniza) y de la aventura (CENIZA_TEST) solo
// existen con el parámetro prueba exactamente igual a "1". Antes bastaba con que la URL contuviera «prueba=1».
async function comprobarModoPrueba(navegador, origen) {
  const casos = [
    { consulta: "", espera: false },
    { consulta: "?noprueba=10", espera: false },
    { consulta: "?prueba=10", espera: false },
    { consulta: "?x=1#prueba=1", espera: false },
    { consulta: "?sector=S1&prueba=1", espera: true },
  ];
  for (const c of casos) {
    const contexto = await navegador.newContext({ viewport: { width: 1280, height: 720 } });
    const p = await contexto.newPage();
    const errores = [];
    p.on("pageerror", (e) => errores.push(e.message));
    await p.route((url) => url.origin !== origen, (ruta) => ruta.abort());
    try {
      await p.goto(origen + "/index.html" + c.consulta);
      await p.waitForTimeout(200);
      const arena = await p.evaluate(() => typeof globalThis.__ceniza);
      // Abre la aventura (V) y espera a que esté montada para mirar CENIZA_TEST.
      await p.keyboard.press("KeyV");
      await p.waitForFunction(() => !!globalThis.CenizaAventuraUI && document.getElementById("aventura").hidden === false,
        null, { timeout: 20000 });
      await p.waitForTimeout(200);
      const aventura = await p.evaluate(() => typeof globalThis.CENIZA_TEST);
      const nombre = "modo de prueba con «index.html" + c.consulta + "»";
      registrar((arena === "object") === c.espera && (aventura === "object") === c.espera && errores.length === 0,
        `${nombre}: window.__ceniza ${arena}, CENIZA_TEST ${aventura} (${c.espera ? "deben existir" : "no deben existir"})` +
        (errores.length ? " (errores: " + errores.join(" | ") + ")" : ""));
    } catch (err) {
      registrar(false, `modo de prueba con «index.html${c.consulta}»: ${err.message}`);
    } finally {
      await contexto.close();
    }
  }
}

// Enlace de registro en el título tras la victoria (#reg.en-titulo, arriba a la izquierda): no se monta sobre los
// botones de arriba a la derecha (#top: sonido y GitHub) en ningún ancho; bajo 400 px va debajo de ellos.
async function comprobarRegistroTitulo(navegador, origen) {
  // 360 px: aun con las fuentes de reserva (aquí no se descargan las de Google, más anchas) el enlace se montaría sin el cambio.
  for (const viewport of [{ width: 360, height: 640 }, { width: 375, height: 667 }, { width: 390, height: 844 }, { width: 1280, height: 720 }]) {
    const nombre = viewport.width + "x" + viewport.height;
    const contexto = await navegador.newContext({ viewport });
    const p = await contexto.newPage();
    await p.route((url) => url.origin !== origen, (ruta) => ruta.abort());
    try {
      await p.goto(origen + "/index.html");
      await p.waitForTimeout(300);
      // Mismas clases que pone syncReg con el registro de la victoria en el título.
      const d = await p.evaluate(() => {
        const reg = document.getElementById("reg");
        reg.classList.add("show", "en-titulo");
        reg.removeAttribute("style");
        const caja = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
        return { reg: caja(reg), top: caja(document.getElementById("top")), vw: innerWidth, vh: innerHeight };
      });
      const tocan = solapan(d.reg, d.top);
      const dentro = d.reg.left >= 0 && d.reg.top >= 0 && d.reg.right <= d.vw && d.reg.bottom <= d.vh;
      registrar(!tocan && dentro,
        `${nombre}: el registro del título (${d.reg.left.toFixed(0)}-${d.reg.right.toFixed(0)}, y ${d.reg.top.toFixed(0)}) no se monta sobre ` +
        `sonido y GitHub (${d.top.left.toFixed(0)}-${d.top.right.toFixed(0)}, y ${d.top.top.toFixed(0)}-${d.top.bottom.toFixed(0)})`);
    } catch (err) {
      registrar(false, `${nombre}: registro del título: ${err.message}`);
    } finally {
      await contexto.close();
    }
  }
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
  let navegador = null;
  try {
    navegador = await lanzarNavegador(chromium);
    for (const pant of PANTALLAS) {
      const contexto = await navegador.newContext({
        viewport: pant.viewport, deviceScaleFactor: pant.dpr, isMobile: pant.movil, hasTouch: pant.movil,
      });
      const p = await contexto.newPage();
      const errores = [];
      p.on("pageerror", (e) => errores.push(e.message));
      // Sin red externa: la página pide fuentes de Google, que aquí no hacen falta.
      await p.route((url) => url.origin !== origen, (ruta) => ruta.abort());
      try {
        await p.goto(origen + "/index.html?prueba=1");
        await p.waitForTimeout(300);
        await abrirAventura(p);
        await comprobarAventura2D(p, pant);
        if (pant.solo2d) {
          await comprobarArena(p, pant, origen);
          registrar(errores.length === 0, `${pant.nombre}: sin errores de página${errores.length ? " (" + errores.join(" | ") + ")" : ""}`);
          continue;
        }
        await entrar3D(p);
        const d = await medir(p);
        comprobarTamano(pant.nombre, d);
        // CTL-11: FOV Hor+.
        if (!d.camara) {
          registrar(false, `${pant.nombre}: no se pudo leer la cámara`);
        } else {
          const h = fovHorizontal(d.camara.fov, d.camara.aspect);
          registrar(Math.abs(d.camara.aspect - d.css.width / d.css.height) < 0.01,
            `${pant.nombre}: aspecto de la cámara ${d.camara.aspect.toFixed(3)} = el del lienzo visible`);
          if (pant.viewport.width < pant.viewport.height) {
            registrar(h >= 89, `${pant.nombre}: FOV Hor+ en vertical, ${h.toFixed(1)}° en horizontal (${d.camara.fov.toFixed(1)}° vertical)`);
          } else {
            registrar(Math.abs(d.camara.fov - 72) < 1e-6, `${pant.nombre}: FOV vertical de 72° (${h.toFixed(1)}° en horizontal)`);
          }
        }
        // Capa táctil: solo en los móviles; sus botones no tapan la mira.
        registrar(d.tactil === pant.movil, `${pant.nombre}: capa táctil ${pant.movil ? "visible" : "oculta"} (${d.tactil ? "visible" : "oculta"})`);
        if (pant.movil) {
          const visibles = d.botones.filter((b) => b.visible);
          const tapan = visibles.filter((b) => solapan(b, d.mira)).map((b) => b.texto);
          const textos = visibles.map((b) => b.texto);
          const esperados = ["Disparar", "Saltar", "Recargar", "Arma", "II"];
          registrar(esperados.every((t) => textos.includes(t)) && tapan.length === 0,
            `${pant.nombre}: botones ${textos.join(", ")}; ninguno tapa la mira${tapan.length ? " (tapan: " + tapan.join(", ") + ")" : ""}`);
          const fuera = visibles.filter((b) => b.left < 0 || b.top < 0 || b.right > d.vw || b.bottom > d.vh).map((b) => b.texto);
          registrar(fuera.length === 0, `${pant.nombre}: los botones táctiles caben en la pantalla${fuera.length ? " (fuera: " + fuera.join(", ") + ")" : ""}`);
          // Botón II con el dedo: el tap pausa y el click que el navegador genera al levantar el dedo (cae en la capa de
          // pausa, que aparece encima) no reanuda. Un tap en la capa, fuera de la caja, sí reanuda.
          const pausaVisible = () => p.evaluate(() => getComputedStyle(document.querySelector(".ceniza3d-pausa")).display !== "none");
          await p.tap(".ceniza3d-pausa .ceniza3d-boton");   // Empezar
          await p.waitForTimeout(200);
          const jugando = !(await pausaVisible());
          await p.tap(".ceniza3d-tactil-pausa");
          await p.waitForTimeout(600);
          const pausadaTrasTap = await pausaVisible();
          await p.touchscreen.tap(4, Math.round(pant.viewport.height / 2));
          await p.waitForTimeout(300);
          const reanudada = !(await pausaVisible());
          registrar(jugando && pausadaTrasTap && reanudada,
            `${pant.nombre}: un tap en II pausa la fase 3D y sigue en pausa (${pausadaTrasTap}); un tap en la capa reanuda (${reanudada})`);
        }
        registrar(d.pausaVisible && d.empezar.top >= 0 && d.empezar.bottom <= d.vh && d.empezar.left >= 0 && d.empezar.right <= d.vw,
          `${pant.nombre}: el botón Empezar de la pausa cabe en la pantalla`);
        // Al cambiar el tamaño de la ventana, el lienzo y su búfer lo siguen (ResizeObserver sobre la raíz).
        const otro = { width: pant.viewport.width - 100, height: pant.viewport.height - 60 };
        await p.setViewportSize(otro);
        await p.waitForTimeout(400);
        const d2 = await medir(p);
        comprobarTamano(pant.nombre + " → " + otro.width + "x" + otro.height, d2);
        await p.setViewportSize(pant.viewport);
        await comprobarArena(p, pant, origen);
        registrar(errores.length === 0, `${pant.nombre}: sin errores de página${errores.length ? " (" + errores.join(" | ") + ")" : ""}`);
      } catch (err) {
        registrar(false, `${pant.nombre}: ${err.message}`);
      } finally {
        await contexto.close();
      }
      if (!pant.solo2d) await comprobarPaneles(navegador, origen, pant);
    }
    await comprobarModoPrueba(navegador, origen);
    await comprobarRegistroTitulo(navegador, origen);
  } finally {
    if (navegador) await navegador.close();
    await new Promise((r) => servidor.close(r));
  }
  const fallos = resultados.filter((r) => !r.ok).length;
  console.log(`\n${resultados.length - fallos}/${resultados.length} comprobaciones correctas`);
  process.exitCode = fallos === 0 ? 0 : 1;
}

main().catch((err) => {
  console.error("FALLO " + err.message);
  process.exitCode = 1;
});
