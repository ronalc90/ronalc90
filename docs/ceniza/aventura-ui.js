// Ceniza · interfaz 2D de la aventura (FASE 1): salas, plataformas, combate, cofres, fogatas y jefes.
// Script clásico (sin módulos ES): define globalThis.CenizaAventuraUI.
// Canvas de 960 x 540 con el suelo en y = 440 (docs/ceniza-diseno.md, secciones 2 y 6).
//
// Reparto de responsabilidades:
// - La lógica de partida (XP, núcleos, cofres, puertas, muerte, fogata, equipo) es de
//   CenizaAventuraNucleo (docs/ceniza/aventura-nucleo.js). Esta interfaz solo traduce
//   entradas a llamadas del núcleo y dibuja el resultado. Nunca cambia campos a mano,
//   salvo el personaje (ver sincronizarPanel).
// - Salas, plataformas, puertas, cofres y enemigos: CenizaMundo (docs/ceniza/mundo.js).
// - Panel de personaje, equipo y forja (en la fogata): CenizaPersonaje.
// - Armas, daños y cadencias: CenizaDatos. Fase 3D: Ceniza3D (docs/ceniza/shooter3d.js), si está cargado.
//
// Uso:
//   const control = CenizaAventuraUI.montar({
//     contenedor,           // HTMLElement obligatorio
//     partida,              // estado de CenizaAventuraNucleo (crearPartida o deserializar). Una partida en
//                           // «victoria» abre el cuadro final (si falta), el resumen y onVictoria: es el registro
//                           // pendiente de una victoria recargada durante la caída del Coloso
//     onGuardar(partida),   // al encender una fogata (E), tras cada cambio de progreso, al vencer a un jefe, al
//                           // entrar en la fase 3D y en cada sector 3D; siempre con sala = última fogata
//     onSala(salaId),       // opcional: al cruzar una puerta, con la sala nueva (no guarda nada)
//     onFase3D(partida),    // al entrar en la fase 3D, antes de arrancar Ceniza3D (puede devolver la promesa de carga)
//     onVictoria(partida),  // al derrotar al Coloso final
//     onSalir(),            // al elegir Salir en el menú de pausa
//   });
//   control.pausar(); control.reanudar(); control.destruir(); control.estado();
//
// Controles: A/D o flechas para moverse, W o espacio para saltar, J para atacar con el arma
// activa, K para esquivar, 1 a 4 para cambiar de arma (hoja, arco, martillo, lanza; las no
// compradas están bloqueadas), E para interactuar (cofre, puerta, fogata, secreto), Q para usar una
// curación, R para lanzar una bomba, Escape o P para pausa. Salto, ataque y esquiva tienen búfer de
// entrada (salto 0,12 s, coyote 0,10 s, ataque y esquiva 0,15 s; FISICA). Los botones táctiles solo
// aparecen en pantallas táctiles. En táctil, la leyenda de controles usa los nombres de esos botones
// (LEYENDA_TACTIL).
//
// Historia: docs/ceniza/historia.js (CenizaHistoria) se carga antes de este archivo. Los momentos
// (despertar, zona, jefe, fogata, fase 3D y final) abren un cuadro de diálogo que pausa la aventura;
// Enter, Espacio, E o Continuar pasan la línea. Cada momento se muestra una sola vez (partida.historia).
// El guardado va a la última fogata encendida (docs/ceniza-diseno.md, 10.1): ver guardarProgreso.
//
// Ayudas (partida.ayudas, validado por CenizaAventuraNucleo): en una partida sin «controles» vista, el
// cuadro de controles sale tras el despertar y la zona 1; Enter, Espacio o Escape lo cierran. «Controles»
// en el menú de pausa lo reabre. En la primera zona hay tres pistas, una vez por partida: llegar a la
// fogata, acercarse a un cofre sin abrir y tener un enemigo cerca. Salen en su propia línea, no en el
// aviso del HUD. Son de interfaz: no cambian la lógica de la partida.
//
// Gancho de pruebas: globalThis.CENIZA_TEST solo existe si el parámetro de URL prueba vale "1" (?prueba=1).
// Expone estado(), avanzar(segundos), entrarSala(salaId), matarEnemigosDeSala(), vencerJefe(jefeId),
// enemigos(), secretosDisponibles() y cooldownArma() (solo lectura), colocar(x, y) (mueve al viajero) y
// preparar(datos) (PV del jefe, posición de un enemigo, un proyectil, consumibles; ver prepararPrueba).
// estado() incluye ayudas (ids vistos), pista (texto de la pista visible, o ""), usos, consumibles,
// sector3d, sectores3d, tiempoJugado, esperaFinal (s que faltan para cerrar la fase 3D tras la caída o la victoria,
// o null) y resumen (datos del resumen de la victoria mientras se muestra, o null).
//
// Final de la fase 3D (D17): tras caer o vencer al Coloso, la fase 3D sigue a la vista 4,5 s (con su panel) antes de
// volver a la fogata o de abrir el cuadro final. Tras el final, un resumen (tiempo, bajas, armas favoritas, XP y nivel)
// con Epílogo y Volver al título (onSalir). En la pausa, «Volver a la fase 3D» si la partida está en ella.
//
// Pausa y medición: la pausa (Escape o P) no avanza el tiempo de simulación. El tiempo se
// cuenta en fotogramas fijos de 1/60 s, así que avanzar(segundos) es determinista con la misma semilla.
//
// CALIBRACION (más abajo) recoge valores PROVISIONALES: el diseño no fija PV, daño ni ritmo
// de los enemigos ni de los jefes de FASE 1, ni la velocidad de esquiva. Hay que revisarlos en prototipo.

(function () {
  "use strict";

  const M = globalThis.CenizaMundo;
  const D = globalThis.CenizaDatos;
  const N = globalThis.CenizaAventuraNucleo;
  const PERSONAJE = globalThis.CenizaPersonaje;
  const CH = globalThis.CenizaHistoria;
  if (!M || !D || !N || !PERSONAJE || !CH) {
    throw new Error("aventura-ui.js necesita datos.js, mundo.js, personaje-ui.js, aventura-nucleo.js e historia.js cargados antes");
  }

  const VERSION = "0.1.0";
  const W = M.W;
  const H = M.H;
  const SUELO = M.GROUND;           // y del suelo (440)
  const PASO = 1 / 60;              // fotograma de simulación (s), como en shooter3d.js
  const TOPE_FRAME = 0.1;           // s máximos que avanza un fotograma de pantalla

  // Colores del juego: tinta, hueso, ámbar y carmesí (como personaje-ui.js).
  const COLOR = Object.freeze({
    fondo: "#0b0807",
    piedra: "#2a201b",
    piedraClara: "#4a3b32",
    puerta: "#140f0c",
    texto: "#f3e9d8",
    suave: "#b9b2a6",
    acento: "#e06b2d",
    alerta: "#ff8a80",
    carmesi: "#b3262b",
    ambar: "#f2a541",
    cristal: "#9fc9d8",
    cofre: "#7a5238",
    cofreAbierto: "#3b2d26",
    enemigo: "#7a5a48",
    enemigoElite: "#c98a1b",
    disparo: "#ff8a80",
  });

  // Física del viajero y tiempos de la interfaz (px y segundos). No son valores del diseño.
  const FISICA = Object.freeze({
    gravedad: 2000,         // px/s²
    caidaMax: 1400,         // px/s
    // Velocidad inicial del salto. Con gravedad 2000 y pasos de 1/60 s la altura real es ≈ 116,7 px (la fórmula
    // continua v²/2g da 122,5 px, pero el paso discreto pierde unos 6). Con 680 era de 110,0 px y las plataformas
    // a 110 px quedaban con margen 0 (B05, B06): mundo.test.mjs comprueba el alcance con esta física.
    saltoV: 700,
    caidaGolpeV: 1100,      // caída del martillo en el aire
    andar: 220,             // px/s, antes de multiplicar por la velocidad del personaje
    esquivaV: 640,          // px/s durante la esquiva
    esquivaT: 0.16,         // duración de la esquiva
    esquivaCd: 0.8,         // espera entre esquivas
    empujeV: 260,           // px/s del empuje al recibir daño
    empujeT: 0.18,
    invulnerableT: 0.7,     // tras recibir daño
    cofreT: 0.6,            // animación de cofre: el mundo se detiene
    muerteT: 1.5,           // pantalla de caída antes de volver a la fogata
    avisoT: 3,              // permanencia de un mensaje en el HUD
    comboT: 0.6,            // ventana para encadenar golpes de la hoja
    // Búfer de entrada (decisión 5 del dueño, CTL-09): los mismos valores que la arena (docs/index.html).
    bufSaltoT: 0.12,        // un salto pulsado hasta 0,12 s antes de aterrizar sale al aterrizar
    coyoteT: 0.10,          // tras dejar de pisar una plataforma sin saltar, aún se puede saltar 0,10 s
    bufAccionT: 0.15,       // ataque y esquiva pulsados durante el enfriamiento esperan 0,15 s
    entradaInvT: 0.5,       // invulnerabilidad al entrar en una sala (AV-14)
    // Final de un intento 3D (D17, decisión 11 del dueño): la caída del Coloso o la del viajero se ven (con el panel
    // «Coloso derrotado» o «Has caído» de la fase 3D: tiempo, XP y bajas) antes del cuadro final o de volver a la fogata.
    finalVistaT: 4.5,
  });

  // Ayudas de la interfaz (cuadro de controles y pistas): tiempos y distancias de la interfaz, no del juego.
  const AYUDA = Object.freeze({
    pistaT: 6,              // s que una pista queda en su línea
    enemigoDist: 200,       // px horizontales para la pista de ataque
    cofreDist: 150,         // px horizontales para la pista de cofre
    alturaDist: 60,         // px verticales máximos para las pistas de enemigo y de cofre
  });

  // Caja del viajero: x es el centro y y los pies (mismo criterio que mundo.js).
  const VIAJERO = Object.freeze({ ancho: 28, alto: 52, xMin: 14, xMax: W - 14 });

  const ARMAS_2D = Object.freeze(["hoja", "arco", "martillo", "lanza"]);
  const ARMAS_COMPRABLES = Object.freeze(Object.keys(N.COSTO_ARMA));   // las del costo de la fogata; la hoja viene con el viajero
  const TECLA_ARMA = Object.freeze({ "1": "hoja", "2": "arco", "3": "martillo", "4": "lanza" });
  const NOMBRE_ARMA = Object.freeze({ hoja: "Hoja", arco: "Arco", martillo: "Martillo", lanza: "Lanza" });
  // Armas de la fase 3D, para el resumen de la victoria (arma favorita: la del resumen de Ceniza3D con más bajas).
  const ARMAS_3D = Object.freeze(["rifle", "escopeta", "plasma"]);
  const NOMBRE_ARMA_3D = Object.freeze({ rifle: "Rifle", escopeta: "Escopeta", plasma: "Plasma" });
  // Aviso al volver a la fogata tras caer en la fase 3D: dice dónde está el botón para volver (D17).
  const AVISO_CAIDA_3D = "Caíste en la fase 3D: vuelves a la última fogata. «Volver a la fase 3D» está en la fogata y en la pausa.";
  // Aviso del panel «Has caído» de la fase 3D: su XP es la de todo el intento, pero solo se conserva la de los
  // sectores superados (FL-10, AV-13).
  const AVISO_XP_CAIDA_3D = "La XP del sector a medias se pierde: solo se conserva la de los sectores superados.";
  // Aviso fijo al reabrir una partida guardada en la fase 3D (autoguardado de DEC-8): aparece en 2D en la última
  // fogata y tiene que saber cómo volver. Se queda hasta el siguiente aviso o hasta entrar en la 3D.
  const AVISO_DESCARGA_3D = "No se pudo descargar la fase 3D; pulsa «Volver a la fase 3D» para reintentar.";
  const AVISO_FASE_3D = "Tu partida sigue en la fase 3D: «Volver a la fase 3D» está en la fogata y en la pausa.";
  // Adjetivo de «bloqueada» por arma: concuerda con el nombre (Arco y Martillo masculinos, Hoja y Lanza femeninos).
  const BLOQUEADA = Object.freeze({ hoja: "bloqueada", arco: "bloqueado", martillo: "bloqueado", lanza: "bloqueada" });
  // Forma femenina de cada rareza para «pieza X de ranura» (pieza es femenino).
  const RAREZA_FEMENINA = Object.freeze({ comun: "común", poco_comun: "poco común", raro: "rara", epico: "épica", legendario: "legendaria" });
  const NOMBRE_RANURA = Object.freeze({
    arma: "arma", casco: "casco", pecho: "pecho", piernas: "piernas", botas: "botas",
    accesorio1: "accesorio 1", accesorio2: "accesorio 2",
  });
  const NOMBRE_ATRIBUTO = Object.freeze({
    vida: "Vida", dano: "Daño", armadura: "Armadura", velocidad: "Velocidad", suerte: "Suerte",
  });
  // Leyenda de controles [tecla, qué hace]: teclado en escritorio y nombres de los botones táctiles en móvil.
  const LEYENDA_TECLADO = Object.freeze([
    ["A / D o flechas", "Moverse a la izquierda y a la derecha."],
    ["W o Espacio", "Saltar."],
    ["J", "Atacar con el arma activa."],
    ["K", "Esquivar. No recibes daño mientras dura el movimiento."],
    ["1 a 4", "Cambiar de arma: 1 Hoja, 2 Arco, 3 Martillo, 4 Lanza. Las que no has comprado están bloqueadas: se compran en una fogata."],
    ["E", "Interactuar: abrir cofres, cruzar puertas, encender fogatas y recoger secretos."],
    ["Q", "Usar una curación: recupera el 40 % de la vida."],
    ["R", "Lanzar una bomba: daña a los enemigos cercanos."],
    ["Escape o P", "Pausa."],
  ]);
  const LEYENDA_TACTIL = Object.freeze([
    ["Izquierda y Derecha", "Moverse."],
    ["Saltar", "Saltar."],
    ["Atacar", "Atacar con el arma activa."],
    ["Esquivar", "Esquivar. No recibes daño mientras dura el movimiento."],
    ["Arma", "Pasa a la siguiente arma comprada. También puedes tocar 1 a 4 en la barra."],
    ["E", "Interactuar: abrir cofres, cruzar puertas, encender fogatas y recoger secretos."],
    ["Curar", "Usar una curación: recupera el 40 % de la vida."],
    ["Bomba", "Lanzar una bomba: daña a los enemigos cercanos."],
    ["||", "Pausa."],
  ]);

  // Geometría de las armas 2D (docs/ceniza-diseno.md, 6.1). Daños y cadencias salen de CenizaDatos.
  const ARMA = Object.freeze({
    hoja: Object.freeze({
      alcance: Object.freeze([70, 70, 86]),  // px por golpe (golpes 1, 2 y 3)
      aumentoAlcance: 0.2,                   // +20 % por maestría
      altura: 60,
      ondaV: 640,                            // px/s de la onda del golpe 3
      ondaT: 0.42,
      ondaAncho: 26,
      ondaAlto: 40,
    }),
    arco: Object.freeze({
      flechaV: 980,           // px/s (docs 6.1)
      flechaT: 0.8,           // s de vuelo: ≈784 px
      ancho: 18,
      separacion: 12,         // px verticales entre flechas de una ráfaga
    }),
    martillo: Object.freeze({
      radio: 84,              // px, en el suelo
      aumentoRadio: 0.25,     // +25 % por maestría
      radioCaida: 120,        // px, en la caída desde el aire
      ondaV: 470,             // px/s de las dos ondas de suelo
      cadenciaCaida: 0.9,     // s (docs 6.1)
      ondaAncho: 26,
      ondaAlto: 26,
      ondaVida: 1.2,
    }),
    lanza: Object.freeze({
      alcance: 240,           // px (docs 6.1)
      aumentoAlcance: 0.1,    // +10 % por maestría
      velocidad: 1100,        // px/s del proyectil
      cadenaRadio: 210,       // px entre saltos de la cadena
      cadenaFactor: 0.6,      // la cadena hace el 60 % del daño
      cadenaBase: 2,          // saltos base, más la maestría
    }),
  });

  // CALIBRACION PROVISIONAL. El diseño no fija PV, daño ni ritmo de los enemigos y jefes de FASE 1.
  // Estos valores son de la interfaz y deben revisarse en prototipo (ver las notas de la entrega).
  const CALIBRACION = Object.freeze({
    enemigos: Object.freeze({
      arenero: Object.freeze({ vida: 30, dano: 8, patron: "patrulla", velocidad: 60 }),
      escarabajo: Object.freeze({ vida: 70, dano: 14, patron: "embestida", velocidad: 70 }),
      reflejo: Object.freeze({
        vida: 26, dano: 8, patron: "patrulla", velocidad: 60,
        disparo: Object.freeze({ cada: 2.4, velocidad: 260, dano: 8 }),
      }),
      astilla: Object.freeze({ vida: 80, dano: 14, patron: "embestida", velocidad: 70 }),
      brasa: Object.freeze({ vida: 30, dano: 9, patron: "patrulla", velocidad: 60 }),
      crisol: Object.freeze({ vida: 85, dano: 15, patron: "embestida", velocidad: 70 }),
      oxidado: Object.freeze({ vida: 36, dano: 9, patron: "patrulla", velocidad: 60 }),
      carronero: Object.freeze({ vida: 90, dano: 15, patron: "embestida", velocidad: 70 }),
    }),
    enemigoAviso: 0.6,           // s de aviso antes de embestir
    enemigoEmbestidaV: 420,      // px/s de la embestida
    enemigoEmbestidaT: 0.45,
    enemigoEspera: 1.6,          // s entre embestidas
    enemigoDeteccion: 260,       // px horizontales para detectar al viajero
    jefes: Object.freeze({
      "guardian-duna": Object.freeze({ vida: 420, dano: 16, ataques: Object.freeze(["onda", "embestida", "disparos"]) }),
      "centinela-cristal": Object.freeze({ vida: 520, dano: 16, ataques: Object.freeze(["disparos", "embestida", "salto"]) }),
      // saltoDirigido (B08): sin embestida, el Forjador no se movía de x = 480; su salto cae en la x del viajero.
      forjador: Object.freeze({ vida: 640, dano: 18, ataques: Object.freeze(["onda", "salto", "disparos"]), saltoDirigido: true }),
      "guardian-chatarra": Object.freeze({ vida: 760, dano: 18, ataques: Object.freeze(["embestida", "salto", "onda", "disparos"]) }),
    }),
    fasesJefe: Object.freeze([0.66, 0.33]),        // fracción de PV a la que empieza la fase 2 y la 3
    cdJefe: Object.freeze([1.6, 1.2, 0.9]),        // s de espera entre ataques en cada fase
    velocidadJefe: Object.freeze([1, 1.15, 1.3]),  // multiplicador de velocidad por fase
    telegrafo: 0.7,              // s aviso antes de cada ataque del jefe
    recuperacionJefe: 0.6,       // s de pausa tras cada ataque
    embestidaV: 380,             // px/s del jefe al embestir
    embestidaT: 0.6,
    ondaV: 340,                  // px/s de cada onda de suelo del jefe
    ondaAlto: 36,                // las ondas se saltan con el viajero en el aire
    danoAtaque: 14,              // daño de una onda
    disparoV: 300,               // px/s de los disparos dirigidos
    disparoDano: 10,
    disparoN: 3,                 // disparos por ráfaga
    saltoV: 760,                 // velocidad de subida del salto del jefe
    saltoRadio: 150,             // px del impacto al caer
    saltoDano: 18,
    jefeAncho: 110,
    jefeAlto: 130,
  });

  // ----------------------------------------------------------------- utilidades
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const clonar = (x) => JSON.parse(JSON.stringify(x));
  const redondear2 = (v) => Math.round(v * 100) / 100;
  // Segundos enteros como «1 h 02 min 05 s», «12 min 05 s» o «45 s».
  function formatoTiempo(segundos) {
    const t = Math.max(0, Math.floor(Number(segundos) || 0));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sg = t % 60;
    const dos = (n) => String(n).padStart(2, "0");
    if (h > 0) return h + " h " + dos(m) + " min " + dos(sg) + " s";
    if (m > 0) return m + " min " + dos(sg) + " s";
    return sg + " s";
  }
  const signo = (v) => (v < 0 ? -1 : 1);

  // Caja alineada con los ejes a partir del centro en x y de los pies en y.
  const caja = (x, y, ancho, alto) => ({ x0: x - ancho / 2, x1: x + ancho / 2, y0: y - alto, y1: y });
  const solapa = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  const distancia = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  // Generador determinista (mulberry32) de las tiradas de cofres y secretos: una semilla reproduce la partida.
  function crearRng(semilla) {
    let s = (Number(semilla) >>> 0) || 0x9e3779b9;
    return function rng() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Semilla de un generador auxiliar: la de la partida mezclada con un texto (FNV-1a de 32 bits).
  // Cada secreto y cada cofre tiene su propia tirada y se repite con la misma semilla (AV-15).
  function derivarSemilla(semilla, texto) {
    let h = (Number(semilla) >>> 0) ^ 2166136261;
    for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  // ----------------------------------------------------------------- historia (textos de historia.js)
  // Claves de momento (partida.historia): inicio, zona:N, jefe:X, jefe:X:caida, fogata:N, fogata:morir,
  // 3d:entrada, 3d:S1, 3d:S2, 3d:S3, 3d:coloso:N (N de 1 a 3) y final. Devuelven sus rutas de texto y su título.
  const NOMBRE_FASE_COLOSO = Object.freeze(["Ojo expuesto", "Brazos", "Núcleo"]);
  const esJefe = (id) => Object.prototype.hasOwnProperty.call(M.TIPOS_ENEMIGO, id) && M.TIPOS_ENEMIGO[id].clase === "jefe";

  // Rutas de CenizaHistoria.texto para un momento, o null si la clave no existe.
  function rutasHistoria(clave) {
    const p = String(clave).split(":");
    if (clave === "inicio") return CH.inicio.map((_, i) => "inicio." + i);
    if (p[0] === "zona" && p.length === 2 && /^[1-4]$/.test(p[1])) {
      return ["zonas." + p[1] + ".entrada.0", "zonas." + p[1] + ".entrada.1"];
    }
    if (p[0] === "jefe" && esJefe(p[1])) {
      if (p.length === 2) return ["jefes." + p[1] + ".antesDelCombate"];
      if (p.length === 3 && p[2] === "caida") {
        return ["jefes." + p[1] + ".alCaer", "zonas." + M.TIPOS_ENEMIGO[p[1]].zona + ".trasJefe"];
      }
    }
    if (clave === "fogata:morir") return ["fogatas.4"];
    if (p[0] === "fogata" && p.length === 2 && /^[1-4]$/.test(p[1])) return ["fogatas." + (Number(p[1]) - 1)];
    if (p[0] === "3d" && p.length === 2) {
      if (p[1] === "entrada") return ["fase3D.entrada"];
      if (p[1] === "S1" || p[1] === "S2" || p[1] === "S3") return ["fase3D." + p[1]];
    }
    if (p[0] === "3d" && p.length === 3 && p[1] === "coloso" && /^[1-3]$/.test(p[2])) {
      return ["fase3D.coloso." + (Number(p[2]) - 1)];
    }
    if (clave === "final") return ["final.victoria.0", "final.victoria.1", "final.pregunta"];
    return null;
  }

  // Título del cuadro para cada momento: despertar, zona, jefe, fogata, sector o fase del Coloso, o final.
  function tituloHistoria(clave) {
    const p = String(clave).split(":");
    if (clave === "inicio") return "Acto I · Despertar";
    if (p[0] === "zona") return "Zona " + p[1] + " · " + CH.nombres.zonas[p[1]];
    if (p[0] === "jefe") return "Jefe · " + CH.nombres.jefes[p[1]];
    if (clave === "fogata:morir") return "Fogata · De vuelta";
    if (p[0] === "fogata") return "Fogata · " + CH.nombres.zonas[p[1]];
    if (p[0] === "3d" && p[1] === "coloso") return "Fase 3D · Coloso final: " + NOMBRE_FASE_COLOSO[Number(p[2]) - 1];
    if (p[0] === "3d" && p[1] === "entrada") return "Fase 3D · Entrada a la cabina";
    if (p[0] === "3d") return "Fase 3D · " + CH.nombres.sectores[p[1]];
    return "Final";
  }

  // Marcadores de la historia: nombre del viajero (vacío si es el de por defecto, para que
  // historia.js escriba «viajero») y los ids de traje y visor de datos.js.
  function datosHistoria(personaje) {
    return {
      nombre: personaje.nombre === D.personajePorDefecto().nombre ? "" : personaje.nombre,
      traje: personaje.traje.color,
      visor: personaje.visor.color,
    };
  }

  // Líneas { titulo, texto } de un momento ya sustituidas. Lanza RangeError si la clave no existe.
  function lineasHistoria(clave, personaje) {
    const rutas = rutasHistoria(clave);
    if (rutas === null) throw new RangeError("Momento de historia desconocido: " + clave);
    const datos = datosHistoria(personaje);
    const titulo = tituloHistoria(clave);
    return rutas.map((ruta) => ({ titulo, texto: CH.texto(ruta, datos) }));
  }

  // Pruebas (DEC-7, P1-#97): true solo si el parámetro «prueba» de la URL vale exactamente "1" (?prueba=1, también
  // junto a otros parámetros). ?noprueba=10, ?prueba=10 o #prueba=1 no lo activan. Igual que shooter3d.js y que
  // window.__ceniza en docs/index.html.
  function pruebaActiva() {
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
    } catch (e) {
      return false;
    }
  }

  // Dispositivo táctil: se decide al montar. Sin pantalla táctil no se crean los botones.
  function esTactil() {
    const nav = globalThis.navigator;
    return Boolean((nav && nav.maxTouchPoints > 0) || "ontouchstart" in globalThis);
  }

  // ----------------------------------------------------------------- enemigos
  // Límites de patrulla: la plataforma sobre la que está el punto de apoyo (x, y).
  function limitesDe(sala, x, y) {
    for (const p of sala.plataformas) {
      if (Math.abs(p.y - y) <= 1 && x >= p.x && x <= p.x + p.w) {
        return { izq: p.x + 16, der: p.x + p.w - 16 };
      }
    }
    return { izq: 16, der: W - 16 };
  }

  function crearEnemigo(sala, tipo, x, y) {
    const clase = M.TIPOS_ENEMIGO[tipo].clase;
    const cal = CALIBRACION.enemigos[tipo];
    const elite = clase === "elite";
    return {
      tipo, clase, x, y,
      ancho: elite ? 44 : 34,
      alto: elite ? 52 : 40,
      vida: cal.vida,
      vidaMax: cal.vida,
      dano: cal.dano,
      patron: cal.patron,
      velocidad: cal.velocidad,
      disparo: cal.disparo || null,
      cdDisparo: cal.disparo ? cal.disparo.cada : 0,
      lim: limitesDe(sala, x, y),
      ultimoGolpePor: null,  // arma 2D del último golpe recibido (cuenta usos para la maestría)
      dir: 1,
      estado: "patrulla",   // patrulla | aviso | embestida | recuperacion
      t: 0,
      espera: 0,            // s hasta poder embestir otra vez
      flash: 0,
      muerto: false,
    };
  }

  // Un fotograma de enemigo común o élite: patrulla, embestida (élite) y disparo (reflejo).
  // Los proyectiles nuevos se añaden a `disparos`. El daño por contacto lo resuelve el motor.
  function actualizarEnemigo(e, viajero, dt, disparos) {
    e.flash = Math.max(0, e.flash - dt);
    e.espera = Math.max(0, e.espera - dt);
    if (e.disparo) e.cdDisparo = Math.max(0, e.cdDisparo - dt);
    const dx = viajero.x - e.x;
    const cerca = Math.abs(dx) < CALIBRACION.enemigoDeteccion && Math.abs(viajero.y - e.y) < 90;

    if (e.estado === "patrulla") {
      e.x += e.dir * e.velocidad * dt;
      if (e.x <= e.lim.izq) { e.x = e.lim.izq; e.dir = 1; }
      if (e.x >= e.lim.der) { e.x = e.lim.der; e.dir = -1; }
      if (e.patron === "embestida" && cerca && e.espera <= 0) {
        e.estado = "aviso";
        e.t = 0;
        e.dir = signo(dx);
      }
      if (e.disparo && e.cdDisparo <= 0 && Math.abs(dx) < 420) {
        e.cdDisparo = e.disparo.cada;
        disparos.push({
          origen: "enemigo", tipo: "disparo", x: e.x, y: e.y - 26,
          vx: signo(dx) * e.disparo.velocidad, vy: 0, ancho: 14, alto: 8,
          dano: e.disparo.dano, vida: 2.5, perfora: false, golpeados: [],
        });
      }
    } else if (e.estado === "aviso") {
      e.t += dt;
      if (e.t >= CALIBRACION.enemigoAviso) { e.estado = "embestida"; e.t = 0; }
    } else if (e.estado === "embestida") {
      e.x = clamp(e.x + e.dir * CALIBRACION.enemigoEmbestidaV * dt, e.lim.izq, e.lim.der);
      e.t += dt;
      if (e.t >= CALIBRACION.enemigoEmbestidaT) {
        e.estado = "recuperacion";
        e.t = 0;
        e.espera = CALIBRACION.enemigoEspera;
      }
    } else {
      e.t += dt;
      if (e.t >= 0.5) { e.estado = "patrulla"; e.t = 0; }
    }
  }

  // ----------------------------------------------------------------- jefes
  function crearJefe(tipo, x) {
    const cal = CALIBRACION.jefes[tipo];
    return {
      tipo,
      nombre: M.TIPOS_ENEMIGO[tipo].nombre,
      x, y: SUELO, vy: 0, enAire: false,
      ancho: CALIBRACION.jefeAncho,
      alto: CALIBRACION.jefeAlto,
      vida: cal.vida,
      vidaMax: cal.vida,
      dano: cal.dano,
      ataques: cal.ataques,
      saltoDirigido: cal.saltoDirigido === true,
      saltoVx: 0,           // px/s horizontales durante un salto dirigido
      indice: 0,            // próximo ataque de la lista (rota en orden)
      fase: 1,
      dir: -1,
      estado: "espera",     // espera | aviso | ataque | recuperacion
      ataque: null,         // nombre del ataque en curso
      t: 0,                 // s en el estado actual
      cd: 1.2,              // s de espera antes del primer ataque
      flash: 0,
      muerto: false,
    };
  }

  // Fase del jefe según sus PV relativos (CALIBRACION.fasesJefe).
  function faseDeJefe(j) {
    const f = j.vida / j.vidaMax;
    if (f <= CALIBRACION.fasesJefe[1]) return 3;
    if (f <= CALIBRACION.fasesJefe[0]) return 2;
    return 1;
  }

  // Dispara el ataque elegido al terminar el aviso. Los proyectiles nuevos van a `disparos`.
  function iniciarAtaque(j, viajero, vel, disparos) {
    j.estado = "ataque";
    j.t = 0;
    const dx = viajero.x - j.x;
    if (j.ataque === "embestida") {
      j.dir = signo(dx);
    } else if (j.ataque === "onda") {
      for (const d of [-1, 1]) {
        disparos.push({
          origen: "enemigo", tipo: "onda", x: j.x + d * 40, y: SUELO - CALIBRACION.ondaAlto / 2,
          vx: d * CALIBRACION.ondaV * vel, vy: 0,
          ancho: 26, alto: CALIBRACION.ondaAlto,
          dano: CALIBRACION.danoAtaque, vida: 3, perfora: false, golpeados: [],
        });
      }
    } else if (j.ataque === "disparos") {
      const bx = j.x;
      const by = j.y - 80;
      const base = Math.atan2(viajero.y - 26 - by, viajero.x - bx);
      const n = CALIBRACION.disparoN;
      for (let i = 0; i < n; i++) {
        const a = base + (i - (n - 1) / 2) * 0.2;
        disparos.push({
          origen: "enemigo", tipo: "bola", x: bx, y: by,
          vx: Math.cos(a) * CALIBRACION.disparoV * vel,
          vy: Math.sin(a) * CALIBRACION.disparoV * vel,
          ancho: 14, alto: 14, dano: CALIBRACION.disparoDano, vida: 3, perfora: false, golpeados: [],
        });
      }
    } else if (j.ataque === "salto") {
      j.enAire = true;
      j.vy = -CALIBRACION.saltoV * vel;
      // Salto dirigido: cae en la x que tenía el viajero al despegar (dentro de la sala). Tiempo de vuelo del
      // salto parabólico: 2·v0/g.
      j.saltoVx = 0;
      if (j.saltoDirigido) {
        const destino = clamp(viajero.x, 60, W - 60);
        const vuelo = (2 * CALIBRACION.saltoV * vel) / FISICA.gravedad;
        j.saltoVx = (destino - j.x) / vuelo;
      }
    }
  }

  function terminarAtaque(j) {
    j.estado = "recuperacion";
    j.t = 0;
    j.ataque = null;
  }

  // Un fotograma del jefe: fases, ataques en orden, salto con impacto y pausas.
  // Empuja a `eventos` los daños al viajero ({tipo:"dano"}), los cambios de fase ({tipo:"fase"})
  // y los efectos visuales ({tipo:"efecto"}). Los proyectiles nuevos van a `disparos`.
  function actualizarJefe(j, viajero, dt, disparos, eventos) {
    j.flash = Math.max(0, j.flash - dt);
    const fase = faseDeJefe(j);
    if (fase !== j.fase) {
      j.fase = fase;
      eventos.push({ tipo: "fase", fase });
    }
    const vel = CALIBRACION.velocidadJefe[j.fase - 1];

    if (j.enAire) {
      j.vy += FISICA.gravedad * dt;
      j.y += j.vy * dt;
      if (j.saltoVx !== 0) j.x = clamp(j.x + j.saltoVx * dt, 60, W - 60);
      if (j.y >= SUELO) {
        j.y = SUELO;
        j.vy = 0;
        j.enAire = false;
        j.saltoVx = 0;
        if (Math.abs(viajero.x - j.x) <= CALIBRACION.saltoRadio && viajero.enSuelo) {
          eventos.push({ tipo: "dano", cantidad: CALIBRACION.saltoDano, origenX: j.x });
        }
        eventos.push({ tipo: "efecto", x: j.x, y: SUELO, radio: CALIBRACION.saltoRadio });
        terminarAtaque(j);
      }
    }

    j.t += dt;
    if (j.estado === "espera") {
      j.cd -= dt;
      j.dir = signo(viajero.x - j.x);
      if (j.cd <= 0) {
        j.ataque = j.ataques[j.indice % j.ataques.length];
        j.indice += 1;
        j.estado = "aviso";
        j.t = 0;
      }
    } else if (j.estado === "aviso") {
      if (j.t >= CALIBRACION.telegrafo) iniciarAtaque(j, viajero, vel, disparos);
    } else if (j.estado === "ataque") {
      if (j.ataque === "embestida") {
        j.x = clamp(j.x + j.dir * CALIBRACION.embestidaV * vel * dt, 60, W - 60);
        if (j.t >= CALIBRACION.embestidaT) terminarAtaque(j);
      } else if (j.ataque !== "salto" && j.t >= 0.2) {
        terminarAtaque(j);
      }
    } else if (j.estado === "recuperacion") {
      if (j.t >= CALIBRACION.recuperacionJefe) {
        j.estado = "espera";
        j.t = 0;
        j.cd = CALIBRACION.cdJefe[j.fase - 1];
      }
    }
  }

  // ----------------------------------------------------------------- proyectiles
  // Avanza proyectiles (del viajero y de los enemigos) y descarta los que caducan o salen de la sala.
  // Un proyectil con xMin y xMax (ondas del martillo) desaparece al salir de su superficie.
  function avanzarProyectiles(lista, dt) {
    for (const p of lista) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vida -= dt;
    }
    return lista.filter((p) => p.vida > 0 && p.x > -80 && p.x < W + 80 && p.y > -80 && p.y < H + 80 &&
      (p.xMin === undefined || (p.x >= p.xMin && p.x <= p.xMax)));
  }

  // Caja de un proyectil: x e y son su centro.
  const cajaProyectil = (p) => ({
    x0: p.x - p.ancho / 2, x1: p.x + p.ancho / 2, y0: p.y - p.alto / 2, y1: p.y + p.alto / 2,
  });

  // ----------------------------------------------------------------- dibujo
  // Funciones sin estado: reciben el contexto 2D y dibujan. No cambian la partida.
  const COLOR_ARMA = Object.freeze({ hoja: COLOR.texto, arco: COLOR.ambar, martillo: COLOR.suave, lanza: COLOR.cristal });

  function rectangulo(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }

  function texto(ctx, cadena, x, y, color, tamano, alineacion) {
    ctx.fillStyle = color;
    ctx.font = (tamano || 14) + "px system-ui, sans-serif";
    ctx.textAlign = alineacion || "center";
    ctx.fillText(cadena, x, y);
  }

  function dibujarFondo(ctx, tiempo) {
    rectangulo(ctx, 0, 0, W, H, COLOR.fondo);
    ctx.globalAlpha = 0.12 + 0.03 * Math.sin(tiempo * 0.9);
    rectangulo(ctx, 0, SUELO - 160, W, 160, COLOR.acento);
    ctx.globalAlpha = 1;
  }

  function dibujarPlataformas(ctx, sala) {
    for (const p of sala.plataformas) {
      rectangulo(ctx, p.x, p.y, p.w, p.h, COLOR.piedra);
      rectangulo(ctx, p.x, p.y, p.w, 3, COLOR.piedraClara);
    }
  }

  // Las puertas bloqueadas por un jefe no vencido llevan borde carmesí y aviso.
  function dibujarPuertas(ctx, sala, bloqueada) {
    for (const d of sala.puertas) {
      const cerrada = bloqueada(d);
      rectangulo(ctx, d.x, d.y, d.ancho, d.alto, COLOR.puerta);
      ctx.strokeStyle = cerrada ? COLOR.carmesi : COLOR.piedraClara;
      ctx.lineWidth = 2;
      ctx.strokeRect(d.x + 1, d.y + 1, d.ancho - 2, d.alto - 2);
      if (cerrada) {
        const derecha = d.x > W / 2;
        texto(ctx, "CERRADA", derecha ? d.x + d.ancho : d.x, d.y - 8, COLOR.alerta, 13, derecha ? "right" : "left");
      }
    }
  }

  // Fogata (decisión 2 del dueño): leños cruzados con veta, llama en tres capas (puntas rojas, cuerpo naranja y
  // núcleo claro) que ondula con el tiempo, chispas que suben y se apagan y brillo en el suelo. Apagada (no es la
  // última fogata encendida): leños, brasas que laten y un hilo de humo, sin llama. Solo dibujo: las chispas salen de
  // una semilla propia de cada fogata (su posición), no de Math.random ni de los generadores de la partida.
  const FOGATA = Object.freeze({
    nucleo: "#fff0d0", cuerpo: "#e06b2d", puntas: "#b3262b", chispa: "#ffcf8a", brasa: "#ff7a3c",
    lena: "#5a3a26", veta: "#2f1d12", corte: "#8a6446", humo: "#b9b2a6", chispas: 8,
  });

  // Número en [0, 1) a partir de la semilla de la fogata y un índice (hash entero; mismo valor en cada fotograma).
  function azarFogata(semilla, i) {
    let h = Math.imul((semilla ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  // Lengua de fuego: dos curvas cuadráticas desde la base hasta la punta, que se mece `vaiven` px.
  function lenguaFuego(ctx, cx, base, ancho, alto, vaiven, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx - ancho / 2, base);
    ctx.quadraticCurveTo(cx - ancho * 0.6 + vaiven * 0.4, base - alto * 0.55, cx + vaiven, base - alto);
    ctx.quadraticCurveTo(cx + ancho * 0.6 + vaiven * 0.4, base - alto * 0.55, cx + ancho / 2, base);
    ctx.closePath();
    ctx.fill();
  }

  function dibujarLenos(ctx, x, base) {
    for (const giro of [-0.44, 0.44]) {   // ±25°
      ctx.save();
      ctx.translate(x, base - 6);
      ctx.rotate(giro);
      ctx.fillStyle = FOGATA.lena;
      ctx.fillRect(-24, -4.5, 48, 9);
      ctx.strokeStyle = FOGATA.veta;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-20, -1.5);
      ctx.lineTo(12, -1.5);
      ctx.moveTo(-10, 1.8);
      ctx.lineTo(20, 1.8);
      ctx.stroke();
      ctx.fillStyle = FOGATA.corte;
      ctx.fillRect(giro < 0 ? -24 : 20, -4.5, 4, 9);
      ctx.restore();
    }
  }

  function dibujarFogata(ctx, f, encendida, tiempo) {
    const x = f.x;
    const base = f.y;
    const semilla = (Math.round(x) * 73856093) ^ (Math.round(base) * 19349663);
    // Piedras del borde.
    rectangulo(ctx, x - 24, base - 4, 48, 4, COLOR.piedraClara);
    if (!encendida) {
      dibujarLenos(ctx, x, base);
      // Brasas que laten.
      for (let i = 0; i < 4; i++) {
        const latido = 0.45 + 0.35 * Math.sin(tiempo * 2.6 + i * 1.7);
        ctx.globalAlpha = latido;
        ctx.fillStyle = i % 2 ? FOGATA.puntas : FOGATA.brasa;
        ctx.beginPath();
        ctx.arc(x - 9 + i * 6, base - 6 + (i % 2) * 2, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Hilo de humo.
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = FOGATA.humo;
      ctx.lineWidth = 2;
      ctx.beginPath();
      const meneo = Math.sin(tiempo * 1.3) * 5;
      ctx.moveTo(x, base - 10);
      ctx.quadraticCurveTo(x + 8 + meneo, base - 28, x - 2, base - 44);
      ctx.quadraticCurveTo(x - 10 - meneo, base - 58, x + 3, base - 72);
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    // Brillo en el suelo: dos elipses con transparencia (sin degradados, que cuestan cada fotograma).
    const pulso = 0.85 + 0.15 * Math.sin(tiempo * 5.3);
    for (const [rx, a] of [[70, 0.1], [44, 0.16]]) {
      ctx.globalAlpha = a * pulso;
      ctx.fillStyle = COLOR.ambar;
      ctx.beginPath();
      ctx.ellipse(x, base, rx, rx * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    dibujarLenos(ctx, x, base);
    // Llama: puntas rojas (tres lenguas), cuerpo naranja y núcleo claro.
    const piso = base - 11;
    const ola = (v, fase) => Math.sin(tiempo * v + fase + semilla % 7);
    lenguaFuego(ctx, x - 8, piso, 16, 30 + 5 * ola(8.1, 0.4), 4 * ola(5.2, 1), FOGATA.puntas);
    lenguaFuego(ctx, x + 8, piso, 16, 28 + 5 * ola(7.3, 2.1), 4 * ola(4.7, 3), FOGATA.puntas);
    lenguaFuego(ctx, x, piso, 22, 44 + 6 * ola(6.7, 0), 5 * ola(4.1, 0.7), FOGATA.puntas);
    lenguaFuego(ctx, x, piso, 18, 34 + 5 * ola(9.2, 1.3), 4 * ola(5.9, 2.2), FOGATA.cuerpo);
    lenguaFuego(ctx, x, piso, 9, 18 + 3 * ola(11.4, 0.9), 2 * ola(7.7, 1.8), FOGATA.nucleo);
    // Chispas: cada una sube con su periodo y su fase y se apaga al llegar arriba.
    ctx.fillStyle = FOGATA.chispa;
    for (let i = 0; i < FOGATA.chispas; i++) {
      const periodo = 1.1 + 0.7 * azarFogata(semilla, i * 3);
      const t = (((tiempo + periodo * azarFogata(semilla, i * 3 + 1)) % periodo) + periodo) % periodo / periodo;
      const deriva = (azarFogata(semilla, i * 3 + 2) - 0.5) * 18;
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.beginPath();
      ctx.arc(x + deriva * (0.3 + t) + Math.sin(tiempo * 3 + i) * 3 * t, piso - 18 - t * 64, 1.6 * (1 - t * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Un cofre sellado (de jefe, con el jefe vivo: AV-02) se dibuja apagado y sin cerradura.
  function dibujarCofre(ctx, c, abierto, sellado) {
    const color = abierto
      ? COLOR.cofreAbierto
      : sellado ? COLOR.piedra : c.tipo === "jefe" ? COLOR.ambar : c.tipo === "raro" ? COLOR.cristal : COLOR.cofre;
    rectangulo(ctx, c.x - 20, c.y - 28, 40, 28, color);
    rectangulo(ctx, c.x - 20, c.y - 28, 40, 4, COLOR.piedraClara);
    if (!abierto && !sellado) rectangulo(ctx, c.x - 3, c.y - 16, 6, 6, COLOR.texto);
  }

  function dibujarEnemigo(ctx, e) {
    const x0 = e.x - e.ancho / 2;
    const y0 = e.y - e.alto;
    const color = e.clase === "elite" ? COLOR.enemigoElite : COLOR.enemigo;
    rectangulo(ctx, x0, y0, e.ancho, e.alto, e.flash > 0 ? COLOR.texto : color);
    if (e.estado === "aviso") {
      ctx.strokeStyle = COLOR.alerta;
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 - 4, y0 - 4, e.ancho + 8, e.alto + 8);
    }
    rectangulo(ctx, e.x - 8, y0 + 12, 5, 5, COLOR.alerta);
    rectangulo(ctx, e.x + 3, y0 + 12, 5, 5, COLOR.alerta);
    if (e.vida < e.vidaMax) {
      rectangulo(ctx, e.x - 16, y0 - 8, 32, 3, COLOR.piedra);
      rectangulo(ctx, e.x - 16, y0 - 8, 32 * clamp(e.vida / e.vidaMax, 0, 1), 3, COLOR.alerta);
    }
  }

  function dibujarJefe(ctx, j) {
    const x0 = j.x - j.ancho / 2;
    const y0 = j.y - j.alto;
    const color = j.fase === 3 ? COLOR.alerta : j.fase === 2 ? COLOR.acento : COLOR.carmesi;
    rectangulo(ctx, x0, y0, j.ancho, j.alto, j.flash > 0 ? COLOR.texto : color);
    rectangulo(ctx, j.x - 12, y0 + 24, 24, 8, COLOR.ambar);
    if (j.estado === "aviso") {
      ctx.strokeStyle = COLOR.alerta;
      ctx.lineWidth = 3;
      ctx.strokeRect(x0 - 6, y0 - 6, j.ancho + 12, j.alto + 12);
      texto(ctx, "AVISO", j.x, y0 - 12, COLOR.alerta, 14);
    }
  }

  // Barra de PV del jefe en la parte superior de la escena.
  function dibujarBarraJefe(ctx, j) {
    rectangulo(ctx, 240, 22, 480, 10, COLOR.piedra);
    rectangulo(ctx, 240, 22, 480 * clamp(j.vida / j.vidaMax, 0, 1), 10, COLOR.carmesi);
    texto(ctx, j.nombre + " · fase " + j.fase, W / 2, 16, COLOR.texto, 14);
  }

  function dibujarProyectil(ctx, p) {
    let color = COLOR.texto;
    if (p.origen === "enemigo") color = p.tipo === "onda" ? COLOR.carmesi : COLOR.disparo;
    else if (p.tipo === "lanza") color = COLOR.ambar;
    else if (p.tipo === "suelo") color = COLOR.cristal;
    rectangulo(ctx, p.x - p.ancho / 2, p.y - p.alto / 2, p.ancho, p.alto, color);
  }

  // Parpadea mientras es invulnerable, pero solo con el reloj en marcha (parpadea = modo "juego"): con el tiempo
  // congelado (historia, ayuda, pausa, fogata…) el parpadeo se quedaba fijo y el viajero desaparecía durante todo el
  // cuadro, por ejemplo en el despertar, que empieza con la invulnerabilidad de entrada (AV-14) y tiempo 0.
  function dibujarViajero(ctx, v, tiempo, parpadea = true) {
    if (parpadea && v.invT > 0 && Math.floor(tiempo * 20) % 2 === 0) return;
    const x0 = v.x - VIAJERO.ancho / 2;
    const y0 = v.y - VIAJERO.alto;
    rectangulo(ctx, x0, y0, VIAJERO.ancho, VIAJERO.alto, v.esquivaT > 0 ? COLOR.suave : COLOR.texto);
    rectangulo(ctx, x0 + (v.mirando > 0 ? 16 : 2), y0 + 12, 10, 6, COLOR.acento);
    ctx.strokeStyle = COLOR_ARMA[v.arma];
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(v.x, v.y - 30);
    ctx.lineTo(v.x + v.mirando * 24, v.y - 30);
    ctx.stroke();
  }

  function dibujarEfecto(ctx, ef) {
    const a = clamp(1 - ef.restante / ef.total, 0, 1);
    ctx.globalAlpha = 1 - a;
    ctx.strokeStyle = ef.color || COLOR.alerta;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(ef.x, ef.y, ef.radio * (0.4 + 0.6 * a), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Marcador de un secreto de sala: un rombo que palpita sobre el punto de apoyo (x, y).
  function dibujarSecreto(ctx, s, tiempo) {
    const cy = s.y - 26 + Math.sin(tiempo * 2.4) * 3;
    ctx.fillStyle = COLOR.cristal;
    ctx.beginPath();
    ctx.moveTo(s.x, cy - 10);
    ctx.lineTo(s.x + 8, cy);
    ctx.lineTo(s.x, cy + 10);
    ctx.lineTo(s.x - 8, cy);
    ctx.closePath();
    ctx.fill();
  }

  // Dibuja la escena entera. `vista` trae el estado de la sala y dos consultas:
  // puertaBloqueada(puerta) y cofreAbierto(id). `vista.pista` es el aviso de E junto al objeto cercano.
  function dibujarEscena(ctx, vista) {
    dibujarFondo(ctx, vista.tiempo);
    dibujarPlataformas(ctx, vista.sala);
    dibujarPuertas(ctx, vista.sala, vista.puertaBloqueada);
    vista.sala.cofres.forEach((c, i) => {
      const id = vista.sala.id + "#" + i;
      dibujarCofre(ctx, c, vista.cofreAbierto(id), Boolean(vista.cofreSellado && vista.cofreSellado(id)));
    });
    if (vista.sala.fogata) dibujarFogata(ctx, vista.sala.fogata, vista.ultimaFogata === vista.sala.id, vista.tiempo);
    for (const e of vista.enemigos) dibujarEnemigo(ctx, e);
    if (vista.jefe) dibujarJefe(ctx, vista.jefe);
    for (const p of vista.proyectiles) dibujarProyectil(ctx, p);
    for (const ef of vista.efectos) dibujarEfecto(ctx, ef);
    if (vista.secreto) dibujarSecreto(ctx, vista.secreto, vista.tiempo);
    dibujarViajero(ctx, vista.viajero, vista.tiempo, vista.parpadea !== false);
    if (vista.jefe) dibujarBarraJefe(ctx, vista.jefe);
    if (vista.pista) texto(ctx, vista.pista.texto, vista.pista.x, vista.pista.y, COLOR.texto, 15);
    if (vista.muerte) {
      ctx.globalAlpha = 0.6;
      rectangulo(ctx, 0, 0, W, H, COLOR.fondo);
      ctx.globalAlpha = 1;
      texto(ctx, "Has caído. Vuelves a la última fogata.", W / 2, H / 2, COLOR.alerta, 20);
    }
  }

  // ----------------------------------------------------------------- motor
  // Estado de la partida en curso, reglas de sala y combate. Todo cambio de progreso
  // (XP, núcleos, cofres, puertas, muerte, fogata, equipo, jefes) pasa por CenizaAventuraNucleo.
  // `ui` recibe avisos de la capa de DOM: hud(), fogata(abierta), pausa(abierta), escena3d(activa),
  // contenedor3d(), refrescarPanel(). Montar los reemplaza por las funciones reales.
  function crearMotor(op, ui) {
    let partida = op.partida;
    let modo = "juego";          // juego | pausa | fogata | cofre | muerte | tres_d | victoria | historia | ayuda
    let modoT = 0;               // s restantes en los modos cofre y muerte
    let tiempo = 0;              // s de simulación (no cuenta la pausa)
    let escena = null;           // { sala, enemigos, jefe, proyectiles, efectos }
    let viajero = null;
    const cache = new Map();     // salaId -> { enemigos, jefe }: enemigos vivos de salas visitadas
    let aviso = { texto: "", t: 0, error: false };
    let control3d = null;
    let carga3d = null;          // promesa de descarga de la fase 3D (op.onFase3D), mientras sigue en curso
    let esperaCarga3d = 0;       // ronda 2 (M7): espera en curso de esa descarga (0 si no hay); Esc o «Volver» la cancelan
    let historia = null;         // diálogo abierto: { lineas, pos, volverA, alTerminar }
    let vigia3d = null;          // sector y fase del Coloso vistos en la fase 3D (vigilar3d)
    let leyenda = null;          // cuadro de controles abierto: { volverA, alTerminar } (modo "ayuda")
    let pistaVisible = null;     // pista contextual en su línea: { id, texto, t } (t, s restantes)
    let colaPistas = [];         // ids de pistas que esperan su turno, en orden
    let fogataAntes = false;     // el viajero estaba en la fogata en el fotograma anterior (llegar = entrar en ella)
    const entrada = {
      izq: false, der: false, saltar: false, atacar: false, esquivar: false, interactuar: false, arma: null,
      curar: false, bomba: false,   // consumibles: Q y R (AV-01)
    };
    let pausaPendiente = false;  // la ventana perdió el foco en el cofre o en la caída: se pausa al volver a juego (B13)
    let espera = null;           // acción diferida con el reloj del bucle 2D: { t (s que faltan), accion } (D17)
    let datosResumen = null;     // resumen de la partida ganada (G5-07), mientras se muestra

    // Modos en los que la simulación no avanza: pausa, fogata, fase 3D, victoria, cuadro de historia y de controles.
    const MODOS_CONGELADOS = Object.freeze(["pausa", "fogata", "tres_d", "victoria", "historia", "ayuda"]);
    const modoCongelado = () => MODOS_CONGELADOS.includes(modo);

    // `duracion` (s) es opcional: por defecto FISICA.avisoT; Infinity deja el aviso fijo hasta el siguiente.
    function mostrar(texto, esError, duracion) {
      aviso = { texto, t: duracion === undefined ? FISICA.avisoT : duracion, error: Boolean(esError) };
      ui.hud();
    }

    const stats = () => N.statsJugador(partida);

    // Maestría del arma 2D según la partida actual (decisión D9 en aventura-nucleo.js). Armas no 2D: 0.
    const maestriaDe = (arma) => (ARMAS_2D.includes(arma) ? N.maestriaDe(partida, arma) : 0);

    // ----------------------------------------------------------------- salas
    // Enemigos y jefe de una sala tal como aparecen al entrar (los jefes vencidos no aparecen).
    function spawnSala(sala) {
      const enemigos = [];
      let jefe = null;
      for (const e of sala.enemigos) {
        if (M.TIPOS_ENEMIGO[e.tipo].clase === "jefe") {
          if (!partida.jefesVencidos.includes(e.tipo)) jefe = crearJefe(e.tipo, e.x);
        } else {
          enemigos.push(crearEnemigo(sala, e.tipo, e.x, e.y));
        }
      }
      return { enemigos, jefe };
    }

    // Coloca al viajero junto a la puerta de regreso, o en la fogata si no hay puerta de origen.
    // Entra con FISICA.entradaInvT de invulnerabilidad (AV-14): un enemigo junto a la puerta no golpea en el
    // primer fotograma. caida es el arma que inició la caída del martillo (null si no cae).
    function colocarViajero(sala, desdeSalaId) {
      let x = sala.fogata ? sala.fogata.x : 96;
      const puerta = desdeSalaId ? sala.puertas.find((d) => d.destino === desdeSalaId) : null;
      if (puerta) x = puerta.x === 0 ? 56 : W - 56;
      const base = viajero || { arma: "hoja", mirando: 1, combo: 0, comboT: 0 };
      viajero = Object.assign(base, {
        x, y: SUELO, vx: 0, vy: 0, enSuelo: true,
        invT: FISICA.entradaInvT, esquivaT: 0, esquivaCd: 0, esquivaDir: 1,
        empujeT: 0, empujeVx: 0, caida: null, armaCd: 0,
        bufSalto: 0, bufAtaque: 0, bufEsquiva: 0, coyoteT: 0,
      });
    }

    function cargarSala(salaId, desdeSalaId) {
      if (escena) cache.set(escena.sala.id, { enemigos: escena.enemigos, jefe: escena.jefe });
      const sala = M.salaPorId(salaId);
      const previa = cache.get(salaId);
      const { enemigos, jefe } = previa || spawnSala(sala);
      const jefeVivo = jefe && !partida.jefesVencidos.includes(jefe.tipo) ? jefe : null;
      escena = { sala, enemigos, jefe: jefeVivo, proyectiles: [], efectos: [] };
      colocarViajero(sala, desdeSalaId);
      fogataAntes = enFogata();   // aparecer junto a la fogata no cuenta como llegar a ella (pistas)
    }

    // Vuelve a crear enemigos y jefe de la sala actual (al descansar en la fogata).
    function repoblarSala() {
      const { enemigos, jefe } = spawnSala(escena.sala);
      escena.enemigos = enemigos;
      escena.jefe = jefe;
      escena.proyectiles = [];
    }

    // ----------------------------------------------------------------- física del viajero
    const pisa = (p, x) => x + VIAJERO.ancho / 2 > p.x && x - VIAJERO.ancho / 2 < p.x + p.w;

    // Un fotograma de movimiento: andar, esquiva, empuje, gravedad y aterrizaje en plataformas.
    // Las plataformas son de una sola cara: se aterriza al caer sobre ellas.
    // Coyote (CTL-09): si deja de pisar sin haber saltado, aún puede saltar durante FISICA.coyoteT.
    function fisicaViajero(dirX, st) {
      const v = viajero;
      const pisabaAntes = v.enSuelo;
      if (v.esquivaT > 0) {
        v.x += v.esquivaDir * FISICA.esquivaV * PASO;
        v.esquivaT -= PASO;
        v.vy = 0;
      } else {
        if (v.empujeT > 0) {
          v.x += v.empujeVx * PASO;
          v.empujeT -= PASO;
        } else {
          v.x += dirX * FISICA.andar * st.multiplicadorVelocidad * PASO;
        }
        v.vy = Math.min(FISICA.caidaMax, v.vy + FISICA.gravedad * PASO);
        const previoY = v.y;
        v.y += v.vy * PASO;
        v.enSuelo = false;
        if (v.vy >= 0) {
          let destino = null;
          for (const p of escena.sala.plataformas) {
            if (previoY <= p.y + 0.01 && v.y >= p.y && pisa(p, v.x)) {
              if (!destino || p.y < destino.y) destino = p;
            }
          }
          if (destino) {
            v.y = destino.y;
            v.vy = 0;
            v.enSuelo = true;
          }
        }
        // + PASO: se arma al final de este fotograma y tickTimers lo descuenta antes de procesarEntrada en el
        // siguiente; sin él durarían 5 fotogramas (83 ms) y no los 6 (0,10 s) de la decisión 5.
        if (pisabaAntes && !v.enSuelo && v.vy >= 0) v.coyoteT = FISICA.coyoteT + PASO;
        if (v.enSuelo) v.coyoteT = 0;
      }
      v.x = clamp(v.x, VIAJERO.xMin, VIAJERO.xMax);
    }

    // Plataforma que pisa el viajero (la de y igual a sus pies bajo su x), o null si está en el aire.
    function plataformaBajo(v) {
      for (const p of escena.sala.plataformas) {
        if (Math.abs(p.y - v.y) <= 1 && pisa(p, v.x)) return p;
      }
      return null;
    }

    // ----------------------------------------------------------------- blancos y daño
    const cajaDe = (obj) => caja(obj.x, obj.y, obj.ancho, obj.alto);
    const cajaViajero = () => caja(viajero.x, viajero.y, VIAJERO.ancho, VIAJERO.alto);
    const blancosVivos = () => {
      const lista = escena.enemigos.filter((e) => !e.muerto);
      if (escena.jefe && !escena.jefe.muerto) lista.push(escena.jefe);
      return lista;
    };

    // Daño a un enemigo o al jefe. Marca la muerte una sola vez y la deja en `eventos`.
    // `arma` es el arma 2D que causa el golpe (o null); se guarda como ultimoGolpePor.
    function herir(obj, dano, eventos, arma) {
      if (obj.muerto) return;
      obj.ultimoGolpePor = ARMAS_2D.includes(arma) ? arma : null;
      obj.vida -= dano;
      obj.flash = 0.08;
      if (obj.vida <= 0) {
        obj.vida = 0;
        obj.muerto = true;
        eventos.push({ tipo: obj === escena.jefe ? "jefe-muerto" : "enemigo-muerto", ref: obj });
      }
    }

    // Golpe de cuerpo a cuerpo: caja delante del viajero, de `alcance` px y `altura` px hacia arriba.
    function golpeCuerpo(alcance, altura, dano, eventos) {
      const v = viajero;
      const area = {
        x0: v.mirando > 0 ? v.x : v.x - alcance,
        x1: v.mirando > 0 ? v.x + alcance : v.x,
        y0: v.y - altura,
        y1: v.y + 8,
      };
      for (const obj of blancosVivos()) {
        if (solapa(area, cajaDe(obj))) herir(obj, dano, eventos, v.arma);
      }
    }

    // Golpe de área centrado en (cx, cy): alcanza a los blancos a `radio` px en horizontal.
    // `arma` (opcional) es el arma del golpe; por defecto, la activa.
    function golpeArea(cx, cy, radio, dano, eventos, arma) {
      const a = arma === undefined ? viajero.arma : arma;
      for (const obj of blancosVivos()) {
        if (Math.abs(obj.x - cx) <= radio && Math.abs(obj.y - cy) <= 60) herir(obj, dano, eventos, a);
      }
    }

    // Proyectil del viajero: guarda el arma que lo disparó (para ultimoGolpePor), salvo que p traiga la suya.
    function lanzar(p) {
      escena.proyectiles.push(Object.assign({ arma: viajero.arma }, p));
    }

    // Las dos ondas de suelo del martillo (golpe y caída), a la altura de los pies del viajero y solo sobre la
    // superficie que pisa (B07): desde una plataforma no bajan a dañar a los enemigos del suelo.
    // Las dos ondas de un golpe comparten la lista de golpeados: un blanco recibe como mucho una (con un jefe de
    // 110 px junto al viajero recibía las dos y el martillo rendía el 118 % de la hoja; con una, el 93 %: DEC-4).
    function ondasMartillo(dano, arma) {
      const v = viajero;
      const sup = plataformaBajo(v);
      const xMin = sup ? sup.x : 0;
      const xMax = sup ? sup.x + sup.w : W;
      const golpeados = [];
      for (const sentido of [-1, 1]) {
        lanzar({
          origen: "jugador", tipo: "suelo", x: v.x, y: v.y - ARMA.martillo.ondaAlto / 2,
          vx: sentido * ARMA.martillo.ondaV, vy: 0,
          ancho: ARMA.martillo.ondaAncho, alto: ARMA.martillo.ondaAlto,
          dano, vida: ARMA.martillo.ondaVida, perfora: true, golpeados, cadena: 0,
          xMin, xMax, arma,
        });
      }
    }

    const dmgDe = (mul) => (base) => Math.round(base * mul);

    // ----------------------------------------------------------------- ataques
    // Ejecuta el ataque del arma activa con la maestría que tiene la partida en ese momento (maestriaDe).
    function atacar(st, eventos) {
      const v = viajero;
      const m = maestriaDe(v.arma);
      const dmg = dmgDe(st.multiplicadorDano);

      if (v.arma === "hoja") {
        const k = v.combo;
        const d = D.danoHoja(m);
        const alcance = ARMA.hoja.alcance[k] * (1 + ARMA.hoja.aumentoAlcance * m);
        golpeCuerpo(alcance, ARMA.hoja.altura, dmg(d.golpes[k]), eventos);
        if (k === 2) {
          lanzar({
            origen: "jugador", tipo: "onda", x: v.x, y: v.y - 30,
            vx: v.mirando * ARMA.hoja.ondaV, vy: 0,
            ancho: ARMA.hoja.ondaAncho, alto: ARMA.hoja.ondaAlto,
            dano: dmg(d.onda), vida: ARMA.hoja.ondaT, perfora: true, golpeados: [], cadena: 0,
          });
        }
        v.armaCd = D.ARMAS.hoja.cadencias[k];
        v.combo = (k + 1) % 3;
        v.comboT = FISICA.comboT;
        return;
      }

      if (v.arma === "arco") {
        const n = D.MULTIDISPARO_ARCO[m];
        const base = D.danoPorGolpe("arco", m);
        for (let i = 0; i < n; i++) {
          const dy = (i - (n - 1) / 2) * ARMA.arco.separacion;
          lanzar({
            origen: "jugador", tipo: "flecha", x: v.x, y: v.y - 30 + dy,
            vx: v.mirando * ARMA.arco.flechaV, vy: 0,
            ancho: ARMA.arco.ancho, alto: 3,
            dano: dmg(base), vida: ARMA.arco.flechaT, perfora: m >= 3, golpeados: [], cadena: 0,
          });
        }
        v.armaCd = D.cooldownArco(m);
        return;
      }

      if (v.arma === "martillo") {
        if (!v.enSuelo) {
          // Caída: el martillo cae en picado y golpea al aterrizar (impactoCaida). v.caida guarda el arma que
          // la inició (AV-11): cambiar de arma en el aire no cambia su maestría ni a quién cuentan las muertes.
          v.caida = "martillo";
          v.vy = FISICA.caidaGolpeV;
          v.armaCd = ARMA.martillo.cadenciaCaida;
          return;
        }
        const radio = ARMA.martillo.radio * (1 + ARMA.martillo.aumentoRadio * m);
        golpeArea(v.x, v.y, radio, dmg(D.danoPorGolpe("martillo", m)), eventos);
        ondasMartillo(dmg(D.danoGolpe(D.ARMAS.martillo.danoOnda, m)), "martillo");
        v.armaCd = D.ARMAS.martillo.cadencia;
        return;
      }

      // Lanza: proyectil que frena al primer blanco y encadena saltos (encadenar).
      const alcance = ARMA.lanza.alcance * (1 + ARMA.lanza.aumentoAlcance * m);
      lanzar({
        origen: "jugador", tipo: "lanza", x: v.x, y: v.y - 30,
        vx: v.mirando * ARMA.lanza.velocidad, vy: 0,
        ancho: 24, alto: 4,
        dano: dmg(D.danoPorGolpe("lanza", m)), vida: alcance / ARMA.lanza.velocidad,
        perfora: false, golpeados: [], cadena: ARMA.lanza.cadenaBase + m,
      });
      v.armaCd = D.ARMAS.lanza.cadencia;
    }

    // Caída del martillo: al aterrizar, golpe de área y dos ondas (docs 6.1), con el arma que la inició.
    function impactoCaida(eventos) {
      const v = viajero;
      const arma = v.caida;
      const m = maestriaDe(arma);
      const dmg = dmgDe(stats().multiplicadorDano);
      golpeArea(v.x, v.y, ARMA.martillo.radioCaida, dmg(D.danoGolpe(D.ARMAS.martillo.danoCaida, m)), eventos, arma);
      ondasMartillo(dmg(D.danoGolpe(D.ARMAS.martillo.danoOndaCaida, m)), arma);
      v.caida = null;
      escena.efectos.push({ x: v.x, y: v.y, radio: ARMA.martillo.radioCaida, restante: 0.35, total: 0.35, color: COLOR.ambar });
    }

    // Cadena de la lanza: salta al blanco más cercano no tocado, a ARMA.lanza.cadenaRadio px.
    function encadenar(p, desde, eventos) {
      let origen = desde;
      for (let k = p.cadena; k > 0; k--) {
        let mejor = null;
        let mejorDistancia = Infinity;
        for (const obj of blancosVivos()) {
          if (p.golpeados.includes(obj)) continue;
          const d = distancia(origen.x, origen.y, obj.x, obj.y);
          if (d <= ARMA.lanza.cadenaRadio && d < mejorDistancia) {
            mejor = obj;
            mejorDistancia = d;
          }
        }
        if (!mejor) break;
        p.golpeados.push(mejor);
        herir(mejor, Math.round(p.dano * ARMA.lanza.cadenaFactor), eventos, p.arma);
        origen = mejor;
      }
      p.cadena = 0;
    }

    // ----------------------------------------------------------------- proyectiles, enemigos y contactos
    const puedeSerDanado = () => modo === "juego" && !partida.muerto && viajero.invT <= 0 && viajero.esquivaT <= 0;

    // Mueve los proyectiles y resuelve sus impactos. Los del viajero dañan a enemigos y jefe;
    // los de los enemigos dañan al viajero.
    function actualizarProyectilesEscena(eventos) {
      escena.proyectiles = avanzarProyectiles(escena.proyectiles, PASO);
      const vivos = [];
      for (const p of escena.proyectiles) {
        if (p.origen === "enemigo") {
          if (puedeSerDanado() && solapa(cajaProyectil(p), cajaViajero())) {
            eventos.push({ tipo: "dano", cantidad: p.dano, origenX: p.x });
          } else {
            vivos.push(p);
          }
          continue;
        }
        const c = cajaProyectil(p);
        let consumido = false;
        for (const obj of blancosVivos()) {
          if (p.golpeados.includes(obj) || !solapa(c, cajaDe(obj))) continue;
          p.golpeados.push(obj);
          herir(obj, p.dano, eventos, p.arma);
          if (p.cadena > 0) encadenar(p, obj, eventos);
          if (!p.perfora) {
            consumido = true;
            break;
          }
        }
        if (!consumido) vivos.push(p);
      }
      escena.proyectiles = vivos;
    }

    function actualizarEnemigosEscena(eventos) {
      for (const e of escena.enemigos) {
        if (!e.muerto) actualizarEnemigo(e, viajero, PASO, escena.proyectiles);
      }
      if (escena.jefe && !escena.jefe.muerto) {
        actualizarJefe(escena.jefe, viajero, PASO, escena.proyectiles, eventos);
      }
    }

    // Daño por contacto con enemigos y con el jefe. La invulnerabilidad evita el daño repetido.
    function contactos(eventos) {
      if (!puedeSerDanado()) return;
      const cv = cajaViajero();
      for (const e of escena.enemigos) {
        if (!e.muerto && solapa(cv, cajaDe(e))) {
          eventos.push({ tipo: "dano", cantidad: e.dano, origenX: e.x });
          break;
        }
      }
      const j = escena.jefe;
      if (j && !j.muerto && solapa(cv, cajaDe(j))) {
        eventos.push({ tipo: "dano", cantidad: j.dano, origenX: j.x });
      }
    }

    // ----------------------------------------------------------------- eventos y muerte
    function recibirDano(cantidad, origenX) {
      if (!puedeSerDanado()) return;
      const v = viajero;
      partida = N.danioAJugador(partida, cantidad);
      v.invT = FISICA.invulnerableT;
      v.empujeT = FISICA.empujeT;
      v.empujeVx = (v.x >= origenX ? 1 : -1) * FISICA.empujeV;
      if (partida.muerto) iniciarMuerte();
    }

    function muereEnemigo(e) {
      escena.enemigos = escena.enemigos.filter((x) => x !== e);
      const antes = partida.nivel;
      const res = N.registrarEnemigoVencido(partida, e.tipo, e.ultimoGolpePor || null);
      if (res.ok) partida = res.partida;
      const nivel = textoNivel(antes);
      if (nivel) mostrar(nivel);
    }

    // Aviso de subida de nivel (AV-06): «¡Nivel N! +3 puntos: gástalos en una fogata.», o "" si el nivel no ha subido
    // desde `antes`. Los puntos son los de las subidas de esta vez (3 por nivel).
    function textoNivel(antes) {
      const subidas = partida.nivel - antes;
      if (!(subidas > 0)) return "";
      return "¡Nivel " + partida.nivel + "! +" + subidas * D.PUNTOS_POR_NIVEL + " puntos: gástalos en una fogata.";
    }

    // Muerte del jefe en combate: se registra ya (XP, puerta, autoguardado). Los cuadros y la fase 3D van
    // después de aplicar el daño del mismo paso (ver aplicarEventos).
    function muereJefe(j) {
      escena.jefe = null;
      escena.efectos.push({ x: j.x, y: SUELO, radio: 160, restante: 0.6, total: 0.6, color: COLOR.carmesi });
      return registrarDerrotaJefe(j.tipo);
    }

    // Los eventos del paso se aplican en dos tandas (B16, doble KO): primero las muertes de enemigos y jefes y
    // después el resto (daño, fases, efectos), cada tanda en su orden. Así un golpe que mata en el mismo fotograma
    // en que el viajero cae cuenta siempre, y el viajero cae después. Si una acción cambia el modo (muerte), se
    // corta. Los cuadros del jefe vencido se abren al final si el viajero sigue en juego; si ha caído, salen al
    // volver a la fogata (terminarMuerte).
    function aplicarEventos(eventos) {
      const esMuerte = (ev) => ev.tipo === "enemigo-muerto" || ev.tipo === "jefe-muerto";
      const jefesVencidos = [];
      for (const ev of eventos.filter(esMuerte)) {
        if (modo !== "juego") break;
        if (ev.tipo === "enemigo-muerto") muereEnemigo(ev.ref);
        else if (muereJefe(ev.ref)) jefesVencidos.push(ev.ref.tipo);
      }
      for (const ev of eventos) {
        if (esMuerte(ev)) continue;
        if (modo !== "juego") break;
        if (ev.tipo === "dano") recibirDano(ev.cantidad, ev.origenX);
        else if (ev.tipo === "fase") mostrar("El jefe entra en la fase " + ev.fase + ".");
        else if (ev.tipo === "efecto") {
          escena.efectos.push({ x: ev.x, y: ev.y, radio: ev.radio, restante: 0.35, total: 0.35, color: COLOR.alerta });
        }
      }
      for (const id of jefesVencidos) {
        if (modo === "juego") continuarTrasJefe(id);
        else if (modo === "muerte") {
          cuadrosTrasMuerte.push("jefe:" + id + ":caida");
          if (M.TIPOS_ENEMIGO[id].jefeX === true) entrar3dTrasMuerte = true;
        }
      }
    }

    function iniciarMuerte() {
      modo = "muerte";
      modoT = FISICA.muerteT;
      limpiarEntrada();
      mostrar("Has caído. Vuelves a la última fogata.", true);
    }

    // Vuelve a la última fogata con la vida al máximo: los enemigos reaparecen y el modo pasa a juego.
    // Guarda al final, para que el guardado tras la muerte ya no lleve los núcleos de la sala perdida
    // (docs/ceniza-diseno.md, 10.2 y CA-11). El aviso y el cuadro fogata:morir los pone quien llama.
    function volverAFogata() {
      escena = null;
      cache.clear();
      partida = N.alMorirVolverFogata(partida);
      cargarSala(partida.sala, null);
      modo = "juego";
      guardarProgreso();
    }

    // Tras la pantalla de caída: vuelve a la última fogata con la vida al máximo. Si un jefe cayó en el mismo
    // fotograma que el viajero, su cuadro sale antes que el de la fogata.
    // Si ese jefe era el jefe X (la partida ya está en la fase 3D), tras los cuadros se entra en la fase 3D, como
    // cuando se le vence sin caer (continuarTrasJefe): antes la partida quedaba en la 3D sin entrar ni avisar.
    let cuadrosTrasMuerte = [];
    let entrar3dTrasMuerte = false;
    function terminarMuerte() {
      volverAFogata();
      mostrar("Vuelves a la sala «" + escena.sala.nombre + "».");
      const claves = cuadrosTrasMuerte.concat(["fogata:morir"]);
      const a3d = entrar3dTrasMuerte;
      cuadrosTrasMuerte = [];
      entrar3dTrasMuerte = false;
      historiaPedir(claves, "juego", a3d ? () => {
        if (modo === "juego" && !partida.muerto && partida.faseActual === "3d") entrar3D();
      } : null);
    }

    // ----------------------------------------------------------------- entrada y acciones del viajero
    function limpiarEntrada() {
      entrada.saltar = false;
      entrada.atacar = false;
      entrada.esquivar = false;
      entrada.interactuar = false;
      entrada.arma = null;
      entrada.curar = false;
      entrada.bomba = false;
      if (viajero) {
        viajero.bufSalto = 0;
        viajero.bufAtaque = 0;
        viajero.bufEsquiva = 0;
      }
    }

    // Consumibles (AV-01): Q cura el 40 % de la vida máxima y R lanza una bomba de 60 de daño a 96 px.
    function usarConsumible(tipo) {
      const res = N.usarConsumible(partida, tipo);
      if (!res.ok) {
        mostrar(res.error, true);
        return { ok: false, error: res.error };
      }
      partida = res.partida;
      const quedan = partida.consumibles[tipo];
      if (tipo === "curacion") {
        mostrar("Curación: +" + res.efecto.curacion + " de vida. Quedan " + quedan + ".");
        return { ok: true };
      }
      const v = viajero;
      const cy = v.y - VIAJERO.alto / 2;
      const eventos = [];
      for (const obj of blancosVivos()) {
        if (distancia(obj.x, obj.y - obj.alto / 2, v.x, cy) <= res.efecto.radio) herir(obj, res.efecto.dano, eventos, null);
      }
      escena.efectos.push({ x: v.x, y: cy, radio: res.efecto.radio, restante: 0.4, total: 0.4, color: COLOR.acento });
      mostrar("Bomba: " + res.efecto.dano + " de daño alrededor. Quedan " + quedan + ".");
      aplicarEventos(eventos);
      return { ok: true };
    }

    // Entrada del fotograma. Salto, ataque y esquiva pasan a un búfer con caducidad (CTL-09, decisión 5): si no
    // se pueden ejecutar ahora (en el aire, en enfriamiento), esperan hasta que caduque el búfer. El salto
    // también vale durante el coyote. Durante la caída del martillo no se cambia de arma: el cambio espera.
    function procesarEntrada(eventos) {
      const v = viajero;
      if (entrada.arma && !v.caida) {
        const pedida = entrada.arma;
        entrada.arma = null;
        if (partida.armas.includes(pedida)) {
          v.arma = pedida;
          mostrar("Arma: " + NOMBRE_ARMA[pedida] + ".");
        } else {
          mostrar("Arma bloqueada: " + NOMBRE_ARMA[pedida] + ". Se compra en una fogata: junto a ella, E y Comprar (" +
            N.COSTO_ARMA[pedida] + " núcleos).", true);
        }
      }
      if (entrada.interactuar) {
        entrada.interactuar = false;
        interactuar();
        if (modo !== "juego") return;
      }
      if (entrada.curar) {
        entrada.curar = false;
        usarConsumible("curacion");
      }
      if (entrada.bomba) {
        entrada.bomba = false;
        usarConsumible("bomba");
        if (modo !== "juego") return;
      }
      if (entrada.saltar) {
        entrada.saltar = false;
        v.bufSalto = FISICA.bufSaltoT;
      }
      if (entrada.esquivar) {
        entrada.esquivar = false;
        v.bufEsquiva = FISICA.bufAccionT;
      }
      if (entrada.atacar) {
        entrada.atacar = false;
        v.bufAtaque = FISICA.bufAccionT;
      }
      if (v.bufSalto > 0 && (v.enSuelo || v.coyoteT > 0) && v.esquivaT <= 0) {
        v.bufSalto = 0;
        v.coyoteT = 0;
        v.vy = -FISICA.saltoV;
        v.enSuelo = false;
      }
      if (v.bufEsquiva > 0 && v.esquivaCd <= 0 && v.esquivaT <= 0) {
        v.bufEsquiva = 0;
        v.esquivaT = FISICA.esquivaT;
        v.esquivaCd = FISICA.esquivaCd;
        v.esquivaDir = v.mirando;
      }
      if (v.bufAtaque > 0 && v.armaCd <= 0) {
        v.bufAtaque = 0;
        atacar(stats(), eventos);
      }
    }

    // E: fogata, cofre o puerta, por ese orden. Si nada está al alcance, avisa.
    function interactuar() {
      aviso = { texto: "", t: 0, error: false };   // el aviso anterior no sigue junto a lo que E abre o cruza
      const v = viajero;
      const area = caja(v.x, v.y, VIAJERO.ancho + 12, VIAJERO.alto);
      const sala = escena.sala;
      if (sala.fogata && solapa(area, caja(sala.fogata.x, sala.fogata.y, 36, 48))) {
        abrirFogata();
        return;
      }
      for (let i = 0; i < sala.cofres.length; i++) {
        const c = sala.cofres[i];
        if (solapa(area, { x0: c.x - 20, x1: c.x + 20, y0: c.y - 28, y1: c.y })) {
          abrirCofre(sala.id + "#" + i);
          return;
        }
      }
      if (secretoVisible() && solapa(area, cajaSecreto(sala))) {
        recogerSecreto();
        return;
      }
      for (const d of sala.puertas) {
        if (solapa(area, { x0: d.x, x1: d.x + d.ancho, y0: d.y, y1: d.y + d.alto })) {
          cruzar(d.destino);
          return;
        }
      }
      mostrar("No hay nada que usar aquí.");
    }

    // Cruza una puerta: el núcleo valida alcance, condición de jefe y consolida los núcleos.
    function intentarCruzar(salaId) {
      const res = N.entrarSala(partida, salaId);
      if (!res.ok) return { ok: false, error: res.error };
      const previa = escena.sala.id;
      partida = res.partida;
      cargarSala(partida.sala, previa);
      mostrar("Entras en la sala «" + escena.sala.nombre + "».");
      if (typeof op.onSala === "function") op.onSala(partida.sala);
      alEntrarSala();
      return { ok: true, sala: partida.sala };
    }

    function cruzar(salaId) {
      const r = intentarCruzar(salaId);
      if (!r.ok) mostrar(r.error, true);
    }

    function textoRecompensa(r) {
      const partes = [r.xp + " XP", r.nucleos + " núcleos", r.chatarra + " chatarra"];
      if (r.pieza) {
        const rareza = D.equipoRarezas.find((x) => x.id === r.pieza.rareza);
        const nombreRareza = RAREZA_FEMENINA[r.pieza.rareza] || (rareza ? rareza.nombre.toLowerCase() : r.pieza.rareza);
        partes.push("pieza " + nombreRareza + " de " + NOMBRE_RANURA[r.pieza.ranura]);
      }
      if (r.consumible) partes.push(r.consumible === "curacion" ? "curación" : "bomba");
      return "Cofre: " + partes.join(", ") + ".";
    }

    // Tirada propia de cada cofre (AV-15), como los secretos: el mismo cofre da el mismo botín en cualquier orden
    // y tras recargar.
    const rngCofre = (id) => crearRng(derivarSemilla(partida.semilla, "cofre:" + id));

    function abrirCofre(id) {
      if (partida.cofresAbiertos.includes(id)) {
        mostrar("Este cofre ya está abierto.");
        return;
      }
      const antes = partida.nivel;
      const res = N.abrirCofre(partida, id, rngCofre(id));
      if (!res.ok) {
        mostrar(res.error, true);
        return;
      }
      partida = res.partida;
      modo = "cofre";
      modoT = FISICA.cofreT;
      limpiarEntrada();
      const nivel = textoNivel(antes);
      mostrar(textoRecompensa(res.recompensa) + (nivel ? " " + nivel : ""));
    }

    // ----------------------------------------------------------------- secretos de sala
    // Marcador del secreto de la sala actual, mientras no esté recogido (docs 2.2).
    const secretoVisible = () => Boolean(escena && escena.sala.secreto && !partida.secretos.includes(escena.sala.id));
    const cajaSecreto = (sala) => caja(sala.secreto.x, sala.secreto.y, 36, 48);

    // Recoge el secreto de la sala actual, una sola vez. La tirada sale de la semilla de la partida.
    function recogerSecreto() {
      const sala = escena.sala;
      const rng = crearRng(derivarSemilla(partida.semilla, "secreto:" + sala.id));
      const res = N.recogerSecreto(partida, sala.id, rng);
      if (!res.ok) {
        mostrar(res.error, true);
        return;
      }
      partida = res.partida;
      guardarProgreso();
      const r = res.recompensa;
      if (r.tipo === "pieza") {
        const rareza = D.equipoRarezas.find((x) => x.id === r.pieza.rareza);
        const nombreRareza = RAREZA_FEMENINA[r.pieza.rareza] || (rareza ? rareza.nombre.toLowerCase() : r.pieza.rareza);
        mostrar("Secreto: pieza " + nombreRareza + " de " + NOMBRE_RANURA[r.pieza.ranura] + ".");
      } else if (r.tipo === "nucleos") mostrar("Secreto: " + r.cantidad + " núcleos.");
      else mostrar("Secreto: " + r.cantidad + " chatarra.");
    }

    // ----------------------------------------------------------------- armas: ciclo y compra
    // Botón Arma: pasa a la siguiente arma comprada (las bloqueadas se saltan).
    function cambiarArmaCiclica() {
      if (modo !== "juego") return;   // fuera de la aventura no se encola el cambio: se ejecutaría al reanudar
      const libres = ARMAS_2D.filter((a) => partida.armas.includes(a));
      const i = libres.indexOf(viajero.arma);
      entrada.arma = libres[(i + 1) % libres.length];
    }

    // Compra un arma en la fogata abierta, con núcleos consolidados (docs 2.4). Nunca con el viajero
    // muerto ni con la fogata cerrada. Devuelve { ok, error? }.
    function comprarArma(arma) {
      if (partida.muerto || modo !== "fogata") {
        const error = "Solo se compra con el viajero vivo y junto a una fogata abierta.";
        mostrar(error, true);
        return { ok: false, error };
      }
      const res = N.comprarArma(partida, arma);
      if (!res.ok) {
        mostrar(res.error, true);
        return { ok: false, error: res.error };
      }
      partida = res.partida;
      guardarProgreso();
      mostrar("Arma comprada: " + NOMBRE_ARMA[arma] + ".");
      return { ok: true };
    }

    // ----------------------------------------------------------------- lecturas para pruebas
    // Enemigos vivos de la sala actual, con el jefe si sigue vivo. Solo lectura.
    function enemigosVivos() {
      const lista = escena ? escena.enemigos.filter((e) => !e.muerto) : [];
      if (escena && escena.jefe && !escena.jefe.muerto) lista.push(escena.jefe);
      return lista.map((e) => ({ tipo: e.tipo, x: redondear2(e.x), y: redondear2(e.y), vida: e.vida }));
    }

    // Salas con secreto que aún no se han recogido. Solo lectura.
    const secretosDisponibles = () =>
      M.SALAS.filter((s) => s.secreto !== null && !partida.secretos.includes(s.id)).map((s) => s.id);

    // Cooldown que queda para el siguiente golpe o disparo del viajero, en segundos. Solo lectura.
    const cooldownArma = () => (viajero ? viajero.armaCd : null);

    // Mueve al viajero a (x, y), solo para pruebas. No cambia la partida.
    function moverViajeroPrueba(x, y) {
      viajero.x = clamp(Number(x), VIAJERO.xMin, VIAJERO.xMax);
      viajero.y = Number(y);
      viajero.vy = 0;
      viajero.enSuelo = false;
    }

    // ----------------------------------------------------------------- historia (diálogo)
    // Pausa la simulación con un cuadro de historia. Cada línea se pasa con Enter, Espacio, E o
    // Continuar. Un momento ya visto (partida.historia) no vuelve a salir.
    const pendientes = (claves) => claves.filter((c) => !partida.historia.includes(c));

    const verHistoria = () => {
      const actual = historia.lineas[historia.pos];
      return { titulo: actual.titulo, texto: actual.texto, pagina: historia.pos + 1, total: historia.lineas.length };
    };

    // Abre el diálogo con los momentos pendientes, en orden. Los marca como vistos y guarda la partida.
    // Al cerrar la última línea, el modo vuelve a `volverA` y se llama a `alTerminar`. Si no hay nada
    // pendiente, llama a `alTerminar` de inmediato.
    function historiaPedir(claves, volverA, alTerminar) {
      const nuevas = pendientes(claves);
      if (nuevas.length === 0) {
        // Mismo final que tras la última línea: el modo pasa a volverA (con el cuadro «final» ya visto, como en los
        // guardados de victoria anteriores a la decisión 3, la victoria no se quedaba en "tres_d").
        modo = volverA;
        if (alTerminar) alTerminar();
        return;
      }
      const lineas = nuevas.reduce((acc, c) => acc.concat(lineasHistoria(c, partida.personaje)), []);
      for (const c of nuevas) partida = N.marcarHistoria(partida, c);
      guardarProgreso();
      limpiarEntrada();
      entrada.izq = false;
      entrada.der = false;
      historia = { lineas, pos: 0, volverA, alTerminar: alTerminar || null };
      modo = "historia";
      ui.historia(verHistoria());
    }

    // Pasa a la línea siguiente. Tras la última, cierra el diálogo, vuelve al modo previo y continúa.
    function avanzarHistoria() {
      if (!historia) return;
      historia.pos += 1;
      if (historia.pos < historia.lineas.length) {
        ui.historia(verHistoria());
        return;
      }
      const h = historia;
      historia = null;
      modo = h.volverA;
      ui.historia(null);
      if (h.alTerminar) h.alTerminar();
    }

    // Al entrar en una sala: la primera vez en su zona (zona:N) y, si el jefe de la sala sigue vivo,
    // antes de su combate (jefe:X). alTerminar (opcional) va después del último cuadro de esa entrada.
    function alEntrarSala(alTerminar) {
      const claves = ["zona:" + escena.sala.zona];
      if (escena.jefe) claves.push("jefe:" + escena.jefe.tipo);
      historiaPedir(claves, "juego", alTerminar || null);
    }

    // XP de la fase 3D sin farmeo (FL-10, AV-13): onXP la acumula por sector en xp3dPendiente (memoria). Al
    // superar un sector se cobra solo si es la primera vez (N.superarSector3d); al caer o salir se descarta la del
    // sector a medias, así que caer y salir valen lo mismo. La del Coloso se cobra al vencerlo.
    let xp3dPendiente = {};
    const sector3dActual = () => {
      try {
        if (control3d) return control3d.estado().sector;
      } catch (e) {
        // Sin estado legible se usa el último sector visto.
      }
      return vigia3d ? vigia3d.sector : partida.sector3d;
    };

    // Cobra la XP pendiente del sector `sector` (si es la primera vez que se supera) y mueve el punto de control
    // a `siguiente`.
    function superarSector(sector, siguiente) {
      const xp = Math.max(0, Math.round(xp3dPendiente[sector] || 0));
      delete xp3dPendiente[sector];
      const res = N.superarSector3d(partida, sector, siguiente, xp);
      if (res.ok) partida = res.partida;
    }

    // Fase 3D: la fase no avisa de sus sectores ni de las fases del Coloso, así que se lee su estado()
    // en cada fotograma de pantalla. Al cambiar, se pausa, se muestra el cuadro y se reanuda.
    // Al cambiar de sector se mueve el punto de control (partida.sector3d, COL-09/FL-11) y se guarda (decisión 8).
    function vigilar3d() {
      if (!control3d || !vigia3d || modo !== "tres_d") return;
      const e = control3d.estado();
      if (e.terminado) return;
      const claves = [];
      if (e.sector !== vigia3d.sector) {
        if (e.sector === "S2" || e.sector === "S3") claves.push("3d:" + e.sector);
        superarSector(vigia3d.sector, e.sector);
        vigia3d.sector = e.sector;
        guardarProgreso();
      }
      if (e.fase !== null && e.fase !== vigia3d.fase) {
        claves.push("3d:coloso:" + e.fase);
        vigia3d.fase = e.fase;
      }
      if (claves.length === 0 || pendientes(claves).length === 0) return;
      control3d.pausar();
      historiaPedir(claves, "tres_d", () => {
        if (control3d) control3d.reanudar();
      });
    }

    // ----------------------------------------------------------------- guardado
    // Todo guardado va con sala = última fogata encendida (docs/ceniza-diseno.md, 10.1). Así una recarga
    // lleva al viajero a la fogata y no a la sala donde se hizo el cambio (cuadros de historia, secretos,
    // compras). La partida en memoria no cambia de sala. Solo al encender una fogata se guarda la sala real,
    // porque encenderFogata deja ultimaFogata igual a la sala actual.
    // Además de la fogata (guardado manual) se guarda solo al vencer a un jefe, al entrar en la fase 3D y en
    // cada cambio de sector 3D (decisión 8 del dueño).
    // Tiempo jugado (FL-14): cada guardado suma a partida.tiempoJugado los segundos de simulación 2D desde el
    // anterior y los de los intentos 3D terminados (caída, salida o victoria). Se suman segundos enteros; la
    // fracción espera al siguiente guardado.
    let tiempoAnotado = 0;       // valor de `tiempo` ya sumado a la partida
    let tiempo3dSinAnotar = 0;   // s de intentos 3D terminados aún no sumados
    let restoTiempo = 0;         // fracción de segundo pendiente
    function anotarTiempo() {
      const total = (tiempo - tiempoAnotado) + tiempo3dSinAnotar + restoTiempo;
      tiempoAnotado = tiempo;
      tiempo3dSinAnotar = 0;
      const enteros = Math.max(0, Math.floor(total + 1e-9));
      restoTiempo = Math.max(0, total - enteros);
      if (enteros > 0) partida = N.sumarTiempo(partida, enteros);
    }

    function guardarProgreso() {
      anotarTiempo();
      if (typeof op.onGuardar !== "function") return;
      const copia = clonar(partida);
      copia.sala = partida.ultimaFogata;
      op.onGuardar(copia);
    }

    // ----------------------------------------------------------------- fogata

    // E en la fogata (AV-05): la enciende (última fogata, consolida los núcleos de la sala y guarda con la sala
    // real) y abre el panel, después del cuadro de su momento (fogata:N, la primera vez). Descansar cura y repuebla.
    function abrirFogata() {
      if (partida.muerto || modo !== "juego") return;
      const res = N.encenderFogata(partida);
      if (!res.ok) {
        mostrar(res.error, true);
        return;
      }
      partida = res.partida;
      guardarProgreso();
      historiaPedir(["fogata:" + escena.sala.zona], "juego", () => {
        if (partida.muerto || modo !== "juego") return;
        modo = "fogata";
        limpiarEntrada();
        ui.fogata(true);
      });
    }

    function cerrarFogata() {
      if (modo !== "fogata") return;
      modo = "juego";
      limpiarEntrada();
      ui.fogata(false);
    }

    // Descansa en la fogata: vida al máximo, consolida núcleos, guarda y repuebla la sala.
    function descansar() {
      const res = N.descansarEnFogata(partida);
      if (!res.ok) return { ok: false, error: res.error };
      partida = res.partida;
      cache.clear();
      repoblarSala();
      guardarProgreso();
      mostrar("Descansas: vida al máximo. Los enemigos han vuelto.");
      return { ok: true };
    }

    function invertirAtributo(atributo) {
      const res = N.invertirPunto(partida, atributo);
      if (!res.ok) {
        mostrar(res.error, true);
        return false;
      }
      partida = res.partida;
      guardarProgreso();
      return true;
    }

    function reiniciarAtributos() {
      const res = N.reiniciarAtributos(partida);
      if (!res.ok) {
        mostrar(res.error, true);
        return false;
      }
      partida = res.partida;
      guardarProgreso();
      mostrar("Atributos reiniciados.");
      return true;
    }

    const piezaPorId = (p, id) => {
      const enInventario = p.inventario.find((x) => x.id === id);
      if (enInventario) return enInventario;
      for (const r of D.RANURAS) {
        if (p.equipo[r] && p.equipo[r].id === id) return p.equipo[r];
      }
      return null;
    };

    // Traduce los cambios del panel a llamadas del núcleo: personaje (spread, ver notas),
    // equipar y desequipar por id, y forjar subida a subida. Si una operación falla, el panel
    // se vuelve a abrir con el estado real de la partida.
    function sincronizarPanel(estado) {
      if (modo !== "fogata") return;
      let p = partida;
      const fallos = [];
      if (D.validarPersonaje(estado.personaje).ok && JSON.stringify(estado.personaje) !== JSON.stringify(p.personaje)) {
        p = Object.assign({}, p, { personaje: clonar(estado.personaje) });
      }
      for (const r of D.RANURAS) {
        const previo = p.equipo[r] ? p.equipo[r].id : null;
        const nuevo = estado.equipadas[r] ? estado.equipadas[r].id : null;
        if (previo === nuevo) continue;
        const res = nuevo === null ? N.desequipar(p, r) : N.equipar(p, nuevo);
        if (res.ok) p = res.partida;
        else fallos.push(res.error);
      }
      const piezas = D.RANURAS.map((r) => estado.equipadas[r]).filter(Boolean).concat(estado.inventario);
      for (const pieza of piezas) {
        const real = piezaPorId(p, pieza.id);
        if (!real) continue;
        let faltan = pieza.forja - real.forja;
        while (faltan > 0) {
          const res = N.forjar(p, pieza.id);
          if (!res.ok) {
            fallos.push(res.error);
            break;
          }
          p = res.partida;
          faltan -= 1;
        }
      }
      if (p !== partida) {
        partida = p;
        guardarProgreso();
      }
      if (fallos.length > 0) {
        mostrar(fallos[0], true);
        ui.refrescarPanel();
      }
    }

    // ----------------------------------------------------------------- jefes y fase 3D
    function limpiarJefe(id) {
      if (escena && escena.jefe && escena.jefe.tipo === id) escena.jefe = null;
      for (const v of cache.values()) {
        if (v.jefe && v.jefe.tipo === id) v.jefe = null;
      }
    }

    // Registro de la derrota de un jefe: XP y puerta (núcleo), cofre del jefe X (AV-10) y autoguardado
    // (decisión 8). Devuelve true si es la primera vez; si ya estaba vencido o el viajero está muerto, false.
    function registrarDerrotaJefe(id) {
      const antes = partida.jefesVencidos.length;
      const nivelAntes = partida.nivel;
      const res = N.registrarJefeVencido(partida, id);
      limpiarJefe(id);
      if (!res.ok) return false;
      partida = res.partida;
      if (partida.jefesVencidos.length === antes) return false;
      let texto = "Derrotado: " + M.TIPOS_ENEMIGO[id].nombre + ".";
      // El jefe X da paso a la fase 3D nada más caer: su cofre se abre solo, con su tirada propia.
      if (M.TIPOS_ENEMIGO[id].jefeX === true) {
        const cofre = N.cofreDeJefe(partida, id);
        if (cofre) {
          const r = N.abrirCofre(partida, cofre, rngCofre(cofre), { desdeOtraSala: true });
          if (r.ok) {
            partida = r.partida;
            texto += " " + textoRecompensa(r.recompensa);
          }
        }
        // Se entra en la 3D sin cruzar ninguna puerta: los núcleos del cofre (y de la sala) se consolidan ya, o la
        // primera caída en la 3D los borraría y el cofre no se puede volver a abrir.
        const c = N.consolidarNucleos(partida);
        if (c.ok) partida = c.partida;
      }
      const nivel = textoNivel(nivelAntes);
      if (nivel) texto += " " + nivel;
      guardarProgreso();
      mostrar(texto);
      return true;
    }

    // Tras registrar la derrota: el cuadro de la caída y, si el jefe da paso a ella, la fase 3D.
    function continuarTrasJefe(id) {
      historiaPedir(["jefe:" + id + ":caida"], "juego", () => {
        if (partida.faseActual === "3d") entrar3D();
      });
    }

    // Derrota de un jefe (gancho de pruebas y combate sin daño pendiente). Si ya estaba vencido no hace nada
    // (el núcleo no da XP dos veces). El cuadro de la caída va antes de la fase 3D.
    function derrotarJefe(id) {
      if (registrarDerrotaJefe(id)) continuarTrasJefe(id);
    }

    // Bonos del personaje para Ceniza3D (docs 4.2 y 5.4). La vida extra va en HP sobre la base.
    function bonosPara3D() {
      const st = stats();
      return {
        vida: st.vidaMax - N.VIDA_BASE,
        dano: redondear2((st.multiplicadorDano - 1) * 100),
        armadura: redondear2(st.armadura * 100),
        velocidad: redondear2((st.multiplicadorVelocidad - 1) * 100),
      };
    }

    function cerrar3d() {
      const c = control3d;
      control3d = null;
      if (c && typeof c.destruir === "function") {
        try {
          c.destruir();
        } catch (e) {
          // El escenario 3D ya no existe: se ignora para no bloquear el regreso a 2D.
        }
      }
      ui.escena3d(false);
    }

    // Fin de un intento 3D: su tiempo cuenta para tiempoJugado (se suma en el siguiente guardado) y sus bajas por
    // arma se acumulan en partida.bajas3d para el resumen de la victoria (todos los intentos, no solo el último).
    function contarIntento3d(r) {
      const t = r && Number(r.tiempo);
      if (Number.isFinite(t) && t > 0) tiempo3dSinAnotar += t;
      if (r && r.bajasPorArma && typeof r.bajasPorArma === "object") partida = N.sumarBajas3d(partida, r.bajasPorArma);
    }

    // Si el intento terminó en un sector posterior al último que vio vigilar3d (el cambio de sector y la caída o la
    // salida cayeron entre dos sondeos), ese sector se da por superado antes de descartar la XP pendiente: así no se
    // pierden su punto de control ni su XP. El sector final es el del resumen (r.sector) o, si no viene, el del estado.
    function cerrarSectorPendiente(r) {
      if (!vigia3d) return;
      const sector = r && N.SECTORES_3D.includes(r.sector) ? r.sector : sector3dActual();
      if (N.SECTORES_3D.indexOf(sector) <= N.SECTORES_3D.indexOf(vigia3d.sector)) return;
      superarSector(vigia3d.sector, sector);
      vigia3d.sector = sector;
    }

    // Acción diferida con el reloj del bucle 2D (D17): avanza con los fotogramas de pantalla (cuadro) y, en prueba,
    // con avanzar(), aunque el modo esté congelado (fase 3D). Solo hay una a la vez.
    function esperar(segundos, accion) {
      espera = { t: segundos, accion };
    }
    function avanzarEspera(dt) {
      if (!espera) return;
      espera.t -= dt;
      if (espera.t > 1e-9) return;
      const accion = espera.accion;
      espera = null;
      accion();
    }

    // Victoria en 3D: se cobra la XP del Coloso, se marca la victoria (colosoVencido) y se guarda ya, para no perderla
    // si se cierra la página. La fase 3D sigue montada 4,5 s (FISICA.finalVistaT, D17): se ve la caída del Coloso y
    // su panel. Después sale el cuadro del final, se cierra la fase 3D, se abre el resumen (G5-07) y se avisa a la
    // página (registro y guardado).
    function alVictoria3d(r) {
      contarIntento3d(r);
      const actual = sector3dActual();
      if (vigia3d && vigia3d.sector !== actual) superarSector(vigia3d.sector, actual);
      superarSector(actual, "COLOSO");
      xp3dPendiente = {};
      const res = N.registrarVictoria(partida);
      if (!res.ok) {
        // Sin victoria registrada (hoy no hay forma de llegar aquí): ni cuadro final, ni resumen, ni onVictoria. Se
        // vuelve a la pausa 2D como al salir de la fase 3D, con el error a la vista.
        cerrar3d();
        modo = "pausa";
        ui.pausa(true);
        guardarProgreso();
        mostrar("No se pudo registrar la victoria: " + res.error, true);
        return;
      }
      partida = res.partida;
      guardarProgreso();
      const r3 = r && typeof r === "object" ? r : {};
      esperar(FISICA.finalVistaT, () => {
        historiaPedir(["final"], "victoria", () => {
          cerrar3d();
          abrirResumenVictoria(r3);
        });
      });
    }

    // Resumen de la victoria y aviso a la página (onVictoria: registro). Tras el cuadro «final».
    function abrirResumenVictoria(r3) {
      mostrar("Coloso derrotado. Victoria.");
      anotarTiempo();
      datosResumen = resumenVictoria(r3);
      ui.resumen(datosResumen);
      if (typeof op.onVictoria === "function") op.onVictoria(clonar(partida));
    }

    // Arma con más cuenta en `cuentas` ({ arma: n }), en el orden de `orden` si empatan; null si todas valen 0.
    function masUsada(cuentas, orden) {
      let mejor = null;
      for (const a of orden) {
        const n = Number(cuentas && cuentas[a]) || 0;
        if (n > 0 && (mejor === null || n > cuentas[mejor])) mejor = a;
      }
      return mejor;
    }

    // Resumen de la partida ganada (DEC-6, P1-#14, FL-13): tiempo jugado (FL-14), bajas de la 2D (las de usos: con
    // arma) y de todos los intentos 3D (partida.bajas3d, acumuladas en contarIntento3d), arma favorita de cada fase
    // (2D: más usos; 3D: más bajas en todos los intentos), XP y nivel. Solo lectura.
    function resumenVictoria(r3) {
      const usos = partida.usos || {};
      const bajas2d = ARMAS_2D.reduce((t, a) => t + (Number(usos[a]) || 0), 0);
      const porArma = partida.bajas3d || {};
      const total3d = ARMAS_3D.reduce((t, a) => t + (Number(porArma[a]) || 0), 0);
      const sinDesglose = !(r3.bajasPorArma && typeof r3.bajasPorArma === "object");
      // Un resumen 3D sin desglose por arma (no debería pasar): su total menos el Coloso.
      const bajas3d = total3d > 0 || !sinDesglose ? total3d : Math.max(0, (Number(r3.enemigosDerrotados) || 0) - 1);
      const favorita2d = masUsada(usos, ARMAS_2D);
      const favorita3d = masUsada(porArma, ARMAS_3D);
      return {
        tiempo: partida.tiempoJugado,
        bajas2d,
        jefes: partida.jefesVencidos.length,
        bajas3d,
        arma2d: favorita2d ? NOMBRE_ARMA[favorita2d] : null,
        arma3d: favorita3d ? NOMBRE_ARMA_3D[favorita3d] : (ARMAS_3D.includes(r3.arma) ? NOMBRE_ARMA_3D[r3.arma] : null),
        nivel: partida.nivel,
        xp: partida.xp,
        muertes: partida.muertes,
        epilogo: CH.texto("final.pregunta", datosHistoria(partida.personaje)),
      };
    }

    // Caída en 3D: cuenta como muerte del viajero y vuelve a la última fogata. La XP del sector a medias se
    // pierde; el punto de control (sector3d) se conserva. La fase 3D sigue montada 4,5 s con su panel «Has caído»
    // (tiempo, XP y bajas) antes de volver (D17).
    function alCaida3d(r) {
      contarIntento3d(r);
      cerrarSectorPendiente(r);
      xp3dPendiente = {};
      esperar(FISICA.finalVistaT, () => {
        cerrar3d();
        partida = N.danioAJugador(partida, 1e6);
        volverAFogata();
        mostrar(AVISO_CAIDA_3D, true);
        historiaPedir(["fogata:morir"], "juego", null);
      });
    }

    // «Volver a la fase 3D» del menú de pausa 2D: solo en pausa y con la partida en la fase 3D.
    function volverA3dDesdePausa() {
      if (modo !== "pausa" || partida.faseActual !== "3d" || partida.muerto) return;
      entrar3D();
    }

    // Salida desde el menú de pausa de 3D: regresa a la pantalla de pausa de 2D sin penalización. Como al caer, la
    // XP del sector a medias se pierde (AV-13: salir y caer valen igual) y se guarda.
    function alSalir3d(r) {
      contarIntento3d(r);
      cerrarSectorPendiente(r);
      xp3dPendiente = {};
      cerrar3d();
      modo = "pausa";
      ui.pausa(true);
      guardarProgreso();
    }

    // Entrar en la fase 3D: se guarda (decisión 8) y el cuadro de entrada (y el del sector del punto de control)
    // se muestran antes de arrancar Ceniza3D, que se comprueba al final, cuando ya han tenido tiempo de cargar sus
    // scripts.
    function entrar3D() {
      modo = "tres_d";
      limpiarEntrada();
      ui.pausa(false);
      ui.fogata(false);
      ui.escena3d(true);
      if (aviso.texto === AVISO_FASE_3D) aviso = { texto: "", t: 0, error: false };
      // Pasar a la 3D es dejar la sala sin cruzar una puerta: se consolidan sus núcleos (una caída en la 3D vuelve a
      // la fogata con nucleosSala a 0).
      const c = N.consolidarNucleos(partida);
      if (c.ok) partida = c.partida;
      guardarProgreso();
      // onFase3D puede devolver la promesa de descarga de la fase 3D: si sigue en curso al arrancar, se espera (M9).
      carga3d = typeof op.onFase3D === "function" ? op.onFase3D(clonar(partida)) : null;
      const claves = ["3d:entrada"];
      if (partida.sector3d !== "COLOSO") claves.push("3d:" + partida.sector3d);
      historiaPedir(claves, "tres_d", arrancar3D);
    }

    function arrancar3D() {
      const C3 = globalThis.Ceniza3D;
      if (!C3 || typeof C3.start !== "function") {
        // Con red lenta la descarga (con los activos CC0) aún no ha terminado: se avisa y se arranca al llegar, en vez de
        // fallar con «no está cargada». Si la descarga falla, se cae al aviso de siempre.
        if (carga3d && typeof carga3d.then === "function") {
          const espera = carga3d;
          carga3d = null;
          // Ronda 2 (M7): el rótulo va dentro de la capa 3D (que tapa el escenario 2D, donde no se veía) y la espera se
          // puede cancelar con Esc o con «Volver» (ponerPausa). Cada espera lleva su número: una cancelada no arranca nada.
          const n = ++esperaCarga3d;
          if (typeof ui.cargando3d === "function") ui.cargando3d("Cargando la fase 3D…");
          // Ronda 3 (b11): el rótulo cuenta los segundos de espera (sin barra: la descarga no da progreso).
          const t0 = Date.now();
          const contar = () => {
            if (n !== esperaCarga3d || modo !== "tres_d") return;
            if (typeof ui.cargando3d === "function") ui.cargando3d("Cargando la fase 3D… " + Math.round((Date.now() - t0) / 1000) + " s");
            const h = setTimeout(contar, 1000);
            if (h && typeof h.unref === "function") h.unref();
          };
          const h0 = setTimeout(contar, 1000);
          if (h0 && typeof h0.unref === "function") h0.unref();
          const seguir = (ok) => {
            if (n !== esperaCarga3d || modo !== "tres_d") return;
            esperaCarga3d = 0;
            if (typeof ui.cargando3d === "function") ui.cargando3d(null);
            if (ok === false && !globalThis.Ceniza3D) {
              // Ronda 3 (b11): la descarga falló. Se vuelve a la pausa 2D con «Volver a la fase 3D» enfocado (reintenta)
              // y un aviso que lo dice, en vez del «no está cargada en esta página» de una página sin fase 3D.
              ui.escena3d(false);
              modo = "pausa";
              limpiarEntrada();
              ui.pausa(true);
              if (typeof ui.enfocar3dPausa === "function") ui.enfocar3dPausa();
              mostrar(AVISO_DESCARGA_3D, true);
              return;
            }
            arrancar3D();
          };
          espera.then(seguir, () => seguir(false));
          return;
        }
        modo = "juego";
        ui.escena3d(false);
        mostrar("La fase 3D no está cargada en esta página.", true);
        return;
      }
      // Una instancia anterior se destruye antes de arrancar otra: no quedan dos canvas ni dos bucles.
      if (control3d) {
        const previo = control3d;
        control3d = null;
        if (typeof previo.destruir === "function") {
          try {
            previo.destruir();
          } catch (e) {
            // La instancia anterior ya no existe: nada que destruir.
          }
        }
      }
      // Punto de control (COL-09, FL-11, AV-03): se empieza en el último sector alcanzado, con sus armas
      // previas (sectorInicial). Cada intento tras una caída usa otra semilla (BAL-11): semilla + muertes.
      xp3dPendiente = {};
      vigia3d = { sector: partida.sector3d, fase: null };
      try {
        control3d = C3.start({
          contenedor: ui.contenedor3d(),
          bonos: bonosPara3D(),
          semilla: (partida.semilla + partida.muertes) % 4294967296,
          sectorInicial: partida.sector3d,
          onVictoria: alVictoria3d,
          onCaida: alCaida3d,
          onSalir: alSalir3d,
          // La XP del panel «Has caído» es la de todo el intento; la del sector a medias se descarta (alCaida3d).
          avisoCaida: AVISO_XP_CAIDA_3D,
          onXP: (n) => {
            const cantidad = Number(n);
            if (!(cantidad > 0)) return;
            const sector = sector3dActual();
            xp3dPendiente[sector] = (xp3dPendiente[sector] || 0) + cantidad;
          },
        });
      } catch (e) {
        control3d = null;
        ui.escena3d(false);
        modo = "juego";
        mostrar("No se pudo iniciar la fase 3D: " + e.message, true);
      }
    }

    // ----------------------------------------------------------------- ayudas: cuadro de controles y pistas
    const ayudaVista = (id) => Array.isArray(partida.ayudas) && partida.ayudas.includes(id);
    const enZona1 = () => Boolean(escena && escena.sala.zona === 1);
    // El viajero toca la fogata de la sala actual (mismo criterio que el aviso de E: pistaCercana).
    const enFogata = () => Boolean(escena && escena.sala.fogata && viajero &&
      solapa(caja(viajero.x, viajero.y, VIAJERO.ancho + 12, VIAJERO.alto), caja(escena.sala.fogata.x, escena.sala.fogata.y, 36, 48)));
    const cofreCerca = () => Boolean(escena && viajero && escena.sala.cofres.some((c, i) =>
      !partida.cofresAbiertos.includes(escena.sala.id + "#" + i) &&
      Math.abs(c.x - viajero.x) <= AYUDA.cofreDist && Math.abs(c.y - viajero.y) <= AYUDA.alturaDist));
    const enemigoCerca = () => Boolean(escena && viajero && escena.enemigos.some((e) =>
      !e.muerto && Math.abs(e.x - viajero.x) <= AYUDA.enemigoDist && Math.abs(e.y - viajero.y) <= AYUDA.alturaDist));

    // Pistas de la primera zona. `vigente` dice si el momento sigue dando: se comprueba al mostrarla.
    const PISTAS = Object.freeze({
      fogata: {
        vigente: () => enZona1() && enFogata(),
        texto: () => "E enciende la fogata: guarda. Descansar cura y hace volver a los enemigos.",
      },
      cofre: { vigente: () => enZona1() && cofreCerca(), texto: () => "E abre el cofre." },
      ataque: {
        vigente: () => enZona1() && enemigoCerca(),
        texto: () => (esTactil() ? "Botón Atacar: ataca con el arma activa." : "J ataca con el arma activa."),
      },
    });

    // Una pista sale una sola vez por partida (partida.ayudas). Si su momento ocurre mientras otra se
    // muestra, espera en la cola. Al mostrarla se marca como vista y se guarda.
    function encolarPista(id) {
      if (ayudaVista(id) || colaPistas.includes(id) || (pistaVisible && pistaVisible.id === id)) return;
      colaPistas.push(id);
      siguientePista();
    }

    // Muestra la siguiente pista de la cola que todavía dé. Las que ya no dan se descartan sin marcar:
    // si el viajero vuelve al momento, se encolan otra vez.
    function siguientePista() {
      while (!pistaVisible && colaPistas.length > 0) {
        const id = colaPistas.shift();
        if (ayudaVista(id) || !PISTAS[id].vigente()) continue;
        pistaVisible = { id, texto: PISTAS[id].texto(), t: AYUDA.pistaT };
        partida = N.marcarAyuda(partida, id);
        guardarProgreso();
      }
    }

    // Al final de cada fotograma de juego: llegar a la fogata (solo en la primera zona), y cofre o enemigo cerca.
    function comprobarPistas() {
      const dentro = enFogata();
      if (dentro && !fogataAntes && enZona1()) encolarPista("fogata");
      fogataAntes = dentro;
      if (!enZona1()) return;
      if (cofreCerca()) encolarPista("cofre");
      if (enemigoCerca()) encolarPista("ataque");
    }

    // Cuadro de controles, como el de historia: congela la simulación hasta que se cierra.
    // volverA: "juego" al empezar la partida o "pausa" desde el menú de pausa.
    function abrirLeyenda(volverA, alTerminar) {
      if (modo === "ayuda") return;
      leyenda = { volverA, alTerminar: alTerminar || null };
      modo = "ayuda";
      limpiarEntrada();
      entrada.izq = false;
      entrada.der = false;
      ui.pausa(false);
      ui.leyenda(true);
    }

    // Cierra el cuadro y vuelve al modo previo (la pausa, si se abrió desde ella). Marca «controles» como
    // visto la primera vez y guarda. Luego llama a alTerminar, si lo hay.
    function cerrarLeyenda() {
      if (modo !== "ayuda" || !leyenda) return;
      const h = leyenda;
      leyenda = null;
      modo = h.volverA;
      ui.leyenda(false);
      if (modo === "pausa") ui.pausa(true);
      if (!ayudaVista("controles")) {
        partida = N.marcarAyuda(partida, "controles");
        guardarProgreso();
      }
      if (h.alTerminar) h.alTerminar();
    }

    // «Controles» del menú de pausa: reabre la leyenda desde la pausa.
    function verControles() {
      if (modo === "pausa") abrirLeyenda("pausa", null);
    }

    // Al empezar, si la partida no ha visto los controles (partida nueva, o una guardada sin ese campo),
    // el cuadro sale después del despertar y de la entrada de la zona.
    const mostrarControlesPendientes = () => {
      if (!ayudaVista("controles")) abrirLeyenda("juego", null);
    };

    // Texto de la pista visible en su línea, o "" si no hay ninguna.
    const pistaActual = () => (pistaVisible ? pistaVisible.texto : "");

    // ----------------------------------------------------------------- simulación
    function tickTimers() {
      const v = viajero;
      v.invT = Math.max(0, v.invT - PASO);
      v.esquivaCd = Math.max(0, v.esquivaCd - PASO);
      v.armaCd = D.restarFotograma(v.armaCd, PASO);
      v.bufSalto = D.restarFotograma(v.bufSalto, PASO);
      v.bufAtaque = D.restarFotograma(v.bufAtaque, PASO);
      v.bufEsquiva = D.restarFotograma(v.bufEsquiva, PASO);
      v.coyoteT = D.restarFotograma(v.coyoteT, PASO);
      if (v.comboT > 0) {
        v.comboT -= PASO;
        if (v.comboT <= 0) v.combo = 0;
      }
      avanzarEfectos();
      if (aviso.t > 0) {
        aviso.t -= PASO;
        if (aviso.t <= 0) aviso = { texto: "", t: 0, error: false };
      }
      if (pistaVisible) {
        pistaVisible.t -= PASO;
        if (pistaVisible.t <= 0) pistaVisible = null;
      }
      siguientePista();
    }

    function avanzarEfectos() {
      for (const ef of escena.efectos) ef.restante -= PASO;
      escena.efectos = escena.efectos.filter((ef) => ef.restante > 0);
    }

    // Un fotograma fijo de 1/60 s. Durante la animación de cofre y la caída solo avanzan los tiempos.
    // Una pausa pendiente (la ventana perdió el foco en el cofre o la caída, B13) se aplica al volver a juego.
    function paso() {
      if (pausaPendiente && modo === "juego") {
        pausaPendiente = false;
        ponerPausa(true);
        return;
      }
      if (modo === "cofre" || modo === "muerte") {
        tiempo += PASO;
        modoT -= PASO;
        avanzarEfectos();
        if (modoT <= 0) {
          if (modo === "muerte") terminarMuerte();
          else modo = "juego";
        }
        return;
      }
      if (modo !== "juego") return;
      tiempo += PASO;
      tickTimers();
      const v = viajero;
      const dirX = (entrada.der ? 1 : 0) - (entrada.izq ? 1 : 0);
      if (dirX !== 0 && v.esquivaT <= 0 && v.empujeT <= 0) v.mirando = dirX;
      const eventos = [];
      procesarEntrada(eventos);
      if (modo !== "juego") return;
      const eraAire = !v.enSuelo;
      fisicaViajero(dirX, stats());
      if (eraAire && v.enSuelo && v.caida) impactoCaida(eventos);
      actualizarProyectilesEscena(eventos);
      actualizarEnemigosEscena(eventos);
      contactos(eventos);
      aplicarEventos(eventos);
      if (modo === "juego") comprobarPistas();
    }

    // avanzar(s) avanza s segundos de simulación en fotogramas de 1/60 s. No avanza en pausa, en fogata,
    // en cuadros de historia, en 3D ni tras la victoria (ver modoCongelado). Una espera pendiente (el final de un
    // intento 3D, D17) sí corre con esos fotogramas, como con el bucle de pantalla; al cumplirse, sigue la simulación.
    function avanzar(segundos) {
      const s = Number(segundos);
      if (!Number.isFinite(s) || s < 0) throw new RangeError("avanzar necesita un número de segundos no negativo");
      const pasos = Math.round(s / PASO);
      vigilar3d();
      for (let i = 0; i < pasos; i++) {
        if (espera) {
          avanzarEspera(PASO);
          continue;
        }
        if (modoCongelado()) break;
        paso();
      }
      ui.hud();
      return estado();
    }

    // ----------------------------------------------------------------- lecturas
    function estado() {
      const r = N.resumen(partida);
      const j = escena ? escena.jefe : null;
      return {
        version: VERSION,
        modo,
        tiempo: redondear2(tiempo),
        sala: partida.sala,
        zona: r.zona,
        fase: partida.faseActual,
        vida: partida.vida,
        vidaMax: r.vidaMax,
        muerto: partida.muerto,
        nivel: r.nivel,
        xp: r.xp,
        nucleos: partida.nucleos,
        nucleosSala: partida.nucleosSala,
        chatarra: partida.chatarra,
        arma: viajero ? viajero.arma : null,
        enemigosVivos: escena ? escena.enemigos.filter((e) => !e.muerto).length : 0,
        jefe: j ? { tipo: j.tipo, vida: j.vida, vidaMax: j.vidaMax, fase: j.fase } : null,
        jugador: viajero
          ? { x: redondear2(viajero.x), y: redondear2(viajero.y), enSuelo: viajero.enSuelo, invulnerable: viajero.invT > 0 }
          : null,
        cofresAbiertos: partida.cofresAbiertos.length,
        jefesVencidos: partida.jefesVencidos.slice(),
        armas: partida.armas.slice(),
        maestria: Object.fromEntries(ARMAS_2D.map((a) => [a, maestriaDe(a)])),
        secretos: partida.secretos.slice(),
        usos: Object.assign({}, partida.usos),
        consumibles: Object.assign({}, partida.consumibles),
        sector3d: partida.sector3d,
        sectores3d: partida.sectores3d.slice(),
        tiempoJugado: partida.tiempoJugado,
        historia: partida.historia.slice(),
        ayudas: Array.isArray(partida.ayudas) ? partida.ayudas.slice() : [],
        dialogo: historia ? verHistoria() : null,
        pista: pistaActual(),
        aviso: aviso.texto,
        esperaFinal: espera ? redondear2(Math.max(0, espera.t)) : null,
        resumen: datosResumen ? clonar(datosResumen) : null,
      };
    }

    // Aviso de E junto al objeto más cercano al alcance del viajero.
    function pistaCercana() {
      if (!escena || modo !== "juego") return null;
      const v = viajero;
      const area = caja(v.x, v.y, VIAJERO.ancho + 12, VIAJERO.alto);
      const sala = escena.sala;
      if (sala.fogata && solapa(area, caja(sala.fogata.x, sala.fogata.y, 36, 48))) {
        const encendida = partida.ultimaFogata === sala.id;
        return { texto: encendida ? "E: descansar" : "E: encender fogata", x: sala.fogata.x, y: sala.fogata.y - 60 };
      }
      for (let i = 0; i < sala.cofres.length; i++) {
        const c = sala.cofres[i];
        if (solapa(area, { x0: c.x - 20, x1: c.x + 20, y0: c.y - 28, y1: c.y })) {
          const id = sala.id + "#" + i;
          const abierto = partida.cofresAbiertos.includes(id);
          const texto = abierto ? "Cofre abierto" : N.cofreDisponible(partida, id) ? "E: abrir cofre" : "Sellado: vence al jefe";
          return { texto, x: c.x, y: c.y - 40 };
        }
      }
      if (secretoVisible() && solapa(area, cajaSecreto(sala))) {
        return { texto: "E: recoger secreto", x: sala.secreto.x, y: sala.secreto.y - 60 };
      }
      for (const d of sala.puertas) {
        if (solapa(area, { x0: d.x, x1: d.x + d.ancho, y0: d.y, y1: d.y + d.alto })) {
          const bloqueada = !N.puertaAbierta(partida, d);
          return { texto: bloqueada ? "Puerta cerrada" : "E: cruzar", x: d.x + d.ancho / 2, y: d.y - 20 };
        }
      }
      return null;
    }

    // Puerta bloqueada por jefe no vencido: la regla es la del núcleo (puertaAbierta), solo para mostrarla.
    const puertaBloqueada = (d) => !N.puertaAbierta(partida, d);

    function vista() {
      return {
        sala: escena.sala,
        enemigos: escena.enemigos,
        jefe: escena.jefe,
        proyectiles: escena.proyectiles,
        efectos: escena.efectos,
        viajero,
        tiempo,
        parpadea: modo === "juego",
        ultimaFogata: partida.ultimaFogata,
        muerte: modo === "muerte",
        puertaBloqueada,
        cofreAbierto: (id) => partida.cofresAbiertos.includes(id),
        cofreSellado: (id) => !N.cofreDisponible(partida, id),
        pista: pistaCercana(),
        secreto: secretoVisible() ? escena.sala.secreto : null,
      };
    }

    // Ganchos de pruebas (CENIZA_TEST.preparar): preparan escenarios difíciles de alcanzar jugando. Solo con prueba=1.
    // datos: { jefeVida (PV del jefe de la sala), enemigo: { indice, x } (mueve al enemigo vivo `indice`),
    // proyectil (se añade a la escena tal cual), consumibles: { curacion, bomba }, vulnerable (quita la
    // invulnerabilidad del viajero) }. Devuelve true si se aplicó todo.
    function prepararPrueba(datos) {
      const d = datos || {};
      let ok = true;
      if (d.jefeVida !== undefined) {
        if (escena.jefe) escena.jefe.vida = Number(d.jefeVida);
        else ok = false;
      }
      if (d.enemigo) {
        const e = escena.enemigos.filter((x) => !x.muerto)[d.enemigo.indice];
        if (e) e.x = Number(d.enemigo.x);
        else ok = false;
      }
      if (d.proyectil) escena.proyectiles.push(Object.assign({ golpeados: [], perfora: false, cadena: 0 }, d.proyectil));
      if (d.consumibles) partida = Object.assign(clonar(partida), { consumibles: Object.assign({}, partida.consumibles, d.consumibles) });
      if (d.vulnerable) {
        viajero.invT = 0;
        viajero.esquivaT = 0;
      }
      return ok;
    }

    // Gancho de pruebas (CENIZA_TEST.matarEnemigosDeSala): mata a los enemigos vivos de la sala actual, sin efectos fuera de ella.
    function matarEnemigosDeSala() {
      const vivos = escena.enemigos.filter((e) => !e.muerto);
      for (const e of vivos) {
        e.muerto = true;
        const res = N.registrarEnemigoVencido(partida, e.tipo, e.ultimoGolpePor || null);
        if (res.ok) partida = res.partida;
      }
      escena.enemigos = [];
      return vivos.length;
    }

    // Al empezar: el despertar (clave "inicio") va antes de moverse. Si ya estaba visto, pasa directo
    // a la entrada de la sala. Tras el despertar, alEntrarSala muestra los cuadros de la zona si faltan,
    // y después, si la partida no ha visto los controles, el cuadro de controles.
    function iniciar() {
      cargarSala(partida.sala, null);
      // Una partida ganada solo llega aquí si la página la reabre con el registro pendiente (la victoria se guarda
      // antes de los 4,5 s de la caída del Coloso y se recargó en ese hueco): se ofrecen el cuadro «final» si no se
      // vio, el resumen y el registro (onVictoria), como al terminar.
      if (partida.faseActual === "victoria") {
        historiaPedir(["final"], "victoria", () => abrirResumenVictoria({}));
        return;
      }
      mostrar("Entras en la sala «" + escena.sala.nombre + "».");
      historiaPedir(["inicio"], "juego", () => alEntrarSala(() => {
        // Una partida guardada en la fase 3D (autoguardado al entrar en ella o victoria antigua normalizada) se reabre
        // en 2D en la última fogata: el aviso fijo dice que sigue en la 3D y dónde está el botón para volver.
        if (partida.faseActual === "3d" && modo === "juego") mostrar(AVISO_FASE_3D, false, Infinity);
        mostrarControlesPendientes();
      }));
    }

    // Al perder el foco: pausa ya si se está jugando; en el cofre o en la caída, al volver a juego (B13).
    function pausarAlPerderFoco() {
      if (modo === "cofre" || modo === "muerte") pausaPendiente = true;
      else ponerPausa(true);
    }

    function ponerPausa(activa) {
      if (activa && modo === "tres_d" && esperaCarga3d && !control3d) {
        // Ronda 2 (M7): se cancela la espera de la descarga de la fase 3D y se vuelve a la pausa 2D.
        esperaCarga3d = 0;
        if (typeof ui.cargando3d === "function") ui.cargando3d(null);
        ui.escena3d(false);
        modo = "pausa";
        limpiarEntrada();
        ui.pausa(true);
        // Ronda 3 (b11): el foco va a «Volver a la fase 3D» (antes se quedaba en <body>).
        if (typeof ui.enfocar3dPausa === "function") ui.enfocar3dPausa();
        return;
      }
      if (!activa) pausaPendiente = false;
      if (activa && modo === "juego") {
        modo = "pausa";
        limpiarEntrada();
      } else if (!activa && modo === "pausa") {
        modo = "juego";
        limpiarEntrada();   // lo pulsado durante la pausa no se ejecuta al reanudar
      }
      ui.pausa(modo === "pausa");
    }

    // Arma equipada del viajero, para el HUD (sin calcular el estado completo cada fotograma).
    const armaActiva = () => (viajero ? viajero.arma : null);

    function destruir() {
      espera = null;
      if (control3d) cerrar3d();
    }

    return {
      iniciar,
      paso,
      avanzar,
      estado,
      vista,
      aviso: () => aviso,
      entrada,
      modo: () => modo,
      modoCongelado,
      arma: armaActiva,
      pista: () => pistaCercana(),
      partida: () => partida,
      ponerPausa,
      pausarAlPerderFoco,
      abrirFogata,
      cerrarFogata,
      descansar,
      invertirAtributo,
      reiniciarAtributos,
      sincronizarPanel,
      intentarCruzar,
      matarEnemigosDeSala,
      derrotarJefe,
      usarConsumible,
      prepararPrueba,
      entrar3D,
      volverA3dDesdePausa,
      avanzarEspera,
      comprarArma,
      cambiarArmaCiclica,
      avanzarHistoria,
      cerrarLeyenda,
      verControles,
      pistaActual,
      vigilar3d,
      enemigosVivos,
      secretosDisponibles,
      cooldownArma,
      moverViajeroPrueba,
      avisar: mostrar,
      destruir,
    };
  }

  // ----------------------------------------------------------------- DOM
  // Estilos de la interfaz. Colores del juego; el aviso y la pantalla son de una columna en móvil.
  const ESTILO = `
.av-raiz{box-sizing:border-box;width:100%;max-width:960px;margin:0 auto;padding:12px 16px;background:#0b0807;color:#f3e9d8;font:15px/1.4 system-ui,sans-serif;overflow-wrap:anywhere}
.av-raiz *{box-sizing:border-box}
.av-escena{position:relative;width:100%}
.av-canvas{display:block;width:100%;height:auto;aspect-ratio:16/9;background:#0b0807;border:1px solid #4a3b32;border-radius:6px;touch-action:none}
.av-hud{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin:10px 0}
.av-barra{width:160px;max-width:100%;height:14px;background:#2a201b;border:1px solid #4a3b32;border-radius:4px;overflow:hidden}
.av-barra-relleno{height:100%;width:100%;background:#b3262b}
.av-grupo{display:flex;flex-wrap:wrap;gap:8px}
.av-boton{min-height:44px;min-width:44px;padding:8px 12px;border:1px solid #4a3b32;border-radius:6px;background:#1c1714;color:#f3e9d8;font:inherit;cursor:pointer}
.av-boton[aria-pressed="true"]{border-color:#e06b2d;background:#3a1f12}
.av-boton:disabled{opacity:.45;cursor:not-allowed}
.av-boton:focus-visible,.av-canvas:focus-visible{outline:3px solid #e06b2d;outline-offset:2px}
.av-mensaje{min-height:24px;margin:6px 0;color:#f3e9d8}
.av-solo-lector{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.av-mensaje[data-error="true"]{color:#ff8a80}
.av-panel{display:none;margin-top:12px;padding:12px;border:1px solid #4a3b32;border-radius:8px;background:#1c1714}
.av-panel:focus{outline:none}
.av-h{margin:0 0 8px;font-size:18px}
.av-fila{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid #4a3b32}
.av-tactil{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;margin-top:10px;touch-action:none}
.av-personaje{margin-top:10px}
.av-3d{display:none;position:fixed;top:0;left:0;right:0;height:100vh;height:100dvh;z-index:35;background:#05060a;overflow:hidden;overscroll-behavior:contain}
.av-historia{display:none;position:fixed;inset:0;z-index:40;align-items:flex-end;justify-content:center;padding:16px;background:rgba(11,8,7,.6)}
.av-historia-caja{width:100%;max-width:640px;max-height:70vh;overflow:auto;padding:16px;background:#1c1714;border:1px solid #4a3b32;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.5)}
.av-historia-titulo{margin:0 0 8px;font-size:15px;font-weight:600;color:#e06b2d}
.av-historia-texto{margin:0 0 14px;font-size:17px;line-height:1.5;color:#f3e9d8}
.av-historia-pie{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}
.av-historia-progreso{font-size:13px;color:#b9b2a6}
.av-pista{min-height:22px;margin:0 0 6px;color:#f2a541}
.av-leyenda-lista{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px;margin:0 0 12px}
.av-leyenda-lista dt{font-weight:600;color:#e06b2d}
.av-leyenda-lista dd{margin:0;color:#f3e9d8}
.av-leyenda-nota{margin:0 0 14px;font-size:13px;color:#b9b2a6}
.av-tactil-izq,.av-tactil-der{display:contents}
.av-solo-horizontal{display:none}
.av-epilogo{margin:0 0 12px;font-size:17px;line-height:1.5;font-style:italic;color:#f2a541}
.av-resumen-registro{display:flex;justify-content:center;margin-top:12px}
.av-resumen-registro:empty{display:none}
@media (orientation:landscape) and (max-height:500px){
.av-raiz{padding:8px 12px;font-size:13px}
.av-canvas{width:auto;max-width:100%;height:calc(100vh - var(--av-hud-alto,110px) - 24px);height:calc(100dvh - var(--av-hud-alto,110px) - 24px);margin:0 auto}
.av-hud{gap:2px 12px;margin:4px 0}
.av-barra{width:96px}
.av-hud .av-armas{display:none}
.av-solo-horizontal{display:inline}
.av-mensaje{min-height:18px;margin:2px 0}
.av-pista{min-height:18px;margin:0 0 2px}
.av-tactil{position:absolute;left:0;right:0;top:0;height:calc(100vh - var(--av-hud-alto,110px) - 24px);height:calc(100dvh - var(--av-hud-alto,110px) - 24px);margin:0;pointer-events:none;display:block}
.av-tactil .av-boton{pointer-events:auto;min-width:44px;padding:6px 8px;font-size:13px;background:rgba(28,23,20,.72)}
.av-tactil-izq{display:flex;flex-direction:column;gap:8px;position:absolute;left:0;bottom:0}
.av-tactil-der{display:grid;grid-template-columns:repeat(2,auto);gap:6px;position:absolute;right:0;bottom:0}
}
`;

  function crearEl(doc, tag, clase, texto) {
    const el = doc.createElement(tag);
    if (clase) el.setAttribute("class", clase);
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  // Con etiqueta, el nombre accesible es la etiqueta, que debe contener el texto visible (WCAG 2.5.3).
  // Sin etiqueta, el nombre es el texto visible.
  function boton(doc, texto, etiqueta, alPulsar) {
    const b = crearEl(doc, "button", "av-boton", texto);
    b.setAttribute("type", "button");
    if (etiqueta) b.setAttribute("aria-label", etiqueta);
    b.addEventListener("click", alPulsar);
    return b;
  }

  // Escribe solo si cambia: el HUD se actualiza en cada fotograma y reasignar el mismo texto o atributo
  // genera trabajo del navegador y avisos de mutación que un lector de pantalla puede anunciar otra vez.
  function fijarTexto(el, t) {
    if (el.textContent !== t) el.textContent = t;
  }
  function fijarAtributo(el, nombre, valor) {
    const s = String(valor);
    if (el.getAttribute(nombre) !== s) el.setAttribute(nombre, s);
  }
  // ¿Está `nodo` dentro de `ancestro` (o es él)? Recorre los padres, sin depender de Node.contains.
  function estaDentro(ancestro, nodo) {
    for (let n = nodo || null; n; n = n.parentNode) if (n === ancestro) return true;
    return false;
  }

  // Monta la aventura en `contenedor`. Ver el uso al principio del archivo.
  function montar(opciones) {
    const op = opciones && typeof opciones === "object" ? opciones : {};
    if (!op.contenedor || typeof op.contenedor.appendChild !== "function") {
      throw new TypeError("montar necesita un contenedor del DOM");
    }
    if (!op.partida || typeof op.partida !== "object") {
      throw new TypeError("montar necesita una partida de CenizaAventuraNucleo");
    }
    const doc = op.contenedor.ownerDocument || globalThis.document;

    // Ganchos que el motor llama. Se reemplazan abajo, antes de iniciar la partida.
    const ui = {
      hud: () => {},
      fogata: () => {},
      pausa: () => {},
      escena3d: () => {},
      cargando3d: () => {},
      contenedor3d: () => null,
      refrescarPanel: () => {},
      historia: () => {},
      leyenda: () => {},
      resumen: () => {},
    };
    const motor = crearMotor(op, ui);

    // ----------------------------------------------------------------- escenario 2D
    const raiz = crearEl(doc, "div", "av-raiz");
    raiz.appendChild(crearEl(doc, "style", null, ESTILO));
    const escenario = crearEl(doc, "div", "av-escena");

    const canvas = doc.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    canvas.setAttribute("class", "av-canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Escena de Ceniza: sala de la aventura");
    canvas.setAttribute("tabindex", "0");
    const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    escenario.appendChild(canvas);

    // HUD: vida, nivel, núcleos, chatarra, zona y armas. Texto en español, sin emojis.
    const hud = crearEl(doc, "div", "av-hud");
    const vidaBarra = crearEl(doc, "div", "av-barra");
    const vidaRelleno = crearEl(doc, "div", "av-barra-relleno");
    vidaBarra.appendChild(vidaRelleno);
    const vidaTexto = crearEl(doc, "span", null, "");
    const nivelTexto = crearEl(doc, "span", null, "");
    const nucleosTexto = crearEl(doc, "span", null, "");
    const chatarraTexto = crearEl(doc, "span", null, "");
    const zonaTexto = crearEl(doc, "span", null, "");
    // Consumibles (AV-01): cuántas curaciones y bombas quedan, con su tecla en escritorio.
    const consumiblesTexto = crearEl(doc, "span", "av-consumibles", "");
    // Arma activa en texto: solo se ve en horizontal compacto, donde se ocultan los botones 1 a 4 (CTL-02).
    const armaTexto = crearEl(doc, "span", "av-solo-horizontal", "");
    for (const el of [vidaBarra, vidaTexto, nivelTexto, nucleosTexto, chatarraTexto, zonaTexto, consumiblesTexto, armaTexto]) {
      hud.appendChild(el);
    }

    const grupoArmas = crearEl(doc, "div", "av-grupo av-armas");
    const botonesArma = {};
    ARMAS_2D.forEach((arma, i) => {
      const nombre = NOMBRE_ARMA[arma];
      // Sin etiqueta: el nombre accesible es el texto visible, que cambia con «bloqueada» en el HUD.
      const b = boton(doc, (i + 1) + " " + nombre, null, () => {
        if (motor.modo() === "juego") motor.entrada.arma = arma;   // fuera de juego no se encola el cambio
      });
      botonesArma[arma] = b;
      grupoArmas.appendChild(b);
    });
    hud.appendChild(grupoArmas);
    escenario.appendChild(hud);

    const mensaje = crearEl(doc, "div", "av-mensaje", "");
    mensaje.setAttribute("aria-live", "polite");
    escenario.appendChild(mensaje);

    // Pistas contextuales (primera zona): en su propia línea, para que un aviso del HUD no las pise.
    const pistaLinea = crearEl(doc, "div", "av-pista", "");
    pistaLinea.setAttribute("aria-live", "polite");
    escenario.appendChild(pistaLinea);

    // Pista de E del objeto cercano: se dibuja en el canvas y se copia a un texto oculto con aria-live.
    const pistaLector = crearEl(doc, "div", "av-solo-lector", "");
    pistaLector.setAttribute("aria-live", "polite");
    escenario.appendChild(pistaLector);

    // Controles táctiles: solo en pantallas táctiles. Un toque solo cuenta en juego: lo pulsado en pausa,
    // en la fogata o en la animación de caída no se ejecuta después, al reanudar.
    // En vertical van debajo de la escena, en una fila; en horizontal compacto (CTL-02) se superponen a los lados del
    // lienzo, como en la arena: moverse a la izquierda y el resto a la derecha.
    if (esTactil()) {
      const tactil = crearEl(doc, "div", "av-tactil");
      const lado = { izq: crearEl(doc, "div", "av-tactil-izq"), der: crearEl(doc, "div", "av-tactil-der") };
      tactil.appendChild(lado.izq);
      tactil.appendChild(lado.der);
      const mantener = (texto, etiqueta, clave) => {
        const b = boton(doc, texto, etiqueta, () => {});
        b.addEventListener("pointerdown", () => { if (motor.modo() === "juego") motor.entrada[clave] = true; });
        for (const ev of ["pointerup", "pointercancel", "pointerleave"]) {
          b.addEventListener(ev, () => { motor.entrada[clave] = false; });
        }
        return b;
      };
      const pulsar = (texto, etiqueta, clave) => {
        const b = boton(doc, texto, etiqueta, () => {});
        b.addEventListener("pointerdown", () => { if (motor.modo() === "juego") motor.entrada[clave] = true; });
        return b;
      };
      lado.izq.appendChild(mantener("Izquierda", "Moverse a la izquierda", "izq"));
      lado.izq.appendChild(mantener("Derecha", "Moverse a la derecha", "der"));
      lado.der.appendChild(pulsar("Saltar", "Saltar", "saltar"));
      lado.der.appendChild(pulsar("Atacar", "Atacar con el arma activa", "atacar"));
      lado.der.appendChild(pulsar("Esquivar", "Esquivar", "esquivar"));
      lado.der.appendChild(pulsar("E", "E: interactuar", "interactuar"));
      const cambiarArma = boton(doc, "Arma", "Cambiar de arma", () => motor.cambiarArmaCiclica());
      lado.der.appendChild(cambiarArma);
      // Consumibles (AV-01): las mismas acciones que Q y R.
      lado.der.appendChild(pulsar("Curar", "Curar: usar una curación", "curar"));
      lado.der.appendChild(pulsar("Bomba", "Bomba: lanzar una bomba", "bomba"));
      lado.der.appendChild(boton(doc, "||", "Pausa (||)", () => manejarPausa()));
      escenario.appendChild(tactil);
    }

    // Panel de pausa (diálogo sin mover el foco: Espacio y Enter sobre un botón lo activarían).
    const panelPausa = crearEl(doc, "div", "av-panel");
    panelPausa.setAttribute("role", "dialog");
    panelPausa.setAttribute("aria-label", "Pausa");
    panelPausa.appendChild(crearEl(doc, "h2", "av-h", "Pausa"));
    const grupoPausa = crearEl(doc, "div", "av-grupo");
    grupoPausa.appendChild(boton(doc, "Reanudar", "Reanudar la partida", () => motor.ponerPausa(false)));
    grupoPausa.appendChild(boton(doc, "Controles", "Ver los controles", () => motor.verControles()));
    // Con la partida en la fase 3D, la pausa también vuelve a ella (D17): tras caer o salir no hace falta ir a la fogata.
    const boton3dPausa = boton(doc, "Volver a la fase 3D", "Volver a la fase 3D desde la pausa", () => motor.volverA3dDesdePausa());
    boton3dPausa.style.display = "none";
    grupoPausa.appendChild(boton3dPausa);
    grupoPausa.appendChild(boton(doc, "Salir", "Salir de la aventura", () => {
      if (typeof op.onSalir === "function") op.onSalir();
    }));
    panelPausa.appendChild(grupoPausa);
    escenario.appendChild(panelPausa);

    // Panel de fogata: descanso, personaje y equipo (CenizaPersonaje), atributos y respec.
    const panelFogata = crearEl(doc, "div", "av-panel");
    panelFogata.setAttribute("role", "dialog");
    panelFogata.setAttribute("aria-label", "Fogata");
    panelFogata.setAttribute("tabindex", "-1");   // recibe el foco al abrirse (ver ui.fogata)
    panelFogata.appendChild(crearEl(doc, "h2", "av-h", "Fogata"));
    const grupoFogata = crearEl(doc, "div", "av-grupo");
    grupoFogata.appendChild(boton(doc, "Descansar y guardar", "Descansar y guardar en la fogata", () => {
      motor.descansar();
      refrescarFogata();
    }));
    grupoFogata.appendChild(boton(doc, "Personaje y equipo", "Personaje y equipo", () => abrirPersonaje()));
    const boton3d = boton(doc, "Volver a la fase 3D", "Volver a la fase 3D", () => motor.entrar3D());
    boton3d.style.display = "none";
    grupoFogata.appendChild(boton3d);
    grupoFogata.appendChild(boton(doc, "Cerrar", "Cerrar la fogata", () => motor.cerrarFogata()));
    panelFogata.appendChild(grupoFogata);

    const panelPersonaje = crearEl(doc, "div", "av-personaje");
    panelPersonaje.style.display = "none";
    panelFogata.appendChild(panelPersonaje);

    panelFogata.appendChild(crearEl(doc, "h3", "av-h", "Atributos"));
    const puntosTexto = crearEl(doc, "p", null, "");
    panelFogata.appendChild(puntosTexto);
    const filasAtributo = {};
    for (const atr of Object.keys(NOMBRE_ATRIBUTO)) {
      const fila = crearEl(doc, "div", "av-fila");
      const etiqueta = crearEl(doc, "span", null, NOMBRE_ATRIBUTO[atr]);
      const valor = crearEl(doc, "span", null, "0");
      const subir = boton(doc, "+1", "Subir " + NOMBRE_ATRIBUTO[atr] + " (+1)", () => {
        motor.invertirAtributo(atr);
        refrescarFogata();
      });
      fila.appendChild(etiqueta);
      fila.appendChild(valor);
      fila.appendChild(subir);
      panelFogata.appendChild(fila);
      filasAtributo[atr] = { valor, boton: subir };
    }
    const etiquetaRespec = "Reiniciar atributos (" + N.COSTO_RESPEC + " núcleos)";
    const btnRespec = boton(doc, etiquetaRespec, etiquetaRespec, () => {
      motor.reiniciarAtributos();
      refrescarFogata();
    });
    panelFogata.appendChild(btnRespec);

    // Armas de la fogata: se compran con núcleos consolidados (docs 2.4). La hoja viene con el viajero.
    panelFogata.appendChild(crearEl(doc, "h3", "av-h", "Armas"));
    const armasTexto = crearEl(doc, "p", null, "");
    panelFogata.appendChild(armasTexto);
    const botonesCompra = {};
    for (const arma of ARMAS_COMPRABLES) {
      const fila = crearEl(doc, "div", "av-fila");
      fila.appendChild(crearEl(doc, "span", null, NOMBRE_ARMA[arma]));
      fila.appendChild(crearEl(doc, "span", null, N.COSTO_ARMA[arma] + " núcleos"));
      const comprar = boton(doc, "Comprar", NOMBRE_ARMA[arma] + ": comprar", () => {
        motor.comprarArma(arma);
        refrescarFogata();
      });
      fila.appendChild(comprar);
      panelFogata.appendChild(fila);
      botonesCompra[arma] = comprar;
    }
    escenario.appendChild(panelFogata);

    // Resumen de la partida ganada (DEC-6, G5-07): tras el cuadro final. Epílogo (la pregunta del final) y Volver al
    // título. El enlace de registro de la página se coloca en su hueco (av-resumen-registro).
    const panelResumen = crearEl(doc, "div", "av-panel av-resumen");
    panelResumen.setAttribute("role", "dialog");
    panelResumen.setAttribute("aria-label", "Resumen de la partida");
    panelResumen.setAttribute("tabindex", "-1");
    panelResumen.appendChild(crearEl(doc, "h2", "av-h", "Victoria"));
    const listaResumen = crearEl(doc, "dl", "av-leyenda-lista");
    panelResumen.appendChild(listaResumen);
    const epilogoTexto = crearEl(doc, "p", "av-epilogo", "");
    epilogoTexto.style.display = "none";
    panelResumen.appendChild(epilogoTexto);
    const grupoResumen = crearEl(doc, "div", "av-grupo");
    const botonEpilogo = boton(doc, "Epílogo", "Epílogo: la pregunta que queda", () => {
      epilogoTexto.style.display = "block";
      fijarAtributo(botonEpilogo, "aria-expanded", true);
    });
    fijarAtributo(botonEpilogo, "aria-expanded", false);
    const botonTitulo = boton(doc, "Volver al título", "Volver al título", () => {
      if (typeof op.onSalir === "function") op.onSalir();
    });
    grupoResumen.appendChild(botonEpilogo);
    grupoResumen.appendChild(botonTitulo);
    panelResumen.appendChild(grupoResumen);
    panelResumen.appendChild(crearEl(doc, "div", "av-resumen-registro"));
    escenario.appendChild(panelResumen);
    raiz.appendChild(escenario);

    // Contenedor de la fase 3D (Ceniza3D se monta aquí; el escenario 2D se oculta).
    const host3d = crearEl(doc, "div", "av-3d");
    raiz.appendChild(host3d);

    // Cuadro de historia (docs/ceniza/historia.js): cubre la escena y pausa la simulación mientras está abierto.
    const dialogo = crearEl(doc, "div", "av-historia");
    dialogo.setAttribute("role", "dialog");
    dialogo.setAttribute("aria-modal", "true");
    dialogo.setAttribute("aria-label", "Historia de Ceniza");
    dialogo.style.display = "none";
    const dialogoCaja = crearEl(doc, "div", "av-historia-caja");
    const dialogoTitulo = crearEl(doc, "h2", "av-historia-titulo", "");
    const dialogoTexto = crearEl(doc, "p", "av-historia-texto", "");
    dialogoTexto.setAttribute("aria-live", "polite");
    const dialogoPie = crearEl(doc, "div", "av-historia-pie");
    const dialogoProgreso = crearEl(doc, "span", "av-historia-progreso", "");
    const dialogoBoton = boton(doc, "Continuar", "Continuar la historia", () => motor.avanzarHistoria());
    dialogoPie.appendChild(dialogoProgreso);
    dialogoPie.appendChild(dialogoBoton);
    dialogoCaja.appendChild(dialogoTitulo);
    dialogoCaja.appendChild(dialogoTexto);
    dialogoCaja.appendChild(dialogoPie);
    dialogo.appendChild(dialogoCaja);
    raiz.appendChild(dialogo);

    // Cuadro de controles (primera partida y «Controles» de la pausa): mismo marco que el de historia.
    // Lista las teclas en escritorio y los botones táctiles en móvil; el dispositivo se decide al montar.
    const conTacto = esTactil();
    const leyendaEl = crearEl(doc, "div", "av-historia av-leyenda");
    leyendaEl.setAttribute("role", "dialog");
    leyendaEl.setAttribute("aria-modal", "true");
    leyendaEl.setAttribute("aria-label", "Controles de la aventura");
    leyendaEl.style.display = "none";
    const leyendaCaja = crearEl(doc, "div", "av-historia-caja");
    leyendaCaja.appendChild(crearEl(doc, "h2", "av-historia-titulo", "Controles"));
    const leyendaLista = crearEl(doc, "dl", "av-leyenda-lista");
    for (const [tecla, accion] of (conTacto ? LEYENDA_TACTIL : LEYENDA_TECLADO)) {
      leyendaLista.appendChild(crearEl(doc, "dt", null, tecla));
      leyendaLista.appendChild(crearEl(doc, "dd", null, accion));
    }
    leyendaCaja.appendChild(leyendaLista);
    leyendaCaja.appendChild(crearEl(doc, "p", "av-leyenda-nota",
      // Las teclas se leen por posición física (e.code, G5-05): en AZERTY u otras distribuciones, la tecla que salta
      // está donde la W de un teclado QWERTY. Se dice aquí para que la lista no confunda.
      conTacto ? "Toca Entendido para seguir." :
        "Las teclas van por su posición en un teclado QWERTY. Enter, Espacio o Escape cierran esta lista."));
    const leyendaPie = crearEl(doc, "div", "av-historia-pie");
    const botonEntendido = boton(doc, "Entendido", "Entendido: cerrar los controles", () => motor.cerrarLeyenda());
    leyendaPie.appendChild(botonEntendido);
    leyendaCaja.appendChild(leyendaPie);
    leyendaEl.appendChild(leyendaCaja);
    raiz.appendChild(leyendaEl);
    op.contenedor.appendChild(raiz);

    // ----------------------------------------------------------------- actualización de la interfaz
    let personajeAbierto = false;

    // Resumen de la partida para el HUD. El núcleo devuelve una partida nueva en cada cambio, así que el resumen
    // (con sus estadísticas) se calcula al cambiar la partida y no en cada fotograma.
    let hudPartida = null;
    let hudResumen = null;
    function actualizarHud() {
      const p = motor.partida();
      if (p !== hudPartida) {
        hudPartida = p;
        hudResumen = N.resumen(p);
      }
      const r = hudResumen;
      const anchoVida = (clamp(p.vida / r.vidaMax, 0, 1) * 100).toFixed(1) + "%";
      if (vidaRelleno.style.width !== anchoVida) vidaRelleno.style.width = anchoVida;
      fijarTexto(vidaTexto, "Vida " + p.vida + " / " + r.vidaMax);
      // Puntos libres a la vista (AV-06): se gastan en una fogata.
      fijarTexto(nivelTexto, "Nivel " + r.nivel + (r.puntosLibres > 0 ? " (+" + r.puntosLibres + " puntos)" : "") +
        " · XP " + r.xp + (r.xpSiguiente !== null ? " / " + r.xpSiguiente : ""));
      fijarTexto(nucleosTexto, "Núcleos " + p.nucleos +
        (p.nucleosSala > 0 ? " (+" + p.nucleosSala + " sin consolidar)" : ""));
      fijarTexto(chatarraTexto, "Chatarra " + p.chatarra);
      fijarTexto(zonaTexto, "Zona " + r.zona + " · " + M.salaPorId(p.sala).nombre);
      const c = p.consumibles || { curacion: 0, bomba: 0 };
      fijarTexto(consumiblesTexto, conTacto
        ? "Curaciones " + c.curacion + " · Bombas " + c.bomba
        : "Curaciones (Q) " + c.curacion + " · Bombas (R) " + c.bomba);
      const arma = motor.arma();
      fijarTexto(armaTexto, arma ? "Arma: " + NOMBRE_ARMA[arma] : "");
      ARMAS_2D.forEach((a, i) => {
        const libre = p.armas.includes(a);
        const b = botonesArma[a];
        fijarTexto(b, (i + 1) + " " + NOMBRE_ARMA[a] + (libre ? "" : " · " + BLOQUEADA[a]));
        if (b.disabled !== !libre) b.disabled = !libre;
        fijarAtributo(b, "aria-pressed", arma === a);
      });
      const av = motor.aviso();
      fijarTexto(mensaje, av.texto);
      fijarAtributo(mensaje, "data-error", av.error);
      fijarTexto(pistaLinea, motor.pistaActual());
      const pista = motor.pista();
      fijarTexto(pistaLector, pista ? pista.texto : "");
    }

    function refrescarFogata() {
      const p = motor.partida();
      btnRespec.disabled = p.nucleos < N.COSTO_RESPEC;
      puntosTexto.textContent = "Puntos libres: " + p.puntosLibres + ". Núcleos: " + p.nucleos + ".";
      for (const atr of Object.keys(filasAtributo)) {
        filasAtributo[atr].valor.textContent = String(p.atributos[atr]);
        filasAtributo[atr].boton.disabled = p.puntosLibres < 1;
      }
      boton3d.style.display = p.faseActual === "3d" ? "inline-block" : "none";
      armasTexto.textContent = "Núcleos consolidados: " + p.nucleos + ". Las armas se compran con núcleos consolidados.";
      for (const arma of ARMAS_COMPRABLES) {
        const estadoArma = p.armas.includes(arma) ? "Comprada" : p.nucleos >= N.COSTO_ARMA[arma] ? "Comprar" : "Faltan núcleos";
        botonesCompra[arma].textContent = estadoArma;
        botonesCompra[arma].disabled = estadoArma !== "Comprar" || p.muerto;
        botonesCompra[arma].setAttribute("aria-label", NOMBRE_ARMA[arma] + ": " + estadoArma);
      }
    }

    // Si CenizaPersonaje no puede abrirse (hoy lanza al validar el personaje, ver las notas de la
    // entrega), la fogata sigue funcionando y se avisa en el HUD.
    function abrirPersonaje() {
      const p = motor.partida();
      panelPersonaje.style.display = "block";
      try {
        PERSONAJE.abrir(panelPersonaje, {
          personaje: p.personaje,
          inventario: p.inventario,
          equipadas: p.equipo,
          forja: { chatarra: p.chatarra },
          onCambio: (estado) => {
            motor.sincronizarPanel(estado);
            refrescarFogata();
          },
        });
        personajeAbierto = true;
      } catch (e) {
        personajeAbierto = false;
        panelPersonaje.style.display = "none";
        motor.avisar("No se pudo abrir el panel de personaje: " + e.message, true);
      }
    }

    function cerrarPersonaje() {
      if (personajeAbierto) PERSONAJE.cerrar();
      personajeAbierto = false;
      panelPersonaje.style.display = "none";
    }

    ui.hud = actualizarHud;
    // Los paneles de fogata, pausa y resumen van debajo de la escena, dentro del contenedor desplazable (#aventura):
    // con la escena entera en la ventana quedaban por debajo del borde visible (a 1280x720 el de fogata empezaba en
    // y 691 y el resumen en 720, sin desplazar). Al abrirse, el contenedor se desplaza lo justo para verlos
    // (scrollIntoView «nearest»: si el panel cabe, entero; si no, desde arriba). El resumen se alinea arriba
    // («start»). Si después cambia el tamaño del panel (la página añade al resumen el enlace de registro 0,9 s más
    // tarde) o el de la escena (en horizontal el lienzo se reajusta a --av-hud-alto al volver de la 3D), el panel
    // abierto se vuelve a alinear (realinearPanel, desde los ResizeObserver): a 844x390 el resumen quedaba 10-18 px
    // bajo el borde. Al cerrarse, el contenedor vuelve adonde estaba.
    let desplazamientoPrevio = null;
    let panelALaVista = null;   // { panel, bloque } del último panel desplazado a la vista
    function verPanel(panel, bloque) {
      const c = op.contenedor;
      if (desplazamientoPrevio === null && c && typeof c.scrollTop === "number") desplazamientoPrevio = c.scrollTop;
      panelALaVista = { panel, bloque: bloque || "nearest" };
      realinearPanel();
    }
    function realinearPanel() {
      if (!panelALaVista || panelALaVista.panel.style.display !== "block") return;
      if (typeof panelALaVista.panel.scrollIntoView === "function") {
        panelALaVista.panel.scrollIntoView({ block: panelALaVista.bloque, inline: "nearest" });
      }
    }
    function devolverEscena() {
      const c = op.contenedor;
      if (desplazamientoPrevio !== null && c && typeof c.scrollTop === "number") c.scrollTop = desplazamientoPrevio;
      desplazamientoPrevio = null;
      panelALaVista = null;
    }
    // Foco del panel de fogata: al abrirse pasa al propio panel, para que el lector anuncie «Fogata». Se enfoca el
    // panel y no un botón, para que Espacio o Enter no activen «Descansar» sin querer. Al cerrarse, si el foco
    // estaba dentro, vuelve al elemento que lo tenía (o al lienzo).
    let focoFogata = null;
    ui.fogata = (abierta) => {
      if (abierta) {
        const nuevo = panelFogata.style.display !== "block";
        if (nuevo) focoFogata = doc.activeElement || null;
        panelFogata.style.display = "block";
        refrescarFogata();
        if (nuevo) verPanel(panelFogata);
        panelFogata.focus({ preventScroll: true });
        return;
      }
      const dentro = estaDentro(panelFogata, doc.activeElement);
      if (panelFogata.style.display === "block") devolverEscena();
      panelFogata.style.display = "none";
      cerrarPersonaje();
      const previo = focoFogata;
      focoFogata = null;
      if (dentro) {
        const destino = previo && typeof previo.focus === "function" ? previo : canvas;
        destino.focus();
      }
    };
    ui.pausa = (abierta) => {
      // El panel de pausa no mueve el foco al abrirse (ver panelPausa). Al cerrarse, si el foco estaba en él
      // (por ejemplo, en Reanudar), vuelve al lienzo para no perderse en la página.
      const dentro = !abierta && estaDentro(panelPausa, doc.activeElement);
      const estaba = panelPausa.style.display === "block";
      panelPausa.style.display = abierta ? "block" : "none";
      if (abierta) boton3dPausa.style.display = motor.partida().faseActual === "3d" ? "inline-block" : "none";
      if (abierta && !estaba) verPanel(panelPausa);
      if (!abierta && estaba) devolverEscena();
      if (dentro) canvas.focus();
    };
    // Resumen de la victoria: se rellena, se muestra y recibe el foco (el lector anuncia «Resumen de la partida»).
    ui.resumen = (datos) => {
      if (!datos) {
        if (panelResumen.style.display === "block") devolverEscena();
        panelResumen.style.display = "none";
        return;
      }
      listaResumen.textContent = "";
      const filas = [
        ["Tiempo", formatoTiempo(datos.tiempo)],
        ["Bajas", datos.bajas2d + " en la aventura y " + datos.jefes + (datos.jefes === 1 ? " jefe" : " jefes") +
          " · " + datos.bajas3d + " en la fase 3D (todos los intentos) y el Coloso"],
        ["Arma favorita", (datos.arma2d || "ninguna") + " en la aventura · " + (datos.arma3d || "ninguna") + " en la fase 3D"],
        ["Logro", "Nivel " + datos.nivel + " con " + datos.xp + " XP" +
          (datos.muertes > 0 ? " · " + datos.muertes + (datos.muertes === 1 ? " caída" : " caídas") : " · sin caer ni una vez")],
      ];
      for (const [k, v] of filas) {
        listaResumen.appendChild(crearEl(doc, "dt", null, k));
        listaResumen.appendChild(crearEl(doc, "dd", null, v));
      }
      epilogoTexto.textContent = datos.epilogo;
      epilogoTexto.style.display = "none";
      fijarAtributo(botonEpilogo, "aria-expanded", false);
      panelPausa.style.display = "none";
      panelFogata.style.display = "none";
      panelResumen.style.display = "block";
      verPanel(panelResumen, "start");
      panelResumen.focus({ preventScroll: true });
    };
    // Foco del cuadro de controles: como el de historia, vuelve al elemento que lo tenía al cerrarse.
    let focoLeyenda = null;
    ui.leyenda = (abierta) => {
      if (!abierta) {
        leyendaEl.style.display = "none";
        const previo = focoLeyenda;
        focoLeyenda = null;
        if (previo && typeof previo.focus === "function") previo.focus();
        return;
      }
      if (leyendaEl.style.display !== "flex") focoLeyenda = doc.activeElement || null;
      leyendaEl.style.display = "flex";
      botonEntendido.focus();
    };
    ui.escena3d = (activa) => {
      escenario.style.display = activa ? "none" : "block";
      host3d.style.display = activa ? "block" : "none";
    };
    ui.contenedor3d = () => host3d;
    // Ronda 3 (b11): foco en «Volver a la fase 3D» de la pausa (tras cancelar o fallar la descarga de la fase 3D).
    ui.enfocar3dPausa = () => {
      if (panelPausa.style.display === "block" && boton3dPausa.style.display !== "none") boton3dPausa.focus();
    };
    // Rótulo de carga de la fase 3D (ronda 2, M7) dentro de la capa 3D, con clases ya existentes y un botón «Volver».
    let rotulo3d = null;
    ui.cargando3d = (texto) => {
      if (!texto) { if (rotulo3d && rotulo3d.parentNode) rotulo3d.parentNode.removeChild(rotulo3d); rotulo3d = null; return; }
      if (!rotulo3d) {
        rotulo3d = crearEl(doc, "div", "av-mensaje", "");
        rotulo3d.setAttribute("role", "status");
        rotulo3d.style.cssText = "position:absolute;left:0;right:0;top:42%;text-align:center;font:600 18px/1.5 system-ui,sans-serif;color:#f3e9d8";
        const t = crearEl(doc, "div", null, texto); rotulo3d.appendChild(t);
        const volver = crearEl(doc, "button", "av-boton", "Volver");
        volver.style.marginTop = "12px";
        volver.addEventListener("click", () => motor.ponerPausa(true));
        rotulo3d.appendChild(volver);
        host3d.appendChild(rotulo3d);
        // Ronda 4 (b del jugador): mientras se descarga, el foco no se queda en <body>. Decisión de la tanda 1 (M1 del
        // juicio r5): va al propio rótulo (tabindex −1), no a «Volver», que queda a un Tab: la repetición de la tecla que
        // pidió la 3D (Espacio o Intro) ya no cancela la entrada. Esc sigue cancelando.
        rotulo3d.setAttribute("tabindex", "-1");
        rotulo3d.style.outline = "none";
        rotulo3d.focus({ preventScroll: true });
      } else rotulo3d.firstChild.textContent = texto;
    };
    ui.refrescarPanel = () => {
      if (personajeAbierto) abrirPersonaje();
    };
    // Foco del cuadro de historia: al abrirlo se guarda el elemento que lo tenía y al cerrarlo vuelve a él.
    let focoPrevio = null;
    ui.historia = (dato) => {
      if (!dato) {
        dialogo.style.display = "none";
        const previo = focoPrevio;
        focoPrevio = null;
        if (previo && typeof previo.focus === "function") previo.focus();
        return;
      }
      if (dialogo.style.display !== "flex") focoPrevio = doc.activeElement || null;
      dialogoTitulo.textContent = dato.titulo;
      dialogoTexto.textContent = dato.texto;
      dialogoProgreso.textContent = dato.total > 1 ? dato.pagina + " de " + dato.total : "";
      dialogo.style.display = "flex";
      dialogoBoton.focus();
    };

    // ----------------------------------------------------------------- teclado
    // Las teclas se ignoran dentro de campos de texto (el nombre del personaje, por ejemplo).
    // Se leen por posición física (e.code, CTL-12), como la arena y la fase 3D: en AZERTY, la tecla de la W (la Z)
    // salta y Mayús+1 cambia de arma. Sin e.code (eventos sintéticos) se usa e.key.
    const CODIGOS_NOMBRADOS = Object.freeze({
      Space: " ", Enter: "enter", NumpadEnter: "enter", Escape: "escape", Tab: "tab",
      ArrowLeft: "arrowleft", ArrowRight: "arrowright", ArrowUp: "arrowup", ArrowDown: "arrowdown",
    });
    function claveDe(e) {
      const c = String(e.code || "");
      if (/^Key[A-Z]$/.test(c)) return c.slice(3).toLowerCase();
      if (/^(Digit|Numpad)[0-9]$/.test(c)) return c.slice(-1);
      if (Object.prototype.hasOwnProperty.call(CODIGOS_NOMBRADOS, c)) return CODIGOS_NOMBRADOS[c];
      const k = String(e.key || "");
      return k === " " ? " " : k.toLowerCase();
    }

    function manejarPausa() {
      const m = motor.modo();
      if (m === "fogata") motor.cerrarFogata();
      else if (m === "juego" || m === "pausa") motor.ponerPausa(m === "juego");
      else if (m === "tres_d") motor.ponerPausa(true);   // solo cancela la espera de la descarga 3D (M7, ronda 2)
    }

    function esCampoDeTexto(e) {
      const tag = e.target && e.target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    }

    function alTeclaBajar(e) {
      if (esCampoDeTexto(e)) return;
      // Atajos del navegador (Ctrl+P, Ctrl+D, Alt+...): no son de la aventura y no se previenen.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = claveDe(e);
      const prevenir = () => { if (typeof e.preventDefault === "function") e.preventDefault(); };
      const enResumen = motor.modo() === "victoria" && panelResumen.style.display === "block";
      if (k === "tab" && (motor.modo() === "fogata" || motor.modo() === "pausa" || enResumen)) {
        // Fogata, pausa y resumen son paneles modales: el Tabulador da vuelta entre sus botones (y el enlace de registro
        // del resumen) y no sale a la página de debajo.
        const panel = motor.modo() === "fogata" ? panelFogata : motor.modo() === "pausa" ? panelPausa : panelResumen;
        const botones = Array.from(panel.querySelectorAll("button:not([disabled]), a[href]"));
        prevenir();
        if (botones.length === 0) { panel.focus({ preventScroll: true }); return; }
        const i = botones.indexOf(doc.activeElement);
        const j = e.shiftKey ? (i <= 0 ? botones.length - 1 : i - 1) : (i < 0 || i === botones.length - 1 ? 0 : i + 1);
        botones[j].focus();
        return;
      }
      if (motor.modo() === "ayuda") {
        // Cuadro de controles abierto: Escape, o Enter y Espacio fuera de un botón, lo cierran. Con el foco en
        // Entendido, Enter y Espacio cierran por su clic (el navegador lo convierte). Tabulador no sale del cuadro.
        const enBoton = Boolean(e.target && e.target.tagName === "BUTTON");
        if (k === "tab") { prevenir(); botonEntendido.focus(); return; }
        if (k === "escape" || ((k === "enter" || k === " ") && !enBoton)) {
          prevenir();
          // La tecla es del cuadro: no llega a la pausa de la capa 2D ni a la fase 3D (que escucha Escape y P en window).
          if (typeof e.stopPropagation === "function") e.stopPropagation();
          if (!e.repeat) motor.cerrarLeyenda();
          return;
        }
        // Enter y Espacio mantenidos no deben repetir el clic del botón.
        if ((k === "enter" || k === " ") && e.repeat) prevenir();
        return;
      }
      if (motor.modo() === "victoria" && (k === "escape" || k === "p")) {
        // Resumen de la victoria: Escape y P no pausan nada; llevan el foco a «Volver al título».
        prevenir();
        if (panelResumen.style.display === "block") botonTitulo.focus();
        return;
      }
      if (k === "escape" || k === "p") {
        // Con un cuadro de historia abierto, Escape y P no pausan ni reanudan nada. La tecla no sale de la capa 2D:
        // la fase 3D escucha Escape y P en window (shooter3d.js) y los alternaría, reanudando el sector con el cuadro abierto.
        if (motor.modo() === "historia") {
          prevenir();
          if (typeof e.stopPropagation === "function") e.stopPropagation();
          return;
        }
        if (!e.repeat) manejarPausa();
        prevenir();
        return;
      }
      if (motor.modo() === "historia") {
        // Cuadro de historia abierto: E, o Enter y Espacio fuera de un botón (el botón ya responde al clic), pasan la línea.
        const enBoton = Boolean(e.target && e.target.tagName === "BUTTON");
        // Enter y Espacio mantenidos no llegan al botón: el navegador convertiría cada repetición en un clic.
        if ((k === "enter" || k === " ") && e.repeat) { prevenir(); return; }
        // El cuadro es modal y su único control es Continuar: Tabulador no sale a la página que hay debajo.
        if (k === "tab") { prevenir(); dialogoBoton.focus(); return; }
        if (k === "e" || ((k === "enter" || k === " ") && !enBoton)) {
          prevenir();
          // La tecla es del cuadro: no llega a la fase 3D, que al reanudar podría leerla como salto.
          if (typeof e.stopPropagation === "function") e.stopPropagation();
          if (!e.repeat) motor.avanzarHistoria();
        }
        return;
      }
      if (motor.modo() !== "juego") return;
      const en = motor.entrada;
      if (k === "a" || k === "arrowleft") { en.izq = true; prevenir(); }
      else if (k === "d" || k === "arrowright") { en.der = true; prevenir(); }
      else if (k === "w" || k === " ") { if (!e.repeat) en.saltar = true; prevenir(); }
      else if (k === "j") { if (!e.repeat) en.atacar = true; prevenir(); }
      else if (k === "k") { if (!e.repeat) en.esquivar = true; prevenir(); }
      else if (k === "e") { if (!e.repeat) en.interactuar = true; prevenir(); }
      else if (k === "q") { if (!e.repeat) en.curar = true; prevenir(); }
      else if (k === "r") { if (!e.repeat) en.bomba = true; prevenir(); }
      else if (TECLA_ARMA[k]) en.arma = TECLA_ARMA[k];
    }

    function alTeclaSubir(e) {
      const k = claveDe(e);
      if (k === "a" || k === "arrowleft") motor.entrada.izq = false;
      else if (k === "d" || k === "arrowright") motor.entrada.der = false;
    }

    if (typeof doc.addEventListener === "function") {
      doc.addEventListener("keydown", alTeclaBajar);
      doc.addEventListener("keyup", alTeclaSubir);
    }

    // Al perder el foco de la ventana no llega el keyup de lo que estaba pulsado: se sueltan las direcciones
    // y se pausa. La fase 3D (shooter3d.js) y la arena (docs/index.html, CTL-05) también sueltan sus teclas al perder
    // el foco.
    const ventana = doc.defaultView || globalThis;
    const alPerderFoco = () => {
      motor.entrada.izq = false;
      motor.entrada.der = false;
      motor.pausarAlPerderFoco();
    };
    if (typeof ventana.addEventListener === "function") ventana.addEventListener("blur", alPerderFoco);

    // Horizontal compacto (CTL-02): el lienzo deja sitio a lo que va debajo (HUD, aviso y pista). Su alto se mide y
    // se pasa al CSS en --av-hud-alto; el lienzo mide calc(100dvh - --av-hud-alto - 24px) y conserva el 16:9.
    function medirHud() {
      if (typeof canvas.getBoundingClientRect !== "function" || !raiz.style || typeof raiz.style.setProperty !== "function") return;
      const abajo = pistaLinea.getBoundingClientRect().bottom - canvas.getBoundingClientRect().bottom;
      if (Number.isFinite(abajo) && abajo > 0) raiz.style.setProperty("--av-hud-alto", Math.ceil(abajo + 2) + "px");
    }
    let observadorHud = null;
    let observadorPaneles = null;
    if (typeof ventana.ResizeObserver === "function") {
      observadorHud = new ventana.ResizeObserver(medirHud);
      for (const el of [hud, mensaje, pistaLinea]) observadorHud.observe(el);
      // El lienzo y los paneles: si cambian de tamaño con un panel abierto, el panel vuelve a la vista.
      observadorPaneles = new ventana.ResizeObserver(realinearPanel);
      for (const el of [canvas, panelPausa, panelFogata, panelResumen]) observadorPaneles.observe(el);
    }
    if (typeof ventana.addEventListener === "function") ventana.addEventListener("resize", medirHud);
    medirHud();

    // ----------------------------------------------------------------- bucle de pantalla
    let destruido = false;
    let rafId = null;
    let ultimo = null;
    let acumulado = 0;
    const hayRaf = typeof globalThis.requestAnimationFrame === "function";

    function dibujar() {
      if (!ctx || motor.modo() === "tres_d") return;
      dibujarEscena(ctx, motor.vista());
    }

    // Fotogramas de 1/60 s: el tiempo de pantalla se convierte en pasos fijos del motor.
    function cuadro(t) {
      if (destruido) return;
      if (ultimo === null) ultimo = t;
      const dt = clamp((t - ultimo) / 1000, 0, TOPE_FRAME);
      acumulado += dt;
      ultimo = t;
      motor.avanzarEspera(dt);   // final de un intento 3D (D17): corre aunque la simulación 2D esté congelada
      while (acumulado >= PASO) {
        if (motor.modoCongelado()) {
          acumulado = 0;
          break;
        }
        motor.paso();
        acumulado -= PASO;
      }
      motor.vigilar3d();
      dibujar();
      if (motor.modo() !== "tres_d") actualizarHud();   // en la fase 3D el HUD está oculto
      rafId = globalThis.requestAnimationFrame(cuadro);
    }

    // ----------------------------------------------------------------- arranque
    motor.iniciar();
    actualizarHud();
    dibujar();
    if (hayRaf) rafId = globalThis.requestAnimationFrame(cuadro);

    // ----------------------------------------------------------------- gancho de pruebas
    const pruebas = Object.freeze({
      estado: () => motor.estado(),
      enemigos: () => motor.enemigosVivos(),
      secretosDisponibles: () => motor.secretosDisponibles(),
      cooldownArma: () => motor.cooldownArma(),
      colocar: (x, y) => motor.moverViajeroPrueba(x, y),
      avanzar: (segundos) => motor.avanzar(segundos),
      entrarSala: (salaId) => motor.intentarCruzar(salaId),
      matarEnemigosDeSala: () => motor.matarEnemigosDeSala(),
      preparar: (datos) => motor.prepararPrueba(datos),
      vencerJefe: (jefeId) => {
        try {
          motor.derrotarJefe(jefeId);
          return { ok: true, faseActual: motor.partida().faseActual };
        } catch (e) {
          return { ok: false, error: e.message };
        }
      },
    });
    const pruebaOn = pruebaActiva();
    if (pruebaOn) globalThis.CENIZA_TEST = pruebas;

    // ----------------------------------------------------------------- controlador
    const control = {
      pausar() {
        motor.ponerPausa(true);
      },
      reanudar() {
        motor.ponerPausa(false);
      },
      destruir() {
        if (destruido) return;
        destruido = true;
        if (rafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
          globalThis.cancelAnimationFrame(rafId);
        }
        if (typeof doc.removeEventListener === "function") {
          doc.removeEventListener("keydown", alTeclaBajar);
          doc.removeEventListener("keyup", alTeclaSubir);
        }
        if (typeof ventana.removeEventListener === "function") {
          ventana.removeEventListener("blur", alPerderFoco);
          ventana.removeEventListener("resize", medirHud);
        }
        if (observadorHud) observadorHud.disconnect();
        if (observadorPaneles) observadorPaneles.disconnect();
        cerrarPersonaje();
        motor.destruir();
        try {
          op.contenedor.removeChild(raiz);
        } catch (e) {
          // El contenedor ya no contiene la interfaz: nada que quitar.
        }
        if (pruebaOn && globalThis.CENIZA_TEST === pruebas) delete globalThis.CENIZA_TEST;
      },
      estado() {
        return motor.estado();
      },
    };
    return control;
  }

  // FISICA, VIAJERO y PASO se exponen (solo lectura) para la prueba de alcance de plataformas (mundo.test.mjs), y
  // dibujarFogata y dibujarViajero (dibujo puro: no tocan la partida) para sus pruebas (aventura-ui.smoke.mjs).
  globalThis.CenizaAventuraUI = Object.freeze({ montar, VERSION, FISICA, VIAJERO, PASO, dibujarFogata, dibujarViajero });
})();
