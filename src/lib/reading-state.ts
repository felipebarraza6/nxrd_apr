import type { WaterReading } from "@/lib/api/water";

export type ReadingState = "editable" | "bloqueada" | "anulada";

export const READING_STATE_LABEL: Record<ReadingState, string> = {
  editable: "Editable",
  bloqueada: "Bloqueada por boleta",
  anulada: "Anulada",
};

type ReadingFlags = Pick<WaterReading, "anulada" | "editable">;

export function isVoidedReading(reading: Pick<WaterReading, "anulada">): boolean {
  return reading.anulada === true;
}

/** Estado visible de una medición según los campos calculados por el servidor. */
export function readingState(reading: ReadingFlags): ReadingState {
  if (isVoidedReading(reading)) return "anulada";
  if (reading.editable === false) return "bloqueada";
  return "editable";
}

/** Motivo para mostrar cuando las acciones están deshabilitadas. */
export function readingBlockReason(
  reading: ReadingFlags & Pick<WaterReading, "motivo_bloqueo">,
): string | null {
  const state = readingState(reading);
  if (state === "editable") return null;
  if (state === "anulada") return "La medición está anulada.";
  return (
    reading.motivo_bloqueo ??
    "La medición no se puede modificar porque ya tiene boleta emitida. Anule la boleta con nota de crédito para habilitarla."
  );
}

/** Mediciones vigentes: las anuladas no cuentan en listados de captura ni totales. */
export function activeReadings<T extends Pick<WaterReading, "anulada">>(rows: T[]): T[] {
  return rows.filter((row) => !isVoidedReading(row));
}

/** Consumo total en m³ sin contar mediciones anuladas. */
export function totalConsumedM3(
  rows: Array<Pick<WaterReading, "anulada" | "consumed_m3">>,
): number {
  return activeReadings(rows).reduce((sum, row) => sum + Number(row.consumed_m3 || 0), 0);
}
