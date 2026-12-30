# F.O.L.I.A. — Frente Operacional de Logística, Infraestrutura e Apoio

## O que é
Plataforma web para a SSP/BA em que órgãos/unidades montam o planejamento de estruturas de eventos
usando itens do Relatório de Custos de Composições da SSP/BA, com desconto dos lotes das Atas de
Registro de Preços, e a plataforma gera a planilha de fiscalização da implementação.

## Stack e hospedagem
- Front-end publicado no GitHub (usuário dglicitacaoba-sketch), arquivos soltos na raiz.
- Firebase (projeto `folia-ssp-eeb47`) para autenticação e banco de dados.
- Requisito: hospedagem gratuita.

## Fluxo do pedido
1. A unidade informa a Ata de RP, a quantidade de dias e as estruturas (modelo ou nova) com suas composições.
2. O desconto é herdado do lote.
3. Consolidação do valor a sacar das atas.
4. Geração da planilha de fiscalização.

## Regras de negócio já decididas
- O desconto pertence ao LOTE (não à ata). A ata agrupa lotes de um mesmo fornecedor/CNPJ.
- Só lotes homologados entram no pedido.
- O desconto do lote incide em TODOS os itens, inclusive nos de tempo (diária/turno: vigilância, limpeza, apoio), conforme TR 5.6.1.1 e 5.6.1.3.
  Os itens de tempo só não usam a fórmula de unidades equivalentes 50 + dias + 35 (TR 7.1.1.1.2.11). (Corrigido em 30/12/2026; antes o Grupo II ficava sem desconto.)
- Pedidos antigos guardam a regra em `regraCalculo` (ausente = regra anterior). Não recalcular valores salvos sem ação do autor ou do gestor.

## Acesso e papéis
- Login individual por e-mail (um usuário por pessoa, não por unidade).
- Um usuário não altera informações de outros.
- Colegas da mesma unidade veem os pedidos uns dos outros; a unidade pode editar o pedido até a aprovação.
- CLIC e CPLAM acompanham e aprovam o pedido.
- A própria unidade demandante libera a OS e designa os fiscais.
- Depois, a CLIC recebe o processo SEI para encaminhar o saque (execução).

## Documentos de referência (pasta docs-referencia/, fora do Git)
- TABELA_SSP_CONSOLIDACAO_RETIFICADA (tabela de composições)
- Orçamentos sintéticos: PCBOM Tipo I, PCBOM Tipo IV, PEOBOM, Central de Distribuição
- Relação de Documentos — Execução dos Serviços — OS (checklist)

## Publicação no GitHub
- Publicar sempre pelo script: `.\ferramentas\publicar.ps1 "descrição"` (ou Terminal > Run Task > "Publicar no GitHub").
- A trava `ferramentas/hooks/pre-commit` bloqueia PDFs, credenciais e JavaScript quebrado. Ela é ativada por
  `git config core.hooksPath ferramentas/hooks`, que o script já executa.
- `node ferramentas/verificar.js` confere a sintaxe dos JS, os JSON e os arquivos citados nas páginas HTML.

## Como trabalhar comigo
- Sou aprendiz: oriente passo a passo, completo, dizendo exatamente onde cada código vai
  e o que NÃO fazer.
- Não remova nem substitua funcionalidades existentes sem me avisar antes.
- Não afirme que algo funciona sem teste; diga como eu testo.
- Prefira soluções gratuitas.
- Nunca coloque credenciais privadas (service account) nem documentos institucionais no repositório.
