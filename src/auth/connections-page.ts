/** A tela /conexoes: permissões no Zernio, programas autorizados e preferências. */
import { MAX_TONE_LENGTH, type Preferences } from "../domain/preferences";
import { LANGUAGES, TIME_ZONES, zoneLabel } from "../domain/zones";
import type { Access, Level } from "../zernio/oauth";
import { CONNECTIONS_STYLES } from "./connections-styles";
import { escapeHtml, htmlResponse } from "./http";
import type { Program } from "./programs";

export type ConnectionsView = {
  login: string;
  csrf: string;
  access: Access;
  prefs: Preferences;
  saved: boolean;
  programs: Program[];
};

const hidden = (csrf: string) => `<input type="hidden" name="csrf" value="${csrf}">`;

const panel = (side: string, main: string) =>
  `<section class="panel"><div class="side">${side}</div><div class="main">${main}</div></section>`;

type Option = { value: string; label: string };

function segmented(name: string, options: Option[], chosen: string, legend: string, disabled = false) {
  const items = options.map(
    (o) => `<label><input type="radio" name="${name}" value="${o.value}"${o.value === chosen ? " checked" : ""}\
${disabled ? " disabled" : ""}><span>${o.label}</span></label>`,
  );
  return `<div class="seg" role="radiogroup" aria-label="${legend}">${items.join("")}</div>`;
}

const row = (name: string, control: string, description: string) =>
  `<div class="row"><strong>${name}</strong>${control}<small>${description}</small></div>`;

const fixed = (name: string, field: string, description: string) =>
  row(name, segmented(field, [{ value: "ler", label: "Ler" }], "ler", name, true), description);

/** O valor do formulário para cada nível. */
const VALUE: Record<Level, string> = { off: "off", ler: "ler", escrever: "on" };

const levels = (name: string, full: string, level: Level, legend: string) =>
  segmented(
    name,
    [
      { value: "off", label: "Desligado" },
      { value: "ler", label: "Ler" },
      { value: "on", label: full },
    ],
    VALUE[level],
    legend,
  );

/** Os atalhos só funcionam com script: sem ele ficam escondidos. */
const PRESETS = `<script>{const f=document.getElementById("perm"),s=f.querySelector(".preset");s.hidden=false;
const get=n=>f.elements[n].value,level={total:"on",leitura:"ler"};
f.addEventListener("change",e=>{const n=e.target.name;
if(n==="preset")for(const k of ["publicacao","comentarios"])f.elements[k].value=level[e.target.value];
const p=get("publicacao"),c=get("comentarios");
f.querySelectorAll('input[name="preset"]').forEach(i=>i.checked=p===c&&level[i.value]===p)})}</script>`;

function presetOf({ publicacao, comentarios }: Access) {
  if (publicacao !== comentarios) return "";
  return { off: "", ler: "leitura", escrever: "total" }[publicacao];
}

function permissions({ csrf, access }: ConnectionsView) {
  const presets = [
    { value: "total", label: "Acesso total" },
    { value: "leitura", label: "Somente leitura" },
  ];
  const publish = levels("publicacao", "Ler e publicar", access.publicacao, "Publicações");
  const comment = levels("comentarios", "Ler e responder", access.comentarios, "Comentários e mensagens");
  return `<form id="perm" method="post" action="/conexoes/permissoes">${hidden(csrf)}
<div class="preset" hidden>${segmented("preset", presets, presetOf(access), "Atalhos")}</div>
<p class="label">PERMISSÕES</p>
${row("Publicações", publish, "Ler: consultar o estado dos posts enviados. Ler e publicar: também publicar, agendar, editar e apagar, sempre com a sua aprovação. Reduzir revoga o acesso na hora; os posts já agendados seguem na fila do Zernio e vão sair.")}
${fixed("Contas e perfis", "contas", "Ver a conta do LinkedIn conectada no Zernio.")}
${fixed("Métricas", "metricas", "Ler os números dos seus posts e seguidores. O Zernio conta os dias das métricas em UTC.")}
${row("Comentários e mensagens", comment, "Comentários. No Zernio, a mesma permissão também libera mensagens diretas e e-mails.")}
<div class="buttons"><a class="btn" href="/conexoes">Cancelar</a>
<button class="btn primary">Salvar e autorizar</button></div></form>${PRESETS}`;
}

function accountPanel(view: ConnectionsView) {
  const who = view.login ? `<p>Conectado como <strong>${escapeHtml(view.login)}</strong></p>` : "";
  const side = `<div class="icons" aria-hidden="true"><b>Zernio</b><span>⇄</span><b class="si">SI</b></div>
<h1>O que o Social Insight pode fazer</h1><p class="muted">Escolha o acesso à sua conta do Zernio.</p><hr>
${who}<p class="muted">Depois de salvar, você confirma uma vez no Zernio e volta para cá.</p><hr>
<form method="post" action="/conexoes/zernio/desconectar">${hidden(view.csrf)}
<button class="btn danger">Desconectar tudo</button></form>`;
  return panel(side, permissions(view));
}

/** dd/mm/aaaa no fuso escolhido. */
const day = (seconds: number, timeZone: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(
    seconds * 1000,
  );

function programsPanel({ programs, csrf, prefs }: ConnectionsView) {
  const side = `<h2>Programas conectados</h2>
<p class="muted">Remova o acesso de um programa sem desconectar os outros.</p>`;
  const rows = programs.map(
    (p) => `<form class="item" method="post" action="/conexoes/programas/remover">${hidden(csrf)}
<input type="hidden" name="grant" value="${escapeHtml(p.grantId)}">
<span class="program"><span title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
<small>desde ${day(p.since, prefs.fuso)}</small></span>
<button class="btn">Remover</button></form>`,
  );
  return panel(side, rows.join("") || `<p class="muted">Nenhum programa autorizado.</p>`);
}

/** Um valor gravado que não está na lista continua aparecendo, para não mudar sozinho. */
function select(label: string, hint: string, name: string, options: Option[], chosen: string) {
  const items = options.map(
    (o) => `<option value="${escapeHtml(o.value)}"${o.value === chosen ? " selected" : ""}>\
${escapeHtml(o.label)}</option>`,
  );
  return `<label><span>${label}<br><small>${hint}</small></span>
<select name="${name}">${items.join("")}</select></label>`;
}

const withCurrent = (list: [string, string][], current: string): [string, string][] =>
  list.some(([id]) => id === current) ? list : [...list, [current, current]];

function zoneSelect(current: string) {
  const now = Date.now();
  const options = withCurrent(TIME_ZONES, current).map(([id]) => ({ value: id, label: zoneLabel(id, now) }));
  return select("Fuso horário", "Vale no agendamento e nas datas", "fuso", options, current);
}

function languageSelect(current: string) {
  const options = withCurrent(LANGUAGES, current).map(([value, label]) => ({ value, label }));
  return select("Idioma", "Dos textos escritos para você", "idioma", options, current);
}

function preferencesPanel({ prefs, csrf, saved }: ConnectionsView) {
  const main = `${saved ? '<p class="notice" role="status">Preferências salvas.</p>' : ""}
<form method="post" action="/conexoes/preferencias">${hidden(csrf)}<div class="fields">
${zoneSelect(prefs.fuso)}
${languageSelect(prefs.idioma)}
<label class="wide"><span>Tom de escrita<br><small>Opcional</small></span>
<input name="tom_de_escrita" value="${escapeHtml(prefs.tomDeEscrita ?? "")}" maxlength="${MAX_TONE_LENGTH}"></label>
</div><p><button class="btn">Salvar preferências</button></p></form>`;
  return panel("<h2>Preferências</h2>", main);
}

function dataPanel({ csrf }: ConnectionsView) {
  const side = `<h2>Seus dados</h2><p class="muted">Posts salvos, fichas, rascunhos, perfil de escrita, correções, decisões, testes e preferências guardados aqui.</p>`;
  const main = `<form method="post" action="/conexoes/dados/baixar">${hidden(csrf)}
<p><button class="btn">Baixar meus dados</button></p></form><hr>
<form method="post" action="/conexoes/dados/apagar">${hidden(csrf)}
<p><label><input type="checkbox" name="confirmo" value="sim" required> Entendo que não dá para desfazer</label></p>
<p><small class="muted">Não apaga nada no LinkedIn nem no Zernio. Posts agendados continuam na fila do Zernio.</small></p>
<p><button class="btn danger">Apagar meus dados</button></p></form>`;
  return panel(side, main);
}

export function connectionsPage(view: ConnectionsView, headers = new Headers()): Response {
  const body = `<p class="title">Social Insight</p>${accountPanel(view)}${programsPanel(view)}${preferencesPanel(view)}${dataPanel(view)}`;
  return htmlResponse("Conexões", CONNECTIONS_STYLES, body, headers);
}
