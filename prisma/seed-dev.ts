/**
 * Development demo data: 10 developers with projects, unit inventory, commission terms,
 * relationship notes, marketing campaigns with daily spend, customers, leads and follow-ups.
 *
 *   npm run seed:dev
 *
 * Every company, person and phone number here is fictional. Codes (DEV-, PRJ-, LD-…) continue the
 * existing counters, so the seed sits alongside data already in the database. Running it a second
 * time does nothing: it stops if its first developer already exists.
 * Never run this against production.
 */
import { Prisma, PrismaClient } from "@prisma/client";
import type {
  CommissionTrigger, DeveloperStatus, LeadPriority, LeadSource, LeadStatus, ProjectStatus, ProjectType,
  ProjectVisibility, PropertyType, PurchasePurpose, PurchaseTimeline, UnitStatus,
} from "@prisma/client";

const prisma = new PrismaClient();
type Tx = Prisma.TransactionClient;

// ─── helpers ────────────────────────────────────────────────────────────────

/** Deterministic PRNG so every run produces the same data. */
let seed = 20261219;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rand() * a.length)];
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const NOW = new Date();
const daysAgo = (n: number, hour = 10) => {
  const d = new Date(NOW);
  d.setUTCDate(d.getUTCDate() - n);
  d.setUTCHours(hour, int(0, 59), 0, 0);
  return d;
};
const lakh = (n: number) => new Prisma.Decimal(Math.round(n * 100000));

const PREFIX = {
  developer: ["DEV", 4], project: ["PRJ", 4], commission: ["CR", 4], campaign: ["CMP", 4],
  customer: ["CUS", 5], lead: ["LD", 5], followUp: ["FU", 5],
} as const;
type Kind = keyof typeof PREFIX;

/** Same scheme as src/lib/codes.ts: reserve n codes from the shared counter. */
async function codes(tx: Tx, kind: Kind, n: number): Promise<string[]> {
  const row = await tx.counter.upsert({ where: { name: kind }, create: { name: kind, value: n }, update: { value: { increment: n } } });
  const [p, w] = PREFIX[kind];
  return Array.from({ length: n }, (_, i) => `${p}-${String(row.value - n + 1 + i).padStart(w, "0")}`);
}

// ─── reference data ─────────────────────────────────────────────────────────

type DevSeed = {
  companyName: string; displayName: string; contactPerson: string; designation: string; mobile: string;
  email: string; officeAddress: string; city: string; gst: string; status: DeveloperStatus;
  agreement?: [string, string];
  projects: ProjectSeed[];
};
type ProjectSeed = {
  name: string; code: string; type: ProjectType; locality: string; pin: string; lat: number; lng: number;
  units: number; land: string; from: number; to: number; rera?: string; launch: string; completion: string;
  status: ProjectStatus; visibility: ProjectVisibility; amenities: string[];
  commission: { rate?: number; fixed?: number; trigger: CommissionTrigger; dueDays: number };
};

const AMENITIES = {
  apt: ["Clubhouse", "Swimming pool", "Gym", "Children's play area", "Power backup", "24x7 security", "Covered parking", "EV charging"],
  villa: ["Clubhouse", "Private garden", "Jogging track", "Tennis court", "Gated community", "Rainwater harvesting", "Solar lighting"],
  plot: ["Gated layout", "Underground drainage", "Avenue trees", "Street lights", "Overhead water tank", "Park", "Compound wall"],
};

const DEVELOPERS: DevSeed[] = [
  {
    companyName: "Northstar Habitats Pvt Ltd", displayName: "Northstar Habitats", contactPerson: "Ravi Shankar Iyer",
    designation: "Director - Sales", mobile: "+919845012301", email: "ravi.iyer@northstar-habitats.example",
    officeAddress: "4th Floor, Prestige Arcade, 80 Feet Road, Indiranagar", city: "Bengaluru", gst: "29AACCN4521K1Z5",
    status: "ACTIVE", agreement: ["2026-01-15", "2027-01-14"],
    projects: [
      { name: "Northstar Sky Gardens", code: "NSH-SKY", type: "APARTMENTS", locality: "Whitefield", pin: "560066", lat: 12.9698, lng: 77.75,
        units: 240, land: "4.2 acres", from: 85, to: 165, rera: "PRM/KA/RERA/1251/446/PR/180426/006812", launch: "2025-09-01", completion: "2028-12-31",
        status: "ACTIVE", visibility: "LIVE_FOR_CRM", amenities: AMENITIES.apt, commission: { rate: 2.5, trigger: "AGREEMENT", dueDays: 30 } },
      { name: "Northstar Meadows", code: "NSH-MDW", type: "VILLAS", locality: "Sarjapur Road", pin: "562125", lat: 12.8606, lng: 77.7864,
        units: 64, land: "11 acres", from: 210, to: 340, rera: "PRM/KA/RERA/1251/308/PR/220126/007104", launch: "2026-03-01", completion: "2029-03-31",
        status: "ACTIVE", visibility: "APPROVED_FOR_MARKETING", amenities: AMENITIES.villa, commission: { rate: 3, trigger: "REGISTRATION", dueDays: 45 } },
    ],
  },
  {
    companyName: "Greenfield Layouts LLP", displayName: "Greenfield Layouts", contactPerson: "Manjunath Gowda",
    designation: "Managing Partner", mobile: "+919900234512", email: "manju@greenfield-layouts.example",
    officeAddress: "No. 22, 2nd Cross, Kanakapura Main Road, JP Nagar 7th Phase", city: "Bengaluru", gst: "29AAKFG7781M1Z2",
    status: "ACTIVE", agreement: ["2026-02-01", "2027-07-31"],
    projects: [
      { name: "Greenfield Enclave Phase 2", code: "GFL-ENC2", type: "PLOTS", locality: "Kanakapura Road", pin: "560082", lat: 12.8312, lng: 77.5126,
        units: 180, land: "22 acres", from: 32, to: 78, rera: "PRM/KA/RERA/1251/310/PR/150226/007233", launch: "2026-02-15", completion: "2027-06-30",
        status: "ACTIVE", visibility: "LIVE_FOR_CRM", amenities: AMENITIES.plot, commission: { fixed: 75000, trigger: "REGISTRATION", dueDays: 15 } },
    ],
  },
  {
    companyName: "Lakeview Constructions Pvt Ltd", displayName: "Lakeview Constructions", contactPerson: "Srinivas Reddy",
    designation: "VP - Channel Partnerships", mobile: "+919848076543", email: "srinivas@lakeview-constructions.example",
    officeAddress: "Plot 17, Road No. 36, Jubilee Hills", city: "Hyderabad", gst: "36AABCL3390H1Z8",
    status: "ACTIVE", agreement: ["2025-11-01", "2026-12-31"],
    projects: [
      { name: "Lakeview Pristine", code: "LVC-PRS", type: "APARTMENTS", locality: "Kokapet", pin: "500075", lat: 17.3936, lng: 78.3378,
        units: 420, land: "6.5 acres", from: 110, to: 240, rera: "P02400007788", launch: "2025-06-01", completion: "2028-06-30",
        status: "ACTIVE", visibility: "LIVE_FOR_CRM", amenities: AMENITIES.apt, commission: { rate: 2, trigger: "BOOKING", dueDays: 30 } },
      { name: "Lakeview Courtyard", code: "LVC-CRT", type: "MIXED", locality: "Tellapur", pin: "502032", lat: 17.4589, lng: 78.2845,
        units: 150, land: "9 acres", from: 95, to: 260, launch: "2027-01-15", completion: "2030-03-31",
        status: "UPCOMING", visibility: "INTERNAL", amenities: [...AMENITIES.apt.slice(0, 4), "Retail high street"], commission: { rate: 2.25, trigger: "AGREEMENT", dueDays: 30 } },
    ],
  },
  {
    companyName: "Coastal Crest Realty Pvt Ltd", displayName: "Coastal Crest", contactPerson: "Lakshmi Narayanan",
    designation: "Head of Sales", mobile: "+919840112233", email: "lakshmi@coastalcrest.example",
    officeAddress: "New No. 41, Old No. 18, Cathedral Road, Gopalapuram", city: "Chennai", gst: "33AADCC5512P1Z4",
    status: "ACTIVE", agreement: ["2026-04-01", "2027-03-31"],
    projects: [
      { name: "Coastal Crest Bayside", code: "CCR-BAY", type: "APARTMENTS", locality: "OMR, Sholinganallur", pin: "600119", lat: 12.901, lng: 80.2279,
        units: 310, land: "5 acres", from: 72, to: 145, rera: "TN/01/Building/0188/2026", launch: "2026-05-01", completion: "2029-05-31",
        status: "ACTIVE", visibility: "LIVE_FOR_CRM", amenities: AMENITIES.apt, commission: { rate: 2, trigger: "AGREEMENT", dueDays: 45 } },
    ],
  },
  {
    companyName: "Sahyadri Homes Pvt Ltd", displayName: "Sahyadri Homes", contactPerson: "Aniket Kulkarni",
    designation: "Business Development Manager", mobile: "+919822045678", email: "aniket.k@sahyadri-homes.example",
    officeAddress: "Office 702, Ashoka Pavilion, Baner Road", city: "Pune", gst: "27AAGCS8890Q1Z1",
    status: "AGREEMENT_PENDING",
    projects: [
      { name: "Sahyadri Hilltop Villas", code: "SAH-HTV", type: "VILLAS", locality: "Hinjewadi Phase 3", pin: "411057", lat: 18.5793, lng: 73.6889,
        units: 48, land: "8 acres", from: 175, to: 290, rera: "P52100054321", launch: "2026-08-01", completion: "2029-01-31",
        status: "ACTIVE", visibility: "APPROVED_FOR_MARKETING", amenities: AMENITIES.villa, commission: { rate: 2.5, trigger: "REGISTRATION", dueDays: 30 } },
    ],
  },
  {
    companyName: "Heritage Valley Developers", displayName: "Heritage Valley", contactPerson: "Prakash Urs",
    designation: "Proprietor", mobile: "+919741556677", email: "prakash@heritagevalley.example",
    officeAddress: "1890, Kalidasa Road, VV Mohalla", city: "Mysuru", gst: "29ABCFH2234L1Z9",
    status: "ACTIVE", agreement: ["2026-03-10", "2027-03-09"],
    projects: [
      { name: "Heritage Valley Township", code: "HVD-TWN", type: "PLOTS", locality: "Bogadi", pin: "570026", lat: 12.2958, lng: 76.5866,
        units: 260, land: "38 acres", from: 18, to: 52, rera: "PRM/KA/RERA/1268/444/PR/100326/007150", launch: "2026-03-15", completion: "2027-09-30",
        status: "ACTIVE", visibility: "LIVE_FOR_CRM", amenities: AMENITIES.plot, commission: { fixed: 40000, trigger: "REGISTRATION", dueDays: 15 } },
      { name: "Heritage Orchard Farms", code: "HVD-ORC", type: "PLOTS", locality: "Srirangapatna", pin: "571438", lat: 12.4216, lng: 76.6932,
        units: 90, land: "60 acres", from: 25, to: 60, launch: "2025-10-01", completion: "2026-10-31",
        status: "ON_HOLD", visibility: "TEMPORARILY_HIDDEN", amenities: ["Gated layout", "Drip irrigation", "Farm house option", "Caretaker"], commission: { rate: 3, trigger: "REGISTRATION", dueDays: 30 } },
    ],
  },
  {
    companyName: "UrbanNest Infra Pvt Ltd", displayName: "UrbanNest", contactPerson: "Farhan Siddiqui",
    designation: "Channel Sales Lead", mobile: "+919886778899", email: "farhan@urbannest-infra.example",
    officeAddress: "3rd Floor, Embassy Square, Hebbal Ring Road", city: "Bengaluru", gst: "29AACCU6612D1Z3",
    status: "UNDER_DISCUSSION",
    projects: [
      { name: "UrbanNest Aero City", code: "UNI-AERO", type: "APARTMENTS", locality: "Devanahalli", pin: "562110", lat: 13.2472, lng: 77.7123,
        units: 520, land: "8.8 acres", from: 58, to: 118, launch: "2027-02-01", completion: "2030-06-30",
        status: "UPCOMING", visibility: "INTERNAL", amenities: AMENITIES.apt, commission: { rate: 2, trigger: "AGREEMENT", dueDays: 30 } },
    ],
  },
  {
    companyName: "Pearl Bay Estates Pvt Ltd", displayName: "Pearl Bay Estates", contactPerson: "Sushma Rao",
    designation: "General Manager - Sales", mobile: "+919959334455", email: "sushma.rao@pearlbay.example",
    officeAddress: "Survey No. 64, Hitec City Main Road, Madhapur", city: "Hyderabad", gst: "36AAFCP1180B1Z6",
    status: "ACTIVE", agreement: ["2026-06-01", "2027-05-31"],
    projects: [
      { name: "Pearl Bay Residences", code: "PBE-RES", type: "APARTMENTS", locality: "Gachibowli", pin: "500032", lat: 17.4401, lng: 78.3489,
        units: 280, land: "4.6 acres", from: 135, to: 280, rera: "P02400008123", launch: "2026-06-15", completion: "2029-09-30",
        status: "ACTIVE", visibility: "LIVE_FOR_CRM", amenities: AMENITIES.apt, commission: { rate: 1.75, trigger: "BOOKING", dueDays: 30 } },
      { name: "Pearl Bay Plots Shankarpally", code: "PBE-SKP", type: "PLOTS", locality: "Shankarpally", pin: "501203", lat: 17.4561, lng: 78.1311,
        units: 200, land: "30 acres", from: 22, to: 55, rera: "P01100009012", launch: "2026-01-10", completion: "2027-03-31",
        status: "ACTIVE", visibility: "LIVE_FOR_CRM", amenities: AMENITIES.plot, commission: { fixed: 50000, trigger: "REGISTRATION", dueDays: 15 } },
    ],
  },
  {
    companyName: "Evergreen Spaces Pvt Ltd", displayName: "Evergreen Spaces", contactPerson: "Deepak Menon",
    designation: "Director", mobile: "+919845667788", email: "deepak@evergreenspaces.example",
    officeAddress: "No. 9, Richmond Road", city: "Bengaluru", gst: "29AADCE4471F1Z7",
    status: "INACTIVE", agreement: ["2024-07-01", "2025-06-30"],
    projects: [
      { name: "Evergreen Elan", code: "EGS-ELN", type: "APARTMENTS", locality: "Hennur", pin: "560043", lat: 13.0358, lng: 77.6431,
        units: 120, land: "2.1 acres", from: 78, to: 125, rera: "PRM/KA/RERA/1251/309/PR/190521/004120", launch: "2021-05-01", completion: "2024-12-31",
        status: "COMPLETED", visibility: "INACTIVE", amenities: AMENITIES.apt.slice(0, 5), commission: { rate: 2, trigger: "AGREEMENT", dueDays: 30 } },
    ],
  },
  {
    companyName: "Sunrise Shelters", displayName: "Sunrise Shelters", contactPerson: "Karthik Subramanian",
    designation: "Founder", mobile: "+919790445566", email: "karthik@sunriseshelters.example",
    officeAddress: "12, Avinashi Road, Peelamedu", city: "Coimbatore", gst: "33AAMFS3345R1Z0",
    status: "PROSPECT",
    projects: [
      { name: "Sunrise Greens", code: "SRS-GRN", type: "VILLAS", locality: "Saravanampatti", pin: "641035", lat: 11.0817, lng: 76.9966,
        units: 36, land: "5.5 acres", from: 95, to: 160, launch: "2027-04-01", completion: "2029-06-30",
        status: "UPCOMING", visibility: "INTERNAL", amenities: AMENITIES.villa.slice(0, 5), commission: { rate: 2.5, trigger: "REGISTRATION", dueDays: 30 } },
    ],
  },
];

const DEV_NOTES: Record<DeveloperStatus, [string, string][]> = {
  ACTIVE: [
    ["MEETING", "Quarterly review at developer office. Agreed to share revised price list and fresh inventory every Monday."],
    ["COMMITMENT", "Developer committed to release commission within the agreed due days after the trigger event."],
    ["CONTACT", "Site sales manager added as secondary contact for visit coordination."],
  ],
  AGREEMENT_PENDING: [
    ["MEETING", "Commercials agreed in principle. Draft channel partner agreement sent for legal review."],
    ["NOTE", "Waiting on signed agreement and RERA certificate copy before listing for marketing."],
  ],
  UNDER_DISCUSSION: [
    ["MEETING", "Intro meeting held. Developer open to exclusive pre-launch tie-up; commission slab under negotiation."],
    ["NOTE", "Asked for land title documents and project approvals timeline."],
  ],
  PROSPECT: [["NOTE", "Referred by an existing partner. First call scheduled to understand project pipeline."]],
  INACTIVE: [
    ["STATUS_CHANGE", "Agreement expired; developer project sold out. Marked inactive."],
    ["NOTE", "Keep in touch for their next launch in North Bengaluru."],
  ],
  SUSPENDED: [],
};

const FIRST = ["Arjun", "Priya", "Rahul", "Sneha", "Vikram", "Anjali", "Kiran", "Divya", "Suresh", "Meera", "Naveen", "Pooja", "Rohit", "Kavya",
  "Aditya", "Shruti", "Ganesh", "Lavanya", "Harish", "Nisha", "Sanjay", "Asha", "Varun", "Deepa", "Manoj", "Ritu", "Ajay", "Swathi", "Nikhil", "Bhavana",
  "Imran", "Fatima", "Joseph", "Mary", "Tarun", "Keerthi"];
const LAST = ["Sharma", "Reddy", "Nair", "Rao", "Kumar", "Iyer", "Patil", "Hegde", "Menon", "Gupta", "Shetty", "Joshi", "Pillai", "Verma", "Das", "Khan", "Fernandes", "Naidu"];

// ─── seed ───────────────────────────────────────────────────────────────────

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed demo data in production.");
  if (await prisma.developer.findFirst({ where: { companyName: DEVELOPERS[0].companyName } })) {
    console.log("Demo data already present (found the first seed developer). Nothing to do.");
    return;
  }
  const staff = await prisma.user.findMany({ where: { isSystem: false, isActive: true }, orderBy: { createdAt: "asc" } });
  if (!staff.length) throw new Error("No active users. Run `npm run bootstrap` first.");
  const owner = () => pick(staff).id;
  const author = staff[0].id;

  const summary = { developers: 0, notes: 0, projects: 0, units: 0, rules: 0, campaigns: 0, spendDays: 0, customers: 0, leads: 0, activities: 0, followUps: 0 };
  const liveProjects: { id: string; developerId: string; type: ProjectType; city: string; locality: string; from: number; to: number }[] = [];

  // Developers → projects → units + commission terms
  for (const d of DEVELOPERS) {
    await prisma.$transaction(async (tx) => {
      const [devCode] = await codes(tx, "developer", 1);
      const dev = await tx.developer.create({
        data: {
          code: devCode, companyName: d.companyName, displayName: d.displayName, contactPerson: d.contactPerson,
          designation: d.designation, mobile: d.mobile, email: d.email, officeAddress: d.officeAddress, city: d.city,
          gstNumber: d.gst, registrationDetails: `GSTIN ${d.gst}`, status: d.status, relationshipOwnerId: owner(), createdById: author,
          agreementStartDate: d.agreement ? day(d.agreement[0]) : null, agreementExpiryDate: d.agreement ? day(d.agreement[1]) : null,
        },
      });
      summary.developers++;
      for (const [i, [kind, body]] of DEV_NOTES[d.status].entries()) {
        await tx.developerNote.create({ data: { developerId: dev.id, kind: kind as never, body, authorId: owner(), createdAt: daysAgo(90 - i * 25) } });
        summary.notes++;
      }

      const prjCodes = await codes(tx, "project", d.projects.length);
      for (const [pi, p] of d.projects.entries()) {
        const project = await tx.project.create({
          data: {
            code: prjCodes[pi], projectCode: p.code, developerId: dev.id, name: p.name, projectType: p.type,
            propertyCategory: p.type === "MIXED" ? "MIXED_USE" : "RESIDENTIAL",
            address: `${p.name}, ${p.locality}, ${d.city} - ${p.pin}`, locality: p.locality, city: d.city, pinCode: p.pin,
            mapsUrl: `https://maps.google.com/?q=${p.lat},${p.lng}`, latitude: p.lat, longitude: p.lng,
            landmarks: `Near ${p.locality} main junction`, totalUnits: p.units, totalLandArea: p.land,
            description: `${p.name} by ${d.displayName}: ${p.type.toLowerCase()} in ${p.locality}, ${d.city}, spread over ${p.land}.`,
            startingPrice: lakh(p.from), priceMin: lakh(p.from), priceMax: lakh(p.to), amenities: p.amenities,
            reraNumber: p.rera ?? null, approvalDetails: p.rera ? "RERA registered; BBMP/DTCP plan sanction obtained." : "Approvals in progress.",
            launchDate: day(p.launch), expectedCompletionDate: day(p.completion), projectManagerId: owner(),
            status: p.status, visibility: p.visibility, verificationStatus: p.rera ? "VERIFIED" : "UNVERIFIED",
            lastVerifiedAt: p.rera ? daysAgo(int(3, 40)) : null, lastVerifiedById: p.rera ? author : null, createdById: author,
          },
        });
        summary.projects++;
        if (p.status === "ACTIVE") liveProjects.push({ id: project.id, developerId: dev.id, type: p.type, city: d.city, locality: p.locality, from: p.from, to: p.to });

        // Unit register (a sample, not the full declared count)
        const unitCount = p.status === "UPCOMING" ? 0 : int(8, 14);
        for (let u = 0; u < unitCount; u++) {
          const kind: PropertyType = p.type === "PLOTS" ? "PLOT" : p.type === "VILLAS" ? "VILLA" : p.type === "MIXED" ? pick(["APARTMENT", "VILLA"] as const) : "APARTMENT";
          const status: UnitStatus = p.status === "COMPLETED" ? "SOLD" : pick(["AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE", "ON_HOLD", "SOLD", "WITHDRAWN"] as const);
          const price = p.from + rand() * (p.to - p.from);
          const bhk = kind === "PLOT" ? null : kind === "VILLA" ? int(3, 5) : int(2, 4);
          const floor = kind === "APARTMENT" ? int(1, 18) : null;
          const tower = kind === "APARTMENT" ? pick(["A", "B", "C"]) : null;
          // u is part of every number, so numbers are unique within the project
          const unitNumber = kind === "PLOT" ? `P-${100 + u * 3}` : kind === "VILLA" ? `V-${String(u + 1).padStart(2, "0")}` : `${tower}-${floor! * 100 + u + 1}`;
          const plotSide = pick([[30, 40], [30, 50], [40, 60], [50, 80]] as const);
          const unit = await tx.unit.create({
            data: {
              projectId: project.id, unitNumber,
              propertyType: kind, tower, floor, bhk,
              carpetArea: bhk ? new Prisma.Decimal(bhk * 380 + int(0, 150)) : null,
              builtUpArea: bhk ? new Prisma.Decimal(bhk * 500 + int(0, 200)) : null,
              plotArea: kind !== "APARTMENT" ? new Prisma.Decimal(plotSide[0] * plotSide[1]) : null,
              dimensions: kind !== "APARTMENT" ? `${plotSide[0]}x${plotSide[1]} ft` : null,
              facing: pick(["East", "North", "West", "South", "North-East"]),
              roadWidth: kind !== "APARTMENT" ? pick(["30 ft", "40 ft", "60 ft"]) : null,
              configuration: bhk ? `${bhk} BHK` : null, price: lakh(Math.round(price * 10) / 10), status,
              remarks: status === "SOLD" ? "Sold by developer directly" : status === "ON_HOLD" ? "Held for developer's internal allocation" : null,
              createdById: author,
            },
          });
          await tx.unitStatusHistory.create({ data: { unitId: unit.id, fromStatus: null, toStatus: "AVAILABLE", reason: "Added to inventory", changedById: author } });
          if (status !== "AVAILABLE") await tx.unitStatusHistory.create({ data: { unitId: unit.id, fromStatus: "AVAILABLE", toStatus: status, reason: unit.remarks ?? "Updated from developer inventory sheet", changedById: author } });
          summary.units++;
        }

        // Commission terms (open-ended, effective from the agreement start or launch)
        const [crCode] = await codes(tx, "commission", 1);
        const c = p.commission;
        await tx.commissionRule.create({
          data: {
            code: crCode, projectId: project.id, commissionType: c.rate ? "PERCENTAGE" : "FIXED",
            rate: c.rate ? new Prisma.Decimal(c.rate) : null, fixedAmount: c.fixed ? new Prisma.Decimal(c.fixed) : null,
            trigger: c.trigger, paymentDueDays: c.dueDays, paymentTerms: `Payable within ${c.dueDays} days of ${c.trigger.toLowerCase().replace("_", " ")}, against tax invoice.`,
            effectiveFrom: day(d.agreement?.[0] ?? p.launch), createdById: author,
            notes: c.rate ? `${c.rate}% of basic sale value` : `Flat ₹${c.fixed!.toLocaleString("en-IN")} per unit`,
          },
        });
        summary.rules++;
      }
    }, { timeout: 60_000 });
  }

  // Campaigns with two weeks of daily spend
  const campaignDefs = [
    { name: "Whitefield & Sarjapur Apartments - Lead Gen", platform: "FACEBOOK_INSTAGRAM", status: "LIVE", budget: 300000, projects: [0, 1], daily: [3500, 6500] },
    { name: "Plots Under 50L - Bengaluru & Mysuru", platform: "FACEBOOK_INSTAGRAM", status: "LIVE", budget: 200000, projects: [2, 7], daily: [2500, 4500] },
    { name: "Hyderabad West Corridor - Google Search", platform: "GOOGLE", status: "LIVE", budget: 250000, projects: [3, 10, 11], daily: [3000, 5500] },
    { name: "OMR Chennai Launch Burst", platform: "INSTAGRAM", status: "COMPLETED", budget: 120000, projects: [5], daily: [4000, 7000] },
  ] as const;
  const allProjects = await prisma.project.findMany({ where: { projectCode: { in: DEVELOPERS.flatMap((d) => d.projects.map((p) => p.code)) } } });
  const byCode = new Map(allProjects.map((p) => [p.projectCode, p]));
  const orderedProjects = DEVELOPERS.flatMap((d) => d.projects.map((p) => byCode.get(p.code)!));
  const campaignIds: { id: string; projectIds: string[]; platform: string }[] = [];
  for (const c of campaignDefs) {
    await prisma.$transaction(async (tx) => {
      const [code] = await codes(tx, "campaign", 1);
      const start = daysAgo(c.status === "COMPLETED" ? 40 : 14);
      const end = c.status === "COMPLETED" ? daysAgo(26) : null;
      const camp = await tx.campaign.create({
        data: {
          code, name: c.name, platform: c.platform, placement: c.platform === "GOOGLE" ? "Search" : "Feed + Reels", objective: "Lead generation",
          ownerId: owner(), status: c.status, startDate: day(start.toISOString().slice(0, 10)), endDate: end ? day(end.toISOString().slice(0, 10)) : null,
          approvedBudget: new Prisma.Decimal(c.budget), allocatedBudget: new Prisma.Decimal(c.budget * 0.9),
          allocationMethod: c.projects.length > 1 ? "EQUAL" : "UNALLOCATED", createdById: author,
          projects: { create: c.projects.map((i) => ({ projectId: orderedProjects[i].id })) },
        },
      });
      summary.campaigns++;
      const firstDay = c.status === "COMPLETED" ? 40 : 14;
      for (let n = firstDay; n > (c.status === "COMPLETED" ? 26 : 0); n--) {
        const amount = int(c.daily[0], c.daily[1]);
        const impressions = amount * int(18, 30);
        const clicks = Math.round(impressions * (int(8, 22) / 1000));
        await tx.campaignSpend.create({
          data: {
            campaignId: camp.id, spendDate: day(daysAgo(n).toISOString().slice(0, 10)), amount: new Prisma.Decimal(amount),
            impressions, reach: Math.round(impressions * 0.7), clicks, platformLeads: Math.max(0, Math.round(clicks / int(9, 16))), recordedById: author,
          },
        });
        summary.spendDays++;
      }
      campaignIds.push({ id: camp.id, projectIds: c.projects.map((i) => orderedProjects[i].id), platform: c.platform });
    });
  }

  // Customers and leads
  const LEAD_COUNT = 45;
  const statuses: LeadStatus[] = ["NEW", "NEW", "CALLING_PENDING", "CALLING_PENDING", "RNR", "CONNECTED", "QUALIFIED", "QUALIFIED",
    "OPTIONS_SHARED", "FOLLOW_UP", "FOLLOW_UP", "FOLLOW_UP", "NEGOTIATION", "NOT_INTERESTED", "DROPPED", "INVALID"];
  const usedMobiles = new Set((await prisma.customer.findMany({ select: { mobile: true } })).map((c) => c.mobile));
  for (let i = 0; i < LEAD_COUNT; i++) {
    await prisma.$transaction(async (tx) => {
      const first = pick(FIRST), last = pick(LAST);
      let mobile: string;
      do mobile = `+91${pick(["9", "8", "7"])}${String(int(100000000, 999999999))}`; while (usedMobiles.has(mobile));
      usedMobiles.add(mobile);
      const proj = pick(liveProjects);
      const [cusCode] = await codes(tx, "customer", 1);
      const customer = await tx.customer.create({
        data: { code: cusCode, name: `${first} ${last}`, mobile, email: rand() < 0.6 ? `${first}.${last}${int(1, 99)}@mail.example`.toLowerCase() : null, city: proj.city, createdById: author },
      });
      summary.customers++;

      const camp = campaignIds.find((c) => c.projectIds.includes(proj.id));
      const source: LeadSource = camp && rand() < 0.7
        ? camp.platform === "GOOGLE" ? "GOOGLE" : pick(["FACEBOOK", "INSTAGRAM"] as const)
        : pick(["WEBSITE", "WHATSAPP", "PHONE_INBOUND", "WALK_IN", "REFERRAL", "PROPERTY_PORTAL"] as const);
      const status = pick(statuses);
      const receivedAt = daysAgo(int(0, 30), int(4, 15));
      const assignee = status === "NEW" && rand() < 0.5 ? null : owner();
      const after = (h: number) => new Date(receivedAt.getTime() + h * 3600_000);
      const reached = (s: LeadStatus[]) => s.includes(status);
      const contacted = reached(["CONNECTED", "QUALIFIED", "OPTIONS_SHARED", "FOLLOW_UP", "NEGOTIATION", "NOT_INTERESTED", "DROPPED"]);
      const qualified = reached(["QUALIFIED", "OPTIONS_SHARED", "FOLLOW_UP", "NEGOTIATION"]);
      const propertyType: PropertyType = proj.type === "PLOTS" ? "PLOT" : proj.type === "VILLAS" ? "VILLA" : "APARTMENT";
      const budgetMin = Math.round(proj.from * (0.8 + rand() * 0.4));
      const [leadCode] = await codes(tx, "lead", 1);
      const lead = await tx.lead.create({
        data: {
          code: leadCode, customerId: customer.id, receivedAt, source, campaignId: source === "GOOGLE" || source === "FACEBOOK" || source === "INSTAGRAM" ? camp?.id : null,
          developerId: proj.developerId, projectId: proj.id, propertyType,
          budgetMin: lakh(budgetMin), budgetMax: lakh(budgetMin + int(10, 60)), preferredArea: proj.locality, preferredCity: proj.city,
          bhk: propertyType === "PLOT" ? null : int(2, 4), plotSize: propertyType === "PLOT" ? pick(["30x40", "30x50", "40x60"]) : null,
          facing: rand() < 0.5 ? pick(["East", "North"]) : null,
          purpose: pick(["SELF_USE", "INVESTMENT", "BOTH"] as PurchasePurpose[]),
          timeline: pick(["IMMEDIATE", "WITHIN_3_MONTHS", "WITHIN_6_MONTHS", "WITHIN_12_MONTHS", "EXPLORING"] as PurchaseTimeline[]),
          assigneeId: assignee, assignedAt: assignee ? after(0.5) : null,
          priority: qualified ? pick(["HOT", "WARM"] as LeadPriority[]) : contacted ? pick(["WARM", "COLD"] as LeadPriority[]) : null,
          status, statusChangedAt: status === "NEW" ? receivedAt : after(int(2, 48)),
          closeReason: status === "NOT_INTERESTED" ? "Budget mismatch" : status === "DROPPED" ? "Bought elsewhere" : status === "INVALID" ? "Wrong number" : null,
          contactedAt: contacted ? after(1) : null, qualifiedAt: qualified ? after(2) : null,
          lastActivityAt: status === "NEW" ? receivedAt : after(int(2, 48)), createdById: author,
        },
      });
      summary.leads++;

      const acts: Prisma.LeadActivityCreateManyInput[] = [
        { leadId: lead.id, type: "LEAD_CREATED", occurredAt: receivedAt, body: `Enquiry received via ${source.toLowerCase().replace("_", " ")}`, projectId: proj.id, source: "SYSTEM", authorId: author },
      ];
      if (assignee) {
        await tx.leadAssignment.create({ data: { leadId: lead.id, toUserId: assignee, byId: author, note: "Initial assignment", at: after(0.5) } });
        acts.push({ leadId: lead.id, type: "ASSIGNMENT", occurredAt: after(0.5), body: "Lead assigned", authorId: author });
      }
      if (status === "RNR" || status === "CALLING_PENDING") acts.push({ leadId: lead.id, type: "CALL_OUTBOUND", occurredAt: after(1), callOutcome: pick(["NO_ANSWER", "BUSY", "SWITCHED_OFF"] as const), authorId: assignee });
      if (status === "INVALID") acts.push({ leadId: lead.id, type: "CALL_OUTBOUND", occurredAt: after(1), callOutcome: "WRONG_NUMBER", authorId: assignee });
      if (contacted) acts.push({ leadId: lead.id, type: "CALL_OUTBOUND", occurredAt: after(1), callOutcome: "CONNECTED", body: "Discussed requirement, budget and location preference.", authorId: assignee });
      if (reached(["OPTIONS_SHARED", "FOLLOW_UP", "NEGOTIATION"])) acts.push({ leadId: lead.id, type: "BROCHURE_SENT", occurredAt: after(3), projectId: proj.id, body: "Shared brochure and price sheet on WhatsApp.", authorId: assignee });
      if (status === "NEGOTIATION") acts.push({ leadId: lead.id, type: "NEGOTIATION", occurredAt: after(30), projectId: proj.id, body: "Customer asking for floor-rise waiver and 2% discount.", authorId: assignee });
      if (status !== "NEW") acts.push({ leadId: lead.id, type: "STATUS_CHANGE", occurredAt: after(4), statusFrom: "NEW", statusTo: status, authorId: assignee ?? author });
      await tx.leadActivity.createMany({ data: acts });
      summary.activities += acts.length;

      if (status === "FOLLOW_UP" || status === "NEGOTIATION" || status === "QUALIFIED") {
        const [fuCode] = await codes(tx, "followUp", 1);
        const due = new Date(NOW.getTime() + int(-2, 5) * 86400_000);
        due.setUTCHours(int(4, 12), 0, 0, 0);
        const fu = await tx.followUp.create({
          data: {
            code: fuCode, leadId: lead.id, assigneeId: assignee, dueAt: due, channel: pick(["CALL", "WHATSAPP", "MEETING"] as const),
            action: pick(["Call back to confirm site visit date", "Share updated price list", "Check loan eligibility", "Discuss payment plan"]), createdById: assignee ?? author,
          },
        });
        await tx.leadActivity.create({ data: { leadId: lead.id, type: "FOLLOW_UP_SCHEDULED", occurredAt: after(5), followUpId: fu.id, body: fu.action, authorId: assignee ?? author } });
        summary.followUps++;
        summary.activities++;
      }
    });
  }

  await prisma.auditLog.create({ data: { action: "CREATE", entity: "Seed", entityId: "seed-dev", actorId: author, summary: `Loaded development demo data: ${summary.developers} developers, ${summary.projects} projects, ${summary.leads} leads` } });
  console.log("Demo data loaded:", summary);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
