import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import app from "../app";

function createMockResponse(onDone: (statusCode: number, data: any) => void) {
  const headers = new Map<string, any>();
  const res: any = {
    statusCode: 200,
    setHeader(name: string, val: any) {
      headers.set(name.toLowerCase(), val);
      return this;
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    status(code: number) {
      res.statusCode = code;
      return this;
    },
    json(data: any) {
      onDone(res.statusCode, data);
      return this;
    },
    send(data: any) {
      onDone(res.statusCode, data);
      return this;
    },
    end() {
      onDone(res.statusCode, null);
    },
  };
  return res;
}

describe("Deployment Health Checks and Static Serving", () => {
  test("root /healthz returns status ok", async () => {
    const { statusCode, jsonBody } = await new Promise<{ statusCode: number; jsonBody: any }>((resolve) => {
      const req: any = { method: "GET", url: "/healthz", headers: {} };
      const res = createMockResponse((statusCode, jsonBody) => resolve({ statusCode, jsonBody }));
      (app as any).handle(req, res);
    });

    assert.equal(statusCode, 200);
    assert.equal(jsonBody?.status, "ok");
  });

  test("/api/healthz returns status ok", async () => {
    const { statusCode, jsonBody } = await new Promise<{ statusCode: number; jsonBody: any }>((resolve) => {
      const req: any = { method: "GET", url: "/api/healthz", headers: {} };
      const res = createMockResponse((statusCode, jsonBody) => resolve({ statusCode, jsonBody }));
      (app as any).handle(req, res);
    });

    assert.equal(statusCode, 200);
    assert.equal(jsonBody?.status, "ok");
  });

  test("frontend production build exists with index.html", () => {
    const publicDir = path.resolve(process.cwd(), "artifacts/dispute-defense-agent/dist/public");
    assert.ok(fs.existsSync(publicDir), "Production dist/public directory should exist");
    assert.ok(fs.existsSync(path.join(publicDir, "index.html")), "index.html should exist in dist/public");
    const html = fs.readFileSync(path.join(publicDir, "index.html"), "utf-8");
    assert.ok(html.includes("root") || html.includes("<html"), "index.html should have HTML template structure");
  });
});
