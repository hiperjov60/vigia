/**
 * Prepara un texto externo para citarlo en una frase: sin controles ni saltos de línea, con los
 * espacios colapsados y recortado. Es la única función para esto; así un valor de la fuente no
 * puede escapar de su línea ni verse como una instrucción.
 */
export function citar(valor: string | null | undefined, max = 60): string {
  const limpio = limpiar(valor);
  if (limpio === "") return "sin dato";
  return limpio.length > max ? `${limpio.slice(0, max - 1)}…` : limpio;
}

/**
 * Quita los caracteres invisibles (formato Cf y los ignorables por defecto: etiquetas U+E0000, guion blando,
 * U+2060, selectores de variación...) sin dejar espacio, y colapsa espacios y controles a un espacio.
 */
function limpiar(valor: string | null | undefined): string {
  if (valor === null || valor === undefined) return "";
  return valor
    .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]+/gu, "")
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ")
    .trim();
}

/** Igual que `citar`, pero para campos de datos: conserva el vacío como null. */
export function campo(valor: string | null | undefined, max = 300): string | null {
  return limpiar(valor) === "" ? null : citar(valor, max);
}
