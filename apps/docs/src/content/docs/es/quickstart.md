---
title: "Inicio rápido"
description: "Mira cómo ha cambiado una página de Wikipedia, frase a frase y fuente a fuente. Aquí usamos el artículo «Bitcoin» de la Wikipedia en español."
---

Mira cómo ha cambiado una página de Wikipedia, frase a frase y fuente a fuente. Aquí usamos el artículo «Bitcoin» de la Wikipedia en español.

Esta es la versión en español del [inicio rápido](../quickstart.md). El resto de la documentación está en inglés, y los mensajes del programa también.

## Pruébalo sin instalar nada

[Abre el visor con los cambios del artículo «Pluto»](https://zz-plant.github.io/refract/viewer/?src=../pluto-events.ndjson), de la Wikipedia en inglés, para ver cómo una misma frase cambia a lo largo de cuatro versiones. No hay que instalar nada ni se sube ningún archivo.

## Desde la terminal

### Instalar

Necesitas Node.js 20 o posterior, npm y conexión a internet:

```bash
npm install -g @refract-org/cli@0.16.2
refract --version
```

Si prefieres no instalarlo, `npx @refract-org/cli@0.16.2` ejecuta los mismos comandos. En [instalación](../install.md) hay otras opciones, como un ejecutable que no necesita Node.js.

### Elegir la Wikipedia

Refract lee la Wikipedia en inglés mientras no le digas otra cosa. Para leer la Wikipedia en español, añade `--api https://es.wikipedia.org/w/api.php` a cada comando y escribe el título tal como aparece allí: «Tierra», no «Earth». Si el título no existe, no hay resultados ni tampoco un error.

### Comparar dos versiones

```bash
refract analyze "Bitcoin" --api https://es.wikipedia.org/w/api.php --from 44886577 --to 44892783 --depth detailed --json
```

Las dos versiones son del 17 de marzo de 2011, cuando el artículo tenía dos días. Verás estos cambios, uno por línea:

- `sentence_first_seen`: una frase nueva. Hay cinco, y la primera es «A diferencia de la mayoria de las monedas, Bitcoin no depende de un emisor central» (sin tilde, como se escribió entonces).
- `sentence_removed`: la frase que se quitó, que empezaba por «La emisión de la moneda esta repartida por todos los nodos de la red».
- `section_reorganized`: el texto completo de la introducción, antes y después.

En cada línea, `before` y `after` tienen el texto anterior y el nuevo, y `fromRevisionId` y `toRevisionId` dicen entre qué versiones cambió. Puedes compararlo con [la misma edición en Wikipedia](https://es.wikipedia.org/w/index.php?title=Bitcoin&diff=44892783&oldid=44886577). Refract muestra qué cambió, no quién lo cambió ni por qué.

Con `--json`, cada línea es un cambio en formato JSON. Sin esa opción, los resultados se abren en el navegador.

Siempre que puedas, indica un intervalo con `--from`, `--to` o `--since`. Sin él, `--depth brief` lee las 20 versiones más recientes, pero `detailed` y `forensic` pueden recorrer toda la historia de la página. Los números de versión están en el historial de cada artículo: son el `oldid` del enlace de cada fecha.

### Guardar los cambios

```bash
refract export "Bitcoin" --api https://es.wikipedia.org/w/api.php --from 44886577 --to 44892783 --format ndjson > bitcoin-es.ndjson
```

Puedes abrir ese archivo en el [visor del navegador](../visualizer.md) o en tus propias herramientas.

### Ver la página en una fecha

```bash
refract snapshot "Bitcoin" --api https://es.wikipedia.org/w/api.php --at "2011-03-17"
```

Busca la versión que estaba publicada al final de ese día (hora UTC), que aquí es la 44892783, y muestra sus datos y el principio del texto. Si alguien deshizo esa versión en menos de 48 horas, muestra la anterior y te avisa con una línea que dice `Skipped rev`.

### Seguir una frase

```bash
refract claim "Bitcoin" --api https://es.wikipedia.org/w/api.php --text "emisor central" --from 44886577 --to 44892783
```

Dice en qué versión aparece ese texto por primera vez dentro del intervalo: `first seen, rev 44886577 → 44892783`. Sin `--from` y `--to`, busca en las 50 versiones más recientes. Si una frase se reescribió mucho, puede que no la encuentre.

## Más información

Estas páginas están en inglés:

- [Cómo trabajar con Wikipedias en otros idiomas](../tutorials/non-english.md), incluida la comparación de un mismo artículo en dos idiomas
- [Todos los comandos y opciones](../cli.md)
- [Revisar los cambios de las páginas que te importan](../../../../../../docs/review.md)

El texto citado es de los [autores del artículo «Bitcoin»](https://es.wikipedia.org/w/index.php?title=Bitcoin&action=history) de Wikipedia, con licencia [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.es).
