"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select } from "@/components/ui/form";
import { changeStatusAction, updateUnitAction } from "../actions";
import { UnitFields } from "../unit-fields";

export function UnitEditForm({ unit, canEdit }: { unit: Record<string, unknown>; projectType: string; canEdit: boolean }) {
  const [type, setType] = useState(String(unit.propertyType));
  return (
    <ActionForm action={updateUnitAction} className="space-y-4">
      {(s) => (
        <>
          <input type="hidden" name="id" value={String(unit.id)} />
          <fieldset disabled={!canEdit} className="contents">
            <FormSection title="Unit details" description="Unit number and project are fixed once created.">
              <UnitFields e={s.fieldErrors ?? {}} type={type} setType={setType} unit={unit} allowed={[String(unit.propertyType)]} />
            </FormSection>
          </fieldset>
          {canEdit && <div className="flex justify-end"><SubmitButton>Save changes</SubmitButton></div>}
        </>
      )}
    </ActionForm>
  );
}

const LABEL: Record<string, string> = { AVAILABLE: "Available", ON_HOLD: "On Hold / Blocked", BOOKED: "Booked", SOLD: "Sold", WITHDRAWN: "Withdrawn / Not for Sale" };

export function UnitStatusForm({ id, current }: { id: string; current: string }) {
  return (
    <ActionForm action={changeStatusAction} className="space-y-3">
      {(s) => (
        <>
          <input type="hidden" name="ids" value={id} />
          <Field label="New status" name="toStatus">
            <Select id="toStatus" name="toStatus" defaultValue={current}>{Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          </Field>
          <Field label="Reason / note" name="reason" error={s.fieldErrors?.reason} hint={current === "BOOKED" || current === "SOLD" ? "Required: this unit is committed." : "Optional"}>
            <Input id="reason" name="reason" />
          </Field>
          <SubmitButton variant="accent" className="w-full">Update status</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
