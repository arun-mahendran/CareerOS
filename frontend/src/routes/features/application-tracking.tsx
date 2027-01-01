import { createFileRoute } from "@tanstack/react-router";
import { FeatureGuidePage } from "@/components/feature-guide-page";
import { getFeatureGuide, getFeatureGuideHead } from "@/lib/feature-guides";

const guide = getFeatureGuide("application-tracking")!;

export const Route = createFileRoute("/features/application-tracking")({
  head: () => getFeatureGuideHead(guide),
  component: () => <FeatureGuidePage guide={guide} />,
});
