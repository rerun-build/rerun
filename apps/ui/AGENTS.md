<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Rerun — Web UI for rerun-engine

## Vision

Interface web moderne pour **rerun-engine** : un moteur d'agents IA autonomes, auto-hébergeable, exposé via une API HTTP (voir `apps/engine`). Rerun lui donne une UI riche et visuelle (grille isométrique).

## Architecture

```
┌─────────────────────────────────────────────┐
│  Rerun Web UI (Next.js)                     │
│                                             │
│  ┌─────────────────────────────────────┐    │
│  │  Isometric Grid                     │    │
│  │                                     │    │
│  │  ┌─────────┐  ┌─────────┐          │    │
│  │  │  Box A  │  │  Box B  │  ...      │    │
│  │  └─────────┘  └─────────┘          │    │
│  └─────────────────────────────────────┘    │
└─────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────┐
│  1 workspace = 1 machine (rerun-engine)     │
│  engine_pool.claimed_by_workspace_id        │
│                                             │
│  ┌───────────────────────────────────┐      │
│  │  Agents (adressés par /agents/:id)│      │
│  │  ┌─────────┐ ┌─────────┐         │      │
│  │  │ Agent 1 │ │ Agent 2 │  ...     │      │
│  │  └─────────┘ └─────────┘         │      │
│  │       │                           │      │
│  │       ▼                           │      │
│  │  Sessions (conversations)         │      │
│  │  File management                  │      │
│  │  Task assignment                  │      │
│  └───────────────────────────────────┘      │
└─────────────────────────────────────────────┘
```

## Labs et UI kit

Les pages de lab (`/render/lab/*`) et la galerie du UI kit (`/render/kit`) vivent dans l'app
admin de Rerun Cloud (`cloud/apps/admin`, privée), qui tourne sur les sources de cette app (son
`globals.css` importe celui d'`apps/ui`, `@/*` pointe vers `apps/ui/*`) :
`pnpm --dir cloud/apps/admin dev` (port `ADMIN_PORT`, 3052 par défaut). Les labs y répondent 404 sur
un hôte déployé sans le jeton `BRAND_GATE_TOKEN` (`?key=<jeton>` une fois, puis le cookie).
Un lab n'a pas besoin de base locale : `pnpm cloud lab` sert l'admin sur `CONDUCTOR_PORT + 2` avec des
valeurs Supabase factices quand `.env.local` n'en a pas (`cloud/apps/admin/CLAUDE.md` liste les
quelques pages qui lisent une vraie base).

### Un design s'écrit à sa place finale

- Un nouvel élément (écran, dialog, panneau, composant) s'écrit dès le design dans
  `apps/ui/components/<domaine>/`, avec le kit et les composants de l'app. Les 2 ou 3 variantes sont
  des props ou des fichiers voisins ; celles qui ne sont pas retenues sont supprimées dès que le design
  est validé, et le build reprend ce même composant sans le réécrire ailleurs.
- Avant de dessiner, s'inspirer d'écrans réels avec le MCP `mobbin` (`search_screens`, `search_flows`).
- Il arrive avec ses animations (entrée, sortie, changement d'état, liste), tirées de
  `@rerun/ui/motion` et jamais écrites à la main ; le lab les rejoue (section « Motion is part of the
  product » du `CLAUDE.md` racine).
- Sa page de lab (`cloud/apps/admin/app/render/lab/<sujet>/`) reste mince : elle importe ce composant
  et ne porte que des fixtures, les états (vide, texte long, erreur, désactivé…) et le toggle de thème.
- Le parcours d'abord (décidé le 23/12/2026, RER-1616) : quand l'élément arrive au milieu d'un parcours
  (plusieurs écrans, ou un moment qui ne saute pas aux yeux), le lab montre dès sa première version tout le
  parcours, en étapes numérotées côte à côte (empilées sur mobile) :
  - avant : d'où vient la personne et ce qu'elle clique (`Vault › Add an app › Google Drive`) ;
  - l'étape prototypée, mise en avant, dans son vrai écran (le composant de l'app qui l'entoure), jamais
    l'élément seul sur une page vide ;
  - après : ce que son choix change (ce que le coworker voit ou fait), et où le modifier plus tard.

  Un titre et une ligne par étape, un écran inchangé ou externe se résume à une tuile. Les variantes et les
  états se changent en haut de la page et le parcours suit. Le moment se lit dans le code avant de dessiner ;
  s'il n'est pas tranché, c'est la première question, avec le parcours sous les yeux. Un élément simple, dont
  la place est évidente (un bouton, une icône, une carte), n'en a pas besoin.
- Le lab est supprimé dès que le design est validé, avec ce qu'il était seul à utiliser : ce qui est
  livré se montre ensuite dans l'app elle-même (`pnpm verify:ui`) ou dans la galerie du kit
  (`/render/kit`), qui n'est pas un lab et reste.
- Les variantes de la première version diffèrent vraiment (disposition, idée). Un retour sur un détail
  (libellé, taille, icône, espacement, style d'une case) se tranche en un tour : la version suivante
  montre 3 ou 4 options de ce détail côte à côte, numérotées, et la question les propose toutes.
- Un coworker se dessine avec `CoworkerFace` (`@rerun/ui/inbox`, sur mobile `@/components/ui/CoworkerFace`),
  dans un lab comme dans l'app : son bloc vu de face, et l'orbe pour le Chief of Staff
  (`agentId={FOREMAN_AGENT_ID}`). Jamais `AgentBuddy`, la vue de trois quarts du plateau iso, même si des
  écrans et des labs plus anciens l'importent encore.
- De la couleur (décidé le 17/12/2026, RER-1281) : un lab dont la surface s'ouvre sur une image (un
  dialog héros ou d'annonce, l'onboarding, une offre, une carte mise en avant, un état vide) essaie
  toujours, dans une de ses variantes, l'en-tête coloré `ShaderBand` (`components/ui/shader-band.tsx`) :
  le grain animé aux couleurs de la marque (`BRAND_BAND_COLORS`) ou du service concerné, fondu dans la
  surface, le contenu en blanc par-dessus. Exemples : `/render/kit` › Surfaces. Jamais un dégradé CSS ni
  un halo flou à la place, et jamais derrière du texte courant ou une liste.
- La retouche d'un écran qui existe déjà (un dialog, un panneau, le chat) se fait dans l'écran
  lui-même. Tant que son design se choisit, une page de lab mince montre ce même composant et ses variantes
  côte à côte ; une fois choisi, `pnpm verify:ui` le capture dans le vrai shell, aux vraies largeurs.
- Le lab tourne toujours sur la machine de la personne qui le relit, jamais sur une machine distante, et son
  URL arrive avec la première version (décidé le 29/12/2026, RER-1839).
- Interdit : partir d'un lab existant (beaucoup figent un ancien design system), ou redessiner en
  markup un élément que l'app possède déjà (bulle de chat, carte, en-tête de dialog, layout).

## Connexion OAuth d'un serveur MCP

La règle est décidée une fois pour toutes (RER-697) et écrite en tête de `lib/mcp-oauth.ts` : on suit la
spec MCP comme le SDK la lit, avec quelques écarts tolérés.

- Toléré : le slash final du `resource`, un `resource` parent sur la même origine, des endpoints
  d'autorisation, de jeton ou d'enregistrement sur un autre domaine public, la metadata nommée par le 401,
  des scopes refusés à l'enregistrement (on réessaie sans).
- Ajouté : `offline_access` aux scopes listés par la ressource, quand son serveur d'autorisation l'offre
  avec le grant de rafraîchissement, pour que la connexion reçoive un jeton de rafraîchissement.
- Refusé : un serveur ou un endpoint sur une adresse privée ou un nom qui ne résout pas, un
  `resource_metadata` d'une autre origine que le serveur, un client pré-enregistré par Rerun utilisé hors
  de son origine MCP.
- Un ticket de connexion MCP ajoute les vrais documents de découverte de son serveur (relus sur le
  serveur, jamais inventés) dans `lib/mcp-oauth-corpus/`, puis applique la règle sans la redécider.
- Jamais deux workspaces en même temps sur `lib/mcp-oauth.ts`.

## Staging sous mot de passe

Quand `STAGING_PASSWORD` est défini (seulement sur l'app de staging de Dokploy), `proxy.ts`
répond `401` en Basic Auth sur toute page tant que le mot de passe n'est pas fourni, le nom
d'utilisateur est libre. `/api/*` et `/ingest/*` restent ouverts, comme tout ce qui est hors du
matcher : un webhook ou une box n'a pas de popup, et ces routes s'authentifient elles-mêmes. Sans la
variable (prod, local), la porte n'existe pas. Logique dans `lib/staging-gate.ts`.

## Concepts clés

| Concept       | Description                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Workspace** | Le compte. Il tient le plan, les membres, et **la machine** : une par workspace, dans `engine_pool.claimed_by_workspace_id` (service-role).    |
| **Machine**   | L'instance rerun-engine du workspace, atteinte via `engine_pool.engine_host` + `engine_api_key`. Toute porte dessus passe par `workspace-engine.service.ts`. |
| **Box**       | Un rectangle sur la grille iso, qui regroupe les agents par équipe, client ou projet. Ni machine, ni cloison : gratuite, instantanée, illimitée. |
| **Agent**     | Un agent du workspace, adressé par `/agents/:id` sur l'engine. Personnalité (SOUL), skills, mémoire propres. Il se déplace d'une Box à l'autre sans rien perdre. |
| **Session**   | Conversation avec un Agent. Historique persistant côté engine (`engine_session_id`), contexte maintenu.                                        |
| **Files**     | Le dossier partagé du **workspace**, commun à tous ses agents quelle que soit leur Box. Chaque agent a en plus le sien.                        |

> **Une Box n'est pas une machine.** Depuis `22a2a276` (« one workspace, one machine »), `spaces` ne
> porte plus qu'un rectangle et un nom : `engine_host`, `engine_api_key`, `pool_instance_id` et
> `workspaces.max_spaces` ont été droppées. Tout ce qui touche à l'hébergement, l'isolation, les
> credentials, le dossier et la base partagés appartient à la machine du workspace, jamais à une Box.

> **Wording vs code** : le concept s'appelle **Box** partout dans l'UI, mais le code garde `spaces` / `space_id` / `Space*` (table, colonnes, routes, composants). Ne renomme pas le technique.

## Stack

- **Frontend**: Next.js, isometric grid UI
- **Backend**: Supabase (auth, DB, realtime)
- **Agents**: rerun-engine (HTTP), self-hostable — voir `apps/engine`
