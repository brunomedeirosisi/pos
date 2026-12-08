# Atualização dos instaladores — 08/12/2026

Os pacotes Loja e Nuvem `1.0.0-store.6` incorporam a árvore de trabalho atual. O Principal declara compatibilidade com `1.0.0-store.5`; os pacotes anteriores foram preservados.

A imagem da API inclui as migrações de análises de pagamentos e sincronização dos históricos, além das anteriores. A interface inclui ordenação cronológica, horários conhecidos, paginação estável e atualização automática dos históricos em PT-BR/EN. O intervalo de atualização usa o padrão de 15 segundos do Dockerfile. Os dois ZIPs incluem os guias `history-synchronization.md` e `dashboard-payments.md`. O pacote Nuvem fornece o cliente Windows; a aplicação é servida pelo servidor HTTPS existente.

As migrações são aplicadas ao iniciar a API. Reserve manutenção para preenchimento de metadados e criação de índices. Para atualizar um Principal anterior à store.5, avance primeiro pelos pacotes compatíveis conforme o guia de uso.

Evidências desta distribuição:

- [Instalação nova](../test-evidence/installer-store-20261208.json): duas sessões HTTPS, paginação dos históricos com snapshot e instante de emissão, vendas, estoque, agentes por destino, backup automático, réplica e persistência após recriar a API.
- [Atualização store.5 → store.6](../test-evidence/installer-upgrade-20261208.json): SQL anterior real, imagens carregadas dos arquivos, backup prévio e preservação de sessão, venda, saldo, movimentos, credencial, solicitações e conteúdo dos recibos.
- [Recuperação na imagem final](../test-evidence/installer-recovery-20261208.json): 12 verificações, incluindo restauração real, rollback e reatribuição dos metadados de histórico ao cluster de destino sem alterar os instantes de emissão.
- [Fontes nas imagens](../test-evidence/installer-source-20261208.json): 19 arquivos SQL/contrato comparados por SHA256 com as fontes atuais e presença da interface de sincronização nos dois idiomas.
- [Pacotes finais](../test-evidence/installer-packages-20261208.json): manifesto e conteúdo dos ZIPs, hashes externos, scripts, documentação, imagens e preservação dos containers da aplicação. Os builds passaram em 137 verificações Windows e quatro contratos de backup; os 15 testes HTTPS também passaram.

Os testes usaram projetos e volumes descartáveis. A rede dos ensaios de loja usou `POS_SMOKE_SUBNET_PREFIX=192.168.247.` porque a faixa padrão estava ocupada por outro projeto. A instalação nova reutilizou as imagens já carregadas; o ensaio de atualização carregou os arquivos dos dois pacotes. A impressão física foi simulada. Os pacotes registram alterações locais (`sourceWasDirty=true`) e ausência de assinatura comercial (`codeSigned=false`).

Distribua os ZIPs completos e seus arquivos `.sha256` em `artifacts/POS-Loja-1.0.0-store.6.zip` e `artifacts/POS-Nuvem-1.0.0-store.6.zip`. O fluxo de atualização do Principal está em [USO.md](../instalacao/USO.md#8-atualizar-ou-desativar).
