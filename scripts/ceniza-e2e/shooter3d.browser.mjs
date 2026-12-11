// Prueba de navegador de Ceniza3D (docs/ceniza/shooter3d.js) con Chromium y Playwright.
// Prueba de extremo a extremo: no entra en node --test (la suite unitaria está en scripts/ceniza-tests/).
// Ejecutar desde la raíz del repo: node scripts/ceniza-e2e/shooter3d.browser.mjs. Sale con código 0 si todo pasa; si no,
// con código 1 y un mensaje por cada comprobación fallida.
// Requisitos: Playwright (require("playwright") desde cualquier directorio) y Chromium. WebGL va por SwiftShader.
// Ruta de Chromium: variable CENIZA_CHROMIUM (opcional), después la de Playwright y /opt/pw-browsers/chromium.
// Las páginas de prueba se escriben en un directorio temporal (os.tmpdir(), que respeta TMPDIR) y se borran al final.
// Entradas: teclado y ratón de Playwright. El bot solo lee vista() y estado() para decidir qué pulsar; no llama a
// funciones internas. En modo de prueba el tiempo avanza con step(n) (1 fotograma = 1/60 s).

import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const THREE_JS = path.join(RAIZ, "docs", "ceniza", "vendor", "three.min.js");
const JUEGO_JS = path.join(RAIZ, "docs", "ceniza", "shooter3d.js");
const ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const VISOR = { width: 1280, height: 720 };
const CENTRO = { x: VISOR.width / 2, y: VISOR.height / 2 };
const SENSIBILIDAD = 0.0022;        // la misma que shooter3d.js: convierte el giro deseado en píxeles de cursor
const TRAMO = 22;                   // metros por tramo de pasillo (shooter3d.js, TRAMO)
const ALCANCE = { rifle: 60, escopeta: 14, plasma: 50 };
const ARMA_TECLA = { rifle: "Digit1", escopeta: "Digit2", plasma: "Digit3" };
const ARMA_SECTOR = { S1: "rifle", S2: "escopeta", S3: "plasma" };
const LIMITE_TIEMPO = 1800;         // segundos de juego
const LIMITE_SIN_AVANCE = 150;      // segundos de juego sin bajas, cambios de sector ni daño al Coloso
const MAX_PASOS = 60000;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const envolver = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const resultados = [];
const externas = [];      // peticiones http(s): deben ser 0 (CA-14)
const peticiones = [];    // todas las peticiones de las páginas de prueba
function registrar(ok, texto) {
  resultados.push({ ok, texto });
  console.log((ok ? "OK    " : "FALLO ") + texto);
}
function info(texto) {
  console.log("INFO  " + texto);
}

// Página de prueba: carga three.js y shooter3d.js por ruta absoluta (file://). La URL decide el modo de prueba.
function escribirPagina(dir) {
  const ruta = path.join(dir, "juego.html");
  fs.writeFileSync(ruta, `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Prueba CENIZA 3D</title>
<style>html,body{margin:0;background:#000}#c{position:relative;width:${VISOR.width}px;height:${VISOR.height}px}</style>
<script src="${pathToFileURL(THREE_JS).href}"></script>
<script src="${pathToFileURL(JUEGO_JS).href}"></script>
</head>
<body>
<div id="c"></div>
<script>
  window.__eventos = { victorias: [], caidas: [], salidas: [], xp: 0 };
  const q = new URLSearchParams(location.search);
  window.__juego = Ceniza3D.start({
    contenedor: document.getElementById("c"),
    sectorInicial: q.get("sector") || "S1",
    semilla: Number(q.get("semilla") || 7),
    // bonos=equipado: los del viajero equipado de la aventura (solo en el recorrido completo, ver comprobarRecorrido).
    bonos: q.get("bonos") === "equipado" ? { vida: 40, dano: 20 } : undefined,
    calidad: q.get("calidad") || undefined,
    onVictoria: (r) => window.__eventos.victorias.push(r),
    onCaida: (r) => window.__eventos.caidas.push(r),
    onSalir: (r) => window.__eventos.salidas.push(r),
    onXP: (n) => { window.__eventos.xp += n; },
  });
</script>
</body>
</html>
`);
  // Ronda 4: la misma página con el muestreo de cuerpos FOTO (prueba 18) instalado antes de que arranque el juego. Si se
  // instala después, en SwiftShader la calidad automática ya ha bajado a «baja» (la primera ventana de 4 s es muy lenta)
  // y la prueba no ve cuerpos con el material de FOTO antes de la bajada.
  const muestreo = `<script>
  window.__maxFoto = 0; window.__esc = null; window.__tam = 0; window.__rt = null; window.__nLienzo = 0;
  THREE.Object3D.prototype.onBeforeRender = function (r, e) {
    if (!e || !e.isScene) return;
    if (e !== window.__esc) { let n = 0; e.traverse(function () { n++; }); if (n > window.__tam) { window.__esc = e; window.__tam = n; } }
    if (e === window.__esc && r.getRenderTarget()) window.__rt = performance.now();
    if (e === window.__esc && !r.getRenderTarget()) window.__nLienzo = (window.__nLienzo || 0) + 1;
  };
  window.__cuenta = function () { let foto = 0, cuerpos = 0; if (!window.__esc) return null;
    window.__esc.traverseVisible(function (o) { if (!o.isMesh) return; const m = o.material;
      if (m && (m.isMeshStandardMaterial || m.isMeshLambertMaterial)) cuerpos++;
      if (m && typeof m.customProgramCacheKey === "function" && m.customProgramCacheKey() === "cuerpoFoto") foto++; });
    return { foto: foto, cuerpos: cuerpos }; };
  setInterval(function () { const c = window.__cuenta && window.__cuenta(); if (c && c.foto > window.__maxFoto) window.__maxFoto = c.foto; }, 100);
</script>`;
  const ancla = `<script src="${pathToFileURL(JUEGO_JS).href}"></script>`;
  fs.writeFileSync(path.join(dir, "juego-muestreo.html"), fs.readFileSync(ruta, "utf8").replace(ancla, muestreo + "\n" + ancla));
  return ruta;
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

// Abre una página de prueba. Registra sus peticiones y bloquea (y cuenta) las http(s).
async function abrirJuego(navegador, ruta, query, errores) {
  const pagina = await navegador.newPage({ viewport: VISOR });
  pagina.on("pageerror", (e) => errores.push("error de página: " + e.message));
  pagina.on("request", (r) => peticiones.push(r.url()));
  await pagina.route(/^https?:\/\//, (r) => {
    externas.push(r.request().url());
    r.abort();
  });
  await pagina.goto(pathToFileURL(ruta).href + (query ? "?" + query : ""));
  return pagina;
}

// Decodifica la captura en una página auxiliar y cuenta colores distintos y píxeles fuera del color dominante.
async function analizarPng(navegador, png) {
  const aux = await navegador.newPage();
  try {
    await aux.setContent("<!doctype html><canvas id='k'></canvas>");
    return await aux.evaluate(async (b64) => {
      const img = new Image();
      img.src = "data:image/png;base64," + b64;
      await img.decode();
      const c = document.getElementById("k");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      const datos = g.getImageData(0, 0, c.width, c.height).data;
      const cuenta = new Map();
      for (let i = 0; i < datos.length; i += 4) {
        const clave = (datos[i] << 16) | (datos[i + 1] << 8) | datos[i + 2];
        cuenta.set(clave, (cuenta.get(clave) || 0) + 1);
      }
      let total = 0, dominante = 0;
      for (const n of cuenta.values()) {
        total += n;
        if (n > dominante) dominante = n;
      }
      return { total, colores: cuenta.size, distintos: total - dominante };
    }, png.toString("base64"));
  } finally {
    await aux.close();
  }
}

// ---------------------------------------------------------------- bot (entradas reales)

// Fase 2 del Coloso (brazos). Todo el daño resta de los PV de la fase, pero la ventana solo se abre al romper un
// brazo (3500 PV cada uno). Por eso el bot fija un brazo hasta romperlo, en vez de repartir el daño entre los dos.
// Con la ventana abierta, el punto expuesto es el ojo. Las posiciones salen de vista(), como con los enemigos.
function objetivosFase2(c, b, j, ojo) {
  if (c.ventana > 0) {
    const ojoAbierto = c.partes.filter((p) => p.id === "ojo" && p.activa);
    if (ojoAbierto.length) return ojoAbierto;
  }
  const brazos = c.partes.filter((p) => p.id === "brazoI" || p.id === "brazoD");
  if (!brazos.length) return c.partes;
  if (!brazos.some((p) => p.id === b.brazoFijo)) {
    // Brazo nuevo: el que esté más cerca de la mira en este momento.
    let mejor = null;
    for (const p of brazos) {
      const dx = p.x - ojo.x, dy = p.y - ojo.y, dz = p.z - ojo.z;
      const dyaw = envolver(Math.atan2(-dx, -dz) - j.yaw), dpitch = Math.atan2(dy, Math.hypot(dx, dz)) - j.pitch;
      const d = Math.hypot(dyaw, dpitch);
      if (!mejor || d < mejor.d) mejor = { id: p.id, d: d };
    }
    b.brazoFijo = mejor.id;
  }
  return brazos.filter((p) => p.id === b.brazoFijo);
}

// Decide qué pulsar en este paso a partir de vista() y estado(). Devuelve teclas, mira, fuego y arma.
function decidir(v, e, b) {
  const j = v.jugador;
  const ojo = { x: j.x, y: j.y + 1.6, z: j.z };
  const plan = { teclas: new Set(), yaw: null, pitch: null, tecla: null, recargar: false };
  const vivos = v.enemigos.length + (v.coloso ? 1 : 0);
  const alcance = ALCANCE[e.arma] || 60;

  // Objetivo: el más alineado con la mira dentro del alcance. Las partes cerradas del Coloso se preapuntan sin disparar.
  const cands = [];
  for (const en of v.enemigos) {
    cands.push({ x: en.x, y: en.y, z: en.z, radio: en.radio, activa: true, cuerpo: en.tipo === "asalto" || en.tipo === "elite", nombre: en.tipo });
  }
  if (v.coloso) {
    const partes = v.coloso.fase === 2 ? objetivosFase2(v.coloso, b, j, ojo) : v.coloso.partes;
    for (const p of partes) cands.push({ x: p.x, y: p.y, z: p.z, radio: p.radio, activa: p.activa, cuerpo: false, nombre: "coloso " + p.id });
  }
  let mejor = null;
  for (const c of cands) {
    const dx = c.x - ojo.x, dy = c.y - ojo.y, dz = c.z - ojo.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > alcance) continue;
    const yawT = Math.atan2(-dx, -dz), pitchT = Math.atan2(dy, Math.hypot(dx, dz));
    const dyaw = envolver(yawT - j.yaw), dpitch = pitchT - j.pitch;
    const puntos = Math.hypot(dyaw, dpitch) + (c.activa ? 0 : 0.8) + 0.01 * dist - (c.cuerpo && dist < 4 ? 0.3 : 0);
    if (!mejor || puntos < mejor.puntos) {
      mejor = { c, yawT, pitchT, dyaw, dpitch, puntos, ang: Math.atan2(c.radio, dist) };
    }
  }
  // La mira de este paso (aplicar) se decide con el giro que produce el cursor; aquí solo se fija el objetivo.
  plan.yawActual = j.yaw;
  plan.pitchActual = j.pitch;
  if (mejor) {
    plan.yaw = mejor.yawT;
    plan.pitch = mejor.pitchT;
    plan.apunte = { yaw: mejor.yawT, pitch: mejor.pitchT, ang: 0.8 * mejor.ang, activa: mejor.c.activa };
  } else if (vivos > 0 || v.arena) {
    plan.yaw = 0.6 * Math.sin(e.tiempo * 0.5);   // barrido lento mientras no hay objetivo en alcance
    plan.pitch = 0;
  }

  // Arma: la del sector; en el Coloso, el rifle primero. Se cambia si no está en la mano. La escopeta (14 m) solo si
  // hay alguien a menos de 12 m: las torretas y exploradores del fondo del tramo se tiran con el rifle.
  let armaSector = ARMA_SECTOR[v.sector];
  if (armaSector === "escopeta" && !v.enemigos.some((en) => Math.hypot(en.x - j.x, en.z - j.z) < 12)) armaSector = "rifle";
  const orden = (v.arena ? ["rifle", "plasma", "escopeta"] : [armaSector, "rifle", "plasma", "escopeta"]).filter(Boolean);
  const deseada = orden.find((id) => e.armas.includes(id) && !b.vacia.has(id)) || e.arma;
  if (deseada && deseada !== e.arma && ARMA_TECLA[deseada]) plan.tecla = ARMA_TECLA[deseada];

  // Recarga cuando el cargador está vacío, o bajo y sin enemigos.
  const apuntando = !!(plan.apunte && plan.apunte.activa);
  if (e.municion && e.municion.reserva > 0) {
    if (e.municion.cargador === 0 || (!apuntando && e.municion.cargador <= 4 && vivos === 0)) plan.recargar = true;
  }

  // Movimiento: vector deseado en el mundo, que luego se traduce a WASD según la mirada.
  let mx = 0, mz = 0;
  const empujar = (x, z, w) => { mx += x * w; mz += z * w; };
  const hacia = (ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz) || 1;
    return [dx / d, dz / d];
  };
  for (const t of v.telegrafos) {
    const d = Math.hypot(j.x - t.x, j.z - t.z);
    if (t.t > 0 && d < 5) {
      // Hasta que expira el aviso. En el centro no hay dirección: se aleja hacia +z, el lado libre de la arena.
      const [ux, uz] = d < 0.3 ? [0, 1] : hacia(t.x, t.z, j.x, j.z);
      empujar(ux, uz, 4);
    }
  }
  // Cuerpo a cuerpo: se aparta de los asaltos (alcance 1,8 m) y de los élites (alcance 2,5 m) a menos de 3,2 m: los
  // golpes se preparan 0,35 s y fallan si el viajero ya no está a su alcance.
  for (const en of v.enemigos) {
    const radio = en.tipo === "elite" || en.tipo === "asalto" ? 3.2 : 0;
    const d = Math.hypot(j.x - en.x, j.z - en.z);
    if (d < radio) {
      const [ux, uz] = hacia(en.x, en.z, j.x, j.z);
      empujar(ux, uz, 1.5);
    }
  }
  // Élite a menos de 16 m: corre de lado respecto a él, cambiando de lado junto a las paredes. Su carga va recta hacia
  // donde estaba el viajero al terminar de prepararse (0,6 s): de lado, a 6,5 m/s, ya no está allí.
  let elite = null;
  for (const en of v.enemigos) {
    const d = Math.hypot(j.x - en.x, j.z - en.z);
    if (en.tipo === "elite" && d < 16 && (!elite || d < elite.d)) elite = { en, d };
  }
  if (elite) {
    const [ux, uz] = hacia(elite.en.x, elite.en.z, j.x, j.z);
    if (!b.lado) b.lado = 1;
    if (j.x * -uz * b.lado > 0 && Math.abs(j.x) > 4) b.lado = -b.lado;
    empujar(-uz * b.lado, ux * b.lado, 2);
  }
  // Balas enemigas que pasarían cerca en el próximo 1,8 s: esquivar hacia el lado con más margen.
  for (const bl of v.balas) {
    const sp2 = bl.vx * bl.vx + bl.vz * bl.vz;
    if (sp2 < 1e-6) continue;
    const t = ((j.x - bl.x) * bl.vx + (j.z - bl.z) * bl.vz) / sp2;
    if (t <= 0 || t > 1.8) continue;
    const cx = bl.x + bl.vx * t, cz = bl.z + bl.vz * t;
    if (Math.hypot(j.x - cx, j.z - cz) < 1.1) {
      const sp = Math.sqrt(sp2);
      const lx = -bl.vz / sp, lz = bl.vx / sp;
      const lado = (j.x - cx) * lx + (j.z - cz) * lz >= 0 ? 1 : -1;
      empujar(lx * lado, lz * lado, 3);
    }
  }
  if (!v.arena) {
    // Lejos de las paredes y de las columnas del pasillo (x = ±6,3; z = 6, -5, -16...), que paran los disparos.
    if (Math.abs(j.x) > 4.5) empujar(-Math.sign(j.x), 0, 2 * (Math.abs(j.x) - 4.5));
    for (let zc = 6; zc > -80; zc -= 11) {
      for (const xc of [-6.3, 6.3]) {
        const d = Math.hypot(j.x - xc, j.z - zc);
        if (d < 2.5) {
          const [ux, uz] = hacia(xc, zc, j.x, j.z);
          empujar(ux, uz, 2 * (2.5 - d));
        }
      }
    }
  }
  // Arena sin refugios (los misiles de la fase 2 llegan a todo el borde): el viajero orbita alrededor del centro de la
  // arena a 9 m, con el Coloso delante, y cambia de sentido a ritmo irregular (tramos de 4 s), porque el barrido
  // apunta con adelanto a quien corre siempre hacia el mismo lado. Con la vida baja va a por el botiquín de la arena.
  if (v.arena) {
    const tramoOrbita = Math.floor(e.tiempo / 4);
    const sentido = (tramoOrbita * 7919) % 3 === 0 ? -1 : (tramoOrbita % 2 ? 1 : -1);
    const ang = Math.atan2(j.x, j.z);
    const angObj = clamp(ang + sentido * 0.6, -1.2, 1.2);   // arco frontal: de -69° a 69° respecto al sur
    const ox = 9 * Math.sin(angObj), oz = 2 + 9 * Math.cos(angObj);
    empujar(clamp((ox - j.x) / 2, -1, 1), clamp((oz - j.z) / 2, -1, 1), 1);
    const botiquin = v.pickups.find((p) => p.tipo === "botiquin");
    if (botiquin && j.vida < 60) {
      const [ux, uz] = hacia(j.x, j.z, botiquin.x, botiquin.z);
      empujar(ux, uz, 1.5);
    }
  } else if (vivos > 0 || v.oleadaActiva >= 0) {
    // Se queda cerca de la entrada de la oleada activa, con los enemigos delante; la escopeta se acerca más.
    const zE = v.zonaPuerta !== null ? v.zonaPuerta + TRAMO : j.z;
    const zObj = zE - (e.arma === "escopeta" ? 5 : 1.5);
    empujar(0, clamp((zObj - j.z) / 1.5, -1, 1), 1);
    empujar(clamp((3.5 * Math.sin(e.tiempo * 0.7) - j.x) / 2, -1, 1), 0, 0.8);
  } else if (v.pickups.length && j.vida < 70) {
    let cercano = null;
    for (const p of v.pickups) {
      const d = Math.hypot(p.x - j.x, p.z - j.z);
      if (!cercano || d < cercano.d) cercano = { p, d };
    }
    const [ux, uz] = hacia(j.x, j.z, cercano.p.x, cercano.p.z);
    empujar(ux, uz, 1.2);
  } else {
    empujar(clamp(-j.x / 2, -1, 1), -1, 1);   // avanza por el pasillo hacia la siguiente puerta
  }
  const n = Math.hypot(mx, mz);
  if (n > 0.05) {
    const ux = mx / n, uz = mz / n, y = j.yaw;
    const f = -ux * Math.sin(y) - uz * Math.cos(y);
    const r = ux * Math.cos(y) - uz * Math.sin(y);
    if (f > 0.35) plan.teclas.add("KeyW");
    if (f < -0.35) plan.teclas.add("KeyS");
    if (r > 0.35) plan.teclas.add("KeyD");
    if (r < -0.35) plan.teclas.add("KeyA");
    if (plan.teclas.size) plan.teclas.add("ShiftLeft");
  }

  // Giro del cursor: cada píxel gira SENSIBILIDAD radianes (en sentido contrario).
  if (plan.yaw !== null) {
    plan.dx = -envolver(plan.yaw - j.yaw) / SENSIBILIDAD;
    plan.dy = -(plan.pitch - j.pitch) / SENSIBILIDAD;
  }
  plan.frames = vivos > 0 || v.arena ? 12 : 30;   // 0,2 s o 0,5 s de juego por paso
  // Con una bala o un misil a menos de 8 m, decide cada 4 fotogramas para esquivarlo a tiempo.
  if (v.balas.some((bl) => Math.hypot(bl.x - j.x, bl.z - j.z) < 8)) plan.frames = 4;
  return plan;
}

// Aplica el plan con entradas de Playwright: teclado (down/up/press) y ratón (move/down/up).
async function aplicar(pagina, plan, b) {
  // El cursor no puede salir de la ventana (unos ±1,4 rad de giro desde el centro). Si el giro pedido lo llevaría al
  // borde, el bot hace lo que haría un jugador con el ratón: pausa (Esc), lleva el cursor al centro (en pausa el
  // juego no gira) y reanuda con «Continuar». Antes suelta teclas y botón, que la pausa también suelta.
  if (plan.dx !== undefined) {
    const x = b.cursor.x + plan.dx, y = b.cursor.y + plan.dy;
    if (x < 100 || x > VISOR.width - 100 || y < 100 || y > VISOR.height - 100) {
      for (const k of [...b.teclas]) await pagina.keyboard.up(k);
      b.teclas.clear();
      if (b.fuego) {
        await pagina.mouse.up();
        b.fuego = false;
      }
      await pagina.keyboard.press("Escape");
      await pagina.mouse.move(CENTRO.x, CENTRO.y);
      b.cursor = { ...CENTRO };
      await pagina.locator(".ceniza3d-boton").first().focus();
      await pagina.keyboard.press("Enter");
      b.recentrados = (b.recentrados || 0) + 1;
    }
  }
  for (const k of [...b.teclas]) {
    if (!plan.teclas.has(k)) {
      await pagina.keyboard.up(k);
      b.teclas.delete(k);
    }
  }
  for (const k of plan.teclas) {
    if (!b.teclas.has(k)) {
      await pagina.keyboard.down(k);
      b.teclas.add(k);
    }
  }
  // Primero la mira: el disparo se decide con la vista que produce ese movimiento (el juego usa el mismo paso).
  const ox = b.cursor.x, oy = b.cursor.y;
  let nx = ox, ny = oy;
  if (plan.dx !== undefined && (Math.abs(plan.dx) >= 0.5 || Math.abs(plan.dy) >= 0.5)) {
    nx = clamp(Math.round(ox + plan.dx), 2, VISOR.width - 3);
    ny = clamp(Math.round(oy + plan.dy), 2, VISOR.height - 3);
  }
  if (nx !== ox || ny !== oy) {
    await pagina.mouse.move(nx, ny);
    b.cursor = { x: nx, y: ny };
  }
  let fuego = false;
  if (plan.apunte && plan.apunte.activa) {
    const yaw = plan.yawActual - (nx - ox) * SENSIBILIDAD;
    const pitch = plan.pitchActual - (ny - oy) * SENSIBILIDAD;
    fuego = Math.abs(envolver(plan.apunte.yaw - yaw)) < plan.apunte.ang && Math.abs(plan.apunte.pitch - pitch) < plan.apunte.ang;
  }
  if (fuego !== b.fuego) {
    if (fuego) await pagina.mouse.down();
    else await pagina.mouse.up();
    b.fuego = fuego;
  }
  if (plan.tecla) await pagina.keyboard.press(plan.tecla);
  if (plan.recargar) await pagina.keyboard.press("KeyR");
}

function describirAtasco(obs, motivo) {
  const e = obs.e, v = obs.v;
  const enemigos = v.enemigos.map((en) => {
    const d = Math.hypot(en.x - v.jugador.x, en.z - v.jugador.z).toFixed(1);
    return en.tipo + " a " + d + " m (" + Math.ceil(en.vida) + " PV" + (en.escudo > 0 ? " + " + Math.ceil(en.escudo) + " escudo" : "") + ")";
  });
  const coloso = v.coloso ? "; Coloso fase " + v.coloso.fase + ", PV restantes " + Math.round(v.coloso.pool) + ", ventana " + v.coloso.ventana.toFixed(1) + " s" : "";
  return motivo + " en " + e.sector + " (objetivo: " + e.objetivo + "); vida " + e.vida + "/" + e.vidaMax +
    "; arma " + e.arma + " " + JSON.stringify(e.municion) + "; enemigos vivos " + enemigos.length +
    (enemigos.length ? " [" + enemigos.slice(0, 6).join(", ") + "]" : "") + coloso;
}

// Pulsa "Empezar" sin mover el cursor al reanudar: el giro del modo de prueba parte de la última posición del
// cursor vista en pausa, así que el cursor se deja en el centro antes (el juego ignora el ratón en pausa).
async function arrancar(pagina) {
  await pagina.mouse.move(CENTRO.x, CENTRO.y);
  await pagina.locator(".ceniza3d-boton").first().focus();
  await pagina.keyboard.press("Enter");
}

// Juega con el bot hasta el final (victoria, caída, límite o atasco). El tiempo lo marca step(n).
async function jugar(pagina) {
  await pagina.mouse.move(CENTRO.x, CENTRO.y);
  const leer = () => pagina.evaluate(() => ({ e: globalThis.__juego.estado(), v: globalThis.__juego.vista() }));
  let obs = await leer();
  const b = { teclas: new Set(), fuego: false, cursor: { ...CENTRO }, vacia: new Set(), brazoFijo: null };
  const hitos = [];
  let sectorPrev = obs.e.sector, derrotadosPrev = obs.e.enemigosDerrotados;
  let poolPrev = obs.v.coloso ? obs.v.coloso.pool : null, fasePrev = obs.v.coloso ? obs.v.coloso.fase : null;
  // Telemetría del Coloso: brazos rotos en fase 2, ventanas abiertas y momento de entrar en la fase 2.
  const tele = { brazos: 0, ventanas: 0, faseDos: null, primerBrazo: null, faseMax: 0 };
  let brazosPrev = 0, ventanaPrev = 0;
  let ultimoAvance = obs.e.tiempo;
  let motivo = null, pasos = 0;
  // Fase 3: 1 s de juego después de entrar, se lee el giro de la visera (canvas.dataset.caraF3, solo en prueba).
  const f3 = { desde: null, cara: null };
  while (!obs.e.terminado) {
    if (++pasos > MAX_PASOS) { motivo = "límite de pasos"; break; }
    if (obs.e.tiempo > LIMITE_TIEMPO) { motivo = "límite de tiempo de juego"; break; }
    const e = obs.e;
    if (e.municion && e.municion.cargador === 0 && e.municion.reserva === 0) b.vacia.add(e.arma);
    const plan = decidir(obs.v, obs.e, b);
    await aplicar(pagina, plan, b);
    obs = await pagina.evaluate((n) => {
      const estado = globalThis.__juego.step(n);
      return { e: estado, v: globalThis.__juego.vista() };
    }, plan.frames);
    if (obs.e.sector !== sectorPrev) {
      hitos.push({ de: sectorPrev, a: obs.e.sector, tiempo: obs.e.tiempo, vida: obs.e.vida, derrotados: obs.e.enemigosDerrotados });
      sectorPrev = obs.e.sector;
      ultimoAvance = obs.e.tiempo;
    }
    if (obs.e.enemigosDerrotados !== derrotadosPrev) {
      derrotadosPrev = obs.e.enemigosDerrotados;
      ultimoAvance = obs.e.tiempo;
    }
    if (obs.v.coloso) {
      if (poolPrev !== null && obs.v.coloso.pool < poolPrev - 1e-9) ultimoAvance = obs.e.tiempo;
      if (fasePrev !== null && obs.v.coloso.fase !== fasePrev) ultimoAvance = obs.e.tiempo;
      const c = obs.v.coloso;
      const brazosVivos = c.partes.filter((p) => p.id === "brazoI" || p.id === "brazoD").length;
      if (c.fase === 2 && fasePrev !== 2) tele.faseDos = obs.e.tiempo;
      if (c.fase === 2 && fasePrev === 2 && brazosVivos < brazosPrev) {
        tele.brazos += brazosPrev - brazosVivos;
        if (tele.primerBrazo === null) tele.primerBrazo = obs.e.tiempo;
      }
      if (c.fase === 2 && c.ventana > 0 && ventanaPrev <= 0) tele.ventanas += 1;
      if (c.fase > tele.faseMax) tele.faseMax = c.fase;
      if (c.fase === 3 && f3.desde === null) f3.desde = obs.e.tiempo;
      if (f3.desde !== null && f3.cara === null && obs.e.tiempo >= f3.desde + 1) {
        f3.cara = await pagina.evaluate(() => Number(document.querySelector(".ceniza3d-canvas").dataset.caraF3));
      }
      if (c.fase === 2) brazosPrev = brazosVivos;
      ventanaPrev = c.ventana;
      poolPrev = obs.v.coloso.pool;
      fasePrev = obs.v.coloso.fase;
    }
    if (obs.e.tiempo - ultimoAvance > LIMITE_SIN_AVANCE) { motivo = "atasco sin avance"; break; }
  }
  for (const k of [...b.teclas]) await pagina.keyboard.up(k);
  b.teclas.clear();
  if (b.fuego) await pagina.mouse.up();
  return { obs, hitos, pasos, motivo, tele, f3, recentrados: b.recentrados || 0, motivoFin: motivo || (obs.e.terminado ? obs.e.resultado : null) };
}

function describirTelemetria(t) {
  return "fase máxima vista " + t.faseMax + ", brazos rotos " + t.brazos + ", ventanas abiertas en fase 2 " + t.ventanas +
    (t.faseDos !== null ? ", fase 2 desde los " + t.faseDos.toFixed(1) + " s de juego" : ", fase 2 no alcanzada") +
    (t.primerBrazo !== null ? ", primer brazo roto a los " + t.primerBrazo.toFixed(1) + " s" : "");
}

// ---------------------------------------------------------------- comprobaciones

// Espera a que el bucle de pantalla pinte n fotogramas (requestAnimationFrame), en vez de un tiempo fijo.
// Tope de 15 s: si la página no pinta, la comprobación que lo usa falla en lugar de quedarse colgada.
async function esperarFotogramas(pagina, n) {
  let temporizador = null;
  const tope = new Promise((resolver) => { temporizador = setTimeout(resolver, 15000); });
  try {
    await Promise.race([
      pagina.evaluate((cuenta) => new Promise((resolver) => {
        let restantes = cuenta;
        const paso = () => {
          restantes -= 1;
          if (restantes <= 0) resolver();
          else requestAnimationFrame(paso);
        };
        requestAnimationFrame(paso);
      }), n),
      tope,
    ]);
  } finally {
    clearTimeout(temporizador);
  }
}

async function comprobarWebGL(pagina) {
  const datos = await pagina.evaluate(() => {
    const cv = document.createElement("canvas");
    const gl = cv.getContext("webgl2") || cv.getContext("webgl");
    let renderer = null;
    if (gl) {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    }
    return { webgl: !!gl, renderer, revision: typeof THREE !== "undefined" ? THREE.REVISION : null };
  });
  registrar(datos.webgl, "1) WebGL disponible en Chromium. Renderer: " + (datos.renderer || "ninguno"));
  registrar(datos.revision === "160", "1) THREE.REVISION cargado: " + datos.revision + " (se espera 160)");
  return datos.webgl;
}

async function comprobarFotograma(navegador, pagina) {
  const canvas = await pagina.evaluate(() => {
    const c = document.querySelector("#c .ceniza3d-canvas");
    return { existe: !!c, enContenedor: !!c && !!c.parentElement && !!c.parentElement.parentElement && c.parentElement.parentElement.id === "c" };
  });
  registrar(canvas.existe && canvas.enContenedor, "2) start() crea un <canvas> dentro del contenedor");
  await pagina.locator(".ceniza3d-boton").first().click();
  await esperarFotogramas(pagina, 5);  // que el bucle de pantalla haya pintado tras el arranque (sin tiempo fijo)
  await pagina.evaluate(() => { document.querySelector(".ceniza3d-hud").style.display = "none"; });
  const png = await pagina.locator(".ceniza3d-canvas").screenshot();
  const px = await analizarPng(navegador, png);
  const fraccion = px.distintos / px.total;
  registrar(px.colores >= 16 && fraccion >= 0.05,
    "2) Fotograma no en blanco: " + px.colores + " colores; " + (fraccion * 100).toFixed(1) +
    " % de los píxeles distintos del color de fondo (" + px.total + " píxeles)");
}

async function comprobarEstadoYGating(navegador, rutaPagina, errores) {
  const pagina = await abrirJuego(navegador, rutaPagina, "prueba=1&sector=S1&semilla=7", errores);
  const e = await pagina.evaluate(() => globalThis.__juego.estado());
  const exponeStep = await pagina.evaluate(() => typeof globalThis.__juego.step === "function" && typeof globalThis.__juego.vista === "function");
  const barraSinTexto = await pagina.evaluate(() => document.querySelector(".ceniza3d-vida-relleno").textContent === "");
  registrar(e.sector === "S1" && e.vida === 100 && e.vidaMax === 100 && e.arma === "rifle" && e.webgl === true &&
    e.municion.cargador === 30 && e.municion.reserva === 90,
    "3) estado() legible: sector " + e.sector + ", vida " + e.vida + "/" + e.vidaMax + ", arma " + e.arma +
    ", munición " + e.municion.cargador + "/" + e.municion.reserva + ", webgl " + e.webgl);
  registrar(exponeStep, "3) Con prueba=1 existen step() y vista()");
  registrar(barraSinTexto, "3) La barra de vida no muestra texto suelto (corrección del relleno)");
  // Sin prueba=1: no hay gancho de pruebas, y el tiempo sí avanza con el reloj de pared.
  await pagina.close();
  const normal = await abrirJuego(navegador, rutaPagina, "sector=S1", errores);
  const sinGancho = await normal.evaluate(() => typeof globalThis.__juego.step === "undefined" && typeof globalThis.__juego.vista === "undefined");
  registrar(sinGancho, "3) Sin prueba=1 no existen step() ni vista() (gancho de pruebas gateado)");
  await normal.locator(".ceniza3d-boton").first().click();
  // El tiempo de juego sale de cero con el bucle de pantalla: se espera a esa condición (con tope) y se compara
  // una segunda lectura, sin umbral de velocidad ni tiempo fijo.
  await normal.waitForFunction(() => globalThis.__juego.estado().tiempo > 0, null, { timeout: 15000 }).catch(() => null);
  const tiempo1 = await normal.evaluate(() => globalThis.__juego.estado().tiempo);
  await normal.waitForFunction((t) => globalThis.__juego.estado().tiempo > t, tiempo1, { timeout: 15000 }).catch(() => null);
  const tiempo2 = await normal.evaluate(() => globalThis.__juego.estado().tiempo);
  registrar(tiempo1 > 0 && tiempo2 > tiempo1, "2) Ruta normal (sin prueba): el bucle de pantalla avanza el tiempo con el reloj de pared (" +
    tiempo1.toFixed(3) + " s, luego " + tiempo2.toFixed(3) + " s)");
  await normal.close();
  const prueba = await abrirJuego(navegador, rutaPagina, "prueba=1&sector=S1", errores);
  await prueba.locator(".ceniza3d-boton").first().click();
  await esperarFotogramas(prueba, 30);  // 30 fotogramas pintados: si el tiempo avanzara sin step(), ya lo habría hecho
  const tiempoPrueba = await prueba.evaluate(() => globalThis.__juego.estado().tiempo);
  registrar(tiempoPrueba === 0, "3) Modo de prueba: sin step() el tiempo no avanza (" + tiempoPrueba + " s)");
  // start() seguido de destruir() sin esperar (con y sin prueba): no debe quedar ningún error asíncrono suelto
  // (precompilación de programas). Un pageerror aquí cuenta como fallo al final, como en el resto de la prueba.
  await prueba.evaluate(async () => {
    for (let i = 0; i < 4; i++) {
      const div = document.createElement("div");
      div.style.cssText = "position:relative;width:320px;height:180px";
      document.body.appendChild(div);
      const j = Ceniza3D.start({ contenedor: div, sectorInicial: ["S1", "S2", "S3", "COLOSO"][i], semilla: 7, prueba: i % 2 === 0 });
      j.destruir();
      div.remove();
    }
    await new Promise((r) => setTimeout(r, 500));
  });
  await prueba.close();
}

async function comprobarPausa(navegador, rutaPagina, errores) {
  const pagina = await abrirJuego(navegador, rutaPagina, "prueba=1&sector=S1", errores);
  await pagina.locator(".ceniza3d-boton").first().click();
  const estados = [];
  estados.push(await pagina.evaluate(() => globalThis.__juego.estado().pausado));
  await pagina.keyboard.press("Escape");
  estados.push(await pagina.evaluate(() => globalThis.__juego.estado().pausado));
  await pagina.keyboard.press("Escape");
  estados.push(await pagina.evaluate(() => globalThis.__juego.estado().pausado));
  await pagina.keyboard.press("KeyP");
  estados.push(await pagina.evaluate(() => globalThis.__juego.estado().pausado));
  await pagina.keyboard.press("KeyP");
  estados.push(await pagina.evaluate(() => globalThis.__juego.estado().pausado));
  const esperado = [false, true, false, true, false];
  registrar(JSON.stringify(estados) === JSON.stringify(esperado),
    "15) Escape y P pausan y reanudan en la fase 3D: " + estados.map((x) => (x ? "pausa" : "juega")).join(" > "));
  await pagina.close();
}

// El recorrido completo valida el camino a la victoria con entradas reales, no la dificultad (esa la miden los bots de
// balance). Desde que asaltos y élites alcanzan al viajero en toda la oleada, este bot cae en S3 en unas 7 de cada 30
// semillas sin bonos; con los del viajero equipado (vida +40, daño +20) gana en las 30. El Coloso aislado va sin bonos.
async function comprobarRecorrido(navegador, rutaPagina, errores) {
  const pagina = await abrirJuego(navegador, rutaPagina, "prueba=1&sector=S1&semilla=7&bonos=equipado", errores);
  await arrancar(pagina);
  const t0 = Date.now();
  const r = await jugar(pagina);
  const segundosReales = ((Date.now() - t0) / 1000).toFixed(1);
  const fin = r.obs.e;
  info("Recorrido: " + r.pasos + " pasos, " + segundosReales + " s reales, " + fin.tiempo.toFixed(1) + " s de juego, fin: " + r.motivoFin +
    " (cursor recentrado en pausa " + r.recentrados + " veces)");
  for (const h of r.hitos) {
    info("Sector " + h.de + " completado a los " + h.tiempo.toFixed(1) + " s de juego (vida " + h.vida + ", enemigos derrotados " + h.derrotados + ")");
  }
  const paso = (de, a) => r.hitos.find((h) => h.de === de && h.a === a);
  const sectores = [
    ["4a", "S1", "S2", "rifle"],
    ["4b", "S2", "S3", "escopeta"],
    ["4c", "S3", "COLOSO", "plasma"],
  ];
  let atascado = null;
  for (const [id, de, a, arma] of sectores) {
    const h = paso(de, a);
    if (h) {
      registrar(true, id + ") " + de + " (" + arma + ") superado con entradas reales a los " + h.tiempo.toFixed(1) + " s de juego");
    } else {
      if (!atascado) atascado = describirAtasco(r.obs, r.motivoFin);
      registrar(false, id + ") " + de + " (" + arma + ") no superado: " + atascado);
    }
  }
  info("Coloso (recorrido): " + describirTelemetria(r.tele));
  const victoria = fin.resultado === "victoria";
  if (victoria) {
    registrar(true, "4d) Coloso final derrotado con entradas reales a los " + fin.tiempo.toFixed(1) + " s de juego");
  } else {
    const donde = atascado || describirAtasco(r.obs, r.motivoFin);
    // La comprobación 5 depende de esta: sin victoria no se llama onVictoria. Se reporta aquí y no como fallo aparte.
    registrar(false, "4d) Coloso final no derrotado (causa única de 4d y 5): " + donde);
  }
  comprobarAperturaF3(r, "alta");
  // 5) onVictoria: una sola vez, con arma y segundos.
  const ev = await pagina.evaluate(() => globalThis.__eventos);
  if (victoria) {
    const v = ev.victorias[0];
    registrar(ev.victorias.length === 1 && v && v.resultado === "victoria" && typeof v.arma === "string" && v.tiempo > 0,
      "5) onVictoria llamado una vez con resumen: arma " + (v ? v.arma : "?") + ", " + (v ? v.tiempo : "?") + " s, XP " + (v ? v.xp : "?"));
    await pagina.evaluate(() => globalThis.__juego.step(3600));
    const despues = await pagina.evaluate(() => globalThis.__eventos.victorias.length);
    registrar(despues === 1, "5) Tras la victoria, más pasos no vuelven a llamar onVictoria (llamadas: " + despues + ")");
  } else {
    info("5) onVictoria no evaluado: depende de 4d (no hubo victoria). Llamadas a onCaida: " + ev.caidas.length);
  }
  await pagina.close();
  return r;
}

// 16) La revelación de la F3 (ronda 1 del arte, B1): 1 s de juego después de entrar en la fase 3, la visera del Coloso
// ha girado (|rotación x| > 0,5 rad) y el núcleo queda a la vista. La paridad no lo ve: es solo visual.
function comprobarAperturaF3(r, calidad) {
  if (r.f3.desde === null) { info("16) F3 (" + calidad + ") no evaluada: el bot no llegó a la fase 3"); return; }
  registrar(r.f3.cara !== null && Math.abs(r.f3.cara) > 0.5,
    "16) F3 en " + calidad + ": 1 s después de entrar, la visera del Coloso se ha abierto (giro " + (r.f3.cara === null ? "?" : r.f3.cara.toFixed(2)) + " rad; > 0,5)");
}

// Diagnóstico: Coloso final aislado, con todas las armas y su munición de partida, en calidad baja (la alta la cubre
// el recorrido). Solo cuenta como comprobación la apertura de la F3 (16).
async function diagnosticoColoso(navegador, rutaPagina, errores) {
  const pagina = await abrirJuego(navegador, rutaPagina, "prueba=1&sector=COLOSO&semilla=7&calidad=baja", errores);
  // Munición con D10: la reserva no se agota, así que solo se informa el cargador de cada arma (ARMAS exportado).
  const armas = await pagina.evaluate(() => globalThis.Ceniza3D.ARMAS);
  info("Munición (D10): cargador rifle " + armas.rifle.cargador + ", escopeta " + armas.escopeta.cargador + ", plasma " + armas.plasma.cargador +
    "; reserva ilimitada. La arena tiene un botiquín que vuelve a salir 60 s después de recogerlo");
  await arrancar(pagina);
  const r = await jugar(pagina);
  const v = r.obs.v;
  const pool = v.coloso ? Math.round(v.coloso.pool) : null;
  info("Coloso aislado: fin " + r.motivoFin + " a los " + r.obs.e.tiempo.toFixed(1) + " s de juego; fase " +
    (v.coloso ? v.coloso.fase : "?") + "; PV restantes de la fase " + pool + "; vida " + r.obs.e.vida + "; munición del arma en mano " +
    JSON.stringify(r.obs.e.municion) + " (" + r.obs.e.arma + ")");
  info("Coloso aislado: " + describirTelemetria(r.tele));
  comprobarAperturaF3(r, "baja");
  await pagina.close();
}

// 17) Pérdida y recuperación del contexto WebGL con un pintado de FOTO aún en la GPU (valla pendiente), en alta, en
// prueba y fuera de prueba: la partida debe volver a pintar (la valla del contexto perdido no bloquea nada).
// Fuera de prueba: la primera valla que cree FOTO pierde el contexto. Se arma desde el inicio de la página (no tras el clic):
// en SwiftShader la calidad automática suelta FOTO poco después de arrancar y, armado después, no quedaba nada que perder.
const INSTR_VALLA_INICIAL = `(() => { window.__conValla = 0; const oG = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, a) { const c = oG.call(this, t, a);
    if (c && /webgl/.test(t) && !c.__v && this.classList && this.classList.contains("ceniza3d-canvas")) { c.__v = 1;
      window.__ctx = c; window.__ext = c.getExtension("WEBGL_lose_context");
      const o = c.fenceSync; c.fenceSync = function () { const f = o.apply(this, arguments); c.fenceSync = o; window.__conValla = 1; window.__ext.loseContext(); return f; }; }
    return c; }; })();`;
const INSTR_CONTEXTO = `(() => { window.__d = 0; window.__ctx = null;
  const oG = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, a) { const c = oG.call(this, t, a);
    if (c && /webgl/.test(t) && !c.__i && this.classList && this.classList.contains("ceniza3d-canvas")) { c.__i = 1; window.__ctx = c;
      for (const f of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) { const o = c[f]; c[f] = function () { window.__d++; return o.apply(this, arguments); }; } }
    return c; }; })();`;
async function lumaLienzo(navegador, pagina) {
  await pagina.evaluate(() => { const h = document.querySelector(".ceniza3d-hud"); if (h) h.style.display = "none"; });
  // Ronda 3 (b3): con la máquina cargada, la captura de SwiftShader puede pasar de los 30 s por defecto.
  const png = await pagina.locator(".ceniza3d-canvas").screenshot({ timeout: 120000 });
  const aux = await navegador.newPage();
  try {
    await aux.setContent("<!doctype html><canvas id='k'></canvas>");
    return await aux.evaluate(async (b64) => {
      const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
      const c = document.getElementById("k"); c.width = img.width; c.height = img.height;
      const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      return s / (d.length / 4);
    }, png.toString("base64"));
  } finally { await aux.close(); }
}
async function comprobarPerdidaContexto(navegador, rutaPagina, errores) {
  for (const prueba of [true, false]) {
    const pagina = await navegador.newPage({ viewport: { width: 640, height: 360 } });
    try {
      pagina.on("pageerror", (e) => errores.push("error de página: " + e.message));
      pagina.on("request", (r) => peticiones.push(r.url()));
      await pagina.route(/^https?:\/\//, (r) => { externas.push(r.request().url()); r.abort(); });
      await pagina.addInitScript(prueba ? INSTR_CONTEXTO : INSTR_CONTEXTO + INSTR_VALLA_INICIAL);
      await pagina.goto(pathToFileURL(rutaPagina).href + "?" + (prueba ? "prueba=1&" : "") + "sector=S1&semilla=7&calidad=alta");
      await pagina.locator(".ceniza3d-boton").first().click();
      if (prueba) {
        await pagina.evaluate(() => globalThis.__juego.step(6));
        await pagina.waitForFunction(() => { const cv = document.querySelector(".ceniza3d-canvas"); return cv.dataset.pintado && cv.dataset.pintado.split("|")[0] === globalThis.__juego.estado().tiempo.toFixed(5); }, null, { timeout: 30000 });
      }
      // Se pierde el contexto justo después de crear la valla de un pintado (queda pendiente). Fuera de prueba se arma al
      // instante: en SwiftShader la calidad automática baja a «baja» (y suelta FOTO) a ~1 s del arranque, así que esperar
      // 600 ms dejaba la prueba sin FOTO que perder (ronda 4).
      if (prueba) await pagina.evaluate(() => {
        const c = window.__ctx; window.__ext = c.getExtension("WEBGL_lose_context"); window.__conValla = 0;
        const o = c.fenceSync; c.fenceSync = function () { const f = o.apply(this, arguments); c.fenceSync = o; window.__ext.loseContext(); window.__conValla = 1; return f; };
      });
      if (prueba) await pagina.evaluate(() => globalThis.__juego.step(6));
      await pagina.waitForFunction(() => window.__conValla === 1 && window.__ctx.isContextLost(), null, { timeout: 15000 }).catch(() => null);
      const conValla = await pagina.evaluate(() => window.__conValla);
      await pagina.waitForTimeout(800);
      await pagina.evaluate(() => window.__ext.restoreContext());
      await pagina.waitForFunction(() => !window.__ctx.isContextLost(), null, { timeout: 15000 }).catch(() => null);
      const d0 = await pagina.evaluate(() => window.__d), t0 = await pagina.evaluate(() => globalThis.__juego.estado().tiempo);
      let pintaDeNuevo;
      if (prueba) {
        await pagina.evaluate(() => globalThis.__juego.step(30));
        pintaDeNuevo = await pagina.waitForFunction(() => { const cv = document.querySelector(".ceniza3d-canvas"); return cv.dataset.pintado && cv.dataset.pintado.split("|")[0] === globalThis.__juego.estado().tiempo.toFixed(5); }, null, { timeout: 30000 }).then(() => true).catch(() => false);
      } else {
        // Decisión de la tanda 1 (M4 del juicio r5): hasta 30 s de pared. Tras recuperar el contexto se recompilan los
        // programas y, con la máquina cargada, el primer dibujo tarda más de 3 s sin que haya defecto.
        pintaDeNuevo = await pagina.waitForFunction((d) => window.__d > d, d0, { timeout: 30000, polling: 100 }).then(() => true).catch(() => false);
      }
      const t1 = await pagina.evaluate(() => globalThis.__juego.estado().tiempo), dibujos = (await pagina.evaluate(() => window.__d)) - d0;
      const luma = await lumaLienzo(navegador, pagina);
      registrar(conValla === 1 && pintaDeNuevo && luma > 12,
        "17) Contexto WebGL perdido con un pintado de FOTO pendiente y recuperado (alta, " + (prueba ? "en prueba" : "fuera de prueba") + "): " +
        (conValla === 1 ? "valla pendiente" : "SIN valla pendiente") + "; vuelve a pintar: " + (pintaDeNuevo ? "sí" : "no") + " (" + dibujos + " dibujos; tiempo " +
        t0.toFixed(2) + " → " + t1.toFixed(2) + " s); luma media de la captura " + luma.toFixed(1) + " (> 12)");
    } finally { await pagina.close(); }
  }
}

// 17b) Ronda 3 (M1): en prueba, la imagen de FOTO tras perder y recuperar el contexto es la MISMA, píxel a píxel, que la
// de antes de perderlo, con el mismo estado (S1 y la arena, donde está la sombra de post del Coloso). Criterio: 0
// píxeles con |Δ| > 24 (suma de los tres canales).
async function difPng(navegador, a, b) {
  const aux = await navegador.newPage();
  try {
    await aux.setContent("<!doctype html><canvas></canvas>");
    return await aux.evaluate(async ([x, y]) => {
      const carga = async (b64) => { const im = new Image(); im.src = "data:image/png;base64," + b64; await im.decode(); const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d"); g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const A = await carga(x), B = await carga(y); let n = 0, mx = 0;
      if (A.length !== B.length) return { n: -1, max: -1 };
      for (let i = 0; i < A.length; i += 4) { const d = Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]); if (d > 24) n++; if (d > mx) mx = d; }
      return { n, max: mx };
    }, [a.toString("base64"), b.toString("base64")]);
  } finally { await aux.close(); }
}
async function comprobarImagenTrasContexto(navegador, rutaPagina, errores) {
  for (const sector of ["S1", "COLOSO"]) {
    const pagina = await navegador.newPage({ viewport: { width: 640, height: 360 } });
    try {
      pagina.on("pageerror", (e) => errores.push("error de página: " + e.message));
      pagina.on("request", (r) => peticiones.push(r.url()));
      await pagina.route(/^https?:\/\//, (r) => { externas.push(r.request().url()); r.abort(); });
      await pagina.addInitScript(INSTR_CONTEXTO);
      await pagina.goto(pathToFileURL(rutaPagina).href + "?prueba=1&sector=" + sector + "&semilla=7&calidad=alta");
      await pagina.locator(".ceniza3d-boton").first().click();
      await pagina.evaluate(() => { const h = document.querySelector(".ceniza3d-hud"); if (h) h.style.display = "none"; globalThis.__juego.step(120); });
      await pagina.waitForFunction(() => document.querySelector(".ceniza3d-canvas").dataset.activos === "listos", null, { timeout: 60000 }).catch(() => null);
      const pintado = () => pagina.waitForFunction(() => { const cv = document.querySelector(".ceniza3d-canvas"); return cv.dataset.pintado && cv.dataset.pintado.split("|")[0] === globalThis.__juego.estado().tiempo.toFixed(5); }, null, { timeout: 60000 });
      await pagina.evaluate(() => globalThis.__juego.step(1)); await pintado();
      await pagina.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const antes = await pagina.locator(".ceniza3d-canvas").screenshot({ timeout: 120000 });
      await pagina.evaluate(() => { delete document.querySelector(".ceniza3d-canvas").dataset.pintado; window.__ext = window.__ctx.getExtension("WEBGL_lose_context"); window.__ext.loseContext(); });
      await pagina.waitForTimeout(600);
      await pagina.evaluate(() => window.__ext.restoreContext());
      await pagina.waitForFunction(() => !window.__ctx.isContextLost(), null, { timeout: 15000 });
      await pintado();
      await pagina.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const despues = await pagina.locator(".ceniza3d-canvas").screenshot({ timeout: 120000 });
      const d = await difPng(navegador, antes, despues);
      registrar(d.n === 0, "17b) " + sector + ", alta, en prueba: la imagen tras perder y recuperar el contexto es la de antes con el mismo estado (" +
        d.n + " píxeles con |Δ| > 24, máximo " + d.max + ")");
    } finally { await pagina.close(); }
  }
}

// 18) Ronda 4 (A3): la bajada en caliente (fuera de prueba, alta, visor grande) deja la escena en la ruta directa:
// ningún cuerpo visible sigue con el material de FOTO («cuerpoFoto», MeshStandard triplanar), ni los enemigos vivos ni
// el Coloso (se crea una vez por pelea). Se cuentan las mallas visibles de la escena principal antes y después.
async function comprobarBajadaCuerpos(navegador, rutaPagina, errores) {
  for (const sector of ["S3", "COLOSO"]) {
    // Visor pequeño: la alta va fluida (no baja sola antes de tiempo) y la oleada de S3 sale andando unos segundos. Luego
    // se agranda el visor (1280×720 en SwiftShader pasa de 28 ms por fotograma) y la calidad automática baja en caliente.
    // Sin freno de CPU por CDP: con él, Chromium acumula memoria sin límite también con la base (9eb8fd1).
    const ctx = await navegador.newContext({ viewport: { width: 480, height: 270 } });
    const pagina = await ctx.newPage();
    try {
      pagina.on("pageerror", (e) => errores.push("error de página: " + e.message));
      pagina.on("request", (r) => peticiones.push(r.url()));
      await pagina.route(/^https?:\/\//, (r) => { externas.push(r.request().url()); r.abort(); });
      await pagina.goto(pathToFileURL(path.join(path.dirname(rutaPagina), "juego-muestreo.html")).href + "?sector=" + sector + "&semilla=7&calidad=alta");
      await pagina.waitForFunction(() => globalThis.__juego && globalThis.THREE, null, { timeout: 60000 });
      // El muestreo de cuerpos FOTO ya está instalado en la página (juego-muestreo.html, ver escribirPagina).
      await pagina.locator(".ceniza3d-boton").first().click();
      // En S3 se anda hasta que sale la oleada (enemigos vivos con el cuerpo de FOTO); en la arena basta el Coloso.
      await pagina.keyboard.down("KeyW");
      await pagina.waitForFunction((s) => s === "COLOSO" || globalThis.__juego.estado().enemigosVivos > 0, sector, { timeout: 90000, polling: 100 }).catch(() => null);
      await pagina.keyboard.up("KeyW");
      // Condición previa: el máximo de cuerpos de FOTO visto desde el principio (en S3 la calidad puede bajar ya en 480×270).
      // Con la máquina cargada, en S3 la bajada puede llegar en 480×270 antes que la oleada: entonces no hay cuerpos de
      // FOTO que ver y se comprueba solo que los nacidos tras la bajada no lo llevan (la arena sigue exigiendo el cambio).
      await pagina.waitForFunction(() => window.__maxFoto > 0 || (window.__nLienzo || 0) >= 3, null, { timeout: 30000 }).catch(() => null);
      const antes = await pagina.evaluate(() => ({ foto: window.__maxFoto, cuerpos: window.__cuenta() ? window.__cuenta().cuerpos : 0, previa: (window.__nLienzo || 0) >= 3 }));
      const previa = sector !== "COLOSO" && antes.foto === 0 && antes.previa;
      await pagina.setViewportSize({ width: 1280, height: 720 });
      const bajo = await pagina.waitForFunction(() => (window.__nLienzo || 0) >= 3, null, { timeout: 150000, polling: 250 }).then(() => true).catch(() => false);
      await pagina.waitForTimeout(1500);
      const despues = await pagina.evaluate(() => window.__cuenta()), vivos = await pagina.evaluate(() => globalThis.__juego.estado().enemigosVivos);
      registrar(bajo && antes && (antes.foto > 0 || previa) && despues && despues.foto === 0 && despues.cuerpos > 0,
        "18) " + sector + ", alta fuera de prueba con el visor de 480×270 a 1280×720: la bajada en caliente " + (bajo ? "llega" : "NO llega") + (previa ? " (ya antes de la oleada, con la máquina cargada)" : "") + " y deja 0 cuerpos visibles con el material de FOTO (antes " +
        (antes ? antes.foto : "?") + " de " + (antes ? antes.cuerpos : "?") + " cuerpos; después " + (despues ? despues.foto : "?") + " de " + (despues ? despues.cuerpos : "?") + "; enemigos vivos " + vivos + ")");
    } finally { await pagina.close(); await ctx.close(); }
  }
}

async function comprobarDeterminismo(navegador, rutaPagina, errores) {
  const correr = async () => {
    const p = await abrirJuego(navegador, rutaPagina, "prueba=1&sector=S1&semilla=7", errores);
    await p.locator(".ceniza3d-boton").first().click();
    await p.keyboard.down("KeyW");
    await p.evaluate(() => globalThis.__juego.step(180));
    await p.keyboard.up("KeyW");
    const e = await p.evaluate(() => globalThis.__juego.step(60));
    await p.close();
    return e;
  };
  const a = await correr();
  const b = await correr();
  registrar(a.enemigosVivos === 4 && a.sector === "S1",
    "7) Con W (teclado real) durante 3 s se crea la oleada de 4 exploradores (vivos: " + a.enemigosVivos + ")");
  registrar(Math.abs(a.tiempo - 4) < 1e-9, "7) step(n): 240 fotogramas son 4,000 s de juego (tiempo " + a.tiempo + ")");
  registrar(JSON.stringify(a) === JSON.stringify(b), "7) Dos ejecuciones con las mismas entradas dan el mismo estado");
}

// ---------------------------------------------------------------- principal

async function main() {
  let chromium;
  try {
    ({ chromium } = require("playwright"));
  } catch (err) {
    throw new Error("No se encuentra Playwright (require(\"playwright\")): " + err.message);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ceniza3d-"));
  const ruta = escribirPagina(dir);
  const errores = [];
  const navegador = await lanzarNavegador(chromium);
  try {
    const pagina = await abrirJuego(navegador, ruta, "prueba=1&sector=S1&semilla=7", errores);
    let webgl = false;
    try {
      webgl = await comprobarWebGL(pagina);
    } catch (err) {
      registrar(false, "1) WebGL: " + err.message);
    }
    if (!webgl) {
      registrar(false, "WebGL no disponible en este Chromium: la fase 3D no se puede verificar en el navegador");
    } else {
      try { await comprobarFotograma(navegador, pagina); } catch (err) { registrar(false, "2) Fotograma: " + err.message); }
    }
    await pagina.close();
    for (const [nombre, fn] of [
      ["3) estado y gancho de pruebas", () => comprobarEstadoYGating(navegador, ruta, errores)],
      ["15) pausa", () => comprobarPausa(navegador, ruta, errores)],
      ["4) recorrido con el bot", () => comprobarRecorrido(navegador, ruta, errores)],
      ["7) determinismo", () => comprobarDeterminismo(navegador, ruta, errores)],
      ["17) pérdida de contexto", () => comprobarPerdidaContexto(navegador, ruta, errores)],
      ["17b) imagen tras recuperar el contexto", () => comprobarImagenTrasContexto(navegador, ruta, errores)],
      ["18) bajada en caliente y cuerpos", () => comprobarBajadaCuerpos(navegador, ruta, errores)],
    ]) {
      try {
        await fn();
      } catch (err) {
        registrar(false, nombre + ": " + err.message);
      }
    }
    try {
      await diagnosticoColoso(navegador, ruta, errores);
    } catch (err) {
      info("Diagnóstico del Coloso no disponible: " + err.message);
    }
    // 6) CA-14: ninguna petición a otros orígenes.
    const permitidas = new Set([path.resolve(ruta), path.resolve(path.join(path.dirname(ruta), "juego-muestreo.html")), THREE_JS, JUEGO_JS]);
    const ajenas = peticiones.filter((u) => {
      if (!u.startsWith("file://")) return true;
      try {
        return !permitidas.has(path.resolve(fileURLToPath(u)));
      } catch (err) {
        return true;
      }
    });
    registrar(externas.length === 0 && ajenas.length === 0,
      "6) CA-14: " + externas.length + " peticiones http(s) y " + ajenas.length + " peticiones fuera de docs/ceniza y de la página de prueba (" +
      peticiones.length + " peticiones en total)");
    for (const e of errores) registrar(false, "Error en la página: " + e);
  } finally {
    await navegador.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const fallos = resultados.filter((r) => !r.ok).length;
  console.log("Resultado: " + (resultados.length - fallos) + " de " + resultados.length + " comprobaciones correctas");
  if (fallos > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error("FALLO general: " + (err && err.message ? err.message : err));
  process.exitCode = 1;
});
