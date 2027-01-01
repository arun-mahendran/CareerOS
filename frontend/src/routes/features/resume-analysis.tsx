import { createFileRoute } from "@tanstack/react-router";
import { FeatureGuidePage } from "@/components/feature-guide-page";
import { getFeatureGuide, getFeatureGuideHead } from "@/lib/feature-guides";

const guide = getFeatureGuide("resume-analysis")!;

export const Route = createFileRoute("/features/resume-analysis")({
  head: () => getFeatureGuideHead(guide),
  component: () => <FeatureGuidePage guide={guide} />,
});
