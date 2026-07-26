const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const DATA_FILE = path.join(__dirname, "links.json");

let links = {};
let operationQueue = Promise.resolve();

function serialized(operation) {
  const result = operationQueue.then(operation, operation);
  operationQueue = result.catch(() => {});
  return result;
}

async function loadLinks() {
  try {
    links = JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    links = {};
  }
}

async function saveLinks() {
  const temporaryFile = `${DATA_FILE}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify(links, null, 2), "utf8");
  await fs.rename(temporaryFile, DATA_FILE);
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}

function sendHtml(response, status, html) {
  response.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
  });
  response.end(html);
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 10_000) {
        reject(new Error("Dữ liệu quá lớn"));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("JSON không hợp lệ"));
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

function page(title, message) {
  return `<!doctype html>
<html lang="vi">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
body{font-family:system-ui,sans-serif;background:#f3f5f7;margin:0;display:grid;place-items:center;min-height:100vh;color:#17202a}
main{background:white;padding:32px;border-radius:16px;box-shadow:0 8px 30px #0001;width:min(520px,calc(100% - 48px))}
input,button{box-sizing:border-box;width:100%;padding:12px;margin-top:12px;border-radius:9px;font-size:16px}
input{border:1px solid #b8c1cc}button{border:0;background:#1769e0;color:white;cursor:pointer}
#result{overflow-wrap:anywhere;margin-top:20px}.muted{color:#667085}
</style>
<main><h1>${title}</h1>${message}</main>
</html>`;
}

const homePage = page(
  "Tạo link dùng một lần",
  `<p class="muted">Người đầu tiên mở link mới sẽ được chuyển hướng. Link sẽ hết hiệu lực ngay sau đó.</p>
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

async function handleRequest(request, response) {
  const requestUrl = new URL(request.url, `http://${request.headers.host || "localhost"}`);

  if (request.method === "GET" && requestUrl.pathname === "/") {
    return sendHtml(response, 200, homePage);
  }

  if (request.method === "POST" && requestUrl.pathname === "/api/links") {
    try {
      const body = await readJson(request);
      const target = normalizeTarget(body.target);
      const token = crypto.randomBytes(24).toString("base64url");

      await serialized(async () => {
        links[token] = {
          target,
          createdAt: new Date().toISOString(),
          usedAt: null,
        };
        await saveLinks();
      });

      const protocol = request.headers["x-forwarded-proto"] || "http";
      const host = request.headers.host || `localhost:${PORT}`;
      return sendJson(response, 201, { url: `${protocol}://${host}/l/${token}` });
    } catch (error) {
      return sendJson(response, 400, { error: error.message || "Không thể tạo link" });
    }
  }

  const match = requestUrl.pathname.match(/^\/l\/([A-Za-z0-9_-]{32})$/);
  if (request.method === "GET" && match) {
    const token = match[1];
    const result = await serialized(async () => {
      const item = links[token];
      if (!item) return { status: "missing" };
      if (item.usedAt) return { status: "used" };

      item.usedAt = new Date().toISOString();
      await saveLinks();
      return { status: "ok", target: item.target };
    });

    if (result.status === "ok") {
      response.writeHead(302, {
        Location: result.target,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      });
      return response.end();
    }

    const message =
      result.status === "used"
        ? "<p>Link này đã được sử dụng và không thể mở lại.</p>"
        : "<p>Link không tồn tại hoặc không hợp lệ.</p>";
    return sendHtml(response, result.status === "used" ? 410 : 404, page("Không thể mở link", message));
  }

  sendJson(response, 404, { error: "Không tìm thấy" });
}

async function startServer() {
  await loadLinks();
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      handleRequest(request, response).catch((error) => {
        console.error(error);
        if (!response.headersSent) sendJson(response, 500, { error: "Lỗi máy chủ" });
        else response.end();
      });
    });
    server.once("error", reject);
    server.listen(PORT, HOST, () => {
      console.log(`Ứng dụng đang chạy tại http://localhost:${PORT}`);
      resolve(server);
    });
  });
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error("Không thể đọc dữ liệu:", error);
    process.exit(1);
  });
}

module.exports = { startServer };
