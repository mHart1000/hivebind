# HiveBind

HiveBind is a browser extension for blocking social media sites while allowing leaving educational or genuinely usefule subsections unblocked, with additional options for arrivals from search or messaging apps. Popup manages the current page and dashboard manages all rules.

## Install locally

Run `npm run build` from this directory with Node.js 22 or newer.

- **Chrome.** Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select `dist/chrome`.
- **Firefox 147 or newer.** Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `dist/firefox/manifest.json`. Firefox removes a temporary installation when it exits. After restarting Firefox, load the add-on again before using it. A signed build is needed for a permanent installation on release Firefox.

Search arrivals depend on the referrer the browser supplies.

Run `npm test` to check the site, URL, subreddit, and search rules. See [SPEC.md](SPEC.md) for the phase boundaries.
