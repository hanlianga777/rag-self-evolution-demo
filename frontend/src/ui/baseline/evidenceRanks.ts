export type SavedRank = number | "未进入" | "待确认";
export type ClaimCoverage = {
  claim_id: string;
  claim: string;
  role?: string;
  candidates: SavedRank;
  reranked: SavedRank;
  final: SavedRank;
};

export function keyClaims(claims: ClaimCoverage[], code?: string) {
  const missing = claims.filter(claim => typeof claim.final !== "number");
  const unrecalled = missing.filter(claim => claim.candidates === "未进入");
  return code === "recall" && unrecalled.length ? unrecalled : missing.length ? missing : claims;
}

export function rankBasis(claim: ClaimCoverage) {
  const { candidates, reranked, final } = claim;
  if (candidates === "未进入" && final === "未进入") return "候选池里没有这段证据";
  return [
    typeof candidates === "number" ? `候选第 ${candidates} 位` : candidates === "未进入" ? "候选池未命中" : "候选排名待确认",
    typeof reranked === "number" ? `Rerank 第 ${reranked} 位` : reranked === "未进入" ? "Rerank 后未出现" : "Rerank 排名待确认",
  ].join("、");
}

export const retrievalReasons = [
  { code: "recall", label: "没检索到" },
  { code: "ranking", label: "找到但没交给模型" },
] as const;
