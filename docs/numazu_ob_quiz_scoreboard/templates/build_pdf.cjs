// 使い方: node build_pdf.cjs  （privacy_policy.md と participation_terms.md を1つのPDFにする）
const fs = require('fs'); const path = require('path');
const { chromium } = require('playwright');
const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
function md(t){ const out=[]; let list=null, tbl=null;
  const close=()=>{ if(list){out.push(`</${list}>`);list=null;} if(tbl){out.push('<table>'+tbl.join('')+'</table>');tbl=null;} };
  for(const l of t.split('\n')){
    let m;
    if(/^\|.*\|$/.test(l)){ if(/^\|[-| ]+\|$/.test(l)) continue; const c=l.slice(1,-1).split('|').map(x=>x.trim()); if(!tbl){ if(list){out.push(`</${list}>`);list=null;} tbl=[]; tbl.push('<tr>'+c.map(x=>`<th>${inline(x)}</th>`).join('')+'</tr>'); } else tbl.push('<tr>'+c.map(x=>`<td>${inline(x)}</td>`).join('')+'</tr>'); continue; }
    close();
    if((m=l.match(/^# (.*)/))) out.push(`<h1>${inline(m[1])}</h1>`);
    else if((m=l.match(/^## (.*)/))) out.push(`<h2>${inline(m[1])}</h2>`);
    else if((m=l.match(/^> (.*)/))) out.push(`<p class="note">${inline(m[1])}</p>`);
    else if((m=l.match(/^(\d+)\. (.*)/))) { if(list!=='ol'){close();out.push('<ol>');list='ol';} out.push(`<li>${inline(m[2])}</li>`); }
    else if((m=l.match(/^- (.*)/))) { if(list!=='ul'){close();out.push('<ul>');list='ul';} out.push(`<li>${inline(m[1])}</li>`); }
    else if(l.trim()) out.push(`<p>${inline(l)}</p>`);
  } close(); return out.join('\n'); }
(async()=>{
  const d=__dirname;
  const html=`<meta charset="utf-8"><style>
  body{font-family:'IPAGothic','IPAPGothic',sans-serif;font-size:10.5pt;line-height:1.7;color:#111}
  h1{font-size:17pt;border-bottom:2px solid #123;padding-bottom:4px} h2{font-size:12pt;margin:14px 0 4px;background:#eef;padding:2px 6px}
  .note{background:#fff4d6;border:1px solid #d9b44a;padding:6px 8px;font-size:9.5pt} table{border-collapse:collapse;width:100%;margin:6px 0} th,td{border:1px solid #666;padding:3px 6px;font-size:9.5pt} th{background:#eee}
  ul,ol{margin:4px 0 4px 1.4em;padding:0} .pb{page-break-before:always}</style>
  <div>${md(fs.readFileSync(path.join(d,'privacy_policy.md'),'utf8'))}</div>
  <div class="pb">${md(fs.readFileSync(path.join(d,'participation_terms.md'),'utf8'))}</div>`;
  const b=await chromium.launch(); const p=await b.newPage(); await p.setContent(html);
  await p.pdf({path:path.join(d,'terms_templates.pdf'),format:'A4',margin:{top:'18mm',bottom:'18mm',left:'16mm',right:'16mm'},printBackground:true});
  await b.close(); })();
