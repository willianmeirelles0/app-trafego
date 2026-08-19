# Tráfego Meta Ads

Aplicação pessoal para gerenciamento de tráfego pago no Meta Ads: sincroniza dados
de todas as suas contas de anúncios, gera sugestões automáticas de otimização
(fadiga de criativo, CPA alto, redistribuição de orçamento, oportunidades de
escala) e pesquisa temas de criativos na Meta Ad Library pública. Nenhuma
sugestão é aplicada automaticamente — você revisa e aprova cada uma no dashboard.

## Arquitetura

- **Next.js (App Router)** — dashboard + rotas de API, tudo em um projeto só.
- **Postgres + Prisma** — histórico de métricas e sugestões (`prisma/schema.prisma`).
- **`/api/sync`** — puxa contas, campanhas, conjuntos, anúncios e insights diários
  da Meta Marketing API, e roda o motor de sugestões (`src/lib/analysis.ts`) em seguida.
- **`/api/creative-research`** — busca anúncios públicos na Meta Ad Library por
  nicho/palavra-chave e salva como ideias de criativo.
- **`/api/suggestions/[id]/{approve,dismiss,apply}`** — ações do usuário sobre
  cada sugestão. "Aplicar" só existe para sugestões cujo remédio é pausar o
  anúncio/conjunto (fadiga, CPA alto, CTR baixo); redistribuição de orçamento e
  escala ficam como recomendação manual.

## 1. Criar o App e o System User na Meta

1. Acesse [developers.facebook.com/apps](https://developers.facebook.com/apps) e
   crie um App do tipo **Negócios**, associado ao seu Business Manager.
2. No App, adicione o produto **Marketing API**.
3. No [Business Manager](https://business.facebook.com) → **Configurações de
   Negócios** → **Usuários** → **Usuários do sistema**, crie um **System User**
   (papel Admin é o mais simples para começar).
4. Em **Atribuir ativos**, dê a esse System User acesso a **todas as contas de
   anúncios** que você gerencia.
5. No System User, clique em **Gerar novo token**, selecione o App criado no
   passo 1 e marque os escopos:
   - `ads_management`
   - `ads_read`
   - `business_management`
6. Copie o token gerado — ele é de longa duração (não expira em horas como um
   token de usuário comum) e é o valor de `META_SYSTEM_USER_TOKEN`.
7. Seu `META_BUSINESS_ID` é o **ID do negócio**, visível em Configurações de
   Negócios → Informações do negócio.

> A Meta Ad Library (usada na pesquisa de criativos) é pública e funciona com
> o mesmo token — não precisa de permissão extra.

## 2. Configurar variáveis de ambiente

Copie `.env.example` para `.env` e preencha:

```bash
cp .env.example .env
```

- `DATABASE_URL` — string de conexão Postgres (Neon, Supabase, Vercel Postgres, etc.)
- `META_SYSTEM_USER_TOKEN`, `META_BUSINESS_ID` — do passo 1
- `CRON_SECRET` — qualquer string aleatória; protege `/api/sync` e
  `/api/creative-research` de chamadas externas. Na Vercel, uma variável com
  esse nome exato é enviada automaticamente como `Authorization: Bearer
  <valor>` nas chamadas de Cron Jobs, então basta configurá-la.
- `CREATIVE_RESEARCH_NICHES` — palavras-chave do seu nicho, separadas por
  vírgula, usadas na busca da Ad Library.

## 3. Rodar localmente

```bash
npm install
npx prisma migrate dev --name init   # cria as tabelas no Postgres
npm run dev
```

Depois, dispare uma sincronização manual para popular o banco:

```bash
curl -X GET "http://localhost:3000/api/sync" \
  -H "Authorization: Bearer $CRON_SECRET"
```

E, opcionalmente, a pesquisa de criativos:

```bash
curl -X GET "http://localhost:3000/api/creative-research" \
  -H "Authorization: Bearer $CRON_SECRET"
```

Abra [http://localhost:3000](http://localhost:3000) para ver o dashboard.

## 4. Deploy

O projeto inclui `vercel.json` com dois Cron Jobs (sincronização a cada 12h,
pesquisa de criativos semanal). Ao fazer deploy na Vercel:

1. Conecte o repositório e configure as mesmas variáveis de ambiente do passo 2.
2. Rode as migrations contra o banco de produção (`npx prisma migrate deploy`).
3. Os Cron Jobs em `vercel.json` são ativados automaticamente no plano Pro; no
   plano Hobby, o schedule mínimo é diário — ajuste `vercel.json` se necessário.
