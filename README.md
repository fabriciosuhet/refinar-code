# Spec Refiner

Transforma uma especificação em `.html` em um refinamento técnico, com tasks prontas para o board, e só avança com a aprovação de uma pessoa.

O Claude Code lê a especificação, analisa o código dos repositórios afetados e propõe as tasks em ordem de dependência. O revisor aprova ou pede ajustes em uma página local, e copia as tasks para o Azure DevOps.

> **Situação atual:** protótipo funcional, que roda no computador de quem o usa. A integração com o Microsoft Teams é um próximo passo.

## Como funciona

```mermaid
flowchart LR
    A[Especificação .html] --> B["/refinar"]
    B --> C[Análise do código]
    C --> D[Refinamento com tasks e decisões]
    D --> E{Revisor aprova?}
    E -- Sim --> F[Arquivo final de tasks]
    F --> G[Azure DevOps]
    E -- Pede ajuste --> H[Nova versão com o feedback]
    H --> E
```

## Passo a passo

### 1. Refinar a especificação

Com o HTML em `specs/entrada/`, rode dentro do Claude Code:

```text
/refinar specs/entrada/REQ-2026-043-observacao-pedido.html
```

O comando gera os arquivos, valida o formato e abre a página de aprovação no navegador. Em um teste com uma especificação pequena, levou cerca de 2 minutos; as maiores demoram mais.

### 2. Escolher o refinamento

`http://localhost:4870` lista todos os refinamentos, com versão e situação.

![Lista de refinamentos com versão e situação](docs/prints/01-lista.png)

### 3. Revisar as decisões

O que a especificação deixou em aberto vira uma decisão com resposta proposta. O revisor confirma ou muda.

![Resumo do pedido e decisões que o revisor confirma](docs/prints/02-refinamento.png)

### 4. Conferir as tasks

Cada task informa o repositório, a camada, as dependências, o que fazer, onde mexer e os critérios de aceite.

![Task aberta com arquivos a alterar e critérios de aceite](docs/prints/03-tasks.png)

### 5. Pedir ajustes, se precisar

O revisor pode ajustar uma task, mudar uma decisão ou adicionar uma task. O Claude gera a próxima versão, e a anterior fica no histórico com o feedback.

![Janela para pedir ajuste em uma task](docs/prints/04-pedir-ajuste.png)

### 6. Aprovar e levar ao board

A aprovação gera um único arquivo com todas as tasks detalhadas. O botão "Copiar" leva a task já formatada para o campo Description do Azure DevOps.

![Refinamento aprovado, com o caminho do arquivo de tasks](docs/prints/05-aprovado.png)

## Como rodar

**Pré-requisitos:**

- Node.js 20 ou superior (testado no 26). Não há pacotes para instalar.
- Claude Code instalado e com login feito.
- Os repositórios do sistema na mesma pasta em que está o `spec-refiner`:

```text
projetos/
├── spec-refiner/
├── GerenciadorDePedidos/
└── GerenciadorDePedidosFront/
```

**Primeira configuração:** em `.claude/skills/refinar/SKILL.md`, a linha `allowed-tools` libera a leitura dos repositórios por caminho completo. Troque pelos caminhos do seu computador. Sem isso, o Claude pede confirmação para ler cada pasta.

**Para refinar:** abra o `claude` na pasta `spec-refiner` e use o `/refinar`.

**Para só abrir a página,** sem usar o Claude, por exemplo depois de reiniciar o computador:

```powershell
node scripts/aprovacao/server.mjs
```

Depois, acesse `http://localhost:4870`.

## Onde fica cada coisa

| Caminho | Conteúdo |
|---|---|
| `specs/entrada/` | Especificações em HTML |
| `specs/refinadas/` | Refinamento atual (`.md`), textos e card para o Teams |
| `specs/aprovadas/` | Arquivo final de tasks, criado na aprovação |
| `specs/historico/` | Versões anteriores e feedback do revisor |
| `scripts/aprovacao/` | Página local de aprovação e validação do formato |
| `.claude/skills/refinar/` | Comando `/refinar` e modelo do refinamento |
| `CLAUDE.md` | Regras que o Claude segue ao refinar |

As especificações deste repositório são exemplos feitos sobre o projeto Gerenciador de Pedidos.

## Decisões do projeto

### Por que uma página local, e não direto no Teams?

A ideia original era aprovar por um card no Teams, e ela continua nos planos. A página local veio primeiro por quatro motivos:

1. **Dependência da TI:** receber no projeto a resposta de um botão do Teams exige um fluxo no Power Automate ou um bot, com conta corporativa e liberação. A página roda sem nada disso.
2. **Validar antes de integrar:** o que precisa ser provado primeiro é a qualidade do refinamento, e não o canal de envio.
3. **Espaço para revisar:** um refinamento pode ter 18 tasks e várias decisões. Na página, dá para abrir cada task e pedir ajuste no ponto exato; em um card de chat, isso fica apertado.
4. **Dados sob controle:** a página não publica nada em outro serviço. A exceção é a análise feita pelo Claude, descrita em [Segurança e limites](#segurança-e-limites).

**O que se perde com isso:** o revisor não recebe notificação, não aprova pelo celular e precisa usar o computador em que a página está rodando.

O envio de mensagens ao Teams pelo navegador foi testado manualmente e funcionou, mas é lento, depende da tela do Teams e não traz a resposta de volta. Por isso, não faz parte do fluxo.

### Outras decisões

| Decisão | Motivo | Contrapartida |
|---|---|---|
| Aprovação humana obrigatória | O refinamento pode errar, e a especificação costuma ter lacunas | O fluxo para até alguém revisar |
| Lacunas viram decisões com resposta proposta | O revisor confirma ou muda, em vez de descobrir o problema no desenvolvimento | Aprovar sem ler equivale a aceitar todas as propostas |
| Analisar o código antes de criar as tasks | As tasks citam arquivos e métodos existentes | Leva mais tempo e exige os repositórios no computador |
| Uma task altera um só repositório | Facilita dividir o trabalho e abrir PRs | Demandas grandes geram mais tasks |
| Um único arquivo final de tasks | Evita dezenas de arquivos por demanda | As tasks são copiadas uma a uma para o board |
| Arquivos Markdown, sem banco de dados | São fáceis de ler, versionar e comparar | Não atende bem a várias pessoas editando ao mesmo tempo |
| Node.js sem pacotes externos | Não há instalação nem dependências para manter | Recursos como login teriam de ser adicionados |
| Copiar e colar no Azure DevOps | Funciona sem credenciais nem permissões novas | É um passo manual |

## Alternativas de aprovação

| Opção | Vantagens | Limitações | Quando faz sentido |
|---|---|---|---|
| **Página local** (atual) | Já funciona, sem conta nem liberação | Um computador, sem login nem notificação | Protótipo e demonstração |
| **Página em servidor interno** | Toda a equipe acessa pelo navegador | Exige hospedagem, login e acesso do servidor ao código e ao Claude | Uso por uma equipe |
| **Teams com Power Automate** | Notificação e resposta no chat, sem publicar um app próprio | Depende da TI e das licenças; o card comporta só um resumo | Equipe que já trabalha no Teams |
| **Teams com bot próprio** | Mais controle, como atualizar o card após a resposta | Exige registro no Azure, hospedagem e manutenção | Uso consolidado, com muitas demandas |
| **Azure DevOps direto** | As tasks já nascem no board | Exige credencial de acesso e regras para evitar duplicadas | Depois da aprovação, junto com qualquer opção acima |

**Caminho sugerido:** validar com a página local, criar as tasks no Azure DevOps pela API e, com o apoio da TI, usar o Teams para avisar o revisor e receber a resposta. A página pode continuar existindo para a revisão detalhada, com o card levando o resumo e o link, desde que esteja hospedada em um endereço que a equipe acesse.

## Segurança e limites

- **Aprovação humana:** o refinamento só é aprovado por uma pessoa, na página. O `/refinar` não implementa as tasks.
- **Código dos repositórios:** as regras do projeto definem os repositórios como somente leitura. Nos ajustes pedidos pela página, a escrita é liberada só em `specs/refinadas/`.
- **Dados enviados:** a página é local, mas o Claude envia à Anthropic os trechos de especificação e código que analisa. O uso com código da empresa precisa de autorização.
- **Acesso:** a página só abre no próprio computador e não tem login.
- **Página desligada:** ela não inicia com o Windows. Depois de reiniciar o computador, é preciso ligá-la de novo; os refinamentos continuam salvos.
- **Ajustes não enviados:** o que foi digitado se perde se a página for fechada antes do envio.
- **Formato fixo:** a página depende da estrutura do refinamento, que é validada antes de ela abrir.
- **Escopo testado:** até agora, só com os dois repositórios do Gerenciador de Pedidos (.NET e Angular).
- **Revisão necessária:** o refinamento pode conter erros. Por isso as decisões e as tasks passam pelo revisor.

## Próximos passos

1. Fazer um piloto com uma demanda real.
2. Criar as tasks no Azure DevOps pela API, sem copiar e colar.
3. Enviar a aprovação pelo Microsoft Teams, o que depende do Power Automate e da liberação da TI.
4. Hospedar a página em um servidor interno, com login, para uso da equipe.
