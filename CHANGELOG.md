# Cambios

diademoto (antes motobrief) está en pruebas: versiones `0.X.Y` hasta la 1.0.

- **0.X.0**: algo nuevo que se nota (una función, un cambio de diseño, otra fuente de datos).
- **0.X.Y**: arreglos y ajustes.

Las versiones anteriores a la 0.5.0 se numeraron después, a partir de lo que se publicó cada día.

## 0.55.0 — 2026-12-26

- **La Ronda de Dalt, en tu trayecto**: si pasas por Barcelona, marca en Tu trayecto que vas por ella y por dónde entras y sales. Tráfico te dice dónde hay atasco ahora, a la ida y a la vuelta, con los datos del Ajuntament, y los cortes y las obras de tu trozo.
- La portada dice cómo está para el viaje que te toca: «Atasco en la Ronda, a la vuelta».
- Es el estado de ahora, sin minutos de retraso. Entre Foix y la Carretera d'Esplugues no hay un dato fiable, y lo decimos.
- Los cortes que son solo de noche se dicen así: «Cortada por las noches por obras». Antes salían como unas obras cualquiera.
- Por dónde vas se guarda en tu navegador y, si tienes cuenta, también en ella. Para dar el tráfico, el servidor manda la Ronda entera a todos y no sabe cuál es tu trozo.

## 0.54.0 — 2026-12-26

- **La portada, repasada en el móvil**: tu ciudad y tu cuenta están arriba, con botones que se ven mejor. Ya no sale el aviso «Esto es Barcelona», que tapaba las herramientas.
- El cartel de mañana dice que su temperatura es la máxima: «Mañana, máx. 16°».
- Probadores tiene su fila al final de la lista, y el pie es más discreto.
- Los números ya no se separan de su unidad al cambiar de línea («72 km/h»).
- En iPad, en PC y con el móvil en horizontal, todo sigue igual.

## 0.53.0 — 2026-12-26

- **El botón de arriba a la derecha abre siempre el desplegable de ciudades**. En Ida y vuelta, Qué me pongo y Tráfico te mandaba a «Tu trayecto».
- **La ciudad que eliges vale en toda la web**: si la cambias en Quedadas, Gasolineras, Tráfico, Lluvia y las demás van con ella. Antes, algunas se quedaban con la suya.
- Manda lo último que elijas. Para volver a tu trayecto, «Mi trayecto» está arriba del todo en el mismo desplegable. El botón dice qué manda: tu ciudad o «Mi trayecto».
- Mirar otra ciudad no toca tu trayecto ni tus avisos. En la portada, la fila de Ida y vuelta sigue siendo la tuya.
- En Ida y vuelta, con «Una franja», la respuesta de arriba es la de esa franja y no la de tu trayecto.

## 0.52.0 — 2026-12-26

- **Tu trayecto, repasado.** Los días que marcas cuentan en todas partes y no solo en los avisos: el día que no toca, la portada e Ida y vuelta dicen «Hoy no tienes trayecto», y la lluvia y la ropa son las de tu ciudad.
- «Lo que tardas» llega a 2 horas y media (antes, 1 hora) y, al elegir las ciudades, te proponemos lo que se tarda sin tráfico.
- **Turno de noche**: si vuelves de madrugada, la vuelta es del día siguiente. Antes, los avisos se saltaban la del sábado y avisaban de una el lunes que no existía.
- Los avisos siguen a tu trayecto aunque lo cambies en otro dispositivo con tu cuenta, y al quitarlo puedes desactivarlos.
- Ya no sale Barcelona puesta si no has elegido ciudad, y al guardar ves cómo va tu trayecto.
- Si tu ciudad está en un sitio y tu trayecto en otro, la portada dice de dónde es cada cosa. Y Gasolineras vuelve a tu trayecto cuando lo cambias.
- Corregido lo que decíamos de dónde se guarda: con cuenta, tu trayecto también está en el servidor.

## 0.51.0 — 2026-12-26

- **Tráfico**, herramienta nueva: cortes, accidentes, retenciones, nieve y obras de ahora en tu ida y vuelta, con los avisos de la DGT y, en Cataluña, de Trànsit. Dice por qué carreteras miramos y, si se sabe, si te pilla a la ida o a la vuelta.
- Con tu trayecto puesto, la portada dice lo más importante. Sin trayecto, mira alrededor de tu ciudad.
- Lo que lleva más de un mes (o un día, si es un accidente) sale con su fecha, pero no como si fuera de hoy: algunos avisos se quedan viejos.
- Tu trayecto no sale del navegador: pedimos los avisos de la provincia y él escoge los tuyos.
- No dice minutos de atasco, ni las calles, ni el País Vasco: no hay datos abiertos que sirvan para toda España.

## 0.50.0 — 2026-12-26

- **La carretera ahora**, en Ruta del finde y en cada quedada: cortes, nieve, hielo y obras en la propia ruta, con los avisos de la DGT y, en Cataluña, de Trànsit.
- Si la ruta está cortada o piden cadenas, la respuesta de hoy pasa a «Carretera cortada», aunque haga buen tiempo. Con nieve en la calzada, como mucho «Con pegas». Los demás días solo avisamos: puede abrirse antes.
- Las obras que solo molestan van plegadas. Cuando la DGT da cortes en los dos sentidos por obras, decimos que pueden ser a ratos: sus datos no lo aclaran.
- Que no salga ningún aviso no garantiza que la carretera esté abierta. Si los datos no llegan o son viejos, lo decimos.

## 0.49.0 — 2026-12-24

- **Ruta del finde, en toda España**: 12 rutas nuevas además de las 7 de Cataluña, con su mapa de día y de noche. Picos de Europa, Ribeira Sacra, Urbasa, Pirineo aragonés, Sierra de Guadarrama, Gredos, Albarracín, Ronda y Grazalema, Cazorla, montaña de Alicante, Serra de Tramuntana y Teide.
- Al entrar salen las de la zona más cercana a tu ciudad, y arriba se cambia de zona. En el Teide, con la hora de Canarias.
- **Quedadas** en las 19 rutas, y «Sales de» desde cualquiera de las 157 ciudades. **Gasolineras** también busca en las rutas nuevas.
- Fuera de Cataluña avisamos de las rachas desde 45 km/h (40 en Ronda y Grazalema y en el Teide), como en las ciudades de allí.
- Cuánto acierta la previsión a varios días solo lo hemos medido en Cataluña. Y no sabemos si un puerto está cerrado por nieve: míralo antes de subir.

## 0.48.0 — 2026-12-24

- **Cerca de mí, por carretera**: en Gasolineras, los kilómetros y los minutos son los de verdad y no en línea recta. «La más cercana» es a la que antes llegas: en montaña, la de tu valle y no la del otro lado.
- Solo salen las que están a 30 minutos o menos, si las hay: por barata que sea, más lejos no compensa.
- Sin contar el tráfico, y sin saber hacia dónde vas. Sin cobertura, o si el cálculo falla, vuelve la línea recta y lo decimos.
- **Para medirlo, tu posición va a nuestro servidor** al tocar el botón. Ni la guardamos ni la apuntamos, y no pasa por ningún servicio de mapas ajeno. Lo explicamos en Cómo funciona.

## 0.47.0 — 2026-12-24

- **Gasolineras cerca de mí**: toca el botón y te decimos la más barata y la más cercana abiertas ahora desde donde estás, con cuánto te ahorras yendo a la barata. Funciona en cualquier punto de España, no solo en las 157 ciudades.
- Busca a 10 km y, si hay menos de tres, amplía a 20 y a 30. La distancia es en línea recta y no sabemos hacia dónde vas: míralo en parado.
- **Tu ubicación no sale de tu móvil**: no se guarda ni se manda. Al servidor solo se le piden los precios de las provincias de alrededor. Lo explicamos en Cómo funciona.
- Sin cobertura, con los últimos precios guardados de esas provincias.

## 0.46.0 — 2026-12-24

- **Gasolineras, en toda España**: la más barata abierta ahora cerca de cualquiera de las 157 ciudades, que ahora se eligen con el buscador, y en tu trayecto. Los horarios, con la hora de cada sitio: en Canarias, la de allí.
- **En tu trayecto**: si la salida y la llegada están a 30 km o menos en línea recta, por el camino, como hasta ahora en Barcelona y alrededores (allí, también a más). Si están más lejos, a menos de 5 km de la salida o de la llegada, y cada gasolinera dice de cuál.
- Los precios se piden por provincias: el servidor sabe cuál miras, pero no tu trayecto ni en qué parte buscas. Lo explicamos en Cómo funciona. A cambio, se gastan menos datos.
- Las rutas del finde siguen siendo las de Cataluña.

## 0.45.0 — 2026-12-24

- **Cuánto acierta en cada ciudad**: hemos comparado un año de previsiones con lo que midieron las estaciones de AEMET (y las de Meteocat alrededor de Barcelona) en 138 ciudades. Cada una lo dice en su página, también donde sale peor, y en Cómo funciona está la tabla con todas.
- La lluvia y el frío se avisan bien en casi toda España; en Canarias, la lluvia falla más.
- **Las rachas se avisan antes fuera de Barcelona y alrededores**: desde 45 km/h (fuertes, desde 60) y, donde no llega el modelo más detallado, desde 40 (fuertes, desde 55). Se nos escapaban 4 de cada 10 días con rachas de más de 40 km/h; ahora serían unos 3 de cada 10. A cambio, más avisos se quedarán en nada: 1 de cada 3, en vez de 1 de cada 4.
- En 18 ciudades no hay cerca una estación con datos, y lo decimos.
- Desde ahora comparamos cada hora lo que decimos con lo que mide AEMET en 118 ciudades, como ya hacíamos en Barcelona y alrededores.

## 0.44.0 — 2026-12-24

- **Tu trayecto, en toda España**: la salida y la llegada pueden ser cualquiera de las 157 ciudades, y se eligen con el buscador. Con él van **Ida y vuelta**, Qué me pongo y la portada. Si ya tenías un trayecto, sigue igual.
- Entre la salida y la llegada puede haber **100 km como mucho**, en línea recta: solo miramos el tiempo en las dos puntas, y en un viaje más largo no veríamos la lluvia de en medio.
- **Avisos y resumen del día** (probadores), también en todas y con la hora de cada sitio: en Canarias, a las 8:00 de allí. Fuera de Barcelona y alrededores aún no hemos medido cuánto aciertan, y lo decimos donde se activan.
- **Tu ciudad, arriba en todas las páginas**: se ve cuál es y se cambia desde ahí, sin volver a la portada. En Ida y vuelta y Qué me pongo, si tienes trayecto, lo que sale es tu trayecto y te lleva a cambiarlo.
- Gasolineras sigue en Cataluña: si tu trayecto sale de una de sus ciudades y aún no tenemos el camino, busca cerca de la salida.

## 0.43.1 — 2026-12-24

- Al abrir el selector de ciudad en el móvil, «Cerrar» ya no sale con un recuadro naranja.

## 0.43.0 — 2026-12-24

- **Toda España**: la lluvia, las rachas y el frío hora a hora en **157 ciudades**: todas las capitales de provincia, Ceuta, Melilla y las de más de 50.000 habitantes, cada una con su página. En Canarias, con su hora.
- **Busca tu ciudad** por su nombre o su provincia, o toca **«Usar mi ubicación»**: se compara en tu navegador y no se manda a ningún sitio. Si ya tenías una zona elegida, sigue igual.
- **Un paisaje nuevo** para las demás ciudades. Barcelona y sus alrededores conservan el suyo.
- Qué me pongo también funciona en todas. Ida y vuelta, los avisos y el resumen siguen de momento en Barcelona y alrededores; Gasolineras (que ahora se puede buscar cerca de 27 ciudades), Ruta del finde y Quedadas, en Cataluña.
- Lo que hemos medido, solo lo hemos medido en Barcelona y alrededores. Y al sur y a Canarias no llega el modelo más detallado. Lo contamos en Cómo funciona.

## 0.42.0 — 2026-12-23

- **Avísame de una quedada** (probadores): en cada quedada, un botón para que te llegue una notificación **la víspera a las 20:00** con la previsión de la ruta, **si cambia** la ruta, el día o la hora (con lo que había antes), **si se cancela** o se recupera, y **si empeora el tiempo**. Lo de empeorar, solo cuando la previsión ya es fiable (dos días antes), solo si va a peor y nunca de noche. A quien hace el cambio no le llega el aviso de su propio cambio.
- Se guarda el código de la quedada y a qué dispositivo avisar, y se borra al desactivarlo o al día siguiente de la quedada. Explicado en Cómo funciona.

## 0.41.0 — 2026-12-23

- **Tus quedadas, más claras**: cada una en su tarjeta, con la fecha en un cuadro, la ruta con sus kilómetros, las horas de salida y vuelta, el dibujo de la ruta y **la previsión** («Buen día para salir», «Se puede, con pegas» o «Mejor no salir»), sin tener que entrar.
- Dice cuánto falta («en 2 h», «mañana», «en 3 días»), si es tuya o de tu grupo, y si está **cancelada** o ha **cambiado** desde la última vez que la abriste. Al abrir la lista se pone al día sola.
- Las tuyas se pueden **compartir** desde la propia tarjeta.
- La fila de la portada lleva siempre a Tus quedadas, para ver las demás o crear otra. Y en cada quedada, «Tus quedadas» y «Crear otra» están arriba del todo.

## 0.40.0 — 2026-12-23

- **Quedadas**: elige una ruta del finde, el día y las horas, y comparte el enlace con tu grupo. Cada uno ve la previsión de esa ruta a esas horas, hora a hora, y la de su camino hasta la salida desde su zona.
- Quien la crea la puede **cambiar o cancelar**, y quien abra el enlace verá el cambio, con lo que había antes. Las tuyas salen en la portada y, si tienes cuenta, en todos tus dispositivos.
- Se guardan en el servidor sin nombres ni mensajes, y se borran al día siguiente de la quedada. Más en Cómo funciona.

## 0.39.0 — 2026-12-22

- **Avisos de Mantenimiento** (probadores): una notificación un mes antes, una semana antes y el día que toque cada cosa, a la hora que elijas. Lo que va por kilómetros se calcula con tu ritmo. Hace falta tener cuenta.
- **Avisos de Ida y vuelta** (probadores): elige con cuánto tiempo te llegan, de 15 minutos a 2 horas antes de salir. Y, si quieres, que te avisen también cuando está seco.
- El resumen de la mañana es ahora el **Resumen del día** (probadores): puedes ponerlo a cualquier hora, de 5:00 a 22:00.

## 0.38.0 — 2026-12-22

- **Logo nuevo**: el pollito, con su casco, en el icono de la app, en la pestaña del navegador y en los avisos. Y en Navidad, con gorro en la pestaña.
- Si ya tenías diademoto en la pantalla de inicio del iPhone, quítala y vuelve a añadirla para ver el icono nuevo. Antes, si no tienes cuenta, apunta tus ajustes: al quitarla se borran.

## 0.37.0 — 2026-12-22

- **Cuentas para todos**: si quieres, crea la tuya en «Tu cuenta» (abajo, en todas las páginas) y tendrás tu trayecto, tu zona y tus ajustes iguales en el móvil y en el ordenador. Sin contraseña: con tu cara, tu huella o tu PIN. Y si no quieres cuenta, todo sigue funcionando como siempre.

## 0.36.0 — 2026-12-22

- **Tu cuenta, más difícil de perder** (probadores): añade tu correo si quieres y, si un día te quedas sin móvil y sin el código de recuperación, te mandamos un código para entrar. Solo se usa para eso.
- Correo de contacto: contacto@diademoto.com, en el pie de todas las páginas. Y en «Cómo funciona y privacidad», lo que se guarda de tu correo y cómo reclamar.

## 0.35.0 — 2026-12-22

- **Mantenimiento** (probadores): qué le toca a tu moto y cuándo, por kilómetros o por fecha, lo que llegue antes. De entrada, ITV, aceite, revisión, presión de las ruedas y cadena.
- Añade lo que quieras llevar al día: líquido de frenos, pastillas, neumáticos, batería, seguro, impuesto de circulación... o tareas tuyas. Cada cuánto toca cada una lo decides tú, con lo que diga el manual.
- Los datos de tu moto, a mano y junto a cada tarea: presión de las ruedas (solo y con pasajero, en bar o psi), aceite, holgura de la cadena y más. Los copias una vez del manual.
- «Cómo se hace»: guías cortas para mirar la presión, la cadena, el aceite, los neumáticos o los frenos.
- Un historial de lo que le has hecho, con notas, precio y lo gastado cada año. Y hasta cuatro motos.
- Apunta los kilómetros de vez en cuando y calcula a qué ritmo los haces, para estimar cuándo toca lo siguiente.
- Se guarda en tu navegador y, si tienes cuenta, también en ella. No manda avisos: lo ves al abrir la página.

## 0.34.0 — 2026-12-22

- **Cuenta opcional** (de momento, solo la pueden crear los probadores): tu trayecto, tu zona y lo que eliges en cada herramienta, iguales en todos tus dispositivos. Sin cuenta, todo sigue igual.
- Sin correo ni contraseña: entras con una llave de acceso (passkey), que se abre con tu cara, tu huella o tu PIN. Para otro dispositivo, un código de 10 minutos; si pierdes el móvil, un código de recuperación.
- En «Tu cuenta» ves tus dispositivos y puedes cerrarlos, descargar tus datos o borrarlo todo.

## 0.33.0 — 2026-12-22

- **Nueva herramienta: Gasolineras.** La más barata abierta ahora en tu trayecto (por la carretera, no en línea recta), cerca de tu zona o en una de las rutas del finde. Con gasolina 95 o 98.
- Las diez más baratas, con su horario, a cuánto quedan de tu camino y cuánto ahorras en 10 litros frente a una de precio normal.
- Precios oficiales del Ministerio, renovados cada 30 minutos y siempre con su hora. Sin conexión, los últimos que viste.
- No usa tu ubicación: se busca en tu navegador y dónde miras no llega a nuestro servidor.

## 0.32.0 — 2026-12-22

- **Nueva herramienta: Ruta del finde.** Qué día y a qué horas salir por siete zonas de curvas (Montseny, Garraf, Collserola, Montserrat, Berguedà, Montsec y Prades), hoy y los cuatro días siguientes.
- Un mapa con todas las rutas, para comparar cómo están el día que elijas, y otro de cada ruta con carreteras, relieve, pueblos y su perfil de altura. Son ilustrados, de día y de noche según el tema del móvil.
- Mira el punto más bajo y el más alto de cada ruta: puede haber hielo solo arriba o, con el frío quieto en el valle, solo abajo, y te dice dónde. Solo cuenta las horas de sol.
- A partir de tres días vista, la previsión va marcada como orientativa: hemos medido cuánto falla.

## 0.31.0 — 2026-12-22

- **Nueva herramienta: Qué me pongo hoy.** Chaqueta, guantes, pantalón y lo que haga falta contra el frío o la lluvia, para tu trayecto de hoy y de mañana. También te dice qué te sobrará o qué te faltará a la vuelta.
- Con 10° o menos, cuánto frío se siente en marcha.
- ¿Friolero o caluroso? Elígelo y la ropa cambia. Se queda en tu navegador.
- Sin trayecto, la mañana y la tarde de tu zona. Sale en la portada y funciona sin conexión.

## 0.30.1 — 2026-12-22

- En iPhone, las horas de Tu trayecto y de «Una franja» ya no se montan una sobre otra ni se salen del recuadro.

## 0.30.0 — 2026-12-22

- **Ida y vuelta, para todo el mundo**: pon tu trayecto y mira si te mojas al ir o al volver, hoy y mañana, o en una franja de horas. Sin invitación y sin cuenta: tus horas se quedan en tu navegador.
- En la portada, Ida y vuelta sale siempre en «Para hoy». Si aún no tienes trayecto, te lleva a ponerlo.
- También funciona sin conexión, con la última previsión guardada, y dice de cuándo es.
- Los avisos antes de salir siguen siendo para probadores. Los enlaces de antes llevan a la página nueva.

## 0.29.2 — 2026-12-22

- La zona de probadores responde «no autorizado» (401) a quien llega sin invitación, con la misma página de siempre. Antes respondía como si todo existiera, y eso confundía a la vigilancia del servidor.

## 0.29.1 — 2026-12-19

- Hoja de ruta al día: «Diseño nuevo» en lo hecho (el paisaje en todas las páginas) y en qué punto está el cambio de nombre a diademoto.

## 0.29.0 — 2026-12-19

- **Novedades, con diseño nuevo**: el paisaje arriba y cada versión separada por una raya, con su número y su fecha (a la izquierda en el ordenador). Con esta, **todas las páginas** de diademoto tienen ya el diseño nuevo.
- Navidad: desaparece la guirnalda, que iba en la cabecera de las páginas viejas. Siguen el gorro del pollito y del icono y el «Feliz Navidad» del pie.

## 0.28.0 — 2026-12-19

- **Hoja de ruta, con diseño nuevo**: el paisaje arriba y, debajo, lo hecho, lo que está en marcha, lo siguiente y las ideas, cada estado con su color y su icono. En iPad y ordenador, las herramientas van en dos columnas. El contenido es el mismo.

## 0.27.3 — 2026-12-19

- La página de bienvenida para quien llega desde motobrief.es tiene el diseño nuevo. Trae tus ajustes y tu invitación igual que antes.

## 0.27.2 — 2026-12-19

- La página que sale si la zona de probadores no está disponible un momento («Ahora no») tiene el diseño nuevo, con acceso a Lluvia.

## 0.27.1 — 2026-12-19

- La página de «Página no encontrada» (un enlace mal copiado o que ya no existe) tiene el diseño nuevo, con accesos a Lluvia y al inicio.

## 0.27.0 — 2026-12-19

- **Resumen de la mañana, con diseño nuevo** (probadores): el paisaje arriba y, debajo, la hora, la zona y los días en una tarjeta como la de «Avísame» de Ida y vuelta. Funciona igual: actívalo, envía uno de prueba o desactívalo.
- Abajo, un recuadro para volver a Probadores.

## 0.26.0 — 2026-12-19

- **Probadores, con diseño nuevo**: el paisaje arriba con tu saludo, tu carné de probador en amarillo con el número en grande y tus funciones (Ida y vuelta y el resumen de la mañana) en recuadros que llevan a cada una.
- «Usar en la app» igual que antes: el código sale en su recuadro, en grande.
- También con diseño nuevo «Solo con invitación» (lo que ves en Probadores si no tienes invitación), con un botón a la previsión, y la página que se abre con el enlace de invitación.

## 0.25.0 — 2026-12-19

- **Ida y vuelta, con diseño nuevo** (probadores): arriba, el paisaje de tu zona de salida con la respuesta en grande («Vuelta con lluvia»). Hoy y Mañana van en tarjetas como las de Lluvia, con un icono de color por trayecto y aparte las rachas y el frío. «Una franja» funciona igual, con las mismas tarjetas.
- «Avísame» va en su propia tarjeta, con los días en círculos como en Tu trayecto. Los avisos funcionan igual.
- Quien no es probador ve también la página nueva: qué hace Ida y vuelta y, mientras llega a todos en la 1.0, el enlace a Lluvia.
- Ya no sale la línea «Pronto» al pie de Ida y vuelta: lo que viene está en la Hoja de ruta.

## 0.24.0 — 2026-12-19

- **Tu trayecto, con diseño nuevo**: el paisaje arriba, como en la portada y en Lluvia, y el formulario con campos más grandes. Funciona igual y guarda lo mismo.
- En el móvil, los siete días caben en una fila. Y si la pantalla es estrecha o tienes la letra grande, los campos van uno debajo de otro y los nombres de zona ya no se cortan.
- Abajo, qué se queda en tu móvil y qué no, con enlace a Cómo funciona y privacidad.

## 0.23.0 — 2026-12-19

- **Lluvia, con diseño nuevo**: arriba, el mismo paisaje que la portada (cambia con la hora y con la lluvia) con la respuesta en grande y su dibujo. Debajo, qué hacer y, si hay rachas o frío, un recuadro con el aviso.
- **Hoy y Mañana**, cada uno en su tarjeta (lado a lado en iPad y ordenador): una línea del día con la lluvia, el suelo mojado y lo seco, una franja fina con las rachas y la lista de lo que hay que saber.
- **«Ver hora a hora»** sustituye al gráfico y a la tabla: una columna por hora con la probabilidad, la temperatura y la racha. Toca una para ver su detalle. La línea discontinua marca el 40 %, desde donde dice «Puede llover». Mañana también lo tiene, de 6 a 24 h.
- **Cómo funciona y privacidad**, con diseño nuevo y el mismo texto, ordenado así: qué significa cada respuesta, cuánto acierta (con un punto por cada día de lluvia medido), de dónde salen los datos, que no es oficial y privacidad. En privacidad, cada dato dice cuándo se borra. En el ordenador, un índice a la izquierda.
- En las dos, el pollito se asoma al pie.
- En la portada, rachas en verde azulado y frío en morado, igual que en el resto de la web.

## 0.22.0 — 2026-12-16

- **Portada nueva, con paisaje**: el Tibidabo, la ciudad y la carretera cambian con la hora (día, atardecer y noche, según el sol de Barcelona) y con la lluvia. Arriba, en grande, lo que toca: «Seco», «Lluvia», «Puede llover» o «Suelo mojado», y hasta cuándo. En la carretera, dos carteles con hoy y mañana y su temperatura.
- En el móvil, la lista de herramientas está en una hoja que sube con el dedo o con «Ver todo». En iPad y ordenador se ve siempre, debajo o al lado. También funciona con el móvil tumbado.
- Arriba a la derecha está tu zona: tócala para cambiarla o para usar tu trayecto.
- Las filas de rachas y de frío salen solo cuando hay rachas o frío. Se han quitado de la portada las favoritas, las casillas de cada grupo y los «Pronto»: lo que viene está en la «Hoja de ruta», enlazada en el pie.
- El dibujo distingue sol y nubes. Es solo el dibujo: las reglas de lluvia, suelo mojado, rachas y frío son las mismas.
- Un pollito se asoma a la portada, con gorro hasta el 6 de enero.
- Al compartir el enlace sale el paisaje nuevo. Y en el móvil, los títulos grandes ya no parten palabras («Novedad-es»).
- Sin conexión, la portada se guarda entera (antes, a veces, se quedaba sin algún archivo) y dice de cuándo es la previsión. Y al publicar una versión nueva, sale en la siguiente visita: antes el navegador podía seguir horas con la vieja.

## 0.21.0 — 2026-12-12

- **Portada nueva**: ahora es el índice de todas las herramientas, en cuatro grupos (antes de salir, por el camino, el finde y tu moto). Arriba, una casilla por grupo con lo que pide atención y, en grande, tus favoritas: toca la ★ de cualquier herramienta para tenerla ahí. Las que llegan después salen como «Pronto».
- **Tu trayecto**: salida, llegada, horas y días en un solo sitio (`/trayecto`). Con él, Lluvia te dice si llueve a la ida o a la vuelta; sin él, ves tu zona. Se guarda solo en tu móvil y aprovecha lo que ya tenías en «Ida y vuelta».
- De noche, cuando ya has vuelto (o desde las 20:00 si no tienes trayecto), todo pasa a mañana; con «Ver hoy» vuelves a lo de hoy.
- La previsión de lluvia está en **`/lluvia`** (las zonas siguen en `/sabadell`…). Cada herramienta tiene la misma forma: la respuesta arriba, el «Por qué» debajo (la barra, los tramos y la hora a hora) y las demás herramientas del grupo al final.
- Si no hay cobertura, o la previsión que ves tiene más de una hora, la portada lo dice con su hora. Si la fuente no responde, solo esa herramienta sale en gris.
- «Ida y vuelta» sigue siendo para probadores; quien no lo es ve qué hace en `/ida-y-vuelta` y va a Lluvia.
- Logo nuevo, la «d» con el punto naranja (con gorro en Navidad), modo oscuro, y naranja solo para lo que pide atención. Comprobado con axe, contraste, zoom de 200 % y lector de pantalla.

## 0.20.0 — 2026-12-12

- motobrief ahora se llama **diademoto** y vive en `diademoto.com`: un nombre que da para más herramientas que la lluvia. La previsión, las zonas y las funciones de probadores son las mismas.
- Mientras dura la mudanza, `motobrief.es` sigue funcionando con un aviso arriba. Su botón te lleva a diademoto.com con tu zona y tus horas de «Ida y vuelta» y, si eres probador, con tu invitación: no gasta otro dispositivo y tus avisos y tu resumen siguen llegando.
- Nueva página «Hoja de ruta», enlazada en el pie: lo que ya está hecho, en qué estamos y las herramientas que vienen después (qué me pongo hoy, la ruta del finde, quedadas, mantenimiento…).

## 0.19.2 — 2026-12-11

- Por dentro: Astro 7.5 y Vite 8 (antes Astro 6.4), que corrigen fallos de seguridad conocidos de Astro y de sus piezas. La web se ve exactamente igual: comparada píxel a píxel con la versión anterior en todas las páginas, en móvil y ordenador, modo claro y oscuro.

## 0.19.1 — 2026-12-10

- Revisión de accesibilidad en todas las páginas (comprobación automática con axe en móvil y ordenador, modo claro y oscuro, y a mano con teclado, lector de pantalla y una pantalla de 320 px). Arreglos:
- Los botones azules («Activar avisos», «Activar resumen», «Pedir código para la app») tenían poco contraste en modo oscuro: ahora el texto se lee bien.
- El lector de pantalla leía «Hoyjueves»: ahora lee «Hoy jueves, 10 de diciembre». En «Ida y vuelta», los días son títulos del mismo nivel que «Avisos».
- El campo del código de invitación marca mejor cuándo tiene el foco.
- En pantallas muy estrechas (o con mucho zoom), los títulos grandes ya no se salen por el lado.

## 0.19.0 — 2026-12-10

- Nueva página «Cómo funciona y privacidad», enlazada en el pie: de dónde sale la previsión, qué significa cada respuesta, cuánto acierta (medido con un año de datos de Meteocat), que no es una previsión oficial y qué datos se guardan, dónde y hasta cuándo.

## 0.18.0 — 2026-12-10

- Decoración de Navidad del 13 de diciembre al 6 de enero: gorro en el logo, una guirnalda bajo la cabecera y una felicitación en el pie. Se quita sola el 7 de enero. El color de la respuesta y la previsión no cambian, y con «reducir movimiento» las luces no parpadean.

## 0.17.0 — 2026-12-10

- Por dentro: motobrief mide su propio acierto todos los días. Guarda la previsión que enseñó (una hora antes y la víspera a las 21:00) y la compara con lo que midieron las estaciones de Meteocat en 11 zonas: lluvia, rachas y mañanas frías. Así se verá si algún día empieza a fallar más y, con unos meses de datos, se podrán ajustar los umbrales con datos propios. En la web no cambia nada.

## 0.16.0 — 2026-12-09

- En «Ver hora a hora», encima de la tabla, dos gráficos: la probabilidad de lluvia de cada hora (barras, con las líneas del 40 %, desde donde «puede llover», y del 90 %, desde donde cuenta como lluvia) y la temperatura (con la línea de frío, 3 °C, cuando hace falta).
- Toca o pasa el ratón por una hora para ver sus datos.

## 0.15.0 — 2026-12-09

- Aviso de frío: cuando se prevén 3 °C o menos, motobrief avisa de que puede haber hielo, con un copo de nieve, igual que las rachas de viento: en la respuesta, en la lista de cada día y en la tabla hora a hora, que ahora también tiene la temperatura. No cambia el color ni la respuesta sobre la lluvia.
- ¿Por qué 3 °C y no 0? Comparando dos inviernos con las estaciones de Meteocat: en los valles (Sabadell, Mollet, Granollers, Martorell) la previsión da las mañanas frías entre 1 y 2 °C más templadas de lo que son, y el asfalto, con el cielo despejado, está aún más frío que el aire. En Barcelona y la costa casi nunca saldrá.
- Probadores: en «Ida y vuelta», en los avisos antes de salir y en el resumen de la mañana, también el frío.

## 0.14.1 — 2026-12-09

- Debajo de «Mañana» (en la portada y en «Ida y vuelta»), un aviso: la previsión de mañana falla más que la de hoy, así que conviene volver a mirarla por la mañana. Medido con un año de pluviómetros de Meteocat: mirando la víspera, unos 15 días al año llueve sin aviso; mirando el mismo día, unos 10. Las reglas no cambian (avisar desde menos lluvia daba más avisos en falso que aciertos).

## 0.14.0 — 2026-12-09

- Nuevo para probadores: «Resumen de la mañana». Cada mañana, a la hora que elijas (de 5:00 a 11:00), una notificación con la previsión de tu zona, lo mismo que verías al abrir motobrief. Aunque esté seco. Eliges hora, zona y días.
- Si en ese móvil tienes avisos de «Ida y vuelta», el resumen añade cómo pintan tus trayectos de hoy.
- Con «Enviar uno ahora» ves cómo llega, con la previsión del momento.
- Desactivar los avisos de «Ida y vuelta» ya no apaga las notificaciones del resumen, y al revés.

## 0.13.0 — 2026-12-09

- «Ida y vuelta» con zonas, para probadores: eliges de dónde sales y adónde vas (por ejemplo, de Sabadell a Barcelona). Cada trayecto mira la previsión de las dos zonas y se queda con lo peor; si solo llueve en una, te dice dónde («Llueve en Sabadell»).
- La «Franja» también tiene su zona.
- Los avisos usan tus zonas: «Ida a las 8:00: te mojas en Sabadell».
- Si no habías elegido nada, empieza con tu zona de la portada. Lo que ya tenías guardado sigue igual, en Barcelona.

## 0.12.0 — 2026-12-09

- motobrief llega a los alrededores de Barcelona: L'Hospitalet, Badalona, Santa Coloma, Cornellà, Sant Boi, El Prat, Castelldefels, Molins de Rei, Sant Cugat, Rubí, Martorell, Sabadell, Terrassa, Mollet, Granollers y Mataró. Cada una con su página (por ejemplo, `motobrief.es/sabadell`).
- «Cambiar de zona», junto a la pregunta. La que elijas se queda como la tuya: la próxima vez que abras motobrief (o la app), sale esa.
- Sin conexión, ves la última previsión guardada de tu zona.
- En Terrassa, Mollet, Martorell y Rubí el aviso de rachas empieza antes (45 km/h; rachas fuertes desde 60): ahí el modelo se queda corto con el viento. Medido con un año de estaciones de Meteocat de cada zona, que también confirman que la lluvia acierta igual que en Barcelona.
- «Ida y vuelta» y los avisos siguen siendo de Barcelona, de momento.

## 0.11.1 — 2026-12-09

- Menos falsas alarmas de lluvia. La probabilidad de lluvia que da el modelo exagera: medido con un año de pluviómetros de Meteocat en Barcelona, cuando decía 60-80 % y el modelo de lluvia no preveía nada, solo llovió una de cada cinco veces. Ahora «Lluvia» necesita que se prevea lluvia o una probabilidad del 90 %, y «Puede llover» empieza en el 40 % (antes en el 30 %).
- En un año, «Lluvia» habría salido 8 días menos sin que lloviera. Los avisos de «Ida y vuelta» también se ajustan.

## 0.11.0 — 2026-12-06

- Nuevo para probadores: avisos en el móvil. En «Ida y vuelta», «Activar avisos» y eliges los días. 45 minutos antes de la ida y de la vuelta te llega una notificación si va a llover, puede llover, el suelo está mojado o hay rachas. Si está seco, no te molesta.
- Con «Enviar uno de prueba» ves cómo llegan.
- En iPhone y iPad, los avisos solo llegan con motobrief instalada en la pantalla de inicio.
- Para poder avisarte, las horas y los días de los dispositivos con avisos se guardan en el servidor. Al desactivarlos se borran.

## 0.10.0 — 2026-12-06

- Funciona sin conexión: si abres motobrief sin cobertura (en el parking, en el metro), ves la última previsión que se cargó, con aviso de que es de antes y de qué hora. En cuanto vuelve la conexión, se actualiza sola.
- Con poca cobertura, si la red tarda más de 5 segundos, sale la previsión guardada mientras llega la nueva.

## 0.9.0 — 2026-12-03

- Botón «Compartir la previsión», debajo de los días: manda por WhatsApp, Telegram o donde quieras la respuesta de ahora con la hora y el enlace. Si el navegador no tiene menú de compartir, la copia para pegarla.
- Aviso para instalar motobrief y abrirla como una app desde la pantalla de inicio. En Android y en el ordenador, con un botón; en iPhone y iPad, explica cómo hacerlo. Con «Ahora no» deja de salir durante un mes, y no sale si ya está instalada.

## 0.8.0 — 2026-12-03

- Nuevo para probadores: «Ida y vuelta», con su propia página dentro de Probadores. Pones a qué hora sales, a qué hora vuelves y cuánto tardas, y te dice para hoy y mañana si te mojas en alguno de los dos trayectos, si el suelo estará mojado y si hay rachas fuertes.
- Modo «Franja»: desde una hora hasta otra (por ejemplo de 8:00 a 16:00), qué tiempo hace en cada tramo, para hoy y mañana.
- Las horas se guardan solo en tu navegador: motobrief no las recibe.

## 0.7.2 — 2026-12-03

- Diseño propio para el ordenador: arriba, una banda de color con la respuesta en grande, como un cartel; debajo, cada día en una fila a lo ancho, con su barra de horas y la leyenda al lado. En el móvil no cambia nada.
- Novedades, Probadores y las invitaciones siguen el mismo esquema en el ordenador.
- Botón «Probadores» arriba a la derecha en todas las páginas, también en el móvil, con un color que se ve sobre cualquier fondo. En el móvil, la hora de consulta pasa debajo de la pregunta.

## 0.7.1 — 2026-12-03

- Probadores con fondo azul pastel.
- Fuera el botón «Ver la previsión» de arriba: para volver al inicio, toca «motobrief».
- Un código para la app por invitación: sirve para una sola app. Si caduca sin usarlo se puede pedir otro, que anula el anterior.

## 0.7.0 — 2026-12-03

- Más color: las páginas que no son la previsión (probadores, novedades, invitaciones) pasan al menta de motobrief, y el logo aparece en la cabecera.
- Tarjeta de probador con tu número.
- Los probadores pueden usar la app del móvil: en Probadores, «Usar en la app» da un código para escribirlo en la app.
- Si este navegador es de probador, el acceso a Probadores aparece arriba, junto al logo.
- La invitación se acepta con un botón: compartir el enlace por WhatsApp o Telegram ya no gasta uno de sus dispositivos.
- Contacto en el pie.

## 0.6.0 — 2026-12-03

- Fase de pruebas por invitación: con un enlace personal se entra en la zona de probadores, donde aparecen las funciones nuevas antes que en ningún sitio. La previsión sigue abierta para todo el mundo.
- La primera en llegar será «Ida y vuelta»: pones a qué hora sales y a qué hora vuelves, y te dice si te mojas.

## 0.5.1 — 2026-12-03

- Página de novedades en `motobrief.es/logs`: todo lo que cambia, versión a versión. Se llega desde el pie de la página.

## 0.5.0 — 2026-12-03

- Rediseño: la respuesta en una frase grande («Seco hasta las 18 h») y la pantalla toma su color (menta si está seco, naranja si puede llover, azul si llueve).
- Cada día se ve como una barra de tramos en lugar de una casilla por hora.
- En el ordenador se ve igual que en el móvil, en una columna centrada.
- La versión aparece en el pie de la página.

## 0.4.0 — 2026-12-02

- Aviso de rachas de viento: «Rachas» desde 50 km/h y «Rachas fuertes» desde 65. Solo aparece cuando hay aviso.
- Las rachas vienen de AROME HD (Météo-France); umbrales elegidos con un año de datos de Meteocat.

## 0.3.0 — 2026-12-02

- Se puede instalar como app en el móvil (PWA).
- Imagen al compartir el enlace (WhatsApp, Telegram...) y mapa del sitio para buscadores.

## 0.2.0 — 2026-12-02

- La lluvia viene del modelo AROME HD de Météo-France (1,5 km): acierta más horas de lluvia y da menos falsas alarmas, medido con un año de pluviómetros de Meteocat.

## 0.1.2 — 2026-12-02

- La lluvia salía una hora tarde. Corregido.
- Una lluvia de pasado mañana ya no se anuncia como «mañana».

## 0.1.1 — 2026-11-28

- `www.motobrief.es` lleva a `motobrief.es`.

## 0.1.0 — 2026-11-28

- Primera versión publicada: ¿llueve para ir en moto en Barcelona?, hoy y mañana hora a hora, con aviso de suelo mojado después de llover.
