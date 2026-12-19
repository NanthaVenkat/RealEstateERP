/** Unit statuses keep fixed categorical slots (validated reference palette, adjacent pairs) everywhere in the app. */
export const STATUS_SERIES = [
  { key: "AVAILABLE", label: "Available", color: "#257de0" },
  { key: "ON_HOLD", label: "On hold", color: "#f47230" },
  { key: "BOOKED", label: "Booked", color: "#00b894" },
  { key: "SOLD", label: "Sold", color: "#f2a600" },
  { key: "WITHDRAWN", label: "Withdrawn", color: "#ee7fac" },
] as const;
