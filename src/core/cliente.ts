import { z } from "zod";
import { ErrorVigia } from "./errores.js";
import { fechaBogota } from "./fechas.js";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const DOMINIO_DATOS = "www.datos.gov.co";
export const URL_RECURSO = `https://${DOMINIO_DATOS}/resource/y4qt-w6tk.json`;
export const URL_METADATOS = `https://${DOMINIO_DATOS}/api/views/y4qt-w6tk.json`;
export const URL_CONJUNTO = "https://www.datos.gov.co/d/y4qt-w6tk";

export interface OpcionesCliente {
  fetch?: Fetch;
  tiempoLimiteMs?: number;
  maxBytes?: number;
}

const MAX_REDIRECCIONES = 3;

function urlPermitida(url: URL): boolean {
  return url.protocol === "https:" && url.hostname === DOMINIO_DATOS;
}

async function leerLimitado(respuesta: Response, maxBytes: number): Promise<string> {
  const declarado = Number(respuesta.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > maxBytes) {
    throw new ErrorVigia("respuesta_invalida", "La respuesta de la fuente es demasiado grande.");
  }
  if (!respuesta.body) return "";
  const lector = respuesta.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await lector.cancel().catch(() => undefined);
      throw new ErrorVigia("respuesta_invalida", "La respuesta de la fuente es demasiado grande.");
    }
    partes.push(value);
  }
  return Buffer.concat(partes).toString("utf8");
}

async function pedirJson(urlInicial: string, opciones: OpcionesCliente): Promise<unknown> {
  const hacerFetch = opciones.fetch ?? fetch;
  const tiempo = opciones.tiempoLimiteMs ?? 15_000;
  const maxBytes = opciones.maxBytes ?? 5_000_000;
  let url = new URL(urlInicial);
  try {
    for (let i = 0; i <= MAX_REDIRECCIONES; i++) {
      if (!urlPermitida(url)) throw new ErrorVigia("fuente_no_disponible", "La fuente redirigió a un dominio no permitido.");
      const respuesta = await hacerFetch(url.toString(), {
        redirect: "manual",
        signal: AbortSignal.timeout(tiempo),
        headers: { accept: "application/json" },
      });
      if (respuesta.status >= 300 && respuesta.status < 400) {
        const destino = respuesta.headers.get("location");
        await respuesta.body?.cancel().catch(() => undefined);
        if (!destino) throw new ErrorVigia("fuente_no_disponible", "La fuente respondió con una redirección inválida.");
        url = new URL(destino, url);
        continue;
      }
      if (!respuesta.ok) {
        await respuesta.body?.cancel().catch(() => undefined);
        throw new ErrorVigia("fuente_no_disponible", `La fuente respondió con el estado HTTP ${respuesta.status}.`);
      }
      const texto = await leerLimitado(respuesta, maxBytes);
      try {
        return JSON.parse(texto);
      } catch {
        throw new ErrorVigia("respuesta_invalida", "La fuente devolvió una respuesta que no es JSON.");
      }
    }
    throw new ErrorVigia("fuente_no_disponible", "La fuente redirigió demasiadas veces.");
  } catch (e) {
    if (e instanceof ErrorVigia) throw e;
    throw new ErrorVigia("fuente_no_disponible", "No se pudo consultar la fuente (sin conexión o tiempo agotado).");
  }
}

const texto = z.string().max(2000).optional();

export const FilaDatos = z.object({
  expediente: texto,
  registro_sanitario: texto,
  estado_registro: texto,
  fecha_vencimiento: texto,
  grupo: texto,
  prodcuto: texto,
  marca: texto,
  nivel_riesgo: texto,
  titular: texto,
  pais_titular: texto,
  modalidad: texto,
});
export type FilaDatos = z.infer<typeof FilaDatos>;

/** Fila de la consulta agrupada de la búsqueda por nombre (los alias no pueden repetir una columna usada en where). */
export const FilaAgrupada = z.object({
  expediente: texto,
  registro_sanitario: texto,
  estado_registro: texto,
  fecha_vencimiento: texto,
  titular: texto,
  producto_ejemplo: texto,
  marca_ejemplo: texto,
});
export type FilaAgrupada = z.infer<typeof FilaAgrupada>;

/** Filas válidas, cuántas se descartaron por inválidas y cuántas llegaron en total (para comprobar el tope de filas). */
export interface FilasConsultadas<T> {
  filas: T[];
  omitidas: number;
  recibidas: number;
}

/**
 * Valida fila por fila: una fila anómala se descarta y se cuenta, no anula la respuesta. Si la respuesta no es
 * una lista, o hay filas y todas son inválidas, es un cambio de formato de la fuente y falla.
 */
async function consultar<T>(consulta: string, opciones: OpcionesCliente, esquema: z.ZodType<T>): Promise<FilasConsultadas<T>> {
  const url = new URL(URL_RECURSO);
  url.searchParams.set("$query", consulta);
  const json = await pedirJson(url.toString(), opciones);
  if (!Array.isArray(json)) {
    throw new ErrorVigia("respuesta_invalida", "La fuente devolvió datos con un formato inesperado.");
  }
  const filas: T[] = [];
  for (const candidata of json as unknown[]) {
    const analizada = esquema.safeParse(candidata);
    if (analizada.success) filas.push(analizada.data);
  }
  if (json.length > 0 && filas.length === 0) {
    throw new ErrorVigia("respuesta_invalida", "La fuente devolvió datos con un formato inesperado.");
  }
  return { filas, omitidas: json.length - filas.length, recibidas: json.length };
}

export function consultarSoql(consulta: string, opciones: OpcionesCliente = {}): Promise<FilasConsultadas<FilaDatos>> {
  return consultar(consulta, opciones, FilaDatos);
}

export function consultarSoqlAgrupado(consulta: string, opciones: OpcionesCliente = {}): Promise<FilasConsultadas<FilaAgrupada>> {
  return consultar(consulta, opciones, FilaAgrupada);
}

const Metadatos = z.object({ rowsUpdatedAt: z.number().int().positive() });

/** Fecha (AAAA-MM-DD, hora de Colombia) de la última actualización del conjunto, o null si no se pudo obtener. */
export async function obtenerFechaCorte(opciones: OpcionesCliente = {}): Promise<string | null> {
  try {
    const json = await pedirJson(URL_METADATOS, opciones);
    const m = Metadatos.safeParse(json);
    if (!m.success) return null;
    const fecha = new Date(m.data.rowsUpdatedAt * 1000);
    if (Number.isNaN(fecha.getTime())) return null;
    return fechaBogota(fecha);
  } catch {
    return null;
  }
}
