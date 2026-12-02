# Ceniza: diseño de la expansión

Estado: diseño v1 (FASE 1 en 2D y FASE 3D en 3D). Este documento es la fuente de verdad de la expansión: `docs/ceniza/datos.js` se alinea con él. Cada decisión cerrada está en su sección, marcada como «Decisión».

Notas sobre los números:

- Las fórmulas de hoja, arco, martillo, lanza, maestría y daño se leyeron de `docs/index.html` (la arena). Las cifras de armas y daño coinciden con `ARMAS` y `multiplicadorDano` de `docs/ceniza/datos.js`.
- Los daños por golpe usan el mismo redondeo que `strike()` del juego (`Math.round` por golpe).
- Las cifras de tiempo y de la sección 7 son cálculos sobre esas fórmulas. Las cifras de loot son valores de diseño por calibrar en prototipo. Los tiempos de la FASE 3D (3.2, 11.1 y 11.3) son medidos con bots desde la corrección del 2026-12-01 (G6-06).
- Corrección del 2026-12-01 («haz todas las correcciones pendientes»): las reglas y controles nuevos están en 6.3 (controles y entrada), 6.4 (consumibles), 10.1 (guardado), 11.4 (reglas de la fase 3D), 12 (salida tras la victoria) y 3.4 (modo de prueba).
- En prosa y tablas los decimales van con coma. En bloques de código y en nombres de variables del juego van con punto.

## Índice

1. Vision y fantasia
2. Estructura
3. Tiempos
4. Personaje
5. Equipo
6. Armas 2D y 3D (controles en 6.3, consumibles en 6.4)
7. Balance del arco
8. Cofres y loot
9. Personalizacion
10. Guardado, muerte y reinicio
11. Fase 3D
12. Registro y victoria
13. Criterios de aceptacion medibles

## 1 Vision y fantasia

Ceniza es un juego de exploración y combate en un mundo que se apaga. Un viajero sin nombre cruza cuatro zonas cubiertas de ceniza en 2D, enciende fogatas, forja lo que encuentra y derrota a los guardianes que protegen cada zona. Al vencer al Guardián de chatarra se abre una segunda fase en 3D, en la que el viajero sube a la cabina de un coloso.

Tono: melancólico y tenso. Restos de una civilización que intentó mantener encendida su última forja, hechos de chatarra y cristal, y un viajero que decide si los restos se apagan del todo.

Pilares:

- Exploración con regreso a la fogata: cada zona se recorre entre fogatas y el riesgo está en alejarse de ellas.
- Progresión doble: el nivel del personaje (1 a 30) y el equipo con rareza, modificadores y forja.
- Combate con patrones legibles: jefes con fases claras y oleadas de enemigos conocidos.
- Personalización del viajero que se guarda y se puede exportar.

Plataforma: un sitio estático en `docs/` para GitHub Pages. `docs/index.html` es el juego 2D actual. Los módulos nuevos van en `docs/ceniza/` y se cargan con `script src` relativo. three.js r160 va vendorizado en `docs/ceniza/vendor/three.min.js`. El juego no tiene dependencias de red.

Rendimiento de la arena (P1-#144, medido el 2026-12-01): las sombras de lienzo (`shadowBlur`) de `drawWorld` se midieron en Chromium con la CPU a ×4 (CDP `Emulation.setCPUThrottlingRate`), en la demo de la arena con el jefe en pantalla, 480 fotogramas tras 12 s, con y sin sombras (setter de `shadowBlur` anulado en memoria) y dos repeticiones. Se hicieron dos pasadas. Con el lienzo por software (rasteriza la CPU, el peor caso) el fotograma entero cuesta 25,5-27,7 ms (mediana) a 1280x720 y 11,3-12,6 ms a 390x844 con densidad 3, y la diferencia con y sin sombras está dentro del ruido (−1,2 y −0,8 ms de mediana; en JavaScript, 2,2-2,6 ms por render en ambos casos). Con la rasterización por defecto del Chromium sin GPU (SwiftShader), la primera pasada dio +4,30 ms de mediana a 1280x720 y −2,95 ms a 390x844, pero con una media de +0,57 ms y un p90 de −4,55 ms en la misma serie, y medianas totales de 71,8 a 85,1 ms entre repeticiones de la misma variante: es ruido de la rasterización, no coste de las sombras. Como el coste no llega a 2 ms de forma estable en ninguna de las dos, no se sustituyen por sprites ni se cachean más gradientes.

## 2 Estructura

### 2.1 Fases

| Fase | Contenido | Cómo se entra | Cómo se gana |
|---|---|---|---|
| FASE 1 (2D, plataformas) | Z1 a Z4, 12 salas en total | Inicio de partida | Derrotar al Guardián de chatarra (jefe X) |
| FASE 3D (3D, disparos) | Sectores S1, S2, S3 y Coloso final | Tras derrotar al jefe X | Derrotar al Coloso final (victoria) |

### 2.2 Zonas

Cada zona tiene 3 salas enlazadas por puertas, 1 fogata (guardado, curación y forja), 2 a 4 cofres de sala (sin contar el cofre de jefe), 1 secreto opcional y un jefe al final.

| Zona | Nombre | Salas | Fogata | Cofres | Secreto | Jefe final |
|---|---|---|---|---|---|---|
| Z1 | Duna tibia | Z1.1, Z1.2, Z1.3 | 1 | 2 a 4 | 1 | Guardián de duna |
| Z2 | Ciudad de cristal | Z2.1, Z2.2, Z2.3 | 1 | 2 a 4 | 1 | Centinela de cristal |
| Z3 | Fundición de lava | Z3.1, Z3.2, Z3.3 | 1 | 2 a 4 | 1 | El Forjador (ya existe en el juego actual) |
| Z4 | Bosque de chatarra | Z4.1, Z4.2, Z4.3 | 1 | 2 a 4 | 1 | Guardián de chatarra (jefe X) |

Decisión (arcade, DEC-10 y P1-#163): el arcade (botón JUGAR de `docs/index.html`) es un modo aparte con armas y jefes propios; no forma parte de la aventura. Sus jefes son TITÁN DE ÓXIDO, MADRE ENJAMBRE y EL FORJADOR. El del óxido se llamaba «CENTINELA DE ÓXIDO» y chocaba con la Centinela de cristal de Z2. El árbol del arcade se llama ÁRBOL DE HABILIDADES en todas partes.

### 2.3 Sectores de FASE 3D

| Sector | Nombre | Tipo de combate |
|---|---|---|
| S1 | Pasillo de hielo | Oleadas de drones |
| S2 | Taller de drones | Oleadas de drones y torretas |
| S3 | Cabina del coloso | Oleadas de élite |
| Final | Coloso final | Arena 3D con 3 fases |

### 2.4 Mapa de progresión

| Paso | Requisito | Desbloquea | XP al completar |
|---|---|---|---|
| 0 | Nueva partida | Z1 y la hoja de chatarra | Ninguna |
| 1 | Guardián de duna | Z2 | 150 |
| 2 | Centinela de cristal | Z3 | 200 |
| 3 | El Forjador | Z4 | 300 |
| 4 | Guardián de chatarra (jefe X) | FASE 3D y S1 | 400 |
| 5 | Oleadas de S1, luego S2, luego S3 | Sector siguiente y Coloso final | Ninguna |
| 6 | Coloso final | Victoria | 1.000 |

Las armas 2D se compran con núcleos como hoy: arco 100, martillo 220 y lanza 400 (valores base del árbol actual). Las armas 3D se entregan al entrar a su sector.

## 3 Tiempos

### 3.1 FASE 1 (2D) por zona (minutos de referencia, velocidad 1.0)

| Zona | Salas (3) | Fogata y cofres | Jefe | Total |
|---|---|---|---|---|
| Z1 Duna tibia | 9 | 2 | 5 (Guardián de duna) | 16 |
| Z2 Ciudad de cristal | 12 | 3 | 5 (Centinela de cristal) | 20 |
| Z3 Fundición de lava | 12 | 3 | 7 (El Forjador) | 22 |
| Z4 Bosque de chatarra | 12 | 4 | 8 (Guardián de chatarra, jefe X) | 24 |
| **Subtotal FASE 1 (2D)** | **45** | **12** | **25** | **82** |

### 3.2 FASE 3D por sector (minutos medidos, velocidad 1.0)

Decisión (G6-06; COL-03, FL-08, BAL-03, EN-12): la tabla anterior (S1 12, S2 14, S3 12 y Coloso 10, 48 minutos) no se cumplía; las oleadas duran segundos. La auditoría dejaba elegir entre cambiar la tabla o alargar el contenido. Se toma lo más claro y reversible: la tabla pasa a lo **medido**, y alargar la 3D (más tramos, refuerzos por pulsos) queda para otra tanda. `SECTORES.minutos` de `docs/ceniza/datos.js` y de `docs/ceniza/shooter3d.js` llevan estos valores.

Medición: 2026-12-01, estado final de la rama `fix/mecanicas`, bot «humano» de la auditoría (`balance/lote.mjs humano aislado 30`, 30 semillas, cada sector aislado, sin bonos), mediana de las partidas superadas. El bot «novato» se da como referencia de una persona menos hábil.

| Sector | Humano (mediana) | Minutos de la tabla | Novato (mediana, superadas) | Tabla anterior |
|---|---:|---:|---:|---:|
| S1 Pasillo de hielo | 28,3 s | 0,5 | 49,8 s (25/30) | 12 |
| S2 Taller de drones | 29,1 s | 0,5 | 48,6 s (4/30) | 14 |
| S3 Cabina del coloso | 33,1 s | 0,6 | 37,6 s (1/30) | 12 |
| Coloso final | 358,1 s (fases 154,6 / 109,6 / 94,0 s) | 6,0 | no lo supera | 10 |
| **Subtotal FASE 3D** | **448,6 s** | **7,6** | | **48** |

La partida completa (S1 a la victoria, humano, 30 semillas) dura 449,0 s de mediana y la gana el 60 % (18/30).

### 3.3 Total

- FASE 1 en 2D (82, referencia de diseño sin medir) más FASE 3D (7,6 medidos) dan **89,6 minutos**.
- Mínimo exigido: 120 minutos. **CA-01 no se cumple**: faltan 30,4 minutos. Para cumplirlo habría que alargar la 3D o la 2D; queda fuera de esta corrección.
- Los secretos y la forja son opcionales y no entran en el total.
- Las muertes no entran en el total: la tabla supone una partida sin morir.

### 3.4 Método de medición

1. El tiempo es de simulación, no de reloj de pared. No cuentan la pausa (Escape o P), los cuadros de historia (diálogos), el cuadro de controles, el panel de la fogata ni la fase 3D vista desde la 2D (son los modos congelados de `aventura-ui.js`, `MODOS_CONGELADOS`). Sí cuentan la animación de cofre y la caída del viajero. Decisión (P1-#99): el texto se alinea con el código; antes decía que los diálogos contaban.
2. Ruta de referencia: lista fija de salas, cofres, puertas y jefes, sin secretos, sin forja y sin respec.
3. En 2D, `CENIZA_TEST.avanzar(s)` avanza la aventura `s` segundos en pasos fijos de 1/60 s (`docs/ceniza/aventura-ui.js`). `window.__ceniza.step(n)` de `docs/index.html` avanza la arena, no la aventura. En 3D, `control.step(n)` del objeto que devuelve `Ceniza3D.start` avanza n fotogramas de 1/60 s (`docs/ceniza/shooter3d.js`). `CENIZA_TEST` no avanza la fase 3D.

   Decisión (modo de prueba, DEC-7 y P1-#97): los tres ganchos (`CENIZA_TEST`, `window.__ceniza` y `step`/`vista` de la 3D) existen **solo** si el parámetro `prueba` de la URL vale exactamente `1` (`?prueba=1`, también junto a otros parámetros). Se comprueba con `URLSearchParams`: `?noprueba=10`, `?prueba=10` o `#prueba=1` no los activan (antes bastaba con que la URL contuviera «prueba=1»). `window.__ceniza` (con `give`, `boss` y `die`, que hacen trampa) antes se exponía en cualquier carga; nada del repositorio ni de la CI lo usaba sin `?prueba=1`.
4. Se marca el tiempo al cruzar cada puerta y al derrotar a cada jefe. Con esas marcas se obtiene el tiempo por zona y sector.
5. Aceptación: 3 repeticiones. El total medido debe ser de al menos 120 minutos y cada zona o sector debe quedar dentro de ±10 % de su tabla. En la 3D, la tabla de 3.2 ya es la medida con los bots; la ruta 2D no se ha medido todavía.

### 3.5 Advertencia

El tiempo humano varía. Explorar secretos, leer textos, repetir patrones de jefe o morir cambia mucho el resultado. Como estimación orientativa, no medida, el tiempo de una persona jugadora podría estar entre 0,75 y 1,5 veces la referencia, es decir, entre 98 y 195 minutos. La tabla es un objetivo de diseño y no una garantía. Los 120 minutos se miden sobre la ruta de referencia, no sobre jugadores reales.

## 4 Personaje

### 4.1 Nivel y XP

- Niveles de 1 a 30. El nivel 1 empieza con 0 XP.
- Lectura adoptada: el umbral de XP total para llegar al nivel n es `round(40 * n^1.6)`. Es un total acumulado.
- Cada nivel nuevo da 3 puntos de atributo.

| Nivel | XP total para llegar | XP desde el nivel anterior |
|---:|---:|---:|
| 1 | 0 | - |
| 2 | 121 | 121 |
| 3 | 232 | 111 |
| 4 | 368 | 136 |
| 5 | 525 | 157 |
| 6 | 703 | 178 |
| 7 | 900 | 197 |
| 8 | 1.114 | 214 |
| 9 | 1.345 | 231 |
| 10 | 1.592 | 247 |
| 11 | 1.855 | 263 |
| 12 | 2.132 | 277 |
| 13 | 2.423 | 291 |
| 14 | 2.728 | 305 |
| 15 | 3.047 | 319 |
| 16 | 3.378 | 331 |
| 17 | 3.722 | 344 |
| 18 | 4.078 | 356 |
| 19 | 4.447 | 369 |
| 20 | 4.827 | 380 |
| 21 | 5.219 | 392 |
| 22 | 5.623 | 404 |
| 23 | 6.037 | 414 |
| 24 | 6.462 | 425 |
| 25 | 6.899 | 437 |
| 26 | 7.345 | 446 |
| 27 | 7.803 | 458 |
| 28 | 8.270 | 467 |
| 29 | 8.748 | 478 |
| 30 | 9.235 | 487 |

Fuentes de XP: enemigo común 5, élite 10, cofre común 30, cofre raro 75, cofre de jefe 120, jefe de zona 150 (Z1), 200 (Z2), 300 (Z3) y 400 (Z4), Coloso final 1.000.

Decisión (XP del jefe de Z2): el Centinela de cristal da 200 XP, como en 2.4 y en la lista anterior. `datos.js` tenía 220 y se corrigió a 200 en `ZONAS.xpJefe`.

Consecuencia de la lectura adoptada: llegar al nivel 30 necesita 9.235 XP, que equivalen a unos 1.847 enemigos comunes. Los jefes de zona y el Coloso final suman 2.050 XP fijos.

Lectura no adoptada, que debe confirmar el dueño: si la curva fuera incremental (cada nivel cuesta `40 * n^1.6`), el total para llegar al nivel 30 sería 111.178 XP, unos 22.236 enemigos comunes. Con las fuentes de XP de este apartado eso es inalcanzable en 130 minutos. Ver la decisión D1 en la sección 13.

### 4.2 Atributos

| Atributo | Efecto por punto | Notas |
|---|---|---|
| Vida | +8 HP | Base de 100 HP (propuesta, decisión D4) |
| Daño | +3 % de daño | Se multiplica con el resto de fuentes de daño |
| Armadura | +2 % de reducción del daño recibido | Tope total propuesto de 60 % (decisión D2) |
| Velocidad | +2 % de velocidad de movimiento | |
| Suerte | +3 % de probabilidad de rareza alta | Ver sección 8.3 |

- Total de puntos al nivel 30: 29 subidas por 3 = **87 puntos**.
- Sin tope por atributo en esta fase (decisión D3).
- Dentro de una misma fuente (atributos, piezas o sets) los bonos se suman. Entre fuentes distintas, el daño, la velocidad y la armadura se multiplican; la vida (HP) y la suerte (puntos) se suman.
- La vida pasa de contar vidas, como hoy, a contar HP en la expansión.

### 4.3 Respec

- Se paga en una fogata con **200 núcleos**. El costo es fijo y no depende del nivel.
- Devuelve todos los puntos de atributo para repartirlos de nuevo. No cambia el nivel ni la XP.
- Si no hay núcleos suficientes, la opción aparece deshabilitada.

## 5 Equipo

### 5.1 Ranuras

Hay 7 ranuras: arma, casco, pecho, piernas, botas, accesorio 1 y accesorio 2. La ranura **arma** no contiene el arma. Sus modificadores se aplican al arma activa, sea 2D o 3D.

### 5.2 Rarezas

| Rareza | Color | Modificadores |
|---|---|---|
| Común | Gris (#8a8a8a) | 1 |
| Poco común | Verde (#5cb85c) | 2 |
| Raro | Azul (#4a90d9) | 2 |
| Épico | Morado (#a35bbf) | 3 |
| Legendario | Naranja (#e67e22) | 3 |

Decisión (colores y contraste):

- Los colores son los de esta tabla. `datos.js` tenía otros (por ejemplo #8e24aa para épico y #43a047 para poco común) y se alinearon con el documento.
- Contraste sobre el fondo del juego `#0b0807`, con un mínimo de 4,5:1: común 5,8:1; poco común 8,0:1; raro 6,0:1; legendario 7,0:1.
- El morado épico no cumplía. El valor del código (#8e24aa) daba unos 2,8:1 y el del documento (#9b59b6) da 4,28:1. Se cambió a #a35bbf, que da 4,57:1. Es un morado un poco más claro, del mismo tono.

### 5.3 Modificadores

Cada pieza tiene un número de modificadores según su rareza. No se repite el mismo tipo en una pieza.

| Modificador | Rango base | Unidad |
|---|---|---|
| Vida | 2 a 6 | HP |
| Daño | 2 a 6 | % |
| Armadura | 1 a 4 | % de reducción |
| Velocidad | 1 a 4 | % |
| Suerte | 1 a 3 | puntos |
| Núcleos | 5 a 15 | % de núcleos obtenidos |
| Chatarra | 5 a 15 | % de chatarra obtenida |

Escala por zona: cada límite del rango se multiplica por `1 + 0,2 * (zona - 1)` y se redondea. En Z4 el multiplicador es 1,6. Por ejemplo, vida en Z4 va de 3 a 10 HP.

Rangos resultantes por zona (cada límite se redondea; `rangoModificador(id, zona)` en `datos.js`):

| Modificador | Z1 (×1) | Z2 (×1,2) | Z3 (×1,4) | Z4 (×1,6) |
|---|---|---|---|---|
| Vida (HP) | 2 a 6 | 2 a 7 | 3 a 8 | 3 a 10 |
| Daño (%) | 2 a 6 | 2 a 7 | 3 a 8 | 3 a 10 |
| Armadura (%) | 1 a 4 | 1 a 5 | 1 a 6 | 2 a 6 |
| Velocidad (%) | 1 a 4 | 1 a 5 | 1 a 6 | 2 a 6 |
| Suerte (puntos) | 1 a 3 | 1 a 4 | 1 a 4 | 2 a 5 |
| Núcleos (%) | 5 a 15 | 6 a 18 | 7 a 21 | 8 a 24 |
| Chatarra (%) | 5 a 15 | 6 a 18 | 7 a 21 | 8 a 24 |

Decisión: la escala se aplica a los dos límites del rango, y el valor de cada modificador se tira dentro de los límites ya escalados. `datos.js` no escalaba los modificadores y tenía otros rangos (por ejemplo, daño de 3 a 8). Ahora sigue esta tabla. La unidad de suerte es «puntos», como en la tabla de arriba.

### 5.4 Sets

- **Set Chatarra** (3 piezas): +10 % de daño.
- **Set Cristal** (3 piezas): +15 HP.
- Una pieza pertenece a un solo set. El bono se aplica una vez por set. Tener 4 a 6 piezas no suma más.

### 5.5 Forja

- En una fogata, cada pieza sube de +0 a +5.
- Costo en chatarra para subir de nivel `k` a `k+1`: `round(5 * (k + 1)^1.5)`.
- Efecto (decisión D8, cerrada): cada nivel de forja multiplica todos los modificadores de la pieza por `1 + 0,10 * nivel`. Así +5 da ×1,5. El valor final se redondea a 2 decimales. Ejemplo: vida 10 en +3 da 13 HP y suerte 5 en +3 da 6,5 puntos.
- `datos.js` solo subía el modificador principal, +1 % por nivel. Ahora sube todos los modificadores, como indica D8.

| Subida | Valor exacto | Costo (chatarra) | Acumulado |
|---|---:|---:|---:|
| +0 a +1 | 5,000 | 5 | 5 |
| +1 a +2 | 14,142 | 14 | 19 |
| +2 a +3 | 25,981 | 26 | 45 |
| +3 a +4 | 40,000 | 40 | 85 |
| +4 a +5 | 55,902 | 56 | 141 |

Cada pieza cuesta 141 chatarra de +0 a +5. Llevar las 7 ranuras a +5 cuesta 987 chatarra.

## 6 Armas 2D y 3D

### 6.1 Armas 2D

Valores del juego actual, con maestría 0, sin filo, sin crítico y en un solo objetivo. El DPS es la suma de daños entre cadencia.

| Arma | Golpe o proyectil | Daño base | Cadencia (s) | Alcance | DPS de referencia | Notas |
|---|---|---:|---:|---|---:|---|
| Hoja | Golpes 1 y 2 | 14 | 0,25 | 70 px (+20 % por maestría) | - | Combo de 3 golpes |
| Hoja | Golpe 3 | 22 | 0,42 | 86 px (+20 % por maestría) | - | Lanza la onda |
| Hoja | Onda del golpe 3 | 13 | Sale en el golpe 3 | Viaja a 640 px/s durante 0,42 s (≈269 px), perfora | - | Un impacto por objetivo. Desvía balas |
| Hoja | Ciclo completo | 63 por ciclo de 0,92 s | - | - | **68,5** | Sin la onda, 50 por ciclo y DPS 54,3 |
| Arco | Flecha | 9 | 0,165 | Apunta a 640 px; vuela a 980 px/s durante 0,8 s | **54,0** | Ráfaga de 1 + min(maestría, 2) flechas. Perfora en maestría 3 |
| Martillo | Golpe de suelo | 34 | 0,72 | Radio 84 px (+25 % por maestría) | **47,2** | Dos ondas de 12 que viajan a 470 px/s; las dos ondas de un golpe comparten blanco (63,9 con onda, 93 %) |
| Martillo | Caída (en el aire) | 42 | 0,90 | Radio 120 px | - | Dos ondas de 18 |
| Lanza | Rayo | 25 | 0,46 | 240 px (+10 % por maestría) | **54,3** | Cadena de 2 + maestría saltos a 210 px, con 60 % del daño |

Decisión (DEC-4, ARM-14, AV-08): las armas compradas rinden entre el 69 y el 79 % de la hoja en maestría 0 y ninguna pasa del 95 % en ninguna maestría. Antes el arco rendía el 57 %, el martillo el 57 % y la lanza el 51 %. El arco solo cambia en maestría 0 (0,23 → 0,165 s, 10 fotogramas a 60 Hz); de la maestría 1 a la 3 manda el tope de 7.3. Martillo 28 → 34 y lanza 16 → 25. Las tablas de la sección 7 conservan los valores de maestría 0 anteriores salvo donde se indica.

### 6.2 Armas 3D

Valores de diseño, por calibrar en prototipo.

| Arma | Tecla | Sector de entrega | Daño | Cadencia (s) | Alcance | DPS directo de referencia | Notas |
|---|---|---|---|---:|---|---:|---|
| Rifle | 1 | S1 | 18 por disparo | 0,20 | 60 u | 90,0 | Impacto instantáneo |
| Escopeta | 2 | S2 | 8 perdigones de 10 | 0,90 | 14 u efectivos | 88,9 si impactan los 8 | Dispersión; más daño de cerca |
| Plasma | 3 | S3 | 45 directo y 20 de área (radio 2 u) | 0,60 | 50 u | 75,0 directo | Calibra la referencia de los jefes 3D |

Las armas se cambian con las teclas 1, 2 y 3. Cada arma se conserva al cambiar, y el cambio no cuesta tiempo.

Decisiones de esta versión para las armas 3D (ambigüedades resueltas con la opción más simple):

- Las cifras de la tabla son a maestría 0. En 3D el juego todavía no tiene maestría. Si `datos.js` recibe una maestría para un arma 3D, aplica `P(m)` con el mismo redondeo por golpe que en 2D.
- El DPS de la escopeta supone que los 8 perdigones impactan: 8 × 10 / 0,90 = 88,9. Cada perdigón redondea su daño como un golpe 2D.
- El DPS de referencia del plasma es solo el impacto directo. El área (20 de daño en radio 2 u) no entra en la referencia.

### 6.3 Controles y entrada

FASE 1 (2D), teclado por posición física (`e.code`, igual con AZERTY):

| Acción | Teclas |
|---|---|
| Moverse | A y D, o flechas |
| Saltar | W o Espacio |
| Atacar y esquivar | J y K |
| Interactuar (fogata, cofre, puerta) | E |
| Cambiar de arma | 1 a 4 |
| Curación y bomba (6.4) | Q y R |
| Pausa | Escape o P |

Decisión (búfer de entrada, DEC-5 y CTL-09): una pulsación que no se puede ejecutar en ese momento se guarda un tiempo, con los valores de la arena: salto 0,12 s (se salta al aterrizar), coyote 0,10 s (se puede saltar justo después de dejar una plataforma sin haber saltado), ataque y esquiva 0,15 s. Al entrar en una sala el viajero tiene 0,5 s de invulnerabilidad (AV-14).

FASE 3D:

| Acción | Teclado y ratón | Táctil |
|---|---|---|
| Moverse y correr | WASD, Shift corre | Joystick a la izquierda |
| Mirar | Ratón (puntero bloqueado) | Arrastrar a la derecha o sobre DISPARAR |
| Disparar | Clic, F o J | DISPARAR |
| Saltar | Espacio (una vez por pulsación; no dispara) | SALTAR |
| Recargar | Automática al vaciar el cargador; R la adelanta | Automática; botón RECARGAR |
| Cambiar de arma | 1, 2 y 3 | ARMA |
| Pausa | Escape o P | II |

Si el navegador rechaza el bloqueo del puntero, la fase 3D se queda en pausa y pide un clic para volver a mirar. La cámara usa FOV Hor+: 72° en vertical en pantallas anchas y al menos 90° en horizontal en vertical. El lienzo ocupa la ventana entera.

### 6.4 Consumibles (2D)

Decisión (AV-01): los consumibles que dan los cofres se pueden usar. Curación (Q o el botón CURAR): cura el 40 % de la vida máxima; no se gasta con la vida llena. Bomba (R o el botón BOMBA): 60 de daño en 96 px alrededor del viajero. El HUD muestra cuántos quedan. Se guardan en la partida (`consumibles`).

## 7 Balance del arco

### 7.1 Requisito y supuestos

Nota (DEC-4): desde el 2026-12-01 la cadencia base del arco es 0,165 s; las tablas de esta sección se calcularon con 0,230. En maestría 0 el arco hace ahora 54,0 de DPS (78,8 % de la hoja); de la maestría 1 a la 3 el cooldown con tope (0,285, 0,421 y 0,426 s) no cambia.

Requisito del dueño: el arco nunca debe superar el 95 % del DPS de la hoja con el mismo nivel de maestría. La limitación se aplica al multidisparo por maestría. El daño base por flecha no cambia.

Supuestos del cálculo:

- Ambas armas tienen el mismo nivel de maestría `m` (0 a 3).
- Un objetivo fijo a distancia suficiente. Todas las flechas de la ráfaga impactan. Es la cota superior del arco, así que es el caso más exigente.
- Filo 0, sin buffs y sin crítico. El crítico multiplica a las dos armas por igual, así que la razón no cambia. La cadencia base usa `spd = 1`.
- Daño por golpe redondeado como en el juego: `round(base * P(m))`.
- Ciclo continuo. La cuantización por fotogramas se revisa en 7.5.

### 7.2 Fórmulas

Multiplicador de daño, tomado de `P.dmg` con filo 0 y sin buffs:

```
P(m) = 1 + 0.1 * m
```

Hoja. Los golpes son `b = {14, 14, 22, 13}`, donde 13 es la onda. El ciclo dura `T_h = 0.25 + 0.25 + 0.42 = 0.92` s:

```
DPS_hoja(m) = ( round(14*P) + round(14*P) + round(22*P) + round(13*P) ) / 0.92
```

Arco. Cada flecha vale `b_a = 9` y el número de flechas por ráfaga es `n(m) = 1 + min(m, 2)`, igual que hoy:

```
DPS_arco(m) = n(m) * round(9*P(m)) / cd(m)
```

Límite del multidisparo. La limitación fija el cooldown mínimo de la ráfaga, que es el espaciado de la ráfaga:

```
cd(m) = max( 0.23 ; techo3( n(m) * round(9*P(m)) / (0.95 * DPS_hoja(m)) ) )
```

`techo3` redondea hacia arriba a 3 decimales. Para que un cociente exacto no suba una milésima por error de coma flotante, en el código es `ceil(x * 1000 - 1e-9) / 1000`. Con velocidad de cadencia `spd`, el cooldown real es `cd(m) / spd`. Como la hoja y el arco se dividen por el mismo `spd`, la razón no cambia. En `docs/ceniza/datos.js` esta regla es `cooldownArco(m)`.

Garantía: `DPS_arco(m) <= 0.95 * DPS_hoja(m)` para `m = 0..3`.

Por qué el tope va en el cooldown y no en el número de flechas. Si se limitara `n`, con cooldown 0.23 el número máximo sería `floor(0.95 * DPS_hoja(m) * 0.23 / round(9*P(m)))`. Los valores exactos son 1,66, 1,62, 1,64 y 1,62 para m = 0 a 3. El resultado es 1 flecha en todos los niveles, es decir, el multidisparo desaparecería. Por eso el tope se aplica al espaciado de la ráfaga y `n(m)` se conserva.

### 7.3 Tabla de DPS por maestría

Hoja (un objetivo, ciclo de 0,92 s):

| Maestría m | P(m) | Golpes 1, 2, 3 y onda | Daño por ciclo | DPS hoja | Tope del arco (95 %) |
|---:|---:|---|---:|---:|---:|
| 0 | 1,00 | 14, 14, 22, 13 | 63 | 68,48 | 65,05 |
| 1 | 1,10 | 15, 15, 24, 14 | 68 | 73,91 | 70,22 |
| 2 | 1,20 | 17, 17, 26, 16 | 76 | 82,61 | 78,48 |
| 3 | 1,30 | 18, 18, 29, 17 | 82 | 89,13 | 84,67 |

Arco (un objetivo, flecha de 9 base):

| Maestría m | Flechas n | Daño por flecha | Cooldown actual | DPS actual | % de la hoja, actual | Cooldown con tope | DPS con tope | % de la hoja, con tope |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 1 | 9 | 0,230 | 39,13 | 57,1 % | 0,230 | 39,13 | 57,1 % |
| 1 | 2 | 10 | 0,230 | 86,96 | **117,6 %** | 0,285 | 70,18 | 94,9 % |
| 2 | 3 | 11 | 0,230 | 143,48 | **173,7 %** | 0,421 | 78,38 | 94,9 % |
| 3 | 3 | 12 | 0,230 | 156,52 | **175,6 %** | 0,426 | 84,51 | 94,8 % |

El arco actual supera el 95 % desde la maestría 1. Con el tope, todos los niveles quedan por debajo del 95 %. Hay un margen mínimo en m = 1 (0,06 puntos). La verificación de 7.5 es necesaria.

### 7.4 Sensibilidad

Si la onda de la hoja no contara y solo se usaran los golpes cuerpo a cuerpo, la hoja daría 54,35, 58,70, 65,22 y 70,65 DPS. El tope quedaría en cooldowns de 0,359, 0,533 y 0,537 para m = 1, 2 y 3. El DPS del arco sería 55,71, 61,91 y 67,04, que siguen en 94,9 % de la hoja. Se recomienda contar la onda, porque es daño real contra un objetivo al frente. La versión sin onda queda como margen de seguridad (decisión D5).

### 7.5 Cuantización por fotogramas

En la aventura, los cooldowns se descuentan en pasos fijos de 1/60 s (`restarFotograma` de `datos.js`, usado por `aventura-ui.js`). Un ataque sale en el primer paso en que el cooldown llega a 0 o menos. En pasos de 1/60 s, cada cooldown se redondea hacia arriba al paso: 0,230 pasa a 0,2333; 0,285 pasa a 0,300; 0,421 y 0,426 pasan a 0,4333. La hoja con 0,42 pasa a 0,4333.

| Frecuencia | Hoja m = 0 a 3 | Arco con tope, % de la hoja (m = 0 a 3) |
|---|---|---|
| Ideal (continuo) | 68,48 / 73,91 / 82,61 / 89,13 | 57,1 / 94,9 / 94,9 / 94,8 |
| 60 Hz | 67,50 / 72,86 / 81,43 / 87,86 | 57,1 / 91,5 / 93,5 / 94,6 |
| 120 Hz | 68,11 / 73,51 / 82,16 / 88,65 | 56,6 / 93,3 / 94,5 / 93,7 |

El tope se cumple a 60 y 120 Hz. Las filas de 120 Hz son una sensibilidad: la aventura avanza siempre en pasos de 1/60 s. Debe verificarse en la aventura con `CENIZA_TEST.avanzar(s)` (con `?prueba=1`) y `CENIZA_TEST.cooldownArma()` sobre la ruta de referencia (ver CA-03).

## 8 Cofres y loot

### 8.1 Tipos de cofre

| Tipo | XP | Equipo | Núcleos | Chatarra | Consumible |
|---|---:|---|---|---|---|
| Común | 30 | Pieza con probabilidad de 40 % | 20 a 40 | 10 a 20 | 25 % (curación o bomba) |
| Raro | 75 | Pieza con probabilidad de 75 % | 60 a 100 | 30 a 50 | 40 % |
| De jefe | 120 | Pieza siempre; rareza mínima poco común | 150 a 250 | 60 a 100 | 1 garantizado |

Consumibles:

- Curación: +40 % del HP máximo.
- Bomba: 60 de daño en radio de 96 px (2D) o de 2 u (3D).

Un cofre abierto queda abierto en el progreso. Cada zona tiene de 2 a 4 cofres de sala, y el cofre de jefe aparece al derrotar al jefe. El cofre de jefe no cuenta en ese rango.

Decisión (cofres): esta tabla es la referencia y `datos.js` la sigue (`tablaDeCofres`, `abrirCofre`).

- XP del cofre raro: 75, no 60. El código tenía 60.
- Núcleos y chatarra: el mismo rango en todas las zonas. El código tenía rangos por zona.
- Probabilidad de pieza: 40 % (común), 75 % (raro) y siempre (de jefe). El código tenía 40 a 60 %, 80 a 95 % y siempre, según la zona.
- Probabilidad de consumible: 25 % (común), 40 % (raro) y siempre (de jefe). El código tenía otras cifras.
- La rareza de la pieza sale de 8.2. El cofre de jefe tiene «rareza mínima poco común» porque la fila de jefe de 8.2 no da común en ninguna zona.
- Un consumible de cofre común o raro es curación o bomba a partes iguales. El documento no lo fija.

### 8.2 Probabilidad de rareza por tipo y zona (suerte 0)

Pesos en porcentaje. La rareza sube con la zona.

| Tipo de cofre | Zona | Común | Poco común | Raro | Épico | Legendario |
|---|---|---:|---:|---:|---:|---:|
| Común | Z1 | 70 | 25 | 5 | 0 | 0 |
| Común | Z2 | 50 | 36 | 11 | 3 | 0 |
| Común | Z3 | 35 | 40 | 19 | 5 | 1 |
| Común | Z4 | 25 | 40 | 25 | 8 | 2 |
| Raro | Z1 | 40 | 40 | 16 | 4 | 0 |
| Raro | Z2 | 25 | 40 | 27 | 7 | 1 |
| Raro | Z3 | 15 | 35 | 33 | 13 | 4 |
| Raro | Z4 | 10 | 30 | 35 | 18 | 7 |
| De jefe | Z1 | 0 | 60 | 32 | 7 | 1 |
| De jefe | Z2 | 0 | 40 | 42 | 15 | 3 |
| De jefe | Z3 | 0 | 25 | 44 | 23 | 8 |
| De jefe | Z4 | 0 | 15 | 40 | 30 | 15 |

Decisión (rareza por cofre): esta tabla es la única fuente de rareza de las piezas. `datos.js` tenía además una rareza mínima por zona (Z2 poco común, Z3 raro y Z4 épico) que contradecía la tabla. Por ejemplo, el común de Z4 da 25 % de piezas comunes. Esa rareza mínima se eliminó. `probabilidadesRareza(tipo, zona, suerte)` devuelve estas probabilidades con la suerte de 8.3 ya aplicada, y `generarPieza` las usa para tirar la rareza.

### 8.3 Efecto de la suerte

Los pesos de raro, épico y legendario se multiplican por `(1 + 0,03 * suerte)`. Después se normalizan los pesos. Así el peso de la rareza alta sube un 3 % relativo por punto, pero la probabilidad sube menos, porque la normalización reparte el total. Con 10 puntos, la probabilidad de rareza alta sube entre un 3,6 % (de jefe en Z4: 85,0 % → 88,0 %, +3,59 %) y un 22,6 % relativo (raro en Z1: 20,0 % → 24,5 %, +22,64 %) en los cinco casos de la tabla de abajo.

Decisión (suerte en puntos): la suerte se mide en puntos. Los puntos de un jugador son los del atributo Suerte (4.2) más la suma de los modificadores de Suerte de las piezas equipadas (5.3, de 1 a 3 puntos cada uno). Cada punto multiplica por 1,03 el peso de la rareza alta. `datos.js` trataba la suerte como porcentaje (0 a 100 %) y usaba otra fórmula de subida. Ahora `abrirCofre` y `generarPieza` reciben puntos, validados de 0 a 100. `bonoDeAtributos` sigue dando el bono de Suerte en % (3 por punto) para la hoja del personaje. La función `probabilidadSubidaRareza(tipo, zona, suerte)` conserva su nombre, que usan las pruebas. Devuelve la probabilidad de rareza alta, que es lo que muestra la tabla de esta sección.

Probabilidad de rareza alta (raro, épico o legendario):

| Cofre y zona | Suerte 0 | Suerte 10 |
|---|---:|---:|
| Común Z4 | 35,0 % | 41,2 % |
| Raro Z1 | 20,0 % | 24,5 % |
| Raro Z4 | 60,0 % | 66,1 % |
| De jefe Z1 | 40,0 % | 46,4 % |
| De jefe Z4 | 85,0 % | 88,0 % |

## 9 Personalizacion

### 9.1 Opciones

| Parte | Opciones |
|---|---|
| Traje | 8 colores preset: ceniza, arena, óxido, cobalto, musgo, cristal, carmesí y ámbar. Tono de 0 a 345 en pasos de 15. Brillo de −20 a +20 en pasos de 5 |
| Visor | 5 colores: ámbar, cian, carmesí, violeta y blanco |
| Casco | 4 estilos |
| Capa | Color (8 preset) y activa o inactiva |
| Emblema | 8 iconos |
| Patrón del traje | 3: liso, rayas y celdas |
| Nombre de viajero | Máximo 12 caracteres: letras (con tildes y ñ), números y espacios. Se recortan los espacios de los extremos y se colapsan los dobles |

Decisión (personalización): `datos.js` se alineó con esta sección.

- Colores del traje: las claves son ASCII (`oxido`, `carmesi`, `ambar`). El código tenía `bronce`, `acero` y `grafito` en lugar de `cobalto`, `cristal` y `ambar`. Los nuevos valores son `cobalto` #2f5f8f, `cristal` #9fc9d8 y `ambar` #c98a1b.
- Visor: `carmesi` (#e0403a) y `blanco` (#f2efe9) reemplazan a `rojo` y `verde`.
- Patrón del traje: `celdas`, como en el documento. El código decía `placas`.
- Tono de 0 a 345 en pasos de 15 y brillo de -20 a +20 en pasos de 5. Valor por defecto: tono 0 y brillo 0. El código tenía brillo 50, fuera de rango.
- Nombre: se normaliza a NFC, se recortan los espacios de los extremos y se colapsan los dobles, y después se valida (1 a 12 caracteres). Así «  Ana   Lu » se guarda como «Ana Lu». Los dígitos son los de Unicode (`\p{Nd}`).

La personalización es solo visual. No cambia atributos ni estadísticas.

### 9.2 Persistencia

- No tiene clave propia: no hay escritura ni lectura de `ceniza.personaje.v1`. La personalización va dentro de la partida de la aventura, en `ceniza.aventura.v1` (campo `personaje`, con `v: 1`).
- Decisión: el objeto guardado tiene la misma forma que el JSON del código de exportación (9.3), con `capa.on` y `patron` en la raíz. La validación rechaza cualquier `v` distinto de 1.
- Se guarda en la partida tras cada cambio del panel de personaje, en la fogata, y se restaura al reanudar. Una partida ganada no se reanuda: la siguiente empieza con el mismo personaje. Si la partida guardada no es válida, la aventura empieza una partida nueva con el personaje por defecto, sin aviso en pantalla. Decisión (P1-#42): antes de que nada la sobrescriba, el texto no válido se copia a `ceniza.aventura.v1.respaldo` (si esa clave no existe o es distinta) y se deja un aviso en la consola; REINICIAR PROGRESO borra también el respaldo.
- Todas las lecturas y escrituras van dentro de `try/catch`. Si el almacenamiento no está disponible, el juego sigue, pero la personalización no persiste.

### 9.3 Formato de exportación

La cadena de exportación tiene esta forma:

```
CENIZA1.<base64 del JSON en UTF-8>.<checksum>
```

- `checksum` son 8 dígitos hexadecimales: FNV-1a de 32 bits sobre la parte base64.
- El JSON tiene estas claves: `v`, `traje` (con `color`, `tono` y `brillo`), `visor`, `casco`, `capa` (con `color` y `on`), `emblema`, `patron` y `nombre`.
- Al importar se valida el prefijo, el checksum, la base64, el JSON, los rangos, los tipos y la longitud del nombre. Si algo falla, no cambia nada y se muestra el motivo.

Decisión (formato): `datos.js` se alineó con esta sección.

- Separador: punto, como `CENIZA1.<base64>.<checksum>`. El código tenía guiones. El base64 no usa puntos.
- Checksum: FNV-1a de 32 bits sobre la parte base64, no sobre el JSON. Así la suma se comprueba antes de decodificar.
- El JSON va en UTF-8. Las tildes y la ñ se codifican como bytes UTF-8, no como escapes `\u`.
- Claves del JSON, en este orden: `v` (1), `traje` (`color`, `tono`, `brillo`), `visor`, `casco`, `capa` (`color`, `on`), `emblema`, `patron` (en la raíz, no dentro de `traje`) y `nombre`. Se usa `on`, no `activa`.
- Orden de validación al importar: prefijo, checksum, base64, UTF-8, JSON, `v`, rangos y tipos, y longitud del nombre.

## 10 Guardado, muerte y reinicio

### 10.1 Guardado

Encender una fogata hace cuatro cosas: consolida los núcleos, guarda el progreso, restaura el HP al máximo y abre la forja y el respec.

Se guarda:

- Zona, sala y fogata activa.
- Cofres abiertos, jefes derrotados y secretos encontrados.
- Equipo, forja y atributos.
- Nivel, XP, núcleos y chatarra.

- Consumibles (6.4), la fase actual (2D, 3D o victoria) y, desde el 2026-12-01: `colosoVencido` (rastro de la victoria), `sector3d` (último sector 3D alcanzado: S1, S2, S3 o COLOSO), `sectores3d` (sectores 3D que ya dieron su XP), `tiempoJugado` (segundos de simulación 2D más todos los intentos 3D) y `bajas3d` (bajas por arma de todos los intentos 3D, para el resumen de la victoria).

Decisión (guardado automático, DEC-8): la fogata sigue siendo el guardado manual (la sala de reaparición es la última fogata), y además se guarda solo al vencer a un jefe, al pasar a la fase 3D y en cada cambio de sector 3D. Una partida guardada en la fase 3D se reabre en 2D en la última fogata, con un aviso fijo que dice que sigue en la fase 3D y que «Volver a la fase 3D» está en la fogata y en la pausa.

La victoria se guarda al caer el Coloso, antes de los 4,5 s de su caída; mientras no se ofrecen el resumen y el registro queda la marca `ceniza.aventura.v1.registroPendiente`. Si la página se recarga en ese hueco, AVENTURA reabre esa partida ganada para mostrar el cuadro «final» (si no se vio), el resumen y el registro; después, como siempre, una partida ganada no se reanuda.

Decisión (victoria al cargar y punto de control, DEC-3): un guardado en fase «victoria» solo vale si `colosoVencido` es verdadero; si no, se normaliza a la fase 3D (una victoria guardada antes de este cambio vuelve a la 3D; como no trae `sector3d`, su último sector alcanzado es el Coloso: reentra en COLOSO con S1, S2, S3 y COLOSO en `sectores3d`, sin repetirlos ni volver a cobrar su XP —tampoco la del Coloso—, que el código anterior ya abonó). Al volver a la fase 3D se empieza en `sector3d` con las armas de los sectores anteriores. La XP de un sector 3D se cobra una sola vez, al superarlo; caer o salir a medias no da la XP pendiente de ese sector.

Claves reales: `ceniza.aventura.v1` guarda la partida de la aventura, con lo anterior y además el personaje (9.2) y la historia vista; `ceniza.aventura.v1.respaldo`, la copia de un guardado no válido (9.2). `ceniza-prog` guarda el progreso de la arena (núcleos, mejoras y partidas). La propuesta de dos claves (`ceniza.progreso.v1` y `ceniza.run.v1`) no se implementó.

### 10.2 Muerte

- Al morir, el viajero vuelve a la última fogata con el HP al máximo.
- Los núcleos se consolidan al cruzar una puerta, al encender una fogata y al pasar a la fase 3D (también los del cofre del jefe X, que se abre solo). Los núcleos de la sala actual que no se han consolidado se pierden.
- La chatarra no se pierde al morir.
- Los cofres abiertos quedan abiertos. Los jefes derrotados quedan derrotados. Los enemigos de las salas reaparecen.
- La muerte cuenta en las estadísticas de la partida.

### 10.3 Reinicio

- REINICIAR PROGRESO borra el progreso de la arena (`ceniza-prog`) y la partida de la aventura (`ceniza.aventura.v1`, con el personaje, el equipo, los cofres y la historia, y su respaldo `ceniza.aventura.v1.respaldo`).
- Es una doble pulsación. La primera muestra el aviso "¿Seguro?" durante 3 s y la segunda borra. Es el mismo mecanismo que ya existe en el menú principal.
- Antes de borrar se muestra un aviso para exportar la personalización. El aviso no bloquea el reinicio. Implementado (P1-#44): si hay una partida de la aventura guardada, la primera pulsación del título dice «¿Seguro? Otra vez borra núcleos, mejoras, aventura y personaje. Antes: fogata → EXPORTAR» (el código del viajero se exporta en el panel de personaje de la fogata); sin partida guardada, el aviso de siempre.

## 11 Fase 3D

### 11.1 Sectores

| Sector | Escenario | Enemigos | Oleadas | Arma entregada | Tiempo (min) |
|---|---|---|---|---|---:|
| S1 Pasillo de hielo | Pasillo lineal de 3 tramos | Dron explorador, dron de asalto | 3 oleadas: 4 exploradores; 4 exploradores y 2 de asalto; 6 de asalto y 2 exploradores | Rifle | 0,5 |
| S2 Taller de drones | 3 tramos con 2 torretas | Explorador, asalto, torreta | 3 oleadas y 2 torretas | Escopeta | 0,5 |
| S3 Cabina del coloso | Cabina estrecha de 2 tramos | Guardián de cabina (élite), asalto | 2 oleadas de élite: 1 élite y 3 de asalto; 2 élites y 4 de asalto | Plasma | 0,6 |

Los tiempos son los medidos de 3.2 (bot humano, mediana). La composición de S1-O3 es ahora 4 de asalto y 2 exploradores (G2, para que el novato pueda pasar S1).

Entrada a cada sector: S1 se abre al derrotar al jefe X. S2 se abre al terminar las oleadas de S1. S3 se abre al terminar S2. El Coloso final se abre al terminar S3. Una oleada termina cuando todos sus enemigos mueren.

### 11.2 Enemigos

| Enemigo | PV | Ataque | XP |
|---|---:|---|---:|
| Dron explorador | 36 | Disparo de 8 cada 2,5 s | 5 |
| Dron de asalto | 90 | Embestida de 15 (4,0 m/s, con 0,35 s de preparación) | 5 |
| Torreta | 150 | Ráfaga de 3 de 10 cada 2 s, fija | 10 |
| Guardián de cabina (élite) | 400, más escudo de 150 que absorbe primero | Golpe de 25 (0,35 s de preparación) y carga (0,6 s de preparación) | 10 |

### 11.3 Coloso final en 3 fases

| Fase | Duración medida (min) | Objetivo anterior (min) | PV | Patrón | Ventana de daño |
|---|---:|---:|---:|---|---|
| 1 Ojo expuesto | 2,6 | 3 | 6.000 | Barrido de 3 disparos y cañón de pulso (aviso de 1,5 s) | Tras cada ráfaga |
| 2 Brazos | 1,8 | 3,5 | 7.000 | Brazos que cubren el ojo, misiles guiados cada 3 s y un barrido cada 6 s | Al romper cada brazo; el ojo hace ×2 con la ventana abierta |
| 3 Núcleo | 1,6 | 3,5 | 7.000 | Velocidad ×1,25 y ataques combinados (ciclo de 3,0 s) | Núcleo expuesto todo el tiempo |

Duraciones medidas: medianas del bot humano de 3.2 (154,6, 109,6 y 94,0 s; 6,0 minutos en total).

Calibración de los PV con la referencia del plasma: `PV = DPS_ref * uptime * t_combate`.

- DPS de referencia: 75,0 (plasma directo).
- Uptime supuesto: 0,5 (decisión D7).
- DPS efectivo: 37,5.
- Fase 1: 6.000 / 37,5 = 160 s, es decir 2,7 min de combate dentro de 3 min.
- Fase 2: 7.000 / 37,5 = 187 s, es decir 3,1 min dentro de 3,5 min.
- Fase 3: 7.000 / 37,5 = 187 s, es decir 3,1 min dentro de 3,5 min.
- Total: 533 s, es decir 8,9 min de combate dentro de 10 min.
- Medido (3.2): unos 6 minutos. Las fases 2 y 3 tienen exposición 1, no 0,5, y el rifle hace 90 de DPS frente a los 75 de referencia (COL-03). No se suben los PV: las fases duran más de 60 s con el bot humano (G2-08).

El Coloso final da 1.000 XP.

### 11.4 Reglas de la fase 3D (corrección del 2026-12-01)

Medidas con los bots de la auditoría (30 a 120 semillas): el bot humano gana la partida completa el 60-69 % de las veces, S3 no es trivial (70-80 % de supervivencia, unos 95-105 de daño recibido) y el novato pasa S1 el 83-85 % de las veces y S2 el 13-17 %.

- Munición (D10, ARM-01, ARM-09): la recarga es automática al vaciar el cargador; R y el botón RECARGAR la adelantan. La caja de munición llena al instante los cargadores de todas las armas y termina la recarga en curso. La cadencia va por arma (cambiar de arma no hereda la espera de la otra) y no se pierden fotogramas entre disparos.
- Correa (ARM-06, EN-01): asaltos y élites persiguen al viajero hasta la línea de entrada de su tramo y un metro más allá; los exploradores y torretas se quedan en su zona.
- Puerta trasera (FL-03): mientras dura una oleada, el viajero no puede retroceder más de un metro tras la línea de entrada del tramo y la puerta anterior se cierra; se reabre al terminar la oleada.
- Preparación (EN-03, EN-04): asaltos y élites se detienen 0,35 s antes de golpear (si el viajero se aparta, fallan) y el élite 0,6 s antes de cargar; tras la carga espera 1,2 s. Como mucho 3 enemigos cuerpo a cuerpo se preparan o golpean a la vez. Al aparecer, los enemigos pasan 0,8 s inactivos en la mitad lejana de su zona.
- Plasma (DEC-1, ARM-07, ARM-08): explota también al tocar el suelo y al agotar su alcance. Su área solo daña partes activas del Coloso y como máximo 2 partes por explosión (contando el impacto directo). La ventana del ojo cuenta en el momento del disparo. Datos de la decisión: BAL-07 (auditoría de mecánicas), con puntería perfecta el plasma solo era el arma óptima en la fase 2 gracias al área sobre los dos brazos (74,0 s frente a 99,9 del rifle); se mantiene el área (la del segundo brazo) y se quita la que alcanzaba además al ojo y al cuerpo.
- Debilidades (ARM-05): plasma ×2 contra el escudo del élite y escopeta ×1,5 contra las torretas.
- Coloso: en la fase 2 lanza misiles guiados cada 3 s (viven 6 s, más que lo que tarda en cruzarse la arena) y un barrido cada 6 s; el barrido apunta con un adelanto parcial. Romper un brazo resta el 75 % de su daño del total de la fase. Al cambiar de fase se borran las balas y los avisos en curso. Las columnas de la arena no paran balas (serían un refugio total); las del pasillo sí.
- Botiquines: no se recogen con la vida llena. En la arena sale uno en (±8; 4) que, al recogerlo, vuelve a salir al otro lado 60 s después (FL-05).
- Doble KO: si el Coloso cae en el mismo paso que el viajero, gana el viajero (con cualquier arma).

## 12 Registro y victoria

- El botón **Registrar en mi perfil** ya existe. Aparece 0,9 s después de terminar la partida, en dos casos: en la arena, al terminar la partida (siempre como caída, porque la arena no tiene victoria); y en la aventura, solo al derrotar al Coloso final. Morir en la aventura no termina la partida: el viajero vuelve a la última fogata y no se registra nada. Es un enlace nativo que abre un formulario de issue prellenado en GitHub. No registra nada por sí solo y no toca issues reales.
- Título del issue: `ceniza: victoria` o `ceniza: caída`. El flujo de GitHub (`scripts/games.mjs`, `CENIZA_TITLE_RE`) acepta ambas grafías.
- Cuerpo: `ceniza-stats: {...}` con `arma`, `jefes`, `nivel`, `victoria`, `puntos` y `segundos`.
- Propuesta de ampliación del cuerpo: fase alcanzada (2D o 3D), zona o sector, muertes y versión de guardado (`v1`).
- La victoria (`victoria: true`) solo se activa al derrotar al Coloso final, desde la aventura. La arena siempre envía `victoria: false`.
- Esta fase no cambia el flujo de GitHub.
- Decisión (salida tras la victoria, DEC-6 y DEC-11): al vencer al Coloso, la fase 3D sigue en pantalla unos 4,5 s para que se vea su caída; después sale el cuadro «final» de la historia y una pantalla de resumen (tiempo jugado, bajas en 2D y 3D, arma favorita de cada fase, XP y nivel) con el enlace de registro, un botón **Epílogo** y otro **Volver al título**. Al caer en la 3D, el panel «Has caído» también se ve 4,5 s antes de volver a la fogata (su XP es la de todo el intento; el panel avisa de que la del sector a medias se pierde); en la pausa 2D, «Volver a la fase 3D» retoma desde el último sector alcanzado.

## 13 Criterios de aceptacion medibles

| ID | Criterio | Cómo se mide | Umbral |
|---|---|---|---|
| CA-01 | Tiempo de referencia de la tabla | Suma de la sección 3 (2D 82 de referencia + 3D 7,6 medidos) | ≥ 120 min. **No se cumple**: 89,6 min (2026-12-01; ver 3.3) |
| CA-02 | Tiempo medido de la ruta de referencia | 3 repeticiones con `CENIZA_TEST.avanzar(s)` (con `?prueba=1`), pasos de 1/60 s; en 3D, con los bots de la auditoría | ≥ 120 min; cada zona o sector dentro de ±10 % de su tabla (en 3D, la tabla medida de 3.2) |
| CA-03 | El arco nunca supera el 95 % de la hoja | DPS del arco contra la hoja, para m = 0 a 3, a 60 Hz y 120 Hz | ≤ 95 % en todos los casos (valores de 7.3 y 7.5) |
| CA-04 | Multidisparo con cooldown de tope | Cooldown aplicado de la ráfaga por maestría | 0,165 / 0,285 / 0,421 / 0,426 (DEC-4); daño base de flecha = 9 |
| CA-05 | Personalización persistente | Cambiar 8 campos, recargar la página, exportar e importar | 100 % iguales; un checksum alterado se rechaza sin cambios |
| CA-06 | Nombre de viajero | Probar 12, 13 caracteres y caracteres no permitidos | Acepta hasta 12 y rechaza el resto |
| CA-07 | Umbrales de XP | Comparar con la tabla de 4.1 | Exacto para n = 2 a 30 (121 a 9.235) |
| CA-08 | Costos de forja | Comparar con la tabla de 5.5 | 5, 14, 26, 40, 56; total 141 por pieza |
| CA-09 | Respec | Intentar con menos de 200 núcleos y con 200 | Solo se ejecuta con 200 o más; devuelve todos los puntos |
| CA-10 | 3D solo tras el jefe X | Intentar entrar a S1, S2, S3 o al Coloso sin derrotar al jefe X, incluso por URL directa | Bloqueado; tras derrotar al jefe X, S1 accesible |
| CA-11 | Muerte | Morir en una sala con núcleos sin consolidar, con cofres abiertos y con jefes derrotados | Vuelve a la última fogata; pierde solo los núcleos no consolidados; lo demás persiste |
| CA-12 | Reinicio | Doble pulsación en REINICIAR PROGRESO y recarga | Primera pulsación avisa; la segunda en 3 s borra todo lo indicado |
| CA-13 | Victoria | Derrotar a cada jefe y a los sectores con finales distintos | Victoria solo tras el Coloso final |
| CA-14 | Sin red | Cargar y jugar sin conexión y revisar peticiones a otros orígenes | 0 peticiones; three.js carga desde `docs/ceniza/vendor/` |
| CA-15 | Controles | Probar teclado y táctil; pausar con Escape y P | Ambos funcionan; la pausa se activa en ambos casos |
| CA-16 | Diseño en móvil | Revisar a 390 px de ancho | Margen lateral de 16 px y sin scroll horizontal |

Decisiones pendientes del dueño:

- **D1 (XP).** La curva se leyó como total acumulado. La lectura incremental daría 111.178 XP hasta el nivel 30, inalcanzable con las fuentes de XP de 4.1. Si se quiere la incremental, la constante tendría que bajar a unos 7,2 para tener 20.000 XP acumulados.
- **D2 (armadura).** Tope propuesto de 60 % de reducción.
- **D3 (atributos).** Sin tope por atributo en esta fase.
- **D4 (HP).** Base de 100 HP y paso de vidas a HP.
- **D5 (onda).** La onda de la hoja cuenta en el DPS de referencia. Sin ella, el tope cambia como se indica en 7.4.
- **D6 (cuantización).** El tope se mantiene a 60 y 120 Hz. Si el código cambia cómo se descuentan los cooldowns, hay que repetir la verificación de 7.5.
- **D7 (uptime del coloso).** Se supuso 0,5 para calibrar los PV del Coloso final. Medido: en las fases 2 y 3 es 1 (11.3).
- **D8 (forja).** Cerrada: el efecto es `1 + 0,10 * nivel` sobre todos los modificadores de la pieza (5.5).
- **D9 (maestría de arma, propuesta).** El diseño no fija de dónde sale la maestría. Propuesta: `maestría = min(3, floor(usos / 30))`, donde `usos` cuenta los enemigos comunes o élite vencidos con esa arma 2D. Código: `maestriaDe` en `docs/ceniza/aventura-nucleo.js`.
- **D10 (munición 3D).** La reserva no se agota: el cargador se recarga solo al vaciarse, con el tiempo de recarga de cada arma; R y RECARGAR lo adelantan (11.4). Código: shooter3d.js.
- **D11 (secretos, propuesta).** El diseño no fija cantidades ni tipo de recompensa de los secretos. Propuesta: pieza común de la zona, o 20 a 40 núcleos, o 10 a 20 chatarra, según el secreto. Código: `recogerSecreto` en `docs/ceniza/aventura-nucleo.js`.
- **D12 (historia).** Texto de docs/ceniza-historia.md. Cuadros de diálogo en la aventura; la historia se guarda con las claves de historia en la partida.
- **D13 (curación 3D).** El viajero recupera la vida completa al entrar a S1, S2 y S3 y al cambiar de fase en el Coloso final; **la arena no cura al entrar** (recomendación P1-#127, DEC-10). Como cada vuelta a la fase 3D empieza con la vida llena, reentrar en el Coloso desde su punto de control (10.1) también empieza con la vida llena. Dentro de la arena, la curación es el botiquín que reaparece (11.4). Código: shooter3d.js (`montarSector` y el cambio de fase).
