import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import type { ResumeData, TemplateId } from "@/lib/resume/model";
import {
  measureResumeDocument,
  paginateResumeContent,
  RESUME_PAGE_GAP,
  RESUME_PAGE_HEIGHT,
  RESUME_PAGE_WIDTH,
  type ResumeDocumentPage,
} from "@/lib/resume/pagination";
import { ResumeDocument, RESUME_CSS } from "./resume-document";

const INITIAL_PAGE: ResumeDocumentPage = {
  showHeader: true,
  sections: [],
  pageNumber: 1,
};

/** A4 workspace with live, content-measured pagination and zoom controls. */
export const ResumePreview = forwardRef<HTMLDivElement, { data: ResumeData; template: TemplateId }>(
  function ResumePreview({ data, template }, docRef) {
    const wrap = useRef<HTMLDivElement>(null);
    const measurementRoot = useRef<HTMLDivElement>(null);
    const [fit, setFit] = useState(0.6);
    const [zoom, setZoom] = useState<number | null>(null);
    const [pages, setPages] = useState<ResumeDocumentPage[]>([INITIAL_PAGE]);
    const scale = zoom ?? fit;
    const pageCount = pages.length;
    const previewHeight = pageCount * RESUME_PAGE_HEIGHT + (pageCount - 1) * RESUME_PAGE_GAP;

    useEffect(() => {
      const el = wrap.current;
      if (!el) return;
      const ro = new ResizeObserver(() =>
        setFit(Math.min(1.1, (el.clientWidth - 48) / RESUME_PAGE_WIDTH)),
      );
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    const updatePagination = useCallback(() => {
      const article = measurementRoot.current?.querySelector<HTMLElement>(".rd");
      if (!article) return;
      const layout = paginateResumeContent(measureResumeDocument(article));
      setPages(layout.map((page, index) => ({ ...page, pageNumber: index + 1 })));
    }, []);

    useLayoutEffect(() => {
      updatePagination();
      const article = measurementRoot.current?.querySelector<HTMLElement>(".rd");
      if (!article) return;
      const observer = new ResizeObserver(updatePagination);
      observer.observe(article);
      void document.fonts?.ready.then(updatePagination);
      return () => observer.disconnect();
    }, [data, template, updatePagination]);

    return (
      <div className="flex h-full flex-col rounded-xl border bg-muted/60">
        <div className="flex items-center justify-between gap-2 border-b bg-card/70 px-3 py-2 text-xs">
          <span className="text-muted-foreground">
            {pageCount === 1 ? "1 page" : `${pageCount} pages`} · A4
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom(Math.max(0.3, scale - 0.1))}
              className="rounded-md p-1.5 hover:bg-muted"
            >
              <Minus className="size-3.5" />
            </button>
            <span className="w-10 text-center tabular-nums">{Math.round(scale * 100)}%</span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom(Math.min(1.6, scale + 0.1))}
              className="rounded-md p-1.5 hover:bg-muted"
            >
              <Plus className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(null)}
              className="ml-1 inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-muted"
            >
              <Maximize2 className="size-3" /> Fit
            </button>
          </div>
        </div>
        <div ref={wrap} className="relative flex-1 overflow-auto p-6">
          <style>{RESUME_CSS}</style>
          <div
            className="mx-auto"
            style={{ width: RESUME_PAGE_WIDTH * scale, height: previewHeight * scale }}
          >
            <div
              className="origin-top-left"
              style={{ width: RESUME_PAGE_WIDTH, transform: `scale(${scale})` }}
            >
              <div ref={docRef} className="resume-document-pages">
                {pages.map((page) => (
                  <ResumeDocument
                    key={page.pageNumber}
                    data={data}
                    template={template}
                    page={page}
                  />
                ))}
              </div>
            </div>
          </div>
          <div
            ref={measurementRoot}
            aria-hidden="true"
            style={{
              position: "absolute",
              left: -100000,
              top: 0,
              width: RESUME_PAGE_WIDTH,
              visibility: "hidden",
              pointerEvents: "none",
            }}
          >
            <ResumeDocument data={data} template={template} />
          </div>
        </div>
      </div>
    );
  },
);
