# Pruebas de CENIZA

Todas se ejecutan desde la raíz del repositorio. No hace falta `npm install` para la suite de node.

## Suite de node

```sh
node --test scripts/ceniza-tests/*.mjs scripts/games.test.mjs
```

También con `npm test`. El glob hace falta: en Node 22, `node --test` con un directorio no encuentra los archivos `.mjs`.
La CI (`.github/workflows/ceniza-tests.yml`) ejecuta este mismo comando en cada push y pull request.

| Archivo | Qué prueba |
|---|---|
| `datos.test.mjs` | Tablas y fórmulas de `docs/ceniza/datos.js`: armas, XP, maestría, rarezas, cadencias (CA-03). |
| `mundo.test.mjs` | Salas, puertas, enemigos y fogatas de `docs/ceniza/mundo.js`. |
| `aventura-nucleo.test.mjs` | Reglas de la partida: guardado, validación, fogatas, compras, victoria (CA-13). |
| `aventura-ui.smoke.mjs` | Interfaz 2D con un DOM simulado: teclas, HUD, fogata, secretos, pausa. |
| `personaje-ui.smoke.mjs` | Panel de personaje, equipo y forja. |
| `historia.test.mjs` | Textos de `docs/ceniza/historia.js` y su carga en `docs/index.html`. |
| `shooter3d.smoke.mjs` | Fase 3D sin navegador, incluido el bot del Coloso (fases, D13, victoria y caída). |
| `registro-contrato.test.mjs` | Contrato entre el juego y `scripts/games.mjs` para registrar partidas. |
| `../games.test.mjs` | Bot de partidas del perfil (`scripts/games.mjs`) y su lista de armas. |

## Pruebas de navegador

Necesitan Playwright y Chromium. No entran en la suite de node ni en la CI.

```sh
node scripts/ceniza-e2e/shooter3d.browser.mjs        # npm run e2e
node scripts/ceniza-e2e/aventura-guardado.browser.mjs # npm run e2e:aventura
```

- `shooter3d.browser.mjs`: WebGL, pausa, teclado y un recorrido completo de S1 a la victoria sobre el Coloso.
  Algunas comprobaciones miden tiempo real y pueden fallar si la máquina está muy cargada.
- `aventura-guardado.browser.mjs`: guardar, leer y borrar `ceniza.aventura.v1`, guardados corruptos y la regla de
  que una partida ganada no se reanuda.

Para usar otro Chromium, define `CENIZA_CHROMIUM` con su ruta.

## Modo de prueba en el juego

Con `?prueba=1` en la URL:

- `CENIZA_TEST.avanzar(s)` avanza la aventura 2D.
- `control.step(n)` de `Ceniza3D.start` avanza la fase 3D (1 fotograma = 1/60 s).

`window.__ceniza.step(n)` avanza la arena. Este gancho no depende de `?prueba=1`: la página lo expone siempre.
