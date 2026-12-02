// Runs at CloudFront's edge on every request. Terraform fills in the two values below.
var HOST = "__HOST__"; // the site's one address, or "" when no custom domain is used
var PAGES = __PAGES__; // every page the frontend build produced

// The query string arrives as an object, already encoded; put it back together unchanged.
function queryString(query) {
  var parts = [];
  for (var key in query) {
    var values = query[key].multiValue || [query[key]];
    for (var i = 0; i < values.length; i++) parts.push(values[i].value === "" ? key : key + "=" + values[i].value);
  }
  return parts.length ? "?" + parts.join("&") : "";
}

function redirect(request, path) {
  var read = request.method === "GET" || request.method === "HEAD";
  return {
    statusCode: read ? 301 : 308, // 308 keeps the method and body
    statusDescription: "Moved Permanently",
    headers: {
      location: { value: path + queryString(request.querystring) },
      "cache-control": { value: "public, max-age=300" },
    },
  };
}

function handler(event) {
  var request = event.request;
  var uri = request.uri;
  var host = request.headers.host ? request.headers.host.value : "";

  // 1. Any other address, such as the *.cloudfront.net one, leads to the real one.
  if (HOST && host !== HOST) return redirect(request, "https://" + HOST + uri);

  // 2. The backend's paths, and files, pass straight through.
  if (/^\/(api|django-admin|static|images)\//.test(uri)) return request;
  if (uri.slice(uri.lastIndexOf("/")).indexOf(".") >= 0) return request;

  // 3. Pages: /login is stored as login.html.
  if (uri === "/") {
    request.uri = "/index.html";
    return request;
  }
  var path = uri.replace(/\/+$/, "");
  var isProduct = /^\/product\/[0-9]+$/.test(path);
  if (PAGES[path] || isProduct) {
    if (path !== uri) return redirect(request, path.replace(/^\/+/, "/"));
    request.uri = PAGES[path] ? path + ".html" : "/product/_.html"; // added after the last deploy
    return request;
  }

  return {
    statusCode: 404,
    statusDescription: "Not Found",
    headers: { "content-type": { value: "text/html; charset=utf-8" }, "cache-control": { value: "public, max-age=60" } },
    body: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page not found - ProShop</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;gap:12px;text-align:center;background:#05040a;color:#f4f2ff;font:16px system-ui"><h1 style="margin:0;font-size:32px">Page not found</h1><a href="/" style="color:#c4a7ff">Back to the shop</a></body></html>',
  };
}
