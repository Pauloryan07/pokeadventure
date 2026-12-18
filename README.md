# PokeAdventure

Protótipo de aventura Pokémon em Hoenn, feito com Phaser 3, TypeScript e Vite.

## Executar localmente

```bash
npm install
npm run dev
```

Abra a URL mostrada pelo Vite (normalmente `http://localhost:5173`).

## Backend de batalha com Supabase

O backend de batalha fica em `backend/`. Para usar o banco Postgres do Supabase, copie `backend/.env.example` para `backend/.env`, configure `DATABASE_URL` com a connection string do projeto e rode:

```bash
cd backend
npm install
npm run db:migrate
npm run dev
```

Com `DATABASE_URL` configurada, o backend usa o Supabase; sem ela, continua usando o SQLite local. A connection string contém a senha do banco e deve ficar apenas em `backend/.env`, que é ignorado pelo Git.

## Contas e salvamento

O jogo agora pede cadastro ou login com e-mail e senha. O backend aplica as migrações de contas ao iniciar; equipe, Pokémon capturados, itens, treinador, foto de perfil, dinheiro, Pokédex e posição no mapa ficam associados à conta autenticada. Para compartilhar o salvamento entre dispositivos, mantenha `DATABASE_URL` apontando para o mesmo projeto Supabase em que o backend está rodando.

## Controles

- Setas ou WASD: mover
- Shift: alternar corrida
- Espaço: interagir e avançar diálogos

A aventura se passa em Hoenn, com Cidade Aurora e rotas para suas áreas. O laboratório inicial permanece acessível ao sul, em Littleroot. Cada local mantém colisões, encontros e treinadores próprios.

## Créditos

Os mapas e o tileset de Hoenn vêm do [Gracidea](https://github.com/lowlighter/gracidea); os sprites dos Pokémon vêm do [PokeAPI Sprites](https://github.com/PokeAPI/sprites). Os créditos e licenças incluídos estão em `public/assets/credits.md` e `public/assets/gracidea/`.
