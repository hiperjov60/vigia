export {
  buscarRegistro,
  LIMITE_FILAS,
  MAX_MARCAS,
  MAX_PRODUCTOS,
  MAX_RESULTADOS,
  type FuenteConsultada,
  type OpcionesBusqueda,
  type RespuestaBusqueda,
  type ResultadoRegistro,
} from "./buscar.js";
export { buscarPorNombre, type RespuestaNombre, type ResultadoNombre } from "./buscar-nombre.js";
export * from "./errores.js";
export { carpetaCachePorDefecto, type OpcionesExcel } from "./excel.js";
export * from "./registro.js";
export { escaparSoql } from "./soql.js";
export type { Fetch, OpcionesCliente } from "./cliente.js";
export { citar } from "./texto.js";
