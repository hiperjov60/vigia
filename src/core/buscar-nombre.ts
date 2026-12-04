import {
  advertenciasDeVigencia,
  esVigente,
  type FuenteConsultada,
  LIMITE_FILAS,
  MAX_RESULTADOS,
  normalizarTexto,
  NOMBRE_DATOS,
  NOMBRE_EXCEL,
  URL_CONSULTA_OFICIAL,
  valor,
  type OpcionesBusqueda,
} from "./buscar.js";
import { consultarSoqlAgrupado, obtenerFechaCorte, URL_CONJUNTO } from "./cliente.js";
import { ErrorVigia } from "./errores.js";
import { fechaBogota, normalizarFecha } from "./fechas.js";
import { obtenerDatosExcel, URL_PAGINA_EXCEL } from "./excel.js";
import { analizarRegistro } from "./registro.js";
import { escaparSoql } from "./soql.js";
import { campo, citar } from "./texto.js";

const MIN_TEXTO = 2;
const MAX_TEXTO = 80;
/** Algunas consultas por texto tardan unos 17 s en datos.gov.co (medido). */
const TIEMPO_LIMITE_NOMBRE_MS = 30_000;

export interface ResultadoNombre {
  registro: string | null;
  estado: string | null;
  fechaVencimiento: string | null;
  titular: string | null;
  producto: string | null;
  marca: string | null;
  fuentes: Array<{ nombre: string; url: string; fechaCorte: string | null }>;
  advertencias: string[];
}

export interface RespuestaNombre {
  consulta: { marca: string | null; producto: string | null };
  resultados: ResultadoNombre[];
  /** Registros distintos encontrados antes de recortar a MAX_RESULTADOS. */
  total: number;
  advertencias: string[];
  fuentes: FuenteConsultada[];
}

/** Sin tildes, en mayúsculas y con los espacios colapsados. */
function plegar(t: string): string {
  return t.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/\s+/g, " ").trim();
}

function normalizarBusqueda(texto: string | undefined, nombre: string): string | null {
  if (texto === undefined) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(texto)) {
    throw new ErrorVigia("formato_invalido", `El texto de ${nombre} tiene caracteres de control; escribe solo letras, números y espacios.`);
  }
  const t = plegar(texto);
  const utiles = t.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  if (utiles < MIN_TEXTO || t.length > MAX_TEXTO) {
    throw new ErrorVigia("formato_invalido", `El texto de ${nombre} debe tener de ${MIN_TEXTO} a ${MAX_TEXTO} caracteres, con al menos ${MIN_TEXTO} letras o dígitos.`);
  }
  return t;
}

function construirConsulta(marca: string | null, producto: string | null): string {
  const condiciones: string[] = [];
  if (marca !== null) condiciones.push(`unaccent(upper(marca)) like '%${escaparSoql(marca)}%'`);
  if (producto !== null) condiciones.push(`unaccent(upper(prodcuto)) like '%${escaparSoql(producto)}%'`);
  return (
    "select expediente, registro_sanitario, estado_registro, fecha_vencimiento, titular, " +
    "min(prodcuto) as producto_ejemplo, min(marca) as marca_ejemplo " +
    `where ${condiciones.join(" and ")} ` +
    "group by expediente, registro_sanitario, estado_registro, fecha_vencimiento, titular " +
    `order by estado_registro desc, registro_sanitario limit ${LIMITE_FILAS}`
  );
}

/** Una fila de una fuente, ya limpia de nulos. */
interface Entrada {
  registro: string;
  estado: string | null;
  fecha: ReturnType<typeof normalizarFecha>;
  titular: string | null;
  producto: string | null;
  marca: string | null;
}

interface Grupo {
  datos: Entrada[];
  excel: Entrada[];
}

/** Misma clave que igualesPartes con renovación; si no se analiza, el texto normalizado. */
function claveDe(registro: string): string {
  const p = analizarRegistro(registro);
  return p ? `P|${p.anio}|${p.tipo}|${p.consecutivo}|${p.renovacion ?? ""}` : `T|${plegar(registro)}`;
}

function difieren(lista: Entrada[]): string[] {
  const campos: Array<[string, (e: Entrada) => string | null]> = [
    ["estado", (e) => e.estado],
    ["fecha de vencimiento", (e) => e.fecha.fecha],
    ["titular", (e) => e.titular],
  ];
  return campos.filter(([, leer]) => new Set(lista.map(leer)).size > 1).map(([n]) => n);
}

export async function buscarPorNombre(
  entrada: { marca?: string; producto?: string },
  opciones: OpcionesBusqueda = {},
): Promise<RespuestaNombre> {
  const marca = normalizarBusqueda(entrada.marca, "la marca");
  const producto = normalizarBusqueda(entrada.producto, "el producto");
  if (marca === null && producto === null) {
    throw new ErrorVigia("formato_invalido", "Escribe una marca, un producto o ambos.");
  }
  const ahora = (opciones.hoy ?? (() => new Date()))();
  const hoy = fechaBogota(ahora);

  const consulta = construirConsulta(marca, producto);
  const [datos, excel] = await Promise.all([
    Promise.all([
      consultarSoqlAgrupado(consulta, { ...opciones, tiempoLimiteMs: opciones.tiempoLimiteMs ?? TIEMPO_LIMITE_NOMBRE_MS }),
      obtenerFechaCorte(opciones),
    ]).then(
      ([r, fechaCorte]) => ({ ok: true as const, filas: r.filas, omitidas: r.omitidas, recibidas: r.recibidas, fechaCorte }),
      (e: unknown) => ({ ok: false as const, e }),
    ),
    obtenerDatosExcel(opciones, ahora),
  ]);
  if (!datos.ok && (!(datos.e instanceof ErrorVigia) || excel.cache === null)) throw datos.e;

  const advertencias: string[] = [];
  const grupos = new Map<string, Grupo>();
  const tomar = (clave: string): Grupo => {
    let g = grupos.get(clave);
    if (!g) grupos.set(clave, (g = { datos: [], excel: [] }));
    return g;
  };

  const datosFuente: FuenteConsultada = { id: "datos_gov_co", nombre: NOMBRE_DATOS, corto: "datos abiertos del INVIMA en datos.gov.co", url: URL_CONJUNTO, fechaCorte: null, consultada: datos.ok };
  if (datos.ok) {
    datosFuente.fechaCorte = datos.fechaCorte;
    if (datos.fechaCorte === null) advertencias.push("No se pudo obtener la fecha de corte de los datos.");
    const sinNumero = new Set<string>();
    let filasSinNumero = 0;
    for (const f of datos.filas) {
      const registro = valor(f.registro_sanitario);
      if (registro === null) {
        const exp = valor(f.expediente);
        if (exp === null) filasSinNumero++;
        else sinNumero.add(exp);
        continue;
      }
      tomar(claveDe(registro)).datos.push({
        registro,
        estado: valor(f.estado_registro),
        fecha: normalizarFecha(valor(f.fecha_vencimiento)),
        titular: valor(f.titular),
        producto: valor(f.producto_ejemplo),
        marca: valor(f.marca_ejemplo),
      });
    }
    const sinNum = sinNumero.size + filasSinNumero;
    if (sinNum > 0) {
      advertencias.push(
        `${sinNum} expediente(s) coincidieron pero no tienen número de registro en la fuente, así que no se listan. ` +
          `Pueden ser expedientes en estudio, negados o abandonados, entre otros; esta búsqueda no dice cuál es el caso de cada uno. Confirma en la consulta oficial: ${URL_CONSULTA_OFICIAL}`,
      );
    }
    if (datos.omitidas > 0) {
      advertencias.push(
        `${datos.omitidas} fila(s) de la fuente tenían un formato no reconocido y se omitieron; podrían corresponder a lo buscado.`,
      );
    }
    if (datos.recibidas >= LIMITE_FILAS) {
      advertencias.push(
        `datos.gov.co devolvió ${LIMITE_FILAS} filas, el tope de la consulta: hay más coincidencias y las cifras son un mínimo. Combina marca y producto para afinar.`,
      );
    }
  } else {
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
    // La caché guarda por registro un máximo de productos y marcas; la coincidencia es sobre lo guardado.
    for (const r of excel.cache.registros) {
      const m = marca === null ? undefined : r.marcas.find((x) => plegar(x).includes(marca));
      const p = producto === null ? undefined : r.productos.find((x) => plegar(x).includes(producto));
      if ((marca !== null && m === undefined) || (producto !== null && p === undefined)) continue;
      tomar(claveDe(r.registro)).excel.push({
        registro: r.registro,
        estado: valor(r.estado ?? undefined),
        fecha: normalizarFecha(r.fechaVencimiento),
        titular: valor(r.titular ?? undefined),
        producto: p ?? r.productos[0] ?? null,
        marca: m ?? r.marcas[0] ?? null,
      });
    }
  }

  // Vigentes primero. Dentro de cada bloque se alternan las fuentes: si no, el recorte dejaría fuera los del Excel.
  const turnos = new Map<string, number>();
  const ordenados = [...grupos.values()]
    .map((g) => {
      const bloque = esVigente((g.datos[0] ?? g.excel[0])?.estado ?? null) === true ? 0 : 1;
      const clave = `${bloque}|${g.datos.length > 0}`;
      const turno = turnos.get(clave) ?? 0;
      turnos.set(clave, turno + 1);
      return { g, bloque, turno };
    })
    .sort((a, b) => a.bloque - b.bloque || a.turno - b.turno)
    .map((x) => x.g);
  const total = ordenados.length;
  if (total > MAX_RESULTADOS) {
    advertencias.push(
      `Hay ${total} registros; se muestran los primeros ${MAX_RESULTADOS} (los vigentes primero) y quedan ${total - MAX_RESULTADOS} fuera. Combina marca y producto para afinar la búsqueda.`,
    );
  }

  const resultados = ordenados.slice(0, MAX_RESULTADOS).map((g): ResultadoNombre => {
    const principal = (g.datos[0] ?? g.excel[0])!;
    const adv: string[] = [];
    const fuentes: ResultadoNombre["fuentes"] = [];
    if (g.datos.length > 0) {
      fuentes.push({ nombre: NOMBRE_DATOS, url: URL_CONJUNTO, fechaCorte: datosFuente.fechaCorte });
      const d = difieren(g.datos);
      if (d.length > 0) adv.push(`Las filas de este registro en datos.gov.co difieren en: ${d.join(", ")}. Se muestra el valor de la primera fila.`);
    }
    if (g.excel.length > 0) {
      fuentes.push({ nombre: NOMBRE_EXCEL, url: URL_PAGINA_EXCEL, fechaCorte: excelFuente.fechaCorte });
      const d = difieren(g.excel);
      if (d.length > 0) adv.push(`Las filas de este registro en el Excel difieren en: ${d.join(", ")}. Se muestra el valor de la primera fila.`);
    }
    if (g.datos.length > 0 && g.excel.length > 0) {
      const a = g.datos[0]!;
      const b = g.excel[0]!;
      const dif: string[] = [];
      if (normalizarTexto(a.estado) !== normalizarTexto(b.estado)) dif.push(`estado: "${citar(a.estado)}" en datos.gov.co y "${citar(b.estado)}" en el Excel`);
      if (a.fecha.fecha !== b.fecha.fecha) dif.push(`vencimiento: ${a.fecha.fecha ?? "sin dato"} en datos.gov.co y ${b.fecha.fecha ?? "sin dato"} en el Excel`);
      if (dif.length > 0) {
        adv.push(`Sale en las dos fuentes con datos distintos (${dif.join("; ")}). Se muestra el valor de datos.gov.co; confirma en la consulta oficial: ${URL_CONSULTA_OFICIAL}`);
      }
    }
    adv.push(...advertenciasDeVigencia(principal.estado, principal.fecha, hoy));
    return {
      registro: campo(principal.registro, 80),
      estado: campo(principal.estado, 80),
      fechaVencimiento: principal.fecha.fecha,
      titular: campo(principal.titular),
      producto: campo(principal.producto),
      marca: campo(principal.marca),
      fuentes,
      advertencias: adv,
    };
  });

  return {
    consulta: { marca, producto },
    resultados,
    total,
    advertencias,
    fuentes: [datosFuente, excelFuente],
  };
}
