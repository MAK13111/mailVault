# Testing Guide (Vitest + Supertest)

## 1. When to test

| When | What to do |
|---|---|
| While building a route | Write its tests with it, and run them as you change the code |
| Before commit or merge | Run all tests with `npm test` |
| Before deploy | Run them automatically (CI), and deploy only if all pass |
| After deploy | Don't run these against the live app or database. Check that it starts and responds |

## 2. Flow

1. Start an in-memory MongoDB and connect.
2. Clear data with `deleteMany({})`, which keeps indexes.
3. Arrange the data the test needs.
4. Send one request with Supertest.
5. Check the status, body and database.
6. Disconnect and stop the database.

Import `app.js`, not `server.js`, so no port is opened.

## 3. Setup

```bash
npm i -D vitest supertest mongodb-memory-server
npm pkg set scripts.test="vitest run"
npm test
```

The first run downloads a MongoDB binary. If it times out, run the tests again.

## 4. What to test on each route

| Case | Expect |
|---|---|
| Valid request | 200, 201 or 204 |
| Invalid or missing data | 400 |
| Not logged in | 401 |
| Wrong role | 403 |
| Another user's record | 404 |
| Missing record | 404 |
| Duplicate | 409 |

## 5. Route tests

```js
// tests/api.test.js
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import { app } from "../src/app.js";

process.env.ACCESS_TOKEN_SECRET = "test-access";
process.env.REFRESH_TOKEN_SECRET = "test-refresh";

const URL = "/api/v1/videos";
const AUTH = "/api/v1/auth";
const cookie = (sub) => `accessToken=${jwt.sign({ sub, role: "user" }, "test-access")}`;
const newId = () => new mongoose.Types.ObjectId().toString();
const owner = cookie(newId());
const stranger = cookie(newId());
const body = { title: "Demo", videoUrl: "https://example.com/a.mp4", status: "published" };
const user = { name: "Asha", email: "a@example.com", password: "password123" };

let db, id;
const create = (data) => request(app).post(URL).set("Cookie", owner).send(data);

beforeAll(async () => {
  db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});

afterAll(async () => {
  await mongoose.disconnect();
  await db.stop();
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  id = (await create(body)).body.data._id;
});

describe("lists", () => {
  it("returns published videos with meta", async () => {
    await create({ ...body, status: "draft" });
    const res = await request(app).get(URL);
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
  });
  it("shows my drafts only to me", async () => {
    await create({ ...body, status: "draft" });
    const mine = await request(app).get(`${URL}/mine`).set("Cookie", owner);
    const theirs = await request(app).get(`${URL}/mine`).set("Cookie", stranger);
    expect(mine.body.meta.total).toBe(2);
    expect(theirs.body.meta.total).toBe(0);
    expect((await request(app).get(`${URL}/mine`)).status).toBe(401);
  });
  it("rejects a huge limit", async () => {
    expect((await request(app).get(`${URL}?limit=1000`)).status).toBe(400);
  });
});

describe("get one", () => {
  it("handles found, bad and missing ids", async () => {
    expect((await request(app).get(`${URL}/${id}`)).status).toBe(200);
    expect((await request(app).get(`${URL}/abc`)).status).toBe(400);
    expect((await request(app).get(`${URL}/${newId()}`)).status).toBe(404);
  });
});

describe("create", () => {
  it("creates", async () => {
    expect((await create(body)).status).toBe(201);
  });
  it("needs login and valid data", async () => {
    expect((await request(app).post(URL).send(body)).status).toBe(401);
    expect((await create({})).status).toBe(400);
  });
  it("rejects unsafe links", async () => {
    expect((await create({ ...body, videoUrl: "javascript:alert(1)" })).status).toBe(400);
  });
});

describe("update and delete", () => {
  const patch = (who, data) => request(app).patch(`${URL}/${id}`).set("Cookie", who).send(data);
  const del = (who) => request(app).delete(`${URL}/${id}`).set("Cookie", who);

  it("updates only for the owner", async () => {
    expect((await patch(owner, { title: "New" })).body.data.title).toBe("New");
    expect((await patch(stranger, { title: "Bad" })).status).toBe(404);
    expect((await patch(owner, {})).status).toBe(400);
    expect((await request(app).patch(`${URL}/${id}`).send({ title: "x" })).status).toBe(401);
  });
  it("deletes only for the owner", async () => {
    expect((await request(app).delete(`${URL}/${id}`)).status).toBe(401);
    expect((await del(stranger)).status).toBe(404);
    expect((await del(owner)).status).toBe(204);
    expect((await request(app).get(`${URL}/${id}`)).status).toBe(404);
  });
});

describe("auth", () => {
  const post = (path, data, cookies = []) =>
    request(app).post(`${AUTH}/${path}`).set("Cookie", cookies).send(data);
  const pick = (res, name) =>
    res.headers["set-cookie"].find((c) => c.startsWith(`${name}=`)).split(";")[0];

  it("registers once and logs in with the id in sub", async () => {
    const created = await post("register", user);
    expect(created.status).toBe(201);
    expect((await post("register", user)).status).toBe(409);

    const res = await post("login", user);
    const payload = jwt.decode(pick(res, "accessToken").split("=")[1]);
    expect(payload.sub).toBe(created.body.data.id);
    expect(payload.role).toBe("user");
    expect((await post("login", { ...user, password: "wrong-password" })).status).toBe(401);
  });

  it("rotates, detects reuse and logs out", async () => {
    await post("register", user);
    const first = pick(await post("login", user), "refreshToken");
    const rotated = await post("refresh", {}, [first]);
    expect(rotated.status).toBe(200);
    expect((await post("refresh", {}, [first])).status).toBe(401);
    expect((await post("refresh", {}, [pick(rotated, "refreshToken")])).status).toBe(401);

    const again = pick(await post("login", user), "refreshToken");
    expect((await post("logout", {}, [again])).status).toBe(204);
    expect((await post("refresh", {}, [again])).status).toBe(401);
  });
});

describe("unknown route", () => {
  it("returns JSON 404", async () => {
    const res = await request(app).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, message: "Route not found" });
  });
});
```

## 6. Whitelist tests

These check that extra fields and other origins don't get through.

```js
// tests/whitelist.test.js
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import { app } from "../src/app.js";
import { User } from "../src/models/user.model.js";

process.env.ACCESS_TOKEN_SECRET = "test-access";

const id = new mongoose.Types.ObjectId().toString();
const attacker = new mongoose.Types.ObjectId().toString();
const cookie = `accessToken=${jwt.sign({ sub: id, role: "user" }, "test-access")}`;

let db;

beforeAll(async () => {
  db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await db.stop();
});

describe("only allowed fields are saved", () => {
  it("ignores role at registration", async () => {
    const res = await request(app)
      .post("/api/v1/auth/register")
      .send({ name: "Ben", email: "b@example.com", password: "password123", role: "admin" });
    expect(res.status).toBe(201);
    expect((await User.findById(res.body.data.id)).role).toBe("user");
  });

  it("ignores owner on create and update", async () => {
    const created = await request(app)
      .post("/api/v1/videos")
      .set("Cookie", cookie)
      .send({ title: "Demo", videoUrl: "https://example.com/a.mp4", owner: attacker });
    expect(created.body.data.owner).toBe(id);

    const updated = await request(app)
      .patch(`/api/v1/videos/${created.body.data._id}`)
      .set("Cookie", cookie)
      .send({ title: "New", owner: attacker });
    expect(updated.body.data.owner).toBe(id);
  });
});

describe("only the frontend origin is allowed", () => {
  it("never echoes another origin", async () => {
    const res = await request(app).get("/api/v1/videos").set("Origin", "https://evil.example");
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });
});
```

## 7. Error tests

```js
// tests/errors.test.js
import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";

const register = () => request(app).post("/api/v1/auth/register");

describe("errors", () => {
  it("lists every invalid field", async () => {
    const res = await register().send({ name: "Asha", email: "bad", password: "1" });
    expect(res.status).toBe(400);
    expect(res.body.errors.map((e) => e.field)).toEqual(["email", "password"]);
  });

  it("handles broken JSON", async () => {
    const res = await register().set("Content-Type", "application/json").send("{bad");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, message: "Invalid JSON" });
  });

  it("rejects a large body", async () => {
    const res = await register().send({ email: "x".repeat(200_000) });
    expect(res.status).toBe(413);
    expect(res.body.success).toBe(false);
  });
});
```

The rate limit test has its own file, because it uses up the register limit.

```js
// tests/rate-limit.test.js
import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";

describe("rate limit", () => {
  it("answers in JSON", async () => {
    let res;
    for (let i = 0; i < 25; i++) res = await request(app).post("/api/v1/auth/register").send({});
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ success: false, message: "Too many requests" });
  });
});
```

## 8. Checklist before merging

- [ ] Every new route has a success test and its failure cases
- [ ] Owner and role checks are tested
- [ ] Extra fields are ignored
- [ ] Passwords and token hashes never appear in responses
- [ ] Each fixed bug has a test
- [ ] Tests pass in any order and never use the real database

## Not covered yet

The login and global rate limits, `requireRole`, expired tokens, two refreshes at the same moment, and `server.js`.
