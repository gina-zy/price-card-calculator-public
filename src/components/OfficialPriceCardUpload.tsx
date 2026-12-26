import { FileSpreadsheet, Upload } from "lucide-react";
import { useState } from "react";
import { priceCardApi } from "../api";
import { Alert, EmptyState } from "./ui/Feedback";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { Card, CardBody, CardHeader } from "./ui/Card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/Table";
import { toast } from "./ui/Toaster";
import { useLocale } from "../locale-context";
import { parseOfficialPriceCardFiles } from "../lib/official-price-card-xlsx";
import { usePriceCards, writeLocalDocument } from "../price-card-context";
import type { ParsedOfficialPriceCards, PriceCardDocument } from "../types";

export function OfficialPriceCardUpload({ adminPassword }: { adminPassword: string }) {
  const { t } = useLocale();
  const { serviceCards, officialCards, version, refresh } = usePriceCards();
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<ParsedOfficialPriceCards | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chooseFiles = (list: FileList | null) => {
    const next = Array.from(list ?? []).filter((file) => file.name.toLowerCase().endsWith(".xlsx"));
    setFiles(next);
    setPreview(null);
    setError(next.length ? "" : t.maintenance.validationFailed);
  };

  const validate = async () => {
    setBusy(true);
    setError("");
    try {
      const parsed = await parseOfficialPriceCardFiles(files);
      setPreview(parsed);
    } catch (cause) {
      setPreview(null);
      setError(cause instanceof Error ? cause.message : t.maintenance.validationFailed);
    } finally {
      setBusy(false);
    }
  };

  const publish = async () => {
    if (!preview || preview.summary.blockers > 0) return;
    setBusy(true);
    setError("");
    try {
      const now = new Date();
      const document: PriceCardDocument = {
        schemaVersion: 2,
        version: `official-${now.toISOString()}`,
        updatedAt: now.toISOString(),
        source: preview.files.map((file) => file.filename).join("、"),
        summary: version.summary,
        serviceCards,
        officialCards: preview.cards,
      };
      try {
        await priceCardApi.publish(document, adminPassword);
      } catch {
        writeLocalDocument(document);
      }
      await refresh();
      setFiles([]);
      setPreview(null);
      toast.success(t.maintenance.officialPublishSuccess);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.maintenance.publishFailed);
    } finally {
      setBusy(false);
    }
  };

  const incrementLabel = (price: number, weightG: number) => `${price}/${weightG}g`;
  const summary = preview?.summary;
  const originText = Object.entries(summary?.origins ?? {}).map(([key, value]) => `${key} ${value}`).join(" / ");
  const modeText = Object.entries(summary?.transportModes ?? {}).map(([key, value]) => `${key} ${value}`).join(" / ");

  return (
    <Card className="mt-6">
      <CardHeader title={t.maintenance.officialUploadTitle} description={t.maintenance.officialUploadDescription} />
      <CardBody className="space-y-4">
        <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-4 text-center hover:bg-canvas">
          <FileSpreadsheet aria-hidden="true" className="text-fg-subtle" size={28} />
          <span className="text-sm font-medium">{t.maintenance.officialUploadDrop}</span>
          <span className="text-xs text-fg-subtle">{t.maintenance.officialUploadRule}</span>
          <input className="sr-only" multiple accept=".xlsx" type="file" onChange={(event) => chooseFiles(event.target.files)} />
        </label>
        {files.length ? <div className="rounded-lg border bg-canvas p-3 text-sm"><strong>{t.maintenance.selectedFiles}</strong><ul className="mt-2 list-disc pl-5 text-fg-muted">{files.map((file) => <li key={`${file.name}-${file.size}`}>{file.name}</li>)}</ul></div> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!files.length || busy} loading={busy && !preview} variant="primary" onClick={() => void validate()}><Upload size={16} />{t.maintenance.officialValidate}</Button>
          <Button disabled={!preview || busy || (summary?.blockers ?? 0) > 0} loading={busy && Boolean(preview)} onClick={() => void publish()}>{t.maintenance.officialConfirmPublish}</Button>
        </div>

        <div className="rounded-lg border bg-canvas p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{t.maintenance.officialCurrentTitle}</strong>
            <Badge>{t.maintenance.officialSummary.replace("{rows}", String(officialCards.length)).replace("{countries}", String(new Set(officialCards.map((card) => card.country)).size))}</Badge>
          </div>
          <p className="mt-2 text-xs text-fg-muted">{originText || "—"} · {modeText || "—"}</p>
        </div>

        {preview ? (
          <div className="space-y-3">
            <Alert tone={summary?.blockers ? "danger" : summary?.warnings ? "warning" : "success"}>
              {t.maintenance.officialPreviewReady} · {t.maintenance.officialSummary.replace("{rows}", String(summary?.rows ?? 0)).replace("{countries}", String(summary?.countries ?? 0))}
            </Alert>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge>{t.maintenance.rows} {summary?.rows ?? 0}</Badge>
              <Badge tone="danger">{t.maintenance.officialBlockers} {summary?.blockers ?? 0}</Badge>
              <Badge tone="warning">{t.maintenance.warnings} {summary?.warnings ?? 0}</Badge>
              <Badge>{originText || "—"}</Badge>
              <Badge>{modeText || "—"}</Badge>
            </div>
            {preview.issues.length ? <div className="space-y-2"><h3 className="text-sm font-semibold">{t.maintenance.officialIssuesTitle}</h3>{preview.issues.map((issue, index) => <Alert key={`${issue.provider}-${issue.row}-${index}`} tone={issue.level === "blocker" ? "danger" : "warning"}>{issue.provider}{issue.row > 0 ? ` · #${issue.row}` : ""} · {issue.message}</Alert>)}</div> : <p className="text-sm text-fg-muted">{t.maintenance.officialNoIssues}</p>}
            <div className="max-h-96 overflow-auto rounded-lg border">
              <Table>
                <TableHeader><TableRow><TableHead>{t.maintenance.officialOrigin}</TableHead><TableHead>{t.maintenance.officialTransportMode}</TableHead><TableHead>{t.maintenance.officialCardType}</TableHead><TableHead>{t.maintenance.country}</TableHead><TableHead>{t.maintenance.region}</TableHead><TableHead>{t.maintenance.channel}</TableHead><TableHead>{t.maintenance.currency}</TableHead><TableHead>{t.maintenance.officialStartingWeight}</TableHead><TableHead>{t.maintenance.officialStartingPrice}</TableHead><TableHead>{t.maintenance.officialIncrement}</TableHead></TableRow></TableHeader>
                <TableBody>{preview.cards.map((card) => <TableRow key={card.id}><TableCell>{card.origin}</TableCell><TableCell>{card.transportMode}</TableCell><TableCell>{card.cardType || "—"}</TableCell><TableCell>{card.country}</TableCell><TableCell>{card.region || "—"}</TableCell><TableCell>{card.channel}</TableCell><TableCell>{card.currency}</TableCell><TableCell>{card.startingWeightG}</TableCell><TableCell>{card.startingPrice}</TableCell><TableCell>{incrementLabel(card.incrementPrice, card.incrementWeightG)}</TableCell></TableRow>)}</TableBody>
              </Table>
            </div>
          </div>
        ) : <EmptyState title={t.maintenance.officialNoPreviewTitle} description={t.maintenance.officialNoPreviewDesc} />}
      </CardBody>
    </Card>
  );
}
