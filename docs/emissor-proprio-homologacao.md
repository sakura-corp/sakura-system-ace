# Emissor próprio — roteiro de homologação (H1–H5 e NT 009)

Pra **quem testa no PC**. Tudo em **homologação** (Produção Restrita da NFS-e Nacional e
homologação da SEFAZ-SP), no banco de teste (`ssace-teste`), com dados inventados. **Nunca em
produção**: o script recusa loja em produção e só conhece endereços de homologação. A loja de
verdade segue na Focus. Parâmetros fiscais e o que depende do contador:
`docs/emissor-proprio-parametros.md`.

## 0. Antes de começar (uma vez)

Marque cada item; se algum faltar, **pare** e peça pra dona (não adivinhe).

- [ ] Node instalado e o repositório atualizado (`git pull`, `npm ci`).
- [ ] Arquivo `.env` na raiz com **`VITE_SUPABASE_URL`** e **`VITE_SUPABASE_ANON_KEY`** do
      `ssace-teste` (os mesmos do programa de teste). O dry-run (passo 1) **não** precisa dele.
- [ ] Uma loja de teste com: ambiente **homologação**, CNPJ, inscrição estadual e município
      cadastrados, e a flag de teste do emissor próprio ligada.
- [ ] No cofre do banco de teste: o certificado A1 de homologação da loja. CSC / ID Token de
      homologação: com os dois, o QR Code sai na versão 2; sem nenhum, na versão 3, que não usa
      CSC (só depois de o porteiro com essa mudança ser publicado). Só um dos dois recusa. O
      script não lê o cofre: quem lê é o porteiro `emissor-proprio`.
- [ ] Variáveis de ambiente do terminal, **só os nomes** (os valores a dona passa; **nunca**
      escreva senha no comando nem no histórico):
      `SSACE_TESTE_USUARIO`, `SSACE_TESTE_SENHA`, `SSACE_TESTE_LOJA_ID`.
- [ ] Opcional: `EMISSOR_AUTOCORRECAO=off` desliga a autocorreção de leiaute (ligada por padrão).

## 1. Ensaio seco (sem rede, sem variável, sem risco)

```
node scripts/rodar-homologacao-emissor-proprio.mjs --dry-run
```

**Deve aparecer:** `Tudo certo` e, nas linhas H1, H2 e H3, `XML validado (dry-run)`; H4 e H5
como `Não rodou` (só existem contra o servidor). Os casos de peça (P1 a P6) estão na seção 2d.
Código de saída `0`. Se aparecer `Urgente`,
leia a frase do caso: ela diz o campo (por exemplo `infDPS: falta <indDest>`). Este passo roda
sozinho em cada PR (teste `scripts/validar-xml-emissor-proprio.test.ts`).

**XSD oficial (opcional):** com o esquema do governo numa pasta local (não vai pro repositório),

```
node scripts/rodar-homologacao-emissor-proprio.mjs --dry-run --xsd-dps=CAMINHO/DPS.xsd --xsd-nfce=CAMINHO/nfe.xsd
```

roda também `xmllint --schema` em cada caso. Sem os arquivos, vale só a conferência de
estrutura (ordem, obrigatórios, formato, Id e chave coerentes), explicada no cabeçalho de
`scripts/validar-xml-emissor-proprio.mjs`.

## 1b. A conexão com a SEFAZ-SP (antes do H1)

```
node scripts/diagnosticar-cadeia-sefaz.mjs
```

Só abre e fecha a conexão segura: não usa certificado da loja, não faz login, não manda nota.
**Deve aparecer:** `Sem a raiz da ICP-Brasil: NÃO fecha`, `Com a raiz da ICP-Brasil: fecha`, `Só com a
raiz da ICP-Brasil: fecha` e, no fim, `Pode rodar o H1`. Sem essa última frase, **não rode o H1**: copie
o texto inteiro e mande de volta.

**Tem que ser no PC.** Na nuvem, ou em PC com antivírus que inspeciona a internet, um intermediário
responde no lugar da SEFAZ. Se o Node confia nele, a conexão "fecha" e o script diz que isso **não
prova nada** (código de saída 2); se não confia, diz que o certificado não foi aceito (código 1) e o
"emitido por" traz o nome dele. Pelo mesmo motivo, H1 a H5 e P1 a P6 não rodam da nuvem.

**A variável `NODE_TLS_REJECT_UNAUTHORIZED`** (#1436): com ela em `0`, o Node deixa de conferir quem está do
outro lado. O programa e o roteiro conferem a SEFAZ mesmo assim, e o roteiro ainda para antes do login
com `TRAVADO`. Se aparecer, apague a variável do computador e abra o terminal de novo.

## 1c. Ensaio do serviço de ponta a ponta (sem rede, sem banco)

```
npx vitest run scripts/ensaio-servico-emissor-proprio.test.ts scripts/nota-duplicada-emissor-proprio.test.ts
```

O ensaio seco (passo 1) só confere o XML de quem emite. Este roda o ciclo todo (H2 a H5 e, com a trava
ligada só ali, H6 e H7) no porteiro de verdade, com certificado, banco e SEFAZ **de mentira**: monta,
assina, "autoriza", consulta e cancela. Prova que as nossas peças se encaixam e que o H7 cancela só a nota do H6.
**Não prova** que o governo aceita: isso é a seção 2b, depois da Release 4.

## 1d. Quando a resposta da SEFAZ se perde

A internet pode cair depois de a SEFAZ autorizar. O programa guarda a nota **antes** de enviar e, sem
resposta clara, troca o "Confirmar emissão" por "Conferir de novo", que pergunta à SEFAZ pela chave da NFC-e
ou pelo Id da DPS (`GET /dps/{id}`, Manual de Contribuintes, Emissor Público API v1.0). Só volta a oferecer a emissão se a SEFAZ
disser que a nota não existe, e só 10 minutos depois do envio.

**A provar em homologação** (precisa do porteiro publicado no banco de teste): emitir, desligar a internet logo depois do
clique, religar e clicar em "Conferir de novo". Anotar o que a SEFIN responde, palavra por palavra, quando a DPS
**não existe**: o programa só acredita num 404 que traga um código `E...`; com outro formato, a nota
de teste fica pendente em vez de liberar.

## 2. Rodada de verdade (homologação)

```
node scripts/rodar-homologacao-emissor-proprio.mjs --confirmar-token-homologacao
```

`--confirmar-token-homologacao` é a sua afirmação de que o token guardado é o de homologação;
sem ela o script **para** antes de emitir. O script também para sozinho se a loja estiver em
produção, se existir nota fora da loja de exemplo, ou se o endereço não for de homologação.

### O que cada caso faz e o que deve aparecer

| Caso | O que faz | Deve aparecer | Se não |
|---|---|---|---|
| **H1** | NFC-e de peça (balcão, sem documento do cliente) | `Passou` (autorizada, com chave de 44 dígitos) | `Bloqueado por credencial`: CSC pela metade no cofre, ou porteiro antigo sem CSC (avisar a dona). Recusa com número de rejeição: copiar a frase inteira. **1119, 1026 ou 1037**: a causa é o XML do H1 (sem `IBSCBSTot` e com alíquota zero), não a conexão |
| **H2** | NFS-e Nacional com tomador (CST 000 / cClassTrib 000001 / cIndOp 050101, `indDest` 0, `finNFSe` 0) | `Passou` (autorizada) | `Falhou` com `E1235`: leiaute (copiar o texto); `E0239`/`E0187`: tomador/endereço |
| **H3** | NFS-e Nacional sem tomador | `Passou` (autorizada sem tomador) | idem H2 |
| **H4** | **Cancela a nota do H2** (esse é o jeito de cancelar a nota de teste) | `Passou` (cancelamento confirmado) | `Não rodou (depende do H2)` se o H2 não autorizou: não é falha |
| **H5** | Consulta a nota do H2 pela chave (50 dígitos; série da DPS nas posições 41–45) | `Passou` (a consulta devolve a nota) | idem H4. Está depois do H4 no arquivo: a nota pode já aparecer cancelada |

### NT 009 (o que o roteiro prova)

- **`indDest`** (obrigatório no `infDPS`, depois do tomador e antes do serviço): está em H2 e H3.
  Uma DPS sem ele é recusada com `Element serv: This element is not expected. Expected is (indDest)`.
- **`finNFSe`**: vai `0` em homologação (H2 e H3). Em produção só com a trava
  `fin_nfse_em_producao` — **desligada**, e continua desligada até o sim da dona e do contador.
- **Campos "da reforma" ainda não implementados** (`indFinal` etc.): se a próxima recusa falar
  deles, **copie a mensagem e pare** (ver `docs/emissor-proprio-parametros.md`, NT-6).

### Notas de teste e como cancelar

- Só a nota do H2 é cancelada pelo roteiro (H4). As do H1 e do H3 ficam como estão: em
  homologação **não têm valor fiscal** (o XML do H1 diz isso no nome do produto).
- Se a rodada parou depois do H2 e antes do H4, rode a rodada de novo: cada rodada emite uma nota
  nova e cancela a **dela**. A nota antiga fica sem valor fiscal em homologação; não há botão
  de cancelar no programa pro emissor próprio.
- Nunca cancele nem consulte nota de loja de verdade por este script.

## 2b. Quando a Release 4 sair: rodar o H6 e o H7 (campos novos do Simples)

A Release 4 da NT 009 é a que passa a aceitar `regApIBSCBSSN` e `cAtvSN`. **Em 24/12/2026 ela
ainda não tinha saído** (o H6 foi recusado com `E1235` só nesses dois campos). **Nada muda em
produção**: a loja segue na Focus e a trava do código fica desligada.

**Primeira coisa a testar quando ela entrar:** o servidor pode passar a **exigir** os dois campos. No
Anexo VI v1.04.02, "a partir de 2027" é do grupo `IBSCBS` dos optantes do Simples; as regras 319 e
455, que obrigam `regApIBSCBSSN` e `cAtvSN`, não trazem data. A rodada do passo 3 responde: ela
manda o **H2 sem** os campos e o **H6 com** eles. H2 recusado pedindo um deles = a exigência já vale
(anotar a mensagem e avisar a dona: a DPS sem os campos deixou de servir).

Precisa de rede até o gov.br e até a homologação, do `.env` do **banco de teste** e das três
variáveis do passo 0.

### Passo 1: a Release saiu? (só lê páginas públicas)

```
node scripts/verificar-release4-nfse.mjs
```

Vale a linha **`Resultado (homologação)`**; a de produção é só informação.

| O que diz | Código de saída | O que fazer |
|---|---|---|
| `A Release 4 ainda não saiu` | 2 | parar; rodar de novo outro dia. O H6 seria recusado com certeza |
| `SAIU e bate com o nosso: pode rodar o H6` | 0 | ir pro passo 2 |
| `NÃO rode o H6` + a lista do que mudou | 3 | **não rodar**. Cada linha diz o que mudar; mudar com teste primeiro e repetir o passo 1 |
| `Não deu pra saber` | 1 | rede, portal ou formato de esquema novo: ler a mensagem; não rodar |

Se a linha for `cAtvSN não aceita "7"`: o valor muda em `PERFIS_SIMPLES`
(`src/lib/emissorProprio.ts`). O espelho do script (`PERFIS_NT009`) muda junto; o teste
`scripts/validar-xml-emissor-proprio.test.ts` reprova enquanto os dois não forem iguais, e os
testes que esperam `<cAtvSN>7</cAtvSN>` mudam na mesma hora. O Anexo VI v1.04.02 escreve o código
com dois dígitos (`07`), então isso é bem possível.

### Passo 2: ensaio seco (sem rede)

```
node scripts/rodar-homologacao-emissor-proprio.mjs --dry-run
```

**Deve aparecer:** `Tudo certo`, com o H6 em `XML validado`. Tendo o XSD novo numa pasta (baixado
do portal, **fora do repositório**), somar `--xsd-dps=CAMINHO/DPS_v1.02.xsd`.

### Passo 3: rodada de verdade, só em homologação

```
node scripts/rodar-homologacao-emissor-proprio.mjs --confirmar-token-homologacao --com-campos-nt009 --perfil=anexo3_sem_fator_r
```

A opção liga os campos **só nesta execução** (recusa sem `--perfil=` e se o caso não for `tpAmb` 2);
nenhuma trava é ligada no código. O perfil entrega `regApIBSCBSSN` 1 e `cAtvSN` 7.

**Deve aparecer:** H6 `Passou`, com `XML enviado com regApIBSCBSSN, cAtvSN e cIndOp` na linha, e
H7 `Passou` (cancela só a nota do H6). H2 a H5 passam como antes (se o H2 falhar, ver o quadro do começo desta seção); o H1 é a NFC-e, outro assunto
(se ele falhar, o relatório fica vermelho mesmo com H6 e H7 certos).

| O que aparece no H6 | O que fazer |
|---|---|
| `E1235` citando `regApIBSCBSSN` ou `cAtvSN` (ex.: "era esperado `regEspTrib`") | o XSD saiu mas o **servidor ainda não foi atualizado**: não mexer no XML; copiar a mensagem inteira e repetir o passo 3 outro dia |
| a mesma recusa dias depois, com o cronograma do portal dizendo que a Release 4 foi implantada | abrir chamado no portal da NFS-e com a mensagem; não ligar a trava |
| outra recusa (outro código ou outro campo) | copiar a mensagem inteira e parar; não trocar código fiscal por conta própria |
| `XML sem ...: não enviado` | defeito nosso: nada foi enviado; consertar com teste |
| H6 `Passou` e H7 falhou | a nota do H6 fica em homologação, sem valor fiscal; copiar a recusa do H7 |

**Só dê por feito** com H6 e H7 `Passou`. Produção não é tocada.

## 2c. Antes da 1ª emissão real — XML de homologação pro contador

O contador confere o **XML** antes de qualquer emissão real. Este modo monta e salva o XML do H6
(campos novos da NT 009, perfil Anexo III sem Fator R) **sem enviar a lugar nenhum**: não faz
login, não lê o cadastro, não abre conexão (um teste prova isso), e só usa dados inventados.

### Gerar

```
node scripts/rodar-homologacao-emissor-proprio.mjs --so-gerar --perfil=anexo3_sem_fator_r
```

Sem `--perfil=` o comando recusa. Opcional: `--saida=PASTA` (padrão: `xml-para-o-contador/`, que o
Git ignora). Saem **dois arquivos**, um por caso do `cIndOp`:

- `NFSe-DPS-homologacao-Simples-Anexo-III-sem-Fator-R-cIndOp-050101-dentro-do-municipio.xml`
- `NFSe-DPS-homologacao-Simples-Anexo-III-sem-Fator-R-cIndOp-050102-fora-do-municipio.xml`

Cada um é validado (estrutura da DPS 1.02, os 3 campos presentes, `cIndOp` coerente com o local
da prestação, `tpAmb` 2) antes de ser gravado; se algo reprovar, nada é gravado.

### O que ele vê e o que NÃO vê

- O XML é de **exemplo**: CNPJ, inscrição, município, tomador e valores são **inventados**
  (CNPJ `12345678000195`, município de exemplo). Isso basta pra conferir **estrutura e códigos**.
- **Não existe** certificado, chave, senha, token, CSC nem CNPJ/IE de loja nesse arquivo, e o
  modo nunca lê o cadastro. **Não troque** os dados de exemplo por dados reais pra mandar por e-mail.
- Se o contador quiser ver com os dados da loja dele, isso é conversa com a dona, em canal privado,
  e **fora** deste repositório.

### O que pedir ao contador pra conferir no XML

1. `prest/regTrib/regApIBSCBSSN` = **1**, e o regime (`opSimpNac` 3, `regApTribSN` 1, `regEspTrib` 0) é o da loja.
2. `serv/cServ/cAtvSN` = **7** (Anexo III, sem Fator R). O Anexo VI escreve `07`; quem decide o formato é o XSD da Release 4.
3. `IBSCBS/cIndOp`: **050101** quando o serviço é prestado no município do prestador e **050102**
   quando é fora (os dois arquivos mostram cada caso). **Perguntar a ele:** o Anexo VII v1.03.00
   define `050101` = estabelecimento do fornecedor e `050102` = local **diverso do estabelecimento**,
   não "dentro/fora do município". Serviço fora da oficina, na mesma cidade, é qual dos dois? (Hoje o
   código manda `050101` e só vale com a trava.)
4. `cTribNac` (140101), `cNBS` (120013110), `CST` 000 e `cClassTrib` 000001 servem pra loja.
5. **Ordem dos grupos**: `regApIBSCBSSN` entre `regApTribSN` e `regEspTrib`, e `cAtvSN` logo depois
   de `cNBS`. É a ordem oficial (Anexo VI v1.04.02); não precisa de conferência do contador.
6. `indDest` 0 e `finNFSe` 0 estão lá e fazem sentido.

### Depois

1. Esperar a conferência dele. Ajuste que ele pedir vira mudança de código + teste, não edição do XML.
2. **Só depois disso, e com o sim da dona e do contador**, ligar em produção. Até lá, a Focus.

## 2d. Peças (NFC-e) — casos P1 a P6

Os casos de peça ficam depois do H7 no arquivo de casos, com dados **inventados**. Na rodada
normal eles **não vão ao servidor** (aparecem como `Não rodou`). Os valores fiscais (CSOSN, CFOP,
PIS/COFINS, IBS/CBS, natureza da operação) são **os que o sistema usa hoje** e **esperam a
confirmação da contabilidade**.

| Caso | O que é | Total e pagamento |
|---|---|---|
| **P1** | 2 peças: uma com CSOSN 102 (CFOP 5102) e uma com 500 (CFOP 5405), sem documento | 100,00 em dinheiro |
| **P2** | desconto na linha (2 x 50,00 menos 10,00) | 90,00 em dinheiro |
| **P3** | dois pagamentos | 100,00 = 40,00 dinheiro + 60,00 pix |
| **P4** | consumidor com CPF (inventado) | 25,00 em dinheiro |
| **P5** | consulta da nota do P1 | — |
| **P6** | cancelamento da nota do P1 | — |

### Passo 1: ensaio seco (sem rede)

```
node scripts/rodar-homologacao-emissor-proprio.mjs --dry-run
```

**Deve aparecer:** `Tudo certo`; H1, H2, H3, H6, P1 a P4, S1 e S2 com `XML validado (dry-run)`; o resto
`Não rodou`. Com o XSD oficial numa pasta, somar `--xsd-nfce=CAMINHO/nfe_v4.00.xsd` (o script põe
uma assinatura de mentira só pra essa conferência, porque a verdadeira entra no envio).

**Se falhar:** copiar a frase do caso (ela diz o campo) e parar. Não rodar o passo 2.

### Passo 2: rodada de verdade (só homologação)

Antes: o passo 0 deste documento, mais **(a)** o porteiro `emissor-proprio` publicado no banco de
teste com a correção da consulta da NFC-e e do cancelamento (sem isso o P5 e o P6 falham; publicar
é com a dona) e **(b)** a conexão com a SEFAZ-SP fechando (passo 1b). O **H1 é o controle**: ele
foi **autorizado em 11/12/2026** (cStat 100) e o XML dele não muda. H1 passando e P caindo, a causa
está na diferença entre os dois.

```
node scripts/rodar-homologacao-emissor-proprio.mjs --confirmar-token-homologacao --com-casos-de-pecas
```

**Deve aparecer:** H1 a H5 como sempre e, além deles, P1 a P6 `Passou`. São 4 NFC-e a mais (P1 a
P4); só a do P1 é cancelada. As outras ficam em homologação, sem valor fiscal.

**Se falhar:**

| O que aparece | O que fazer |
|---|---|
| `Não consegui falar com a SEFAZ` | é a conexão, não a nota. Copiar e parar |
| `Bloqueado por credencial` ou `sem_csc` | o CSC/ID Token do cofre está pela metade ou não pôde ser lido: avisar a dona |
| P5 ou P6 `Não rodou (depende do P1)` | o P1 não autorizou: resolver o P1 primeiro |
| `recusou a NFC-e (NÚMERO)` | copiar a frase inteira, com o número, e parar. **Não** trocar código fiscal por conta própria |
| P6 recusado por prazo | o cancelamento da NFC-e tem prazo curto (30 minutos em SP): rodar de novo |

### O que o ensaio seco NÃO prova (só a SEFAZ responde)

- se as regras de IBS/CBS rodam para loja do Simples na homologação (o H1 foi autorizado sem
  `IBSCBSTot` e com alíquota zero, o que as regras W34-20, UB18-10 e UB56-10 recusam no papel);
- se o grupo `card` de cartão e pix, mandado como maquininha não integrada, basta (737 é a
  critério da UF);
- se São Paulo cobra o **responsável técnico** (ZD01-10, 972) ou o **ICMS efetivo** do CSOSN 500
  (N12a-60, 906): os dois são "a critério da UF" e não vão;
- se o CSOSN, o CFOP e os demais códigos são os certos pra loja.

O **CEST** com CSOSN 500 só é exigido no modelo 55 (N23-10): não é risco da NFC-e.

**Prazos (NT 2025.002 v1.62):** a obrigação em produção passou para 01/03/2027. Até 28/02/2027
são aceitos IBS estadual 0,1 ou 0,05, IBS municipal 0,0 ou 0,05 e CBS 0,9 ou 10,40.

Fonte: MOC 7.0 Anexo I, NT 2025.002 v1.62, NT 2026.005 v1.01, NT 2025.001 v1.01 e o pacote de
esquemas 010i, em <https://dfe-portal.svrs.rs.gov.br/Nfe/Documentos>.

## 2e. Formato do Simples (NT 2026.005): casos S1 e S2

Para quem é do Simples sem regime regular, a NT pede `cAtivSN` no item, `gTribSN` no lugar do
`gIBSCBS` e o total correspondente. O programa **não** manda assim (trava
`GRUPO_SIMPLES_NT2026005_PADRAO` desligada); só estes casos.

| Caso | O que é |
|---|---|
| **S1** | venda de 100,00 no formato do Simples, `cAtivSN` 01 (revenda) |
| **S2** | a mesma venda sem o grupo IBSCBS, que as regras só cobram de CRT 3 |

```
node scripts/rodar-homologacao-emissor-proprio.mjs --confirmar-token-homologacao --com-casos-simples --aliquota-ibs-sn=X --aliquota-cbs-sn=Y
```

`X` e `Y` são as alíquotas efetivas da loja, em %, **informadas pela contabilidade**. Não há valor
padrão: sem elas o script para. A base usada é o valor do item, o que também precisa da
confirmação dela. No ensaio seco valem alíquotas de mentira.

### Perguntas pra contabilidade (pode mandar assim)

1. As peças que a loja vende saem com qual código de tributação do Simples: 102, 500, os dois ou
   outro? Como saber qual é o de cada peça?
2. Na venda dentro do estado, o código da operação (CFOP) é 5102 pra peça com 102 e 5405 pra peça
   com 500?
3. Pra peça com 500, a nota precisa do código CEST? Qual é o de cada tipo de peça?
4. A origem de todas as peças é "nacional" (0), ou tem peça importada?
5. PIS e COFINS vão zerados, com o código 99. Está certo pra loja?
6. IBS e CBS: usamos o código 000 / 000001, com 0,10% de IBS estadual, 0% municipal e 0,90% de
   CBS. Isso vale em 2026? O que muda em 2027?
7. A loja é Simples Nacional normal, ou passou do limite do estado (sublimite), ou é MEI?
8. O texto "VENDA AO CONSUMIDOR" como natureza da operação serve?
9. Existe venda com entrega na casa do cliente ou por telefone, ou é sempre no balcão?

## 3. O que mandar de volta

Cole o relatório que o script imprime (é texto) e, se algum caso falhou, a frase da recusa
**sem** certificado, token, senha, CNPJ ou chave de loja de verdade (o relatório só tem dados
de exemplo; confira antes de colar).

## 4. Se for preciso parar

Feche o terminal. Nenhuma tarefa fica rodando em segundo plano, e nada muda em produção.
