import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVIDOR = fileURLToPath(new URL("../dist/mcp/servidor.js", import.meta.url));

/** Llama herramientas con entradas inválidas por stdio contra el servidor compilado; devuelve el texto de cada respuesta. */
async function llamar(llamadas: Array<[string, unknown]>): Promise<string[]> {
  assert.ok(existsSync(SERVIDOR), "falta dist/: corre npm run build antes de npm test");
  const hijo = spawn(process.execPath, [SERVIDOR], { stdio: ["pipe", "pipe", "ignore"] });
  let salida = "";
  hijo.stdout.on("data", (d: Buffer) => (salida += d.toString()));
  const enviar = (m: unknown) => hijo.stdin.write(`${JSON.stringify(m)}\n`);
  enviar({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "prueba", version: "0" } } });
  enviar({ jsonrpc: "2.0", method: "notifications/initialized" });
  llamadas.forEach(([name, args], i) => enviar({ jsonrpc: "2.0", id: i + 2, method: "tools/call", params: { name, arguments: args } }));
  const ultimo = `"id":${llamadas.length + 1}`;
  const inicio = Date.now();
  while (!salida.includes(ultimo) && Date.now() - inicio < 10_000) await new Promise((r) => setTimeout(r, 50));
  hijo.stdin.end();
  hijo.kill();
  const porId = new Map<number, { result?: { content: Array<{ text: string }>; isError?: boolean }; error?: { message: string } }>();
  for (const l of salida.split("\n").filter((x) => x.trim() !== "")) {
    const m = JSON.parse(l) as { id?: number };
    if (m.id !== undefined) porId.set(m.id, m as never);
  }
  return llamadas.map((_, i) => {
    const m = porId.get(i + 2);
    assert.ok(m, "falta la respuesta");
    return m.result ? m.result.content[0]!.text : m.error!.message;
  });
}

// El prefijo "Input validation error: Invalid arguments for tool X:" lo fija el SDK y no se puede cambiar; lo demás es nuestro.
const sinPrefijo = (t: string) => t.replace(/^Input validation error: Invalid arguments for tool \w+: /, "");
const INGLES = /Too small|Too big|Invalid input|Unrecognized|expected string|received|characters\b/;

test("entradas inválidas en las dos herramientas responden en español por stdio", async () => {
  const textos = await llamar([
    ["buscar_registro", { numero: "ab" }],
    ["buscar_registro", {}],
    ["buscar_registro", { numero: 5 }],
    ["buscar_registro", { numero: "2099DM-1234", extra: 1 }],
    ["buscar_por_nombre", { marca: "a" }],
    ["buscar_por_nombre", { marca: "x".repeat(81) }],
    ["buscar_por_nombre", { producto: 7 }],
    ["buscar_por_nombre", {}],
  ]);
  for (const t of textos) {
    assert.match(t, /^Input validation error: /);
    assert.doesNotMatch(sinPrefijo(t), INGLES, t);
  }
  assert.match(textos[0]!, /Demasiado pequeño.*caracteres/);
  assert.match(textos[3]!, /Llave desconocida/);
  assert.match(textos[5]!, /Demasiado grande.*caracteres/);
  assert.match(textos[7]!, /Falta marca o producto/);
});
