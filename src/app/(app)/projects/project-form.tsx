"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, FormSection, Input, Select, Textarea } from "@/components/ui/form";
import { LinkButton } from "@/components/ui/button";
import { humanize, toInputDate } from "@/lib/format";
import type { ActionState } from "@/lib/errors";

const TYPES = ["PLOTS", "APARTMENTS", "VILLAS", "MIXED"];
const CATS = ["RESIDENTIAL", "COMMERCIAL", "MIXED_USE", "OTHER"];
const STATUSES = ["UPCOMING", "ACTIVE", "ON_HOLD", "COMPLETED", "INACTIVE"];
const VIS = ["INTERNAL", "APPROVED_FOR_MARKETING", "LIVE_FOR_CRM", "TEMPORARILY_HIDDEN", "INACTIVE"];

export function ProjectForm({ action, project, developers, users, defaultDeveloper }: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>;
  project?: Record<string, unknown>;
  developers: { id: string; companyName: string; code: string }[];
  users: { id: string; name: string }[];
  defaultDeveloper?: string;
}) {
  const v = (k: string) => (project?.[k] == null ? "" : String(project[k]));
  return (
    <ActionForm action={action} className="space-y-4">
      {(s) => {
        const e = s.fieldErrors ?? {};
        return (
          <>
            {project && <input type="hidden" name="id" value={v("id")} />}
            <FormSection title="Identity & classification">
              <Field label="Developer" name="developerId" required error={e.developerId}>
                <Select id="developerId" name="developerId" defaultValue={v("developerId") || defaultDeveloper || ""}>
                  <option value="">— Select developer —</option>
                  {developers.map((d) => <option key={d.id} value={d.id}>{d.companyName} ({d.code})</option>)}
                </Select>
              </Field>
              <Field label="Project name" name="name" required error={e.name}><Input id="name" name="name" defaultValue={v("name")} /></Field>
              <Field label="Project code" name="projectCode" required error={e.projectCode} hint="BBIT business code, e.g. SKY-WFD-01"><Input id="projectCode" name="projectCode" defaultValue={v("projectCode")} className="uppercase" /></Field>
              <Field label="Project type" name="projectType" required error={e.projectType}>
                <Select id="projectType" name="projectType" defaultValue={v("projectType") || "APARTMENTS"}>{TYPES.map((x) => <option key={x} value={x}>{x === "MIXED" ? "Mixed Development" : humanize(x)}</option>)}</Select>
              </Field>
              <Field label="Property category" name="propertyCategory" error={e.propertyCategory}>
                <Select id="propertyCategory" name="propertyCategory" defaultValue={v("propertyCategory") || "RESIDENTIAL"}>{CATS.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}</Select>
              </Field>
              <Field label="Project status" name="status" error={e.status}>
                <Select id="status" name="status" defaultValue={v("status") || "UPCOMING"}>{STATUSES.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}</Select>
              </Field>
              <Field label="Visibility" name="visibility" error={e.visibility} hint="Only “Live for CRM” projects will be offered in project matching.">
                <Select id="visibility" name="visibility" defaultValue={v("visibility") || "INTERNAL"}>{VIS.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}</Select>
              </Field>
              <Field label="Assigned project manager" name="projectManagerId" error={e.projectManagerId}>
                <Select id="projectManagerId" name="projectManagerId" defaultValue={v("projectManagerId")}>
                  <option value="">— Unassigned —</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </Select>
              </Field>
            </FormSection>

            <FormSection title="Location" description="A Google Maps location is mandatory. Coordinates are read from the link automatically when present.">
              <Field label="Google Maps link" name="mapsUrl" required error={e.mapsUrl} className="md:col-span-2 lg:col-span-3"><Input id="mapsUrl" name="mapsUrl" type="url" placeholder="https://maps.app.goo.gl/…" defaultValue={v("mapsUrl")} /></Field>
              <Field label="Latitude" name="latitude" error={e.latitude}><Input id="latitude" name="latitude" inputMode="decimal" defaultValue={v("latitude")} /></Field>
              <Field label="Longitude" name="longitude" error={e.longitude}><Input id="longitude" name="longitude" inputMode="decimal" defaultValue={v("longitude")} /></Field>
              <Field label="PIN code" name="pinCode" required error={e.pinCode}><Input id="pinCode" name="pinCode" inputMode="numeric" maxLength={6} defaultValue={v("pinCode")} /></Field>
              <Field label="Address" name="address" required error={e.address} className="md:col-span-2 lg:col-span-3"><Textarea id="address" name="address" rows={2} defaultValue={v("address")} /></Field>
              <Field label="Area / locality" name="locality" required error={e.locality}><Input id="locality" name="locality" defaultValue={v("locality")} /></Field>
              <Field label="City" name="city" required error={e.city}><Input id="city" name="city" defaultValue={v("city")} /></Field>
              <Field label="Nearby landmarks" name="landmarks" error={e.landmarks}><Input id="landmarks" name="landmarks" defaultValue={v("landmarks")} /></Field>
            </FormSection>

            <FormSection title="Overview & commercials" description="Amounts in INR.">
              <Field label="Total units (declared)" name="totalUnits" error={e.totalUnits} hint="Live counts come from the unit register."><Input id="totalUnits" name="totalUnits" type="number" min={0} defaultValue={v("totalUnits")} /></Field>
              <Field label="Total land area" name="totalLandArea" error={e.totalLandArea}><Input id="totalLandArea" name="totalLandArea" placeholder="e.g. 12 acres" defaultValue={v("totalLandArea")} /></Field>
              <Field label="Starting price" name="startingPrice" error={e.startingPrice}><Input id="startingPrice" name="startingPrice" inputMode="numeric" defaultValue={v("startingPrice")} /></Field>
              <Field label="Price range — minimum" name="priceMin" error={e.priceMin}><Input id="priceMin" name="priceMin" inputMode="numeric" defaultValue={v("priceMin")} /></Field>
              <Field label="Price range — maximum" name="priceMax" error={e.priceMax}><Input id="priceMax" name="priceMax" inputMode="numeric" defaultValue={v("priceMax")} /></Field>
              <Field label="Amenities" name="amenities" error={e.amenities} hint="Comma-separated"><Input id="amenities" name="amenities" placeholder="Clubhouse, Pool, Gym" defaultValue={Array.isArray(project?.amenities) ? (project.amenities as string[]).join(", ") : ""} /></Field>
              <Field label="Project description" name="description" error={e.description} className="md:col-span-2 lg:col-span-3"><Textarea id="description" name="description" rows={4} defaultValue={v("description")} /></Field>
            </FormSection>

            <FormSection title="Approvals & timeline">
              <Field label="RERA number" name="reraNumber" error={e.reraNumber}><Input id="reraNumber" name="reraNumber" defaultValue={v("reraNumber")} /></Field>
              <Field label="Launch date" name="launchDate" error={e.launchDate}><Input id="launchDate" name="launchDate" type="date" defaultValue={toInputDate(v("launchDate") || null)} /></Field>
              <Field label="Expected completion" name="expectedCompletionDate" error={e.expectedCompletionDate}><Input id="expectedCompletionDate" name="expectedCompletionDate" type="date" defaultValue={toInputDate(v("expectedCompletionDate") || null)} /></Field>
              <Field label="Other approval details" name="approvalDetails" error={e.approvalDetails} className="md:col-span-2 lg:col-span-3"><Textarea id="approvalDetails" name="approvalDetails" rows={2} defaultValue={v("approvalDetails")} /></Field>
              {!project && (
                <Field label="Brochure" name="brochure" hint="Optional. Images, floor plans and other files can be added on the project page." className="lg:col-span-3">
                  <input id="brochure" type="file" name="brochure" accept=".pdf,.png,.jpg,.jpeg,.webp" className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-1.5 file:text-sm file:text-navy-700" />
                </Field>
              )}
            </FormSection>

            <div className="flex justify-end gap-2">
              <LinkButton href={project ? `/projects/${v("id")}` : "/projects"} variant="secondary">Cancel</LinkButton>
              <SubmitButton>{project ? "Save changes" : "Register project"}</SubmitButton>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
