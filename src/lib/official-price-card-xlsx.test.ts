import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { parseOfficialPriceCardFiles } from "./official-price-card-xlsx";
import { OFFICIAL_PRICE_CARDS } from "../data/official-price-card-seed";

function workbookFile(rowsBySheet: Record<string, unknown[][]>, name = "official.xlsx") {
  const workbook = XLSX.utils.book_new();
  for (const [sheetName, rows] of Object.entries(rowsBySheet)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), sheetName);
  }
  const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new File([bytes], name);
}

describe("parseOfficialPriceCardFiles", () => {
  it("reads all sheets, keeps only 跨境物流成本 columns, and parses per-N-gram increments", async () => {
    const file = workbookFile({
      "海运": [
        ["始发地", "国家", "地区", "价卡类型", "渠道", "币种", "跨境物流成本", null, null, "买家支付运费", "卖家支付运费", null, null],
        [null, null, null, null, null, null, "起重重量 (g)", "起重价格", "续重价格", "起重重量 (g)", "起重价格", "续重价格", null],
        ["大陆", "马来西亚", "全境", "标准价卡", "Economy\n(by sea)", "MYR", 50, 0.65, "0.5/50g", 0, 0.65, "0.5/50g", null],
        [null, null, null, "重货价卡", null, null, 1000, 6, "5/1000g", 0, 6, "5/1000g", null],
      ],
      "大陆始发": [
        ["始发地", "国家", "运输方式", "地区", "渠道", "币种", "跨境物流成本", null, null],
        [null, null, null, null, null, null, "起重重量 (g)", "起重价格", "续重价格（每10g）"],
        ["大陆", "泰国", "陆运", "Zone A", "Standard", "THB", 10, 0.4, 0.4],
        ["香港", "新加坡", "空运", "全境", "Express", "SGD", 40, 0.98, 0.15],
      ],
    });

    const parsed = await parseOfficialPriceCardFiles([file]);

    expect(parsed.cards).toHaveLength(4);
    expect(parsed.summary.blockers).toBe(0);
    expect(parsed.cards[0]).toMatchObject({
      origin: "大陆", transportMode: "海运", cardType: "标准价卡", country: "马来西亚", channel: "Economy (by sea)",
      startingWeightG: 50, startingPrice: 0.65, incrementWeightG: 50, incrementPrice: 0.5,
    });
    expect(parsed.cards[1]).toMatchObject({ cardType: "重货价卡", incrementWeightG: 1000, incrementPrice: 5 });
    expect(parsed.cards[2]).toMatchObject({ origin: "大陆", transportMode: "陆运", country: "泰国", startingPrice: 0.4 });
    expect(parsed.cards[3]).toMatchObject({ origin: "香港", transportMode: "空运", country: "新加坡", incrementWeightG: 10, incrementPrice: 0.15 });
  });

  const actualPath = resolve(__dirname, "../../../官方价卡1226.xlsx");
  it.skipIf(!existsSync(actualPath))("parses the supplied 官方价卡1226.xlsx exactly", async () => {
    const file = new File([readFileSync(actualPath)], "官方价卡1226.xlsx");
    const parsed = await parseOfficialPriceCardFiles([file]);

    expect(parsed.cards).toHaveLength(29);
    expect(parsed.summary).toMatchObject({ rows: 29, countries: 5, blockers: 0, origins: { "大陆": 16, "香港": 13 }, transportModes: { "海运": 4, "陆运": 7, "空运": 18 } });
    const signature = (card: typeof parsed.cards[number]) => [
      card.origin, card.transportMode, card.cardType, card.country, card.region, card.channel, card.currency,
      card.startingWeightG, card.startingPrice, card.incrementWeightG, card.incrementPrice,
    ].join("|");
    expect(new Set(parsed.cards.map(signature))).toEqual(new Set(OFFICIAL_PRICE_CARDS.map(signature)));
  });
});
