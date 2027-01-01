import { createFileRoute } from "@tanstack/react-router";
import { FeatureGuidePage } from "@/components/feature-guide-page";
import { getFeatureGuide, getFeatureGuideHead } from "@/lib/feature-guides";

const guide = getFeatureGuide("job-discovery")!;

export const Route = createFileRoute("/features/job-discovery")({
  head: () => getFeatureGuideHead(guide),
  component: () => <FeatureGuidePage guide={guide} />,
});
