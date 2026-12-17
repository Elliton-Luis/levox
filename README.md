# Orbee

Chamadas de áudio, vídeo e compartilhamento de tela **extremamente leves**, **gratuitas** e **sem limite de tempo**, feitas para grupos pequenos (3–6 pessoas) via **WebRTC P2P Mesh**.

## Principais recursos

- **Leveza de rede e processamento:** Áudio Opus com prioridade (FEC + DTX), presets adaptativos de vídeo (`Auto`, `Eco 180p`, `Padrão 360p`, `HD 720p`) e UI minimalista sem bibliotecas pesadas.
- **Canais independentes:** Microfone, câmera e compartilhamento de tela (com áudio) funcionam separados. Desligar a câmera encerra a captura de hardware.
- **Segurança e aprovação única:**
  - O dono aprova o convidado na 1ª entrada e ele recebe um passe local persistente.
  - Quando todos saem, o canal fecha e pode ser reaberto sem nova aprovação (a menos que o dono ative *"Exigir aprovação a cada entrada"*).
  - Se o dono estiver ausente, novos convidados passam por **votação de maioria** entre os participantes presentes.
  - O dono pode revogar o acesso de qualquer participante a qualquer momento.
- **Chat 100% efêmero:** Mantido em memória enquanto houver participantes na sala; apagado completamente quando o último sair.
- **STUN + TURN gratuito:** Suporte a Metered.ca (tier gratuito sem cartão) e fallback Open Relay.

## Como rodar

```bash
# Instalar dependências
npm --prefix server install
npm --prefix web install

# Desenvolvimento (server :3001 + web :5173)
npm run dev

# Produção (tudo em uma porta)
npm run build
npm start
```

## Deploy gratuito na Cloudflare (Workers + Durable Objects)

O projeto já está pronto para rodar 100% no plano gratuito da Cloudflare (sem cartão) usando **Durable Objects com SQLite** e **WebSocket Hibernation API**:

```bash
npm --prefix web install
npm --prefix worker install
./worker/node_modules/.bin/wrangler login
npm run deploy:cf
```

Opcionalmente, configure seu TURN gratuito da [Metered.ca](https://www.metered.ca/) como segredo no Worker:

```bash
./worker/node_modules/.bin/wrangler secret put METERED_DOMAIN -c wrangler.jsonc
./worker/node_modules/.bin/wrangler secret put METERED_API_KEY -c wrangler.jsonc
```

Copie `.env.example` para `.env` caso queira testar o TURN também no modo Node local.
