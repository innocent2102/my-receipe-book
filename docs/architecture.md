# Architecture

How the parts of **My Recipe Book** talk to each other. The diagrams use Mermaid, so they
render on GitHub and in most IDE Markdown previews. For the full feature list see
[`features.md`](../features.md).

## 1. System overview

```mermaid
flowchart LR
    subgraph Device["User's device (browser / installed PWA)"]
        UI["React pages & components<br/>frontend/src/app, frontend/src/components"]
        SW["Service worker /sw.js<br/>(next-pwa, page cache)"]
        IDB[("IndexedDB<br/>recipe-book.userId<br/>recipes + outbox")]
        LS[("localStorage<br/>shopping list copy + queue,<br/>language, theme")]
        UI <--> IDB
        UI <--> LS
        UI -. "page loads" .-> SW
    end

    subgraph Next["Next.js server (frontend/, port 3000)"]
        Auth["NextAuth<br/>/api/auth/[...nextauth]<br/>lib/auth.ts"]
        Proxy["Route handlers /api/*<br/>recipes, grocery, planned,<br/>meal-plans, share, images, ..."]
        Proxy -- "getServerSession()" --> Auth
    end

    subgraph Backend["Express API (backend/, port 3001)"]
        Guard["requireRecipeUser<br/>recipeAuth.ts"]
        Routes["Routers<br/>routes/*.ts"]
        Import["Recipe import<br/>recipeImport/"]
        AI["AI provider<br/>recipeAi/"]
        Log["logger / reportError<br/>logging/"]
        Routes --> Guard
        Routes --> Import
        Import --> AI
        Routes --> Log
        Import --> Log
    end

    DB[("SQLite<br/>better-sqlite3<br/>DATABASE_PATH")]
    Google["Google OAuth"]
    Sites["Recipe websites"]
    OpenAI["OpenAI API"]
    Sentry["Sentry"]
    GCal["Google Calendar<br/>(pre-filled link only)"]

    UI -- "fetch /api/... (same origin, session cookie)" --> Proxy
    UI -- "sign in" --> Auth
    Auth <--> Google
    Proxy -- "HTTP + X-User-Id<br/>+ X-Recipes-Proxy-Secret" --> Routes
    Routes --> DB
    Import -- "safe fetch (http/s, no private IPs)" --> Sites
    AI --> OpenAI
    Log --> Sentry
    UI -. "opens link" .-> GCal
```

Key rules:

- The **browser never calls Express directly**. It only calls the Next.js route handlers under
  `frontend/src/app/api/`, which read the session and forward the request.
- The Next.js server adds `X-User-Id` (the Google `sub`) and, when configured, the shared
  `X-Recipes-Proxy-Secret` (`frontend/src/lib/recipesBackend.ts`).
- Every Express route calls `requireRecipeUser` (`backend/src/recipeAuth.ts`) and scopes its
  SQL to that user id.

## 2. A typical request (e.g. "plan a recipe")

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant P as React page
    participant N as Next.js route handler /api/planned
    participant A as NextAuth session
    participant E as Express /api/planned
    participant G as requireRecipeUser
    participant D as SQLite

    U->>P: clicks "Plan"
    P->>N: POST /api/planned { recipeId } (cookie)
    N->>A: getServerSession()
    alt no session
        N-->>P: 401 Unauthorized
    else signed in
        A-->>N: user.id
        N->>E: POST /api/planned + X-User-Id, X-Recipes-Proxy-Secret
        E->>G: check secret + user id
        G-->>E: userId (or 401)
        E->>D: INSERT ... user_id = ? (parameterized)
        D-->>E: row
        E-->>N: { success, data }
        N-->>P: same JSON + status
        P-->>U: UI updated
    end
```

## 3. Sign-in

```mermaid
sequenceDiagram
    actor U as User
    participant L as /login page
    participant NA as NextAuth (Next.js)
    participant GO as Google OAuth

    U->>L: open protected page while signed out
    L->>NA: signIn('google', callbackUrl)
    NA->>GO: OAuth redirect
    GO-->>NA: code -> tokens, profile (sub)
    NA-->>U: session cookie (user.id = sub)
    U->>L: redirected back to callbackUrl
```

## 4. Offline-first recipes

Recipe reads go to IndexedDB first, then refresh from the server. Writes go straight to the
server when online; otherwise they are queued in an outbox and replayed later
(`frontend/src/lib/localDb.ts`, `frontend/src/lib/recipeSync.ts`,
`frontend/src/components/RecipeSync.tsx`).

```mermaid
flowchart TD
    Save["saveRecipe() / deleteRecipes()"] --> Online{"Online and no<br/>pending change<br/>for this recipe?"}
    Online -- yes --> Server["fetch /api/recipes (Next.js -> Express)"]
    Server -- ok --> Apply["applyServerRecipe()<br/>update IndexedDB"]
    Server -- "network error" --> Queue
    Online -- no --> Queue["Save on device + add to outbox<br/>(new recipes get a local-... id)"]
    Queue --> Wait(["back online / RecipeSync"])
    Wait --> Flush["flushOutbox(): replay ops in order"]
    Flush --> Check{"Server copy newer<br/>than queued edit?"}
    Check -- yes --> Keep["Keep server copy<br/>(last write wins)"]
    Check -- no --> Send["POST / PUT / DELETE"]
    Send -- "2xx" --> Done["Remove from outbox,<br/>swap local id for server id"]
    Send -- "4xx" --> Drop["Drop the change"]
    Send -- "offline / 401 / 5xx" --> Retry["Stop, retry later"]
```

The shopping list uses the same idea with `localStorage` instead
(`frontend/src/lib/offlineStore.ts`, `frontend/src/lib/groceryOffline.ts`).

## 5. Import a recipe from a website link

```mermaid
flowchart TD
    Dialog["ImportFromUrlDialog"] -->|"POST /api/recipes/from-url { url, forceAi? }"| NProxy["Next.js proxy"]
    NProxy --> Route["Express routes/recipes.ts<br/>(rate limit per user)"]
    Route --> Fetch["fetchPage()<br/>http/s only, no private IPs,<br/>timeout + size limit"]
    Fetch --> Tiers["analyzeRecipePage() - extract.ts"]
    Tiers --> T1["1. JSON-LD"]
    T1 -->|none| T2["2. Microdata / RDFa"]
    T2 -->|none| T3["3. Markup heuristics"]
    T1 & T2 & T3 --> Need{"Recipe with ingredients<br/>and steps?<br/>(and no forceAi)"}
    Need -- yes --> Draft["RecipeDraft"]
    Need -- "no / forceAi" --> AIF["AI fallback<br/>pageContent.ts (Readability text)<br/>-> recipeAi/ -> OpenAI"]
    AIF --> Merge["mergeDrafts()<br/>published data wins"]
    Merge --> Draft
    Draft --> Parse["ingredientParser.ts<br/>(quantities, EN + PL)"]
    Parse --> Resp["{ data: draft, meta: { method, aiUsed, aiAvailable } }"]
    Resp --> Review["User reviews draft on /recipes/add<br/>(importDraft.ts), then a normal save"]
    Fetch & Tiers & AIF -.-> Logs["logger: recipe_import.*"]
```

Nothing is saved during import — the draft goes to the add page and is stored only when the
user confirms.

## 6. Sharing

```mermaid
sequenceDiagram
    actor Owner
    actor Guest
    participant N as Next.js
    participant E as Express /api/share
    participant D as SQLite (recipe_shares)

    Owner->>N: POST /api/share { recipeId }
    N->>E: forward with X-User-Id
    E->>D: create unguessable token
    E-->>Owner: link /share/{token}
    Guest->>N: open /share/{token} (no sign-in)
    N->>E: GET /api/share/view (proxy secret only, no user)
    E->>D: look up token, load recipe
    E-->>Guest: read-only recipe
    Note over Guest,N: Signed-in guests can "Save to my recipes"
```

## 7. Data model (SQLite)

Tables are created in `backend/src/database.ts`; most carry a `user_id` column.

```mermaid
erDiagram
    recipes ||--o{ ingredients : has
    recipes ||--o{ instructions : has
    recipes ||--o{ planned_recipes : "planned as"
    recipes ||--o{ meal_plans : "scheduled in"
    recipes ||--o{ recipe_shares : "shared via"
    recipes }o--o| recipe_images : "photo"
    recipes |o--o{ grocery_items : "source of"
    grocery_lists ||--o{ grocery_items : contains
    ingredient_catalog }o..o{ ingredients : "remembers names"
    tag_catalog }o..o{ recipes : "remembers tags"
```

## 8. Repository layout

| Package | Role |
| --- | --- |
| `frontend/` | Next.js App Router: pages, React components, NextAuth, `/api/*` proxy handlers, PWA, IndexedDB |
| `backend/` | Express API, SQLite storage, recipe import + AI, logging (Pino/Sentry) |
| `shared/` | Shared TypeScript types and utilities |

`npm run dev` at the root starts both servers (frontend on 3000, backend on 3001).
