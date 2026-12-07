import { REPORTS, type Report } from "@/data/reports";
import { SUPABASE_URL } from "@/lib/content";
import { safeUrl } from "@/lib/site";

// Every report opens at an address on emfc.es: /reports/<the report's id>.pdf.
//
// The PDFs bundled with the site (public/reports) already live there. A PDF uploaded on the admin
// page is kept in the database's storage under a long name (rqgjcdttfccemcyxulub.supabase.co/storage/
// v1/object/public/reports/<id>-<upload time>.pdf); its links point at /reports/<id>.pdf instead, and
// src/routes/reports.$file.ts fetches the file from storage and sends it on. The stored address stays
// in the database, so the admin page and deleting a report work as before.

/** The bundled PDFs: every one of them is in the fallback list (src/data/reports.ts). */
const BUNDLED = new Set(
  REPORTS.map((r) => r.file).filter((f): f is string => !!f && f.startsWith("/reports/")),
);

/** The file's name in the reports bucket if `file` is an upload in this site's own storage. */
export function storedReport(file: string | null | undefined): string | undefined {
  if (!file || !SUPABASE_URL) return undefined;
  const prefix = `${new URL(SUPABASE_URL).origin}/storage/v1/object/public/reports/`;
  if (!file.startsWith(prefix)) return undefined;
  const name = file.slice(prefix.length);
  return /^[^/?#]+\.pdf$/i.test(name) ? name : undefined;
}

/** The address a report's "Read PDF" button opens. */
export function reportHref(r: Pick<Report, "id" | "file">): string | undefined {
  const file = safeUrl(r.file);
  if (!file || !storedReport(file)) return file;
  const clean = `/reports/${encodeURIComponent(r.id)}.pdf`;
  // A bundled PDF is served before the site's code sees the request. If one of the bundled reports
  // gets a new PDF on the admin page, its old address would still show the old file, so the new one
  // opens at the same address without ".pdf".
  return BUNDLED.has(clean) ? clean.slice(0, -4) : clean;
}
