# Fun Facts Daily — Official Podcast Hub (PWA Web App)

The flagship web app for **Fun Facts Daily** hosted by Kyle Wood (`https://feeds.megaphone.fm/ARML3789803370`). Designed as an installable Progressive Web App (PWA) so listeners can save a shortcut straight to their phone or tablet home screen for easy daily visits.

## What's Inside

1. **☀️ Home Page**
   - **Latest Episode** spotlight with embedded audio player — automatically stays fresh via metadata-only Megaphone RSS sync (`/api/latest-rss`, zero AI question generation!).
   - **Random Fact Generator** displaying a random factoid from the 415-episode archive (with heavier rotation for community-liked favorites!) + embedded episode player.
   - **"Go further down the rabbit hole"** with cover-art links to two related episodes and a third button for a **New Random Fact**.
2. **🌍 Global Explorer (3D Interactive Globe) + 🚀 The Final Frontier**
   - Drag-to-spin and pinch-to-zoom 3D interactive globe with **93 pinned episodes** across every continent and region filter buttons.
   - **🚀 The Final Frontier** cosmic space widget covering all **19 space exploration episodes** (The Sun, planets Mercury through Neptune, The Moon, ISS, Satellites, Apollo 13, James Webb Space Telescope, Dark Matter, and more).
3. **🎧 Playlists & Playlist Trivia Quests**
   - **❤️ My Liked Favorites** playlist automatically built from every fact, tip, and episode a listener hearts.
   - **11 Instant Category Playlists**: Food, Animals, History, Science, Space, Art, Music, Geography, Everyday Objects, People, and The Human Body.
   - **7 Offbeat & Vibe Playlists**: *Dinner Table Starters*, *Small Wonders*, *Too Cool for School* (K–12 curricula topics), *Weird Food History*, *Mind-Blowing Nature*, *Objectively Awesome* (*"The amazing origins of everyday objects."*), and *Midnight Rabbit Hole*.
   - **Instant Keyword Playlist Generator**, **Custom Playlist Builder**, **Drag-to-Reorder, Skip Checkboxes & Remove Controls**, and **Playlist Trivia Quests** with shareable **Green/Red Box Scorecards**.
4. **⚡ Trivia Challenge & 🔍 5 Clues, 1 Topic**
   - **Trivia Challenge (Curated Archive — No AI Daily Agent):** Solo Mode + **Play with Friends** live multiplayer.
   - **5 Clues, 1 Topic:** All 415 escalating deduction mysteries with 15-second audio teasers, blurred cover art clues, and universal point rewards.
5. **🎭 Two Truths and a Lie (Fact or Fiction)** & **💡 News You Can Use**
   - Interactive 3D flip cards with embedded episode players, keyword search, and **❤️ Like** & **📣 Share** buttons on every card.
6. **📬 Suggest a Topic**
   - Listener form delivering directly to `funfactsdailypod@gmail.com`.
7. **🎧 Upgraded Persistent Mini-Player, Universal Scorecard & 📊 Creator Popularity Spreadsheets**
   - Sticky bottom mini-player now includes **Playback Speed (`1×`, `1.25×`, `1.5×`, `2×`)** and **Sleep Timer (`Off`, `5m`, `15m`, `30m`, `End of Episode`)**.
   - Click **📊 Creator Stats & CSV** in the footer (or visit `?stats=1`) to view ranked episode & category popularity and download **Excel / Google Sheets `.csv` spreadsheets** to plan future episodes!
   - To aggregate likes globally across all listeners on Cloudflare Pages, paste `supabase/likes_schema.sql` into your Supabase SQL Editor once and click **Run**.

## Run Locally Right Now

Double-click **`Start Fun Facts Hub Server.command`** in Finder (or run `/usr/bin/ruby server.rb` inside `ffd-hub/`) and visit **http://localhost:8095**.

## Adding Monthly Content Batches (Zero AI Agent Needed)

All content lives in clean, human-readable JSON files inside `ffd-hub/public/data/`:
- `episodes.json` — Episodes & archive trivia questions
- `two-truths.json` — "Fact or Fiction" 3-card sets
- `news-you-can-use.json` — Practical episode tips
- `playlists.json` — Curated category & vibe playlists

## Deploy Online for $0/Month (Cloudflare Pages)

1. Push `ffd-hub/` to a GitHub repository.
2. Connect the repository in **Cloudflare Dashboard → Workers & Pages → Pages**.
3. Set **Build command:** *(blank)* and **Build output directory:** `public`.
4. Note: The first time a listener submits the Suggest a Topic form on your live domain, FormSubmit will send one quick activation email to `funfactsdailypod@gmail.com` — click Activate once and all future topic suggestions will flow straight into your Gmail inbox!
