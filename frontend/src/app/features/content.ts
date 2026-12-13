import type { Locale } from '../../i18n/translations';

/**
 * User-facing description of everything the app can do, shown on /features.
 *
 * Keep this in sync with features.md whenever a feature is added, changed or
 * removed — and always update both locales.
 */
export type FeatureSection = {
  id: string;
  title: string;
  summary: string;
  items: string[];
};

const en: FeatureSection[] = [
  {
    id: 'recipes',
    title: 'Your recipes',
    summary: 'Everything you cook, in one place.',
    items: [
      'Add recipes with a title, description, prep and cook time, servings, ingredients, step-by-step instructions and tags.',
      'New ingredients appear at the top of the list with the cursor already in the name field, and new steps get the cursor too, so you can start typing straight away.',
      'Edit any recipe later, or delete it with a confirmation step so nothing disappears by accident.',
      'Tidy up quickly: tap “Select” on your recipe list, tick several recipes (or all that match your search) and delete them in one go.',
      'Browse your recipes as cards of one size — photos up front, with the time, servings and tags at a glance. Hover a shortened description to read it in full.',
      'Ingredients and tags always start with a capital letter, so your recipes and shopping list look tidy however you typed them.',
      'Long collections are split into pages. Choose 12, 24, 48 or 96 recipes per page under the list — the app remembers your choice on this device.',
      'After opening or editing a recipe, going back to the list brings you to the same page and spot, with your search and tag filter still in place.',
      'Open a recipe to see a large photo, time tiles, the ingredient list and numbered steps. Empty sections are simply hidden.',
      'Suggest what to serve with a dish: link other recipes from your collection or any web page in the “Serve with” section, and open them straight from the recipe page.',
      'Use the serving controls to scale ingredient quantities for recipes with a saved serving count.',
      'While cooking, tick off ingredients as you get them ready and mark each step as done.',
      'Send the ingredients to your shopping list or plan the meal with one tap from the recipe page.',
    ],
  },
  {
    id: 'search',
    title: 'Search',
    summary: 'Find a recipe in seconds.',
    items: [
      'Search by title, description, ingredient or tag.',
      'Type several words to narrow the results — every word has to match.',
      'See how many recipes matched and clear the search with one click.',
      'Click a tag on a recipe card to see only recipes with that tag. Click it again, or remove the tag chip under the search box, to show all recipes again.',
    ],
  },
  {
    id: 'ingredients',
    title: 'Ingredient, unit & tag suggestions',
    summary: 'The app learns the ingredients, units and tags you use.',
    items: [
      'Every ingredient you save is remembered and suggested the next time you type.',
      'Pick an ingredient from the list or simply type a new one — new names are added automatically.',
      'Spelling and capitalisation differences are merged, so each ingredient appears only once.',
      'Units are suggested too — in the recipe form and on the shopping list — and any new unit you type is remembered.',
      'Tags work the same way: pick one of your previous tags or type a new one.',
      'Remove a suggestion you no longer need.',
    ],
  },
  {
    id: 'video',
    title: 'Video',
    summary: 'Cook along with a video.',
    items: [
      'Add an optional YouTube link to a recipe.',
      'The link is checked as you type and previewed in the form.',
      'The video plays directly inside the recipe.',
    ],
  },
  {
    id: 'photos',
    title: 'Photos',
    summary: 'Recognise a recipe at a glance.',
    items: [
      'Give a recipe a photo by pasting a link or uploading one from your device.',
      'Paste a copied picture with Ctrl+V, or drop an image file onto the photo area.',
      'Thumbnails appear in your recipe list, in the meal planner and on shared links.',
      'Recipes without a photo get a neutral placeholder of the same size, so all cards line up.',
      'No photo but a YouTube link? The video\'s thumbnail is shown instead, until you add a photo of your own.',
      'Recipes imported from a website arrive with the original photo already attached.',
      'Recipe without a photo? Tap "Add photo" on its card or page: let AI find existing photos of the dish on the web, paste a link to any image, or upload your own. Nothing is generated — the photo you pick stays a link to the original.',
    ],
  },
  {
    id: 'grocery',
    title: 'Shopping list',
    summary: 'From recipe to shop without retyping anything.',
    items: [
      'Send ingredients from a recipe straight to your list and pick only what you still need to buy.',
      'Add your own items by hand, with the same ingredient suggestions — the cursor jumps back to the name field, so you can add one item after another.',
      'The same ingredient in the same unit is merged into one line with the amounts added up.',
      'Tick items off, mark or unmark everything at once, remove single items or clear everything you already bought.',
      'Items you still need stay at the top of the list, and what you already bought moves to a separate "Bought" section.',
    ],
  },
  {
    id: 'planner',
    title: 'Meal planner',
    summary: 'Decide what you cook on which day.',
    items: [
      'A week at a glance, Monday to Sunday, with today highlighted.',
      'Jump to any day from the strip of day chips at the top — a dot shows which days already have meals.',
      'Put any recipe on a day, with an optional time, from the planner or from a recipe row.',
      'Remove a meal or jump straight to the recipe from the plan.',
      'Browse previous and next weeks, and come back to this week with one click.',
      'Add any planned meal to Google Calendar — the event opens pre-filled with the time and a link back to the recipe, and no calendar permissions are needed.',
      'Weeks you have opened are saved on your device and stay readable offline.',
    ],
  },
  {
    id: 'sharing',
    title: 'Sharing',
    summary: 'Send a recipe to someone, on your terms.',
    items: [
      'Create a private link for a recipe. Only people who have the link can open it.',
      'Anyone with the link can read the recipe without signing in.',
      'Signed-in visitors can save a copy to their own recipe book with one click.',
      'Stop sharing at any time — every link you handed out stops working.',
    ],
  },
  {
    id: 'backup',
    title: 'Import and export',
    summary: 'Your recipes stay yours.',
    items: [
      'Export all recipes to a single JSON file with a date in its name.',
      'Download a recipe as a PDF from its ⋮ menu — a clean, text-only file with the times, servings, ingredients, steps and source.',
      'Print a recipe from its ⋮ menu — only the text is printed, without photos, video or buttons.',
      'Import an exported file into any account — up to 500 recipes at a time.',
      'Invalid files are reported, recipes without a title are skipped, and you are told exactly how many were imported.',
      'Import a recipe from a website: paste the link and the app reads the recipe from the page.',
      'Share a recipe page straight to the app: once the app is installed (Android, or Chrome/Edge on a computer), pick "My Recipe Book" in your browser\'s Share menu and the import starts by itself — no copying links. Not available on iPhone/iPad.',
      'Works with the standard recipe format used by most cooking sites (schema.org), including step sections, cooking times, photos, YouTube videos, categories and keywords.',
      'Quantities and units are recognised in Polish and English, including fractions and ranges.',
      'Pages without proper recipe data, or with ingredients or steps missing, can be read by AI — you are clearly told when AI was used, so you can check the draft.',
      'Not happy with an imported recipe? Choose "Import again with AI" and AI reads the page once more — if that fails, your first result is kept.',
      'Recipe from a photo: snap a recipe in a cookbook or on paper (or pick a photo from your gallery) and AI turns it into a recipe for you to check before saving. The photo itself is not kept.',
      'Actions that use AI are marked with an "AI" badge, so you always know when AI is involved.',
      'Websites that block the importer are reported as such, instead of a vague error.',
      'The imported recipe opens as a draft in the recipe form, so you can correct anything before saving it.',
      'The original address is saved with the recipe and shown as a source link.',
    ],
  },
  {
    id: 'offline',
    title: 'Works offline',
    summary: 'Useful even in a shop with no signal.',
    items: [
      'Install the app on your phone or desktop like a native app.',
      'Every page you have opened while online — and every recipe on your device — also opens offline, even after reloading or restarting the app.',
      'Recipes and the meal plan open instantly from your device and then refresh from the server — and stay available without a connection.',
      'Add, edit and delete recipes offline: changes are saved on the device and synced automatically once you are back online. If the same recipe was changed elsewhere in the meantime, the most recent change wins.',
      'Each account has its own data on the device, so people sharing a phone never see each other’s recipes.',
      'Shopping list changes made offline are saved on the device and synced automatically once you are back online.',
      'An indicator shows when you are offline and how many changes are waiting to sync.',
      'You stay signed in while offline, and the app picks your session back up when the connection returns.',
    ],
  },
  {
    id: 'interface',
    title: 'Interface',
    summary: 'Comfortable on every device.',
    items: [
      'Full Polish and English translations, including correct plural forms.',
      'The language is detected from your browser and your choice is remembered.',
      'Light and dark theme that follows your system setting and remembers what you pick — a warm, kitchen-inspired look in both.',
      'Change the theme and language on the Settings page, where you also see your account and can sign out.',
      'Move between recipes, the planner, the shopping list and settings with the tabs at the top, or the bottom bar on your phone.',
      'Responsive layout for phone, tablet and desktop.',
    ],
  },
  {
    id: 'privacy',
    title: 'Account and privacy',
    summary: 'Only you see your recipes.',
    items: [
      'Sign in with your Google account.',
      'Recipes, the meal plan, the shopping list and ingredient suggestions are tied to your account.',
      'Pages you are not signed in for redirect to the login screen and bring you back afterwards.',
    ],
  },
  {
    id: 'feedback',
    title: 'Feedback',
    summary: 'Tell us what you think.',
    items: [
      'Rate the app with 1 to 5 stars and write what could be better or what went wrong — from your account menu or the Settings page.',
      'Found a bug? Describe what you did and what happened; the page you were on is sent along to help us find it.',
      'Imported recipe came out wrong, or the import failed? Tap “Report an import problem” and optionally say what went wrong — the imported recipe and its address are sent automatically so we can fix the import.',
    ],
  },
];

const pl: FeatureSection[] = [
  {
    id: 'recipes',
    title: 'Twoje przepisy',
    summary: 'Wszystko, co gotujesz, w jednym miejscu.',
    items: [
      'Dodawaj przepisy z tytułem, opisem, czasem przygotowania i gotowania, liczbą porcji, składnikami, krokami oraz tagami.',
      'Nowy składnik pojawia się na górze listy z kursorem w polu nazwy, a nowy krok też od razu dostaje kursor, więc możesz od razu pisać.',
      'Edytuj przepis w dowolnej chwili lub usuń go — z potwierdzeniem, żeby nic nie zniknęło przez przypadek.',
      'Szybkie porządki: kliknij „Zaznacz” na liście przepisów, zaznacz kilka przepisów (lub wszystkie pasujące do wyszukiwania) i usuń je za jednym razem.',
      'Przeglądaj przepisy jako karty jednego rozmiaru — ze zdjęciem na pierwszym planie oraz czasem, porcjami i tagami na pierwszy rzut oka. Najedź na skrócony opis, aby przeczytać go w całości.',
      'Składniki i tagi zawsze zaczynają się wielką literą, więc przepisy i lista zakupów wyglądają schludnie, niezależnie od tego, jak je wpisano.',
      'Duże kolekcje są podzielone na strony. Pod listą wybierz 12, 24, 48 lub 96 przepisów na stronie — aplikacja zapamięta wybór na tym urządzeniu.',
      'Po otwarciu lub edycji przepisu powrót do listy przenosi Cię na tę samą stronę i w to samo miejsce, z zachowanym wyszukiwaniem i filtrem tagu.',
      'Otwórz przepis, aby zobaczyć duże zdjęcie, kafelki z czasem, listę składników i ponumerowane kroki. Puste sekcje są po prostu ukrywane.',
      'Podpowiedz, co podać do dania: w sekcji „Podawaj z” dodaj linki do innych przepisów ze swojej kolekcji lub dowolnych stron internetowych i otwieraj je prosto ze strony przepisu.',
      'Zmieniaj liczbę porcji, aby przeliczyć ilości składników w przepisach z podaną liczbą porcji.',
      'Podczas gotowania odhaczaj przygotowane składniki i oznaczaj kolejne kroki jako wykonane.',
      'Jednym dotknięciem na stronie przepisu wyślij składniki na listę zakupów albo zaplanuj posiłek.',
    ],
  },
  {
    id: 'search',
    title: 'Wyszukiwanie',
    summary: 'Znajdź przepis w kilka sekund.',
    items: [
      'Szukaj po tytule, opisie, składniku lub tagu.',
      'Wpisz kilka słów, aby zawęzić wyniki — każde słowo musi pasować.',
      'Zobacz, ile przepisów pasuje, i wyczyść wyszukiwanie jednym kliknięciem.',
      'Kliknij tag na karcie przepisu, aby zobaczyć tylko przepisy z tym tagiem. Kliknij go ponownie lub usuń znacznik tagu pod polem wyszukiwania, aby znów zobaczyć wszystkie przepisy.',
    ],
  },
  {
    id: 'ingredients',
    title: 'Podpowiedzi składników, jednostek i tagów',
    summary: 'Aplikacja zapamiętuje składniki, jednostki i tagi, których używasz.',
    items: [
      'Każdy zapisany składnik jest zapamiętywany i podpowiadany przy kolejnym wpisywaniu.',
      'Wybierz składnik z listy albo wpisz nowy — nowe nazwy dodają się automatycznie.',
      'Różnice w pisowni i wielkości liter są scalane, więc każdy składnik pojawia się tylko raz.',
      'Jednostki również są podpowiadane — w formularzu przepisu i na liście zakupów — a każda nowo wpisana jednostka jest zapamiętywana.',
      'Tagi działają tak samo: wybierz jeden z wcześniej użytych albo wpisz nowy.',
      'Usuń podpowiedź, której już nie potrzebujesz.',
    ],
  },
  {
    id: 'video',
    title: 'Wideo',
    summary: 'Gotuj razem z filmem.',
    items: [
      'Dodaj opcjonalny link do YouTube w przepisie.',
      'Link jest sprawdzany podczas wpisywania i pokazywany w podglądzie formularza.',
      'Film odtwarza się bezpośrednio w przepisie.',
    ],
  },
  {
    id: 'photos',
    title: 'Zdjęcia',
    summary: 'Rozpoznaj przepis na pierwszy rzut oka.',
    items: [
      'Dodaj zdjęcie przepisu, wklejając link albo wgrywając plik z urządzenia.',
      'Wklej skopiowany obrazek skrótem Ctrl+V albo przeciągnij plik na obszar zdjęcia.',
      'Miniatury widać na liście przepisów, w planie posiłków i w udostępnionych linkach.',
      'Przepisy bez zdjęcia dostają neutralny obrazek zastępczy tej samej wielkości, więc wszystkie karty są równe.',
      'Brak zdjęcia, ale jest link do YouTube? Zamiast niego pokazujemy miniaturę filmu, dopóki nie dodasz własnego zdjęcia.',
      'Przepisy zaimportowane ze strony mają od razu dołączone oryginalne zdjęcie.',
      'Przepis bez zdjęcia? Kliknij „Dodaj zdjęcie” na jego karcie lub stronie: AI znajdzie w sieci istniejące zdjęcia potrawy, możesz też wkleić link do dowolnego obrazka albo wgrać własne. Nic nie jest generowane — wybrane zdjęcie pozostaje linkiem do oryginału.',
    ],
  },
  {
    id: 'grocery',
    title: 'Lista zakupów',
    summary: 'Z przepisu do sklepu bez przepisywania.',
    items: [
      'Przenieś składniki z przepisu prosto na listę i wybierz tylko to, co musisz kupić.',
      'Dodawaj własne pozycje ręcznie, z tymi samymi podpowiedziami składników — kursor wraca do pola nazwy, więc możesz dodawać produkty jeden po drugim.',
      'Ten sam składnik w tej samej jednostce jest łączony w jedną pozycję z zsumowaną ilością.',
      'Odhaczaj pozycje, zaznaczaj lub odznaczaj wszystkie naraz, usuwaj pojedyncze wpisy albo wyczyść to, co już kupione.',
      'Rzeczy do kupienia zostają na górze listy, a to, co już kupione, trafia do osobnej sekcji „Kupione”.',
    ],
  },
  {
    id: 'planner',
    title: 'Plan posiłków',
    summary: 'Zdecyduj, co gotujesz którego dnia.',
    items: [
      'Cały tydzień na jednym ekranie, od poniedziałku do niedzieli, z wyróżnionym dzisiejszym dniem.',
      'Przeskocz do wybranego dnia z paska dni u góry — kropka pokazuje, które dni mają już posiłki.',
      'Dodaj dowolny przepis do wybranego dnia, opcjonalnie z godziną — z planu albo prosto z listy przepisów.',
      'Usuń posiłek albo przejdź z planu wprost do przepisu.',
      'Przeglądaj poprzednie i kolejne tygodnie, a jednym kliknięciem wróć do bieżącego.',
      'Dodaj zaplanowany posiłek do Kalendarza Google — wydarzenie otwiera się z gotową godziną i linkiem do przepisu, bez przyznawania dostępu do kalendarza.',
      'Otwierane tygodnie zapisują się na urządzeniu i pozostają dostępne offline.',
    ],
  },
  {
    id: 'sharing',
    title: 'Udostępnianie',
    summary: 'Wyślij komuś przepis na swoich zasadach.',
    items: [
      'Utwórz prywatny link do przepisu. Otworzy go tylko osoba, która ma ten link.',
      'Każdy, kto ma link, może przeczytać przepis bez logowania.',
      'Zalogowany odbiorca może jednym kliknięciem zapisać kopię w swojej książce kucharskiej.',
      'W każdej chwili możesz zatrzymać udostępnianie — wszystkie rozesłane linki przestaną działać.',
    ],
  },
  {
    id: 'backup',
    title: 'Import i eksport',
    summary: 'Twoje przepisy należą do Ciebie.',
    items: [
      'Wyeksportuj wszystkie przepisy do jednego pliku JSON z datą w nazwie.',
      'Pobierz przepis jako PDF z menu ⋮ — czysty plik z samym tekstem: czasy, porcje, składniki, kroki i źródło.',
      'Wydrukuj przepis z menu ⋮ — drukowany jest tylko tekst, bez zdjęć, filmu i przycisków.',
      'Zaimportuj wyeksportowany plik na dowolne konto — do 500 przepisów naraz.',
      'Niepoprawne pliki są zgłaszane, przepisy bez tytułu pomijane, a na koniec widzisz dokładne podsumowanie.',
      'Zaimportuj przepis ze strony internetowej: wklej link, a aplikacja odczyta przepis ze strony.',
      'Udostępnij stronę z przepisem prosto do aplikacji: po zainstalowaniu aplikacji (Android albo Chrome/Edge na komputerze) wybierz „My Recipe Book” w menu Udostępnij przeglądarki, a import uruchomi się sam — bez kopiowania linków. Niedostępne na iPhonie/iPadzie.',
      'Obsługiwany jest standardowy format przepisów używany przez większość serwisów kulinarnych (schema.org), łącznie z sekcjami kroków, czasami przygotowania, zdjęciami, filmami z YouTube, kategoriami i słowami kluczowymi.',
      'Ilości i jednostki rozpoznawane są po polsku i angielsku, łącznie z ułamkami i zakresami.',
      'Strony bez poprawnych danych przepisu albo bez składników lub kroków może odczytać AI — zawsze zobaczysz informację, że użyto AI, aby sprawdzić wersję roboczą.',
      'Import nie wyszedł najlepiej? Wybierz „Importuj ponownie z AI”, a AI odczyta stronę jeszcze raz — jeśli się nie uda, zostaje pierwszy wynik.',
      'Przepis ze zdjęcia: sfotografuj przepis z książki kucharskiej lub kartki (albo wybierz zdjęcie z galerii), a AI zamieni go w przepis do sprawdzenia przed zapisaniem. Samo zdjęcie nie jest przechowywane.',
      'Akcje korzystające z AI są oznaczone plakietką „AI”, więc zawsze wiesz, kiedy działa sztuczna inteligencja.',
      'Strony, które blokują importer, są wyraźnie zgłaszane zamiast ogólnego błędu.',
      'Zaimportowany przepis otwiera się jako wersja robocza w formularzu, więc możesz wszystko poprawić przed zapisaniem.',
      'Oryginalny adres zapisywany jest razem z przepisem i pokazywany jako link do źródła.',
    ],
  },
  {
    id: 'offline',
    title: 'Działa offline',
    summary: 'Przydatne nawet w sklepie bez zasięgu.',
    items: [
      'Zainstaluj aplikację na telefonie lub komputerze jak zwykłą aplikację.',
      'Każda strona otwarta wcześniej z dostępem do sieci — i każdy przepis zapisany na urządzeniu — działa też offline, nawet po odświeżeniu lub ponownym uruchomieniu aplikacji.',
      'Przepisy i plan posiłków otwierają się od razu z urządzenia, a potem odświeżają z serwera — i pozostają dostępne bez połączenia.',
      'Dodawaj, edytuj i usuwaj przepisy offline: zmiany zapisują się na urządzeniu i synchronizują automatycznie po powrocie sieci. Jeśli ten sam przepis zmieniono w międzyczasie gdzie indziej, wygrywa najnowsza zmiana.',
      'Każde konto ma na urządzeniu własne dane, więc osoby korzystające z jednego telefonu nie widzą swoich przepisów nawzajem.',
      'Zmiany na liście zakupów zrobione offline zapisują się na urządzeniu i synchronizują automatycznie po powrocie sieci.',
      'Wskaźnik pokazuje brak połączenia i liczbę zmian czekających na synchronizację.',
      'Pozostajesz zalogowany również offline, a po powrocie połączenia aplikacja sama odzyskuje Twoją sesję.',
    ],
  },
  {
    id: 'interface',
    title: 'Interfejs',
    summary: 'Wygodny na każdym urządzeniu.',
    items: [
      'Pełne tłumaczenie polskie i angielskie, razem z poprawnymi formami liczby mnogiej.',
      'Język jest wykrywany z przeglądarki, a Twój wybór zapamiętywany.',
      'Jasny i ciemny motyw zgodny z ustawieniem systemu, z zapamiętywaniem wyboru — w obu ciepły, kuchenny wygląd.',
      'Zmieniaj motyw i język na stronie Ustawień, gdzie widzisz też swoje konto i możesz się wylogować.',
      'Przechodź między przepisami, planem posiłków, listą zakupów i ustawieniami za pomocą zakładek u góry lub dolnego paska na telefonie.',
      'Układ dopasowany do telefonu, tabletu i komputera.',
    ],
  },
  {
    id: 'privacy',
    title: 'Konto i prywatność',
    summary: 'Twoje przepisy widzisz tylko Ty.',
    items: [
      'Zaloguj się kontem Google.',
      'Przepisy, plan posiłków, lista zakupów i podpowiedzi składników są przypisane do Twojego konta.',
      'Strony wymagające logowania przekierowują na ekran logowania i wracają tam, gdzie byłeś.',
    ],
  },
  {
    id: 'feedback',
    title: 'Opinie',
    summary: 'Powiedz nam, co myślisz.',
    items: [
      'Oceń aplikację od 1 do 5 gwiazdek i napisz, co można poprawić albo co poszło nie tak — z menu konta lub ze strony Ustawień.',
      'Znalazłeś błąd? Opisz, co zrobiłeś i co się stało; strona, na której byłeś, zostanie dołączona, żeby łatwiej go znaleźć.',
      'Zaimportowany przepis wyszedł źle albo import się nie udał? Kliknij „Zgłoś problem z importem” i opcjonalnie opisz, co poszło nie tak — zaimportowany przepis i jego adres zostaną wysłane automatycznie, żebyśmy mogli poprawić import.',
    ],
  },
];

export const featureSections: Record<Locale, FeatureSection[]> = { en, pl };
