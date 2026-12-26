# Backend Auth Flow (Express + MongoDB)

The code for this flow is in [api-writing-guidelines.md](api-writing-guidelines.md).

## Build order

1. Setup: `app.js`, `server.js`, `config/db.js`, `config/env.js`
2. Model: `models/user.model.js` (name, unique email, password hash, role), `models/session.model.js` (userId, tokenHash, expiresAt)
3. Helpers: `utils/ApiError.js`, `utils/tokens.js`
4. Validation: `validators/auth.validator.js`, `middlewares/validate.middleware.js`
5. Logic: `services/auth.service.js`
6. Controllers: `controllers/auth.controller.js`
7. Routes: `routes/auth.routes.js`
8. Protection: `middlewares/auth.middleware.js`, `middlewares/role.middleware.js`
9. Errors: `middlewares/error.middleware.js`

## Request flows

- **Register** (`POST /api/v1/auth/register`): validate, hash password, create user. No separate duplicate check: the unique index rejects duplicates, and error code `11000` becomes a 409.
- **Login** (`POST /api/v1/auth/login`): find user with `.select("+password")`, run bcrypt compare, generate the session ID, create tokens, save the session with that ID and the refresh token's SHA-256 hash, set cookies.
- **Protected route**: verify the access token, set `req.user` (id and role), continue.
- **Refresh** (`POST /api/v1/auth/refresh`): verify the refresh token, then rotate as below.
- **Logout** (`POST /api/v1/auth/logout`): verify the refresh cookie (no access token needed), delete that session, clear cookies using the same path.

## Sessions and rotation

One session document per device. A TTL index on `expiresAt` lets MongoDB remove expired sessions. The refresh token carries the session ID (`sid`) and a random `jti`, so every token is unique.

The session ID is needed inside the token before the session is saved, so generate it first with `new mongoose.Types.ObjectId()`.

Rotation is atomic: the update matches only if the old hash is still the current one. A validly signed token that no longer matches is treated as reuse, and that session is deleted.

The frontend must send only one refresh request at a time, including across tabs. Otherwise two honest requests look like reuse and end the session.

## Login timing

Always run a bcrypt compare, against a dummy hash if the user does not exist. Create the dummy hash once at startup, with the same cost factor as real password hashes.

## Input rules

- Lowercase and trim emails (in the validator and the schema).
- Register: password of at least 8 characters and at most 72 bytes.
- Login: password required, at most 72 bytes. No minimum, so a later rule change does not lock out older users.
- Save only validated data, never raw `req.body`.
- `password` has `select: false`. `role` defaults to `user`.
- Change a password only with `doc.save()` or by hashing it in the service first.

## Security rules

- Use separate secrets for access and refresh tokens.
- Access token lasts about 15 minutes, refresh token about 7 days.
- Cookies use `httpOnly`, `secure` and a suitable `sameSite`. `sameSite: "none"` needs CSRF protection.
- Limit the refresh cookie's path to `/api/v1/auth`.
- Set CORS `origin` to the exact frontend URL, with `credentials: true`.
- Never return password or token hashes. Never accept `role` from the register request.
- Rate limit login and register.
- Login uses one error message: "Invalid email or password".
- Hash refresh tokens with SHA-256, not bcrypt. bcrypt reads only the first 72 bytes, so different JWTs for the same user can match.

## Known limitations

- Register reveals whether an email exists. Accepted for now. Hiding it needs email verification. Rate limiting only slows enumeration.
- Logout does not revoke the access token. A copied token works until it expires (up to 15 minutes). Logout only stops it from being refreshed.
- A role change takes effect when the access token is renewed (up to 15 minutes).

## Later

- Email verification (then close the register leak)
- Forgot and reset password
