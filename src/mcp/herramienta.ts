import { z } from "zod";
import { buscarRegistro, citar, ErrorVigia, type FuenteConsultada, type OpcionesBusqueda, type RespuestaBusqueda } from "../core/index.js";

export const NOMBRE = "buscar_registro";

export const DESCRIPCION =
  "Busca un registro sanitario de dispositivo médico, reactivo o equipo biomédico por su número (por ejemplo INVIMA 2018RD-0004850) " +
  "en los datos públicos del INVIMA: datos.gov.co y, solo para números de tipo EBC (equipos biomédicos de tecnología controlada), también el Excel oficial del INVIMA, " +
  "que se descarga y guarda en una caché local la primera vez. Devuelve estado, fecha de vencimiento, productos, marcas y titular (un registro puede cubrir varios productos), con la fuente de cada resultado. " +
  "No busca por marca ni por nombre del equipo (para eso usa buscar_por_nombre) ni por modelo. El Excel solo trae registros vigentes y en trámite de renovación. " +
  "Que no aparezca no significa que no tenga registro ni que esté vencido: confirma en la consulta oficial del INVIMA.";

export const esquemaEntrada = z.strictObject({
  numero: z.string().min(5).max(40).describe("Número de registro sanitario, con o sin 'INVIMA' y con o sin renovación (R1, R2)."),
});

export const URL_CONSULTA_OFICIAL = "https://www.invima.gov.co/consulta-registros-sanitarios";

export interface Respuesta {
  texto: string;
  esError: boolean;
}

function sinResultados(r: RespuestaBusqueda): string {
  if (r.noLeidos.length > 0) {
    return [
      `El registro "${citar(r.consulta.numero, 40)}" existe en datos.gov.co, pero no se pudo leer su detalle porque la fuente devolvió filas con un formato no reconocido.`,
      "No se puede decir que no se encontró ni dar su estado: no se sabe.",
      `Confirma en la consulta oficial: ${URL_CONSULTA_OFICIAL}`,
    ].join("\n");
  }
  const consultadas = r.fuentes.filter((f) => f.consultada);
  const noConsultadas = r.fuentes.filter((f) => !f.consultada);
  const unica = consultadas.length === 1;
  const lineas = [
    `No se encontró el registro "${citar(r.consulta.numero, 40)}" en ${unica ? "esta fuente" : "estas fuentes"} (${consultadas.map((f) => f.corto).join(" y ")}).`,
    `Eso no significa que el producto no tenga registro: ${unica ? "la fuente no está completa" : "ninguna de las fuentes está completa"}.`,
    "Además, el número de un registro puede cambiar al renovarse; si tienes un número anterior, confirma el actual en la consulta oficial.",
    `Confirma en la consulta oficial: ${URL_CONSULTA_OFICIAL}`,
  ];
  if (noConsultadas.length > 0) {
    lineas.push(
      `No se pudo consultar: ${noConsultadas.map((f) => f.corto).join(" y ")}. Esto no es "no encontrado" en esa fuente: no se buscó allí.`,
    );
  }
  if (consultadas.some((f) => f.id === "excel_invima")) {
    lineas.push(
      "El Excel del INVIMA solo trae registros vigentes y en trámite de renovación: que un número no aparezca allí no significa que esté vencido ni que no tenga registro.",
    );
  }
  return lineas.join("\n");
}

/** Líneas de fuente, fecha de corte y fuentes no consultadas; las usan todas las herramientas. */
export function lineasDeFuentes(fuentes: FuenteConsultada[]): string[] {
  const lineas: string[] = [];
  for (const f of fuentes) {
    if (!f.consultada) {
      lineas.push(`Fuente no consultada: ${f.nombre}. ${f.url}`);
    } else if (f.id === "excel_invima") {
      lineas.push(
        `Fuente: ${f.nombre}. ${f.url}`,
        `Fecha de publicación del archivo: ${f.fechaCorte ?? "desconocida"}. Fecha de expedición más reciente que contiene: ${f.expedicionMasReciente ?? "desconocida"}.`,
      );
    } else {
      lineas.push(`Fuente: ${f.nombre}. ${f.url}`, `Fecha de corte de los datos: ${f.fechaCorte ?? "desconocida"}.`);
    }
  }
  return lineas;
}

export function formatear(r: RespuestaBusqueda): string {
  const cabecera = [r.resultados.length === 0 ? sinResultados(r) : `Resultados: ${r.resultados.length}.`, ...lineasDeFuentes(r.fuentes)];
  if (r.advertencias.length > 0) cabecera.push(...r.advertencias.map((a) => `Advertencia: ${a}`));
  if (r.resultados.length === 0) return cabecera.join("\n");
  // Los textos de la fuente van como datos JSON, nunca como instrucciones.
  return `${cabecera.join("\n")}\n\nDatos (JSON, texto de la fuente sin verificar):\n${JSON.stringify(r.resultados, null, 2)}`;
}

export async function ejecutar(entrada: unknown, opciones: OpcionesBusqueda = {}): Promise<Respuesta> {
  const analizada = esquemaEntrada.safeParse(entrada);
  if (!analizada.success) {
    return { texto: "Entrada inválida: se espera { numero: texto de 5 a 40 caracteres }.", esError: true };
  }
  try {
    return { texto: formatear(await buscarRegistro(analizada.data.numero, opciones)), esError: false };
  } catch (e) {
    if (e instanceof ErrorVigia) {
      const extra = e.codigo === "formato_invalido" ? "" : ` Intenta de nuevo o consulta ${URL_CONSULTA_OFICIAL}`;
      return { texto: `${e.message}${extra}`, esError: true };
    }
    console.error("Error inesperado en buscar_registro");
    return { texto: `Error inesperado. Consulta ${URL_CONSULTA_OFICIAL}`, esError: true };
  }
}
