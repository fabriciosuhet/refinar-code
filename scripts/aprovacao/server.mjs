// Página local de aprovação dos refinamentos. Sem dependências: node scripts/aprovacao/server.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lerRefinamento, gerarTasksAprovadas, gerarMensagensDeTasks, validarRefinamento, definirStatus } from './refinamento.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(process.env.SPEC_ROOT ?? path.join(AQUI, '..', '..'));
const REPOS = path.resolve(process.env.REPOS_DIR ?? path.join(RAIZ, '..'));
const PORTA = Number(process.env.PORT ?? 4870);
const LIMITE_MS = 30 * 60 * 1000;

const REFINADAS = path.join(RAIZ, 'specs', 'refinadas');
const APROVADAS = path.join(RAIZ, 'specs', 'aprovadas');
const HISTORICO = path.join(RAIZ, 'specs', 'historico');
const EXTENSOES = ['.md', '.card.json', '.mensagem-teams.txt']; // editados pelo Claude
const TASKS_TEAMS = '.tasks-teams.txt'; // gerado a partir do .md

// Rodadas de ajuste em andamento ou com erro, por id. Some ao reiniciar o servidor.
const rodadas = new Map();

class ErroHttp extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

const relativo = (arquivo) => path.relative(RAIZ, arquivo).replaceAll('\\', '/');
const listarIds = () =>
  fs.existsSync(REFINADAS)
    ? fs.readdirSync(REFINADAS).filter((n) => /^[\w-]+\.md$/.test(n)).map((n) => n.slice(0, -3)).sort()
    : [];

function carregar(id) {
  if (!listarIds().includes(id)) throw new ErroHttp(404, 'Refinamento não encontrado.');
  const arquivo = path.join(REFINADAS, `${id}.md`);
  const texto = fs.readFileSync(arquivo, 'utf8');
  return { arquivo, texto, ...lerRefinamento(texto) };
}

function resumo(id) {
  const { arquivo, texto, ...dados } = carregar(id);
  const tasks = path.join(APROVADAS, `${id}.tasks.md`);
  const rodada = rodadas.get(id);
  return {
    id,
    ...dados,
    aprovado: dados.status.startsWith('aprovado'),
    arquivoTasks: fs.existsSync(tasks) ? relativo(tasks) : null,
    rodada: rodada ? { estado: rodada.estado, erro: rodada.erro, inicio: rodada.inicio } : null,
  };
}

function exigirPendente(id, versao) {
  const doc = carregar(id);
  if (rodadas.get(id)?.estado === 'processando') throw new ErroHttp(409, 'Há um ajuste em andamento.');
  if (doc.status.startsWith('aprovado')) throw new ErroHttp(409, 'Este refinamento já foi aprovado.');
  if (doc.versao !== versao) throw new ErroHttp(409, `A versão atual é a ${doc.versao}. Recarregue a página.`);
  return doc;
}

function aprovar(id, versao) {
  const doc = exigirPendente(id, versao);
  if (!doc.tasks.length) throw new ErroHttp(422, 'Nenhuma task encontrada no refinamento.');
  const data = new Date().toLocaleDateString('pt-BR');
  const destino = path.join(APROVADAS, `${id}.tasks.md`);
  fs.mkdirSync(APROVADAS, { recursive: true });
  fs.writeFileSync(destino, gerarTasksAprovadas(doc.texto, { data, origem: relativo(doc.arquivo) }));
  fs.writeFileSync(doc.arquivo, definirStatus(doc.texto, `aprovado em ${data}`));
  rodadas.delete(id);
  return { arquivoTasks: relativo(destino) };
}

function validarAjustes(ajustes, doc) {
  if (!Array.isArray(ajustes) || !ajustes.length || ajustes.length > 50) throw new ErroHttp(400, 'Informe de 1 a 50 ajustes.');
  const alvos = { task: doc.tasks.map((t) => t.id), decisao: doc.decisoes.map((d) => d.id) };
  return ajustes.map(({ tipo, alvo, texto } = {}) => {
    if (typeof texto !== 'string' || !texto.trim() || texto.length > 4000) throw new ErroHttp(400, 'Descreva cada ajuste em até 4000 caracteres.');
    const limpo = texto.trim();
    if (tipo === 'nova-task') return { titulo: 'Adicionar uma task', texto: limpo };
    if (tipo === 'geral') return { titulo: 'Ajuste geral', texto: limpo };
    if (!alvos[tipo]?.includes(alvo)) throw new ErroHttp(400, 'Task ou decisão desconhecida.');
    return { titulo: tipo === 'task' ? `Ajustar a ${alvo}` : `Mudar a decisão ${alvo}`, texto: limpo };
  });
}

function montarPrompt(id, doc, feedback) {
  const nova = doc.versao + 1;
  return `Siga o CLAUDE.md deste projeto e refaça o refinamento técnico ${id} com base no feedback do revisor.

Leia antes: specs/refinadas/${id}.md, o HTML de origem citado nele e ${relativo(feedback)}.
Inspecione o código dos repositórios citados pelo feedback. Eles são somente leitura.

Atualize, em specs/refinadas/, os arquivos ${EXTENSOES.map((e) => id + e).join(', ')}:
- Versão: ${nova}. Status: aguardando aprovação.
- Aplique cada item do feedback e ajuste dependências, ordem de execução e cobertura.
- Se um item for inviável ou contradisser o código, explique isso no documento em vez de ignorá-lo.
- Preserve os títulos das seções, a tabela de decisões (| D1 | ...) e o formato "### TASK-NN: título", pois a página de aprovação depende deles. Não renumere as tasks existentes sem necessidade.
- Toda task tem "- **Repositório:** \`nome\`" antes da camada, com o nome real do repositório. Se uma alteração envolver mais de um, separe em uma task por repositório.
- Crie ou substitua, logo após o cabeçalho, a seção "## Mudanças na versão ${nova}", com uma linha por item do feedback.
- No card e na mensagem do Teams, atualize o conteúdo e o número da versão. Na mensagem, mantenha as tasks dentro do bloco de código, no formato definido no CLAUDE.md.

Não altere nenhum outro arquivo.`;
}

function pedirAjustes(id, versao, entrada) {
  const doc = exigirPendente(id, versao);
  const ajustes = validarAjustes(entrada, doc);

  fs.mkdirSync(HISTORICO, { recursive: true });
  const base = path.join(HISTORICO, `${id}.v${versao}`);
  for (const ext of EXTENSOES) {
    const origem = path.join(REFINADAS, id + ext);
    if (fs.existsSync(origem)) fs.copyFileSync(origem, base + ext);
  }
  const feedback = `${base}.feedback.md`;
  fs.writeFileSync(
    feedback,
    `# Feedback do revisor: ${id}, versão ${versao}\n\n- **Data:** ${new Date().toLocaleString('pt-BR')}\n\n` +
      ajustes.map((a, i) => `## ${i + 1}. ${a.titulo}\n\n${a.texto}\n`).join('\n'),
  );

  const rodada = { estado: 'processando', erro: null, inicio: Date.now() };
  rodadas.set(id, rodada);
  executarClaude(id, doc, feedback, base, rodada);
  return { feedback: relativo(feedback) };
}

function executarClaude(id, doc, feedback, base, rodada) {
  const repos = doc.repositorios.map((r) => path.join(REPOS, r)).filter((r) => fs.existsSync(r));
  // Sem Bash, e com escrita liberada só em specs/refinadas.
  const args = [
    '-p', '--permission-mode', 'default', '--strict-mcp-config',
    '--tools', 'Read,Glob,Grep,Edit,Write',
    '--allowedTools', 'Read,Glob,Grep,Edit(specs/refinadas/**)',
    ...(repos.length ? ['--add-dir', ...repos] : []),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const log = fs.createWriteStream(`${base}.log`);
  const processo = spawn(process.env.CLAUDE_CMD ?? 'claude', args, { cwd: RAIZ, env, windowsHide: true });
  let encerrado = false;
  const relogio = setTimeout(() => processo.kill(), LIMITE_MS);

  const finalizar = (motivo) => {
    if (encerrado) return;
    encerrado = true;
    clearTimeout(relogio);
    log.end();
    let erro = motivo;
    if (!erro) {
      try {
        const novo = carregar(id);
        const problemas = validarRefinamento(novo.texto);
        if (novo.versao !== doc.versao + 1) erro = `O Claude terminou sem gerar a versão ${doc.versao + 1}.`;
        else if (problemas.length) erro = `A nova versão saiu fora do formato: ${problemas.slice(0, 3).join(' ')}`;
        else {
          JSON.parse(fs.readFileSync(path.join(REFINADAS, `${id}.card.json`), 'utf8'));
          fs.writeFileSync(path.join(REFINADAS, id + TASKS_TEAMS), gerarMensagensDeTasks(novo.texto));
        }
      } catch (e) {
        erro = `Resultado inválido: ${e.message}`;
      }
    }
    if (!erro) return rodadas.delete(id);
    for (const ext of EXTENSOES) if (fs.existsSync(base + ext)) fs.copyFileSync(base + ext, path.join(REFINADAS, id + ext));
    rodada.estado = 'erro';
    rodada.erro = `${erro} A versão ${doc.versao} foi mantida. Detalhes em ${relativo(base)}.log`;
  };

  processo.stdout.pipe(log, { end: false });
  processo.stderr.pipe(log, { end: false });
  processo.stdin.on('error', () => {});
  processo.on('error', (e) => finalizar(`Não foi possível iniciar o Claude (${e.message}).`));
  processo.on('close', (codigo) => finalizar(codigo === 0 ? null : `O Claude encerrou com código ${codigo}.`));
  processo.stdin.end(montarPrompt(id, doc, feedback));
}

async function lerJson(req) {
  let corpo = '';
  req.setEncoding('utf8');
  for await (const parte of req) {
    corpo += parte;
    if (corpo.length > 300_000) throw new ErroHttp(413, 'Conteúdo muito grande.');
  }
  try {
    return JSON.parse(corpo) ?? {};
  } catch {
    throw new ErroHttp(400, 'JSON inválido.');
  }
}

async function rotear(req, res) {
  // Outros sites abertos no navegador não podem acionar os botões.
  const hosts = [`localhost:${PORTA}`, `127.0.0.1:${PORTA}`];
  if (!hosts.includes(req.headers.host)) throw new ErroHttp(403, 'Host não permitido.');
  if (req.method === 'POST' && !hosts.some((h) => req.headers.origin === `http://${h}`)) throw new ErroHttp(403, 'Origem não permitida.');

  const { pathname } = new URL(req.url, 'http://localhost');
  const json = (dados) => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(dados));
  };

  if (req.method === 'GET' && pathname === '/api/info') return json({ app: 'aprovacao-refinamentos', raiz: RAIZ });
  if (req.method === 'GET' && pathname === '/api/refinamentos') return json(listarIds().map(resumo).map(({ id, titulo, versao, status }) => ({ id, titulo, versao, status })));
  const rota = pathname.match(/^\/api\/refinamentos\/([\w-]+)(?:\/(aprovar|ajustar))?$/);
  if (rota) {
    const [, id, acao] = rota;
    if (req.method === 'GET' && !acao) return json(resumo(id));
    if (req.method === 'POST' && acao) {
      const corpo = await lerJson(req);
      return json(acao === 'aprovar' ? aprovar(id, corpo.versao) : pedirAjustes(id, corpo.versao, corpo.ajustes));
    }
  }
  if (req.method === 'GET' && /^\/[\w-]*$/.test(pathname)) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
    });
    return res.end(fs.readFileSync(path.join(AQUI, 'pagina.html')));
  }
  throw new ErroHttp(404, 'Não encontrado.');
}

http
  .createServer((req, res) =>
    rotear(req, res).catch((e) => {
      if (!e.status) console.error(e);
      res.writeHead(e.status ?? 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ erro: e.status ? e.message : 'Erro interno. Veja o terminal do servidor.' }));
    }),
  )
  .listen(PORTA, '127.0.0.1', () => {
    console.log(`Aprovação de refinamentos: http://localhost:${PORTA}`);
    for (const id of listarIds()) console.log(`  http://localhost:${PORTA}/${id}`);
  });
