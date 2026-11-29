// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { invalidateReads } from './api';
import { MonitoringWeek } from './components/MonitoringWeek';
import { RichContent } from './components/RichContent';
import { KnowledgePage } from './pages/KnowledgePage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  invalidateReads();
  vi.unstubAllGlobals();
});

async function mount(node: ReactNode) {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(node));
}

async function click(button: HTMLButtonElement | undefined) {
  expect(button).toBeDefined();
  await act(async () => button!.click());
}

const filename = 'ABB_IRB1300_产品手册_3HAC070390-010_第2部分_p185-368_官方PDF_中文版.pdf';
const shortName = 'IRB 1300 产品手册 第 2 部分';

it('shows one summary card followed by coverage and opens linked Child and saved index details', async () => {
  const doc = {id:'g-doc', name:filename, pages:184, parent_chunks:2, chunks:3, status:'Indexed', pdf_url:'/doc.pdf'};
  const detail = {...doc,
    parents:[{chunk_id:'p1',page_start:1}, {chunk_id:'p2',page_start:2,section_path:'下一章'}],
    chunks:[
      {chunk_id:'c1',parent_chunk_id:'p1',page_start:1,chunk_text:'第一段 Child'},
      {chunk_id:'c2',parent_chunk_id:'p2',page_start:2,chunk_text:'第二段 Child'},
      {chunk_id:'c3',page_start:3,chunk_text:'历史独立分块'},
    ],
    index:{knowledge_config:{parser:'MinerU',parser_mode:'vlm',parent_tokens:1600,child_tokens:350,overlap_tokens:60},
      embedding_model:'stored-model',dimension:768,vector_index:'FAISS'}
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
    url.endsWith('/g-doc') ? detail : {}
  ))));
  await mount(<KnowledgePage data={{documents:[doc],overview:{knowledge:{identity:{}}}}}/>);
  expect(document.querySelector('.ui-kf')).toBeNull();
  expect(document.querySelector('.page-shell-header')?.textContent).toContain('分块浏览器');
  expect([...document.querySelectorAll('.knowledge-summary dd')].map(node => node.textContent)).toEqual(['1 份 · 184 页','2','3','1.5 个 Child']);
  expect([...document.querySelectorAll('.page-content > section')].map(node => node.className)).toEqual([
    'ui-card knowledge-summary','ui-card knowledge-coverage','panel',
  ]);
  expect(document.querySelector('td [title]')?.getAttribute('title')).toBe(filename);
  await click([...document.querySelectorAll('button')].find(button => button.textContent === '查看'));
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  expect(tabs.map(tab => tab.textContent)).toEqual(['PDF 原文','分块结果','索引信息']);
  await click([...document.querySelectorAll<HTMLButtonElement>('.document-pdf-controls button')].find(button => button.textContent === '查看原页'));
  expect(document.querySelector('.citation-drawer.is-stacked img')).not.toBeNull();
  await click(document.querySelector<HTMLButtonElement>('.citation-drawer [aria-label=关闭]')!);
  await click(tabs[1]);
  const parents = [...document.querySelectorAll<HTMLButtonElement>('.document-parent-list button')];
  expect(document.querySelector('.document-children')?.textContent).toContain('第一段 Child');
  expect(document.querySelector('.document-children')?.textContent).not.toContain('第二段 Child');
  await click(parents[1]);
  expect(document.querySelector('.document-children')?.textContent).toContain('第二段 Child');
  await click(parents[2]);
  expect(document.querySelector('.document-children')?.textContent).toContain('历史独立分块');
  await click(tabs[2]);
  expect(document.querySelector('[role=tabpanel]')?.textContent).toContain('Parent 1600 / Child 350 / 重叠 60');
  expect(document.querySelector('[role=tabpanel]')?.textContent).toContain('stored-model · 768 维');
});

it('keeps the full source filename in the tooltip and book pages in their own element', async () => {
  await mount(<RichContent mode="answer" text="保存回答 [1]" numberedEvidence={[
    {document:filename,page_start:2,page_end:4},
  ]}/>);
  const source = document.querySelector('.comparison-sources button');
  expect(source?.getAttribute('title')).toBe(filename);
  expect(source?.textContent).toBe(shortName + ' · 第 186–188 页');
  expect(source?.querySelector('.comparison-source-pages')?.textContent).toBe('· 第 186–188 页');
});

it('labels both nonzero series and emits no bars for empty days', async () => {
  const today = new Date().toISOString();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  await mount(<MonitoringWeek events={[{created_at:today,bad_case:true,determinable:true},{created_at:today},{created_at:yesterday.toISOString()}]}/>);
  expect([...document.querySelectorAll('.monitoring-bars .monitoring-bar')].map(node => node.textContent)).toEqual(['1','2','1']);
  expect(document.querySelectorAll('.monitoring-bars:empty')).toHaveLength(5);
});
