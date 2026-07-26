const crypto = require("node:crypto");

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
    h1{margin-top:0}input,button{width:100%;padding:13px;margin-top:12px;border-radius:9px;font-size:16px}
    input{border:1px solid #b8c1cc}button{border:0;background:#1769e0;color:white;cursor:pointer}
    button:disabled{opacity:.6}.muted{color:#667085}#result{overflow-wrap:anywhere;margin-top:20px}
  </style>
</head>
<body><main><h1>${title}</h1>${body}</main></body>
</html>`;
}

const homePage = page(
  "Tạo link dùng một lần",
  `<p class="muted">Người đầu tiên mở link mới sẽ được chuyển hướng. Sau đó link tự hết hiệu lực.</p>
  <form id="form">
    <input id="target" type="url" required placeholder="https://example.com/noi-dung">
    <button>Tạo link mới</button>
  </form>
  <div id="result"></div>
  <script>
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector("button");
      button.disabled = true;
      result.textContent = "Đang tạo...";
      try {
        const response = await fetch("/api/links", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({target: document.querySelector("#target").value})
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        result.innerHTML = "";
        const label = document.createTextNode("Link dùng một lần: ");
        const link = document.createElement("a");
        link.href = data.url;
        link.textContent = data.url;
        result.append(label, link);
      } catch (error) {
        result.textContent = error.message || "Không thể tạo link";
      } finally {
        button.disabled = false;
      }
    });
  </script>`
);

function readBody(request) {
  if (request.body && typeof request.body === "object") {
    return Promise.resolve(request.body);
  }
  if (typeof request.body === "string") {
    return Promise.resolve(JSON.parse(request.body));
  }

  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 10_000) reject(new Error("Dữ liệu quá lớn"));
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Dữ liệu không hợp lệ"));
      }
    });
    request.on("error", reject);
  });
}

function normalizeTarget(value) {
  const target = new URL(String(value || "").trim());
  if (!["http:", "https:"].includes(target.protocol)) {
    throw new Error("Chỉ chấp nhận link http hoặc https");
  }
  return target.toString();
}

module.exports = async function handler(request, response) {
  try {
    const requestUrl = new URL(request.url, `https://${request.headers.host}`);

    if (request.method === "GET" && requestUrl.pathname === "/") {
      return sendHtml(response, 200, homePage);
    }

    if (request.method === "POST" && requestUrl.pathname === "/api/links") {
      try {
        const target = normalizeTarget((await readBody(request)).target);
        const token = crypto.randomBytes(24).toString("base64url");
        await redis(["SET", `one-time-link:${token}`, target]);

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
    if (request.method === "GET" && match) {
      const target = await redis(["GETDEL", `one-time-link:${match[1]}`]);

      if (target) {
        response.statusCode = 302;
        response.setHeader("Location", target);
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Referrer-Policy", "no-referrer");
        return response.end();
      }

      return sendHtml(
        response,
        410,
        page(
          "Link đã hết hiệu lực",
          "<p>Link này đã được sử dụng hoặc không tồn tại.</p>"
        )
      );
    }

    return sendJson(response, 404, { error: "Không tìm thấy" });
  } catch (error) {
    console.error(error);
    return sendJson(response, 500, {
      error: "Lỗi máy chủ. Hãy kiểm tra kết nối Upstash trên Vercel.",
    });
  }
};
