import { describe, expect, it } from "vitest";
import {
  activeReadings,
  readingBlockReason,
  readingState,
  totalConsumedM3,
} from "./reading-state";

const base = {
  anulada: false,
  editable: true,
  motivo_bloqueo: null as string | null,
  consumed_m3: "10.00",
};

describe("reading-state", () => {
  it("editable cuando el servidor lo permite", () => {
    expect(readingState(base)).toBe("editable");
    expect(readingBlockReason(base)).toBeNull();
  });

  it("bloqueada por boleta con el motivo del servidor", () => {
    const row = { ...base, editable: false, motivo_bloqueo: "Ya tiene boleta emitida." };
    expect(readingState(row)).toBe("bloqueada");
    expect(readingBlockReason(row)).toBe("Ya tiene boleta emitida.");
  });

  it("bloqueada sin motivo usa el mensaje estándar en español", () => {
    const row = { ...base, editable: false };
    expect(readingBlockReason(row)).toContain("boleta emitida");
  });

  it("anulada tiene prioridad sobre el bloqueo", () => {
    const row = { ...base, anulada: true, editable: false };
    expect(readingState(row)).toBe("anulada");
    expect(readingBlockReason(row)).toBe("La medición está anulada.");
  });

  it("excluye anuladas de la lista vigente y del consumo total", () => {
    const rows = [
      { ...base, consumed_m3: "10.00" },
      { ...base, anulada: true, consumed_m3: "99.00" },
      { ...base, consumed_m3: "5.5" },
    ];
    expect(activeReadings(rows)).toHaveLength(2);
    expect(totalConsumedM3(rows)).toBeCloseTo(15.5);
  });
});
