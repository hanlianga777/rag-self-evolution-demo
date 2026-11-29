import { ClampText } from "./ClampText";
import { IconLabel, type IconName } from "./icons";

export type FilterCard = {
  key: string; name: string; count?: number | string; icon?: IconName;
  note?: string; severity?: string; disabled?: boolean;
};

export function FilterCards({ cards, active, onSelect, className = "", label }: {
  cards: FilterCard[]; active: string; onSelect: (key: string) => void; className?: string; label?: string;
}) {
  return <div className={`ui-filter-cards ${className}`.trim()} role={label ? "group" : undefined} aria-label={label}>
    {cards.map(card => <button key={card.key} type="button" disabled={card.disabled} aria-pressed={active === card.key}
      className={card.key === "all" ? "ui-bcl-all" : undefined} data-empty={card.count === 0 || undefined} onClick={() => onSelect(card.key)}>
      <span className="ui-filter-head"><IconLabel name={card.icon ?? "layers"}>{card.name}</IconLabel>{card.severity && <em>{card.severity}</em>}</span>
      {card.count != null && <strong>{card.count}</strong>}
      {card.note && <ClampText className="ui-filter-note" text={card.note} lines={2} hoverOnly />}
    </button>)}
  </div>;
}
