export const docsHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Deezer Pipe Proxy API</title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css" />
    <style>
      html { box-sizing: border-box; }
      *, *::before, *::after { box-sizing: inherit; }
      body { margin: 0; background: #fafafa; }
      .topbar { background: #111; color: #fff; padding: 14px 20px; font: 600 16px/1.3 system-ui, sans-serif; }
      .topbar span { font-weight: 400; opacity: 0.7; margin-left: 10px; }
      #swagger-ui { max-width: 1280px; margin: 0 auto; padding: 0 12px 48px; }
    </style>
  </head>
  <body>
    <div class="topbar">Deezer Pipe Proxy<span>metadata-only REST facade over Deezer's Pipe GraphQL API</span></div>
    <div id="swagger-ui"></div>
    <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.ui = SwaggerUIBundle({
        url: "/openapi.yaml",
        dom_id: "#swagger-ui",
        deepLinking: true,
        displayRequestDuration: true,
        tryItOutEnabled: true,
        presets: [SwaggerUIBundle.presets.apis],
      });
    </script>
  </body>
</html>
`;
