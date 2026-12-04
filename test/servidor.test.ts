import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVIDOR = fileURLToPath(new URL("../dist/mcp/servidor.js", import.meta.url));

test("el servidor compilado responde initialize y tools/list, y stdout solo trae protocolo", async () => {
  assert.ok(existsSync(SERVIDOR), "falta dist/: corre npm run build antes de npm test");
  const hijo = spawn(process.execPath, [SERVIDOR], { stdio: ["pipe", "pipe", "pipe"] });
  let salida = "";
  hijo.stdout.on("data", (d: Buffer) => (salida += d.toString()));
  const enviar = (m: unknown) => hijo.stdin.write(`${JSON.stringify(m)}\n`);

  enviar({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "prueba", version: "0" } },
  });
  enviar({ jsonrpc: "2.0", method: "notifications/initialized" });
  enviar({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });

  const inicio = Date.now();
  while (!salida.includes('"id":2') && Date.now() - inicio < 10_000) await new Promise((r) => setTimeout(r, 50));
  hijo.stdin.end();
  hijo.kill();

  const lineas = salida.split("\n").filter((l) => l.trim() !== "");
  assert.ok(lineas.length >= 2);
  const mensajes = lineas.map((l) => JSON.parse(l) as { jsonrpc?: string; id?: number; result?: any });
  for (const m of mensajes) assert.equal(m.jsonrpc, "2.0");
  const init = mensajes.find((m) => m.id === 1);
  assert.ok(init?.result?.serverInfo);
  const lista = mensajes.find((m) => m.id === 2)?.result?.tools as Array<{ name: string; annotations?: { readOnlyHint?: boolean }; inputSchema?: { additionalProperties?: boolean } }>;
  assert.deepEqual(lista.map((h) => h.name).sort(), ["buscar_por_nombre", "buscar_registro"]);
  for (const h of lista) {
    assert.equal(h.annotations?.readOnlyHint, true);
    assert.equal(h.inputSchema?.additionalProperties, false);
  }
});
