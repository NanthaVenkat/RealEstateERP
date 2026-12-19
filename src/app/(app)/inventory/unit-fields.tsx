"use client";
import { Field, Input, Select, Textarea } from "@/components/ui/form";

/** Attribute fields shared by single-unit, series and edit forms. Visibility adapts to property type. */
export function UnitFields({ e, type, setType, unit, allowed }: {
  e: Record<string, string>; type: string; setType: (t: string) => void; unit?: Record<string, unknown>; allowed: string[];
}) {
  const v = (k: string) => (unit?.[k] == null ? "" : String(unit[k]));
  return (
    <>
      <Field label="Property type" name="propertyType" required error={e.propertyType}>
        <Select id="propertyType" name="propertyType" value={type} onChange={(ev) => setType(ev.target.value)}>
          {allowed.map((t) => <option key={t} value={t}>{t[0] + t.slice(1).toLowerCase()}</option>)}
        </Select>
      </Field>
      {type === "APARTMENT" && <>
        <Field label="Tower / block" name="tower" error={e.tower}><Input id="tower" name="tower" defaultValue={v("tower")} /></Field>
        <Field label="Floor" name="floor" error={e.floor}><Input id="floor" name="floor" type="number" defaultValue={v("floor")} /></Field>
        <Field label="BHK" name="bhk" error={e.bhk}><Input id="bhk" name="bhk" type="number" min={0} defaultValue={v("bhk")} /></Field>
        <Field label="Carpet area (sq.ft)" name="carpetArea" error={e.carpetArea}><Input id="carpetArea" name="carpetArea" inputMode="decimal" defaultValue={v("carpetArea")} /></Field>
        <Field label="Built-up area (sq.ft)" name="builtUpArea" error={e.builtUpArea}><Input id="builtUpArea" name="builtUpArea" inputMode="decimal" defaultValue={v("builtUpArea")} /></Field>
      </>}
      {type === "PLOT" && <>
        <Field label="Plot area (sq.ft)" name="plotArea" error={e.plotArea}><Input id="plotArea" name="plotArea" inputMode="decimal" defaultValue={v("plotArea")} /></Field>
        <Field label="Dimensions" name="dimensions" error={e.dimensions}><Input id="dimensions" name="dimensions" placeholder="30 x 40 ft" defaultValue={v("dimensions")} /></Field>
        <Field label="Road width / access" name="roadWidth" error={e.roadWidth}><Input id="roadWidth" name="roadWidth" placeholder="30 ft" defaultValue={v("roadWidth")} /></Field>
      </>}
      {type === "VILLA" && <>
        <Field label="Configuration" name="configuration" error={e.configuration}><Input id="configuration" name="configuration" placeholder="4 BHK + study, G+2" defaultValue={v("configuration")} /></Field>
        <Field label="BHK" name="bhk" error={e.bhk}><Input id="bhk" name="bhk" type="number" min={0} defaultValue={v("bhk")} /></Field>
        <Field label="Plot area (sq.ft)" name="plotArea" error={e.plotArea}><Input id="plotArea" name="plotArea" inputMode="decimal" defaultValue={v("plotArea")} /></Field>
        <Field label="Built-up area (sq.ft)" name="builtUpArea" error={e.builtUpArea}><Input id="builtUpArea" name="builtUpArea" inputMode="decimal" defaultValue={v("builtUpArea")} /></Field>
      </>}
      <Field label="Facing" name="facing" error={e.facing}>
        <Select id="facing" name="facing" defaultValue={v("facing")}>
          <option value="">—</option>{["East", "West", "North", "South", "North-East", "North-West", "South-East", "South-West"].map((f) => <option key={f}>{f}</option>)}
        </Select>
      </Field>
      <Field label="Price (₹)" name="price" error={e.price}><Input id="price" name="price" inputMode="numeric" defaultValue={v("price")} /></Field>
      <Field label="Remarks" name="remarks" error={e.remarks} className="md:col-span-2 lg:col-span-3"><Textarea id="remarks" name="remarks" rows={2} defaultValue={v("remarks")} /></Field>
    </>
  );
}

export function allowedTypes(projectType?: string) {
  return projectType === "PLOTS" ? ["PLOT"] : projectType === "APARTMENTS" ? ["APARTMENT"] : projectType === "VILLAS" ? ["VILLA"] : ["APARTMENT", "PLOT", "VILLA"];
}
