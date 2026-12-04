# Fuentes de datos

Medido el 4 de diciembre de 2026. Las cifras cambian con cada actualización de la fuente.

| | datos.gov.co | Excel del INVIMA |
|---|---|---|
| Contenido | Dispositivos médicos y reactivos, en todos los estados | Dispositivos médicos y equipos biomédicos, solo vigentes y en trámite de renovación |
| Acceso | API Socrata, conjunto [`y4qt-w6tk`](https://www.datos.gov.co/d/y4qt-w6tk) | Descarga directa por HTTPS desde [Base de datos DDMYOT](https://www.invima.gov.co/productos-vigilados/dispositivos-medicos/base-datos-ddmyot), con `ETag` y `Last-Modified` |
| Fecha de los datos | 16 de noviembre de 2026 | Publicado el 21 de noviembre de 2025 (`Last-Modified`); la expedición más reciente que contiene es del 1 de octubre de 2025 |
| Registros `EBC` | 16 | 1.795 |
| Registros `DM` | 22.948 | 17.923 |
| Licencia | CC BY-SA 4.0 | No indicada en la página; por confirmar. Por eso Vigía no lo redistribuye: lo lee en el equipo del usuario |
| Estado en Vigía | En uso | En uso: números `EBC` en `buscar_registro` y siempre en `buscar_por_nombre` |

`EBC` identifica los permisos de comercialización de equipos biomédicos de tecnología controlada ([Decreto 4725 de 2005](https://www.minsalud.gov.co/sites/rid/lists/bibliotecadigital/ride/de/dij/decreto-4725-de-2005.pdf)). Son los que faltan en datos.gov.co.

## Trampas de datos.gov.co

- Tiene 436.472 filas para 34.269 registros: cada registro se repite por producto, marca y rol. Un registro puede cubrir varios productos.
- La columna del producto se llama `prodcuto`, con el error de escritura.
- No hay columna de modelo.
- Los vacíos llegan como campo ausente o como el texto `"null"`.
- El número de registro no tiene formato único: `INVIMA 2018RD-0004850`, `2016DM-0015256`, `INVIMA2005V-001272 R1`, `INVIMA2009DM-3622 -R1`.
- Hay 113 registros en estado "Vigente" con fecha de vencimiento pasada.
- Las fechas van de 1900-01-01 a 3000-01-01; los extremos no son fechas reales.
- El nivel de riesgo aparece como `IIa` y como `IIA`.
- Hay caracteres dañados, por ejemplo `CD14 (M?P9)`.
- 1.429 expedientes no tienen número de registro (campo ausente, vacío o el texto `"null"`): pueden ser expedientes en estudio, negados o abandonados, entre otros; la fuente no dice cuál es el caso. Vigía no los lista y cuenta cuántos coincidieron (medido el 4 de diciembre de 2026).
- En SoQL, un alias no puede llamarse igual que una columna usada en `where`: la fuente responde 400. Por eso la consulta agrupada usa `producto_ejemplo` y `marca_ejemplo`.
- Algunas consultas por texto (`like` con `unaccent(upper(...))`) tardan unos 17 s (medido el 4 de diciembre de 2026). `buscar_por_nombre` usa un tiempo límite de 30 s en esa consulta.
- `order by estado_registro desc` pone "Vigente" primero; así el tope de 1000 filas no deja fuera a los vigentes.
- `nombre_rol` incluye personas naturales (apoderados y representantes legales). Vigía no las devuelve.

## Trampas del Excel

- Pesa 23,8 MB comprimido; la hoja principal (`sheet1.xml`) ocupa 171 MB descomprimida y las cadenas compartidas, 12 MB. La hoja llega a 1.048.576 filas contando las vacías, pero solo unas 118.000 tienen datos: no está cortada. Las filas vacías vienen como `<row .../>` sin cierre.
- Tiene 19.721 registros, 1.795 de ellos `EBC`. Los estados son "Vigente" y "En tramite renov"; no hay registros vencidos ni cancelados, así que que un número no aparezca allí no dice nada sobre si venció.
- 206 de los `EBC` tienen la fecha de vencimiento ya pasada (medido el 4 de diciembre de 2026): por el estado siguen en renovación o vigentes en la fuente.
- Las fechas (`FECHA_VENCIMIENTO`, `FECHA_EXPEDICION`) son números de serie de Excel.
- Los nombres de columna difieren de los de datos.gov.co (`PRODUCTO` y no `prodcuto`). Vigía las ubica por el nombre del encabezado y, si falta una necesaria, no usa el archivo y lo advierte.
- Incluye `NOMBRE_ROL` con personas naturales; Vigía no lo guarda ni lo devuelve.
- Cada registro se repite por producto, marca y rol, igual que en datos.gov.co.

## Cómo lo usa Vigía

- `buscar_registro`: solo para números `EBC`; los demás tipos no lo tocan.
- `buscar_por_nombre`: siempre. Compara sin tildes ni mayúsculas, en memoria, sobre las marcas y los productos guardados de cada registro (la caché guarda hasta 50 productos y 100 marcas por registro). Como la caché solo tiene `EBC`, el Excel aporta únicamente equipos de ese tipo.
- Se descarga la primera vez, se extraen los `EBC` con los campos que devuelve la herramienta y se guarda un JSON en la carpeta de caché del usuario (`vigia-mcp`). El `.xlsx` no se guarda.
- Se revalida cada 7 días con petición condicional (`ETag`). Si el INVIMA no responde, se usa la copia con una advertencia que dice su fecha. Quien llama espera como máximo 20 s: después responde con la copia, o sin Excel y avisando que no se consultó, mientras la descarga (límite de 60 s) sigue en segundo plano y deja la caché lista. Un fallo se recuerda 5 minutos en memoria; si la caché no se puede escribir en disco, la copia se conserva en memoria.
