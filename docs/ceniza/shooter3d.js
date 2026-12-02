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
//   opciones.calidad           "alta" (por defecto) o "baja": detalle del escenario (partículas, halos, luces
//                              falsas y piezas de techo). Fuera del modo de prueba, si el fotograma tarda de mediana
//                              más de 28 ms en dos ventanas de 4 s seguidas del mismo sector, el siguiente sector se
//                              monta en "baja", y las partidas siguientes de la misma página que no pidan calidad
//                              empiezan en "baja" (así un reintento del Coloso, el último sector, también baja).
//                              Solo afecta al aspecto.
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
      oleadas: [
        [{ tipo: "explorador", n: 4 }],
        [{ tipo: "explorador", n: 4 }, { tipo: "asalto", n: 2 }],
        // 4 de asalto (eran 6): con la correa cerrada llegan todos al viajero; con 6, el novato caía aquí (G2).
        [{ tipo: "asalto", n: 4 }, { tipo: "explorador", n: 2 }],
      ],
    },
    {
      id: "S2", nombre: "Taller de drones", minutos: 0.5, arma: "escopeta",
      oleadas: [
        [{ tipo: "explorador", n: 3 }, { tipo: "torreta", n: 1 }],
        [{ tipo: "asalto", n: 2 }, { tipo: "explorador", n: 2 }, { tipo: "torreta", n: 1 }],
        [{ tipo: "asalto", n: 4 }, { tipo: "explorador", n: 2 }],
      ],
    },
    {
      id: "S3", nombre: "Cabina del coloso", minutos: 0.6, arma: "plasma",
      oleadas: [
        [{ tipo: "elite", n: 1 }, { tipo: "asalto", n: 3 }],
        [{ tipo: "elite", n: 2 }, { tipo: "asalto", n: 4 }],
      ],
    },
    {
      id: "COLOSO", nombre: "Coloso final", minutos: 6, arma: null,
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

  // Sitio de las columnas (lógica y arte leen la misma lista, en el mismo orden). Pasillo: x = ±(MEDIO_PASILLO - 1,2),
  // cada 11 m desde z = 6 hasta el fondo, primero las de la izquierda. Arena: 8 a 12 m del centro.
  function sitiosColumnasPasillo(nOleadas) {
    const zFin = 12 - (TRAMO * nOleadas + 14);
    const lista = [];
    for (const lado of [-1, 1]) {
      for (let z = 6; z > zFin; z -= 11) lista.push({ x: lado * (MEDIO_PASILLO - 1.2), z: z });
    }
    return lista;
  }

  function sitiosColumnasArena() {
    const lista = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      lista.push({ x: Math.cos(a) * 12, z: Math.sin(a) * 12 });
    }
    return lista;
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

  // ================================================================ ARTE
  // Aspecto de la fase 3D (solo mallas y materiales; sin estado de partida ni rng(): usa un rngDecor). Arquitectura
  // con luz horneada en vértices (MeshBasic + niebla); las luces solo alumbran a enemigos y Coloso (D1). Calidad (D4).
  const ARTE = congelar({
    S1: {
      fondo: 0x8a9caa, niebla: [12, 62],
      hemi: [0x9ab0bf, 0x2a2f36, 0.55], clave: [0xdce9f2, 0.9, [0, 0.77, -0.64]], relleno: [0xe8eef2, 0.5, [0.15, 0.35, 0.92]],
    },
    S2: {
      fondo: 0x94826a, niebla: [12, 60],
      hemi: [0x8796a3, 0x3a2f26, 0.6], clave: [0xffb866, 0.9, [0.3, 0.9, -0.3]], relleno: [0xf0e6d8, 0.5, [-0.2, 0.35, 0.91]],
    },
    S3: {
      fondo: 0xb0644a, niebla: [10, 48],
      hemi: [0xc98a6a, 0x2a1a14, 0.5], clave: [0xffb07a, 1.0, [0, 0.34, -0.94]], relleno: [0xf2e0d0, 0.5, [0.15, 0.35, 0.92]],
    },
    COLOSO: {
      fondo: 0xa87262, niebla: [30, 95], sol: [0.41, 0.28, -0.87],
      hemi: [0xa07a70, 0x5e4638, 0.9], clave: [0xff9a6c, 1.0, [0.41, 0.26, -0.88]], relleno: [0xf0dcd0, 0.6, [0.1, 0.4, 0.91]],
    },
  });

  // ---- utilidades

  const sat01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
  const suave = (a, b, t) => { const k = sat01((t - a) / (b - a)); return k * k * (3 - 2 * k); };
  const colorArte = (hex) => new THREE.Color(hex);

  // Matriz: posición, giro XYZ y escala (número o [x, y, z]).
  function matPieza(x, y, z, rx, ry, rz, esc) {
    const s = esc === undefined ? [1, 1, 1] : (typeof esc === "number" ? [esc, esc, esc] : esc);
    return new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
      new THREE.Vector3(s[0], s[1], s[2]),
    );
  }

  // Funde piezas con color por vértice (pintar(c, p, n): color lineal en p con normal n): poner(geo, matriz), cuadro(q,
  // hacia) y cara(q) (convexa, antihoraria por fuera). Obra (escenario, luz horneada): malla(mat); forma: con normales.
  function crearFusion(conNormales) {
    const P = [], N = [], K = [], I = [];
    const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3(), c = new THREE.Color();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    const punto = function (pintar) {
      pintar(c, v, n); P.push(v.x, v.y, v.z); K.push(c.r, c.g, c.b); if (conNormales) N.push(n.x, n.y, n.z);
    };
    function poner(geo, m, pintar) {
      const pos = geo.attributes.position, nor = geo.attributes.normal, base = P.length / 3;
      if (m) nm.getNormalMatrix(m);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i); if (m) v.applyMatrix4(m);
        if (nor) { n.fromBufferAttribute(nor, i); if (m) n.applyMatrix3(nm); n.normalize(); } else n.set(0, 1, 0);
        punto(pintar);
      }
      if (geo.index) for (let i = 0; i < geo.index.count; i++) I.push(base + geo.index.getX(i));
      else for (let i = 0; i < pos.count; i++) I.push(base + i);
      geo.dispose();
    }
    function cuadro(q, hacia, pintar) {
      const base = P.length / 3;
      v.fromArray(q[0]); e1.fromArray(q[1]).sub(v); e2.fromArray(q[2]).sub(v); n.crossVectors(e1, e2);
      const vuelta = n.x * hacia[0] + n.y * hacia[1] + n.z * hacia[2] < 0;
      if (vuelta) n.negate();
      n.normalize();
      for (let i = 0; i < 4; i++) { v.fromArray(q[i]); punto(pintar); }
      if (vuelta) I.push(base, base + 2, base + 1, base, base + 3, base + 2);
      else I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    function cara(q, pintar) {
      const base = P.length / 3;
      n.set(0, 0, 0);
      for (let i = 0; i < q.length; i++) {
        const a = q[i], b = q[(i + 1) % q.length];
        n.x += (a[1] - b[1]) * (a[2] + b[2]); n.y += (a[2] - b[2]) * (a[0] + b[0]); n.z += (a[0] - b[0]) * (a[1] + b[1]);
      }
      n.normalize();
      for (let i = 0; i < q.length; i++) { v.fromArray(q[i]); punto(pintar); }
      for (let i = 1; i < q.length - 1; i++) I.push(base, base + i, base + i + 1);
    }
    function geometria() {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
      if (conNormales) g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(K, 3)); g.setIndex(I);
      // Esfera envolvente como computeBoundingSphere (centro de la caja, radio al vértice más lejano), sobre el array.
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { const x = P[i + k]; if (x < mn[k]) mn[k] = x; if (x > mx[k]) mx[k] = x; }
      const cx = (mn[0] + mx[0]) / 2, cy = (mn[1] + mx[1]) / 2, cz = (mn[2] + mx[2]) / 2;
      let r2 = 0;
      for (let i = 0; i < P.length; i += 3) { const dx = P[i] - cx, dy = P[i + 1] - cy, dz = P[i + 2] - cz; r2 = Math.max(r2, dx * dx + dy * dy + dz * dz); }
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(r2));
      return g;
    }
    return { poner: poner, cuadro: cuadro, cara: cara, geometria: geometria, malla: function (mat) { return I.length ? new THREE.Mesh(geometria(), mat) : null; } };
  }
  function crearObra() { return crearFusion(false); }
  function crearForma() { return crearFusion(true); }

  // Rejilla nu × nv: f(u, v, p) pone el punto; hacia: [x, y, z] o (p) -> [x, y, z], el lado visible.
  function superficie(nu, nv, f, hacia) {
    const pos = [], idx = [], p = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        f(i / nu, j / nv, p); pos.push(p.x, p.y, p.z);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    if (hacia) orientar(g, hacia);
    g.computeVertexNormals();
    return g;
  }

  // translate() sin recalcular caja ni esfera envolvente: la esfera de geometria() se desplaza con la pieza.
  function mover(g, x, y, z) {
    const s = g.boundingSphere; g.boundingSphere = null; g.boundingBox = null; g.translate(x, y, z);
    if (s) { s.center.x += x; s.center.y += y; s.center.z += z; g.boundingSphere = s; } return g;
  }
  function orientar(g, hacia) {
    const pos = g.attributes.position, idx = g.index.array, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let suma = 0;
    for (let t = 0; t < idx.length; t += 3) {
      a.fromBufferAttribute(pos, idx[t]); b.fromBufferAttribute(pos, idx[t + 1]).sub(a);
      c.fromBufferAttribute(pos, idx[t + 2]).sub(a);
      const h = typeof hacia === "function" ? hacia(a) : hacia;
      b.cross(c); suma += b.x * h[0] + b.y * h[1] + b.z * h[2];
    }
    if (suma < 0) {
      for (let t = 0; t < idx.length; t += 3) { const x = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = x; }
    }
    return g;
  }

  function tubo(puntos, radio, segs, lados) { return cuerno(puntos, radio, radio, segs, lados || 4); }

  // Ancla una puerta en su z: sus vértices (y los de sus hijos) se construyen en coordenadas de mundo y aquí pasan a ser
  // relativos a la puerta, con malla.position.z = z. Así actualizarPuerta puede dibujar la puerta trasera cerrada
  // desplazada (position.z = z + desfase) sin tocar la geometría. Además se le dan dos caras (triángulos repetidos al
  // revés, mismo color): la puerta trasera cerrada se ve desde detrás y el material compartido es de una cara.
  function anclarPuerta(malla, z) {
    malla.traverse(function (o) {
      if (!o.geometry) return;
      mover(o.geometry, 0, 0, -z);
      const idx = o.geometry.index ? o.geometry.index.array : null;
      if (!idx) return;
      const n = idx.length, doble = new idx.constructor(n * 2);
      doble.set(idx);
      for (let t = 0; t < n; t += 3) { doble[n + t] = idx[t]; doble[n + t + 1] = idx[t + 2]; doble[n + t + 2] = idx[t + 1]; }
      o.geometry.setIndex(new THREE.BufferAttribute(doble, 1));
    });
    malla.position.z = z;
    return malla;
  }

  // Pintores (color lineal).
  function pintarPlano(hex) {
    const k = colorArte(hex);
    return function (c) { c.copy(k); };
  }
  function pintarAltura(hexAbajo, hexArriba, y0, y1) {
    const a = colorArte(hexAbajo), b = colorArte(hexArriba);
    return function (c, p) { c.copy(a).lerp(b, sat01((p.y - y0) / (y1 - y0))); };
  }
  // Base con las caras que miran a dir (o abajo) aclaradas.
  function pintarArista(hexBase, hexLuz, dir, fuerza) {
    const a = colorArte(hexBase), b = colorArte(hexLuz), d = dir ? new THREE.Vector3().fromArray(dir).normalize() : null;
    return function (c, p, n) {
      const k = d ? Math.max(0, n.dot(d)) : Math.max(0, -n.y); c.copy(a).lerp(b, sat01(k * (fuerza || 1)));
    };
  }

  // Puntos (partículas y halos), fusión premultiplicada: alfa > 0 tapa, 0 suma con niebla, < 0 suma sin niebla.
  // aDatos = (tamaño, alfa, velocidad o pulso en Hz, alto del ciclo; 0 = halo fijo); uT = tiempo de simulación.
  function crearMatPuntos() {
    return new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uAlto: { value: 720 }, uNiebla: { value: new THREE.Vector2(12, 62) } },
      vertexShader: [
        "uniform float uT; uniform float uAlto; attribute vec3 aColor; attribute vec4 aDatos; attribute float aY0;",
        "varying vec3 vColor; varying float vAlfa; varying float vProf; varying float vHalo;",
        "void main() {",
        "  vec3 p = position; float brillo = 1.0;",
        "  if (aDatos.w > 0.0) {",
        "    p.y = aY0 + mod(p.y - aY0 + uT * aDatos.z, aDatos.w); p.x += sin(uT * 0.7 + p.z * 0.37) * 0.22;",
        "  } else if (aDatos.z > 0.0) brillo = 0.62 + 0.38 * sin(uT * 6.2832 * aDatos.z + p.x * 1.7 + p.z * 0.9);",
        "  vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;",
        "  gl_PointSize = min(aDatos.y > 0.0 ? 7.0 * uAlto / 720.0 : 256.0, aDatos.x * projectionMatrix[1][1] * 0.5 * uAlto / max(0.1, -mv.z));",
        "  vColor = aColor * brillo; vProf = -mv.z; vHalo = aDatos.w > 0.0 ? 0.0 : 1.0;",
        "  vAlfa = aDatos.y > 0.0 ? aDatos.y * smoothstep(2.5, 7.0, -mv.z) : aDatos.y;",
        "}",
      ].join("\n"),
      fragmentShader: [
        "uniform vec2 uNiebla; varying vec3 vColor; varying float vAlfa; varying float vProf; varying float vHalo;",
        "void main() {",
        "  float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;",
        "  float f = vHalo > 0.5 ? pow(1.0 - d, 2.2) : smoothstep(1.0, 0.35, d);",
        "  if (vAlfa >= 0.0) f *= 1.0 - clamp((vProf - uNiebla.x) / (uNiebla.y - uNiebla.x), 0.0, 1.0);",
        "  float a = max(vAlfa, 0.0) * f; gl_FragColor = vec4(vColor * (vAlfa > 0.0 ? a : f), a);",
        "}",
      ].join("\n"),
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
  }

  // specs: [{ n, color, alfa, tam, vel, vol }]; halos: [{ p, color, tam, brillo, pulso, sinNiebla }].
  function crearPuntosArte(specs, halos, rnd, mat) {
    const lista = [];
    for (const s of specs) {
      const c = colorArte(s.color);
      const v = s.vol, alto = v.y1 - v.y0;
      for (let i = 0; i < s.n; i++) {
        let x, z;
        if (v.radio) {
          const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * v.radio;
          x = Math.cos(a) * r; z = Math.sin(a) * r + (v.z || 0);
        } else {
          x = v.x0 + rnd() * (v.x1 - v.x0); z = v.z0 + rnd() * (v.z1 - v.z0);
        }
        lista.push({ p: [x, v.y0 + rnd() * alto, z], c: c, d: [s.tam * (0.7 + 0.6 * rnd()), s.alfa, s.vel * (0.7 + 0.6 * rnd()), alto], y0: v.y0 });
      }
    }
    for (const h of halos) {
      lista.push({ p: h.p, c: colorArte(h.color).multiplyScalar(h.brillo === undefined ? 0.6 : h.brillo), d: [h.tam, h.sinNiebla ? -1 : 0, h.pulso || 0, 0], y0: 0 });
    }
    const n = lista.length; if (!n) return null;
    const P = new Float32Array(n * 3), K = new Float32Array(n * 3), D = new Float32Array(n * 4), Y = new Float32Array(n);
    lista.forEach(function (q, i) {
      P.set(q.p, i * 3); K.set([q.c.r, q.c.g, q.c.b], i * 3); D.set(q.d, i * 4); Y[i] = q.y0;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(K, 3));
    g.setAttribute("aDatos", new THREE.BufferAttribute(D, 4)); g.setAttribute("aY0", new THREE.BufferAttribute(Y, 1));
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;   // se animan en el shader: la esfera envolvente no sirve
    pts.renderOrder = 10;
    return pts;
  }

  function paredLateral(s, x, z0, z1, ys, nz) {
    const nv = ys.length - 1;
    return superficie(nz, nv, function (u, v, p) {
      p.set(s * x, ys[Math.round(v * nv)], z0 + (z1 - z0) * u);
    }, [-s, 0, 0]);
  }

  function sueloPasillo(xs, zIni, largo, paso) {
    const nz = Math.round(largo / paso);
    return superficie(xs.length - 1, nz, function (u, v, p) {
      p.set(xs[Math.round(u * (xs.length - 1))], 0, zIni - largo * v);
    }, [0, 1, 0]);
  }

  // 0 junto a la costilla o marco más cercano, 1 a media nave.
  function fraccionNave(z, z0, paso) {
    const f = (((z - z0) % paso) + paso) % paso;
    return Math.min(f, paso - f) / (paso / 2);
  }

  // ---- S1 · Pasillo de hielo: bóveda de costillas con grietas de luz, escarcha y carámbanos.
  function escenarioS1(d, mats, rnd, alta) {
    const n = d.oleadas.length, largo = TRAMO * n + 14, zIni = 12, zFin = zIni - largo;
    const obra = crearObra(), luz = crearObra(), halos = [], grupo = new THREE.Group();
    const H = 3.2, A = 7.5, B = 5.0, PASO_C = 5.5;                  // arranque y semiejes de la bóveda
    const costillas = []; for (let z = 11; z > zFin; z -= PASO_C) costillas.push(z);
    const esPuerta = (z) => Math.abs(z % TRAMO) < 0.01 && z < 0;
    const cerca = (z) => fraccionNave(z, 11, PASO_C);
    // Suelo: carril claro, lados más oscuros, cuneta y escarcha por vértice.
    const suelo = colorArte(0x687a88), carril = colorArte(0x90a6b0), cuneta = colorArte(0x2e3840), escSuelo = colorArte(0x6f8492);
    obra.poner(sueloPasillo([-7.5, -6.8, -6.1, -4.6, -3.0, -1.4, -0.8, 0.8, 1.4, 3.0, 4.6, 6.1, 6.8, 7.5], zIni, largo, PASO_C / 2), null, function (c, p) {
      const ax = Math.abs(p.x);
      if (ax < 1.0) c.copy(carril); else if (ax < 6.0) c.copy(suelo); else if (ax < 6.5) c.copy(cuneta);
      else c.copy(escSuelo);
      c.lerp(escSuelo, 0.25 * sat01(0.5 + 0.5 * Math.sin(p.x * 1.3 + p.z * 0.7) * Math.sin(p.z * 0.45)));
      c.multiplyScalar((0.72 + 0.28 * cerca(p.z)) * (1 - 0.36 * sat01((ax - 1.2) / 2.4)));
    });
    const juntaS1 = pintarPlano(0x46535e);
    for (let z = zIni - 0.7; z > zFin; z -= PASO_C / 4) obra.cuadro([[-6.0, 0.01, z], [6.0, 0.01, z], [6.0, 0.01, z - 0.04], [-6.0, 0.01, z - 0.04]], [0, 1, 0], juntaS1);
    // Paredes: contacto oscuro, escarcha abajo, pizarra arriba.
    const escarcha = colorArte(0x98aab8), medio = colorArte(0x889aac), alto = colorArte(0x5a6b79), contacto = colorArte(0x3e4b56);
    const borde = (z, s) => 0.76 + 0.12 * Math.sin(z * 0.39 + s * 2.1) + 0.05 * Math.sin(z * 0.83 - s);
    for (const s of [-1, 1]) {
      obra.poner(paredLateral(s, A, zIni, zFin, [0, 0.15, 0.6, 1.5, H], Math.round(largo / (PASO_C / 2))), null, function (c, p) {
        const hf = 0.8 + 0.35 * Math.sin(p.z * 0.83 + s) + 0.2 * Math.sin(p.z * 2.1);
        if (p.y < 0.15) c.copy(contacto); else if (p.y < hf) c.copy(escarcha).lerp(medio, sat01(p.y / hf) * 0.45);
        else c.copy(medio).lerp(alto, sat01((p.y - hf) / (H - hf)));
        c.multiplyScalar(0.8 + 0.2 * cerca(p.z));
      });
      // Piel de la bóveda hasta un filo claro; entre los dos filos, la grieta de luz (el fondo). También en baja.
      const pielBaja = colorArte(0x3e5062), pielAlta = colorArte(0x26313c), filo = colorArte(0xb8ccd8);
      const filas = [0, 0.55, 0.9, 1];
      obra.poner(superficie(Math.round(largo / (PASO_C / 2)), 3, function (u, v, p) {
        const z = zIni - largo * u, t = borde(z, s) * filas[Math.round(v * 3)];
        p.set(s * A * Math.cos(t), H + B * Math.sin(t), z);
      }, function (p) { return [-p.x, H - p.y, 0]; }), null, function (c, p) {
        const t = Math.atan2((p.y - H) / B, Math.abs(p.x) / A), k = t / borde(p.z, s);
        c.copy(pielBaja).lerp(pielAlta, sat01(k * 1.1)); if (k > 0.97) c.copy(filo);
        c.multiplyScalar(0.68 + 0.32 * cerca(p.z));
      });
      const cable = pintarArista(0x26303a, 0x8096a6, [0, 1, 0], 0.9);
      for (const y of [2.62, 2.86]) obra.poner(new THREE.CylinderGeometry(0.07, 0.07, largo, 4, 1, true), matPieza(s * 7.3, y, (zIni + zFin) / 2, Math.PI / 2, 0, 0), cable);
    }
    // Costra de hielo sobre la grieta de la bóveda: luz fría que entra por el centro y se apaga hacia los filos.
    const hieloLuz = colorArte(0xdfeaf2), hieloFilo = colorArte(0x7a8e9e);
    const xsH = [-7.0, -4.6, -3.2, -2.0, -1.0, -0.35, 0.35, 1.0, 2.0, 3.2, 4.6, 7.0];
    obra.poner(superficie(xsH.length - 1, Math.round(largo / (PASO_C / 2)), function (u, v, p) {
      const x = xsH[Math.round(u * (xsH.length - 1))]; p.set(x, H + B + 0.55 - 0.035 * x * x, zIni - largo * v);
    }, [0, -1, 0]), null, function (c, p) {
      const k = 1 - sat01(Math.abs(p.x) / 6.2);
      c.copy(hieloFilo).lerp(hieloLuz, Math.pow(k, 1.6) * (0.86 + 0.14 * Math.sin(p.x * 2.3 + Math.sin(p.z * 0.31) * 2.5)));
      c.multiplyScalar(0.8 + 0.2 * cerca(p.z));
    });
    // Costillas con escarcha en la cara que mira al eje; carámbanos (> 4 m) y lámparas frías.
    const costilla = colorArte(0x2a343e), aristaC = colorArte(0x8ea4b4);
    const arco = function (z) {
      const pts = [];
      for (let i = 0; i <= 10; i++) {
        const t = Math.PI - (i / 10) * Math.PI; pts.push([7.4 * Math.cos(t), H + 4.9 * Math.sin(t), z]);
      }
      return pts;
    };
    const radial = new THREE.Vector3();
    const pintarCostilla = function (c, p, nn) {
      if (p.y < H) radial.set(Math.sign(p.x || 1), 0, 0);
      else radial.set(p.x / (A * A), (p.y - H) / (B * B), 0).normalize();
      const dentro = Math.max(0, -nn.dot(radial));
      c.copy(costilla).lerp(aristaC, sat01(dentro * dentro * 0.4 + (p.y < 0.6 ? 0.35 : 0)));
    };
    const hielo = colorArte(0x9fb4c2), punta = colorArte(0xe4eef5);
    for (const z of costillas) {
      const puerta = esPuerta(z);
      const r = puerta ? 0.34 : 0.27;
      obra.poner(tubo(arco(z), r, alta ? 16 : 10, 4), null, pintarCostilla);   // baja (D2): menos triángulos
      for (const s of [-1, 1]) obra.poner(new THREE.CylinderGeometry(r, r * 1.15, H, 4, 1, true), matPieza(s * 7.4, H / 2, z, 0, Math.PI / 4, 0), pintarCostilla);
      if (!alta) continue;
      for (let i = 0; i < 3; i++) {
        const t = 0.45 + rnd() * (Math.PI - 0.9), L = 0.5 + rnd() * 0.9, r = 0.07 + rnd() * 0.07;
        const x = 7.25 * Math.cos(t), y = H + 4.8 * Math.sin(t) - 0.25;
        obra.poner(new THREE.CylinderGeometry(r, 0.005, L, 3, 1, true), matPieza(x, y - L / 2, z + 0.1 + (rnd() - 0.5) * 0.2, 0, rnd() * 3, 0), function (c, p) {
          c.copy(hielo).lerp(punta, sat01((y - p.y) / L));
        });
      }
      if (!puerta) {
        for (const s of [-1, 1]) {
          obra.poner(new THREE.BoxGeometry(0.12, 0.22, 0.16), matPieza(s * 7.19, 2.7, z + 0.33), pintarPlano(0xd8f0ff));
          halos.push({ p: [s * 7.1, 2.7, z + 0.36], color: 0x9ad8ff, tam: 0.8, brillo: 0.5 });
        }
      }
    }
    if (alta) {
      for (let z = zIni - 0.6; z > zFin; z -= PASO_C / 6) {
        for (const s of [-1, 1]) {
          if (rnd() < 0.3) continue;
          const zz = z + (rnd() - 0.5) * 0.5, t = borde(zz, s) * 0.985, x = s * A * Math.cos(t), y = H + B * Math.sin(t), L = 0.35 + rnd() * rnd() * 1.6;
          obra.poner(new THREE.CylinderGeometry(0.05 + 0.05 * rnd(), 0.004, L, 3, 1, true), matPieza(x, y - L / 2, zz, 0, rnd() * 3, 0), function (c, p) {
            c.copy(hielo).lerp(punta, sat01((y - p.y) / L));
          });
        }
      }
    }
    // Tubería con vapor y casillero del rifle (luz cálida).
    obra.poner(new THREE.CylinderGeometry(0.17, 0.17, 2.6, 6, 1, true), matPieza(7.29, 1.3, -8.25), pintarArista(0x45535e, 0xa9bccb, [-1, 0.3, 0.3], 0.8));
    obra.poner(new THREE.CylinderGeometry(0.21, 0.21, 0.12, 6), matPieza(7.32, 2.56, -8.25), pintarPlano(0x7d8f9c));
    obra.poner(new THREE.CylinderGeometry(0.17, 0.17, 4.6, 6, 1, true), matPieza(7.29, 5.6, -8.25, 0, 0, 0.12), pintarArista(0x36424c, 0x8fa4b2, [-1, 0, 0.3], 0.7));
    obra.poner(new THREE.PlaneGeometry(1.6, 2.1), matPieza(-7.47, 1.25, 7.8, 0, Math.PI / 2, 0), pintarAltura(0x8a5434, 0xd08a52, 0.2, 2.3));
    for (const dz of [-0.8, 0.8]) obra.poner(new THREE.BoxGeometry(0.38, 2.1, 0.06), matPieza(-7.3, 1.25, 7.8 + dz), pintarPlano(0x56687a));
    for (const y of [0.2, 2.3]) obra.poner(new THREE.BoxGeometry(0.38, 0.06, 1.66), matPieza(-7.3, y, 7.8), pintarPlano(0x56687a));
    for (const dz of [-0.35, 0.35]) obra.poner(new THREE.BoxGeometry(0.2, 0.05, 0.05), matPieza(-7.36, 1.5, 7.8 + dz), pintarPlano(0x2a2420));
    obra.poner(new THREE.BoxGeometry(0.04, 2.0, 1.4), matPieza(-7.3, 1.2, 9.35, 0, -0.18, 0.02), pintarAltura(0x5f7280, 0x8ea2b0, 0.2, 2.2));
    halos.push({ p: [-7.25, 1.5, 7.8], color: 0xffb066, tam: 1.6, brillo: 0.5 });

    // Puertas: membrana con vetas sutiles fuera del centro (por donde llegan los drones) y resplandor frío detrás.
    const puertas = [];
    const claro = colorArte(0x9aaebc), oscuro = colorArte(0x50677a), zocaloEsc = colorArte(0xdce9f2), coronaEsc = colorArte(0xd2e2ec);
    const grieta = pintarPlano(0xd2e2ec), sombraEsc = pintarPlano(0x5e7688);
    for (let k = 0; k < n; k++) {
      const z = -TRAMO * (k + 1), m = crearObra();
      m.poner(superficie(alta ? 18 : 12, alta ? 10 : 6, function (u, v, p) {   // baja (D2): menos triángulos
        const x = -A + 2 * A * u, top = H + B * Math.sqrt(Math.max(0, 1 - (x / A) * (x / A))); p.set(x, top * v, z);
      }, [0, 0, 1]), null, function (c, p) {
        const r = Math.hypot(p.x / 7.5, (p.y - 2.6) / 5.5), ang = Math.atan2(p.y - 2.6, p.x);
        c.copy(claro).lerp(oscuro, sat01(r * 1.05));
        c.lerp(coronaEsc, 0.6 * suave(0.66 + 0.07 * Math.sin(ang * 7 + 1.3) + 0.04 * Math.sin(ang * 17), 0.98, r));
        if (p.y < 0.5) c.lerp(zocaloEsc, 0.6);
      });
      // Escarcha del marco hacia dentro (centro limpio): grietas en zigzag que se ramifican, trazo claro con sombra.
      const trazo = function (x0, y0, x1, y1, w0, w1, dz, pint) {
        const L = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
        m.cuadro([[x0 - nx * w0, y0 - ny * w0, z + dz], [x1 - nx * w1, y1 - ny * w1, z + dz], [x1 + nx * w1, y1 + ny * w1, z + dz], [x0 + nx * w0, y0 + ny * w0, z + dz]], [0, 0, 1], pint);
      };
      const crecer = function (x0, y0, a0, w, prof) {
        let a = a0;
        const tramos = prof ? 2 + Math.floor(rnd() * 2) : 3 + Math.floor(rnd() * 3);
        for (let t = 0; t < tramos && w > 0.008; t++) {
          if (Math.hypot(x0 / 1.25, y0 - 2.6) < 2.5) break;
          a = a0 + (a - a0) * 0.4 + (rnd() - 0.5) * 0.9;
          const L = 0.22 + 0.26 * rnd(), x1 = x0 + Math.cos(a) * L, y1 = y0 + Math.sin(a) * L, w1 = w * 0.8;
          if (alta) trazo(x0, y0 - 0.03, x1, y1 - 0.03, w * 0.6 + 0.01, w1 * 0.6 + 0.01, 0.015, sombraEsc);
          trazo(x0, y0, x1, y1, w, w1, 0.025, grieta);
          if (prof < 2 && rnd() < 0.45) crecer(x1, y1, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + 0.5 * rnd()), w1 * 0.65, prof + 1);
          x0 = x1; y0 = y1; w = w1;
        }
      };
      for (let i = 0; i < 11; i++) {
        let x0, y0;
        if (i < 7) {
          const a = Math.PI * (0.1 + 0.8 * rnd());
          x0 = 0.97 * A * Math.cos(a); y0 = 0.97 * (H + B * Math.sqrt(Math.max(0, 1 - (x0 / A) * (x0 / A))));
        } else {
          x0 = (i % 2 ? 1 : -1) * 0.97 * A; y0 = 0.4 + rnd() * 2.6;
        }
        crecer(x0, y0, Math.atan2(2.6 - y0, -x0) + (rnd() - 0.5) * 0.9, 0.05, 0);
      }
      const malla = m.malla(mats.arq); grupo.add(malla);
      puertas.push({ z: z, malla: anclarPuerta(malla, z), cerrada: false });
      obra.cuadro([[-A, 0.013, z + 0.16], [A, 0.013, z + 0.16], [A, 0.013, z + 0.04], [-A, 0.013, z + 0.04]], [0, 1, 0], pintarPlano(0x2e3842));
      halos.push({ p: [0, 3.0, z - 0.3], color: 0x9ad8ff, tam: 3.0, brillo: 0.35, pulso: 0.25 });
    }
    // Columnas (chocan con el viajero y paran balas: sitiosColumnasPasillo). Fuste de pizarra con escarcha al pie y en la
    // cara que mira al eje, basa y capitel con el canto claro. También en baja (son del juego, no del decorado).
    const fusteS1 = colorArte(0x4a5864), escarchaCol = colorArte(0x9fb2c0), cantoS1 = pintarArista(0x34404a, 0x9cb0be, [0, 1, 0], 1);
    for (const c of sitiosColumnasPasillo(n)) {
      const s = Math.sign(c.x);
      obra.poner(new THREE.CylinderGeometry(0.5, 0.6, 5, alta ? 10 : 8, 5, true), matPieza(c.x, 2.5, c.z), function (col, p, nn) {
        col.copy(fusteS1).lerp(escarchaCol, sat01(0.45 * Math.max(0, -s * nn.x) + 0.75 * (1 - sat01(p.y / 1.2))));
        col.multiplyScalar(0.8 + 0.2 * sat01(p.y / 5));
      });
      obra.poner(new THREE.CylinderGeometry(0.7, 0.76, 0.24, 8), matPieza(c.x, 0.12, c.z), cantoS1);
      obra.poner(new THREE.CylinderGeometry(0.66, 0.5, 0.32, 8), matPieza(c.x, 4.92, c.z), cantoS1);
    }
    grupo.add(obra.malla(mats.arq));
    if (alta) {
      luz.poner(new THREE.PlaneGeometry(12, 6), matPieza(0, 3, zFin + 0.6), function (c, p) {
        c.setHex(0xffb066).multiplyScalar(0.3 * (1 - sat01(Math.abs(p.x) / 6)));
      });
      grupo.add(luz.malla(mats.aditivo));
    }
    return {
      grupo: grupo, puertas: puertas, halos: halos,
      particulas: [
        { n: 250, color: 0xd8e2ea, alfa: 0.7, tam: 0.07, vel: -0.35, vol: { x0: -7.2, x1: 7.2, y0: 0, y1: 8.5, z0: zFin, z1: zIni } },
        { n: 130, color: 0xc2bab2, alfa: 0.5, tam: 0.09, vel: -0.25, vol: { x0: -7.2, x1: 7.2, y0: 0, y1: 8.5, z0: zFin, z1: zIni } },
        { n: 40, color: 0xe2eaf0, alfa: 0.28, tam: 0.32, vel: 0.7, vol: { x0: 6.9, x1: 7.3, y0: 2.6, y1: 6.2, z0: -8.6, z1: -7.9 } },
      ],
    };
  }

  // ---- S2 · Taller de drones: cerchas, lucernario, lámparas de sodio, cinta tras una reja, persianas.
  function escenarioS2(d, mats, rnd, alta) {
    const n = d.oleadas.length, largo = TRAMO * n + 14, zIni = 12, zFin = zIni - largo, zMedio = (zIni + zFin) / 2;
    const obra = crearObra(), luz = crearObra(), cinta = crearObra(), halos = [], grupo = new THREE.Group();
    const A = 7.5, HP = 6.5, XL = 2.4, HL = 9.3, PASO_C = 5.5;      // pared, alero, borde y altura del lucernario
    const cerchas = []; for (let z = 11; z > zFin; z -= PASO_C) cerchas.push(z);
    const cerca = (z) => fraccionNave(z, 11, PASO_C);
    const lamparas = [];
    cerchas.forEach(function (z, i) { if (i % 2 === 1) lamparas.push([(i % 4 === 1 ? -1 : 1) * 3.6, z], [(i % 4 === 1 ? 1 : -1) * 3.6, z]); });
    const ventanas = []; for (let k = 0; k < n; k++) ventanas.push([-TRAMO * k - 1.5, -TRAMO * k - 19.5]);
    const enVentana = (z) => ventanas.some(function (w) { return z <= w[0] && z >= w[1]; });

    // Suelo: carril claro, aceite y pozos de luz por vértice; franjas en ocre apagado (el oro es de los pickups).
    const hormigon = colorArte(0x45403a), carrilS2 = colorArte(0x625b52), aceite = colorArte(0x2c2926), pozo = colorArte(0x9a8466);
    obra.poner(sueloPasillo([-7.5, -6.6, -5.4, -3.6, -2.92, -2.88, -1.8, 0, 1.8, 2.88, 2.92, 3.6, 5.4, 6.6, 7.5], zIni, largo, PASO_C / 2), null, function (c, p) {
      const m = 0.5 + 0.35 * Math.sin(p.x * 1.7 + p.z * 0.61) * Math.sin(p.z * 0.37 - p.x * 0.9) + 0.15 * Math.sin(p.x * 0.5 - p.z * 1.3);
      c.copy(Math.abs(p.x) < 2.9 ? carrilS2 : hormigon).lerp(aceite, 0.85 * suave(0.55, 0.8, m));
      let l = 0;
      lamparas.forEach(function (q, i) { if (i % 2 === 0) l += Math.exp(-((p.x - q[0]) * (p.x - q[0]) + (p.z - q[1]) * (p.z - q[1])) / 6); });
      c.lerp(pozo, sat01(l) * 0.75); if (Math.abs(p.x) > 6.8) c.multiplyScalar(0.75);
    });
    const linea = pintarPlano(0x7d7466), franja = pintarPlano(0x52483c);
    for (const s of [-1, 1]) {
      obra.poner(new THREE.PlaneGeometry(0.12, largo), matPieza(s * 2.9, 0.012, zMedio, -Math.PI / 2, 0, 0), linea);
      for (let z = zIni - 0.5; z > zFin; z -= 1.5) {
        obra.cuadro([[s * 6.3, 0.014, z], [s * 7.5, 0.014, z - 0.9], [s * 7.5, 0.014, z - 1.45], [s * 6.3, 0.014, z - 0.55]], [0, 1, 0], franja);
      }
    }
    // Manchas de aceite (calcas que oscurecen por multiplicación, solo en alta) y huellas de luz de las lámparas.
    const manchas = crearObra();
    if (alta) {
      for (let z = zIni - 2; z > zFin + 2; z -= 2.2 + 1.6 * rnd()) {
        const x = (rnd() - 0.5) * 9.5, rr = 0.5 + rnd() * 1.1, giro = rnd() * 3, osc = 0.48 + 0.2 * rnd();
        manchas.poner(superficie(6, 2, function (u, v, p) {
          const a = u * Math.PI * 2, rad = rr * v * (1 + 0.28 * Math.sin(3 * a + giro) + 0.12 * Math.sin(7 * a + 2 * giro));
          p.set(x + Math.cos(a) * rad * 1.5, 0.016, z + Math.sin(a) * rad);
        }, [0, 1, 0]), null, function (c, p) {
          const a = Math.atan2(p.z - z, (p.x - x) / 1.5), d = Math.hypot((p.x - x) / 1.5, p.z - z) / (rr * (1 + 0.28 * Math.sin(3 * a + giro) + 0.12 * Math.sin(7 * a + 2 * giro)));
          c.setScalar(osc + (1 - osc) * suave(0.25, 1.0, d));
        });
      }
    }
    // Juntas de dilatación entre losas.
    for (let z = zIni - 1.4; z > zFin; z -= PASO_C / 2) obra.cuadro([[-6.3, 0.011, z], [6.3, 0.011, z], [6.3, 0.011, z - 0.05], [-6.3, 0.011, z - 0.05]], [0, 1, 0], pintarPlano(0x36322d));
    // Rejillas de desagüe fuera del carril, una por tramo.
    for (let k = 0; k < n; k++) {
      const z = -TRAMO * k - 5.5, x = k % 2 ? 4.5 : -4.5;
      obra.poner(new THREE.PlaneGeometry(1.2, 0.5), matPieza(x, 0.015, z, -Math.PI / 2, 0, 0), pintarPlano(0x262320));
      for (let i = 0; i < 6; i++) obra.poner(new THREE.PlaneGeometry(0.05, 0.44), matPieza(x - 0.5 + i * 0.2, 0.017, z, -Math.PI / 2, 0, 0), pintarPlano(0x5a544c));
    }
    // Paredes de acero; la derecha se abre en las ventanas de la cinta. Tableros perforados a la izquierda.
    const zocalo = colorArte(0x36342f), acero = colorArte(0x6c7a86), aceroAlto = colorArte(0x343c45);
    const pintarPared = function (c, p) {
      if (p.y < 1.1) c.copy(zocalo).lerp(acero, sat01(p.y / 1.1) * 0.3);
      else c.copy(acero).lerp(aceroAlto, sat01((p.y - 1.1) / (HP - 1.1)));
      c.multiplyScalar(0.75 + 0.25 * cerca(p.z));
    };
    const nzP = (a, b) => Math.max(1, Math.round((a - b) / (PASO_C / 2)));
    obra.poner(paredLateral(-1, A, zIni, zFin, [0, 1.1, 3.2, HP], nzP(zIni, zFin)), null, pintarPared);
    for (let z = zIni - 1.4; z > zFin; z -= PASO_C / 2) {
      obra.poner(new THREE.PlaneGeometry(0.06, HP - 1.1), matPieza(-7.49, 1.1 + (HP - 1.1) / 2, z, 0, Math.PI / 2, 0), pintarPlano(0x2c333a));
    }
    obra.poner(new THREE.PlaneGeometry(largo, 0.07), matPieza(-7.49, 3.2, zMedio, 0, Math.PI / 2, 0), pintarPlano(0x3a434c));
    const agujero = pintarPlano(0x1e1a16);
    for (let k = 0; k < n; k++) {
      const z = -TRAMO * k - 15.5;
      obra.poner(new THREE.BoxGeometry(0.05, 1.1, 2.1), matPieza(-7.47, 1.9, z), pintarArista(0x2a2420, 0x7a6a58, [0.3, 1, 0], 1));
      obra.poner(new THREE.PlaneGeometry(2, 1), matPieza(-7.44, 1.9, z, 0, Math.PI / 2, 0), pintarPlano(0x4a4038));
      for (let i = 0; i < 18; i++) obra.poner(new THREE.PlaneGeometry(0.04, 0.04), matPieza(-7.435, 1.65 + (i % 3) * 0.25, z - 0.75 + Math.floor(i / 3) * 0.3, 0, Math.PI / 2, 0), agujero);
    }
    {
      let z0 = zIni;
      const cortes = [];
      for (const w of ventanas) { cortes.push([z0, w[0], false]); cortes.push([w[0], w[1], true]); z0 = w[1]; }
      cortes.push([z0, zFin, false]);
      for (const t of cortes) {
        if (t[2]) {
          obra.poner(paredLateral(1, A, t[0], t[1], [0, 0.95], nzP(t[0], t[1])), null, pintarPared);
          obra.poner(paredLateral(1, A, t[0], t[1], [2.75, 3.4, HP], nzP(t[0], t[1])), null, pintarPared);
        } else {
          obra.poner(paredLateral(1, A, t[0], t[1], [0, 1.1, 3.2, HP], nzP(t[0], t[1])), null, pintarPared);
        }
      }
    }
    // Bahía de la cinta con carcasas de explorador a medio montar (sin lente), en la malla móvil.
    const reja = pintarArista(0x1c1a18, 0x6a625a, [-1, 0.5, 0], 1);
    for (const w of ventanas) {
      const zm = (w[0] + w[1]) / 2, L = w[0] - w[1];
      obra.poner(new THREE.PlaneGeometry(L + 2, 2.6), matPieza(10.2, 1.6, zm, 0, -Math.PI / 2, 0), pintarAltura(0x55443a, 0x7e6650, 0.3, 2.9));
      obra.poner(new THREE.PlaneGeometry(2.8, L + 2), matPieza(8.85, 2.78, zm, Math.PI / 2, 0, 0), pintarPlano(0x2a2420));
      obra.poner(new THREE.BoxGeometry(1.6, 0.3, L + 2), matPieza(8.9, 0.75, zm), pintarArista(0x1e1c1a, 0x5a524a, [0, 1, 0], 1));
      obra.poner(new THREE.BoxGeometry(0.1, 0.06, L + 2), matPieza(9.9, 2.62, zm), pintarPlano(0xc8905a));
      for (const y of [1.35, 2.4]) obra.poner(new THREE.BoxGeometry(0.05, 0.05, L), matPieza(7.54, y, zm), reja);
      for (let z = w[0] - 1.1; z > w[1]; z -= 2.2) obra.poner(new THREE.BoxGeometry(0.05, 1.8, 0.05), matPieza(7.54, 1.85, z), reja);
      halos.push({ p: [9.6, 2.4, zm - L / 4], color: 0xffa860, tam: 2.0, brillo: 0.18 });
      halos.push({ p: [9.6, 2.4, zm + L / 4], color: 0xffa860, tam: 2.0, brillo: 0.18 });
      // Carcasas a medio montar: concha abierta hacia el pasillo con costillas dentro, colgada de un gancho.
      const imp = colorArte(0x4e4844), cen = colorArte(0x6a665e), costillaC = pintarArista(0x24221f, 0x7a746a, [-1, 0.5, 0], 1);
      for (let z = w[0]; z > w[1] - 4.4; z -= 4.4) {
        cinta.poner(new THREE.SphereGeometry(0.4, 6, 3, Math.PI * 0.85, Math.PI * 1.3), matPieza(8.9, 1.5, z, 0, 0, 0, [1, 1.2, 1]), function (c, p, nn) {
          c.copy(imp).lerp(cen, suave(1.4, 1.85, p.y)).multiplyScalar(0.55 + 0.45 * Math.abs(nn.x));
        });
        cinta.poner(new THREE.TorusGeometry(0.38, 0.03, 3, 6, Math.PI * 1.3), matPieza(8.9, 1.45, z, Math.PI / 2, 0, Math.PI * 0.85), costillaC);
        cinta.poner(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 3, 1, true), matPieza(8.9, 2.48, z), pintarPlano(0x2a2622));
        cinta.poner(new THREE.TorusGeometry(0.42, 0.03, 3, 6, 4.6), matPieza(8.9, 1.98, z, Math.PI / 2, 0, 0), pintarArista(0x4e4a44, 0x9a948a, [0, 1, 0], 1));
      }
    }
    const pilastra = pintarArista(0x343b42, 0x7c8792, [0, 0, 1], 0.7);
    for (const z of cerchas) {
      for (const s of [-1, 1]) {
        if (s > 0 && enVentana(z)) {
          obra.poner(new THREE.BoxGeometry(0.4, HP - 2.75, 0.5), matPieza(s * 7.3, (HP + 2.75) / 2, z), pilastra);
          obra.poner(new THREE.BoxGeometry(0.4, 0.95, 0.5), matPieza(s * 7.3, 0.475, z), pilastra);
          obra.poner(new THREE.BoxGeometry(0.16, 1.8, 0.24), matPieza(s * 7.5, 1.85, z), pilastra);
        } else {
          obra.poner(new THREE.BoxGeometry(0.4, HP, 0.5), matPieza(s * 7.3, HP / 2, z), pilastra);
        }
      }
    }
    for (const s of [-1, 1]) {
      obra.poner(new THREE.BoxGeometry(0.7, 0.14, largo), matPieza(s * 7.15, 4.5, zMedio), pintarArista(0x2a2622, 0x6a5a48, [0, -1, 0], 0.8));
      obra.poner(new THREE.CylinderGeometry(0.12, 0.12, largo, 4, 1, true), matPieza(s * 7.28, 5.4, zMedio, Math.PI / 2, 0, 0), pintarArista(0x3a2e26, 0x8a6a48, [0, -1, 0], 0.8));
    }
    const tejaOsc = colorArte(0x241f1b), tejaLuz = colorArte(0x6e5c48);
    if (alta) {
      for (const s of [-1, 1]) {
        obra.poner(superficie(Math.round(largo / (PASO_C / 2)), 2, function (u, v, p) {
          p.set(s * (A - (A - XL) * v), HP + (HL - HP) * v, zIni - largo * u);
        }, [0, -1, 0]), null, function (c, p) {
          const k = sat01((A - Math.abs(p.x)) / (A - XL));
          c.copy(tejaOsc).lerp(tejaLuz, k * k).multiplyScalar(0.7 + 0.3 * cerca(p.z));
        });
      }
    }
    const cercha = pintarArista(0x1e1a17, 0x6a5240, [0, -1, 0.35], 0.9);
    const barra = function (x0, y0, x1, y1, z, g) {
      const L = Math.hypot(x1 - x0, y1 - y0);
      obra.poner(new THREE.BoxGeometry(L, g, g), matPieza((x0 + x1) / 2, (y0 + y1) / 2, z, 0, 0, Math.atan2(y1 - y0, x1 - x0)), cercha);
    };
    for (const z of cerchas) {
      barra(-A, HP, A, HP, z, 0.26);
      for (const s of [-1, 1]) {
        barra(s * A, HP, s * XL, HL, z, 0.22); barra(s * XL, HP, s * XL, HL, z, 0.14);
        barra(s * 5.1, HP, s * XL, HL, z, 0.1);
      }
      barra(-XL, HL, XL, HL, z, 0.2);
    }
    // Lámparas de sodio (las alternas, fundidas), banco de la escopeta y grúas de soldadura.
    lamparas.forEach(function (q, i) {
      const x = q[0], z = q[1], fundida = i % 2 === 1;
      obra.poner(new THREE.BoxGeometry(0.04, 1.2, 0.04), matPieza(x, HP - 0.6, z), pintarPlano(0x2a2420));
      obra.poner(new THREE.CylinderGeometry(0.14, 0.56, 0.42, 6, 1, true), matPieza(x, 5.15, z), pintarArista(0x2a2420, 0x6a5240, [0, 1, 0], 0.6));
      obra.poner(new THREE.CircleGeometry(0.54, 6), matPieza(x, 4.95, z, Math.PI / 2, 0, 0), fundida ? pintarPlano(0x6a4a30) : function (c, p) {
        c.setHex(0xfff0cc).lerp(colorArte(0xe09850), sat01(Math.hypot(p.x - x, p.z - z) / 0.54));
      });
      halos.push(fundida ? { p: [x, 4.9, z], color: 0xffb347, tam: 0.9, brillo: 0.2, pulso: 0.15 } : { p: [x, 4.9, z], color: 0xffb347, tam: 1.3, brillo: 0.7 });
      if (alta && !fundida) {
        // Cono de luz en dos capas, fundido arriba, abajo y hacia el contorno (sin bordes duros).
        for (const q of [[0.5, 1.7, 0.07, 8], [0.3, 1.0, 0.08, 6]]) {
          luz.poner(new THREE.CylinderGeometry(q[0], q[1], 4.6, q[3], 3, true), matPieza(x, 2.65, z), function (c, p, nn) {
            const cara = Math.pow(Math.max(0, nn.z), 1.5);
            c.setHex(0xffb347).multiplyScalar(q[2] * cara * suave(0.2, 1.6, p.y) * (1 - suave(4.3, 4.95, p.y)));
          });
        }
      }
      if (alta && !fundida) {
        luz.poner(new THREE.CircleGeometry(2.1, 10), matPieza(x, 0.02, z, -Math.PI / 2, 0, 0), function (c, p) {
          c.setHex(0xffb347).multiplyScalar(0.1 * (1 - suave(0.2, 2.1, Math.hypot(p.x - x, p.z - z))));
        });
      }
      if (fundida) {
        // Lámpara rota: cable suelto que cuelga y chispa intermitente.
        obra.poner(tubo([[x + 0.3, 5.0, z], [x + 0.45, 4.4, z + 0.1], [x + 0.5, 3.9, z + 0.25]], 0.025, 4, 3), null, pintarPlano(0x1a1614));
        halos.push({ p: [x + 0.5, 3.88, z + 0.25], color: 0xfff0d0, tam: 0.4, brillo: 0.35, pulso: 3.1 });
      }
    });
    obra.poner(new THREE.BoxGeometry(0.4, 0.06, 3.0), matPieza(-7.3, 0.95, 7.1), pintarArista(0x4a3a2c, 0x9a8064, [0, 1, 0], 1));
    for (const dz of [-1.3, 1.3]) obra.poner(new THREE.BoxGeometry(0.35, 0.92, 0.06), matPieza(-7.32, 0.46, 7.1 + dz), pintarPlano(0x2a2622));
    obra.poner(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 4), matPieza(-7.28, 1.02, 7.0, Math.PI / 2, 0, 0), pintarPlano(0x8a8478));
    obra.poner(new THREE.BoxGeometry(0.12, 0.1, 0.55), matPieza(-7.28, 1.02, 7.65), pintarPlano(0x7a3426));
    for (const dz of [-0.9, -0.62, 1.1]) obra.poner(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 6), matPieza(-7.3, 1.08, 7.1 + dz), pintarAltura(0x6a2a20, 0xa89a88, 0.98, 1.18));
    obra.poner(new THREE.PlaneGeometry(2.6, 1.0), matPieza(-7.47, 1.85, 7.1, 0, Math.PI / 2, 0), pintarPlano(0x5a4a3a));
    halos.push({ p: [-7.0, 1.9, 7.1], color: 0xffa860, tam: 1.6, brillo: 0.4 });
    const soldaduras = [];
    for (let k = 0; k < n; k++) {
      const z = -TRAMO * k - 9.0;
      soldaduras.push(z); obra.poner(new THREE.BoxGeometry(2.6, 0.18, 0.18), matPieza(-6.2, 4.4, z), cercha);
      obra.poner(new THREE.BoxGeometry(0.12, 0.6, 0.12), matPieza(-5.0, 4.05, z), cercha);
      obra.poner(new THREE.BoxGeometry(0.26, 0.24, 0.3), matPieza(-5.0, 3.68, z), pintarArista(0x2a2420, 0x9a7a54, [0, -1, 0.4], 1));
      halos.push({ p: [-5.0, 3.5, z], color: 0xfff0d0, tam: 0.9, brillo: 0.8, pulso: 2.3 });
    }

    // Puertas: persiana de lamas de valor medio-claro sin brillo propio; frontón con baliza.
    const puertas = [];
    const lama = colorArte(0x8e98a2), lamaLuz = colorArte(0xb2bac2), lamaOsc = colorArte(0x565e66);
    for (let k = 0; k < n; k++) {
      const z = -TRAMO * (k + 1), m = crearObra(), brillo = crearObra();
      // Persiana algo subida (luz del taller detrás), sucia, con chorretones, dos lamas abolladas y cajón del rodillo.
      for (let i = 0; i < 12; i++) {
        const y = 0.6 + i * 0.5, abollada = i === 3 || i === 8;
        m.poner(new THREE.PlaneGeometry(2 * A, 0.5, 10, 1), matPieza(0, y, z, abollada ? -0.16 : -0.1, 0, 0), function (c, p) {
          const t = (p.y - (y - 0.25)) / 0.5, chorro = Math.pow(Math.max(0, Math.sin(p.x * 1.9 + 2 * Math.sin(p.x * 0.7))), 6);
          c.copy(lamaOsc).lerp(lama, sat01(t * 1.6)).lerp(lamaLuz, sat01(t * 2 - 1));
          c.multiplyScalar((0.84 + 0.16 * sat01(1 - Math.abs(p.x) / A)) * (0.72 + 0.28 * sat01(p.y / 2.5)) * (1 - 0.2 * chorro * sat01((HP - p.y) / 3)));
          if (abollada) c.multiplyScalar(0.88);
          if (i === 0) c.multiplyScalar(0.8);
        });
      }
      m.poner(new THREE.BoxGeometry(2 * A, 0.5, 0.55), matPieza(0, HP - 0.2, z + 0.2), pintarArista(0x2a2724, 0x6a6258, [0, -0.6, 1], 0.9));
      m.poner(new THREE.BoxGeometry(1.0, 0.12, 0.1), matPieza(0, 0.42, z + 0.07), pintarArista(0x2a2622, 0x8a8070, [0, 1, 1], 1));
      // Luz cálida que se cuela por debajo: franja en el hueco y charco en el suelo (se apagan al abrirse).
      brillo.poner(new THREE.PlaneGeometry(2 * A, 0.35, 8, 1), matPieza(0, 0.175, z - 0.05), function (c, p) {
        c.setHex(0xffb347).multiplyScalar(0.32 * (1 - p.y / 0.4) * (1 - 0.6 * Math.pow(Math.abs(p.x) / A, 2)));
      });
      brillo.poner(new THREE.PlaneGeometry(2 * A, 1.8, 8, 2), matPieza(0, 0.02, z + 0.9, -Math.PI / 2, 0, 0), function (c, p) {
        c.setHex(0xffb347).multiplyScalar(0.22 * (1 - sat01((p.z - z) / 1.8)) * (1 - 0.6 * Math.pow(Math.abs(p.x) / A, 2)));
      });
      if (!alta) {                                 // baja: la luz del hueco, opaca y sin capa aditiva
        m.poner(new THREE.PlaneGeometry(2 * A, 0.35, 8, 1), matPieza(0, 0.175, z - 0.05), function (c, p) {
          c.setHex(0xd8a060).multiplyScalar((0.55 + 0.45 * (1 - p.y / 0.4)) * (1 - 0.5 * Math.pow(Math.abs(p.x) / A, 2)));
        });
      }
      const malla = m.malla(mats.arq); grupo.add(malla); if (alta) malla.add(brillo.malla(mats.aditivo));
      puertas.push({ z: z, malla: anclarPuerta(malla, z), cerrada: false });
      obra.cuadro([[-A, HP, z], [A, HP, z], [XL, HL, z], [-XL, HL, z]], [0, 0, 1], pintarAltura(0x34302a, 0x5a4e40, HP, HL));
      for (const s of [-1, 1]) obra.poner(new THREE.BoxGeometry(0.26, HP, 0.35), matPieza(s * (A - 0.6), HP / 2, z + 0.1), pintarArista(0x2e3236, 0x7a8590, [0, 0, 1], 0.8));
      obra.poner(new THREE.BoxGeometry(0.5, 0.3, 0.3), matPieza(0, HP + 0.35, z + 0.2), pintarPlano(0x2a2420));
      halos.push({ p: [0, HP + 0.55, z + 0.3], color: 0xffb347, tam: 1.4, brillo: 0.8, pulso: 0.9 });
    }
    // Columnas (chocan con el viajero y paran balas: sitiosColumnasPasillo): pilar de acero con placa de anclaje, dos
    // anillos de aviso en ocre apagado (el oro es de los pickups) y tornapuntas hasta el alero. También en baja.
    const aceroCol = pintarArista(0x343b42, 0x7c8792, [0, 0.3, 1], 0.8), placaS2 = pintarArista(0x2a2622, 0x6a5a48, [0, 1, 0], 1);
    const avisoS2 = pintarArista(0x5a4a32, 0x8a7450, [0, 0.3, 1], 0.8);
    for (const c of sitiosColumnasPasillo(n)) {
      const s = Math.sign(c.x);
      obra.poner(new THREE.CylinderGeometry(0.5, 0.56, 4.8, alta ? 10 : 8, 1, true), matPieza(c.x, 2.4, c.z), aceroCol);
      obra.poner(new THREE.BoxGeometry(1.3, 0.12, 1.3), matPieza(c.x, 0.06, c.z), placaS2);
      for (const y of [0.45, 0.9]) obra.poner(new THREE.CylinderGeometry(0.585, 0.59, 0.2, alta ? 10 : 8, 1, true), matPieza(c.x, y, c.z), avisoS2);
      obra.poner(new THREE.BoxGeometry(1.2, 0.16, 1.2), matPieza(c.x, 4.88, c.z), placaS2);
      obra.poner(tubo([[c.x, 4.9, c.z], [s * 7.2, 5.9, c.z]], 0.09, 1, 4), null, aceroCol);
    }
    grupo.add(obra.malla(mats.arq));
    const cintaMalla = cinta.malla(mats.arq);
    grupo.add(cintaMalla);
    const mm = manchas.malla(mats.velo);
    if (mm) { mm.renderOrder = 2; grupo.add(mm); }
    if (alta) grupo.add(luz.malla(mats.aditivo));
    const chispas = soldaduras.map(function (z) {
      return { n: 26, color: 0xffe6c0, alfa: 0, tam: 0.05, vel: -2.4, vol: { x0: -5.3, x1: -4.7, y0: 0.05, y1: 3.5, z0: z - 0.3, z1: z + 0.3 } };
    });
    return {
      grupo: grupo, puertas: puertas, halos: halos,
      particulas: [{ n: 230, color: 0xb8a890, alfa: 0.5, tam: 0.07, vel: -0.12, vol: { x0: -7.2, x1: 7.2, y0: 0, y1: 9, z0: zFin, z1: zIni } }].concat(chispas),
      animar: function (t) { cintaMalla.position.z = (t * 0.35) % 4.4; },
    };
  }

  // ---- S3 · Cabina del coloso: marcos de latón, techo bajo, consolas, cables y la ventana-ojo (lo más claro).
  function escenarioS3(d, mats, rnd, alta) {
    const n = d.oleadas.length, largo = TRAMO * n + 14, zIni = 12, zFin = zIni - largo;
    const obra = crearObra(), lejos = crearObra(), luz = crearObra(), halos = [], grupo = new THREE.Group();
    const A = 7.5, HP = 5.0, XT = 5.6, HT = 6.3, PASO_M = TRAMO / 5;   // pared, chaflán hasta (XT, HT) y techo
    const techoEn = (x) => (Math.abs(x) <= XT ? HT : HP + (HT - HP) * (A - Math.abs(x)) / (A - XT));
    const marcos = [];
    for (let z = TRAMO / 5 * 2; z > zFin + 1; z -= PASO_M) if (Math.abs(z % TRAMO) > 0.01 || z >= 0) marcos.push(z);
    const cerca = (z) => fraccionNave(z, 0, PASO_M);
    const haciaVentana = (z) => suave(zIni - 24, zFin, z);         // la luz de la ventana crece hacia el fondo
    // Suelo: rejilla, alfombra y reflejo cálido de la ventana.
    const rejilla = colorArte(0x866c56), alfombra = colorArte(0x6a4a3a), reflejo = colorArte(0xd09a6c);
    obra.poner(sueloPasillo([-7.5, -6.8, -4.0, -1.5, -1.1, 1.1, 1.5, 4.0, 6.8, 7.5], zIni, largo, alta ? PASO_M / 4 : PASO_M / 2), null, function (c, p) {
      const ax = Math.abs(p.x);
      c.copy(ax < 1.3 ? alfombra : rejilla);
      if (ax < 1.3) c.multiplyScalar(0.9 + 0.1 * Math.sign(Math.sin(p.z * 2.86)));
      c.multiplyScalar(1 - 0.35 * sat01((ax - 3.2) / 3.6));
      c.multiplyScalar((0.8 + 0.2 * cerca(p.z)) * (0.78 + 0.22 * haciaVentana(p.z)));
      c.lerp(reflejo, haciaVentana(p.z) * 0.5 * (1 - 0.5 * sat01(ax / 7.5)));
    });
    const juntaS3 = pintarPlano(0x2e2019);
    for (let z = zIni - 0.5; z > zFin; z -= 1.1) obra.cuadro([[-6.7, 0.01, z], [-1.4, 0.01, z], [-1.4, 0.01, z - 0.08], [-6.7, 0.01, z - 0.08]], [0, 1, 0], juntaS3);
    for (let z = zIni - 0.5; z > zFin; z -= 1.1) obra.cuadro([[1.4, 0.01, z], [6.7, 0.01, z], [6.7, 0.01, z - 0.08], [1.4, 0.01, z - 0.08]], [0, 1, 0], juntaS3);
    for (const x of [-1.35, 1.35]) obra.cuadro([[x - 0.06, 0.012, zIni], [x + 0.06, 0.012, zIni], [x + 0.06, 0.012, zFin], [x - 0.06, 0.012, zFin]], [0, 1, 0], pintarPlano(0x5e4432));
    // Paredes acolchadas, más cálidas hacia la ventana; costuras con filo de luz y listón en relieve.
    const frio = colorArte(0x4a4850), zocalo = colorArte(0x1e1a20), panel = colorArte(0x765846), panelAlto = colorArte(0x1e1610), calido = colorArte(0xa8704c);
    for (const s of [-1, 1]) {
      obra.poner(paredLateral(s, A, zIni, zFin, [0, 0.15, 0.55, 1.6, 3.0, HP], Math.round(largo / (PASO_M / 2))), null, function (c, p) {
        if (p.y < 0.15) c.copy(zocalo); else if (p.y < 1.6) c.copy(zocalo).lerp(panel, sat01((p.y - 0.15) / 0.4));
        else c.copy(panel).lerp(panelAlto, sat01((p.y - 1.8) / 1.8));
        c.multiplyScalar(0.74 + 0.26 * cerca(p.z)); c.lerp(frio, (1 - haciaVentana(p.z)) * 0.22 * sat01(p.y / 2));
        c.lerp(calido, haciaVentana(p.z) * 0.35 * sat01(p.y / 2));
      });
      const costura = pintarPlano(0x4a3628), filoC = pintarPlano(0x9a7458), xc = s * 7.49;
      for (let z = zIni - 0.55; z > zFin + 0.3; z -= 1.1) {
        obra.cuadro([[xc, 0.3, z - 0.015], [xc, 0.3, z + 0.015], [xc, 3.0, z + 0.015], [xc, 3.0, z - 0.015]], [-s, 0, 0], costura);
        obra.cuadro([[xc, 0.3, z + 0.02], [xc, 0.3, z + 0.04], [xc, 3.0, z + 0.04], [xc, 3.0, z + 0.02]], [-s, 0, 0], filoC);
      }
      obra.poner(new THREE.BoxGeometry(0.04, 0.08, largo), matPieza(s * 7.48, 1.6, (zIni + zFin) / 2), pintarArista(0x3a2a20, 0x9a6c48, [0, 1, 0]));
    }
    // Techo: chaflán oscuro, eje claro y tira de luz.
    const techoOsc = colorArte(0x16121a), techoMed = colorArte(0x5c4434);
    const xsT = [-A, -XT, -2.8, 0, 2.8, XT, A];
    obra.poner(superficie(xsT.length - 1, Math.round(largo / (PASO_M / 2)), function (u, v, p) {
      const x = xsT[Math.round(u * (xsT.length - 1))]; p.set(x, techoEn(x), zIni - largo * v);
    }, [0, -1, 0]), null, function (c, p) {
      c.copy(techoOsc).lerp(techoMed, Math.pow(1 - sat01(Math.abs(p.x) / A), 1.6)).multiplyScalar(0.75 + 0.25 * cerca(p.z));
      c.lerp(calido, haciaVentana(p.z) * 0.15);
    });
    obra.poner(superficie(1, 8, function (u, v, p) {
      p.set(-0.4 + 0.8 * u, HT - 0.02, zIni - (zIni - zFin - 1) * v);
    }, [0, -1, 0]), null, function (c, p) {
      c.setHex(0x7e5c44).lerp(colorArte(0xf0c090), haciaVentana(p.z) * 0.6);
    });
    const laton = pintarArista(0x5a4030, 0xb07a4c, [0, -1, -0.2], 1.0);
    const marco = function (z, grueso) {
      for (const s of [-1, 1]) {
        obra.poner(new THREE.BoxGeometry(0.4, HP, grueso), matPieza(s * 7.3, HP / 2, z), laton);
        const L = Math.hypot(A - XT, HT - HP);
        obra.poner(new THREE.BoxGeometry(L, 0.34, grueso), matPieza(s * (A + XT) / 2 - s * 0.15, (HP + HT) / 2 - 0.15, z, 0, 0, -s * Math.atan2(HT - HP, A - XT)), laton);
      }
      obra.poner(new THREE.BoxGeometry(2 * XT, 0.3, grueso), matPieza(0, HT - 0.15, z), laton);
    };
    marcos.forEach(function (z, i) { if (alta || i % 2 === 0) marco(z, 0.34); });   // baja: la mitad (relleno)
    // Consolas con pilotos brasa lentos, cables que cuelgan (> 3,6 m) y cilindro del plasma.
    for (let z = zIni - 2.5; z > zFin + 3; z -= 6.6) {
      for (const s of [-1, 1]) {
        if (Math.abs(z % TRAMO) < 2.5 && z < 0) continue;
        obra.poner(new THREE.BoxGeometry(0.38, 0.85, 1.7), matPieza(s * 7.31, 0.425, z), pintarArista(0x2a1f19, 0x6a4e3a, [-s, 0.6, 0.3], 1));
        obra.cuadro([[s * 7.12, 0.86, z + 0.8], [s * 7.12, 0.86, z - 0.8], [s * 7.5, 1.126, z - 0.8], [s * 7.5, 1.126, z + 0.8]], [-s, 1.4, 0], pintarPlano(0x4a3626));
        obra.cuadro([[s * 7.13, 0.875, z + 0.81], [s * 7.13, 0.875, z - 0.81], [s * 7.15, 0.89, z - 0.81], [s * 7.15, 0.89, z + 0.81]], [-s, 1.4, 0], pintarPlano(0xa87850));
        obra.poner(new THREE.PlaneGeometry(1.4, 0.7), matPieza(s * 7.48, 1.7, z, 0, -s * Math.PI / 2, 0), pintarPlano(0x1e1612));
        for (let i = 0; i < 3; i++) {
          const y = 1.88 - i * 0.14, l = i === 1 ? 0.75 : 1.1;
          obra.poner(new THREE.PlaneGeometry(l, 0.04), matPieza(s * 7.47, y, z - s * (0.1 + (1.1 - l) / 2), 0, -s * Math.PI / 2, 0), pintarPlano(0x8e6a48));
        }
        obra.poner(new THREE.PlaneGeometry(0.12, 0.12), matPieza(s * 7.47, 1.5, z + s * 0.5, 0, -s * Math.PI / 2, 0), pintarPlano(0xc08a5a));
        for (let i = 0; i < 3; i++) halos.push({ p: [s * 7.2, 0.97, z - 0.5 + i * 0.5], color: 0xe06b2d, tam: 0.26, brillo: 0.9, pulso: 0.3 + 0.7 * rnd() });
      }
    }
    for (let i = 0; i + 1 < marcos.length; i++) {
      for (const x of [-6.1, -4.7, 4.9, 6.2]) {
        if (rnd() < 0.7) continue;
        const z0 = marcos[i], z1 = marcos[i + 1], caida = 0.45 + rnd() * 0.6, xx = x + (rnd() - 0.5) * 0.4, yt = techoEn(xx), yb = yt - caida;
        // Catenaria de marco a marco (z monótona) con flecha corta (0,45–1,05 m: sin «V» ni «W» junto a la cámara), oscura y
        // desaturada; el rnd() del antiguo color se conserva.
        const ch = Math.cosh(1.2), pts = [];
        for (let j = 0; j <= 8; j++) pts.push([xx, yt - (yt - yb) * (1 - Math.cosh((j / 8 - 0.5) * 2.4) / ch) / (1 - 1 / ch), z0 + (z1 - z0) * j / 8]);
        rnd(); obra.poner(tubo(pts, 0.05, alta ? 16 : 6, alta ? 4 : 3), null, pintarArista(0x241812, 0x5a4030, null, 1));
      }
    }
    for (const y of [0.85, 2.45]) obra.poner(new THREE.CylinderGeometry(0.36, 0.36, 0.16, 8), matPieza(7.48, y, 7.0), pintarPlano(0x3a2c24));
    halos.push({ p: [7.45, 1.65, 7.0], color: 0x6ff2ff, tam: 0.7, brillo: 0.9, pulso: 0.5 });
    halos.push({ p: [7.45, 1.65, 7.0], color: 0x6ff2ff, tam: 2.2, brillo: 0.25 });
    if (alta) {
      luz.poner(new THREE.CylinderGeometry(0.33, 0.33, 1.45, 8, 1, true), matPieza(7.48, 1.65, 7.0), function (c, p, nn) {
        c.setHex(0x6ff2ff).multiplyScalar(0.08 + 0.1 * (1 - Math.abs(nn.z)));
      });
    }
    // Fondo: hueco en almendra con aro; fuera (sin niebla), cielo, sol, dunas, agujas y el asiento a contraluz.
    const zV = zFin, XO = 6.6, YO = 3.3;
    const mitad = (x) => 2.6 * Math.pow(Math.max(0, 1 - (x / XO) * (x / XO)), 0.75);
    const fondoPared = pintarAltura(0x3a2a22, 0x24190f, 0, HT);
    obra.poner(superficie(14, 1, function (u, v, p) {
      const x = -A + 2 * A * u, h = Math.abs(x) < XO ? mitad(x) : 0; p.set(x, (YO - h) * v, zV);
    }, [0, 0, 1]), null, fondoPared);
    obra.poner(superficie(14, 1, function (u, v, p) {
      const x = -A + 2 * A * u, h = Math.abs(x) < XO ? mitad(x) : 0; p.set(x, YO + h + (techoEn(x) - YO - h) * v, zV);
    }, [0, 0, 1]), null, fondoPared);
    const aro = [];
    for (let i = 0; i <= 28; i++) {
      const t = (i / 28) * Math.PI * 2, x = XO * Math.cos(t);
      aro.push([x, YO + Math.sign(Math.sin(t)) * mitad(x), zV + 0.12]);
    }
    obra.poner(tubo(aro, 0.3, 36, 4), null, pintarArista(0x4a3222, 0xc08a5a, [0, -0.4, 1], 1));
    const cieloAlto = colorArte(0xb4523e), cieloMed = colorArte(0xf8c080), cieloBajo = colorArte(0xffd29a), sol = colorArte(0xfff0d0);
    lejos.poner(superficie(16, 8, function (u, v, p) {
      const x = -XO + 2 * XO * u, h = mitad(x); p.set(x, YO - h + 2 * h * v, zV - 0.05);
    }, [0, 0, 1]), null, function (c, p) {
      const t = sat01((p.y - (YO - 2.6)) / 5.2);
      if (t > 0.5) c.copy(cieloMed).lerp(cieloAlto, (t - 0.5) * 2); else c.copy(cieloBajo).lerp(cieloMed, t * 2);
      const ds = Math.hypot(p.x - 1.9, p.y - (YO - 0.4));
      c.lerp(sol, Math.exp(-ds * ds / 0.6) * 0.9); c.multiplyScalar(1 - 0.15 * sat01(Math.abs(p.x) / XO));
    });
    const duna = (x) => YO - 1.5 + 0.3 * Math.sin(x * 0.9 + 0.5) + 0.14 * Math.sin(x * 2.3 + 1.1);
    lejos.poner(superficie(16, 1, function (u, v, p) {
      const x = -XO + 2 * XO * u, h = mitad(x), y0 = YO - h, y1 = Math.max(y0, Math.min(duna(x), YO + h));
      p.set(x, y0 + (y1 - y0) * v, zV - 0.03);
    }, [0, 0, 1]), null, pintarAltura(0x6a3828, 0xc47a56, YO - 2.5, YO - 1.4));
    for (const q of [[-4.1, 0.9], [-3.4, 0.5], [-1.2, 1.3], [-0.6, 0.6], [3.2, 1.0], [4.4, 0.7]]) {
      lejos.poner(new THREE.ConeGeometry(0.06 + q[1] * 0.04, q[1], 3, 1, true), matPieza(q[0], duna(q[0]) + q[1] / 2 - 0.05, zV - 0.02), pintarPlano(0x3a1c16));
    }
    halos.push({ p: [1.9, YO - 0.4, zV + 0.3], color: 0xff9a6c, tam: 2.2, brillo: 0.45, sinNiebla: true });
    // Asiento del piloto, fuera del eje (el centro de la ventana queda libre para los enemigos), a contraluz.
    const asientoBase = colorArte(0x3e2c22), asientoLuz = colorArte(0xe8a870), dirVentana = new THREE.Vector3(0, 0.3, -1).normalize();
    const asiento = function (c, p, nn) {
      const k = 1.3 * Math.max(0, nn.dot(dirVentana)) + 0.9 * Math.max(0, nn.y) + 0.8 * Math.pow(1 - Math.abs(nn.z), 3);
      c.copy(asientoBase).lerp(asientoLuz, sat01(k));
    };
    const zA = zV + 1.4, mA = matPieza(-2.4, 0, zA, 0, 0.4, 0);   // mira a la ventana: se ve el respaldo a contraluz
    const pieza = function (geo, x, y, z, rx) {
      lejos.poner(geo, new THREE.Matrix4().multiplyMatrices(mA, matPieza(x, y, z, rx || 0, 0, 0)), asiento);
    };
    // Silla de mando vista por detrás: pie con cruceta, asiento, respaldo curvo, cabecero separado y brazos.
    pieza(new THREE.CylinderGeometry(0.1, 0.14, 0.75, 6, 1, true), 0, 0.42, 0);
    for (const g of [0, Math.PI / 2]) lejos.poner(new THREE.BoxGeometry(1.1, 0.08, 0.14), new THREE.Matrix4().multiplyMatrices(mA, matPieza(0, 0.06, 0, 0, g + 0.4, 0)), asiento);
    lejos.poner(new THREE.CylinderGeometry(0.62, 0.58, 0.26, 10), new THREE.Matrix4().multiplyMatrices(mA, matPieza(0, 0.92, -0.05, 0, 0, 0, [1, 1, 0.9])), asiento);
    const respaldo = function (u, v, p) {
      const x = (2 * u - 1) * (0.56 + 0.1 * Math.sin(Math.PI * v * 0.8) - 0.14 * v) * (1 - 0.3 * Math.pow(v, 5) * Math.abs(2 * u - 1));
      return p.set(x, 1.06 + 1.55 * v, 0.3 + 0.25 * v + 0.35 * x * x);
    };
    lejos.poner(superficie(8, 5, respaldo, [0, 0, 1]), mA, asiento);
    // Ribete del respaldo: recoge la luz de la ventana y dibuja el contorno de la silla.
    const ribete = [], q = new THREE.Vector3();
    for (let i = 0; i <= 12; i++) {
      const k = i / 12, u = k < 0.35 ? 0 : k > 0.65 ? 1 : (k - 0.35) / 0.3, v = k < 0.35 ? k / 0.35 : k > 0.65 ? (1 - k) / 0.35 : 1;
      respaldo(u, v, q); ribete.push([q.x, q.y, q.z - 0.02]);
    }
    lejos.poner(tubo(ribete, 0.045, 16, 3), mA, pintarPlano(0xc8905e));
    lejos.poner(new THREE.SphereGeometry(0.3, 8, 5), new THREE.Matrix4().multiplyMatrices(mA, matPieza(0, 2.84, 0.6, 0.16, 0, 0, [1.25, 0.7, 0.55])), asiento);
    for (const s of [-1, 1]) {
      pieza(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 4, 1, true), s * 0.16, 2.66, 0.56, 0.16);
      lejos.poner(tubo([[s * 0.5, 1.02, -0.35], [s * 0.72, 1.38, -0.15], [s * 0.76, 1.45, 0.3], [s * 0.6, 1.5, 0.45]], 0.07, 6, 4), mA, asiento);
    }

    // Puertas: iris de latón con velo limpio (sin velo en baja) y costuras de pétalo solo fuera del ojo. Por detrás, el
    // ojo lleva un dorso opaco de una cara (mira a −z): la puerta trasera cerrada se ve como un iris cerrado, no como un
    // hueco, en alta y en baja; desde delante no se ve (se descarta la cara) y el velo queda como estaba.
    const puertas = [];
    const cx = 0, cy = 2.9, RX = 4.6, RY = 2.4, NA = 64, R0 = 1.0, GIRO = 0.5;
    // Del centro al contorno de la puerta (polígono convexo: paredes, suelo, techo y chaflanes): el primer lado que
    // corta el rayo. Cada lado es n·p = d con n hacia fuera.
    const ladosPuerta = [[1, 0, A], [-1, 0, A], [0, -1, 0], [0, 1, HT], [HT - HP, A - XT, (HT - HP) * A + (A - XT) * HP], [HP - HT, A - XT, (HT - HP) * A + (A - XT) * HP]];
    const bordePuerta = function (ca, sa) {
      let t = 12;
      for (const l of ladosPuerta) {
        const k = l[0] * ca + l[1] * sa;
        if (k > 1e-9) t = Math.min(t, (l[2] - l[0] * cx - l[1] * cy) / k);
      }
      return t;
    };
    const bordeOjo = (ca, sa) => 1 / Math.hypot(ca / RX, sa / RY);
    const veloClaro = colorArte(0xfff8f0), veloOsc = colorArte(0xf6ece0);
    const latonIn = colorArte(0x6a4a30), latonFuera = colorArte(0xa8764a), costuraIris = pintarPlano(0x3a2618), filoIris = pintarPlano(0xd8a070);
    for (let k = 0; k < n; k++) {
      const z = -TRAMO * (k + 1), m = crearObra(), hojas = crearObra();
      m.poner(superficie(NA, 2, function (u, v, p) {
        const a = u * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), re = Math.min(bordeOjo(ca, sa), bordePuerta(ca, sa));
        p.set(cx + ca * re * v, cy + sa * re * v, z);
      }, [0, 0, 1]), null, function (c, p) {
        const ca = p.x - cx, sa = p.y - cy, r = Math.hypot(ca, sa), re = r > 1e-6 ? bordeOjo(ca / r, sa / r) : 1;
        c.copy(veloClaro).lerp(veloOsc, sat01(r / re) * sat01(r / re));
      });
      hojas.poner(superficie(alta ? 96 : 48, 3, function (u, v, p) {
        const a = u * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), rb = bordePuerta(ca, sa), re = Math.min(bordeOjo(ca, sa), rb);
        const r = re + (rb - re) * v; p.set(cx + ca * r, cy + sa * r, z + 0.05);
      }, [0, 0, 1]), null, function (c, p) {
        const r = Math.hypot(p.x - cx, p.y - cy), a = Math.atan2(p.y - cy, p.x - cx);
        const f = (((a - GIRO * sat01((r - R0) / (bordePuerta(Math.cos(a), Math.sin(a)) - R0))) / (Math.PI / 4)) % 1 + 1) % 1;
        c.copy(latonIn).lerp(latonFuera, sat01((r - 2.4) / 4.5)).multiplyScalar(0.4 + 0.6 * f);
      });
      for (let i = 0; i < 8; i++) {
        const pts = [];
        for (let s = 0; s <= 8; s++) {
          const t = s / 8, a = i * Math.PI / 4 + GIRO * t, ca = Math.cos(a), sa = Math.sin(a);
          const r = R0 + (bordePuerta(ca, sa) - R0) * t;
          pts.push([cx + ca * r, cy + sa * r, r > bordeOjo(ca, sa) + 0.05]);
        }
        for (let s = 0; s < 8; s++) {
          const q0 = pts[s], q1 = pts[s + 1], dx = q1[0] - q0[0], dy = q1[1] - q0[1], L = Math.hypot(dx, dy) || 1, w = 0.035 + 0.035 * s / 8;
          if (!q0[2]) continue;
          const ox = -dy / L * w, oy = dx / L * w, lx = -dy / L, ly = dx / L;
          hojas.cuadro([[q0[0] - ox, q0[1] - oy, z + 0.07], [q1[0] - ox, q1[1] - oy, z + 0.07], [q1[0] + ox, q1[1] + oy, z + 0.07], [q0[0] + ox, q0[1] + oy, z + 0.07]], [0, 0, 1], costuraIris);
          const d0 = -w, d1 = d0 - 0.03;
          hojas.cuadro([[q0[0] + lx * d0, q0[1] + ly * d0, z + 0.07], [q1[0] + lx * d0, q1[1] + ly * d0, z + 0.07], [q1[0] + lx * d1, q1[1] + ly * d1, z + 0.07], [q0[0] + lx * d1, q0[1] + ly * d1, z + 0.07]], [0, 0, 1], filoIris);
        }
        const q = pts[7];
        hojas.poner(new THREE.CircleGeometry(0.13, 6), matPieza(q[0], q[1], z + 0.08), pintarPlano(0x3a2a1e));
        hojas.poner(new THREE.CircleGeometry(0.07, 6), matPieza(q[0] - 0.02, q[1] + 0.02, z + 0.09), pintarPlano(0xb88454));
      }
      // Aro de la pupila: enmarca el ojo y deja claro que las hojas giran a su alrededor.
      const pupila = [];
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), r = Math.min(bordeOjo(ca, sa), bordePuerta(ca, sa) - 0.15);
        pupila.push([cx + ca * r, cy + sa * r, z + 0.1]);
      }
      hojas.poner(tubo(pupila, 0.1, alta ? 40 : 24, 4), null, pintarArista(0x3a2618, 0xe0a870, [0, 0.8, 0.6], 1.2));
      let malla = hojas.malla(mats.arq);
      if (alta) {
        const v = m.malla(mats.velo); v.renderOrder = 5; v.add(malla); malla = v;
      }
      grupo.add(malla);
      anclarPuerta(malla, z);
      const dorso = crearObra();   // después de anclar: una sola cara, ya en coordenadas de la puerta (z local 0)
      dorso.poner(superficie(NA, 6, function (u, v, p) {
        const a = u * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), re = Math.min(bordeOjo(ca, sa), bordePuerta(ca, sa));
        p.set(cx + ca * re * v, cy + sa * re * v, -0.03);
      }, [0, 0, -1]), null, function (c, p) {
        const ca = p.x - cx, sa = p.y - cy, r = Math.hypot(ca, sa), re = r > 1e-6 ? bordeOjo(ca / r, sa / r) : 1;
        const f = (((Math.atan2(sa, ca) - GIRO * sat01(r / re)) / (Math.PI / 4)) % 1 + 1) % 1;   // pétalos que cierran el ojo
        c.copy(latonIn).multiplyScalar(0.45 + 0.4 * f + 0.25 * sat01(r / re));
      });
      malla.add(dorso.malla(mats.arq));
      puertas.push({ z: z, malla: malla, cerrada: false });
      marco(z, 0.6);
    }
    // Columnas (chocan con el viajero y paran balas: sitiosColumnasPasillo): fuste forrado de latón con zócalo oscuro,
    // collarín y capitel; un tirante las une al techo. También en baja.
    const latonCol = pintarArista(0x4a3426, 0xa8744a, [0, 0.25, 1], 0.9), zocaloCol = pintarPlano(0x1e1a20);
    for (const c of sitiosColumnasPasillo(n)) {
      obra.poner(new THREE.CylinderGeometry(0.5, 0.58, 5, alta ? 12 : 8, 1, true), matPieza(c.x, 2.5, c.z), latonCol);
      obra.poner(new THREE.CylinderGeometry(0.64, 0.66, 0.4, 8), matPieza(c.x, 0.2, c.z), zocaloCol);
      obra.poner(new THREE.CylinderGeometry(0.6, 0.6, 0.12, 8), matPieza(c.x, 1.6, c.z), laton);
      obra.poner(new THREE.CylinderGeometry(0.68, 0.52, 0.3, 8), matPieza(c.x, 4.9, c.z), laton);
      obra.poner(new THREE.CylinderGeometry(0.12, 0.12, techoEn(c.x) - 5, 6, 1, true), matPieza(c.x, (techoEn(c.x) + 5) / 2, c.z), zocaloCol);
    }
    grupo.add(obra.malla(mats.arq));
    const lm = lejos.malla(mats.lejos);
    lm.renderOrder = 1; grupo.add(lm); if (alta) grupo.add(luz.malla(mats.aditivo));
    return {
      grupo: grupo, puertas: puertas, halos: halos,
      particulas: [
        { n: 240, color: 0xff8a4c, alfa: 0, tam: 0.06, vel: 0.35, vol: { x0: -7.2, x1: 7.2, y0: 0, y1: HT, z0: zFin, z1: zIni } },
        { n: 40, color: 0xffb07a, alfa: 0.22, tam: 0.22, vel: 0.45, vol: { x0: -3.0, x1: -1.8, y0: 3.4, y1: 6.2, z0: zA - 0.8, z1: zA + 0.4 } },
      ],
    };
  }

  // ---- COLOSO · Arena: dunas, pilones rotos, agujas, titanes caídos, sol bajo apartado del Coloso.
  function escenarioArena(mats, rnd, alta) {
    const obra = crearObra(), lejos = crearObra(), grupo = new THREE.Group(), halos = [];
    const P = ARTE.COLOSO, solDir = new THREE.Vector3().fromArray(P.sol).normalize();
    const fondo = colorArte(P.fondo);
    // Anillos del suelo: densos en el radio jugable (las manchas son color de vértice). En baja, sin el borde lejano (> 82 m,
    // todo niebla) y con menos lados: el coste de SwiftShader crece con los triángulos.
    const anillos = alta ? [0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 21.5, 23, 25, 29, 33, 38, 44, 54, 66, 80, 98, 120]
      : [0, 4, 8, 12, 16, 20, 23, 26, 30, 36, 44, 54, 66, 82];
    const alturaDuna = function (r, t) {
      if (r < 21) return 0;
      const k = suave(21, 60, r) * (1 + 0.6 * Math.sin(2 * t + 0.4));
      return Math.max(0, k * (1.3 + 0.9 * Math.sin(3 * t + 0.7) + 0.7 * Math.sin(7 * t + r * 0.11 + 1.3) + 0.4 * Math.sin(r * 0.21))) + suave(60, 120, r) * 5;
    };
    const arenaBaja = colorArte(0x3e332c), arenaMed = colorArte(0x5c4d44), arenaCresta = colorArte(0x7a6454), arenaSol = colorArte(0xa07660);
    const removida = colorArte(0x8a6e5c), quemada = colorArte(0x2a211c);
    // Suelo: dentro del radio jugable, manchas de dos escalas (±28 %), arena removida más clara en un anillo alrededor del
    // Coloso, surcos de arrastre oscuros que salen de él y sombra hacia la cámara; dunas desde 23 m fundidas con el fondo (D6).
    const colorSuelo = function (c, p, nn) {
      const r = Math.sqrt(p.x * p.x + p.z * p.z);
      const onda = 0.5 + 0.5 * Math.sin(p.x * 0.55 + p.z * 0.23) * Math.sin(p.z * 0.41 - p.x * 0.17);
      c.copy(arenaBaja).lerp(arenaMed, r < 23 ? 0.7 : 0.35 + 0.65 * onda);
      if (r > 23) c.lerp(arenaCresta, sat01(p.y / 4));
      c.lerp(arenaSol, sat01((nn.x * solDir.x + nn.z * solDir.z) * 3) * 0.6);
      if (r < 23) {
        const mancha = Math.sin(p.x * 0.31 + 1.7) * Math.sin(p.z * 0.27 - 0.4) + 0.65 * Math.sin(p.x * 0.83 - p.z * 0.52 + 0.6) * Math.sin(p.z * 0.71 + p.x * 0.29);
        c.multiplyScalar((0.84 + 0.16 * sat01((14 - p.z) / 34)) * (1 + (alta ? 0.17 : 0.09) * mancha));
        c.lerp(arenaSol, 0.22 * sat01((p.x * solDir.x + p.z * solDir.z) / Math.max(1, Math.hypot(p.x, p.z))));
        const dc = Math.hypot(p.x, p.z - COLOSO_Z), ac = Math.atan2(p.x, p.z - COLOSO_Z);
        c.lerp(removida, 0.5 * suave(2.5, 4.5, dc) * (1 - suave(6, 8.5, dc)));
        c.lerp(quemada, 0.45 * suave(6, 9, dc) * (1 - suave(14, 22, dc)) * Math.pow(Math.max(0, Math.cos(ac * 5 + 0.4)), 6));
        c.multiplyScalar(1 - 0.2 * suave(9, 17, p.z));
      }
      c.lerp(fondo, suave(24, 46, r) * 0.9);
    };
    obra.poner(superficie(alta ? 40 : 28, anillos.length - 1, function (u, v, p) {
      const r = anillos[Math.round(v * (anillos.length - 1))], t = u * Math.PI * 2 + (r > 22 ? 0 : 0.04 * r);
      p.set(Math.cos(t) * r, alturaDuna(r, t), Math.sin(t) * r);
    }, [0, 1, 0]), null, colorSuelo);
    // Ondulaciones (pares cresta iluminada + valle en sombra, como relieve) y placas de chatarra medio enterradas.
    const cresta = colorArte(0x7a6454), valle = colorArte(0x2c241f), vertical = new THREE.Vector3(0, 1, 0);
    const viento = Math.atan2(solDir.x, -solDir.z);   // las ondas corren perpendiculares a la luz del sol
    for (let i = 0; i < (alta ? 26 : 0); i++) {
      const x0 = (rnd() - 0.5) * 30, z0 = 9.5 - rnd() * 30, L = 2.5 + rnd() * 3.5, w = 0.35 + rnd() * 0.35, g = viento + (rnd() - 0.5) * 0.3;
      if (Math.hypot(x0, z0) > 20) continue;
      const dx = Math.cos(g), dz = Math.sin(g);
      for (const q of [[cresta, 0, 0.5], [valle, 1.05, 0.55]]) {
        const pesos = []; let kp = 0;
        obra.poner(superficie(6, 2, function (u, v, p) {
          const s2 = (u - 0.5) * L, ww = (w * Math.sin(Math.PI * u) + 0.01) * (v - 0.5) + q[1] * w, onda = 0.12 * Math.sin(u * 5 + i);
          p.set(x0 + dx * s2 - dz * (ww + onda), 0.012, z0 + dz * s2 + dx * (ww + onda));
          pesos.push(v === 0.5 ? q[2] * Math.sin(Math.PI * u) : 0);
        }, [0, 1, 0]), null, function (c, p) {
          colorSuelo(c, p, vertical); c.lerp(q[0], pesos[kp++]);
        });
      }
    }
    for (let i = 0; i < (alta ? 10 : 5); i++) {
      const t = rnd() * Math.PI * 2, r = 8 + rnd() * 13;
      obra.poner(new THREE.BoxGeometry(1.2 + rnd() * 1.3, 0.08, 0.6 + rnd() * 0.6), matPieza(Math.cos(t) * r, 0.02, Math.sin(t) * r, (rnd() - 0.5) * 0.3, rnd() * 3, (rnd() - 0.5) * 0.3), pintarArista(0x2a221d, 0x8a6450, P.sol, 1.2));
    }
    // Chatarra y grietas de brasa fuera del radio jugable.
    for (let i = 0; i < (alta ? 18 : 0); i++) {
      const t = rnd() * Math.PI * 2, r = 24 + rnd() * 10, x = Math.cos(t) * r, z = Math.sin(t) * r, y = alturaDuna(r, t);
      obra.poner(new THREE.BoxGeometry(1 + rnd() * 2.5, 0.2, 0.5 + rnd() * 1.2), matPieza(x, y + 0.2, z, (rnd() - 0.5) * 0.9, rnd() * 3, (rnd() - 0.5) * 0.9), pintarArista(0x2a221d, 0x8a6450, P.sol, 1.2));
    }
    const brasa = colorArte(0x9a3c1c), brasaFria = colorArte(0x4a2418);
    for (let i = 0; i < 7; i++) {
      const sentido = i % 2 ? 1 : -1;
      let t = -Math.PI / 2 + (i - 3) * 0.42 + (rnd() - 0.5) * 0.1, r = 23.6 + rnd() * 2.5;
      for (let j = 0; j < 6; j++) {
        const t1 = t + sentido * (0.12 + rnd() * 0.08), r1 = Math.max(23.3, Math.min(30, r + (rnd() - 0.5) * 1.2));
        const a = [Math.cos(t) * r, Math.sin(t) * r], b = [Math.cos(t1) * r1, Math.sin(t1) * r1];
        const ancho = 0.32 * (j % 2 ? 0.65 : 1) * (1 - j / 9), nx = -(b[1] - a[1]), nz2 = b[0] - a[0], L = Math.hypot(nx, nz2);
        const ox = nx / L * ancho, oz = nz2 / L * ancho;
        const ya = alturaDuna(r, t) + 0.06, yb = alturaDuna(r1, t1) + 0.06;
        const jj = j;
        obra.cuadro([[a[0] - ox, ya, a[1] - oz], [a[0] + ox, ya, a[1] + oz], [b[0] + ox * 0.7, yb, b[1] + oz * 0.7], [b[0] - ox * 0.7, yb, b[1] - oz * 0.7]], [0, 1, 0],
          function (c) { c.copy(brasa).lerp(brasaFria, jj / 6); });
        r = r1; t = t1;
      }
    }
    // Pilones (torres de cable de acero, arista de óxido frío). En el radio jugable (r = 12) están las 8 columnas con las
    // que choca el viajero (sitiosColumnasArena, radio 1,1, sin altura: no se pueden saltar). Cada una es un pilón roto de
    // 2,4–3 m, muy por encima del salto (1,05 m), con las patas abiertas hasta el círculo de choque y su tramo caído: se
    // lee como obstáculo que hay que rodear. Es celosía (se ve a través), así que no promete cobertura: no paran balas.
    // Sigue sin ganarle en altura al Coloso (≈ 10 m). Los enteros (con travesaño, aisladores y cable) están fuera de la
    // arena, a r 30 y a ≥ 0,6 rad del eje cámara–Coloso.
    const hierro = pintarArista(0x2a201b, 0x6a4a3a, P.sol, 1.4), aislador = pintarArista(0x262c30, 0x7a8a8c, P.sol, 1.2);
    const eje = new THREE.Vector3(), arriba = new THREE.Vector3(0, 1, 0);
    const barra = function (m, a, b, r) {
      const va = new THREE.Vector3().fromArray(a), vb = new THREE.Vector3().fromArray(b), L = va.distanceTo(vb);
      eje.subVectors(vb, va).normalize();
      const local = new THREE.Matrix4().compose(va.add(vb).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(arriba, eje), new THREE.Vector3(1, 1, 1));
      obra.poner(new THREE.CylinderGeometry(r, r, L, 3, 1, true), new THREE.Matrix4().multiplyMatrices(m, local), hierro);
    };
    // abre: media anchura de la base (0,45 por defecto; las columnas de la arena la abren hasta el círculo de choque y se
    // inclinan menos). Mismas llamadas a rnd() en todos los casos: el decorado calibrado no se mueve.
    const pilon = function (x, y, z, H, roto, i, abre) {
      const P0 = abre || 0.45, inc = ((roto ? 0.1 : 0.04) + rnd() * 0.1) * (abre ? 0.35 : 1), dir = rnd() * Math.PI * 2;
      const m = matPieza(x, y - 0.3, z, Math.cos(dir) * inc, rnd() * 3, Math.sin(dir) * inc);
      const ancho = (yy) => P0 - (P0 - 0.15) * yy / 8, esquinas = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      esquinas.forEach(function (e, k) {
        barra(m, [e[0] * P0, 0, e[1] * P0], [e[0] * ancho(H), H, e[1] * ancho(H)], abre ? 0.09 : 0.07);
        if (roto && (alta || H > 1.2)) barra(m, [e[0] * ancho(H), H, e[1] * ancho(H)], [e[0] * (0.5 + 0.1 * ((i + k) % 3)), H + 0.12 + 0.16 * ((i * 3 + k) % 4), e[1] * 0.42], 0.05);   // astillas
      });
      const niveles = roto ? (H > 2.2 ? [0.12, 0.42, 0.72] : H > 1.2 ? [0.15, 0.7] : [0.45]) : alta ? [0.15, 0.5, 0.85] : [0.3, 0.8];
      for (let f = 0; f < 4; f++) {
        const c0 = esquinas[f], c1 = esquinas[(f + 1) % 4];
        const punto = (c, t) => { const yy = H * t, w = ancho(yy); return [c[0] * w, yy, c[1] * w]; };
        for (let n2 = 0; n2 < niveles.length; n2++) {
          barra(m, punto(c0, niveles[n2]), punto(c1, niveles[n2]), 0.04);
          if (alta && n2 + 1 < niveles.length) barra(m, punto(c0, niveles[n2]), punto(c1, niveles[n2 + 1]), 0.03);
        }
      }
      if (roto) {   // tramo caído: dos largueros y travesaños tumbados en la arena
        const caido = matPieza(x + 0.9, 0.12, z + 0.7, 0, rnd() * 3, 0.05);
        for (const zz of [-0.32, 0.32]) barra(caido, [-1.4, 0, zz], [1.4, 0, zz], 0.06);
        if (alta) for (const xx of [-0.9, 0.2, 1.2]) barra(caido, [xx, 0, -0.32], [xx + 0.25, 0, 0.32], 0.04);
        return;
      }
      const cruz = new THREE.Matrix4().multiplyMatrices(m, matPieza(0, H - 0.6, 0, 0, 0, (rnd() - 0.5) * 0.2));
      obra.poner(new THREE.BoxGeometry(2.6, 0.16, 0.16), cruz, hierro);
      for (const xx of [-1.1, 1.1]) obra.poner(new THREE.CylinderGeometry(0.09, 0.11, 0.42, 4), new THREE.Matrix4().multiplyMatrices(cruz, matPieza(xx, -0.29, 0)), aislador);
      const pie = new THREE.Vector3(1.1, H - 1.1, 0).applyMatrix4(m);
      obra.poner(tubo([[pie.x, pie.y, pie.z], [pie.x + 0.6, pie.y * 0.45, pie.z + 0.5], [pie.x + 1.4, y + 0.35, pie.z + 1.1], [pie.x + 1.8, y + 0.03, pie.z + 1.3]], 0.03, alta ? 8 : 4, 3), null, pintarPlano(0x2e221c));
    };
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8, x = Math.cos(a) * 12, z = Math.sin(a) * 12;
      pilon(x, 0, z, 2.4 + rnd() * 0.6, true, i, 0.74);   // una sola rnd() por pilón, como antes
    }
    // Basas de hormigón bajo los pilones del radio jugable: marcan el círculo con el que choca el viajero
    // (sitiosColumnasArena, radio 1,1); las patas del pilón nacen en su borde. Sin rnd().
    const basa = pintarArista(0x2e2621, 0x6a5648, P.sol, 1.2);
    for (const c of sitiosColumnasArena()) obra.poner(new THREE.CylinderGeometry(1.0, 1.12, 0.3, alta ? 12 : 8), matPieza(c.x, 0.12, c.z), basa);
    for (const q of alta ? [-0.95, 0.95, 2.3, -2.25] : [-0.95, 0.95]) {   // ángulo desde −z
      const t = Math.atan2(-Math.cos(q), Math.sin(q)), x = Math.sin(q) * 30, z = -Math.cos(q) * 30;
      pilon(x, alturaDuna(30, t), z, 6 + rnd() * 2.5, false, 0);
    }
    // Restos a escala humana junto a los pies del Coloso (|x| ≥ 7,1): bidones, una caja con flejes y una rueda.
    const resto = pintarArista(0x2e241e, 0x9a6a50, P.sol, 1.3), fleje = pintarPlano(0x1a1512);
    obra.poner(new THREE.CylinderGeometry(0.42, 0.42, 0.95, 8), matPieza(-7.6, 0.47, -12.4), resto);
    obra.poner(new THREE.CylinderGeometry(0.42, 0.42, 0.95, 8), matPieza(-8.6, 0.42, -13.3, 0, 0.6, Math.PI / 2), resto);
    obra.poner(new THREE.BoxGeometry(1.1, 1.0, 1.1), matPieza(8.1, 0.5, -12.8, 0, 0.5, 0), resto);
    for (const yy of [0.22, 0.78]) obra.poner(new THREE.BoxGeometry(1.14, 0.06, 1.14), matPieza(8.1, yy, -12.8, 0, 0.5, 0), fleje);
    obra.poner(new THREE.TorusGeometry(0.75, 0.09, 4, alta ? 14 : 10), matPieza(7.6, 0.74, -17.4, 0, 1.1, 0.15), resto);
    // Agujas y torres rotas (nunca detrás del Coloso) en racimos con horizonte abierto entre ellos; titanes caídos.
    const pintarAguja = pintarArista(0x2a1e1a, 0x5a3a2e, P.sol, 1.2), racimos = [-2.3, -0.5, 0.7, 2.4];
    for (let i = 0; i < (alta ? 30 : 12); i++) {   // baja: menos y más cerca (el suelo acaba en 82 m)
      let t = racimos[i % 4] + (rnd() - 0.5) * 0.5;
      if (Math.abs(Math.atan2(Math.sin(t + Math.PI / 2), Math.cos(t + Math.PI / 2))) < 0.3) t += 0.6;
      const r = 56 + rnd() * (alta ? 40 : 22), H = 8 + rnd() * rnd() * 26, base = 0.7 + rnd() * 1.4, torre = i % 5 < 2;
      const x = Math.cos(t) * r, z = Math.sin(t) * r, y0 = alturaDuna(r, t) - 1, inc = rnd() < 0.3 ? (rnd() - 0.5) * 0.5 : (rnd() - 0.5) * 0.1;
      const m = matPieza(x, y0, z, 0, rnd() * 3, inc);
      if (torre) {
        const h = H * 0.6;
        obra.poner(new THREE.CylinderGeometry(base * 0.45, base, h, 4, 1, true), new THREE.Matrix4().multiplyMatrices(m, matPieza(0, h / 2, 0)), pintarAguja);
        obra.poner(new THREE.BoxGeometry(base * 1.7, 0.4, base * 1.1), new THREE.Matrix4().multiplyMatrices(m, matPieza(base * 0.45, h - 0.15, 0, 0, 0, 0.7 + rnd() * 0.4)), pintarAguja);
        for (let j = 0, nj = 1 + Math.floor(rnd() * 2); j < nj; j++) obra.poner(new THREE.BoxGeometry(base * 3, 0.25, 0.25), new THREE.Matrix4().multiplyMatrices(m, matPieza(0, h * (0.35 + 0.3 * j), 0, 0, rnd() * 3, (rnd() - 0.5) * 0.3)), pintarAguja);
      } else {
        obra.poner(new THREE.ConeGeometry(base, H, 4, 1, true), new THREE.Matrix4().multiplyMatrices(m, matPieza(0, H / 2, 0)), pintarAguja);
        if (rnd() < 0.4) obra.poner(new THREE.BoxGeometry(base * 3, 0.3, 0.3), new THREE.Matrix4().multiplyMatrices(m, matPieza(0, H * (0.5 + rnd() * 0.3), 0, 0, rnd() * 3, (rnd() - 0.5) * 0.4)), pintarPlano(0x2a1e1a));
      }
    }
    // Titán enterrado (≈ 18 m, z −22 a −30, a ~35° del eje): yelmo inclinado con lamas, cuerno, cuenca con aro de latón y
    // brasa apagada, hombrera escalonada de tres lamas con la arista hacia el sol y costillas que asoman de la arena.
    const titan = pintarArista(0x2a221e, 0x8a5a44, P.sol, 1.2), canto = pintarArista(0x2e241f, 0xc08a66, P.sol, 1.7);
    const lamaT = function (pin, h) { return function (c, p, n) { pin(c, p, n); if (Math.floor((p.y + 20) / h) % 2) c.multiplyScalar(0.8); }; };
    const yelmo = matPieza(-21, -0.8, -24.5, 0.32, 0.6, 0.38), cy0 = new THREE.Vector3(-21, -0.8, -24.5);
    obra.poner(new THREE.SphereGeometry(4.4, alta ? 10 : 8, alta ? 6 : 5, 0, Math.PI * 2, 0, Math.PI * 0.6), yelmo, lamaT(titan, 1.1));
    obra.poner(cuerno([[-1.6, 3.4, -0.8], [-3.4, 4.9, -1.3], [-4.1, 7.0, -2.5], [-3.3, 8.8, -3.9]], 0.95, 0.08, alta ? 6 : 4, 5), yelmo, canto);
    obra.poner(cuerno([[1.6, 3.4, -0.8], [2.9, 4.5, -1.1], [3.3, 5.2, -1.4]], 0.85, 0.55, 2, 5), yelmo, canto);
    const dirC = new THREE.Vector3(0.52, 0.32, 0.79).normalize(), cuenca = cy0.clone().addScaledVector(dirC, 4.25);
    const mC = new THREE.Matrix4().lookAt(cuenca, cuenca.clone().sub(dirC), arriba).setPosition(cuenca);
    obra.poner(new THREE.TorusGeometry(1.05, 0.24, 4, alta ? 14 : 10), mC, pintarArista(0x4a3626, 0x8a6a4c, P.sol, 1.4));   // aro de latón #6a4e3a
    obra.poner(new THREE.CircleGeometry(0.85, 10), new THREE.Matrix4().multiplyMatrices(mC, matPieza(0, 0, -0.08)), function (c, p) {
      c.setHex(0x3a1a12).lerp(colorArte(0x7a2a14), 1 - sat01(p.distanceTo(cuenca) / 0.85));
    });
    halos.push({ p: cuenca.clone().addScaledVector(dirC, 0.3).toArray(), color: 0xe06b2d, tam: 1.6, brillo: 0.18 });
    for (let k = 0; k < 3; k++) {   // hombrera escalonada (como las del Coloso, a escala de titán)
      obra.poner(new THREE.SphereGeometry(5.2 - k * 0.7, alta ? 10 : 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.5), matPieza(-30.5 - k * 1.4, -0.6 + k * 0.9, -28 + k * 0.4, 0.1, 0.3, 0.42 + k * 0.14, [1, 0.72, 1.12]), canto);
    }
    for (let k = 0; k < (alta ? 4 : 3); k++) {   // costillas
      const x0 = -15.5 + k * 1.5, z0 = -24.5 - k * 0.8;
      obra.poner(cuerno([[x0, -0.6, z0], [x0 - 0.5, 2.6 - k * 0.3, z0 + 1.0], [x0 - 1.4, 3.4 - k * 0.4, z0 + 2.6]], 0.42, 0.1, alta ? 5 : 3, 4), null, canto);
    }
    const brazo = matPieza(-42, 5, -33, 0.15, 0, 0.55);
    obra.poner(new THREE.CylinderGeometry(1.0, 1.5, 13, 5, 1, true), brazo, titan);
    const palma = new THREE.Matrix4().multiplyMatrices(brazo, matPieza(0, 7.2, 0));
    obra.poner(new THREE.BoxGeometry(2.6, 1.6, 0.9), palma, titan);
    for (let f = 0; f < 4; f++) {
      const dedo = new THREE.Matrix4().multiplyMatrices(palma, matPieza(-0.95 + f * 0.62, 1.7 + (f === 1 || f === 2 ? 0.3 : 0), 0, 0, 0, (f - 1.5) * 0.12));
      obra.poner(new THREE.CylinderGeometry(0.22, 0.3, 2.2 + (f === 1 || f === 2 ? 0.6 : 0), 4, 1, true), dedo, titan);
    }
    for (const q of [[0, 9], [1.4, 11], [2.8, 10], [4.2, 8], [-1.6, 6]]) {
      obra.poner(new THREE.CylinderGeometry(0.7, 0.9, q[1], 4, 1, true), matPieza(50 + q[0], q[1] / 2 - 1, -52 + q[0] * 0.4, 0.05, 0, (q[0] - 1.5) * 0.08), titan);
    }
    obra.poner(new THREE.SphereGeometry(4, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.5), matPieza(52, -1.5, -51, 0, 0, 0, [1.4, 0.6, 1]), titan);
    // Cielo (alta): cieloArena(c, e) da el color a la elevación e: niebla hasta 7°, oscuro hacia el cenit (luma > 40).
    // Lo pinta pintarCielo con borrados por franjas (una cúpula costaba +0,4 de msTanda). Dos capas bajas de ceniza.
    const cenit1 = colorArte(0x8a5a52), cenit2 = colorArte(0x4a2e32);
    const cieloArena = function (c, e) { return c.copy(fondo).lerp(cenit1, suave(0.17, 0.42, e)).lerp(cenit2, suave(0.42, 0.7, e)); };
    if (alta) {
      for (const b of [[0.8, 0.9, 0.08, 0.05, 0xc89078], [-0.95, 1.1, 0.1, 0.05, 0x96625a]]) {   // az, ancho, el, alto, color
        const nube = colorArte(b[4]);
        lejos.poner(superficie(12, 2, function (u, v, p) {
          const a = b[0] + (u - 0.5) * b[1] - Math.PI / 2, e = b[2] + (v - 0.5) * 2 * b[3] * (1 + 0.3 * Math.sin(u * 9));
          p.set(Math.cos(a) * Math.cos(e) * 145, Math.sin(e) * 145, Math.sin(a) * Math.cos(e) * 145);
        }, function (p) { return [-p.x, -p.y, -p.z]; }), null, function (c, p) {
          const u = (Math.atan2(p.z, p.x) + Math.PI / 2 - b[0]) / b[1] + 0.5, e = Math.asin(p.y / 145);
          cieloArena(c, e).lerp(nube, 0.35 * (1 - sat01(Math.abs(e - b[2]) / b[3])) * Math.sin(Math.PI * sat01(u)));
        });
      }
    }
    const solPos = solDir.clone().multiplyScalar(140);
    const solM = new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), solPos, new THREE.Vector3(0, 1, 0)).setPosition(solPos);
    lejos.poner(new THREE.CircleGeometry(4.2, 16), solM, function (c, p) {
      c.setHex(0xffe0b8).lerp(colorArte(0xff9a6c), sat01(p.distanceTo(solPos) / 4.2));
    });
    halos.push({ p: solDir.clone().multiplyScalar(125).toArray(), color: 0xff8a5c, tam: 54, brillo: 0.55, sinNiebla: true });
    grupo.add(obra.malla(mats.arq));
    const lm = lejos.malla(mats.lejos);
    lm.renderOrder = 1; grupo.add(lm);
    return {
      grupo: grupo, puertas: [], halos: halos, cielo: alta ? cieloArena : null,
      particulas: [
        { n: 380, color: 0xcdb6a4, alfa: 0.4, tam: 0.1, vel: -0.3, vol: { radio: 30, y0: 0, y1: 12 } },
        { n: 160, color: 0xff8a4c, alfa: 0, tam: 0.07, vel: 0.5, vol: { radio: 30, y0: 0, y1: 12 } },
      ],
    };
  }

  // Materiales del escenario (en "compartidos"): arquitectura, lejos (sin niebla), aditivo, velo (multiplica) y escudo.
  function crearMatsArte() {
    return {
      arq: new THREE.MeshBasicMaterial({ vertexColors: true }),
      lejos: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, forceSinglePass: true, fog: false, transparent: true }),
      aditivo: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      velo: new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
        blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
      }),
      escudo: new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcColorFactor,
      }),
    };
  }

  // ---- enemigos de pasillo (Fase 3, biblia §1.6): formas fundidas con normales y color por vértice (albedo).
  // Frente hacia +z (el jugador avanza hacia −z y los grupos no giran); la torreta apunta con −x local. Todo fijo.
  // Cuerpo: un MeshStandard por enemigo (en baja, D2, Lambert ×1,15: sin especular, misma luma D1) con destello en
  // .emissive, flatShading y niebla parcial; ojo y escudo: materiales compartidos (lejos, escudo). ≤ 3 llamadas.
  const NIEBLA_ENEMIGO = 0.15;   // fracción de la niebla que reciben los cuerpos: la silueta aguanta a 34 m (D1)
  function nieblaParcial(sh) {
    sh.fragmentShader = sh.fragmentShader.replace("#include <fog_fragment>", [
      "#ifdef USE_FOG",
      "#ifdef FOG_EXP2",
      "float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );",
      "#else",
      "float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );",
      "#endif",
      "gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor * " + NIEBLA_ENEMIGO.toFixed(2) + " );",
      "#endif",
    ].join("\n"));
  }
  function crearMatEnemigo(baja) {
    const m = baja ? new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, color: new THREE.Color(1.15, 1.15, 1.15) }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05, flatShading: true });
    m.onBeforeCompile = nieblaParcial;
    return m;
  }

  // Casco por secciones a lo largo de z (cada sección: octógono achaflanado [z, semiancho, y abajo, y arriba, chaflán],
  // de atrás a delante), con caras planas y tapas. m: matriz opcional (para orientarlo).
  function casco(F, secciones, m, pintar) {
    const oct = function (s) {
      const z = s[0], w = s[1], b = s[2], t = s[3], h = s[4];
      return [[-w + h, b, z], [w - h, b, z], [w, b + h, z], [w, t - h, z], [w - h, t, z], [-w + h, t, z], [-w, t - h, z], [-w, b + h, z]];
    };
    const tr = function (q) {
      if (!m) return q;
      const p = new THREE.Vector3(q[0], q[1], q[2]).applyMatrix4(m);
      return [p.x, p.y, p.z];
    };
    const S = secciones.map(oct);
    for (let k = 0; k < S.length - 1; k++) {
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8; F.cara([S[k][i], S[k][j], S[k + 1][j], S[k + 1][i]].map(tr), pintar);
      }
    }
    F.cara(S[0].slice().reverse().map(tr), pintar); F.cara(S[S.length - 1].map(tr), pintar);
  }

  // Torno de caras planas (perfil [r, y] de abajo arriba, lados caras por vuelta, la cara 0 centrada en +z);
  // pintar(c, p, n, i, j) recibe la columna i y la fila j de la cara: paneles y costillas sin geometría extra.
  function torno(F, perfil, lados, m, pintar) {
    const v = new THREE.Vector3();
    const pt = function (j, i) {
      const a = (i - 0.5) * 2 * Math.PI / lados;
      v.set(Math.sin(a) * perfil[j][0], perfil[j][1], Math.cos(a) * perfil[j][0]); if (m) v.applyMatrix4(m);
      return [v.x, v.y, v.z];
    };
    for (let j = 0; j < perfil.length - 1; j++) {
      for (let i = 0; i < lados; i++) {
        const q = [pt(j, i), pt(j, i + 1), pt(j + 1, i + 1), pt(j + 1, i)];
        F.cara(perfil[j][0] < 1e-4 ? q.slice(1) : perfil[j + 1][0] < 1e-4 ? [q[0], q[1], q[2]] : q, function (c, p, n) { pintar(c, p, n, i, j); });
      }
    }
  }

  // Tubo afilado (radio r0 → r1) por una curva. div: divisiones de la tabla de longitudes (por defecto 8 por segmento).
  function cuerno(puntos, r0, r1, segs, lados, div) {
    const curva = new THREE.CatmullRomCurve3(puntos.map(function (q) { return new THREE.Vector3(q[0], q[1], q[2]); }));
    curva.arcLengthDivisions = div || Math.min(200, 8 * segs);
    const g = new THREE.TubeGeometry(curva, segs, 1, lados, false);
    const pos = g.attributes.position, nor = g.attributes.normal, q = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      curva.getPointAt(i / segs, q); const r = r0 + (r1 - r0) * (i / segs);
      for (let j = 0; j <= lados; j++) {
        const k = i * (lados + 1) + j;
        pos.setXYZ(k, q.x + nor.getX(k) * r, q.y + nor.getY(k) * r, q.z + nor.getZ(k) * r);
      }
    }
    return g;
  }

  // Pintor de cuerpo: base oscura abajo → media arriba, filo claro en las caras que miran arriba-delante.
  function pintarCuerpo(hexBajo, hexAlto, hexFilo, y0, y1, filo) {
    const a = colorArte(hexBajo), b = colorArte(hexAlto), f = colorArte(hexFilo), d = new THREE.Vector3(0, 0.75, 0.66);
    return function (c, p, n) {
      c.copy(a).lerp(b, sat01((p.y - y0) / (y1 - y0)));
      c.lerp(f, sat01((n.dot(d) - 0.55) * 2.2) * (filo === undefined ? 0.6 : filo));
    };
  }
  // Ojo: núcleo blanco cálido en el centro, iris rojo brasa hacia el borde (k de 0 en el centro a 1 en el borde).
  function pintarOjo(fk) {
    const nucleo = colorArte(0xfff0d0), iris = colorArte(0xff4a2a), borde = colorArte(0x8a1a0e);
    return function (c, p, n) {
      const k = fk(p, n);
      if (k < 0.5) c.copy(nucleo).lerp(iris, sat01(k / 0.5) * sat01(k / 0.5));
      else c.copy(iris).lerp(borde, sat01((k - 0.5) / 0.5));
    };
  }

  const GIRO_Z = matPieza(0, 0, 0, Math.PI / 2, 0, 0);   // eje del torno (y) → +z
  const enZ = function (x, y, z) { return matPieza(x, y, z, Math.PI / 2, 0, 0); };

  function formaExplorador() {
    const cu = crearForma(), ro = crearForma(), oj = crearForma();
    const placa = pintarCuerpo(0x5c534c, 0x92887c, 0xbcb2a2, -0.75, 0.4);
    const costilla = pintarCuerpo(0x847a6e, 0xb2a89a, 0xd8d0c2, -0.75, 0.4, 0.5);
    const cobre = pintarCuerpo(0x5a3826, 0x94643f, 0xc08a60, 0.3, 0.42, 0.5);
    const tapa = pintarCuerpo(0x8a8278, 0xb9b2a6, 0xd8d0c4, 0.42, 0.63, 0.6);
    // Farol en gota: 8 caras (la 0 al frente, con la lente), placas oscuras y costillas claras, cuello de cobre y tapa.
    torno(cu, [[0, -0.8], [0.29, -0.42], [0.43, -0.13], [0.47, 0.04], [0.41, 0.2], [0.27, 0.33], [0.2, 0.4],
      [0.33, 0.45], [0.34, 0.54], [0, 0.63]], 8, null, function (c, p, n, i, j) {
      if (j >= 6) tapa(c, p, n); else if (j === 5) cobre(c, p, n); else (i % 2 ? costilla : placa)(c, p, n);
    });
    // Bisel de cobre de la lente.
    torno(cu, [[0.12, -0.02], [0.19, 0.0], [0.15, 0.07]], 8, enZ(0, 0.0, 0.41), function (c, p, n) { cobre(c, p, n); });
    // Asas laterales que suben (anchura de silueta) y dos zarcillos colgantes.
    const asa = pintarCuerpo(0x4a443e, 0x857c70, 0xb0a698, -0.2, 0.6, 0.6);
    const zarcillo = pintarCuerpo(0x4a3628, 0x7a5840, 0x9a785c, -1.7, -0.6, 0.4);
    [-1, 1].forEach(function (s) {
      cu.poner(cuerno([[s * 0.4, 0.1, -0.04], [s * 0.66, 0.22, -0.06], [s * 0.76, 0.46, -0.04], [s * 0.7, 0.64, 0.0]], 0.065, 0.02, 3, 3), null, asa);
      cu.poner(cuerno([[s * 0.1, -0.62, 0], [s * 0.25, -0.98, 0.08], [s * 0.2, -1.32, -0.04], [s * 0.32, -1.62, 0.04]], 0.05, 0.012, 3, 3), null, zarcillo);
    });
    // Rotor (pieza animada): aro de sección triangular, buje sobre la tapa y tres palas inclinadas.
    const rotor = pintarCuerpo(0x5a544c, 0x8a8276, 0xc0b8aa, 0.7, 0.86, 0.7);
    torno(ro, [[0.6, 0.76], [0.68, 0.78], [0.62, 0.82], [0.6, 0.76]], 10, null, function (c, p, n) { rotor(c, p, n); });
    torno(ro, [[0, 0.6], [0.11, 0.72], [0.1, 0.8], [0, 0.83]], 6, null, function (c, p, n) { rotor(c, p, n); });
    for (let k = 0; k < 3; k++) {
      const a = k * 2 * Math.PI / 3;
      const m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationX(0.35)).setPosition(Math.cos(a) * 0.36, 0.79, -Math.sin(a) * 0.36);
      const q = [[-0.26, 0, -0.05], [0.26, 0, -0.05], [0.26, 0, 0.05], [-0.26, 0, 0.05]].map(function (p) { const w = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(m); return [w.x, w.y, w.z]; });
      ro.cara(q.slice().reverse(), rotor);   // pala de dos caras (se ve desde arriba y desde abajo)
      ro.cara(q, rotor);
    }
    // Lente: cúpula baja con núcleo blanco.
    torno(oj, [[0.14, 0.0], [0.09, 0.05], [0, 0.065]], 8, enZ(0, 0.0, 0.42), pintarOjo(function (p) { return Math.hypot(p.x, p.y) / 0.14; }));
    return { cuerpo: cu.geometria(), pieza: ro.geometria(), ojo: oj.geometria() };
  }

  function formaAsalto() {
    const cu = crearForma(), oj = crearForma();
    const casc = pintarCuerpo(0x463c34, 0x6a5e52, 0x9a8a78, -0.42, 0.34);   // D1: vientre menos negro (p10), mismo lomo (silueta)
    const cobre = colorArte(0xa06a46);
    // Cuña de yunque: alta y ancha detrás, baja y afilada delante (proa a +z). Chaflanes con ribete cobre.
    casco(cu, [
      [-0.78, 0.6, -0.34, 0.16, 0.12], [-0.45, 0.76, -0.42, 0.32, 0.15], [0.05, 0.8, -0.42, 0.34, 0.15],
      [0.45, 0.68, -0.38, 0.04, 0.12], [0.86, 0.42, -0.31, -0.17, 0.06], [1.04, 0.12, -0.28, -0.22, 0.025],
    ], null, function (c, p, n) {
      casc(c, p, n); if (Math.abs(n.x) > 0.3 && Math.abs(n.y) > 0.3) c.lerp(cobre, 0.8);
    });
    // Cuernos hacia atrás y arriba, y dos púas dorsales.
    const cuernoP = pintarCuerpo(0x3a2e24, 0x7a6250, 0xb08a68, 0.1, 0.8, 0.6);
    [-1, 1].forEach(function (s) {
      cu.poner(cuerno([[s * 0.42, 0.22, -0.25], [s * 0.66, 0.5, -0.6], [s * 0.8, 0.76, -1.04]], 0.14, 0.015, 4, 4), null, cuernoP);
    });
    [-0.5, -0.12].forEach(function (z, k) {
      cu.poner(new THREE.ConeGeometry(0.07, 0.22 - k * 0.04, 4), matPieza(0, 0.4 - k * 0.01, z, -0.35, Math.PI / 4, 0), cuernoP);
    });
    // Vainas laterales (propulsores) y colmillos bajo la proa.
    const vaina = pintarCuerpo(0x38322c, 0x625a50, 0x8a8076, -0.35, 0.05, 0.5);
    [-1, 1].forEach(function (s) {
      torno(cu, [[0.15, -0.43], [0.19, -0.2], [0.13, 0.43]], 6, matPieza(s * 0.86, -0.16, -0.12, Math.PI / 2, 0, 0), function (c, p, n) { vaina(c, p, n); });
      cu.poner(new THREE.ConeGeometry(0.07, 0.3, 4), matPieza(s * 0.28, -0.46, 0.66, Math.PI, 0, 0), vaina);
    });
    // Ranura del visor: marco oscuro en la pendiente (cuerpo) y la visera brillante, algo más vertical (ojo).
    cu.poner(new THREE.BoxGeometry(1.0, 0.2, 0.06), matPieza(0, 0.2, 0.255, -0.75, 0, 0), function (c) { c.setHex(0x221a14); });
    oj.poner(new THREE.PlaneGeometry(0.86, 0.13, 8, 1), matPieza(0, 0.222, 0.28, -0.62, 0, 0), pintarOjo(function (p) { return sat01((Math.abs(p.x) - 0.26) / 0.17); }));
    // Toberas traseras con brasa.
    [-1, 1].forEach(function (s) {
      torno(cu, [[0.12, -0.08], [0.11, 0.08]], 6, matPieza(s * 0.3, -0.06, -0.86, -Math.PI / 2, 0, 0), function (c, p, n) { vaina(c, p, n); });
      oj.poner(new THREE.CircleGeometry(0.09, 6), matPieza(s * 0.3, -0.06, -0.935, 0, Math.PI, 0), function (c) { c.setHex(0xe06b2d); });
    });
    return { cuerpo: cu.geometria(), ojo: oj.geometria() };
  }

  function formaTorreta() {
    const ca = crearForma(), ba = crearForma(), oj = crearForma();
    // Base fija (pieza contrarrotada): zócalo hexagonal, banda de franjas óxido/pálido, poste y cojinete.
    const zocalo = pintarCuerpo(0x38322e, 0x5a534c, 0x8a8276, -1.6, -1.4, 0.5);
    const palido = colorArte(0xa89c88), oxido = colorArte(0x7a3426);
    const anillo = function (r0, r1, y0, y1, lados, pintar, franjas) {
      const div = franjas || 1;
      for (let i = 0; i < lados; i++) {
        const a0 = (i / lados) * Math.PI * 2, a1 = ((i + 1) / lados) * Math.PI * 2;
        const P0 = [Math.cos(a0), Math.sin(a0)], P1 = [Math.cos(a1), Math.sin(a1)];
        for (let k = 0; k < div; k++) {
          const t0 = k / div, t1 = (k + 1) / div;
          const pa = [P0[0] + (P1[0] - P0[0]) * t0, P0[1] + (P1[1] - P0[1]) * t0], pb = [P0[0] + (P1[0] - P0[0]) * t1, P0[1] + (P1[1] - P0[1]) * t1];
          const col = franjas ? ((i * div + k) % 2 ? palido : oxido) : null;
          ba.cara([[pa[0] * r0, y0, pa[1] * r0], [pa[0] * r1, y1, pa[1] * r1], [pb[0] * r1, y1, pb[1] * r1], [pb[0] * r0, y0, pb[1] * r0]],
            col ? function (c) { c.copy(col); } : pintar);
        }
      }
    };
    const tapaHex = function (r, y, lados, pintar) {
      const q = [];
      for (let i = lados - 1; i >= 0; i--) { const a = (i / lados) * Math.PI * 2; q.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
      ba.cara(q, pintar);
    };
    anillo(0.78, 0.72, -1.6, -1.44, 6, zocalo); tapaHex(0.72, -1.44, 6, zocalo);
    anillo(0.62, 0.56, -1.44, -1.22, 6, zocalo, 4); tapaHex(0.56, -1.22, 6, zocalo);
    const poste = pintarCuerpo(0x3c3530, 0x6a6258, 0x9a9286, -1.2, -0.3, 0.5);
    torno(ba, [[0.17, -1.22], [0.13, -0.42], [0.34, -0.4], [0.36, -0.32], [0, -0.31]], 6, null, function (c, p, n) { poste(c, p, n); });
    // Cabeza (en el grupo, gira con él): carcasa por secciones con la boca hacia −x, dos cañones, mejillas y cresta.
    const cab = pintarCuerpo(0x50463e, 0x8c8072, 0xbcb09c, -0.28, 0.38);
    const parche = colorArte(0x6e3022);
    const giro = matPieza(0, 0, 0, 0, -Math.PI / 2, 0);   // +z del casco → −x local
    casco(ca, [[-0.58, 0.36, -0.2, 0.24, 0.1], [-0.22, 0.48, -0.28, 0.38, 0.14], [0.22, 0.46, -0.26, 0.34, 0.14], [0.52, 0.34, -0.18, 0.18, 0.1]], giro,
      function (c, p, n) {
        cab(c, p, n);
        if (Math.abs(n.y) < 0.4 && p.x > -0.1 && p.x < 0.25 && p.y > -0.05) c.lerp(parche, 0.85);   // parche de óxido en los flancos
      });
    const canon = pintarCuerpo(0x2c2622, 0x524a42, 0x948a7e, -0.12, 0.08, 0.6);
    const freno = pintarCuerpo(0x6a6258, 0xa89c8a, 0xd0c4b0, -0.15, 0.1, 0.5);
    const mejilla = pintarCuerpo(0x3e3228, 0x725e4e, 0xa48a76, -0.25, 0.3, 0.6);
    [-1, 1].forEach(function (s) {
      // Cañón con freno de boca claro y ánima oscura: de frente se lee como dos bocas.
      torno(ca, [[0.09, 0], [0.08, 0.82], [0.14, 0.84], [0.15, 1.02], [0.075, 1.03], [0.06, 0.96], [0, 0.96]], 6,
        matPieza(-0.5, -0.02, s * 0.19, 0, 0, Math.PI / 2), function (c, p, n, i, j) {
          if (j >= 5) c.setHex(0x0c0a09); else (j >= 2 ? freno : canon)(c, p, n);
        });
      // Placa de mejilla que barre hacia atrás.
      casco(ca, [[-0.5, 0.03, -0.16, 0.2, 0.01], [-0.05, 0.035, -0.26, 0.34, 0.012], [0.32, 0.03, -0.14, 0.16, 0.01]],
        giro.clone().multiply(new THREE.Matrix4().makeTranslation(s * 0.5, 0, 0)), mejilla);
    });
    // Cresta dorsal (aleta) a lo largo de x.
    casco(ca, [[-0.4, 0.035, 0.36, 0.42, 0.01], [-0.1, 0.035, 0.36, 0.64, 0.01], [0.3, 0.035, 0.32, 0.5, 0.01], [0.5, 0.03, 0.24, 0.28, 0.01]], giro,
      pintarCuerpo(0x5a524a, 0x8a8276, 0xb8ae9e, 0.3, 0.6, 0.5));
    // Sensor cíclope entre los cañones, mirando a −x.
    torno(oj, [[0.13, 0.0], [0.085, 0.055], [0, 0.07]], 8, matPieza(-0.51, 0.12, 0, 0, 0, Math.PI / 2), pintarOjo(function (p) { return 0.5 * Math.hypot(p.z, p.y - 0.12) / 0.13; }));
    // La cabeza y su sensor, a escala 1,3: masa legible en móvil sobre la base estrecha.
    return { cuerpo: ca.geometria().scale(1.3, 1.3, 1.3), pieza: ba.geometria(), ojo: oj.geometria().scale(1.3, 1.3, 1.3) };
  }

  function formaElite() {
    const cu = crearForma(), oj = crearForma(), es = crearForma();
    const panel = pintarCuerpo(0x2c221c, 0x6e5a4c, 0x9a8474, -0.5, 0.95);
    const costilla = pintarCuerpo(0x6a3a28, 0xa45c40, 0xc88466, -0.5, 0.95, 0.5);
    // Campana de 12 caras (la 0 al frente, ranura): paneles oscuros, costillas, cinturón y labio de óxido, vientre oscuro.
    torno(cu, [[0, -0.41], [0.4, -0.43], [0.72, -0.5], [1.0, -0.54], [1.06, -0.44], [0.92, -0.22], [0.73, 0.12], [0.77, 0.15],
      [0.72, 0.22], [0.6, 0.45], [0.52, 0.7], [0.4, 0.88], [0.22, 0.98], [0, 1.0]], 12, null, function (c, p, n, i, j) {
      if (j <= 2) { panel(c, p, n); c.multiplyScalar(0.45); }
      else if (j === 3 || j === 6 || j === 7) costilla(c, p, n);
      else if (i === 2 || i === 4 || i === 8 || i === 10) costilla(c, p, n); else panel(c, p, n);
    });
    // Cresta: aleta desde la frente hacia atrás.
    casco(cu, [[-0.72, 0.03, 0.7, 0.9, 0.01], [-0.4, 0.05, 0.85, 1.42, 0.02], [-0.05, 0.05, 0.95, 1.5, 0.02], [0.3, 0.04, 0.9, 1.22, 0.015], [0.48, 0.02, 0.8, 0.86, 0.008]], null,
      pintarCuerpo(0x4a3428, 0x8a6a56, 0xb89a84, 0.9, 1.5, 0.6));
    // Pinzas: hombro, brazo y dos mandíbulas que apuntan hacia delante.
    const pinza = pintarCuerpo(0x26221e, 0x5a544c, 0x9a9286, -0.5, 0.3, 0.6);
    [-1, 1].forEach(function (s) {
      torno(cu, [[0.2, -0.17], [0.23, -0.1], [0.23, 0.1], [0.18, 0.17]], 6, matPieza(s * 0.88, 0.05, 0.05, 0, 0, Math.PI / 2), function (c, p, n) { pinza(c, p, n); });
      cu.poner(cuerno([[s * 0.95, 0.04, 0.05], [s * 1.22, -0.08, 0.42], [s * 1.16, -0.14, 0.82]], 0.14, 0.1, 5, 5), null, pinza);
      cu.poner(cuerno([[s * 1.16, -0.12, 0.8], [s * 1.12, 0.1, 1.08], [s * 0.94, 0.06, 1.3]], 0.1, 0.012, 5, 4), null, pinza);
      cu.poner(cuerno([[s * 1.16, -0.18, 0.8], [s * 1.1, -0.38, 1.04], [s * 0.94, -0.3, 1.26]], 0.09, 0.012, 5, 4), null, pinza);
    });
    // Ranura del ojo en el frente de la campana: rebaje oscuro y luz blanca.
    cu.poner(new THREE.BoxGeometry(0.66, 0.16, 0.08), matPieza(0, 0.34, 0.6, -0.32, 0, 0), function (c) { c.setHex(0x120e0c); });
    oj.poner(new THREE.BoxGeometry(0.56, 0.07, 0.06, 6, 1, 1), matPieza(0, 0.34, 0.63, -0.32, 0, 0), pintarOjo(function (p) { return sat01(Math.abs(p.x) / 0.34) * 0.8; }));
    // Escudo: media esfera de 19 celdas hexagonales (R 0,4, a 0,02) de r 1,25 con centro en el del cuerpo (0, 0,3, −0,12):
    // envuelve el frente y los flancos de la campana, así que desde cualquier ángulo el élite queda dentro y no parece un
    // objeto suelto delante. matsArte.escudo (color · (1 + fondo)): cristal violeta oscuro que tiñe lo de detrás, más
    // claro hacia el filo, y filo #b38cff grueso (D14: silueta ≥ 2,0).
    const rDentro = colorArte(0x12083a), rFuera = colorArte(0x22145e), filo = pintarPlano(0xb38cff), R = 0.4, Ri = 0.345, RE = 1.25;
    const th = Math.asin((R * Math.sqrt(3) + 0.02) / RE);   // distancia angular entre centros vecinos
    const celdas = [[0, 0]];
    for (let k = 0; k < 6; k++) celdas.push([th, k * Math.PI / 3 + Math.PI / 6], [2 * th, k * Math.PI / 3 + Math.PI / 6], [Math.sqrt(3) * th, k * Math.PI / 3]);
    for (const cel of celdas) {
      const t = cel[0], a = cel[1], w = new THREE.Vector3();
      const m = matPieza(Math.sin(t) * Math.cos(a) * RE, Math.sin(t) * Math.sin(a) * RE, Math.cos(t) * RE, 0, 0, 0)
        .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(-Math.sin(a), Math.cos(a), 0), t))
        .multiply(new THREE.Matrix4().makeRotationZ(a + Math.PI / 6));
      const q = function (r, b) { w.set(Math.cos(b) * r, Math.sin(b) * r, 0).applyMatrix4(m); return [w.x, w.y, w.z]; };
      const o = q(0, 0), oc = new THREE.Vector3().fromArray(o), relleno = function (c, p) { c.copy(rDentro).lerp(rFuera, sat01(p.distanceTo(oc) / Ri)); };
      for (let i = 0; i < 6; i++) {
        const b0 = i * Math.PI / 3, b1 = b0 + Math.PI / 3;
        es.cara([o, q(Ri, b0), q(Ri, b1)], relleno); es.cara([q(Ri, b0), q(R, b0), q(R, b1), q(Ri, b1)], filo);
      }
    }
    return { cuerpo: cu.geometria(), ojo: oj.geometria(), escudo: mover(es.geometria(), 0, 0, -0.12) };
  }

  const FORMAS_ENEMIGO = { explorador: formaExplorador, asalto: formaAsalto, torreta: formaTorreta, elite: formaElite };

  // ---- Lo que se recoge y las balas enemigas (Fase 6 adelantada, D14). Formas fundidas con color por vértice que usan
  // materiales de ARTE ya compilados (arq, lejos, aditivo): sin programas nuevos. Lo que se recoge es hueso, oro y el
  // verde del maletín, con luz horneada (gira con el objeto); los peligros, núcleo blanco y halo magenta (D7).
  function pintarRecogible(hex, k) {
    const b = colorArte(hex), L = new THREE.Vector3(0.35, 0.8, 0.5).normalize();
    return function (c, p, n) {
      c.copy(b).multiplyScalar((k || 1) * (0.42 + 0.62 * Math.max(0, n.dot(L)) + 0.2 * Math.max(0, n.y) - 0.12 * Math.max(0, -n.y)));
    };
  }

  // Botiquín: maletín de campaña achaflanado (verde apagado, no neón), canto hueso y cruz hueso en las cuatro caras:
  // el símbolo se lee por forma y valor también con deuteranopia. Sin naranja (D7).
  function formaBotiquin() {
    const f = crearForma(), caja = pintarRecogible(0x2c7a4e), canto = pintarRecogible(0xd6c8ae), cruz = pintarRecogible(0xfff4e2, 1.12);
    casco(f, [[-0.17, 0.3, -0.2, 0.2, 0.06], [0.17, 0.3, -0.2, 0.2, 0.06]], null, caja);
    casco(f, [[-0.03, 0.318, -0.218, 0.218, 0.066], [0.03, 0.318, -0.218, 0.218, 0.066]], null, canto);
    // Cruz en relieve: frente y tapa de una pieza (12 lados), sin caras ocultas.
    const brazo = 0.135, grueso = 0.04, cruzEn = function (m) {
      const q = [[grueso, brazo], [-grueso, brazo], [-grueso, grueso], [-brazo, grueso], [-brazo, -grueso], [-grueso, -grueso], [-grueso, -brazo], [grueso, -brazo], [grueso, -grueso], [brazo, -grueso], [brazo, grueso], [grueso, grueso]];
      const w = new THREE.Vector3(), en = function (p) { w.set(p[0], p[1], 0).applyMatrix4(m); return [w.x, w.y, w.z]; };
      for (const t of [[0, 1, 2, 11], [3, 4, 5, 2], [6, 7, 8, 5], [9, 10, 11, 8], [2, 5, 8, 11]]) f.cara(t.map(function (i) { return en(q[i]); }), cruz);
    };
    for (const s of [-1, 1]) {
      cruzEn(matPieza(0, 0, s * 0.172, 0, s < 0 ? Math.PI : 0, 0));
      cruzEn(matPieza(s * 0.302, 0, 0, 0, s * Math.PI / 2, 0, 0.75));
    }
    return f.geometria().scale(1.25, 1.25, 1.25);
  }

  // Munición: peine de latón bajo y ancho, regleta oscura con filo oro y tres vainas con punta hueso (§1.7).
  function formaMunicion() {
    const f = crearForma(), peine = pintarRecogible(0x4a3f34), laton = pintarRecogible(0xc98a1b, 1.1), punta = pintarRecogible(0xf3e9d8, 1.08), oro = pintarRecogible(0xffcf8a);
    casco(f, [[-0.13, 0.31, -0.22, -0.08, 0.03], [0.13, 0.31, -0.22, -0.08, 0.03]], null, peine);
    f.poner(new THREE.BoxGeometry(0.64, 0.035, 0.28), matPieza(0, -0.065, 0), oro);
    for (const x of [-0.19, 0, 0.19]) {
      torno(f, [[0.075, -0.08], [0.075, 0.13], [0.066, 0.15], [0.062, 0.17], [0.046, 0.25], [0, 0.29]], 6, matPieza(x, 0, 0), function (c, p, n, i, j) {
        (j >= 3 ? punta : j === 1 ? oro : laton)(c, p, n);
      });
    }
    return f.geometria();
  }

  // Haz de lo que se recoge (aditivo, solo en alta): columna oro que se apaga hacia arriba y anillo en el suelo. Mide
  // 1,45 m, por debajo de los ojos (1,6 m): nunca cruza la línea del horizonte (D6). y = 0 es el suelo (el hijo compensa
  // la flotación).
  function formaHaz() {
    const f = crearObra(), oro = colorArte(0xffcf8a);
    f.poner(new THREE.CylinderGeometry(0.26, 0.36, 1.45, 8, 1, true), matPieza(0, 0.725, 0), function (c, p) { c.copy(oro).multiplyScalar(p.y < 0.5 ? 0.12 : 0); });
    f.poner(new THREE.RingGeometry(0.5, 0.82, 16, 1), matPieza(0, 0.03, 0, -Math.PI / 2, 0, 0), function (c, p) {
      c.copy(oro).multiplyScalar(Math.hypot(p.x, p.z) < 0.6 ? 0.17 : 0);
    });
    return f.geometria();
  }

  // Bala enemiga (una familia, frente a +z, se orienta por su velocidad): núcleo blanco, collar y estela magenta.
  // De frente se lee como punto blanco con aro magenta; de lado, como saeta. Misil: cono oscuro con punta blanca,
  // aletas y llama; su destello (hijo) parpadea a 8 Hz con el reloj de simulación.
  const MAGENTA = 0xff2ab4;   // con deuteranopia sale azulado: se separa del oro y el hueso de lo que se recoge
  function formaBala() {
    const f = crearForma(), nucleo = colorArte(0xfff6fa), halo = colorArte(MAGENTA), cola = colorArte(0x500a44);
    torno(f, [[0, -0.16], [0.085, -0.06], [0.1, 0.03], [0.07, 0.12], [0, 0.21]], 6, GIRO_Z, function (c) { c.copy(nucleo); });
    torno(f, [[0.095, -0.02], [0.25, -0.07], [0.14, -0.12]], 8, GIRO_Z, function (c, p) { c.copy(halo).lerp(nucleo, 0.35 * (1 - sat01((Math.hypot(p.x, p.y) - 0.1) / 0.1))); });
    torno(f, [[0.12, -0.08], [0.08, -0.4], [0, -0.8]], 6, GIRO_Z, function (c, p) { c.copy(halo).lerp(cola, sat01((-p.z - 0.08) / 0.72)); });
    return f.geometria();
  }
  function formaMisil() {
    const f = crearForma(), cuerpo = colorArte(0x6a1430), halo = colorArte(MAGENTA), blanco = colorArte(0xfff6fa);
    torno(f, [[0, -0.5], [0.15, -0.42], [0.18, -0.1], [0.15, 0.22], [0.08, 0.42], [0, 0.56]], 8, GIRO_Z, function (c, p, n, i, j) {
      c.copy(j >= 3 ? blanco : j === 1 ? halo : cuerpo);
    });
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + Math.PI / 4, ca = Math.cos(a), sa = Math.sin(a);
      f.cara([[ca * 0.16, sa * 0.16, -0.42], [ca * 0.36, sa * 0.36, -0.55], [ca * 0.36, sa * 0.36, -0.32], [ca * 0.16, sa * 0.16, -0.1]], function (c) { c.copy(halo); });
    }
    torno(f, [[0.13, -0.48], [0.1, -0.75], [0, -1.15]], 6, GIRO_Z, function (c, p) { c.copy(blanco).lerp(halo, sat01((-p.z - 0.5) / 0.3)); });
    return f.geometria();
  }
  function formaDestello() {   // destello de la punta del misil (8 Hz)
    const f = crearForma();
    f.poner(new THREE.OctahedronGeometry(0.2, 0), matPieza(0, 0, 0.6, 0, 0, 0, [1, 1, 1.6]), function (c) { c.setHex(0xfff6fa); });
    return f.geometria();
  }

  // ---- Coloso (Fase 4, biblia §1.5): titán encorvado (yelmo con cuernos y cresta, joroba, hombreras, brazos), en
  // coordenadas del grupo con el frente a +z y sin emisivo en el cuerpo. Ojo en (0, 0,6, 2,9); manos de F2 centradas en
  // (±1,1, 0,4, 3,0) (geometría centrada en su origen); núcleo y cámara en el origen. Los tres gajos frontales (r 3,42)
  // resbalan en F3 sobre el cráneo (r 3,3) y descubren el núcleo. Brazo: hombro fijo; antebrazo alzado (F2), en reposo
  // (F1) o muñón (roto). hornear: luz de ARTE.COLOSO en los colores de vértice (albedo / π, como Lambert), para baja.
  function hornear(geo) {
    const P = ARTE.COLOSO, n = new THREE.Vector3(), luz = new THREE.Color(), aux = new THREE.Color();
    const cielo = colorArte(P.hemi[0]), suelo = colorArte(P.hemi[1]), col = geo.attributes.color, nor = geo.attributes.normal;
    const dirs = [P.clave, P.relleno].map(function (l) { return [colorArte(l[0]).multiplyScalar(l[1]), new THREE.Vector3().fromArray(l[2]).normalize()]; });
    for (let i = 0; i < col.count; i++) {
      n.fromBufferAttribute(nor, i); luz.copy(suelo).lerp(cielo, 0.5 * n.y + 0.5).multiplyScalar(P.hemi[2]);
      dirs.forEach(function (d) { luz.add(aux.copy(d[0]).multiplyScalar(Math.max(0, n.dot(d[1])))); });
      col.setXYZ(i, col.getX(i) * luz.r / Math.PI, col.getY(i) * luz.g / Math.PI, col.getZ(i) * luz.b / Math.PI);
    }
  }

  function formaColoso(baja) {
    // Tabla de longitudes corta (montaje rápido). En baja (D2), menos tramos y lados: el coste de SwiftShader crece con
    // los triángulos; ojo, manos y núcleo no se mueven de su sitio (prueba visual ≤ 0,3 m).
    const tubo8 = function (p, a, b, sg, l) { return cuerno(p, a, b, baja ? Math.max(2, Math.ceil(sg * 0.6)) : sg, baja ? Math.max(3, l - 1) : l, 8 * sg); };
    const sb = function (n) { return baja ? Math.max(3, Math.round(n * 0.7)) : n; };
    const PI = Math.PI, R = 3.42, E = [0, 0.6, 2.9], g = {}, F = function () { return crearForma(); };
    const placa = pintarCuerpo(0x62564c, 0xaa9c8a, 0xd2c4b0, -3, 3.6), oscura = pintarCuerpo(0x544a42, 0x928474, 0xb8aa98, -4.4, 4);
    const oxido = pintarCuerpo(0x6a3c28, 0xa46044, 0xca8462, -4, 4), claro = pintarCuerpo(0x786c60, 0xb4a696, 0xdacebc, -1, 6);
    const cobre = pintarCuerpo(0x6a4430, 0xa8744c, 0xd09a6c, -1, 2, 0.5), lamas = function (pin, h, k) {
      return function (c, p, n) { pin(c, p, n); if (Math.floor((p.y + 20) / h) % 2) c.multiplyScalar(k || 0.78); };
    };
    const gajo = function (f, r, p0, p1, pin, t0, t1, ez) {   // ez: frente achatado en z, con cara interior oscura (se ve al abrirse)
      const esfera = function (rr) { return new THREE.SphereGeometry(rr, 3, 8, p0 * PI, (p1 - p0) * PI, (t0 || 0) * PI, ((t1 || 0.8) - (t0 || 0)) * PI); };
      f.poner(esfera(r), ez ? matPieza(0, 0, 0, 0, 0, 0, [1, 1, ez]) : null, pin);
      if (ez) f.poner(orientar(esfera(r - 0.14), function (p) { return [-p.x, -p.y, -p.z]; }), matPieza(0, 0, 0, 0, 0, 0, [1, 1, ez]), lamas(placa, 0.6, 0.8));
    };
    const cz = function (x, y) { return 0.9 * Math.sqrt(R * R - x * x - y * y); };   // superficie del frente (achatado en z)
    // Cráneo (gira con la cabeza): tres placas traseras, cresta y dos cuernos que barren hacia atrás y arriba.
    const cr = F(), ca = F(), bo = F(), iz = F(), de = F();
    gajo(cr, 3.3, 1, 4 / 3, lamas(placa, 0.85)); gajo(cr, 3.36, 4 / 3, 5 / 3, lamas(oxido, 0.85, 0.85)); gajo(cr, 3.3, 5 / 3, 2, lamas(placa, 0.85));
    casco(cr, [[-3.4, 0.16, 1.0, 1.8, 0.05], [-2.4, 0.28, 2.0, 4.0, 0.1], [-1.1, 0.34, 2.8, 4.7, 0.12], [0.2, 0.3, 3.0, 4.3, 0.1], [1.1, 0.16, 2.8, 3.3, 0.06]], null, oxido);
    [-1, 1].forEach(function (s) { cr.poner(tubo8([[s * 2.2, 2, -0.9], [s * 4.0, 3.2, -1.0], [s * 5.2, 5.4, -1.6], [s * 4.8, 8.2, -2.6]], 0.9, 0.06, 8, 6), null, claro); });
    // Gajos frontales: laterales lisos; visera (ceja pesada y bisel de cobre del ojo) y mandíbula con dientes.
    gajo(iz, R, 0, 0.36, lamas(placa, 0.85), 0, 0.8, 0.9); gajo(de, R, 0.64, 1, lamas(placa, 0.85), 0, 0.8, 0.9);
    gajo(ca, R, 0.36, 0.64, lamas(placa, 0.85, 0.86), 0, 0.56, 0.9); gajo(bo, R, 0.36, 0.64, lamas(oscura, 0.85, 0.86), 0.56, 0.8, 0.9);
    [-1, 1].forEach(function (s) {   // marco del yelmo: ceja pesada (visera) y guardas de mejilla (gajos laterales)
      ca.poner(tubo8([[0, 2.15, 2.7], [s * 1.3, 2.0, 2.5], [s * 2.45, 1.25, 1.95]], 0.5, 0.42, 4, 5), null, oxido);
      (s < 0 ? iz : de).poner(tubo8([[s * 2.4, 1.3, 1.98], [s * 2.85, 0, 1.6], [s * 2.6, -1.3, 1.7], [s * 1.9, -2.3, 1.75]], 0.42, 0.24, 6, 5), null, oxido);
    });
    ca.poner(new THREE.TorusGeometry(1.02, 0.18, 4, 14), matPieza(E[0], E[1], 3.08), cobre);
    for (let i = -3; i <= 3; i++) bo.poner(new THREE.BoxGeometry(0.26, 1.4 - Math.abs(i) * 0.12, 0.42), matPieza(i * 0.4, -1.55, cz(i * 0.4, 1.55), 0.45, Math.atan2(i * 0.4, 3), 0), i % 2 ? oscura : claro);
    // Párpados (contraventanas) en elipsoide ante el ojo, con lamas; giran sobre el eje x del ojo (geometría en el pivote).
    const parpado = function (b0, b1) {
      const f = F();
      f.poner(superficie(baja ? 6 : 10, baja ? 3 : 4, function (u, v, p) {
        const a = (u - 0.5) * 2.8, b = b0 + (b1 - b0) * v;
        p.set(Math.sin(a) * Math.cos(b) * 1.18, E[1] + Math.sin(b) * 1.18, E[2] + Math.cos(a) * Math.cos(b) * 0.98);
      }, function (p) { return [p.x, p.y - E[1], p.z - E[2]]; }), null, lamas(oscura, 0.26, 0.7));
      return mover(f.geometria(), -E[0], -E[1], -E[2]);
    };
    g.sup = parpado(0.04, 1.5); g.inf = parpado(-1.5, -0.04);
    const oj = F();
    oj.poner(new THREE.SphereGeometry(1, sb(14), sb(10)), matPieza(E[0], E[1], E[2], PI / 2, 0, 0, [1, 0.72, 1]), pintarOjo(function (p) { return Math.hypot(p.x, p.y - E[1]); }));
    // Torso fijo y encorvado: joroba alta tras la cabeza con púas, hombreras de tres lamas, brazo y codo.
    const to = F(), al = [F(), F()], ma = [F(), F()], re = [F(), F()], mu = [F(), F()], cs = [F(), F()], br = [F(), F()];
    casco(to, [[-7.5, 2.8, -3.6, 0.5, 1.4], [-5.5, 4.2, -4, 4.2, 2.6], [-3.4, 4.6, -4.1, 5.4, 3], [-1.4, 4, -4.2, 3.4, 2.6], [0.6, 2.8, -4.2, -0.6, 1.4], [1.8, 2, -4.1, -2.4, 0.8]], null, lamas(oscura, 0.8));
    [[-1.6, 3.7], [-2.6, 4.8], [-3.6, 5.4], [-4.6, 4.9], [-5.6, 4.1]].forEach(function (q, k) { to.poner(new THREE.ConeGeometry(0.34 - k * 0.03, 1.5 - k * 0.12, 4), matPieza(0, q[1] + 0.5, q[0], -0.5, PI / 4, 0), oxido); });
    const W = [[2.2, -1.15, 3.15], [5.4, -3.95, 5.9]], C = [6.6, -2.4, 1.4], mano = pintarCuerpo(0x8a7c6c, 0xc2b4a0, 0xe0d4c0, -1, 1.6);
    [-1, 1].forEach(function (s, i) {
      for (let k = 0; k < 3; k++) to.poner(new THREE.SphereGeometry(3 - k * 0.4, sb(8), 4, 0, 2 * PI, 0, 0.55 * PI), matPieza(s * (5.6 + k * 0.6), 3 - k * 0.9, -1.8 + k * 0.2, 0, 0, -s * (0.45 + k * 0.14), [1, 0.78, 1.1]), k % 2 ? oxido : placa);
      to.poner(tubo8([[s * 6.9, 1.2, -0.8], [s * 7.2, -0.8, 0.2], [s * C[0], C[1], C[2]]], 1.1, 0.82, 4, 6), null, oscura);
      to.poner(new THREE.SphereGeometry(0.9, 6, 4), matPieza(s * C[0], C[1], C[2]), oxido);
      // Alzado (F2): del codo a la muñeca; mano clara con la palma al viajero y cuatro dedos curvados (centrada en su origen).
      al[i].poner(tubo8([[s * C[0], C[1], C[2]], [s * 4.5, -2.0, 2.5], [s * W[0][0], W[0][1], W[0][2]]], 0.8, 0.6, 5, 6), null, oscura);
      cs[i].poner(new THREE.TorusGeometry(0.6, 0.13, 4, 10), matPieza(s * 2.35, -1.2, 3.1, 0.2, s * 1.1, 0), function (c) { c.setHex(0xe06b2d); });
      ma[i].poner(new THREE.BoxGeometry(1.8, 1.5, 0.55, 2, 2, 1), matPieza(s * 1.15, -0.3, 3.2, 0.05, -s * 0.12, 0), lamas(mano, 0.5, 0.84));
      for (let d = 0; d < 4; d++) {   // dedos de garra, abiertos en abanico, con nudillos de óxido
        const x = s * (0.42 + d * 0.46), h = d === 1 || d === 2 ? 0.25 : 0, a = s * (d - 1.5) * 0.12;
        ma[i].poner(tubo8([[x, 0.35, 3.2], [x + a, 1.2 + h, 3.3], [x + a * 1.8, 1.85 + h, 3.5], [x + a * 2, 2.15 + h, 3.85]], 0.25, 0.05, 6, 5), null, mano);
        ma[i].poner(new THREE.SphereGeometry(0.3, 5, 3), matPieza(x, 0.4, 3.32), oxido);
      }
      ma[i].poner(tubo8([[s * 0.35, -0.75, 3.2], [s * 0.05, -0.95, 3.45], [s * -0.05, -0.8, 3.75]], 0.26, 0.06, 4, 5), null, mano);
      const mg = ma[i].geometria(); mg.computeBoundingBox();
      g["mano" + i] = mover(mg, -0.5 * (mg.boundingBox.min.x + mg.boundingBox.max.x), -0.5 * (mg.boundingBox.min.y + mg.boundingBox.max.y), -0.5 * (mg.boundingBox.min.z + mg.boundingBox.max.z));
      // Reposo (F1): antebrazo hacia delante y mano plana sobre la arena. Muñón: medio antebrazo con astillas y brasa.
      re[i].poner(tubo8([[s * C[0], C[1], C[2]], [s * 6.0, -3.6, 3.5], [s * W[1][0], W[1][1], W[1][2]]], 0.8, 0.62, 5, 6), null, oscura);
      re[i].poner(new THREE.BoxGeometry(1.5, 0.45, 1.3), matPieza(s * 5.3, -4.0, 6.65), lamas(mano, 0.2));
      for (let d = 0; d < 4; d++) re[i].poner(tubo8([[s * (4.75 + d * 0.38), -3.95, 7.2], [s * (4.7 + d * 0.4), -4.05, 7.9], [s * (4.65 + d * 0.42), -4.25, 8.4]], 0.18, 0.07, 3, 5), null, d % 2 ? claro : oxido);
      mu[i].poner(tubo8([[s * C[0], C[1], C[2]], [s * 5.7, -2.1, 1.8], [s * 4.8, -1.8, 2.2]], 0.8, 0.72, 3, 6), null, oscura);
      for (let k = 0; k < 3; k++) mu[i].poner(new THREE.ConeGeometry(0.2, 0.7, 4), matPieza(s * 4.55, -1.65 + (k - 1) * 0.4, 2.25 + (k % 2) * 0.3, 0, 0, s * (1.2 + k * 0.3)), oxido);
      br[i].poner(new THREE.SphereGeometry(0.45, 6, 4), matPieza(s * 4.75, -1.8, 2.25), function (c, p, n) { c.setHex(0xfff0d0).lerp(colorArte(0xff4a2a), sat01(1.4 - n.z)).lerp(colorArte(0x8a2210), sat01(0.4 - n.z)); });   // brasa de daño (D7: sin oro)
      g["alzado" + i] = al[i].geometria(); g["costura" + i] = cs[i].geometria(); g["reposo" + i] = re[i].geometria(); g["munon" + i] = mu[i].geometria(); g["brasa" + i] = br[i].geometria();
    });
    // Núcleo (F3): brasa de centro blanco con grietas, tres anillos de cobre (giroscopio) y la cámara (mira hacia dentro).
    const nu = F(), cm = F(), blanco = colorArte(0xfff0d0), brasa = colorArte(0xff8a4c), ascua = colorArte(0x8a2210);
    nu.poner(new THREE.SphereGeometry(1.3, sb(14), sb(10)), null, function (c, p, n) {
      c.copy(blanco).lerp(brasa, sat01((0.9 - n.z) * 2.5)).lerp(ascua, sat01(0.6 - n.z) * 0.8); if (Math.abs(p.y) % 0.55 < 0.08 && n.z < 0.8) c.lerp(ascua, 0.7);
    });
    cm.poner(orientar(new THREE.SphereGeometry(3.2, sb(12), sb(7), PI, PI, 0, 0.85 * PI), function (p) { return [-p.x, -p.y, -p.z]; }), null, function (c, p) {
      c.setHex(0x4a3a30).lerp(colorArte(0x9a5434), sat01(1 - Math.hypot(p.x, p.y) / 3)); if (Math.floor(Math.atan2(p.x, -p.z) * 3.2) % 2) c.lerp(colorArte(0x8a7a6a), 0.5);
    });
    for (let k = 0; k < 6; k++) {   // tendones de brasa que sujetan el núcleo a la cámara
      const a = k * PI / 3 + 0.3;
      nu.poner(tubo8([[Math.cos(a) * 1.1, Math.sin(a) * 1.1, -0.2], [Math.cos(a) * 2.1, Math.sin(a) * 2.1, -1.0], [Math.cos(a) * 2.8, Math.sin(a) * 2.8, -1.6]], 0.12, 0.05, 3, 3), null, function (c) { c.setHex(0xd8662a); });
    }
    g.anillos = [1.9, 2.3, 2.7].map(function (r) { const f = F(); f.poner(new THREE.TorusGeometry(r, 0.16, 4, sb(22)), null, claro); return f.geometria(); });
    g.craneo = cr.geometria(); g.cara = ca.geometria(); g.boca = bo.geometria(); g.izq = iz.geometria(); g.der = de.geometria(); g.ojo = oj.geometria();
    g.torso = to.geometria(); g.nucleo = nu.geometria(); g.camara = cm.geometria();
    return g;
  }

  // ---------------------------------------------------------------- partida

  // Calidad automática entre partidas (D4, D16): true en cuanto una partida fuera del modo de prueba mide dos ventanas
  // lentas seguidas. Vive en el módulo (no en start()) y no es una clave de Ceniza3D ni del control. Solo baja.
  let fotogramaLentoVisto = false;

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
    // Aleatoriedad del decorado: generador propio por sector (nunca rng()). Calidad: opción de entrada (D4).
    const semillaDecor = ((Number.isInteger(opciones.semilla) ? opciones.semilla : 0) ^ 0x9e37) >>> 0;
    let calidad = opciones.calidad === "baja" || (fotogramaLentoVisto && !prueba && opciones.calidad !== "alta") ? "baja" : "alta";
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
    let luzRelleno = null, matPuntos = null, matsArte = null, animarArte = null, cieloArte = null;
    const fotogramas = [];        // ms entre fotogramas de la ventana en curso (calidad automática, D4)
    let ventanaT0 = null, ventanasLentas = 0;

    // Recursos de esta partida que se crean una vez y se reutilizan. destruir() solo libera los suyos.
    const compartidos = new Set();
    const lineasLibres = [];                          // trazadores terminados, listos para reutilizar
    const matsLibres = { esfera: [], anillo: [] };    // materiales de efecto terminados
    const geoEnemigos = {};                           // geometrías de enemigos, una por tipo y forma
    let testigos = null;                              // testigos de precompilación (montarSector)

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
      if (renderer) {
        renderer.setSize(w, h, false); if (matPuntos) matPuntos.uniforms.uAlto.value = h * renderer.getPixelRatio();
      }
    }

    function iniciarRender() {
      geo.bala = formaBala(); geo.misil = formaMisil(); geo.destello = formaDestello();
      geo.plasma = new THREE.SphereGeometry(0.2, 10, 8);
      geo.botiquin = formaBotiquin(); geo.municion = formaMunicion(); geo.haz = formaHaz();
      geo.esfera = new THREE.SphereGeometry(1, 12, 8);
      geo.anillo = new THREE.RingGeometry(3.1, 3.5, 40);
      matLinea = new THREE.LineBasicMaterial({ color: 0xfff2a8 });
      Object.values(geo).forEach(function (g) { compartidos.add(g); });
      compartidos.add(matLinea);

      escena = new THREE.Scene();
      escena.background = new THREE.Color(0x05060a);
      escena.fog = new THREE.Fog(0x05060a, 14, 70);
      escena.onBeforeRender = function (r, sc, cam) {
        r.autoClearColor = !cieloArte; if (cieloArte) pintarCielo(r, cam);
      };
      escena.onAfterRender = function (r) { r.autoClearColor = true; };
      // Luces (solo alumbran a enemigos y Coloso; la arquitectura lleva la luz horneada): hemisférica, clave y
      // relleno frontal fijo desde el lado de la cámara (D1). aplicarAmbiente les da color, intensidad y dirección.
      luzHemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.0);
      luzSol = new THREE.DirectionalLight(0xffffff, 0.7);
      luzSol.position.set(6, 14, 4);
      luzRelleno = new THREE.DirectionalLight(0xffffff, 0.6);
      escena.add(luzHemi);
      escena.add(luzSol);
      escena.add(luzRelleno); matPuntos = crearMatPuntos(); compartidos.add(matPuntos); matsArte = crearMatsArte();
      Object.values(matsArte).forEach(function (m) { compartidos.add(m); });
      camara = new THREE.PerspectiveCamera(FOV_VERTICAL, 16 / 9, 0.1, 220);
      camara.rotation.order = "YXZ";
      try {
        // Calidad baja pedida al arrancar (D2, D4): sin MSAA, que en SwiftShader es casi la mitad del coste de relleno (la
        // calidad automática baja después, con el contexto ya creado, y conserva el MSAA).
        renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: calidad !== "baja" });
        renderer.setPixelRatio(densidadPixeles());
        if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
      } catch (err) {
        renderer = null;
        hud.aviso.textContent = "Tu navegador no admite WebGL: la fase 3D no se puede jugar aquí.";
        hud.aviso.style.display = "block";
      }
      ajustarTamano();
    }

    // Cielo por franjas (arena, alta): sobre el fondo, borrados por franjas con el color de cieloArte a la elevación de
    // cada par de filas (sin alabeo), fundiendo filas del mismo color de 8 bits. Ese render no borra el color.
    const cieloV = new THREE.Vector3(), cieloO = new THREE.Vector3(), cieloC = new THREE.Color(), cieloT = new THREE.Vector2();
    function pintarCielo(r, cam) {
      r.getSize(cieloT);
      const W = cieloT.x, H = cieloT.y, pr = r.getPixelRatio();
      cieloO.setFromMatrixPosition(cam.matrixWorld); r.setClearColor(escena.background, 1); r.clear(true, false, false);
      r.setScissorTest(true);
      let y0 = 0, y = 0, hex = -1;
      const fondoHex = escena.background.getHex();
      const franja = function (y1) {
        if (hex < 0 || hex === fondoHex || y1 <= y0) return;   // el color del fondo ya está borrado
        // Bordes en píxeles físicos: setScissor multiplica por pr y trunca, así franjas contiguas no dejan filas sin pintar.
        const yb = Math.round((H - y1) * pr), yt = Math.round((H - y0) * pr);
        r.setClearColor(hex, 1); r.setScissor(0, (yb + 0.001) / pr, W + 1, (yt - yb + 0.001) / pr);
        r.clear(true, false, false);
      };
      for (; y < H; y += 2) {
        const e = Math.asin(cieloV.set(0, 1 - (2 * y + 2) / H, 0.5).unproject(cam).sub(cieloO).normalize().y);
        if (e < 0.06) break;
        const h = cieloArte(cieloC, e).getHex();
        if (h !== hex) { franja(y); y0 = y; hex = h; }
      }
      franja(Math.min(y, H)); r.setScissorTest(false); r.setClearColor(0x000000, 1);
    }

    function actualizarCamara() {
      camara.position.set(jugador.pos.x, jugador.pos.y + ALTURA_OJOS, jugador.pos.z);
      camara.rotation.set(jugador.pitch, jugador.yaw, 0);
    }

    // Paleta y luces del sector (ARTE): fondo = niebla = horizonte; luces dirigidas con vectores de mundo.
    function aplicarAmbiente(p) {
      escena.background.setHex(p.fondo); escena.fog.color.setHex(p.fondo); escena.fog.near = p.niebla[0];
      escena.fog.far = p.niebla[1]; luzHemi.color.setHex(p.hemi[0]); luzHemi.groundColor.setHex(p.hemi[1]);
      luzHemi.intensity = p.hemi[2]; luzSol.color.setHex(p.clave[0]); luzSol.intensity = p.clave[1];
      luzSol.position.fromArray(p.clave[2]).multiplyScalar(50); luzRelleno.color.setHex(p.relleno[0]);
      luzRelleno.intensity = p.relleno[1]; luzRelleno.position.fromArray(p.relleno[2]).multiplyScalar(50);
      matPuntos.uniforms.uNiebla.value.set(p.niebla[0], p.niebla[1]);
    }

    // ---- escenarios

    // Monta un constructor de ARTE: geometría, puertas y un Points de partículas y halos (alta); animarArte lo anima.
    function montarArte(r) {
      const alta = calidad === "alta";
      if (alta) {
        const pts = crearPuntosArte(r.particulas, r.halos, crearRng((semillaDecor ^ 0x51ed ^ (indice << 8)) >>> 0), matPuntos);
        if (pts) r.grupo.add(pts);
      }
      animarArte = r.animar || null; cieloArte = r.cielo || null;
      return r.grupo;
    }

    function rngSector(idx) {
      return crearRng((semillaDecor ^ Math.imul(idx + 1, 0x9e3779b1)) >>> 0);
    }

    function montarPasillo(d) {
      const construir = d.id === "S1" ? escenarioS1 : d.id === "S2" ? escenarioS2 : escenarioS3;
      const r = construir(d, matsArte, rngSector(indice), calidad === "alta");
      puertas = r.puertas;
      // Las columnas del pasillo paran las balas de los enemigos y los disparos del viajero (el arte las dibuja en el
      // mismo sitio: sitiosColumnasPasillo).
      columnas = sitiosColumnasPasillo(d.oleadas.length).map(function (c) {
        return { x: c.x, z: c.z, r: RADIO_COLUMNA_PASILLO, paraBalas: true };
      });
      return montarArte(r);
    }

    function montarArena() {
      // En la arena las columnas solo chocan con el viajero: no paran balas. Con misiles y barrido como únicos
      // ataques a distancia de la fase 2, una columna que parase balas sería un refugio total.
      columnas = sitiosColumnasArena().map(function (c) {
        return { x: c.x, z: c.z, r: RADIO_COLUMNA_ARENA, paraBalas: false };
      });
      return montarArte(escenarioArena(matsArte, rngSector(indice), calidad === "alta"));
    }

    // Coloso (formaColoso): torso fijo; cabeza con pivote en el ojo (gira ≤ ±6°) con cráneo, gajos frontales y párpados;
    // ojo fijo; brazos[i].malla = antebrazo alzado + mano + costura (F2); reposo y muñones; núcleo = brasa, anillos y
    // cámara (F3). Material espejo: matCuerpo queda en un cuerpo invisible (la F3 lo vuelve transparente) y el destello
    // de mats llega a matFrente (cara, párpados, manos, anillos); el resto usa matYelmo. Nombres para la prueba visual.
    function crearColoso() {
      const G = formaColoso(calidad === "baja"), grupo = new THREE.Group(), cabeza = new THREE.Group(), E = [0, 0.6, 2.9];
      const malla = function (geo, mat, padre, nombre) { const m = new THREE.Mesh(geo, mat); m.name = nombre || ""; padre.add(m); return m; };
      // Calidad baja (D2): el frente (destello) en Lambert y el resto en MeshBasic con la luz de ARTE.COLOSO horneada en
      // los colores (hornear); el Coloso solo se traslada y la cabeza gira ≤ 6°, así que la luz fija apenas cambia.
      const alta = calidad === "alta", crearMat = alta ? function () { return crearMatEnemigo(false); } : function (basico) {
        const m = basico ? new THREE.MeshBasicMaterial({ vertexColors: true }) : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
        m.onBeforeCompile = nieblaParcial;
        return m;
      };
      const matYelmo = crearMat(true), matFrente = crearMat(), matCuerpo = crearMat();
      if (!alta) [G.torso, G.craneo, G.izq, G.der, G.camara, G.alzado0, G.alzado1, G.reposo0, G.reposo1, G.munon0, G.munon1].forEach(hornear);
      const matOjo = matsArte.lejos.clone(), matBrasa = matsArte.lejos.clone(), matNucleo = matsArte.lejos.clone();
      grupo.position.set(0, COLOSO_Y, COLOSO_Z);
      grupo.name = "coloso"; cabeza.name = "coloso-cabeza";
      const cuerpo = malla(new THREE.SphereGeometry(3.2, 8, 6), matCuerpo, grupo);
      cuerpo.visible = false; malla(G.torso, matYelmo, grupo); cabeza.position.fromArray(E); grupo.add(cabeza);
      const bisagra = function (geo, mat, h) { const m = malla(mover(geo, -h[0], -h[1], -h[2]), mat, cabeza); m.position.set(h[0] - E[0], h[1] - E[1], h[2] - E[2]); return m; };
      bisagra(G.craneo, matYelmo, [0, 0, 0]);
      const v = {   // bisagras de F3: visera arriba, mandíbula abajo, mejillas a los lados (como puertas)
        cabeza: cabeza, cara: bisagra(G.cara, matFrente, [0, 3.42, 0]), boca: bisagra(G.boca, matFrente, [0, -2.77, 1.81]),
        izq: bisagra(G.izq, matYelmo, [-3.42, 0, 0]), der: bisagra(G.der, matYelmo, [3.42, 0, 0]),
        sup: malla(G.sup, matFrente, cabeza), inf: malla(G.inf, matFrente, cabeza), ojo: malla(G.ojo, matOjo, grupo, "coloso-ojo"),
        reposo: [], munon: [], costura: [], vivo: [false, false], restos: [], k: 0, a3: 0, anillos: [], matYelmo: matYelmo, alta: alta,
      };
      const nucleo = new THREE.Group();
      v.brasa = malla(G.nucleo, matNucleo, nucleo, "coloso-nucleo"); malla(G.camara, matYelmo, nucleo);
      G.anillos.forEach(function (geo) { v.anillos.push(malla(geo, matFrente, nucleo)); });
      nucleo.visible = false;
      grupo.add(nucleo);
      const brazos = [-1, 1].map(function (lado, i) {
        const b = new THREE.Group(), mc = matBrasa.clone();
        malla(G["alzado" + i], matYelmo, b);
        malla(G["mano" + i], matFrente, b, "coloso-mano-" + i).position.set(lado * 1.1, 0.4, 3.2);   // a 0,2 m de su esfera, ante la cara
        malla(G["costura" + i], mc, b); v.costura.push(mc); v.reposo.push(malla(G["reposo" + i], matYelmo, grupo));
        v.munon.push(malla(G["munon" + i], matYelmo, grupo)); malla(G["brasa" + i], matBrasa, v.munon[i]);
        v.munon[i].visible = false; b.visible = false; grupo.add(b);
        return { vida: PV_BRAZO, vivo: false, malla: b };
      });
      grupo.userData.v = v;
      escenario.add(grupo);
      return {
        tipo: "coloso", grupo: grupo, cuerpo: cuerpo, ojoMat: matOjo, nucleo: nucleo,
        matCuerpo: matCuerpo, matBrazo: matFrente, mats: [matCuerpo, matFrente],
        brazos: brazos, fase: 1, pool: PV_FASE[1], ventana: 0, intro: 2,
        ataque: 3, pulso: 9, misil: 0, barrido: 0, ciclo: 0, patron: 0,
        flash: 0, muerto: false,
      };
    }

    // Geometrías de un tipo de enemigo (FORMAS_ENEMIGO): se crean una vez y las comparten todos los de ese tipo.
    function geometriaEnemigo(tipo) {
      if (!geoEnemigos[tipo]) {
        geoEnemigos[tipo] = FORMAS_ENEMIGO[tipo]();
        Object.values(geoEnemigos[tipo]).forEach(function (g) { compartidos.add(g); });
      }
      return geoEnemigos[tipo];
    }

    // Enemigos (biblia §1.6): cuerpo con material propio (destello), ojo sin niebla y pieza animada o escudo.
    function crearEnemigo(tipo, x, y, z, oleada, zona) {
      const T = TIPOS[tipo];
      const grupo = new THREE.Group();
      const mat = crearMatEnemigo(calidad === "baja");
      const mats = [mat];
      let escudoMalla = null;
      const F = geometriaEnemigo(tipo);
      grupo.add(new THREE.Mesh(F.cuerpo, mat)); grupo.add(new THREE.Mesh(F.ojo, matsArte.lejos));
      if (F.pieza) {
        grupo.userData.pieza = new THREE.Mesh(F.pieza, mat); grupo.add(grupo.userData.pieza);
      }
      if (F.escudo) {
        escudoMalla = new THREE.Mesh(F.escudo, matsArte.escudo);
        escudoMalla.position.y = 0.3;   // gira alrededor del eje z del cuerpo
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
      p.malla.visible = p.cerrada;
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

    // p.malla es el grupo con la posición mundial (gira y flota); en alta, su hijo [1] es el haz, que compensa la flotación.
    function soltarPickupEn(tipo, x, z) {
      const malla = new THREE.Group();
      malla.add(new THREE.Mesh(tipo === "botiquin" ? geo.botiquin : geo.municion, matsArte.arq));
      if (calidad === "alta") malla.add(new THREE.Mesh(geo.haz, matsArte.aditivo));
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
        if (p.malla.children[1]) p.malla.children[1].position.y = -p.malla.position.y;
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
      e.mats.forEach(function (m) { m.emissive.setHex(0x928c82); });   // hueso a 0,6 (D8: un color, 0,08 s)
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

    // Balas de enemigos. guiado: misil que gira hacia el viajero. vida: segundos de vuelo. Una sola familia visual (D7):
    // color se ignora. Sin tope de balas (D8): cada una es una malla nueva con geometría y material compartidos (lejos,
    // sin niebla).
    const EJE_Z = new THREE.Vector3(0, 0, 1), dirBala = new THREE.Vector3();
    function dispararEnemigo(origen, destino, velocidad, dano, color, guiado, vida) {
      const vel = destino.clone().sub(origen).normalize().multiplyScalar(velocidad);
      const malla = new THREE.Mesh(guiado ? geo.misil : geo.bala, matsArte.lejos);
      if (guiado) malla.add(new THREE.Mesh(geo.destello, matsArte.lejos));
      malla.position.copy(origen); malla.quaternion.setFromUnitVectors(EJE_Z, dirBala.copy(vel).normalize());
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
        if (b.guiado) b.malla.quaternion.setFromUnitVectors(EJE_Z, dirBala.copy(b.vel).normalize());   // solo visual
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

    // Pulso del Coloso: aviso de AVISO_PULSO s en el suelo y daño si el viajero sigue dentro del radio. Una cara (mira arriba).
    function telegrafoPulso() {
      const x = jugador.pos.x, z = jugador.pos.z;
      const mat = matEfecto("anillo", { color: 0xff3b2e, transparent: true, opacity: 0.6, depthWrite: false });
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

    // Capa visual del Coloso (solo lee estado, viajero y tiempo; al final de cada paso): cabeza ≤ ±6°; párpados con la
    // ventana y la anticipación de F1; gajos en F3; reposo, muñones y manos rotas que caen; núcleo que late; luz por fase.
    const CLAVE_FASE = [0, 0xff9a6c, 0xff7a40, 0xffb070], colorClave = new THREE.Color();
    function animarColoso(c, dt) {
      const v = c.grupo.userData.v, gp = c.grupo.position, f3 = c.fase === 3;
      const giro = Math.max(-0.1, Math.min(0.1, Math.atan2(jugador.pos.x - gp.x, jugador.pos.z - gp.z)));
      v.cabeza.rotation.y += (giro - v.cabeza.rotation.y) * Math.min(1, dt * 3);
      // Anticipación del barrido (párpados entreabiertos 0,6 s antes): en F1 con c.ataque y en F2 con c.barrido.
      const avisaBarrido = (c.fase === 1 && c.intro <= 0 && c.ataque < 0.6) || (c.fase === 2 && c.barrido > 0 && c.barrido < 0.6);
      // Ojo abierto = atacable (misma gramática que la F1): con la ventana y, en la F2, con los dos brazos rotos, que
      // dejan ojo y cuerpo expuestos hasta el final de la fase (partesColoso).
      const expuesto = c.fase === 2 && !c.brazos.some(function (b) { return b.vivo; });
      const abrir = f3 ? 0 : (c.ventana > 0 || expuesto) ? 1 : avisaBarrido ? 0.2 : 0;
      v.k += (abrir - v.k) * Math.min(1, dt / 0.04); v.sup.rotation.x = -1.05 * v.k; v.inf.rotation.x = 1.05 * v.k;
      c.ojoMat.color.setScalar(0.5 + 0.5 * v.k); v.a3 += ((f3 ? 1 : 0) - v.a3) * Math.min(1, dt * 2.5);
      v.izq.rotation.y = -1.2 * v.a3; v.der.rotation.y = 1.2 * v.a3; v.cara.rotation.x = -1.15 * v.a3;
      v.boca.rotation.x = 1.2 * v.a3; v.ojo.visible = v.sup.visible = v.inf.visible = !f3;
      c.brazos.forEach(function (b, i) {
        v.reposo[i].visible = c.fase === 1; v.munon[i].visible = f3 || (c.fase === 2 && !b.vivo);
        v.costura[i].color.setScalar(0.2 + 1.3 * sat01(1 - b.vida / PV_BRAZO));
        if (v.vivo[i] && !b.vivo) {
          // En baja, matYelmo es MeshBasic: el resto lleva su copia de la mano con la luz horneada (desmontar la libera).
          const m = b.malla.children[1], g = v.alta ? m.geometry : m.geometry.clone(), r = new THREE.Mesh(g, v.matYelmo);
          if (!v.alta) hornear(g);
          c.grupo.updateMatrixWorld(true); m.matrixWorld.decompose(r.position, r.quaternion, r.scale);
          r.userData.vy = 0; escenario.add(r); v.restos.push(r);
        }
        v.vivo[i] = b.vivo;
      });
      v.restos.forEach(function (r) {
        if (r.position.y <= 0.75) return;
        r.userData.vy -= 9.8 * dt; r.position.y = Math.max(0.75, r.position.y + r.userData.vy * dt);
        r.rotation.x -= dt * 1.6;
      });
      const latido = 1 + 0.08 * Math.max(0, Math.sin(tiempo * 2 * Math.PI * 1.5));
      v.brasa.scale.setScalar(latido); v.anillos[0].rotation.set(tiempo * 0.9, 0, 0.5);
      v.anillos[1].rotation.set(0.8, tiempo * 1.3, 0); v.anillos[2].rotation.set(tiempo * 0.5, 1.1, tiempo * 0.7);
      luzSol.color.lerp(colorClave.setHex(CLAVE_FASE[c.fase]), Math.min(1, dt / 2));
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
      revisarCalidad(); animarArte = null; cieloArte = null; aplicarAmbiente(ARTE[def.id]);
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
      // Precompila los programas del sector nuevo (D9). compile() y no compileAsync(): la versión asíncrona de r160
      // sondea con setTimeout y lanza fuera de cualquier catch si destruir() libera los materiales antes.
      // Testigos (plan §374): un triángulo por programa pedido a mitad de sector (cuerpo de enemigo, ojo, efecto, trazador),
      // con material de igual clave vivo hasta destruir(), solo durante compile(): no se recompila entre oleadas.
      if (renderer && typeof renderer.compile === "function") {
        const baja = calidad === "baja", g = testigos ? testigos.children[0].geometry : new THREE.BufferGeometry();
        if (!testigos) {
          const t = [0, 0, 1, 0.01, 0, 1, 0, 0.01, 1], efecto = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false });
          ["position", "normal", "color"].forEach(function (n) { g.setAttribute(n, new THREE.Float32BufferAttribute(t, 3)); });
          testigos = new THREE.Group(); testigos.add(new THREE.Mesh(g, crearMatEnemigo(baja)), new THREE.Mesh(g, matsArte.lejos), new THREE.Mesh(g, efecto), new THREE.Line(g, matLinea));
          [g, efecto, testigos.children[0].material].forEach(function (r) { compartidos.add(r); });
        }
        const cuerpo = testigos.children[0]; if (!!cuerpo.material.isMeshLambertMaterial !== baja) {   // la calidad solo baja (D4): se libera el programa Standard
          compartidos.delete(cuerpo.material); cuerpo.material.dispose(); cuerpo.material = crearMatEnemigo(baja); compartidos.add(cuerpo.material);
        }
        escena.add(testigos); renderer.compile(escena, camara); escena.remove(testigos);
      }
    }

    // Calidad automática (D4): nunca en modo de prueba; solo baja, por tiempo de fotograma medido, y se aplica al
    // montar el siguiente sector, tras dos ventanas de 4 s seguidas con mediana > 28 ms. Intervalos > 200 ms no cuentan.
    // El Coloso es el último sector y su intro (2 s) no da para medir: por eso se recuerda en el módulo
    // (fotogramaLentoVisto) y el siguiente start() sin calidad pedida empieza en baja (p. ej. al reintentar tras caer).
    function medirFotograma(ahora, crudo) {
      if (prueba || calidad !== "alta" || !(crudo > 0 && crudo < 200)) return;
      fotogramas.push(crudo); if (ventanaT0 === null) ventanaT0 = ahora;
      if (ahora - ventanaT0 < 4000 || fotogramas.length < 30) return;
      const ms = fotogramas.slice().sort(function (a, b) { return a - b; });
      ventanasLentas = ms[ms.length >> 1] > 28 ? ventanasLentas + 1 : 0; fotogramas.length = 0; ventanaT0 = null;
      if (ventanasLentas >= 2) fotogramaLentoVisto = true;
    }

    function revisarCalidad() {
      if (!prueba && calidad === "alta" && ventanasLentas >= 2) {
        calidad = "baja";
        if (renderer) { renderer.setPixelRatio(densidadPixeles()); ajustarTamano(); }
      }
      fotogramas.length = 0; ventanaT0 = null; ventanasLentas = 0;
    }

    // Densidad del búfer (D18, precisa D9): en alta, la de la pantalla hasta 2 (como 9eb8fd1: CTL-01, el búfer es el
    // tamaño CSS por la densidad; con 1,5 falla pantallas.browser.mjs); en baja (pedida o automática), hasta 1,5, que en
    // móvil ahorra casi la mitad del relleno.
    function densidadPixeles() {
      return Math.min(window.devicePixelRatio || 1, calidad === "baja" ? 1.5 : 2);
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
      if (coloso && !coloso.muerto) animarColoso(coloso, dt);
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

    // Piezas visuales de los enemigos (solo lee el estado): rotor del explorador y base fija de la torreta (D8); destello
    // de la punta de los misiles a 3 Hz (reloj de simulación; ≤ 3 Hz por fotosensibilidad, D11 y wow §2.6).
    function animarEnemigos(t) {
      const encendido = Math.floor(t * 6) % 2 === 0;
      for (const b of balas) if (b.guiado && b.malla.children[0]) b.malla.children[0].visible = encendido;
      for (const e of enemigos) {
        if (e.tipo === "asalto" || e.tipo === "elite") posarCuerpo(e);
        const pieza = e.grupo.userData.pieza; if (!pieza) continue;
        if (e.tipo === "torreta") pieza.rotation.y = -e.grupo.rotation.y; else pieza.rotation.y = t * 7 + e.fase;
      }
    }

    // Telégrafos del cuerpo a cuerpo (solo lee e.prep, e.cargaPrep, e.cargando y las posiciones): al preparar el golpe
    // (PREP_GOLPE s) el cuerpo se echa atrás y sube; al preparar la carga (PREP_CARGA s) el élite se agacha y se echa
    // atrás; durante la carga se inclina hacia donde corre. Se pone en el cuerpo y el ojo (hijos 0 y 1) como desfase
    // sobre su pose de reposo, guardada en userData.base la primera vez (wow §2.1: desfases, no posiciones); el grupo,
    // el escudo (lo gira la lógica) y los temporizadores no se tocan. Coste 0: también en baja.
    function posarCuerpo(e) {
      const cuerpo = e.grupo.children[0], ojo = e.grupo.children[1];
      if (!cuerpo || !ojo) return;
      const p = e.grupo.position;
      let ux = jugador.pos.x - p.x, uz = jugador.pos.z - p.z;
      const d = Math.hypot(ux, uz) || 1;
      ux /= d; uz /= d;
      let a = 0, alto = 0, aplastar = 1;
      if (e.prep > 0) {
        const k = sat01(1 - e.prep / PREP_GOLPE);
        a = -0.38 * k; alto = 0.14 * k;
      } else if (e.cargaPrep > 0) {
        const k = sat01(1 - e.cargaPrep / PREP_CARGA);
        a = -0.3 * k; aplastar = 1 - 0.16 * k;
      } else if (e.cargando > 0) {
        a = 0.32; ux = e.dirX; uz = e.dirZ;
      }
      for (const m of [cuerpo, ojo]) {
        let b = m.userData.base;
        if (!b) b = m.userData.base = { rx: m.rotation.x, ry: m.rotation.y, rz: m.rotation.z, y: m.position.y, sx: m.scale.x, sy: m.scale.y, sz: m.scale.z };
        m.rotation.set(b.rx + a * uz, b.ry, b.rz - a * ux);
        m.position.y = b.y + alto;
        m.scale.set(b.sx, b.sy * aplastar, b.sz);
      }
    }

    function bucle(ahora) {
      if (destruido) return;
      const crudo = ultimoT === null ? 0 : ahora - ultimoT;
      const dt = Math.min(0.05, Math.max(0, crudo / 1000));
      ultimoT = ahora;
      if (!pausado && !terminado && !modoPaso) avanzar(dt);
      actualizarCamara();
      if (matPuntos) matPuntos.uniforms.uT.value = tiempo;   // tiempo de simulación: capturas deterministas
      if (animarArte) animarArte(tiempo);
      animarEnemigos(tiempo);
      if (renderer) renderer.render(escena, camara);
      if (renderer) medirFotograma(ahora, crudo);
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
