import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ApiError, api, apiError, downloadFilename, getBlob, getText, postForm } from "../src/api.ts";

// A 401 means the session expired (or was signed out in another tab). Every request of the
// console must then send corvus:unauthorized, which App.tsx answers with the sign-in form. The
// backup upload used its own fetch and only showed "HTTP 401" under the upload button.
const realFetch = globalThis.fetch;
let events;
beforeEach(() => {
  events = 0;
  globalThis.window = new EventTarget();
  globalThis.window.addEventListener("corvus:unauthorized", () => { events++; });
});
afterEach(() => { globalThis.fetch = realFetch; delete globalThis.window; });

const answer = (status, body) => {
  globalThis.fetch = () => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
};
const apiErr = (status, message) => (e) => {
  assert.ok(e instanceof ApiError, `expected an ApiError, got ${e?.constructor?.name}`);
  assert.equal(e.status, status);
  if (message) assert.equal(e.message, message);
  return true;
};

describe("apiError", () => {
  it("sends corvus:unauthorized on a 401", () => {
    const e = apiError(401, { message: "unauthorized" }, "/api/backup/restore");
    assert.ok(e instanceof ApiError);
    assert.equal(e.status, 401);
    assert.equal(e.message, "unauthorized");
    assert.equal(events, 1);
  });

  it("does not for a wrong password at sign-in", () => {
    apiError(401, { message: "invalid credentials" }, "/api/auth/login");
    apiError(401, null, "/api/auth/login/mfa");
    assert.equal(events, 0);
  });

  it("does not for other statuses", () => {
    for (const s of [400, 403, 404, 413, 422, 500, 502]) assert.equal(apiError(s, null, "/api/hosts").status, s);
    assert.equal(events, 0);
  });
});

describe("expired session", () => {
  it("backup upload (postForm) goes to the sign-in page", async () => {
    answer(401, { error: "unauthorized", message: "unauthorized" });
    await assert.rejects(postForm("/api/backup/restore", new FormData()), apiErr(401));
    assert.equal(events, 1);
  });

  it("backup download (getBlob) goes to the sign-in page", async () => {
    answer(401, { error: "unauthorized", message: "unauthorized" });
    await assert.rejects(getBlob("/api/backup"), apiErr(401));
    assert.equal(events, 1);
  });

  it("api.get and getText go to the sign-in page", async () => {
    answer(401, { error: "unauthorized", message: "unauthorized" });
    await assert.rejects(api.get("/api/hosts"), apiErr(401));
    await assert.rejects(getText("/api/audit/export"), apiErr(401));
    assert.equal(events, 2);
  });
});

describe("backup upload, other answers", () => {
  it("keeps the server message for a rejected file", async () => {
    answer(400, { error: "bad_request", message: "invalid backup: not a gzip file" });
    await assert.rejects(postForm("/api/backup/restore", new FormData()), apiErr(400, "invalid backup: not a gzip file"));
    assert.equal(events, 0);
  });

  it("an answer that is not JSON (a proxy's 413 page) still gives the status", async () => {
    globalThis.fetch = () => Promise.resolve(new Response("<html>Request Entity Too Large</html>", { status: 413 }));
    await assert.rejects(postForm("/api/backup/restore", new FormData()), apiErr(413, "HTTP 413"));
    assert.equal(events, 0);
  });

  it("returns the parsed status and sends the CSRF header", async () => {
    let init;
    globalThis.fetch = (_url, i) => { init = i; return Promise.resolve(new Response(JSON.stringify({ state: "uploaded" }), { status: 200 })); };
    assert.deepEqual(await postForm("/api/backup/restore", new FormData()), { state: "uploaded" });
    assert.equal(init.method, "POST");
    assert.equal(init.headers["X-Corvus-Request"], "1");
    assert.ok(init.body instanceof FormData);
  });
});

describe("backup download, other answers", () => {
  it("keeps the server message when backup creation is unavailable", async () => {
    answer(503, { error: "unavailable", message: "data directory not configured" });
    await assert.rejects(getBlob("/api/backup"), apiErr(503, "data directory not configured"));
    assert.equal(events, 0);
  });

  it("returns the backup bytes and server filename and uses same-origin credentials", async () => {
    const bytes = new Uint8Array([0x1f, 0x8b, 0xff]);
    const name = "corvus-backup-v1.2.3-20261218-123456.tar.gz";
    globalThis.fetch = async (path, init) => {
      assert.equal(path, "/api/backup");
      assert.equal(init.credentials, "same-origin");
      return new Response(bytes, { headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${name}"`,
      } });
    };
    const { blob, filename } = await getBlob("/api/backup");
    assert.equal(filename, name);
    assert.equal(blob.type, "application/gzip");
    assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), bytes);
    assert.equal(events, 0);
  });
});

it("reads the filename parameter from Content-Disposition", () => {
  assert.equal(downloadFilename('attachment; filename="backup copy.tar.gz"'), "backup copy.tar.gz");
  assert.equal(downloadFilename("attachment; FILENAME=backup.tar.gz"), "backup.tar.gz");
  assert.equal(downloadFilename('attachment; filename=""'), null);
  assert.equal(downloadFilename("attachment"), null);
  assert.equal(downloadFilename(null), null);
});

describe("no request bypasses the API client", () => {
  it("BackupCard uploads through postForm", () => {
    const src = readFileSync(new URL("../src/components/BackupCard.tsx", import.meta.url), "utf8");
    assert.match(src, /postForm<RestoreStatus>\("\/api\/backup\/restore"/);
    assert.doesNotMatch(src, /\b(?:apiFetch|fetch)\(/);
  });
});
