import { createFileRoute } from "@tanstack/react-router";
import { FeatureGuidePage } from "@/components/feature-guide-page";
import { getFeatureGuide, getFeatureGuideHead } from "@/lib/feature-guides";

const guide = getFeatureGuide("learning-roadmaps")!;

export const Route = createFileRoute("/features/learning-roadmaps")({
  head: () => getFeatureGuideHead(guide),
  component: () => <FeatureGuidePage guide={guide} />,
});
