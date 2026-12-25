// Ideias: o agente (função 'ideias') traz até 5 propostas por semana; aqui você decide com um clique.
// Aprovar ideia de post → a agência do Instagram transforma no próximo post. Aprovar ideia de negócio → vira tarefa.
// Lê direto do Supabase.
import * as db from './db.js';
import { S, save, del } from './store.js';
import { h, brl, today, localDate, fmtDate } from './util.js';
import { toast } from './ui.js';

const NEGOCIO = { casas: ['Casas em Pipa', 'var(--alug)', 'alugueis'], argila: ['argila lab', 'var(--argila)', 'argila'] };
const QUEM = { agencia: 'A agência do Instagram', claude: 'O Claude', claudio: 'Você' };
export const MOTIVOS = ['Não gostei da ideia', 'Gasto que não quero', 'Dá trabalho para mim', 'Já faço isso', 'Não combina com a marca', 'Não é o momento'];
const ATUALIZA = 30e3;

let D = { ideias: [], status: null, at: 0, erro: '' };
let viewEl = null, carregando = false, gerando = false, salvando = false;
let recusando = null; // id da ideia com os motivos abertos
const naTela = () => location.hash.startsWith('#/ideias');

async function carregar() {
  if (carregando || db.mode !== 'supabase') return;
  carregando = true;
  try {
    const sb = db.client();
    const [l, st] = await Promise.all([
      sb.from('ideias').select('*').order('criado_em', { ascending: false }).limit(200),
      sb.from('app_config').select('value').eq('key', 'ideias_status').maybeSingle(),
    ]);
    if (l.error || st.error) throw l.error || st.error;
    let status = null; try { status = JSON.parse(st.data?.value || 'null'); } catch { /* ilegível */ }
    D = { ideias: l.data || [], status, at: Date.now(), erro: '' };
    contar();
  } catch (e) {
    D.erro = e.message || 'erro';
  } finally {
    carregando = false;
    if (naTela() && viewEl) desenhar(viewEl);
  }
}

export function render(el) {
  viewEl = el;
  if (db.mode !== 'supabase') { el.innerHTML = '<div class="view-head"><h1>Ideias</h1></div><p class="empty">As ideias só aparecem com o Supabase configurado.</p>'; return; }
  desenhar(el);
  if (!D.at || Date.now() - D.at > ATUALIZA) carregar();
}

// ---------- tela ----------
function desenhar(el) {
  const y = window.scrollY, por = s => D.ideias.filter(i => i.status === s);
  const novas = por('nova').reverse(), andando = por('aprovada').filter(i => !i.resultado), guardadas = por('guardada');
  const fim = D.ideias.filter(i => i.status === 'recusada' || i.resultado);
  el.innerHTML = `
  <div class="view-head">
    <h1>Ideias</h1>
    <button class="btn" id="idGerar" ${gerando || db.leitura ? 'disabled' : ''} title="Além da rodada automática de segunda. Usa cerca de US$ 0,25 de IA.">${gerando ? 'Pensando… leva até 2 minutos' : 'Pedir ideias agora'}</button>
  </div>
  ${D.erro ? `<p class="banner warn">Não foi possível ler as ideias: ${h(D.erro)}.</p>` : ''}
  ${D.status && !D.status.ok ? `<p class="banner warn">A última rodada (${quando(D.status.em)}) não deu certo. Peça de novo no botão acima.</p>` : ''}
  ${!D.at && !D.erro ? '<p class="muted small">Carregando…</p>' : `
  <section class="block">
    <h2>Esperando sua decisão <span class="count">${novas.length}</span></h2>
    ${novas.length ? `<div class="id-lista">${novas.map(cartao).join('')}</div>`
      : '<p class="empty">Nada para decidir agora. As próximas ideias chegam na segunda de manhã, com aviso no celular.</p>'}
    ${D.status?.faltou?.length ? `<p class="muted small">Na última rodada faltaram alguns dados: ${h(D.status.faltou.join(', '))}.</p>` : ''}
  </section>
  ${andando.length ? `<section class="block"><h2>Aprovadas <span class="count">${andando.length}</span></h2><ul class="id-and">${andando.map(aprovada).join('')}</ul></section>` : ''}
  ${guardadas.length ? `<details class="id-mais"><summary>Guardadas para depois (${guardadas.length})</summary><div class="id-lista">${guardadas.map(cartao).join('')}</div></details>` : ''}
  ${fim.length ? `<details class="id-mais"><summary>Histórico (${fim.length})</summary><ul class="id-and">${fim.map(passada).join('')}</ul></details>` : ''}`}`;
  window.scrollTo(0, y);
  ligar(el);
}

const etiquetas = i => `<div class="id-top"><span class="tag" style="--c:${NEGOCIO[i.negocio][1]}">${NEGOCIO[i.negocio][0]}</span><span class="wp-tipo">${i.tipo === 'post' ? 'Post' : 'Negócio'}</span></div>`;

function cartao(i) {
  const custo = +i.custo > 0 ? brl(i.custo) : 'Nada';
  const datas = [i.nao_antes && `a partir de ${fmtDate(i.nao_antes)}`, i.nao_depois && `até ${fmtDate(i.nao_depois)}`].filter(Boolean).join(', ');
  return `<article class="id-card" data-id="${h(i.id)}" style="--c:${NEGOCIO[i.negocio][1]}">
    ${etiquetas(i)}
    <h3>${h(i.titulo)}</h3>
    <p>${h(i.resumo)}</p>
    <p><b>Por que agora:</b> ${h(i.motivo)}</p>
    ${i.conferir?.length ? `<p class="id-conf">Confira antes de decidir: não achei nos seus dados o número ${h(i.conferir.join(', '))}.</p>` : ''}
    <p><b>O que deve melhorar:</b> ${h(i.ganho)}</p>
    <dl>
      <div><dt>Custo</dt><dd>${custo}${+i.custo > 0 && i.custo_detalhe ? `<small>${h(i.custo_detalhe)}</small>` : ''}</dd></div>
      <div><dt>Quem faz</dt><dd>${QUEM[i.quem] || h(i.quem)}</dd></div>
      <div><dt>Seu trabalho</dt><dd>${h(i.trabalho || 'Nenhum')}</dd></div>
    </dl>
    ${i.passos?.length || i.orientacao ? `<details><summary>${i.tipo === 'post' ? 'Ver como fica o post' : 'Ver os passos'}</summary>
      ${i.passos?.length ? `<ol>${i.passos.map(p => `<li>${h(p)}</li>`).join('')}</ol>` : ''}
      ${datas ? `<p class="muted small">Sai ${h(datas)}.</p>` : ''}
      ${i.orientacao ? `<p class="muted small"><b>O que a agência recebe:</b> ${h(i.orientacao)}</p>` : ''}</details>` : ''}
    ${recusando === i.id ? `<div class="id-motivos"><p><b>Por quê?</b> Um toque e eu aprendo para as próximas.</p>
        ${MOTIVOS.map(m => `<button class="chip" data-motivo="${h(m)}">${h(m)}</button>`).join('')}
        <button class="chip" data-motivo="">Sem motivo</button> <button class="link-btn" data-voltar>Voltar</button></div>`
      : `<div class="id-acoes">
        <button class="btn primary" data-aprovar>Aprovar</button>
        ${i.status === 'nova' ? '<button class="btn" data-guardar>Agora não</button>' : ''}
        <button class="btn" data-recusar>Recusar</button>
      </div>`}
  </article>`;
}

function aprovada(i) {
  const t = S.tasks.find(x => x.id === i.task_id);
  const venceu = i.tipo === 'post' && !i.usada_em && i.nao_depois && i.nao_depois < today();
  const sit = i.tipo === 'post'
    ? (i.usada_em ? `Publicado em ${fmtDate(localDate(i.usada_em))}${i.link ? ` · <a href="${h(i.link)}" target="_blank" rel="noopener">ver no Instagram</a>` : ''}`
      : i.barrada ? `A agência não conseguiu fazer este post: ${h(i.barrada)}` : venceu ? 'A data passou e o post não saiu.' : 'Na fila da agência: entra em um dos próximos posts das 18h.')
    : t ? (t.feito ? 'Tarefa concluída.' : 'Virou tarefa na aba Tarefas.') : 'Aprovada.';
  const pronta = i.tipo === 'post' ? !!i.usada_em : true;
  return `<li data-id="${h(i.id)}" style="--c:${NEGOCIO[i.negocio][1]}">
    <div class="id-quem">${etiquetas(i)}<b>${h(i.titulo)}</b><small>${sit}</small></div>
    <div class="id-acoes">
      ${i.tipo === 'negocio' && i.quem === 'claude' && !t?.feito ? '<button class="btn sm" data-copiar>Copiar pedido para o Claude</button>' : ''}
      ${pronta ? '<button class="btn sm" data-res="funcionou">Funcionou</button><button class="btn sm" data-res="nao_funcionou">Não funcionou</button>' : ''}
      ${i.usada_em || t?.feito ? '' : '<button class="link-btn" data-desfazer>Desfazer</button>'}
    </div>
  </li>`;
}

function passada(i) {
  const sit = i.status === 'recusada' ? `Recusada${i.motivo_recusa ? ': ' + h(i.motivo_recusa.toLowerCase()) : ''}` : i.resultado === 'funcionou' ? 'Funcionou' : 'Não funcionou';
  return `<li data-id="${h(i.id)}" style="--c:${NEGOCIO[i.negocio][1]}"><div class="id-quem">${etiquetas(i)}<b>${h(i.titulo)}</b><small>${sit}</small></div>
    ${i.status === 'recusada' ? '<div class="id-acoes"><button class="link-btn" data-desfazer>Desfazer</button></div>' : ''}</li>`;
}

// ---------- decisões ----------
function ligar(el) {
  el.querySelector('#idGerar').onclick = gerar;
  el.querySelectorAll('[data-id]').forEach(c => {
    const i = D.ideias.find(x => x.id === c.dataset.id);
    const ao = (sel, fn) => c.querySelectorAll(sel).forEach(b => b.onclick = () => fn(b));
    ao('[data-aprovar]', () => aprovar(i));
    ao('[data-guardar]', () => mudar(i, { status: 'guardada', decidido_em: agora() }, 'Guardada para depois'));
    ao('[data-recusar]', () => { recusando = i.id; desenhar(el); });
    ao('[data-voltar]', () => { recusando = null; desenhar(el); });
    ao('[data-motivo]', b => mudar(i, { status: 'recusada', motivo_recusa: b.dataset.motivo || null, decidido_em: agora() }, 'Recusada. Não trago essa de novo.'));
    ao('[data-res]', b => mudar(i, { resultado: b.dataset.res }, 'Anotado. As próximas ideias levam isso em conta.'));
    ao('[data-desfazer]', () => desfazer(i));
    ao('[data-copiar]', async () => {
      try { await navigator.clipboard.writeText(pedido(i)); toast('Copiado. Cole na conversa com o Claude.'); } catch { toast('Não consegui copiar neste aparelho'); }
    });
  });
}
const agora = () => new Date().toISOString();
const pedido = i => [`Faça esta ideia que eu aprovei no Hub (${NEGOCIO[i.negocio][0]}): ${i.titulo}`, i.resumo, ...(i.passos || []).map((p, n) => `${n + 1}. ${p}`)].join('\n');

// Só muda se a ideia ainda estiver como nesta tela: outro aparelho pode ter decidido antes
async function gravar(i, campos) {
  const { data, error } = await db.client().from('ideias').update(campos).eq('id', i.id).eq('status', i.status).select().maybeSingle();
  if (error) throw error;
  if (!data) { D.at = 0; carregar(); throw new Error('esta ideia já foi decidida em outro aparelho'); }
  Object.assign(i, campos);
}
async function comTrava(fn) {
  if (salvando) return;
  if (db.leitura) return toast('Sem conexão: decida quando a internet voltar');
  salvando = true;
  try { await fn(); } catch (e) { toast('Não foi possível salvar: ' + e.message, 5000); } finally { salvando = false; recusando = null; contar(); if (naTela() && viewEl) desenhar(viewEl); }
}
const mudar = (i, campos, msg) => comTrava(async () => { await gravar(i, campos); toast(msg); });

const aprovar = i => comTrava(async () => {
  await gravar(i, { status: 'aprovada', motivo_recusa: null, decidido_em: agora() });
  if (i.tipo === 'post') return toast('Aprovada. A agência usa em um dos próximos posts.');
  const notas = [i.resumo, ...(i.passos || []).map((p, n) => `${n + 1}. ${p}`), `Quem faz: ${QUEM[i.quem]}`].join('\n');
  const t = await save('tasks', { titulo: i.titulo, area: NEGOCIO[i.negocio][2], prazo: null, prioridade: 2, notas });
  await gravar(i, { task_id: t.id });
  toast('Aprovada. Virou tarefa na aba Tarefas.');
});
const desfazer = i => comTrava(async () => {
  const t = S.tasks.find(x => x.id === i.task_id && !x.feito);
  await gravar(i, { status: 'nova', motivo_recusa: null, decidido_em: null, barrada: null, task_id: null });
  if (t) await del('tasks', t.id);
  toast('Voltou para decidir');
});

async function gerar() {
  if (gerando) return;
  gerando = true; if (viewEl) desenhar(viewEl);
  try {
    const { data, error } = await db.client().functions.invoke('ideias', { body: { acao: 'gerar' } });
    if (error) throw new Error(await erroDe(error));
    toast(data.motivo === 'cedo' ? 'A última rodada foi há menos de um dia. Tente amanhã.'
      : data.motivo === 'esperando' ? 'Decida as ideias que já estão aqui para receber novas.'
      : data.novas ? `${data.novas} ${data.novas === 1 ? 'ideia nova' : 'ideias novas'}` : 'Nenhuma ideia boa o bastante desta vez', 5000);
  } catch (e) {
    toast('Não foi possível pedir ideias: ' + e.message, 6000);
  } finally {
    gerando = false; D.at = 0;
    await carregar();
  }
}

// ---------- selo do menu e aviso na tela Hoje ----------
let seloEm = 0, total = 0;
const contar = () => { total = D.ideias.filter(i => i.status === 'nova').length; pintar(); };
export async function selo() {
  pintar();
  if (db.mode !== 'supabase' || db.leitura || Date.now() - seloEm < 60e3) return;
  seloEm = Date.now();
  const { count, error } = await db.client().from('ideias').select('id', { count: 'exact', head: true }).eq('status', 'nova');
  if (!error) { total = count || 0; pintar(); }
}
function pintar() {
  for (const a of document.querySelectorAll('a[data-route="ideias"]')) {
    let s = a.querySelector('.selo');
    if (!s) { s = document.createElement('span'); s.className = 'selo'; s.setAttribute('aria-label', 'ideias esperando decisão'); a.append(s); }
    s.textContent = total || '';
    s.hidden = !total;
  }
  const av = document.querySelector('#ideiasAviso');
  if (av) { av.hidden = !total; av.textContent = total === 1 ? '1 ideia esperando sua decisão' : `${total} ideias esperando sua decisão`; }
}

async function erroDe(e) { try { return (await e.context.json()).error || e.message; } catch { return e?.message || 'erro'; } }
const quando = ts => { const d = localDate(ts); return d === today() ? 'hoje' : fmtDate(d); };
