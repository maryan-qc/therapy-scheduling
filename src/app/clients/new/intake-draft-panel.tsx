"use client";

import { CircleAlertIcon, CircleCheckIcon, Loader2Icon, SparklesIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ASSISTANT_UNAVAILABLE, INTAKE_HINT, INTAKE_MAX_LENGTH, type IntakeDraft } from "@/lib/clients/intake";
import { DRAFT_SAVED } from "@/lib/clients/drafts";
import type { IntakeDraftResponse } from "@/lib/clients/intake-draft";

export type Notice = { tone: "ok" | "attention"; message: string; saved?: boolean };

/** Що показати після відповіді помічника: чернетка — її повідомлення (+ «Saved to Clients…», якщо її збережено, ADR 0004),
 *  відмова / недоступність / заборона — лише їхнє повідомлення. */
export function draftNotice(response: IntakeDraftResponse): Notice {
  if (response.kind !== "draft") return { tone: "attention", message: response.message };
  return {
    tone: response.draft.status === "ok" ? "ok" : "attention",
    message: response.draft.message,
    saved: (response.draftId ?? null) !== null,
  };
}
type RequestDraft = (text: string) => Promise<IntakeDraftResponse>;
/** draftId — id автозбереженої чернетки (ADR 0004) або null, якщо записати не вдалося. */
type OnDraft = (draft: IntakeDraft, draftId: string | null) => void;

// Запит чернетки: чернетка замінює всю форму (AC-INTAKE-01, 02, 04, 05), відмова, недоступність чи заборона — лише
// повідомлення, форма не змінюється (AC-INTAKE-06, 07, 08, 09).
function useIntakeDraft(requestDraft: RequestDraft, onDraft: OnDraft) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, startTransition] = useTransition();
  const draft = (text: string) =>
    startTransition(async () => {
      // Мережа чи сервер упали — для людини це той самий стан «помічник недоступний» (AC-INTAKE-08).
      const response = await requestDraft(text).catch(
        (): IntakeDraftResponse => ({ kind: "unavailable", message: ASSISTANT_UNAVAILABLE }),
      );
      if (response.kind === "draft") onDraft(response.draft, response.draftId ?? null);
      setNotice(draftNotice(response));
    });
  return { notice, pending, draft };
}

export function IntakeNotice({ notice }: { notice: Notice }) {
  const Icon = notice.tone === "ok" ? CircleCheckIcon : CircleAlertIcon;
  return (
    <Alert role="status" className="animate-in fade-in-0 duration-150">
      <Icon strokeWidth={1.5} aria-hidden="true" />
      <AlertTitle>{notice.message}</AlertTitle>
      {notice.saved ? (
        <AlertDescription data-testid="draft-saved">{DRAFT_SAVED}</AlertDescription>
      ) : null}
    </Alert>
  );
}

// Панель «чернетка з тексту звернення» (openspec/specs/intake-draft). Стоїть поза <form> картки: текст звернення не
// йде в createClientCard і ніде не зберігається. Чернетка заповнює форму (onDraft) і автоматично зберігається в списку
// клієнтів з позначкою «Draft» (ADR 0004); картку створює людина кнопкою «Create client card» (AC-INTAKE-03). Дія — пропом, як action у InsuranceSection: тести не мокають модулі.
export function IntakeDraftPanel({ requestDraft, onDraft }: { requestDraft: RequestDraft; onDraft: OnDraft }) {
  const [text, setText] = useState("");
  const { notice, pending, draft } = useIntakeDraft(requestDraft, onDraft);
  const ButtonIcon = pending ? Loader2Icon : SparklesIcon;

  return (
    // Без aria-labelledby: інакше назва секції («…client's request») збігалася б з підписом поля «Client's request».
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">
        Draft from the client&apos;s request
      </h2>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="intake-text">Client&apos;s request</Label>
        <Textarea
          id="intake-text"
          name="intake_text"
          rows={5}
          maxLength={INTAKE_MAX_LENGTH}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-describedby="intake-hint"
        />
        <p id="intake-hint" className="text-small text-muted-foreground">
          {INTAKE_HINT}
        </p>
      </div>
      <div>
        <Button type="button" variant="outline" onClick={() => draft(text)} disabled={pending} aria-busy={pending || undefined}>
          <ButtonIcon className={pending ? "animate-spin" : undefined} aria-hidden="true" data-icon="inline-start" />
          Draft card from request
        </Button>
      </div>
      {notice ? <IntakeNotice notice={notice} /> : null}
    </section>
  );
}
