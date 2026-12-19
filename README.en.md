# City & Metro · Metro Game Community Edition

[简体中文](./README.md) · [繁體中文](./README.zh-TW.md) · **English**

**Draw your own metro through real cities.**

City & Metro is a single-player metro planning and city management game for your browser. Start with one station, connect homes, business districts, campuses, and airports, cross rivers, and build a network of your own. Cities develop over time, and residents reconsider how they travel as your network grows.

**[Original game](https://city-and-metro.pages.dev)** · [Upstream repository](https://github.com/VinsonFung/city-and-metro) · [License](./LICENSE.txt)

This is a non-commercial community edition of VinsonFung's City & Metro. Version **1.0.0** offers 24 maps.

## Community changes

Build platforms for four-, six-, or eight-car trains and choose among five station hall sizes. Plan multilevel and cross-platform transfers, build transfer passages, and add park-and-ride and feeder buses. The community edition also adds project-specific capital funding and growth around served stations. Version 0.10.0 adds a task inbox, before-and-after ridership on existing lines, distance-based task issuance, and recovery from interrupted fast-forward settlement.

Version 0.11.0 adds Chengdu, Chongqing, and Tianjin and expands Guangzhou–Foshan, Beijing, Shanghai, and other maps. Passengers can split across several routes. Players can set platform lengths per line, hold and drag to set a new platform's length and direction, and build manual transfer passages up to 800 m. Task deadlines account for when areas can be built in and when facilities open. Existing saves migrate on load.

Version 1.0.0 consolidates desktop and mobile performance and stability improvements: discrete GPU preference on Windows desktop, idle/background frame throttling, inactive map geometry and thumbnail cache eviction, and rendering/worker optimizations. Gameplay and UI updates include menu background visuals, a task to-do inbox, batch station platform-length upgrades, and fixes for Spacebar fast-forward re-triggering, train speed caps matching rolling stock limits, optional task reward scaling, Newark Airport direct-walk distance calculation, `passOnly` outside-city track crossing support, and the missing New York West Bergen shoreline cells. The repository now also includes the Android landscape APK wrapper (`android/`, with touch and tablet keyboard/mouse support), updated Windows desktop wrapper (`desktop/`), and architecture documentation (`ARCHITECTURE.md`).

## Credits

- Original author: [VinsonFung](https://github.com/VinsonFung)
- Original game website: [City & Metro](https://city-and-metro.pages.dev)
- Original repository: [VinsonFung/city-and-metro](https://github.com/VinsonFung/city-and-metro)
- Difficulty and setup reference: [NACHN/city-and-metro](https://github.com/NACHN/city-and-metro)

**Commercial use of both the original game and community editions is strictly prohibited.** This includes paid access, sales, advertising, commercial sponsorship, and other monetization. Free distribution, modification, or renaming does not create an exception. Retain the license, copyright notices, and third-party attribution, explain your changes, and do not present a community edition as an official release.

## What you can do

- **Choose a city and era.** Each city has its own geography, development stages, and goals. Free Build lets you choose a starting year and unlock construction across the map.
- **Design your network.** Build underground, surface, and elevated lines, curves, loops, branches, and multilevel interchanges. Adjust platform directions, split or merge lines, and preview or undo drafts before construction.
- **Run a city's metro.** Choose unlimited funds or balance construction, operations, fares, grants, and debt in financial challenges. Use ridership, congestion, walking coverage, and construction impact reports to plan your next move.
- **Grow with the city.** New districts, airports, campuses, and attractions open over time. Historical events affect travel and the economy; complete facility-access tasks and review stage summaries and the city chronicle. Airports outside the map show direction, distance, and demand beyond the boundary; connect a line to their boundary entrance to serve them.
- **Watch the city move.** Switch between 2D, 2.5D, and underground views, follow trains into stations, and watch street traffic, landmarks, and night scenes. Ambient sound changes with the area on screen.

- **Let metro shape the city.** Residents gradually develop a metro habit after stations open, while new homes and jobs cluster around the network. Compare congestion over time and inspect the metro-led development layer.
- **Develop and decorate stations.** Add advertising and convenience stores, shopping streets, or integrated station developments for non-fare revenue. Choose station styles, theme colours, public art, and signs.
- **Hear from passengers.** The Metro Circle shows posts, replies, and satisfaction based on your current simulation. Follow residents across months.

- **Manage trains and services.** Buy, assign and sell trains unlocked by city and era. Schedule morning peak, daytime, evening peak and night service, with separate directions on loops. Choose line speeds from 40–120 km/h and add express or short services.
- **Run the network in Metro Core.** Open the lower-right app for network, line, station, fleet and fare management, trends, maps and section load factors. Batch-change station sizes, commercial development and decoration. Trends follow line mergers and splits. Locate or automatically address persistent overload.
- **Take on contracts and commercial risk.** Financial challenges unlock tenders for new-line PPP, rail-plus-property and capacity projects. Payments depend on construction and service checks. Station commerce now pays maintenance costs and follows the economic cycle; low-traffic sites can lose money.
- **Meet compound objectives.** Tasks combine network, coverage, operations, financial or development conditions. Completing the core objective by expiry earns a partial reward. Late-opening facilities extend deadlines; closed facility subgoals are waived. Fare requirements explain what to restore. Existing tasks retain their progress.
- **Use twelve layers and four tools.** Inspect commute times, metro mode share and commercial development; measure distance and toggle line labels or task markers. Multi-select or box-select demolition and undo the batch at once.
- **Read city mechanics and reviews.** Explore historical rules, timelines and planning hints. Receive a city review when its historical era ends and export a poster.
- **Connect Shenzhen and Hong Kong.** Build operating lines to border gates, manage surcharges and passengers, save before switching to the latest same-mode progress, and view the other city’s network.
- **Replay network growth.** Watch confirmed construction and demolition by month in the network diagram. Pause, scrub the timeline, pan or zoom. History is saved with this game; older saves replay from the records they contain.

Simplified Chinese, Traditional Chinese, and English are available under **Settings → Display → Language**. Phone layouts use a more compact default size, adjustable in Settings. Touch supports dragging and pinch-to-zoom.

During map loading, the city map fills the background as the logo is drawn stroke by stroke and stations light up. A metro-style progress bar tracks city, transport, and journey preparation. The animation follows the system's reduced-motion preference.

## Screenshots

All four screenshots were recaptured from local **v2.7.0** on 2026-11-08. They retain the original subjects and order and use isolated test progress without accessing player saves.

### Choose your city

The current version has twelve maps, including London and Shenzhen, each with an introduction, city mechanics, and a timeline grouped by era. Drag the region and era filters horizontally to see more options. The updated Hong Kong map shown here extends north to the border gates and includes the islands and airport.

![v2.7 map selection: twelve maps, Hong Kong details, and historical timeline](./img/screenshot-map-selection.png)

### Tokyo: begin with the Ginza Line

Start in 1950 with the Ginza Line's 18 stations between Asakusa and Shibuya. Study the neighborhoods and existing network in the daytime 2D view.

![v2.7 Tokyo: 1950 daytime 2D map and the starting Ginza Line](./img/screenshot-tokyo-day.png)

### Guangzhou: night on the Pearl River

Buildings, water, landmarks, and metro lines in 2.5D. This is the main menu's 2012 Guangzhou demonstration scene, with the interface hidden.

![v2.7 Guangzhou: 2.5D Pearl River nightscape and demonstration network](./img/screenshot-guangzhou-night.png)

### From the network to the city economy

Economic statistics show GDP, growth, local finances, and transport efficiency. This separate Guangzhou Free Build demonstration began in 2000, built a five-station line, and advanced two years through normal settlement to 2002. Earlier chart data comes from the simulation leading up to the starting year. All figures are game simulation results.

![v2.7 economic statistics: Guangzhou after two years with a five-station demonstration line](./img/screenshot-economy-statistics.png)

## Selected cities and starting conditions

| Map | Default year | Planning features |
| --- | --- | --- |
| Qingwan | 2000 | Fictional city, 13-step tutorial (~12 minutes), unlimited funds |
| Guangzhou | 1990 | The Pearl River, old city, Tianhe, Panyu, and University Town |
| Hangzhou | 2000 | West Lake, the Qiantang River, new districts, and Xiaoshan Airport |
| Hong Kong | 1970 | Mountains, harbor, new towns, reclamation, and Chek Lap Kok Airport |
| Taipei | 1990 | A basin, three rivers, and multiple urban centers |
| Beijing | 1990 | Take over 29 stations on Line 1 and the loop Line 2; connect ring roads, Olympic venues, and the subcenter |
| Tokyo | 1950 | Take over 18 Ginza Line stations; connect subcenters and Haneda Airport |
| Shanghai | 1990 | The Huangpu River, Pudong development, the World Expo, and Disneyland |
| Wuhan | 2000 | Three towns, two rivers, East Lake, Optics Valley, and Tianhe Airport |
| Paris | 1900 | A century of change, cross-city commuting, and two major airports |
| London | 1860 | Historic districts, docklands, world wars and pre-decimal fares |
| Shenzhen | 2000 | Reclamation, westward growth, Bao’an Airport, Universiade and border gates |

City maps support financial challenges and Free Build, with currency, fares, and financial parameters appropriate to each city and era.

## Running and saving

Download this repository and open `index.html` in desktop Chrome, Edge, or Firefox. You can also run `node scripts/serve-community.mjs` from the repository and open the local address printed in the terminal.

Progress and settings are stored in your current browser; no account is needed. Autosaves, manual saves, save renaming, and JSON import/export are supported. Export a backup before changing computers, browsers, or website addresses. Unconfirmed construction drafts are not saved.

Supported older saves retain a raw backup before upgrading, preserving existing networks, fares, funds, debt, and past accounts. If loading fails, the save list offers an export of the original data.

## Common controls

Change bindings under **Settings → Controls**; in-game hints update with them.

| Action | Default controls |
| --- | --- |
| Pan / zoom | Left-drag, WASD / arrow keys; mouse wheel, `+` / `−` |
| Tools | `V` Select · `B` Build Station · `L` Draw Line · `E` Edit · `X` / `Delete` Demolish · `O` Measure |
| Draw a line | Click points; `Shift` + click adds a bend; right-click / `Enter` finishes |
| Batch demolition | In the demolition tool, `Ctrl` + click to select, `Shift` + drag to box-select; `Enter` / `Delete` executes |
| Draft | `Ctrl+Z` Undo · `Ctrl+Y` Redo · `Ctrl+Enter` Confirm Build |
| Time | `Space` Pause / Resume; `1` / `2` / `3` / `4` select speed; `.` advances one month |
| Views | `T` 2D / 2.5D · `U` Underground · `K` Network Map · `F` Full Map |
| Layers / immersion | `C` / `Shift+C` switches analysis layers · `H` hides / shows the interface |
| Shortcuts | `/` Search · `J` Tasks · `G` Statistics · `Ctrl+S` Save · `F10` Settings |
| Help / menu | `F1` Help; `Esc` pauses and opens the menu, or cancels / goes back in dialogs |

## Copyright and license

**Copyright © 2026 VinsonFung. All rights reserved. Commercial use is strictly prohibited.**

Non-commercial study, research, play, modification, and sharing are subject to [LICENSE.txt](./LICENSE.txt). Third-party code, data, and assets retain their own licenses. OpenStreetMap geographic data is provided under ODbL 1.0; see the [third-party notices](./THIRD_PARTY_NOTICES.txt).
