import type { OfficialPriceCard } from "../types";

export const OFFICIAL_ORIGINS = ["大陆", "香港"] as const;
export const OFFICIAL_TRANSPORT_MODES = ["空运", "海运", "陆运"] as const;

const ORIGIN_ALIASES: Record<string, string> = {
  "大陆": "大陆",
  "中国大陆": "大陆",
  "中国内地": "大陆",
  "内地": "大陆",
  "cn": "大陆",
  "china": "大陆",
  "mainland": "大陆",
  "香港": "香港",
  "中国香港": "香港",
  "hk": "香港",
  "hongkong": "香港",
};

const TRANSPORT_ALIASES: Record<string, string> = {
  "空运": "空运",
  "航空": "空运",
  "air": "空运",
  "airfreight": "空运",
  "海运": "海运",
  "船运": "海运",
  "sea": "海运",
  "ocean": "海运",
  "seafreight": "海运",
  "陆运": "陆运",
  "陆路": "陆运",
  "卡运": "陆运",
  "land": "陆运",
  "road": "陆运",
};

export function normalizeOrigin(value: unknown, fallback = "大陆") {
  const raw = String(value ?? "").trim();
  if (!raw) return fallback;
  return ORIGIN_ALIASES[raw.toLowerCase().replace(/\s+/g, "")] ?? fallback;
}

export function normalizeTransportMode(value: unknown, fallback = "空运") {
  const raw = String(value ?? "").trim();
  if (!raw) return fallback;
  return TRANSPORT_ALIASES[raw.toLowerCase().replace(/\s+/g, "")] ?? fallback;
}

export function inferTransportModeFromSheet(sheetName: string) {
  const name = sheetName.replace(/\s+/g, "");
  if (name.includes("海运")) return "海运";
  if (name.includes("陆运") || name.includes("陆路")) return "陆运";
  if (name.includes("空运")) return "空运";
  return "";
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/,/g, "").trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Normalizes cards saved by older versions and defaults legacy air cards to Mainland origin. */
export function normalizeOfficialCard(raw: Partial<OfficialPriceCard>, index = 0): OfficialPriceCard {
  const incrementWeightG = finiteNumber(raw.incrementWeightG);
  const incrementPrice = finiteNumber(raw.incrementPrice) ?? finiteNumber(raw.incrementPricePer10G) ?? 0;
  return {
    id: String(raw.id ?? `official-${index}`),
    origin: normalizeOrigin(raw.origin, "大陆"),
    transportMode: normalizeTransportMode(raw.transportMode, "空运"),
    cardType: String(raw.cardType ?? "").trim(),
    country: String(raw.country ?? "").trim(),
    region: String(raw.region ?? "").trim(),
    channel: String(raw.channel ?? "").trim(),
    currency: String(raw.currency ?? "").trim(),
    startingWeightG: finiteNumber(raw.startingWeightG) ?? 0,
    startingPrice: finiteNumber(raw.startingPrice) ?? 0,
    incrementWeightG: incrementWeightG && incrementWeightG > 0 ? incrementWeightG : 10,
    incrementPrice,
    sourceFile: raw.sourceFile,
    sourceSheet: raw.sourceSheet,
    sourceRow: raw.sourceRow,
  };
}

export function normalizeOfficialCards(cards: unknown): OfficialPriceCard[] {
  if (!Array.isArray(cards)) return [];
  return cards.map((card, index) => normalizeOfficialCard((card ?? {}) as Partial<OfficialPriceCard>, index));
}
