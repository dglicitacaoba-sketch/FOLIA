# F.O.L.I.A. — Frente Operacional de Logística, Infraestrutura e Apoio

Plataforma web para os órgãos do Sistema Estadual de Segurança Pública da Bahia elaborarem pedidos de estruturas provisórias contra as Atas de Registro de Preços da SSP/BA, consolidarem o valor a sacar por ata e gerarem a planilha de fiscalização.

Base normativa: Termo de Referência de Estruturas Provisórias (proc. 020.16859.2026.0006453-43) e Tabela Consolidada de Composições SSP/BA (CEIRF).

## Arquitetura

- **Site:** GitHub Pages, com arquivos estáticos na raiz.
- **Login e dados:** Firebase, no plano Spark gratuito.
  - Authentication por e-mail e senha.
  - Cloud Firestore na região southamerica-east1.
- **Segurança:** as regras ficam em `firestore.rules`, coladas no console do Firebase. O arquivo fica no repositório só como cópia versionada (as regras não são segredo; a proteção vem do conteúdo delas). Alterar o arquivo não muda nada no Firebase: é preciso colar e publicar no console.

| Arquivo | Função |
| --- | --- |
| `index.html` | Página e visual |
| `app.js` | Telas: acesso, pedido, pedidos, consolidação, atas, usuários, histórico, catálogo e planilhas |
| `calc.js` | Motor de cálculo (regras do TR) |
| `dados.js` | Catálogo (409 composições), 36 lotes, 4 estruturas-modelo, órgãos e regras |
| `nuvem.js` | Firebase SDK 13.3.0 empacotado, mais a configuração do projeto folia-ssp-eeb47 |
| `xlsx.full.min.js` | SheetJS 0.18.5 (Apache 2.0) |
| `leaflet.js`, `leaflet.css` | Leaflet 1.9.4 (BSD-2), mapas |

## Perfis

| Perfil | Pode |
| --- | --- |
| Unidade | Criar pedidos da própria unidade e editá-los até a aprovação (só o autor). Ver os pedidos da unidade. Depois da aprovação, registrar a OS e designar os fiscais (qualquer usuário da unidade). |
| Gestor (CLIC/CPLAM) | Acompanhar e aprovar pedidos, mudar a situação, aprovar usuários, cadastrar lotes e atas, consolidar e ver o histórico. Não registra a OS nem designa fiscais. |
| Fiscal | Ver os pedidos para os quais foi designado e gerar a planilha de fiscalização. |
| Consulta | Ver todos os pedidos, a consolidação e o dashboard. |
| Governança | Somente leitura de tudo: dashboard, pedidos, consolidação, lotes, atas, usuários e histórico. Não altera nenhum dado. |

O **dashboard** está disponível para todos os perfis, e cada perfil vê apenas os pedidos que pode ler.
- **Indicadores e filtros:** indicadores principais e filtros por órgão, lote, situação, município e período.
- **Alertas de governança.**
- **Mapa das estruturas:** cada estrutura do pedido pode ser marcada no mapa. O mapa usa Leaflet (BSD-2) com OpenStreetMap.
- **Gráficos:** valor por órgão e por município, estruturas mais demandadas e comprometimento do valor registrado de cada lote.
- **Planilha:** o mapeamento das estruturas pode ser baixado em .xlsx.

## Lote, ata e desconto

- **O desconto pertence ao lote.**
  - Há 36 lotes do PE 44/2026, com identificador fixo `lote-01` a `lote-36`, o que impede duplicidade.
  - O pedido escolhe o lote e herda dele o desconto, o fornecedor e o CNPJ.
- **A ata reúne um ou mais lotes de um mesmo fornecedor.** Ela herda o fornecedor e o CNPJ dos lotes.
  - Um lote só pode estar em uma ata ativa.
  - O banco recusa pedidos cujo desconto não seja igual ao desconto atual do lote.
- **Estruturas-modelo:** são 16, lidas das planilhas ORÇA SIN assinadas.
  - Os itens cujo código não está na tabela consolidada ficam fora do modelo e aparecem como pendência para validação da CEIRF.

## Local das estruturas

O local de cada estrutura fica no campo `locais` do pedido, com latitude, longitude, forma de marcação (toque no mapa, GPS ou coordenadas digitadas), precisão do GPS, quem marcou, o perfil de quem marcou e a data e hora.

| Quem marca | Quando |
| --- | --- |
| Autor do pedido (unidade) | Rascunho ou enviado |
| Fiscal designado | Enviado, aprovado ou em fiscalização. Só pode alterar os locais; o banco recusa qualquer outra alteração. |
| Gestor (CLIC/CPLAM) | Até o pedido ser encerrado ou cancelado |

## Papéis institucionais

- **CLIC e CPLAM (perfil Gestor):** acompanham e aprovam o pedido. A CLIC recebe, posteriormente, o processo SEI para encaminhar o saque (execução).
- **Unidade demandante:** expede a OS e designa os fiscais, depois da aprovação. Na plataforma, registra o número e a data da OS e escolhe os fiscais entre os usuários com perfil "Fiscal" ativos.
- **Fiscalização técnica:** cabe à CEIRF ou ao setor de engenharia da unidade participante (TR 7.1.1.1.2, I).
- **Fiscalização setorial:** é indicada pela unidade demandante e designada na OS (TR 7.1.1.1.2, III).

## Situação do pedido

Rascunho → Enviado para aprovação → Aprovado (CLIC/CPLAM) → Em fiscalização → Encerrado. Também pode ser Cancelado. A OS e os fiscais são registrados pela unidade com o pedido Aprovado ou Em fiscalização.

## Regras de cálculo

- **Grupo I (unidade física):**
  - PU contratado = ARRED(PU c/ BDI × (1 − desconto); 2)
  - Valor = ARRED(Qtd × PU contratado ÷ 100 × (50 + dias + 35); 2)
  - Mínimo de 3 dias.
- **Grupo II (diária ou turno):** PU contratado = ARRED(PU c/ BDI × (1 − desconto); 2) e Valor = ARRED(Qtd × PU contratado; 2), sem a fórmula 50 + dias + 35 (TR 5.6.1.1, 5.6.1.3 e 7.1.1.1.2.11).
- **Regra de cálculo por pedido (`regraCalculo`):** pedidos salvos antes dessa correção não têm o campo e continuam pela regra anterior (Grupo II sem desconto), para que nenhum valor mude sozinho. Ao serem salvos de novo pelo autor, ou recalculados pelo gestor em "Gerir", passam a `regraCalculo: 2` (regra do TR). Pedidos novos já nascem com `regraCalculo: 2`.
- **Cópia de segurança:** Gestor e Governança têm, no Dashboard, o botão "Exportar cópia de segurança", que baixa pedidos, lotes, atas e usuários em JSON (contém nomes e e-mails: guardar em local restrito).
- **CHP/CHI:** classificação pendente; não somam.

## Manual do usuário

O manual fica em `manual.html`, com as imagens `manual_*.webp`, todos na raiz do repositório. O botão "Manual", no cabeçalho, abre o manual em nova aba e aparece também antes do login.
