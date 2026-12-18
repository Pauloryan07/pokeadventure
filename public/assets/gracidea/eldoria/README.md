# Mapas de Hoenn

A região foi montada como uma coleção de mapas Tiled 2D com camadas de terreno, objetos e colisão. O jogo cria trilhas conectando as saídas de cada área, acompanha o treinador com a câmera e mantém encontros e treinadores associados ao local.

## Áreas

- `cidade-aurora.json`: centro principal ampliado, com Centro Pokémon, loja, casas e praça.
- `bairro-aurora-ginasio.json`: continuação urbana da Trilha Vulcânica, com ginásio Pokémon e acesso às regiões ao leste.
- `bairro-aurora-residencial.json`: bairro de casas acessado pelo distrito do ginásio; termina ali, sem saída para outra região. As fachadas usam três sprites da primeira fileira de `aurora-houses.png`, com as colisões das casas preservadas.
- `ruinas-de-eldoria.json`: ruínas antigas, santuário de pedra e passagem escondida sob a copa.
- `monte-celestia.json` e `vila-nevepura.json`: subida nevada e vila serrana.
- `pico-vulcanico.json`: região de rocha, cinzas e lava do vulcão.
- `vila-mare-alta.json`, `porto-esmeralda.json` e `ilhas-harmonia.json`: costa, cais e arquipélago.
- `floresta-serena.json` e `deserto-dourado.json`: floresta e região de areia.
- Os demais arquivos são rotas de ligação entre as áreas.

Os mapas usam o tileset pixel art incluído em `../tileset.png`. A composição e a escala seguem a perspectiva top-down; a imagem de referência serviu para orientar a distribuição regional. Personagens caminham sobre os tiles, e árvores, edifícios, rochas e água usam colisões próprias.

Os layouts de tiles usados como ponto de partida vêm dos mapas Gracidea creditados no `../README.md`. Os arquivos desta pasta são mapas Tiled separados para Hoenn, com rede de conexões e apresentação ambiental próprias.
