<p align="center">
  <img src="web/public/orbee-logo.svg" alt="Orbee" width="64" height="64" />
</p>

<h1 align="center">Orbee</h1>

<p align="center">
  Chamadas em grupo ultra leves, gratuitas, sem limite de tempo e sem cadastro.<br />
  Feito para rodar direto no navegador (inclusive como PWA no celular) com foco em grupos de 3 a 5 pessoas (máximo 10 por sala).
</p>

<p align="center">
  <a href="https://orbee-chat.vercel.app"><strong>Abrir Orbee</strong></a> ·
  <a href="https://github.com/Elliton-Luis"><strong>GitHub (@Elliton-Luis)</strong></a> ·
  <a href="https://aethel-root.vercel.app/"><strong>Aethel Root</strong></a>
</p>

---

## Por que existe

Plataformas tradicionais cobram limite de tempo (40–60 min), exigem login ou instalam clientes pesados em Electron que consomem centenas de MB de RAM. O Orbee entrega apenas o necessário em um frontend de **~328 KB JS / ~108 KB CSS** (`~120 KB` gzip):

- **Sem conta e sem instalação:** abra o link, escolha um apelido e entre.
- **100% efêmero:** chat, quadro branco, enquetes e cronômetro existem apenas em memória enquanto há pessoas na sala; quando o último sai, tudo é apagado.
- **Canais separados + controle de banda:** áudio, câmera e tela independentes, slider manual de **`24px` a `1080p`** e **`1` a `30 fps`**, além de pausar a decodificação de vídeo remoto quando você troca de aba.
- **Privacidade e controle de acesso:**
  - Mídia criptografada ponta a ponta via WebRTC (**DTLS-SRTP**).
  - Tokens de dono e membro armazenados apenas como hash **SHA-256**.
  - Aprovação única (ou a cada entrada), votação por maioria quando o dono não está na sala, expulsão/revogação, **PIN opcional** e botão **Trancar sala**.
  - Limite de **10 participantes** por sala, fila de até 5 pedidos, rate limiting e trava de `Origin` no WebSocket.

---

## Recursos incluídos

- **Quadro branco colaborativo:** formas geométricas, setas, texto, bonequinhos de palito, seleção em lote, rotação, agrupamento (`Travar juntos`), exportação PNG/WebP e **importação de arquivos `.excalidraw`**.
- **Extras nativos da call:** dados de RPG (multiplicador + somador com animação), roleta sincronizada, cara ou coroa, enquetes rápidas (até 10 opções), cronômetro/timer sincronizado, reações flutuantes e **subtítulo de perfil exclusivo da call**.
- **Chat prático:** links reconhecidos automaticamente (incluindo `.vercel.app`, `.com`, `.dev`, `.io`) com prévia do título da aba via `/api/link-preview`.
- **Áudio granular:** volume individual por participante e por compartilhamento de tela, atalho `M`, Push-to-Talk e borda com glow suave ao falar.
- **PWA instalável:** suporte a instalação na tela inicial no Android/Chrome/Edge e guia no iOS Safari.

---

## Estrutura do projeto

```text
├── web/      # Frontend React + Vite + TypeScript + PWA
├── worker/   # Backend Cloudflare Workers + Durable Objects (SQLite)
├── server/   # Backend alternativo em Node.js + ws (mesmas rotas e protocolo)
└── wrangler.jsonc
```

---

## Rodar localmente

Requisitos: **Node.js 20+** e npm.

```bash
# Instalar dependências
npm --prefix web install
npm --prefix server install

# Subir frontend (http://localhost:5173) + servidor Node (http://localhost:3001)
npm run dev
```

Para gerar o build de produção:

```bash
npm run build
```

---

## Deploy (Vercel + Cloudflare Workers)

### 1. Backend (`worker/` via Cloudflare Durable Objects)

```bash
npm --prefix worker install
npm --prefix worker run typecheck
npx --prefix worker wrangler secret put TURNIX_API_TOKEN
npm run deploy:cf
```

Variáveis no `wrangler.jsonc` / painel Cloudflare:
- `TURNIX_API_TOKEN` *(secret)*: token da [Turnix.io](https://turnix.io/) para credenciais TURN dinâmicas.
- `ALLOWED_ORIGINS`: origens permitidas no handshake WebSocket (ex.: `https://orbee-chat.vercel.app`).

### 2. Frontend (`web/` na Vercel)

O arquivo `vercel.json` na raiz já configura o build (`npm --prefix web install && npm --prefix web run build` → `web/dist`).
Em **Settings → Environment Variables** na Vercel, defina:
- `SERVER_URL`: URL `https://...` do seu Worker/servidor (sem `/` no final).

---

## Aviso de uso e responsabilidade

O Orbee apenas provê um meio livre, seguro e leve para conversas entre pessoas. Seu propósito é garantir a comunicação livre, e não a prática ou proliferação de crimes ou atos ilícitos. Tudo o que for dito, compartilhado ou realizado durante uma chamada é de responsabilidade exclusiva e pessoal de cada participante.
