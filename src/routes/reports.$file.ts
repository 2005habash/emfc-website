import { createFileRoute } from "@tanstack/react-router";
import { loadReports } from "@/lib/content";
import { storedReport } from "@/lib/report-links";
import { safeUrl } from "@/lib/site";

// emfc.es/reports/<id>.pdf for a report whose PDF was uploaded on the admin page (src/lib/report-links.ts
// explains why). The bundled PDFs in public/reports never get here: the host serves those files first.
// The file is fetched from the database's storage and streamed on, so the address bar keeps the short
// address, and a PDF above Vercel's 4.5 MB limit for a function's reply still goes through (streamed
// replies are exempt). Only uploads in the site's own reports bucket are passed on, so this can't be
// used to fetch anything else.

/** Headers passed on from the browser, so a cached copy or part of the file can be asked for. */
const ASKED = ["range", "if-none-match", "if-modified-since"];
/** Headers passed back from the storage. */
const SENT = ["content-length", "content-range", "accept-ranges", "etag", "last-modified"];

const notFound = () =>
  new Response("Report not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=60" },
  });

async function serve(request: Request, name: string, withBody: boolean) {
  const id = name.replace(/\.pdf$/i, "");
  const report = (await loadReports()).find((r) => r.id === id && r.status === "published");
  const file = safeUrl(report?.file);
  if (!file) return notFound();

  if (!storedReport(file)) {
    // A report whose PDF is a bundled file under another name: send the visitor to it.
    const here = new URL(request.url).pathname;
    return file.startsWith("/") && file !== here
      ? new Response(null, { status: 302, headers: { location: file } })
      : notFound();
  }

  // Wait at most 10 seconds for the storage to start answering; the download itself may take longer.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 10_000);
  let upstream: Response;
  try {
    const headers = new Headers();
    for (const h of ASKED) {
      const v = request.headers.get(h);
      if (v) headers.set(h, v);
    }
    upstream = await fetch(file, {
      method: withBody ? "GET" : "HEAD",
      headers,
      signal: stop.signal,
    });
  } catch (error) {
    console.error(`Report ${id}: the storage did not answer`, error);
    return new Response("The report could not be loaded. Please try again in a moment.", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  } finally {
    clearTimeout(timer);
  }
  if (!upstream.ok && upstream.status !== 304) {
    console.error(`Report ${id}: the storage answered ${upstream.status} for ${file}`);
    await upstream.body?.cancel();
    return notFound();
  }

  const headers = new Headers({
    "content-type": "application/pdf",
    // Opens in the browser; saved, it is named after the report rather than the upload.
    "content-disposition": `inline; filename="${id}.pdf"`,
    "cache-control": "public, max-age=3600",
  });
  for (const h of SENT) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(withBody ? upstream.body : null, { status: upstream.status, headers });
}

export const Route = createFileRoute("/reports/$file")({
  server: {
    handlers: {
      GET: ({ request, params }) => serve(request, params.file, true),
      HEAD: ({ request, params }) => serve(request, params.file, false),
    },
  },
});
