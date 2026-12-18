// Todas as telas do sistema, com os cliques necessários pra chegar até cada uma.
// (Sem o número: "54 telas" ficou velho a cada tela nova.)
//
// Mora num arquivo só porque DOIS programas percorrem esta lista: o gerador
// de imagens do catálogo (gerar-catalogo-telas.mjs) e a varredura de
// contraste (scripts/varredura-contraste-dom.mjs). Duas listas iguais viram,
// na primeira mudança de tela, duas listas diferentes.
//
// "passos" são os cliques depois de abrir a rota. Ao mudar o RÓTULO ou o
// LUGAR de um botão no app, procure o texto dele aqui — este é o único teste
// de tela que o projeto tem hoje, e ele já quebrou em silêncio uma vez
// (PROJETO_STATUS.md, seção 6, item 53).

export const CENAS = [
  // ---------------------------------------------------------------- entrada
  { arquivo: "01-login", modulo: "Entrada no sistema", titulo: "Tela de login",
    deslogado: true, rota: "/",
    descricao: "A primeira tela. O operador digita só o usuário e a senha — sem e-mail, pra ser rápido no balcão. Por baixo dos panos o sistema monta um e-mail interno pra falar com o Supabase. A versão do programa aparece no canto inferior direito, e o link embaixo do formulário permite trocar a conexão com o banco caso o computador esteja apontando pro lugar errado." },
  { arquivo: "02-conexao", modulo: "Entrada no sistema", titulo: "Conexão com o banco da empresa",
    deslogado: true, rota: "/", passos: [{ clicar: "Configurar a conexão" }],
    descricao: "Aparece na primeira vez que o programa é aberto em cada computador. É o que permite um instalador único servir qualquer empresa: quem instala cola o endereço e a chave do banco daquela empresa, e o valor fica guardado só naquela máquina. Sem isso, cada cliente novo precisaria de um instalador próprio." },
  { arquivo: "03-trocar-senha", modulo: "Entrada no sistema", titulo: "Troca de senha obrigatória",
    trocarSenha: true, rota: "/",
    descricao: "Quando um administrador redefine a senha de alguém que esqueceu, o sistema gera uma senha temporária e marca esse operador. No login seguinte, esta tela aparece no lugar do sistema e não deixa passar até ele criar uma senha nova." },

  // ------------------------------------------------------------------ início
  { arquivo: "04-inicio", modulo: "Início", titulo: "Painel de início",
    rota: "/",
    // Com os mínimos acima do saldo, o cartão "O que comprar esta semana" da Central do dia mostra peças.
    alterarLinhas: { pecas: {
      p1: { estoque_minimo: 20 }, p2: { estoque_minimo: 14 }, p3: { estoque_minimo: 8 },
      p4: { estoque_minimo: 10 }, p5: { estoque_minimo: 9 },
    } },
    descricao: "A tela que abre depois do login. Em destaque, o \"Hoje até agora\": quanto a loja já vendeu hoje, comparado com um dia comum da mesma semana até este mesmo horário. Ao lado, os cartões escolhidos pelo dono (vendas, lucro e ticket médio do mês), a Central do dia com o que pede atenção, o \"No pátio agora\" (os carros em serviço e os prontos pra retirar, cada um com o desenho do veículo) e o calendário do mês, que não muda de altura, com feriados, aniversários de clientes e contas a vencer." },

  // ---------------------------------------------------------------- clientes
  { arquivo: "05-clientes", modulo: "Clientes", titulo: "Lista de clientes",
    rota: "/clientes",
    descricao: "Todos os clientes da empresa, cada um numa linha: o nome em cima e, embaixo, o telefone, a cidade e os veículos (pela placa). Clicar no nome abre a ficha; o '⋯' guarda 'Ver veículos', 'Editar' e 'Excluir cliente' (que pede confirmação com o nome). Em cima, a busca por nome, telefone ou CPF/CNPJ, a escolha da ordem (nome ou cidade, de A a Z ou de Z a A) e 'Todos / Sumiram / Retornos'. O único botão laranja é o 'Novo cliente'. O cadastro é compartilhado entre as lojas da mesma empresa, então um cliente que passa em duas lojas tem um histórico só." },
  { arquivo: "05b-cliente-veiculos", modulo: "Clientes", titulo: "Veículos de um cliente",
    rota: "/clientes", passos: [
      { seletor: 'li:has-text("Ricardo Menezes") button[aria-label^="Mais ações"]' },
      { clicar: "Ver veículos" },
    ],
    descricao: "Os carros de um cliente, abertos pelo 'Ver veículos' do '⋯' da linha. Cada carro leva pra ficha dele; carro cadastrado sem placa aparece pela marca e pelo modelo." },
  { arquivo: "05c-clientes-sumidos", modulo: "Clientes", titulo: "Clientes que sumiram",
    rota: "/clientes",
    passos: [{ clicar: "Sumiram" }],
    descricao: "Quem não volta há mais de 6 meses (o número de meses dá pra mudar), começando por quem mais gastou: a última visita, o que fez naquela vez e quanto já gastou na loja. O botão do WhatsApp abre a conversa com a mensagem pronta pra chamar o cliente de volta. Conta só OS e vendas de balcão faturadas, de todas as lojas que a pessoa acessa." },
  { arquivo: "05d-clientes-retornos", modulo: "Clientes", titulo: "Retornos: quem deve voltar",
    rota: "/clientes",
    passos: [{ clicar: "Retornos" }],
    descricao: "Quem já deveria ter voltado (atrasados) e quem deve voltar nesta semana, calculado a partir do intervalo cadastrado em cada serviço (em dias ou em km) e da última OS faturada do carro. A data é uma previsão; quando vem do KM, diz 'estimado pelo KM'. O botão do WhatsApp abre a conversa com a mensagem pronta e a tela mostra quando o aviso foi aberto pela última vez. Quem está marcado como 'não mandar lembrete' não aparece." },
  { arquivo: "06-cliente-form", modulo: "Clientes", titulo: "Cadastro de cliente e veículos",
    rota: "/clientes", passos: [{ clicar: "Novo cliente" }],
    descricao: "O cadastro abre em página própria (a lista some): em cima o botão de voltar e o título, depois os cartões 'Dados do cliente', 'Endereço' e 'Veículos', e o 'Salvar cliente' colado embaixo. Cadastro de pessoa física ou jurídica (os rótulos mudam sozinhos entre CPF/CNPJ e nome/razão social), endereço preenchido pelo CEP a caixinha 'Não mandar lembrete pra este cliente' e a lista de veículos do cliente: uma linha por carro, com o desenho na cor dele, a placa, a marca, o modelo e o ano. Cada carro abre na janela do veículo pra cadastrar ou mexer." },

  // A janela do veículo (#1096), preenchida: marca → modelo → ano, o tipo que veio do modelo e a cor.
  { arquivo: "06e-veiculo-janela", modulo: "Clientes", titulo: "Janela do veículo",
    rota: "/clientes",
    passos: [
      { clicar: "Novo cliente" },
      { clicar: "+ Adicionar veículo" },
      { digitar: "QWE1R23", em: '[role="dialog"] input[placeholder="ABC1D23"]' },
      { digitar: "Fiat", em: '[role="dialog"] input[role="combobox"] >> nth=0' },
      { clicar: "Fiat" },
      { digitar: "Strada", em: '[role="dialog"] input[role="combobox"] >> nth=1' },
      { clicar: "Strada" },
      { digitar: "2021", em: '[role="dialog"] input[role="combobox"] >> nth=2' },
      { clicar: "2021" },
      { seletor: '[role="dialog"] label:has-text("Vermelho")' },
    ],
    descricao: "Cada carro do cliente tem a sua janela. A placa vem primeiro; a marca sugere as 15 mais vendidas, o modelo sugere só os da marca e o ano só os anos daquele modelo, e tudo aceita digitar o que não está na lista. O tipo (hatch, sedã, SUV, picape ou moto) vem sozinho do modelo e dá pra trocar clicando no desenho; a cor é escolhida nas bolinhas. À direita, a prévia mostra o carro como ele vai aparecer no pátio do Início, na cor escolhida." },

  // Planilha inventada: uma linha sem nome (problema) e uma placa que já está no cadastro de mentira.
  { arquivo: "06c-clientes-importar", modulo: "Clientes", titulo: "Importar clientes de uma planilha",
    rota: "/clientes",
    passos: [
      { clicar: "Importar planilha" },
      { enviarArquivo: { em: 'input[type="file"]', nome: "clientes-exemplo.csv",
        conteudo: "Nome;CPF;Telefone;Placa;Modelo\nAna Exemplo;529.982.247-25;(16) 99999-0001;QWE1R23;Gol\n;111.444.777-35;;ZXC4V56;Uno\nBia Teste;;(16) 99999-0002;ASD7F89;Palio\n" } },
      { clicar: "Continuar" },
    ],
    descricao: "Só o administrador vê o botão 'Importar planilha'. Escolhe-se um arquivo .csv, diz-se o que é cada coluna e revisa-se linha por linha antes de gravar: quem já existe só é pulado, linha com problema aparece com o motivo e dá pra corrigir na própria tabela. Nada entra antes do Confirmar, e a importação pode ser desfeita depois." },
  { arquivo: "06b-ficha-veiculo", modulo: "Clientes", titulo: "Ficha do veículo",
    rota: "/veiculos/v1",
    descricao: "Tudo que já foi feito num carro, por placa: dono atual, KM mais recente e quanto ele costuma rodar por mês, quanto já foi gasto nele, de quanto em quanto tempo ele volta, as peças que ainda estão na garantia e a linha do tempo de todas as OS, com data, KM, itens e total. Abre pelo 'Ver veículos' em Clientes, ou clicando na placa na lista de OS ou em Garantias." },

  { arquivo: "06c-ficha-cliente", modulo: "Clientes", titulo: "Ficha do cliente",
    rota: "/clientes/c4",
    descricao: "O perfil do cliente: em destaque o total que ele já comprou (e em quantas compras); de apoio a última visita (e quantas foram), os carros dele (a placa abre a ficha do veículo) e quanto deve, com o atrasado em vermelho. Embaixo, o que comprou (com a forma de pagamento de cada OS), o que deve e as contas já pagas, 6 de cada e o 'Ver todos'. Abre pelo nome do cliente em Clientes, na OS, em Contas a Receber e na ficha do veículo. Quem não tem o módulo de uma parte vê \"—\" e o porquê, nunca R$ 0,00." },

  // -------------------------------------------------------- ordens de serviço
  { arquivo: "07-ordens", modulo: "Ordens de Serviço", titulo: "Lista de ordens de serviço",
    rota: "/ordens-servico",
    // A lista inteira cabe em 1024 com o menu aberto (a janela mais estreita
    // que o Electron deixa), sem rolar de lado: a #425 pedia 1366, e a #1091
    // desceu pra 1024 com o molde de lista. Conferido pelo `npm run largura:telas`.
    semRolarAPartirDe: 1024,
    descricao: "O coração do sistema. Cada OS tem número sequencial por loja e passa por três etapas: em andamento, concluída e faturada — mais o estado 'finalizada', que o sistema deduz sozinho quando todas as notas fiscais daquela OS já saíram. A lista mostra total e lucro de cada ordem (e, em tela larga, quanto foi de peças e de serviços)." },

  // Os estados do molde de lista e dos chips (#1085, parte 5/5 #1136), na
  // primeira tela que usa o molde. O estado de erro e o esqueleto do
  // "carregando" não têm cena: o banco de mentira não sabe falhar nem
  // demorar só numa cena; eles estão provados nos testes do MoldeLista.
  { arquivo: "07a-ordens-busca-sem-nada", modulo: "Ordens de Serviço", titulo: "Lista de OS: a busca que não achou nada",
    rota: "/ordens-servico", semRolarAPartirDe: 1024,
    passos: [{ digitar: "Placa que não existe", em: 'input[type="search"]' }],
    descricao: "O vazio de uma busca é diferente do vazio de uma loja nova: a lista diz o que foi buscado e oferece limpar a busca, em vez de \"nenhuma OS cadastrada\" (que assusta quem tem centenas). Os chips do período ficam apagados enquanto a busca vale, porque a busca olha o histórico inteiro." },
  { arquivo: "07b-ordens-escolher-datas", modulo: "Ordens de Serviço", titulo: "Lista de OS: escolher o período",
    rota: "/ordens-servico", semRolarAPartirDe: 1024, passos: [{ clicar: "Escolher datas" }],
    descricao: "Os chips do período: um só escolhido por vez, marcado também pelo visto (✓) e pela palavra em negrito, não só pela cor. \"Escolher datas\" abre os dois campos de data ao lado, sem janela." },
  // O pedido de liberação (#1108): a OS 148 em andamento, com o pedido feito (a coluna da 0101).
  // O selo "liberada" (com o motivo ao passar o mouse) precisa de linhas na tabela `liberacoes`,
  // que o banco de mentira (src/demo) ainda não tem; fica sem cena até ela existir.
  { arquivo: "07d-ordens-esperando-liberacao", modulo: "Ordens de Serviço", titulo: "Lista de OS: esperando liberação",
    rota: "/ordens-servico", semRolarAPartirDe: 1024,
    alterarLinhas: { ordens_servico: { os148: { liberacao_pedida_em: "2026-12-01T10:00:00.000Z" } } },
    descricao: "Quando quem está no balcão não tem a permissão de liberar uma conferência (km, veículo ou item de R$ 0,00) e clica 'Pedir liberação', a OS ganha, embaixo do status, o selo amarelo 'esperando liberação'. Quem tem a permissão abre a OS de outro computador e libera; aí o selo vira 'liberada', com o motivo e quem liberou ao passar o mouse (ou chegar com o Tab)." },
  { arquivo: "07c-ordens-loja-nova", modulo: "Ordens de Serviço", titulo: "Lista de OS de uma loja que ainda não atendeu ninguém",
    rota: "/ordens-servico", semRolarAPartirDe: 1024,
    // Só as OS saem (orçamento e recusado ficam, como numa loja que só orçou).
    tirarLinhas: { ordens_servico: (o) => !["orcamento", "recusado"].includes(o.status) },
    descricao: "O vazio de começo: uma frase do que vai aparecer ali e o botão pra começar (\"Nova OS\"), sem busca nem filtro, que não teriam o que procurar." },
  { arquivo: "08-os-form", modulo: "Ordens de Serviço", titulo: "Abertura de ordem de serviço",
    rota: "/ordens-servico", passos: [{ clicar: "Nova ordem de serviço" }],
    // Desde a #1087 a OS abre numa página só dela (a lista sai da tela e volta
    // no mesmo lugar pelo "Voltar"), com uma busca só pra peça e serviço.
    semRolarAPartirDe: 1024,
    descricao: "Escolhe cliente e veículo, quilometragem de entrada e vendedor, e lança os itens por uma busca só: o mesmo campo acha peça e serviço (pelo nome, código, medida, ou passando o leitor de código de barras). A OS abre numa página só dela; o 'Voltar' devolve a lista no mesmo lugar. Peça lançada aqui já dá baixa no estoque sozinha." },
  { arquivo: "08d-os-km-aviso", modulo: "Ordens de Serviço", titulo: "OS nova: o aviso da quilometragem que falta",
    rota: "/ordens-servico",
    passos: [
      { clicar: "Nova ordem de serviço" },
      { digitar: "Ricardo", em: 'label:has-text("Cliente") input[role="combobox"]' },
      { clicar: "Ricardo Menezes" },
      { digitar: "RTA", em: 'label:has-text("Veículo") input[role="combobox"]' },
      { clicar: "RTA-4B71 — Volkswagen Gol 1.6" },
      // Entra no campo da km e sai sem escrever nada: é isso que acende o aviso (#1106).
      { seletor: 'label:has-text("KM de entrada") input' },
      { seletor: 'label:has-text("Observação") textarea' },
    ],
    semRolarAPartirDe: 1024,
    descricao: "Com o veículo escolhido, a quilometragem de entrada fica logo abaixo dele. O sistema mostra a última passagem do carro e oferece o botão 'usar a última', que só põe o número se a pessoa clicar (a km de entrada é a do painel de hoje). Se a pessoa sai do campo sem escrever nada, aparece embaixo um aviso amarelo, com ícone: 'Confira: Falta a quilometragem. É ela que vale na garantia.' O aviso só aparece ao sair do campo, nunca enquanto se digita, e não impede de salvar." },
  { arquivo: "08b-os-itens", modulo: "Ordens de Serviço", titulo: "Itens da OS: busca única e tabela",
    rota: "/ordens-servico",
    passos: [
      { clicar: "Nova ordem de serviço" },
      { digitar: "7891234567890", em: 'input[aria-label="Buscar peça ou serviço"]', enter: true },
      { digitar: "7891234567890", em: 'input[aria-label="Buscar peça ou serviço"]', enter: true },
      { digitar: "SV-ALIN", em: 'input[aria-label="Buscar peça ou serviço"]', enter: true },
      { digitar: "pneu", em: 'input[aria-label="Buscar peça ou serviço"]' },
    ],
    semRolarAPartirDe: 1024,
    descricao: "Os itens numa tabela só: peça e serviço com o mesmo tipo de linha, quantidade, preço, desconto e técnico editáveis na própria linha, e o resto (trocar a peça, descrição, custo) ao abrir o item. O 'Técnico pra todos' vale pros itens novos. Passar o leitor duas vezes no mesmo pneu põe 2 unidades. Embaixo, o total grande e, de apoio, peças, serviços e o lucro previsto (verde com ▲, ou vermelho com ▼ se der prejuízo)." },
  { arquivo: "08c-os-aberta", modulo: "Ordens de Serviço", titulo: "Uma OS em andamento aberta",
    rota: "/ordens-servico",
    passos: [
      { seletor: 'li:has-text("Em andamento") button[aria-label^="Mais ações"]' },
      { clicar: "Abrir a OS" },
    ],
    semRolarAPartirDe: 1024,
    descricao: "A OS já gravada, na página dela. Em cima, a trilha do fechamento: conferir peças e serviços → receber → nota fiscal → garantia e avisar, no passo 1 de 4. Os itens lançados aparecem na mesma tabela (cada um com 'Editar', que salva na hora), a busca fica pronta pra pôr mais, e o rodapé mostra o total, o lucro previsto e um botão laranja só: o do próximo passo, 'Encerrar e receber' (com alteração sem salvar, o laranja passa pro 'Salvar')." },
  { arquivo: "08d-os-conferir", modulo: "Ordens de Serviço", titulo: "Encerrar a OS: o que falta conferir",
    rota: "/ordens-servico",
    // A OS 148 sem a quilometragem ("Precisa") e com o pneu abaixo do custo ("Vale conferir").
    // `liberacao_pedida_em: null` é a coluna da migration 0101 (#1108): com ela a tela sabe que
    // o banco tem a trava, então o "Salvar e continuar" fica desligado e o "Liberar mesmo assim"
    // aparece. (Sem a coluna, a tela trata o banco como antigo e não tranca ninguém.)
    alterarLinhas: { ordens_servico: { os148: { km_entrada: null, liberacao_pedida_em: null, itens: [
      { id: "cena-08d-pneu", ordem_servico_id: "os148", tipo: "peca", peca_id: "p1", servico_id: null,
        descricao: "Pneu 175/70 R14", quantidade: 2, preco_unitario: 199.9, desconto: 0,
        tecnico_id: "f1", tecnico: { nome: "Anderson Lima" } },
    ] } } },
    passos: [
      { seletor: 'li:has-text("OS 148") button[aria-label^="Mais ações"]' },
      { clicar: "Abrir a OS" },
      { clicar: "Encerrar e receber" },
    ],
    descricao: "Antes de encerrar, tudo o que falta de uma vez, em dois grupos com a contagem: 'Precisa' (o que precisa ser resolvido, como a quilometragem, que vale na garantia) e 'Vale conferir' (no máximo 3; o resto vira '+N'). A km dá pra digitar ali mesmo; nos outros, clicar na linha leva ao campo, com o cursor nele. Um botão laranja só, 'Salvar e continuar', que fica desligado enquanto faltar km, veículo ou item de R$ 0,00 (o banco também confere). Pra quem tem a permissão, o link discreto 'Liberar mesmo assim' abre a janela do motivo (3 prontos pra clicar, ou escrever); quem não tem vê o 'Pedir liberação'. 'Voltar' (ou Esc) volta pra OS sem mexer em nada." },
  { arquivo: "08d2-os-conferir-liberar", modulo: "Ordens de Serviço", titulo: "Encerrar a OS: liberar mesmo assim",
    rota: "/ordens-servico",
    // A mesma OS 148 sem km, com a coluna da 0101 pra a trava valer.
    alterarLinhas: { ordens_servico: { os148: { km_entrada: null, liberacao_pedida_em: null } } },
    passos: [
      { seletor: 'li:has-text("OS 148") button[aria-label^="Mais ações"]' },
      { clicar: "Abrir a OS" },
      { clicar: "Encerrar e receber" },
      { clicar: "Liberar mesmo assim" },
    ],
    descricao: "A janela do 'Liberar mesmo assim', por cima da conferência: o que está sendo liberado, os três motivos prontos ('odômetro quebrado', 'carro guinchado', 'cortesia') pra clicar, e o campo do motivo, que é obrigatório e fica gravado na OS com o nome de quem liberou. Depois de liberar, o item sai de 'Precisa' e aparece em 'Liberado' com o motivo, e o 'Salvar e continuar' liga." },
  { arquivo: "08e-os-conferir-tudo-certo", modulo: "Ordens de Serviço", titulo: "Encerrar a OS: tudo certo",
    rota: "/ordens-servico",
    passos: [
      { seletor: 'li:has-text("OS 148") button[aria-label^="Mais ações"]' },
      { clicar: "Abrir a OS" },
      { clicar: "Encerrar e receber" },
    ],
    descricao: "Sem nada pendente, a conferência só diz 'Tudo certo ✓', e o botão laranja leva direto ao receber." },
  { arquivo: "09-os-faturamento", modulo: "Ordens de Serviço", titulo: "Faturamento da ordem",
    rota: "/ordens-servico", passos: [{ clicar: "Faturar" }],
    descricao: "Fecha a conta com o cliente. Dá pra dividir o pagamento em mais de uma forma (metade Pix, metade cartão), parcelar só a parte do cartão com os juros configurados, e escolher entre receber na hora — que lança a entrada no caixa — ou deixar como conta a receber." },
  { arquivo: "09b-os-faturar-sugestao", modulo: "Ordens de Serviço", titulo: "Faturar: a forma de pagamento começa vazia",
    rota: "/ordens-servico", passos: [{ clicar: "Faturar" }],
    descricao: "A janela de faturar não escolhe a forma de pagamento por conta própria: o campo começa em 'Escolha a forma', pra um recebimento em dinheiro não entrar no caixa como Pix sem ninguém ver. Se o cliente já pagou antes, aparece embaixo do campo 'Da última vez pagou com ...' e um botão pra usar essa forma num clique. Sem escolher a forma, o botão de confirmar avisa o que falta." },
  { arquivo: "10-os-fechamento", modulo: "Ordens de Serviço", titulo: "Fechar a OS: receber (passo 2 de 4)",
    // O "Fechamento" do "Mais ações" abre a OS no passo em que ela parou (#1088).
    // Desde a #1091 a lista é o molde de lista: cada OS é um <li>.
    rota: "/ordens-servico",
    passos: [
      { seletor: 'li:has-text("Concluída") button[aria-label^="Mais ações"]' },
      { clicar: "Fechamento" },
    ],
    descricao: "Fechar a OS é uma trilha de 4 passos no topo da própria OS: conferir peças e serviços, receber, nota fiscal, e garantia e avisar. O passo feito fica verde com ✓, o atual azul, e a frase 'Passo 2 de 4' diz onde se está. No receber, o número grande é o que falta receber, com o total e o que já foi pago de apoio; embaixo à direita, um botão laranja só, 'Receber R$ …', que abre a janela de faturar. O passo sai do que já está gravado: fechar o programa no meio e abrir a OS de novo mostra o passo em que ela parou." },
  { arquivo: "10f-os-passo-nota", modulo: "Ordens de Serviço", titulo: "Fechar a OS: nota fiscal (passo 3 de 4)",
    rota: "/ordens-servico",
    // A OS 145 (peça e serviço) volta a ficar sem a NFC-e: falta uma das duas notas.
    tirarLinhas: { notas_fiscais_arquivos: (n) => n.ordem_servico_id === "os145" && n.tipo === "nfe" },
    passos: [{ seletor: 'li:has-text("OS 145") button:has-text("Emitir nota")' }],
    descricao: "Faturada, a OS anda sozinha pra nota fiscal. O sistema sabe de que nota ela precisa (NFC-e se tem peça, NFS-e se tem serviço, as duas se tem os dois) e mostra cada uma com ✓ 'feito' ou ! 'falta'. A que é o próximo passo sai pelo botão laranja, embaixo à direita ('Emitir NFC-e'); a emitida tem o 'Ver DANFE' do lado. A emissão é automática, via Focus NFe." },
  { arquivo: "10g-os-passo-garantia", modulo: "Ordens de Serviço", titulo: "Fechar a OS: garantia e avisar (passo 4 de 4)",
    rota: "/ordens-servico",
    passos: [
      { seletor: 'li:has-text("OS 144") button[aria-label^="Mais ações"]' },
      { clicar: "Fechamento" },
    ],
    descricao: "Com as notas emitidas, o último passo: o documento de garantia pro cliente assinar ('Ver garantia') e o aviso de carro pronto pelo WhatsApp, que é o botão laranja ('Avisar o cliente'). Cliente sem WhatsApp, ou avisado no balcão: 'Concluir sem avisar'." },
  { arquivo: "10h-os-pronto", modulo: "Ordens de Serviço", titulo: "Fechar a OS: o resumo do fim",
    rota: "/ordens-servico",
    // A mensagem de WhatsApp de exemplo vira o "carro pronto" da OS 143: o cliente já foi avisado.
    alterarLinhas: { whatsapp_mensagens: { wa1: { chave: "carro_pronto", referencia: "os143" } } },
    passos: [
      { seletor: 'li:has-text("OS 143") button[aria-label^="Mais ações"]' },
      { clicar: "Fechamento" },
    ],
    descricao: "O fim claro: os 4 passos com ✓ e o resumo do que foi feito (faturado, notas emitidas, cliente avisado e quando), com o DANFE e a garantia à mão. O botão laranja é o 'Pronto', que volta pra lista." },
  { arquivo: "10i-os-faturar-confirmar", modulo: "Ordens de Serviço", titulo: "Faturar: a pergunta antes de lançar",
    rota: "/ordens-servico",
    // A forma começa vazia (#1106): sem escolher, o botão não abre a pergunta. O cliente
    // desta OS já pagou em Dinheiro, então "Usar Dinheiro" escolhe a forma num clique.
    passos: [{ clicar: "Faturar" }, { clicar: "Usar Dinheiro" }, { clicar: "Confirmar faturamento" }],
    descricao: "Faturar não tem volta (depois não se acrescenta peça nem serviço), então o programa pergunta antes, numa janela dele e não mais na caixinha cinza do Windows: diz a OS e o valor, explica o que muda, e o foco começa no 'Cancelar', pra um Enter no automático não faturar." },

  // A recusa da SEFAZ por causa do CNPJ do cliente (#1112). O banco de mentira
  // responde a Focus NFe com a recusa só nesta cena (`funcoesDaCena`) e a OS 145,
  // de uma empresa (pessoa jurídica), com peça, perde a NFC-e (`tirarLinhas`).
  { arquivo: "10c-nfce-recusada-cnpj", modulo: "Ordens de Serviço", titulo: "Emitir NFC-e: SEFAZ não reconhece o CNPJ do cliente",
    rota: "/ordens-servico",
    // A OS 145 já tem as notas dela no catálogo; aqui ela volta a ficar sem NFC-e.
    tirarLinhas: { notas_fiscais_arquivos: (n) => n.ordem_servico_id === "os145" && n.tipo === "nfe" },
    // O cliente ganha um CNPJ de exemplo válido (o do cadastro de mentira tem o dígito errado).
    alterarLinhas: { clientes: { c2: { cpf_cnpj: "11.222.333/0001-81" } } },
    funcoesDaCena: {
      "focus-nfe": (corpo) => corpo?.acao === "consultar"
        ? { json: { ok: true, status: 200, dados: {
            status: "erro_autorizacao", status_sefaz: "999", ref: corpo?.ref ?? "os145-nfce-1",
            mensagem_sefaz: "Rejeição: CNPJ 11222333000181 do destinatário não cadastrado na Receita Federal",
          } } }
        : { json: { ok: true, status: 202, dados: { status: "processando_autorizacao" } } },
    },
    passos: [
      { seletor: 'li:has-text("OS 145") button:has-text("Emitir nota")' },
      { clicar: "Emitir NFC-e" },
      { clicar: "Confirmar emissão" },
    ],
    descricao: "Quando a SEFAZ recusa a nota porque ainda não reconhece o CNPJ do cliente, a janela explica em português simples o que aconteceu e mostra a mensagem da SEFAZ, com 'Copiar o erro'. Em vez de repetir a mesma recusa, oferece emitir a nota sem identificar o cliente, num botão laranja que avisa o que muda." },

  // ------------------------------------------------ venda de balcão (FN-09)
  { arquivo: "10b-venda-balcao", modulo: "Ordens de Serviço", titulo: "Venda de balcão",
    rota: "/ordens-servico",
    passos: [
      { clicar: "Venda de balcão" },
      { digitar: "7891234567894", em: 'input[aria-label="Buscar peça"]', enter: true },
      { digitar: "pneu", em: 'input[aria-label="Buscar peça"]' },
    ],
    descricao: "Vender uma peça pra quem não vai deixar o carro, numa tela só: passa o leitor de código de barras (ou procura pelo nome ou pela medida), confere quantidade e preço, e segue pro pagamento. Quem não se identifica compra como 'Consumidor'; quem pede CPF na nota é escolhido ou cadastrado ali mesmo. Baixa o estoque, lança no caixa e abre a NFC-e — tudo o que a OS já fazia." },
  { arquivo: "10c-venda-pagamento", modulo: "Ordens de Serviço", titulo: "Pagamento da venda de balcão",
    rota: "/ordens-servico",
    passos: [
      { clicar: "Venda de balcão" },
      { digitar: "7891234567894", em: 'input[aria-label="Buscar peça"]', enter: true },
      { clicar: "Ir para o pagamento" },
    ],
    descricao: "O mesmo pagamento da OS — dividir em formas, parcelar o cartão com os juros da loja. Venda no Consumidor é sempre recebida na hora: pra deixar a receber, é preciso saber de quem cobrar." },
  { arquivo: "10d-vendas-lista", modulo: "Ordens de Serviço", titulo: "Vendas de balcão na lista",
    rota: "/ordens-servico", passos: [{ seletor: 'button[role="tab"]:has-text("Vendas de balcão")' }],
    descricao: "As vendas de balcão ficam numa aba própria, separadas das ordens de serviço — e fora do ticket médio, que responde quanto rende cada carro atendido. O número é o mesmo contador das OS, então 'Venda 149' e 'OS 148' nunca se repetem." },
  { arquivo: "10e-venda-detalhe", modulo: "Ordens de Serviço", titulo: "Uma venda de balcão já registrada",
    rota: "/ordens-servico",
    passos: [
      { seletor: 'button[role="tab"]:has-text("Vendas de balcão")' },
      { seletor: 'button[aria-label^="Mais ações"]' },
      { clicar: "Fechamento" },
    ],
    descricao: "Aberta pela lista, a venda mostra o que sobra pra fazer depois de registrada: emitir (ou reemitir) a NFC-e, ver o DANFE e imprimir a garantia da peça. As peças de uma venda não mudam depois de registrada." },

  // --------------------------------------------------------- orçamentos (#379)
  { arquivo: "10f-orcamentos", modulo: "Ordens de Serviço", titulo: "Lista de orçamentos",
    rota: "/orcamentos",
    // Cabe em 1024 sem rolar de lado, como a lista de OS (#1091).
    semRolarAPartirDe: 1024,
    descricao: "Os orçamentos que esperam resposta do cliente, com número próprio, total e até quando valem. Passou da validade ganha a etiqueta 'vencido' (ainda dá pra aprovar). Os recusados ficam numa aba à parte. Um orçamento não é venda: não baixa estoque nem entra em número nenhum até ser aprovado." },
  { arquivo: "10f2-orcamentos-balcao", modulo: "Ordens de Serviço", titulo: "Orçamentos do balcão",
    rota: "/orcamentos",
    // O filtro Todos / OS / Balcão (#888).
    passos: [{ seletor: 'button:has-text("Balcão")' }],
    semRolarAPartirDe: 1024,
    descricao: "Os orçamentos feitos na Venda de balcão moram na mesma lista, com a marca 'Balcão', e o filtro mostra só eles. A ação da linha é 'Virar venda': quando o cliente volta, a venda abre já com as peças." },
  { arquivo: "10f3-orcamento-virar-venda", modulo: "Ordens de Serviço", titulo: "Virar venda",
    rota: "/orcamentos",
    passos: [{ seletor: 'button[aria-label="Virar venda — Orçamento 4"]' }],
    descricao: "O orçamento do balcão vira venda com um clique: as peças, o preço e o desconto são os do orçamento (ficam travados); dá pra escolher o cliente e seguir pro pagamento. O estoque só baixa aqui." },
  { arquivo: "10g-orcamento-form", modulo: "Ordens de Serviço", titulo: "Novo orçamento",
    rota: "/orcamentos", passos: [{ clicar: "Novo orçamento" }],
    descricao: "O mesmo formulário da ordem de serviço, com a validade (7 dias, se ninguém mudar) e sem baixa de estoque." },
  { arquivo: "10h-orcamento-aprovar", modulo: "Ordens de Serviço", titulo: "Aprovar um orçamento vencido",
    rota: "/orcamentos",
    // O "Aprovar" é a ação da linha (#1091): abre o orçamento já com a janela.
    passos: [{ seletor: 'button[aria-label="Aprovar — Orçamento 2"]' }],
    descricao: "Aprovar abre uma janela que pede só quem aprovou (por exemplo, 'pelo telefone'). Se o orçamento passou da validade, avisa que o preço pode ter mudado, mas deixa aprovar. Ao aprovar, vira OS em andamento e as peças saem do estoque." },
  { arquivo: "10i-orcamento-recusar", modulo: "Ordens de Serviço", titulo: "Recusar um orçamento",
    // "Recusar" mora no fim do "Mais ações" da linha, longe do "Aprovar" (#1091).
    rota: "/orcamentos",
    passos: [{ seletor: 'button[aria-label="Mais ações — Orçamento 2"]' }, { clicar: "Recusar" }],
    descricao: "Recusar fica longe do Aprovar, no fim do menu de três pontos, e abre a sua própria janela: só ali aparece o motivo (opcional, um clique). O orçamento recusado vai pra aba Recusados e fica como histórico." },

  // ----------------------------------------------------------------- estoque
  // Nos dados de mentira só a Bateria está em falta (zerada, #1103): a cena
  // sobe o mínimo de mais duas, pra foto mostrar o "falta" com o "Comprar" e o
  // "perto" (#1093).
  { arquivo: "11-estoque-produtos", modulo: "Estoque", titulo: "Produtos",
    rota: "/estoque", alterarLinhas: { pecas: { p1: { estoque_minimo: 20 }, p4: { estoque_minimo: 6 } } },
    descricao: "O catálogo de peças no molde de lista: em cima, quantas peças estão no mínimo ou abaixo dele; em cada linha, a barra do estoque contra o mínimo (vermelho quando falta, amarelo perto, verde ok, sempre com o número e a palavra), a última saída e, quando falta, o botão 'Comprar', que abre a tela Comprar (a sugestão de compra). Busca (que também aceita o leitor de código de barras) e filtros em botões. Compartilhado entre as lojas da mesma empresa — o saldo é que fica separado por loja." },
  { arquivo: "11b-estoque-perfil-peca", modulo: "Estoque", titulo: "Perfil da peça",
    rota: "/estoque", alterarLinhas: { pecas: { p1: { estoque_minimo: 20 } } },
    passos: [{ seletor: 'ul[aria-label="Produtos"] li button:has-text("Pneu 175/70 R14")' }],
    descricao: "Clicar no nome de uma peça abre o perfil dela: o saldo grande contra o mínimo, o preço e a última saída de apoio, as movimentações da peça (entrada com '+', saída com '−') e onde ela foi usada (as OS e vendas). Quando falta, o botão principal é 'Comprar'." },
  { arquivo: "12-produto-form", modulo: "Estoque", titulo: "Cadastro de produto",
    rota: "/estoque", passos: [{ clicar: "Novo produto" }],
    descricao: "Além dos dados comuns, guarda tudo que a nota fiscal exige (NCM, CFOP, CSOSN, alíquota de ICMS, origem) e o prazo de garantia da peça, que é o que alimenta o módulo de Garantias. Custo, margem e preço final se calculam entre si nos dois sentidos." },
  // "13-importar-foto" saiu da lista junto com o botão "Importar por foto/PDF",
  // desligado a pedido dela em 25/09/2026 (IMPORTAR_POR_FOTO_LIGADO em
  // src/pages/estoque/ProdutosSection.tsx). Religando o botão, a cena volta:
  // { arquivo: "13-importar-foto", modulo: "Estoque", titulo: "Importar produtos por foto ou PDF",
  //   rota: "/estoque", passos: [{ clicar: "Importar por foto/PDF" }],
  //   descricao: "Lê a nota fiscal do fornecedor por foto ou PDF usando inteligência artificial e devolve os produtos já separados numa tabela editável, pra cadastrar em lote em vez de digitar um por um. A chave da IA fica guardada no servidor, nunca dentro do programa instalado." },
  { arquivo: "14-movimentacoes", modulo: "Estoque", titulo: "Movimentações",
    rota: "/estoque", passos: [{ clicar: "Movimentações" }],
    descricao: "O extrato de tudo que entrou e saiu do estoque, com o motivo (compra, venda, uso em OS, ajuste) e a referência de onde veio, filtrável por Tudo / Entradas / Saídas, por período e por produto. É aqui que se descobre a origem de um saldo estranho." },
  { arquivo: "15-movimento-form", modulo: "Estoque", titulo: "Registrar movimentação manual",
    rota: "/estoque", passos: [{ clicar: "Movimentações" }, { clicar: "Registrar movimentação" }],
    descricao: "Entrada ou saída lançada à mão, quando não veio de uma compra nem de uma OS — perda, devolução, transferência entre depósitos." },
  { arquivo: "16-contagem", modulo: "Estoque", titulo: "Contagem de estoque (inventário)",
    rota: "/estoque", passos: [{ clicar: "Contagem" }],
    descricao: "Inventário físico por depósito: digita-se quanto foi contado de verdade, o sistema mostra quanto deveria ter e, havendo diferença, gera o ajuste no estoque sozinho." },
  { arquivo: "17-estoque-relatorios", modulo: "Estoque", titulo: "Relatórios de estoque",
    rota: "/estoque", passos: [{ clicar: "Relatórios" }],
    descricao: "Quanto dinheiro está parado em peça, o que está com saldo negativo (sinal de erro de lançamento) e o que não tem movimentação há tempo demais." },
  // A tela Comprar (#1104): a Sugestão de compra, que saiu de Fornecedores. O
  // mesmo mínimo alto da cena 11, pra ter peça faltando nos blocos.
  { arquivo: "17b-estoque-comprar", modulo: "Estoque", titulo: "Comprar: a sugestão de compra",
    rota: "/estoque", alterarLinhas: { pecas: { p1: { estoque_minimo: 20 }, p4: { estoque_minimo: 6 } } },
    passos: [{ seletor: 'nav[aria-label="Partes do estoque"] button:has-text("Comprar")' }],
    descricao: "Uma pergunta: quanto comprar e de quem? Em cima, a data da conta, o total a comprar e quantas peças zeradas ainda vendem. Os botões filtram (Pedir agora, Vai acabar, Zerados, Pouco histórico, Todos). As peças vêm em blocos por fornecedor, cada um com o prazo de entrega, o total e um botão 'Gerar pedido', que confirma antes. A quantidade de cada peça pode ser mudada (a tela marca 'você mudou de 7 pra 10'), e a zerada que vende aparece em cima, com a marca. Quem decide é você." },
  { arquivo: "17c-estoque-comprar-por-que", modulo: "Estoque", titulo: "Comprar: o \"Por quê?\" de uma peça",
    rota: "/estoque", alterarLinhas: { pecas: { p1: { estoque_minimo: 20 }, p4: { estoque_minimo: 6 } } },
    passos: [
      { seletor: 'nav[aria-label="Partes do estoque"] button:has-text("Comprar")' },
      { seletor: 'button[aria-label^="Por quê?"] >> nth=0' },
    ],
    descricao: "O 'Por quê?' abre embaixo da peça a conta em uma frase (quanto vende, em quanto tempo chega, quanto ter), o preço do fornecedor, o mês passado e a média por semana, e um gráfico pequeno dos últimos 3 meses com os dias em que ela ficou zerada marcados embaixo." },
  // A aba Preços e o chip "Pneus por medida" (#1110). Os dados de mentira são
  // mexidos só enquanto a cena dura: duas cotações viram "subiu" (o mesmo
  // fornecedor, o preço antigo mais baixo), duas peças ficam com margem baixa
  // (uma negativa) e a Rovelo e a Pirelli passam a ter a mesma medida.
  { arquivo: "17d-estoque-comprar-precos", modulo: "Estoque", titulo: "Comprar: a aba Preços",
    rota: "/estoque",
    alterarLinhas: {
      pecas: { p3: { preco_venda: 280 }, p4: { preco_venda: 125 } },
      cotacoes_pecas: {
        ct2: { fornecedor_id: "fo1", preco: 190, fornecedor: { nome: "Distribuidora Central de Pneus Ltda" } },
        ct5: { fornecedor_id: "fo3", preco: 240, fornecedor: { nome: "Suspensão & Cia Comércio" } },
      },
    },
    passos: [
      { seletor: 'nav[aria-label="Partes do estoque"] button:has-text("Comprar")' },
      { seletor: '[role="tab"]:has-text("Preços")' },
    ],
    descricao: "A segunda aba do Comprar. 'Subiu de preço' lista a peça cuja última cotação veio 10% ou mais acima da anterior do mesmo fornecedor (antes, agora e a diferença; quando outro fornecedor cobra menos, uma linha pequena diz quanto). 'Margem baixa' lista a peça cujo preço de venda de hoje deixa menos de 10% sobre o custo da última compra; a que vende abaixo do custo leva o selo 'Negativa'. É só aviso: nenhum preço muda sozinho, e por isso não há botão de pedido aqui." },
  { arquivo: "17e-estoque-comprar-por-medida", modulo: "Estoque", titulo: "Comprar: pneus por medida",
    rota: "/estoque",
    alterarLinhas: { pecas: { p1: { estoque_minimo: 20 }, p2: { descricao: "Pneu Pirelli 175/70 R14", medida: "175/70 R14", estoque_minimo: 12 }, p4: { estoque_minimo: 6 } } },
    passos: [
      { seletor: 'nav[aria-label="Partes do estoque"] button:has-text("Comprar")' },
      { seletor: 'button:has-text("Pneus por medida")' },
    ],
    descricao: "O botão 'Pneus por medida' troca os blocos por fornecedor por um bloco por medida: todas as marcas da mesma medida juntas, com quanto a loja tem, quanto vende por semana e quanto está pra comprar (a quantidade que ficou na Sugestão). É só leitura: o 'Gerar pedido' continua nos blocos por fornecedor." },
  // A aba "Dinheiro parado" do Comprar (#1109).
  { arquivo: "17d-estoque-comprar-dinheiro-parado", modulo: "Estoque", titulo: "Comprar: o dinheiro parado",
    rota: "/estoque",
    passos: [
      { seletor: 'nav[aria-label="Partes do estoque"] button:has-text("Comprar")' },
      { seletor: 'button[role="tab"]:has-text("Dinheiro parado")' },
    ],
    descricao: "Quanto dinheiro está preso em peça que não gira: o total em cima (só das peças com custo) e dois grupos, as sem venda há mais de 90 dias e as com estoque pra mais de 6 meses pelo ritmo de venda, cada um com o maior valor primeiro. Peça sem custo aparece com 'sem custo' e não soma. Em cima, quando há, 'N peças com cadastro a arrumar' abre a lista do saldo negativo, sem custo e sem cotação, com o link pra cada peça." },

  // ------------------------------------------------------------ fornecedores
  { arquivo: "18-fornecedores", modulo: "Fornecedores", titulo: "Cadastro de fornecedores",
    rota: "/fornecedores",
    descricao: "Quem vende pra loja, no molde de lista: busca em cima (pelo nome, CNPJ, telefone ou cidade), o nome em cima e o contato embaixo em cada linha, e editar, inativar e excluir no '⋯'. Clicar no nome abre o perfil do fornecedor. Também é compartilhado entre as lojas da mesma empresa." },
  // O perfil (#1098): a conta cp3 ganha o nome do fornecedor na descrição, do
  // jeito que a nota XML grava, pra foto mostrar o "quanto deve" com o atrasado.
  { arquivo: "18b-fornecedor-perfil", modulo: "Fornecedores", titulo: "Perfil do fornecedor",
    rota: "/fornecedores",
    alterarLinhas: { contas_pagar: { cp3: { descricao: "NF 4521 — Distribuidora Central de Pneus Ltda (1/1)" } } },
    passos: [{ seletor: 'ul[aria-label="Fornecedores"] li button:has-text("Distribuidora Central")' }],
    descricao: "Clicar no nome de um fornecedor abre o perfil dele: quanto a loja deve (a soma das contas a pagar em aberto com o nome dele na descrição), com o atrasado em vermelho e o que vence em 7 dias em amarelo; o total comprado, os pedidos em aberto e a última compra de apoio; o contato com o botão do WhatsApp; e embaixo os pedidos, o que comprou e as contas em aberto." },
  { arquivo: "19-fornecedor-form", modulo: "Fornecedores", titulo: "Ficha do fornecedor",
    rota: "/fornecedores", passos: [{ clicar: "Novo fornecedor" }],
    descricao: "O formulário do fornecedor, numa janela por cima da lista, com endereço preenchido pelo CEP e a opção de inativar em vez de excluir, pra não perder o histórico de compras ligado a ele." },
  { arquivo: "20-pedidos-compra", modulo: "Fornecedores", titulo: "Pedidos de compra",
    rota: "/fornecedores", passos: [{ aba: "Pedidos de compra" }],
    descricao: "O que foi pedido pra cada fornecedor e em que pé está: pendente, parcial (chegou parte) ou recebido. 'Receber' (o próximo passo) e 'Importar XML de nota fiscal' ficam à vista no topo. Cada pedido tem número sequencial por loja." },
  { arquivo: "21-pedido-form", modulo: "Fornecedores", titulo: "Novo pedido de compra",
    rota: "/fornecedores", passos: [{ aba: "Pedidos de compra" }, { clicar: "Novo pedido" }],
    descricao: "Monta o pedido item a item. Ao escolher a peça, o sistema mostra o que cada fornecedor cobrou dela nas últimas compras, do mais barato pro mais caro, com um botão pra usar aquele preço." },
  { arquivo: "22a-receber-qual-pedido", modulo: "Fornecedores", titulo: "Qual pedido chegou?",
    rota: "/fornecedores", passos: [{ aba: "Pedidos de compra" }, { clicar: "Receber" }],
    descricao: "O 'Receber' do topo: com um pedido só esperando, vai direto na conferência dele; com mais de um, pergunta qual chegou." },
  { arquivo: "22-receber-pedido", modulo: "Fornecedores", titulo: "Conferência de recebimento",
    rota: "/fornecedores", passos: [{ aba: "Pedidos de compra" }, { seletor: 'button[aria-label^="Receber — "]' }],
    descricao: "Quando a mercadoria chega, confere-se quanto veio de cada item — pode ser parcial, em mais de uma vez. O sistema lança a entrada no estoque e recalcula o status do pedido sozinho." },
  { arquivo: "23-importar-xml", modulo: "Fornecedores", titulo: "Importar XML da nota do fornecedor",
    rota: "/fornecedores", passos: [{ aba: "Pedidos de compra" }, { clicar: "Importar XML de nota fiscal" }],
    descricao: "Lê o arquivo XML que o fornecedor emite, acha o fornecedor pelo CNPJ, casa cada item com uma peça já cadastrada e cria o pedido já como recebido — com entrada de estoque e histórico de preço gravados de uma vez." },

  // ---------------------------------------------------------------- serviços
  { arquivo: "24-servicos", modulo: "Serviços", titulo: "Catálogo de serviços",
    rota: "/servicos",
    descricao: "A lista de mão de obra que a loja vende (alinhamento, troca de óleo, montagem), com busca pelo nome ou código e filtro Todos / Ativos / Inativos. Cada linha mostra o preço padrão; o custo, que permite calcular o lucro de verdade nos relatórios, fica no cadastro." },
  // Sem nenhum serviço: a frase e o botão pra começar (o estado vazio do molde, #1093).
  { arquivo: "24b-servicos-vazio", modulo: "Serviços", titulo: "Catálogo de serviços vazio",
    rota: "/servicos", tirarLinhas: { servicos: () => true },
    descricao: "Loja que ainda não cadastrou nenhum serviço: a lista diz isso numa frase e oferece o botão pra cadastrar o primeiro." },
  { arquivo: "25-servico-form", modulo: "Serviços", titulo: "Cadastro de serviço",
    rota: "/servicos", passos: [{ clicar: "Novo serviço" }],
    descricao: "Abre numa janela por cima da lista. Descrição, código, categoria, preço padrão e custo, e de quanto em quanto tempo o cliente deve voltar (em dias ou em km; vazio = não gera lembrete). O preço padrão é só uma sugestão: na ordem de serviço dá pra mudar item a item." },

  // ------------------------------------------------------------------- caixa
  { arquivo: "26-caixa-diario", modulo: "Caixa Diário", titulo: "Caixa do dia",
    rota: "/caixa",
    descricao: "Uma página só: o saldo do dia em destaque (com o de ontem pra comparar) e o botão de fechar o caixa, logo abaixo o dinheiro na gaveta, o Pix e cartão e o lucro do dia, e a lista dos lançamentos do dia escolhido. Do lado: as formas de pagamento do dia, o cartão do mês (saídas ou entradas por categoria, numa chave) e os últimos fechamentos." },
  { arquivo: "27-caixa-form", modulo: "Caixa Diário", titulo: "Lançamento manual no caixa",
    rota: "/caixa", passos: [{ clicar: "Novo lançamento" }],
    descricao: "Dinheiro que entrou ou saiu sem passar por uma ordem de serviço — venda de sucata, pagamento de fornecedor, troco. Na ordem do balcão: entrada ou saída, o valor, a forma de pagamento escolhida na lista e a categoria, que é o que faz esses valores aparecerem organizados nos relatórios." },
  // A lista de categorias aberta (#1236): ela abria cortada pelo corpo da janela, que rola.
  // A varredura de largura confere que a lista aparece inteira.
  { arquivo: "27b-caixa-form-categoria", modulo: "Caixa Diário", titulo: "Lançamento no caixa: escolher a categoria",
    rota: "/caixa",
    passos: [
      { clicar: "Novo lançamento" },
      { clicar: "Saída" },
      { seletor: '[role="dialog"] input[role="combobox"]' },
    ],
    descricao: "A categoria é escolhida numa lista que abre por cima da janela, inteira, e dá pra digitar pra filtrar. Sem espaço embaixo, a lista abre pra cima." },
  { arquivo: "28-caixa-entradas", modulo: "Caixa Diário", titulo: "Entradas",
    rota: "/caixa", passos: [{ clicar: "Entradas" }],
    descricao: "O filtro Entradas da lista do dia: só o dinheiro que entrou no dia escolhido, com o total embaixo." },
  { arquivo: "29-caixa-saidas", modulo: "Caixa Diário", titulo: "Saídas",
    rota: "/caixa", passos: [{ clicar: "Saídas" }],
    descricao: "O filtro Saídas da lista do dia: as despesas do dia escolhido. É o outro lado do Contas a Pagar: aqui fica o que já saiu, lá fica o que ainda vai vencer." },
  { arquivo: "29c-caixa-cartao-a-receber", modulo: "Caixa Diário", titulo: "Cartão a receber",
    rota: "/caixa", passos: [{ clicar: "Cartão a receber" }],
    descricao: "O que as maquininhas ainda vão depositar, dia a dia e já sem a taxa, numa janela aberta pelo botão do lado da página. É só uma previsão pra saber quando o dinheiro do cartão chega: não vira conta a receber nem lançamento no Caixa." },
  // O fechamento em 4 passos (#1090): uma foto por passo.
  { arquivo: "29b-caixa-fechamento", modulo: "Caixa Diário", titulo: "Fechamento do caixa: o troco da manhã",
    rota: "/caixa", passos: [{ clicar: "Fechar o caixa de hoje" }],
    descricao: "O fechamento anda em 4 passos com nome: troco da manhã, contar a gaveta, Pix e cartão, conferir e fechar. No primeiro, o troco que já estava na gaveta ao abrir (vem o do último fechamento; no primeiro fechamento da loja, o programa pede) e a conta do que devia estar na gaveta. Abre numa janela pelo botão laranja do saldo do dia." },
  { arquivo: "29d-caixa-fechamento-contar", modulo: "Caixa Diário", titulo: "Fechamento do caixa: contar a gaveta",
    rota: "/caixa",
    passos: [
      { clicar: "Fechar o caixa de hoje" },
      { clicar: "Contar a gaveta" },
      { clicar: "Ajuda pra contar as notas" },
      { digitar: "3", em: 'input[id$="-n100"]' },
      { digitar: "4", em: 'input[id$="-n50"]' },
      { digitar: "6", em: 'input[id$="-n20"]' },
      { digitar: "12,50", em: 'input[id$="-moedas"]' },
    ],
    descricao: "Um campo grande pro valor contado e, se quiser, a ajuda pra contar as notas: quantas de 200, 100, 50… e o valor das moedas, com a soma indo sozinha pro campo. A diferença aparece na hora, grande e em palavras (\"Faltam R$ 69,00\", \"Sobram R$ 5,00\", \"Bateu certinho\"), contra o que devia estar na gaveta." },
  { arquivo: "29e-caixa-fechamento-pix", modulo: "Caixa Diário", titulo: "Fechamento do caixa: Pix e cartão",
    rota: "/caixa",
    passos: [
      { clicar: "Fechar o caixa de hoje" },
      { clicar: "Contar a gaveta" },
      { digitar: "500", em: 'input[name="contado"]' },
      { clicar: "Ver Pix e cartão" },
    ],
    descricao: "Pix e cartão não passam pela gaveta: aparecem à parte, pra conferir com o extrato do banco e da maquininha, sem mudar a conta da gaveta." },
  { arquivo: "29f-caixa-fechamento-conferir", modulo: "Caixa Diário", titulo: "Fechamento do caixa: conferir e fechar",
    rota: "/caixa",
    passos: [
      { clicar: "Fechar o caixa de hoje" },
      { clicar: "Contar a gaveta" },
      { digitar: "500", em: 'input[name="contado"]' },
      { clicar: "Ver Pix e cartão" },
      { clicar: "Conferir e fechar" },
    ],
    descricao: "O resumo antes de fechar: a diferença em palavras, o troco, o que devia ter e o contado, e a observação. Se faltou ou sobrou, a diferença vira um lançamento de verdade (Quebra ou Sobra de caixa) e nunca some. O fechar pergunta na janela do programa; no fim, \"Caixa fechado\" com o Resumo pro dono." },

  // ---------------------------------------------------------- contas a pagar
  // No molde de lista da leva 8 (#1094). O erro e o esqueleto do "carregando"
  // não têm cena (o banco de mentira não sabe falhar só numa cena): estão nos
  // testes do MoldeLista.
  { arquivo: "30-contas-pagar", modulo: "Contas a Pagar", titulo: "Contas a pagar",
    rota: "/contas-pagar", semRolarAPartirDe: 1024,
    descricao: "O que a loja ainda deve, com vencimento. Em cima, o número que decide: a soma das contas atrasadas (de qualquer mês), ao lado do total do mês e do que falta pagar nele. A busca e o filtro por mês ficam juntos em cima da lista, e o atrasado aparece primeiro: vermelho \"Atrasada\", amarelo \"Vence hoje\" ou \"Vence em 2 dias\", sempre com a palavra. Cada linha tem uma ação (Pagar); excluir fica no ⋯. Conta marcada como mensal se recria sozinha depois de paga." },
  { arquivo: "30a-contas-pagar-atrasadas", modulo: "Contas a Pagar", titulo: "Contas a pagar: só as atrasadas",
    rota: "/contas-pagar", semRolarAPartirDe: 1024, passos: [{ clicar: "Ver as atrasadas" }],
    descricao: "O \"Ver as atrasadas\" do cartão mostra só as contas vencidas e não pagas, de todos os meses, da mais velha pra mais nova." },
  { arquivo: "30b-contas-pagar-vazio", modulo: "Contas a Pagar", titulo: "Contas a pagar de uma loja que ainda não lançou nenhuma",
    rota: "/contas-pagar", semRolarAPartirDe: 1024, tirarLinhas: { contas_pagar: () => true },
    descricao: "Sem nenhuma conta: a lista diz isso numa frase e oferece o botão pra cadastrar. Num mês sem conta, a frase é \"Nenhuma conta neste mês\"." },
  { arquivo: "31-conta-pagar-form", modulo: "Contas a Pagar", titulo: "Nova conta a pagar",
    rota: "/contas-pagar", passos: [{ clicar: "Nova conta" }],
    descricao: "Abre numa janela por cima da lista. Descrição, valor, vencimento e categoria. Marcando 'conta mensal', dá pra dizer até quando ela se repete — em branco, repete pra sempre." },
  { arquivo: "32-pagar-conta", modulo: "Contas a Pagar", titulo: "Pagar uma conta (com valor diferente)",
    rota: "/contas-pagar",
    passos: [{ clicar: "Pagar" }, { digitar: "9999", em: '[role="dialog"] input[type="number"]' }],
    descricao: "O valor vem preenchido com o da conta. Se o valor digitado for diferente, aparece em amarelo logo embaixo quanto é a mais ou a menos que a conta: é só um aviso, dá pra salvar assim mesmo (juros, pagamento de uma parte). A forma de pagamento é escolhida na mesma lista do Caixa. O sistema lança a saída no caixa sozinho e, se a conta for mensal, já cria a do mês seguinte. Dá pra desfazer no ⋯ se foi engano." },

  // -------------------------------------------------------- contas a receber
  { arquivo: "33-contas-receber", modulo: "Contas a Receber", titulo: "Contas a receber",
    rota: "/contas-receber", semRolarAPartirDe: 1024,
    descricao: "O espelho do Contas a Pagar, com as mesmas colunas: o que a loja tem pra receber, o cartão das atrasadas em cima, a busca pelo cliente e o filtro por mês. Cada linha tem uma ação (Receber); cobrar no WhatsApp, abrir a OS e a ficha do cliente ficam no ⋯. Nasce sozinha quando uma OS é faturada como 'a receber depois', e também pode ser lançada à mão." },
  { arquivo: "33a-contas-receber-atrasadas", modulo: "Contas a Receber", titulo: "Contas a receber: só as atrasadas",
    rota: "/contas-receber", semRolarAPartirDe: 1024, passos: [{ clicar: "Ver as atrasadas" }],
    descricao: "Quem já devia ter pago e não pagou, de todos os meses, do mais velho pro mais novo: a lista de quem cobrar." },
  { arquivo: "34-conta-receber-form", modulo: "Contas a Receber", titulo: "Nova conta a receber",
    rota: "/contas-receber", passos: [{ clicar: "Nova conta" }],
    descricao: "Abre numa janela. Cliente, descrição, valor e previsão de recebimento." },
  { arquivo: "35-receber-conta", modulo: "Contas a Receber", titulo: "Receber uma conta",
    rota: "/contas-receber", passos: [{ clicar: "Receber" }],
    descricao: "Ao confirmar o recebimento, a entrada é lançada no caixa daquele dia — é o que evita cobrar duas vezes ou esquecer de dar baixa. Valor diferente da conta só avisa, e a forma de pagamento é escolhida na lista." },

  // ---------------------------------------------------------------- relações
  { arquivo: "36-relacoes", modulo: "Relações", titulo: "Relações: o resumo e os gráficos do período",
    rota: "/relatorios",
    descricao: "Tudo numa página só, com um período lá em cima (hoje, esta semana, este mês, mês passado, este ano, ou as datas que quiser) e os botões Ir para. Em destaque, a Sobra das OS (o vendido menos o custo das peças e dos serviços), e ao lado Vendido, Recebido e Falta receber, cada um comparado com o mês anterior. Abaixo, o mês até hoje contra o anterior e o dia a dia lado a lado, e a ponte do vendido ao que sobrou (com as despesas). Cada gráfico tem como título a resposta, e o Ver como tabela mostra os mesmos números." },
  { arquivo: "37-por-item", modulo: "Relações", titulo: "O que me dá dinheiro",
    rota: "/relatorios", passos: [{ clicar: "Por item" }],
    descricao: "Ranking das peças e serviços pela Sobra das OS de cada um, do que mais dá pro que menos dá, com o de cada R$ 100, sobra e a média da loja. Item sem custo informado avisa e leva a cadastrar o custo. O Ver todos abre a tabela completa." },
  { arquivo: "37a-curva-abc", modulo: "Relações", titulo: "Curva ABC",
    rota: "/relatorios", passos: [{ clicar: "Curva ABC" }],
    descricao: "Peças, serviços e clientes em A, B e C pelo quanto rendem no período, por venda ou por lucro. O A são os poucos que fazem a maior parte: o que não pode faltar no estoque e os clientes mais importantes. Com menos de 10 itens, o título avisa que a curva ainda não diz muito." },
  { arquivo: "37b-proximos-dias", modulo: "Relações", titulo: "Próximos 30 dias",
    rota: "/relatorios", passos: [{ clicar: "Próximos 30 dias" }],
    descricao: "O que vai entrar (contas a receber) e sair (contas a pagar) nos próximos 7, 30, 60 ou 90 dias, com o saldo em degraus a partir de hoje: o título diz quanto falta cobrir e o dia mais apertado vem apontado. O Ver como tabela abre dia a dia, com as contas previstas e atrasadas." },

  { arquivo: "36c-relacoes-dre", modulo: "Relações", titulo: "Relações: o DRE mês a mês",
    rota: "/relatorios", passos: [{ clicar: "DRE" }],
    descricao: "A aba DRE conta o dinheiro da loja de cima pra baixo, um mês por coluna e o total no fim: receita bruta, o que saiu pra vender, o resultado bruto, as despesas e o resultado do mês. Cada valor traz embaixo quanto é da receita. Lançamento do Caixa sem grupo aparece numa faixa no topo com o botão Classificar, e o botão Imprimir / salvar em PDF gera o documento." },
  { arquivo: "36d-relacoes-dre-despesas", modulo: "Relações", titulo: "Relações: o DRE com as despesas abertas",
    // O botão da linha leva o sinal "(−)" junto do rótulo: não casa por texto exato.
    rota: "/relatorios", passos: [{ clicar: "DRE" }, { seletor: 'button[aria-expanded]:has-text("Despesas operacionais")' }],
    descricao: "Clicando numa linha com seta, o detalhe abre: as despesas operacionais mostram cada grupo e, dentro dele, as categorias do Caixa. Dentro das despesas, cada valor traz também quanto é do resultado bruto, pra ver o peso de cada gasto no que sobrou das vendas." },
  { arquivo: "36e-relacoes-de-onde-vieram", modulo: "Relações", titulo: "Relações: de onde vieram os clientes",
    // O detalhe do Google aberto: a cena mede também as linhas de dentro.
    rota: "/relatorios", passos: [{ clicar: "De onde vieram" }, { seletor: 'button[aria-expanded]:has-text("Google")' }],
    descricao: "A aba De onde vieram mostra, no período lá de cima, quanto cada origem (Google, indicação, anúncio no Instagram...) trouxe de clientes novos, de vendas e de dinheiro, com o ticket médio e a parte de cada uma no total. Clicando numa origem, abre o detalhe por anúncio ou por quem indicou. A linha Não informado sempre aparece, pra loja ver quanto ainda falta marcar. Embaixo, os orçamentos de cada origem e quantos viraram OS." },

  // --------------------------------------------------------------- garantias
  { arquivo: "38-garantias", modulo: "Garantias", titulo: "Garantias em vigor",
    rota: "/garantias",
    descricao: "Toda peça vendida com prazo de garantia aparece aqui, com a placa, o cliente e quando a garantia vence, contra hoje ('Vence em 5 dias'). A que vence primeiro fica em cima; amarelo é 'vence logo', vermelho é vencida, sempre com a palavra. Dá pra buscar por produto, cliente ou placa. Não é um cadastro à parte: sai da própria ordem de serviço, então nunca fica desatualizado." },

  // ----------------------------------------------------------- notas fiscais
  { arquivo: "39-notas-nfe", modulo: "Notas Fiscais", titulo: "Notas de produto (NFC-e)",
    rota: "/notas-fiscais",
    descricao: "O arquivo de todas as notas de venda de peça, mês a mês: a lista abre no mês mais novo, e a busca acha a nota pelo número, pelo cliente ou pela OS em qualquer mês. As emitidas pelo próprio sistema entram aqui sozinhas; as antigas podem ser enviadas à mão. Os botões do mês baixam os XMLs (ou XML e PDF) de uma vez, no formato que a contabilidade pede." },
  // Desde a tarefa 12 do visual novo (#990), a linha mostra "Nota do cliente"
  // (era "Ver DANFE") e "Versão para o cliente" mora no "Mais ações".
  { arquivo: "39b-nota-do-cliente", modulo: "Notas Fiscais", titulo: "A nota do cliente",
    rota: "/notas-fiscais", passos: [{ clicar: "Nota do cliente" }],
    descricao: "O PDF da nota que o sistema emitiu, pra ver, imprimir e mandar ao cliente quando ele volta pedindo. Cada botão de baixar diz o que baixa e pra quem: o PDF pro cliente, o XML pro contador." },
  { arquivo: "39c-versao-para-o-cliente", modulo: "Notas Fiscais", titulo: "Versão para o cliente (resumo do XML)",
    rota: "/notas-fiscais",
    passos: [
      { seletor: 'li:has-text("Autorizada") button[aria-haspopup="menu"]' },
      { clicar: "Versão para o cliente (resumo do XML)" },
    ],
    descricao: "Um resumo legível que o programa monta a partir do XML. É o que existe pra nota feita fora do programa, que não tem PDF guardado." },
  { arquivo: "40-notas-nfse", modulo: "Notas Fiscais", titulo: "Notas de serviço (NFS-e)",
    rota: "/notas-fiscais", passos: [{ aba: "Notas dos serviços (NFS-e)" }],
    descricao: "O mesmo arquivo, para as notas de serviço emitidas na prefeitura. 'Nota do cliente' abre o PDF da nota, 'Versão para o cliente' monta um recibo legível a partir do XML, e 'Cancelar nota' cancela de verdade na prefeitura, com justificativa." },
  { arquivo: "41-enviar-xml", modulo: "Notas Fiscais", titulo: "Enviar XML manualmente",
    rota: "/notas-fiscais", passos: [{ clicar: "Enviar XML" }],
    descricao: "Para notas emitidas fora do sistema (pela contabilidade, por exemplo), guardando tudo no mesmo lugar — a lei exige manter o XML por cinco anos." },
  { arquivo: "42-cancelar-nota", modulo: "Notas Fiscais", titulo: "Cancelar uma nota emitida",
    // "Cancelar nota" deixou de ser um link solto na linha e passou a viver
    // dentro do menu de três pontinhos (item TR-02.1) — por isso os 2 passos.
    rota: "/notas-fiscais",
    // "Cancelar nota" só existe na nota autorizada que o programa emitiu.
    passos: [{ seletor: 'li:has-text("Autorizada") button[aria-haspopup="menu"]' }, { clicar: "Cancelar nota" }],
    descricao: "Cancela na SEFAZ ou na prefeitura uma nota que o sistema emitiu. Exige uma justificativa de no mínimo 15 caracteres, que é o que o órgão pede. A janela já diz qual nota: o número e o cliente." },
  // "Cancelar nota" (#1095): a justificativa e, antes de ir lá fora, a janela
  // de confirmar dizendo qual nota (o número e o cliente).
  { arquivo: "42b-cancelar-nota-confirmar", modulo: "Notas Fiscais", titulo: "Cancelar uma nota: a última pergunta",
    rota: "/notas-fiscais",
    passos: [
      { seletor: 'li:has-text("Autorizada") button[aria-haspopup="menu"]' },
      { clicar: "Cancelar nota" },
      { digitar: "Nota emitida com o valor errado", em: "textarea" },
      { clicar: "Cancelar nota" },
    ],
    descricao: "Cancelar vale na SEFAZ ou na prefeitura e não tem volta. Primeiro a justificativa (pelo menos 15 letras); depois, uma última pergunta que diz qual nota vai ser cancelada, com o número e o cliente, e começa no 'Cancelar', pra um Enter sem pensar não cancelar nada." },

  // ------------------------------------------------------------ funcionários
  { arquivo: "43-funcionarios", modulo: "Funcionários", titulo: "Lista de funcionários",
    rota: "/funcionarios",
    descricao: "Quem trabalha na loja, no molde de lista: busca em cima (nome, cargo, login ou telefone), o nome em cima e o cargo embaixo, e editar os dados e inativar no '⋯'. Clicar no nome abre o perfil do funcionário. Serve pra escolher o vendedor da ordem e o técnico de cada item, inclusive quem não usa o sistema; todo operador criado nas Configurações ganha uma ficha aqui automaticamente." },
  // O perfil (#1099): a Bruna vende as OS pares, então tem comissão no mês.
  { arquivo: "43b-funcionario-perfil", modulo: "Funcionários", titulo: "Perfil do funcionário",
    rota: "/funcionarios",
    passos: [{ seletor: 'ul[aria-label="Funcionários"] li button:has-text("Bruna Tavares")' }],
    descricao: "Clicar no nome de um funcionário abre o perfil: nome, cargo e contato no cabeçalho, e a comissão como uma conta de 3 linhas (lucro gerado × a % dele = comissão, menos o já pago, igual ao que falta pagar). Cada aviso é uma frase do lado da linha de que fala. Embaixo, as OS que vendeu, os itens que executou e os pagamentos de comissão. \"Pagar comissão\" pede confirmação com o nome e o valor." },
  { arquivo: "44-funcionario-form", modulo: "Funcionários", titulo: "Ficha do funcionário",
    rota: "/funcionarios", passos: [{ clicar: "Novo funcionário" }],
    descricao: "Ficha de RH completa numa janela, em duas partes (Dados gerais e Família), sem abas: documentos, endereço, cargo, admissão, salário e a porcentagem de comissão que alimenta o cálculo de comissões. Dados de saúde ficaram de fora de propósito, por serem informação sensível." },
  { arquivo: "45-funcionario-familia", modulo: "Funcionários", titulo: "Ficha do funcionário — Família",
    rota: "/funcionarios", passos: [{ clicar: "Novo funcionário" }, { rolar: 2400 }],
    descricao: "A segunda parte da ficha, logo abaixo dos dados gerais na mesma janela: filiação, naturalidade, cônjuge e a lista de filhos — o que costuma ser exigido em documento de admissão." },
  { arquivo: "46-comissoes", modulo: "Funcionários", titulo: "Comissões",
    rota: "/funcionarios", passos: [{ aba: "Comissões" }],
    descricao: "Quanto cada um vendeu, quanto de lucro gerou e quanto tem de comissão, separando quem vendeu de quem executou. Quando o número merece desconfiança (peça sem custo, OS ainda não recebida, funcionário sem porcentagem), uma frase curta aparece na linha da pessoa, no lugar das faixas de aviso empilhadas de antes." },

  // ---------------------------------------------------------- configurações
  { arquivo: "47-configuracoes", modulo: "Configurações", titulo: "Operadores",
    rota: "/configuracoes",
    descricao: "Só o administrador entra aqui. Cria os operadores e marca no detalhe a que módulo cada um tem acesso, redefine senha esquecida. Cada seção abre sozinha: abrir uma fecha a outra." },
  { arquivo: "48-operador-form", modulo: "Configurações", titulo: "Cadastro de operador",
    rota: "/configuracoes", passos: [{ clicar: "+ Novo operador" }],
    descricao: "Usuário, senha e as permissões marcadas uma a uma. Quem tem acesso a mais de uma loja também escolhe aqui quais." },
  { arquivo: "49-config-fiscal", modulo: "Configurações", titulo: "Dados fiscais da loja",
    rota: "/configuracoes", passos: [{ secao: "Dados fiscais da loja" }],
    descricao: "CNPJ, regime tributário, inscrições e o token do serviço de emissão de nota. É o que o sistema usa pra emitir NFC-e e NFS-e, e também o cabeçalho do documento de garantia." },
  { arquivo: "50-config-juros", modulo: "Configurações", titulo: "Juros de parcelamento",
    rota: "/configuracoes", passos: [{ secao: "Juros de parcelamento" }],
    descricao: "O percentual cobrado em cada número de parcelas no cartão. É o que o faturamento da OS usa pra calcular o valor da parcela na frente do cliente." },
  { arquivo: "50b-config-taxas-maquininha", modulo: "Configurações", titulo: "Taxas da maquininha",
    rota: "/configuracoes", passos: [{ secao: "Taxas da maquininha" }],
    descricao: "O que a maquininha cobra da loja em cada venda no cartão e em quantos dias o dinheiro cai. Linha em branco, o programa não calcula. Não muda o que o cliente paga nem o Caixa." },
  { arquivo: "47b-config-lojas", modulo: "Configurações", titulo: "Lojas",
    rota: "/configuracoes", passos: [{ secao: "Lojas" }],
    descricao: "As lojas da empresa. Cada uma tem seu estoque, caixa, ordens de serviço e configurações; clientes, peças, serviços e categorias são de todas. É o que permite uma empresa com mais de uma loja usar o mesmo sistema." },
  { arquivo: "51-config-categorias", modulo: "Configurações", titulo: "Categorias de produto",
    rota: "/configuracoes", passos: [{ secao: "Categorias de produto" }],
    descricao: "As categorias organizam produtos, serviços e lançamentos de caixa, e são o que deixa os relatórios agrupados de um jeito que faz sentido pra loja. Excluir uma pergunta antes, na janela do programa, com o nome dela." },
  { arquivo: "51b-config-depositos", modulo: "Configurações", titulo: "Depósitos",
    rota: "/configuracoes", passos: [{ secao: "Depósitos" }],
    descricao: "Depósitos são os lugares físicos onde a peça fica guardada dentro da loja. Toda loja já nasce com um; só cria mais quem guarda peça em mais de um lugar." },
  { arquivo: "52b-config-whatsapp", modulo: "Configurações", titulo: "Mensagens de WhatsApp",
    rota: "/configuracoes", passos: [{ secao: "Mensagens de WhatsApp" }],
    descricao: "O link de avaliação no Google, o contato da contabilidade e os textos que o sistema abre no WhatsApp (cobrança, carro pronto, pedido ao fornecedor e os outros). Um Salvar só, grudado no pé da seção, grava tudo o que mudou de uma vez." },
  { arquivo: "52-config-garantia", modulo: "Configurações", titulo: "Texto de garantia",
    rota: "/configuracoes", passos: [{ secao: "Texto de garantia" }],
    descricao: "O texto que sai no documento de garantia entregue ao cliente. Os trechos entre chaves são trocados na hora pelos dados reais da ordem." },
  { arquivo: "55b-config-ativacao-fiscal", modulo: "Configurações", titulo: "Ativação fiscal desta loja",
    rota: "/configuracoes", passos: [{ secao: "Ativação fiscal desta loja" }, { rolar: 1000 }],
    descricao: "A lista dos passos pra loja passar a emitir nota: a situação de cada um, de quem é, quando mudou e uma observação. O programa também avisa o que está em branco nos dados fiscais. É só um guia: nenhum passo pendente trava nada." },
  { arquivo: "55-config-computadores", modulo: "Configurações", titulo: "Computadores desta empresa",
    rota: "/configuracoes", passos: [{ secao: "Computadores desta empresa" }],
    descricao: "Em que versão está cada computador que abre o sistema, e quando foi usado pela última vez. Cada um aparece sozinho no primeiro login; o administrador só dá um apelido e esquece o que não existe mais. É o que mostra quem ficou pra trás numa atualização." },

  // -------------------------------------------------------------- auditoria
  { arquivo: "53-auditoria", modulo: "Auditoria", titulo: "Trilha de auditoria",
    rota: "/auditoria",
    descricao: "Só o administrador vê. Registra quem alterou ou apagou o quê e quando, nas tabelas que mexem com dinheiro e cadastro. É gravado pelo próprio banco de dados, não pelo programa — então pega qualquer alteração, mesmo feita por fora do sistema." },
  { arquivo: "54-auditoria-detalhe", modulo: "Auditoria", titulo: "Detalhe de uma alteração",
    rota: "/auditoria", passos: [{ clicar: "Ver detalhes" }],
    descricao: "Mostra o registro inteiro antes e depois da alteração, campo a campo — o que responde 'quem mudou esse preço?' sem depender da memória de ninguém." },
];
