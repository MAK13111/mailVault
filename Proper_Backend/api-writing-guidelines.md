# API Writing Guide (Express 5 + Mongoose)

Related: validation, errors and `server.js` are in [error-handling-guidelines.md](error-handling-guidelines.md). Tests are in [testing-guidelines.md](testing-guidelines.md).

## 1. Flow

Request → global middleware → route → auth → validation → controller → service → model → response

Any thrown error goes to the error middleware.

## 2. Rules

- URLs use plural nouns, not verbs: `/videos`, not `/getVideos`.
- Version the API: `/api/v1`.
- Validate body, params and query before the controller.
- Controllers handle `req` and `res`. Services hold the logic.
- Check ownership, not only login.
- Accept only `http` and `https` links.
- Paginate every list and cap `limit`.
- Success: `{ success: true, data }`, plus `meta` on lists. Error: `{ success: false, message }`, plus `errors` for validation. A 204 has no body.

| Method | Use | Success code |
|---|---|---|
| GET | read | 200 |
| POST | create | 201 |
| PATCH | change some fields | 200 |
| PUT | replace the whole record | 200 |
| DELETE | remove | 204 |

Error codes are listed in the error handling guide.

## 3. Routes

| Method and URL | Login | Work |
|---|---|---|
| `POST /api/v1/auth/register` | No | Create account |
| `POST /api/v1/auth/login` | No | Log in |
| `POST /api/v1/auth/refresh` | Refresh cookie | Rotate tokens |
| `POST /api/v1/auth/logout` | Refresh cookie | End session |
| `GET /api/v1/videos` | No | List published videos |
| `GET /api/v1/videos/mine` | Yes | List my videos, drafts included |
| `GET /api/v1/videos/:id` | No | Get one published video |
| `POST /api/v1/videos` | Yes | Create |
| `PATCH /api/v1/videos/:id` | Yes, owner | Update |
| `DELETE /api/v1/videos/:id` | Yes, owner | Delete |

Lists return `meta: { page, limit, total, totalPages }`.

A stranger gets 404 rather than 403, so the API does not reveal that the record exists.

## 4. Code

`package.json` needs `"type": "module"`.

```bash
npm i express mongoose zod jsonwebtoken bcrypt cookie-parser cors helmet express-rate-limit
```

`.env.example`:

```
MONGODB_URI=
PORT=4000
CLIENT_URL=http://localhost:5173
ACCESS_TOKEN_SECRET=
REFRESH_TOKEN_SECRET=
```

The two secrets must be different.

```js
// src/app.js
import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import authRoutes from "./routes/auth.routes.js";
import videoRoutes from "./routes/video.routes.js";
import { notFound, errorHandler } from "./middlewares/error.middleware.js";

export const app = express();

app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:5173", credentials: true }));
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    message: { success: false, message: "Too many requests" },
  })
);
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/videos", videoRoutes);

app.use(notFound);
app.use(errorHandler);
```

```js
// src/utils/tokens.js
import crypto from "node:crypto";
import jwt from "jsonwebtoken";

export const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

export const signAccess = (user) =>
  jwt.sign({ sub: user.id, role: user.role }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: "15m" });

export const signRefresh = (userId, sid) =>
  jwt.sign({ sub: userId, sid, jti: crypto.randomUUID() }, process.env.REFRESH_TOKEN_SECRET, {
    expiresIn: "7d",
  });
```

```js
// src/models/user.model.js
import mongoose, { Schema } from "mongoose";

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ["user", "admin"], default: "user" },
  },
  { timestamps: true }
);

export const User = mongoose.model("User", userSchema);
```

```js
// src/models/session.model.js
import mongoose, { Schema } from "mongoose";

const sessionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const Session = mongoose.model("Session", sessionSchema);
```

```js
// src/models/video.model.js
import mongoose, { Schema } from "mongoose";

const videoSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    videoUrl: { type: String, required: true },
    status: { type: String, enum: ["draft", "published"], default: "draft" },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

videoSchema.index({ status: 1, createdAt: -1 }); // public list
videoSchema.index({ owner: 1, createdAt: -1 }); // my videos

export const Video = mongoose.model("Video", videoSchema);
```

```js
// src/middlewares/auth.middleware.js
import jwt from "jsonwebtoken";
import { ApiError } from "../utils/ApiError.js";

export const requireAuth = (req, res, next) => {
  try {
    const payload = jwt.verify(req.cookies.accessToken, process.env.ACCESS_TOKEN_SECRET);
    req.user = { id: payload.sub, role: payload.role };
    next();
  } catch {
    next(new ApiError(401, "Please log in"));
  }
};
```

```js
// src/middlewares/role.middleware.js
import { ApiError } from "../utils/ApiError.js";

// Use after requireAuth: router.get("/stats", requireAuth, requireRole("admin"), handler)
export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : next(new ApiError(403, "Not allowed"));
```

```js
// src/routes/auth.routes.js
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import * as c from "../controllers/auth.controller.js";
import * as v from "../validators/auth.validator.js";
import { validate } from "../middlewares/validate.middleware.js";

const router = Router();
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: { success: false, message: "Too many requests" },
});

router.post("/register", limiter, validate({ body: v.registerBody }), c.register);
router.post("/login", limiter, validate({ body: v.loginBody }), c.login);
router.post("/refresh", c.refresh);
router.post("/logout", c.logout);

export default router;
```

```js
// src/routes/video.routes.js
import { Router } from "express";
import * as c from "../controllers/video.controller.js";
import * as v from "../validators/video.validator.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";

const router = Router();

router.get("/", validate({ query: v.listQuery }), c.listVideos);
router.get("/mine", requireAuth, validate({ query: v.listQuery }), c.listMyVideos); // before /:id
router.get("/:id", validate({ params: v.idParams }), c.getVideo);
router.post("/", requireAuth, validate({ body: v.createBody }), c.createVideo);
router.patch("/:id", requireAuth, validate({ params: v.idParams, body: v.updateBody }), c.updateVideo);
router.delete("/:id", requireAuth, validate({ params: v.idParams }), c.deleteVideo);

export default router;
```

```js
// src/controllers/auth.controller.js
import * as authService from "../services/auth.service.js";

const base = { httpOnly: true, secure: true, sameSite: "lax" };
const access = { ...base, path: "/" };
const refreshOptions = { ...base, path: "/api/v1/auth" };
const DAY = 24 * 60 * 60 * 1000;

const setCookies = (res, { accessToken, refreshToken }) => {
  res.cookie("accessToken", accessToken, { ...access, maxAge: 15 * 60 * 1000 });
  res.cookie("refreshToken", refreshToken, { ...refreshOptions, maxAge: 7 * DAY });
  res.json({ success: true });
};

export const register = async (req, res) =>
  res.status(201).json({ success: true, data: await authService.register(req.validated.body) });

export const login = async (req, res) => setCookies(res, await authService.login(req.validated.body));

export const refresh = async (req, res) =>
  setCookies(res, await authService.refresh(req.cookies.refreshToken));

export const logout = async (req, res) => {
  await authService.logout(req.cookies.refreshToken);
  res.clearCookie("accessToken", access);
  res.clearCookie("refreshToken", refreshOptions);
  res.sendStatus(204);
};
```

```js
// src/controllers/video.controller.js
import * as videoService from "../services/video.service.js";

const send = (res, data, status = 200) => res.status(status).json({ success: true, data });

export const listVideos = async (req, res) =>
  res.json({ success: true, ...(await videoService.list(req.validated.query)) });

export const listMyVideos = async (req, res) =>
  res.json({ success: true, ...(await videoService.listMine(req.user.id, req.validated.query)) });

export const getVideo = async (req, res) =>
  send(res, await videoService.getOne(req.validated.params.id));

export const createVideo = async (req, res) =>
  send(res, await videoService.create(req.validated.body, req.user.id), 201);

export const updateVideo = async (req, res) => {
  const { params, body } = req.validated;
  send(res, await videoService.update(params.id, req.user.id, body));
};

export const deleteVideo = async (req, res) => {
  await videoService.remove(req.validated.params.id, req.user.id);
  res.sendStatus(204);
};
```

```js
// src/services/auth.service.js
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { User } from "../models/user.model.js";
import { Session } from "../models/session.model.js";
import { ApiError } from "../utils/ApiError.js";
import { sha256, signAccess, signRefresh } from "../utils/tokens.js";

const DUMMY_HASH = bcrypt.hashSync("dummy-password", 10);
const expiry = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
const denied = () => new ApiError(401, "Please log in again");

const readRefresh = (token) => {
  try {
    return jwt.verify(token, process.env.REFRESH_TOKEN_SECRET);
  } catch {
    throw denied();
  }
};

export const register = async ({ name, email, password }) => {
  const user = await User.create({ name, email, password: await bcrypt.hash(password, 10) });
  return { id: user.id, name: user.name, email: user.email };
};

export const login = async ({ email, password }) => {
  const user = await User.findOne({ email }).select("+password");
  const match = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
  if (!user || !match) throw new ApiError(401, "Invalid email or password");

  const sid = new mongoose.Types.ObjectId();
  const refreshToken = signRefresh(user.id, sid.toString());
  await Session.create({ _id: sid, userId: user._id, tokenHash: sha256(refreshToken), expiresAt: expiry() });
  return { accessToken: signAccess(user), refreshToken };
};

export const refresh = async (oldToken) => {
  const { sub, sid } = readRefresh(oldToken);
  const user = await User.findById(sub);
  if (!user) throw denied();

  const refreshToken = signRefresh(user.id, sid);
  const session = await Session.findOneAndUpdate(
    { _id: sid, tokenHash: sha256(oldToken), expiresAt: { $gt: new Date() } },
    { tokenHash: sha256(refreshToken), expiresAt: expiry() }
  );
  if (!session) {
    await Session.deleteOne({ _id: sid }); // replaced token used again
    throw denied();
  }
  return { accessToken: signAccess(user), refreshToken };
};

export const logout = async (token) => {
  try {
    await Session.deleteOne({ _id: readRefresh(token).sid });
  } catch (err) {
    if (err.status !== 401) throw err; // an invalid token is already logged out
  }
};
```

```js
// src/services/video.service.js
import { Video } from "../models/video.model.js";
import { ApiError } from "../utils/ApiError.js";

const found = (video) => {
  if (!video) throw new ApiError(404, "Video not found");
  return video;
};

const paginate = async (filter, { page, limit }) => {
  const [data, total] = await Promise.all([
    Video.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Video.countDocuments(filter),
  ]);
  return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};

export const list = (query) => paginate({ status: "published" }, query);
export const listMine = (owner, query) => paginate({ owner }, query);

export const getOne = async (id) =>
  found(await Video.findOne({ _id: id, status: "published" }).lean());

export const create = (data, owner) => Video.create({ ...data, owner });

export const update = async (id, owner, data) =>
  found(
    await Video.findOneAndUpdate({ _id: id, owner }, data, {
      returnDocument: "after",
      runValidators: true,
    })
  );

export const remove = async (id, owner) => {
  found(await Video.findOneAndDelete({ _id: id, owner }));
};
```

## 5. API versioning

A version number in the URL lets you change the API without breaking apps that already use it.

**Example:** v1 returns `title` and you want to rename it to `name`. Changing v1 would break apps still reading `title`, so release the change as v2 and keep v1 running.

```js
app.use("/api/v1/videos", videoRoutesV1); // old apps
app.use("/api/v2/videos", videoRoutesV2); // new apps
```

| Change | New version needed? |
|---|---|
| Add a new route | No |
| Add an optional request field | No |
| Add a response field | Usually no |
| Rename or remove a field | Yes |
| Change a field's type | Yes |
| Make an optional field required | Yes |

**Rules**

- Start with `/api/v1`.
- Create a new version only for breaking changes.
- Share models and services. Copy only the routes, validators or controllers that differ.
- Tell clients before removing an old version, and check that nobody still uses it.
- Keep tests for every version that is still running.
