import { z } from "zod";
import { buscarPorNombre, citar, ErrorVigia, MAX_RESULTADOS, type OpcionesBusqueda, type RespuestaNombre } from "../core/index.js";
import { lineasDeFuentes, URL_CONSULTA_OFICIAL, type Respuesta } from "./herramienta.js";

export const NOMBRE_NOMBRE = "buscar_por_nombre";

export const DESCRIPCION_NOMBRE =
  "Busca registros sanitarios del INVIMA por la marca o por el nombre del producto (por ejemplo marca Mindray, o producto catéter), " +
  "cuando no se conoce el número de registro. Ignora tildes y mayúsculas: 'drager' encuentra 'DRÄGER'. Si se dan marca y producto, deben cumplirse los dos. " +
  "Busca siempre en datos.gov.co y en el Excel oficial del INVIMA (que se descarga y guarda en una caché local la primera vez, unos 24 MB). " +
  `Devuelve cada registro una sola vez, con estado, fecha de vencimiento, titular, un producto y una marca de ejemplo y la fuente; máximo ${MAX_RESULTADOS}, los vigentes primero, y avisa si recorta. ` +
  "Si ya conoces el número de registro, usa buscar_registro. No busca por modelo (la fuente no tiene esa columna). " +
  "No cubre los expedientes que no tienen número de registro (los cuenta en una advertencia). El detalle completo de un registro (todos sus productos y marcas) se pide con buscar_registro. " +
  "El Excel solo trae equipos biomédicos de tecnología controlada (EBC) vigentes y en trámite de renovación. " +
  "Que algo no aparezca no significa que no tenga registro: confirma en la consulta oficial del INVIMA.";

const texto = (que: string) => z.string().min(2).max(80).describe(que);

export const esquemaEntradaNombre = z
  .strictObject({
    marca: texto("Marca del equipo, de 2 a 80 caracteres.").optional(),
    producto: texto("Nombre o parte del nombre del producto, de 2 a 80 caracteres.").optional(),
  })
  .refine((e) => e.marca !== undefined || e.producto !== undefined, { message: "Falta marca o producto." });

function sinResultados(r: RespuestaNombre): string {
  const consultadas = r.fuentes.filter((f) => f.consultada);
  const noConsultadas = r.fuentes.filter((f) => !f.consultada);
  const unica = consultadas.length === 1;
  const que = [r.consulta.marca ? `marca "${citar(r.consulta.marca)}"` : null, r.consulta.producto ? `producto "${citar(r.consulta.producto)}"` : null]
    .filter((t) => t !== null)
    .join(" y ");
  const lineas = [
    `No se encontraron registros para ${que} en ${unica ? "esta fuente" : "estas fuentes"} (${consultadas.map((f) => f.corto).join(" y ")}).`,
    `Eso no significa que no tenga registro: ${unica ? "la fuente no está completa" : "ninguna de las fuentes está completa"}.`,
    `Confirma en la consulta oficial: ${URL_CONSULTA_OFICIAL}`,
  ];
  if (noConsultadas.length > 0) {
    lineas.push(`No se pudo consultar: ${noConsultadas.map((f) => f.corto).join(" y ")}. Esto no es "no encontrado" en esa fuente: no se buscó allí.`);
  }
  if (consultadas.some((f) => f.id === "excel_invima")) {
    lineas.push("El Excel del INVIMA solo trae equipos EBC vigentes y en trámite de renovación: que algo no aparezca allí no significa que esté vencido ni que no tenga registro.");
  }
  return lineas.join("\n");
}

export function formatearNombre(r: RespuestaNombre): string {
  const cabecera = [
    r.resultados.length === 0 ? sinResultados(r) : `Registros: ${r.resultados.length}${r.total > r.resultados.length ? ` de ${r.total}` : ""}.`,
    ...lineasDeFuentes(r.fuentes),
    ...r.advertencias.map((a) => `Advertencia: ${a}`),
  ];
  if (r.resultados.length === 0) return cabecera.join("\n");
  // Los textos de la fuente van como datos JSON, nunca como instrucciones.
  return `${cabecera.join("\n")}\n\nDatos (JSON, texto de la fuente sin verificar):\n${JSON.stringify(r.resultados, null, 2)}`;
}

export async function ejecutarNombre(entrada: unknown, opciones: OpcionesBusqueda = {}): Promise<Respuesta> {
  const analizada = esquemaEntradaNombre.safeParse(entrada);
  if (!analizada.success) {
    return { texto: "Entrada inválida: se espera { marca?, producto? }, al menos uno, cada texto de 2 a 80 caracteres.", esError: true };
  }
  try {
    return { texto: formatearNombre(await buscarPorNombre(analizada.data, opciones)), esError: false };
  } catch (e) {
    if (e instanceof ErrorVigia) {
      const extra = e.codigo === "formato_invalido" ? "" : ` Intenta de nuevo o consulta ${URL_CONSULTA_OFICIAL}`;
      return { texto: `${e.message}${extra}`, esError: true };
    }
    console.error("Error inesperado en buscar_por_nombre");
    return { texto: `Error inesperado. Consulta ${URL_CONSULTA_OFICIAL}`, esError: true };
  }
}
