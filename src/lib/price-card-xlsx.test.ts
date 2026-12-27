import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parsePriceCardFiles } from "./price-card-xlsx";

const headers = [
  "服务商", "国家/地区", "始发地", "渠道名称", "运输方式", "可承接品类", "计费重量口径", "计费模式",
  "重量下限(kg)", "重量上限(kg)", "下限是否包含", "上限是否包含", "首重(kg)", "首重费(元)",
  "续重单位(kg)", "续重费(元)", "运费单价(元/kg)", "操作费(元/票)", "体积重除数", "单票限重(kg)",
  "参考时效", "增值服务", null, null, null, null, null, null, "尺寸及其他限制",
];

async function parseAoa(aoa: unknown[][], name = "test.xlsx") {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(aoa), "价卡");
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return parsePriceCardFiles([new File([bytes], name, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })]);
}

describe("unified 29-column service card template", () => {
  it("reads the origin column and data starting at row 4", async () => {
    const data = [
      "棋洋", "泰国", "香港", "香港发-泰国空运小包", "空运", "化妆品/护肤品", "实重&体积重取大", "每KG+操作费",
      0, 3, false, true, null, null, null, null, 40, 15, 6000, 3, "4-8天", null, null, null, null, null, null, null,
      "最低计费重10g；续量 0.001kg；币种CNY。",
    ];
    const result = await parseAoa([
      ["统一价卡模板｜标准字段版"], ["说明"], headers, data,
    ]);
    expect(result.summary).toMatchObject({ rows: 1, computable: 1, blockers: 0 });
    expect(result.cards[0]).toMatchObject({ origin: "香港", destination: "泰国", transportMode: "空运", ratePerKg: 40, handlingFee: 15, kgIncrement: 0.001 });
  });

  it("rejects the old country-first header layout", async () => {
    const oldHeaders = [...headers];
    [oldHeaders[1], oldHeaders[2]] = [oldHeaders[2], oldHeaders[1]];
    await expect(parseAoa([["统一价卡模板"], [], oldHeaders])).rejects.toThrow("第 3 行表头不符合统一模板");
  });
});
