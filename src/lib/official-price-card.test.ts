import { describe, expect, it } from "vitest";
import { OFFICIAL_PRICE_CARDS } from "../data/price-card-seed";
import { quoteOfficial } from "./pricing";

/**
 * Built-in official cards must match:
 * 官方价卡1226.xlsx / 海运 + 大陆始发 + 香港始发 / 跨境物流成本 columns only.
 */
describe("OFFICIAL_PRICE_CARDS", () => {
  it("contains all 29 cards from the 2026-12-26 workbook", () => {
    expect(OFFICIAL_PRICE_CARDS).toHaveLength(29);
    expect(new Set(OFFICIAL_PRICE_CARDS.map((card) => card.country)).size).toBe(5);

    const origins = OFFICIAL_PRICE_CARDS.reduce<Record<string, number>>((acc, card) => {
      acc[card.origin] = (acc[card.origin] ?? 0) + 1;
      return acc;
    }, {});
    expect(origins).toEqual({ "大陆": 16, "香港": 13 });

    const modes = OFFICIAL_PRICE_CARDS.reduce<Record<string, number>>((acc, card) => {
      acc[card.transportMode] = (acc[card.transportMode] ?? 0) + 1;
      return acc;
    }, {});
    expect(modes).toEqual({ "海运": 4, "陆运": 7, "空运": 18 });
  });

  it("parses sea standard and heavy cards with their own increment units", () => {
    const myStandard = OFFICIAL_PRICE_CARDS.find((card) => card.transportMode === "海运" && card.country === "马来西亚" && card.cardType === "标准价卡");
    const myHeavy = OFFICIAL_PRICE_CARDS.find((card) => card.transportMode === "海运" && card.country === "马来西亚" && card.cardType === "重货价卡");
    const sgStandard = OFFICIAL_PRICE_CARDS.find((card) => card.transportMode === "海运" && card.country === "新加坡" && card.cardType === "标准价卡");

    expect(myStandard).toMatchObject({ origin: "大陆", startingWeightG: 50, startingPrice: 0.65, incrementWeightG: 50, incrementPrice: 0.5, currency: "MYR" });
    expect(myHeavy).toMatchObject({ origin: "大陆", startingWeightG: 1000, startingPrice: 6, incrementWeightG: 1000, incrementPrice: 5 });
    expect(sgStandard).toMatchObject({ origin: "大陆", startingWeightG: 100, startingPrice: 0.4, incrementWeightG: 50, incrementPrice: 0.3, currency: "SGD" });
  });

  it("uses the new increment unit in quote calculation and gates heavy cards by starting weight", () => {
    const quotes = quoteOfficial(OFFICIAL_PRICE_CARDS, "马来西亚", 0.5, "大陆", "海运");
    const standard = quotes.find((quote) => quote.card.cardType === "标准价卡");
    const heavy = quotes.find((quote) => quote.card.cardType === "重货价卡");

    expect(quotes).toHaveLength(1);
    expect(standard?.steps).toBe(9);
    expect(standard?.amount).toBeCloseTo(0.65 + 9 * 0.5, 10);
    expect(heavy).toBeUndefined();

    const atThreshold = quoteOfficial(OFFICIAL_PRICE_CARDS, "马来西亚", 1, "大陆", "海运");
    expect(atThreshold).toHaveLength(2);
    expect(atThreshold.find((quote) => quote.card.cardType === "重货价卡")?.amount).toBeCloseTo(6, 10);

    const sg = quoteOfficial(OFFICIAL_PRICE_CARDS, "新加坡", 0.15, "大陆", "海运").find((quote) => quote.card.cardType === "标准价卡");
    expect(sg?.steps).toBe(1);
    expect(sg?.amount).toBeCloseTo(0.7, 10);
    expect(quoteOfficial(OFFICIAL_PRICE_CARDS, "新加坡", 0.999, "大陆", "海运")).toHaveLength(1);
  });

  it("filters official quotes by origin and transport mode", () => {
    const mainlandAir = quoteOfficial(OFFICIAL_PRICE_CARDS, "西马", 0.031, "大陆", "空运");
    const hongKongAir = quoteOfficial(OFFICIAL_PRICE_CARDS, "西马", 0.031, "香港", "空运");
    const hongKongLand = quoteOfficial(OFFICIAL_PRICE_CARDS, "泰国", 0.011, "香港", "陆运");
    const mainlandLand = quoteOfficial(OFFICIAL_PRICE_CARDS, "泰国", 0.011, "大陆", "陆运");

    expect(mainlandAir).toHaveLength(1);
    expect(mainlandAir[0]?.amount).toBeCloseTo(0.14, 10);
    expect(hongKongAir).toHaveLength(1);
    expect(hongKongAir[0]?.amount).toBeCloseTo(0.14, 10);
    expect(hongKongLand).toHaveLength(0);
    expect(mainlandLand).toHaveLength(3);
    expect(mainlandLand.every((quote) => quote.amount === 0.8)).toBe(true);
  });

  it("treats 全境 sea cards as available for West/East Malaysia region selections", () => {
    const westSea = quoteOfficial(OFFICIAL_PRICE_CARDS, "西马", 1, "大陆", "海运");
    const eastSea = quoteOfficial(OFFICIAL_PRICE_CARDS, "东马", 1, "大陆", "海运");

    expect(westSea).toHaveLength(2);
    expect(eastSea).toHaveLength(2);
    expect(westSea.every((quote) => quote.card.region === "全境")).toBe(true);
  });

  it("pricing weight boundary uses ceil by the card increment", () => {
    const q30 = quoteOfficial(OFFICIAL_PRICE_CARDS, "西马", 0.03, "大陆", "空运").find((quote) => quote.card.region === "西马");
    const q31 = quoteOfficial(OFFICIAL_PRICE_CARDS, "西马", 0.031, "大陆", "空运").find((quote) => quote.card.region === "西马");

    expect(q30?.steps).toBe(0);
    expect(q30?.amount).toBeCloseTo(0.06, 10);
    expect(q31?.steps).toBe(1);
    expect(q31?.amount).toBeCloseTo(0.14, 10);
  });
});
