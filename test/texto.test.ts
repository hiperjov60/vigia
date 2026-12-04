import assert from "node:assert/strict";
import { test } from "node:test";
import { campo, citar } from "../src/core/texto.js";

test("citar elimina sin dejar espacio las etiquetas Unicode, el guion blando, U+2060 y los selectores de variación", () => {
  const etiquetas = "\u{E0049}\u{E0047}\u{E004E}\u{E007F}";
  assert.equal(citar(`Vigen${etiquetas}te`), "Vigente");
  assert.equal(citar("equi\u{00AD}po"), "equipo");
  assert.equal(citar("equi\u{2060}po"), "equipo");
  assert.equal(citar("equi\u{FE0F}po\u{E0100}"), "equipo");
  assert.equal(citar("a\u{200B}b\u{202E}c\u{FEFF}d"), "abcd");
});

test("citar sigue colapsando espacios y controles a un espacio", () => {
  assert.equal(citar("uno\n\t dos\u{0000}tres\u{00A0}cuatro"), "uno dos tres cuatro");
  assert.equal(citar("uno \u{00AD} dos"), "uno dos");
});

test("un texto solo de invisibles cuenta como vacío", () => {
  const invisibles = "\u{E0041}\u{00AD}\u{2060}\u{FE0F}\u{200B}";
  assert.equal(citar(invisibles), "sin dato");
  assert.equal(campo(invisibles), null);
  assert.equal(campo("  \n "), null);
  assert.equal(campo(null), null);
  assert.equal(campo(`x${invisibles}y`), "xy");
});
