// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';
import { invalidatePipeline } from './pipelineCache';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let root:ReturnType<typeof createRoot>;
afterEach(async()=>{await act(async()=>root?.unmount());document.body.innerHTML='';location.hash='';vi.unstubAllGlobals();invalidatePipeline();});
it('loads settings directly with no previous page or evaluation cache',async()=>{
 location.hash='#settings';
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>new Response(JSON.stringify(url.includes('/documents')?[]:url.includes('/pipeline')?{search_space:{},config:{}}:{}))));
 root=createRoot(document.body.appendChild(document.createElement('div')));
 await act(async()=>{root.render(<App/>);});
  await act(async()=>{await vi.dynamicImportSettled();});
 expect(document.querySelector('h1')?.textContent).toBe('Pipeline 配置');
 expect(document.body.textContent).toContain('Agent 可调参数');
});

it('switches from Overview to the loaded Pipeline page with one navigation click', async () => {
 location.hash = '#overview';
 vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/documents') ? [] : url.includes('/pipeline') ? { search_space: {}, config: {} } : {}))));
 root = createRoot(document.body.appendChild(document.createElement('div')));
 await act(async () => { root.render(<App />); });
 const link = document.querySelector<HTMLAnchorElement>('nav[aria-label="主导航"] a[href="#settings"]')!;
 expect(document.querySelector('main h1')?.textContent).toBe('RAG 自进化概览');

 const modifiedClick = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
 await act(async () => { link.dispatchEvent(modifiedClick); });
 expect(location.hash).toBe('#overview');

 await act(async () => { link.click(); });
 await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
 await act(async () => { await vi.dynamicImportSettled(); });
 expect(location.hash).toBe('#settings');
 expect(document.querySelector('main h1')?.textContent).toBe('Pipeline 配置');
 expect(document.querySelector('main .page-content')?.textContent).toContain('Agent 可调参数');
});
