# Spec Refiner — Refinamento de Requisitos (.html) com Aprovação no Teams

## 1. Visão Geral

Este projeto automatiza o refinamento técnico de novas funcionalidades a partir de arquivos `.html` criados pela equipe de projeto.

O Claude lê a especificação em HTML, inspeciona o código-fonte do sistema (banco de dados SQL, back-end .NET e demais camadas), quebra a demanda em tasks técnicas menores ordenadas por dependência e envia o refinamento para aprovação interativa no **Microsoft Teams** (para o dev sênior ou equipe de projeto).

Caso o revisor aprove, as tasks seguem para execução/criação no board. Caso rejeite ou peça ajustes, o feedback enviado pelo Teams volta para o Claude refinar novamente com o contexto adicional.

---

## 2. Fluxo Completo

```text
[1. Entrada]
Arquivo .html da equipe de projeto colocado em ./specs/entrada/ (ou informado no prompt)
        │
        ▼
[2. Leitura e Análise do Sistema]
Claude lê o .html, extrai regras de negócio e inspeciona o codebase (SQL, .NET, etc.)
        │
        ▼
[3. Quebra em Tasks com Dependências]
Gera um plano estruturado com tasks separadas e ordenadas (ex: SQL → .NET → Front/Testes),
detalhando O QUE fazer e ONDE mexer (arquivos, classes, métodos, tabelas, procedures)
        │
        ▼
[4. Envio para Aprovação no Microsoft Teams]
Dispara um Adaptive Card interativo no Teams com resumo + proposta técnica + botões:
  - [Aprovar]
  - [Solicitar Ajuste] (+ campo de texto para contexto adicional)
        │
        ├── Aprovado ──────────► [5A. Finalização] Salva plano aprovado / cria tasks no board
        │
        └── Ajuste solicitado ─► [5B. Re-refinamento] Claude lê o feedback do sênior,
                                  reanalisa os novos pontos indicados e reenvia novo card
```

---

## 3. Estrutura de Pastas Sugerida

```text
.
├── CLAUDE.md
├── specs/
│   ├── entrada/          # Arquivos .html brutos vindos da equipe de projeto
│   ├── refinadas/        # JSON/Markdown gerados aguardando aprovação no Teams
│   ├── aprovadas/        # Refinamentos aprovados prontos para execução/board
│   └── historico/        # Versões anteriores quando houver rodada de ajuste
├── scripts/ (ou mcp/)
│   ├── aprovacao/        # Página local de aprovação (em uso)
│   ├── teams-send.*      # Envia Adaptive Card para o Teams (via Power Automate / Bot)
│   └── teams-poll.*      # Consulta ou recebe a resposta de aprovação/feedback
└── templates/
    └── adaptive-card.json # Modelo do cartão interativo do Teams
```

---

## 4. Regras de Refinamento para o Claude

Ao receber um arquivo `.html` de especificação:

1. **Extrair os requisitos do `.html`**
   - Ignorar marcação puramente visual/boilerplate do HTML e focar em: objetivo da funcionalidade, regras de negócio, telas/campos citados, exceções e critérios de aceite.
   - Listar explicitamente qualquer ambiguidade ou informação faltante encontrada no HTML.

2. **Mapear impacto no código real**
   - Sempre inspecionar o repositório antes de propor alterações (nunca assumir nomes de tabelas, procedures, controllers ou serviços sem verificar).
   - Identificar todos os pontos impactados por camada:
     - **Banco de Dados (SQL):** tabelas, colunas, índices, views, stored procedures, migrations/scripts.
     - **Back-end (.NET):** entidades, DTOs, repositórios, serviços, controllers/endpoints, validações, regras de negócio.
     - **Front-end / Integrações (se aplicável):** telas, chamadas de API, contratos.
     - **Testes:** cenários unitários/integração que precisam ser criados ou ajustados.

3. **Quebrar em tasks separadas respeitando a ordem de dependência**
   - Cada task deve ter escopo pequeno, claro e testável.
   - Definir explicitamente `depende_de` entre as tasks (ex: Task 2 `.NET` depende da Task 1 `SQL`).
   - Ordem padrão de execução:
     1. Banco de Dados (SQL / Migrations / Procedures)
     2. Domínio / Repositório / Serviço (.NET)
     3. API / Controller / DTOs (.NET)
     4. Front-end / Integrações externas
     5. Testes e validação

4. **Formato obrigatório de cada task gerada**
   - **ID / Ordem:** ex. `TASK-01`
   - **Repositório:** nome real do repositório a alterar (ex.: `projeto-api`, `projeto-sql`, `front-end-exemplo`, `microservico-exemplo`). Uma task altera um só repositório; se envolver mais de um, separar em uma task por repositório, ligadas por `Depende de`
   - **Camada:** `SQL` | `.NET` | `Front` | `Testes`
   - **Título curto e objetivo**
   - **Depende de:** lista de IDs (ou `Nenhuma`)
   - **O que fazer:** descrição técnica objetiva da alteração
   - **Onde mexer:** caminhos exatos de arquivos, classes, métodos, tabelas ou procedures
   - **Critérios de aceite:** como validar que a task está pronta

---

## 5. Integração com o Microsoft Teams

### Como funciona a interação
O envio para o Teams usa **Adaptive Cards** com ações interativas:

- **Conteúdo do Card:**
  - Nome da demanda / referência da task original
  - Resumo do que o `.html` pede
  - Resumo do refinamento proposto (lista de tasks na ordem de execução + locais exatos de alteração)
  - Pergunta direta: *"Você concorda com esse refinamento técnico?"*
- **Ações no Card:**
  - **Botão `Sim, aprovar`:** confirma o refinamento e libera para criação das tasks / desenvolvimento.
  - **Botão `Não, precisa de ajuste`:** expande/envia um campo de texto onde o dev sênior ou a equipe de projeto informa o contexto correto (ex: *"Não alterar a tabela X, usar a procedure Y e validar também no serviço Z"*).

### Mensagem de texto do Teams (`<id>.mensagem-teams.txt`)

- **Texto normal:** o que foi pedido, decisões, pontos de atenção e a pergunta final.
- **Bloco de código (``` em linha própria):** só a lista de tasks em ordem, agrupada por camada, uma por linha: `TASK-01 [repositorio] Título (depende de: nenhuma)`. No Teams, o bloco mostra um botão "Copiar" no canto.
- **Tasks completas (`<id>.tasks-teams.txt`):** mensagens seguintes, com **um bloco por task** e o mesmo conteúdo do `.md`, para copiar cada task inteira pelo botão. É gerado do `.md` por `gerarMensagensDeTasks` (não editar à mão); `publicar.mjs` cria na primeira versão, e a página atualiza a cada ajuste.
- **Anexo:** o `.md` do refinamento, com o detalhamento completo.
- **Ao enviar pelo navegador:** inserir o bloco pelo recurso de bloco de código do Teams (as crases do arquivo só marcam início e fim) e quebrar linhas com Shift+Enter. Enviar somente quando o usuário pedir.

### Página local de aprovação (em uso para testes)

Enquanto o card do Teams não está integrado, a aprovação é feita em uma página local. O comando `/refinar specs/entrada/NOME.html` (em `.claude/skills/refinar/`) faz o refinamento completo e abre a página.

Para validar um refinamento pronto, gerar os blocos de tasks, ligar a página e abri-la:

```powershell
node scripts/aprovacao/publicar.mjs <id>
```

Para só ligar a página: `node scripts/aprovacao/server.mjs`.

Endereço: `http://localhost:4870/<nome do arquivo sem .md>`. Só abre no próprio computador.

- **Sim, aprovar:** gera **um único arquivo** com todas as tasks detalhadas, `specs/aprovadas/<id>.tasks.md`. Não criar um arquivo por task.
- **Copiar / Copiar todas:** copia a task completa, ou todas, em dois formatos: texto formatado (HTML), usado por editores visuais como o Description do Azure DevOps, e Markdown, usado por editores de texto.
- **Pedir ajuste, Mudar decisão, Adicionar uma task, Outro ajuste:** acumulam itens e são enviados juntos. A versão atual e o feedback vão para `specs/historico/`, e o Claude (`claude -p`) gera a próxima versão em `specs/refinadas/`.

A página lê o Markdown do refinamento. Manter: os campos do cabeçalho (`- **Versão:** 1`, `- **Status:** ...`), as seções `## N. Decisões...` (tabela com linhas `| D1 | ...`) e `## N. Tasks`, e os títulos `### TASK-01: ...`.

### Arquiteturas possíveis para a integração (a definir)

1. **Opção A — Power Automate (Workflows do Teams) [Recomendada para começar]**
   - Mais simples de aprovar na TI corporativa (não exige publicar app no Azure).
   - Fluxo: Gatilho HTTP Webhook → Ação **"Post adaptive card and wait for a response"** no chat/canal do Teams → Retorno da resposta (via HTTP callback, SharePoint/OneDrive JSON, ou API intermediária).
   - O Claude chama um script local ou MCP tool para disparar o webhook e ler a resposta.

2. **Opção B — Teams Bot (Azure Bot Service + Teams App)**
   - Mais controle (atualiza o card em tempo real, suporta múltiplas interações e comandos `/refinar`).
   - Requer registro de App no Entra ID / Azure e permissão da TI.

---

## 6. Fluxo de Re-refinamento (Feedback Loop)

Quando a resposta do Teams for **`Não / Ajuste`**:
1. Salvar o feedback recebido junto ao refinamento atual (versionando em `specs/historico/`).
2. Passar o feedback do sênior + o `.html` original para o Claude.
3. O Claude reanalisa os arquivos/objetos citados pelo sênior, ajusta as tasks e dependências.
4. Reenviar um novo Adaptive Card no Teams indicando `Versão 2 (ajustada com base no feedback)` até obter aprovação.

---

## 7. Pontos em Aberto para Validar Antes de Implementar

- [ ] **Ferramenta de gestão de tasks:** Onde as tasks finais serão criadas? (Azure DevOps, Jira, GitHub Issues, ou apenas Markdown/JSON por enquanto?)
- [ ] **Permissões no Teams:** Há acesso ao **Power Automate** (Workflows) com gatilho HTTP na conta corporativa, ou será necessário usar um Bot/Webhook específico?
- [ ] **Acesso ao banco SQL:** Os scripts/procedures/migrations do SQL estão versionados no Git junto com o projeto `.NET`, ou o Claude precisará consultar schema/procedures de outra forma?
- [ ] **Destinatário no Teams:** O card vai para um canal específico da equipe ou por mensagem direta (DM) para o dev sênior responsável?
- [ ] **Repositório do sistema:** O `.NET` e o `SQL` ficam no mesmo repositório ou em repositórios separados?
