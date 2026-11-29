import { HoverCard } from "../HoverCard";
import { Icon, IconLabel, cardIcon } from "../icons";
import { SegmentedControl } from "../SegmentedControl";
import { parameterValue } from "./parameters";

export type ParamOption = { value: unknown; label: string; disabled?: boolean };
export type ParamItem = {
  key: string; label: string; note?: string; options: ParamOption[];
  value: unknown; baseline?: unknown; online?: unknown; disabled?: boolean; changed?: boolean; edited?: boolean;
};
export type ParamGroup = { name: string; items: ParamItem[] };

export function ParamGrid({ groups, onChange, legend }: {
  groups: ParamGroup[]; onChange: (key: string, value: unknown) => void;
  legend: { baseline?: string; online?: string };
}) {
  return <div className="ui-pg">
    <div className="ui-pg-legend" aria-hidden="true">
      {legend.baseline && <span><i className="dot base" />{legend.baseline}</span>}
      {legend.online && <span><i className="dot online" />{legend.online}</span>}
    </div>
    <div className="ui-pg-groups">
      {groups.map(group => <section key={group.name} className="ui-pg-group" aria-label={group.name}>
        <h3><IconLabel name={cardIcon(group.name)}>{group.name}</IconLabel></h3>
        {group.items.map(item => {
          const selected = JSON.stringify(item.value);
          const options = item.options.map(option => ({
            key: JSON.stringify(option.value), label: option.label, disabled: item.disabled || option.disabled,
            baseline: item.baseline !== undefined && option.label === parameterValue(item.key, item.baseline),
            online: item.online !== undefined && option.label === parameterValue(item.key, item.online),
          }));
          return <div key={item.key} className={`ui-pg-row${item.changed ? " changed" : ""}`} data-parameter={item.key}>
            <div className="ui-pg-name">
              <span>{item.label}</span>
              {item.note && <HoverCard content={item.note}><span className="ui-pg-info" tabIndex={0} aria-label={`${item.label}说明`}><Icon name="info" size={13} /></span></HoverCard>}
            </div>
            <SegmentedControl label={`${item.label} 草稿取值`} selected={selected} options={options}
              showIndicator={item.edited === true && options.some(option => option.key === selected && !option.online)}
              onChange={key => {
                const option = item.options.find(value => JSON.stringify(value.value) === key);
                if (option) onChange(item.key, option.value);
              }} />
          </div>;
        })}
      </section>)}
    </div>
  </div>;
}
