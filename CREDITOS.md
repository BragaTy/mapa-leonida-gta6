# Créditos e licenças

**Mapa de Colecionáveis GTA VI**, criado por **Matheus Braga (BragaTy)**. O código do app foi escrito do zero e usa a licença MIT ([LICENSE](LICENSE)).

O projeto usa dados e materiais de outras pessoas, cada um com a sua licença:

---

## Itens, textos em português, fotos, animais e bairros: GTAVIMap

- Autor: **jeanropke**. Site: <https://jeanropke.github.io/GTAVIMap/>
- O site permite reutilizar os dados que ele coletou, respeitando os direitos dos donos do jogo. Reutilizar ou redistribuir o código-fonte do site exige permissão do autor.
- **Usado aqui:** os dados que o site coletou: itens, nomes, descrições e dicas em português, coordenadas, códigos, fotos dos locais (`fotos/`, reduzidas para 1280 px), posições dos animais e nomes dos bairros. Gerados por `tools/baixar-midia.mjs` e `tools/build-data.mjs`.
- **Escrito pelo BragaTy:** `data/descricoes.json`, onde fica cada um dos 253 itens que vieram sem dica (flamingos, revistas, grafites, meteoritos, pontos WAiNK), descrito a partir das fotos.
- Guias citados pelo GTAVIMap aparecem no popup de cada categoria (ex.: Portal de Vice City, por Memeio).
- **Não usado:** o código do site.

## Ícones (blips)

- Ícones do próprio jogo, como publicados pelo GTAVIMap, em `img/blips/`. © Rockstar Games. Usados num projeto de fã sem fins lucrativos, como a imagem do mapa; a Rockstar pode pedir a retirada.

## Troféus

- Passo a passo e rota da platina resumidos a partir de [PowerPyx](https://www.powerpyx.com/gta-6-grand-theft-auto-vi-trophy-guide-roadmap/), [KeenGamer](https://www.keengamer.com/articles/guides/gta-6-trophy-guide-platinum-roadmap-all-55-trophies/) e [gta6.house](https://gta6.house/guides/gta-6-bad-luck-i-guess-trophy-payday-loans).
- Lista e condições de [MeowDB](https://meowdb.com/gta6/trophies), [GameBrief](https://www.gamebrief.net/gta-6/gta-6-trophies-achievements-list), [GTA BOOM](https://www.gtaboom.com/every-gta-6-trophy-and-achievement-at-launch-and-how-to-unlock-them-fc5f) e [Playday](https://playday.one/2026/11/18/gta-6-trophy-achievement-list/). Dicas resumidas em português em `data/trofeus.json`. Nomes dos troféus © Rockstar Games.

## Mapa do jogo (tiles)

- Imagem do mapa © Rockstar Games, baixada do arquivo PMTiles que o GTAVIMap publica (`tools/importar-tiles.mjs`). Usada num projeto de fã sem fins lucrativos; a Rockstar pode pedir a retirada.
- O alinhamento com as coordenadas do jogo foi medido contra os tiles do **GTA VI Map Tiles (CC BY 4.0) — <https://map.gtadb.org>** (Copyright (C) 2025-2026 GTADB.ORG and contributors), usados nas versões anteriores deste mapa.

## Mapa vetorial e estradas da rota: Leonida Atlas

- <https://github.com/phall1/leonida-atlas> (commit `d054fc91de73`)
- O contorno da terra foi traçado pelo Atlas a partir do gtadb.org (CC BY 4.0), e as estradas vêm do road-graph do GTAVIMap.
- **Mudanças feitas:** as geometrias foram simplificadas (Douglas–Peucker, 1,5–2 m) e convertidas para coordenadas do jogo em `data/basemap.json`.
- Licença MIT:

```
MIT License

Copyright (c) 2026 phall1 and Leonida Atlas contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Biblioteca de mapa: MapLibre GL JS 6.21.0

- <https://maplibre.org> · licença BSD-3-Clause. O texto completo está em `vendor/maplibre-gl/LICENSE.txt`.

## QR code: qrcode-generator 1.4.4

- Copyright (c) 2009 Kazuhiko Arase (<https://github.com/kazuhikoarase/qrcode-generator>). Licença MIT, com o texto completo em `vendor/qrcode-generator/LICENSE`. "QR Code" é marca registrada da DENSO WAVE INCORPORATED.

## Fonte: Barlow Condensed

- Copyright 2017 The Barlow Project Authors (<https://github.com/jpt/barlow>). Licença SIL Open Font License 1.1, com o texto completo em `fonts/OFL.txt`.

---

## Aviso

Projeto de fã, sem ligação com a Rockstar Games ou a Take-Two Interactive. Grand Theft Auto, GTA VI, Leonida, Vice City e os nomes dos itens do jogo são marcas e conteúdo de seus donos.
