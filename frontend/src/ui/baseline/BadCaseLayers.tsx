import { FilterCards, type FilterCard } from "../FilterCards";
import type { IconName } from "../icons";

export type LayerCard = { key: string; name: string; count: number; severity?: string; remedy?: string; note?: string; icon?: IconName };

export function BadCaseLayers({ total, layers, active, onSelect, selectableEmpty = false }: {
  total: number; layers: LayerCard[]; active: string; onSelect: (key: string) => void; selectableEmpty?: boolean;
}) {
  const cards: FilterCard[] = [{ key: "all", name: "全部", count: total, note: selectableEmpty ? "本轮业务判定未通过的题目。" : "全部 Bad Case", icon: "bad" },
    ...layers.map(layer => ({ ...layer, severity: layer.count ? layer.severity : undefined,
      note: layer.note ?? "本轮无", disabled: !selectableEmpty && !layer.count }))];
  return <FilterCards cards={cards} active={active} onSelect={onSelect} className="ui-bcl" />;
}
