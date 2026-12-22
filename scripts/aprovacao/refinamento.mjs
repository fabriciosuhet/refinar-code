// Leitura do refinamento em Markdown e geração do arquivo único de tasks aprovadas.

const linhasDe = (texto) => texto.replace(/^\uFEFF/, '').split(/\r?\n/);

// Divide por um prefixo de título, ignorando o que estiver dentro de blocos de código.
function dividir(linhas, prefixo) {
  const partes = [{ titulo: null, linhas: [] }];
  let emCodigo = false;
  for (const linha of linhas) {
    if (/^\s*```/.test(linha)) emCodigo = !emCodigo;
    if (!emCodigo && linha.startsWith(prefixo)) partes.push({ titulo: linha.slice(prefixo.length).trim(), linhas: [] });
    else partes.at(-1).linhas.push(linha);
  }
  return partes.map((p) => ({ titulo: p.titulo, corpo: p.linhas.join('\n').trim() }));
}

const campo = (texto, nome) => texto.match(new RegExp(`^- \\*\\*${nome}:\\*\\* *(.*)$`, 'm'))?.[1].trim() ?? '';
const semNumero = (titulo) => titulo.replace(/^\d+\.\s*/, '');

function partes(texto) {
  const [cabecalho, ...secoes] = dividir(linhasDe(texto), '## ');
  const achar = (regex) => secoes.find((s) => regex.test(semNumero(s.titulo)));
  return { cabecalho: cabecalho.corpo, secoes, achar };
}

export function lerRefinamento(texto) {
  const { cabecalho, secoes, achar } = partes(texto);
  const secaoTasks = achar(/^Tasks/i);
  const secaoDecisoes = achar(/^Decisões/i);

  const tasks = dividir(linhasDe(secaoTasks?.corpo ?? ''), '### ')
    .map((p) => ({ ...p, partes: p.titulo?.match(/^(TASK-\d+):\s*(.*)$/) }))
    .filter((p) => p.partes)
    .map((p) => ({ id: p.partes[1], titulo: p.partes[2], repositorio: campo(p.corpo, 'Repositório').replaceAll('`', ''), camada: campo(p.corpo, 'Camada'), dependeDe: campo(p.corpo, 'Depende de'), corpo: p.corpo }));

  const decisoes = linhasDe(secaoDecisoes?.corpo ?? '')
    .filter((l) => /^\|\s*D\d+\s*\|/.test(l))
    .map((l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim()))
    .map(([id, pergunta, proposta, alternativa]) => ({ id, pergunta, proposta, alternativa: alternativa ?? '' }));

  return {
    titulo: cabecalho.match(/^# (.*)$/m)?.[1] ?? 'Refinamento',
    versao: Number.parseInt(campo(cabecalho, 'Versão'), 10),
    status: campo(cabecalho, 'Status'),
    prioridade: campo(cabecalho, 'Prioridade'),
    repositorios: [...campo(cabecalho, 'Repositórios').matchAll(/`([\w-]+)`/g)].map((m) => m[1]),
    introTasks: dividir(linhasDe(secaoTasks?.corpo ?? ''), '### ')[0].corpo,
    premissas: dividir(linhasDe(secaoDecisoes?.corpo ?? ''), '### ').slice(1).map((p) => `### ${p.titulo}\n\n${p.corpo}`).join('\n\n'),
    decisoes,
    tasks,
    contexto: secoes.filter((s) => s !== secaoTasks && s !== secaoDecisoes).map((s) => ({ titulo: semNumero(s.titulo), corpo: s.corpo })),
  };
}

export const definirStatus = (texto, status) => texto.replace(/^- \*\*Status:\*\* .*$/m, () => `- **Status:** ${status}`);

// Transforma os critérios de aceite em caixas de seleção.
function comCaixas(corpo) {
  let noCriterio = false;
  return linhasDe(corpo)
    .map((linha) => {
      const criterio = linha.match(/^- \*\*Critérios de aceite:\*\*\s*(.*)$/);
      if (criterio) {
        noCriterio = true;
        return criterio[1] ? `- **Critérios de aceite:**\n  - [ ] ${criterio[1]}` : linha;
      }
      if (/^- /.test(linha)) noCriterio = false;
      return noCriterio ? linha.replace(/^ {2}- (?!\[)/, '  - [ ] ') : linha;
    })
    .join('\n');
}

export function gerarTasksAprovadas(texto, { data, origem }) {
  const doc = lerRefinamento(texto);
  const { cabecalho, achar } = partes(texto);
  const secao = (titulo, corpo) => (corpo ? `## ${titulo}\n\n${corpo}\n` : null);
  const copiar = (regex) => {
    const s = achar(regex);
    return s ? secao(semNumero(s.titulo), s.corpo) : null;
  };

  const info = ['Prioridade', 'Origem', 'Repositórios', 'Base analisada']
    .map((nome) => [nome, campo(cabecalho, nome)])
    .filter(([, valor]) => valor)
    .map(([nome, valor]) => `- **${nome}:** ${valor}`);

  const decisoes = doc.decisoes.length
    ? ['| # | Pergunta | Decisão aprovada |', '|---|---|---|', ...doc.decisoes.map((d) => `| ${d.id} | ${d.pergunta} | ${d.proposta} |`)].join('\n')
    : '';

  return [
    `# ${doc.titulo.replace(/\s*\(refinamento técnico\)\s*$/i, '')} (tasks aprovadas)\n`,
    [`- **Status:** aprovado em ${data}`, `- **Versão aprovada:** ${doc.versao}`, `- **Refinamento:** \`${origem}\``, ...info].join('\n') + '\n',
    secao('Progresso', doc.tasks.map((t) => `- [ ] **${t.id}** (${[t.repositorio, t.camada].filter(Boolean).join(', ')}) ${t.titulo}. Depende de: ${t.dependeDe}`).join('\n')),
    copiar(/^O que foi pedido/i),
    secao('Decisões aprovadas', [decisoes, doc.premissas].filter(Boolean).join('\n\n')),
    copiar(/^O que a análise/i),
    copiar(/^Ordem de execução/i),
    `## Tasks\n${doc.introTasks ? `\n${doc.introTasks}\n` : ''}`,
    ...doc.tasks.map((t) => `### ${t.id}: ${t.titulo}\n\n${comCaixas(t.corpo)}\n`),
    copiar(/^Cobertura/i),
    copiar(/^Fora do escopo/i),
  ]
    .filter(Boolean)
    .join('\n');
}

// Mensagens do Teams com um bloco por task, copiável pelo botão do bloco. O conteúdo é o mesmo do .md.
// Agrupa por camada e divide quando passa do limite, porque o Teams restringe o tamanho da mensagem.
export function gerarMensagensDeTasks(texto, limite = 7000) {
  const doc = lerRefinamento(texto);
  const mensagens = [];
  for (const task of doc.tasks) {
    const bloco = `### ${task.id}: ${task.titulo}\n\n${task.corpo}`;
    const atual = mensagens.at(-1);
    if (atual?.camada === task.camada && atual.tamanho + bloco.length <= limite) {
      atual.blocos.push(bloco);
      atual.tamanho += bloco.length;
    } else {
      mensagens.push({ camada: task.camada, blocos: [bloco], tamanho: bloco.length });
    }
  }
  const cerca = '````'; // quatro crases: o conteúdo pode ter blocos de três
  return mensagens
    .map((m, i) =>
      [
        `===== MENSAGEM ${i + 1} DE ${mensagens.length} =====`,
        `${doc.titulo.split(':')[0]}, versão ${doc.versao}: tasks de ${m.camada}`,
        ...m.blocos.map((b) => `${cerca}\n${b}\n${cerca}`),
      ].join('\n\n'),
    )
    .join('\n\n') + '\n';
}

// Confere se o refinamento está no formato que a página e os geradores leem. Devolve a lista de problemas.
export function validarRefinamento(texto) {
  const doc = lerRefinamento(texto);
  const { achar } = partes(texto);
  const problemas = [];
  if (!(doc.versao >= 1)) problemas.push('Cabeçalho sem "- **Versão:** N".');
  if (!doc.status) problemas.push('Cabeçalho sem "- **Status:** aguardando aprovação".');
  if (!doc.repositorios.length) problemas.push('Cabeçalho sem "- **Repositórios:**" com os nomes entre crases.');
  if (!achar(/^O que foi pedido/i)) problemas.push('Falta a seção "O que foi pedido".');
  if (!achar(/^Decisões/i)) problemas.push('Falta a seção "Decisões que o revisor precisa confirmar".');
  if (!doc.tasks.length) problemas.push('Nenhuma task no formato "### TASK-01: título" dentro da seção "Tasks".');
  for (const d of doc.decisoes) if (!d.pergunta || !d.proposta) problemas.push(`${d.id}: a linha da tabela precisa de pergunta e proposta.`);

  const vistas = new Set();
  for (const t of doc.tasks) {
    if (vistas.has(t.id)) problemas.push(`${t.id}: número repetido.`);
    if (!t.repositorio) problemas.push(`${t.id}: falta "- **Repositório:**".`);
    else if (!doc.repositorios.includes(t.repositorio)) problemas.push(`${t.id}: o repositório "${t.repositorio}" não está na lista do cabeçalho.`);
    if (!['SQL', '.NET', 'Front', 'Testes'].includes(t.camada)) problemas.push(`${t.id}: camada "${t.camada}" deve ser SQL, .NET, Front ou Testes.`);
    if (!t.dependeDe) problemas.push(`${t.id}: falta "- **Depende de:**" (use "Nenhuma" se não houver).`);
    for (const dep of t.dependeDe.match(/TASK-\d+/g) ?? []) if (!vistas.has(dep)) problemas.push(`${t.id}: depende de ${dep}, que não vem antes dela.`);
    for (const nome of ['O que fazer', 'Onde mexer', 'Critérios de aceite']) if (!t.corpo.includes(`- **${nome}:**`)) problemas.push(`${t.id}: falta "- **${nome}:**".`);
    vistas.add(t.id);
  }
  return problemas;
}
