import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowLeft, ArrowRight, Expand, Maximize2, Minimize2, Minus, Plus } from "lucide-react";
import { createPortal } from "react-dom";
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
const control =
  "inline-flex items-center justify-center gap-1 rounded-md p-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:cursor-not-allowed";

export const ResumePreview = memo(
  forwardRef<
    HTMLDivElement,
    { data: ResumeData; template: TemplateId; workspaceControls?: boolean }
  >(function ResumePreview({ data, template, workspaceControls = false }, docRef) {
    const panel = useRef<HTMLDivElement>(null);
    const [fullscreen, setFullscreen] = useState(false);
    const [fullscreenError, setFullscreenError] = useState<string | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [mounted, setMounted] = useState(false);
    const wrap = useRef<HTMLDivElement>(null);
    const measurementRoot = useRef<HTMLDivElement>(null);
    const [fit, setFit] = useState(0.6);
    const [zoom, setZoom] = useState<number | null>(null);
    const [pages, setPages] = useState<ResumeDocumentPage[]>([INITIAL_PAGE]);
    const scale = zoom ?? fit;
    const previousScale = useRef(scale);
    const minimumZoom = Math.min(0.3, fit);
    const pageCount = pages.length;
    const previewHeight = pageCount * RESUME_PAGE_HEIGHT + (pageCount - 1) * RESUME_PAGE_GAP;

    useLayoutEffect(() => {
      if (wrap.current && previousScale.current !== scale) {
        wrap.current.scrollTop = (wrap.current.scrollTop / previousScale.current) * scale;
      }
      previousScale.current = scale;
    }, [scale]);

    useEffect(() => {
      setMounted(true);
      const el = wrap.current;
      if (!el) return;
      const resize = () => {
        // A hidden mobile panel has no width; retain its last usable scale.
        if (el.clientWidth > 48)
          setFit(Math.max(0.1, Math.min(1.1, (el.clientWidth - 48) / RESUME_PAGE_WIDTH)));
      };
      resize();
      const ro = new ResizeObserver(resize);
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
    }, [data, template, updatePagination, mounted]);

    useEffect(() => {
      const onFullscreen = () => setFullscreen(document.fullscreenElement === panel.current);
      document.addEventListener("fullscreenchange", onFullscreen);
      return () => document.removeEventListener("fullscreenchange", onFullscreen);
    }, []);

    async function toggleFullscreen() {
      setFullscreenError(null);
      try {
        if (document.fullscreenElement === panel.current) await document.exitFullscreen();
        else if (panel.current?.requestFullscreen) await panel.current.requestFullscreen();
        else
          setFullscreenError(
            "Fullscreen is unavailable in this browser. Use zoom or fit to width.",
          );
      } catch {
        setFullscreenError("Fullscreen could not be opened. Use zoom or fit to width.");
      }
    }

    function goToPage(page: number) {
      const target = Math.max(1, Math.min(pageCount, page));
      wrap.current?.scrollTo({
        top: (target - 1) * (RESUME_PAGE_HEIGHT + RESUME_PAGE_GAP) * scale,
      });
      setCurrentPage(target);
    }

    const visiblePage = Math.min(currentPage, pageCount);
    const documents = useMemo(
      () =>
        pages.map((page) => (
          <ResumeDocument key={page.pageNumber} data={data} template={template} page={page} />
        )),
      [data, template, pages],
    );

    // Keep measuring at A4 width even when mobile users hide the preview.
    // Otherwise an export from the Analysis view would use zero-height blocks.
    const measurement = useMemo(
      () => (
        <div
          ref={measurementRoot}
          aria-hidden="true"
          inert
          style={{
            position: "fixed",
            left: -100000,
            top: 0,
            width: RESUME_PAGE_WIDTH,
            visibility: "hidden",
            pointerEvents: "none",
          }}
        >
          <ResumeDocument data={data} template={template} />
        </div>
      ),
      [data, template],
    );

    return (
      <div
        ref={panel}
        className={`flex h-full min-h-0 min-w-0 flex-col ${workspaceControls ? "" : "rounded-xl border"} ${fullscreen ? "bg-background" : "bg-muted/60"}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/70 px-3 py-2 text-xs">
          <span className="text-muted-foreground">
            {pageCount === 1 ? "1 page" : `${pageCount} pages`} · A4
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom(Math.max(minimumZoom, scale - 0.1))}
              disabled={scale <= minimumZoom}
              className={control}
            >
              <Minus className="size-3.5" />
            </button>
            <span className="w-10 text-center tabular-nums">{Math.round(scale * 100)}%</span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom(Math.min(1.6, scale + 0.1))}
              disabled={scale >= 1.6}
              className={control}
            >
              <Plus className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(null)}
              className={control}
              aria-label="Fit to width"
              aria-pressed={zoom === null}
            >
              <Maximize2 className="size-3" /> Fit
            </button>
            {workspaceControls && (
              <button
                type="button"
                aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen preview"}
                aria-pressed={fullscreen}
                onClick={toggleFullscreen}
                className={control}
              >
                {fullscreen ? <Minimize2 className="size-3.5" /> : <Expand className="size-3.5" />}
              </button>
            )}
          </div>
        </div>
        {fullscreenError && (
          <p role="alert" className="border-b bg-card px-3 py-2 text-xs text-destructive">
            {fullscreenError}
          </p>
        )}
        <div
          ref={wrap}
          role="region"
          aria-label="Resume document pages"
          tabIndex={0}
          onScroll={() => {
            const viewport = wrap.current;
            if (!viewport) return;
            const top = viewport.scrollTop;
            const atEnd =
              viewport.scrollHeight > viewport.clientHeight &&
              top >= viewport.scrollHeight - viewport.clientHeight - 1;
            setCurrentPage(
              atEnd
                ? pageCount
                : Math.max(
                    1,
                    Math.min(
                      pageCount,
                      Math.floor(top / ((RESUME_PAGE_HEIGHT + RESUME_PAGE_GAP) * scale)) + 1,
                    ),
                  ),
            );
          }}
          className="relative min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <style>{RESUME_CSS}</style>
          <div
            className="relative mx-auto overflow-hidden"
            style={{ width: RESUME_PAGE_WIDTH * scale, height: previewHeight * scale }}
          >
            <div
              className="origin-top-left"
              style={{ width: RESUME_PAGE_WIDTH, transform: `scale(${scale})` }}
            >
              <div ref={docRef} className="resume-document-pages">
                {documents}
              </div>
            </div>
          </div>
          {workspaceControls ? mounted && createPortal(measurement, document.body) : measurement}
        </div>
        {workspaceControls && (
          <div className="flex items-center justify-center gap-3 border-t bg-card px-3 py-1.5 text-xs">
            <button
              type="button"
              aria-label="Previous page"
              disabled={visiblePage <= 1}
              onClick={() => goToPage(visiblePage - 1)}
              className={control}
            >
              <ArrowLeft className="size-3.5" />
            </button>
            <label className="flex items-center gap-2">
              Page{" "}
              <select
                aria-label="Page number"
                value={visiblePage}
                onChange={(event) => goToPage(Number(event.target.value))}
                className="rounded border bg-background px-2 py-1 text-xs focus-visible:ring-2 focus-visible:ring-ring"
              >
                {pages.map((page, index) => (
                  <option key={page.pageNumber} value={index + 1}>
                    {index + 1}
                  </option>
                ))}
              </select>
              <span aria-live="polite">of {pageCount}</span>
            </label>
            <button
              type="button"
              aria-label="Next page"
              disabled={visiblePage >= pageCount}
              onClick={() => goToPage(visiblePage + 1)}
              className={control}
            >
              <ArrowRight className="size-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  }),
);
