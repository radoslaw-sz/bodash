# DevPortal — wizja projektu

## Opis (oryginalny brief)

Projekt ma na celu stworzenie dashboardu, który będzie w pełni konfigurowalny za pomocą AI. Chodzi o to, żeby dostarczyć klocki i architekturę, która pozwoli komunikować się np. Claude Code z Portalem. W Claude Code możesz wpisać „narysuj mi połączenie tasków z JIRA z commitami”, a Portal powinien pozwolić na wizualizację tego.

Na początku Portal ma zeskanować istniejące repozytorium, sprawdzić jakie ma połączenia, gdzie jest aplikacja lub aplikacje deployowane i sam ma zasugerować integracje (np. AWS, Vercel itd.). Następnie Portal ma poprosić o klucze oraz od razu zaproponować widoki.

Sam Portal ma **nie korzystać z AI**, ale być **bramą dla AI** (w stylu MCP), z którą np. Claude Code rozmawia. To oznacza, że wszystkie operacje „inteligentne” (np. skanowanie repo) mają być promptami dla Claude Code.

## Zasady architektury

1. **Portal bez AI.** Portal przechowuje konfigurację, pobiera dane przez connectory i renderuje widoki. Nigdy nie wywołuje modelu.
2. **Prompty zamiast logiki AI.** Portal serwuje prompty (np. `scan-repo`, `suggest-views`) przez MCP. Claude Code je wykonuje lokalnie i odsyła wynik w ustalonym formacie (JSON walidowany schematem zod).
3. **Deklaratywne widoki.** Widok = `ViewSpec` (JSON): lista widgetów, każdy wskazuje klocek (`block`), źródło danych (`connector` + `resource` + `params`) i propsy. AI tworzy/edytuje widoki wyłącznie przez ten format.
4. **Sekrety nie przechodzą przez AI.** MCP zwraca link do formularza w Portalu; klucze wpisuje człowiek.
5. **Warstwy:**
   - `packages/core` — typy, schematy (ViewSpec, ScanResult, encje), rejestry connectorów i klocków, store, prompty. Bez React/Next.
   - `packages/connectors/*` — pluginy (GitHub, Vercel, później JIRA, AWS…). Każdy: manifest (credentials, detect, resources) + `fetch` + mocki.
   - `packages/ui-blocks` — klocki UI (lista deploymentów, pipeline'y, commity, PR-y, statystyki…), każdy z manifestem opisującym jakie encje przyjmuje.
   - `packages/ui` — prymitywy shadcn/ui.
   - `apps/portal` — Next.js: UI + HTTP API (gateway).
   - `apps/mcp` — serwer MCP (stdio), cienki klient do API Portalu.

## Flow onboardingu

1. Discovery: agent pobiera `scan-repo` (prompt + JSON Schema `ScanResult`), skanuje repo lokalnie (read-only) i odsyła JSON. Kanały: plugin Claude Code (skill `devportal-scan` + MCP, działa w każdym repo), samo MCP (Claude Code / Cursor), headless CLI `devportal scan <dir>` (`claude -p --json-schema`). Skany są per repo (`repo.id`), Portal łączy je w „discovery”.
2. Portal waliduje wynik deterministycznie (schemat, wykrywanie sekretów) i pokazuje integracje: `connected` / `available` (connector istnieje) / `proposed` (connectora nie ma — agent dołączył spec: credentials, resources → encje, docs). Proposal zamienia się w kod promptem `build-connector` uruchomionym w repo devportal.
3. Użytkownik podaje klucze w formularzu Portalu.
4. Claude Code: `get_prompt("suggest-views")` + `list_catalog()` → `create_view(...)`.

## Przyszłość

- Encje mają `refs` (np. klucze JIRA w commit message) — podstawa pod widoki „połączeń” (JIRA ↔ commity ↔ deploymenty).
- Realne API connectorów (teraz mocki).
