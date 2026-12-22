// Valida um refinamento, gera os blocos de tasks, liga a página de aprovação e a abre no navegador.
// Uso: node scripts/aprovacao/publicar.mjs <id> [--sem-abrir]
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lerRefinamento, validarRefinamento, gerarMensagensDeTasks } from './refinamento.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(process.env.SPEC_ROOT ?? path.join(AQUI, '..', '..'));
const PORTA = Number(process.env.PORT ?? 4870);
const BASE = `http://localhost:${PORTA}`;

function sair(mensagem) {
  console.error(mensagem);
  process.exit(1);
}

const id = path.basename(process.argv[2] ?? '').replace(/\.(md|html?)$/i, '');
if (!/^[\w-]+$/.test(id)) sair('Informe o id do refinamento, só com letras sem acento, números, hífen e sublinhado. Ex.: REQ-2026-042-cupom-desconto-pedido');

const arquivo = (ext) => path.join(RAIZ, 'specs', 'refinadas', id + ext);
if (!fs.existsSync(arquivo('.md'))) sair(`Não encontrei specs/refinadas/${id}.md.`);

const texto = fs.readFileSync(arquivo('.md'), 'utf8');
const doc = lerRefinamento(texto);
const problemas = validarRefinamento(texto);
try {
  JSON.parse(fs.readFileSync(arquivo('.card.json'), 'utf8'));
} catch (e) {
  problemas.push(`${id}.card.json ausente ou inválido: ${e.message}`);
}
const mensagem = fs.existsSync(arquivo('.mensagem-teams.txt')) ? fs.readFileSync(arquivo('.mensagem-teams.txt'), 'utf8') : '';
if (!mensagem) problemas.push(`${id}.mensagem-teams.txt ausente.`);
else for (const t of doc.tasks) if (!mensagem.includes(`${t.id} [${t.repositorio}]`)) problemas.push(`${id}.mensagem-teams.txt: falta a linha "${t.id} [${t.repositorio}] ...".`);

if (problemas.length) sair(`O refinamento precisa de correção:\n${problemas.map((p) => `- ${p}`).join('\n')}`);
fs.writeFileSync(arquivo('.tasks-teams.txt'), gerarMensagensDeTasks(texto));

async function consultar() {
  try {
    const r = await fetch(`${BASE}/api/info`, { signal: AbortSignal.timeout(1500) });
    return r.ok ? await r.json() : { app: 'outro' };
  } catch (e) {
    return e.cause?.code === 'ECONNREFUSED' ? null : { app: 'outro' };
  }
}

let info = await consultar();
if (!info) {
  // Continua ligado depois que este script e o Claude terminam.
  spawn(process.execPath, [path.join(AQUI, 'server.mjs')], { cwd: RAIZ, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  for (let i = 0; i < 20 && !info; i++) {
    await new Promise((r) => setTimeout(r, 250));
    info = await consultar();
  }
}
if (info?.app !== 'aprovacao-refinamentos' || path.resolve(info.raiz).toLowerCase() !== RAIZ.toLowerCase()) {
  sair(`Os arquivos estão prontos, mas a página não abriu: a porta ${PORTA} está em uso por outro programa ou por uma versão antiga da página. Feche-o e rode de novo.`);
}

const url = `${BASE}/${id}`;
if (!process.argv.includes('--sem-abrir') && !process.env.SEM_ABRIR) {
  const [comando, args] = { win32: ['cmd', ['/c', 'start', '', url]], darwin: ['open', [url]] }[process.platform] ?? ['xdg-open', [url]];
  spawn(comando, args, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
}
console.log(`Pronto: versão ${doc.versao}, ${doc.tasks.length} tasks, ${doc.decisoes.length} decisões.\nPágina de aprovação: ${url}`);
