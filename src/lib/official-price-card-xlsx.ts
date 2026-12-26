import * as XLSX from "xlsx";
import type { OfficialImportSummary, OfficialPriceCard, ParsedOfficialPriceCards, PreviewIssue } from "../types";
import { inferTransportModeFromSheet, normalizeOrigin, normalizeTransportMode } from "./official-price-card";

const MAX_FILES = 10;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

type Cell = string | number | boolean | null | undefined;

function text(value: unknown) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\s+/g, " ").trim();
}

function compact(value: unknown) {
  return text(value).toLowerCase().replace(/\s+/g, "").replace(/[（）()]/g, "");
}

function parseNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/,/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseIncrement(value: unknown): { price: number; weightG: number } | null {
  if (typeof value === "number") return Number.isFinite(value) ? { price: value, weightG: 10 } : null;
  const raw = text(value);
  if (!raw) return null;
  const match = raw.match(/([\d,.]+)\s*(?:元)?\s*\/\s*([\d,.]+)\s*(?:g|克)/i);
  if (match) {
    const price = parseNumber(match[1]);
    const weightG = parseNumber(match[2]);
    if (price === null || weightG === null || weightG <= 0) return null;
    return { price, weightG };
  }
  const price = parseNumber(raw);
  return price === null ? null : { price, weightG: 10 };
}

function fillMerges(rows: Cell[][], merges: XLSX.Range[] = []) {
  for (const merge of merges) {
    const value = rows[merge.s.r]?.[merge.s.c];
    if (value === null || value === undefined || value === "") continue;
    for (let r = merge.s.r; r <= merge.e.r; r += 1) {
      if (!rows[r]) rows[r] = [];
      for (let c = merge.s.c; c <= merge.e.c; c += 1) {
        rows[r][c] = value;
      }
    }
  }
}

function findHeaderEnd(rows: Cell[][]) {
  const limit = Math.min(rows.length, 12);
  for (let r = 0; r < limit; r += 1) {
    const joined = rows[r].map(text).join(" ");
    if (joined.includes("起重重量") && joined.includes("起重价格") && joined.includes("续重")) return r;
  }
  return -1;
}

function buildHeaders(rows: Cell[][], headerEnd: number) {
  const width = Math.max(...rows.slice(0, headerEnd + 1).map((row) => row.length), 0);
  return Array.from({ length: width }, (_, c) => {
    const parts: string[] = [];
    for (let r = 0; r <= headerEnd; r += 1) {
      const value = text(rows[r]?.[c]);
      if (value && !parts.includes(value)) parts.push(value);
    }
    const label = parts.join(" | ");
    return { label, compact: compact(label) };
  });
}

function findColumn(headers: Array<{ label: string; compact: string }>, aliases: string[], options: { cost?: boolean } = {}) {
  const normalizedAliases = aliases.map(compact);
  let candidates = headers
    .map((header, index) => ({ ...header, index }))
    .filter((header) => normalizedAliases.some((alias) => header.compact.includes(alias)));
  if (options.cost) {
    const costCandidates = candidates.filter((header) => header.compact.includes("跨境物流成本"));
    candidates = costCandidates.length
      ? costCandidates
      : candidates.filter((header) => !header.compact.includes("买家") && !header.compact.includes("卖家"));
  }
  return candidates[0]?.index ?? null;
}

export async function parseOfficialPriceCardFiles(files: File[]): Promise<ParsedOfficialPriceCards> {
  if (!files.length) throw new Error("请选择至少一个官方价卡 .xlsx 文件");
  if (files.length > MAX_FILES) throw new Error(`一次最多上传 ${MAX_FILES} 个文件`);

  const cards: OfficialPriceCard[] = [];
  const issues: PreviewIssue[] = [];
  const parsedFiles: ParsedOfficialPriceCards["files"] = [];
  let cardSequence = 0;

  for (const file of files) {
    if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error(`${file.name} 不是 .xlsx 文件`);
    if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} 超过 8 MiB 限制`);

    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const fileSheets: string[] = [];
    let fileRows = 0;

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const rows = (XLSX.utils.sheet_to_json<Cell[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true }) as Cell[][]).map((row) => [...row]);
      fillMerges(rows, sheet["!merges"]);
      const headerEnd = findHeaderEnd(rows);
      if (headerEnd < 0) continue;

      const headers = buildHeaders(rows, headerEnd);
      const columns = {
        origin: findColumn(headers, ["始发地", "出发地", "起运地", "发货地", "origin"]),
        transportMode: findColumn(headers, ["运输方式", "运输类型", "运输模式", "transportmode"]),
        country: findColumn(headers, ["国家", "目的国", "目的地国家", "country"]),
        region: findColumn(headers, ["地区", "区域", "region"]),
        channel: findColumn(headers, ["渠道", "channel"]),
        currency: findColumn(headers, ["币种", "货币", "currency"]),
        cardType: findColumn(headers, ["价卡类型", "卡类型", "cardtype"]),
        startingWeightG: findColumn(headers, ["起重重量", "起始重量", "首重重量", "起始计费重量"], { cost: true }),
        startingPrice: findColumn(headers, ["起重价格", "起始价格", "首重价格"], { cost: true }),
        increment: findColumn(headers, ["续重价格", "续重单价", "续重费"], { cost: true }),
      };

      const missingRequired = (["country", "channel", "currency", "startingWeightG", "startingPrice", "increment"] as const)
        .filter((key) => columns[key] === null);
      if (missingRequired.length) {
        issues.push({
          level: "blocker",
          provider: sheetName,
          row: headerEnd + 1,
          message: `工作表「${sheetName}」缺少必要列：${missingRequired.join("、")}`,
        });
        continue;
      }

      if (columns.origin === null) {
        issues.push({ level: "warning", provider: sheetName, row: headerEnd + 1, message: `工作表「${sheetName}」未识别始发地列，已按工作表名称或默认值推断` });
      }
      if (columns.transportMode === null) {
        issues.push({ level: "warning", provider: sheetName, row: headerEnd + 1, message: `工作表「${sheetName}」未识别运输方式列，已按工作表名称或默认值推断` });
      }

      let lastOrigin = "";
      let lastMode = "";
      let lastCountry = "";
      let lastRegion = "";
      let lastRegionCountry = "";
      let lastChannel = "";
      let lastCurrency = "";
      let sheetRows = 0;

      for (let r = headerEnd + 1; r < rows.length; r += 1) {
        const row = rows[r] ?? [];
        if (!row.some((value) => text(value))) continue;
        if (row.some((value) => /^(备注|注[:：]|说明[:：]?)/.test(text(value)))) continue;

        const startingWeightG = columns.startingWeightG === null ? null : parseNumber(row[columns.startingWeightG]);
        const startingPrice = columns.startingPrice === null ? null : parseNumber(row[columns.startingPrice]);
        const increment = columns.increment === null ? null : parseIncrement(row[columns.increment]);
        if (startingWeightG === null && startingPrice === null && increment === null) continue;

        const rowNumber = r + 1;
        if (startingWeightG === null || startingWeightG <= 0 || startingPrice === null || startingPrice < 0 || increment === null || increment.price < 0) {
          issues.push({ level: "blocker", provider: sheetName, row: rowNumber, message: "跨境物流成本数据不完整或格式无法识别" });
          continue;
        }

        const rawOrigin = columns.origin === null ? "" : text(row[columns.origin]);
        if (rawOrigin) lastOrigin = rawOrigin;
        const originSource = lastOrigin || (sheetName.includes("香港") ? "香港" : sheetName.includes("大陆") ? "大陆" : "");
        const origin = normalizeOrigin(originSource, "");
        if (!origin) {
          issues.push({ level: "blocker", provider: sheetName, row: rowNumber, message: `始发地「${originSource || "空"}」无法识别，仅支持大陆/香港` });
          continue;
        }

        const rawMode = columns.transportMode === null ? "" : text(row[columns.transportMode]);
        if (rawMode) lastMode = rawMode;
        const modeSource = lastMode || inferTransportModeFromSheet(sheetName);
        const transportMode = normalizeTransportMode(modeSource, "");
        if (!transportMode) {
          issues.push({ level: "blocker", provider: sheetName, row: rowNumber, message: `运输方式「${modeSource || "空"}」无法识别，仅支持空运/海运/陆运` });
          continue;
        }

        if (columns.country !== null) {
          const value = text(row[columns.country]);
          if (value) lastCountry = value;
        }
        if (columns.channel !== null) {
          const value = text(row[columns.channel]);
          if (value) lastChannel = value;
        }
        if (columns.currency !== null) {
          const value = text(row[columns.currency]);
          if (value) lastCurrency = value;
        }

        if (!lastCountry || !lastChannel || !lastCurrency) {
          issues.push({ level: "blocker", provider: sheetName, row: rowNumber, message: "国家、渠道或币种为空" });
          continue;
        }

        const rawRegion = columns.region === null ? "" : text(row[columns.region]);
        const region = rawRegion || (lastRegionCountry === lastCountry ? lastRegion : "");
        if (rawRegion) {
          lastRegion = rawRegion;
          lastRegionCountry = lastCountry;
        }

        cardSequence += 1;
        cards.push({
          id: `official-${cardSequence}`,
          origin,
          transportMode,
          cardType: columns.cardType === null ? "" : text(row[columns.cardType]),
          country: lastCountry,
          region,
          channel: lastChannel,
          currency: lastCurrency,
          startingWeightG,
          startingPrice,
          incrementWeightG: increment.weightG,
          incrementPrice: increment.price,
          sourceFile: file.name,
          sourceSheet: sheetName,
          sourceRow: rowNumber,
        });
        fileRows += 1;
        sheetRows += 1;
      }

      if (sheetRows) fileSheets.push(sheetName);
    }

    if (!fileRows) {
      issues.push({ level: "blocker", provider: file.name, row: 0, message: "未在该文件中识别到官方价卡数据" });
    }
    parsedFiles.push({ filename: file.name, sheets: fileSheets, rows: fileRows });
  }

  if (!cards.length) throw new Error("未识别到有效的官方价卡，请检查表头与跨境物流成本列");

  const seen = new Map<string, OfficialPriceCard>();
  const uniqueCards: OfficialPriceCard[] = [];
  for (const card of cards) {
    const key = [card.origin, card.transportMode, card.cardType, card.country, card.region, card.channel, card.currency, card.startingWeightG, card.incrementWeightG].join("|");
    const existing = seen.get(key);
    if (existing) {
      issues.push({
        level: "blocker",
        provider: card.sourceSheet ?? "官方价卡",
        row: card.sourceRow ?? 0,
        message: `存在重复价卡：${card.origin} / ${card.transportMode} / ${card.country} ${card.region} / ${card.channel} / ${card.cardType || "默认"}`,
      });
      continue;
    }
    seen.set(key, card);
    uniqueCards.push(card);
  }

  const origins: Record<string, number> = {};
  const transportModes: Record<string, number> = {};
  for (const card of uniqueCards) {
    origins[card.origin] = (origins[card.origin] ?? 0) + 1;
    transportModes[card.transportMode] = (transportModes[card.transportMode] ?? 0) + 1;
  }
  const summary: OfficialImportSummary = {
    rows: uniqueCards.length,
    countries: new Set(uniqueCards.map((card) => card.country)).size,
    origins,
    transportModes,
    blockers: issues.filter((issue) => issue.level === "blocker").length,
    warnings: issues.filter((issue) => issue.level === "warning").length,
  };

  return { cards: uniqueCards, issues, files: parsedFiles, summary };
}
