# Put Powder Finder online (about 10 minutes, free)

You'll end up with a link like `https://powder-finder.onrender.com` that works on any phone or laptop, with no install for your friends.

## 1. Put the code on GitHub

1. Sign in at github.com (make a free account if you need one).
2. Click **+** at the top right, then **New repository**. Name it `powder-finder`. Public or private both work. Click **Create repository**.
3. On the new repo's page, click **uploading an existing file**. Drag in everything from the unzipped `powder-finder` folder: `index.html`, `server.js`, `package.json`, `render.yaml`, `README.md`, `DEPLOY.md`. Click **Commit changes**.
   - `render.yaml` must sit at the top level of the repo, not inside a folder.
   - Your computer may hide `.gitignore` because its name starts with a dot. It's fine to leave it out.

## 2. Deploy it on Render

1. Go to render.com and sign up with **GitHub**. This lets Render see your repo.
2. In the Render dashboard click **New**, then **Blueprint**.
3. Pick the `powder-finder` repo. Render reads `render.yaml` and shows one free web service.
4. It asks for three settings. All are optional:
   - `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET`: add these if you made a Reddit app. Without them, Reddit may block the chatter feature.
   - `ANTHROPIC_API_KEY`: **leave this blank for a public link** unless you're OK paying for every summary your friends load.
5. Click **Apply**. The first build takes 2–3 minutes. When it says **Live**, your link is at the top of the service page.

## 3. Share it

Open the link and tap **Share** next to the title, or just copy the address. Each person's location and pass choices stay in their own browser and aren't stored on your server.

## Things to know

- **First load can be slow.** On the free plan, the server goes to sleep after 15 minutes with no visitors. The next visitor waits about a minute while it wakes up, then it's fast again. Render's $7/month Starter plan removes the sleep.
- **Updating the app:** edit or re-upload a file on GitHub and Render redeploys automatically within a couple of minutes.
- **Adding keys later:** in Render, open the service, go to **Environment**, add the variable and save. It restarts by itself.
- **Abuse protection:** each visitor is limited to 60 data requests per 10 minutes. That's plenty for normal use, and it stops one person from burning through the Reddit or Claude limits.
- **Location needs https.** "Use my location" works on the Render link, because it's https, and on localhost. It won't work on a plain `http://` address.
