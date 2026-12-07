# Mapa de Colecionáveis GTA VI — por BragaTy

Mapa interativo de Leonida com **mais de 16 mil pontos em 220 categorias** (as **480 cartas** e todos os colecionáveis, easter eggs, missões, encontros aleatórios, corridas, atividades, roubos, lojas, comida, estilo, serviços e veículos por tipo), **204 espécies de animais**, **926 fotos** de onde fica cada item e os **55 troféus** com dicas, tudo em português. Feito por **Matheus Braga (BragaTy)**.

A função principal é a **rota de coleta otimizada**: o app calcula a melhor ordem para pegar tudo o que estiver visível no mapa e que você ainda não coletou. O cálculo roda no seu navegador, pelas estradas (carro) ou em linha reta (helicóptero). Depois o modo **"Seguir rota"** mostra uma parada de cada vez.

É um site estático (HTML, CSS e JavaScript puro, sem build): dá para publicar de graça no GitHub Pages.

---

## O que ele faz

**Mapa**
- Mapa do jogo em alta resolução (até o zoom 17, cerca de 19 cm por pixel) ou mapa vetorial leve, nos temas escuro e claro.
- Ícones do próprio jogo (blips), num círculo com a cor da categoria, e nomes dos bairros.
- Popup de cada item com **foto do local** (toque para ampliar), dica em português de onde ele está (até em cima de qual móvel), profundidade dos itens debaixo d'água, código de cofre ou porta, e o crédito do guia quando houver.
- **Platina enxuta:** um botão mostra só o que a platina pede, na quantidade exata. Onde o jogo pede só uma parte, ficam só os itens que menos desviam do caminho: 15 das 18 coleções de cartas, 100 de 125 flamingos, 300 de 397 acrobacias, 90 cestas, 100 locais WAiNK, 50 lojas para assaltar, e 1 só onde basta um (pesca, golfe, fliperama, academia, bar em Ocean Beach, avião no VCIA…). O que você já coletou conta. Em *Ver o que saiu* aparece o que ficou de fora e por quê. Os veículos para escanear, as armas e os animais não entram, porque aparecem pelo mapa todo. **Colecionáveis** mostra tudo o que conta no progresso.
- **Animais:** escolha uma ou mais espécies para ver onde aparecem.
- **Troféus:** os 55, com passo a passo em português, quando liberam e quanto tempo levam. Três ordens: **Rota** da platina por etapas, **Mais rápidos primeiro** e a lista do jogo. Também tem marcação de conquistado, filtro "só os que faltam", troféus ocultos escondidos até você pedir e "Ver no mapa" para cada um.
- Funciona no celular: painel em gaveta, toque longo abre o menu e o mapa é instalável como app (PWA). Tiles já vistos ficam salvos para uso offline.

**Progresso**
- Marque cada item como coletado: botão no popup, **clique direito** no ícone (computador) ou "Coletei" no modo seguir rota.
- Contadores por coleção e por grupo (ex.: `37/480` cartas), com barra de progresso.
- Tudo fica salvo no navegador (localStorage).
- **Lista do 100%** (troféu *A Long Road*): as 34 metas do 100%, por grupo (crimes, receptação, coleções, atividades, descobertas). As que estão no mapa (cartas completas, WAiNK, subaquáticas, flamingos, acrobacias, basquete…) contam sozinhas pelo que você marca; o resto tem um contador **+ / −**. Fica na aba Progresso e entra no backup.
- **Passar para o celular (QR code):** na aba Progresso, o botão mostra um QR code. Aponte a câmera do celular e o mapa abre lá com tudo: itens marcados, troféus, contadores do 100% e a sua lista. Sem conta e sem servidor: o progresso vai comprimido dentro do próprio link.
- **Backup:** exporte e importe um arquivo `.json`, ou copie um **código curto** (`BTY1:…`). Ao importar, você escolhe juntar ou substituir.

**Busca e filtros**
- Busca por nome da carta, coleção, bairro ou código (de cofre ou porta), sem ligar para acentos.
- Filtros por grupo e por coleção, "Só cartas", "Mostrar tudo", "Esconder tudo" e **esconder itens já coletados**.

**Rota otimizada** (aba *Rota*)
- Passa por todos os itens **visíveis** e **não coletados** (até 5.000 de uma vez: a platina inteira cabe numa rota só; rotas grandes levam de 10 a 30 s).
- **Misture categorias à vontade:** ligue, por exemplo, as cartas e os escaneamentos WAiNK nos filtros, e tudo entra numa rota só, intercalado pela posição no mapa. As 479 cartas pendentes mais os 108 pontos WAiNK dão 587 paradas e ~252 km de carro, só ~24 km a mais que a rota só de cartas.
- **Minha lista (itens avulsos):** em *O que entra na rota?*, escolha **Minha lista** e toque em **☆ Escolher no mapa**. Cada ícone que você tocar entra na lista (ganha uma estrela rosa), de qualquer categoria: duas cartas, um cofre e um easter egg, por exemplo. Também dá para usar o botão ☆ do popup, o clique direito ou **＋ Os visíveis** (põe de uma vez tudo o que está visível). A rota passa só pelos itens da lista, e a lista fica salva e entra no backup.
- **Mudou a seleção depois de calcular?** A rota não muda sozinha. Vale para os filtros e para a sua lista. O app avisa com uma bolinha na aba *Rota*, uma mensagem e o botão **Recalcular com os filtros atuais**.
- **Carro** (pelas estradas, com tempo estimado) ou **Helicóptero** (linha reta).
- **Começar de onde:** da *sua posição* (o ponto azul, que você arrasta ou marca com "Estou aqui") ou do *melhor ponto* (o app escolhe). Também há a opção **voltar ao ponto de partida**.
- **Capricho no cálculo:** Rápido (~1 s), Bom (~3 s) ou Máximo (~10 s).
- Mostra no mapa a rota numerada **1, 2, 3…**, com setas de direção, a **distância total**, o **tempo estimado** e a lista de paradas com a distância de cada trecho.
- **Recalcular:** refaz a rota a partir da sua posição atual, ignorando o que você já coletou.
- **Baixar lista (CSV):** abre no Excel ou no Google Sheets.

**Modo "Seguir rota"** (próximo item)
- Mostra só a parada atual, com o nome, o bairro e a distância até você.
- **Coletei** marca o item e passa para o próximo; o ponto azul vai junto, para a distância ficar certa. **Pular** e **◀ Voltar** também funcionam. O **Peguei** do popup da parada atual também já pula para a próxima.
- No celular: barra compacta embaixo, vibração curta ao coletar e **tela sempre ligada** enquanto segue a rota (dá para desligar em Preferências).

**Atalhos de teclado:** `/` busca · `Esc` fecha · clique direito no ícone marca o item, e no mapa abre o menu. Seguindo a rota: `Espaço` coletei · `→` `←` pular e voltar · `C` centraliza a parada.

---

## Como testar no seu computador

O mapa precisa ser aberto por um servidor local. Abrir o `index.html` com dois cliques (`file://`) não funciona, porque o navegador bloqueia a leitura dos dados.

Com **Python** instalado, dentro da pasta do projeto:

```powershell
python -m http.server 8000
```

Depois abra <http://localhost:8000> no navegador.

Também funciona com Node: `npx serve .`

---

**Progresso salvo no site:** quem abre o site começa do zero, e o progresso de cada um fica salvo no próprio navegador. O arquivo `meu-progresso.json` na raiz (um backup exportado pela aba Progresso) só é carregado num navegador novo se você abrir o site com `?meu` no fim do endereço (ex.: `https://bragaty.github.io/mapa-leonida-gta6/?meu`). Se o navegador já tiver progresso salvo, nada muda.

## Como publicar no GitHub Pages

1. Crie um repositório novo no GitHub, por exemplo `gta6-mapa`. Ele precisa ser público para o Pages gratuito.
2. Envie a pasta do projeto. Como são ~80 mil arquivos (tiles, fotos e animais, ~340 MB no total), use o **git** (o upload pelo site aceita no máximo 100 arquivos por vez):

   ```powershell
   git init
   git add .
   git commit -m "Mapa de colecionáveis GTA VI"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/gta6-mapa.git
   git push -u origin main
   ```

   No **GitHub Desktop** é igual: *Add local repository* → selecione a pasta → *Publish repository*.
3. No GitHub, abra **Settings → Pages**. Em *Build and deployment*, escolha **Deploy from a branch**, a branch **main** e a pasta **/ (root)**, e salve.
4. Em 1 ou 2 minutos o site fica em `https://SEU-USUARIO.github.io/gta6-mapa/`.

O arquivo `.nojekyll` já vem na pasta. Ele faz o GitHub servir os arquivos como estão, sem passar pelo Jekyll.

**Atualizou o site e o celular mostra a versão antiga?** O mapa busca sempre a versão nova quando há internet; recarregar a página resolve. Se você mudar `sw.js`, aumente o `VERSION` dentro dele.

---

## Atualizar os dados

Os dados ficam prontos em `data/`. Para gerar de novo (por exemplo, quando o GTAVIMap adicionar itens), use **Node 18 ou mais novo**:

```powershell
node tools/baixar-midia.mjs
```
```powershell
node tools/build-data.mjs
```

O primeiro baixa os ícones do jogo para `img/blips/` e as fotos para `fotos/` (reduzidas para 1280 px em WebP; precisa do **ffmpeg**). O segundo lê os dados do GTAVIMap em português e grava:
- `data/collectibles.json`: grupos, categorias e itens (nome, x, y, z, código, dica, foto);
- `data/veiculos.json`: pontos de cada modelo de veículo, carregados depois que o mapa abre;
- `data/fauna/<espécie>.json`: pontos de cada animal;
- `data/districts.json`: nomes dos bairros.

Os downloads ficam em `tools/.cache/` (apague para pegar dados novos). Para refazer também o mapa vetorial (`data/basemap.json`), rode `node tools/build-data.mjs --basemap`. Nomes, cores e grupos ficam no começo de `tools/build-data.mjs`. A lista de troféus e a rota são escritas à mão em `data/trofeus.json`; as dicas dos itens que vieram sem dica ficam em `data/descricoes.json` (por ID do item).

**Tiles do mapa do jogo:** vêm do arquivo PMTiles que o GTAVIMap publica (imagem de dia, zoom 8 a 17). Para baixar de novo:

```powershell
node tools/importar-tiles.mjs
```

São ~280 MB e ~78 mil arquivos (o mar aberto não é gravado). Com `--max-zoom 16` ficam ~120 MB. Se a pasta `tiles/` não existir, o app usa só o mapa vetorial. O alinhamento com as coordenadas do jogo está em `js/geo.js`.

---

## Como a rota é calculada

Encontrar a melhor ordem para visitar centenas de pontos é o **problema do caixeiro-viajante**. O app resolve assim, num *Web Worker* (a página não trava):

1. **Custo entre itens.** No modo carro, cada item é ligado à estrada mais próxima, e o algoritmo de Dijkstra mede o tempo pelas estradas. Cada tipo de via tem uma velocidade: ~115 km/h nas principais, ~72 km/h nas ruas, ~40 km/h nas trilhas. Se cortar caminho fora da estrada for mais rápido, o app usa esse trecho, que aparece tracejado no mapa. No modo helicóptero vale a distância em linha reta.
2. **Rota inicial:** vizinho mais próximo (vai sempre ao item mais perto ainda não visitado).
3. **Melhoria:** **2-opt** (desfaz cruzamentos invertendo trechos) e **Or-opt** (muda pequenos blocos de lugar). Depois, enquanto houver tempo, o app embaralha um pedaço da rota e melhora de novo (*busca local iterada*), guardando sempre o melhor resultado.
4. **Cartas com mais de um local possível:** algumas cartas aparecem em dois pontos do mapa, e o app escolhe o que deixa a rota mais curta.

Nas 480 cartas em linha reta, a etapa de melhoria corta cerca de **22 %** da distância do vizinho mais próximo (de ~192 km para ~150 km). Pelas estradas, a rota completa dá ~229 km e ~7 h com as paradas (estimativa).

---

## Estrutura

```
index.html            página (pt-BR)
css/style.css         visual (temas escuro e claro, celular)
js/app.js             interface e mapa
js/store.js           progresso salvo, backup
js/cem.js             metas da lista do 100% (A Long Road)
js/platina.js         platina enxuta (quanto cada troféu pede e quais itens ficam)
js/data.js            leitura dos dados e busca
js/basemap.js         mapa do jogo e mapa vetorial
js/icons.js           marcadores (blips do jogo) e selos desenhados no canvas
js/geo.js             conversão coordenadas do jogo ↔ mapa
js/route/tsp.js       otimização da rota (2-opt, Or-opt, busca local iterada)
js/route/roadgraph.js grafo de estradas e Dijkstra
js/route/worker.js    cálculo em segundo plano
js/route/client.js    ponte entre a página e o worker
sw.js                 funcionamento offline (PWA)
data/                 dados gerados por tools/build-data.mjs (+ trofeus.json)
fotos/                fotos dos locais (GTAVIMap)
img/blips/            ícones do jogo
tiles/                tiles do mapa do jogo (via GTAVIMap)
vendor/maplibre-gl/   biblioteca de mapa MapLibre GL JS
vendor/qrcode-generator/ gerador de QR code (MIT)
fonts/                Barlow Condensed (OFL)
tools/                scripts para gerar dados e tiles
```

---

## O que foi reaproveitado (e o que não)

Antes de usar qualquer coisa, conferi a licença de cada fonte:

| Fonte | O que diz a licença | O que este projeto usa |
|---|---|---|
| **GTAVIMap** (jeanropke) | O repositório é privado. O site diz que os **dados** podem ser reutilizados, respeitando os direitos da Rockstar, mas que reutilizar o **código** exige permissão do autor. | **Os dados, com crédito:** itens, nomes e dicas em português, fotos dos locais, animais e bairros. Os ícones são os blips do próprio jogo (© Rockstar), como o GTAVIMap os publica. Cada categoria mostra o guia que o GTAVIMap cita. **O código foi escrito do zero.** |
| **Guias de troféus** (PowerPyx, KeenGamer, gta6.house, MeowDB, GameBrief, GTA BOOM, Playday) | Sites com direitos reservados. | Só fatos: nome, tipo e condição de cada troféu. As dicas foram resumidas em português com as próprias palavras, com link para as fontes. |
| **GTA VI Map Tiles** (gtadb.org) | CC BY 4.0. | Não é mais o fundo do mapa. Serviu de referência para alinhar o mapa novo, e o Leonida Atlas traçou a terra a partir dele. |
| **Leonida Atlas** (phall1) | MIT. | Contorno da terra, vegetação e estradas, simplificados. As estradas também servem para a rota de carro. |
| **MapLibre GL JS** | BSD-3-Clause. | A biblioteca de mapa, sem alterações. |
| **qrcode-generator** (Kazuhiko Arase) | MIT. | Desenha o QR code de passar o progresso para o celular, sem alterações. |
| **Barlow Condensed** | SIL Open Font License. | A fonte dos títulos. |

Os avisos completos estão em [CREDITOS.md](CREDITOS.md).

---

## Licença

O **código** deste projeto (HTML, CSS, JavaScript, scripts e ícones do app) é de **Matheus Braga (BragaTy)** e usa a [licença MIT](LICENSE).

Os **dados, tiles, fonte e biblioteca** seguem as licenças das suas fontes: veja [CREDITOS.md](CREDITOS.md). Imagem do mapa © Rockstar Games.

Este é um projeto de fã, sem ligação com a Rockstar Games ou a Take-Two Interactive. Grand Theft Auto, GTA VI, Leonida e Vice City são marcas de seus donos.
