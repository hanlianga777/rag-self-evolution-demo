import business from "../../../指挥/设计稿/v3/business.svg?raw";
import technical from "../../../指挥/设计稿/v3/tech.svg?raw";
import { Card } from "../ui/Primitives";

export function KnowledgeDiagrams({ kind }: { kind: "business" | "technical" }) {
  return <Card className="architecture-card">
    <div key={kind} className="architecture-scroll" role="region" tabIndex={0}
      aria-label={kind === "business" ? "业务架构图" : "技术架构图"}
      dangerouslySetInnerHTML={{ __html: kind === "business" ? business : technical }} />
  </Card>;
}
