/** Folha de estilo da tela /conexoes (desenho aprovado em 2026-12-23): escura, painéis em duas colunas. */
export const CONNECTIONS_STYLES = `
:root{color-scheme:dark;--bg:#161616;--card:#1f1f1f;--text:#f2f2f2;--muted:#a0a0a0;--line:#363636;--accent:#d9573c;--danger:#ff7b6b;--radius:14px;
--pad:46px}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);
font:16px/1.55 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;-webkit-text-size-adjust:100%}
main{max-width:1250px;margin:0 auto;padding:32px 16px 48px}
.title{margin:0 0 24px;text-align:center;color:var(--accent);font-size:1.4rem;font-weight:700}
.panel{display:grid;grid-template-columns:445px minmax(0,1fr);background:var(--card);border:1px solid var(--line);
margin:0 0 24px}
.side,.main{padding:var(--pad);min-width:0}
.side{border-right:1px solid var(--line)}
.side>:first-child,.main>:first-child{margin-top:0}
.side>:last-child,.main>:last-child{margin-bottom:0}
h1,h2{margin:0 0 12px;font-size:1.5rem;line-height:1.25}
h2{font-size:1.2rem}
p{margin:12px 0;overflow-wrap:anywhere}
hr{border:0;border-top:1px solid var(--line);margin:24px 0}
.muted,small{color:var(--muted)}
.icons{display:flex;align-items:center;gap:16px;margin:0 0 24px}
.icons b{display:flex;align-items:center;justify-content:center;width:66px;height:66px;border:1px solid var(--line);
border-radius:var(--radius);font-size:.95rem}
.icons b.si{background:var(--accent);border-color:var(--accent);color:#161616;font-size:1.2rem}
.label{margin:28px 0 0;color:var(--muted);font-size:.8rem;font-weight:600;letter-spacing:.08em}
.row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 16px;align-items:center;
border-top:1px solid var(--line);padding:18px 0}
.row strong{min-width:0}
.row small{grid-column:1/-1}
.seg{display:inline-flex;border:1px solid var(--line);justify-self:end}
.seg label{position:relative;display:flex}
.seg input{position:absolute;opacity:0;pointer-events:none}
.seg span{display:flex;align-items:center;justify-content:center;padding:8px 16px;font-size:.9rem;cursor:pointer;
text-align:center;width:100%}
.seg input:checked+span{background:#ececec;color:#161616;font-weight:600}
.seg input:disabled+span{cursor:default}
.seg input:focus-visible+span{outline:3px solid var(--accent);outline-offset:2px}
.preset .seg label+label{border-left:1px solid var(--line)}
.preset .seg input:checked+span{background:var(--accent);color:#161616}
.buttons{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:24px}
.btn{display:inline-block;font:inherit;font-weight:600;text-align:center;text-decoration:none;padding:12px 20px;
background:transparent;color:var(--text);border:1px solid var(--line);border-radius:0;cursor:pointer}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#161616}
.btn.danger{color:var(--danger);border-color:var(--danger)}
.btn:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.item{display:flex;align-items:center;justify-content:space-between;gap:16px;border-top:1px solid var(--line);
padding:14px 0;overflow-wrap:anywhere}
.item .btn{flex:none;white-space:nowrap}
.item:first-child{border-top:0;padding-top:0}
.program{display:flex;flex-direction:column;min-width:0;font-size:.9rem;line-height:1.4}
.program>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.program small{font-size:.8rem}
.fields{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.fields .wide{grid-column:1/-1}
.fields label{display:flex;flex-direction:column;justify-content:space-between;font-weight:600}
.fields small{font-weight:400}
.fields input,.fields select{width:100%;margin-top:6px;padding:10px 12px;font:inherit;font-size:16px;color:var(--text);
background:var(--bg);border:1px solid var(--line);border-radius:0}
.notice{color:#7bd8a2}
@media (max-width:799px){:root{--pad:24px}
.panel{grid-template-columns:minmax(0,1fr)}
.side{border-right:0;border-bottom:1px solid var(--line)}
.row{grid-template-columns:minmax(0,1fr)}
.row small{grid-row:2}
.seg{grid-row:3;display:flex;justify-self:stretch}
.seg label{flex:1}
.seg span{padding:8px 6px}
.buttons,.fields{grid-template-columns:minmax(0,1fr)}}
`;
