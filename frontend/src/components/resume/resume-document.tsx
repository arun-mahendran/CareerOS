// The resume as a printable document. The same markup + CSS is used for the
// live preview and for PDF export, so what you see is what downloads.
import { cloneElement, type ReactElement, type ReactNode } from "react";
import {
  dateRange,
  displayUrl,
  SECTION_LABELS,
  type ResumeData,
  type SectionKey,
  type TemplateId,
} from "@/lib/resume/model";
import type { ResumeDocumentPage, ResumePageBlock } from "@/lib/resume/pagination";

// Document styles are fixed (paper is always white, ink is always dark) so the
// exported file looks identical regardless of the app's light/dark theme.
export const RESUME_CSS = `
.rd{box-sizing:border-box;width:210mm;min-height:297mm;background:#fff;color:#1f2430;padding:14mm 16mm;font:10pt/1.42 Arial,Helvetica,sans-serif;word-wrap:break-word;overflow-wrap:anywhere}
.rd-page{position:relative;margin:0 auto 24px;box-shadow:0 12px 32px rgba(20,25,40,.12);break-after:page;page-break-after:always}
.rd-page:last-child{break-after:auto;page-break-after:auto}
.rd-page-number{position:absolute;right:10mm;bottom:5mm;color:#8a90a0;font-size:8pt}
.rd *{box-sizing:border-box;margin:0;padding:0}
.rd a{color:inherit;text-decoration:none}
.rd h1{font-size:20pt;line-height:1.15;font-weight:700;color:#111521}
.rd .rd-title{font-size:11pt;color:#3a4152;margin-top:2pt}
.rd .rd-contact{margin-top:5pt;font-size:9pt;color:#4a5163;display:flex;flex-wrap:wrap;gap:2pt 10pt}
.rd section{margin-top:11pt}
.rd h2{font-size:10.5pt;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#111521;border-bottom:1px solid #c9ced8;padding-bottom:2pt;margin-bottom:5pt;break-after:avoid;page-break-after:avoid}
.rd .rd-item{margin-top:6pt;break-inside:avoid;page-break-inside:avoid}
.rd .rd-item.rd-continuation{margin-top:0}
.rd li[data-resume-continuation]{list-style:none}
.rd .rd-row{display:flex;justify-content:space-between;gap:10pt;align-items:baseline}
.rd .rd-strong{font-weight:700;color:#111521}
.rd .rd-muted{color:#555c6e;font-size:9pt;white-space:nowrap}
.rd .rd-sub{color:#3a4152;font-style:italic}
.rd ul{margin:2pt 0 0 13pt}
.rd li{margin-top:1.5pt}
.rd .rd-skill{margin-top:2pt}
.rd .rd-skill b{color:#111521}
.rd p{margin-top:2pt}
.rd[data-t=modern]{font-family:"Segoe UI",Helvetica,Arial,sans-serif}
.rd[data-t=modern] h1{color:#2b3a8f}
.rd[data-t=modern] h2{color:#2b3a8f;border-bottom:2px solid #2b3a8f;text-transform:none;letter-spacing:0;font-size:11.5pt}
.rd[data-t=modern] a{color:#2b3a8f}
.rd[data-t=fresher]{font-family:Calibri,Carlito,Arial,sans-serif;font-size:10.5pt}
.rd[data-t=fresher] header{text-align:center}
.rd[data-t=fresher] .rd-contact{justify-content:center}
.rd[data-t=fresher] h2{background:#eef1f6;border:0;padding:2pt 5pt}
.rd[data-t=minimal]{font-family:Georgia,"Times New Roman",serif;font-size:10pt;padding:18mm 20mm}
.rd[data-t=minimal] h1{font-weight:400;font-size:22pt;letter-spacing:.01em}
.rd[data-t=minimal] h2{font-weight:400;border:0;letter-spacing:.14em;font-size:9pt;color:#555c6e;margin-bottom:3pt}
.rd[data-t=minimal] section{margin-top:14pt}
@media print{.rd{width:210mm;min-height:297mm}.rd-page{margin:0;box-shadow:none}.rd-page-number{display:none}}
`;

export function orderFor(d: ResumeData, t: TemplateId): SectionKey[] {
  const visible = d.order.filter((k) => !d.hidden.includes(k));
  if (t !== "fresher") return visible;
  const first: SectionKey[] = ["summary", "education", "projects", "skills"];
  return [
    ...first.filter((k) => visible.includes(k)),
    ...visible.filter((k) => !first.includes(k)),
  ];
}

const Link = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

type ResumeBlock = {
  id: string;
  groupId?: string;
  kind: "block" | "bullet";
  content: ReactNode;
};

type ResumeSection = { key: SectionKey; blocks: ResumeBlock[] };

function renderBlocks(blocks: ResumeBlock[]) {
  const rendered: ReactNode[] = [];
  let index = 0;
  while (index < blocks.length) {
    const block = blocks[index]!;
    if (!block.groupId) {
      rendered.push(block.content);
      index += 1;
      continue;
    }

    const groupId = block.groupId;
    const group: ResumeBlock[] = [];
    while (index < blocks.length && blocks[index]!.groupId === groupId) {
      group.push(blocks[index]!);
      index += 1;
    }

    const children: ReactNode[] = [];
    for (let groupIndex = 0; groupIndex < group.length;) {
      if (group[groupIndex]!.kind !== "bullet") {
        children.push(group[groupIndex]!.content);
        groupIndex += 1;
        continue;
      }

      const bullets: ReactNode[] = [];
      while (groupIndex < group.length && group[groupIndex]!.kind === "bullet") {
        bullets.push(group[groupIndex]!.content);
        groupIndex += 1;
      }
      children.push(<ul key={`${groupId}:bullets:${groupIndex}`}>{bullets}</ul>);
    }
    const continued = !blockStartsGroup(group[0]!.id);
    rendered.push(
      <div key={groupId} className={`rd-item${continued ? " rd-continuation" : ""}`}>
        {children}
      </div>,
    );
  }
  return rendered;
}

function blockStartsGroup(id: string) {
  return id.endsWith(":heading") || id.endsWith(":content");
}

export function ResumeDocument({
  data: d,
  template,
  page,
}: {
  data: ResumeData;
  template: TemplateId;
  page?: ResumeDocumentPage;
}) {
  const ex = new Set(d.exclude ?? []);
  const p = d.personal;
  const contact = [
    p.email && (
      <Link key="e" href={`mailto:${p.email}`}>
        {p.email}
      </Link>
    ),
    p.phone && <span key="p">{p.phone}</span>,
    p.location && <span key="l">{p.location}</span>,
    p.linkedin && (
      <Link key="li" href={p.linkedin}>
        {displayUrl(p.linkedin)}
      </Link>
    ),
    p.github && (
      <Link key="gh" href={p.github}>
        {displayUrl(p.github)}
      </Link>
    ),
    p.portfolio && (
      <Link key="pf" href={p.portfolio}>
        {displayUrl(p.portfolio)}
      </Link>
    ),
  ].filter(Boolean);

  const bullets = (groupId: string, values: string[]) =>
    values
      .map((text, index) => ({ text: text.trim(), index }))
      .filter(({ text }) => text)
      .map(({ text, index }) => {
        const id = `${groupId}:bullet:${index}`;
        return {
          id,
          groupId,
          kind: "bullet" as const,
          content: (
            <li key={id} data-resume-block={id} data-resume-splittable>
              {text}
            </li>
          ),
        };
      });

  const sections: ResumeSection[] = [
    {
      key: "summary",
      blocks: d.summary.trim()
        ? [
            {
              id: "summary",
              kind: "block",
              content: (
                <p data-resume-block="summary" data-resume-splittable>
                  {d.summary.trim()}
                </p>
              ),
            },
          ]
        : [],
    },
    {
      key: "experience",
      blocks: d.experience
        .filter((e) => (e.title || e.company) && !ex.has(e.id))
        .flatMap((e) => {
          const groupId = `experience:${e.id}`;
          return [
            {
              id: `${groupId}:heading`,
              groupId,
              kind: "block" as const,
              content: (
                <div
                  key={`${groupId}:heading`}
                  className="rd-row"
                  data-resume-block={`${groupId}:heading`}
                  data-resume-keep-next
                >
                  <span className="rd-strong">
                    {e.title}
                    {e.company && `, ${e.company}`}
                  </span>
                  <span className="rd-muted">{dateRange(e.start, e.end, e.current)}</span>
                </div>
              ),
            },
            ...(e.type || e.location
              ? [
                  {
                    id: `${groupId}:details`,
                    groupId,
                    kind: "block" as const,
                    content: (
                      <div
                        key={`${groupId}:details`}
                        className="rd-sub"
                        data-resume-block={`${groupId}:details`}
                        data-resume-keep-next
                      >
                        {[e.type, e.location].filter(Boolean).join(" · ")}
                      </div>
                    ),
                  },
                ]
              : []),
            ...bullets(groupId, [...e.bullets, ...e.achievements]),
          ];
        }),
    },
    {
      key: "projects",
      blocks: d.projects
        .filter((x) => x.name && !ex.has(x.id))
        .flatMap((x) => {
          const groupId = `project:${x.id}`;
          const links = [
            x.repo && (
              <Link key="r" href={x.repo}>
                Code
              </Link>
            ),
            x.demo && (
              <Link key="d" href={x.demo}>
                Live
              </Link>
            ),
          ].filter(Boolean);
          return [
            {
              id: `${groupId}:heading`,
              groupId,
              kind: "block" as const,
              content: (
                <div
                  key={`${groupId}:heading`}
                  className="rd-row"
                  data-resume-block={`${groupId}:heading`}
                  data-resume-keep-next
                >
                  <span className="rd-strong">{x.name}</span>
                  <span className="rd-muted">
                    {links.reduce<ReactNode[]>((a, n, i) => (i ? [...a, " · ", n] : [n]), [])}
                  </span>
                </div>
              ),
            },
            ...(x.tech
              ? [
                  {
                    id: `${groupId}:tech`,
                    groupId,
                    kind: "block" as const,
                    content: (
                      <div
                        key={`${groupId}:tech`}
                        className="rd-sub"
                        data-resume-block={`${groupId}:tech`}
                      >
                        {x.tech}
                      </div>
                    ),
                  },
                ]
              : []),
            ...(x.description
              ? [
                  {
                    id: `${groupId}:description`,
                    groupId,
                    kind: "block" as const,
                    content: (
                      <p
                        key={`${groupId}:description`}
                        data-resume-block={`${groupId}:description`}
                        data-resume-splittable
                      >
                        {x.description}
                      </p>
                    ),
                  },
                ]
              : []),
            ...bullets(groupId, x.bullets),
          ];
        }),
    },
    {
      key: "skills",
      blocks: d.skills
        .filter((g) => g.skills.length)
        .map((g) => {
          const id = `skills:${g.id}`;
          return {
            id,
            kind: "block" as const,
            content: (
              <div key={id} className="rd-skill" data-resume-block={id}>
                <b>{g.category}:</b> {g.skills.join(", ")}
              </div>
            ),
          };
        }),
    },
    {
      key: "education",
      blocks: d.education
        .filter((e) => e.degree || e.institution)
        .flatMap((e) => {
          const groupId = `education:${e.id}`;
          return [
            {
              id: `${groupId}:heading`,
              groupId,
              kind: "block" as const,
              content: (
                <div
                  key={`${groupId}:heading`}
                  className="rd-row"
                  data-resume-block={`${groupId}:heading`}
                >
                  <span className="rd-strong">
                    {[e.degree, e.field].filter(Boolean).join(", ")}
                  </span>
                  <span className="rd-muted">{[e.start, e.end].filter(Boolean).join(" – ")}</span>
                </div>
              ),
            },
            {
              id: `${groupId}:details`,
              groupId,
              kind: "block" as const,
              content: (
                <div
                  key={`${groupId}:details`}
                  className="rd-sub"
                  data-resume-block={`${groupId}:details`}
                >
                  {[e.institution, e.grade].filter(Boolean).join(" · ")}
                </div>
              ),
            },
          ];
        }),
    },
    {
      key: "certifications",
      blocks: d.certifications
        .filter((c) => c.name)
        .map((c) => {
          const groupId = `certification:${c.id}`;
          const id = `${groupId}:content`;
          return {
            id,
            groupId,
            kind: "block" as const,
            content: (
              <div key={id} className="rd-row" data-resume-block={id}>
                <span>
                  <span className="rd-strong">
                    {c.url ? <Link href={c.url}>{c.name}</Link> : c.name}
                  </span>
                  {c.issuer && ` — ${c.issuer}`}
                </span>
                <span className="rd-muted">{c.date}</span>
              </div>
            ),
          };
        }),
    },
    {
      key: "achievements",
      blocks: d.achievements
        .filter((a) => a.title)
        .flatMap((a) => {
          const groupId = `achievement:${a.id}`;
          return [
            {
              id: `${groupId}:heading`,
              groupId,
              kind: "block" as const,
              content: (
                <div
                  key={`${groupId}:heading`}
                  className="rd-row"
                  data-resume-block={`${groupId}:heading`}
                >
                  <span>
                    <span className="rd-strong">{a.title}</span>
                    {a.issuer && ` — ${a.issuer}`}
                  </span>
                  <span className="rd-muted">{a.date}</span>
                </div>
              ),
            },
            ...(a.description
              ? [
                  {
                    id: `${groupId}:description`,
                    groupId,
                    kind: "block" as const,
                    content: (
                      <p
                        key={`${groupId}:description`}
                        data-resume-block={`${groupId}:description`}
                        data-resume-splittable
                      >
                        {a.description}
                      </p>
                    ),
                  },
                ]
              : []),
          ];
        }),
    },
  ];

  return (
    <article className={page ? "rd rd-page" : "rd"} data-t={template}>
      {(page?.showHeader ?? true) && (
        <header data-resume-header>
          <h1>{p.name || "Your Name"}</h1>
          {p.title && <div className="rd-title">{p.title}</div>}
          {contact.length > 0 && <div className="rd-contact">{contact}</div>}
        </header>
      )}
      {orderFor(d, template).map((key) => {
        const section = sections.find((item) => item.key === key)!;
        const pageSection = page?.sections.find((item) => item.key === key);
        const blocks = page
          ? pageSection
            ? pageSection.blocks
                .map((pageBlock: ResumePageBlock, index) => {
                  const block = section.blocks.find((item) => item.id === pageBlock.id);
                  if (!block) return undefined;
                  if (pageBlock.text === undefined) return block;
                  return {
                    ...block,
                    content: cloneElement(
                      block.content as ReactElement,
                      {
                        key: `${pageBlock.id}:${index}`,
                        ...(pageBlock.continuation ? { "data-resume-continuation": true } : {}),
                      },
                      pageBlock.text,
                    ),
                  };
                })
                .filter((block): block is ResumeBlock => !!block)
            : []
          : section.blocks;
        if (!blocks.length) return null;
        return (
          <section key={key} data-resume-section={key}>
            <h2 data-resume-heading>{SECTION_LABELS[key]}</h2>
            {renderBlocks(blocks)}
          </section>
        );
      })}
      {page?.pageNumber && <span className="rd-page-number">Page {page.pageNumber}</span>}
    </article>
  );
}
