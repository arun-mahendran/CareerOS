import type { ResumeData, TemplateId } from "@/lib/resume/model";
import { ResumeDocument } from "./resume-document";

const PAGE_WIDTH = 794;
const PAGE_HEIGHT = 1123;
const SCALE = 0.24;

export function ResumeThumbnail({
  data,
  template,
  title,
  compact = false,
}: {
  data: ResumeData;
  template: TemplateId;
  title: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`relative ${compact ? "h-36" : "h-40"} overflow-hidden border-b bg-muted/40`}
      aria-label={`Preview of ${title}`}
    >
      <div
        className="mx-auto overflow-hidden"
        style={{ width: PAGE_WIDTH * SCALE, height: PAGE_HEIGHT * SCALE }}
      >
        <div
          className="origin-top-left"
          style={{ width: PAGE_WIDTH, transform: `scale(${SCALE})` }}
        >
          <ResumeDocument data={data} template={template} />
        </div>
      </div>
    </div>
  );
}
