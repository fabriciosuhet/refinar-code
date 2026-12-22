# REQ-2026-042: Cupom de Desconto em Pedidos (refinamento técnico)

- **Versão:** 2
- **Status:** aguardando aprovação
- **Data:** 21/12/2026
- **Prioridade:** Alta
- **Origem:** `specs/entrada/REQ-2026-042-cupom-desconto-pedido.html`
- **Repositórios:** `GerenciadorDePedidos` (.NET 8, EF Core, MySQL) e `GerenciadorDePedidosFront` (Angular 22)
- **Base analisada:** back `8fa8c19` e front `1853b1c`. Os PRs dessas branches (#29 e #12) já foram mesclados na `main`. Os clones locais estão atrás da `main` remota: rodar `git pull` antes de criar as branches.

## Mudanças na versão 2

| Feedback | O que mudou |
|---|---|
| Ajuste geral: "ajuste teste onde faturamento é bruto" | Entendido como: **o faturamento é bruto** (sem descontar o cupom) e os testes devem verificar isso. A D3 passou de líquido para bruto, a TASK-09 foi reescrita e as TASK-16 e TASK-17 ganharam cenários de faturamento bruto com cupom. IDs, dependências e ordem das tasks não mudaram. |

## 1. O que foi pedido

Admins cadastram, listam e inativam cupons (percentual ou valor fixo). Ao criar um pedido, cliente ou admin pode informar um código. O sistema valida o cupom, aplica o desconto, grava os valores no pedido e soma 1 uso, tudo na mesma transação.

## 2. Decisões que o revisor precisa confirmar

As tasks foram escritas com a coluna "Proposta". Aprovar o refinamento equivale a aceitar essas propostas.

| # | Pergunta | Proposta | Se a resposta for outra |
|---|---|---|---|
| D1 | Cancelamento ou devolução devolve o uso do cupom? (em aberto no HTML) | **Cancelamento devolve**, tanto o manual quanto o automático por falta de estoque. **Devolução não devolve**, pois o pedido foi entregue com o benefício. Exclusão de pedido também não devolve. | Se nunca devolver, remover a TASK-08. Se a devolução também devolver, incluir `DevolverPedidoCommandHandler` na TASK-08. |
| D2 | O relatório de vendas ganha coluna de desconto agora? (em aberto no HTML) | **Coluna na fase 2.** Nesta entrega, só garantir que os valores do relatório e do dashboard estejam corretos (TASK-09). | Se for agora, criar uma task para o gerador de CSV/PDF. O CSV tem grade fixa de 7 colunas, verificada em teste E2E. |
| D3 | Faturamento é bruto ou com desconto? (o HTML não diz) | **Bruto (sem descontar o cupom)**, conforme o feedback da versão 1. Vale para todos os valores do dashboard e do relatório de vendas: faturamento, ticket médio, cancelado, devolvido, total por cliente e valor de cada pedido. As telas de pedido continuam mostrando o total com desconto. | Se for líquido, a TASK-09 passa a somar `Pedido.Total` no dashboard e no relatório, e a participação dos produtos continua sobre `Subtotal`. |
| D4 | Até que horas vale o cupom no dia da expiração? (o HTML pede DateTime UTC, sem horário) | **Até 23:59:59 de Brasília** do dia escolhido. O front converte para UTC e a API compara o instante exato. | Se houver horário livre, trocar o campo de data por data e hora na TASK-13. |
| D5 | Há limite de uso por cliente? (o HTML só cita limite total) | **Não.** O mesmo cliente pode reutilizar o cupom até o limite total. | Exige nova regra e consulta por cliente. |

### Premissas menores

- **Reativar cupom:** incluído. RN01 fala só em inativar, mas a seção 4 pede "ativar/inativar".
- **Editar cupom:** fora do escopo, pois o HTML não pede.
- **Código duplicado:** responde HTTP 409. O HTML não define o status.
- **Arredondamento do percentual:** 2 casas, meio centavo para cima (`MidpointRounding.AwayFromZero`).
- **Um cupom por pedido.**
- **Desconto fixo maior que o subtotal:** o valor gravado é o efetivamente aplicado (igual ao subtotal), com total R$ 0,00.

## 3. O que a análise do código revelou

Estes pontos não estão no HTML e mudam a implementação:

1. **`Pedido.Total` não existe no banco.** É calculado em memória (`Core/Entities/Pedido.cs:16`). RN06 exige gravar subtotal, desconto e total, então os pedidos antigos precisam ser preenchidos na migration.
2. **O relatório deixaria de ser bruto.** `ExportarRelatorioVendasQueryHandler` soma `Pedido.Total`, que passa a ter o desconto. Já o dashboard (`PedidoRepository.GetDashboardStatsAsync`, linhas 75-78) soma os itens e continua bruto. Sem a TASK-09, as duas telas mostrariam faturamentos diferentes assim que houvesse pedidos com cupom.
3. **O tipo da exceção define o status HTTP.** Em `GlobalExceptionHandler`, `ArgumentException` vira 400 e `InvalidOperationException` vira 409, e só quando lançadas em `Core` ou `Application`. Lançadas em `Infrastructure`, viram 500. Cupom inválido deve usar `ArgumentException` fora do repositório.
4. **O limite de usos precisa de proteção contra concorrência.** Dois pedidos simultâneos podem ler o mesmo contador e ultrapassar o limite. A proposta é um `UPDATE` condicional atômico.
5. **Os testes E2E usam banco em memória**, que não suporta `ExecuteUpdateAsync`. O repositório precisa de um caminho alternativo, como `UnitOfWork.cs:15` já faz com `IsRelational()`. A concorrência real só pode ser validada em MySQL.
6. **`BaseEntity` já tem `Ativo`, `Desativar()` e `Reativar()`.** Não criar outro campo. Também não usar o filtro global `HasQueryFilter(x => x.Ativo)`, como em `Produto`, pois ele esconderia os cupons inativos da listagem do admin.
7. **Há cancelamento automático por falta de estoque** em `ProcessarPedidoCommandHandler` (linhas 41-58). Sem tratá-lo, o cliente perde o uso do cupom sem ter culpa.
8. **As migrations rodam sozinhas ao subir a API** (`Program.cs:92`). Fazer backup antes do deploy, por causa do preenchimento dos pedidos existentes.
9. **Enums trafegam como número no JSON**, pois não há `JsonStringEnumConverter`. O front deve espelhar os valores numéricos.

## 4. Ordem de execução

| Ordem | Camada | Task | Depende de |
|---|---|---|---|
| TASK-01 | SQL | Criar tabela `Cupons` | Nenhuma |
| TASK-02 | SQL | Gravar subtotal, desconto, total e cupom em `Pedidos` | 01 |
| TASK-03 | .NET | Regras de domínio do cupom e aplicação no pedido | 01, 02 |
| TASK-04 | .NET | Repositório de cupons com uso atômico | 01 |
| TASK-05 | .NET | Casos de uso de gestão de cupons | 03, 04 |
| TASK-06 | .NET | Criar pedido com cupom | 03, 04 |
| TASK-07 | .NET | Simular desconto antes de criar o pedido | 03, 04 |
| TASK-08 | .NET | Devolver uso do cupom no cancelamento (D1) | 04, 06 |
| TASK-09 | .NET | Faturamento bruto no dashboard e relatório (D3) | 02 |
| TASK-10 | .NET | Endpoints de cupom | 05, 07 |
| TASK-11 | .NET | Desconto nas respostas de pedido | 02 |
| TASK-12 | Front | Models e service de cupons, contratos de pedido | 10, 11 |
| TASK-13 | Front | Tela de gestão de cupons | 12 |
| TASK-14 | Front | Cupom na criação de pedido | 06, 12 |
| TASK-15 | Front | Desconto no detalhe e na listagem | 12 |
| TASK-16 | Testes | Testes unitários do back-end | 03 a 09 |
| TASK-17 | Testes | Testes E2E e concorrência em MySQL | 06, 08 a 11 |
| TASK-18 | Testes | Testes do front-end | 13, 14, 15 |

Depois da TASK-02, as tasks 03, 04, 09 e 11 podem andar em paralelo. O mesmo vale para 13, 14 e 15 depois da 12 (a 14 também espera a 06).

O projeto usa EF Core code-first: não há scripts `.sql` nem procedures. Por isso as tasks de SQL incluem as propriedades das entidades e o mapeamento.

## 5. Tasks

Prefixos dos caminhos do back-end: `Core/`, `Application/`, `Infrastructure/`, `API/`, `UnitTests/` e `E2ETests/` correspondem a `GerenciadorDePedidos/GerenciadorDePedidos.<Nome>/`. Caminhos `src/` são do `GerenciadorDePedidosFront`. **(novo)** marca arquivos a criar.

### TASK-01: Criar tabela `Cupons`

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** SQL
- **Depende de:** Nenhuma
- **O que fazer:**
  - Criar o enum `TipoDesconto` com `Percentual = 1` e `ValorFixo = 2`. Começar em 1 faz a validação recusar um campo omitido, que chegaria como 0.
  - Criar a entidade `Cupom : BaseEntity<int>` com `Codigo`, `TipoDesconto`, `ValorDesconto`, `ValorMinimoPedido?`, `DataExpiracao`, `LimiteUsos?` e `QuantidadeUsos`. O campo `Ativo` vem de `BaseEntity`.
  - Mapear `Codigo` como `varchar(30)` obrigatório com índice único, valores como `decimal(18,2)` e `QuantidadeUsos` com padrão 0. Não usar `HasQueryFilter`.
  - Gerar a migration `AddCupons`.
- **Onde mexer:**
  - `Core/Enums/TipoDesconto.cs` (novo)
  - `Core/Entities/Cupom.cs` (novo)
  - `Infrastructure/Configuration/CupomConfiguration.cs` (novo)
  - `Infrastructure/Persistence/GerenciadorDePedidosDbContext.cs`: `DbSet<Cupom> Cupons`
  - `Infrastructure/Migrations/`: migration (nova) e `GerenciadorDePedidosDbContextModelSnapshot.cs`
- **Critérios de aceite:**
  - A migration sobe e desce em MySQL 8 sem erro e altera somente a tabela `Cupons`. Conferir o arquivo gerado, pois as migrations recentes não têm `.Designer.cs`.
  - O banco recusa dois cupons com o mesmo código.

### TASK-02: Gravar subtotal, desconto, total e cupom em `Pedidos`

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** SQL
- **Depende de:** TASK-01
- **O que fazer:**
  - Adicionar `Subtotal`, `ValorDesconto` e `Total` (`decimal(18,2)`, obrigatórios, padrão 0), `CodigoCupom` (`varchar(30)`, opcional) e `CupomId` (FK opcional para `Cupons`, `Restrict`).
  - Em `Pedido`, trocar o `Total` calculado por propriedades gravadas e recalculá-las em `AdicionarItem`, com `Total = Subtotal - ValorDesconto`.
  - Na migration `AddDescontoPedido`, preencher os pedidos existentes:
    ```sql
    UPDATE Pedidos p
    JOIN (SELECT PedidoId, SUM(Total) AS Soma
          FROM ItensPedidos
          WHERE PedidoId IS NOT NULL
          GROUP BY PedidoId) i ON i.PedidoId = p.Id
    SET p.Subtotal = i.Soma, p.Total = i.Soma;
    ```
- **Onde mexer:**
  - `Core/Entities/Pedido.cs`: propriedades, linha 16 (`Total`) e `AdicionarItem`
  - `Infrastructure/Configuration/PedidoConfiguration.cs`
  - `Infrastructure/Migrations/`: migration (nova) e snapshot
- **Critérios de aceite:**
  - Todo pedido antigo fica com `Subtotal` e `Total` iguais à soma dos itens e `ValorDesconto = 0`.
  - Os testes atuais de `PedidoTests` e `ExportarRelatorioVendasTests` passam sem alteração.

### TASK-03: Regras de domínio do cupom e aplicação no pedido

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-01, TASK-02
- **O que fazer:**
  - No construtor de `Cupom`: remover espaços das pontas e converter o código para maiúsculas (`ToUpperInvariant`); validar 3 a 30 letras ou números, percentual de 1 a 100, valor fixo maior que 0, expiração futura, e limite e valor mínimo positivos quando informados.
  - `Cupom.ValidarUso(subtotal, agoraUtc)`: verificar, nesta ordem, ativo, validade (`agora <= DataExpiracao`), limite e valor mínimo. Lançar `ArgumentException` com mensagem específica para cada caso.
  - `Cupom.CalcularDesconto(subtotal)`: aplicar o arredondamento e limitar o desconto ao subtotal.
  - `Pedido.AplicarCupom(cupom, agoraUtc)`: validar, preencher `CupomId`, `CodigoCupom` e `ValorDesconto`, e recalcular o total. Recusar um segundo cupom e a inclusão de itens após a aplicação.
- **Onde mexer:** `Core/Entities/Cupom.cs`, `Core/Entities/Pedido.cs`
- **Critérios de aceite:**
  - 10% sobre R$ 200,00 gera desconto de R$ 20,00 e total de R$ 180,00.
  - R$ 50,00 fixos sobre R$ 30,00 geram desconto de R$ 30,00 e total de R$ 0,00.
  - Cada motivo de recusa tem mensagem própria.

### TASK-04: Repositório de cupons com uso atômico

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-01
- **O que fazer:**
  - Criar `ICupomRepository : IRepository<Cupom, int>` com `GetByCodigoAsync`, `GetPagedAsync(query, skip, take)`, `GetCountAsync(query)`, `TentarRegistrarUsoAsync(cupomId, agoraUtc)` e `EstornarUsoAsync(cupomId)`.
  - `TentarRegistrarUsoAsync`: um único `ExecuteUpdateAsync` que soma 1 somente se o cupom estiver ativo, dentro da validade e abaixo do limite. Retornar `false` quando nenhuma linha for alterada. **Não lançar exceção aqui**, pois viraria HTTP 500.
  - `EstornarUsoAsync`: subtrair 1 somente se `QuantidadeUsos > 0`.
  - Atualizar `AtualizadoEm` explicitamente, porque `ExecuteUpdateAsync` não passa por `AplicarAuditoria`.
  - Quando `Database.IsRelational()` for falso, usar a entidade rastreada e `SaveChangesAsync`.
- **Onde mexer:**
  - `Core/Repositories/ICupomRepository.cs` (novo)
  - `Core/Entities/Cupom.cs`: métodos usados no caminho em memória
  - `Infrastructure/Persistence/Repositories/CupomRepository.cs` (novo)
  - `Infrastructure/Extensions/ServicesCollectionExtensions.cs`: `AddRepositories`
- **Critérios de aceite:**
  - Com 1 uso restante, a primeira chamada retorna `true` e a segunda, `false`.
  - A listagem inclui cupons inativos e expirados.

### TASK-05: Casos de uso de gestão de cupons

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-03, TASK-04
- **O que fazer:**
  - `CreateCupomCommand` com validator. Se o código já existir, lançar `ConflictException` (409).
  - Tratar também dois cadastros simultâneos do mesmo código: mapear a violação de índice único para 409 em `GlobalExceptionHandler`. Hoje ela viraria 500.
  - Normalizar `DataExpiracao` para UTC: converter quando vier com fuso e assumir UTC quando vier sem.
  - `InativarCupomCommand` e `ReativarCupomCommand`, com 404 se o cupom não existir.
  - `GetAllCuponsQuery` paginada, com busca por código, retornando `CupomViewModel`. Converter as datas com `ToBrasiliaTime()`, como nos pedidos.
- **Onde mexer:**
  - `Application/Commands/CreateCupom/`, `InativarCupom/` e `ReativarCupom/` (novos)
  - `Application/Queries/GetAllCupons/` (novo)
  - `Application/Validators/CreateCupomCommandValidator.cs` (novo)
  - `Application/Models/CupomViewModel.cs` (novo)
  - `API/Middleware/GlobalExceptionHandler.cs`
- **Critérios de aceite:**
  - `natal10` é salvo como `NATAL10`; cadastrar `Natal10` depois responde 409.
  - Dados inválidos respondem 400 com a lista de erros.

### TASK-06: Criar pedido com cupom

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-03, TASK-04
- **O que fazer:**
  - Adicionar `string? CodigoCupom = null` como **último** parâmetro de `CreatePedidoCommand`, para não quebrar as chamadas existentes.
  - Validar o formato do código somente quando preenchido. Texto vazio equivale a sem cupom.
  - No handler, depois de montar os itens: buscar o cupom, recusar se não existir (`ArgumentException`) e chamar `pedido.AplicarCupom`.
  - Dentro do `ExecuteInTransactionAsync` existente, chamar `TentarRegistrarUsoAsync` antes de inserir o pedido. Se retornar `false`, lançar `ArgumentException` para desfazer tudo.
  - Atualizar as 4 construções do handler em `CreatePedidoCommandHandlerTests` para a solução continuar compilando.
- **Onde mexer:**
  - `Application/Commands/CreatePedido/CreatePedidoCommand.cs`
  - `Application/Commands/CreatePedido/CreatePedidoCommandHandler.cs`: construtor e `Handle` (linhas 41-57)
  - `Application/Validators/CreatePedidoCommandValidator.cs`
  - `UnitTests/Application/Commands/CreatePedidoCommandHandlerTests.cs`
- **Critérios de aceite:**
  - Pedido com cupom válido grava os valores e soma exatamente 1 uso.
  - Cupom inexistente, inativo, expirado, esgotado ou abaixo do mínimo responde 400, sem criar pedido nem somar uso.
  - Pedido sem cupom funciona como hoje.

### TASK-07: Simular desconto antes de criar o pedido

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-03, TASK-04
- **O que fazer:**
  - Criar `SimularCupomQuery(Codigo, ItensPedidos)`, que calcula o subtotal com os preços do banco e devolve código, subtotal, desconto e total. Não confiar em valores enviados pelo front.
  - Reutilizar `Cupom.ValidarUso`, `Cupom.CalcularDesconto` e `ItemPedidoDtoValidator`, com o mesmo limite de 100 itens do pedido.
  - Não somar uso nem reservar o cupom: a validação definitiva é a da TASK-06.
- **Onde mexer:**
  - `Application/Queries/SimularCupom/` (novo)
  - `Application/Validators/SimularCupomQueryValidator.cs` (novo)
  - `Application/Models/SimulacaoCupomViewModel.cs` (novo)
- **Critérios de aceite:**
  - Para os mesmos itens, a simulação e o pedido criado têm valores idênticos.
  - Simular várias vezes não altera `QuantidadeUsos`.

### TASK-08: Devolver uso do cupom no cancelamento

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-04, TASK-06
- **Condição:** depende da decisão **D1**
- **O que fazer:**
  - `CancelarPedidoCommandHandler`: se houver `CupomId`, salvar o cancelamento e chamar `EstornarUsoAsync` dentro de `ExecuteInTransactionAsync`.
  - `ProcessarPedidoCommandHandler`, no cancelamento por falta de estoque: chamar `EstornarUsoAsync` logo após o `SaveChangesAsync`. **Não abrir outra transação**: com RabbitMQ, o outbox do MassTransit já mantém uma aberta no consumidor.
  - Marcar `Pedido.Status` como token de concorrência, para que dois cancelamentos simultâneos não devolvam o uso duas vezes. Não altera colunas, apenas o snapshot do EF.
  - O pedido mantém código e desconto após o cancelamento (RN06).
- **Onde mexer:**
  - `Application/Commands/CancelarPedido/CancelarPedidoCommandHandler.cs`
  - `Application/Commands/ProcessarPedido/ProcessarPedidoCommandHandler.cs` (linhas 41-58)
  - `Infrastructure/Configuration/PedidoConfiguration.cs` e snapshot
  - `UnitTests/Application/Commands/`: construtores em `CancelarPedidoCommandHandlerTests`, `ProcessarPedidoCommandHandlerTests` e demais testes que instanciem esses handlers
- **Critérios de aceite:**
  - Cancelamento manual e por falta de estoque subtraem 1 uso.
  - Um segundo cancelamento responde 409 e não subtrai de novo.
  - Devolução e exclusão não alteram o contador.

### TASK-09: Faturamento bruto no dashboard e relatório

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-02
- **Condição:** depende da decisão **D3**
- **O que fazer:**
  - Em `ExportarRelatorioVendasQueryHandler`, trocar `p.Total` por `p.Subtotal` nos 5 pontos que somam ou listam pedidos: faturamento concluído, valor cancelado, valor devolvido, total comprado por cliente e valor de cada pedido. Ticket médio e participação dos produtos derivam desses valores e não precisam de outra mudança.
  - Não alterar `GetDashboardStatsAsync`: ele soma os itens dos pedidos concluídos e já é bruto.
  - Em `RelatorioVendasGenerator`, deixar claro que o valor é bruto, sem mudar a quantidade de colunas (D2): no CSV, trocar o detalhamento "Receita efetivada no período" por "Valor bruto, sem descontos de cupom"; no CSV e no PDF, trocar o cabeçalho "Valor Total" dos pedidos por "Valor Bruto", pois ele pode diferir do total mostrado na tela de pedidos.
- **Onde mexer:**
  - `Application/Queries/ExportarRelatorioVendas/ExportarRelatorioVendasQueryHandler.cs` (linhas 31-33, 74 e 101)
  - `Infrastructure/Reports/RelatorioVendasGenerator.cs` (linhas 67, 199 e 466)
- **Critérios de aceite:**
  - Pedido concluído de R$ 200,00 com cupom de 10% soma R$ 200,00 ao faturamento do dashboard e do relatório, embora o total do pedido seja R$ 180,00.
  - Dashboard e relatório mostram o mesmo faturamento e ticket médio para o mesmo período.
  - A participação dos produtos soma cerca de 100%, inclusive com cupom de 100%.
  - O CSV continua com 7 colunas.

### TASK-10: Endpoints de cupom

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-05, TASK-07
- **O que fazer:** criar `CupomController` herdando de `ApiControllerBase`:

  | Método e rota | Acesso | Resposta |
  |---|---|---|
  | `GET /api/cupom?query=&pageNumber=&pageSize=` | Admin | 200, paginado |
  | `POST /api/cupom` | Admin | 201 com `id` |
  | `PATCH /api/cupom/{id}/inativar` | Admin | 204 |
  | `PATCH /api/cupom/{id}/reativar` | Admin | 204 |
  | `POST /api/cupom/simular` | Autenticado | 200 com a simulação |

  Não usar cache na listagem, pois o contador de usos muda a cada pedido.
- **Onde mexer:** `API/Controllers/CupomController.cs` (novo), com `[AcessoPadrao]` na classe e `[AcessoRestrito]` nas ações de admin
- **Critérios de aceite:**
  - Usuário comum recebe 403 em todas as rotas de admin e consegue simular.
  - As rotas aparecem no Swagger.

### TASK-11: Desconto nas respostas de pedido

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-02
- **O que fazer:**
  - Incluir `Subtotal`, `ValorDesconto` e `CodigoCupom` em `PedidoResponseDTO` e `PedidoViewModel` (neste, como parâmetros opcionais no final).
  - Incluir `ValorDesconto` e `CodigoCupom` opcionais em `PedidoStatusAtualizadoDTO` e preenchê-los nas 6 construções. A listagem do front cria linhas a partir desse evento e mostraria o pedido sem cupom até recarregar.
- **Onde mexer:**
  - `Core/DTOs/PedidoResponseDTO.cs`, `Core/DTOs/PedidoStatusAtualizadoDTO.cs`
  - `Application/Models/PedidoViewModel.cs`
  - `Application/Mappings/PedidoMappingExtensions.cs`: `ToResponseDto`
  - `Application/Queries/GetAllPedidos/GetAllPedidosQueryHandler.cs` (linha 33)
  - `Application/Commands/`: handlers de `CreatePedido`, `ProcessarPedido` (2 pontos), `ConcluirPedido`, `CancelarPedido` e `DevolverPedido`
- **Critérios de aceite:**
  - `GET /api/pedido` e `GET /api/pedido/{id}` retornam os novos campos.
  - Pedido sem cupom retorna `codigoCupom: null` e `valorDesconto: 0`.

### TASK-12: Models e service de cupons, contratos de pedido

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Front
- **Depende de:** TASK-10, TASK-11
- **O que fazer:**
  - Criar os tipos de cupom, com o enum numérico `DiscountType` (`Percentage = 1`, `FixedAmount = 2`), e o `CouponService` com `getAll`, `create`, `deactivate`, `reactivate` e `simulate`.
  - Atualizar `OrderSummary`, `OrderDetail`, `CreateOrderPayload` e `OrderStatusUpdatedEvent`.
- **Onde mexer:**
  - `src/app/features/coupons/models/coupon.model.ts` (novo)
  - `src/app/features/coupons/services/coupon.service.ts` (novo)
  - `src/app/features/orders/models/order.model.ts`
- **Critérios de aceite:** os tipos espelham o Swagger, sem `any`, e `ng build` passa.

### TASK-13: Tela de gestão de cupons

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Front
- **Depende de:** TASK-12
- **O que fazer:**
  - Listagem paginada com código, tipo, valor, validade, usos (`3 / 100` ou `3 / ilimitado`) e status, com estados de carregamento, erro e vazio.
  - Diferenciar visualmente ativo, inativo, expirado e esgotado.
  - Formulário de criação cuja validação do valor muda conforme o tipo. Enviar a expiração como 23:59:59 de Brasília em UTC (D4).
  - Ativar e inativar com confirmação, reutilizando `ConfirmDialogComponent` e `PaginationComponent`.
  - Rota `/coupons` com `adminGuard` e item "Cupons" no menu, visível só para admin.
- **Onde mexer:**
  - `src/app/features/coupons/coupons.routes.ts` (novo)
  - `src/app/features/coupons/pages/coupon-list/` (novo)
  - `src/app/features/coupons/components/coupon-form-modal/` (novo)
  - `src/app/app.routes.ts`
  - `src/app/shared/components/layout/shell.component.html`
- **Critérios de aceite:**
  - Admin cria os dois tipos, lista, inativa e reativa.
  - Usuário comum não vê o menu e é redirecionado ao acessar `/coupons`.
  - Código duplicado mostra a mensagem da API.

### TASK-14: Cupom na criação de pedido

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Front
- **Depende de:** TASK-06, TASK-12
- **O que fazer:**
  - Adicionar o campo opcional "Cupom de Desconto" com botões "Aplicar" e "Remover", usando `CouponService.simulate`.
  - Trocar "Total Estimado" por subtotal, desconto e total final.
  - Descartar a simulação quando itens, quantidades ou código mudarem, para não exibir valor desatualizado.
  - Enviar `codigoCupom` somente se preenchido, mesmo sem clicar em "Aplicar".
  - Manter `getOrderTotal()` como subtotal, pois o teste atual depende dele.
- **Onde mexer:** `src/app/features/orders/pages/order-create/order-create.component.ts` e `.html` (linhas 159-168)
- **Critérios de aceite:**
  - Os valores exibidos após aplicar são os mesmos do pedido criado.
  - Cupom recusado mostra o motivo e preserva os itens preenchidos.

### TASK-15: Desconto no detalhe e na listagem

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Front
- **Depende de:** TASK-12
- **O que fazer:**
  - No modal de detalhe, mostrar subtotal, cupom e desconto antes de "Total Liquidado", somente quando houver cupom.
  - Na listagem, mostrar código e desconto junto do valor total.
  - Em `applyRealtimeStatusUpdate`, copiar os novos campos ao criar a linha `newSummary`.
- **Onde mexer:**
  - `src/app/features/orders/components/order-detail-modal/order-detail-modal.component.html` (linhas 86-95)
  - `src/app/features/orders/pages/order-list/order-list.component.html` (linhas 160-162)
  - `src/app/features/orders/pages/order-list/order-list.component.ts` (linha 460)
- **Critérios de aceite:**
  - Pedido com cupom mostra código e desconto nas duas telas, inclusive ao chegar em tempo real.
  - Pedido sem cupom não muda de aparência.

### TASK-16: Testes unitários do back-end

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** Testes
- **Depende de:** TASK-03 a TASK-09
- **O que fazer:**
  - Domínio: limites do percentual (0, 1, 100, 101), valor fixo acima do subtotal, arredondamento, expiração no instante exato, limite atingido e valor mínimo exato.
  - Criação de pedido com e sem cupom, cada motivo de recusa e a falha de `TentarRegistrarUsoAsync` dentro da transação.
  - Gestão, simulação e devolução de uso.
  - Relatório com faturamento bruto (D3), em `ExportarRelatorioVendasTests`: manter o teste atual, sem cupom, e criar um com pedidos com cupom nos status concluído, cancelado e devolvido. Verificar que faturamento, ticket médio, valores cancelado e devolvido, total por cliente e valor de cada pedido usam o `Subtotal`, e que a participação soma cerca de 100%, inclusive com cupom de 100%.
- **Onde mexer:**
  - `UnitTests/Core/Entities/CupomTests.cs` (novo) e `PedidoTests.cs`
  - `UnitTests/Application/Commands/`: `CupomCommandHandlersTests.cs` (novo), `CreatePedidoCommandHandlerTests.cs`, `CancelarPedidoCommandHandlerTests.cs`, `ProcessarPedidoCommandHandlerTests.cs`
  - `UnitTests/Application/Queries/`: `SimularCupomQueryHandlerTests.cs` (novo), `ExportarRelatorioVendasTests.cs`
  - `UnitTests/Application/Validators/ValidatorsTests.cs`
- **Critérios de aceite:** todas as regras RN01 a RN07 aplicáveis têm teste e `dotnet test` passa 100%.

### TASK-17: Testes E2E e concorrência em MySQL

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** Testes
- **Depende de:** TASK-06, TASK-08 a TASK-11
- **O que fazer:**
  - E2E: cadastro por admin, 403 para usuário comum, pedido com desconto, os 5 motivos de recusa com 400, contador de usos e cancelamento.
  - E2E do faturamento bruto (D3): concluir um pedido de R$ 200,00 com cupom de 10% e verificar R$ 200,00 no faturamento e no ticket médio do dashboard e do CSV, e R$ 180,00 no total de `GET /api/pedido/{id}`.
  - Em MySQL real (`docker compose`): enviar pedidos simultâneos para um cupom com 1 uso restante e testar as migrations sobre uma base com pedidos antigos. O banco em memória dos E2E não cobre nenhum dos dois casos.
- **Onde mexer:** `E2ETests/CupomE2ETests.cs` (novo) e `E2ETests/PedidoE2ETests.cs`
- **Critérios de aceite:**
  - Com 1 uso restante e 10 pedidos simultâneos, exatamente 1 é criado.
  - Após as migrations, os totais dos pedidos antigos são idênticos aos de antes.
  - Resultado do teste em MySQL registrado no PR.

### TASK-18: Testes do front-end

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Testes
- **Depende de:** TASK-13, TASK-14, TASK-15
- **O que fazer:**
  - Testar `CouponService`, a tela de gestão e a conversão da data de expiração.
  - Na criação de pedido: aplicar, remover, recusar, descartar a simulação ao mudar itens e enviar sem cupom.
  - Testar o detalhe e a listagem com e sem cupom, inclusive em tempo real.
- **Onde mexer:**
  - `src/app/features/coupons/`: arquivos `.spec.ts` (novos)
  - `src/app/features/orders/pages/order-create/order-create.component.spec.ts`
  - `src/app/features/orders/pages/order-list/order-list.component.spec.ts`
  - `src/app/features/orders/components/order-detail-modal/order-detail-modal.component.spec.ts` (novo)
- **Critérios de aceite:** `npm test -- --watch=false` e `npm run build` passam.

## 6. Cobertura dos requisitos

| Requisito | Tasks |
|---|---|
| RN01 Cadastro só por admin | 05, 10, 13 |
| RN02 Código único | 01, 03, 05 |
| RN03 Tipos de desconto | 01, 03 |
| RN04 Validade e limite | 01, 03, 04 |
| RN05 Aplicação no pedido | 03, 06, 07, 14 |
| RN06 Histórico no pedido | 02, 03, 11, 15 |
| RN07 Incremento na mesma transação | 04, 06, 17 |
| Critério: consultas retornam desconto | 11 |
| Critério: testes | 16, 17, 18 |
| Feedback v1: faturamento bruto (D3) | 09, 16, 17 |

## 7. Fora do escopo

- Coluna de desconto no CSV/PDF (D2), edição de cupom e limite por cliente (D5).
- Observação sobre algo já existente: a tela de novo pedido permite escolher o status inicial, mas a API sempre cria como `Pendente` (`CreatePedidoCommandHandler.cs:39`). Não afeta o cupom, mas vale abrir uma demanda própria.
