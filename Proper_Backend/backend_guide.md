
# Proper Backend (central control)

Read this file first, for every backend task. Then open the guide for your task.

Stack: Node.js 20.12+, Express 5, MongoDB with Mongoose, Zod, Vitest.

## 1. Which guide to use

| Your task                                                 | Read                                                            |
| --------------------------------------------------------- | --------------------------------------------------------------- |
| Register, login, logout, tokens, cookies, sessions, roles | [auth-flow.md](auth-flow.md)                                     |
| Write or change a model, query or database update         | [database-writing-guidelines.md](database-writing-guidelines.md) |
| Add or change a route, controller, service or API version | [api-writing-guidelines.md](api-writing-guidelines.md)           |
| Validate input, throw or handle errors, start the server  | [error-handling-guidelines.md](error-handling-guidelines.md)     |
| Write or run tests, check work before merge or deploy     | [testing-guidelines.md](testing-guidelines.md)                   |

A task often needs more than one guide:

| Example task                        | Read, in this order                    |
| ----------------------------------- | -------------------------------------- |
| New feature (for example, comments) | database, API, error handling, testing |
| New route on an existing model      | API, error handling, testing           |
| Change to login or permissions      | auth, error handling, testing          |
| Bug fix                             | the guide for that area, then testing  |

## 2. Rules for every task

- **Use feature-based modules.** Every feature lives in `src/modules/<feature>/`. Don't create top-level `models/`, `routes/`, `controllers/`, `services/` or `validators/` folders.
- If a guide conflicts with this file, follow this file and tell the user.
- The code in the guides is an example (users and videos). Keep its pattern and use the project's own names.
- Use `"type": "module"` in `package.json`, and `import`/`export` in every file.
- The database connection lives in `src/config/db.js`. `server.js` does the connecting.
- Never commit `.env`. Keep variable names, without real values, in `.env.example`.
- Never store plain passwords or tokens, only their hashes.
- Never pass raw `req.body` to the database.
- Write tests with the code, and run them before you say the task is done.

## 3. Folder structure (feature-based)

```
Server/
├── src/
│   ├── modules/             # one folder per feature
│   │   ├── auth/
│   │   │   ├── auth.routes.js
│   │   │   ├── auth.controller.js
│   │   │   ├── auth.service.js
│   │   │   ├── auth.validator.js
│   │   │   ├── auth.tokens.js
│   │   │   └── session.model.js
│   │   ├── user/
│   │   │   └── user.model.js
│   │   └── video/
│   │       ├── video.routes.js
│   │       ├── video.controller.js
│   │       ├── video.service.js
│   │       ├── video.validator.js
│   │       └── video.model.js
│   ├── config/              # shared: DB connection, environment
│   ├── constants/           # shared: fixed values
│   ├── middlewares/         # shared: auth, role, validate, error
│   ├── utils/               # shared: ApiError and helpers
│   ├── app.js               # Express setup, mounts module routes
│   └── server.js            # connects to DB and starts the server
├── tests/
├── .env                     # secrets (never commit this)
├── .env.example
├── .gitignore
└── package.json
```

## 4. Where new files go

Decide in this order:

1. Does it belong to one feature? Put it in `src/modules/<feature>/`.
2. Is the feature new? Create a new module folder, named in the singular (`comment/`).
3. Is it used by several features and owned by none? Put it in `config/`, `constants/`, `middlewares/` or `utils/`.

| File in a module            | Its work                                        |
| --------------------------- | ----------------------------------------------- |
| `<feature>.routes.js`     | Maps URLs to controllers                        |
| `<feature>.controller.js` | Receives the request and sends the response     |
| `<feature>.service.js`    | Business logic, database and external API calls |
| `<feature>.validator.js`  | Checks incoming data                            |
| `<name>.model.js`         | Mongoose schema                                 |

Module rules:

- Create only the files the feature needs.
- A module may import another module's service or model, never its controller or routes.
- Two modules must not import each other.
- `app.js` only mounts each module's routes.
- In an existing layered project, don't move old files unless the user asks. Tell the user about the mismatch.
