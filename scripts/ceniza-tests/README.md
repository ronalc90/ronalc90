# Pruebas de CENIZA

Todas se ejecutan desde la raíz del repositorio. No hace falta `npm install` para la suite de node.

## Suite de node

```sh
node --test scripts/ceniza-tests/*.mjs scripts/games.test.mjs
```

También con `npm test`. El glob hace falta: en Node 22, `node --test` con un directorio no encuentra los archivos `.mjs`.
La CI (`.github/workflows/ceniza-tests.yml`, trabajo `test`) ejecuta este mismo comando en cada push y pull request.

| Archivo | Qué prueba |
|---|---|
| `datos.test.mjs` | Tablas y fórmulas de `docs/ceniza/datos.js`: armas, XP, maestría, rarezas, cadencias (CA-03), que ninguna arma comprada pase del 95 % de la hoja (DEC-4), y los tiempos (G6-06): 2D 82 de referencia, 3D 7,6 medidos, total 89,6, por debajo de los 120 de CA-01. |
| `mundo.test.mjs` | Salas, puertas, enemigos y fogatas de `docs/ceniza/mundo.js`, y el alcance de cada plataforma con enemigo, cofre o secreto con la física real de la aventura (`FISICA` de `aventura-ui.js`) y 5 px de margen. |
| `aventura-nucleo.test.mjs` | Reglas de la partida: guardado, validación, fogatas, compras, victoria (CA-13) con su rastro `colosoVencido`, punto de control 3D (`sector3d`, `sectores3d`), `tiempoJugado`, cofres de jefe, consumibles y la convención `{ ok, partida, error }` con el viajero muerto (P1-#13). |
| `aventura-ui.smoke.mjs` | Interfaz 2D con un DOM simulado: teclas, HUD, fogata, secretos, pausa, y una prueba por cada arreglo de G4 (punto de control y XP de la 3D, autoguardados, tiempo jugado, búfer y coyote, doble KO, cofre de jefe, E en la fogata, ondas del martillo, Forjador, caída del martillo, invulnerabilidad al entrar, tirada por cofre, pausa pendiente, Q y R) y de G5 (fogata dibujada con un contexto espía: llama en tres capas, chispas sin `Math.random` y apagada sin llama; teclas por `e.code`; los 4,5 s de la caída y de la victoria 3D con el reloj del bucle 2D; «Volver a la fase 3D» en la pausa; resumen de la victoria con epílogo y vuelta al título; aviso de nivel y puntos libres; contadores y botones de consumibles), y de G6 (`CENIZA_TEST` solo con el parámetro `prueba` igual a «1»: `?noprueba=10`, `?prueba=10` y `#prueba=1` no lo activan, con y sin `URLSearchParams`; el viajero invulnerable se dibuja con el tiempo congelado, sin quedarse oculto en el cuadro del despertar). Los escenarios difíciles de alcanzar jugando se preparan con `CENIZA_TEST.preparar` (solo con `?prueba=1`). |
| `personaje-ui.smoke.mjs` | Panel de personaje, equipo y forja. |
| `historia.test.mjs` | Textos de `docs/ceniza/historia.js` y su carga en `docs/index.html`. |
| `pagina-textos.test.mjs` | Nombres de la página: «ÁRBOL DE HABILIDADES» en todas partes y el jefe del arcade «TITÁN DE ÓXIDO» (decisión 10); `window.__ceniza` solo se crea con `?prueba=1` y ningún archivo de `docs/` decide el modo de prueba con `includes("prueba=1")` (G6-01). |
| `shooter3d.smoke.mjs` | Fase 3D sin navegador, incluido el bot del Coloso (fases, D13, victoria y caída), y una prueba por cada regla o exploit corregido (G1-01 a G1-20) y por cada cambio de balance (G2: barrido de la fase 2 y su adelanto, debilidades, turnos de cuerpo a cuerpo, torretas de S2, palancas del Coloso, botiquín de la arena y el refugio tras la línea), y de pantalla, controles y HUD (G3-01 a G3-14: la cámara mide la raíz, FOV Hor+, Espacio solo salta, fuentes de disparo, bloqueo del puntero rechazado, táctil, pausa, mira de la escopeta, barra del Coloso y cola de mensajes), las bajas por arma del resumen (G5-07), los minutos medidos de cada sector (G6-06) y el modo de prueba con el parámetro exacto (G6-01). Las que necesitan un escenario exacto cargan una copia en memoria con `control.__ev` (eval dentro de `start()`); el juego publicado no tiene ese gancho. |
| `calidad-auto.test.mjs` | Calidad automática de la fase 3D (D4, D16): `escalonCalidad` y `ventanaCalidad` extraídas del texto de `shooter3d.js` y probadas con fotogramas simulados. Los intervalos de 200 ms o más cuentan; con fotogramas de 400, 1000 y 2000 ms la alta baja a «baja» en caliente en la primera ventana; con 50 ms, escalón 1 al montar el sector; con 16,7 ms se queda. |
| `registro-contrato.test.mjs` | Contrato entre el juego y `scripts/games.mjs` para registrar partidas; `avAlGanar` registra el tiempo jugado acumulado. |
| `../games.test.mjs` | Bot de partidas del perfil (`scripts/games.mjs`) y su lista de armas. |

## Pruebas de navegador

Necesitan Playwright y Chromium. No entran en la suite de node; la CI las ejecuta en su propio trabajo (`navegador`).

```sh
node scripts/ceniza-e2e/shooter3d.browser.mjs        # npm run e2e
node scripts/ceniza-e2e/aventura-guardado.browser.mjs # npm run e2e:aventura
node scripts/ceniza-e2e/pantallas.browser.mjs         # npm run e2e:pantallas
npm run e2e:todo                                      # las tres seguidas (para en la primera que falle)
```

En la CI, el trabajo `navegador` de `.github/workflows/ceniza-tests.yml` (Node 22) instala Playwright 1.63.0 con
`npm install`, descarga Chromium con `npx playwright install --with-deps chromium` (solo allí; en local se usa el
Chromium que ya haya) y ejecuta las tres con los mismos comandos de arriba. Cada una sirve `docs/` en un puerto libre.

- `shooter3d.browser.mjs`: WebGL, pausa, teclado y un recorrido completo de S1 a la victoria sobre el Coloso (con los
  bonos del viajero equipado: valida el camino, no la dificultad) y el Coloso aislado sin bonos.
  Algunas comprobaciones miden tiempo real y pueden fallar si la máquina está muy cargada.
- `aventura-guardado.browser.mjs`: guardar, leer y borrar `ceniza.aventura.v1`, guardados corruptos, la regla de
  que una partida ganada no se reanuda, que una «victoria» sin `colosoVencido` vuelve a la fase 3D (en su punto de
  control; una victoria del formato viejo, sin `sector3d`, en el Coloso con S1-S3 superados) y que un guardado
  no válido se copia a `ceniza.aventura.v1.respaldo` (que REINICIAR PROGRESO también borra).
- `pantallas.browser.mjs`: entra en la fase 3D desde la aventura (`index.html?prueba=1`) a 1280x720, 390x844 y
  844x390 (móviles táctiles) y comprueba que el lienzo ocupa la ventana sin aplastarse (búfer = CSS x densidad), el FOV
  Hor+ en vertical, que la capa táctil solo sale en los móviles y no tapa la mira, y que sigue los cambios de tamaño.
  En la 2D (también a 667x375): en horizontal los botones táctiles de la aventura caben sin desplazar y se ve ≥ 90 %
  del lienzo; en vertical siguen debajo de la escena; el HUD de la aventura y el de la arena (también con la pausa
  compacta, `__ceniza.hudFuentePx`) no bajan de 12 px CSS; a 390 px la arena deja 16 px a cada lado; los botones del
  título miden ≥ 44 px (`__ceniza.zonasTitulo()`); y en la arena, perder el foco con D mantenida no deja al viajero
  andando al reanudar. Los paneles de la aventura (con un `Ceniza3D` falso para llegar a la victoria): a 1280x720,
  390x844 y 844x390, la pausa y el resumen de la victoria se ven enteros con sus botones, la fogata empieza dentro de
  la ventana con «Descansar» visible, y al cerrar la pausa o la fogata `#aventura` vuelve a su desplazamiento. Por
  último, el modo de prueba (G6-01): `window.__ceniza` y `CENIZA_TEST` existen con
  `?sector=S1&prueba=1` y no existen sin parámetros, con `?noprueba=10`, con `?prueba=10` ni con `?x=1#prueba=1`.
  `CENIZA_PUERTO` fija el puerto del servidor local (por defecto, uno libre).

Para usar otro Chromium, define `CENIZA_CHROMIUM` con su ruta.

## Modo de prueba en el juego

Solo con el parámetro `prueba` igual a «1» en la URL (`?prueba=1`, también junto a otros parámetros; se lee con
`URLSearchParams`, así que `?noprueba=10` o `?prueba=10` no cuentan):

- `CENIZA_TEST.avanzar(s)` avanza la aventura 2D; `CENIZA_TEST.preparar(datos)` prepara escenarios de prueba.
- `control.step(n)` de `Ceniza3D.start` avanza la fase 3D (1 fotograma = 1/60 s).
- `window.__ceniza.step(n)` avanza la arena; además da `mode`, `S`, `P`, `go`, `give`, `boss`, `die`,
  `hudFuentePx` y `zonasTitulo()`. Sin `?prueba=1`, `window.__ceniza` no existe (DEC-7).
