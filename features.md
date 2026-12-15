# Features

A complete list of what **Cook Feel Good** can do today, grouped by area. Paths point at the
implementation so the list is easy to keep up to date.

> **Keeping this current:** whenever a feature is added, changed or removed, update this file
> **and** the in-app Features page content in `frontend/src/app/features/content.ts` (both the
> `en` and `pl` lists). See `.github/copilot-instructions.md`.

## Accounts & access

- **Google sign-in** via NextAuth — the only provider; it is registered only when
  `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are set (`frontend/src/lib/auth.ts`).
- **Helpful setup messages** on the login screen when OAuth is not configured yet
  (`frontend/src/app/login/page.tsx`, see `frontend/GOOGLE_OAUTH_SETUP.md`).
- **Per-user data isolation** — recipes, meal plans, shopping list and ingredient
  suggestions are all scoped to the signed-in user id (OAuth `sub`).
- **Protected pages** — unauthenticated visitors are redirected to `/login` with a
  `callbackUrl`, and the root page routes straight to recipes or login
  (`frontend/src/app/page.tsx`).
- **Trusted proxy boundary** — the browser never calls the Express API directly. Next.js route
  handlers forward requests with the session user id and an optional shared secret
  (`RECIPES_PROXY_SECRET`) that the backend verifies (`backend/src/recipeAuth.ts`).
- **User menu** with avatar, Settings, Features, Send feedback, Admin panel (admins only) and
  sign-out (`frontend/src/components/UserMenu.tsx`).

## Feedback & admin panel

- **Send feedback** — from the user menu or Settings → About the app, `FeedbackDialog`
  (`frontend/src/components/FeedbackDialog.tsx`) asks for a required 1–5 star rating and an
  optional comment (max 2,000 characters) about what could be better or what went wrong. The
  current page and browser user agent are attached to help with bug reports. Sending needs a
  connection. Stored in the `feedback` table with the sender's id and e-mail
  (`backend/src/routes/feedback.ts`, logged as `feedback.received`).
- **Report an import problem** — when the add page opens with an imported draft, an info
  banner offers "Report an import problem"; a failed link import offers the same action on its
  error message. `ImportReportDialog` (`frontend/src/components/ImportReportDialog.tsx`) takes
  an optional comment and automatically attaches the import: method (link/photo), whether AI
  read it, the source address, the error code of a failed import and the draft exactly as the
  importer produced it (before the user's edits). `saveImportDraft(draft, info)` stores the
  method and AI flag next to the draft so the add page knows them. Stored in the
  `import_reports` table (`backend/src/routes/importReports.ts`, logged as
  `recipe_import.reported`; draft up to 200,000 characters of JSON).
- **Admins** — `ADMIN_EMAILS` in the **backend** environment (comma/semicolon/space separated,
  case-insensitive) lists the admin e-mails (`backend/src/admin.ts`). The list never reaches
  the browser: the proxy forwards the session e-mail as `X-User-Email` (only for the feedback,
  import report and admin endpoints, `frontend/src/lib/emailProxy.ts`), and `requireAdmin` in
  `backend/src/recipeAuth.ts` answers 403 for everyone else. The e-mail header has the same
  trust as `X-User-Id`, so set `RECIPES_PROXY_SECRET` in production.
- **Admin entry points** — `useIsAdmin` (`frontend/src/lib/admin.ts`) asks `GET /api/admin/me`
  (the user menu only once it is opened) and remembers the answer for the tab session; admins
  see "Admin panel" in the user menu and on Settings.
- **Admin panel** (`/admin`, `frontend/src/app/admin/page.tsx`) — two tabs:
  - **Feedback**: average rating, number of responses and star distribution, then every
    user's feedback newest first (rating, e-mail, date, page, comment, user agent) with a
    filter by rating. The newest 500 entries are listed; the summary covers all of them.
  - **Import reports**: newest 500 reports with method, AI and error chips, e-mail, date,
    source link and comment, plus an expandable view of the imported recipe (ingredients,
    steps, tags) and its raw JSON, so the importer can be fixed.

  Non-admins see a "no access" message.

## Recipes

- **Recipe cards** in a responsive 1/2/3-column grid: recipes with a photo get a hero image with
  tag, time and servings chips laid over it; recipes without one get a tinted placeholder cover
  of the same size with the same chips, so every card lines up. All cards share one width; on phones each
  is only as tall as its content, while in the multi-column layout the cards in a row share one
  height. They show the title, a description of up to three lines (no
  ingredients) and round action buttons;
  hovering the description shows it in full in a tooltip
  (`frontend/src/components/RecipeCards.tsx`, `frontend/src/app/recipes/page.tsx`).
- **"New recipe" floating button** and an overflow (⋮) menu for link import, file import and
  export; an "inspiration" banner at the top of the list (above the search, shown while online)
  invites you to import a recipe from a website.
- **Search** across title, description, ingredient names and tags. Multiple words narrow the
  results (all terms must match), with a live result count, a clear button and a dedicated
  "no matching recipes" state.
- **Tag filter**: clicking a tag chip on a recipe card keeps only recipes with exactly that tag
  (case-insensitive), combined with the search. The active tag shows as a removable chip under
  the search box; clicking the tag again also clears it. Tags are plain labels in selection mode
  (`frontend/src/components/RecipeCards.tsx` `onTagClick`, `frontend/src/app/recipes/page.tsx`).
- **List position kept**: opening or editing a recipe from the list saves the search, tag
  filter, page and scroll offset in `sessionStorage` (`recipe-book.recipeListPosition`); the next
  visit to the list (back button, or back from the recipe page after saving an edit) restores
  them once, scrolling after the cards have loaded (`frontend/src/lib/recipeListPosition.ts`,
  `frontend/src/app/recipes/page.tsx`).
- **Capitalized ingredients and tags**: ingredient names and tags are shown with an upper-case
  first letter (the rest as typed) on recipe cards, the recipe page, the form's tag chips, the
  active tag filter, the grocery list, the "add to grocery list" dialog and the PDF export. This
  is display-only — stored values, search, the tag filter and JSON export keep the original text
  (`capitalize()` in `frontend/src/lib/text.ts`).
- **Pagination** of the (filtered) recipe list in the browser: page numbers with first/previous/
  next/last buttons, a "1–12 of 40" range and a per-page picker offering 12, 24, 48 or 96
  recipes (multiples of the 2- and 3-column grid; default 12). The choice is remembered on the
  device in `localStorage` (`recipe-book.recipesPerPage`). A new search, tag or page size
  returns to page 1, changing page scrolls back to the top of the list, and the page is clamped
  when deletions shrink the list. The controls are hidden when everything fits on 12 cards.
  "Select all" in selection mode still selects every matching recipe, not just the current page
  (`frontend/src/components/ListPagination.tsx`, `frontend/src/lib/pageSize.ts`,
  `frontend/src/app/recipes/page.tsx`).
- **Recipe detail view** with a hero photo, stat tiles (prep, cook, total time), large
  "Add to shopping list" and "Plan meal" buttons, Edit (opens the edit form) and Share buttons in
  the header, and export / download PDF / print in its ⋮ menu
  (`frontend/src/app/recipes/[id]/page.tsx`, `frontend/src/components/RecipeView.tsx`). Sections
  with no content are hidden rather than showing an empty placeholder.
- **Adjust servings while cooking** — for recipes with a saved serving count, use the plus and
  minus buttons in the ingredients section to scale quantities in the recipe detail and shared
  view. The selection is local to the view (`frontend/src/components/RecipeView.tsx`).
- **Metric / US measurement units** — a compact Metric / US / Original pill switch next to the Ingredients
  heading (and in Settings → Measurement units) shows amounts in the recipe's own units or converts them,
  whatever system the recipe was written in. Conversion works on the scaled amount and is also
  used by the PDF download and print. The choice is remembered on the device
  (`frontend/src/lib/measurementPreference.ts`, `frontend/src/components/MeasurementSystemToggle.tsx`).
  - **Normalization** (`frontend/src/lib/measurement.ts`): a data-driven unit registry maps English
    and Polish spellings, case- and dot-insensitively (`Tbsp.`, `łyżki`, `gramów`, `fl oz`, `szt.`),
    to a canonical unit with its dimension (mass, volume, count), system and size in grams or
    millilitres. Adding a unit or spelling is one registry entry.
  - **Conversion** picks a readable output unit (g/kg, ml/l; oz/lb, tsp/tbsp/cup/qt/gal) and rounds
    for the kitchen: US amounts to fractions (`1 ⅛ lb`, `½ cup`), metric to what a scale or jug
    shows (`455 g`). Unit labels follow the app language with Polish plural forms (`½ kubka`).
  - Amounts already in the chosen system, spoons, counted units (clove, pinch, piece…) and unknown
    units are left exactly as written. The switch is only shown when some amount can be converted.
- **Download a recipe as PDF** — "Download PDF" in the recipe's ⋮ menu builds a text-only A4 PDF
  on the device with jsPDF (`frontend/src/lib/recipePdf.ts`): title, prep/cook/total time and
  servings, ingredients, numbered steps and the source link — no photo, video, description or tags.
  Noto Sans (`frontend/public/fonts/`, OFL) is embedded so Polish characters render correctly.
  Amounts are for the recipe's saved servings, in the measurement units chosen on the device.
- **Print a recipe (text only)** — "Print" in the ⋮ menu (or the browser's own print / Ctrl+P)
  prints the same text as the PDF. `frontend/src/components/RecipePrintView.tsx` portals a hidden
  text-only copy (built with `recipePdfContent`) into `<body>`; the `@media print` rules in
  `frontend/src/app/globals.css` hide everything else — header, photo, video and buttons.
- **Cooking checklists** — tap ingredients to tick them off as they are ready and mark numbered
  steps as done. This is a cooking aid only, kept in the page state and reset when you open
  another recipe; it also works on shared links.
- **Add a recipe** — title, description, prep/cook time, servings, ingredients, step-by-step
  instructions, tags, an optional video link and - with calorie tracking on - calories per
  serving (`frontend/src/app/recipes/add/page.tsx`).
  "Add ingredient" puts the new row at the top of the list and focuses its name field, and
  "Add step" focuses the new step at the end, so you can type right away (`RecipeForm`
  `addIngredient`/`addInstruction`).
- **Serve with** — a recipe can recommend side dishes: links to other recipes in your collection
  (picked from an autocomplete of your recipes, `useLinkableRecipes` in
  `frontend/src/lib/useLocalUser.ts`) and/or external web pages with an optional name. Links are
  one-way and shown in a "Serve with" section on the recipe page; recipe links open the linked
  recipe, web links open in a new tab (`frontend/src/components/RecipeForm.tsx`,
  `frontend/src/components/RecipeView.tsx`). Stored as JSON in `recipes.served_with`
  (`backend/src/routes/recipes.ts` `normalizeServedWith`/`resolveServedWith`/`presentServedWith`):
  up to 20 links, only http(s) URLs, and only recipes owned by the same user (never the recipe
  itself). Linked recipe titles are looked up when reading, so renamed recipes show their new name
  and deleted ones disappear. Shared links show linked recipes as plain text and a share copy keeps
  only the web links. Recipes saved offline that link to a not-yet-synced recipe are queued, sent
  after the linked recipe has been created, and the local id is swapped for the server id
  (`withSyncedLinks` and `replay` in `frontend/src/lib/recipeSync.ts`).
  The PDF/print views and website import don't include these links.
- **Edit a recipe** — the same form pre-filled with the current values
  (`frontend/src/app/recipes/[id]/edit/page.tsx`, shared `frontend/src/components/RecipeForm.tsx`).
  Adding, editing and deleting also work offline and sync later (see *Offline support*).
- **Delete a recipe** with a confirmation dialog that names the recipe.
- **Bulk delete** — "Select" on the recipe list switches the cards to checkboxes; a bottom bar
  shows the count, selects/clears every recipe matching the current search and deletes the
  selection after a confirmation that lists the titles (`frontend/src/app/recipes/page.tsx`,
  `RecipeCards` selection mode, `POST /api/recipes/bulk-delete`). Recipes the user cannot
  delete are reported back as `notFound`; unused photos are cleaned up.
- **Empty state** that offers both "create your first recipe" and "import from file".

## Ingredients & autocomplete

- **Per-user ingredient catalog** — every ingredient name you save is remembered
  (`backend/src/ingredientCatalog.ts`, table `ingredient_catalog`).
- **Autocomplete when adding ingredients** — pick a known ingredient or simply type a new one;
  new names are stored immediately and appear in later suggestions.
- **Case- and whitespace-insensitive de-duplication**, so `Olive Oil` and `olive oil` stay a
  single entry; the original spelling is kept.
- **Names are also captured** from saved recipes, imported recipes and manually added shopping
  list items.
- **Remove a suggestion** you no longer want from the autocomplete list.
- **Search endpoint** (`GET /api/ingredients?q=`) for filtered lookups.
- **Per-user tag catalog** with the same behaviour for recipe tags
  (`backend/src/tagCatalog.ts`, table `tag_catalog`): autocomplete while typing a tag, new tags
  remembered when you save a recipe, case-insensitive de-duplication, and a ✕ to forget a
  suggestion. Tags already used by your recipes are back-filled into the catalog on startup.
- **Per-user unit catalog** with the same behaviour for ingredient units
  (`backend/src/unitCatalog.ts`, table `unit_catalog`, routes `backend/src/routes/units.ts`):
  the unit field in the recipe form (`RecipeForm.tsx`) and on the shopping list
  (`frontend/src/app/grocery/page.tsx`, cached offline under `units`) is an autocomplete. Units
  are remembered when you save a recipe, add a shopping-list item, or leave the unit field in
  the form, and a ✕ forgets a suggestion. Units already used by your recipes are back-filled on
  startup.
- **Starter suggestions** — every user has a built-in set of basic ingredients, units and tags
  (`backend/src/catalogDefaults.ts`, in Polish and English). They are not copied into the user's
  catalog: each catalog request sends the app language (`?locale=pl|en`, from `useNameCatalog`
  and the shopping list once `localeReady` is set) and `listCatalog()` merges the starters of that
  language with the user's own entries, without duplicates (own spelling wins). Switching the
  language therefore switches the starter suggestions. Removing a starter with ✕ records it in
  table `catalog_dismissed`, so it stays hidden in every language until it is typed again.

## Video

- **Optional YouTube link per recipe**, validated on input and embedded in the recipe detail
  page with a live preview in the form (`frontend/src/lib/youtube.ts`).

## Photos

- **A photo per recipe** — paste a link, paste a copied picture (Ctrl+V), drop a file onto the
  photo area or upload one from your device
  (`frontend/src/components/RecipeForm.tsx`, `frontend/src/lib/recipeImage.ts`).
- **Uploads are stored in the database** (table `recipe_images`, max 4 MB, JPG/PNG/WebP/GIF) and
  served from `/api/images/<id>`; the unguessable id is what protects the file, so shared
  recipes keep their photo without a sign-in (`backend/src/routes/images.ts`).
- **Thumbnails with a tinted placeholder** in the planner and the import preview
  (`frontend/src/components/RecipeThumbnail.tsx`); recipe cards show the photo as a hero image,
  or a placeholder cover of the same 16:9 size (`frontend/src/components/RecipeCards.tsx`).
- **YouTube thumbnail as a fallback photo** — a recipe without its own photo but with a YouTube
  link shows the video's thumbnail (`i.ytimg.com/.../hqdefault.jpg`) on its card, recipe page
  and planner thumbnail. It is display-only (`recipeCoverUrl` in `frontend/src/lib/recipeImage.ts`,
  `youTubeThumbnailUrl` in `frontend/src/lib/youtube.ts`), nothing is stored, and a photo added
  later takes precedence.
- **Imported recipes pick up the site's photo** from JSON-LD, microdata or the page's
  `og:image`, so a link import arrives with a picture already attached.
- **Quick "Add photo" for recipes without one** — a recipe card with the placeholder cover and
  the recipe page (instead of the missing hero photo) show an "Add photo" button that opens
  `AddRecipeImageDialog` (`frontend/src/components/AddRecipeImageDialog.tsx`). The user can
  **find existing photos** (below), **paste a link** to any http(s) image (with a preview) or
  **upload** one; nothing is generated. The choice is saved with `setRecipeImage`
  (`frontend/src/lib/recipeSync.ts`), which re-sends the whole recipe with the new `imageUrl`,
  so it also works offline (queued in the outbox). Search and upload need a connection; the
  button is not shown in selection mode nor on public share pages.
- **Find a photo (AI)** — "Find photos" in that dialog asks `POST /api/recipes/image-suggestions`
  (proxy `frontend/src/app/api/recipes/image-suggestions/route.ts`, client
  `findRecipeImages` in `frontend/src/lib/recipeImage.ts`, backend
  `backend/src/recipeImport/imageSearch.ts`) for up to 6 photos of the dish that already exist
  on the web: the photo of the recipe's source page first (no AI needed), then pages found by
  the AI provider's web search (`findDishPages`, `image_search` feature). The model is never
  asked for image URLs - only the pages returned by the search tool are used; each one is
  fetched with the SSRF-safe page fetcher and its photo is taken from JSON-LD, microdata or
  `og:image`, exactly as in the link import. The picked photo is stored as a link to the
  original (it may disappear if the site removes it), and thumbnails that fail to load are
  hidden. Errors: `missing_title` (400), `ai_not_entitled` (403, only when there is no source
  page to check), `rate_limited` (429, 5 searches per minute per user), `no_image_found` (422)
  and `ai_unavailable` (503). Logged as `recipe_image_search.succeeded` (provider, model, token
  usage, duration, per-page outcome), `recipe_image_search.failed`,
  `recipe_image_search.page_failed` and `recipe_image_search.rate_limited`.
- **Replaced and deleted photos are cleaned up** once no recipe points at them any more.

## Cooking mode

- **Start cooking** — the recipe page's first action ("Continue cooking" while a session is
  unfinished) asks for the number of servings, scaling the ingredient amounts, and opens a
  full-screen, distraction-free view without the app's navigation (`StartCookingDialog` and
  `CookingMode` in `frontend/src/components/CookingMode.tsx`, wired in
  `frontend/src/app/recipes/[id]/page.tsx`). Disabled for recipes without steps.
- **One step at a time** in large text, with big Previous / Next buttons, "Step X of Y", a
  progress bar, a row of numbered buttons to jump to any step, the left/right arrow keys and
  "Mark as done" per step.
- **Ingredients** — the ingredients the current step mentions are shown next to it (matched by
  name, `ingredientsForStep` in `frontend/src/lib/cookingSession.ts`), and the full list opens in
  a drawer without leaving cooking mode. Amounts follow the chosen servings and each ingredient
  can be ticked as prepared/used.
- **Screen stays on** through the Screen Wake Lock API where supported; the lock is released when
  cooking mode closes (`useWakeLock`).
- **Voice navigation** (optional, only where the browser supports speech recognition) —
  "next step", "previous step", "repeat" (reads the step aloud) and "show ingredients", in
  English and Polish ("dalej", "wstecz", "powtórz", "składniki"); it can be turned off at any time
  (`matchVoiceCommand`, `useVoiceCommands`, `useSpeak`).
- **Session kept on the device** — the current step, completed steps, ticked ingredients and
  servings are saved in the on-device database (`cooking.<recipeId>` in the local key-value store)
  on every change, so the user can leave, go offline or reload; reopening offers Resume or Start
  over.
- **Finishing** — after the last step "Finish" asks (optionally) for a 1–5 star rating, a cooking
  note (appended to the recipe's notes with the date) and a photo of the dish (replaces the
  recipe photo; needs a connection), then returns to the recipe page and clears the session
  (`FinishCookingDialog`). If this recipe's timers are still running, the user first confirms
  cancelling them.
- **Rating and personal notes** can also be edited in the recipe form ("Your notes") and are shown
  on the recipe page; they are private — share links and copies of shared recipes leave them out
  (`backend/src/routes/share.ts`).

## Kitchen timers

- **Durations detected in the steps** — "30 seconds", "20 minutes", "2 hours", "1 hour and 30
  minutes", "15 min", ranges like "20–25 minutes", in English and Polish ("20 minut",
  "1 godz. i 15 min", "pół godziny"). Temperatures, amounts and other numbers are ignored
  (`detectDurations` in `frontend/src/lib/durations.ts`, deterministic, no AI).
- **Timers saved with the recipe** — each step's timers (`{ step, seconds, maxSeconds?, text?,
  label? }`, max 10 per step, up to 48 h) are stored in `instructions.timers`
  (`normalizeTimers` in `backend/src/routes/recipes.ts`). The recipe form detects them while a step
  is typed and shows them as chips under the step: click to correct the duration, range or name,
  delete to remove, "Add timer" to add one by hand. Recipes saved before timers existed, and
  imported ones, get detected timers on the fly (no `timers` field means "detect"; an empty list
  means "none"). Timers are part of the JSON export/import.
- **Interactive timer chips** in the steps on the recipe page and in cooking mode; tapping one lets
  the user pick a value from a range or adjust the duration before starting — nothing starts on
  its own (`InstructionText`, `RecipeTimerStarter`, `TimerEditDialog`).
- **Timer panel** — any number of timers run at once, each with a countdown, progress bar,
  pause/resume, reset, ±1 minute and cancel, plus custom timers; it opens from a floating button
  available on every page (`TimerHost`, `TimerPanel` in `frontend/src/components/TimerHost.tsx`,
  mounted in `frontend/src/providers/Providers.tsx`).
- **Accurate and persistent** — timers count from absolute end times (`frontend/src/lib/kitchenTimers.ts`),
  are saved in the on-device database, survive navigation, reloads and offline use, and catch up
  when the tab wakes; a timer that ran out while the app was closed shows as finished on return.
- **Alarms** — a finished timer shows an alert naming the timer and recipe with +1 min, +5 min and
  Dismiss, plays a sound, vibrates and shows a device notification where allowed; notification
  permission is asked only when the first timer starts (`frontend/src/lib/timerAlerts.ts`).
  Alarms are not guaranteed while the browser is closed.
## Shopping list

- **One shopping list per user**, created automatically on first use
  (`backend/src/routes/grocery.ts`, `frontend/src/app/grocery/page.tsx`).
- **Add ingredients straight from a recipe** through a picker dialog where you select only the
  items you still need (`frontend/src/components/AddToGroceryDialog.tsx`).
- **Add items manually**, with ingredient autocomplete. After adding, the cursor goes back to the
  item name field so several items can be typed in a row (`frontend/src/app/grocery/page.tsx`).
- **Item cards** split into "To buy" and "Bought" sections; tapping a card ticks it off, with the
  amount highlighted and bought items struck through.
- **Automatic merging** — the same ingredient in the same unit becomes one line with summed
  amounts, and re-adding something already ticked off puts it back on the list.
- **Tick items off**, mark/unmark everything at once, remove a single item, or clear all
  checked items.
- **Sensible ordering** — unchecked items first, then alphabetically.

## Meal planner

- **Weekly plan** at `/planner` — a Monday-to-Sunday grid where every day lists the recipes you
  intend to cook (`backend/src/routes/mealPlans.ts`, `frontend/src/app/planner/page.tsx`).
- **Add a recipe to a day** from the planner itself (pick any recipe) or straight from a recipe
  row in the list, with an optional time (`frontend/src/components/PlanRecipeDialog.tsx`).
- **Servings per meal** — when calorie tracking is on and the recipe has its calories counted, the
  "Add to meal plan" dialog shows a servings stepper (default 1, up to 50) with the meal's kcal
  total. It is stored as `meal_plans.servings` (`NULL` on older rows means one serving).
- **Move or remove** an entry; the same recipe can appear on as many days as you like.
- **Week navigation** — previous / next week in a week card with a "this week" shortcut, a
  strip of day chips that jumps to a day (dots mark days with meals), and today highlighted.
- **Offline copy** — weeks you have opened are saved on the device (per user) and shown
  instantly, then refreshed; they stay readable without a connection.
- **Shopping list for a whole day** — every day with meals has a shopping-cart button that opens
  the same "add to shopping list" dialog with the ingredients of all that day's recipes combined:
  the same ingredient in the same unit is one line with the amounts added up (the shopping list's
  own merge key), and each line names the recipes it comes from. Amounts are the recipes' own —
  not scaled by planned servings. A line from one recipe keeps its `recipeId`; a combined one has
  none (`combinedGroceryCandidates` in `frontend/src/components/AddToGroceryDialog.tsx`).
- **Daily calories** — when calorie tracking is on, every day card shows the day's total against
  the daily limit with a progress bar ("X kcal left" / "X kcal over the limit"), each meal's kcal
  and how many meals have no calories yet; each meal counts its planned servings (one unless more
  were picked, shown as "900 kcal (2 × 450)"). Meals without
  calories get a "Count calories" (AI) button that counts and saves the recipe's calories in
  place (`DayCalories` in `frontend/src/app/planner/page.tsx`). See "Calories".

## Calories

Calorie tracking is **on by default** for users who never changed it; users who do not care
about calories can turn it off and then never see them anywhere (stored values are kept, only
hidden). Until the device knows the user's setting, calories stay hidden so they never flash up
for users who turned them off.

- **Settings → Calories** — a "Track calories" switch and a daily limit (500–10000 kcal,
  default 2000), saved per user on the server (`backend/src/routes/userSettings.ts`, table
  `user_settings`) and cached on the device (`useCalorieSettings` in `frontend/src/lib/calories.ts`,
  `frontend/src/components/CalorieSettingsSection.tsx`). Changing them needs a connection.
- **Calories per serving on a recipe** — `recipes.calories` (whole kcal, 1–20000, `normalizeCalories`
  in `backend/src/routes/recipes.ts`). With tracking on, the recipe form has a "Calories per
  serving" field and the recipe page shows a Calories stat (`RecipeForm`, `RecipeView` with
  `showCalories`; never on public share links). The edit page uses the same form, so the field and
  its "Count with AI" button are there too.
- **Calories on recipe cards** — with tracking on, each card in the recipe list shows a kcal chip in
  the tag row, styled like the tags but not clickable: it does not filter the list and a tap opens the
  recipe (`showCalories` on `RecipeCards` in `frontend/src/components/RecipeCards.tsx`).
- **Count calories with AI** — the form's "Count with AI" button, the recipe list's per-card
  button (only on recipes without calories; `countCalories` in `frontend/src/app/recipes/page.tsx`)
  and the planner's per-meal button call `POST /api/recipes/calorie-estimate` (AI feature `calorie_estimate`, 10 per minute).
  The model estimates the whole recipe's kcal from the ingredients and the result is divided by
  the servings (`estimateCalories` in `backend/src/recipeAi/openaiProvider.ts`,
  `backend/src/recipeAi/calorieSchema.ts`). With `{ recipeId }` the saved recipe is updated (its `updated_at` stays, so it keeps its place in the list);
  with a draft from the form nothing is saved. Outcomes are logged as
  `calorie_estimate.succeeded/no_estimate/failed/rate_limited`.
- **Imported calories** — URL imports read schema.org `nutrition.calories` from JSON-LD and
  microdata (kJ converted to kcal) and explicit "kcal per serving" text in the page markup; the
  AI fallback and photo import return `caloriesPerServing` (`backend/src/recipeImport/extract.ts`,
  `backend/src/recipeImport/htmlHeuristics.ts`). Calories are included in the JSON export/import.

## Sharing

- **Share a recipe behind an unguessable link** created from the recipe detail view; the recipe
  stays private until a link exists (`backend/src/routes/share.ts`,
  `frontend/src/components/ShareRecipeDialog.tsx`).
- **Public read-only page** at `/share/<token>` that anyone with the link can open without
  signing in (`frontend/src/app/share/[token]/page.tsx`).
- **Save a shared recipe** into your own recipe book with one click; your own recipes are
  rejected as duplicates.
- **Stop sharing** at any time, which invalidates every copy of the link.

## Import & export

- **Export all recipes** to a portable JSON file with a date-stamped filename
  (`frontend/src/lib/recipeExport.ts`).
- **Portable format** — ids, ownership and timestamps are stripped so a file can be imported
  into any account. "Serve with" links to other recipes are written by title (`{ "recipe": "Fries" }`);
  on import they are matched to recipes in the same file first, then to your existing recipes
  (case-insensitive), and dropped if nothing matches.
- **Import from file** with validation: invalid JSON is reported, recipes without a title are
  skipped and counted, and up to 500 recipes can be imported at once. The import is
  all-or-nothing inside a single transaction.
- **Result summary** telling you how many recipes were imported and skipped.
- **Import from a website link** — paste a recipe URL and the backend converts the page into a
  draft you review before saving (`backend/src/recipeImport/`,
  `frontend/src/components/ImportFromUrlDialog.tsx`). Three deterministic tiers are tried in
  order: schema.org JSON-LD, schema.org microdata or RDFa, then the page's own recipe markup
  (`backend/src/recipeImport/extract.ts`, `backend/src/recipeImport/microdata.ts`).
- **Import again from the edit page** — the edit page (`frontend/src/app/recipes/[id]/edit/page.tsx`)
  has an "Import again" button that opens `ImportFromUrlDialog` in replace mode (`onReplace`,
  `defaultUrl`, `recipeId`): the recipe's `sourceUrl` is pre-filled but not fetched until the user
  clicks Fetch. The draft replaces the form through `applyReimport()`
  (`frontend/src/lib/importDraft.ts`): title (kept if the import has none), description,
  ingredients, steps, times, servings, calories and timers (re-detected) come from the import;
  tags are merged case-insensitively; the old photo/video stay when the import has none; rating,
  notes and "serve with" are kept. The source link and name are updated, missing fields are
  flagged, and nothing is stored until Save. A YouTube duplicate pointing at the recipe being
  edited is not reported, and a failed re-import leaves the form untouched.
- **Share to the app (Web Share Target)** — the manifest's `share_target`
  (`frontend/public/manifest.json`) registers the installed PWA in the system share sheet
  (Chrome/Edge/Samsung Internet on Android, Chrome/Edge on desktop; not iOS or Firefox).
  Sharing a page opens `GET /recipes?shareTitle=…&shareText=…&shareUrl=…`;
  `readSharedLink()` (`frontend/src/lib/shareTarget.ts`) takes the http(s) link from the url
  field, else from the text or title (Android often puts it in the text). The recipes page
  removes the params from the address bar and opens the import dialog with `initialUrl`, which
  fetches the draft immediately — nothing is saved until the user confirms. Content without a
  link shows a notice. Signed-out users keep the shared link through login: the login page
  honours a same-site `callbackUrl` (`safeCallbackUrl()`).
- **schema.org Recipe mapping** — `name`/`headline`, `description`, `recipeIngredient` (and the
  legacy `ingredients`), `recipeInstructions` (text, `HowToStep`, `HowToSection` — the section
  name is kept as a prefix on its first step), `prepTime`/`cookTime`/`totalTime` (ISO 8601
  durations including weeks, days and decimals such as `PT1.5H`), `recipeYield`,
  `recipeCategory`/`recipeCuisine`/`keywords` as tags (plain text or `DefinedTerm`-style
  objects), `image`/`thumbnailUrl` (URL or `ImageObject`) and YouTube `video` links
  (`VideoObject`), in both JSON-LD and microdata/RDFa. `@type` is matched whether it is
  bare, prefixed or a full URL, and recipes are found inside `@graph`, `mainEntity` and
  `ItemList`/`ListItem.item`. Fields without a place in the recipe model (author, nutrition,
  diet, rating, tools, cost) are ignored.
- **Lenient JSON-LD parsing** — raw line breaks inside strings and trailing commas are repaired
  before giving up on a block.
- **Quantity parsing** for English and Polish ingredient lines, including fractions, ranges and
  quantities written after the ingredient name (`backend/src/recipeImport/ingredientParser.ts`).
- **Safe fetching** — http(s) only, private and loopback addresses rejected (also after each
  redirect), with timeout and response-size limits and a per-user rate limit.
- **Source link and source name** stored with the imported recipe and shown on the recipe page
  (`sourceUrl`, `sourceName` / column `source_name`). The name is the publisher: schema.org
  `publisher` (JSON-LD and microdata), else the page's `og:site_name`, or the YouTube channel.
  The recipe page shows "Source: {name}" linking to the source, and "Video: {channel} · YouTube"
  for YouTube sources (`frontend/src/components/RecipeView.tsx`). A name is only kept together
  with a source link. The edit page sends the loaded source back, so editing a recipe no longer
  drops it. The JSON export carries both fields.
- **Import from YouTube** (`backend/src/recipeImport/youtube.ts` - the `YouTubeImporter`
  adapter, wired into `POST /api/recipes/from-url` in `backend/src/routes/recipes.ts`; dialog
  `frontend/src/components/ImportFromUrlDialog.tsx`). Paste or share (Web Share Target) a
  `youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `/live/` or `/embed/` link and YouTube is
  recognised automatically. Video facts (title, description, channel, thumbnail) come from the
  official **YouTube Data API v3** `videos.list` (1 quota unit, key `YOUTUBE_API_KEY` on the
  backend only, answers cached for 10 minutes). The video, its audio and transcripts are never
  downloaded. Then:
  - **Recipe page linked in the description** → up to 3 links (social, shop and support links
    are skipped; links on a line saying "recipe"/"przepis"/… first) go through the regular
    website import, with its SSRF checks, and only published JSON-LD/microdata is accepted. No AI
    is used and no credit is spent (`meta.method: 'youtube-website'`, `meta.recipePageUrl`).
  - **No usable link** → a description with under 80 characters of text answers
    `insufficient_description` (422). Otherwise the first answer is
    `{ data: null, meta: { aiConfirmationRequired: true, aiCredits } }`. The dialog shows the video
    and the credit cost, and only "Read with AI" resends with `useAi: true`. The AI reads the
    title, channel and description (max 12,000 characters, `source: 'video-description'`). It is
    told to use only what is written and to leave missing values empty
    (`meta.method: 'youtube-ai'`). Credits are counted (`ai_credits.used` log) only when a recipe
    was found.
  - The draft keeps the **video as its source** (`sourceUrl` and `videoUrl` = the watch URL, so
    the video plays in the recipe) and the **channel as `sourceName`**. The photo comes from the
    linked page, else YouTube's thumbnail.
  - **Missing information** (`meta.missing`: description, ingredients, instructions,
    quantities, time, servings, image) is listed in the dialog and again on the add page, so the
    user fills it in. Calories are not imported; the add page points to "Count with AI", whose
    result is labelled an estimate.
  - **Duplicates** - `meta.duplicate: { id, title }` when one of the user's recipes already has
    this video as its video or source, shown as a warning with a link. Identical requests running
    at the same time share one import.
  - Errors: `invalid_url` (400), `video_unavailable` (404, private/removed),
    `youtube_unavailable` (503, API down or no key configured), `youtube_quota` (503, HTTP 429 or
    quota/rate-limit reasons), `insufficient_description` (422, also when the AI finds no
    recipe), `ai_unavailable` (503, AI down, not configured or not entitled). Nothing is ever
    saved by the import itself. Logged as `recipe_import.youtube` / `recipe_import.failed`
    (`source: 'youtube'`).
- **Import diagnostics** — every URL import is logged (`backend/src/recipeImport/index.ts`):
  - `recipe_import.succeeded` (info): which tier found the recipe (`json-ld`, `microdata`,
    `markup` or `ai`), whether it was structured, fetch facts (final URL, status, content type,
    redirects, bytes), page facts (title, `lang`, JSON-LD block count, broken blocks, schema.org
    types present), image source (`structured`/`open-graph`) and quality (ingredient/step
    counts, ingredient lines the parser could not quantify, missing fields).
  - `recipe_import.failed` (warn; unexpected errors are reported as errors): the stage (`fetch`,
    `extract`, `ai`), error code, technical `details` (HTTP status, DNS/network cause, timeout,
    content type, size limit, redirect count) and each tier's rejection reason
    (`no_json_ld`, `no_recipe_node`, `missing_title` with the fields that were present,
    `no_ingredients_or_instructions`, `no_recipe_scope`, `no_recipe_markup`).
  - `recipe_import.ai_fallback` (info): logged whenever the AI extractor ran, with its name,
    `fallbackReason` (`no_recipe_structure`, `invalid_json_ld`, `missing_ingredients`,
    `missing_instructions`, or `user_requested` when the user asked for AI), outcome (`succeeded`/`not_a_recipe` with the model's reason/
    `returned_nothing`/`rejected`/`failed`), duration, model, token usage, how the page text
    was read (`readability`/`body`, characters, truncated, broken JSON-LD blocks) and the
    provider error code (`timeout`, `rate_limited`, `auth`, `unavailable`, `refused`,
    `invalid_output`, `bad_request`).
  - Imports the user re-ran with AI carry `aiRequested: true` on all three events, plus
    `regular`: what the import without AI produced (its tier, why it would have needed AI if
    at all, and its quality) - i.e. the result the user was unhappy with, to compare with the
    AI's and improve the extractors.
  - `recipe_import.rate_limited` (warn).
- **AI fallback for pages without usable recipe data** (`backend/src/recipeImport/aiFallback.ts`,
  `backend/src/recipeImport/pageContent.ts`, `backend/src/recipeAi/`). Enabled when
  `OPENAI_API_KEY` is set (model `OPENAI_MODEL`, default `gpt-6-luna`; `RECIPE_IMPORT_AI=off`
  disables it). Behaviour per case:
  - complete schema.org recipe, or one missing only optional fields (times, servings, photo) →
    regular import, no AI;
  - no schema.org markup, invalid JSON-LD, or a recipe without ingredients or without steps →
    AI reads the page; values the site publishes as JSON-LD/microdata win and the AI only fills
    the gaps, while a draft guessed by the markup heuristics is replaced by the AI's;
  - HTTP 401/402/403/451 → `access_denied`; network errors, other HTTP errors and our own bugs
    never reach the AI;
  - the AI finds no recipe → `no_recipe_found` (422), even when the markup heuristics guessed a
    partial draft (a partial draft from published JSON-LD/microdata is still returned); provider
    down/quota/timeout →
    the incomplete structured draft if there is one, otherwise `ai_unavailable` (503);
  - an empty JavaScript app shell → `client_rendered` (422), no AI call (browser rendering is
    not implemented yet);
  - **"Import again with AI"** — when the regular import looks wrong, the dialog lets the user
    re-run it with `forceAi: true` (offered only when AI is configured: `meta.aiAvailable`).
    The AI runs even on a complete schema.org recipe, reads the page fresh (it is not given the
    rejected draft) and its draft replaces the regular one, keeping the structured photo if it
    has none. If the AI fails, or is not configured (`ai_unavailable`, 503), the error is
    returned and the dialog keeps the regular draft.
  The page is reduced with Mozilla Readability (jsdom, scripts never run) to readable text
  (max 20,000 characters) plus any malformed recipe JSON-LD; raw HTML is never sent. The
  model uses strict structured output, is told to treat the page as untrusted data and never
  invent values, and the answer is validated and parsed by the same ingredient parser as
  structured data. The photo always comes from the page's `og:image`. Requests are sent with
  `store: false`. The response carries `meta: { method, aiUsed, aiAvailable }` and the dialog warns the
  user to check AI-read drafts carefully.
- **AI provider seam** — `RecipeAiProvider` (`backend/src/recipeAi/provider.ts`) accepts either
  web-page text or cookbook photos (`source: 'photo'`, base64 images). Switching vendors means
  another implementation of the interface.
- **Recipe from a photo (AI)** — "Recipe from a photo" in the recipes ⋮ menu
  (`frontend/src/components/ImportFromPhotoDialog.tsx`, `frontend/src/lib/recipePhoto.ts`,
  proxy `frontend/src/app/api/recipes/from-photo/route.ts`, backend
  `backend/src/recipeImport/photoImport.ts` and `POST /api/recipes/from-photo` in
  `backend/src/routes/recipes.ts`). The user takes or chooses one photo of a printed recipe
  (e.g. a cookbook page); the browser shrinks it to ≤2048 px and re-encodes it as JPEG when
  needed (HEIC → JPEG where the browser can decode it), then sends the raw bytes (JPEG, PNG,
  WebP or GIF, max 10 MB). The AI reads it with the same structured schema and ingredient
  parser as the link import and the draft opens on the add page for review - nothing is saved
  before that. The photo itself is not stored nor used as the recipe picture, and the request is
  sent with `store: false`. Errors: `ai_not_entitled` (403), `unsupported_type` (415), `empty`
  (400), too large (413), `rate_limited` (429, 5 photos per minute per user), `no_recipe_found`
  (422) and `ai_unavailable` (503, also when `OPENAI_API_KEY` is not set). Logged as
  `recipe_photo_import.succeeded` (photo type and size, provider, model, token usage, duration,
  draft quality), `recipe_photo_import.failed` (code, reason, provider error) and
  `recipe_photo_import.rate_limited`.

## AI features & entitlements

AI features are flagged so they can later be sold as a subscription/payment add-on.

- **Registry** — `AI_FEATURES` in `backend/src/aiFeatures.ts` lists every feature that calls an
  AI model: `url_import_fallback` (AI reads pages without usable recipe data),
  `url_import_retry` ("Import again with AI"), `photo_import` (recipe from a photo),
  `image_search` (find an existing photo for a recipe without one), `calorie_estimate`
  (count a recipe's calories per serving) and `youtube_import` (read a recipe from a YouTube
  video description). Each costs `AI_CREDIT_COST` credits (1 for now), shown to the user before
  the YouTube AI step. New AI
  code must add an entry there (and to `AI_FEATURE_IDS` in `frontend/src/lib/aiFeatures.ts`).
- **Entitlement gate** — `canUseAiFeature(userId, feature)` is checked before the model is
  called; the policy currently allows every signed-in user and is the single place to plug in
  subscriptions (`setAiEntitlementPolicy`). A user without the entitlement silently gets the
  regular import: no AI fallback, `forceAi` is ignored and `meta.aiAvailable` is `false`, so the
  dialog hides the retry button. The photo import has no non-AI path, so it answers 403
  `ai_not_entitled` and its menu item is hidden.
- **`GET /api/ai-features`** (`backend/src/routes/aiFeatures.ts`, proxied by
  `frontend/src/app/api/ai-features/route.ts`) returns per feature whether the user can use it
  now (AI configured **and** entitled). The `useAiFeatures` hook (`frontend/src/lib/aiFeatures.ts`)
  reads it; everything counts as unavailable until it loads or when offline.
- **AI badge** — `AiBadge` (`frontend/src/components/AiBadge.tsx`) marks AI actions: "Import
  again with AI" in the import dialog, "Import from a link" in the recipes menu (when the
  AI fallback is available), "Recipe from a photo" (menu item and dialog title) and "Find
  photos" in the add-photo dialog, and the "Count with AI" calorie buttons (recipe form, recipe list and planner).

## Offline support (PWA)

- **Installable PWA** with service worker and runtime caching (`frontend/next.config.js`,
  `frontend/public/manifest.json`). The manifest lists 192px and 512px `any` icons plus a
  512px `maskable` one, and `frontend/src/app/layout.tsx` adds an Apple touch icon; the icon
  files live in `frontend/public/` (`frontend/test/app/manifest.test.ts` checks they exist).
  next-pwa's auto-registration only reaches the Pages Router
  entry, so `registerServiceWorker()` in `frontend/src/lib/offlinePages.ts` registers
  `/sw.js` (production builds only), and `app-build-manifest.json` is excluded from the precache
  because Next.js never serves it (one failed precache request fails the whole install). Recipe and meal-plan API calls are `NetworkOnly` in
  the service worker: their offline copy lives in the per-user on-device database instead.
- **Offline page reloads** — page HTML is cached `NetworkFirst` in its own `pages` cache (up to
  500 pages, 30 days). In-app navigation only fetches RSC payloads, so `OfflinePageCache`
  (`frontend/src/lib/offlinePages.ts`) also fetches each newly visited page once per session
  with an `X-Offline-Page` header that the service worker caches too. It also stores the detail
  page of every synced recipe on the device (up to 400, skipping ones already cached), so a
  recipe opened offline for the first time still loads from the device's data. Pages stored by
  an older build are dropped once per build (`NEXT_PUBLIC_BUILD_STAMP`), since they point at
  JavaScript the new service worker no longer keeps. Other pages never visited online still
  need a connection.
- **Cached session** so losing connection does not bounce you to the login page. Pages redirect
  only through `useSignInRequired()` (`frontend/src/lib/useLocalUser.ts`): never while the
  browser is offline (the root page opens `/recipes` instead), and not while
  `SessionRevalidator` (`frontend/src/lib/sessionRevalidation.tsx`) re-checks a session that
  next-auth lost to a failed offline refetch once the connection returns.
- **Local-first recipes** — the recipe list, recipe details and the meal
  planner are read from an on-device IndexedDB database first (shown instantly) and then
  refreshed from the server (`frontend/src/lib/localDb.ts`, via `idb`). There is one database
  per user (`recipe-book.<userId>`), so accounts sharing a device never see each other's
  recipes; when signed out and offline, the last signed-in user's data is used
  (`frontend/src/lib/useLocalUser.ts`).
- **Offline recipe edits** — creating, editing and deleting recipes (including bulk delete)
  works without a connection. The change is applied on the device at once and queued in an
  outbox (one entry per recipe), then replayed by `frontend/src/lib/recipeSync.ts` when the app
  is back online (`frontend/src/components/RecipeSync.tsx`). Recipes created offline get a
  temporary `local-…` id that is swapped for the server id after syncing (open pages follow the
  new id). Conflicts are **last write wins**: a server copy whose `updatedAt` is newer than the
  offline change is kept and the offline change dropped. Changes the server rejects for good
  (4xx) are dropped; network, 401 and 5xx failures keep the queue for the next attempt.
  Meal-planner changes, sharing, photo upload and imports still need a connection.
- **Offline shopping-list copy** kept in `localStorage` (`frontend/src/lib/offlineStore.ts`); the
  old recipe/planned/planner `localStorage` caches are removed on start-up.
- **Offline shopping-list edits** — additions, toggles and removals are applied locally and
  queued, then replayed in order once you are back online, with ids created offline translated
  to the real server ids (`frontend/src/lib/groceryOffline.ts`).
- **Offline indicator** showing connection state and how many changes are still waiting to sync
  (`frontend/src/components/OfflineIndicator.tsx`).
- **Defensive storage** — private mode, full quota or corrupted JSON degrade to "no offline
  copy" instead of breaking a page.

## Interface

- **Polish and English** throughout, with correct plural forms via `Intl.PluralRules`; the
  language is auto-detected from the browser and remembered in `localStorage`
  (`frontend/src/i18n/`).
- **Light and dark theme** built on `next-themes` — follows the system preference by default and
  remembers your manual choice. The design follows the Google Stitch "Cookbook" project: a warm
  "Culinary Nocturne" dark palette and a "Daylight Gourmet" light palette with paprika, herb and
  amber accents. The whole app uses a single typeface, Plus Jakarta Sans, for headings, body text,
  inputs and buttons alike (the PDF download embeds Noto Sans for Polish characters)
  (`frontend/src/theme/tokens.ts`, `frontend/src/theme/theme.ts`, `frontend/src/app/layout.tsx`).
- **App navigation** — a sticky, frosted header with tabs for Recipes, Planner,
  Shopping list and Settings on desktop, and a bottom tab bar on phones
  (`frontend/src/components/AppHeader.tsx`).
- **Settings page** at `/settings` — choose light, dark or system theme, switch the language,
  turn calorie tracking on or off and set the daily limit, see your account and sign out, and open the Features page (`frontend/src/app/settings/page.tsx`).
  The login and share pages keep compact language and theme toggles in their header.
- **Material UI** components with responsive layouts, loading spinners, inline error alerts and
  accessible labels on icon buttons.
- **In-app Features page** at `/features` describing everything the app can do, in both
  languages, reachable from the user menu, the Settings page and the login screen
  (`frontend/src/app/features/`).

## API

All backend routes require the proxy headers and operate on the current user only.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Service and database status |
| GET | `/api/recipes` | List the user's recipes |
| GET | `/api/recipes/:id` | Fetch one recipe |
| POST | `/api/recipes` | Create a recipe (besides the content: optional per-step `timers`, the owner's `rating` 1–5 and `notes`) |
| PUT | `/api/recipes/:id` | Update a recipe |
| DELETE | `/api/recipes/:id` | Delete a recipe |
| POST | `/api/recipes/import` | Bulk import (max 500, transactional) |
| POST | `/api/recipes/bulk-delete` | Delete several recipes `{ ids }` (max 500, transactional) |
| POST | `/api/recipes/from-url` | Build a recipe draft from a website link (AI fallback when configured; body `{ url, forceAi? }` - `forceAi` re-reads the page with AI; response `meta: { method, aiUsed, aiAvailable }`). YouTube links: body `{ url, useAi? }`; response `meta: { source: 'youtube', video, method, aiUsed, aiCredits, missing, recipePageUrl?, duplicate? }`, or `data: null` with `meta.aiConfirmationRequired` until `useAi: true` is sent; error codes `video_unavailable`, `youtube_unavailable`, `youtube_quota`, `insufficient_description`, `ai_unavailable` |
| POST | `/api/recipes/from-photo` | AI reads a recipe from a photo (raw JPEG/PNG/WebP/GIF body, max 10 MB, 5 per minute) and returns a draft; nothing is saved |
| POST | `/api/recipes/image-suggestions` | Existing photos of a dish from its source page and an AI web search (body `{ title, description?, ingredients?, sourceUrl? }`, 5 per minute); returns `candidates: [{ imageUrl, pageUrl, pageTitle?, origin }]` and `meta: { aiUsed }`; nothing is saved |
| POST | `/api/recipes/calorie-estimate` | AI calories per serving (AI feature `calorie_estimate`, 10 per minute); body `{ recipeId }` (saves the result and returns the updated `recipe`) or a draft `{ title, servings?, ingredients }` (nothing saved); returns `{ caloriesPerServing, totalCalories, servings }`; error codes `ai_not_entitled`, `missing_ingredients`, `no_estimate`, `rate_limited`, `ai_unavailable` |
| GET | `/api/user-settings` | The user's preferences `{ calorieTracking, dailyCalorieLimit }` (defaults `true` / `2000`) |
| PUT | `/api/user-settings` | Change any of `calorieTracking` (boolean) and `dailyCalorieLimit` (whole number 500–10000) |
| GET | `/api/ingredients` | Known ingredient names, optional `q` filter; `locale` (`pl`/`en`) merges in the starter ingredients for that language |
| POST | `/api/ingredients` | Remember a new ingredient name (optional `locale` for the returned list) |
| DELETE | `/api/ingredients` | Forget an ingredient name, or hide a starter one (optional `locale`) |
| GET | `/api/tags` | Known tag names, optional `q` filter; `locale` (`pl`/`en`) merges in the starter tags for that language |
| POST | `/api/tags` | Remember a new tag (optional `locale`) |
| DELETE | `/api/tags` | Forget a tag, or hide a starter one (optional `locale`) |
| GET | `/api/units` | Known ingredient units, optional `q` filter; `locale` (`pl`/`en`) merges in the starter units for that language |
| POST | `/api/units` | Remember a new unit (optional `locale`) |
| DELETE | `/api/units` | Forget a unit, or hide a starter one (optional `locale`) |
| GET | `/api/grocery` | The user's shopping list |
| POST | `/api/grocery/items` | Add items (merging duplicates) |
| PATCH | `/api/grocery/items/:id` | Check / uncheck an item |
| DELETE | `/api/grocery/items/:id` | Remove an item |
| DELETE | `/api/grocery/checked` | Clear all checked items |
| GET | `/api/meal-plans` | Meal plan entries in a `from`/`to` date range, each with its `servings` (1 by default) |
| POST | `/api/meal-plans` | Put a recipe on a day: `{ recipeId, date, time?, servings? }` (`servings` a whole number 1–50, default 1) |
| PUT | `/api/meal-plans/:id` | Move an entry to another day or time |
| DELETE | `/api/meal-plans/:id` | Remove an entry from the plan |
| POST | `/api/share` | Publish a recipe and return its link token |
| GET | `/api/share/recipe/:recipeId` | Current link token, or `null` |
| DELETE | `/api/share/recipe/:recipeId` | Stop sharing a recipe |
| GET | `/api/share/view/:token` | Read a shared recipe (no sign-in required) |
| POST | `/api/share/view/:token/import` | Save a shared recipe to your own book |
| POST | `/api/images` | Upload a recipe photo (raw image bytes) |
| GET | `/api/images/:id` | Read an uploaded photo (no sign-in required) |
| GET | `/api/ai-features` | Which AI features the user can use now (`{ url_import_fallback, url_import_retry, photo_import, image_search, calorie_estimate, youtube_import }`) |
| POST | `/api/feedback` | Send feedback about the app `{ rating: 1-5, comment?, page?, userAgent? }` |
| GET | `/api/admin/me` | Whether the current user is an admin (`{ isAdmin }`) |
| GET | `/api/admin/feedback` | Every user's feedback, newest first, with a rating summary (admins only, 403 otherwise) |
| POST | `/api/import-reports` | Report an import that went wrong `{ method: 'url'\|'photo', sourceUrl?, aiUsed?, errorCode?, draft?, comment? }` (draft or errorCode required) |
| GET | `/api/admin/import-reports` | Reported imports, newest first, with the imported draft (admins only, 403 otherwise) |

The matching Next.js proxy routes live in `frontend/src/app/api/`.

## Data & resilience

- **SQLite storage** with foreign keys enabled and tables created/migrated on startup:
  `recipes`, `ingredients`, `instructions`, `ingredient_catalog`, `tag_catalog`, `unit_catalog`, `catalog_dismissed`, `grocery_lists`,
  `grocery_items`, `recipe_shares`, `recipe_images`, `meal_plans`
  (`backend/src/database.ts`). The retired `planned_recipes` ("To cook") table is dropped on startup.
- **Graceful degradation** — if `better-sqlite3` cannot be loaded, the server still starts and
  database-backed endpoints return `503` with a clear message instead of crashing.
- **Legacy rows** without a `user_id` stay readable and deletable.
- **Input validation and normalization** on every write, with parameterized statements
  throughout.
- **Shared types** between frontend and backend (`shared/src/types`).
- **Automated tests** — Vitest unit and API tests (`backend/test/`, `frontend/test/`), run with
  `npm test` from the repository root.
- **Error monitoring** with Sentry: errors, tracing, logs and (frontend) Session Replay. The backend
  is initialised by `backend/src/instrument.ts` (loaded with `node --import`, includes
  `Sentry.pinoIntegration` so log entries become Sentry Logs); unexpected errors reach Sentry
  through `reportError`. The frontend by
  `frontend/src/instrumentation-client.ts`, `instrumentation.ts`, `sentry.{server,edge}.config.ts`,
  `app/global-error.tsx` and `withSentryConfig` in `next.config.js`. Disabled when no DSN is set.
- **Logging & error handling service** (`backend/src/logging/`) — structured JSON logs via Pino.
  `logger.ts` is the only file that knows the provider (swap it there); everything else uses the
  `Logger` interface (`logger.info/warn/error/debug`, `child`). `reportError(error, message,
  context)` logs and captures unexpected errors in one place, and `errorMiddleware` (last in
  `backend/src/app.ts`) answers malformed bodies with a JSON `400`/`413` and everything else with
  a reported `500`. Level from `LOG_LEVEL` (default `info`, silent in tests); pretty output in
  development when `pino-pretty` is installed. User ids are not logged.
