# Vigía

Servidor MCP abierto para consultar registros sanitarios públicos del INVIMA (Colombia) desde un asistente de IA.

Idioma: español | [English](README.en.md)

## Qué es

Un servidor MCP por stdio con dos herramientas de solo lectura:

- `buscar_registro`: busca un registro sanitario de dispositivo médico o reactivo por su número (por ejemplo `INVIMA 2018RD-0004850`) en los datos abiertos del INVIMA publicados en datos.gov.co y, para los equipos biomédicos de tecnología controlada (`EBC`), también en el Excel oficial del INVIMA. Responde con estado, fecha de vencimiento, productos, marcas y titular.
- `buscar_por_nombre`: busca por marca, por nombre del producto o por ambos (por ejemplo marca `Mindray`; ignora tildes y mayúsculas, y con ambos deben cumplirse los dos). Consulta siempre datos.gov.co y el Excel. Devuelve cada registro una sola vez, con estado, vencimiento, titular, un producto y una marca de ejemplo; máximo 50, los vigentes primero, y avisa si recorta. El detalle completo de un registro se pide con `buscar_registro`.

Toda respuesta cita la fuente y la fecha de corte de los datos.

## Qué no es

- No es un producto oficial del INVIMA ni está afiliado a la entidad.
- No da asesoría regulatoria. Para decisiones que dependan de un registro, confirma en la [consulta oficial](https://www.invima.gov.co/consulta-registros-sanitarios).
- Que un registro no aparezca no significa que no exista: la fuente no está completa.

## Estado

Versión temprana (0.0.0). Tiene dos herramientas y todavía no está publicado en npm: se instala desde el código.

## Instalación desde el código

Requiere Node 20 o superior.

```sh
git clone https://github.com/hiperjov60/vigia.git
cd vigia
npm ci
npm run build
claude mcp add vigia -- node /ruta/al/proyecto/dist/mcp/servidor.js
```

Cambia `/ruta/al/proyecto` por la ruta donde está este código. Para otros clientes MCP, el comando es `node dist/mcp/servidor.js` (transporte stdio).

## Cobertura y límites de los datos

- Fuente: conjunto [`y4qt-w6tk`](https://www.datos.gov.co/d/y4qt-w6tk) de datos.gov.co. Incluye dispositivos médicos y reactivos en todos los estados.
- Los equipos biomédicos de tecnología controlada (`EBC`) casi no están en datos.gov.co. Para esos números `buscar_registro` consulta además el [Excel oficial del INVIMA](https://www.invima.gov.co/productos-vigilados/dispositivos-medicos/base-datos-ddmyot), a la vez que datos.gov.co; para los demás tipos de número no lo toca. `buscar_por_nombre` lo consulta siempre.
- El Excel solo trae registros vigentes y en trámite de renovación: que un `EBC` no aparezca allí no significa que esté vencido ni que no tenga registro. Cada resultado dice de qué fuente viene; para el Excel, la fecha de publicación del archivo y la expedición más reciente que contiene. Si un registro sale en las dos fuentes se muestran ambas y se advierte si difieren.
- Si una de las dos fuentes no responde, se contesta con la otra y se avisa cuál no se consultó; eso no es "no encontrado".
- Se busca por número de registro (`buscar_registro`) o por marca y nombre del producto (`buscar_por_nombre`). La fuente no tiene columna de modelo, así que no se puede buscar por modelo.
- `buscar_por_nombre` no lista los expedientes que no tienen número de registro (la fuente tiene más de mil); dice cuántos coincidieron. Si el resultado llega al tope de 1000 filas de la consulta, avisa que las cifras son un mínimo. Una consulta por texto puede tardar hasta unos 30 segundos.
- Estado y fecha de vencimiento pueden contradecirse (hay registros "Vigente" con fecha pasada). Vigía muestra ambos con una advertencia.
- Las fechas de relleno de la fuente (año 1900 o 3000) se entregan como vacías, con advertencia.
- Vigía no devuelve nombres de apoderados ni representantes legales.
- Descarga y caché: la primera consulta que lo usa (un número `EBC` o cualquier `buscar_por_nombre`) descarga el Excel (unos 24 MB, solo desde `www.invima.gov.co`), guarda un JSON con los `EBC` (unos 0,7 MB) y borra lo demás; tarda unos segundos y usa unos 370 MB de memoria mientras lee. Después lo revalida cada 7 días. Si el INVIMA no responde usa la copia y lo advierte con su fecha. Si tarda más de 20 s, responde sin esperar (con la copia, o sin el Excel y avisando que esa fuente no se consultó) y la descarga sigue en segundo plano para la siguiente consulta; un fallo se recuerda 5 minutos para no repetir la descarga. Datos.gov.co no tiene caché.
- La caché está en `~/Library/Caches/vigia-mcp` (macOS), `$XDG_CACHE_HOME/vigia-mcp` o `~/.cache/vigia-mcp` (Linux) y `%LOCALAPPDATA%\vigia-mcp` (Windows), con permisos solo del usuario. Para borrarla, elimina esa carpeta; se vuelve a crear sola. El Excel se lee en tu equipo y no se redistribuye.
- Los detalles medidos están en [docs/FUENTES.md](docs/FUENTES.md).

## Licencias

- Código: [MIT](LICENSE).
- Datos: INVIMA, publicados en datos.gov.co bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). La licencia del código no cambia la de los datos.
- El Excel del INVIMA no indica licencia en su página: Vigía no lo redistribuye, solo lo lee en el equipo de quien lo usa.
