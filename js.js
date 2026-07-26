const crypto = require("node:crypto");
const DEFAULT_TARGET = "https://testflight.apple.com/join/qBj0lEgC";

async function redis(command) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error("Thiếu biến môi trường Upstash Redis");

  const response = await fetch(url.replace(/\/$/, ""), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });

  if (!response.ok) throw new Error(`Redis lỗi ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(data.error);
  return data.result;
}

function sendJson(response, status, data) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.end(JSON.stringify(data));
}

function sendHtml(response, status, content) {
  response.statusCode = status;
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'"
  );
  response.end(content);
}

function page(title, body) {
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
  <style>
    *{box-sizing:border-box}
    body{font-family:system-ui,sans-serif;background:#f3f5f7;margin:0;display:grid;place-items:center;min-height:100vh;color:#17202a}
    main{background:white;padding:32px;border-radius:16px;box-shadow:0 8px 30px #0001;width:min(540px,calc(100% - 32px))}
    h1{margin-top:0}button{padding:13px;border-radius:9px;font-size:16px;border:0;background:#1769e0;color:white;cursor:pointer}
    #create{width:100%;margin-top:12px}button:disabled{opacity:.6}.muted{color:#667085}
    #result{margin-top:20px}.link-box{display:flex;gap:8px;align-items:center;background:#f3f5f7;padding:10px;border-radius:10px}
    #generated{min-width:0;flex:1;overflow-wrap:anywhere}.copy{white-space:nowrap;background:#17202a}
  </style>
</head>
<body><main><h1>${title}</h1>${body}</main></body>
</html>`;
}

const homePage = page(
  "Tạo link dùng một lần",
  `<p class="muted">Tạo link TestFlight dùng một lần. Người đầu tiên mở link sẽ được chuyển hướng, sau đó link tự hết hiệu lực.</p>
  <form id="form"><button id="create">Tạo link</button></form>
  <div id="result"></div>
  <script>
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = document.querySelector("#create");
      button.disabled = true;
      result.textContent = "Đang tạo...";
      try {
        const response = await fetch("/api/links", {
          method: "POST",
          headers: {"Content-Type": "application/json"}
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        const box = document.createElement("div");
        box.className = "link-box";
        const link = document.createElement("a");
        link.id = "generated";
        link.href = data.url;
        link.textContent = data.url;
        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "copy";
        copy.textContent = "📋 Sao chép";
        copy.addEventListener("click", async () => {
          await navigator.clipboard.writeText(data.url);
          copy.textContent = "✓ Đã chép";
          setTimeout(() => copy.textContent = "📋 Sao chép", 1500);
        });
        box.append(link, copy);
        result.replaceChildren(box);
      } catch (error) {
        result.textContent = error.message || "Không thể tạo link";
      } finally {
        button.disabled = false;
      }
    });
  </script>`
);

module.exports = async function handler(request, response) {
  try {
    const requestUrl = new URL(request.url, `https://${request.headers.host}`);

    if (request.method === "GET" && requestUrl.pathname === "/") {
      return sendHtml(response, 200, homePage);
    }

    if (request.method === "POST" && requestUrl.pathname === "/api/links") {
      try {
        const token = crypto.randomBytes(24).toString("base64url");
        await redis(["SET", `one-time-link:${token}`, DEFAULT_TARGET]);

        return sendJson(response, 201, {
          url: `https://${request.headers.host}/l/${token}`,
        });
      } catch (error) {
        return sendJson(response, 400, {
          error: error.message || "Không thể tạo link",
        });
      }
    }

    const match = requestUrl.pathname.match(/^\/l\/([A-Za-z0-9_-]{32})$/);
    if (match && request.method === "GET") {
      const exists = await redis(["EXISTS", `one-time-link:${match[1]}`]);
      if (!exists) {
        return sendHtml(
          response,
          410,
          page(
            "Link đã hết hiệu lực",
            "<p>Link này đã được sử dụng hoặc không tồn tại.</p>"
          )
        );
      }

      return sendHtml(
        response,
        200,
        page(
          "Sẵn sàng mở TestFlight",
          `<p class="muted">Bấm nút bên dưới để sử dụng link. Sau khi mở, link này sẽ tự hết hiệu lực.</p>
          <form method="post" action="/l/${match[1]}">
            <button id="create" type="submit">Mở TestFlight</button>
          </form>`
        )
      );
    }

    if (match && request.method === "POST") {
      const target = await redis(["GETDEL", `one-time-link:${match[1]}`]);
      if (!target) {
        return sendHtml(
          response,
          410,
          page(
            "Link đã hết hiệu lực",
            "<p>Link này đã được sử dụng hoặc không tồn tại.</p>"
          )
        );
      }

      response.statusCode = 303;
      response.setHeader("Location", target);
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Referrer-Policy", "no-referrer");
      return response.end();
    }

    return sendJson(response, 404, { error: "Không tìm thấy" });
  } catch (error) {
    console.error(error);
    return sendJson(response, 500, {
      error: "Lỗi máy chủ. Hãy kiểm tra kết nối Upstash trên Vercel.",
    });
  }
};
