# 400 kV R.S. Karjat – Energy Audit Portal

A calm, fast portal for the daily energy audit:
- enter and correct meter readings,
- see losses and average loading,
- review suspicious values,
- produce the monthly SS & BUS LOSS report,
- record interruptions and planned outages.

| | |
|---|---|
| Front end | Plain HTML, CSS and JavaScript modules on GitHub Pages. No build step. |
| Data service | Google Apps Script bound to the readings spreadsheet (`apps-script/`). |
| Setup | [DEPLOY.md](DEPLOY.md) |
| What it does, and what could come next | [FEATURES.md](FEATURES.md) |
| Page-by-page requirements | [REQUIREMENTS.md](REQUIREMENTS.md) |

Try it without the service: open `index.html` through any local web server and press **Explore with demo data**. The data is synthetic.

```
python3 -m http.server 8000   # then open http://localhost:8000
```

No sheet ID, form ID, PIN or meter data is kept in this repository.
