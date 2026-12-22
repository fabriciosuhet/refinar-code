# REQ-AAAA-NNN: Título da demanda (refinamento técnico)

- **Versão:** 1
- **Status:** aguardando aprovação
- **Data:** dd/mm/aaaa
- **Prioridade:** Alta | Média | Baixa
- **Origem:** `specs/entrada/<id>.html`
- **Repositórios:** `nome-do-repo-1` (tecnologia) e `nome-do-repo-2` (tecnologia)
- **Base analisada:** commit de cada repositório, se for possível identificar

## 1. O que foi pedido

Resumo em um parágrafo.

## 2. Decisões que o revisor precisa confirmar

Ambiguidades e lacunas da especificação. Se não houver nenhuma, escreva isso no lugar da tabela.

| # | Pergunta | Proposta | Se a resposta for outra |
|---|---|---|---|
| D1 | O que está em aberto? | **Resposta proposta** e o motivo. | O que muda nas tasks. |

### Premissas menores

- **Assunto:** o que foi assumido.

## 3. O que a análise do código revelou

1. **Achado que muda a implementação.** Evidência com arquivo e linha.

## 4. Ordem de execução

| Ordem | Repositório | Camada | Task | Depende de |
|---|---|---|---|---|
| TASK-01 | nome-do-repo-1 | SQL | Título | Nenhuma |

## 5. Tasks

### TASK-01: Título curto e objetivo

- **Repositório:** `nome-do-repo-1`
- **Camada:** SQL
- **Depende de:** Nenhuma
- **O que fazer:**
  - Alteração objetiva.
- **Onde mexer:**
  - `caminho/exato/Arquivo.cs`: método ou trecho
- **Critérios de aceite:**
  - Resultado verificável.

### TASK-02: Outra task

- **Repositório:** `nome-do-repo-2`
- **Camada:** Front
- **Depende de:** TASK-01
- **O que fazer:**
  - Alteração objetiva.
- **Onde mexer:**
  - `src/caminho/arquivo.ts` (novo)
- **Critérios de aceite:**
  - Resultado verificável.

## 6. Cobertura dos requisitos

| Requisito | Tasks |
|---|---|
| RN01 Descrição | 01, 02 |

## 7. Fora do escopo

- O que não será feito.
