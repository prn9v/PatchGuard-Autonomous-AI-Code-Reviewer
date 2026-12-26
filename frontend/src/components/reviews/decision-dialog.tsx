"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export interface DecisionQuestion {
  title: string;
  description: string;
  action: string;
  /** Asks for a text too. `minLength` 0 makes it optional. */
  note?: { label: string; minLength: number };
  onConfirm: (note: string) => void;
}

/** Every decision is confirmed, because none of them can be taken back. */
export function DecisionDialog({ question, onClose }: { question: DecisionQuestion | null; onClose: () => void }) {
  return (
    <AlertDialog open={question !== null} onOpenChange={(open) => !open && onClose()}>
      {question && <Content question={question} />}
    </AlertDialog>
  );
}

function Content({ question: { title, description, action, note, onConfirm } }: { question: DecisionQuestion }) {
  const [text, setText] = useState("");
  const value = text.trim();
  return (
    <AlertDialogContent>
      <AlertDialogTitle>{title}</AlertDialogTitle>
      <AlertDialogDescription>{description}</AlertDialogDescription>
      {note && (
        <div className="grid gap-1.5">
          <Label htmlFor="decision-note">{note.label}</Label>
          <Textarea
            id="decision-note"
            maxLength={1000}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel>Go back</AlertDialogCancel>
        <AlertDialogAction disabled={value.length < (note?.minLength ?? 0)} onClick={() => onConfirm(value)}>
          {action}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
