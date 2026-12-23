/** Folha de estilo das páginas do servidor. Tudo embutido: nada é buscado fora. */
export const STYLES = `
:root{color-scheme:light dark;--bg:#f4f5f7;--card:#fff;--text:#17191c;--muted:#5b6270;--line:#e1e4ea;
--accent:#0a66c2;--accent-text:#fff;--danger:#b42318;--ok-bg:#e7f6ec;--ok:#11663a;--off-bg:#eef0f3}
@media (prefers-color-scheme:dark){:root{--bg:#111316;--card:#1a1d22;--text:#eceef1;--muted:#a3abb8;--line:#2c313a;
--accent:#5aa9f0;--accent-text:#08121c;--danger:#ff8a80;--ok-bg:#143222;--ok:#7bd8a2;--off-bg:#262a31}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);line-height:1.55;
font:16px/1.55 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;-webkit-text-size-adjust:100%}
main{max-width:34rem;margin:0 auto;padding:2.5rem 1rem 3rem}
.brand{margin:0 0 .25rem;font-size:.8rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
h1{margin:0 0 1.25rem;font-size:1.65rem;line-height:1.25}
h2{margin:0;font-size:1.05rem}
p{margin:.75rem 0;overflow-wrap:anywhere}
a{color:var(--accent)}
code{font-size:.9em;background:var(--off-bg);border-radius:4px;padding:.1em .3em;overflow-wrap:anywhere}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:1.1rem 1.25rem;margin:0 0 1rem}
.card>:last-child{margin-bottom:0}
.head{display:flex;align-items:center;justify-content:space-between;gap:.75rem}
.badge{font-size:.78rem;font-weight:600;border-radius:999px;padding:.2rem .65rem;background:var(--off-bg);color:var(--muted)}
.badge.on{background:var(--ok-bg);color:var(--ok)}
.muted{color:var(--muted)}
.notice{background:var(--ok-bg);color:var(--ok);border-radius:8px;padding:.6rem .8rem}
label{display:block;margin:.9rem 0;font-weight:600;font-size:.92rem}
label small{display:block;font-weight:400;color:var(--muted)}
input{display:block;width:100%;margin-top:.3rem;padding:.6rem .7rem;font:inherit;font-size:16px;color:var(--text);
background:var(--bg);border:1px solid var(--line);border-radius:8px}
button{font:inherit;font-weight:600;padding:.6rem 1rem;border-radius:8px;cursor:pointer;
background:var(--accent);color:var(--accent-text);border:1px solid var(--accent)}
button.secondary{background:transparent;color:var(--text);border-color:var(--line)}
button.danger{background:transparent;color:var(--danger);border-color:var(--line)}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.actions{display:flex;flex-wrap:wrap;gap:.6rem;margin-top:1.1rem}
@media (max-width:30rem){main{padding-top:1.5rem}.actions button{width:100%}}
`;
