import { IconLabel } from "../icons";
import { ChartPlot } from "../ChartPlot";
import { type ClaimCoverage, rankBasis } from "./evidenceRanks";

const ranks = Array.from({ length: 12 }, (_, index) => index + 1);
const inRange = (value: ClaimCoverage["candidates"]) =>
  typeof value === "number" && ranks.includes(value) ? value : null;
const x = (rank: number) => (rank - 0.5) / ranks.length * 100;

export function EvidenceRankPlot({ rows, topK }: { rows: { id: string; claim?: ClaimCoverage }[]; topK?: number }) {
  const cutoff = typeof topK === "number" && topK > 0 ? Math.min(topK, ranks.length) : 0;
  return <section className="baseline-card evidence-ranks" aria-label="关键证据排在第几位">
    <header className="baseline-card-head">
      <h2><IconLabel name="rerank">关键证据排在第几位</IconLabel></h2>
      <div className="evidence-rank-legend"><span><i className="rank-candidate"/>候选池排名</span><span><i className="rank-reranked"/>Rerank 后排名</span>
        {cutoff > 0 && <span><i className="rank-cutoff"/>Top-K {topK}</span>}
      </div>
    </header>
    <div className="evidence-rank-scroll">
      <div className="evidence-rank-grid">
        <div className="rank-axis" aria-hidden="true">{ranks.map(rank => <span key={rank}>{rank}</span>)}</div>
        {rows.map(({ id, claim }) => {
          const candidate = claim ? inRange(claim.candidates) : null;
          const reranked = claim ? inRange(claim.reranked) : null;
          const basis = claim ? rankBasis(claim) : "排名待确认";
          const noCandidate = claim?.candidates === "未进入" && claim.final === "未进入";
          const note = !claim ? "排名待确认"
            : noCandidate ? "没检索到"
            : typeof claim.final === "number" ? `已交给模型 · 第 ${claim.final} 位`
            : claim.reranked === "未进入" ? "Rerank 后未出现"
            : typeof claim.reranked === "number" && typeof topK === "number" && topK > 0 && claim.reranked > topK && claim.final === "未进入" ? `第 ${claim.reranked} 位，超出 Top-K`
            : claim.final === "未进入" ? "未交给模型" : "交付待确认";
          const label = [...new Set([id, claim?.claim, basis, note].filter(Boolean))].join(" · ");
          const referenceRank = reranked ?? candidate;
          return <div className="evidence-rank-row" key={id}>
            <strong>{id}</strong>
            <ChartPlot className="evidence-rank-plot" points={[{x: referenceRank == null ? 50 : x(referenceRank), y: 50, text: label, hideReference: referenceRank == null}]}>
              <div className="rank-track" role="img" aria-label={label}>
                {cutoff > 0 && <i className="rank-zone" style={{ width: `${cutoff / ranks.length * 100}%` }}/>}
                {candidate !== null && reranked !== null && <i className="rank-line" style={{ left: `${x(Math.min(candidate, reranked))}%`, width: `${Math.abs(x(candidate) - x(reranked))}%` }}/>}
                {candidate !== null && <i className={`rank-candidate rank-point${candidate === reranked ? " coincident" : ""}`} data-rank={candidate} style={{ left: `${x(candidate)}%` }}/>}
                {reranked !== null && <i className={`rank-reranked rank-point${candidate === reranked ? " coincident" : ""}`} data-rank={reranked} style={{ left: `${x(reranked)}%` }}/>}
                {noCandidate ? <span>候选池里没有这段证据</span>
                  : claim && [claim.candidates, claim.reranked].some(rank => typeof rank === "number" && !inRange(rank)) ? <span>{basis}</span> : null}
              </div>
            </ChartPlot>
            <span className="rank-note">{note}</span>
          </div>;
        })}
      </div>
    </div>
  </section>;
}
