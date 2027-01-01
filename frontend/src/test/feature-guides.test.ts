import {
  FEATURE_GUIDE_IMAGE,
  FEATURE_GUIDES,
  getFeatureGuideCanonical,
  getFeatureGuideHead,
} from "@/lib/feature-guides";

describe("public feature guides", () => {
  it("covers each public guide with unique, useful metadata and authenticated CTA", () => {
    expect(FEATURE_GUIDES.map((guide) => guide.slug)).toEqual([
      "resume-analysis",
      "job-discovery",
      "skill-gap-analysis",
      "learning-roadmaps",
      "application-tracking",
      "interview-preparation",
    ]);
    expect(new Set(FEATURE_GUIDES.map((guide) => guide.title)).size).toBe(FEATURE_GUIDES.length);
    expect(new Set(FEATURE_GUIDES.map((guide) => guide.description)).size).toBe(FEATURE_GUIDES.length);

    for (const guide of FEATURE_GUIDES) {
      expect(guide.description.length).toBeGreaterThan(100);
      expect(guide.h1.trim()).not.toBe("");
      expect(guide.sections.length).toBeGreaterThanOrEqual(3);
      expect(guide.appHref).toMatch(/^\/(resumes|jobs|skills|roadmap|applications|interviews)$/);
      expect(getFeatureGuideCanonical(guide)).toBe(`https://mycareeros.in/features/${guide.slug}`);
    }
  });

  it("emits canonical and share metadata for each guide", () => {
    for (const guide of FEATURE_GUIDES) {
      const head = getFeatureGuideHead(guide);
      expect(head.links).toContainEqual({ rel: "canonical", href: getFeatureGuideCanonical(guide) });
      expect(head.meta).toContainEqual({ property: "og:url", content: getFeatureGuideCanonical(guide) });
      expect(head.meta).toContainEqual({ property: "og:image", content: FEATURE_GUIDE_IMAGE });
      expect(head.meta).toContainEqual({ name: "twitter:image", content: FEATURE_GUIDE_IMAGE });
    }
  });
});
