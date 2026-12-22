/**
 * Guías cortas de Mantenimiento (0.35.0): lo que cualquiera puede mirar en casa. Generales a propósito:
 * sin medidas que dependan del modelo (las del dueño salen de «Datos de tu moto») y, si toca meter mano
 * a los frenos, al taller. Fuentes consultadas el 2026-12-22: motor.mapfre.es (cadena, neumáticos,
 * líquido de frenos), race.es (tensar la cadena, testigos), autofacil.es y soymotero.net (nivel de
 * aceite). No se da un mínimo legal de dibujo: para motos las fuentes se contradicen.
 */
export interface Guia {
  id: string;
  titulo: string;
  pasos: string[];
  /** Con qué tener cuidado */
  ojo: string;
}

export const GUIAS: readonly Guia[] = [
  {
    id: 'presion',
    titulo: 'Mirar la presión',
    pasos: [
      'Hazlo en frío: con la moto parada un par de horas o tras rodar muy poco. En caliente sale más alta.',
      'Quita el tapón de la válvula y aprieta el manómetro recto, hasta que deje de silbar.',
      'Compara con la presión de tu moto, que no es la misma delante que detrás, y cambia si llevas pasajero o carga.',
      'Pon o quita aire, vuelve a medir y pon el tapón.',
    ],
    ojo: 'Si una rueda pierde siempre, busca un pinchazo o que te miren la válvula.',
  },
  {
    id: 'cadena',
    titulo: 'Limpiar, engrasar y mirar la tensión de la cadena',
    pasos: [
      'Con el motor parado y la moto en el caballete, límpiala con un producto para cadenas y sécala: no engrases sobre suciedad ni sobre agua.',
      'Echa una capa fina de grasa por la cara interior, girando la rueda con la mano.',
      'Deja que se asiente un rato y quita lo que sobre con un trapo.',
      'Para la tensión, mueve la cadena arriba y abajo en el centro del tramo inferior. Lo que se mueve es la holgura: compárala con la de tu moto.',
      'Mira varios puntos girando la rueda. Si en unos está tensa y en otros floja, está gastada.',
    ],
    ojo: 'Nunca con el motor en marcha: la cadena se lleva un dedo. Que no caiga grasa en el neumático ni en el disco.',
  },
  {
    id: 'aceite',
    titulo: 'Mirar el nivel de aceite',
    pasos: [
      'Pon la moto en llano y bien vertical, no en la pata de cabra.',
      'Deja reposar el motor unos minutos. Unas marcas lo miden en frío y otras en caliente: eso lo dice el manual.',
      'Si tiene mirilla, el aceite tiene que quedar entre las dos marcas.',
      'Si tiene varilla, sácala, límpiala, apóyala (en muchas motos, sin enroscar) y mira hasta dónde llega.',
      'Si falta, añade poco a poco del mismo tipo y vuelve a mirar.',
    ],
    ojo: 'Pasarse del máximo también es malo. Si baja a menudo, que lo miren.',
  },
  {
    id: 'neumaticos',
    titulo: 'Mirar los neumáticos',
    pasos: [
      'Busca los testigos: unos resaltes pequeños dentro de los surcos principales.',
      'Si la goma está ya a la altura del testigo, hay que cambiar el neumático.',
      'Da la vuelta entera a la rueda buscando cortes, grietas, bultos o algo clavado.',
      'Fíjate en si está más plano por el centro que por los lados: en curva se nota.',
    ],
    ojo: 'En mojado, un neumático gastado agarra bastante menos antes de llegar al testigo. No lo apures en invierno.',
  },
  {
    id: 'pastillas',
    titulo: 'Mirar las pastillas de freno',
    pasos: [
      'Con una linterna, mira la pinza por detrás o por abajo: verás el disco entre las dos pastillas.',
      'Fíjate en el material que toca el disco. Muchas pastillas tienen una ranura que desaparece al gastarse.',
      'Mira las dos de cada pinza, delante y detrás: no siempre se gastan igual.',
    ],
    ojo: 'Si casi no queda material, no ves la ranura o al frenar suena a metal, al taller antes de seguir usándola.',
  },
  {
    id: 'frenos',
    titulo: 'Mirar el líquido de frenos',
    pasos: [
      'Pon la moto vertical y el manillar recto, y busca los depósitos: el delantero, en el manillar; el trasero, cerca del pedal.',
      'El nivel tiene que estar entre el mínimo y el máximo.',
      'Mira el color: de nuevo es claro. Si está oscuro, toca cambiarlo.',
    ],
    ojo: 'Si baja, puede ser que las pastillas estén gastadas o que haya una fuga: que lo miren. Cambiarlo es cosa del taller. Se come la pintura.',
  },
  {
    id: 'refrigerante',
    titulo: 'Mirar el refrigerante',
    pasos: [
      'Con el motor frío y la moto vertical, busca el depósito de expansión (las motos refrigeradas por aire no llevan).',
      'El nivel tiene que estar entre las dos marcas.',
      'Si falta un poco, añade del mismo tipo en el depósito.',
    ],
    ojo: 'No abras nunca el tapón del radiador en caliente: sale a presión y quema.',
  },
  {
    id: 'bateria',
    titulo: 'Mirar la batería',
    pasos: [
      'Mira que los bornes estén apretados y sin polvo blanco o verde.',
      'Si al arrancar gira con pereza o bajan mucho las luces, está floja.',
      'Si la moto va a estar parada semanas, usa un mantenedor de baterías.',
    ],
    ojo: 'Para desconectarla, primero el borne negativo; al conectarla, el último.',
  },
];
