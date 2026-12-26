# Error Handling and Validation Guide (Express 5 + Zod)

## 1. Flow

```
Request → auth → validation → controller → service → model → response
            │         │            │           │        │
            └─────────┴────── throw / next(err) ────────┘
                                   ↓
                            error middleware → JSON error
```

## 2. Rules

- Validate body, params and query before the controller. Use only `req.validated`.
- Zod checks requests. Mongoose checks stored data. Keep both.
- Throw `ApiError` for expected failures.
- Handle errors in one place. Don't `try`/`catch` in every controller.
- Express 5 forwards rejected async handlers. Errors inside callbacks or timers are not forwarded.
- Every error returns `{ success: false, message }`. Validation errors also return an `errors` array.
- Log server errors, never send their details to the client. Never log passwords or tokens.

| Problem | Status |
|---|---|
| Invalid input, bad JSON, Mongoose validation or cast error | 400 |
| Not logged in | 401 |
| Wrong role | 403 |
| Missing record or route | 404 |
| Duplicate (`11000`) | 409 |
| Body too large | 413 |
| Too many requests (sent by the rate limiter) | 429 |
| Anything unexpected | 500 |

## 3. Error code

```js
// src/utils/ApiError.js
export class ApiError extends Error {
  constructor(status, message, errors) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}
```

```js
// src/middlewares/error.middleware.js
import { ApiError } from "../utils/ApiError.js";

export const notFound = (req, res, next) => next(new ApiError(404, "Route not found"));

export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);

  let status = err.status || 500;
  let message = err.message;

  if (err.type === "entity.parse.failed") message = "Invalid JSON";
  else if (err.code === 11000) [status, message] = [409, "Already exists"];
  else if (err.name === "ValidationError" || err.name === "CastError")
    [status, message] = [400, "Invalid data"];

  if (status >= 500) {
    console.error(err);
    message = "Something went wrong";
  }
  res.status(status).json({ success: false, message, errors: err instanceof ApiError ? err.errors : undefined });
};
```

Register `notFound` after all routes and `errorHandler` last.

## 4. Validation code

```js
// src/middlewares/validate.middleware.js
import { ApiError } from "../utils/ApiError.js";

export const validate = (schemas) => (req, res, next) => {
  const errors = [];
  req.validated = {};

  for (const [key, schema] of Object.entries(schemas)) {
    const result = schema.safeParse(req[key] ?? {});
    if (result.success) req.validated[key] = result.data;
    else
      errors.push(
        ...result.error.issues.map((i) => ({ field: i.path.join(".") || key, message: i.message }))
      );
  }

  next(errors.length ? new ApiError(400, "Validation failed", errors) : undefined);
};
```

```js
// src/validators/video.validator.js
import { z } from "zod";

export const idParams = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id"),
});

export const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const createBody = z.object({
  title: z.string().trim().min(1).max(120),
  videoUrl: z.string().url().regex(/^https?:\/\//i, "Only http and https links are allowed"),
  status: z.enum(["draft", "published"]).optional(),
});

export const updateBody = createBody
  .partial()
  .refine((data) => Object.keys(data).length > 0, "Nothing to update");
```

```js
// src/validators/auth.validator.js
import { z } from "zod";

const email = z.string().trim().toLowerCase().email();
const password = z
  .string()
  .refine((value) => Buffer.byteLength(value) <= 72, "Password is too long");

export const registerBody = z.object({
  name: z.string().trim().min(1).max(80),
  email,
  password: z.string().min(8).pipe(password),
});

export const loginBody = z.object({
  email,
  password: z.string().min(1).pipe(password),
});
```

Throwing from a service:

```js
if (!video) throw new ApiError(404, "Video not found");
```

## 5. Starting the server and crashes

All `import` lines run before the rest of a file. So the environment is loaded in its own file, imported first.

```js
// src/config/env.js
try {
  process.loadEnvFile(); // Node 20.12+
} catch (err) {
  if (err.code !== "ENOENT") throw err; // hosts without a .env file set variables themselves
}
```

```js
// src/config/db.js
import mongoose from "mongoose";

export const connectDB = () => mongoose.connect(process.env.MONGODB_URI);
```

After an uncaught error, log it and exit. Let your host or process manager restart the app.

```js
// src/server.js
import "./config/env.js"; // must come before app.js
import { app } from "./app.js";
import { connectDB } from "./config/db.js";

process.on("uncaughtException", (err) => {
  console.error(err);
  process.exit(1);
});
process.on("unhandledRejection", (err) => {
  console.error(err);
  process.exit(1);
});

await connectDB();
app.listen(process.env.PORT || 4000);
```
