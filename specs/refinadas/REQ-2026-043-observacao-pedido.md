# REQ-2026-043: Observação Opcional no Pedido (refinamento técnico)

- **Versão:** 1
- **Status:** aguardando aprovação
- **Data:** 21/12/2026
- **Prioridade:** Média
- **Origem:** `specs/entrada/REQ-2026-043-observacao-pedido.html`
- **Repositórios:** `GerenciadorDePedidos` (.NET 8, EF Core, MySQL) e `GerenciadorDePedidosFront` (Angular 22)
- **Base analisada:** back `8fa8c19` e front `1853b1c`, as branches abertas nos clones locais. A `main` remota já está em outros commits (back `eaadfea`, front `32ef71a`), que não foram analisados: rodar `git pull` na `main` e conferir as linhas citadas antes de começar.

## 1. O que foi pedido

Ao criar um pedido, o usuário pode informar uma observação opcional de até 500 caracteres (ex.: instruções de entrega ou recado interno). O sistema remove espaços das pontas, grava o texto no pedido, devolve-o nas consultas e o exibe no detalhe do pedido. Acima de 500 caracteres, a API responde HTTP 400.

## 2. Decisões que o revisor precisa confirmar

As tasks foram escritas com a coluna "Proposta". Aprovar o refinamento equivale a aceitar essas propostas.

| # | Pergunta | Proposta | Se a resposta for outra |
|---|---|---|---|
| D1 | O cliente pode ver a observação? (o HTML cita "recado interno", mas pede o campo nas consultas que o cliente também usa) | **Sim.** Quem pode ver o pedido vê a observação, e o formulário avisa isso. | Se houver recado só para admins, criar um segundo campo, restrito por perfil na criação e nas consultas. |
| D2 | O limite de 500 vale antes ou depois de remover os espaços das pontas? (o HTML não diz) | **Depois.** Um texto de 500 caracteres com espaços sobrando nas pontas é aceito, pois o que será gravado cabe na coluna. | Se valer antes, usar `MaximumLength(500)` direto na TASK-02 e ajustar o teste de limite da TASK-06. |

### Premissas menores

- **Observação vazia ou só com espaços:** aceita e gravada como `NULL`.
- **Quebras de linha:** preservadas e contadas no limite.
- **Pedidos antigos:** ficam com `NULL`, sem preenchimento.
- **Listagem de pedidos no front:** a API devolve o campo (RN04), mas a tabela não ganha coluna. O HTML só pede exibição no detalhe.

## 3. O que a análise do código revelou

1. **Já existe um campo equivalente para seguir como padrão.** `MotivoDevolucao` é opcional, com máximo de 500, em `Core/Entities/Pedido.cs:14`, `PedidoConfiguration.cs:14-15` e na migration `20261128110000_AddEntregaEDevolucaoPedido`.
2. **O HTTP 400 depende só de uma regra no validator.** `ValidationBehavior` lança `ValidationException`, e `GlobalExceptionHandler.cs:17-19` a converte em 400 com `{ errors: [...] }`. O front já lê esse formato em `http-error.util.ts`.
3. **As duas consultas usam modelos diferentes.** `GET /api/pedido` monta `PedidoViewModel` (`GetAllPedidosQueryHandler.cs:33`) e `GET /api/pedido/{id}` usa `PedidoResponseDTO` (`PedidoMappingExtensions.cs:30`). É preciso alterar os dois.
4. **A observação também aparecerá nos dados do cliente.** `GetClienteQueryHandler.cs:26` usa o mesmo `ToResponseDto()`, então `/api/cliente/me` passa a devolver o campo. É coerente com a D1.
5. **Parâmetros novos devem ser opcionais e ficar no fim.** `new Pedido(...)` e `new CreatePedidoCommand(...)` são usados em dezenas de testes, que assim continuam compilando.
6. **Os testes E2E não validam a coluna.** Eles usam banco em memória, que não roda migrations nem aplica o tamanho máximo. A migration precisa ser conferida em MySQL.
7. **A migration roda sozinha ao subir a API** (`Program.cs:92`). Aqui o risco é baixo: só adiciona uma coluna que aceita nulo.
8. **O modal de detalhe não tem rolagem** (`order-detail-modal.component.html:7-9`). Uma observação com muitas linhas empurraria os botões para fora da tela, por isso a TASK-05 limita a altura do bloco.
9. **A REQ-2026-042 (cupom), ainda aguardando aprovação, altera os mesmos arquivos:** `Pedido.cs`, `CreatePedidoCommand.cs`, `PedidoViewModel.cs`, `order.model.ts` e o snapshot do EF. Quem entrar por último deve atualizar a branch com a `main` e gerar a própria migration de novo.

## 4. Ordem de execução

| Ordem | Repositório | Camada | Task | Depende de |
|---|---|---|---|---|
| TASK-01 | GerenciadorDePedidos | SQL | Adicionar coluna `Observacao` em `Pedidos` | Nenhuma |
| TASK-02 | GerenciadorDePedidos | .NET | Receber, validar e gravar a observação na criação | 01 |
| TASK-03 | GerenciadorDePedidos | .NET | Devolver a observação nas consultas | 01 |
| TASK-04 | GerenciadorDePedidosFront | Front | Campo de observação no formulário de pedido | 02 |
| TASK-05 | GerenciadorDePedidosFront | Front | Exibir a observação no detalhe do pedido | 03 |
| TASK-06 | GerenciadorDePedidos | Testes | Testes unitários e E2E do back-end | 02, 03 |
| TASK-07 | GerenciadorDePedidosFront | Testes | Testes do front-end | 04, 05 |

As tasks 02 e 03 podem andar em paralelo, assim como a 04 e a 05.

O projeto usa EF Core code-first: não há scripts `.sql` nem procedures. Por isso a task de SQL inclui a propriedade da entidade e o mapeamento.

## 5. Tasks

Prefixos dos caminhos do back-end: `Core/`, `Application/`, `Infrastructure/`, `UnitTests/` e `E2ETests/` correspondem a `GerenciadorDePedidos/GerenciadorDePedidos.<Nome>/`. Caminhos `src/` são do `GerenciadorDePedidosFront`. **(novo)** marca arquivos a criar.

### TASK-01: Adicionar coluna `Observacao` em `Pedidos`

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** SQL
- **Depende de:** Nenhuma
- **O que fazer:**
  - Criar a propriedade `public string? Observacao { get; private set; }` em `Pedido`.
  - Mapear com `HasMaxLength(500)`, sem `IsRequired`.
  - Gerar a migration `AddObservacaoPedido`: coluna `Observacao` `varchar(500)`, aceita nulo, charset `utf8mb4`, com `DropColumn` no `Down`.
- **Onde mexer:**
  - `Core/Entities/Pedido.cs`: propriedades (linhas 7-14)
  - `Infrastructure/Configuration/PedidoConfiguration.cs`: método `Configure`, junto de `MotivoDevolucao`
  - `Infrastructure/Migrations/<timestamp>_AddObservacaoPedido.cs` (novo)
  - `Infrastructure/Migrations/GerenciadorDePedidosDbContextModelSnapshot.cs`: atualizado pelo EF
- **Critérios de aceite:**
  - A migration contém somente a inclusão da coluna `Observacao` em `Pedidos`.
  - Em MySQL com pedidos existentes, `Up` e `Down` rodam sem erro, e os pedidos antigos ficam com `Observacao` nula.
  - `dotnet build` passa.

### TASK-02: Receber, validar e gravar a observação na criação

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-01
- **O que fazer:**
  - Adicionar `string? Observacao = null` como último parâmetro de `CreatePedidoCommand`.
  - Adicionar `string? observacao = null` como último parâmetro do construtor público de `Pedido`. Gravar o texto com `Trim()`, ou `null` se vier nulo, vazio ou só com espaços.
  - No validator, recusar a observação cujo tamanho após `Trim()` passe de 500 (D2), com a mensagem "A observação do pedido não pode exceder 500 caracteres.". Valor nulo é válido.
  - No handler, passar `request.Observacao` ao criar o `Pedido`. O controller não muda.
- **Onde mexer:**
  - `Application/Commands/CreatePedido/CreatePedidoCommand.cs`
  - `Application/Commands/CreatePedido/CreatePedidoCommandHandler.cs`: linha 39
  - `Application/Validators/CreatePedidoCommandValidator.cs`: construtor
  - `Core/Entities/Pedido.cs`: construtor público (linhas 22-27)
- **Critérios de aceite:**
  - `POST /api/pedido` sem o campo, com `null`, com `""` ou só com espaços responde 201 e grava `NULL`.
  - `"  Entregar à tarde  "` é gravado como `"Entregar à tarde"`.
  - 500 caracteres após o `Trim` respondem 201. Com 501, a resposta é 400 com a mensagem em `errors`, e nenhum pedido é criado.
  - Os testes existentes compilam sem alteração.

### TASK-03: Devolver a observação nas consultas

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-01
- **O que fazer:**
  - Adicionar `string? Observacao` em `PedidoResponseDTO` e preenchê-lo em `ToResponseDto`.
  - Adicionar `string? Observacao = null` como último parâmetro de `PedidoViewModel` e preenchê-lo na listagem.
- **Onde mexer:**
  - `Core/DTOs/PedidoResponseDTO.cs`
  - `Application/Mappings/PedidoMappingExtensions.cs`: método `ToResponseDto` (linhas 30-50)
  - `Application/Models/PedidoViewModel.cs`
  - `Application/Queries/GetAllPedidos/GetAllPedidosQueryHandler.cs`: linha 33
- **Critérios de aceite:**
  - `GET /api/pedido/{id}` e cada item de `GET /api/pedido` trazem `observacao` com o texto gravado, ou `null` se não houver.
  - As regras de acesso não mudam: um cliente continua recebendo 403 ao consultar pedido de outro.

### TASK-04: Campo de observação no formulário de pedido

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Front
- **Depende de:** TASK-02
- **O que fazer:**
  - Adicionar `observacao?: string` em `CreateOrderPayload`.
  - Criar o controle `observacao` no formulário, com valor inicial vazio e sem `Validators.required`.
  - Adicionar um `textarea` com label "Observação (opcional)", `maxlength="500"`, contador de caracteres (ex.: `120/500`) e o aviso "Visível para todos que têm acesso ao pedido." (D1). Colocar após o campo de status, ocupando a largura toda (`sm:col-span-2`) e com as classes do `textarea` de `order-return-modal.component.html`.
  - No envio, aplicar `trim()` e omitir o campo quando ficar vazio (`|| undefined`).
- **Onde mexer:**
  - `src/app/features/orders/models/order.model.ts`: `CreateOrderPayload` (linhas 43-47)
  - `src/app/features/orders/pages/order-create/order-create.component.ts`: `form` (linhas 70-74) e `onSubmit` (linhas 161-169)
  - `src/app/features/orders/pages/order-create/order-create.component.html`: primeiro card, após a linha 77
- **Critérios de aceite:**
  - É possível criar pedido com e sem observação.
  - O campo não aceita mais de 500 caracteres, e o contador acompanha a digitação.
  - Se a API responder 400, a mensagem dela aparece no toast e o texto digitado é mantido.
  - O campo fica legível nos temas claro e escuro e no celular.

### TASK-05: Exibir a observação no detalhe do pedido

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Front
- **Depende de:** TASK-03
- **O que fazer:**
  - Adicionar `observacao?: string | null` em `OrderDetail` e `OrderSummary`.
  - Exibir um bloco "Observação" entre os dados de conclusão/devolução e a tabela de itens, somente quando houver texto. Usar um `@if` próprio, fora do bloco que depende de `concluidoEm`, `devolvidoEm` e `motivoDevolucao`.
  - Preservar quebras de linha (`whitespace-pre-line`), quebrar palavras longas (`break-words`) e limitar a altura com rolagem (`max-h-32 overflow-y-auto`).
  - Usar interpolação normal (`{{ }}`), sem `innerHTML`, para que o texto do usuário não seja interpretado como HTML.
- **Onde mexer:**
  - `src/app/features/orders/models/order.model.ts`: `OrderSummary` (linhas 9-14) e `OrderDetail` (linhas 30-41)
  - `src/app/features/orders/components/order-detail-modal/order-detail-modal.component.html`: entre as linhas 51 e 53
- **Critérios de aceite:**
  - Pedido pendente com observação mostra o bloco. Pedido sem observação não mostra bloco nem título.
  - Texto com várias linhas mantém as quebras, e os botões do modal continuam visíveis.
  - Texto como `<b>teste</b>` aparece literalmente.

### TASK-06: Testes unitários e E2E do back-end

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** Testes
- **Depende de:** TASK-02, TASK-03
- **O que fazer:**
  - Entidade: observação com espaços nas pontas é gravada sem eles; nula, vazia ou só com espaços vira `null`.
  - Validator: aceita nula, vazia, 500 caracteres e 500 com espaços extras nas pontas; recusa 501.
  - Handler de criação: o `Pedido` enviado ao repositório contém a observação.
  - Consultas: listagem e detalhe devolvem a observação.
  - E2E: criar com observação e conferir em `GET /api/pedido/{id}` e `GET /api/pedido`; enviar 501 caracteres e conferir o 400.
- **Onde mexer:**
  - `UnitTests/Core/Entities/PedidoTests.cs`
  - `UnitTests/Application/Validators/ValidatorsTests.cs`
  - `UnitTests/Application/Commands/CreatePedidoCommandHandlerTests.cs`
  - `UnitTests/Application/Queries/QueryHandlersTests.cs`
  - `E2ETests/PedidoE2ETests.cs`: novo teste, separado do `FluxoCompleto`
- **Critérios de aceite:**
  - `dotnet test` passa com os novos cenários e os testes existentes.

### TASK-07: Testes do front-end

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Testes
- **Depende de:** TASK-04, TASK-05
- **O que fazer:**
  - Criação: com observação, o POST leva o texto sem espaços nas pontas; só com espaços, o campo não é enviado.
  - Detalhe: o bloco aparece com observação e não aparece quando ela é `null`.
- **Onde mexer:**
  - `src/app/features/orders/pages/order-create/order-create.component.spec.ts`
  - `src/app/features/orders/components/order-detail-modal/order-detail-modal.component.spec.ts` (novo)
- **Critérios de aceite:**
  - `ng test` e `ng build` passam.
  - O teste atual de criação sem observação (`order-create.component.spec.ts:76-80`) continua passando sem alteração.

## 6. Cobertura dos requisitos

| Requisito | Tasks |
|---|---|
| RN01 Campo opcional | 01, 02, 04, 06 |
| RN02 Máximo de 500 e `Trim` | 01, 02, 04, 06, 07 |
| RN03 HTTP 400 acima de 500 | 02, 06 |
| RN04 Campo nas consultas | 03, 06 |
| Front: campo no formulário | 04, 07 |
| Front: exibição no detalhe | 05, 07 |
| Critério: migration | 01 |
| Critério: testes unitários | 06, 07 |

## 7. Fora do escopo

- Editar a observação depois de criar o pedido.
- Buscar ou filtrar pedidos pela observação.
- Coluna de observação na listagem do front e nos relatórios CSV/PDF.
- Observação nas notificações em tempo real (SignalR).
