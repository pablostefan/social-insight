/** A tela /conexoes: permissões no Zernio, programas autorizados e preferências. */
import { MAX_LANGUAGE_LENGTH, MAX_TIMEZONE_LENGTH, MAX_TONE_LENGTH, type Preferences } from "../domain/preferences";
import { CONNECTIONS_STYLES } from "./connections-styles";
import { escapeHtml, htmlResponse } from "./http";
import type { Program } from "./programs";

export type ConnectionsView = {
  login: string;
  csrf: string;
  canPublish: boolean;
  canComment: boolean;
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

const onOff = (label: string) => [
  { value: "off", label: "Desligado" },
  { value: "on", label },
];

/** Os atalhos só funcionam com script: sem ele ficam escondidos. */
const PRESETS = `<script>{const f=document.getElementById("perm"),s=f.querySelector(".preset");s.hidden=false;
const set=(n,v)=>{f.elements[n].value=v},get=n=>f.elements[n].value;
f.addEventListener("change",e=>{const n=e.target.name;
if(n==="preset"){const v=e.target.value==="total"?"on":"off";set("publicacao",v);set("comentarios",v)}
if(n==="comentarios"&&e.target.value==="on")set("publicacao","on");
if(n==="publicacao"&&e.target.value==="off")set("comentarios","off");
const p=get("publicacao"),c=get("comentarios");
f.querySelectorAll('input[name="preset"]').forEach(i=>i.checked=p===c&&i.value===(p==="on"?"total":"leitura"))})}</script>`;

function presetOf({ canPublish, canComment }: ConnectionsView) {
  if (canPublish && canComment) return "total";
  return canPublish || canComment ? "" : "leitura";
}

function permissions(view: ConnectionsView) {
  const presets = [
    { value: "total", label: "Acesso total" },
    { value: "leitura", label: "Somente leitura" },
  ];
  const publish = segmented("publicacao", onOff("Ler e publicar"), view.canPublish ? "on" : "off", "Publicações");
  const comment = segmented(
    "comentarios",
    onOff("Ler e responder"),
    view.canComment ? "on" : "off",
    "Comentários e mensagens",
  );
  return `<form id="perm" method="post" action="/conexoes/permissoes">${hidden(view.csrf)}
<div class="preset" hidden>${segmented("preset", presets, presetOf(view), "Atalhos")}</div>
<p class="label">PERMISSÕES</p>
${row("Publicações", publish, "Publicar, agendar, editar e apagar posts, sempre com a sua aprovação. Desligar revoga o acesso na hora; os posts já agendados seguem na fila do Zernio e vão sair.")}
${fixed("Contas e perfis", "contas", "Ver a conta do LinkedIn conectada no Zernio.")}
${fixed("Métricas", "metricas", "Ler os números dos seus posts e seguidores.")}
${row("Comentários e mensagens", comment, "Comentários. No Zernio, também libera mensagens diretas e e-mails. Ligar também liga Publicações.")}
<div class="buttons"><a class="btn" href="/conexoes">Cancelar</a>
<button class="btn primary">Salvar e autorizar</button></div></form>${PRESETS}`;
}

function accountPanel(view: ConnectionsView) {
  const who = view.login ? `<p>Conectado como <strong>${escapeHtml(view.login)}</strong></p>` : "";
  const side = `<div class="icons" aria-hidden="true"><b>Zernio</b><span>⇄</span><b>SI</b></div>
<h1>O que o Social Insight pode fazer</h1><p class="muted">Escolha o acesso à sua conta do Zernio.</p><hr>
${who}<p class="muted">Depois de salvar, você confirma uma vez no Zernio e volta para cá.</p><hr>
<form method="post" action="/conexoes/zernio/desconectar">${hidden(view.csrf)}
<button class="btn">Desconectar tudo</button></form>`;
  return panel(side, permissions(view));
}

function programsPanel({ programs, csrf }: ConnectionsView) {
  const side = `<h2>Programas conectados</h2>
<p class="muted">Remova o acesso de um programa sem desconectar os outros.</p>`;
  const rows = programs.map(
    (p) => `<form class="item" method="post" action="/conexoes/programas/remover">${hidden(csrf)}
<input type="hidden" name="grant" value="${escapeHtml(p.grantId)}">
<span>${escapeHtml(p.name)} (desde ${new Date(p.since * 1000).toISOString().slice(0, 10)})</span>
<button class="btn">Remover</button></form>`,
  );
  return panel(side, rows.join("") || `<p class="muted">Nenhum programa autorizado.</p>`);
}

const field = (label: string, hint: string, name: string, value: string, max: number, wide = false) =>
  `<label${wide ? ' class="wide"' : ""}><span>${label}<br><small>${hint}</small></span>
<input name="${name}" value="${escapeHtml(value)}" maxlength="${max}"></label>`;

function preferencesPanel({ prefs, csrf, saved }: ConnectionsView) {
  const main = `${saved ? '<p class="notice" role="status">Preferências salvas.</p>' : ""}
<form method="post" action="/conexoes/preferencias">${hidden(csrf)}<div class="fields">
${field("Fuso horário", "Ainda sem efeito: métricas em UTC, agendamento em Brasília", "fuso", prefs.fuso, MAX_TIMEZONE_LENGTH)}
${field("Idioma", "Como pt-BR ou en-US", "idioma", prefs.idioma, MAX_LANGUAGE_LENGTH)}
${field("Tom de escrita", "Opcional", "tom_de_escrita", prefs.tomDeEscrita ?? "", MAX_TONE_LENGTH, true)}
</div><p><button class="btn">Salvar preferências</button></p></form>`;
  return panel("<h2>Preferências</h2>", main);
}

export function connectionsPage(view: ConnectionsView, headers = new Headers()): Response {
  const body = `<p class="title">Social Insight</p>${accountPanel(view)}${programsPanel(view)}${preferencesPanel(view)}`;
  return htmlResponse("Conexões", CONNECTIONS_STYLES, body, headers);
}
