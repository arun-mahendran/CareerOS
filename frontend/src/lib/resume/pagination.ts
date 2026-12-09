import type { SectionKey } from "./model";

export const RESUME_PAGE_WIDTH = (210 * 96) / 25.4;
export const RESUME_PAGE_HEIGHT = (297 * 96) / 25.4;
export const RESUME_PAGE_GAP = 24;

export type ResumePageBlock = {
  id: string;
  text?: string;
  continuation?: boolean;
};
export type ResumePageSection = { key: SectionKey; blocks: ResumePageBlock[] };
export type ResumeDocumentPage = {
  showHeader: boolean;
  sections: ResumePageSection[];
  pageNumber?: number;
};

export type MeasuredResumeBlock = {
  id: string;
  height: number;
  gapBefore: number;
  keepWithNext?: boolean;
  fragments?: Array<{ text: string; height: number }>;
};

export type MeasuredResumeSection = {
  key: SectionKey;
  leadingHeight: number;
  blocks: MeasuredResumeBlock[];
};

export type ResumeMeasurements = {
  pageContentHeight: number;
  headerHeight: number;
  sections: MeasuredResumeSection[];
};

function px(value: string) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function splitRenderedLines(element: HTMLElement) {
  const textNode = element.firstChild;
  if (!textNode || textNode.nodeType !== 3 || !textNode.textContent) return [];

  const range = document.createRange();
  const lines = new Map<number, { text: string; height: number }>();
  let lastLine: { text: string; height: number } | undefined;
  const text = textNode.textContent;
  for (let index = 0; index < text.length;) {
    const character = String.fromCodePoint(text.codePointAt(index)!);
    range.setStart(textNode, index);
    range.setEnd(textNode, index + character.length);
    const rect = range.getBoundingClientRect();
    const key = Math.round(rect.top);
    const line = lines.get(key);
    if (line) {
      line.text += character;
      line.height = Math.max(line.height, rect.height);
      lastLine = line;
    } else if (rect.height > 0) {
      lastLine = { text: character, height: rect.height };
      lines.set(key, lastLine);
    } else if (lastLine) {
      lastLine.text += character;
    }
    index += character.length;
  }
  range.detach();
  return Array.from(lines.values());
}

export function measureResumeDocument(article: HTMLElement): ResumeMeasurements {
  const articleRect = article.getBoundingClientRect();
  const articleStyle = getComputedStyle(article);
  const pageContentHeight =
    RESUME_PAGE_HEIGHT - px(articleStyle.paddingTop) - px(articleStyle.paddingBottom);
  const header = article.querySelector<HTMLElement>("[data-resume-header]");
  const headerRect = header?.getBoundingClientRect();
  const headerStyle = header ? getComputedStyle(header) : null;
  const headerHeight = headerRect
    ? headerRect.bottom -
      (articleRect.top + px(articleStyle.paddingTop)) +
      px(headerStyle?.marginBottom ?? "0")
    : 0;

  const sections: MeasuredResumeSection[] = [];

  for (const section of article.querySelectorAll<HTMLElement>("[data-resume-section]")) {
    const key = section.dataset["resumeSection"] as SectionKey | undefined;
    const sectionRect = section.getBoundingClientRect();
    const sectionStyle = getComputedStyle(section);
    const heading = section.querySelector<HTMLElement>("[data-resume-heading]");
    const blockElements = Array.from(section.querySelectorAll<HTMLElement>("[data-resume-block]"));
    if (!key || !heading || blockElements.length === 0) continue;

    const firstBlockRect = blockElements[0]!.getBoundingClientRect();
    const leadingHeight =
      px(sectionStyle.marginTop) + Math.max(0, firstBlockRect.top - sectionRect.top);
    const firstPageOverhead = Math.min(pageContentHeight - 1, headerHeight + leadingHeight);
    const blocks: MeasuredResumeBlock[] = [];
    let previousBlockBottom: number | undefined;

    for (const element of blockElements) {
      const rect = element.getBoundingClientRect();
      const id = element.dataset["resumeBlock"];
      if (!id) continue;
      const fragments =
        rect.height > pageContentHeight - firstPageOverhead &&
        element.hasAttribute("data-resume-splittable")
          ? splitRenderedLines(element).reduce<Array<{ text: string; height: number }>>(
              (chunks, line) => {
                const maxChunkHeight = Math.max(1, pageContentHeight - firstPageOverhead - 16);
                const current = chunks[chunks.length - 1];
                if (!current || current.height + line.height > maxChunkHeight) {
                  chunks.push({ text: line.text, height: line.height });
                } else {
                  current.text += line.text;
                  current.height += line.height;
                }
                return chunks;
              },
              [],
            )
          : undefined;
      blocks.push({
        id,
        height: rect.height,
        gapBefore:
          previousBlockBottom === undefined ? 0 : Math.max(0, rect.top - previousBlockBottom),
        keepWithNext: element.hasAttribute("data-resume-keep-next"),
        ...(fragments && fragments.length > 1 ? { fragments } : {}),
      });
      previousBlockBottom = rect.bottom;
    }

    if (blocks.length) {
      sections.push({
        key,
        leadingHeight,
        blocks,
      });
    }
  }

  return { pageContentHeight, headerHeight, sections };
}

function pageHasContent(page: ResumeDocumentPage) {
  return page.showHeader || page.sections.length > 0;
}

export function paginateResumeContent(measurements: ResumeMeasurements): ResumeDocumentPage[] {
  const pages: ResumeDocumentPage[] = [{ showHeader: true, sections: [] }];
  let currentPage = pages[0]!;
  let usedHeight = measurements.headerHeight;

  const addPage = () => {
    currentPage = { showHeader: false, sections: [] };
    pages.push(currentPage);
    usedHeight = 0;
  };

  for (const section of measurements.sections) {
    let blockIndex = 0;
    while (blockIndex < section.blocks.length) {
      const block = section.blocks[blockIndex]!;
      const sectionOnPage = currentPage.sections.some((item) => item.key === section.key);
      const leadingHeight = sectionOnPage ? 0 : section.leadingHeight;
      const requiredHeight = leadingHeight + block.gapBefore + block.height;
      const hasTextFragments = !!block.fragments?.length;

      let keepChainHeight = 0;
      let keepIndex = blockIndex;
      while (keepIndex < section.blocks.length) {
        const keptBlock = section.blocks[keepIndex]!;
        const keptHeight = keptBlock.fragments?.[0]?.height ?? keptBlock.height;
        keepChainHeight += keptHeight + (keepIndex === blockIndex ? 0 : keptBlock.gapBefore);
        if (!keptBlock.keepWithNext) break;
        keepIndex += 1;
      }

      const keepChainFits = keepChainHeight <= measurements.pageContentHeight;
      const contentWouldOverflow =
        !hasTextFragments && usedHeight + requiredHeight > measurements.pageContentHeight;
      const keepWouldOverflow =
        !hasTextFragments &&
        keepChainFits &&
        block.keepWithNext &&
        usedHeight + leadingHeight + block.gapBefore + keepChainHeight >
          measurements.pageContentHeight;

      if ((contentWouldOverflow || keepWouldOverflow) && pageHasContent(currentPage)) {
        addPage();
        continue;
      }

      const fragments = block.fragments ?? [{ text: undefined, height: block.height }];
      let fragmentIndex = 0;
      while (fragmentIndex < fragments.length) {
        const fragment = fragments[fragmentIndex]!;
        const fragmentSectionOnPage = currentPage.sections.some((item) => item.key === section.key);
        const fragmentLeadingHeight = fragmentSectionOnPage ? 0 : section.leadingHeight;
        const gapBefore = fragmentIndex === 0 ? block.gapBefore : 0;
        const fragmentRequiredHeight = fragmentLeadingHeight + gapBefore + fragment.height;
        if (
          usedHeight + fragmentRequiredHeight > measurements.pageContentHeight &&
          pageHasContent(currentPage)
        ) {
          addPage();
          continue;
        }

        let pageSection = currentPage.sections.find((item) => item.key === section.key);
        if (!pageSection) {
          pageSection = { key: section.key, blocks: [] };
          currentPage.sections.push(pageSection);
        }
        pageSection.blocks.push({
          id: block.id,
          ...(fragment.text !== undefined ? { text: fragment.text } : {}),
          ...(fragmentIndex > 0 ? { continuation: true } : {}),
        });
        usedHeight += fragmentRequiredHeight;
        fragmentIndex += 1;
      }
      blockIndex += 1;
    }
  }

  return pages.length > 1 && pages[pages.length - 1]!.sections.length === 0
    ? pages.slice(0, -1)
    : pages;
}
