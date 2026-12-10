# Hi Scoot: arquitetura e tecnologia

Documento central da tecnologia da plataforma Hi Scoot. Reúne o que existe até 10/12/2026: o código, a arquitetura, o banco, os pagamentos, as integrações, a segurança e como publicar.

- Site no ar: https://hi-mob.vercel.app
- Repositório: `hiscootmail-cpu/HiMob` (ramo principal `main`)
- Senhas e chaves **nunca** entram no repositório nem neste documento. Aqui aparecem só os **nomes** das variáveis.

---

## 1. O que é a plataforma

A Hi Scoot é uma plataforma P2P (pessoa para pessoa) de micromobilidade elétrica.

- **Host:** anuncia o próprio equipamento (patinete, bike elétrica, skate elétrico ou jetboard) e recebe pelo aluguel.
- **Rider:** encontra o equipamento no mapa, reserva por hora, paga, retira e devolve com QR code e foto.
- **Mundo Scoot:** loja (com frete para todo o Brasil e PIX), HiTV (vídeos), lojas parceiras e oficinas.
- **Painel da equipe (admin):** análise de anúncios e documentos, operação por cidade, cupons, Mundo Scoot e atendimento (SOS).
- **MaaS (base):** as viagens marcadas pelos Riders (cidade, datas e tipos de equipamento) formam a demanda por cidade, mostrada aos Hosts e à equipe.

---

## 2. Tecnologias (stack)

| Parte | Tecnologia | Para quê |
|---|---|---|
| Site | **Next.js 16.4** (App Router, Server Components, Server Actions) + **React 19.3** | Telas e lógica no servidor |
| Linguagem | **TypeScript 5** | Todo o código |
| Visual | **Tailwind CSS v4** + peças no formato **shadcn/ui** (Radix UI) | Componentes e estilo |
| Ícones | 19 ícones oficiais em `components/icons.tsx`; **Lucide** quando falta | |
| Idiomas | **next-intl 4**: PT e EN (`messages/pt.json`, `messages/en.json`) | Seletor sempre no topo |
| Banco, login e arquivos | **Supabase** (Postgres + Auth + Storage + pg_cron) | Dados, regras de segurança e tarefas automáticas |
| Pagamentos | **Mercado Pago** (OAuth do Host, Checkout, split, webhook) | Aluguéis e loja |
| Mapa | **OpenStreetMap** + **Leaflet** / react-leaflet | Mapa de busca |
| Endereço → ponto | **Nominatim** (OpenStreetMap) | Localiza o endereço de retirada |
| QR code | `qrcode` (gera a etiqueta) e `qr-scanner` (lê com a câmera) | Retirada e devolução |
| Avisos na tela | `sonner` | Mensagens rápidas |
| Assistente de ajuda (IA) | **Google Gemini** (plano grátis), desligado sem chave | Central de ajuda |
| Hospedagem | **Vercel** | Publica a cada mudança no `main` |
| Código | **GitHub** | Versões e revisão |

---

## 3. Visão geral da arquitetura

```mermaid
flowchart LR
  U[Pessoa no celular ou computador] -->|HTTPS| V[Vercel: site Next.js]
  V -->|login, dados, fotos| S[(Supabase: Postgres + Auth + Storage)]
  V -->|pagamento, conexão do Host| MP[Mercado Pago]
  MP -->|webhook: pagamento aprovado| V
  V -->|endereço para ponto| N[Nominatim OSM]
  U -->|mapa| OSM[Tiles OpenStreetMap]
  V -->|perguntas da ajuda| G[Google Gemini]
  S -->|tarefas a cada minuto ou dia| C[pg_cron]
  GH[GitHub main] -->|deploy automático| V
  GH -->|migrações automáticas| S
```

Princípios:

1. **O banco é quem decide a segurança.** Cada tabela tem RLS (Row Level Security): uma pessoa só lê e muda o que é dela. As ações sensíveis (reservar, aceitar, pagar, cancelar, confirmar retirada) são **funções do banco** (`security definer`) que conferem tudo de novo.
2. **O site roda no servidor.** As telas são Server Components; os formulários usam Server Actions (`actions.ts`). A chave secreta da Supabase só existe no servidor.
3. **Arquivos vão direto do navegador para o Storage**, na pasta da própria pessoa. O servidor recebe só os caminhos.
4. **Resiliência na publicação.** O site e o banco podem ser atualizados em momentos diferentes. Quando uma coluna nova ainda não existe, o código lê sem ela e continua funcionando.
5. **Modo demonstração.** Sem as chaves da Supabase, o site usa dados de exemplo (`lib/mock/`). Serve para testar telas sem mexer em dados reais.

---

## 4. Pastas do projeto

```
app/                 Telas (rotas) e Server Actions
  admin/             Painel da equipe
  auth/              Login, cadastro, senha
  equipment/[id]/    Página do equipamento e painel de reserva
  host/              Área do Host (anúncios, reservas, ganhos, simulador)
  rider/             Área do Rider (reservas, pagamento, retirada, devolução, SOS)
  scoot-world/       Loja, HiTV, lugares, carrinho, pedidos
  help/              Central de ajuda + assistente
  api/               Webhook do Mercado Pago e versão do site
components/          Peças de tela (ui/, equipment/, host/, rider/, explore/...)
lib/                 Regras e acesso a dados (preço, reservas, cancelamento...)
  supabase/          Clientes da Supabase (navegador e servidor) e fotos
  mercadopago/       Conexão do Host, pagamentos e reembolsos
  legal/             Termos de Uso e Política de Privacidade (PT/EN)
  mock/              Dados de exemplo do modo demonstração
messages/            Textos PT e EN
i18n/                Configuração de idioma (cookie)
supabase/migrations/ Estrutura do banco, em ordem de data
docs/banco/          Testes do banco (SQL) e Supabase simulada
docs/                Este documento, Mercado Pago, traduções
public/              Ícones e marca
proxy.ts             Renova a sessão de login a cada pedido
scripts/             Conferência das traduções
```

Tamanho atual: cerca de **22 mil linhas** de TypeScript, **4,9 mil linhas** de SQL nas migrações, **37 migrações**, **26 arquivos de teste do banco (439 testes)** e cerca de **2,1 mil textos** em cada idioma.

---

## 5. Telas (rotas)

Rotas sempre em inglês. Textos em PT e EN.

**Público e conta**
- `/` início: busca no mapa e lista, filtro por região e tipo, cidade de viagem
- `/equipment/[id]` equipamento: fotos, notas, preço "a partir de R$ X/hora + taxa", calendário de retirada e devolução (dia + hora)
- `/auth/login`, `/auth/sign-up`, `/auth/forgot-password`, `/auth/update-password`, `/auth/confirm`
- `/verify-identity` envio de documento (análise manual da equipe)
- `/profile/[id]`, `/profile/edit`, `/settings` (cidade onde mora, cidade secundária, viagens, excluir conta)
- `/conversations`, `/conversations/[id]` chat entre Rider e Host (contatos escondidos até a confirmação)
- `/notifications`, `/dashboard`
- `/help`, `/help/[id]` central de ajuda, chamados e assistente
- `/terms`, `/privacy`, `/design-system`

**Rider**
- `/rider/reservations` e `/rider/reservations/[id]`
- `.../payment` pagamento (aluguel + taxa por operação 15%)
- `.../confirmed`, `.../pickup` (QR + foto), `.../return` (QR + foto), `.../review`, `.../sos`

**Host**
- `/host` entrada ("Quero ser Host")
- `/host/equipment`, `/host/equipment/new`, `/host/equipment/[id]/edit`, `/host/equipment/[id]/availability`
- `/host/reservations` (aceitar ou recusar)
- `/host/earnings` (dia, mês, ano) e `/host/earnings/simulate` (simulador com a demanda da cidade)
- `/mercado-pago/connect` e `/mercado-pago/callback` (conectar a conta que recebe)

**Mundo Scoot**
- `/scoot-world`, `/scoot-world/store`, `/scoot-world/store/[id]`, `/scoot-world/cart`, `/scoot-world/orders/[id]`, `/scoot-world/hitv`, `/scoot-world/places`

**Equipe (admin)**
- `/admin` anúncios, edições e documentos pendentes; contagens de Riders, Hosts e equipamentos
- `/admin/operations` números por cidade e região, viagens marcadas (demanda)
- `/admin/coupons`, `/admin/scoot-world`, `/admin/support`, `/admin/support/[id]`

**Rotas de sistema**
- `/api/mercado-pago/webhook` recebe os avisos de pagamento
- `/api/version` versão publicada; a tela aberta recarrega sozinha quando sai versão nova

---

## 6. Banco de dados (Supabase / Postgres)

### 6.1 Tabelas

| Grupo | Tabelas |
|---|---|
| Pessoas | `profiles`, `profile_private`, `identity_submissions`, `rider_trips` (viagens), `city_alerts` (avisar quando tiver oferta) |
| Anúncios | `equipment`, `equipment_private` (endereço e ponto exatos, código da etiqueta), `equipment_photos`, `equipment_edits` (edições em análise), `equipment_available_days`, `equipment_weekly_days`, `blocked_days`, `waitlist` |
| Reservas | `bookings`, `handoffs` (retirada e devolução), `handoff_resolutions`, `reviews`, `coupons` |
| Dinheiro | `payments`, `mp_accounts` (contas Mercado Pago dos Hosts), `host_fee_debts` (taxa do Host a descontar) |
| Conversa e avisos | `conversations`, `messages`, `notifications`, `host_demand_broadcasts` |
| Atendimento | `support_tickets`, `support_messages` (SOS e ajuda) |
| Mundo Scoot | `world_products`, `world_orders`, `world_order_items`, `world_shipping_rates`, `world_videos`, `world_places` |
| Sistema | `app_settings` (ex.: Mercado Pago ligado), `city_regions` |

### 6.2 Funções principais do banco (RPC)

- **Anúncios:** `listings` (busca pública), `become_host`, `submit_listing_edit`, `apply_listing_changes`, `review_listing`, `review_listing_edit`, `set_weekly_days`, `days_available`, `times_taken`
- **Reservas:** `request_booking`, `decide_booking`, `cancel_booking`, `cancel_paid_booking`, `confirm_payment`, `expire_bookings`, `confirm_handoff`, `admin_confirm_handoff`, `submit_review`
- **Preço:** `rental_host_amount_hourly`, `rental_host_amount`, `check_coupon`, `coupon_preview`, `host_pending_debt`
- **Verificação:** `review_identity`, `set_birth_date` (jetboard só para maiores de 21)
- **Demanda e operação:** `city_demand_summary`, `admin_operations`, `admin_trip_demand`, `request_city_alert`, `notify_city_alerts`
- **Conversa:** `start_conversation`, `redact_contacts` (esconde telefone e e-mail antes da confirmação)
- **Atendimento:** `open_support_ticket`, `send_support_message`, `report_sos`
- **Loja:** `create_world_order`, `confirm_world_order`, `ship_world_order`, `refund_world_order`, `shipping_price`, `expire_world_orders`
- **Conta:** `delete_my_account`

### 6.3 Tarefas automáticas (pg_cron)

| Nome | Quando | O que faz |
|---|---|---|
| `reservas-prazo` | a cada minuto | Vence reservas sem resposta do Host ou sem pagamento |
| `loja-pix-vencido` | a cada 5 minutos | Cancela pedidos da loja com PIX vencido e devolve o estoque |
| `dias-semanais` | todo dia, 03:05 | Libera os próximos dias dos anúncios que repetem toda semana |
| `lembrete-retirada` | todo dia, 12:00 | Lembra o Rider da retirada |

### 6.4 Arquivos (Storage)

| Pasta | Pública? | Conteúdo |
|---|---|---|
| `equipment-photos` | sim | Fotos dos anúncios (2 a 10) |
| `handoff-photos` | não | Fotos da retirada e da devolução |
| `identity-documents` | não | Documentos para verificação (só a equipe vê) |
| `world-photos` | sim | Fotos da loja e do Mundo Scoot |

### 6.5 Como o banco muda

- Cada mudança é um arquivo novo em `supabase/migrations/`, com data no nome. Nunca se edita um arquivo antigo.
- Ao entrar no `main`, a integração GitHub + Supabase aplica a migração sozinha.
- Antes, os testes rodam num Postgres 16 local (ver seção 11).

---

## 7. Regras de negócio no código

### 7.1 Preço e taxas (decisão de 16/11/2026)

- O Host define o **preço por hora** (o que ele recebe). O mínimo é **R$ 30/h**. A diária é opcional e funciona como teto por dia.
- **Taxa de operação do Host: 15%**, já incluída no preço do anúncio.
- **Taxa por operação do Rider: 15%** sobre o preço do anúncio, cobrada no pagamento.
- Exemplo: Host R$ 30,00 → anúncio R$ 34,50/h → Rider paga R$ 39,68 → Host recebe R$ 30,00 → Hi Scoot fica com R$ 9,68 e paga a tarifa do Mercado Pago.
- Reservas antigas guardam o modelo da época (`bookings.fee_model`: `single` = 15% único, `double` = 15% + 15%).
- **Sugestão de preço por cidade** no formulário. Capital: patinete e skate R$ 30–40/h, bike R$ 30–35/h. Interior: R$ 30/h. Jetboard e turismo: o Host decide.
- Código: `lib/pricing.ts` (site) e `rental_host_amount_hourly` + gatilho `bookings_u_preco` (banco).

### 7.2 Reserva e prazos

- O Rider escolhe **dia e hora de retirada** e **dia e hora de devolução**, dentro do horário de atendimento do Host. O mínimo é 1 hora, com 1 hora livre entre aluguéis.
- **Resposta do Host:** 20 minutos para retirada no mesmo dia; até 24 horas para reserva agendada.
- **Pagamento:** 10 minutos depois que o Host aceita.
- Prazos vencidos são encerrados pela tarefa `reservas-prazo`.

### 7.3 Cancelamento

- Até 24 horas antes da retirada.
- **Rider cancela reserva paga:** recebe de volta só o valor do Host; as duas taxas ficam com a Hi Scoot.
- **Host cancela:** o Rider recebe tudo de volta e a taxa de 15% do Host vai para `host_fee_debts`, descontada no próximo pagamento dele.
- Código: `lib/cancellation.ts`, `lib/payment-split.ts`, `cancel_paid_booking`.

### 7.4 Retirada e devolução

- Etiqueta com QR colada no equipamento (o Host imprime na área dele). O mesmo QR serve para retirar e devolver.
- O Rider lê o QR (ou digita o código) e envia foto; o Host confirma. Código: `lib/handoff.ts`.

### 7.5 Confiança e segurança das pessoas

- Verificação de identidade manual pela equipe, exigida para alugar e para anunciar.
- Jetboard só para maiores de 21 anos (o banco confere a data de nascimento).
- Contatos escondidos no chat até a reserva ser confirmada.
- Anúncios novos e edições passam pela análise da equipe. A edição só é possível uma vez a cada 30 dias; a equipe edita os equipamentos da Hi Scoot na hora.
- SOS durante o aluguel abre um chamado para a equipe.

---

## 8. Pagamentos (Mercado Pago)

Detalhes e lista de chaves: `docs/mercado-pago.md`.

```mermaid
sequenceDiagram
  participant H as Host
  participant R as Rider
  participant S as Site Hi Scoot
  participant M as Mercado Pago
  participant B as Banco
  H->>S: Conectar conta (OAuth com PKCE)
  S->>M: Autorização
  M-->>S: Chaves da conta do Host (guardadas no banco, só servidor)
  R->>S: Pagar reserva aceita
  S->>M: Cria pagamento na conta do Host com a parte da Hi Scoot (split)
  M-->>S: Webhook "pagamento aprovado"
  S->>B: confirm_payment (reserva confirmada)
```

- Só o Host precisa de conta Mercado Pago. O Rider paga com cartão (o PIX dos aluguéis fica desligado até a tarifa ser informada).
- Loja: o dinheiro cai na conta da própria Hi Scoot, por PIX.
- Liga e desliga: `app_settings.mercado_pago` = `on`. Modo teste: `MP_TEST_MODE=true`.

---

## 9. Integrações externas

| Serviço | Uso | Situação |
|---|---|---|
| Supabase | Banco, login, arquivos, tarefas | Ativo |
| Vercel | Hospedagem e publicação | Ativo |
| GitHub | Código; publica e migra ao entrar no `main` | Ativo |
| Mercado Pago | Aluguéis e loja | Integrado; falta o teste com dinheiro real |
| OpenStreetMap / Leaflet / Nominatim | Mapa e endereço | Ativo (gratuito) |
| Google Gemini | Assistente da ajuda | Pronto, desligado (falta a chave) |
| Tokenbase | Pagamentos (parceria) | Em conversa |

---

## 10. Variáveis de ambiente (só os nomes)

Ficam na Vercel (Settings → Environment Variables). Toda mudança só vale depois de um novo deploy (Redeploy).

| Nome | Para quê |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Endereço do projeto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Chave pública da Supabase |
| `SUPABASE_SECRET_KEY` | Chave secreta da Supabase (só no servidor) |
| `NEXT_PUBLIC_SITE_URL` | Endereço oficial do site |
| `NEXT_PUBLIC_MP_CLIENT_ID`, `NEXT_PUBLIC_MP_PUBLIC_KEY` | Aplicação Mercado Pago (pública) |
| `MP_CLIENT_SECRET`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` | Mercado Pago (secretas) |
| `MP_TEST_MODE` | `true` = modo teste |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Assistente de IA (opcional) |
| `VERCEL_DEPLOYMENT_ID`, `VERCEL_GIT_COMMIT_SHA` | Preenchidas pela Vercel (versão do site) |

Localmente, as mesmas variáveis ficam em `.env.local`, que está fora do Git.

---

## 11. Como trabalhar no código

```bash
npm ci
npm run dev          # http://localhost:3000
npm run typecheck    # tipos
npm run lint         # qualidade
npm run check:i18n   # PT e EN com os mesmos textos
npm run build        # versão final
```

**Testes do banco (Postgres 16 local).** Banco novo → `docs/banco/supabase-simulada.sql` → todas as migrações em ordem → o arquivo `docs/banco/testes-*.sql`. Cada teste imprime `OK`. Hoje são **439 testes OK**. Lista e instruções: `docs/banco/README.md`.

**Modo demonstração.** Sem as variáveis da Supabase, o site usa `lib/mock/` (cookie `hs_demo_session=1` = pessoa de exemplo, com acesso de admin).

**Fluxo de publicação**
1. Mudança num ramo de trabalho.
2. Verificações: tipos, lint, traduções, testes do banco e teste na tela.
3. Pull request para `main`, depois merge (squash).
4. A Vercel publica o site e a Supabase aplica as migrações novas.
5. Conferência no ar: `/api/version` e as funções novas do banco.

---

## 12. Segurança (resumo)

- Chaves só nas variáveis de ambiente (Vercel e `.env.local`); nunca no Git nem em conversa.
- RLS em todas as tabelas; ações sensíveis só por funções do banco.
- Chave secreta da Supabase e tokens do Mercado Pago só no servidor (`server-only`).
- Webhook do Mercado Pago com assinatura conferida (`MP_WEBHOOK_SECRET`).
- Documentos de identidade e fotos de retirada em pastas privadas.
- Contatos escondidos no chat até a confirmação; exclusão de conta pela própria pessoa.
- Pendente: atualização de segurança do Next.js (versão atual 16.4.0).

---

## 13. Pendências técnicas (10/12/2026)

1. Atualização de segurança do Next.js.
2. Teste completo com dinheiro real no Mercado Pago (produção).
3. Domínio próprio e e-mail com o domínio.
4. Revisão jurídica dos Termos e da Política de Privacidade.
5. Cobrança automática de atraso (hora + 15%): decidida, não construída.
6. Login com Google: decidido, não construído.
7. Tempo mínimo de aluguel (1 hora, 30 minutos ou por minuto): em decisão.
8. Regra de edição a cada 30 dias: em decisão.
9. Chave do Gemini para ligar o assistente.
10. Integração com a Tokenbase: aguardando o parceiro.
