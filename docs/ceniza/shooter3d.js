// Ceniza · FASE 3D: disparos por sectores y Coloso final. (La «fase 2» del Coloso son sus brazos.)
// Script clásico (sin módulos ES): define globalThis.Ceniza3D.
// Requiere three.js r160 cargado antes (global THREE): docs/ceniza/vendor/three.min.js.
// Sin otras dependencias ni red. Armas, oleadas y PV: docs/ceniza-diseno.md (secciones 6.2, 11.1, 11.2 y 11.3).
//
// ---------------------------------------------------------------- API
//
// Ceniza3D.start(opciones) -> control
//   opciones.contenedor        HTMLElement (obligatorio). Dentro se monta un <canvas> y el HUD.
//   opciones.bonos             { vida, dano, armadura, velocidad } del personaje (opcional, por defecto 0).
//                              vida: HP extra (+8 por punto de Vida). dano: % extra de daño.
//                              armadura: % de reducción del daño recibido (máximo 60). velocidad: % extra.
//   opciones.sectorInicial     "S1" (por defecto), "S2", "S3" o "COLOSO". Para pruebas: entrega las armas previas.
//   opciones.semilla           Entero. Repite la misma partida (aleatoriedad determinista).
//   opciones.onVictoria(r)     Al derrotar al Coloso final.
//   opciones.onCaida(r)        Al llegar la vida a 0.
//   opciones.onSalir(r)        Al elegir Salir en el menú de pausa.
//   opciones.onXP(n, origen)   Cada vez que se gana XP: dron 5, élite 10, torreta 10, Coloso final 1000.
//   opciones.avisoCaida        Texto opcional que el panel «Has caído» muestra bajo el resumen (la aventura lo usa
//                              para decir que la XP del sector a medias no se conserva). Sin él, no hay aviso.
//   opciones.prueba            true activa el modo de prueba, como ?prueba=1 en la URL. Solo entonces existen
//                              control.step y control.vista, no se bloquea el puntero y el giro sigue el cursor.
//   r (resumen) = { resultado, sector, tiempo, xp, enemigosDerrotados, arma, bajasPorArma }
//                 bajasPorArma: { rifle, escopeta, plasma } enemigos comunes vencidos con cada arma (solo lectura; el
//                 Coloso no cuenta). La aventura lo usa en el resumen de la victoria (arma favorita de la 3D).
//                 resultado: "victoria" | "caida" | "salida". tiempo en segundos simulados.
//
// control.pausar() / control.reanudar() / control.destruir()
// control.step(n)    (solo en modo de prueba) Avanza n fotogramas de 1/60 s sin pintar. Ignora la pausa.
//                    En modo de prueba el tiempo solo avanza con step (el bucle de pantalla solo pinta).
// control.vista()    (solo en modo de prueba) Posiciones de enemigos, Coloso, pickups, telegrafos y balas. Solo lectura.
// control.estado()   { webgl, sector, sectorNombre, objetivo, vida, vidaMax, arma, armaNombre,
//                      municion: { cargador, reserva }, armas, enemigosVivos, enemigosDerrotados,
//                      xp, tiempo, fase, pausado, terminado, resultado }
//
// Ceniza3D.ORDEN      ["S1", "S2", "S3", "COLOSO"]
// Ceniza3D.SECTORES   { id, nombre, minutos (medidos, ver DEFINICION), arma, oleadas } de cada sector
// Ceniza3D.ARMAS      rifle (tecla 1), escopeta (2) y plasma (3)
// Ceniza3D.version    "0.1.0"
//
// Controles: WASD o flechas (moverse), ratón con puntero bloqueado (mirar), clic izquierdo, F o J mantenidos
// (disparar; cada fuente cuenta por separado), Espacio (saltar, una vez por pulsación), Shift (correr), 1, 2 y 3
// (cambiar de arma), R (recargar), Escape o P (pausa). Si el navegador rechaza el bloqueo del puntero, la partida
// vuelve a la pausa con un aviso. Táctil (con puntero táctil, o tras el primer toque; un ratón la oculta): joystick
// flotante en la mitad izquierda para moverse, arrastre en la mitad derecha (o sobre DISPARAR) para mirar, y botones
// DISPARAR, SALTAR, RECARGAR, ARMA (cambia de arma) y || (pausa). Al gastar la última bala el arma recarga sola.
// La raíz ocupa todo el contenedor; la cámara mide la raíz y usa FOV Hor+ en pantallas estrechas (fovVertical).

(function () {
  "use strict";

  const VERSION = "0.1.0";
  const PASO = 1 / 60;               // fotograma de simulación (s)
  const TRAMO = 22;                  // metros por tramo de pasillo; cada tramo tiene una oleada
  const MEDIO_PASILLO = 7.5;         // el pasillo mide 15 m de ancho
  const INICIO_Z = 4;                // la línea de entrada del tramo 1 está en z = 0
  const VIDA_BASE = 100;
  const ARMADURA_MAX = 60;
  const GRAVEDAD = 22;
  const SALTO = 7;
  const ANDAR = 4.2;
  const CORRER = 6.5;
  const SENSIBILIDAD = 0.0022;
  const SENSIBILIDAD_TACTIL = 0.0032; // mirar arrastrando en la pantalla táctil (px a radianes)
  const RADIO_JOY = 56;              // px de recorrido máximo del joystick táctil
  const ZONA_MUERTA_JOY = 0.12;      // inclinación mínima del joystick para contar como movimiento
  const ALTURA_OJOS = 1.6;
  const RADIO_ARENA = 22;
  const COLOSO_Z = -16;
  const COLOSO_Y = 4.8;
  const PV_FASE = Object.freeze([0, 6000, 7000, 7000]);   // índice = fase del Coloso (1 a 3)
  const PV_BRAZO = 3500;
  const BRAZO_AL_POOL = 0.75;        // fase 2: el daño a un brazo resta el 75 % del pool (el brazo pierde el 100 %)
  const OJO_F2_MULT = 2;             // fase 2: el ojo recibe el doble con la ventana abierta
  const AREA_PARTES_COLOSO = 2;      // el área del plasma toca como máximo 2 partes del Coloso (con la directa)
  const VIDA_BALA = 4;               // segundos de vuelo de una bala enemiga
  const VIDA_MISIL = 6;              // misiles guiados del Coloso: 54 m a 9 m/s, más que el diámetro de la arena
  const RADIO_VIAJERO = 0.35;        // radio del viajero para chocar con columnas y con el Coloso
  const RADIO_COLUMNA_PASILLO = 0.6;
  const RADIO_COLUMNA_ARENA = 1.1;
  const ALTO_COLUMNA_PASILLO = 5;
  const RADIO_CUERPO_COLOSO = 3.2;
  const PREP_GOLPE = 0.35;           // asalto y élite se detienen este tiempo antes de golpear
  const MARGEN_GOLPE = 0.3;          // el golpe acierta si el viajero sigue a menos de rango + margen
  const PREP_CARGA = 0.6;            // el élite se detiene este tiempo antes de cargar
  const TRAS_CARGA = 1.2;            // pausa del golpe del élite después de una carga
  const INACTIVO_APARICION = 0.8;    // segundos que un enemigo recién aparecido pasa sin moverse ni atacar
  const SEPARACION = 0.4;            // hueco mínimo entre dos enemigos (además de sus radios)
  const TRAS_LINEA = 1;              // durante una oleada, el viajero no vuelve más de 1 m tras la línea de entrada
  // Balance medido con los bots de la auditoría (docs/ceniza-diseno.md, 11; registro de calibración del plan).
  const VEL_EXPLORADOR = 2.4;        // m/s de la órbita del explorador (eran 3,2: con sus cambios de sentido no se podía seguir)
  const VEL_ASALTO = 4.0;            // m/s: por debajo de andar (4,2), así el viajero puede apartarse
  const MAX_ATACANTES = 3;           // asaltos y élites que pueden prepararse o golpear a la vez
  const ANILLO_ESPERA_MIN = 3;       // el resto espera su turno a 3-4 m del viajero
  const ANILLO_ESPERA_MAX = 4;
  const RETRASO_TORRETA_S2 = 1;      // S2: la primera ráfaga de cada torreta llega 1 s más tarde
  const PLASMA_ESCUDO_MULT = 2;      // el plasma gasta el escudo del élite al doble
  const ESCOPETA_TORRETA_MULT = 1.5; // la escopeta hace x1,5 a las torretas
  const VEL_BARRIDO = 18;            // m/s de las balas del barrido del Coloso
  const ADELANTO_BARRIDO = 0.6;      // el barrido apunta al 60 % del adelanto exacto (velocidad del viajero x vuelo)
  const BARRIDO_F2 = 6;              // fase 2: además de los misiles, un barrido cada 6 s...
  const DESFASE_BARRIDO_F2 = 1.5;    // ...1,5 s después de cada par de misiles
  const AVISO_PULSO = 1.5;           // s de aviso del pulso del Coloso en el suelo (eran 1,2)
  const CICLO_F3 = 3.0;              // s entre ataques de la fase 3, antes del x1,25 (eran 2,5)
  const BOTIQUIN_ARENA_X = 8;        // arena: un botiquín en (±8; 4) que, al recogerlo, vuelve a salir al otro lado...
  const BOTIQUIN_ARENA_Z = 4;
  const BOTIQUIN_ARENA_CADA = 60;    // ...60 s después (con 45 s el bot humano ganaba el 81 %)
  // Un residuo de coma flotante menor que 1e-9 s cuenta como cero (igual que restarFotograma de datos.js).
  // Sin el umbral, 0,2 - 12 · (1/60) = 1e-17 > 0 y la cadencia de 0,2 s tardaría 13 fotogramas en vez de 12.
  const UMBRAL_FOTOGRAMA = 1e-9;
  // Pantalla y HUD (no cambian la simulación).
  const FOV_VERTICAL = 72;           // grados de FOV vertical en pantallas anchas
  const FOV_HORIZONTAL_MIN = 90;     // Hor+: en pantallas estrechas (vertical) se garantizan 90° en horizontal
  const FOV_VERTICAL_MAX = 140;      // tope para aspectos absurdos
  const MENSAJE_MIN = 1;             // s que se ve un mensaje antes de dejar paso al siguiente de la cola
  const MENSAJES_EN_COLA = 4;
  const ARMAS_ORDEN = Object.freeze(["rifle", "escopeta", "plasma"]);
  const TECLAS_ARMA = Object.freeze({
    Digit1: "rifle", Digit2: "escopeta", Digit3: "plasma",
    Numpad1: "rifle", Numpad2: "escopeta", Numpad3: "plasma",
  });
  // Artículo que acompaña al nombre del arma en los mensajes (el rifle, la escopeta, el plasma).
  const ARTICULO_ARMA = Object.freeze({ rifle: "el", escopeta: "la", plasma: "el" });

  // Congela un dato y sus anidados para que nada lo altere.
  function congelar(obj) {
    for (const v of Object.values(obj)) if (typeof v === "object" && v !== null) congelar(v);
    return Object.freeze(obj);
  }

  // Armas 3D (docs/ceniza-diseno.md, 6.2). Daño por disparo, perdigón o impacto directo.
  // recogida: munición de reserva que aporta un pickup de munición.
  const ARMAS = congelar({
    rifle: {
      id: "rifle", nombre: "Rifle", tecla: "1", sector: "S1", tipo: "rayo",
      dano: 18, cadencia: 0.2, alcance: 60, cargador: 30, reserva: 90, recarga: 1.4, recogida: 24,
    },
    escopeta: {
      id: "escopeta", nombre: "Escopeta", tecla: "2", sector: "S2", tipo: "perdigones",
      perdigones: 8, dano: 10, cadencia: 0.9, alcance: 14, dispersion: 0.07,
      cargador: 6, reserva: 24, recarga: 1.8, recogida: 8,
    },
    plasma: {
      id: "plasma", nombre: "Plasma", tecla: "3", sector: "S3", tipo: "proyectil",
      dano: 45, danoArea: 20, radioArea: 2, cadencia: 0.6, alcance: 50, velocidad: 40,
      cargador: 20, reserva: 40, recarga: 1.6, recogida: 10,
    },
  });

  // Sectores y oleadas (11.1). oleadas[k] es la composición de la oleada del tramo k+1.
  // minutos: duración MEDIDA (G6-06; COL-03, FL-08, BAL-03, EN-12), no un objetivo: mediana de las partidas
  // superadas del bot «humano» de la auditoría (30 semillas, sector aislado, 2026-12-01) redondeada a 0,1 min:
  // S1 28,3 s, S2 29,1 s, S3 33,1 s y Coloso 358,1 s. La tabla anterior (12/14/12/10, 48 min) no se cumplía.
  const DEFINICION = congelar([
    {
      id: "S1", nombre: "Pasillo de hielo", minutos: 0.5, arma: "rifle",
      ambiente: { cielo: 0xbfdcee, suelo: 0x7f9bb3, niebla: 0xc6e2f2, piso: 0xdcecf5, pared: 0x9cc3dc, columna: 0xeaf6ff, acento: 0x7fd1ff },
      oleadas: [
        [{ tipo: "explorador", n: 4 }],
        [{ tipo: "explorador", n: 4 }, { tipo: "asalto", n: 2 }],
        // 4 de asalto (eran 6): con la correa cerrada llegan todos al viajero; con 6, el novato caía aquí (G2).
        [{ tipo: "asalto", n: 4 }, { tipo: "explorador", n: 2 }],
      ],
    },
    {
      id: "S2", nombre: "Taller de drones", minutos: 0.5, arma: "escopeta",
      ambiente: { cielo: 0x3c4150, suelo: 0x20232b, niebla: 0x3a3f4b, piso: 0x5a5e68, pared: 0x7b6a58, columna: 0xb07a3a, acento: 0xffb347 },
      oleadas: [
        [{ tipo: "explorador", n: 3 }, { tipo: "torreta", n: 1 }],
        [{ tipo: "asalto", n: 2 }, { tipo: "explorador", n: 2 }, { tipo: "torreta", n: 1 }],
        [{ tipo: "asalto", n: 4 }, { tipo: "explorador", n: 2 }],
      ],
    },
    {
      id: "S3", nombre: "Cabina del coloso", minutos: 0.6, arma: "plasma",
      ambiente: { cielo: 0x2a0e12, suelo: 0x1a0708, niebla: 0x2a0e12, piso: 0x3a1b1b, pared: 0x5a2a2a, columna: 0x8a2b2b, acento: 0xff5a3c },
      oleadas: [
        [{ tipo: "elite", n: 1 }, { tipo: "asalto", n: 3 }],
        [{ tipo: "elite", n: 2 }, { tipo: "asalto", n: 4 }],
      ],
    },
    {
      id: "COLOSO", nombre: "Coloso final", minutos: 6, arma: null,
      ambiente: { cielo: 0x140f1e, suelo: 0x2b2140, niebla: 0x140f1e, piso: 0x2b2140, pared: 0x2b2140, columna: 0x5a4a7a, acento: 0x9c7cff },
      oleadas: [],
    },
  ]);

  const ORDEN = congelar(["S1", "S2", "S3", "COLOSO"]);

  // Enemigos (11.2). altura: altura del centro de la figura; radio: esfera de impacto.
  const TIPOS = congelar({
    // Explorador con 36 de vida (eran 40): cae con 2 disparos de rifle.
    explorador: { nombre: "Dron explorador", vida: 36, xp: 5, radio: 0.7, altura: 2.2, color: 0x7fd1ff },
    asalto: { nombre: "Dron de asalto", vida: 90, xp: 5, radio: 0.9, altura: 0.9, color: 0xff8a4c },
    torreta: { nombre: "Torreta", vida: 150, xp: 10, radio: 1.0, altura: 1.6, color: 0x8a8f99 },
    elite: { nombre: "Guardián de cabina", vida: 400, escudo: 150, xp: 10, radio: 1.3, altura: 1.2, color: 0x9c6cff },
  });

  // Datos públicos de los sectores.
  const SECTORES_PUBLICOS = congelar(DEFINICION.map(function (d) {
    return { id: d.id, nombre: d.nombre, minutos: d.minutos, arma: d.arma, oleadas: d.oleadas.length };
  }));

  // ---------------------------------------------------------------- utilidades puras

  // Distancia a lo largo del rayo (o ∞) a una esfera. o y d: origen y dirección normalizada.
  function distanciaRayo(o, d, c, r) {
    const ox = c.x - o.x, oy = c.y - o.y, oz = c.z - o.z;
    const t = ox * d.x + oy * d.y + oz * d.z;
    if (t < 0) return Infinity;
    const q2 = ox * ox + oy * oy + oz * oz - t * t;
    if (q2 > r * r) return Infinity;
    return Math.max(0, t - Math.sqrt(r * r - q2));
  }

  // ¿El segmento a→b toca la esfera (c, r)?
  function segmentoToca(a, b, c, r) {
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const l2 = abx * abx + aby * aby + abz * abz;
    let t = l2 > 0 ? ((c.x - a.x) * abx + (c.y - a.y) * aby + (c.z - a.z) * abz) / l2 : 0;
    t = Math.min(1, Math.max(0, t));
    const px = a.x + abx * t - c.x, py = a.y + aby * t - c.y, pz = a.z + abz * t - c.z;
    return px * px + py * py + pz * pz <= r * r;
  }

  // Descuenta un fotograma a un temporizador (segundos). Copia local de restarFotograma (datos.js): un resto menor
  // que UMBRAL_FOTOGRAMA cuenta como cero. Nunca devuelve negativos.
  function restar(t, dt) {
    const resto = t - dt;
    return resto < UMBRAL_FOTOGRAMA ? 0 : resto;
  }

  // ¿Cuánto avanza el segmento a→b (fracción de 0 a 1) en el plano x/z hasta tocar un círculo (c, r)? Infinity si no
  // lo toca. Si a ya está dentro del círculo, 0.
  function cruceCirculo(ax, az, bx, bz, cx, cz, r) {
    const dx = bx - ax, dz = bz - az;
    const fx = ax - cx, fz = az - cz;
    const c = fx * fx + fz * fz - r * r;
    if (c <= 0) return 0;
    const a = dx * dx + dz * dz;
    if (a <= 0) return Infinity;
    const b = 2 * (fx * dx + fz * dz);
    const disc = b * b - 4 * a * c;
    if (disc < 0) return Infinity;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    return t >= 0 && t <= 1 ? t : Infinity;
  }

  // Generador pseudoaleatorio (mulberry32). Sin semilla entera usa Math.random una vez.
  function crearRng(semilla) {
    let x = Number.isInteger(semilla) ? semilla >>> 0 : Math.floor(Math.random() * 4294967296) >>> 0;
    return function () {
      x = (x + 0x6d2b79f5) >>> 0;
      let t = x;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Id del puntero de un evento (0 si el navegador no lo da).
  const idPuntero = function (ev) { return ev && ev.pointerId !== undefined ? ev.pointerId : 0; };

  // ¿La entrada principal es táctil? Solo con «pointer: coarse» (móvil o tableta). Un portátil con pantalla táctil
  // (maxTouchPoints > 0 pero puntero fino) no la muestra hasta el primer toque real (alPunteroVentana).
  function esPantallaTactil() {
    try {
      return typeof window !== "undefined" && typeof window.matchMedia === "function" &&
        window.matchMedia("(pointer: coarse)").matches;
    } catch (err) {
      return false;
    }
  }

  // FOV vertical (grados) para un aspecto ancho/alto. Hor+: nunca menos de FOV_HORIZONTAL_MIN en horizontal (en
  // vertical, 390x844, da 130° vertical y 90° horizontal); en pantallas anchas, FOV_VERTICAL (72°). El cambio de
  // régimen es continuo (aspecto 1,376, donde los dos dan 72° vertical y 90° horizontal).
  function fovVertical(aspecto) {
    if (!(aspecto > 0)) return FOV_VERTICAL;
    const medioH = (FOV_HORIZONTAL_MIN / 2) * Math.PI / 180;
    const desdeHorizontal = 2 * Math.atan(Math.tan(medioH) / aspecto) * 180 / Math.PI;
    return Math.min(FOV_VERTICAL_MAX, Math.max(FOV_VERTICAL, desdeHorizontal));
  }

  // Bonos del personaje, saneados. La armadura queda entre 0 y ARMADURA_MAX.
  function normalizarBonos(b) {
    const o = b && typeof b === "object" ? b : {};
    const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    return {
      vida: Math.max(0, num(o.vida)),
      dano: Math.max(0, num(o.dano)),
      armadura: Math.min(ARMADURA_MAX, Math.max(0, num(o.armadura))),
      velocidad: Math.max(0, num(o.velocidad)),
    };
  }

  // Modo de prueba: solo con opciones.prueba === true o con el parámetro de URL prueba exactamente "1" (DEC-7,
  // P1-#97; igual que aventura-ui.js). ?noprueba=10, ?prueba=10 o #prueba=1 no lo activan.
  function pruebaActiva(opciones) {
    if (opciones.prueba === true) return true;
    try {
      const href = globalThis.location && globalThis.location.href;
      if (typeof href !== "string") return false;
      const q = href.indexOf("?");
      if (q < 0) return false;
      const almohadilla = href.indexOf("#", q);
      const consulta = href.slice(q + 1, almohadilla < 0 ? href.length : almohadilla);
      const Params = globalThis.URLSearchParams;
      if (typeof Params === "function") return new Params(consulta).get("prueba") === "1";
      return consulta.split("&").indexOf("prueba=1") >= 0;
    } catch (err) {
      return false;
    }
  }

  // Crea un elemento del DOM con clase, texto y padre opcionales.
  function crearEl(tag, clase, padre, texto) {
    const el = document.createElement(tag);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    if (padre) padre.appendChild(el);
    return el;
  }

  const CSS = [
    ".ceniza3d-raiz{position:relative;width:100%;height:100%;min-height:240px;overflow:hidden;background:#05060a;color:#eef3f8;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;user-select:none;-webkit-user-select:none}",
    ".ceniza3d-canvas{position:absolute;top:0;left:0;width:100%;height:100%;display:block}",
    ".ceniza3d-canvas:focus-visible{outline:2px solid #ffd54a;outline-offset:-4px}",
    ".ceniza3d-hud{position:absolute;top:0;left:0;right:0;bottom:0;pointer-events:none}",
    ".ceniza3d-sup{position:absolute;top:10px;left:14px;right:120px;text-shadow:0 1px 3px #000;line-height:1.35}",
    ".ceniza3d-sector{font-size:14px;font-weight:700;letter-spacing:.04em}",
    ".ceniza3d-objetivo{font-size:13px;opacity:.92}",
    ".ceniza3d-enemigos{position:absolute;top:10px;right:14px;font-size:13px;text-shadow:0 1px 3px #000}",
    ".ceniza3d-vida{position:absolute;left:14px;bottom:14px;width:min(260px,45%)}",
    ".ceniza3d-vida-barra{height:10px;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.35);border-radius:3px;overflow:hidden}",
    ".ceniza3d-vida-relleno{height:100%;width:100%;background:#e8604c;transition:width .15s linear}",
    ".ceniza3d-vida-texto{margin-top:4px;font-size:13px;text-shadow:0 1px 3px #000}",
    ".ceniza3d-arma{position:absolute;right:14px;bottom:44px;font-size:14px;font-weight:700;text-shadow:0 1px 3px #000;text-align:right}",
    ".ceniza3d-municion{position:absolute;right:14px;bottom:14px;font-size:22px;font-weight:700;text-shadow:0 1px 3px #000;font-variant-numeric:tabular-nums}",
    ".ceniza3d-mira{position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px}",
    ".ceniza3d-mira::before,.ceniza3d-mira::after{content:'';position:absolute;background:rgba(255,255,255,.9);box-shadow:0 0 2px #000}",
    ".ceniza3d-mira::before{left:8px;top:0;width:2px;height:18px}",
    ".ceniza3d-mira::after{left:0;top:8px;width:18px;height:2px}",
    // Escopeta con el blanco fuera de su alcance (14 m): la mira se atenúa.
    ".ceniza3d-mira-lejos{opacity:.3}",
    // Barra del Coloso: vida de la fase (marcas en 1/3 y 2/3) y, en la fase 2, la de cada brazo.
    ".ceniza3d-coloso{display:none;position:absolute;top:70px;left:50%;transform:translateX(-50%);width:min(420px,60%);text-align:center;text-shadow:0 1px 3px #000}",
    ".ceniza3d-coloso-titulo{font-size:12px;font-weight:700;letter-spacing:.04em;margin-bottom:3px}",
    ".ceniza3d-coloso-barra{position:relative;height:8px;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.35);border-radius:3px;overflow:hidden}",
    ".ceniza3d-coloso-relleno{height:100%;width:100%;background:#9c7cff}",
    ".ceniza3d-coloso-marca{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,.55)}",
    ".ceniza3d-coloso-brazos{font-size:12px;margin-top:3px;min-height:14px}",
    // Táctil: en vertical, mensaje y barra del Coloso bajo el HUD de arriba; en apaisado (poca altura), arriba en el
    // centro, para no tapar al Coloso ni la mira.
    ".ceniza3d-raiz-tactil .ceniza3d-coloso{top:132px}",
    ".ceniza3d-raiz-tactil .ceniza3d-mensaje{top:186px}",
    "@media (max-height:500px){.ceniza3d-raiz-tactil .ceniza3d-coloso{top:8px;width:min(340px,38%)}.ceniza3d-raiz-tactil .ceniza3d-mensaje{top:56px;max-width:52%}}",
    ".ceniza3d-mensaje{position:absolute;top:44px;left:50%;transform:translateX(-50%);font-size:16px;font-weight:600;text-shadow:0 1px 4px #000;min-height:20px;width:max-content;max-width:calc(100% - 28px);text-align:center}",
    ".ceniza3d-destello{position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 40%,rgba(200,20,20,.9) 100%);opacity:0}",
    ".ceniza3d-aviso{display:none;position:absolute;left:14px;right:14px;top:50%;transform:translateY(-50%);text-align:center;font-size:15px;background:rgba(0,0,0,.7);padding:12px;border-radius:6px}",
    ".ceniza3d-pausa{display:none;position:absolute;top:0;left:0;right:0;bottom:0;background:rgba(5,6,10,.78);align-items:center;justify-content:center;pointer-events:auto;padding:16px;box-sizing:border-box;overflow:auto}",
    ".ceniza3d-pausa-aviso{color:#ffd54a !important;font-weight:600}",
    ".ceniza3d-pausa-caja{max-width:440px;width:100%;background:#12141c;border:1px solid #2c3140;border-radius:10px;padding:22px;text-align:center}",
    ".ceniza3d-pausa-caja h2{margin:0 0 10px;font-size:22px}",
    ".ceniza3d-pausa-caja p{margin:0 0 18px;font-size:14px;line-height:1.5;color:#c9d1de}",
    "@media (max-height:420px){.ceniza3d-pausa-caja{padding:14px}.ceniza3d-pausa-caja h2{font-size:18px;margin-bottom:6px}.ceniza3d-pausa-caja p{margin-bottom:10px;font-size:13px;line-height:1.4}}",
    ".ceniza3d-botones{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}",
    ".ceniza3d-boton{font:inherit;font-size:15px;padding:9px 18px;border-radius:6px;border:1px solid #6c7490;background:#242a3a;color:#eef3f8;cursor:pointer}",
    ".ceniza3d-boton:focus-visible{outline:2px solid #ffd54a;outline-offset:2px}",
    ".ceniza3d-boton-2{background:transparent}",
    // Controles táctiles: la capa solo se ve con la clase ceniza3d-raiz-tactil (ver activarTactil).
    ".ceniza3d-tactil{display:none;position:absolute;top:0;left:0;right:0;bottom:0;pointer-events:none}",
    ".ceniza3d-raiz-tactil .ceniza3d-tactil{display:block}",
    ".ceniza3d-tactil-zona{position:absolute;top:0;bottom:0;pointer-events:auto;touch-action:none;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none}",
    ".ceniza3d-tactil-mover{left:0;width:50%}",
    ".ceniza3d-tactil-mirar{right:0;width:50%}",
    ".ceniza3d-joy-pista{position:absolute;left:14px;bottom:14px;width:112px;height:112px;box-sizing:border-box;border-radius:50%;border:2px dashed rgba(255,255,255,.28);pointer-events:none}",
    ".ceniza3d-joy{position:absolute;left:0;top:0;width:112px;height:112px;margin:-56px 0 0 -56px;box-sizing:border-box;border-radius:50%;border:2px solid rgba(255,255,255,.45);background:rgba(0,0,0,.28);display:none;pointer-events:none}",
    ".ceniza3d-joy-palo{position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px 0 0 -24px;box-sizing:border-box;border-radius:50%;background:rgba(255,255,255,.4);border:1px solid rgba(255,255,255,.7)}",
    ".ceniza3d-tactil-btn{position:absolute;display:flex;align-items:center;justify-content:center;box-sizing:border-box;width:84px;height:84px;margin:0;padding:0;border-radius:50%;border:2px solid rgba(255,255,255,.6);background:rgba(20,24,34,.6);color:#fff;font:700 13px system-ui,-apple-system,'Segoe UI',sans-serif;text-shadow:0 1px 2px #000;pointer-events:auto;touch-action:none;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none;cursor:pointer}",
    ".ceniza3d-tactil-disparo{right:14px;bottom:14px;width:96px;height:96px;background:rgba(190,48,38,.7)}",
    ".ceniza3d-tactil-salto{right:124px;bottom:14px}",
    ".ceniza3d-tactil-arma{right:124px;bottom:106px;width:64px;height:64px;font-size:12px}",
    ".ceniza3d-tactil-recargar{right:30px;bottom:120px;width:64px;height:64px;font-size:12px}",
    ".ceniza3d-tactil-pausa{right:8px;top:8px;width:40px;height:40px;font-size:18px}",
    ".ceniza3d-raiz-tactil .ceniza3d-sup{right:64px}",
    ".ceniza3d-raiz-tactil .ceniza3d-enemigos{top:56px;right:14px}",
    ".ceniza3d-raiz-tactil .ceniza3d-arma{top:78px;bottom:auto;right:14px}",
    ".ceniza3d-raiz-tactil .ceniza3d-municion{top:100px;bottom:auto;right:14px;font-size:18px}",
    ".ceniza3d-raiz-tactil .ceniza3d-vida{top:76px;bottom:auto;left:14px}",
  ].join("\n");

  // ---- FIN DEL BLOQUE 1: cabecera, constantes, datos y utilidades. Sigue start().

  // ---------------------------------------------------------------- partida

  function start(opciones) {
    if (!opciones || typeof opciones !== "object") throw new TypeError("Ceniza3D.start necesita un objeto de opciones");
    const contenedor = opciones.contenedor;
    if (!contenedor || typeof contenedor.appendChild !== "function") throw new TypeError("Falta opciones.contenedor (un elemento del DOM)");
    if (typeof THREE === "undefined") throw new Error("Falta three.js: carga vendor/three.min.js antes de shooter3d.js");
    const indiceInicial = ORDEN.indexOf(opciones.sectorInicial === undefined ? "S1" : opciones.sectorInicial);
    if (indiceInicial < 0) throw new RangeError("sectorInicial debe ser S1, S2, S3 o COLOSO");

    const bonos = normalizarBonos(opciones.bonos);
    const prueba = pruebaActiva(opciones);
    const rng = crearRng(opciones.semilla);
    const cbs = {
      onVictoria: opciones.onVictoria, onCaida: opciones.onCaida,
      onSalir: opciones.onSalir, onXP: opciones.onXP,
    };
    const vidaMax = VIDA_BASE + bonos.vida;

    // ---- estado del viajero
    const jugador = {
      pos: new THREE.Vector3(0, 0, INICIO_Z), vy: 0, enSuelo: true,
      yaw: 0, pitch: 0, vida: vidaMax, destello: 0,
      // Velocidad en el plano (m/s) medida en el último paso, para el adelanto del barrido del Coloso.
      velX: 0, velZ: 0,
    };

    // ---- estado de la partida
    let indice = indiceInicial;
    let def = DEFINICION[indice];
    let arena = false;
    let escenario = null;
    let puertas = [];
    let segSiguiente = 0;
    let oleadaActiva = -1;
    let enemigos = [];
    let balas = [];
    let plasmas = [];
    let pickups = [];
    let efectos = [];
    let telegrafos = [];
    let coloso = null;
    let botiquinArena = { t: 0, lado: 1 };   // reaparición del botiquín de la arena
    let armasDesbloqueadas = [];
    let armaActual = null;
    let municion = {};
    let columnas = [];           // { x, z, r, paraBalas }: columnas del escenario (chocan con el viajero)
    // Cadencia por arma: el rifle no hereda la espera de la escopeta al cambiar de arma.
    let cadencias = { rifle: 0, escopeta: 0, plasma: 0 };
    let caidaPendiente = false;  // la vida llegó a 0 en este paso: se resuelve al final de avanzar() (doble KO)
    let recargaT = 0;
    let recargaArma = null;
    // Fuentes de disparo separadas: soltar una (p. ej. F) no corta otra que siga pulsada (el clic). Las teclas F y J
    // se leen de `teclas` (ver disparando()).
    let fuego = { raton: false, tactil: false };
    let saltoPedido = false;     // flanco de Espacio o del botón SALTAR: un salto por pulsación (se consume en el paso)
    let teclas = {};
    let pausado = true;
    let haJugado = false;
    let terminado = false;
    // true mientras un gesto empezado sobre la capa de pausa no ha terminado (ver hud.pausa).
    let pausaPulsada = false;
    let resultado = null;
    let tiempo = 0;
    let xp = 0;
    let derrotados = 0;
    const bajasPorArma = { rifle: 0, escopeta: 0, plasma: 0 };   // solo para el resumen; no cambia la partida
    let mensajeTexto = "";
    let mensajeDesde = 0;
    let mensajeHasta = 0;
    let colaMensajes = [];       // { texto, dur }: esperan a que el visible lleve MENSAJE_MIN s en pantalla
    let avisoPausa = "";         // aviso de la pausa (p. ej. el navegador rechazó el bloqueo del puntero)
    let avisoBloqueoT = -10;
    let destruido = false;
    let frameId = null;
    let ultimoT = null;
    let modoPaso = prueba;       // en modo de prueba el tiempo solo avanza con step(n), no con el reloj de pared
    let cursorPrueba = null;     // última posición del cursor (modo de prueba)

    // ---- estado táctil: joystick flotante (f adelante, r derecha, entre -1 y 1), mirar y reinicios de botones
    const joy = { id: null, origenX: 0, origenY: 0, f: 0, r: 0 };
    const mirarT = { id: null, x: 0, y: 0 };
    const reiniciadoresTactiles = [];
    let tactilActivo = false;

    // ---- recursos de render
    const geo = {};
    const matBasico = {};
    const escuchas = [];
    const hudCache = {};
    let matLinea = null;
    let raiz = null, canvas = null, hud = null, estiloEl = null, observador = null;
    let renderer = null, escena = null, camara = null, luzHemi = null, luzSol = null;

    // Recursos de esta partida que se crean una vez y se reutilizan. destruir() solo libera los suyos.
    const compartidos = new Set();
    const lineasLibres = [];                          // trazadores terminados, listos para reutilizar
    const matsLibres = { esfera: [], anillo: [] };    // materiales de efecto terminados
    const geoEnemigos = {};                           // geometrías de enemigos, una por tipo y forma

    // Quita un objeto 3D de su padre y libera sus geometrías y materiales propios.
    // Los recursos marcados en el conjunto "compartidos" no se liberan aquí.
    function desmontar(obj) {
      if (!obj) return;
      if (obj.parent) obj.parent.remove(obj);
      obj.traverse(function (o) {
        if (o.geometry && !compartidos.has(o.geometry)) o.geometry.dispose();
        if (o.material) {
          (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
            if (!compartidos.has(m)) m.dispose();
          });
        }
      });
    }

    // ---- utilidades de la partida

    function llamar(fn) {
      if (typeof fn !== "function") return;
      const args = Array.prototype.slice.call(arguments, 1);
      try { fn.apply(null, args); } catch (err) { console.error("Ceniza3D: error en un callback", err); }
    }

    function escuchar(obj, tipo, fn) {
      obj.addEventListener(tipo, fn);
      escuchas.push([obj, tipo, fn]);
    }

    function prevenir(ev) {
      if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
    }

    // Mensajes del HUD en cola: si hay uno visible que lleva menos de MENSAJE_MIN s, el nuevo espera su turno (antes,
    // los tres «Arma nueva» de entrar en el Coloso se pisaban y se veían 0 s). Un texto repetido no se encola dos veces.
    function mensaje(texto, dur) {
      const visible = mensajeTexto !== "" && tiempo < mensajeHasta;
      if (visible && texto === mensajeTexto) {
        mensajeHasta = Math.max(mensajeHasta, tiempo + (dur || 2.5));
        return;
      }
      if (visible && (tiempo - mensajeDesde < MENSAJE_MIN || colaMensajes.length > 0)) {
        if (colaMensajes.some(function (m) { return m.texto === texto; })) return;
        colaMensajes.push({ texto: texto, dur: dur });
        if (colaMensajes.length > MENSAJES_EN_COLA) colaMensajes.shift();
        return;
      }
      mostrarMensaje(texto, dur);
    }

    function mostrarMensaje(texto, dur) {
      mensajeTexto = texto;
      mensajeDesde = tiempo;
      mensajeHasta = tiempo + (dur || 2.5);
    }

    // Pasa al siguiente mensaje de la cola cuando el visible ya lleva MENSAJE_MIN s (o ha caducado).
    function avanzarMensajes() {
      if (colaMensajes.length === 0) return;
      if (tiempo < mensajeHasta && tiempo - mensajeDesde < MENSAJE_MIN) return;
      const m = colaMensajes.shift();
      mostrarMensaje(m.texto, m.dur);
    }

    function ganarXP(cantidad, origen) {
      xp += cantidad;
      llamar(cbs.onXP, cantidad, origen);
    }

    function matColor(hex) {
      if (!matBasico[hex]) {
        matBasico[hex] = new THREE.MeshBasicMaterial({ color: hex });
        compartidos.add(matBasico[hex]);
      }
      return matBasico[hex];
    }

    // Material transparente de efecto. Se reutiliza al terminar el efecto, porque su opacidad se anima por separado.
    function matEfecto(clave, opciones) {
      const libres = matsLibres[clave];
      if (libres.length > 0) return libres.pop();
      const m = new THREE.MeshBasicMaterial(opciones);
      compartidos.add(m);
      return m;
    }

    function formatoTiempo(seg) {
      const s = Math.floor(seg);
      return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    }

    function torso() {
      return new THREE.Vector3(jugador.pos.x, jugador.pos.y + 1.0, jugador.pos.z);
    }

    function origenDe(e) {
      const p = e.grupo.position;
      return new THREE.Vector3(p.x, p.y, p.z);
    }

    // ---- DOM: raíz, canvas, HUD y menú de pausa

    function construirHUD() {
      raiz = crearEl("div", "ceniza3d-raiz", null);
      canvas = crearEl("canvas", "ceniza3d-canvas", raiz);
      canvas.tabIndex = 0;
      canvas.setAttribute("role", "application");
      canvas.setAttribute("aria-label", "Escena 3D del juego");
      hud = crearEl("div", "ceniza3d-hud", raiz);
      const sup = crearEl("div", "ceniza3d-sup", hud);
      hud.sector = crearEl("div", "ceniza3d-sector", sup);
      hud.objetivo = crearEl("div", "ceniza3d-objetivo", sup);
      hud.objetivo.setAttribute("aria-live", "polite");
      hud.enemigos = crearEl("div", "ceniza3d-enemigos", hud);
      const vida = crearEl("div", "ceniza3d-vida", hud);
      hud.vidaRelleno = crearEl("div", "ceniza3d-vida-relleno", crearEl("div", "ceniza3d-vida-barra", vida));
      hud.vidaTexto = crearEl("div", "ceniza3d-vida-texto", vida);
      hud.arma = crearEl("div", "ceniza3d-arma", hud);
      hud.municion = crearEl("div", "ceniza3d-municion", hud);
      hud.mira = crearEl("div", "ceniza3d-mira", hud);
      hud.coloso = crearEl("div", "ceniza3d-coloso", hud);
      hud.colosoTitulo = crearEl("div", "ceniza3d-coloso-titulo", hud.coloso);
      const barraColoso = crearEl("div", "ceniza3d-coloso-barra", hud.coloso);
      hud.colosoRelleno = crearEl("div", "ceniza3d-coloso-relleno", barraColoso);
      for (const pos of ["33.333%", "66.667%"]) crearEl("div", "ceniza3d-coloso-marca", barraColoso).style.left = pos;
      hud.colosoBrazos = crearEl("div", "ceniza3d-coloso-brazos", hud.coloso);
      hud.mensaje = crearEl("div", "ceniza3d-mensaje", hud);
      hud.mensaje.setAttribute("aria-live", "polite");
      hud.destello = crearEl("div", "ceniza3d-destello", hud);
      hud.aviso = crearEl("div", "ceniza3d-aviso", hud);
      construirTactil(hud);
      hud.pausa = crearEl("div", "ceniza3d-pausa", raiz);
      hud.pausa.setAttribute("role", "dialog");
      const caja = crearEl("div", "ceniza3d-pausa-caja", hud.pausa);
      hud.pausaTitulo = crearEl("h2", null, caja);
      // El nombre del diálogo es su título, que cambia entre pausa, inicio y fin de partida.
      hud.pausaTitulo.setAttribute("id", "ceniza3d-pausa-titulo");
      hud.pausa.setAttribute("aria-labelledby", "ceniza3d-pausa-titulo");
      hud.pausaAviso = crearEl("p", "ceniza3d-pausa-aviso", caja);
      hud.pausaAviso.setAttribute("role", "status");
      hud.pausaTexto = crearEl("p", null, caja);
      const botones = crearEl("div", "ceniza3d-botones", caja);
      hud.botonContinuar = crearEl("button", "ceniza3d-boton", botones, "Continuar");
      hud.botonSalir = crearEl("button", "ceniza3d-boton ceniza3d-boton-2", botones, "Salir");
      hud.botonContinuar.type = "button";
      hud.botonSalir.type = "button";
      escuchar(hud.botonContinuar, "click", reanudar);
      escuchar(hud.botonSalir, "click", salir);
      // Un clic en la capa de pausa (fuera de los botones) también reanuda: es el gesto que pide el puntero.
      // Solo cuenta si el gesto EMPEZÓ en la capa (pointerdown en ella): en táctil, el botón II pausa en su
      // pointerdown y el click que el navegador genera al levantar el dedo cae ya sobre la capa; sin esta
      // marca reanudaría en el acto y no habría forma de pausar con el dedo.
      escuchar(hud.pausa, "pointerdown", function (ev) {
        const t = ev && ev.target;
        pausaPulsada = !(t && typeof t.closest === "function" && t.closest("button,a"));
      });
      escuchar(hud.pausa, "click", function (ev) {
        const empezoEnCapa = pausaPulsada;
        pausaPulsada = false;
        const t = ev && ev.target;
        if (t && typeof t.closest === "function" && t.closest("button,a")) return;
        if (!empezoEnCapa) return;
        if (pausado && !terminado) reanudar();
      });
      estiloEl = crearEl("style", null, null, CSS);
      (document.head || contenedor).appendChild(estiloEl);
      contenedor.appendChild(raiz);
    }

    // ---- controles táctiles. La capa va dentro del HUD (bajo el menú de pausa). Solo se ve en raiz con
    // la clase ceniza3d-raiz-tactil. Joystick flotante: el origen es el primer toque en la mitad izquierda.
    function construirTactil(padre) {
      const capa = crearEl("div", "ceniza3d-tactil", padre);
      const zonaMover = crearEl("div", "ceniza3d-tactil-zona ceniza3d-tactil-mover", capa);
      crearEl("div", "ceniza3d-joy-pista", zonaMover);
      hud.joyBase = crearEl("div", "ceniza3d-joy", zonaMover);
      hud.joyPalo = crearEl("div", "ceniza3d-joy-palo", hud.joyBase);
      const zonaMirar = crearEl("div", "ceniza3d-tactil-zona ceniza3d-tactil-mirar", capa);
      const botonDisparo = crearBotonTactil(capa, "ceniza3d-tactil-disparo", "Disparar");
      const botonSalto = crearBotonTactil(capa, "ceniza3d-tactil-salto", "Saltar");
      const botonArma = crearBotonTactil(capa, "ceniza3d-tactil-arma", "Arma");
      const botonRecargar = crearBotonTactil(capa, "ceniza3d-tactil-recargar", "Recargar");
      const botonPausa = crearBotonTactil(capa, "ceniza3d-tactil-pausa", "II");
      botonPausa.setAttribute("aria-label", "Pausa");

      escuchar(zonaMover, "pointerdown", function (ev) {
        if (joy.id !== null || pausado || terminado || destruido) return;
        joy.id = idPuntero(ev);
        joy.origenX = ev.clientX || 0;
        joy.origenY = ev.clientY || 0;
        capturar(zonaMover, ev);
        prevenir(ev);
        const caja = zonaMover.getBoundingClientRect ? zonaMover.getBoundingClientRect() : null;
        if (caja) {
          hud.joyBase.style.left = (joy.origenX - caja.left) + "px";
          hud.joyBase.style.top = (joy.origenY - caja.top) + "px";
        }
        hud.joyBase.style.display = "block";
        moverJoy(0, 0);
      });
      escuchar(zonaMover, "pointermove", function (ev) {
        if (joy.id === null || joy.id !== idPuntero(ev)) return;
        moverJoy((ev.clientX || 0) - joy.origenX, (ev.clientY || 0) - joy.origenY);
      });
      const soltarJoyEv = function (ev) {
        if (joy.id === null || joy.id !== idPuntero(ev)) return;
        soltarJoy();
      };
      escuchar(zonaMover, "pointerup", soltarJoyEv);
      escuchar(zonaMover, "pointercancel", soltarJoyEv);

      escuchar(zonaMirar, "pointerdown", function (ev) {
        if (mirarT.id !== null || pausado || terminado || destruido) return;
        mirarT.id = idPuntero(ev);
        mirarT.x = ev.clientX || 0;
        mirarT.y = ev.clientY || 0;
        capturar(zonaMirar, ev);
        prevenir(ev);
      });
      escuchar(zonaMirar, "pointermove", function (ev) {
        if (mirarT.id === null || mirarT.id !== idPuntero(ev) || pausado || terminado) return;
        const x = ev.clientX || 0, y = ev.clientY || 0;
        girarTactil(x - mirarT.x, y - mirarT.y);
        mirarT.x = x;
        mirarT.y = y;
      });
      const soltarMirarEv = function (ev) {
        if (mirarT.id === null || mirarT.id !== idPuntero(ev)) return;
        mirarT.id = null;
      };
      escuchar(zonaMirar, "pointerup", soltarMirarEv);
      escuchar(zonaMirar, "pointercancel", soltarMirarEv);

      // Mantener pulsado: DISPARAR dispara mientras el dedo esté encima, y arrastrar ese dedo gira la cámara (así se
      // apunta y dispara con el mismo pulgar). SALTAR salta una vez por toque, como Espacio.
      botonTactil(botonDisparo, function () { fuego.tactil = true; }, function () { fuego.tactil = false; }, girarTactil);
      botonTactil(botonSalto, function () { saltoPedido = true; }, function () {});

      // Un toque: cambia al arma desbloqueada siguiente, recarga, o pausa y reanuda.
      escuchar(botonArma, "pointerdown", function (ev) {
        prevenir(ev);
        if (pausado || terminado) return;
        armaSiguiente();
      });
      escuchar(botonRecargar, "pointerdown", function (ev) {
        prevenir(ev);
        if (pausado || terminado) return;
        recargar();
      });
      escuchar(botonPausa, "pointerdown", function (ev) {
        prevenir(ev);
        alternarPausa();
      });
    }

    function crearBotonTactil(padre, clase, texto) {
      const b = crearEl("button", "ceniza3d-tactil-btn " + clase, padre, texto);
      b.type = "button";
      return b;
    }

    // Giro de la cámara con el dedo (px de desplazamiento).
    function girarTactil(dx, dy) {
      jugador.yaw -= dx * SENSIBILIDAD_TACTIL;
      jugador.pitch = Math.max(-1.25, Math.min(1.25, jugador.pitch - dy * SENSIBILIDAD_TACTIL));
    }

    // Botón que se mantiene pulsado: alBajar al tocarlo y alSubir al soltarlo (mismo puntero). alMover (opcional)
    // recibe el desplazamiento del dedo mientras sigue pulsado (con la captura, aunque salga del botón).
    function botonTactil(el, alBajar, alSubir, alMover) {
      let id = null;
      let ultX = 0, ultY = 0;
      escuchar(el, "pointerdown", function (ev) {
        if (id !== null || pausado || terminado || destruido) return;
        id = idPuntero(ev);
        ultX = ev.clientX || 0;
        ultY = ev.clientY || 0;
        capturar(el, ev);
        prevenir(ev);
        alBajar();
      });
      if (alMover) {
        escuchar(el, "pointermove", function (ev) {
          if (id === null || idPuntero(ev) !== id || pausado || terminado) return;
          const x = ev.clientX || 0, y = ev.clientY || 0;
          alMover(x - ultX, y - ultY);
          ultX = x;
          ultY = y;
        });
      }
      const soltar = function (ev) {
        if (id === null || idPuntero(ev) !== id) return;
        id = null;
        alSubir();
      };
      escuchar(el, "pointerup", soltar);
      escuchar(el, "pointercancel", soltar);
      reiniciadoresTactiles.push(function () {
        if (id !== null) {
          id = null;
          alSubir();
        }
      });
    }

    // Captura el puntero para seguir recibiendo sus movimientos fuera del elemento (si el navegador lo permite).
    function capturar(el, ev) {
      if (el && typeof el.setPointerCapture === "function" && ev && ev.pointerId !== undefined) {
        try { el.setPointerCapture(ev.pointerId); } catch (err) {
          // Sin captura, el toque sigue llegando al elemento donde empezó.
        }
      }
    }

    // Recibe el desplazamiento del dedo desde el origen y lo convierte en joy.f y joy.r (entre -1 y 1).
    function moverJoy(dx, dy) {
      const l = Math.hypot(dx, dy);
      const k = l > RADIO_JOY ? RADIO_JOY / l : 1;
      const x = dx * k, y = dy * k;
      joy.r = x / RADIO_JOY;
      joy.f = -y / RADIO_JOY;
      if (Math.hypot(joy.f, joy.r) < ZONA_MUERTA_JOY) {
        joy.f = 0;
        joy.r = 0;
      }
      if (hud.joyPalo) hud.joyPalo.style.transform = "translate(" + x + "px, " + y + "px)";
    }

    function soltarJoy() {
      joy.id = null;
      joy.f = 0;
      joy.r = 0;
      if (hud.joyBase) hud.joyBase.style.display = "none";
      if (hud.joyPalo) hud.joyPalo.style.transform = "";
    }

    // Suelta todo lo que el dedo tuviera pulsado (al pausar, al terminar o al perder el foco).
    function soltarTactil() {
      reiniciadoresTactiles.forEach(function (f) { f(); });
      soltarJoy();
      mirarT.id = null;
    }

    // Muestra la capa táctil. Se llama al arrancar con «pointer: coarse», o al primer toque real.
    function activarTactil() {
      if (tactilActivo || destruido || !raiz) return;
      tactilActivo = true;
      raiz.className = "ceniza3d-raiz ceniza3d-raiz-tactil";
      if (pausado && !terminado) mostrarPausa();
    }

    // Oculta la capa táctil (un ratón de verdad en un portátil con pantalla táctil) y suelta lo que tuviera pulsado.
    function desactivarTactil() {
      if (!tactilActivo || destruido || !raiz) return;
      tactilActivo = false;
      soltarTactil();
      raiz.className = "ceniza3d-raiz";
      if (pausado && !terminado) mostrarPausa();
    }

    // Eventos de puntero de la ventana: un toque muestra la capa táctil y un ratón de verdad la oculta. Se miran solo los
    // eventos de puntero con pointerType: los de ratón emulados que siguen a un toque (mousemove, mousedown) no cuentan.
    // Un ratón solo la oculta con un clic o moviéndose de verdad (el navegador manda un pointermove de ratón falso, sin
    // desplazamiento, al cargar la página), y nunca si el puntero principal es táctil («pointer: coarse»).
    function alPunteroVentana(ev) {
      const tipo = ev && ev.pointerType;
      if (tipo === "touch") {
        activarTactil();
        return;
      }
      if (tipo !== "mouse" || !tactilActivo || esPantallaTactil()) return;
      const seMueve = (ev.movementX || 0) !== 0 || (ev.movementY || 0) !== 0;
      if (ev.type === "pointerdown" || seMueve) desactivarTactil();
    }

    function mostrarPausa() {
      hud.pausaTitulo.textContent = haJugado ? "Pausa" : "Ceniza · Fase 3D";
      const accion = haJugado ? "Pulsa Continuar para seguir." : "Pulsa Empezar para jugar.";
      hud.pausaTexto.textContent = tactilActivo
        ? accion + " Joystick a la izquierda: moverse · Arrastra a la derecha, o sobre DISPARAR, para mirar · " +
          "DISPARAR, SALTAR, RECARGAR y ARMA · II pausa"
        : accion + " WASD mueve · Ratón mira · Espacio salta · Shift corre · Clic, F o J dispara · R recarga · " +
          "1, 2 y 3 cambian de arma · Esc o P pausa";
      hud.pausaAviso.textContent = avisoPausa;
      hud.pausaAviso.style.display = avisoPausa ? "" : "none";
      hud.botonContinuar.textContent = haJugado ? "Continuar" : "Empezar";
      hud.botonContinuar.style.display = "";
      hud.botonSalir.style.display = "";
      hud.pausa.style.display = "flex";
    }

    function ocultarPausa() {
      hud.pausa.style.display = "none";
    }

    function mostrarFin(res, r) {
      hud.pausaTitulo.textContent = res === "victoria" ? "Coloso derrotado" : "Has caído";
      hud.pausaTexto.textContent = "Tiempo: " + formatoTiempo(r.tiempo) + " · XP: " + r.xp +
        " · Enemigos derrotados: " + r.enemigosDerrotados;
      // La XP del panel es la de todo el intento; quien aloja la fase puede avisar de cuánta conserva (avisoCaida).
      const avisoFin = res === "caida" && typeof opciones.avisoCaida === "string" ? opciones.avisoCaida : "";
      hud.pausaAviso.textContent = avisoFin;
      hud.pausaAviso.style.display = avisoFin ? "" : "none";
      hud.botonContinuar.style.display = "none";
      hud.botonSalir.style.display = "none";
      hud.pausa.style.display = "flex";
    }

    function poner(el, clave, valor) {
      if (hudCache[clave] !== valor) {
        hudCache[clave] = valor;
        el.textContent = valor;
      }
    }

    // ---- render

    // Mide la raíz, que es lo que de verdad ocupa el lienzo (CSS 100 % x 100 %). Antes medía el contenedor: con un
    // contenedor sin altura propia (aventura, .av-3d con min-height) la raíz quedaba en 240 px y el búfer en 360, y la
    // imagen salía aplastada x1,5 (CTL-01). renderer.setSize(..., false) no toca el CSS: el búfer sigue a la raíz.
    function ajustarTamano() {
      if (!camara) return;
      const w = (raiz && raiz.clientWidth) || contenedor.clientWidth || 960;
      const h = (raiz && raiz.clientHeight) || contenedor.clientHeight || 540;
      camara.aspect = w / h;
      camara.fov = fovVertical(camara.aspect);
      camara.updateProjectionMatrix();
      if (renderer) renderer.setSize(w, h, false);
    }

    function iniciarRender() {
      geo.bala = new THREE.SphereGeometry(0.12, 8, 6);
      geo.plasma = new THREE.SphereGeometry(0.2, 10, 8);
      geo.pickup = new THREE.BoxGeometry(0.5, 0.5, 0.5);
      geo.esfera = new THREE.SphereGeometry(1, 12, 8);
      geo.anillo = new THREE.RingGeometry(3.1, 3.5, 40);
      matLinea = new THREE.LineBasicMaterial({ color: 0xfff2a8 });
      Object.values(geo).forEach(function (g) { compartidos.add(g); });
      compartidos.add(matLinea);

      escena = new THREE.Scene();
      escena.background = new THREE.Color(0x05060a);
      escena.fog = new THREE.Fog(0x05060a, 14, 70);
      luzHemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.0);
      luzSol = new THREE.DirectionalLight(0xffffff, 0.7);
      luzSol.position.set(6, 14, 4);
      escena.add(luzHemi);
      escena.add(luzSol);
      camara = new THREE.PerspectiveCamera(FOV_VERTICAL, 16 / 9, 0.1, 220);
      camara.rotation.order = "YXZ";
      try {
        renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
      } catch (err) {
        renderer = null;
        hud.aviso.textContent = "Tu navegador no admite WebGL: la fase 3D no se puede jugar aquí.";
        hud.aviso.style.display = "block";
      }
      ajustarTamano();
    }

    function actualizarCamara() {
      camara.position.set(jugador.pos.x, jugador.pos.y + ALTURA_OJOS, jugador.pos.z);
      camara.rotation.set(jugador.pitch, jugador.yaw, 0);
    }

    function aplicarAmbiente(a) {
      luzHemi.color.setHex(a.cielo);
      luzHemi.groundColor.setHex(a.suelo);
      escena.background.setHex(a.niebla);
      escena.fog.color.setHex(a.niebla);
      escena.fog.near = arena ? 30 : 14;
      escena.fog.far = arena ? 90 : 70;
    }

    // ---- escenarios

    function montarPasillo(d) {
      const n = d.oleadas.length;
      const largo = TRAMO * n + 14;
      const zIni = 12;
      const zFin = zIni - largo;
      const zMedio = (zIni + zFin) / 2;
      const g = new THREE.Group();
      const piso = new THREE.Mesh(
        new THREE.PlaneGeometry(2 * MEDIO_PASILLO, largo),
        new THREE.MeshStandardMaterial({ color: d.ambiente.piso, roughness: 0.9 }),
      );
      piso.rotation.x = -Math.PI / 2;
      piso.position.set(0, 0, zMedio);
      g.add(piso);
      const matPared = new THREE.MeshStandardMaterial({ color: d.ambiente.pared, roughness: 0.7 });
      const matCol = new THREE.MeshStandardMaterial({ color: d.ambiente.columna, roughness: 0.5, metalness: 0.2 });
      columnas = [];
      for (const lado of [-1, 1]) {
        const pared = new THREE.Mesh(new THREE.BoxGeometry(1, 6, largo), matPared);
        pared.position.set(lado * (MEDIO_PASILLO + 0.5), 3, zMedio);
        g.add(pared);
        for (let z = 6; z > zFin; z -= 11) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.5, RADIO_COLUMNA_PASILLO, ALTO_COLUMNA_PASILLO, 8), matCol);
          col.position.set(lado * (MEDIO_PASILLO - 1.2), ALTO_COLUMNA_PASILLO / 2, z);
          g.add(col);
          // Las columnas del pasillo paran las balas de los enemigos y los disparos del viajero.
          columnas.push({ x: col.position.x, z: z, r: RADIO_COLUMNA_PASILLO, paraBalas: true });
        }
      }
      puertas = [];
      for (let k = 0; k < n; k++) {
        const z = -TRAMO * (k + 1);
        const malla = new THREE.Mesh(
          new THREE.BoxGeometry(2 * MEDIO_PASILLO, 4.5, 0.6),
          new THREE.MeshStandardMaterial({
            color: d.ambiente.acento, emissive: d.ambiente.acento, emissiveIntensity: 0.6,
            transparent: true, opacity: 0.55, depthWrite: false,
          }),
        );
        malla.position.set(0, 2.25, z);
        g.add(malla);
        puertas.push({ z: z, malla: malla, cerrada: false });
      }
      return g;
    }

    function montarArena() {
      const g = new THREE.Group();
      const suelo = new THREE.Mesh(
        new THREE.CircleGeometry(RADIO_ARENA + 2, 48),
        new THREE.MeshStandardMaterial({ color: def.ambiente.piso, roughness: 0.9 }),
      );
      suelo.rotation.x = -Math.PI / 2;
      g.add(suelo);
      const matCol = new THREE.MeshStandardMaterial({ color: def.ambiente.columna, roughness: 0.5 });
      columnas = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, RADIO_COLUMNA_ARENA, 6, 10), matCol);
        col.position.set(Math.cos(a) * 12, 3, Math.sin(a) * 12);
        g.add(col);
        // En la arena las columnas solo chocan con el viajero: no paran balas. Con misiles y barrido como únicos
        // ataques a distancia de la fase 2, una columna que parase balas sería un refugio total.
        columnas.push({ x: col.position.x, z: col.position.z, r: RADIO_COLUMNA_ARENA, paraBalas: false });
      }
      return g;
    }

    // Coloso: cuerpo, ojo, núcleo (fase 3) y dos brazos (fase 2). Partes en coordenadas locales.
    function crearColoso() {
      const grupo = new THREE.Group();
      grupo.position.set(0, COLOSO_Y, COLOSO_Z);
      const matCuerpo = new THREE.MeshStandardMaterial({ color: 0x3a3f4d, roughness: 0.45, metalness: 0.5 });
      const cuerpo = new THREE.Mesh(new THREE.SphereGeometry(3.2, 24, 18), matCuerpo);
      grupo.add(cuerpo);
      const matOjo = new THREE.MeshStandardMaterial({ color: 0xff3b2e, emissive: 0xff3b2e, emissiveIntensity: 0.3, roughness: 0.3 });
      const ojo = new THREE.Mesh(new THREE.SphereGeometry(1.1, 20, 14), matOjo);
      ojo.position.set(0, 0.6, 2.9);
      grupo.add(ojo);
      const matNucleo = new THREE.MeshStandardMaterial({ color: 0xffd54a, emissive: 0xffd54a, emissiveIntensity: 1.2 });
      const nucleo = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), matNucleo);
      nucleo.visible = false;
      grupo.add(nucleo);
      const matBrazo = new THREE.MeshStandardMaterial({ color: 0x555c6e, roughness: 0.6, metalness: 0.4 });
      const brazos = [-1, 1].map(function (lado) {
        const malla = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.6, 2.6), matBrazo);
        malla.position.set(lado * 1.1, 0.4, 2.9);
        malla.visible = false;
        grupo.add(malla);
        return { vida: PV_BRAZO, vivo: false, malla: malla };
      });
      escenario.add(grupo);
      return {
        tipo: "coloso", grupo: grupo, cuerpo: cuerpo, ojoMat: matOjo, nucleo: nucleo,
        matCuerpo: matCuerpo, matBrazo: matBrazo, mats: [matCuerpo, matBrazo],
        brazos: brazos, fase: 1, pool: PV_FASE[1], ventana: 0, intro: 2,
        ataque: 3, pulso: 9, misil: 0, barrido: 0, ciclo: 0, patron: 0,
        flash: 0, muerto: false,
      };
    }

    // Geometría de forma de enemigo: se crea una vez y la comparten todos los enemigos de ese tipo.
    function geometriaEnemigo(clave, Forma) {
      if (!geoEnemigos[clave]) {
        geoEnemigos[clave] = new Forma(...Array.prototype.slice.call(arguments, 2));
        compartidos.add(geoEnemigos[clave]);
      }
      return geoEnemigos[clave];
    }

    // Enemigos: figuras sencillas con material propio (para el destello al recibir impacto).
    function crearEnemigo(tipo, x, y, z, oleada, zona) {
      const T = TIPOS[tipo];
      const grupo = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: T.color, roughness: 0.5, metalness: 0.3 });
      const mats = [mat];
      let escudoMalla = null;
      if (tipo === "explorador") {
        grupo.add(new THREE.Mesh(geometriaEnemigo("explorador.cuerpo", THREE.SphereGeometry, 0.45, 12, 10), mat));
        const ala1 = new THREE.Mesh(geometriaEnemigo("explorador.ala", THREE.BoxGeometry, 0.9, 0.05, 0.25), mat);
        ala1.position.x = 0.6;
        const ala2 = new THREE.Mesh(geometriaEnemigo("explorador.ala", THREE.BoxGeometry, 0.9, 0.05, 0.25), mat);
        ala2.position.x = -0.6;
        grupo.add(ala1, ala2);
        const ojo = new THREE.Mesh(geometriaEnemigo("explorador.ojo", THREE.SphereGeometry, 0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        ojo.position.z = -0.4;
        grupo.add(ojo);
      } else if (tipo === "asalto") {
        grupo.add(new THREE.Mesh(geometriaEnemigo("asalto.cuerpo", THREE.BoxGeometry, 1.0, 0.7, 1.2), mat));
        [-0.4, 0.4].forEach(function (px) {
          const pincho = new THREE.Mesh(geometriaEnemigo("asalto.pincho", THREE.ConeGeometry, 0.18, 0.7, 6), mat);
          pincho.position.set(px, 0.6, 0);
          grupo.add(pincho);
        });
      } else if (tipo === "torreta") {
        grupo.add(new THREE.Mesh(geometriaEnemigo("torreta.cuerpo", THREE.CylinderGeometry, 0.6, 0.7, 0.8, 12), mat));
        const cañon = new THREE.Mesh(geometriaEnemigo("torreta.canon", THREE.BoxGeometry, 1.2, 0.25, 0.25), mat);
        cañon.position.set(-0.6, 0.15, 0);
        grupo.add(cañon);
      } else {
        const cuerpo = new THREE.Mesh(geometriaEnemigo("elite.cuerpo", THREE.SphereGeometry, 0.85, 16, 12), mat);
        cuerpo.scale.y = 1.2;
        grupo.add(cuerpo);
        [-0.9, 0.9].forEach(function (px) {
          const pinza = new THREE.Mesh(geometriaEnemigo("elite.pinza", THREE.BoxGeometry, 0.35, 0.5, 0.9), mat);
          pinza.position.set(px, 0, 0.2);
          grupo.add(pinza);
        });
        escudoMalla = new THREE.Mesh(
          geometriaEnemigo("elite.escudo", THREE.TorusGeometry, 1.5, 0.06, 8, 24),
          new THREE.MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0.7 }),
        );
        grupo.add(escudoMalla);
      }
      grupo.position.set(x, y, z);
      escenario.add(grupo);
      const e = {
        tipo: tipo, grupo: grupo, mats: mats, escudoMalla: escudoMalla,
        vida: T.vida, escudo: T.escudo || 0, radio: T.radio, xp: T.xp,
        yBase: y, zona: zona, oleada: oleada, muerto: false, flash: 0,
        fase: rng() * 6, sentido: rng() < 0.5 ? -1 : 1,
        disparo: 0.8 + rng() * 1.2, golpe: PREP_GOLPE, cargaT: 4 + rng() * 2,
        cargando: 0, dirX: 0, dirZ: 0, cargaHecha: false, rafaga: 0, rafagaT: 0,
        // prep: preparación del golpe; cargaPrep: preparación de la carga; cargaResto: metros que le quedan.
        prep: 0, cargaPrep: 0, cargaResto: 0,
        // Exploradores: distancia preferida propia (9 a 15 m) y cambio de sentido de la órbita cada 2 a 4 s.
        distancia: 9 + rng() * 6, giroT: 2 + rng() * 2,
        inactivo: 0,
        // turno: asalto y élite solo se preparan para golpear con turno (MAX_ATACANTES a la vez, ver repartirTurnos).
        turno: true,
      };
      enemigos.push(e);
      return e;
    }

    // ---- oleadas y puertas

    // La puerta de atrás de una oleada (trasera) se dibuja TRAS_LINEA + 0,6 m detrás de su sitio mientras está
    // cerrada: el viajero y los asaltos llegan hasta TRAS_LINEA m detrás de la línea (limitarJugador, zonaCuerpo), y
    // con la puerta en su sitio quedaban al otro lado de una puerta que se ve cerrada. Solo cambia el dibujo; p.z y
    // los límites siguen igual.
    const DESPLAZAMIENTO_PUERTA_TRASERA = TRAS_LINEA + 0.6;
    function actualizarPuerta(k, trasera) {
      const p = puertas[k];
      p.malla.material.opacity = p.cerrada ? 0.55 : 0.12;
      p.malla.material.emissiveIntensity = p.cerrada ? 0.6 : 0.15;
      p.malla.position.z = p.z + (p.cerrada && trasera ? DESPLAZAMIENTO_PUERTA_TRASERA : 0);
    }

    function contarOleada(k) {
      let n = 0;
      for (const e of enemigos) if (e.oleada === k && !e.muerto) n += 1;
      return n;
    }

    // z de una torreta lejos de las columnas del pasillo de su lado: a 1,2 m o más de cualquiera, y sin una columna
    // en los 3 m que tiene delante (hacia la línea de entrada), que la taparía desde allí (las columnas paran balas).
    function zTorreta(x, z0, zmin, zmax) {
      const cerca = function (z) {
        for (const c of columnas) if (Math.sign(c.x) === Math.sign(x) && z > c.z - 3 && z < c.z + 1.2) return c;
        return null;
      };
      let z = z0;
      for (let intento = 0; intento < 8 && cerca(z); intento++) z = zmin + rng() * (zmax - zmin);
      const c = cerca(z);
      if (c) {
        // Sin suerte en 8 sorteos: se aparta a la orilla libre más próxima que quede dentro de la zona.
        const arriba = c.z + 1.2, abajo = c.z - 3;
        z = arriba <= zmax && (z >= c.z || abajo < zmin) ? arriba : abajo;
      }
      return z;
    }

    function activarOleada(k) {
      oleadaActiva = k;
      puertas[k].cerrada = true;
      actualizarPuerta(k);
      // La puerta de atrás (la del tramo anterior) también se cierra mientras dura la oleada.
      if (k >= 1) {
        puertas[k - 1].cerrada = true;
        actualizarPuerta(k - 1, true);
      }
      const zE = -TRAMO * k;
      const zG = -TRAMO * (k + 1);
      // Exploradores y torretas guardan distancia; asalto y élite persiguen por todo el tramo, hasta TRAS_LINEA m
      // detrás de la línea de entrada (lo mismo que puede retroceder el viajero) y hasta la puerta del fondo (el viajero
      // no pasa de zG + 0,8): no queda ningún rincón fuera de su alcance. Con zmax = zE - 0,5, dos asaltos separados
      // en (±1,1; zE - 0,5) no llegaban al viajero quieto en zE + 1 (1,86 m > 1,8 de alcance): refugio sin daño.
      const zona = { zmin: zG + 3.5, zmax: zE - 6.5 };
      const zonaCuerpo = { zmin: zG + 0.5, zmax: zE + TRAS_LINEA };
      // Aparecen en la mitad lejana del tramo y pasan INACTIVO_APARICION s quietos.
      const zLejos = zG + 11;
      let lado = rng() < 0.5 ? -1 : 1;
      for (const grupo of def.oleadas[k]) {
        for (let i = 0; i < grupo.n; i++) {
          const z = zona.zmin + rng() * (zLejos - zona.zmin);
          let e;
          if (grupo.tipo === "torreta") {
            lado = -lado;
            const x = lado * (MEDIO_PASILLO - 0.9);
            e = crearEnemigo("torreta", x, TIPOS.torreta.altura, zTorreta(x, z, zona.zmin, zLejos), k, zona);
            if (def.id === "S2") e.disparo += RETRASO_TORRETA_S2;
          } else {
            const x = (rng() * 2 - 1) * (MEDIO_PASILLO - 1.5);
            const cuerpo = grupo.tipo === "asalto" || grupo.tipo === "elite";
            e = crearEnemigo(grupo.tipo, x, TIPOS[grupo.tipo].altura, z, k, cuerpo ? zonaCuerpo : zona);
          }
          e.inactivo = INACTIVO_APARICION;
        }
      }
    }

    function completarOleada() {
      const k = oleadaActiva;
      oleadaActiva = -1;
      puertas[k].cerrada = false;
      actualizarPuerta(k);
      if (k >= 1) {
        puertas[k - 1].cerrada = false;
        actualizarPuerta(k - 1);
      }
      mensaje(k < def.oleadas.length - 1 ? "Puerta abierta" : "Sector limpio: sal por la última puerta", 2.5);
    }

    // ---- pickups

    function soltarPickupEn(tipo, x, z) {
      const color = tipo === "botiquin" ? 0x4cff8a : 0xffd54a;
      const malla = new THREE.Mesh(geo.pickup, matColor(color));
      malla.position.set(x, 0.6, z);
      escenario.add(malla);
      const p = { tipo: tipo, malla: malla, fase: rng() * 6, tomado: false };
      pickups.push(p);
      return p;
    }

    // Botiquín de la arena (FL-05): sale en (±8; 4); al recogerlo, otro sale al otro lado BOTIQUIN_ARENA_CADA s después.
    function soltarBotiquinArena() {
      soltarPickupEn("botiquin", botiquinArena.lado * BOTIQUIN_ARENA_X, BOTIQUIN_ARENA_Z).arena = true;
      botiquinArena.lado = -botiquinArena.lado;
    }

    function actualizarBotiquinArena(dt) {
      if (pickups.some(function (p) { return p.arena; })) return;
      botiquinArena.t = restar(botiquinArena.t, dt);
      if (botiquinArena.t <= 0) soltarBotiquinArena();
    }

    function recoger(p) {
      if (p.arena) botiquinArena.t = BOTIQUIN_ARENA_CADA;
      if (p.tipo === "botiquin") {
        const antes = jugador.vida;
        jugador.vida = Math.min(vidaMax, jugador.vida + 25);
        mensaje("Botiquín: +" + Math.round(jugador.vida - antes) + " de vida", 1.5);
      } else {
        // La reserva no se agota (D10): la caja llena al instante el cargador de todas las armas y termina la
        // recarga en curso. municion[id].reserva se conserva porque estado() la publica.
        for (const id of armasDesbloqueadas) municion[id].cargador = ARMAS[id].cargador;
        recargaT = 0;
        recargaArma = null;
        mensaje("Munición: cargadores llenos", 1.5);
      }
    }

    function actualizarPickups(dt) {
      for (const p of pickups) {
        p.malla.rotation.y += dt * 2;
        p.malla.position.y = 0.6 + Math.sin(tiempo * 3 + p.fase) * 0.1;
        const dx = jugador.pos.x - p.malla.position.x;
        const dz = jugador.pos.z - p.malla.position.z;
        // Con la vida llena el botiquín se queda en el suelo para más tarde.
        if (p.tipo === "botiquin" && jugador.vida >= vidaMax) continue;
        if (Math.hypot(dx, dz) < 1.3 && jugador.pos.y < 1.2) {
          recoger(p);
          p.tomado = true;
          desmontar(p.malla);
        }
      }
      pickups = pickups.filter(function (p) { return !p.tomado; });
    }

  // ---- FIN DEL BLOQUE 2: estado, DOM, render y escenarios. Sigue la lógica de juego.

    // ---------------------------------------------------------------- impactos y daño

    function todosLosEnemigos() {
      const lista = [];
      for (const e of enemigos) if (!e.muerto) lista.push(e);
      if (coloso && !coloso.muerto) lista.push(coloso);
      return lista;
    }

    // Partes golpeables. Un enemigo común tiene una sola parte, siempre activa.
    function partesColoso(c) {
      const p = c.grupo.position;
      const en = function (x, y, z) { return { x: p.x + x, y: p.y + y, z: p.z + z }; };
      const partes = [];
      if (c.fase === 1) {
        partes.push({ id: "ojo", centro: en(0, 0.6, 2.9), radio: 1.2, activa: c.ventana > 0 });
        partes.push({ id: "cuerpo", centro: p, radio: 3.2, activa: false });
      } else if (c.fase === 2) {
        c.brazos.forEach(function (b, i) {
          if (b.vivo) {
            partes.push({ id: i === 0 ? "brazoI" : "brazoD", centro: en(i === 0 ? -1.1 : 1.1, 0.4, 3.0), radio: 1.5, activa: true, brazo: b });
          }
        });
        // Con los dos brazos rotos, ojo y cuerpo quedan expuestos hasta el final de la fase.
        const expuesto = c.ventana > 0 || !c.brazos.some(function (b) { return b.vivo; });
        partes.push({ id: "ojo", centro: en(0, 0.6, 2.9), radio: 1.2, activa: expuesto });
        partes.push({ id: "cuerpo", centro: p, radio: RADIO_CUERPO_COLOSO, activa: expuesto });
      } else {
        partes.push({ id: "nucleo", centro: p, radio: 1.5, activa: true });
      }
      return partes;
    }

    function partesDe(e) {
      if (e.tipo === "coloso") return partesColoso(e);
      return [{ id: "cuerpo", centro: e.grupo.position, radio: e.radio, activa: true }];
    }

    // Aviso de un impacto en una parte no activa. Solo el ojo y el cuerpo del Coloso pueden estarlo: el texto dice por
    // qué (en la fase 1 el ojo se abre solo; en la 2, al romper un brazo). Con G1-07 el plasma que sale con el ojo
    // abierto ya no se bloquea por llegar tarde.
    function avisoBloqueo(e, parte) {
      if (tiempo - avisoBloqueoT <= 1.5) return;
      avisoBloqueoT = tiempo;
      let texto = "Bloqueado";
      if (e && e.tipo === "coloso" && parte && (parte.id === "ojo" || parte.id === "cuerpo")) {
        texto = e.fase === 2 ? "Ojo cerrado: rompe un brazo para abrirlo" : "Ojo cerrado: espera a que se abra";
      }
      mensaje(texto, 1.2);
    }

    function destello(e) {
      e.mats.forEach(function (m) { m.emissive.setHex(0x661111); });
      e.flash = 0.08;
    }

    // arma: id del arma que golpea. Debilidades: el plasma gasta el escudo del élite al doble (un impacto directo
    // de 45 quita 90 de escudo) y la escopeta hace x1,5 a las torretas.
    function golpearEnemigo(e, dano, arma) {
      if (e.escudo > 0) {
        const k = arma === "plasma" ? PLASMA_ESCUDO_MULT : 1;
        const absorbido = Math.min(e.escudo, dano * k);
        e.escudo -= absorbido;
        dano -= absorbido / k;
        if (e.escudoMalla) e.escudoMalla.visible = e.escudo > 0;
      }
      if (arma === "escopeta" && e.tipo === "torreta") dano *= ESCOPETA_TORRETA_MULT;
      if (dano > 0) e.vida -= dano;
      destello(e);
      if (e.vida <= 0) morirEnemigo(e, arma);
    }

    function romperBrazo(c, b) {
      b.vivo = false;
      b.malla.visible = false;
      c.ventana = 6;
      const quedan = c.brazos.filter(function (x) { return x.vivo; }).length;
      mensaje(quedan > 0 ? "Brazo roto: el ojo queda expuesto" : "Ambos brazos rotos: ojo expuesto", 3);
    }

    function golpearColoso(c, parte, dano) {
      let alPool = dano;
      if (parte.brazo) {
        // El brazo pierde todo el daño; el pool, el 75 % de lo que el brazo podía perder. Romper los dos brazos
        // quita 5250 de los 7000 de la fase 2: el resto sale del ojo o del cuerpo expuestos.
        alPool = BRAZO_AL_POOL * Math.min(dano, Math.max(0, parte.brazo.vida));
        parte.brazo.vida -= dano;
        if (parte.brazo.vida <= 0 && parte.brazo.vivo) romperBrazo(c, parte.brazo);
      } else if (c.fase === 2 && parte.id === "ojo" && c.ventana > 0) {
        alPool = dano * OJO_F2_MULT;
      }
      c.pool -= alPool;
      destello(c);
      if (c.pool <= 0) avanzarFaseColoso(c);
    }

    function aplicarImpacto(e, parte, dano, arma) {
      if (!parte.activa) {
        avisoBloqueo(e, parte);
        return false;
      }
      if (e.tipo === "coloso") golpearColoso(e, parte, dano);
      else golpearEnemigo(e, dano, arma);
      return true;
    }

    // Fracción (0 a 1) del segmento a→b en la que choca con una columna que para balas (solo las del pasillo), o
    // Infinity. Las columnas son cilindros verticales de 0 a ALTO_COLUMNA_PASILLO m.
    function columnaEnSegmento(a, b) {
      let mejor = Infinity;
      for (const c of columnas) {
        if (!c.paraBalas) continue;
        const t = cruceCirculo(a.x, a.z, b.x, b.z, c.x, c.z, c.r);
        if (t >= mejor) continue;
        const y = a.y + (b.y - a.y) * t;
        if (y >= 0 && y <= ALTO_COLUMNA_PASILLO) mejor = t;
      }
      return mejor;
    }

    // Primera parte que el rayo toca, dentro del alcance.
    function buscarImpacto(o, d, alcance) {
      let mejor = null;
      for (const e of todosLosEnemigos()) {
        for (const parte of partesDe(e)) {
          const t = distanciaRayo(o, d, parte.centro, parte.radio);
          if (t <= alcance && (!mejor || t < mejor.t)) mejor = { e: e, parte: parte, t: t };
        }
      }
      return mejor;
    }

    // Primera parte que toca el segmento a→b (para proyectiles de plasma).
    function buscarImpactoSegmento(a, b) {
      let mejor = null;
      let md = Infinity;
      for (const e of todosLosEnemigos()) {
        for (const parte of partesDe(e)) {
          if (!segmentoToca(a, b, parte.centro, parte.radio)) continue;
          const d = a.distanceTo(parte.centro);
          if (d < md) {
            md = d;
            mejor = { e: e, parte: parte };
          }
        }
      }
      return mejor;
    }

    function morirEnemigo(e, arma) {
      if (e.muerto) return;
      e.muerto = true;
      derrotados += 1;
      if (Object.prototype.hasOwnProperty.call(bajasPorArma, arma)) bajasPorArma[arma] += 1;
      const x = e.grupo.position.x, z = e.grupo.position.z;
      efectoEsfera(e.grupo.position.clone(), 0xffb36b, 1.4, 0.35);
      desmontar(e.grupo);
      ganarXP(e.xp, e.tipo);
      if (e.tipo === "elite") {
        soltarPickupEn("botiquin", x, z);
        soltarPickupEn("municion", x + 0.6, z);
      } else if (e.tipo === "torreta") {
        if (rng() < 0.4) soltarPickupEn("botiquin", x, z);
      } else {
        const r = rng();
        if (r < 0.12) soltarPickupEn("botiquin", x, z);
        else if (r < 0.27) soltarPickupEn("municion", x, z);
      }
    }

    // Con la vida a 0 la caída queda pendiente hasta el final del paso: si el Coloso cae en ese mismo paso
    // (doble KO), gana la victoria. Mientras tanto no cuenta más daño.
    function daniarJugador(d) {
      if (terminado || caidaPendiente || d <= 0) return;
      const reduccion = bonos.armadura / 100;
      jugador.vida = Math.max(0, jugador.vida - d * (1 - reduccion));
      jugador.destello = 0.25;
      if (jugador.vida <= 0) caidaPendiente = true;
    }

    // ---------------------------------------------------------------- efectos y proyectiles

    function efectoEsfera(punto, color, radio, dur) {
      const mat = matEfecto("esfera", { transparent: true, opacity: 0.8, depthWrite: false });
      mat.color.setHex(color);
      mat.opacity = 0.8;
      const malla = new THREE.Mesh(geo.esfera, mat);
      malla.position.copy(punto);
      malla.scale.setScalar(radio);
      escenario.add(malla);
      efectos.push({ obj: malla, t: dur, dur: dur, radio: radio, mat: mat });
    }

    // Trazador de un disparo: reutiliza una línea libre (dos puntos) en lugar de crear geometría nueva.
    function trazador(origen, punto) {
      let linea = lineasLibres.pop();
      if (!linea) {
        const geometria = new THREE.BufferGeometry();
        geometria.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
        compartidos.add(geometria);
        linea = new THREE.Line(geometria, matLinea);
      }
      const pos = linea.geometry.attributes.position;
      pos.setXYZ(0, origen.x, origen.y, origen.z);
      pos.setXYZ(1, punto.x, punto.y, punto.z);
      pos.needsUpdate = true;
      linea.geometry.boundingSphere = null;   // se recalcula con los puntos nuevos al dibujar
      escenario.add(linea);
      efectos.push({ obj: linea, t: 0.06, dur: 0.06, radio: 0, mat: null, linea: true });
    }

    function actualizarEfectos(dt) {
      for (const f of efectos) {
        f.t -= dt;
        if (f.mat) {
          const k = Math.max(0, f.t) / f.dur;
          f.mat.opacity = 0.8 * k;
          f.obj.scale.setScalar(f.radio * (1 + (1 - k) * 0.6));
        }
        if (f.t <= 0) {
          desmontar(f.obj);
          // Trazadores y materiales compartidos vuelven a su lista para el siguiente efecto.
          if (f.linea) lineasLibres.push(f.obj);
          if (f.mat) matsLibres.esfera.push(f.mat);
          f.hecho = true;
        }
      }
      efectos = efectos.filter(function (f) { return !f.hecho; });
    }

    // Balas de enemigos. guiado: misil que gira hacia el viajero. vida: segundos de vuelo.
    function dispararEnemigo(origen, destino, velocidad, dano, color, guiado, vida) {
      const vel = destino.clone().sub(origen).normalize().multiplyScalar(velocidad);
      const malla = new THREE.Mesh(geo.bala, matColor(color));
      malla.position.copy(origen);
      escenario.add(malla);
      balas.push({
        malla: malla, pos: origen.clone(), prev: origen.clone(), vel: vel,
        velocidad: velocidad, dano: dano, vida: vida || VIDA_BALA, guiado: !!guiado, muerta: false,
      });
    }

    function actualizarBalas(dt) {
      const objetivo = torso();
      for (const b of balas) {
        if (b.muerta) continue;
        b.vida -= dt;
        if (b.guiado) {
          const deseado = objetivo.clone().sub(b.pos).normalize().multiplyScalar(b.velocidad);
          b.vel.lerp(deseado, Math.min(1, 1.2 * dt)).normalize().multiplyScalar(b.velocidad);
        }
        b.prev.copy(b.pos);
        b.pos.addScaledVector(b.vel, dt);
        // Una columna del pasillo para la bala: el tramo que queda detrás de ella ya no alcanza al viajero.
        const tc = columnaEnSegmento(b.prev, b.pos);
        if (tc !== Infinity) b.pos.lerpVectors(b.prev, b.pos, tc);
        b.malla.position.copy(b.pos);
        if (segmentoToca(b.prev, b.pos, objetivo, 0.55)) {
          b.muerta = true;
          daniarJugador(b.dano);
          continue;
        }
        if (tc !== Infinity || b.vida <= 0 || b.pos.length() > 120) b.muerta = true;
      }
      for (const b of balas) if (b.muerta) escenario.remove(b.malla);
      balas = balas.filter(function (b) { return !b.muerta; });
    }

    // Quita todas las balas enemigas (al cambiar de fase el Coloso).
    function vaciarBalas() {
      for (const b of balas) escenario.remove(b.malla);
      balas = [];
    }

    // Pulso del Coloso: aviso de AVISO_PULSO s en el suelo y daño si el viajero sigue dentro del radio.
    function telegrafoPulso() {
      const x = jugador.pos.x, z = jugador.pos.z;
      const mat = matEfecto("anillo", { color: 0xff3b2e, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
      mat.color.setHex(0xff3b2e);
      mat.opacity = 0.6;
      const malla = new THREE.Mesh(geo.anillo, mat);
      malla.rotation.x = -Math.PI / 2;
      malla.position.set(x, 0.05, z);
      escenario.add(malla);
      telegrafos.push({ malla: malla, x: x, z: z, t: AVISO_PULSO, hecho: false });
    }

    function actualizarTelegrafos(dt) {
      for (const t of telegrafos) {
        t.t -= dt;
        t.malla.material.opacity = 0.3 + 0.4 * (1 - Math.max(0, t.t) / AVISO_PULSO);
        if (t.t <= 0) {
          t.hecho = true;
          if (Math.hypot(jugador.pos.x - t.x, jugador.pos.z - t.z) <= 3.5) daniarJugador(30);
          efectoEsfera(new THREE.Vector3(t.x, 0.8, t.z), 0xff3b2e, 3.5, 0.5);
          desmontar(t.malla);
          matsLibres.anillo.push(t.malla.material);
        }
      }
      telegrafos = telegrafos.filter(function (t) { return !t.hecho; });
    }

    // Quita los avisos de pulso pendientes sin que hagan daño (al cambiar de fase el Coloso).
    function vaciarTelegrafos() {
      for (const t of telegrafos) {
        desmontar(t.malla);
        matsLibres.anillo.push(t.malla.material);
      }
      telegrafos = [];
    }

    // Plasma del viajero: impacto directo y daño de área (radio 2 m) al resto de enemigos cercanos.
    // Guarda si el ojo del Coloso estaba abierto al disparar: el impacto cuenta aunque llegue con el ojo cerrado.
    function lanzarPlasma(origen, dir) {
      const A = ARMAS.plasma;
      const malla = new THREE.Mesh(geo.plasma, matColor(0x6ff2ff));
      malla.position.copy(origen);
      escenario.add(malla);
      plasmas.push({
        malla: malla, pos: origen.clone(), prev: origen.clone(),
        vel: dir.clone().multiplyScalar(A.velocidad), vida: A.alcance / A.velocidad, muerto: false,
        ventana: !!(coloso && !coloso.muerto && coloso.ventana > 0), fase: coloso ? coloso.fase : 0,
      });
    }

    // ¿El impacto directo del plasma p en el Coloso cuenta por la ventana abierta en el momento del disparo?
    function ventanaDelDisparo(p, imp) {
      if (!p || !p.ventana || !imp || imp.e !== coloso || imp.parte.activa) return false;
      if (p.fase !== coloso.fase) return false;
      return imp.parte.id === "ojo" || (coloso.fase === 2 && imp.parte.id === "cuerpo");
    }

    function explotarPlasma(punto, imp, p) {
      const A = ARMAS.plasma;
      const mult = 1 + bonos.dano / 100;
      // Las partes y si están activas se calculan antes del impacto directo: si ese impacto cierra una fase del
      // Coloso, el área no daña la fase nueva.
      const faseAntes = coloso && !coloso.muerto ? coloso.fase : 0;
      const candidatos = [];
      for (const e of todosLosEnemigos()) {
        for (const parte of partesDe(e)) {
          // Se salta solo la parte impactada: el resto del mismo enemigo (p. ej. los brazos del Coloso) sí recibe el área.
          // Se compara por id porque partesDe() crea objetos nuevos en cada llamada.
          if (imp && e === imp.e && parte.id === imp.parte.id) continue;
          if (!parte.activa) continue;
          const d = punto.distanceTo(parte.centro) - parte.radio;
          if (d <= A.radioArea) candidatos.push({ e: e, parte: parte, d: d });
        }
      }
      let directoEnColoso = false;
      if (imp) {
        const parte = ventanaDelDisparo(p, imp) ? Object.assign({}, imp.parte, { activa: true }) : imp.parte;
        directoEnColoso = aplicarImpacto(imp.e, parte, A.dano * mult, "plasma") && imp.e === coloso;
      }
      efectoEsfera(punto.clone(), 0x6ff2ff, A.radioArea, 0.35);
      // Sobre el Coloso, el área toca como máximo AREA_PARTES_COLOSO partes contando el impacto directo: las
      // más cercanas al punto. Enemigos comunes: todos los que estén dentro del radio.
      let cupoColoso = AREA_PARTES_COLOSO - (directoEnColoso ? 1 : 0);
      candidatos.sort(function (a, b) { return a.d - b.d; });
      for (const c of candidatos) {
        if (c.e.muerto) continue;
        if (c.e === coloso) {
          if (coloso.fase !== faseAntes || cupoColoso <= 0) continue;
          cupoColoso -= 1;
        }
        aplicarImpacto(c.e, c.parte, A.danoArea * mult, "plasma");
      }
    }

    function actualizarPlasmas(dt) {
      for (const p of plasmas) {
        if (p.muerto) continue;
        p.vida -= dt;
        p.prev.copy(p.pos);
        p.pos.addScaledVector(p.vel, dt);
        // Al tocar el suelo, el proyectil se queda en y = 0 (punto de cruce entre la posición previa y la nueva).
        const suelo = p.pos.y <= 0;
        if (suelo) p.pos.lerpVectors(p.prev, p.pos, p.prev.y > 0 ? p.prev.y / (p.prev.y - p.pos.y) : 0);
        // Una columna del pasillo lo para (sin área, como las paredes).
        const tc = columnaEnSegmento(p.prev, p.pos);
        if (tc !== Infinity) p.pos.lerpVectors(p.prev, p.pos, tc);
        const imp = buscarImpactoSegmento(p.prev, p.pos);
        if (imp) {
          explotarPlasma(p.pos, imp, p);
          p.muerto = true;
        } else if (tc !== Infinity) {
          efectoEsfera(p.pos.clone(), 0x6ff2ff, 0.6, 0.25);
          p.muerto = true;
        } else if (suelo || p.vida <= UMBRAL_FOTOGRAMA) {
          // Explota con área al tocar el suelo o al agotar su alcance.
          explotarPlasma(p.pos, null, p);
          p.muerto = true;
        } else {
          p.malla.position.copy(p.pos);
        }
        if (p.muerto) escenario.remove(p.malla);
      }
      plasmas = plasmas.filter(function (p) { return !p.muerto; });
    }

  // ---- FIN DEL BLOQUE 3: impactos, proyectiles y efectos. Sigue IA, armas y Coloso.

    // ---------------------------------------------------------------- IA de enemigos

    // Mueve dentro del pasillo y de su zona. Devuelve true si tuvo que recortar x o z (chocó con un borde).
    function moverEnemigo(e, dx, dz) {
      const p = e.grupo.position;
      const x = p.x + dx, z = p.z + dz;
      p.x = Math.min(MEDIO_PASILLO - 0.8, Math.max(-(MEDIO_PASILLO - 0.8), x));
      p.z = Math.min(e.zona.zmax, Math.max(e.zona.zmin, z));
      return p.x !== x || p.z !== z;
    }

    // Golpe cuerpo a cuerpo con preparación (asalto y élite). Fuera de rango, la espera del golpe no baja. En
    // rango y con la espera cumplida, se detiene PREP_GOLPE s y golpea si el viajero sigue a menos de rango + margen.
    // Devuelve true mientras se prepara (el enemigo no se mueve).
    function golpeCuerpo(e, d, dt, rango, dano, espera) {
      if (e.prep > 0) {
        e.prep = restar(e.prep, dt);
        if (e.prep <= 0) {
          if (d < rango + MARGEN_GOLPE) daniarJugador(dano);
          e.golpe = espera;
        }
        return true;
      }
      if (d >= rango) return false;
      e.golpe = restar(e.golpe, dt);
      if (e.golpe <= 0) {
        e.prep = PREP_GOLPE;
        return true;
      }
      return false;
    }

    // Sin turno para golpear: se acerca hasta el anillo de espera (3-4 m) y, si está más cerca, se aparta a media
    // velocidad. La espera del golpe no corre.
    function esperarTurno(e, d, ux, uz, vel, dt) {
      if (d > ANILLO_ESPERA_MAX) moverEnemigo(e, ux * vel * dt, uz * vel * dt);
      else if (d < ANILLO_ESPERA_MIN) moverEnemigo(e, -ux * vel * 0.5 * dt, -uz * vel * 0.5 * dt);
    }

    // Reparte los turnos de cuerpo a cuerpo: como mucho MAX_ATACANTES asaltos y élites se preparan o golpean a la
    // vez. Quien ya se está preparando conserva el turno; el resto, por cercanía al viajero.
    function repartirTurnos() {
      const p = jugador.pos;
      const lista = [];
      for (const e of enemigos) {
        if (e.muerto || (e.tipo !== "asalto" && e.tipo !== "elite")) continue;
        const q = e.grupo.position;
        lista.push({ e: e, prep: e.prep > 0 ? 0 : 1, d: Math.hypot(q.x - p.x, q.z - p.z) });
      }
      lista.sort(function (a, b) { return a.prep - b.prep || a.d - b.d; });
      lista.forEach(function (x, i) { x.e.turno = i < MAX_ATACANTES; });
    }

    function actualizarEnemigo(e, dt) {
      if (e.flash > 0) {
        e.flash -= dt;
        if (e.flash <= 0) e.mats.forEach(function (m) { m.emissive.setHex(0); });
      }
      if (e.escudoMalla) e.escudoMalla.rotation.z += dt;
      const p = e.grupo.position;
      // Recién aparecido: ni se mueve ni cuenta sus temporizadores.
      if (e.inactivo > 0) {
        e.inactivo = restar(e.inactivo, dt);
        return;
      }
      const dx = jugador.pos.x - p.x, dz = jugador.pos.z - p.z;
      const d = Math.hypot(dx, dz) || 0.0001;
      const ux = dx / d, uz = dz / d;

      if (e.tipo === "explorador") {
        // Mantiene su distancia preferida (9 a 15 m, ±1,5) orbitando y dispara cada 2,5 s. La órbita cambia de
        // sentido al chocar con un borde y cada 2 a 4 s. A menos de 1,5 m de un borde lo aparta un empuje hacia
        // dentro, para no quedarse pegado a la pared cuando la zona es más pequeña que su distancia preferida.
        e.giroT = restar(e.giroT, dt);
        if (e.giroT <= 0) {
          e.sentido = -e.sentido;
          e.giroT = 2 + rng() * 2;
        }
        const xm = MEDIO_PASILLO - 0.8, borde = 1.5;
        const cercaBorde = Math.abs(p.x) > xm - borde || p.z > e.zona.zmax - borde || p.z < e.zona.zmin + borde;
        // Junto a un borde no se aleja más (se amontonarían en las esquinas): solo orbita.
        let radial = d > e.distancia + 1.5 ? 1 : d < e.distancia - 1.5 ? -1 : 0;
        if (radial < 0 && cercaBorde) radial = 0;
        const tangente = radial === 0 ? 1 : 0.5;
        let vx = ux * radial - uz * e.sentido * tangente;
        let vz = uz * radial + ux * e.sentido * tangente;
        if (p.x > xm - borde) vx -= 2 * (p.x - (xm - borde)) / borde;
        if (p.x < -(xm - borde)) vx += 2 * (-(xm - borde) - p.x) / borde;
        if (p.z > e.zona.zmax - borde) vz -= 2 * (p.z - (e.zona.zmax - borde)) / borde;
        if (p.z < e.zona.zmin + borde) vz += 2 * (e.zona.zmin + borde - p.z) / borde;
        const lv = Math.hypot(vx, vz);
        if (lv > 1e-6 && moverEnemigo(e, (vx / lv) * VEL_EXPLORADOR * dt, (vz / lv) * VEL_EXPLORADOR * dt) && radial === 0) {
          e.sentido = -e.sentido;
          e.giroT = 2 + rng() * 2;
        }
        p.y = e.yBase + Math.sin(tiempo * 2.2 + e.fase) * 0.15;
        e.disparo = restar(e.disparo, dt);
        if (e.disparo <= 0) {
          e.disparo = 2.5;
          if (d < 34) dispararEnemigo(origenDe(e), torso(), 16, 8, 0xffb36b, false);
        }
      } else if (e.tipo === "asalto") {
        // Avanza y golpea a 1,8 m cada 2 s, tras prepararse. Sin turno, espera en el anillo de 3-4 m.
        if (!e.turno) esperarTurno(e, d, ux, uz, VEL_ASALTO, dt);
        else if (!golpeCuerpo(e, d, dt, 1.8, 15, 2.0) && d > 1.8) moverEnemigo(e, ux * VEL_ASALTO * dt, uz * VEL_ASALTO * dt);
      } else if (e.tipo === "torreta") {
        // Fija. Ráfaga de 3 disparos de 10 cada 2 s.
        e.grupo.rotation.y = Math.atan2(dz, -dx);
        if (e.rafaga > 0) {
          e.rafagaT = restar(e.rafagaT, dt);
          if (e.rafagaT <= 0) {
            e.rafaga -= 1;
            e.rafagaT = 0.25;
            if (d < 40) dispararEnemigo(origenDe(e), torso(), 22, 10, 0xff6b6b, false);
          }
        } else {
          e.disparo = restar(e.disparo, dt);
          if (e.disparo <= 0) {
            e.disparo = 2.0;
            e.rafaga = 3;
            e.rafagaT = 0;
          }
        }
      } else if (e.tipo === "elite") {
        // Golpe de 25 a 2,5 m (con preparación). Carga de 25 cada 6 s desde 5 a 16 m: se detiene PREP_CARGA s,
        // fija la dirección al terminar la preparación y corre a 10 m/s hasta 1 m más allá del viajero (máx. 8 m).
        if (e.cargaPrep > 0) {
          e.cargaPrep = restar(e.cargaPrep, dt);
          if (e.cargaPrep <= 0) {
            e.cargando = 0.8;
            e.cargaHecha = false;
            e.dirX = ux;
            e.dirZ = uz;
            e.cargaResto = d + 1;
          }
        } else if (e.cargando > 0) {
          e.cargando = restar(e.cargando, dt);
          const paso = Math.min(10 * dt, e.cargaResto);
          e.cargaResto -= paso;
          moverEnemigo(e, e.dirX * paso, e.dirZ * paso);
          const dc = Math.hypot(jugador.pos.x - p.x, jugador.pos.z - p.z);
          if (!e.cargaHecha && dc < 2.0) {
            e.cargaHecha = true;
            daniarJugador(25);
          }
          if (e.cargaResto <= UMBRAL_FOTOGRAMA) e.cargando = 0;
          // Al terminar la carga no encadena el golpe: espera TRAS_CARGA s.
          if (e.cargando <= 0) e.golpe = Math.max(e.golpe, TRAS_CARGA);
        } else {
          if (!e.turno) esperarTurno(e, d, ux, uz, 2.6, dt);
          else if (!golpeCuerpo(e, d, dt, 2.5, 25, 1.6) && d > 2.2) moverEnemigo(e, ux * 2.6 * dt, uz * 2.6 * dt);
          e.cargaT = restar(e.cargaT, dt);
          if (e.cargaT <= 0 && e.prep <= 0 && d > 5 && d < 16) {
            e.cargaT = 6;
            e.cargaPrep = PREP_CARGA;
          }
        }
      }
    }

    // Separa a los enemigos que se solapan (sin contar las torretas, que son fijas): cada uno se aparta la mitad
    // del solape en x/z, sin salir de su zona. Tampoco se meten en las columnas del pasillo: como paran los
    // disparos, un enemigo dentro de una sería invulnerable.
    function separarEnemigos() {
      const moviles = enemigos.filter(function (e) { return !e.muerto && e.tipo !== "torreta"; });
      for (const e of moviles) {
        for (const c of columnas) {
          if (!c.paraBalas) continue;
          const p = e.grupo.position;
          const dx = p.x - c.x, dz = p.z - c.z;
          const d = Math.hypot(dx, dz);
          const minimo = c.r + e.radio;
          if (d >= minimo) continue;
          if (Math.abs(p.x) > Math.abs(c.x)) {
            // Entre la columna y la pared: sale en z, sin empujarlo contra la pared.
            const sz = dz < 0 ? -1 : 1;
            moverEnemigo(e, 0, c.z + sz * Math.sqrt(Math.max(0, minimo * minimo - dx * dx)) - p.z);
          } else {
            // Hacia el centro del pasillo si está justo encima del centro de la columna.
            const ux = d > 1e-6 ? dx / d : -Math.sign(c.x), uz = d > 1e-6 ? dz / d : 0;
            moverEnemigo(e, ux * (minimo - d), uz * (minimo - d));
          }
        }
      }
      for (let i = 0; i < moviles.length; i++) {
        for (let j = i + 1; j < moviles.length; j++) {
          const a = moviles[i], b = moviles[j];
          const pa = a.grupo.position, pb = b.grupo.position;
          let dx = pb.x - pa.x, dz = pb.z - pa.z;
          let d = Math.hypot(dx, dz);
          const minimo = a.radio + b.radio + SEPARACION;
          if (d >= minimo) continue;
          if (d < 1e-6) {
            // Encima uno del otro: se separan en x (o en z si están contra la pared).
            dx = Math.abs(pa.x) < MEDIO_PASILLO - 1 ? 1 : 0;
            dz = dx ? 0 : 1;
            d = 1;
          }
          const k = 0.5 * (minimo - Math.hypot(pb.x - pa.x, pb.z - pa.z)) / d;
          moverEnemigo(a, -dx * k, -dz * k);
          moverEnemigo(b, dx * k, dz * k);
        }
      }
    }

    // ---------------------------------------------------------------- Coloso final

    // Barrido: tres balas en abanico hacia donde estará el viajero, con un adelanto parcial (ADELANTO_BARRIDO de
    // su velocidad por el tiempo de vuelo). Correr en círculo ya no esquiva solo; cambiar de sentido, sí.
    function disparoBarrido(c) {
      const origen = new THREE.Vector3(c.grupo.position.x, c.grupo.position.y, c.grupo.position.z + 2.5);
      const objetivo = torso();
      const vuelo = objetivo.distanceTo(origen) / VEL_BARRIDO;
      objetivo.x += jugador.velX * vuelo * ADELANTO_BARRIDO;
      objetivo.z += jugador.velZ * vuelo * ADELANTO_BARRIDO;
      const base = objetivo.sub(origen);
      for (const ang of [-0.17, 0, 0.17]) {
        const cos = Math.cos(ang), sin = Math.sin(ang);
        const d = new THREE.Vector3(base.x * cos + base.z * sin, base.y, -base.x * sin + base.z * cos);
        dispararEnemigo(origen, origen.clone().add(d), VEL_BARRIDO, 12, 0xff3b2e, false);
      }
    }

    function disparoMisiles(c) {
      const p = c.grupo.position;
      [-2.5, 2.5].forEach(function (dx) {
        dispararEnemigo(new THREE.Vector3(p.x + dx, p.y, p.z + 1), torso(), 9, 15, 0xffb84d, true, VIDA_MISIL);
      });
    }

    function avanzarFaseColoso(c) {
      if (c.fase >= 3) {
        victoria();
        return;
      }
      c.fase += 1;
      c.pool = PV_FASE[c.fase];
      c.ventana = 0;
      // Fase sellada: lo que estaba en el aire (balas, misiles y avisos de pulso) desaparece sin hacer daño.
      vaciarBalas();
      vaciarTelegrafos();
      // D13: al cambiar de fase en el Coloso el viajero recupera la vida completa (salvo si ya ha caído en este paso).
      if (!caidaPendiente) jugador.vida = vidaMax;
      if (c.fase === 2) {
        c.brazos.forEach(function (b) { b.vida = PV_BRAZO; b.vivo = true; b.malla.visible = true; });
        c.misil = 2.5;
        c.barrido = c.misil + DESFASE_BARRIDO_F2;
        mensaje("Fase 2: rompe los brazos. El ojo se abre al romper uno", 3.5);
      } else {
        c.brazos.forEach(function (b) { b.vivo = false; b.malla.visible = false; });
        c.matCuerpo.transparent = true;
        c.matCuerpo.opacity = 0.25;
        c.matCuerpo.depthWrite = false;
        c.nucleo.visible = true;
        c.ciclo = 1.5;
        c.patron = 0;
        mensaje("Fase 3: núcleo expuesto. Velocidad máxima", 3.5);
      }
    }

    function actualizarColoso(dt) {
      const c = coloso;
      c.grupo.position.x = Math.sin(tiempo * 0.6) * 1.4;
      c.grupo.position.y = COLOSO_Y + Math.sin(tiempo * 1.3) * 0.25;
      c.ojoMat.emissiveIntensity = c.ventana > 0 ? 1.6 : 0.3;
      if (c.flash > 0) {
        c.flash -= dt;
        if (c.flash <= 0) c.mats.forEach(function (m) { m.emissive.setHex(0); });
      }
      if (c.intro > 0) {
        c.intro -= dt;
        return;
      }
      c.ventana = Math.max(0, c.ventana - dt);
      // Fase 3 va a 1,25 veces la velocidad de los temporizadores.
      const td = dt * (c.fase === 3 ? 1.25 : 1);
      if (c.fase === 1) {
        // Ráfaga cada 4 s; el ojo queda abierto 2 s después. Cañón de pulso cada 12 s.
        c.ataque = restar(c.ataque, td);
        if (c.ataque <= 0) {
          disparoBarrido(c);
          c.ataque = 4;
          c.ventana = 2;
        }
        c.pulso = restar(c.pulso, td);
        if (c.pulso <= 0) {
          telegrafoPulso();
          c.pulso = 12;
        }
      } else if (c.fase === 2) {
        // Misiles cada 3 s y un barrido cada 6 s, 1,5 s después de un par de misiles: andar en lateral ya no basta.
        c.misil = restar(c.misil, td);
        if (c.misil <= 0) {
          disparoMisiles(c);
          c.misil = 3;
        }
        c.barrido = restar(c.barrido, td);
        if (c.barrido <= 0) {
          disparoBarrido(c);
          c.barrido = BARRIDO_F2;
        }
      } else {
        c.ciclo = restar(c.ciclo, td);
        if (c.ciclo <= 0) {
          if (c.patron === 0) disparoBarrido(c);
          else if (c.patron === 1) disparoMisiles(c);
          else telegrafoPulso();
          c.patron = (c.patron + 1) % 3;
          c.ciclo = CICLO_F3;
        }
      }
    }

    function victoria() {
      if (!coloso || coloso.muerto) return;
      coloso.muerto = true;
      efectoEsfera(coloso.grupo.position.clone(), 0xffd54a, 9, 1.4);
      coloso.grupo.visible = false;
      derrotados += 1;
      ganarXP(1000, "coloso");
      finalizar("victoria");
    }

  // ---- FIN DEL BLOQUE 4: IA de enemigos y Coloso. Sigue sectores, jugador, armas y control.

    // ---------------------------------------------------------------- sectores

    // Entrega un arma y la equipa. El mensaje lo da montarSector, una vez por sector aunque entregue varias.
    function concederArma(id) {
      if (armasDesbloqueadas.indexOf(id) < 0) {
        armasDesbloqueadas.push(id);
        municion[id] = { cargador: ARMAS[id].cargador, reserva: ARMAS[id].reserva };
      }
      armaActual = id;
    }

    // «Arma nueva: Escopeta», o «Armas: rifle, escopeta y plasma» si son varias (entrar directamente en el Coloso).
    function textoArmasNuevas(ids) {
      if (ids.length === 1) return "Arma nueva: " + ARMAS[ids[0]].nombre;
      const nombres = ids.map(function (id) { return ARMAS[id].nombre.toLowerCase(); });
      return "Armas: " + nombres.slice(0, -1).join(", ") + " y " + nombres[nombres.length - 1];
    }

    function montarSector(idx) {
      indice = idx;
      def = DEFINICION[idx];
      arena = def.id === "COLOSO";
      if (escenario) desmontar(escenario);
      escenario = new THREE.Group();
      escena.add(escenario);
      enemigos = [];
      balas = [];
      plasmas = [];
      pickups = [];
      efectos = [];
      telegrafos = [];
      coloso = null;
      puertas = [];
      segSiguiente = 0;
      oleadaActiva = -1;
      columnas = [];
      cadencias = { rifle: 0, escopeta: 0, plasma: 0 };
      recargaT = 0;
      recargaArma = null;
      aplicarAmbiente(def.ambiente);
      if (arena) {
        escenario.add(montarArena());
        coloso = crearColoso();
        coloso.ventana = 0;
        jugador.pos.set(0, 0, 10);
        botiquinArena = { t: 0, lado: 1 };
        soltarBotiquinArena();
      } else {
        escenario.add(montarPasillo(def));
        jugador.pos.set(0, 0, INICIO_Z);
        for (let k = 0; k < def.oleadas.length; k++) soltarPickupEn("botiquin", 0, -TRAMO * k - 11);
      }
      jugador.yaw = 0;
      jugador.pitch = 0;
      jugador.vy = 0;
      jugador.enSuelo = true;
      // D13: al entrar a un sector de tramo (S1, S2, S3) el viajero recupera la vida completa. La arena no cura.
      if (!arena) jugador.vida = vidaMax;
      // Se entregan las armas del sector nuevo y de los anteriores (una por sector).
      const hasta = Math.min(idx, 2);
      const nuevas = [];
      for (let i = 0; i <= hasta; i++) {
        if (armasDesbloqueadas.indexOf(ARMAS_ORDEN[i]) < 0) {
          concederArma(ARMAS_ORDEN[i]);
          nuevas.push(ARMAS_ORDEN[i]);
        }
      }
      // Primero el nombre del sector y después, en cola, las armas nuevas (antes se pisaban y se veían 0 s).
      mensaje(def.nombre, 3);
      if (nuevas.length > 0) mensaje(textoArmasNuevas(nuevas), 3);
    }

    function siguienteSector() {
      if (indice + 1 >= DEFINICION.length) return;
      montarSector(indice + 1);
    }

    // Oleadas: la de cada tramo nace al cruzar su línea de entrada. Su puerta se cierra hasta que termina.
    function actualizarSector() {
      const n = def.oleadas.length;
      const z = jugador.pos.z;
      if (segSiguiente < n && oleadaActiva < 0 && z < -TRAMO * segSiguiente - 2) {
        activarOleada(segSiguiente);
        segSiguiente += 1;
      }
      if (oleadaActiva >= 0 && contarOleada(oleadaActiva) === 0) completarOleada();
      if (segSiguiente >= n && oleadaActiva < 0 && z < -TRAMO * n - 1) siguienteSector();
    }

    // Empuja al viajero fuera de un círculo (x, z, r) del plano si ha entrado en él. xMax: límite de |x| (pared
    // del pasillo); si el empujón lo sacaría de la pared, sale solo en z.
    function apartarDe(x, z, r, xMax) {
      const p = jugador.pos;
      const dx = p.x - x, dz = p.z - z;
      const d = Math.hypot(dx, dz);
      if (d >= r) return;
      const sz = dz < 0 ? -1 : 1;
      if (d < 1e-6) {
        p.z = z + r;
        return;
      }
      const nx = x + (dx / d) * r;
      if (xMax !== undefined && Math.abs(nx) > xMax) {
        p.x = Math.max(-xMax, Math.min(xMax, p.x));
        const ex = p.x - x;
        p.z = z + sz * Math.sqrt(Math.max(0, r * r - ex * ex));
        return;
      }
      p.x = nx;
      p.z = z + (dz / d) * r;
    }

    function limitarJugador() {
      const p = jugador.pos;
      // Columnas y Coloso: el viajero no los atraviesa.
      const xMax = arena ? undefined : MEDIO_PASILLO - 0.7;
      if (!arena) p.x = Math.max(-xMax, Math.min(xMax, p.x));
      for (const c of columnas) apartarDe(c.x, c.z, c.r + RADIO_VIAJERO, xMax);
      if (arena) {
        if (coloso && !coloso.muerto) apartarDe(coloso.grupo.position.x, coloso.grupo.position.z, RADIO_CUERPO_COLOSO + RADIO_VIAJERO);
        const d = Math.hypot(p.x, p.z);
        if (d > RADIO_ARENA) {
          p.x *= RADIO_ARENA / d;
          p.z *= RADIO_ARENA / d;
        }
        return;
      }
      p.x = Math.max(-(MEDIO_PASILLO - 0.7), Math.min(MEDIO_PASILLO - 0.7, p.x));
      if (oleadaActiva >= 0) {
        const zMin = puertas[oleadaActiva].z + 0.8;
        if (p.z < zMin) p.z = zMin;
        // Puerta trasera: durante la oleada no se puede volver más de 1 m por detrás de la línea de entrada.
        const zMax = -TRAMO * oleadaActiva + TRAS_LINEA;
        if (p.z > zMax) p.z = zMax;
      }
      if (p.z > 12) p.z = 12;
    }

    // ---------------------------------------------------------------- viajero

    function actualizarJugador(dt) {
      const x0 = jugador.pos.x, z0 = jugador.pos.z;
      // Las teclas que se registran durante la pausa no mueven al viajero (step() del modo de prueba ignora la pausa).
      const tk = pausado ? {} : teclas;
      const correr = tk.ShiftLeft || tk.ShiftRight;
      const vel = (correr ? CORRER : ANDAR) * (1 + bonos.velocidad / 100);
      // Teclado: -1, 0 o 1 por eje. Joystick táctil: valores analógicos entre -1 y 1, que se suman.
      const f = (tk.KeyW || tk.ArrowUp ? 1 : 0) - (tk.KeyS || tk.ArrowDown ? 1 : 0) + joy.f;
      const r = (tk.KeyD || tk.ArrowRight ? 1 : 0) - (tk.KeyA || tk.ArrowLeft ? 1 : 0) + joy.r;
      const magnitud = Math.hypot(f, r);
      if (magnitud > 0) {
        // Dirección normalizada; con el joystick a medias, el viajero camina a medio ritmo.
        const fn = f / magnitud, rn = r / magnitud;
        const escala = Math.min(1, magnitud);
        const sy = Math.sin(jugador.yaw), cy = Math.cos(jugador.yaw);
        const dx = -sy * fn + cy * rn;
        const dz = -cy * fn - sy * rn;
        jugador.pos.x += dx * vel * escala * dt;
        jugador.pos.z += dz * vel * escala * dt;
      }
      // Un salto por pulsación (flanco de Espacio o de SALTAR): mantenerlo no encadena saltos.
      if (saltoPedido && jugador.enSuelo) {
        jugador.vy = SALTO;
        jugador.enSuelo = false;
      }
      saltoPedido = false;
      if (!jugador.enSuelo) {
        jugador.vy -= GRAVEDAD * dt;
        jugador.pos.y += jugador.vy * dt;
        if (jugador.pos.y <= 0) {
          jugador.pos.y = 0;
          jugador.vy = 0;
          jugador.enSuelo = true;
        }
      }
      limitarJugador();
      // Con dt = 0 (dos fotogramas de pantalla con la misma marca de tiempo) la velocidad se queda como estaba.
      if (dt > 0) {
        jugador.velX = (jugador.pos.x - x0) / dt;
        jugador.velZ = (jugador.pos.z - z0) / dt;
      }
    }

    function direccionMirada() {
      const cp = Math.cos(jugador.pitch);
      return new THREE.Vector3(-Math.sin(jugador.yaw) * cp, Math.sin(jugador.pitch), -Math.cos(jugador.yaw) * cp);
    }

    function origenDisparo() {
      return new THREE.Vector3(jugador.pos.x, jugador.pos.y + ALTURA_OJOS, jugador.pos.z);
    }

    // Desvía la dirección dentro de un disco de radio "amplitud" (escopeta).
    function dispersar(dir, amplitud) {
      const a = amplitud * Math.sqrt(rng());
      const b = rng() * Math.PI * 2;
      const derecha = new THREE.Vector3(Math.cos(jugador.yaw), 0, -Math.sin(jugador.yaw));
      const arriba = new THREE.Vector3(0, 1, 0);
      return dir.clone()
        .addScaledVector(derecha, a * Math.cos(b))
        .addScaledVector(arriba, a * Math.sin(b))
        .normalize();
    }

    // Rayo instantáneo: impacta en la primera parte tocada dentro del alcance. Una columna del pasillo lo para.
    // faseColoso: si se da y el Coloso ya no está en esa fase, el rayo no le hace daño (fase sellada).
    // arma: id del arma (para las debilidades de golpearEnemigo).
    function disparoRayo(origen, dir, alcance, dano, arma, faseColoso) {
      const fin = origen.clone().addScaledVector(dir, alcance);
      const tc = columnaEnSegmento(origen, fin);
      const tope = tc === Infinity ? alcance : tc * alcance;
      const m = buscarImpacto(origen, dir, tope);
      const punto = origen.clone().addScaledVector(dir, m ? m.t : tope);
      const sellado = m && m.e === coloso && faseColoso !== undefined && (coloso.muerto || coloso.fase !== faseColoso);
      if (m && !sellado) aplicarImpacto(m.e, m.parte, dano, arma);
      return punto;
    }

    function intentarDisparo() {
      if (terminado || !armaActual) return;
      const A = ARMAS[armaActual];
      const m = municion[armaActual];
      if (recargaT > 0) {
        // Mientras recarga no acumula arrastre de cadencia.
        cadencias[armaActual] = Math.max(0, cadencias[armaActual]);
        return;
      }
      if (cadencias[armaActual] > UMBRAL_FOTOGRAMA) return;
      if (m.cargador <= 0) {
        // Recarga automática con el cargador vacío (también con el botón táctil, que no tiene R).
        recargar();
        return;
      }
      m.cargador -= 1;
      // Arrastre: el resto negativo del fotograma (como mucho uno, ver avanzarCadencias) se descuenta de la
      // espera siguiente, así la cadencia real es la nominal (0,2 s del rifle = 12 fotogramas a 60 Hz).
      cadencias[armaActual] += A.cadencia;
      const mult = 1 + bonos.dano / 100;
      const origen = origenDisparo();
      const dir = direccionMirada();
      if (A.tipo === "rayo") {
        const punto = disparoRayo(origen, dir, A.alcance, A.dano * mult, A.id);
        trazador(origen, punto);
      } else if (A.tipo === "perdigones") {
        // Si un perdigón cierra una fase del Coloso, los siguientes no dañan la fase nueva.
        const fase = coloso && !coloso.muerto ? coloso.fase : undefined;
        for (let i = 0; i < A.perdigones; i++) {
          disparoRayo(origen, dispersar(dir, A.dispersion), A.alcance, A.dano * mult, A.id, fase);
        }
      } else {
        lanzarPlasma(origen, dir);
      }
      // Al gastar la última bala empieza la recarga.
      if (m.cargador <= 0) recargar();
    }

    // Descuenta el fotograma a la cadencia de cada arma. Solo una espera que estaba corriendo (positiva al empezar
    // el fotograma) deja un resto negativo, y como mucho de un fotograma: tras una pausa, un dt grande o un rato sin
    // disparar no salen ráfagas.
    function avanzarCadencias(dt) {
      for (const id of ARMAS_ORDEN) {
        const antes = cadencias[id];
        cadencias[id] = antes > UMBRAL_FOTOGRAMA ? Math.max(antes - dt, -PASO) : 0;
      }
    }

    function terminarRecarga() {
      const id = recargaArma;
      recargaArma = null;
      if (!id) return;
      // D10: la reserva no se agota, así que el cargador se llena sin descontarla.
      municion[id].cargador = ARMAS[id].cargador;
    }

    function recargar() {
      if (!armaActual || recargaT > 0 || terminado) return;
      const A = ARMAS[armaActual];
      const m = municion[armaActual];
      if (m.cargador >= A.cargador) return;
      recargaT = A.recarga;
      recargaArma = armaActual;
    }

    function cambiarArma(id) {
      if (armasDesbloqueadas.indexOf(id) < 0) {
        mensaje("Aún no tienes " + ARTICULO_ARMA[id] + " " + ARMAS[id].nombre.toLowerCase(), 1.5);
        return;
      }
      if (id === armaActual) return;
      if (recargaT > 0) {
        recargaT = 0;
        recargaArma = null;
      }
      armaActual = id;
    }

    // Botón ARMA: pasa al siguiente arma desbloqueada (en el orden de ARMAS_ORDEN).
    function armaSiguiente() {
      if (!armaActual || armasDesbloqueadas.length < 2) {
        mensaje("Solo tienes un arma", 1.2);
        return;
      }
      const i = armasDesbloqueadas.indexOf(armaActual);
      cambiarArma(armasDesbloqueadas[(i + 1) % armasDesbloqueadas.length]);
    }

    // ---------------------------------------------------------------- estado de la partida

    function textoObjetivo() {
      if (terminado) return resultado === "victoria" ? "Victoria" : resultado === "caida" ? "Caída" : "Salida";
      if (arena) {
        if (!coloso || coloso.muerto) return "Coloso derrotado";
        if (coloso.intro > 0) return "Prepárate: el Coloso se activa";
        if (coloso.fase === 1) return "Fase 1 · dispara al ojo cuando se abre";
        if (coloso.fase === 2) return "Fase 2 · rompe los brazos; el ojo se abre al romper uno";
        return "Fase 3 · dispara al núcleo";
      }
      const n = def.oleadas.length;
      if (oleadaActiva >= 0) return "Elimina a los enemigos: " + contarOleada(oleadaActiva);
      if (segSiguiente >= n) return "Sal por la última puerta";
      if (segSiguiente === 0) return "Avanza por el pasillo";
      return "Cruza la puerta abierta";
    }

    function finalizar(res) {
      if (terminado) return;
      terminado = true;
      resultado = res;
      soltarFuego();
      teclas = {};
      saltoPedido = false;
      soltarTactil();
      if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
      const r = resumen(res);
      if (res === "salida") {
        llamar(cbs.onSalir, r);
        return;
      }
      mostrarFin(res, r);
      if (res === "victoria") llamar(cbs.onVictoria, r);
      else llamar(cbs.onCaida, r);
    }

    function resumen(res) {
      return {
        resultado: res, sector: ORDEN[indice], tiempo: Math.round(tiempo * 100) / 100,
        xp: xp, enemigosDerrotados: derrotados, arma: armaActual,
        bajasPorArma: Object.assign({}, bajasPorArma),
      };
    }

    // ¿Alguna fuente de disparo activa? Clic, F, J o el botón DISPARAR, cada una por separado (CTL-04).
    function disparando() {
      return fuego.raton || fuego.tactil || !!teclas.KeyF || !!teclas.KeyJ;
    }

    function soltarFuego() {
      fuego.raton = false;
      fuego.tactil = false;
    }

    // La pausa no vacía `teclas`: las teclas se siguen registrando (sin actuar) y una tecla mantenida al reanudar
    // cuenta (CTL-13). Solo blur y visibilitychange, donde se pierden los keyup, las vacían (alPerderFoco).
    function pausar() {
      if (destruido || terminado || pausado) return;
      pausado = true;
      pausaPulsada = false;
      soltarFuego();
      saltoPedido = false;
      soltarTactil();
      if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
      mostrarPausa();
      // Al pausar, el foco pasa a "Continuar" para que el teclado (Espacio o Intro) lo active.
      if (typeof hud.botonContinuar.focus === "function") hud.botonContinuar.focus({ preventScroll: true });
    }

    function reanudar() {
      if (destruido || terminado) return;
      haJugado = true;
      pausado = false;
      avisoPausa = "";
      ocultarPausa();
      pedirBloqueo();
    }

    // Pide el bloqueo del puntero para mirar con el ratón. No en modo de prueba (el giro sigue el cursor) ni con la
    // capa táctil (se mira arrastrando). Si el navegador lo rechaza (p. ej. justo después de salir con Esc), la
    // partida vuelve a la pausa con un aviso en vez de seguir sin poder mirar (CTL-06, B12).
    // Con una petición en curso (doble clic en Continuar o en el lienzo) no se pide otra: Chromium rechaza la
    // segunda y la partida volvía a la pausa. La petición cuenta como en curso hasta que llega pointerlockchange
    // o pointerlockerror (o el rechazo de la promesa), o, si el navegador no responde, durante 1 s.
    let bloqueoPedidoEn = -Infinity;   // ms (Date.now) de la petición en curso; -Infinity si no hay
    function pedirBloqueo() {
      if (prueba || tactilActivo || !canvas || typeof canvas.requestPointerLock !== "function") return;
      if (document.pointerLockElement === canvas) return;
      const ahora = Date.now();
      if (ahora - bloqueoPedidoEn < 1000) return;
      bloqueoPedidoEn = ahora;
      try {
        const p = canvas.requestPointerLock();
        if (p && typeof p.catch === "function") p.catch(bloqueoRechazado);
      } catch (err) {
        bloqueoRechazado();
      }
    }

    function bloqueoRechazado() {
      bloqueoPedidoEn = -Infinity;
      if (destruido || terminado || pausado || prueba || tactilActivo) return;
      avisoPausa = "El navegador no dejó fijar el ratón. Haz clic para volver a mirar.";
      pausar();
    }

    // Se pierde el foco o se oculta la página: aquí sí se pierden los keyup, así que se vacían las teclas.
    function alPerderFoco() {
      teclas = {};
      pausar();
    }

    function alCambiarVisibilidad() {
      if (document.hidden) alPerderFoco();
    }

    function alternarPausa() {
      if (pausado) reanudar();
      else pausar();
    }

    function salir() {
      if (destruido || terminado) return;
      finalizar("salida");
    }

  // ---- FIN DEL BLOQUE 5: sectores, viajero, armas y estado. Sigue entrada, bucle y control.

    // ---------------------------------------------------------------- simulación y HUD

    function avanzar(dt) {
      if (terminado || destruido) return;
      tiempo += dt;
      actualizarJugador(dt);
      avanzarCadencias(dt);
      if (disparando() && !pausado) intentarDisparo();
      if (recargaT > 0) {
        recargaT = restar(recargaT, dt);
        if (recargaT <= 0) terminarRecarga();
      }
      if (!terminado) repartirTurnos();
      for (const e of enemigos) {
        // intentarDisparo() puede haber terminado la partida (victoria con el rifle).
        if (terminado) break;
        if (e.muerto) continue;
        actualizarEnemigo(e, dt);
      }
      if (!terminado) separarEnemigos();
      if (!terminado && coloso && !coloso.muerto) actualizarColoso(dt);
      // Cada bloque puede terminar la partida (victoria): los siguientes no deben seguir cambiando el estado.
      // La caída solo queda pendiente (caidaPendiente) y se resuelve al final del paso.
      if (!terminado) actualizarBalas(dt);
      if (!terminado) actualizarPlasmas(dt);
      if (!terminado) actualizarTelegrafos(dt);
      if (!terminado && !caidaPendiente) actualizarPickups(dt);
      if (!terminado && arena) actualizarBotiquinArena(dt);
      if (!terminado) actualizarEfectos(dt);
      // Doble KO: si el Coloso ha caído en este mismo paso, la victoria ya terminó la partida; si no, es una caída.
      if (caidaPendiente && !terminado) finalizar("caida");
      enemigos = enemigos.filter(function (e) { return !e.muerto; });
      if (!arena && !terminado) actualizarSector();
      if (jugador.destello > 0) jugador.destello = Math.max(0, jugador.destello - dt);
      actualizarHUD();
    }

    function actualizarHUD() {
      if (!hud) return;
      poner(hud.sector, "sector", arena ? "Coloso final" : def.id + " · " + def.nombre);
      poner(hud.objetivo, "objetivo", textoObjetivo());
      poner(hud.enemigos, "enemigos", "Enemigos: " + todosLosEnemigos().length);
      const pct = Math.max(0, Math.min(100, (jugador.vida / vidaMax) * 100)).toFixed(1);
      poner(hud.vidaTexto, "vida", "Vida " + Math.ceil(jugador.vida) + " / " + vidaMax);
      if (hud.vidaRelleno.style) hud.vidaRelleno.style.width = pct + "%";
      poner(hud.arma, "arma", armaActual ? ARMAS[armaActual].nombre : "Sin arma");
      const m = armaActual ? municion[armaActual] : null;
      poner(hud.municion, "municion", m ? (recargaT > 0 ? "Recargando..." : m.cargador + " / ∞") : "");
      avanzarMensajes();
      poner(hud.mensaje, "mensaje", tiempo < mensajeHasta ? mensajeTexto : "");
      if (hud.destello.style) hud.destello.style.opacity = String(Math.min(0.45, jugador.destello * 1.6));
      actualizarMira();
      actualizarBarraColoso();
    }

    // Escopeta: si lo que hay bajo la mira está más lejos que su alcance (14 m), la mira se atenúa (aviso de alcance,
    // ARM-04). Solo lectura: buscarImpacto no cambia nada.
    function actualizarMira() {
      let lejos = false;
      if (armaActual === "escopeta" && !terminado) {
        // Alcance finito: distanciaRayo devuelve Infinity al fallar, y con alcance Infinity una parte fallada
        // (Infinity <= Infinity) contaría como blanco y atenuaría la mira al apuntar al vacío.
        const m = buscarImpacto(origenDisparo(), direccionMirada(), 200);
        lejos = !!m && Number.isFinite(m.t) && m.t > ARMAS.escopeta.alcance;
      }
      const clase = lejos ? "ceniza3d-mira ceniza3d-mira-lejos" : "ceniza3d-mira";
      if (hud.mira.className !== clase) hud.mira.className = clase;
    }

    // Barra del Coloso (ARM-11, COL-10): vida de la fase (pool / PV de la fase), número de fase y, en la fase 2, la vida
    // de cada brazo. Solo en la arena y con el Coloso vivo.
    function actualizarBarraColoso() {
      const c = arena && coloso && !coloso.muerto ? coloso : null;
      const mostrar = c ? "block" : "none";
      if (hud.coloso.style.display !== mostrar) hud.coloso.style.display = mostrar;
      if (!c) return;
      const pct = Math.max(0, Math.min(100, (c.pool / PV_FASE[c.fase]) * 100));
      poner(hud.colosoTitulo, "colosoTitulo", "Coloso · fase " + c.fase + " de 3 · " + Math.ceil(pct) + " %");
      const ancho = pct.toFixed(1) + "%";
      if (hud.colosoRelleno.style.width !== ancho) hud.colosoRelleno.style.width = ancho;
      let brazos = "";
      if (c.fase === 2) {
        const txt = c.brazos.map(function (b, i) {
          const nombre = i === 0 ? "Brazo izq." : "Brazo der.";
          return nombre + " " + (b.vivo ? Math.ceil((Math.max(0, b.vida) / PV_BRAZO) * 100) + " %" : "roto");
        });
        brazos = txt.join(" · ");
      }
      poner(hud.colosoBrazos, "colosoBrazos", brazos);
    }

    function estado() {
      const m = armaActual ? municion[armaActual] : null;
      return {
        webgl: renderer !== null,
        sector: ORDEN[indice],
        sectorNombre: def.nombre,
        objetivo: textoObjetivo(),
        vida: Math.ceil(jugador.vida),
        vidaMax: vidaMax,
        arma: armaActual,
        armaNombre: armaActual ? ARMAS[armaActual].nombre : null,
        municion: m ? { cargador: m.cargador, reserva: m.reserva } : null,
        armas: armasDesbloqueadas.slice(),
        enemigosVivos: todosLosEnemigos().length,
        enemigosDerrotados: derrotados,
        xp: xp,
        tiempo: tiempo,
        fase: arena && coloso && !coloso.muerto ? coloso.fase : null,
        pausado: pausado,
        terminado: terminado,
        resultado: resultado,
      };
    }

    // Solo en modo de prueba: posiciones y partes activas, en solo lectura, para que un bot apunte.
    function vista() {
      const p = jugador.pos;
      return {
        sector: ORDEN[indice],
        arena: arena,
        jugador: { x: p.x, y: p.y, z: p.z, yaw: jugador.yaw, pitch: jugador.pitch, vida: jugador.vida },
        oleadaActiva: oleadaActiva,
        zonaPuerta: oleadaActiva >= 0 ? puertas[oleadaActiva].z : null,
        enemigos: enemigos.filter(function (e) { return !e.muerto; }).map(function (e) {
          const q = e.grupo.position;
          return { tipo: e.tipo, x: q.x, y: q.y, z: q.z, radio: e.radio, vida: e.vida, escudo: e.escudo, oleada: e.oleada };
        }),
        coloso: coloso && !coloso.muerto ? {
          fase: coloso.fase, ventana: coloso.ventana, pool: coloso.pool,
          partes: partesColoso(coloso).map(function (q) {
            return { id: q.id, x: q.centro.x, y: q.centro.y, z: q.centro.z, radio: q.radio, activa: q.activa };
          }),
        } : null,
        pickups: pickups.map(function (k) { return { tipo: k.tipo, x: k.malla.position.x, z: k.malla.position.z }; }),
        telegrafos: telegrafos.filter(function (t) { return !t.hecho; }).map(function (t) { return { x: t.x, z: t.z, t: t.t }; }),
        balas: balas.filter(function (b) { return !b.muerta; }).map(function (b) {
          return { x: b.pos.x, y: b.pos.y, z: b.pos.z, vx: b.vel.x, vz: b.vel.z, guiado: b.guiado };
        }),
      };
    }

    function step(n) {
      const cuenta = Number.isInteger(n) && n > 0 ? n : 0;
      for (let i = 0; i < cuenta && !terminado && !destruido; i++) avanzar(PASO);
      return estado();
    }

    // ---------------------------------------------------------------- bucle, entrada y ciclo de vida

    function bucle(ahora) {
      if (destruido) return;
      const dt = ultimoT === null ? 0 : Math.min(0.05, Math.max(0, (ahora - ultimoT) / 1000));
      ultimoT = ahora;
      if (!pausado && !terminado && !modoPaso) avanzar(dt);
      actualizarCamara();
      if (renderer) renderer.render(escena, camara);
      // avanzar() puede haber destruido el juego (p. ej. al caer): entonces no se pide otro fotograma.
      if (destruido) return;
      frameId = window.requestAnimationFrame(bucle);
    }

    const TECLAS_QUE_NO_DESPLAZAN = ["Space"];
    // F y J disparan mientras se mantienen (se leen de `teclas` en disparando()). Espacio solo salta (CTL-03, B09).
    const TECLAS_DISPARO = Object.freeze(["KeyF", "KeyJ"]);

    function alBajarTecla(ev) {
      if (destruido) return;
      const c = (ev && ev.code) || "";
      if (c === "Escape" || c === "KeyP") {
        if (!(ev && ev.repeat)) alternarPausa();
        prevenir(ev);
        return;
      }
      if (c.indexOf("Arrow") === 0) prevenir(ev);
      if (pausado || terminado) {
        // En pausa, al empezar o al terminar, Espacio activa el botón enfocado. Fuera de un control no debe
        // desplazar la página, así que ahí sí se anula.
        const t = ev && ev.target;
        const enControl = !!(t && typeof t.closest === "function" && t.closest("button,a,input,textarea,select"));
        if (TECLAS_QUE_NO_DESPLAZAN.indexOf(c) >= 0 && !enControl) prevenir(ev);
        // En pausa la tecla se registra sin actuar: si sigue pulsada al reanudar, cuenta (CTL-13).
        if (pausado && !terminado && c) teclas[c] = true;
        return;
      }
      if (TECLAS_QUE_NO_DESPLAZAN.indexOf(c) >= 0 || TECLAS_DISPARO.indexOf(c) >= 0) prevenir(ev);
      // Espacio salta una vez por pulsación: la repetición automática del sistema no cuenta.
      if (c === "Space" && !teclas.Space && !(ev && ev.repeat)) saltoPedido = true;
      teclas[c] = true;
      if (TECLAS_ARMA[c]) cambiarArma(TECLAS_ARMA[c]);
      else if (c === "KeyR") recargar();
    }

    function alSubirTecla(ev) {
      const c = (ev && ev.code) || "";
      if (c) teclas[c] = false;
    }

    function alMoverRaton(ev) {
      if (pausado || terminado || !document.pointerLockElement) return;
      jugador.yaw -= (ev.movementX || 0) * SENSIBILIDAD;
      jugador.pitch -= (ev.movementY || 0) * SENSIBILIDAD;
      jugador.pitch = Math.max(-1.25, Math.min(1.25, jugador.pitch));
    }

    function alPulsarRaton(ev) {
      if (destruido || terminado) return;
      if (pausado) {
        reanudar();
        return;
      }
      // Sin bloqueo del puntero (rechazado o perdido), un clic en el lienzo lo vuelve a pedir.
      if (!document.pointerLockElement) pedirBloqueo();
      if (ev.button === 0) fuego.raton = true;
    }

    function alSoltarRaton(ev) {
      if (ev.button === 0) fuego.raton = false;
    }

    // Modo de prueba: el giro sigue el desplazamiento del cursor (clientX/clientY). Sin puntero bloqueado,
    // Chromium no entrega movementX fiable a las entradas inyectadas por Playwright.
    function alMoverCursorPrueba(ev) {
      const x = ev.clientX || 0, y = ev.clientY || 0;
      const previo = cursorPrueba;
      cursorPrueba = { x: x, y: y };
      if (!previo || pausado || terminado) return;
      jugador.yaw -= (x - previo.x) * SENSIBILIDAD;
      jugador.pitch = Math.max(-1.25, Math.min(1.25, jugador.pitch - (y - previo.y) * SENSIBILIDAD));
    }

    function alCambiarBloqueo() {
      bloqueoPedidoEn = -Infinity;
      if (!document.pointerLockElement && !pausado && !terminado && !destruido) pausar();
    }

    function ajustarAlCambiarTamano() {
      ajustarTamano();
    }

    function destruir() {
      if (destruido) return;
      destruido = true;
      if (frameId !== null && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(frameId);
      for (const par of escuchas) par[0].removeEventListener(par[1], par[2]);
      escuchas.length = 0;
      if (observador) observador.disconnect();
      // El escenario se conserva como objeto (desmontado) para que no falle un callback en curso.
      if (escenario) desmontar(escenario);
      enemigos = [];
      balas = [];
      plasmas = [];
      pickups = [];
      efectos = [];
      telegrafos = [];
      coloso = null;
      if (renderer) {
        renderer.dispose();
        // Pierde el contexto WebGL: si no, cada partida nueva abre otro hasta que el recolector libere el canvas.
        try {
          if (typeof renderer.forceContextLoss === "function") renderer.forceContextLoss();
        } catch (err) {
          // Sin pérdida forzada, el navegador libera el contexto cuando recoja el canvas.
        }
        renderer = null;
      }
      compartidos.forEach(function (r) { r.dispose(); });
      compartidos.clear();
      if (estiloEl && estiloEl.parentNode) estiloEl.parentNode.removeChild(estiloEl);
      if (raiz && raiz.parentNode) raiz.parentNode.removeChild(raiz);
    }

    // ---- arranque

    construirHUD();
    iniciarRender();
    montarSector(indiceInicial);
    if (esPantallaTactil()) activarTactil();
    mostrarPausa();

    escuchar(canvas, "mousedown", alPulsarRaton);
    escuchar(canvas, "contextmenu", prevenir);
    escuchar(window, "mouseup", alSoltarRaton);
    escuchar(window, "mousemove", prueba ? alMoverCursorPrueba : alMoverRaton);
    escuchar(window, "keydown", alBajarTecla);
    escuchar(window, "keyup", alSubirTecla);
    escuchar(window, "blur", alPerderFoco);
    escuchar(document, "visibilitychange", alCambiarVisibilidad);
    escuchar(window, "resize", ajustarAlCambiarTamano);
    escuchar(document, "pointerlockchange", alCambiarBloqueo);
    escuchar(document, "pointerlockerror", bloqueoRechazado);
    // Se observa la raíz (lo que mide ajustarTamano), no el contenedor.
    if (typeof ResizeObserver === "function") {
      observador = new ResizeObserver(ajustarAlCambiarTamano);
      observador.observe(raiz);
    }

    escuchar(window, "pointerdown", alPunteroVentana);
    escuchar(window, "pointermove", alPunteroVentana);

    actualizarHUD();
    if (typeof window.requestAnimationFrame === "function") {
      frameId = window.requestAnimationFrame(bucle);
    }

    const control = { pausar: pausar, reanudar: reanudar, destruir: destruir, estado: estado };
    if (prueba) {
      control.step = step;
      control.vista = vista;
    }
    return control;
  }

  globalThis.Ceniza3D = congelar({
    version: VERSION,
    start: start,
    ORDEN: ORDEN,
    SECTORES: SECTORES_PUBLICOS,
    ARMAS: ARMAS,
  });
})();
