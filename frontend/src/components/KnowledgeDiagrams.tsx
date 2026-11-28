import { BusinessArchitecture, type QuestionCounts } from "../ui/architecture/BusinessArchitecture";
import { TechArchitecture, type ArchitectureModels } from "../ui/architecture/TechArchitecture";

export function KnowledgeDiagrams({ kind, counts, gateCount, models }: {
  kind: "business" | "technical"; counts?: QuestionCounts; gateCount?: number; models?: ArchitectureModels;
}) {
  return <div className={`knowledge-diagrams architecture-${kind}`}>
    {kind === "business" ? <BusinessArchitecture counts={counts} gateCount={gateCount} /> : <TechArchitecture models={models} />}
  </div>;
}
