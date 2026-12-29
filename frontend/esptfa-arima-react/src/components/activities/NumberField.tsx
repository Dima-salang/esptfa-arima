import { Minus, Plus } from "lucide-react";
import { Label } from "@/components/ui/label";
import { clampInteger } from "@/lib/activity-utils";
import { cn } from "@/lib/utils";

interface NumberFieldProps {
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  min: number;
  max: number;
  hint?: string;
  error?: string | null;
  className?: string;
}

/**
 * Whole-number stepper whose text value stays editable while typing.
 * Values are only clamped on blur or submit so partial input never fights
 * the teacher while they type.
 */
export default function NumberField({
  id,
  label,
  value,
  onValueChange,
  min,
  max,
  hint,
  error,
  className,
}: NumberFieldProps) {
  const parsed = Number(value);
  const hasNumber = value.trim() !== "" && Number.isFinite(parsed);
  const current = hasNumber ? Math.trunc(parsed) : min;
  const describedBy = error
    ? `${id}-error`
    : hint
      ? `${id}-hint`
      : undefined;

  const stepBy = (delta: number) => {
    const base = Number.isFinite(parsed) ? parsed : min;
    onValueChange(String(clampInteger(base + delta, min, max)));
  };

  const normalize = () => {
    const numeric = value.trim() === "" ? Number.NaN : Number(value);
    onValueChange(
      String(
        Number.isFinite(numeric)
          ? clampInteger(numeric, min, max)
          : min,
      ),
    );
  };

  return (
    <div className={cn("space-y-2", className)}>
      <Label htmlFor={id} className="text-sm font-bold text-foreground">
        {label}
      </Label>
      <div
        className={cn(
          "flex h-11 items-center rounded-xl border bg-background shadow-sm transition-shadow focus-within:ring-2 focus-within:ring-ring/60",
          error ? "border-destructive" : "border-input",
        )}
      >
        <button
          type="button"
          onClick={() => stepBy(-1)}
          disabled={hasNumber && current <= min}
          aria-label={`Decrease ${label}`}
          className="flex h-full w-10 shrink-0 items-center justify-center rounded-l-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
        >
          <Minus className="h-4 w-4" />
        </button>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(event) =>
            onValueChange(event.target.value.replace(/\D/g, "").slice(0, 3))
          }
          onBlur={normalize}
          onFocus={(event) => event.currentTarget.select()}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className="h-full w-full min-w-0 border-0 bg-transparent p-0 text-center text-base font-bold tabular-nums text-foreground outline-none"
        />
        <button
          type="button"
          onClick={() => stepBy(1)}
          disabled={hasNumber && current >= max}
          aria-label={`Increase ${label}`}
          className="flex h-full w-10 shrink-0 items-center justify-center rounded-r-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-xs font-semibold text-destructive"
        >
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
