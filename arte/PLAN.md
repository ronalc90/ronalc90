# CENIZA 3D · Versión magnífica · plan de las tandas 3 a 5

Reconstruido tras perder el documento original (wow.md / decisiones.md). Base de lógica: 9eb8fd1.

## Reglas que no se negocian
- La lógica de juego no cambia: vista() y estado() deben coincidir con la base (9eb8fd1) en todos los sectores,
  con semillas nuevas, calidades alta, baja y movimiento reducido. Cero diferencias.
- rng() solo en la lógica. Los efectos visuales usan generadores propios. Nada de Date.now, performance.now ni Math.random en lo visual.
- Suite de node 380/380; e2e shooter3d 29/29, aventura-guardado 36/36, pantallas 90/90.
- shooter3d.js ≤ 9000 líneas. Sin dependencias nuevas. Sin tocar el CSS de la página.
- Calidad baja y móvil no pueden empeorar el coste de forma visible frente a la tanda anterior.

## Tanda 3 · Combate con partículas y sonido
- Efectos de combate en el motor de efectos (crearFx): disparo, trazador, impactos, explosiones, muertes,
  balas, telégrafos, recogidas, llegadas, casquillos, calcas en el suelo, luces de post y ondas de choque.
- Marcas en el DOM: impacto, daño, aviso de pulso y cono de escopeta.
- Sonido con WebAudio: disparos por arma, impactos, muertes, avisos. Sin audio cuando no hay permiso o está en silencio.
- Los efectos de combate no se dibujan sobre la máscara de rayos ni dan bloom a las recompensas.

## Tanda 4 · Animación de enemigos y del Coloso
- Enemigos despiezados con pivote; poses por tic; entrada por compuerta y bajada; carga del élite.
- Coloso: respiración, bocas, escotillas, aro, intro, rearme, brazo roto, apertura de la visera en F3, victoria.
- La animación es visual: no cambia la posición ni el daño que devuelve vista()/estado().

## Tanda 5 · Acabado
- Pulido de calidad alta sin subir el coste en baja.
- Lectura de enemigos y de disparos en pantallas pequeñas; movimiento reducido respetado en todo lo nuevo.
- Revisión final de capturas en las tres resoluciones y en DSF 2.

## Proceso por tanda
1. Construir (un agente). Commit en arte/magnifica. Push de respaldo.
2. Hasta 5 rondas de revisión: arte, sensación, legibilidad, código y lógica, jugador, rendimiento y juez.
3. Corregir lo que el juez marque como alto o bloqueante. Medios y bajos, los que quepan.
4. Tanda aprobada: verificación completa (suite, e2e, paridad) y, si el dueño lo pide, publicar en main.
5. Si tras 5 rondas no aprueba, un juez decide si se conserva o se revierte.

## Cierre de la tanda 3 (sin aprobación unánime)

Decisión del dueño: cerrar la tanda 3 tal como está en `75602ca`, sin publicarla en main. Esta rama queda como respaldo.

Pendiente conocido, sin resolver:
- Alto (legibilidad, WCAG 2.3.1): el borde de daño queda fuera del control global de destellos; tiro y golpe pueden superar 3 destellos por segundo. Estimado por cálculo, no medido.
- Medio (código): divergencia de pintado en el fotograma 250 sin resolver; sin pintado, 0 diferencias en 864.000 fotogramas.
- Medio (legibilidad): el panel del aviso de pulso al 72 % tapa parte del suelo; sin captura propia.
- Bajo: audio sin desbloquear con el clic de inicio; contexto de audio reanudado con el sonido silenciado; remate de victoria con reloj de rAF; el mensaje del commit dice 8684 líneas y son 8686.
- Regla de coste en calidad baja y móvil: sin medir.

Tandas 4 y 5: no empezadas.
