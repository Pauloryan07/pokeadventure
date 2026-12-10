# Sistema de Batalha Pokémon (Backend + SQLite Local + Mapa Integrado)

Base completa de um **sistema de batalha Pokémon por turnos** com backend em camadas (**Node.js + TypeScript + Express + SQLite local via `sql.js`**), sincronização de espécies reais via **PokéAPI** e **arena integrada em overlay** diretamente sobre o mapa Phaser da raiz.

---

## Pré-requisitos

- **Node.js 18+** (zero configuração de banco externo, zero compilação C++ no Windows)

---

## Como Rodar (Passo a Passo Mínimo)

### 1. Backend (Porta `3001` — SQLite local com auto-migrate e auto-seed)
```bash
cd backend
npm install
npm run dev
```

Ao iniciar pela primeira vez:
- Cria automaticamente a pasta `backend/data/` e o arquivo `backend/data/pokeadventure.sqlite`.
- Aplica `database/schema.sql` automaticamente.
- Sincroniza 20 Pokémon da PokéAPI (com fallback local caso esteja sem internet), 4 ataques genéricos, mochila inicial e equipe de 6 Pokémon.

> Scripts manuais continuam disponíveis caso queira resetar/reexecutar:
> `npm run db:migrate` e `npm run db:seed`.

### 2. Jogo Principal na Raiz (Mapa Phaser + Arena Integrada — Porta `5173`)
Em outro terminal, na raiz do projeto (`c:\apps\pokeadventure`):
```bash
npm install
npm run dev
```
Acesse **`http://localhost:5173`** no navegador.

---

## Variáveis de Ambiente (Opcionais)

Arquivo `backend/.env` (opcional — tudo já funciona com os padrões abaixo):
```env
PORT=3001
CORS_ORIGIN=http://localhost:5173,http://localhost:5174
DB_PATH=./data/pokeadventure.sqlite
```

---

## Endpoints REST

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/health` ou `/api/health` | Healthcheck da API |
| `POST` | `/battles/start` | Inicia batalha (`WILD` com busca sob demanda na PokéAPI, ou `TRAINER`) |
| `GET` | `/battles/:id` | Retorna estado completo da batalha |
| `POST` | `/battles/:id/turn` | Executa rodada (`FIGHT`, `SWITCH`, `ITEM` ou `RUN`) |
| `POST` | `/battles/:id/switch` | Atalho para trocar Pokémon |
| `POST` | `/battles/:id/item` | Atalho para usar item da mochila |
| `POST` | `/battles/:id/run` | Atalho para tentar fugir |
| `GET` | `/team` | Lista a equipe do jogador |
| `POST` | `/team/heal` | Cura todo o HP da equipe (Centro Pokémon) |
| `GET` | `/moves` | Lista os ataques disponíveis |
| `GET` | `/inventory` | Lista os itens da mochila |
| `GET` | `/species` | Lista espécies salvas no SQLite |
