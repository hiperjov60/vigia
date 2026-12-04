import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { buscarPorNombre } from "../src/core/index.js";
import { obtenerDatosExcel } from "../src/core/excel.js";
import { fetchFalso, fila, HOY, json } from "./ayudas.js";
import { crearXlsx, filaEbc } from "./xlsx-ayudas.js";

const ESPERA = 30;
const MAS_OCHO_DIAS = () => new Date(HOY().getTime() + 8 * 86_400_000);
const MAS_SEIS_MIN = () => new Date(HOY().getTime() + 6 * 60_000);
const bueno = () => new Response(new Uint8Array(crearXlsx({ filas: [filaEbc()] })), { headers: { "last-modified": "Fri, 21 Nov 2025 15:00:00 GMT" } });

async function carpeta(t: TestContext): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "vigia-prueba-"));
  t.after(() => rm(d, { recursive: true, force: true }));
  return d;
}

/** Un INVIMA que no contesta hasta que la prueba lo libera. */
function colgado(t: TestContext) {
  const pendientes: ((r: Response) => void)[] = [];
  const f = fetchFalso({ excel: () => new Promise<Response>((r) => pendientes.push(r)) });
  const liberar = (r: () => Response) => pendientes.splice(0).forEach((p) => p(r()));
  t.after(() => liberar(() => new Response("x", { status: 503 })));
  return { f, liberar };
}

const descargas = (f: { llamadas: string[] }) => f.llamadas.filter((u) => u.includes("invima.gov.co")).length;
const opc = (c: string, f: ReturnType<typeof fetchFalso>) => ({ fetch: f, carpetaCache: c, esperaExcelMs: ESPERA });

test("INVIMA colgado sin copia: responde a tiempo sin Excel y dice que no se consultó", async (t) => {
  const c = await carpeta(t);
  const { f } = colgado(t);
  const ini = Date.now();
  const r = await obtenerDatosExcel(opc(c, f), HOY());
  assert.ok(Date.now() - ini < 2000);
  assert.equal(r.cache, null);
  assert.match(r.advertencias[0]!, /segundo plano/);
  assert.match(r.advertencias[0]!, /no se consultó/);
  assert.match(r.advertencias[0]!, /un minuto/);
});

test("INVIMA colgado con copia vieja: usa la copia con su fecha", async (t) => {
  const c = await carpeta(t);
  await obtenerDatosExcel({ ...opc(c, fetchFalso({ excel: bueno })), esperaExcelMs: 5000 }, HOY());
  const { f } = colgado(t);
  const r = await obtenerDatosExcel(opc(c, f), MAS_OCHO_DIAS());
  assert.equal(r.cache!.registros.length, 1);
  assert.match(r.advertencias[0]!, /copia local descargada el 2026-12-04/);
  assert.match(r.advertencias[0]!, /segundo plano/);
});

test("la descarga que termina después deja la caché y la siguiente consulta la usa sin descargar", async (t) => {
  const c = await carpeta(t);
  const { f, liberar } = colgado(t);
  const lenta = await obtenerDatosExcel(opc(c, f), HOY());
  assert.equal(lenta.cache, null);
  liberar(bueno);
  const fin = await obtenerDatosExcel({ ...opc(c, f), esperaExcelMs: 5000 }, HOY()); // comparte la descarga en curso
  assert.equal(fin.cache!.registros.length, 1);
  assert.deepEqual(await readdir(c), ["excel-ebc.json"]);
  const g = fetchFalso({});
  const sig = await obtenerDatosExcel(opc(c, g), HOY());
  assert.equal(sig.cache!.registros.length, 1);
  assert.deepEqual(sig.advertencias, []);
  assert.equal(descargas(g), 0);
  assert.equal(descargas(f), 1);
});

test("dos llamadas durante el cuelgue comparten una sola descarga y cada una tiene su tope", async (t) => {
  const c = await carpeta(t);
  const { f } = colgado(t);
  const [a, b] = await Promise.all([obtenerDatosExcel(opc(c, f), HOY()), obtenerDatosExcel(opc(c, f), HOY())]);
  assert.equal(a.cache, null);
  assert.equal(b.cache, null);
  assert.equal(descargas(f), 1);
});

test("archivo ilegible: varias búsquedas, una sola descarga; pasados 5 minutos reintenta", async (t) => {
  const c = await carpeta(t);
  const f = fetchFalso({ excel: () => new Response("esto no es un xlsx") });
  for (let i = 0; i < 3; i++) {
    const r = await obtenerDatosExcel(opc(c, f), HOY());
    assert.equal(r.cache, null);
    assert.match(r.advertencias[0]!, /no se consultó/);
    if (i > 0) assert.match(r.advertencias[0]!, /unos minutos/);
  }
  assert.equal(descargas(f), 1);
  await obtenerDatosExcel(opc(c, f), MAS_SEIS_MIN());
  assert.equal(descargas(f), 2);
});

test("un reloj que retrocede no cuenta como fallo recordado", async (t) => {
  const c = await carpeta(t);
  const f = fetchFalso({});
  await obtenerDatosExcel(opc(c, f), HOY());
  await obtenerDatosExcel(opc(c, f), new Date(HOY().getTime() - 60_000));
  assert.equal(descargas(f), 2);
});

test("la memoria de fallos tiene tope: una carpeta olvidada vuelve a intentarse", async (t) => {
  const base = await carpeta(t);
  const f = fetchFalso({});
  for (let i = 0; i < 12; i++) await obtenerDatosExcel(opc(join(base, `c${i}`), f), HOY());
  assert.equal(descargas(f), 12);
  await obtenerDatosExcel(opc(join(base, "c0"), f), HOY());
  assert.equal(descargas(f), 13);
  await obtenerDatosExcel(opc(join(base, "c11"), f), HOY());
  assert.equal(descargas(f), 13);
});

test("carpeta de caché no escribible: una sola descarga y se usa la copia en memoria", async (t) => {
  const base = await carpeta(t);
  await writeFile(join(base, "archivo"), "x");
  const c = join(base, "archivo", "cache"); // no se puede crear dentro de un archivo
  const f = fetchFalso({ excel: bueno });
  const a = await obtenerDatosExcel(opc(c, f), HOY());
  const b = await obtenerDatosExcel(opc(c, f), HOY());
  assert.equal(a.cache!.registros.length, 1);
  assert.equal(b.cache!.registros.length, 1);
  assert.deepEqual(b.advertencias, []);
  assert.equal(descargas(f), 1);
  // pasados 7 días se trata como copia vieja: reintenta y, si falla, la usa con advertencia
  const g = fetchFalso({});
  const v = await obtenerDatosExcel(opc(c, g), MAS_OCHO_DIAS());
  assert.equal(v.cache!.registros.length, 1);
  assert.match(v.advertencias[0]!, /copia local descargada/);
});

test("buscar_por_nombre devuelve los datos de datos.gov.co aunque el Excel se cuelgue", async (t) => {
  const c = await carpeta(t);
  const f2 = fetchFalso({
    datos: () => json([{ ...fila(), producto_ejemplo: "EQUIPO DE EJEMPLO", marca_ejemplo: "MARCA UNO" }]),
    excel: () => new Promise<Response>(() => undefined),
  });
  const r = await buscarPorNombre({ marca: "uno" }, { fetch: f2, hoy: HOY, carpetaCache: c, esperaExcelMs: ESPERA });
  assert.equal(r.resultados.length, 1);
  assert.ok(r.advertencias.some((a) => /Excel del INVIMA/.test(a) && /no se consultó/.test(a)));
});
