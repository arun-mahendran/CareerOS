import { createFileRoute } from "@tanstack/react-router";
import { FeatureGuidePage } from "@/components/feature-guide-page";
import { getFeatureGuide, getFeatureGuideHead } from "@/lib/feature-guides";

const guide = getFeatureGuide("skill-gap-analysis")!;

export const Route = createFileRoute("/features/skill-gap-analysis")({
  head: () => getFeatureGuideHead(guide),
  component: () => <FeatureGuidePage guide={guide} />,
});
