# Fichas de normativa

Una ficha resume un artículo concreto y enlaza con el texto oficial. No sustituye la lectura de la norma ni constituye asesoría regulatoria; ante cualquier diferencia, manda el texto oficial vigente.

## Formato

Cada ficha debe incluir estos campos:

| Campo | Contenido |
|---|---|
| **Norma** | Número, año y nombre corto de la norma. |
| **Artículo** | Número exacto y título del artículo, si lo tiene. |
| **Resumen** | Una o dos frases con las obligaciones, definiciones o excepciones que recoge el artículo, sin añadir requisitos. |
| **Enlace oficial** | URL de una fuente oficial que permita leer el artículo completo. |
| **Verificado** | Fecha de consulta y nombre de la fuente oficial. |
| **Modificaciones** | Reformas, adiciones o derogaciones indicadas por la fuente oficial para ese artículo; si no constan, se escribe «No constan en la consulta». |

Plantilla:

```markdown
### <Norma> — Artículo <número>. <título>

- **Norma:** <norma>.
- **Artículo:** <número y título>.
- **Resumen:** <resumen breve y fiel>.
- **Enlace oficial:** <URL>.
- **Verificado:** <fecha>, <fuente>.
- **Modificaciones:** <cambios que consten en la fuente>.
```

## Ficha de ejemplo

### Decreto 4725 de 2005 — Artículo 1°. Objeto y ámbito de aplicación

- **Norma:** Decreto 4725 de 2005, «por el cual se reglamenta el régimen de registros sanitarios, permiso de comercialización y vigilancia sanitaria de los dispositivos médicos para uso humano».
- **Artículo:** 1°, «Objeto y ámbito de aplicación».
- **Resumen:** Regula los registros sanitarios, los permisos de comercialización y la vigilancia sanitaria de los dispositivos médicos para uso humano durante su producción, almacenamiento, distribución, uso, importación, exportación y comercialización, entre otras actividades. El párrafo del artículo exceptúa del decreto a los dispositivos médicos sobre medida y a los reactivos de diagnóstico *in vitro*.
- **Enlace oficial:** [Decreto 4725 de 2005, Función Pública](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=18697).
- **Verificado:** 4 de diciembre de 2026, Gestor Normativo del Departamento Administrativo de la Función Pública.
- **Modificaciones:** la fuente indica que este artículo fue modificado por el artículo 1 del Decreto Nacional 3275 de 2009.

## Cómo proponer otra ficha

1. Busca la norma en el [Gestor Normativo de Función Pública](https://www.funcionpublica.gov.co/eva/gestornormativo/) u otra fuente oficial, como el Diario Oficial o el INVIMA.
2. Lee el artículo completo, incluidos sus párrafos, y revisa si la propia fuente indica modificaciones.
3. Copia la plantilla y añade la ficha al final de este documento, con un artículo por ficha y sin texto inventado. Si el artículo no se pudo verificar en una fuente oficial, no se añade como ficha terminada.
4. En el pull request, indica la URL oficial y los artículos revisados. Corre `npm run verificar` antes de enviarlo.
