# Powder Finder

A ski forecast app that ranks resorts you can reach in the time you have, using several weather models, the National Weather Service, and recent Reddit posts.

## Run it

You need Node 18 or newer. Check with `node --version`.

```
cd powder-finder
node server.js
```

Then open http://localhost:8787, type a town or click **Use my location**, pick how much time you have, and click **Rank resorts**.

If you open `index.html` directly, without the server, everything works except the Reddit posts.

### Optional keys

Put these in front of the command, for example `REDDIT_CLIENT_ID=abc REDDIT_CLIENT_SECRET=xyz node server.js`.

| Variable | What it adds |
|---|---|
| `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` | Reddit often blocks requests that don't log in. Create a free "script" app at reddit.com/prefs/apps and add its ID and secret. |
| `ANTHROPIC_API_KEY` | A two-sentence Claude summary of what people are saying about each resort. |

## Share it online

To get a link friends can open on their phones, follow **DEPLOY.md**. It covers a free Render deployment and takes about 10 minutes.

## Where the data comes from

- **Open-Meteo**, free with no key. It runs 6 models: GFS/HRRR (US), ECMWF (Europe), ICON (Germany), GEM (Canada), UKMO (UK) and JMA (Japan). The app asks for each forecast at the resort's mid-mountain elevation and uses the median as the main number. The spread between models becomes a confidence rating.
- **National Weather Service**, for US resorts only. It gives the written point forecast plus the Area Forecast Discussion, where the forecasters explain their reasoning. That discussion is often the best read on an incoming storm.
- **Measured snow**, from USDA SNOTEL through `server.js`. These are automated stations that report snow depth and the water held in the snowpack once a day. For each US resort the server picks the closest station within 25 miles, preferring one near mid-mountain elevation. New snow is the rise in depth day over day, so settling makes it read a little low. When your first ski day is today or tomorrow, measured new snow replaces the model guess for the 3 days before. A thin base (under 36″, and more so under 24″ or 12″) pulls the score down. Canada and most eastern resorts have no SNOTEL stations.
- **Passes**: each resort is tagged Ikon, Epic, Indy and/or Mountain Collective for 2026–27. Tick your passes and only those resorts get ranked. The lineups live in the `RAW` list in `index.html`; update them each spring. Tamarack's Indy status was unclear this season, and some sources still list Mission Ridge on Indy after it reportedly left.
- **Reddit**, through `server.js`. It searches r/skiing, r/snowboarding, r/Backcountry, r/icecoast and r/tahoe for posts from the past week. It then scores the mood with a word list ("blower", "face shots" count as positive; "boilerplate", "mank" count as negative).
- **Your location**, from the browser's location access or a town search. Drive time is estimated as straight-line miles × 1.3 at about 50 mph. It is not a real route.

## How the ranking works

All of this is in `analyze()` in `index.html`, so it's easy to tune.

```
snow points  = 8 + 3 × (median snow in your window) + 1.5 × (snow in the 3 days before, measured when possible)
× base depth        measured snow on the ground (thin base = rocks)
× warm penalty      highs above 34°F
× rain penalty      more than 0.1″ of rain
× wind penalty      gusts above 45 mph (wind holds)
× cold penalty      lows below −5°F
× confidence        how closely the models agree
× travel factor     drive time ÷ the most driving you'd want for that trip length
× chatter           ±8% from Reddit mood (top 6 only)
```

Drive limits by trip length: half day 1.5 h, 1 day 3 h, 2 days 6 h, 3–4 days 10 h, a week 15 h.

## Known limits

- Model snowfall uses a fixed snow-to-water ratio, so cold, light storms are usually *under*-forecast and warm ones over-forecast.
- Resort coordinates and elevations are approximate.
- Reddit search finds posts, not comments, and short names like "Alta" or "Vail" can pull in unrelated posts.

## Ideas to build next

1. **Observed snow in Canada:** BC's automated snow pillows (BC River Forecast Centre) would fill the gap SNOTEL leaves.
2. **Resort snow reports:** add each resort's official 24-hour total and how many lifts and runs are open.
3. **Avalanche danger:** avalanche.org publishes danger ratings by zone; show them, especially for backcountry or sidecountry days.
4. **Days left on your pass:** track how many limited days you've used at each Mountain Collective or bonus resort.
5. **Real drive times:** OpenRouteService or OSRM, plus pass closures (WSDOT for Stevens and Snoqualmie).
6. **Flights for week trips:** past about 10 hours, a flight beats driving.
7. **More models:** add Tomorrow.io or Weatherbit (free API keys), or the Open-Meteo ensemble API for real probability ranges.
8. **Snow quality:** use hourly temperature and freezing level to tell blower from heavy, wet snow.
9. **Ship it:** deploy to Vercel or Netlify, with `server.js`'s chatter route rewritten as a serverless function, so it works on your phone.
