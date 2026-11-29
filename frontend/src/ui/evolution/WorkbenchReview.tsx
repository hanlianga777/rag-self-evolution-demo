import { IconLabel } from "../icons";
import { useState } from "react";
import { Card, TagRow } from "../Primitives";
import { GateBar, gateGroups } from "./WorkbenchGates";
import { changeTags, previousRun, regressionCounts, scoreText, shortName, type Run, type WorkbenchData } from "./workbenchData";

const labels = ["保持答对", "修好", "弄坏", "仍答错"];
const tones = ["wb-retained", "wb-fixed", "wb-broken", "wb-unfixed"];
const sideGroups = gateGroups.slice(1);

function recommendation(data: WorkbenchData, run: Run) {
  const counts = regressionCounts(data.baseline, run);
  const previous = previousRun(data, run);
  const higher = previous?.complete && previous.score != null && run.score != null && run.total === previous.total && run.score > previous.score;
  return [
    `推荐 ${shortName(run)}，已通过资格`,
    higher && `答对 ${scoreText(run)}，比 ${shortName(previous)} 多答对 ${run.score! - previous.score!} 题`,
    counts && counts[2] === 0 && `原来答对的 ${counts[0]} 题全部保住`,
    counts && counts[2] > 0 && `新增错题 ${counts[2]} 道`,
  ].filter(Boolean).join("，") + "。";
}

export function WorkbenchReview({ data, chosenId, fallback, onOpen }: {
  data: WorkbenchData; chosenId?: string; fallback: string; onOpen: (id: string) => void;
}) {
  const { baseline, runs } = data;
  const eligible = runs.filter(run => run.complete && run.qualified === true);
  const chosen = eligible.find(run => run.id === chosenId);
  const ordered = chosen ? [chosen, ...eligible.filter(run => run !== chosen)] : eligible;
  const [selection, setSelection] = useState<string>();
  const selected = ordered.find(run => run.id === selection) ?? ordered[0];
  const side = selected ? sideGroups.flatMap(({ metrics }) => metrics.flatMap(metric =>
    selected.gates?.gates?.find(gate => gate.metric === metric) ?? [],
  )) : [];
  const before = new Map(baseline.gates?.gates?.map(gate => [gate.metric, gate]));
  return <div className="agent-workbench wb-review">
    <Card variant="focus" className="wb-recommendation" aria-label="最终推荐">
      <div><small>最终推荐</small><h2>{chosen ? recommendation(data, chosen) : fallback}</h2></div>
      {chosen && <a className="primary" href="#versions">去发布</a>}
    </Card>
    <Card className="wb-regression">
      <header><h2><IconLabel name="compare">Regression Check{baseline.complete && baseline.total != null ? ` · ${baseline.total} 题逐题对照 Baseline` : ""}</IconLabel></h2>
        {ordered.length > 0 && <div className="wb-regression-legend">{labels.map((label, i) => <span key={label}><i className={tones[i]} />{label}</span>)}</div>}
      </header>
      {ordered.length ? ordered.map(run => {
        const counts = regressionCounts(baseline, run);
        const text = counts?.map((count, index) => `${labels[index]} ${count}`).join(" · ");
        return <div className="wb-regression-row" key={run.id}>
          <button type="button" className="text-button" onClick={() => onOpen(run.id)}>{shortName(run)}</button>
          {counts && <div className="wb-regression-bar" role="img" aria-label={`${shortName(run)} · ${text}`}>
            {counts.map((count, index) => <i key={labels[index]} className={tones[index]} style={{ flexGrow: count }} title={`${labels[index]} ${count}`} />)}
          </div>}
          <small>{text ?? "暂无完整的逐题对照"}</small>
        </div>;
      }) : <p className="wb-empty">暂无已判定合格的方案</p>}
    </Card>
    <div className="wb-review-bottom">
      <Card className="wb-review-side"><header><h2><IconLabel name="gate">副作用检查</IconLabel></h2>{selected && <small>{shortName(selected)} 相对 Baseline</small>}</header>
        {side.length ? <>{side.map(gate => <GateBar key={gate.metric} gate={gate} before={before.get(gate.metric)} />)}
          <small>竖线为上线门槛。</small></> : <p className="wb-empty">暂无保存的安全和速度指标</p>}
      </Card>
      <Card className="wb-review-options" aria-label="合格方案"><h2><IconLabel name="correct">合格方案</IconLabel></h2>
        {ordered.length ? ordered.map(run => {
          const changes = Object.fromEntries(Object.entries(run.config ?? {}).filter(([key, value]) =>
            baseline.config && Object.hasOwn(baseline.config, key) && !Object.is(baseline.config[key], value)));
          const tags = changeTags(changes, baseline.config);
          return <label key={run.id} className={run === chosen ? "is-recommended" : undefined}>
            <input type="radio" name="wb-qualified-candidate" checked={run === selected} onChange={() => setSelection(run.id)} />
            <div><b>{shortName(run)}{run === chosen && <small> · 当前推荐</small>}</b>{tags.length > 0 && <TagRow tags={tags} />}</div>
            <strong>{scoreText(run) ?? "—"}</strong>
          </label>;
        }) : <p className="wb-empty">暂无已判定合格的方案</p>}
      </Card>
    </div>
  </div>;
}
