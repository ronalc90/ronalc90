// Ceniza · núcleo puro de la aventura (FASE 1 en 2D y FASE 3D en 3D).
// Script clásico (sin módulos ES): define globalThis.CenizaAventuraNucleo.
// Requiere cargar antes docs/ceniza/datos.js y docs/ceniza/mundo.js.
//
// Funciones puras: reciben la partida y devuelven una partida nueva (nunca
// modifican la que reciben). No tocan el DOM ni localStorage. Las funciones
// aleatorias aceptan un rng opcional: una función que devuelve un número en [0, 1).
// Sin rng usan Math.random.
//
// Los números fijos salen de docs/ceniza-diseno.md. Las tablas de datos.js se
// reutilizan donde el diseño no fija cifras (forja, rarezas, piezas y sets).
// Las discrepancias entre ambos están resueltas en docs/ceniza-diseno.md; cada decisión está en su sección.
//
// Forma de la partida (JSON serializable):
//   personaje, semilla, nivel, xp, puntosLibres, atributos {vida, dano, armadura,
//   velocidad, suerte}, vida, muerto, nucleos (consolidados), nucleosSala (sin
//   consolidar: se pierden al morir), chatarra, equipo {ranura: pieza | null},
//   inventario [pieza], consumibles {curacion, bomba}, contadorPiezas, sala,
//   ultimaFogata, jefesVencidos [jefeId], cofresAbiertos ["salaId#indice"],
//   muertes, faseActual ("2d" | "3d" | "victoria"), armas [arma 2D] (la hoja viene
//   desbloqueada), usos {arma: enemigos vencidos con ella}, secretos [salaId] e
//   historia [clave] (claves de historia ya vistas, sin repetir; ver marcarHistoria),
//   ayudas [id] (ayudas de la interfaz ya vistas, de AYUDAS; ver marcarAyuda), colosoVencido (true solo
//   tras registrarVictoria), sector3d (punto de control de la fase 3D: "S1", "S2", "S3" o "COLOSO"),
//   sectores3d [sector] (sectores 3D ya superados: su XP ya se cobró), tiempoJugado (segundos enteros
//   de juego, 2D y 3D, acumulados en cada guardado) y bajas3d {rifle, escopeta, plasma} (enemigos comunes de la
//   fase 3D vencidos con cada arma en todos los intentos; solo para el resumen de la victoria).
//   Un guardado v1 sin armas, usos, secretos, historia, ayudas ni los campos de la fase 3D se carga con sus
//   valores por defecto. Un guardado en "victoria" sin colosoVencido se carga en "3d" (ver completarGuardado).
//
// Convención de las funciones que cambian la partida por una acción del viajero: devuelven
// { ok: true, partida } o { ok: false, partida (la recibida, sin cambios), error }. Con el viajero muerto
// todas fallan (salvo alMorirVolverFogata y danioAJugador). Un id desconocido (tipo de enemigo, jefe) es un
// error de programación y lanza RangeError.

(function () {
  "use strict";

  const D = globalThis.CenizaDatos;
  const M = globalThis.CenizaMundo;
  if (!D || !M) throw new Error("aventura-nucleo.js necesita datos.js y mundo.js cargados antes");

  // ----------------------------------------------------------------- constantes
  const VERSION = "ceniza.aventura.v1";
  const VIDA_BASE = 100;          // HP base (decisión D4 del diseño, propuesta)
  const ARMADURA_MAX = 0.6;       // tope de reducción de daño (decisión D2, propuesta)
  const FASES = Object.freeze(["2d", "3d", "victoria"]);
  // Sectores de la fase 3D en orden (Ceniza3D.ORDEN de shooter3d.js): punto de control de la partida.
  const SECTORES_3D = Object.freeze(["S1", "S2", "S3", "COLOSO"]);
  // Armas de la fase 3D (claves de bajas3d y de bajasPorArma en el resumen de Ceniza3D).
  const ARMAS_3D = Object.freeze(["rifle", "escopeta", "plasma"]);
  const bajas3dIniciales = () => ({ rifle: 0, escopeta: 0, plasma: 0 });
  const RANURAS = D.RANURAS;
  const ATRIBUTOS = Object.keys(D.ATRIBUTOS);
  const NIVEL_MAX = D.NIVEL_MAX;
  const PUNTOS_POR_NIVEL = D.PUNTOS_POR_NIVEL;
  const FORJA_MAX = D.FORJA_MAX;
  const COSTO_RESPEC = D.COSTO_RESPEC;
  const SEMILLA_MAX = 4294967295;   // semilla: entero sin signo de 32 bits
  const CONSUMIBLES_MAX = 9999;     // tope de curación y de bomba
  // Ayudas de la interfaz ya vistas (aventura-ui.js): el cuadro de controles y las pistas de la primera zona.
  const AYUDAS = Object.freeze(["controles", "ataque", "cofre", "fogata"]);
  const SUERTE_MAX = 100;           // tope de la suerte en puntos (validarSuerte de datos.js)
  // Jefe cuya derrota pasa la partida a la fase 3D (guardian-chatarra en mundo.js).
  const JEFE_X = Object.keys(M.TIPOS_ENEMIGO).find((id) => M.TIPOS_ENEMIGO[id].jefeX === true);

  // Armas 2D: las de tipo "2d" en datos.js (hoja, arco, martillo y lanza).
  const ARMAS_2D = congelar(Object.keys(D.ARMAS).filter((a) => D.ARMAS[a].tipo === "2d"));
  // Costo de compra en núcleos consolidados de cada arma 2D comprable (docs 2.4). La hoja no se compra.
  const COSTO_ARMA = congelar({ arco: 100, martillo: 220, lanza: 400 });
  // Maestría por arma (docs/ceniza-diseno.md, decisión D9; el diseño no fija su origen, es una propuesta):
  // un nivel por cada UMBRAL_MAESTRIA enemigos vencidos con esa arma, hasta MAESTRIA_MAX.
  const UMBRAL_MAESTRIA = 30;
  const MAESTRIA_MAX = 3;
  // Recompensas de los secretos de sala (mundo.js). Las cifras son una propuesta (decisión D11 de
  // docs/ceniza-diseno.md): el diseño solo menciona los secretos (2.2 y 10.1) y no fija cantidades.
  // Son rangos enteros inclusivos.
  const SECRETO_NUCLEOS = congelar([20, 40]);
  const SECRETO_CHATARRA = congelar([10, 20]);

  // XP de enemigos (docs 4.1) y de jefes de zona (docs 2.4), tomadas de datos.js.
  const XP_ENEMIGO = Object.freeze({ comun: D.XP_FUENTES.enemigoComun, elite: D.XP_FUENTES.elite });
  const xpDeJefe = (zona) => D.ZONAS.find((z) => z.id === zona).xpJefe;

  // Los cofres salen de D.abrirCofre (datos.js), que aplica las tablas 8.1, 8.2 y 8.3.

  // Núcleos y chatarra por enemigo común o élite. DECISIÓN: se quedan en 0. Motivo:
  // docs/ceniza-diseno.md, sección 4.1, solo fija la XP de enemigos; los núcleos salen de los
  // cofres (8.1) y de los secretos de sala (recogerSecreto). Cambiarlo solo si el dueño fija cifras.
  const RECOMPENSA_ENEMIGO = Object.freeze({
    comun: { nucleos: 0, chatarra: 0 },
    elite: { nucleos: 0, chatarra: 0 },
  });

  // ----------------------------------------------------------------- utilidades
  const tiene = (obj, clave) => Object.prototype.hasOwnProperty.call(obj, clave);
  const esObjeto = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
  const esEntero = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
  const clonar = (x) => JSON.parse(JSON.stringify(x));

  // Congela un dato y sus anidados para que la interfaz no altere las tablas.
  function congelar(obj) {
    for (const v of Object.values(obj)) if (typeof v === "object" && v !== null) congelar(v);
    return Object.freeze(obj);
  }

  // rng: función que devuelve un número en [0, 1). Sin argumento usa Math.random.
  function obtenerRng(rng) {
    if (rng === undefined) return Math.random;
    if (typeof rng !== "function") throw new TypeError("rng debe ser una función");
    return rng;
  }

  const fallo = (partida, error) => ({ ok: false, partida, error });
  const exito = (partida) => ({ ok: true, partida });

  // ----------------------------------------------------------------- XP y nivel
  // Umbral de XP total para llegar al nivel n. El nivel 1 empieza con 0 XP (docs 4.1).
  const umbralNivel = D.xpParaNivel;

  function nivelPorXp(xp) {
    let n = 1;
    while (n < NIVEL_MAX && xp >= umbralNivel(n + 1)) n++;
    return n;
  }

  // Suma XP. Cada nivel nuevo da 3 puntos de atributo. Nunca pasa del nivel 30.
  function ganarXp(partida, cantidad) {
    if (!esEntero(cantidad, 0, Number.MAX_SAFE_INTEGER)) throw new RangeError("La XP debe ser un entero no negativo");
    const p = clonar(partida);
    p.xp += cantidad;
    const nuevo = nivelPorXp(p.xp);
    const subidas = nuevo - p.nivel;
    if (subidas > 0) {
      p.nivel = nuevo;
      p.puntosLibres += subidas * PUNTOS_POR_NIVEL;
    }
    return p;
  }

  // ----------------------------------------------------------------- estadísticas
  // Suma por modificador de las piezas equipadas. Los valores ya incluyen la forja.
  function bonosDeEquipo(equipo) {
    const suma = { vida: 0, dano: 0, armadura: 0, velocidad: 0, suerte: 0 };
    for (const ranura of RANURAS) {
      const pieza = equipo[ranura];
      if (!pieza) continue;
      for (const s of D.statsDePieza(pieza)) {
        if (tiene(suma, s.id)) suma[s.id] += s.valor;
      }
    }
    return suma;
  }

  // Modificadores "Núcleos" y "Chatarra" de las piezas equipadas (docs 5.1
  // y 5.3, en %). Se devuelven en centésimas de % (12,5 % = 1250) para sumar enteros sin error de
  // coma flotante. Dentro de la fuente se suman, como en bonosDeEquipo. Solo cuentan las piezas
  // equipadas (el inventario no). statsDePieza ya aplica la forja.
  function bonosDeRecursos(equipo) {
    const suma = { nucleos: 0, chatarra: 0 };
    for (const ranura of RANURAS) {
      const pieza = equipo[ranura];
      if (!pieza) continue;
      for (const s of D.statsDePieza(pieza)) {
        if (tiene(suma, s.id)) suma[s.id] += Math.round(s.valor * 100);
      }
    }
    return suma;
  }

  // Cantidad final de un recurso ganado: base + bono, con bono = floor(base * pct / 100).
  // pct va en centésimas (1500 = 15 %). Se redondea hacia abajo y solo cuenta el bono, que
  // nunca es negativo. Ejemplos: 20 núcleos con 15 % dan 20 + floor(3) = 23; 10 chatarra con
  // 15 % dan 10 + floor(1,5) = 11; 10 con 14 % dan 10 + floor(1,4) = 11. Con pct 0 da base.
  // base * pct es un entero exacto, así que no hay error de coma flotante.
  function conBonoRecurso(base, centesimas) {
    return base + Math.floor((base * centesimas) / 10000);
  }

  // Bonos totales. Dentro de una misma fuente se suman (atributos, piezas, sets). Entre
  // fuentes distintas se multiplican (docs 4.2). La armadura es reducción: 1 - Π(1 - r).
  // nucleosEncontrados y chatarraEncontrada son porcentajes (p. ej. 15,4) que la interfaz muestra;
  // el cálculo de cofres y secretos usa conBonoRecurso con las centésimas exactas.
  function statsJugador(partida) {
    const attr = D.bonoDeAtributos(partida.atributos);
    const eq = bonosDeEquipo(partida.equipo);
    const sets = D.bonosDeSet(RANURAS.map((r) => partida.equipo[r]));
    const rec = bonosDeRecursos(partida.equipo);
    const armadura = Math.min(ARMADURA_MAX, 1 - (1 - attr.armadura / 100) * (1 - eq.armadura / 100));
    return {
      vidaMax: Math.round(VIDA_BASE + attr.vida + eq.vida + sets.vida),
      multiplicadorDano: (1 + attr.dano / 100) * (1 + eq.dano / 100) * (1 + sets.dano / 100),
      armadura,
      multiplicadorVelocidad: (1 + attr.velocidad / 100) * (1 + eq.velocidad / 100),
      // Suerte en puntos (docs 8.3): los del atributo más los de las piezas. El bono de
      // bonoDeAtributos está en % (para la hoja del personaje) y aquí no se usa.
      suerte: partida.atributos.suerte + eq.suerte,
      nucleosEncontrados: rec.nucleos / 100,
      chatarraEncontrada: rec.chatarra / 100,
      setsActivos: sets.activos.slice(),
    };
  }

  // Tras cambiar equipo o atributos, la vida actual no puede pasar del máximo.
  function ajustarVida(p) {
    const max = statsJugador(p).vidaMax;
    if (p.vida > max) p.vida = max;
    return p;
  }

  // ----------------------------------------------------------------- atributos
  // Gasta un punto libre en uno de los cinco atributos (docs 4.2).
  function invertirPunto(partida, atributo) {
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    if (typeof atributo !== "string" || ATRIBUTOS.indexOf(atributo) < 0) {
      return fallo(partida, "Atributo desconocido: " + String(atributo));
    }
    if (partida.puntosLibres < 1) return fallo(partida, "No hay puntos libres");
    const p = clonar(partida);
    p.atributos[atributo] += 1;
    p.puntosLibres -= 1;
    return exito(ajustarVida(p));
  }

  // Devuelve todos los puntos invertidos. Cuesta COSTO_RESPEC núcleos consolidados (docs 4.3).
  // No cambia el nivel ni la XP.
  function reiniciarAtributos(partida) {
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    if (partida.nucleos < COSTO_RESPEC) {
      return fallo(partida, "Faltan núcleos: el reinicio cuesta " + COSTO_RESPEC);
    }
    const p = clonar(partida);
    let devueltos = 0;
    for (const a of ATRIBUTOS) {
      devueltos += p.atributos[a];
      p.atributos[a] = 0;
    }
    p.nucleos -= COSTO_RESPEC;
    p.puntosLibres += devueltos;
    return exito(ajustarVida(p));
  }

  // ----------------------------------------------------------------- piezas y equipo
  // Una pieza es válida si tiene la forma que genera datos.js (generarPieza) y su
  // forja está en rango. statsDePieza valida los modificadores.
  function piezaValida(pieza) {
    if (!esObjeto(pieza) || !RANURAS.includes(pieza.ranura)) return false;
    const rareza = D.equipoRarezas.find((r) => r.id === pieza.rareza);
    if (!rareza || !esEntero(pieza.zona, 1, D.ZONAS.length) || !esEntero(pieza.forja, 0, FORJA_MAX)) return false;
    if (pieza.set !== null && !(typeof pieza.set === "string" && tiene(D.SETS, pieza.set))) return false;
    if (!Array.isArray(pieza.modificadores) || pieza.modificadores.length !== rareza.modificadores) return false;
    try {
      D.statsDePieza(pieza);
      return true;
    } catch (e) {
      return false;
    }
  }

  // Modificadores de una pieza guardada: de su ranura, sin repetir y con el valor dentro del rango de
  // su zona (docs 5.3). piezaValida solo mira la forma; esto se comprueba al validar un guardado.
  function modificadoresEnRango(pieza) {
    const ids = pieza.modificadores.map((m) => (esObjeto(m) ? m.id : null));
    if (new Set(ids).size !== ids.length) return false;
    const ranuraPermitidos = D.MODIFICADORES_POR_RANURA[pieza.ranura];
    return pieza.modificadores.every((m) => {
      if (!esObjeto(m) || !ranuraPermitidos.includes(m.id)) return false;
      const [min, max] = D.rangoModificador(m.id, pieza.zona);
      return typeof m.valor === "number" && m.valor >= min && m.valor <= max;
    });
  }

  // Busca una pieza por id en el inventario o en una ranura. Devuelve { pieza, ranura } con
  // ranura null si está en el inventario, o null si no existe.
  function buscarPieza(partida, piezaId) {
    const enInventario = partida.inventario.find((x) => x.id === piezaId);
    if (enInventario) return { pieza: enInventario, ranura: null };
    for (const ranura of RANURAS) {
      const pieza = partida.equipo[ranura];
      if (pieza && pieza.id === piezaId) return { pieza, ranura };
    }
    return null;
  }

  // Añade una pieza nueva (salida de D.generarPieza) al inventario con id propio.
  // Devuelve la partida nueva; el id de la pieza es el último del inventario.
  function anadirPieza(partida, pieza) {
    if (!piezaValida(pieza)) throw new TypeError("Pieza no válida");
    const p = clonar(partida);
    p.contadorPiezas += 1;
    p.inventario.push(Object.assign(clonar(pieza), { id: "p" + p.contadorPiezas }));
    return p;
  }

  // Pone la pieza en su ranura. La pieza que estaba en esa ranura vuelve al inventario.
  function equipar(partida, piezaId) {
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    const hallada = buscarPieza(partida, piezaId);
    if (!hallada) return fallo(partida, "Pieza no encontrada: " + String(piezaId));
    if (hallada.ranura !== null) return fallo(partida, "La pieza ya está equipada");
    const p = clonar(partida);
    // Solo sale la pieza encontrada: un id repetido en el inventario no debe arrastrar otras piezas.
    const indice = p.inventario.findIndex((x) => x.id === piezaId);
    const [pieza] = p.inventario.splice(indice, 1);
    const anterior = p.equipo[pieza.ranura];
    p.equipo[pieza.ranura] = pieza;
    if (anterior) p.inventario.push(anterior);
    return exito(ajustarVida(p));
  }

  // Saca la pieza de una ranura y la pasa al inventario.
  function desequipar(partida, ranura) {
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    if (!RANURAS.includes(ranura)) return fallo(partida, "Ranura desconocida: " + String(ranura));
    if (!partida.equipo[ranura]) return fallo(partida, "La ranura está vacía");
    const p = clonar(partida);
    p.inventario.push(p.equipo[ranura]);
    p.equipo[ranura] = null;
    return exito(ajustarVida(p));
  }

  // Sube la forja de la pieza un nivel (de +0 a +5). Cuesta chatarra según costoForja (docs 5.5).
  function forjar(partida, piezaId) {
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    const hallada = buscarPieza(partida, piezaId);
    if (!hallada) return fallo(partida, "Pieza no encontrada: " + String(piezaId));
    const nivel = hallada.pieza.forja;
    if (nivel >= FORJA_MAX) return fallo(partida, "La pieza ya está en +" + FORJA_MAX);
    const coste = D.costoForja(nivel);
    if (partida.chatarra < coste) return fallo(partida, "Falta chatarra: hacen falta " + coste);
    const p = clonar(partida);
    buscarPieza(p, piezaId).pieza.forja += 1;
    p.chatarra -= coste;
    return exito(ajustarVida(p));
  }

  // ----------------------------------------------------------------- partida nueva
  // Usos a cero de cada arma 2D (base de la maestría, decisión D9).
  function usosIniciales() {
    return Object.fromEntries(ARMAS_2D.map((a) => [a, 0]));
  }

  // Copia del personaje solo con sus campos conocidos (sin claves extra) y con el nombre normalizado (docs 9.1).
  function normalizarPersonaje(o) {
    return {
      v: D.personajePorDefecto().v,
      nombre: D.normalizarNombre(o.nombre),
      traje: { color: o.traje.color, tono: o.traje.tono, brillo: o.traje.brillo },
      visor: { color: o.visor.color },
      casco: { estilo: o.casco.estilo },
      capa: { color: o.capa.color, on: o.capa.on },
      emblema: { icono: o.emblema.icono },
      patron: o.patron,
    };
  }

  // Partida nueva en la primera sala, con la fogata de la zona 1 como última fogata.
  // opciones: { personaje (por defecto, personajePorDefecto), semilla (entero 0 a 2^32 - 1) }.
  function crearPartida(opciones) {
    const op = opciones === undefined ? {} : opciones;
    if (!esObjeto(op)) throw new TypeError("crearPartida espera un objeto { personaje, semilla }");
    const personaje = op.personaje === undefined ? D.personajePorDefecto() : op.personaje;
    const v = D.validarPersonaje(personaje);
    if (!v.ok) throw new TypeError("Personaje no válido: " + v.errores[0]);
    const semilla = op.semilla === undefined ? 0 : op.semilla;
    if (!esEntero(semilla, 0, SEMILLA_MAX)) throw new RangeError("La semilla es un entero de 0 a " + SEMILLA_MAX);
    const equipo = {};
    for (const r of RANURAS) equipo[r] = null;
    const p = {
      personaje: normalizarPersonaje(personaje),
      semilla,
      nivel: 1,
      xp: 0,
      puntosLibres: 0,
      atributos: { vida: 0, dano: 0, armadura: 0, velocidad: 0, suerte: 0 },
      vida: 0,
      muerto: false,
      nucleos: 0,
      nucleosSala: 0,
      chatarra: 0,
      equipo,
      inventario: [],
      consumibles: { curacion: 0, bomba: 0 },
      contadorPiezas: 0,
      sala: M.SALA_INICIAL,
      ultimaFogata: M.SALA_INICIAL,
      jefesVencidos: [],
      cofresAbiertos: [],
      armas: ["hoja"],
      usos: usosIniciales(),
      secretos: [],
      historia: [],
      ayudas: [],
      muertes: 0,
      faseActual: "2d",
      colosoVencido: false,
      sector3d: "S1",
      sectores3d: [],
      tiempoJugado: 0,
      bajas3d: bajas3dIniciales(),
    };
    p.vida = statsJugador(p).vidaMax;
    return p;
  }

  // Cofre por id "salaId#indice" (indice dentro de sala.cofres). null si no existe.
  function cofreDe(cofreId) {
    if (typeof cofreId !== "string") return null;
    const i = cofreId.lastIndexOf("#");
    if (i < 0) return null;
    const sala = M.salaPorId(cofreId.slice(0, i));
    const digitos = cofreId.slice(i + 1);
    if (!sala || !/^(0|[1-9]\d*)$/.test(digitos)) return null; // sin ceros a la izquierda: un cofre, un id
    const indice = Number(digitos);
    if (indice >= sala.cofres.length) return null;
    return { salaId: sala.id, indice, cofre: sala.cofres[indice] };
  }

  // Sala alcanzable desde SALA_INICIAL cruzando solo las puertas abiertas con los jefes vencidos de
  // la partida. caminoHasta ignora las condiciones de las puertas; esta comprobación sí las cuenta.
  function salaAlcanzable(partida, salaId) {
    if (!M.salaPorId(salaId)) return false;
    const vistas = new Set([M.SALA_INICIAL]);
    const cola = [M.SALA_INICIAL];
    for (let i = 0; i < cola.length; i++) {
      for (const puerta of M.salaPorId(cola[i]).puertas) {
        if (!vistas.has(puerta.destino) && puertaAbierta(partida, puerta)) {
          vistas.add(puerta.destino);
          cola.push(puerta.destino);
        }
      }
    }
    return vistas.has(salaId);
  }

  // Primer problema de la forma de una partida, o null si es válida.
  function problemaPartida(p) {
    if (!esObjeto(p)) return "la partida debe ser un objeto";
    if (!D.validarPersonaje(p.personaje).ok) return "personaje no válido";
    if (!esEntero(p.semilla, 0, SEMILLA_MAX)) return "semilla no válida";
    if (!esEntero(p.nivel, 1, NIVEL_MAX)) return "nivel no válido";
    if (!esEntero(p.xp, 0, Number.MAX_SAFE_INTEGER)) return "XP no válida";
    if (p.xp < umbralNivel(p.nivel) || (p.nivel < NIVEL_MAX && p.xp >= umbralNivel(p.nivel + 1))) {
      return "la XP no corresponde al nivel";
    }
    if (!esObjeto(p.atributos) || Object.keys(p.atributos).length !== ATRIBUTOS.length) return "atributos no válidos";
    let invertidos = 0;
    for (const a of ATRIBUTOS) {
      if (!esEntero(p.atributos[a], 0, NIVEL_MAX * PUNTOS_POR_NIVEL)) return "atributo no válido: " + a;
      invertidos += p.atributos[a];
    }
    if (!esEntero(p.puntosLibres, 0, NIVEL_MAX * PUNTOS_POR_NIVEL) ||
        p.puntosLibres + invertidos !== PUNTOS_POR_NIVEL * (p.nivel - 1)) {
      return "los puntos de atributo no cuadran con el nivel";
    }
    if (typeof p.muerto !== "boolean") return "muerto no válido";
    for (const k of ["nucleos", "nucleosSala", "chatarra", "muertes", "contadorPiezas"]) {
      if (!esEntero(p[k], 0, Number.MAX_SAFE_INTEGER)) return k + " no válido";
    }
    if (!esObjeto(p.equipo) || Object.keys(p.equipo).length !== RANURAS.length) return "equipo no válido";
    const ids = [];
    for (const r of RANURAS) {
      const pieza = p.equipo[r];
      if (pieza === null) continue;
      if (!piezaValida(pieza) || pieza.ranura !== r || typeof pieza.id !== "string" || !modificadoresEnRango(pieza)) {
        return "pieza equipada no válida: " + r;
      }
      ids.push(pieza.id);
    }
    if (!Array.isArray(p.inventario)) return "inventario no válido";
    for (const pieza of p.inventario) {
      if (!piezaValida(pieza) || typeof pieza.id !== "string" || !modificadoresEnRango(pieza)) return "pieza del inventario no válida";
      ids.push(pieza.id);
    }
    if (new Set(ids).size !== ids.length) return "hay piezas con el mismo id";
    // Los ids salen de anadirPieza ("p" + contadorPiezas): deben ser de p1 a p<contadorPiezas>.
    for (const id of ids) {
      const n = /^p([1-9]\d*)$/.exec(id);
      if (!n || Number(n[1]) > p.contadorPiezas) return "id de pieza no válido: " + id;
    }
    // Vida y muerte: la vida es un entero de 0 a la vida máxima, y el viajero está muerto solo con vida 0.
    const vidaMax = statsJugador(p).vidaMax;
    if (!esEntero(p.vida, 0, vidaMax)) return "vida no válida";
    if (p.muerto !== (p.vida === 0)) return "muerto no coincide con la vida";
    if (!esObjeto(p.consumibles) || Object.keys(p.consumibles).length !== 2 ||
        !esEntero(p.consumibles.curacion, 0, CONSUMIBLES_MAX) || !esEntero(p.consumibles.bomba, 0, CONSUMIBLES_MAX)) {
      return "consumibles no válidos";
    }
    if (!M.salaPorId(p.sala)) return "sala desconocida";
    const fogata = M.salaPorId(p.ultimaFogata);
    if (!fogata || fogata.fogata === null) return "última fogata no válida";
    if (!Array.isArray(p.jefesVencidos) ||
        !p.jefesVencidos.every((j) => typeof j === "string" && tiene(M.TIPOS_ENEMIGO, j) && M.TIPOS_ENEMIGO[j].clase === "jefe") ||
        new Set(p.jefesVencidos).size !== p.jefesVencidos.length) {
      return "jefes vencidos no válidos";
    }
    if (!Array.isArray(p.cofresAbiertos) || !p.cofresAbiertos.every((c) => cofreDe(c) !== null) ||
        new Set(p.cofresAbiertos).size !== p.cofresAbiertos.length) {
      return "cofres abiertos no válidos";
    }
    if (!Array.isArray(p.armas) || !p.armas.every((a) => ARMAS_2D.includes(a)) ||
        new Set(p.armas).size !== p.armas.length || !p.armas.includes("hoja")) {
      return "armas no válidas";
    }
    if (!esObjeto(p.usos) || Object.keys(p.usos).length !== ARMAS_2D.length ||
        !ARMAS_2D.every((a) => esEntero(p.usos[a], 0, Number.MAX_SAFE_INTEGER))) {
      return "usos no válidos";
    }
    if (!Array.isArray(p.secretos) || !p.secretos.every((s) => salaConSecreto(s)) ||
        new Set(p.secretos).size !== p.secretos.length) {
      return "secretos no válidos";
    }
    if (!Array.isArray(p.historia) || !p.historia.every((c) => typeof c === "string" && c.trim() !== "") ||
        new Set(p.historia).size !== p.historia.length) {
      return "historia no válida";
    }
    if (!Array.isArray(p.ayudas) || !p.ayudas.every((a) => AYUDAS.includes(a)) ||
        new Set(p.ayudas).size !== p.ayudas.length) {
      return "ayudas no válidas";
    }
    if (!FASES.includes(p.faseActual)) return "fase no válida";
    // La fase 3D y la victoria solo existen tras el jefe X (CA-10).
    if (p.faseActual !== "2d" && !p.jefesVencidos.includes(JEFE_X)) return "la fase " + p.faseActual + " exige el Guardián de chatarra vencido";
    // La victoria deja rastro: colosoVencido (registrarVictoria). deserializar normaliza antes una
    // "victoria" sin rastro a "3d" (completarGuardado), así que aquí solo llega una partida incoherente.
    if (typeof p.colosoVencido !== "boolean") return "colosoVencido no válido";
    if (p.colosoVencido !== (p.faseActual === "victoria")) return "colosoVencido no coincide con la fase";
    // Punto de control de la fase 3D y sectores ya cobrados. En 2D no hay ninguno.
    if (!SECTORES_3D.includes(p.sector3d)) return "sector3d no válido";
    if (!Array.isArray(p.sectores3d) || !p.sectores3d.every((s) => SECTORES_3D.includes(s)) ||
        new Set(p.sectores3d).size !== p.sectores3d.length) {
      return "sectores3d no válidos";
    }
    if (p.faseActual === "2d" && (p.sector3d !== "S1" || p.sectores3d.length > 0)) return "sectores 3D sin la fase 3D";
    if (!esEntero(p.tiempoJugado, 0, Number.MAX_SAFE_INTEGER)) return "tiempoJugado no válido";
    if (!esObjeto(p.bajas3d) || Object.keys(p.bajas3d).length !== ARMAS_3D.length ||
        !ARMAS_3D.every((a) => esEntero(p.bajas3d[a], 0, Number.MAX_SAFE_INTEGER))) {
      return "bajas3d no válidas";
    }
    // Sala y fogata deben estar al alcance con los jefes vencidos (CA-10 y puertas con condición).
    if (!salaAlcanzable(p, p.sala)) return "sala no alcanzable con los jefes vencidos";
    if (!salaAlcanzable(p, p.ultimaFogata)) return "última fogata no alcanzable con los jefes vencidos";
    return null;
  }

  // ----------------------------------------------------------------- guardado
  // Texto JSON con la versión del formato. Partida ya validada por quien la creó.
  function serializar(partida) {
    return JSON.stringify({ version: VERSION, partida });
  }

  // Guardados v1 anteriores a las armas, los usos, los secretos, la historia, las ayudas y los campos de la
  // fase 3D: se completan con sus valores por defecto. Devuelve una copia superficial: los campos anidados
  // (inventario, equipo, listas) se comparten con el objeto recibido, así que quien lo llame no debe
  // modificarlo después.
  // Victoria sin Coloso (decisión 3 del dueño): una partida en "victoria" sin colosoVencido no se rechaza,
  // se normaliza a "3d" (la fase anterior) y vuelve a la fase 3D. Incluye los guardados anteriores a
  // colosoVencido: una victoria guardada antes de este campo vuelve a la 3D (riesgo aceptado: antes no había
  // forma de distinguirla de un guardado manipulado). «Al reentrar en la 3D, empezar por el último sector
  // alcanzado»: si ese guardado no traía punto de control (sector3d), el último alcanzado es el Coloso y los cuatro
  // sectores, Coloso incluido, cuentan como superados: su XP (también la del Coloso, +1000) ya se cobró con el código
  // anterior, así que vencerlo otra vez no la vuelve a dar.
  function completarGuardado(p) {
    if (!esObjeto(p)) return p;
    const c = { ...p };
    const victoriaSinControl = c.faseActual === "victoria" && c.colosoVencido !== true && !tiene(c, "sector3d");
    if (!tiene(c, "armas")) c.armas = ["hoja"];
    if (!tiene(c, "usos")) c.usos = usosIniciales();
    if (!tiene(c, "secretos")) c.secretos = [];
    if (!tiene(c, "historia")) c.historia = [];
    if (!tiene(c, "ayudas")) c.ayudas = [];
    if (!tiene(c, "colosoVencido")) c.colosoVencido = false;
    if (!tiene(c, "sector3d")) c.sector3d = "S1";
    if (!tiene(c, "sectores3d")) c.sectores3d = [];
    if (!tiene(c, "tiempoJugado")) c.tiempoJugado = 0;
    if (!tiene(c, "bajas3d")) c.bajas3d = bajas3dIniciales();
    if (c.faseActual === "victoria" && c.colosoVencido !== true) {
      c.faseActual = "3d";
      c.colosoVencido = false;
      if (victoriaSinControl) {
        c.sector3d = "COLOSO";
        c.sectores3d = SECTORES_3D.slice();
      }
    }
    return c;
  }

  // { ok: true, partida } o { ok: false, error }. Nunca lanza.
  function deserializar(texto) {
    try {
      if (typeof texto !== "string") return { ok: false, error: "El guardado debe ser texto" };
      const obj = JSON.parse(texto);
      if (!esObjeto(obj) || obj.version !== VERSION) return { ok: false, error: "Versión de guardado no reconocida" };
      const partida = completarGuardado(obj.partida);
      const problema = problemaPartida(partida);
      if (problema !== null) return { ok: false, error: "Partida no válida: " + problema };
      // Solo se conservan los campos conocidos del personaje, con el nombre normalizado (docs 9.1).
      partida.personaje = normalizarPersonaje(partida.personaje);
      return { ok: true, partida };
    } catch (e) {
      return { ok: false, error: "Guardado corrupto: no se pudo leer" };
    }
  }

  // ----------------------------------------------------------------- cofres
  // Un cofre de jefe (tipo "jefe") solo se abre con el jefe de su sala vencido (AV-02). Los demás, siempre.
  // false si el cofre no existe.
  function cofreDisponible(partida, cofreId) {
    const hallado = cofreDe(cofreId);
    if (!hallado) return false;
    if (hallado.cofre.tipo !== "jefe") return true;
    const jefes = M.salaPorId(hallado.salaId).enemigos.filter((e) => M.TIPOS_ENEMIGO[e.tipo].clase === "jefe");
    return jefes.every((e) => partida.jefesVencidos.includes(e.tipo));
  }

  // Id del cofre de jefe ("salaId#indice") sin abrir de la sala del jefe `jefeId`, o null si no hay.
  function cofreDeJefe(partida, jefeId) {
    const sala = M.SALAS.find((x) => x.enemigos.some((e) => e.tipo === jefeId));
    if (!sala) return null;
    const i = sala.cofres.findIndex((c, k) => c.tipo === "jefe" && !partida.cofresAbiertos.includes(sala.id + "#" + k));
    return i < 0 ? null : sala.id + "#" + i;
  }

  // Abre un cofre de la sala actual. Da XP, núcleos (sin consolidar), chatarra, una pieza
  // y un consumible según la tabla 8.1. La suerte se acota a 100 (límite de datos.js).
  // Núcleos y chatarra: la tabla da la base y los modificadores "Núcleos" y
  // "Chatarra" de las piezas equipadas suman su % (conBonoRecurso, docs 5.1 y 8.1).
  // recompensa.nucleos y recompensa.chatarra son el total ganado (base + bono); nucleosBono y
  // chatarraBono son solo el bono. La tirada no cambia: el bono no gasta rng.
  // Un cofre de jefe solo se abre con su jefe vencido (cofreDisponible, AV-02).
  // opciones.desdeOtraSala (solo cofres de jefe): lo abre aunque el viajero no esté en su sala. Lo usa la
  // interfaz al vencer al jefe X, cuya caída lleva a la fase 3D sin dejar volver a por el cofre (AV-10).
  function abrirCofre(partida, cofreId, rng, opciones) {
    const r = obtenerRng(rng);
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    const hallado = cofreDe(cofreId);
    const otraSala = Boolean(opciones && opciones.desdeOtraSala) && hallado !== null && hallado.cofre.tipo === "jefe";
    if (!hallado || (hallado.salaId !== partida.sala && !otraSala)) return fallo(partida, "Cofre no encontrado en esta sala");
    if (partida.cofresAbiertos.includes(cofreId)) return fallo(partida, "El cofre ya está abierto");
    if (!cofreDisponible(partida, cofreId)) return fallo(partida, "Vence al jefe para abrirlo");
    const zona = M.salaPorId(hallado.salaId).zona;
    const suerte = Math.min(SUERTE_MAX, statsJugador(partida).suerte);
    // D.abrirCofre aplica las tablas 8.1 y 8.2 y el reparto de curación y bomba.
    const botin = D.abrirCofre(hallado.cofre.tipo, zona, suerte, r);
    const recursos = bonosDeRecursos(partida.equipo);
    const nucleos = conBonoRecurso(botin.nucleos, recursos.nucleos);
    const chatarra = conBonoRecurso(botin.chatarra, recursos.chatarra);

    let p = clonar(partida);
    p.cofresAbiertos.push(cofreId);
    p = ganarXp(p, botin.xp);
    p.nucleosSala += nucleos;
    p.chatarra += chatarra;
    if (botin.equipo) p = anadirPieza(p, botin.equipo);
    if (botin.consumible) p.consumibles[botin.consumible] += 1;
    return {
      ok: true,
      partida: p,
      recompensa: {
        tipo: botin.tipo,
        xp: botin.xp,
        nucleos,
        nucleosBono: nucleos - botin.nucleos,
        chatarra,
        chatarraBono: chatarra - botin.chatarra,
        pieza: botin.equipo ? clonar(p.inventario[p.inventario.length - 1]) : null,
        consumible: botin.consumible,
      },
    };
  }

  // ----------------------------------------------------------------- armas 2D y maestría
  // Compra un arma 2D en una fogata (docs 2.4). Cobra COSTO_ARMA de partida.nucleos (consolidados),
  // nunca de nucleosSala. La hoja viene desbloqueada y no se compra.
  function comprarArma(partida, arma) {
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    if (typeof arma !== "string" || !tiene(COSTO_ARMA, arma)) {
      return fallo(partida, "Arma no comprable: " + String(arma));
    }
    if (partida.armas.includes(arma)) return fallo(partida, "Ya tienes el arma: " + arma);
    const costo = COSTO_ARMA[arma];
    if (partida.nucleos < costo) return fallo(partida, "Faltan núcleos: hacen falta " + costo);
    const p = clonar(partida);
    p.nucleos -= costo;
    p.armas.push(arma);
    return exito(p);
  }

  // Maestría de un arma 2D (decisión D9): un nivel por cada UMBRAL_MAESTRIA usos, hasta MAESTRIA_MAX.
  // Lanza RangeError si el arma no es 2D conocida.
  function maestriaDe(partida, arma) {
    if (!ARMAS_2D.includes(arma)) throw new RangeError("Arma 2D desconocida: " + String(arma));
    return Math.min(MAESTRIA_MAX, Math.floor(partida.usos[arma] / UMBRAL_MAESTRIA));
  }

  // ----------------------------------------------------------------- secretos de sala
  // Entero uniforme en el rango [min, max] inclusivo, a partir del rng recibido.
  const enteroEnRango = (rango, r) =>
    rango[0] + Math.min(rango[1] - rango[0], Math.floor(r() * (rango[1] - rango[0] + 1)));

  // true si la sala existe y tiene secreto (mundo.js).
  function salaConSecreto(salaId) {
    const sala = M.salaPorId(salaId);
    return sala !== null && sala.secreto !== null;
  }

  // Recoge el secreto de la sala actual, una sola vez por sala (docs 2.2 y 10.1). Recompensas
  // según mundo.js: "pieza" (pieza de la zona con tipo de cofre "comun" y la suerte del viajero,
  // con tope 100), "nucleos" (consolidados) o "chatarra". Los núcleos y la chatarra suman el %
  // de los modificadores equipados con conBonoRecurso (igual que los cofres).
  // Devuelve { ok, partida, recompensa: { tipo, pieza } } o
  // { ok, partida, recompensa: { tipo, cantidad, bono } }; cantidad es el total y bono lo que suma el equipo.
  function recogerSecreto(partida, salaId, rng) {
    const r = obtenerRng(rng);
    const sala = M.salaPorId(salaId);
    if (!sala || sala.secreto === null) return fallo(partida, "La sala no tiene secreto: " + String(salaId));
    if (partida.sala !== salaId) return fallo(partida, "El secreto de " + salaId + " no está en la sala actual");
    if (partida.secretos.includes(salaId)) return fallo(partida, "El secreto ya está recogido");
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    const p = clonar(partida);
    p.secretos.push(salaId);
    const tipo = sala.secreto.recompensa;
    if (tipo === "pieza") {
      const suerte = Math.min(SUERTE_MAX, statsJugador(partida).suerte);
      const conPieza = anadirPieza(p, D.generarPieza(sala.zona, "comun", suerte, r));
      const pieza = clonar(conPieza.inventario[conPieza.inventario.length - 1]);
      return { ok: true, partida: conPieza, recompensa: { tipo, pieza } };
    }
    if (tipo === "nucleos") {
      const base = enteroEnRango(SECRETO_NUCLEOS, r);
      const cantidad = conBonoRecurso(base, bonosDeRecursos(partida.equipo).nucleos);
      p.nucleos += cantidad;
      return { ok: true, partida: p, recompensa: { tipo, cantidad, bono: cantidad - base } };
    }
    if (tipo === "chatarra") {
      const base = enteroEnRango(SECRETO_CHATARRA, r);
      const cantidad = conBonoRecurso(base, bonosDeRecursos(partida.equipo).chatarra);
      p.chatarra += cantidad;
      return { ok: true, partida: p, recompensa: { tipo, cantidad, bono: cantidad - base } };
    }
    throw new RangeError("Recompensa de secreto desconocida: " + String(tipo));
  }

  // ----------------------------------------------------------------- historia vista
  // Marca una clave de historia (docs/ceniza/historia.js: "zona:1", "jefe:guardian-duna", "3d:S1",
  // "final", etc.) como vista. Devuelve una copia. Si la clave ya estaba, la copia sale sin cambios.
  // Lanza TypeError si la clave no es un texto no vacío.
  function marcarHistoria(partida, clave) {
    if (typeof clave !== "string" || clave.trim() === "") {
      throw new TypeError("La clave de historia debe ser un texto no vacío");
    }
    const p = clonar(partida);
    if (!Array.isArray(p.historia)) p.historia = [];
    if (!p.historia.includes(clave)) p.historia.push(clave);
    return p;
  }

  // ----------------------------------------------------------------- ayudas vistas
  // Marca una ayuda de la interfaz (AYUDAS) como vista. Devuelve una copia. Si ya estaba, la copia sale
  // sin cambios. Lanza RangeError si el id no es una ayuda conocida.
  function marcarAyuda(partida, ayuda) {
    if (!AYUDAS.includes(ayuda)) throw new RangeError("Ayuda desconocida: " + String(ayuda));
    const p = clonar(partida);
    if (!Array.isArray(p.ayudas)) p.ayudas = [];
    if (!p.ayudas.includes(ayuda)) p.ayudas.push(ayuda);
    return p;
  }

  // ----------------------------------------------------------------- enemigos y jefes
  // XP y recompensas de un enemigo común o élite. Los jefes van por registrarJefeVencido.
  // arma (opcional): si es un arma 2D, suma 1 a usos[arma] (base de la maestría). Sin arma o con
  // otra arma no cuenta y no falla. { ok, partida } o { ok: false } con el viajero muerto (P1-#13): la
  // interfaz aplica las muertes de enemigos antes que el daño del mismo paso, así que un golpe que mata al
  // enemigo en el mismo fotograma en que cae el viajero sí cuenta (aventura-ui.js, aplicarEventos).
  function registrarEnemigoVencido(partida, tipo, arma) {
    if (!tiene(M.TIPOS_ENEMIGO, tipo) || M.TIPOS_ENEMIGO[tipo].clase === "jefe") {
      throw new RangeError("Enemigo común o élite desconocido: " + String(tipo));
    }
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    const clase = M.TIPOS_ENEMIGO[tipo].clase;
    const p = ganarXp(partida, XP_ENEMIGO[clase]);
    p.nucleosSala += RECOMPENSA_ENEMIGO[clase].nucleos;
    p.chatarra += RECOMPENSA_ENEMIGO[clase].chatarra;
    if (ARMAS_2D.includes(arma)) p.usos[arma] += 1;
    return exito(p);
  }

  // Derrota de un jefe: XP de su zona y desbloqueo de la siguiente zona (por jefesVencidos).
  // Si es el Guardián de chatarra (jefe X), la fase pasa a 3D. Repetir un jefe no da XP ni cambia nada
  // ({ ok: true } con la misma partida copiada). { ok: false } con el viajero muerto.
  function registrarJefeVencido(partida, jefeId) {
    if (!tiene(M.TIPOS_ENEMIGO, jefeId) || M.TIPOS_ENEMIGO[jefeId].clase !== "jefe") {
      throw new RangeError("Jefe desconocido: " + String(jefeId));
    }
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    const jefe = M.TIPOS_ENEMIGO[jefeId];
    const p = clonar(partida);
    if (p.jefesVencidos.includes(jefeId)) return exito(p);
    p.jefesVencidos.push(jefeId);
    const conXp = ganarXp(p, xpDeJefe(jefe.zona));
    if (jefe.jefeX === true) conXp.faseActual = "3d";
    return exito(conXp);
  }

  // Derrota del Coloso final: la partida queda en victoria y con colosoVencido (el rastro que exige la carga,
  // decisión 3 del dueño). Solo cuenta desde la fase 3D (CA-13): fuera de 3D, o con el viajero muerto,
  // devuelve { ok: false } con la partida sin cambios.
  function registrarVictoria(partida) {
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    if (partida.faseActual !== "3d") return fallo(partida, "La victoria solo cuenta desde la fase 3D");
    const p = clonar(partida);
    p.faseActual = "victoria";
    p.colosoVencido = true;
    p.sector3d = "COLOSO";
    return exito(p);
  }

  // ----------------------------------------------------------------- fase 3D: punto de control, XP y tiempo
  // Al superar un sector de la fase 3D (vigilar3d de aventura-ui.js). `sector` es el que se deja atrás y
  // `siguiente` el nuevo punto de control. La XP ganada en el sector (`xp`) se cobra solo la primera vez que
  // se supera (FL-10, sin farmeo); las siguientes no da nada. Devuelve { ok, partida, xp } con la XP cobrada.
  function superarSector3d(partida, sector, siguiente, xp) {
    if (!SECTORES_3D.includes(sector) || !SECTORES_3D.includes(siguiente)) {
      throw new RangeError("Sector 3D desconocido: " + String(sector) + " / " + String(siguiente));
    }
    if (!esEntero(xp, 0, Number.MAX_SAFE_INTEGER)) throw new RangeError("La XP debe ser un entero no negativo");
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    if (partida.faseActual !== "3d") return fallo(partida, "Los sectores 3D solo cuentan en la fase 3D");
    const nuevo = !partida.sectores3d.includes(sector);
    let p = clonar(partida);
    if (nuevo) {
      p.sectores3d.push(sector);
      p = ganarXp(p, xp);
    }
    if (SECTORES_3D.indexOf(siguiente) > SECTORES_3D.indexOf(p.sector3d)) p.sector3d = siguiente;
    return { ok: true, partida: p, xp: nuevo ? xp : 0 };
  }

  // Suma a bajas3d las bajas de un intento 3D (bajasPorArma del resumen de Ceniza3D) para el resumen de la victoria
  // (G5-07: bajas y arma favorita de todos los intentos, no solo del último). Solo cuenta enteros >= 0 de rifle,
  // escopeta y plasma; lo demás se ignora. No cambia nada del juego.
  function sumarBajas3d(partida, porArma) {
    const p = clonar(partida);
    if (!esObjeto(porArma)) return p;
    for (const a of ARMAS_3D) {
      const n = porArma[a];
      if (esEntero(n, 0, Number.MAX_SAFE_INTEGER)) p.bajas3d[a] += n;
    }
    return p;
  }

  // Suma segundos enteros de juego a tiempoJugado (FL-14). Lanza RangeError si no es un entero >= 0.
  function sumarTiempo(partida, segundos) {
    if (!esEntero(segundos, 0, Number.MAX_SAFE_INTEGER)) throw new RangeError("Los segundos deben ser un entero no negativo");
    const p = clonar(partida);
    p.tiempoJugado += segundos;
    return p;
  }

  // ----------------------------------------------------------------- salas y puertas
  // Una puerta con condición de jefe solo se abre con ese jefe vencido en su zona.
  function puertaAbierta(partida, puerta) {
    if (!puerta.condicion) return true;
    if (puerta.condicion.tipo !== "jefe") return false;
    return partida.jefesVencidos.some((j) => M.TIPOS_ENEMIGO[j].zona === puerta.condicion.zona);
  }

  // Cruza una puerta de la sala actual. Consolida los núcleos de la sala al cruzarla.
  // Solo se entra por una puerta de la sala actual, y la sala debe ser alcanzable.
  function entrarSala(partida, salaId) {
    if (partida.muerto) return fallo(partida, "El viajero está muerto: vuelve a la fogata");
    if (!M.salaPorId(salaId)) return fallo(partida, "Sala desconocida: " + String(salaId));
    if (M.caminoHasta(salaId).length === 0) return fallo(partida, "Sala no alcanzable: " + salaId);
    const puerta = M.salaPorId(partida.sala).puertas.find((d) => d.destino === salaId);
    if (!puerta) return fallo(partida, "No hay puerta desde " + partida.sala + " hacia " + salaId);
    if (!puertaAbierta(partida, puerta)) {
      return fallo(partida, "La puerta está cerrada: derrota al jefe de la zona " + puerta.condicion.zona);
    }
    const p = clonar(partida);
    p.nucleos += p.nucleosSala;
    p.nucleosSala = 0;
    p.sala = salaId;
    return exito(p);
  }

  // Consolida los núcleos de la sala sin cambiar de sala (igual que al cruzar una puerta). Se usa al dejar la 2D
  // sin cruzar ninguna puerta: tras abrir solo el cofre del jefe X y al entrar en la fase 3D, para que una caída
  // en la 3D (alMorirVolverFogata pone nucleosSala a 0) no borre lo ganado. { ok: false } con el viajero muerto.
  function consolidarNucleos(partida) {
    if (partida.muerto) return fallo(partida, "El viajero está muerto: vuelve a la fogata");
    const p = clonar(partida);
    p.nucleos += p.nucleosSala;
    p.nucleosSala = 0;
    return exito(p);
  }

  // ----------------------------------------------------------------- vida, fogata y muerte
  // Aplica la armadura y marca muerto al llegar la vida a 0. Cada muerte cuenta una vez.
  function danioAJugador(partida, cantidad) {
    if (typeof cantidad !== "number" || !Number.isFinite(cantidad) || cantidad < 0) {
      throw new RangeError("El daño debe ser un número no negativo");
    }
    const p = clonar(partida);
    if (p.muerto) return p;
    const efectivo = Math.round(cantidad * (1 - statsJugador(p).armadura));
    const antes = p.vida;
    p.vida = Math.max(0, antes - efectivo);
    // Cuenta una muerte solo si la vida pasa de positiva a 0.
    if (antes > 0 && p.vida === 0) {
      p.muerto = true;
      p.muertes += 1;
    }
    return p;
  }

  // Tras morir: vuelve a la última fogata con la vida al máximo y pierde los núcleos
  // no consolidados de la sala actual. Los cofres, jefes y chatarra se mantienen.
  // Si el viajero no está muerto, no cambia nada.
  function alMorirVolverFogata(partida) {
    const p = clonar(partida);
    if (!p.muerto) return p;
    p.nucleosSala = 0;
    p.sala = p.ultimaFogata;
    p.muerto = false;
    p.vida = statsJugador(p).vidaMax;
    return p;
  }

  // Enciende la fogata de la sala actual (AV-05): pasa a ser la última fogata (donde se vuelve al morir y
  // donde aparece una partida cargada) y consolida los núcleos de la sala. No cura: eso es descansar.
  // { ok: false } si la sala no tiene fogata o el viajero está muerto.
  function encenderFogata(partida) {
    const sala = M.salaPorId(partida.sala);
    if (!sala || sala.fogata === null) return fallo(partida, "No hay fogata en " + partida.sala);
    if (partida.muerto) return fallo(partida, "El viajero está muerto: vuelve a la fogata");
    const p = clonar(partida);
    p.nucleos += p.nucleosSala;
    p.nucleosSala = 0;
    p.ultimaFogata = partida.sala;
    return exito(p);
  }

  // Descansa en la fogata de la sala actual: la enciende (encenderFogata) y restaura la vida.
  // { ok: false } si la sala no tiene fogata o el viajero está muerto (antes hay que volver a la
  // fogata con alMorirVolverFogata).
  function descansarEnFogata(partida) {
    const r = encenderFogata(partida);
    if (!r.ok) return r;
    const p = r.partida;
    p.vida = statsJugador(p).vidaMax;
    return exito(p);
  }

  // ----------------------------------------------------------------- consumibles
  // Usa un consumible (AV-01, datos.js CONSUMIBLES). "curacion" cura el 40 % de la vida máxima (redondeado,
  // sin pasar del máximo) y no se gasta con la vida llena. "bomba" se gasta y devuelve en `efecto` el daño y
  // el radio en píxeles, que aplica la interfaz a los enemigos cercanos.
  // { ok, partida, efecto } o { ok: false } sin unidades, con el viajero muerto o con un tipo desconocido.
  function usarConsumible(partida, tipo) {
    if (tipo !== "curacion" && tipo !== "bomba") return fallo(partida, "Consumible desconocido: " + String(tipo));
    if (partida.muerto) return fallo(partida, "El viajero está muerto");
    if (partida.consumibles[tipo] < 1) {
      return fallo(partida, tipo === "curacion" ? "No te quedan curaciones" : "No te quedan bombas");
    }
    const vidaMax = statsJugador(partida).vidaMax;
    if (tipo === "curacion" && partida.vida >= vidaMax) return fallo(partida, "Ya tienes la vida llena");
    const p = clonar(partida);
    p.consumibles[tipo] -= 1;
    if (tipo === "curacion") {
      const antes = p.vida;
      p.vida = Math.min(vidaMax, p.vida + Math.round(vidaMax * D.CONSUMIBLES.curacion.curaFraccion));
      return { ok: true, partida: p, efecto: { tipo, curacion: p.vida - antes } };
    }
    return { ok: true, partida: p, efecto: { tipo, dano: D.CONSUMIBLES.bomba.dano, radio: D.CONSUMIBLES.bomba.radioPx } };
  }

  // ----------------------------------------------------------------- HUD y exportación
  // Datos para la interfaz: nivel, XP, vida, núcleos, zona y fase. No cambia la partida.
  function resumen(partida) {
    const stats = statsJugador(partida);
    const sala = M.salaPorId(partida.sala);
    return {
      nivel: partida.nivel,
      xp: partida.xp,
      xpSiguiente: partida.nivel < NIVEL_MAX ? umbralNivel(partida.nivel + 1) : null,
      puntosLibres: partida.puntosLibres,
      vida: partida.vida,
      vidaMax: stats.vidaMax,
      muerto: partida.muerto,
      nucleos: partida.nucleos,
      nucleosSala: partida.nucleosSala,
      chatarra: partida.chatarra,
      sala: partida.sala,
      zona: sala.zona,
      fase: partida.faseActual,
      setsActivos: stats.setsActivos,
      consumibles: clonar(partida.consumibles),
      muertes: partida.muertes,
      jefesVencidos: partida.jefesVencidos.slice(),
      sector3d: partida.sector3d,
      tiempoJugado: partida.tiempoJugado,
    };
  }

  globalThis.CenizaAventuraNucleo = congelar({
    VERSION,
    SECTORES_3D,
    VIDA_BASE,
    ARMADURA_MAX,
    COSTO_RESPEC,
    COSTO_ARMA,
    UMBRAL_MAESTRIA,
    MAESTRIA_MAX,
    crearPartida,
    serializar,
    deserializar,
    statsJugador,
    nivelPorXp,
    umbralNivel,
    ganarXp,
    invertirPunto,
    reiniciarAtributos,
    anadirPieza,
    equipar,
    desequipar,
    forjar,
    abrirCofre,
    cofreDisponible,
    cofreDeJefe,
    comprarArma,
    maestriaDe,
    recogerSecreto,
    AYUDAS,
    marcarHistoria,
    marcarAyuda,
    registrarEnemigoVencido,
    registrarJefeVencido,
    registrarVictoria,
    superarSector3d,
    sumarTiempo,
    sumarBajas3d,
    entrarSala,
    puertaAbierta,
    danioAJugador,
    alMorirVolverFogata,
    encenderFogata,
    consolidarNucleos,
    descansarEnFogata,
    usarConsumible,
    resumen,
  });
})();
