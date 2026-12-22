# REQ-2026-044: Código SKU no Cadastro de Produto (tasks aprovadas)

- **Status:** aprovado em 21/12/2026
- **Versão aprovada:** 1
- **Refinamento:** `specs/refinadas/REQ-2026-044-sku-produto.md`
- **Prioridade:** Média
- **Origem:** `specs/entrada/REQ-2026-044-sku-produto.html`
- **Repositórios:** `GerenciadorDePedidos` (.NET 8, EF Core, MySQL) e `GerenciadorDePedidosFront` (Angular 22)
- **Base analisada:** back `8fa8c19` e front `1853b1c`, as branches abertas nos clones locais. A `main` remota já está em outros commits (back `eaadfea`, front `32ef71a`), que não foram analisados: rodar `git pull` na `main` e conferir as linhas citadas antes de começar.

## Progresso

- [ ] **TASK-01** (GerenciadorDePedidos, SQL) Adicionar coluna `Sku` com índice único em `Produtos`. Depende de: Nenhuma
- [ ] **TASK-02** (GerenciadorDePedidos, .NET) Validar, gravar e bloquear SKU duplicado. Depende de: TASK-01
- [ ] **TASK-03** (GerenciadorDePedidos, .NET) Liberar o SKU ao excluir o produto (D2). Depende de: TASK-02
- [ ] **TASK-04** (GerenciadorDePedidos, .NET) Buscar por SKU e devolvê-lo nas consultas. Depende de: TASK-01
- [ ] **TASK-05** (GerenciadorDePedidosFront, Front) Campo SKU no formulário de produto. Depende de: TASK-02, TASK-04
- [ ] **TASK-06** (GerenciadorDePedidosFront, Front) Coluna SKU na listagem e rótulos de ID (D1). Depende de: TASK-05
- [ ] **TASK-07** (GerenciadorDePedidos, Testes) Testes do back-end. Depende de: TASK-02, TASK-03, TASK-04
- [ ] **TASK-08** (GerenciadorDePedidosFront, Testes) Testes do front-end. Depende de: TASK-05, TASK-06

## O que foi pedido

Produtos passam a ter um código SKU opcional e único, de 3 a 30 caracteres (letras, números e hífen), gravado em maiúsculas. O SKU pode ser informado na criação e na edição, aparece na listagem e também é usado na busca. Tentar repetir um SKU retorna erro com mensagem clara.

## Decisões aprovadas

| # | Pergunta | Decisão aprovada |
|---|---|---|
| D1 | O que fazer com o "SKU" que as telas já mostram? (hoje a coluna "SKU" da listagem e outras três telas exibem o ID do produto com esse nome) | **Renomear para "ID"** onde o valor é o ID, e reservar "SKU" para o código novo. A listagem fica com as duas colunas. |
| D2 | O SKU de um produto excluído pode ser reutilizado? (a exclusão só desativa o produto, e o registro continua ocupando o índice único) | **Sim.** A exclusão limpa o SKU do produto. Sem isso, o código ficaria preso a um produto que não aparece mais e que a API não permite reativar. |
| D3 | Como a edição distingue "não alterar" de "remover" o SKU? (o HTML não diz) | **Campo ausente ou `null` mantém; texto vazio remove.** Segue o que `EstoqueMinimo` já faz e evita que um cliente antigo da API apague o SKU sem querer. |

### Premissas menores

- **SKU duplicado:** responde HTTP 409. O HTML aceita 409 ou 400.
- **Letras:** somente A a Z, sem acento nem cedilha.
- **SKU só com espaços:** tratado como vazio.
- **Produtos antigos:** ficam sem SKU, e a listagem mostra "—".
- **Busca:** encontra parte do SKU, sem diferenciar maiúsculas, como já ocorre com o nome no MySQL.

## O que a análise do código revelou

1. **A palavra "SKU" já está em uso para outra coisa.** A coluna "SKU" da listagem mostra `#{{ product.id }}` (`product-list.component.html:94` e `:110`). O mesmo ocorre em `dashboard.component.html:368`, `stock-alert-list.component.html:78` e `:191` e `stock-movement-list.component.html:145`. Sem a D1, "SKU" teria dois significados no sistema.
2. **A exclusão de produto é lógica.** `DeleteProdutoCommandHandler.cs:14` chama `Desativar()`, e `ProdutoConfiguration.cs:27` filtra os inativos das consultas. O índice único continua valendo para eles, e uma checagem comum de duplicidade não os enxergaria.
3. **Dois cadastros simultâneos com o mesmo SKU gerariam HTTP 500.** Ambos passariam pela checagem, e o índice recusaria o segundo com `DbUpdateException`. `GlobalExceptionHandler.cs:41` só trata violação de chave estrangeira.
4. **`ConflictException` já existe e já vira 409** (`GlobalExceptionHandler.cs:29`), com a mensagem em `error`. O front lê esse formato em `http-error.util.ts`.
5. **Os handlers de criação e edição recebem `IRepository<Produto, int>`**, que não permite consultar por SKU. Precisam passar a receber `IProdutoRepository`, o que quebra a compilação de `CreateProdutoCommandHandlerTests` e `UpdateProdutoCommandHandlerTests` até os mocks serem trocados.
6. **O formulário de edição é preenchido com os dados da listagem** (`product-list.component.ts:130-139`). Por isso `ProdutoViewModel` precisa trazer o SKU antes de o formulário ser entregue. Caso contrário, salvar uma edição apagaria o código.
7. **Os testes E2E usam banco em memória**, que não aplica índice único nem migrations e diferencia maiúsculas na busca. O índice e a concorrência precisam ser conferidos em MySQL.
8. **A migration roda sozinha ao subir a API** (`Program.cs:92`). O risco é baixo: a coluna aceita nulo, e o MySQL permite vários nulos em índice único.
9. **Há arquivos em comum com refinamentos ainda não aprovados.** A REQ-2026-042 (cupom) também altera `GlobalExceptionHandler.cs` para violação de índice único, e as REQ-2026-042 e 043 alteram o snapshot do EF. Quem entrar por último deve atualizar a branch com a `main` e gerar a própria migration de novo.

## Ordem de execução

| Ordem | Repositório | Camada | Task | Depende de |
|---|---|---|---|---|
| TASK-01 | GerenciadorDePedidos | SQL | Adicionar coluna `Sku` com índice único em `Produtos` | Nenhuma |
| TASK-02 | GerenciadorDePedidos | .NET | Validar, gravar e bloquear SKU duplicado | 01 |
| TASK-03 | GerenciadorDePedidos | .NET | Liberar o SKU ao excluir o produto (D2) | 02 |
| TASK-04 | GerenciadorDePedidos | .NET | Buscar por SKU e devolvê-lo nas consultas | 01 |
| TASK-05 | GerenciadorDePedidosFront | Front | Campo SKU no formulário de produto | 02, 04 |
| TASK-06 | GerenciadorDePedidosFront | Front | Coluna SKU na listagem e rótulos de ID (D1) | 05 |
| TASK-07 | GerenciadorDePedidos | Testes | Testes do back-end | 02, 03, 04 |
| TASK-08 | GerenciadorDePedidosFront | Testes | Testes do front-end | 05, 06 |

As tasks 02 e 04 podem andar em paralelo.

O projeto usa EF Core code-first: não há scripts `.sql` nem procedures. Por isso a task de SQL inclui a propriedade da entidade e o mapeamento.

## Tasks

Prefixos dos caminhos do back-end: `Core/`, `Application/`, `Infrastructure/`, `API/`, `UnitTests/` e `E2ETests/` correspondem a `GerenciadorDePedidos/GerenciadorDePedidos.<Nome>/`. Caminhos `src/` são do `GerenciadorDePedidosFront`. **(novo)** marca arquivos a criar.

### TASK-01: Adicionar coluna `Sku` com índice único em `Produtos`

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** SQL
- **Depende de:** Nenhuma
- **O que fazer:**
  - Criar a propriedade `public string? Sku { get; private set; }` em `Produto`.
  - Mapear com `HasMaxLength(30)`, sem `IsRequired`, e `HasIndex(p => p.Sku).IsUnique()`.
  - Gerar a migration `AddSkuProduto`: coluna `Sku` `varchar(30)`, aceita nulo, charset `utf8mb4`, e índice único `IX_Produtos_Sku`. O `Down` remove o índice e a coluna.
- **Onde mexer:**
  - `Core/Entities/Produto.cs`: propriedades (linhas 7-12)
  - `Infrastructure/Configuration/ProdutoConfiguration.cs`: método `Configure`
  - `Infrastructure/Migrations/<timestamp>_AddSkuProduto.cs` (novo)
  - `Infrastructure/Migrations/GerenciadorDePedidosDbContextModelSnapshot.cs`: atualizado pelo EF
- **Critérios de aceite:**
  - [ ] A migration contém somente a coluna `Sku` e o índice `IX_Produtos_Sku`.
  - [ ] Em MySQL com vários produtos existentes, `Up` e `Down` rodam sem erro, e todos ficam com `Sku` nulo.
  - [ ] Em MySQL, gravar dois produtos com o mesmo SKU é recusado pelo índice.

### TASK-02: Validar, gravar e bloquear SKU duplicado

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-01
- **O que fazer:**
  - Em `Produto`, criar `public static string? NormalizarSku(string? sku)`: devolve `null` se for nulo, vazio ou só espaços; senão, `Trim().ToUpperInvariant()`. Usar o mesmo método na entidade, nos validators e nos handlers.
  - Adicionar `string? sku = null` como último parâmetro do construtor público e de `AlterarDados`. Em `AlterarDados`, `null` mantém o SKU atual e texto vazio o remove (D3).
  - Adicionar `string? Sku = null` como último parâmetro de `CreateProdutoCommand` e `UpdateProdutoCommand`.
  - Nos dois validators, validar o SKU normalizado, quando houver, com mensagens separadas: "O SKU deve ter entre 3 e 30 caracteres." e "O SKU aceita apenas letras sem acento, números e hífen.". Colocar a regra em um único lugar, como já é feito em `ClienteValidationRules`.
  - Criar `SkuExisteAsync(string sku, int? ignorarProdutoId, CancellationToken)` em `IProdutoRepository` e `ProdutoRepository`, com `IgnoreQueryFilters()` para acompanhar o alcance do índice.
  - Nos handlers, trocar a dependência por `IProdutoRepository`. Se o SKU já existir, lançar `ConflictException` com "Já existe um produto com o SKU {sku}.". Na edição, ignorar o próprio produto e checar antes de alterar a entidade.
  - Em `GlobalExceptionHandler`, tratar `DbUpdateException` cuja mensagem interna contenha `Duplicate entry` e `IX_Produtos_Sku`: responder 409 com "Já existe um produto com este SKU.".
  - Trocar os mocks de `IRepository<Produto, int>` por `IProdutoRepository` nos testes dos dois handlers, para a solução continuar compilando.
- **Onde mexer:**
  - `Core/Entities/Produto.cs`: construtor (linhas 18-27) e `AlterarDados` (linhas 53-63)
  - `Core/Repositories/IProdutoRepository.cs`
  - `Infrastructure/Persistence/Repositories/ProdutoRepository.cs`
  - `Application/Commands/CreateProduto/CreateProdutoCommand.cs` e `CreateProdutoCommandHandler.cs`
  - `Application/Commands/UpdateProduto/UpdateProdutoCommand.cs` e `UpdateProdutoCommandHandler.cs`
  - `Application/Validators/CreateProdutoCommandValidator.cs` e `UpdateProdutoCommandValidator.cs`
  - `Application/Validators/ProdutoValidationRules.cs` (novo)
  - `API/Middleware/GlobalExceptionHandler.cs`: `switch` de exceções, junto da linha 41
  - `UnitTests/Application/Commands/CreateProdutoCommandHandlerTests.cs` e `UpdateProdutoCommandHandlerTests.cs`: mocks
- **Critérios de aceite:**
  - [ ] `POST /api/produto` sem SKU, com `null` ou com `""` responde 201, e pode haver vários produtos sem SKU.
  - [ ] `" mon-27 "` é gravado como `"MON-27"`.
  - [ ] SKU com 2 ou 31 caracteres, espaço interno, acento ou símbolo responde 400 com a mensagem correspondente.
  - [ ] Criar ou editar com SKU de outro produto, em qualquer combinação de maiúsculas, responde 409 e não altera nada.
  - [ ] Em `PUT /api/produto/atualizar-produto`, enviar o próprio SKU funciona, omitir o campo mantém o atual e enviar `""` o remove.
  - [ ] Em MySQL, duas criações simultâneas com o mesmo SKU resultam em um 201 e um 409, nunca em 500.

### TASK-03: Liberar o SKU ao excluir o produto (D2)

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-02
- **O que fazer:**
  - Criar o método `RemoverSku()` em `Produto`, que define `Sku` como `null` e incrementa a versão.
  - Chamá-lo no handler de exclusão, junto de `Desativar()`, para que tudo seja gravado no mesmo `SaveChangesAsync`.
- **Onde mexer:**
  - `Core/Entities/Produto.cs`
  - `Application/Commands/DeleteProduto/DeleteProdutoCommandHandler.cs`: linha 14
- **Critérios de aceite:**
  - [ ] Depois de excluir um produto com SKU, é possível criar outro com o mesmo código.
  - [ ] O produto excluído continua no banco, inativo e com `Sku` nulo.
  - [ ] Pedidos e movimentações do produto excluído continuam sendo exibidos.

### TASK-04: Buscar por SKU e devolvê-lo nas consultas

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** .NET
- **Depende de:** TASK-01
- **O que fazer:**
  - Em `BuildFilteredQuery`, buscar em `Nome` ou `Sku`. Comparar o SKU com o termo após `Trim().ToUpperInvariant()`, pois ele é gravado em maiúsculas, e ignorar produtos com `Sku` nulo nessa parte da condição. A mesma função atende a contagem e a página, então a paginação continua correta.
  - Adicionar `string? Sku = null` como último parâmetro de `ProdutoViewModel` e `ProdutoDetailsViewModel` e preenchê-lo nas duas consultas.
- **Onde mexer:**
  - `Infrastructure/Persistence/Repositories/ProdutoRepository.cs`: `BuildFilteredQuery` (linhas 56-63)
  - `Application/Models/ProdutoViewModel.cs` e `ProdutoDetailsViewModel.cs`
  - `Application/Queries/GetAllProdutos/GetAllProdutosQueryHandler.cs`: linha 23
  - `Application/Queries/GetProduto/GetProdutoQueryHandler.cs`: linha 16
- **Critérios de aceite:**
  - [ ] `GET /api/produto?query=mon-27` e `?query=MON` encontram o produto de SKU `MON-27`, mesmo que o nome não contenha o termo.
  - [ ] A busca por nome continua funcionando, inclusive para produtos sem SKU.
  - [ ] `totalCount` corresponde aos itens encontrados por nome ou SKU, sem repetição.
  - [ ] `GET /api/produto` e `GET /api/produto/{id}` trazem `sku`, com `null` quando não houver.

### TASK-05: Campo SKU no formulário de produto

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Front
- **Depende de:** TASK-02, TASK-04
- **O que fazer:**
  - Adicionar `sku?: string | null` em `Product` e `ProductDetail`, e `sku?: string` em `CreateProductPayload` e `UpdateProductPayload`.
  - Criar o controle `sku` em `productForm`, opcional, com `Validators.pattern(/^\s*([A-Za-z0-9-]{3,30})?\s*$/)`.
  - Adicionar o campo "SKU (opcional)" após o nome, com a dica "3 a 30 caracteres: letras, números e hífen." e mensagem de erro quando inválido e tocado.
  - Em `openCreateModal`, iniciar vazio. Em `openEditModal`, preencher com `product.sku ?? ''`.
  - Na criação, enviar o valor com `trim().toUpperCase()` e omitir o campo se ficar vazio. Na edição, enviar sempre, inclusive `""`, para permitir a remoção (D3).
- **Onde mexer:**
  - `src/app/features/products/models/product.model.ts`: linhas 13-39
  - `src/app/features/products/pages/product-list/product-list.component.ts`: `productForm` (linhas 58-63), `openCreateModal`, `openEditModal` e `saveProduct` (linhas 124-164)
  - `src/app/features/products/pages/product-list/product-list.component.html`: modal de produto, após a linha 205
- **Critérios de aceite:**
  - [ ] É possível criar e editar produto com e sem SKU, e limpar o campo na edição remove o código.
  - [ ] Editar só o preço de um produto com SKU mantém o código.
  - [ ] SKU em formato inválido mostra a mensagem no campo e não envia a requisição.
  - [ ] SKU duplicado mostra no toast a mensagem da API, e o modal continua aberto com os dados digitados.

### TASK-06: Coluna SKU na listagem e rótulos de ID (D1)

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Front
- **Depende de:** TASK-05
- **O que fazer:**
  - Na listagem, renomear a coluna atual para "ID" e adicionar a coluna "SKU" com `product.sku`, ou "—" quando não houver.
  - Trocar o texto da busca para "Buscar produto por nome ou SKU...", no `placeholder` e no `label`.
  - Trocar "SKU" por "ID" onde o valor exibido é o ID: ranking do dashboard, alertas de estoque (texto do filtro e linha do produto) e movimentações ("ID Produto").
- **Onde mexer:**
  - `src/app/features/products/pages/product-list/product-list.component.html`: linhas 32, 37, 94 e 106-112
  - `src/app/features/dashboard/pages/dashboard/dashboard.component.html`: linha 368
  - `src/app/features/products/pages/stock-alert-list/stock-alert-list.component.html`: linhas 78 e 191
  - `src/app/features/products/pages/stock-movement-list/stock-movement-list.component.html`: linha 145
- **Critérios de aceite:**
  - [ ] A listagem mostra ID e SKU em colunas separadas, para admin e usuário comum.
  - [ ] Nenhuma tela mostra o ID do produto com o nome "SKU".
  - [ ] A tabela continua utilizável no celular, com rolagem horizontal, e nos temas claro e escuro.

### TASK-07: Testes do back-end

- **Repositório:** `GerenciadorDePedidos`
- **Camada:** Testes
- **Depende de:** TASK-02, TASK-03, TASK-04
- **O que fazer:**
  - Entidade: normalização; em `AlterarDados`, `null` mantém e vazio remove; `RemoverSku` limpa o código.
  - Validators de criação e edição: aceitar ausente, 3 e 30 caracteres, minúsculas e espaços nas pontas; recusar 2, 31, acento, símbolo e espaço interno.
  - Handlers: SKU duplicado lança `ConflictException` sem salvar; edição com o próprio SKU funciona; exclusão limpa o SKU.
  - E2E: criar com SKU, buscar por parte dele em minúsculas, receber 409 ao repetir na criação e na edição, excluir e reutilizar o código.
  - Conferir manualmente em MySQL (`docker-compose up -d`) a migration, o índice único e duas criações simultâneas, registrando o resultado no PR.
- **Onde mexer:**
  - `UnitTests/Core/Entities/ProdutoTestes.cs`
  - `UnitTests/Application/Validators/ValidatorsTests.cs`
  - `UnitTests/Application/Commands/CreateProdutoCommandHandlerTests.cs`, `UpdateProdutoCommandHandlerTests.cs` e `DeleteProdutoCommandHandlerTests.cs`
  - `UnitTests/Application/Queries/QueryHandlersTests.cs`: SKU nas consultas de produto
  - `E2ETests/ProdutoEstoqueE2ETests.cs`: novo teste, separado do `FluxoCompleto`
- **Critérios de aceite:**
  - [ ] `dotnet test` passa com os novos cenários e os testes existentes.
  - [ ] O PR traz o resultado da conferência em MySQL.

### TASK-08: Testes do front-end

- **Repositório:** `GerenciadorDePedidosFront`
- **Camada:** Testes
- **Depende de:** TASK-05, TASK-06
- **O que fazer:**
  - Incluir `sku` no `productForm.setValue(...)` do teste de criação existente (linha 129), que falha se faltar um controle.
  - Criação: SKU digitado em minúsculas é enviado em maiúsculas; vazio não é enviado.
  - Edição: o campo vem preenchido, e limpá-lo envia `sku: ''`.
  - Formato inválido não dispara requisição.
  - Listagem: mostra o SKU e "—" para produto sem código.
- **Onde mexer:**
  - `src/app/features/products/pages/product-list/product-list.component.spec.ts`
- **Critérios de aceite:**
  - [ ] `ng test` e `ng build` passam.

## Cobertura dos requisitos

| Requisito | Tasks |
|---|---|
| RN01 SKU opcional | 01, 02, 05, 07 |
| RN02 Formato e normalização | 02, 05, 07, 08 |
| RN03 SKU único | 01, 02, 03, 07 |
| RN04 Busca por nome ou SKU | 04, 06, 07 |
| Front: campo no formulário | 05, 08 |
| Front: coluna na listagem | 06, 08 |
| Critério: migration com índice único | 01, 07 |
| Critério: testes unitários | 07, 08 |

## Fora do escopo

- Gerar SKU automaticamente ou preencher o dos produtos existentes.
- SKU nos relatórios CSV/PDF, no dashboard, nos alertas, nas movimentações e nos itens do pedido.
- Buscar movimentações de estoque por SKU.
- Reativar produtos excluídos.
