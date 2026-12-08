# Históricos cronológicos e sincronização / Chronological history synchronization

Vendas, pagamentos globais, compras/pagamentos do cliente e sua linha do tempo reutilizam `useListQuery`, React Query, os endpoints `/api/v1/lists/*`, os filtros, as tabelas e a paginação existentes. Não há nova dependência, conexão persistente, fila ou serviço de distribuição de eventos. A arquitetura já usava consultas HTTP e React Query; polling atende às sessões em computadores e instâncias diferentes consultando o mesmo PostgreSQL, sem acrescentar infraestrutura de WebSocket/SSE.

## Datas e ordenação

A data comercial continua em `sale.emission_date` ou `customer_payment.payment_date`, como `DATE`. A migration `20261208_001_history_sync.sql` acrescenta `issued_at TIMESTAMPTZ` opcional para o instante conhecido de emissão. A ordenação padrão no servidor é **data comercial DESC, issued_at DESC NULLS LAST, UUID DESC**, antes de paginar. A linha do tempo usa o mesmo critério, com o tipo do registro antes do UUID para desempatar entre tabelas. A ordenação ascendente explícita dos pagamentos continua disponível. Consultas antigas de vendas/pagamentos e relatórios reutilizam o mesmo critério.

Para operações nativas com timestamp no mesmo dia comercial, a migration preserva o instante existente (`paid_at` da venda ou `created_at` do recebimento manual). Um trigger captura esse instante em novos registros. Não se usa timestamp de cancelamento/atualização para ordenar. A precisão completa do PostgreSQL participa da consulta, inclusive microssegundos; a interface mostra segundos no fuso da loja/banco, em **dd/MM/yyyy HH:mm:ss**, tanto em PT-BR quanto em EN.

DBFs de vendas (`VENDAS`/`PEDIDOS`), recebimentos `legacy` e operações retroativas cujo timestamp pertence a outro dia conservam `issued_at = NULL`. São exibidos com a data original e **horário não informado / time unavailable**, sem atribuir meia-noite ou transportar o horário atual para um dia anterior. No mesmo dia, horários conhecidos vêm antes dos desconhecidos; os desconhecidos são desempatados pelo UUID. Essa regra não permite descobrir o horário histórico real, que não foi armazenado. `paid_at`, `created_at`, datas comerciais, valores e regras de saldo são preservados.

## Atualização e interação

O intervalo padrão é **15 segundos**. `VITE_HISTORY_POLL_INTERVAL_MS` permite configurar entre 10 e 30 segundos na compilação do frontend; valores inválidos usam 15 segundos e valores maiores são limitados a 30 segundos. No Compose de desenvolvimento a variável de `.env` é passada como argumento de build. Para imagens próprias, use `--build-arg VITE_HISTORY_POLL_INTERVAL_MS=20000`. Recompile/recrie o frontend após mudar esse valor; uma variável adicionada somente ao container Nginx já compilado não altera o bundle.

React Query compartilha cache e requisições em andamento, preserva referências de registros inalterados e mantém apenas a página solicitada no payload. As duas tabelas de pagamentos do cliente usam uma única consulta e controles. O polling para enquanto a aba está oculta; recuperar visibilidade, foco da janela ou conexão revalida a consulta atual. Falhas temporárias preservam os registros visíveis, oferecem retry e reduzem a frequência de tentativas, até 120 segundos. Desmontar o componente remove timers/listeners. Sinais de cancelamento descartam respostas de filtros/páginas anteriores; o ciclo de sessão existente aborta requisições em logout/login.

Na primeira página, respostas novas são incorporadas automaticamente se a tela estiver no início e sem interação. Formulários, modais, controles da tabela e rolagem além de 160 pixels adiam a substituição. Alterações adiadas permanecem sinalizadas mesmo após fechar o modal, até o operador selecionar **ver mais recentes / show latest**. O botão mantém filtros, pesquisa e tamanho de página e retorna à primeira página com uma consulta atualizada. Não fecha modais nem limpa rascunhos. Em páginas antigas, mudanças de composição são adiadas; alterações de conteúdo com os mesmos IDs/ordem podem ser aplicadas sem deslocar linhas quando não há interação. Os estados disponíveis são Sincronizado, Atualizando, Conexão interrompida e Tentando reconectar, com traduções EN.

## Paginação estável e API

Históricos retornam estes metadados adicionais, sem alterar os campos de paginação existentes:

| Campo | Uso |
| --- | --- |
| `historySnapshot` | Token opaco do recorte de inserções; reenviar ao navegar por páginas antigas. |
| `pendingItems` | Quantidade de inserções já confirmadas, correspondentes aos filtros/permissões atuais, fora desse recorte. |
| `timeZone` | Fuso do banco/loja para exibir os instantes conhecidos. |
| `items[].issued_at` | Instante conhecido, ou `null` quando só existe data. Na linha do tempo também consta nos detalhes de venda/pagamento. |

Os recursos são `sales`, `payments`, `customer-sales`, `customer-payments` e `customer-activity`. A primeira página omite `historySnapshot` para obter o recorte atual. A navegação subsequente reutiliza o token da página efetivamente exibida; mudar filtros ou voltar à primeira página abre um novo recorte. O backend valida o token e retorna HTTP 400 para snapshots malformados.

Cada venda/recebimento recebe um `history_xid XID8` de inserção. `pg_current_snapshot()` e `pg_visible_in_snapshot()` limitam a participação nas páginas, inclusive excluindo transações que estavam em andamento ao abrir o recorte e confirmaram depois. Isso evita duplicidades/omissões causadas por inserções recentes **ou retroativas**, sem manter transações/conexões abertas entre requisições e sem depender do relógio do navegador. Consultas continuam retornando apenas dados confirmados. A contagem, os itens e o número de novas inserções usam o mesmo snapshot de leitura SQL.

O recorte fixa a participação de **inserções**, não congela versões históricas de dados. Status, exclusões, permissões e saldos continuam sendo consultados no estado atual. Cancelamentos removem recebimentos dos históricos ativos conforme as regras existentes; o histórico global mantém o registro cancelado. Se isso modificar a composição de uma página antiga, a apresentação aguarda o botão de atualização. Ao navegar explicitamente, os dados são revalidados e páginas inexistentes são ajustadas. O total financeiro global do cliente permanece atual; totais filtrados/contagens refletem o recorte listado. Não se promete uma exportação histórica imutável entre páginas.

As requisições reutilizam autenticação por cookie e permissões de cada recurso; o token não concede autorização. A linha do tempo exclui vendas para quem não possui `sales:read`, inclusive em contagens de pendências. HTTP 401/403 interrompe polling e remove os registros restritos da apresentação; os limites de sessão e a validação de permissões no servidor permanecem ativos. Não existem notificações financeiras públicas ou dados transmitidos para sessões sem autorização. Múltiplas instâncias HTTP funcionam com o mesmo banco, sem estado de eventos em memória.

## Implantação, recuperação e seed

O servidor aplica a migration na inicialização; `npm run migrate` também está disponível. O schema inicial contém as mesmas colunas, triggers e índices por data/instante/UUID, cliente e responsável. A migration preenche metadados para registros existentes e é idempotente. Reserve a janela de atualização adequada ao tamanho das tabelas: preenchimento e criação inicial dos índices podem bloquear escritas durante a migration transacional.

`history_xid` é metadado do cluster PostgreSQL, sem significado financeiro. A restauração gerenciada reaplica migrations, revoga sessões e reatribui esses identificadores ao cluster de destino, preservando instantes e valores. Após restauração externa ou cópia para outro cluster, execute, antes de liberar sessões, `UPDATE sale SET history_xid=pg_current_xact_id(); UPDATE customer_payment SET history_xid=pg_current_xact_id();`, revogue as sessões anteriores e reabra os históricos. Tokens de navegação não devem ser reutilizados entre bancos/restaurações.

**Não é necessário alterar ou reexecutar seeds.** Os defaults/triggers cobrem fixtures, seeds e inserções existentes. Transações demonstrativas antigas continuam com data sem horário quando não há informação confiável.

## Testes

`backend/test/integration/history-sync.test.ts` usa PostgreSQL real e cookies de sessões independentes: ordenação de microssegundos/UUID, filtros, páginas, inserções retroativas, transações pendentes/rollback, vendas/recebimentos/cancelamentos reais, concorrência entre operadores, restrições/revogação de permissões, snapshots inválidos, rajada de 2.000 pagamentos e migration repetida. `frontend/src/hooks/useHistorySync.test.tsx` cobre os dois idiomas, atualização automática, estabilidade dos nós, interação/modal/rolagem, recorte, foco, aba oculta, offline/reconexão, erros, permissões, respostas antigas, consultas compartilhadas e desmontagem. As suítes existentes continuam verificando os fluxos de venda/pagamento. Veja [como executar em Docker](testing-docker.md).

## English

Sales, global payment history and customer histories reuse the existing HTTP lists, React Query cache, filters and pagination. Visible tabs poll every 15 seconds (build-time configurable from 10–30 seconds), refresh on focus/reconnection and retain data during transient failures. Updates preserve filters, drafts, dialogs and scroll. The first page refreshes automatically when idle; deferred changes have a translated “show latest” action. Older pages keep their insertion snapshot and report matching new records.

Ordering uses the original business day, known `issued_at` at full PostgreSQL precision, and UUID. Known times display as `dd/MM/yyyy HH:mm:ss` in the database/store timezone in both languages. Imported and backdated date-only transactions retain their original date and an explicit unknown-time label. Insertion transaction snapshots prevent newly committed or backdated records from shifting page membership. Current statuses, balances and permissions are always authoritative. No new dependency or seed execution is required; apply the included migration when deploying.
