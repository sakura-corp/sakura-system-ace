# Emissor próprio — parâmetros fiscais, NT 009 e checklist do contador

> Conferido em 16/12/2026 contra o código da `main` (arquivo:linha abaixo, em
> `src/lib/emissorProprio.ts` = **EP** e `src/lib/focusNfe.ts` = **FN**). O emissor próprio
> só roda em homologação, por loja, com a flag de teste ligada; a loja segue na Focus.
> Nada aqui autoriza produção: **produção só com o sim da dona e do contador**.
> Dados de exemplo são inventados. Nenhuma credencial, CNPJ ou IE reais.

## 1. Tabela de parâmetros

Legenda de **de onde vem**: *cadastro* = Configurações → Dados fiscais da loja
(`configuracoes_fiscais_loja`); *peça* = cadastro da peça; *código* = constante escrita no código;
*caso* = `scripts/casos-homologacao-emissor-proprio.json`. **Contador?** = o valor depende de
resposta de contabilidade. **⚠ fixo** = está no código e devia vir do cadastro quando houver
segunda loja/regime.

### 1.1 NFS-e Nacional (DPS 1.02)

| Campo do XML | De onde vem | Valor / hipótese atual | Contador? |
|---|---|---|---|
| `DPS@versao` | código — EP:64 (`VERSAO_DPS`) | `1.02` (a Produção Restrita só aceita essa desde 07/12) | não |
| `tpAmb` | código — EP:373 (padrão 2; corpo pode trazer) | `2` (homologação); nada liga `1` | não (decisão da dona) |
| `dhEmi` | relógio da emissão — FN:786 (`dataHoraLocalComFuso`) | hora local com fuso, sem milésimos | não |
| `verAplic` | código — EP:374 | `SSACE` | não |
| `serie` | código — FN:791 | `1` (API aceita 1–49999) ⚠ fixo | não |
| `nDPS` | relógio — EP:1335 (`agora.getTime()`) | instante em ms; não repete | **sim** (a contabilidade disse "pode deixar em branco", sem dizer qual campo) |
| `Id` do `infDPS` | montado dos campos — EP:207 | `DPS`+município+`2`+CNPJ+série(5)+nDPS(15) | não |
| `dCompet` | dia local — FN:788 | dia da emissão | **sim** (competência ≠ emissão em nota retroativa) |
| `tpEmit` | código — FN:793 | `1` (prestador) | não |
| `finNFSe` | código — EP:474 | `0`, **só em homologação**; em produção só com a trava `fin_nfse_em_producao` (desligada) — ver NT-2 | **sim** (confirmar leiaute de produção) |
| `cLocEmi` | cadastro (`codigo_municipio`) — FN:794 | IBGE de 7 dígitos | não |
| `prest/CNPJ` | cadastro (`cnpj`) — FN:797 | só dígitos | não |
| `prest/IM` | **não vai** — EP:341 comentário (#948) | omitida (E0120 se o município não está no CNC) | **sim** |
| `regTrib/opSimpNac` | cadastro (`regime_tributario`) — FN:801 | `3` ME/EPP se Simples, senão `1`; MEI (`2`) não é separado no cadastro | **sim** |
| `regTrib/regApTribSN` | código — FN:803 | `1` (tudo pelo Simples), só se Simples | **sim** |
| `regTrib/regEspTrib` | código — FN:804 | `0` (nenhum) ⚠ fixo | **sim** |
| `toma` (CPF/CNPJ, xNome, email) | cliente da OS — FN:806-815 (`cnpj_tomador` em FN:808) | só com documento; sem documento a nota sai sem tomador | não |
| `toma/end` | cliente da OS — EP:417-433 | só com logradouro+bairro+CEP+município | não |
| `indDest` | código — FN:833 (`indicador_destinatario: 0`), EP:369 | sempre `0` (o destinatário é o tomador) — NT 009 | **sim** (confirmar que `0` vale também sem tomador) |
| `serv/locPrest/cLocPrestacao` | cadastro (mesmo município) — FN:835 | serviço feito na loja | não |
| `cServ/cTribNac` | cadastro (`item_lista_servico`) — FN:836, `codigoTributacaoNacional` FN:761 | item LC 116 + desdobro `01` (`14.01` → `140101`; vazio vale `14.01`) | **sim** |
| `cServ/cNBS` | tabela — EP:266-274 (`PARAMETRIZACAO_IBSCBS`), EP:415 | `120013110`, só pro 14.01; outro serviço recusa sem linha | **sim** |
| `xDescServ` | OS + cadastro — FN:837 | discriminação do serviço + frase de tributos aproximados | não |
| `vServ` | OS — FN:838 | valor do serviço, 2 casas | não |
| `tribMun/tribISSQN` | código — FN:839 | `1` (tributável) ⚠ fixo | **sim** |
| `tribMun/tpRetISSQN` | código — FN:840 | `1` (não retido) ⚠ fixo | **sim** |
| `tribMun/pAliq` | cadastro (`aliquota_iss`) — FN:846 | só fora do Simples (no Simples é E0625) | **sim** |
| `totTrib/pTotTribSN` | cadastro (`percentual_tributos_simples`) — FN:856 | percentual aproximado; vazio manda `0` | **sim** |
| `totTrib/indTotTrib` | código — EP:454 | `0` (só fora do Simples) | não |
| `IBSCBS/cIndOp` | tabela — EP:272/274, EP:412 | `050101` (serviço físico sobre bem móvel no estabelecimento do fornecedor) | **sim** |
| `IBSCBS/valores/trib/CST` | tabela — EP:272/274, EP:390 | `000` (tributação integral) | **sim** |
| `IBSCBS/valores/trib/cClassTrib` | tabela — EP:272/274 | `000001`; tem que começar com o CST (EP:394) | **sim** |

### 1.2 NFC-e (modelo 65, NFe 4.00 + NT 2025.002)

| Campo do XML | De onde vem | Valor / hipótese atual | Contador? |
|---|---|---|---|
| `cUF` / `cMunFG` | código — EP:510 / cadastro | `35` (SP) ⚠ fixo: loja de outra UF recusa (EP:565) | não |
| `serie` | código — EP:1289 | `1` ⚠ fixo | não |
| `nNF` | relógio — EP:1288 | últimos 9 dígitos do instante (sem controle por loja) ⚠ | **sim** (numeração por loja) |
| `cNF` | sorteado (`src/schemas/regrasNfce.ts`) | 8 dígitos, fora os proibidos da B03-10 (repetidos, sequências e o `nNF`) | não |
| `dhEmi` | relógio — EP:591 | hora local com fuso, sem milésimos (corrigido neste PR) | não |
| `natOp` | código — FN:482 | `VENDA AO CONSUMIDOR` | **sim** |
| `tpImp`, `tpEmis`, `idDest`, `procEmi` | código — EP:662-667 | `4`, `1`, `1`, `0` | não |
| `tpAmb` | código — EP:666 | `2` | não |
| `finNFe`, `indFinal`, `indPres` | código — EP:666-667 | `1`, `1`, `1` (balcão, presencial) | **sim** (entrega a domicílio muda `indPres`) |
| `emit` (xNome, ender, IE, CNPJ) | cadastro — EP:568-598 | recusa com frase se faltar razão social, IE ou município | não |
| `emit/CRT` | código | `1`; loja fora do Simples é recusada (o montador só escreve CSOSN) | **sim** (MEI, CRT `4`) |
| `dest` | cliente da OS — EP:600-609 | CPF/CNPJ + `indIEDest` `9`; sem documento, sem `dest` | não |
| `prod/CFOP` | peça — FN:342 | `cfop_padrao` só dígitos; sem valor, `5102` ⚠. Com 102: 5101 a 5104 e 5115; com 500: 5405, 5656, 5667; fora disso recusa antes (725, 386) | **sim** |
| `prod/NCM` | peça — FN:335 | obrigatório (recusa se faltar, EP:1272) | não |
| `ICMS/…/CSOSN` e grupo | peça (`cst_ou_csosn`) — FN:349, EP:548 | só `102` e `500`; outro recusa com frase (383, ou "não sabe escrever" para 103/300/400/900) | **sim** |
| `ICMS/…/orig` | peça — FN:348 | `0` se vazio | **sim** |
| ICMS-ST do `500` | **não vai** (vBCSTRet etc.) | OK no consumidor final (contabilidade, 13/10); volta na NF-e 55 | **sim** |
| `PIS/COFINS` | código — EP:638-639 | `PISOutr`/`COFINSOutr` CST `99` zerado ⚠ fixo | **sim** |
| `IBSCBS/CST`, `cClassTrib` | código — FN:367-368 | `000` / `000001` ⚠ fixo | **sim** |
| alíquotas IBS-UF / IBS-Mun / CBS | código — FN:370-374 | `0,10%` / `0,00%` / `0,90%` (teste de 2026 da LC 214) ⚠ fixo; muda em 2027 | **sim** |
| `total/ICMSTot` (vProd, vDesc, vNF, vTotTrib) | OS — FN:498-500, 495 | soma dos itens; `vICMS` e `vBC` zerados | não |
| `total/IBSCBSTot` | soma dos itens (`src/schemas/totaisIbsCbs.ts`) | diferimento, devolução e crédito presumido zerados; `vNFTot` não vai | **sim** |
| `transp/modFrete` | código — FN:507 | `9` (sem frete) | não |
| `pag/detPag/tPag` | forma de pagamento — FN:263, FN:514 | mapa forma → código SEFAZ; `14`, `90` e `99` recusam antes (857, 899, 436), e a soma tem que ser o `vNF`; `03`/`04`/`17` levam `card` com `tpIntegra` `2` | **sim** (pix) |
| `infNFeSupl` (QR Code) | **montado no envio** pelo porteiro: versão 2 com o CSC/ID Token do cofre; sem CSC, versão 3 (NT 2025.001) | nunca no corpo | não |
| `cAtivSN`, `gTribSN` (NT 2026.005) | trava `GRUPO_SIMPLES_NT2026005_PADRAO` **desligada**; só os casos S1/S2 | `01`; alíquotas efetivas sem padrão | **sim** |

### 1.3 O que está fixo no código e devia vir do cadastro (ao ligar a 2ª loja)

1. `regEspTrib=0`, `tribISSQN=1`, `tpRetISSQN=1`, `regApTribSN=1` (FN:804, 839-840, 803): uma loja com
   retenção ou regime especial sairia errada. Hoje só vale o caso Simples/sem retenção.
2. `serie=1` (DPS e NFC-e): duas máquinas/lojas na mesma série dependem de numeração do servidor.
3. IBS/CBS da NFC-e (CST, cClassTrib, alíquotas — FN:367-374): constantes de 2026.
4. PIS/COFINS `99` e `natOp` da NFC-e.
5. `cUF=35`: só SP.
6. Tabela `PARAMETRIZACAO_IBSCBS` (EP:266): só o serviço 14.01.

Nada disso foi mexido neste PR (mexer sem a resposta do contador seria chute).

### 1.4 NFC-e: o que depende de fora

Regras conferidas na fonte oficial (MOC 7.0 Anexo I, NT 2025.002 v1.62, NT 2026.005 v1.01,
NT 2025.001 v1.01, pacote 010i): <https://dfe-portal.svrs.rs.gov.br/Nfe/Documentos>.

- **Contabilidade:** venda "a receber depois" (a tabela tem `05` crediário e `91` pagamento
  posterior) e conta recebida por transferência (`16` ou `18`) hoje viram `99` e não saem; pix no
  balcão é `17` (dinâmico, o que vai hoje) ou `20` (estático, chave); alíquotas efetivas e base
  do `gTribSN`.
- **A critério da UF (só a SEFAZ-SP responde):** responsável técnico (ZD01-10), ICMS efetivo no
  CSOSN 500 (N12a-60), CSOSN 103/400 (N12a-30), cartão não integrado (YA04a-20).
- **Sem a tabela oficial à mão:** unidade comercial (I09-10, 734) e NCM inexistente ou
  incompatível com NFC-e (778, 779).
- **Só o programa avisa:** NFC-e acima de R$ 10.000 sem destinatário (W16-40, 750).
- **CEST** com CSOSN 500 é exigência do modelo 55 (N23-10), não da NFC-e.

## 2. NT 009, campo a campo (DPS 1.02)

Fonte: o que o repositório documenta (`docs/pendencias-e-futuro.md`, "Exceção (12/2026, #1299)") e a
estrutura que a Produção Restrita **autorizou** em 09–11/12/2026. O XSD oficial não está no
repositório, mas a ordem e os obrigatórios dele estão em `scripts/leiaute-dps-1.02.json`, e
`scripts/leiaute-dps.test.ts` confere o nosso XML contra eles. Pra conferir contra o XSD de verdade, ver o item
"XSD" no fim do roteiro (`docs/emissor-proprio-homologacao.md`).

| # | Campo / regra da NT 009 | Situação | Prova |
|---|---|---|---|
| NT-1 | `indDest` obrigatório no `infDPS`, entre o tomador e o serviço | **já existe** | EP:485 (`<indDest>`); testes `emissorProprio.test.ts` "o XML traz o indDest presente, logo depois do tomador" e "sem tomador, o indDest continua presente"; o validador (`scripts/validar-xml-emissor-proprio.mjs`) reprova DPS sem ele ou fora de ordem (`scripts/validar-xml-emissor-proprio.test.ts`) |
| NT-2 | `finNFSe` obrigatório no esquema | **existe só em homologação** (`tpAmb=2`). Em produção (`tpAmb=1`) faltava. **Implementado atrás de trava**: `fin_nfse_em_producao` no corpo, padrão `FIN_NFSE_EM_PRODUCAO_PADRAO = false` (`FIN_NFSE_EM_PRODUCAO_PADRAO`, EP:68). Nenhum caminho do programa liga; a Focus não passa por aqui. **O esquema de produção 1.02 (08/12/2026) exige o campo**: com a trava desligada, a nota de produção na 1.02 seria recusada. Ligar segue dependendo do sim da dona (C12) | testes "NT 009: finNFSe atrás de trava" em `emissorProprio.test.ts` (reprovaram antes do código) |
| NT-3 | `versao="1.02"` | já existe | EP:64; teste "garante versao 1.02" |
| NT-4 | grupo `IBSCBS` só com `cIndOp` + `valores/trib` (CST, cClassTrib), **sem** grupo de valores (E1235) | já existe | EP:494-495; validador reprova `gIBSCBS` na DPS |
| NT-5 | `cNBS` quando há IBS/CBS (E0322) | já existe (só 14.01) | EP:415, 488 |
| NT-6 | `indFinal` e demais campos "da reforma" (consumidor final, tipo de operação etc.) | **não implementado, de propósito**: a Focus e a contabilidade disseram que só são obrigatórios em 2027, e **sem o XSD não dá pra saber o lugar certo do elemento** — escrever de memória repetiria o erro do #1299. Entra atrás de trava assim que o XSD de produção estiver à mão | `DPS_PENDENCIAS_XSD` (EP:76) |

| NT-7 | `regApIBSCBSSN`, dentro de `prest/regTrib` | **não existia; implementado atrás de trava** `campos_nt009_simples` (`CAMPOS_NT009_SIMPLES_PADRAO = false`). Só pra ME/EPP (`opSimpNac` 3): MEI e não optante são **proibidos** de mandar (Anexo VI v1.04.02, regras 320 e 456). Valor vem do **perfil** `PERFIS_SIMPLES` (EP:88): "Simples Nacional · Anexo III · sem Fator R" = `1` (resposta do contador da loja piloto, 16/12). **Não há perfil padrão**: ligada a trava, a loja precisa ter o perfil escolhido de propósito (`perfil_simples` no corpo, sem migration); sem escolha, a nota é recusada — o perfil não vale pra "qualquer loja do Simples" **Ordem oficial** (Anexo VI v1.04.02, linhas 156 a 159): depois de `regApTribSN` e **antes** de `regEspTrib`. O H6 de 24/12 ainda mandava no fim do grupo | testes "NT 009 (liberação de 24/12…)" em `emissorProprio.test.ts` (reprovaram antes); caso H6 do dry-run |
| NT-8 | `cAtvSN`, dentro de `serv/cServ` | idem NT-7; perfil Anexo III sem Fator R = `7`. **Ordem oficial** (linhas 232 a 237 da planilha): depois de `cNBS`, antes de `cIntContrib` e `xDescServ`. **A confirmar no XSD da Release 4:** a NT 009 v1.02 escreve o código como `7` e o Anexo VI como `07` | idem |
| NT-9 | `cIndOp` variável pelo local da prestação | **só com a trava ligada**: `cIndOpPorLocalDaPrestacao` (EP:102) → município da prestação = do prestador: `050101`; fora: `050102`. Com a trava desligada o XML é **idêntico ao de hoje** (`cIndOp` `050101` da tabela, como na homologação autorizada). **Pergunta aberta ao contador (C22):** o Anexo VII v1.03.00 não fala em município. Posição no grupo `IBSCBS` já é a do XML autorizado | testes: regra pura (2 casos), igualdade com a trava desligada, 050102 fora do município |

> **Datas:** no Anexo VI v1.04.02, a frase "só serão obrigatórios a partir de 2027" está no grupo
> **`IBSCBS`** dos optantes do Simples. As regras **319** e **455**, que obrigam `regApIBSCBSSN` e
> `cAtvSN`, **não trazem data**: o servidor pode passar a exigir os dois quando a Release 4 entrar.
> É a primeira coisa a testar em homologação (H2 sem os campos e H6 com eles, na mesma rodada).
> **24/12/2026** era a data da **liberação** (ainda não saiu): a
> Release da NFS-e Nacional (a "Release 4") passa a aceitá-los, e entra em produção e em teste no
> mesmo dia, sem janela prévia. Na virada do ano a loja segue na Focus.
>
> **Conferido em 24/12/2026, 11h (Brasília):** ainda **não saiu**. O cronograma do portal diz "Release 4
> (em desenvolvimento)" e o esquema publicado (08/12/2026, igual em homologação e produção) não tem os
> dois campos: até sair, a nota com eles é recusada com `E1235` em qualquer ordem. Pra saber se
> saiu: `node scripts/verificar-release4-nfse.mjs`.

**Achado extra (corrigido):** a NFC-e do emissor próprio mandava `dhEmi` em UTC com milésimos
(`2026-12-16T15:30:00.123Z`) — o corpo da Focus usa `new Date().toISOString()` e o montador
copiava. A SEFAZ pede hora local com fuso, sem milésimos, e o AAMM da chave precisa ser do mesmo
relógio. O H1 do roteiro passava porque o script gera a data certa; o caminho do programa nunca
tinha emitido de verdade. Corrigido em `montarNfceXml` (EP:591) sem tocar no corpo da Focus;
reprovado antes pelo teste "a NFC-e montada passa no validador".

## 3. Checklist "resposta do contador → onde muda"

Preencher a coluna **Resposta**. Em cada linha: onde muda e o teste que segura.

| # | Pergunta ao contador | Resposta | Onde muda | Teste que garante |
|---|---|---|---|---|
| C1 | A loja é ME/EPP no Simples Nacional? Vale `opSimpNac=3` e `regApTribSN=1`? Há MEI? | | FN:801-803 (`montarCorpoNFSeNacional`); MEI pede campo novo no cadastro | `focusNfe.test.ts` (corpo NFS-e nacional); `emissorProprio.test.ts` `regimePrestadorIbsCbs` |
| C2 | `regEspTrib` (regime especial: ME municipal, estimativa, sociedade de profissionais…) é sempre `0`? | | FN:804 | idem C1 (adicionar caso com valor ≠ 0) |
| C3 | O código de tributação nacional do serviço da loja é `140101`? Outro desdobro? | | cadastro `item_lista_servico` ("14.01.02"); FN:761 | `focusNfe.test.ts` `codigoTributacaoNacional` |
| C4 | O `cNBS` do serviço (hoje `120013110`) está certo? | | EP:266-274, campo `cNbs` | `emissorProprio.test.ts` `parametrizacaoIbsCbs` |
| C5 | CST / cClassTrib / cIndOp do IBS/CBS pra esse serviço e regime (hoje `000`/`000001`/`050101`) | | EP:266-274 (uma linha por serviço×regime) | `emissorProprio.test.ts` "PARAMETRIZACAO_IBSCBS" + validador DPS |
| C6 | ISS: `tribISSQN=1` e `tpRetISSQN=1` (tributável, não retido) valem pra todo cliente? Cliente PJ retém? | | FN:839-840 | `focusNfe.test.ts` |
| C7 | Alíquota do ISS e `pTotTribSN`: o cadastro da loja tem os valores certos? No Simples não vai alíquota (E0625) | | cadastro `aliquota_iss`, `percentual_tributos_simples`; FN:846, 856 | `focusNfe.test.ts`; validador (`pAliq` com Simples reprova) |
| C8 | Inscrição municipal do prestador: omitir (como hoje) ou mandar? | | EP:341 (comentário) + `montarDpsXml` | `emissorProprio.test.ts` (IM ausente) |
| C9 | `dCompet` = dia da emissão serve, ou há nota de competência diferente? | | FN:788 | `focusNfe.test.ts` |
| C10 | Numeração: qual série e quem controla o `nDPS` (hoje: relógio, série 1)? | | FN:791-792, EP:1335 | `emissorProprio.test.ts` `idDoInfDps` |
| C11 | `indDest=0` vale também sem tomador (NT 009)? | | FN:833 | validador + `emissorProprio.test.ts` indDest |
| C12 | `finNFSe` em produção (`tpAmb=1`): vai `0`? **Ligar a trava só depois da resposta** | | EP:68 `FIN_NFSE_EM_PRODUCAO_PADRAO` (ou `fin_nfse_em_producao` por nota) | `emissorProprio.test.ts` "NT 009: finNFSe atrás de trava" |
| C13 | NFC-e: CSOSN das peças da loja (só `102` e `500` são aceitos) e CFOP padrão (hoje `5102` quando vazio) | | cadastro da peça; EP:548 (novo CSOSN = nova linha) | `emissorProprio.test.ts` "CSOSN que o montador não conhece" |
| C14 | NFC-e: PIS/COFINS CST `99` zerado serve pro Simples? | | EP:638-639 | validador NFC-e + `emissorProprio.test.ts` |
| C15 | NFC-e: IBS/CBS de 2026 (CST `000`, cClassTrib `000001`, CBS 0,90 %, IBS-UF 0,10 %) segue valendo? E em 2027? | | FN:367-374 | `focusNfe.test.ts` (item da NFC-e) |
| C16 | NFC-e: `natOp`, `indPres` (venda presencial) e limite de valor sem destinatário da UF | | FN:482, EP:667; `src/schemas/limiteNFCe.ts` | `focusNfe.test.ts` |
| C17 | CRT: `1` pra Simples (e `2`, Simples com excesso de sublimite, existe?) | | EP:680 | `emissorProprio.test.ts` (emitente) |
| C18 | NF-e 55 (venda pra oficina/empresa, ICMS-ST do CSOSN 500) entra nesta fase? | | não existe (#409) | — |

| C19 | Valor de `regApIBSCBSSN` | **1** — Simples Nacional · Anexo III · sem Fator R (o contador da loja piloto respondeu em 16/12) | constante `PERFIS_SIMPLES.anexo3_sem_fator_r` (EP:88); perfil, nunca ligado a loja/CNPJ | `emissorProprio.test.ts` "NT 009 (liberação de 24/12…)" |
| C20 | Valor de `cAtvSN` | **7** — mesmo perfil (resposta de 16/12) | idem | idem |
| C22 | `cIndOp` pelo local da prestação | **050101** dentro do município do prestador, **050102** fora (resposta de 16/12). **Em aberto:** o Anexo VII v1.03.00 define `050101` = estabelecimento do fornecedor como local da prestação e `050102` = local **diverso do estabelecimento do fornecedor**. Serviço fora da oficina, na mesma cidade, sai hoje como `050101`; qual vale? | `cIndOpPorLocalDaPrestacao` (EP:102), só com a trava ligada | testes da regra pura e da igualdade com a trava desligada |
| C21 | A parametrização do 14.01 (C4/C5) vale pro dia 24/12 ou o contador manda outra pro regime do Simples com a NT 009? | | EP:266-274 | `emissorProprio.test.ts` `parametrizacaoIbsCbs` |

### Perguntas que o código precisa respondidas (resumo pra mandar ao contador)

A pergunta ao contador foi mandada pela dona e a primeira resposta chegou em 16/12 (C19, C20 e C22 preenchidos). O que continua em branco ainda espera resposta; os pontos que mais dependem dele são C1, C3, C5, C6, C7, C8, C11, C12, C13 e C15.

## 4. O que falta pro piloto, por quem responde (28/12/2026)

### 4.1 Só a Focus responde
Nada aqui trava o emissor próprio: é o caminho que a loja usa hoje.

1. NFC-e com `forma_pagamento` 99: vai assim pra SEFAZ ou é convertido? (#1423)
2. Os nomes de `cAtivSN`, `gTribSN` e do total na API deles, e desde quando aceitam. (#838)
3. O que a loja do Simples manda a partir de 01/03/2027, e se eles trocam as alíquotas sozinhos. (#838)
4. A homologação da NFS-e Nacional voltou? (#1168)

### 4.2 Só a contabilidade responde
1. **Peças:** CSOSN e CFOP de cada tipo, origem, PIS/COFINS 99 zerado, natureza da operação (C13, C14, C16).
2. **IBS/CBS das peças:** alíquotas efetivas do Simples e a base do `gTribSN`; se a loja optou pelo regime regular (C15, #838).
3. **Pagamento:** o código de "a receber depois", de transferência e do pix de chave (1.4, #1423).
4. **Regime:** ME/EPP, sublimite ou MEI; `regEspTrib` (C1, C2, C17).
5. **Serviço:** `cTribNac`, `cNBS`, CST, `cClassTrib`, ISS retido, alíquotas, inscrição municipal, competência (C3 a C9, C21).
6. **`cIndOp`** do serviço fora da oficina na mesma cidade (C22), `indDest` sem tomador (C11) e `finNFSe` em produção (C12).
7. **Numeração:** qual série usar e de que número partir, porque a loja já emite pela Focus (C10).

### 4.3 Só o governo responde
1. A Release 4 da NFS-e. Em 28/12/2026 ainda não saiu; o H6 é recusado pelo esquema publicado só nos dois campos novos.
2. O que a SEFAZ-SP cobra "a critério da UF" (1.4) e como a SEFIN responde a uma DPS que não existe.

### 4.4 Só depende da gente
| O que | Precisa do sim da dona? |
|---|---|
| Publicar o porteiro no banco de teste e rodar H1 a H5 e P1 a P6 no PC | sim (publicar) |
| Migration do emissor: `pode_usar_emissor_proprio`, a liberação por loja e o cofre do certificado. Nada disso está em `supabase/migrations/` | sim (aplicar) |
| Uma nota por OS no banco: está em `supabase/rascunhos/reserva-de-nota.sql`, provada em banco descartável (#369) | sim (mudar a emissão e aplicar) |
| Numeração por loja e série no servidor (hoje vem do relógio) | sim (depois de 4.2, item 7) |
| Guardar o protocolo da NFC-e: sem ele o cancelamento pelo programa é recusado | sim (migration) |
| DANFE da nota própria (hoje só existe o XML) | não |
| O que fazer com a SEFAZ fora do ar (`tpEmis` é sempre 1) | sim (decisão) |
| Endereço de produção: não existe no código, de propósito. **No mesmo PR**, tirar de `EmitirNotaFiscalModal.tsx` o trecho que apaga a pendência própria quando a loja está em produção: ele só é certo enquanto toda nota própria é de teste | sim, por último |
