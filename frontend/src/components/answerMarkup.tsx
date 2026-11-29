import { Children, cloneElement, createElement, Fragment, isValidElement, type ReactNode } from 'react';

// Display only: keep the persisted answer and its exact audit copy untouched.
const inline = (text: string): ReactNode => text.split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`]+`|\[[^\]]+\]\([^\s)]+\))/g).map((part, index) => {
  if (/^(\*\*|__)/.test(part)) return <strong key={index}>{part.slice(2, -2)}</strong>;
  if (/^(\*|_)/.test(part) && part.length > 2) return <em key={index}>{part.slice(1, -1)}</em>;
  if (part.startsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
  const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
  if (link) return <span key={index}>{link[1]}（{link[2]}）</span>;
  return part;
});
const marker = /^(\s*)(?:(\d+)[.、)）](?!\d)\s*|[-*+]\s+)(.+)$/;
const referenceLabel = /(^|\n|<(?:p|div|li|br)\s*\/?>)([^\S\n]*(?:\d+[.、)）](?!\d)[^\S\n]*|[-*+][^\S\n]+)?)(?:\*\*|__)?(?:要点[^\S\n]*\d+|[（(]补充[）)])(?:\*\*|__)?[^\S\n]*[：:]?[^\S\n]*/gi;
const boundaryLabel = /(^|\n|<(?:p|div|li|br)\s*\/?>)([^\S\n]*(?:#{1,6}[^\S\n]+)?)(?:\*\*|__)?(?:证据边界|资料边界|未确认条件)[^\S\n]*(?:\*\*|__)?[：:](?:\*\*|__)?[^\S\n]*/gi;
const warning = /^(?:\*\*|__)?(?:注意|警告|危险|提醒)(?:\*\*|__)?\s*[：:]/;

const tableHint = '原文为表格，可在知识库查看';
const tableFallback = (source: string, key: string | number) => <div className="rich-table-fallback" key={key}>
  <div className="rich-table-source">{source}</div><p className="muted">{tableHint}</p>
</div>;
const tableRows = (line: string) => line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|'));
const tableRule = (line: string) => /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line) && line.includes('|');
const flatTable = (line: string) =>
  /(?:^|[；;])\s*定期[^=＝；;]{0,24}[=＝][^；;]*[；;]\s*每\s*12\s*个月[^=＝；;]{0,12}[=＝]/.test(line) ||
  /^\s*\d+\s*\|\s*[^=＝|；;]{1,24}[=＝].*?[；;]\s*[^=＝|；;]{1,24}[=＝]/.test(line);

const citationTableLine = (line: string) =>
  /\||｜|[；;]\s*[^=＝|；;]{1,24}[=＝]|^\s*[\p{Script=Han}][\p{Script=Han}\w /（）()-]{0,23}\s*[=＝]/u.test(line);
const cleanCitationTableLine = (line: string) => line.replace(/\s*[|｜=＝；;]+\s*/g, " ").trim();

export function citationPlainText(text: string) {
  return text.split(/\r?\n/).filter(line => !tableRule(line))
    .map(line => citationTableLine(line) ? cleanCitationTableLine(line) : line).join("\n");
}

const shortValue = (text: string) => /^[^\r\n]{1,16}$/.test(text.trim()) || undefined;

function richTable(header: string[], body: string[][], key: number, citation: boolean): ReactNode {
  const columns = header.map((_, column) => column)
    .filter(column => !citation || body.some(row => row[column]?.trim()));
  if (!columns.length) return null;
  return <div className="rich-table-scroll" key={key} tabIndex={0} role="region" aria-label="表格">
    <table className="rich-table"><thead><tr>{columns.map(column => <th scope="col" key={column}>{inline(header[column])}</th>)}</tr></thead>
      <tbody>{body.map((row, index) => <tr key={index}>{columns.map(column =>
        <td key={column} data-short-value={citation ? shortValue(row[column]) : undefined}>{inline(row[column])}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

function citationTable(lines: string[], key: number) {
  const rows = lines.map(line => line.replace(/^\s*\d+\s*\|\s*/, "").split(/[；;]/).map(field => {
    const pair = field.match(/^\s*([^=＝|]{1,24})[=＝]([^=＝|]*)$/);
    return pair ? [pair[1].trim(), pair[2].trim()] : [];
  }));
  const headers = rows[0].map(([field]) => field);
  if (headers.length < 2 || headers.some(field => !field) || new Set(headers).size !== headers.length ||
      rows.some(row => row.length !== headers.length || row.some(([field], index) => field !== headers[index]))) {
    return <div className="rich-evidence-text" key={key}>{lines.map(cleanCitationTableLine).join("\n")}</div>;
  }
  return richTable(headers, rows.map(row => row.map(([, value]) => value)), key, true);
}

function markdownTable(lines: string[], key: number, citation: boolean): ReactNode {
  const [header, rule, ...body] = lines.map(tableRows);
  if (!rule || !tableRule(lines[1]) || [rule, ...body].some(row => row.length !== header.length)) {
    return citation ? citationTable(lines, key) : tableFallback(lines.join('\n'), key);
  }
  return richTable(header, body, key, citation);
}

function markdown(text: string, expandSteps: boolean, citation: boolean): ReactNode[] {
  // Only split a run that starts at 1 and continues sequentially. Numbers inside
  // decimals, model names, versions and chapter references are not list markers.
  const normalized = expandSteps ? text.replace(/(^|[：:。；;！!？?\s])1[.、)）](?!\d)\s*([^\n]+)(?=\n|$)/gm, (whole, prefix: string, body: string) => {
    let expected = 2;
    const expanded = body.replace(/([。；;！!？?\s])(\d+)[.、)）](?!\d)\s*/g, (match, separator: string, number: string) => Number(number) === expected ? (expected++, `${separator}\n${number}. `) : match);
    return expected > 2 ? `${prefix}\n1. ${expanded}` : whole;
  }) : text;
  const lines = normalized.replace(/\r\n?/g, '\n').split('\n');
  let cursor = 0;
  function blocks(indent = 0): ReactNode[] {
    const result: ReactNode[] = [];
    while (cursor < lines.length) {
      const line = lines[cursor];
      if (!line.trim()) { cursor++; continue; }
      if (!flatTable(line) && line.includes('|') && lines[cursor + 1] &&
          (tableRule(lines[cursor + 1]) || /^\s*\|.+\|\s*$/.test(line) && /^\s*\|.+\|\s*$/.test(lines[cursor + 1]))) {
        const start = cursor++;
        while (cursor < lines.length && lines[cursor].trim() && /(?<!\\)\|/.test(lines[cursor])) cursor++;
        result.push(markdownTable(lines.slice(start, cursor), result.length, citation));
        continue;
      }
      const isFlat = citation ? citationTableLine : flatTable;
      if (isFlat(line)) {
        const start = cursor++;
        while (cursor < lines.length && isFlat(lines[cursor]) && !tableRule(lines[cursor + 1] || "")) cursor++;
        const rows = lines.slice(start, cursor);
        result.push(citation ? citationTable(rows, result.length) : tableFallback(rows.join('\n'), result.length));
        continue;
      }
      const match = line.match(marker);
      if ((line.match(/^\s*/)?.[0].length || 0) < indent) break;
      if (match) {
        const level = match[1].length, ordered = !!match[2], entries: ReactNode[] = [];
        const start = Number(match[2]) || 1;
        while (cursor < lines.length) {
          const item = lines[cursor].match(marker);
          if (!item || item[1].length !== level || !!item[2] !== ordered) break;
          cursor++;
          const content: ReactNode[] = [<Fragment key="text">{inline(item[3])}</Fragment>];
          while (cursor < lines.length && lines[cursor].trim() && /^\s+/.test(lines[cursor]) && (lines[cursor].match(/^\s*/)?.[0].length || 0) > level) {
            if (marker.test(lines[cursor])) content.push(...blocks((lines[cursor].match(/^\s*/)?.[0].length || 0)));
            else { content.push(<Fragment key={`continuation-${cursor}`}><br />{inline(lines[cursor].trim())}</Fragment>); cursor++; }
          }
          entries.push(<li key={entries.length}>{content}</li>);
        }
        result.push(ordered ? <ol key={result.length} start={start}>{entries}</ol> : <ul key={result.length}>{entries}</ul>);
      } else {
        cursor++;
        const heading = line.match(/^\s*#{1,6}\s+(.+)$/);
        result.push(heading ? <h5 key={result.length}>{inline(heading[1])}</h5> : <p key={result.length}>{inline(line.trim().replace(/^>\s?/, ''))}</p>);
      }
    }
    return result;
  }
  return blocks();
}


const allowed = new Set(['p', 'div', 'br', 'ol', 'ul', 'li', 'strong', 'b', 'em', 'i', 'code', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'sup', 'sub', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col']);
const discarded = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template']);

function inertHtml(source: string) {
  const template = document.createElement('template');
  template.innerHTML = source;
  return template.content;
}

function parseAnswer(text: string, expandSteps: boolean, citation: boolean): ReactNode[] {
  const fragments: ReactNode[] = [];
  const inlineNode = (value: Node, index: number): ReactNode => {
    if (value.nodeType === 3) {
      const source = value.textContent || '';
      return !value.parentElement || ['P', 'DIV', 'LI', 'BLOCKQUOTE'].includes(value.parentElement.tagName)
        ? /(?:^|[\n：:])\s*(?:\d+[.、)）](?!\d)|[-*+]\s|#{1,6}\s)|\n[^\n]*\||定期[^=＝；;]{0,24}[=＝]/.test(source)
          ? markdown(source, expandSteps, citation) : inline(source)
        : inline(source);
    }
    if (value.nodeType !== 1) return null;
    const element = value as HTMLElement, tag = element.localName;
    if (discarded.has(tag)) return null;
    const children = Array.from(element.childNodes).map(inlineNode);
    if (tag === 'a') return <span key={index}>{children}{element.getAttribute('href') && `（${element.getAttribute('href')}）`}</span>;
    if (tag === 'img') return <span key={index}>{element.getAttribute('alt') || ''}</span>;
    if (!allowed.has(tag)) return <Fragment key={index}>{children}</Fragment>;
    const safeTag = /^h\d$/.test(tag) ? 'h5' : tag === 'p' ? 'div' : tag;
    const numericAttributes = tag === 'ol' ? {start: 'start'} : ['th', 'td'].includes(tag) ? {colspan: 'colSpan', rowspan: 'rowSpan'} : tag === 'col' || tag === 'colgroup' ? {span: 'span'} : {};
    const props: Record<string, unknown> = {key: index};
    if (citation && tag === 'td' && !element.querySelector('br, p, div, ul, ol') && shortValue(element.textContent || '')) {
      props['data-short-value'] = true;
    }
    for (const [attribute, prop] of Object.entries(numericAttributes)) {
      const number = element.getAttribute(attribute);
      if (prop && number && /^\d{1,4}$/.test(number)) props[prop] = Number(number);
    }
    if (tag === 'table') props.className = 'rich-table';
    return createElement(safeTag, props, ...(['br', 'col'].includes(tag) ? [] : children));
  };

  function addText(source: string) {
    if (!source.trim()) return;
    // Keep inline HTML and Markdown in the same paragraph, including table cells.
    if (!/<\/?(?!sup\b|sub\b)[a-z][^>]*>/i.test(source)) {
      const tokens: ReactNode[] = [];
      const marked = source.replace(/<(sup|sub)(?:\s[^>]*)?>([^<>]*)<\/\1\s*>/gi, (raw: string) => {
        tokens.push(inlineNode(inertHtml(raw).firstChild!, tokens.length));
        return `\uE010${tokens.length - 1}\uE011`;
      });
      const restore = (node: ReactNode): ReactNode => {
        if (typeof node === 'string') return node.split(/(\uE010\d+\uE011)/).map((part, index) => /^\uE010\d+\uE011$/.test(part)
          ? <Fragment key={index}>{tokens[Number(part.slice(1, -1))]}</Fragment> : part);
        if (Array.isArray(node)) return Children.map(node, restore);
        return isValidElement<{children?: ReactNode}>(node) && node.props.children != null ? cloneElement(node, {}, restore(node.props.children)) : node;
      };
      const blocks = markdown(marked, expandSteps, citation);
      fragments.push(...(tokens.length ? Children.toArray(Children.map(blocks, restore)) : blocks));
      return;
    }
    fragments.push(...Array.from(inertHtml(source).childNodes).map(inlineNode));
  }

  // Remove active elements before looking for table boundaries.
  text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
  let end = 0;
  for (const match of text.matchAll(/<table\b[^>]*>[\s\S]*?(?:<\/table\s*>|$)/gi)) {
    addText(text.slice(end, match.index));
    const raw = match[0], fragment = inertHtml(raw);
    const table = fragment.querySelector('table');
    const valid = /<\/table\s*>$/i.test(raw) && !!table && table.rows.length > 0 &&
      [...table.rows].every(row => row.cells.length > 0) &&
      [...fragment.childNodes].every(node => node === table || node.nodeType === 8 || node.nodeType === 3 && !node.textContent?.trim()) &&
      !table.querySelector('table');
    const key = fragments.length;
    fragments.push(valid && table
      ? <div className="rich-table-scroll" key={key} tabIndex={0} role="region" aria-label="表格">{inlineNode(table, 0)}</div>
      : tableFallback(raw, key));
    end = match.index + raw.length;
  }
  addText(text.slice(end));
  return Children.toArray(fragments);
}

const textOf = (node: ReactNode): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : Array.isArray(node) ? node.map(textOf).join('') : '';

/** Format saved text without inferring a conclusion or changing the source. */
export function answerMarkup(text: string, mode?: 'model' | 'reference' | 'evidence' | 'citation') {
  if (mode === 'reference') text = text.replace(referenceLabel, '$1$2');
  if (mode === 'model') text = text.replace(boundaryLabel, '$1$2');
  if ((mode === 'evidence' || mode === 'citation') && !/[<|*_`]|^\s*(?:#{1,6}\s|>|\d+[.、)）]\s|[-+]\s)/m.test(text) && !text.split('\n').some(mode === 'citation' ? citationTableLine : flatTable)) {
    return <div className="case-answer rich-evidence-text">{text}</div>;
  }
  const blocks = parseAnswer(text, !mode, mode === 'citation');
  if (!mode || mode === 'evidence' || mode === 'citation') return <div className="case-answer">{blocks}</div>;
  let opening = true;
  const structure = (block: ReactNode): ReactNode => {
    const value = textOf(block).trim();
    if (!value) return block;
    const element = isValidElement<{ children?: ReactNode; className?: string }>(block) ? block : null;
    const children = element ? element.props.children : block;
    if (element?.props.className?.startsWith('rich-table-')) return block;
    const list = element?.type === 'ol' || element?.type === 'ul';
    if (list) return cloneElement(element, {}, Children.map(children, structure));
    // Safe HTML can wrap Markdown blocks inside a div or list item.
    const nodes = Children.toArray(children).filter(node => node !== '');
    if (element?.type === 'div' && nodes.some(node => isValidElement(node) && ['p', 'div', 'ol', 'ul', 'h5'].includes(String(node.type)))) {
      return cloneElement(element, {}, nodes.map(structure));
    }
    const heading = element?.type === 'h5' || (element?.type === 'p' && !warning.test(value) &&
      value.length <= 24 && (/^[^：:。！？\uE000]+[：:]$/.test(value) || nodes.length === 1 && isValidElement(nodes[0]) && nodes[0].type === 'strong'));
    if (heading) return <h5 key={element?.key}>{children}</h5>;
    const lead = opening;
    opening = false;
    const notice = warning.test(value);
    // Keep the first existing sentence prominent instead of promoting an entire long paragraph.
    const first = nodes[0];
    const sentence = typeof first === 'string' && first.match(/^.+?[。！？](?:[^\S\n]*\uE000\d+\uE001)*(?![^\S\n]*\uE000)(?=[^\S\n]*\S)/);
    const body = lead && sentence
      ? <><span className="answer-lead">{sentence[0]}</span>{first.slice(sentence[0].length)}{nodes.slice(1)}</>
      : children;
    const className = [lead && !sentence && 'answer-lead', notice && 'answer-warning'].filter(Boolean).join(' ');
    return element ? cloneElement(element, { className }, body) : <span className={className}>{body}</span>;
  };
  return <div className="case-answer">{Children.map(blocks, structure)}</div>;
}
