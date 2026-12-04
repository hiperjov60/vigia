import { consultarSoql, obtenerFechaCorte, type FilaDatos, type OpcionesCliente, URL_CONJUNTO } from "./cliente.js";
import { ErrorVigia } from "./errores.js";
import { fechaBogota, normalizarFecha } from "./fechas.js";
import { analizarRegistro, igualesPartes, type PartesRegistro } from "./registro.js";
import { escaparSoql } from "./soql.js";
import { campo, citar } from "./texto.js";
import { obtenerDatosExcel, type OpcionesExcel, URL_PAGINA_EXCEL } from "./excel.js";

/** Uso interno de src/core (no está en index.ts). */
export const URL_CONSULTA_OFICIAL = "https://www.invima.gov.co/consulta-registros-sanitarios";

export const LIMITE_FILAS = 1000;
export const MAX_PRODUCTOS = 50;

export interface ResultadoRegistro {
  expediente: string | null;
  registro: string | null;
  partes: PartesRegistro;
  estado: string | null;
  fechaVencimiento: string | null;
  grupo: string | null;
  productos: string[];
  nivelRiesgo: string | null;
  marcas: string[];
  titular: string | null;
  paisTitular: string | null;
  modalidad: string | null;
  advertencias: string[];
  fuente: { nombre: string; url: string; fechaCorte: string | null };
}

export interface FuenteConsultada {
  id: "datos_gov_co" | "excel_invima";
  nombre: string;
  /** Nombre corto para frases. */
  corto: string;
  url: string;
  /** datos.gov.co: última actualización. Excel: fecha de publicación del archivo (Last-Modified). */
  fechaCorte: string | null;
  /** Solo el Excel: fecha de expedición más reciente que contiene. */
  expedicionMasReciente?: string | null;
  consultada: boolean;
}

export interface RespuestaBusqueda {
  consulta: { numero: string; partes: PartesRegistro };
  resultados: ResultadoRegistro[];
  advertencias: string[];
  /** Registros que sí están en datos.gov.co pero cuyo detalle no se pudo leer (filas inválidas omitidas). */
  noLeidos: string[];
  /** Fuente principal (datos.gov.co); se mantiene por compatibilidad. */
  fuente: { nombre: string; url: string; fechaCorte: string | null };
  /** Todas las fuentes que se intentaron: solo datos.gov.co, o también el Excel si el tipo es EBC. */
  fuentes: FuenteConsultada[];
}

export interface OpcionesBusqueda extends OpcionesCliente, OpcionesExcel {
  hoy?: () => Date;
}

export const NOMBRE_DATOS = "INVIMA, registros sanitarios de dispositivos médicos y otras tecnologías, vía datos.gov.co (CC BY-SA 4.0)";
export const NOMBRE_EXCEL = "INVIMA, Base de datos DDMYOT: registros sanitarios vigentes de dispositivos médicos y equipos biomédicos (archivo Excel oficial)";

const COLUMNAS =
  "expediente, registro_sanitario, estado_registro, fecha_vencimiento, grupo, prodcuto, marca, nivel_riesgo, titular, pais_titular, modalidad";

export function valor(v: string | undefined): string | null {
  if (v === undefined) return null;
  const t = v.trim();
  return t === "" || t.toLowerCase() === "null" ? null : t;
}

const RIESGOS: Record<string, string> = { I: "I", II: "II", IIA: "IIa", IIB: "IIb", III: "III" };

function construirConsultaCandidatos(p: PartesRegistro): string {
  const anio = escaparSoql(String(p.anio));
  const tipo = escaparSoql(p.tipo);
  const consecutivo = escaparSoql(p.consecutivo);
  return (
    `select distinct registro_sanitario where registro_sanitario like '%${anio}%' ` +
    `and upper(registro_sanitario) like '%${tipo}%' and registro_sanitario like '%${consecutivo}%' ` +
    `order by registro_sanitario limit ${LIMITE_FILAS}`
  );
}

function construirConsultaDetalle(registros: string[]): string {
  const lista = registros.map((r) => `'${escaparSoql(r)}'`).join(", ");
  return `select distinct ${COLUMNAS} where registro_sanitario in (${lista}) order by registro_sanitario limit ${LIMITE_FILAS}`;
}

export function esVigente(estado: string | null): boolean | null {
  if (estado === null) return null;
  return estado.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase() === "vigente";
}

function enTramiteDeRenovacion(estado: string | null): boolean {
  if (estado === null) return false;
  return estado.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase().startsWith("en tramite renov");
}

const MAX_OTRAS_RENOVACIONES = 10;
export const MAX_RESULTADOS = 50;
export const MAX_MARCAS = 50;

/** Pasa por `campo` cada texto externo del resultado y acota productos y marcas. */
function limpiarResultado(r: ResultadoRegistro): ResultadoRegistro {
  const adv = [...r.advertencias];
  const unicos = (l: string[]): string[] => [...new Set(l.map((t) => campo(t)).filter((t): t is string => t !== null))];
  const marcas = unicos(r.marcas);
  if (marcas.length > MAX_MARCAS) {
    adv.push(`Este registro tiene ${marcas.length} marcas; se muestran las primeras ${MAX_MARCAS}.`);
    marcas.length = MAX_MARCAS;
  }
  return {
    ...r,
    expediente: campo(r.expediente, 80),
    registro: campo(r.registro, 80),
    estado: campo(r.estado, 80),
    grupo: campo(r.grupo),
    productos: unicos(r.productos).slice(0, MAX_PRODUCTOS),
    nivelRiesgo: campo(r.nivelRiesgo, 40),
    marcas,
    titular: campo(r.titular),
    paisTitular: campo(r.paisTitular, 80),
    modalidad: campo(r.modalidad, 120),
    advertencias: adv,
  };
}

/** Limpia los textos y limita la salida; dice cuántos resultados quedaron fuera. */
function acotar(resultados: ResultadoRegistro[], advertencias: string[]): ResultadoRegistro[] {
  if (resultados.length > MAX_RESULTADOS) {
    advertencias.push(
      `Hay ${resultados.length} resultados; se muestran los primeros ${MAX_RESULTADOS} y quedan ${resultados.length - MAX_RESULTADOS} fuera. Escribe el número completo, con año, tipo y renovación.`,
    );
  }
  return resultados.slice(0, MAX_RESULTADOS).map(limpiarResultado);
}

export function advertenciasDeVigencia(estado: string | null, fecha: ReturnType<typeof normalizarFecha>, hoy: string): string[] {
  const adv: string[] = [];
  if (fecha.centinela) adv.push("La fecha de vencimiento de la fuente es un valor de relleno, no una fecha real; se omite.");
  if (fecha.invalida) adv.push("La fecha de vencimiento de la fuente tiene un formato no reconocido; se omite.");
  const vigente = esVigente(estado);
  if (vigente === true && fecha.fecha !== null && fecha.fecha < hoy) {
    adv.push(
      `El estado dice "Vigente" pero la fecha de vencimiento (${fecha.fecha}) ya pasó. El estado manda para saber si está vigente; confirma en la consulta oficial del INVIMA.`,
    );
  }
  if (vigente === false && fecha.fecha !== null && fecha.fecha >= hoy) {
    adv.push(
      `El estado es "${citar(estado)}" aunque la fecha de vencimiento (${fecha.fecha}) es futura. La fecha sola no indica vigencia: el estado manda.`,
    );
  }
  if (enTramiteDeRenovacion(estado) && fecha.fecha !== null && fecha.fecha < hoy) {
    adv.push(
      `La fecha de vencimiento (${fecha.fecha}) ya pasó y la fuente muestra el estado "${citar(estado)}". No se afirma si está vigente o vencido; consulta la fuente oficial del INVIMA: ${URL_CONSULTA_OFICIAL}`,
    );
  }
  return adv;
}

interface ResultadoFuente {
  resultados: ResultadoRegistro[];
  advertencias: string[];
}

async function consultarDatos(
  numero: string,
  partes: PartesRegistro,
  hoy: string,
  opciones: OpcionesBusqueda,
): Promise<ResultadoFuente & { fechaCorte: string | null; noLeidos: string[] }> {
  const [respuestaCandidatos, fechaCorte] = await Promise.all([
    consultarSoql(construirConsultaCandidatos(partes), opciones),
    obtenerFechaCorte(opciones),
  ]);
  const candidatos = respuestaCandidatos.filas;

  const advertencias: string[] = [];
  if (fechaCorte === null) {
    advertencias.push("No se pudo obtener la fecha de corte de los datos.");
  }
  if (respuestaCandidatos.recibidas >= LIMITE_FILAS) {
    advertencias.push(
      `Se alcanzó el límite de ${LIMITE_FILAS} números candidatos; pueden faltar registros. Escribe el número completo, con año y tipo.`,
    );
  }

  const exactos: string[] = [];
  const otrasRenovaciones: string[] = [];
  let sinAnalizar = respuestaCandidatos.omitidas;
  for (const c of candidatos) {
    const reg = valor(c.registro_sanitario);
    const p = reg ? analizarRegistro(reg) : null;
    if (!reg || !p) {
      sinAnalizar++;
      continue;
    }
    if (!igualesPartes(p, partes, partes.renovacion === null)) {
      if (igualesPartes(p, partes, true) && !otrasRenovaciones.includes(reg)) otrasRenovaciones.push(reg);
      continue;
    }
    try {
      escaparSoql(reg);
      if (!exactos.includes(reg)) exactos.push(reg);
    } catch {
      sinAnalizar++;
    }
  }
  if (sinAnalizar > 0) {
    advertencias.push(
      `${sinAnalizar} número(s) candidato(s) de la fuente tenían un formato no reconocido y se omitieron; podrían corresponder a lo buscado.`,
    );
  }

  if (otrasRenovaciones.length > 0) {
    const mostrados = otrasRenovaciones.slice(0, MAX_OTRAS_RENOVACIONES);
    const resto = otrasRenovaciones.length - mostrados.length;
    advertencias.push(
      `La fuente tiene registros con el mismo año, tipo y consecutivo pero otra renovación: ${mostrados.map((m) => citar(m)).join(", ")}${resto > 0 ? ` y ${resto} más` : ""}. ` +
        `No se afirma que sean el mismo registro que ${citar(numero, 40)}; confirma en la consulta oficial del INVIMA: ${URL_CONSULTA_OFICIAL}`,
    );
  }

  let filas: FilaDatos[] = [];
  const noLeidos: string[] = [];
  if (exactos.length > 0) {
    const detalle = await consultarSoql(construirConsultaDetalle(exactos), opciones);
    filas = detalle.filas;
    if (detalle.recibidas >= LIMITE_FILAS) {
      advertencias.push(
        `Se alcanzó el límite de ${LIMITE_FILAS} filas al reunir productos y marcas; pueden faltar productos o marcas de algún registro.`,
      );
    }
    if (detalle.omitidas > 0) {
      advertencias.push(
        `${detalle.omitidas} fila(s) de detalle de la fuente tenían un formato no reconocido y se omitieron; podrían corresponder a lo buscado.`,
      );
      const leidos = new Set(filas.map((f) => valor(f.registro_sanitario)));
      for (const reg of exactos) {
        if (leidos.has(reg)) continue;
        noLeidos.push(reg);
        advertencias.push(
          `El registro ${citar(reg)} existe en datos.gov.co, pero todas sus filas de detalle tenían un formato no reconocido y no se pudieron leer. ` +
            `No se sabe su estado ni su vencimiento; confírmalo en la consulta oficial del INVIMA: ${URL_CONSULTA_OFICIAL}`,
        );
      }
    }
  }

  const grupos = new Map<string, FilaDatos[]>();
  for (const fila of filas) {
    const reg = valor(fila.registro_sanitario);
    if (!reg) continue;
    const p = analizarRegistro(reg);
    if (!p || !igualesPartes(p, partes, partes.renovacion === null)) continue;
    const clave = `${valor(fila.expediente) ?? ""}|${reg}`;
    const lista = grupos.get(clave);
    if (lista) lista.push(fila);
    else grupos.set(clave, [fila]);
  }

  const resultados: ResultadoRegistro[] = [];
  for (const lista of grupos.values()) {
    const primera = lista[0];
    if (!primera) continue;
    const reg = valor(primera.registro_sanitario);
    const partesFila = reg ? analizarRegistro(reg) : null;
    if (!partesFila) continue;
    const adv: string[] = [];
    const distintos: Array<[string, (f: FilaDatos) => string | null]> = [
      ["estado", (f) => valor(f.estado_registro)],
      ["fecha de vencimiento", (f) => valor(f.fecha_vencimiento)],
      ["grupo", (f) => valor(f.grupo)],
      ["nivel de riesgo", (f) => valor(f.nivel_riesgo)],
      ["titular", (f) => valor(f.titular)],
      ["país del titular", (f) => valor(f.pais_titular)],
      ["modalidad", (f) => valor(f.modalidad)],
    ];
    const difieren = distintos.filter(([, leer]) => new Set(lista.map(leer)).size > 1).map(([nombre]) => nombre);
    if (difieren.length > 0) {
      adv.push(`Las filas de este registro difieren en: ${difieren.join(", ")}. Se muestra el valor de la primera fila.`);
    }
    const estado = valor(primera.estado_registro);
    const fecha = normalizarFecha(valor(primera.fecha_vencimiento));
    adv.push(...advertenciasDeVigencia(estado, fecha, hoy));
    const riesgo = valor(primera.nivel_riesgo);
    const productos = [...new Set(lista.map((f) => valor(f.prodcuto)).filter((m): m is string => m !== null))];
    if (productos.length > MAX_PRODUCTOS) {
      adv.push(`Este registro tiene ${productos.length} productos; se muestran los primeros ${MAX_PRODUCTOS}.`);
      productos.length = MAX_PRODUCTOS;
    }
    const marcas = [...new Set(lista.map((f) => valor(f.marca)).filter((m): m is string => m !== null))];
    resultados.push({
      expediente: valor(primera.expediente),
      registro: reg,
      partes: partesFila,
      estado,
      fechaVencimiento: fecha.fecha,
      grupo: valor(primera.grupo),
      productos,
      nivelRiesgo: riesgo === null ? null : (RIESGOS[riesgo.toUpperCase()] ?? riesgo),
      marcas,
      titular: valor(primera.titular),
      paisTitular: valor(primera.pais_titular),
      modalidad: valor(primera.modalidad),
      advertencias: adv,
      fuente: { nombre: NOMBRE_DATOS, url: URL_CONJUNTO, fechaCorte },
    });
  }

  return { resultados, advertencias, fechaCorte, noLeidos };
}

export function normalizarTexto(t: string | null): string | null {
  return t === null ? null : t.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}

export async function buscarRegistro(numero: string, opciones: OpcionesBusqueda = {}): Promise<RespuestaBusqueda> {
  const partes = analizarRegistro(numero);
  if (!partes) {
    throw new ErrorVigia(
      "formato_invalido",
      "No reconozco ese formato de registro. Ejemplos: INVIMA 2018RD-0004850, 2016DM-0015256, INVIMA2005V-001272 R1. " +
        "Los registros sin año (por ejemplo INVIMA V-004111) no están soportados por ahora. " +
        `Puedes consultarlo en la consulta oficial: ${URL_CONSULTA_OFICIAL}`,
    );
  }
  const ahora = (opciones.hoy ?? (() => new Date()))();
  const hoy = fechaBogota(ahora);
  const datosFuente: FuenteConsultada = { id: "datos_gov_co", nombre: NOMBRE_DATOS, corto: "datos abiertos del INVIMA en datos.gov.co", url: URL_CONJUNTO, fechaCorte: null, consultada: true };

  // Esta búsqueda por número solo usa el Excel para los EBC (la búsqueda por nombre lo usa siempre).
  if (partes.tipo !== "EBC") {
    const d = await consultarDatos(numero, partes, hoy, opciones);
    datosFuente.fechaCorte = d.fechaCorte;
    return {
      consulta: { numero, partes },
      resultados: acotar(d.resultados, d.advertencias),
      advertencias: d.advertencias,
      noLeidos: d.noLeidos,
      fuente: { nombre: NOMBRE_DATOS, url: URL_CONJUNTO, fechaCorte: d.fechaCorte },
      fuentes: [datosFuente],
    };
  }

  // EBC: las dos fuentes a la vez; que una falle no tumba la otra.
  const [datos, excel] = await Promise.all([
    consultarDatos(numero, partes, hoy, opciones).then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e }),
    ),
    obtenerDatosExcel(opciones, ahora),
  ]);
  if (!datos.ok && (!(datos.e instanceof ErrorVigia) || excel.cache === null)) throw datos.e;

  const advertencias: string[] = [];
  const resultados: ResultadoRegistro[] = [];
  let fechaCorte: string | null = null;
  if (datos.ok) {
    fechaCorte = datos.v.fechaCorte;
    datosFuente.fechaCorte = fechaCorte;
    advertencias.push(...datos.v.advertencias);
    resultados.push(...datos.v.resultados);
  } else {
    datosFuente.consultada = false;
    advertencias.push(
      `No se pudo consultar datos.gov.co. ${(datos.e as ErrorVigia).message} Esa fuente no se consultó: el resultado no dice nada sobre ella.`,
    );
  }

  const excelFuente: FuenteConsultada = {
    id: "excel_invima",
    nombre: NOMBRE_EXCEL,
    corto: "Excel oficial del INVIMA",
    url: URL_PAGINA_EXCEL,
    fechaCorte: excel.cache?.publicadoEn ?? null,
    expedicionMasReciente: excel.cache?.expedicionMasReciente ?? null,
    consultada: excel.cache !== null,
  };
  advertencias.push(...excel.advertencias);
  if (excel.cache) {
    const otras: string[] = [];
    for (const r of excel.cache.registros) {
      const p = analizarRegistro(r.registro);
      if (!p) continue;
      if (!igualesPartes(p, partes, partes.renovacion === null)) {
        if (igualesPartes(p, partes, true) && !otras.includes(r.registro)) otras.push(r.registro);
        continue;
      }
      const adv: string[] = [];
      if (r.difieren.length > 0) {
        adv.push(`Las filas de este registro difieren en: ${r.difieren.join(", ")}. Se muestra el valor de la primera fila.`);
      }
      const fecha = normalizarFecha(r.fechaVencimiento);
      adv.push(...advertenciasDeVigencia(r.estado, fecha, hoy));
      if (r.totalProductos > MAX_PRODUCTOS) {
        adv.push(`Este registro tiene ${r.totalProductos} productos; se muestran los primeros ${Math.min(r.productos.length, MAX_PRODUCTOS)}.`);
      }
      resultados.push({
        expediente: r.expediente,
        registro: r.registro,
        partes: p,
        estado: r.estado,
        fechaVencimiento: fecha.fecha,
        grupo: r.grupo,
        productos: r.productos.slice(0, MAX_PRODUCTOS),
        nivelRiesgo: r.nivelRiesgo === null ? null : (RIESGOS[r.nivelRiesgo.toUpperCase()] ?? r.nivelRiesgo),
        marcas: r.marcas,
        titular: r.titular,
        paisTitular: r.paisTitular,
        modalidad: r.modalidad,
        advertencias: adv,
        fuente: { nombre: NOMBRE_EXCEL, url: URL_PAGINA_EXCEL, fechaCorte: excelFuente.fechaCorte },
      });
    }
    if (otras.length > 0) {
      const mostrados = otras.slice(0, MAX_OTRAS_RENOVACIONES);
      const resto = otras.length - mostrados.length;
      advertencias.push(
        `El Excel del INVIMA tiene registros con el mismo año, tipo y consecutivo pero otra renovación: ${mostrados.map((m) => citar(m)).join(", ")}${resto > 0 ? ` y ${resto} más` : ""}. ` +
          `No se afirma que sean el mismo registro que ${citar(numero, 40)}; confirma en la consulta oficial del INVIMA: ${URL_CONSULTA_OFICIAL}`,
      );
    }
  }

  // Un registro en ambas fuentes: se muestran los dos y se advierte si difieren.
  // Se compara solo lo que se muestra, para que las advertencias también queden acotadas.
  const mostrados = acotar(resultados, advertencias);
  const deDatos = mostrados.filter((r) => r.fuente.url === URL_CONJUNTO);
  for (const x of mostrados.filter((r) => r.fuente.url === URL_PAGINA_EXCEL)) {
    for (const d of deDatos) {
      if (!igualesPartes(d.partes, x.partes, false)) continue;
      const diferencias: string[] = [];
      if (normalizarTexto(citar(d.estado)) !== normalizarTexto(citar(x.estado))) diferencias.push(`estado: "${citar(d.estado)}" en datos.gov.co y "${citar(x.estado)}" en el Excel`);
      if (d.fechaVencimiento !== x.fechaVencimiento) {
        diferencias.push(`vencimiento: ${d.fechaVencimiento ?? "sin dato"} en datos.gov.co y ${x.fechaVencimiento ?? "sin dato"} en el Excel`);
      }
      if (diferencias.length > 0) {
        advertencias.push(
          `El registro ${citar(x.registro)} sale en las dos fuentes con datos distintos (${diferencias.join("; ")}). Se muestran ambos; confirma en la consulta oficial del INVIMA: ${URL_CONSULTA_OFICIAL}`,
        );
      }
    }
  }

  return {
    consulta: { numero, partes },
    resultados: mostrados,
    advertencias,
    noLeidos: datos.ok ? datos.v.noLeidos : [],
    fuente: { nombre: NOMBRE_DATOS, url: URL_CONJUNTO, fechaCorte },
    fuentes: [datosFuente, excelFuente],
  };
}
