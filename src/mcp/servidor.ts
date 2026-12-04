#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { DESCRIPCION_NOMBRE, ejecutarNombre, esquemaEntradaNombre, NOMBRE_NOMBRE } from "./buscar-nombre.js";
import { DESCRIPCION, ejecutar, esquemaEntrada, NOMBRE } from "./herramienta.js";

// El SDK valida inputSchema antes de llamar a nuestras funciones; con la configuración regional los mensajes de
// zod salen en español. Es global del proceso, por eso vive aquí (el ejecutable) y no en src/core.
z.config(z.locales.es());

export function crearServidor(): McpServer {
  const servidor = new McpServer({ name: "vigia-mcp", version: "0.0.0" }, { capabilities: { tools: {} } });
  servidor.registerTool(
    NOMBRE,
    {
      title: "Buscar registro sanitario",
      description: DESCRIPCION,
      inputSchema: esquemaEntrada,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (entrada) => {
      const r = await ejecutar(entrada);
      return { content: [{ type: "text" as const, text: r.texto }], isError: r.esError };
    },
  );
  servidor.registerTool(
    NOMBRE_NOMBRE,
    {
      title: "Buscar registros por marca o nombre del equipo",
      description: DESCRIPCION_NOMBRE,
      inputSchema: esquemaEntradaNombre,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (entrada) => {
      const r = await ejecutarNombre(entrada);
      return { content: [{ type: "text" as const, text: r.texto }], isError: r.esError };
    },
  );
  return servidor;
}

serveStdio(() => crearServidor(), {
  onerror: () => console.error("Error de transporte MCP"),
});
console.error("vigia-mcp listo (stdio)");
