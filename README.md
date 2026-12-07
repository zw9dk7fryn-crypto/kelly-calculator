# Kelly calculator

Sizes a Polymarket bet with the Kelly criterion.

**Live site:** https://zw9dk7fryn-crypto.github.io/kelly-calculator/

Enter your bankroll, the share price (cents like `40`, or a decimal like `0.40`), and the percent chance you think that side wins. The stake updates as you type.

Stake = bankroll × min(kelly fraction × (p − c) / (1 − c), cap). Defaults are quarter Kelly and a 5% bankroll cap. Change them under Settings. Bankroll and settings are saved in this browser.

Plain HTML, CSS, and JavaScript. No build step. Open `index.html` in a browser, or use the live site.

GitHub Actions publishes the repo root to GitHub Pages on every push to `main`. One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Not financial advice.
