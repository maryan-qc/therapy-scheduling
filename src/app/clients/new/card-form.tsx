"use client";

import { CircleAlertIcon, Loader2Icon, UserPlusIcon } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  CARD_MESSAGES,
  EMPTY_CARD_FORM,
  SESSION_LANGUAGES,
  type CardErrorCode,
  type CardForm,
} from "@/lib/clients/card";
import { draftToCardForm, type IntakeDraft } from "@/lib/clients/intake";
import type { IntakeDraftResponse } from "@/lib/clients/intake-draft";
import { createClientCard, type CardFormState } from "../actions";
import { IntakeDraftPanel } from "./intake-draft-panel";

type FieldName = keyof CardForm;

// Біля якого поля показати помилку (AC-CARD-12); решта — угорі форми (відмова ролі, дублікат дитини, збій збереження).
const ERROR_FIELD: Partial<Record<CardErrorCode, FieldName>> = {
  TYPE_INVALID: "type",
  CLIENT_INVALID: "name",
  CHILD_NAME: "name",
  BIRTH_DATE: "dateOfBirth",
  LANGUAGE: "language",
  GUARDIAN_INVALID: "guardianEmail",
  CLIENT_DUPLICATE: "email",
};
// Друге поле пари «ім'я та email»: повідомлення PM одне на пару, тож його видно під обома полями — користувач бачить
// причину біля кожного поля, яке треба виправити.
const ALSO_INVALID: Partial<Record<CardErrorCode, FieldName[]>> = {
  CLIENT_INVALID: ["email"],
  GUARDIAN_INVALID: ["guardianName"],
};

const INITIAL: CardFormState = { errors: [], values: EMPTY_CARD_FORM };

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p
          id={`${id}-error`}
          className="text-small text-destructive animate-in fade-in-0 duration-150"
          data-testid="field-error"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

// Форма картки: значення керовані станом, тож якщо картку не створено, усе введене лишається у формі (AC-CARD-03,
// AC-CARD-12, AC-CARD-13). Дорослий — email; дитина — ім'я та email опікуна (AC-CARD-01, AC-CARD-02).
// Над формою — панель чернетки з тексту звернення: чернетка замінює всі значення форми, а створює картку лише людина
// цією ж кнопкою «Create client card» з тими самими перевірками (AC-INTAKE-01…05).
// today лишається в пропах (сторінка й тести його передають), але поле дати — текстове: межу «не пізніше за сьогодні»
// перевіряє сервер (validateClientCard, AC-CARD-12).
export function ClientCardForm({
  requestDraft,
  savedDraft,
}: {
  today: string;
  /** replaceDraftId — чернетка, якою форма заповнена зараз: нова чернетка її замінює (ADR 0004). */
  requestDraft: (text: string, replaceDraftId?: string | null) => Promise<IntakeDraftResponse>;
  /** Автозбережена чернетка зі списку клієнтів (ADR 0004): форма відкривається з її полями. */
  savedDraft?: { id: string; values: CardForm } | null;
}) {
  const [state, formAction, pending] = useActionState(createClientCard, INITIAL);
  const [values, setValues] = useState<CardForm>(savedDraft?.values ?? EMPTY_CARD_FORM);
  // id чернетки, з якої заповнено форму: «Create client card» прибирає її зі списку після створення картки.
  const [draftId, setDraftId] = useState<string | null>(savedDraft?.id ?? null);
  // Помилки попереднього «Create client card» не стосуються нових значень із чернетки: ховаємо їх, доки людина
  // не збереже форму знову (новий результат дії — новий об'єкт state, і його помилки знову видно).
  const [draftAppliedOver, setDraftAppliedOver] = useState<CardFormState | null>(null);
  const errors = state === draftAppliedOver ? [] : state.errors;
  const applyDraft = (draft: IntakeDraft, savedId: string | null) => {
    setValues(draftToCardForm(draft));
    setDraftId(savedId);
    setDraftAppliedOver(state);
  };

  const fieldError = (field: FieldName) => {
    const code = errors.find(
      (candidate) => ERROR_FIELD[candidate] === field || ALSO_INVALID[candidate]?.includes(field),
    );
    return code ? CARD_MESSAGES[code] : undefined;
  };
  const fieldProps = (field: FieldName) => ({
    id: `card-${field}`,
    value: values[field],
    "aria-invalid": fieldError(field) ? true : undefined,
    "aria-describedby": fieldError(field) ? `card-${field}-error` : undefined,
  });
  const set = (field: FieldName) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));
  const formErrors = errors.filter((code) => !ERROR_FIELD[code]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  };

  return (
    <Card className="max-w-2xl">
      <CardContent className="flex flex-col gap-6">
        <IntakeDraftPanel requestDraft={(text) => requestDraft(text, draftId)} onDraft={applyDraft} />
        <hr className="border-border" />
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {draftId ? <input type="hidden" name="draft_id" value={draftId} /> : null}
          {formErrors.length > 0 ? (
            <Alert variant="destructive">
              <CircleAlertIcon strokeWidth={1.5} aria-hidden="true" />
              {formErrors.map((code) => (
                <AlertTitle key={code}>{CARD_MESSAGES[code]}</AlertTitle>
              ))}
            </Alert>
          ) : null}

          <Field id="card-type" label="Client type" error={fieldError("type")}>
            <NativeSelect name="type" onChange={set("type")} {...fieldProps("type")}>
              <NativeSelectOption value="">Select…</NativeSelectOption>
              <NativeSelectOption value="adult">Adult</NativeSelectOption>
              <NativeSelectOption value="child">Child</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field id="card-name" label="Name" error={fieldError("name")}>
            <Input name="name" autoComplete="off" onChange={set("name")} {...fieldProps("name")} />
          </Field>
          <Field id="card-dateOfBirth" label="Date of birth" error={fieldError("dateOfBirth")}>
            {/* Текстове поле РРРР-ММ-ДД, а не вбудоване поле дати браузера: те показує дату в локальному форматі
                (19.08.2015), а «Вигляд і тон» PM і «Тоді» AC-INTAKE-01, 02 — РРРР-ММ-ДД (зауваження PM у #53). Без
                inputMode="numeric": цифрова клавіатура на мобільних може не мати «-». */}
            <Input
              name="date_of_birth"
              type="text"
              placeholder="YYYY-MM-DD"
              maxLength={10}
              pattern="\d{4}-\d{2}-\d{2}"
              autoComplete="off"
              className="w-48"
              onChange={set("dateOfBirth")}
              {...fieldProps("dateOfBirth")}
              aria-describedby={
                fieldError("dateOfBirth") ? "card-dateOfBirth-format card-dateOfBirth-error" : "card-dateOfBirth-format"
              }
            />
            <p id="card-dateOfBirth-format" className="text-small text-muted-foreground">
              Format: YYYY-MM-DD
            </p>
          </Field>
          <Field id="card-language" label="Session language" error={fieldError("language")}>
            <NativeSelect name="session_language" onChange={set("language")} {...fieldProps("language")}>
              <NativeSelectOption value="">Select…</NativeSelectOption>
              {SESSION_LANGUAGES.map((language) => (
                <NativeSelectOption key={language} value={language}>
                  {language}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {values.type === "adult" ? (
            <Field id="card-email" label="Email" error={fieldError("email")}>
              <Input name="email" type="email" autoComplete="off" onChange={set("email")} {...fieldProps("email")} />
            </Field>
          ) : null}
          {values.type === "child" ? (
            <>
              <Field id="card-guardianName" label="Guardian name" error={fieldError("guardianName")}>
                <Input
                  name="guardian_name"
                  autoComplete="off"
                  onChange={set("guardianName")}
                  {...fieldProps("guardianName")}
                />
              </Field>
              <Field id="card-guardianEmail" label="Guardian email" error={fieldError("guardianEmail")}>
                <Input
                  name="guardian_email"
                  type="email"
                  autoComplete="off"
                  onChange={set("guardianEmail")}
                  {...fieldProps("guardianEmail")}
                />
              </Field>
            </>
          ) : null}

          <div className="flex items-center gap-2">
            <Button type="submit" disabled={pending} aria-busy={pending || undefined}>
              {pending ? (
                <Loader2Icon className="animate-spin" aria-hidden="true" data-icon="inline-start" />
              ) : (
                <UserPlusIcon aria-hidden="true" data-icon="inline-start" />
              )}
              Create client card
            </Button>
            <Link prefetch={false} href="/clients" className={buttonVariants({ variant: "ghost" })}>
              Cancel
            </Link>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
