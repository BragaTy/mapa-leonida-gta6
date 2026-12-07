// Lista do 100% (troféu "A Long Road"), segundo o PowerPyx e a KeenGamer.
// meta = quanto o jogo pede; total = quantos existem (quando é diferente).
// auto: conta sozinho pelo que você marca no mapa (cats / grupo / 'cardsets').
// O resto é um contador que você ajusta à mão (+ / −).
export const CEM = [
  {
    id: 'crimes', nome: 'Crimes', metas: [
      { id: 'ops', nome: 'Operações de gangue', meta: 39 },
      { id: 'bankjobs', nome: 'Roubos a banco', meta: 22 },
      { id: 'payday', nome: 'Payday Loans', meta: 7, auto: { cats: ['native_region_payday_loans'] } },
      { id: 'smash', nome: "Smash 'n' Grab", meta: 34, total: 35 },
      { id: 'stickups', nome: 'Assaltos a lojas', meta: 50, total: 91 },
      { id: 'vaults', nome: 'Cofres dos bancos grandes', meta: 8, auto: { cats: ['big_banks'] } },
    ],
  },
  {
    id: 'fence', nome: 'Receptação', nota: 'em mil dólares (US$ mil)', metas: [
      { id: 'fence_drugs', nome: 'Drogas vendidas', meta: 100, passo: 5, un: 'mil' },
      { id: 'fence_jewelry', nome: 'Joias vendidas', meta: 100, passo: 5, un: 'mil' },
      { id: 'fence_bills', nome: 'Notas marcadas', meta: 250, passo: 5, un: 'mil' },
      { id: 'fence_cars', nome: 'Veículos vendidos', meta: 200, passo: 5, un: 'mil' },
    ],
  },
  {
    id: 'colecoes', nome: 'Coleções', metas: [
      { id: 'cardsets', nome: 'Coleções de cartas completas', meta: 15, total: 18, auto: { special: 'cardsets' } },
      { id: 'waink', nome: 'Escaneamentos WAiNK', meta: 100, auto: { grupo: 'waink_locations' } },
      { id: 'underwater', nome: 'Descobertas subaquáticas', meta: 33, auto: { cats: ['native_underwater_discoveries'] } },
      { id: 'reading', nome: 'Revistas, livros e gibis', meta: 30, total: 34 },
      { id: 'meditations', nome: 'Meditações', meta: 15, total: 18 },
      { id: 'flamingos', nome: 'Flamingos de cocaína', meta: 100, total: 125, auto: { cats: ['native_cocaine_flamingos'] } },
      { id: 'playlists', nome: 'Playlists', meta: 2 },
      { id: 'styles', nome: 'Estilos', meta: 70, total: 79 },
      { id: 'kenton', nome: 'Tesouros do Kenton', meta: 5, total: 7, auto: { cats: ['native_kentons_treasures'] } },
    ],
  },
  {
    id: 'atividades', nome: 'Atividades', metas: [
      { id: 'races', nome: 'Corridas vencidas', meta: 30, total: 40 },
      { id: 'racechal', nome: 'Desafios de corrida (ouro)', meta: 10, total: 13, auto: { cats: ['racing_challenges'] } },
      { id: 'shooting', nome: 'Desafios de tiro (ouro)', meta: 42 },
      { id: 'drones', nome: 'Testes de drone', meta: 42 },
      { id: 'videogames', nome: 'Videogames jogados', meta: 4 },
      { id: 'pool', nome: 'Adversários de sinuca vencidos', meta: 5, total: 7 },
      { id: 'minigolf', nome: 'Minigolfes', meta: 2, total: 3, auto: { cats: ['native_minigolf_venues'] } },
      { id: 'hoops', nome: 'Cestas de basquete', meta: 90, total: 100, auto: { cats: ['native_world_basketball_hoops'] } },
      { id: 'stunts', nome: 'Acrobacias', meta: 300, total: 397, auto: { grupo: 'stunts' } },
      { id: 'challenges', nome: 'Desafios', meta: 70, total: 80 },
      { id: 'bret', nome: 'Alvos do Bret', meta: 15 },
    ],
  },
  {
    id: 'descobertas', nome: 'Descobertas', metas: [
      { id: 'vehicles', nome: 'Modelos de veículo escaneados', meta: 200, total: 277 },
      { id: 'weapons', nome: 'Armas', meta: 50, total: 66 },
      { id: 'animals', nome: 'Animais estudados', meta: 100, total: 255 },
    ],
  },
  {
    id: 'outros', nome: 'Outros', metas: [
      { id: 'tasks', nome: 'Tarefas opcionais', meta: 100 },
    ],
  },
];
