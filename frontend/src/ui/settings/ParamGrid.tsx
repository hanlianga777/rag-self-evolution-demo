import { HoverCard } from "../HoverCard";
import { Icon } from "../icons";
import { parameterValue } from "./parameters";

export type ParamOption = { value: unknown; label: string; disabled?: boolean };
export type ParamItem = {
  key: string; label: string; note?: string; options: ParamOption[];
  value: unknown; baseline?: unknown; online?: unknown; disabled?: boolean; changed?: boolean;
};
export type ParamGroup = { name: string; items: ParamItem[] };

export function ParamGrid({ groups, onChange, legend }: {
  groups: ParamGroup[]; onChange: (key: string, value: unknown) => void;
  legend: { baseline?: string; online?: string; draft?: string };
}) {
  return <div className="ui-pg">
    <div className="ui-pg-legend" aria-hidden="true">
      {legend.online && <span><i className="ui-pg-key online" />{legend.online}</span>}
      {legend.baseline && <span><i className="dot base" />{legend.baseline}</span>}
      {legend.draft && <span><i className="ui-pg-key draft" />{legend.draft}</span>}
    </div>
    <div className="ui-pg-groups">
      {groups.map(group => <section key={group.name} className="ui-pg-group" aria-label={group.name}>
        <h3>{group.name}</h3>
        {group.items.map(item => <div key={item.key} className={`ui-pg-row${item.changed ? " changed" : ""}`} data-parameter={item.key}>
          <div className="ui-pg-name">
            <span>{item.label}</span>
            {item.note && <HoverCard content={item.note}><span className="ui-pg-info" tabIndex={0} aria-label={`${item.label}说明`}><Icon name="info" size={13} /></span></HoverCard>}
          </div>
          <div className="ui-pg-seg" role="radiogroup" aria-label={`${item.label} 草稿取值`}>
            {item.options.map(option => {
              const selected = item.value === option.value;
              const isBase = option.label === parameterValue(item.key, item.baseline);
              const isOnline = option.label === parameterValue(item.key, item.online);
              return <button key={JSON.stringify(option.value)} type="button" role="radio" aria-checked={selected}
                className={[selected && "on", isOnline && "online"].filter(Boolean).join(" ")}
                disabled={item.disabled || option.disabled}
                aria-label={[option.label, isBase && "Baseline 使用此值", isOnline && "当前线上使用此值"].filter(Boolean).join("；")}
                onClick={() => onChange(item.key, option.value)}>
                {isBase && <i className="dot base" aria-hidden="true" />}{option.label}
              </button>;
            })}
          </div>
        </div>)}
      </section>)}
    </div>
  </div>;
}
