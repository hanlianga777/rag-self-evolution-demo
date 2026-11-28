type MonitoringEvent = {created_at?: string; bad_case?: boolean; determinable?: boolean};

const calendarKey = (date: Date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

export function MonitoringWeek({events}: {events: MonitoringEvent[]}) {
  const today = new Date();
  const dayFormat = new Intl.DateTimeFormat("zh-CN", {month:"2-digit", day:"2-digit"});
  const days = Array.from({length:7}, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - index));
    return {key: calendarKey(date), label: dayFormat.format(date), total:0, problems:0};
  });
  const byDate = new Map(days.map(day => [day.key, day]));
  for (const event of events) {
    if (!event.created_at) continue;
    const day = byDate.get(calendarKey(new Date(event.created_at)));
    if (!day) continue;
    day.total++;
    if (event.determinable && event.bad_case) day.problems++;
  }
  const max = Math.max(...days.map(day => day.total));
  if (!max) return <p className="ui-card ui-card-secondary monitoring-chart-empty">
    {events.length ? "最近 7 天暂无线上问答记录" : "上线后的问答会在这里按天统计"}
  </p>;

  return <section className="ui-card monitoring-chart">
    <header><h2>最近 7 天的线上问答</h2><div className="monitoring-legend"><span>问答量</span><span>被标为有问题</span></div></header>
    <ul className="monitoring-days">
      {days.map(day => {
        const description = `${day.label}：${day.total} 条问答，${day.problems} 条有问题`;
        return <li className="monitoring-day" key={day.key} aria-label={description} title={description}>
          <div className="monitoring-bars" aria-hidden="true">
            {day.total > 0 && <div className="monitoring-bar" style={{height:`${day.total / max * 100}%`}}><span>{day.total}</span></div>}
            {day.problems > 0 && <div className="monitoring-bar monitoring-bar-problems" style={{height:`${day.problems / max * 100}%`}}><span>{day.problems}</span></div>}
          </div>
          <span>{day.label}</span>
        </li>;
      })}
    </ul>
  </section>;
}
