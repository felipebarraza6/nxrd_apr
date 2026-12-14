"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, History, Lock, Pencil, Ban } from "lucide-react";
import { AnimatedOverlay } from "@/components/ui/animated-overlay";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, formatFieldErrors } from "@/lib/api/client";
import {
  fetchReadingHistory,
  updateReading,
  voidReading,
  type ReadingAuditEntry,
  type WaterReading,
} from "@/lib/api/water";
import {
  READING_STATE_LABEL,
  readingBlockReason,
  readingState,
  type ReadingState,
} from "@/lib/reading-state";
import { useToast } from "@/lib/store/toast";

export const MOTIVO_MAX_LENGTH = 500;

const STATE_TONE: Record<ReadingState, BadgeTone> = {
  editable: "success",
  bloqueada: "warning",
  anulada: "muted",
};

const FIELD_LABEL: Record<string, string> = {
  current_reading: "Lectura actual",
  previous_reading: "Lectura anterior",
  consumed_m3: "Consumo (m³)",
  period: "Período",
  meter_id: "Medidor",
  anulada: "Anulada",
};

/** Mensaje en español para mostrar al usuario ante un error de la API. */
export function readingErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const fields = formatFieldErrors(err);
    if (fields.motivo) return fields.motivo;
    if (err.status === 405) {
      return "Esta acción ya no está disponible. Usa «Anular medición».";
    }
    if (err.message) return err.message;
  }
  return "No se pudo completar la operación. Intenta de nuevo.";
}

function motivoValidationError(motivo: string): string | null {
  const trimmed = motivo.trim();
  if (!trimmed) return "Indica el motivo.";
  if (trimmed.length > MOTIVO_MAX_LENGTH) {
    return "El motivo no puede superar " + MOTIVO_MAX_LENGTH + " caracteres.";
  }
  return null;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" });
}

function invalidateReadings(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ["water", "readings"] });
  queryClient.invalidateQueries({ queryKey: ["water", "meters"] });
}

/** Insignia de estado: Editable, Bloqueada por boleta o Anulada. */
export function ReadingStateBadge({ reading }: { reading: WaterReading }) {
  const state = readingState(reading);
  return (
    <Badge tone={STATE_TONE[state]} dot>
      {READING_STATE_LABEL[state]}
    </Badge>
  );
}

const MOTIVO_TEXTAREA_CLASS =
  "min-h-[72px] w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-azul/40";

function MotivoField({
  value,
  onChange,
  error,
  id,
}: {
  value: string;
  onChange: (next: string) => void;
  error: string | null;
  id: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        Motivo (obligatorio)
      </label>
      <textarea
        id={id}
        value={value}
        maxLength={MOTIVO_MAX_LENGTH}
        onChange={(e) => onChange(e.target.value)}
        className={MOTIVO_TEXTAREA_CLASS}
        placeholder="Ej.: lectura mal digitada en terreno"
        aria-invalid={error ? true : undefined}
      />
      {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
    </div>
  );
}

const PANEL_CLASS =
  "w-full max-h-[90vh] overflow-y-auto rounded-t-2xl border border-border bg-background p-4 shadow-xl sm:max-w-lg sm:rounded-2xl sm:p-6";

function Overlay({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <AnimatedOverlay
      open={open}
      onClose={onClose}
      zIndex="z-[75]"
      panelClassName="flex items-end justify-center p-0 sm:items-center sm:p-4"
    >
      <div className={PANEL_CLASS}>{children}</div>
    </AnimatedOverlay>
  );
}

function ReadingSummary({ reading }: { reading: WaterReading }) {
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      Medidor {reading.meter_number} · período {reading.period}
      {reading.client_name ? " · " + reading.client_name : ""}
    </p>
  );
}

/** Edición de la lectura actual; pide motivo y deja el cambio en el historial. */
export function ReadingEditDialog({
  reading,
  open,
  onClose,
}: {
  reading: WaterReading;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(String(Number(reading.current_reading)));
  const [motivo, setMotivo] = useState("");
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const motivoError = touched ? motivoValidationError(motivo) : null;
  const min = Number(reading.previous_reading);
  const numeric = Number(value);
  const valueError =
    value === "" || Number.isNaN(numeric)
      ? "Ingresa la lectura actual."
      : numeric < min
        ? "La lectura no puede ser menor que la anterior (" + min + ")."
        : null;

  const mutation = useMutation({
    mutationFn: () =>
      updateReading(reading.id, { current_reading: value, motivo: motivo.trim() }),
    onSuccess: () => {
      invalidateReadings(queryClient);
      queryClient.invalidateQueries({ queryKey: ["water", "reading-history", reading.id] });
      toast.success("Lectura corregida");
      onClose();
    },
    onError: (err) => setServerError(readingErrorMessage(err)),
  });

  return (
    <Overlay open={open} onClose={onClose}>
      <h2 className="text-base font-semibold">Corregir lectura</h2>
      <ReadingSummary reading={reading} />
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          setServerError(null);
          if (valueError || motivoValidationError(motivo)) return;
          if (mutation.isPending) return;
          mutation.mutate();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={"edit-current-" + reading.id}
            className="text-xs font-medium text-muted-foreground"
          >
            Lectura actual (m³)
          </label>
          <Input
            id={"edit-current-" + reading.id}
            type="number"
            step="0.01"
            inputMode="decimal"
            min={min}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="h-11 text-base tabular-nums"
          />
          {touched && valueError ? (
            <p className="text-xs font-medium text-destructive">{valueError}</p>
          ) : (
            <p className="text-xs text-muted-foreground">Lectura anterior: {min}</p>
          )}
        </div>
        <MotivoField
          id={"edit-motivo-" + reading.id}
          value={motivo}
          onChange={setMotivo}
          error={motivoError}
        />
        {serverError ? (
          <p className="flex items-start gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {serverError}
          </p>
        ) : null}
        <div className="mt-2 flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" isLoading={mutation.isPending} disabled={mutation.isPending}>
            Guardar corrección
          </Button>
        </div>
      </form>
    </Overlay>
  );
}

/** Confirmación de anulación con motivo obligatorio. */
export function ReadingVoidDialog({
  reading,
  open,
  onClose,
}: {
  reading: WaterReading;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [motivo, setMotivo] = useState("");
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const motivoError = touched ? motivoValidationError(motivo) : null;

  const mutation = useMutation({
    mutationFn: () => voidReading(reading.id, motivo.trim()),
    onSuccess: () => {
      invalidateReadings(queryClient);
      queryClient.invalidateQueries({ queryKey: ["water", "reading-history", reading.id] });
      toast.success("Medición anulada");
      onClose();
    },
    onError: (err) => setServerError(readingErrorMessage(err)),
  });

  return (
    <Overlay open={open} onClose={onClose}>
      <h2 className="text-base font-semibold">Anular medición</h2>
      <ReadingSummary reading={reading} />
      <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-muted-foreground">
        La medición quedará anulada y no se considerará en la facturación ni en el consumo.
        El registro y su historial se conservan.
      </p>
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          setServerError(null);
          if (motivoValidationError(motivo)) return;
          if (mutation.isPending) return;
          mutation.mutate();
        }}
      >
        <MotivoField
          id={"void-motivo-" + reading.id}
          value={motivo}
          onChange={setMotivo}
          error={motivoError}
        />
        {serverError ? (
          <p className="flex items-start gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {serverError}
          </p>
        ) : null}
        <div className="mt-2 flex flex-col-reverse gap-2 border-t border-border pt-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            variant="danger"
            isLoading={mutation.isPending}
            disabled={mutation.isPending}
          >
            Anular medición
          </Button>
        </div>
      </form>
    </Overlay>
  );
}

function changedFields(entry: ReadingAuditEntry): string[] {
  const lines: string[] = [];
  const before = entry.valores_anteriores ?? {};
  const after = entry.valores_nuevos ?? {};
  for (const key of Object.keys(after)) {
    const label = FIELD_LABEL[key];
    if (!label) continue;
    if (key === "anulada") {
      if (after[key] === true) lines.push("Medición anulada");
      continue;
    }
    if (String(before[key] ?? "") === String(after[key] ?? "")) continue;
    const prev = before[key] == null || before[key] === "" ? "—" : String(before[key]);
    lines.push(label + ": " + prev + " → " + String(after[key]));
  }
  return lines;
}

/** Historial de auditoría de una medición: quién, cuándo, motivo y qué cambió. */
export function ReadingHistoryDialog({
  reading,
  open,
  onClose,
}: {
  reading: WaterReading;
  open: boolean;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ["water", "reading-history", reading.id],
    queryFn: () => fetchReadingHistory(reading.id),
    enabled: open,
  });
  const entries = query.data ?? [];

  return (
    <Overlay open={open} onClose={onClose}>
      <h2 className="text-base font-semibold">Historial de la medición</h2>
      <ReadingSummary reading={reading} />
      <div className="mt-4 flex flex-col gap-2">
        {query.isLoading ? (
          Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)
        ) : query.isError ? (
          <p className="flex items-start gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            No se pudo cargar el historial. Intenta de nuevo.
          </p>
        ) : entries.length === 0 ? (
          <p className="rounded-xl border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            Esta medición no tiene ediciones ni anulaciones registradas.
          </p>
        ) : (
          entries.map((entry, index) => (
            <div key={index} className="rounded-xl border border-border bg-card p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={entry.accion === "anulacion" ? "danger" : "primary"}>
                  {entry.accion === "anulacion" ? "Anulación" : "Edición"}
                </Badge>
                <span className="text-muted-foreground">{formatDateTime(entry.fecha)}</span>
              </div>
              <p className="mt-2 font-medium">{entry.usuario || "Usuario desconocido"}</p>
              <p className="mt-1 text-muted-foreground">Motivo: {entry.motivo}</p>
              {changedFields(entry).map((line) => (
                <p key={line} className="mt-1 tabular-nums">
                  {line}
                </p>
              ))}
            </div>
          ))
        )}
      </div>
      <div className="mt-5 flex justify-end border-t border-border pt-3">
        <Button variant="outline" size="sm" onClick={onClose}>
          Cerrar
        </Button>
      </div>
    </Overlay>
  );
}

type ActiveDialog = "edit" | "void" | "history" | null;

/**
 * Acciones de una medición: editar, anular y ver historial.
 * Editar y anular se deshabilitan cuando no es editable y muestran el motivo.
 */
export function ReadingActions({ reading }: { reading: WaterReading }) {
  const [dialog, setDialog] = useState<ActiveDialog>(null);
  const state = readingState(reading);
  const blockReason = readingBlockReason(reading);
  const disabled = state !== "editable";
  const close = () => setDialog(null);

  return (
    <div className="mt-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span title={blockReason ?? undefined}>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            aria-label="Corregir lectura"
            onClick={() => setDialog("edit")}
          >
            <Pencil className="h-3.5 w-3.5" />
            Corregir
          </Button>
        </span>
        <span title={blockReason ?? undefined}>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            aria-label="Anular medición"
            onClick={() => setDialog("void")}
          >
            <Ban className="h-3.5 w-3.5" />
            Anular
          </Button>
        </span>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="Ver historial de la medición"
          onClick={() => setDialog("history")}
        >
          <History className="h-3.5 w-3.5" />
          Historial
        </Button>
      </div>
      {blockReason && state === "bloqueada" ? (
        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Lock className="mt-0.5 h-3 w-3 shrink-0" />
          {blockReason}
        </p>
      ) : null}
      {dialog === "edit" ? (
        <ReadingEditDialog reading={reading} open onClose={close} />
      ) : null}
      {dialog === "void" ? (
        <ReadingVoidDialog reading={reading} open onClose={close} />
      ) : null}
      {dialog === "history" ? (
        <ReadingHistoryDialog reading={reading} open onClose={close} />
      ) : null}
    </div>
  );
}
