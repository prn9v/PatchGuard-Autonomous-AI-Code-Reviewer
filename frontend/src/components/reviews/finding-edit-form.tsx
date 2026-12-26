"use client";

import { type FormEvent, useId, useState } from "react";
import { FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SEVERITY } from "@/lib/review-labels";
import { type Finding, type FindingEdit, SEVERITIES, type Severity } from "@/types/api";

const TEXTS = [
  { name: "description", label: "Description", minLength: 40 },
  { name: "impact", label: "Impact", minLength: 10 },
  { name: "suggestedFix", label: "Suggested fix", minLength: 0 },
] as const;

/** Sends only what changed. The server checks lengths, lines and evidence again. */
export function FindingEditForm({
  finding,
  pending,
  error,
  onSave,
  onCancel,
}: {
  finding: Finding;
  pending: boolean;
  error: string | null;
  onSave: (edit: FindingEdit) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [severity, setSeverity] = useState<Severity>(finding.severity);
  const [unchanged, setUnchanged] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    const next = {
      title: text("title"),
      description: text("description"),
      impact: text("impact"),
      suggestedFix: text("suggestedFix") || null,
      lineNumber: Number(text("lineNumber")),
      endLine: Number(text("endLine")),
      severity,
    };
    const changed = Object.entries(next).filter(([key, value]) => value !== finding[key as keyof typeof next]);
    setUnchanged(changed.length === 0);
    if (changed.length > 0) onSave({ findingId: finding.id, ...Object.fromEntries(changed) });
  };

  const message = unchanged ? "Nothing is changed yet." : error;
  return (
    <form onSubmit={submit} aria-label={`Edit “${finding.title}”`} className="grid gap-4 rounded-md border bg-background p-4">
      <FormField id={`${id}-title`} name="title" label="Title" defaultValue={finding.title} required minLength={8} maxLength={200} />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="grid gap-1.5">
          <Label id={`${id}-severity`}>Severity</Label>
          <Select value={severity} onValueChange={(value) => setSeverity(value as Severity)}>
            <SelectTrigger aria-labelledby={`${id}-severity`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SEVERITIES.map((value) => (
                <SelectItem key={value} value={value}>
                  {SEVERITY[value].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <FormField id={`${id}-line`} name="lineNumber" label="First line" type="number" min={1} required defaultValue={finding.lineNumber} />
        <FormField id={`${id}-end`} name="endLine" label="Last line" type="number" min={1} required defaultValue={finding.endLine} />
      </div>
      {TEXTS.map(({ name, label, minLength }) => (
        <div key={name} className="grid gap-1.5">
          <Label htmlFor={`${id}-${name}`}>{label}</Label>
          <Textarea
            id={`${id}-${name}`}
            name={name}
            required={minLength > 0}
            minLength={minLength || undefined}
            maxLength={name === "impact" ? 2000 : 4000}
            defaultValue={finding[name] ?? ""}
          />
        </div>
      ))}
      {message && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          Save changes
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Discard
        </Button>
      </div>
    </form>
  );
}
