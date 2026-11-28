import { RichContent, readableSourceName } from "./RichContent";
import {useEffect,useState} from 'react';
import {Icon} from '../ui/icons';
import {DrawerShell} from './Dialog';
import {apiUrl,getJson} from '../api';
import type {Citation} from '../types';
export function CitationViewer({citation,onClose,onOpenDocument}:{citation:Citation|null;onClose:()=>void;onOpenDocument?:(citation:Citation)=>void}) {
 const [pdf,setPdf]=useState(''),[loading,setLoading]=useState(false);
 useEffect(()=>{
  setPdf('');if(!citation?.document_id || citation.page_start==null){setLoading(false);return;}let active=true;setLoading(true);
  void getJson<any>(`/api/documents/${encodeURIComponent(citation.document_id)}`).then(async doc=>{
   if(!doc.pdf_url)return;
   const url=apiUrl(doc.pdf_url),response=await fetch(url,{headers:{Range:'bytes=0-0'}});
   if(active && response.ok)setPdf(`${url}#page=${citation.page_start}`);
   void response.body?.cancel();
  }).catch(()=>{}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[citation]);
 const start=citation?.book_page_start ?? citation?.page_start, end=citation?.book_page_end ?? citation?.page_end;
 const pages=(first?:number,last?:number)=>first==null?'—':`第 ${first}${last!=null && last!==first?`–${last}`:''} 页`;
 return <DrawerShell className="citation-viewer" open={!!citation} onOpenChange={open=>!open && onClose()} title="引用原页" actions={citation && (citation.document_id || citation.document) && onOpenDocument &&
   <button type="button" className="secondary" onClick={()=>onOpenDocument(citation)}><Icon name="knowledge" />在知识库查看</button>}>
   <div className="drawer-body">
     <p><strong title={citation?.document}>{citation?.document ? readableSourceName(citation.document) : '—'}</strong></p>
     <p>章节 {citation?.section_path || '—'}</p>
     <p>全书 {pages(start,end)}{start!==citation?.page_start && citation?.page_start!=null && ` · 分卷 ${pages(citation.page_start,citation.page_end)}`}</p>
     {loading?<p role="status">正在定位原页…</p>:pdf?<iframe title="引用 PDF 原页" src={pdf}/>:<><p className="muted">原页暂不可用</p><div className="saved-source-text"><RichContent mode="evidence" text={citation?.content_preview || '—'} /></div></>}
   </div>
 </DrawerShell>;
}
