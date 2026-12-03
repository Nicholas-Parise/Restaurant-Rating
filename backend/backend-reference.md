# Backend Info

Directory: `backend/`
Purpose: Express API for Deglazd, a restaurant discovery, rating, review, and social application.

This document describes the implementation of the Deglazd backend. It is an implementation reference, not a replacement for the source code.

## 1. Backend overview

### Runtime and build

- Node.js 20 is used by the backend Docker build.
- Express 5 provides the HTTP API.
- TypeScript files are compiled with `tsc`.
- `npm run build` runs `tsc` and copies `emailtemplates` into `dist/emailtemplates`.
- `npm start` runs `node dist/server.js`.
- The server listens on port `3000`.
- PostgreSQL is accessed through `pg` and a shared connection pool.
- PostGIS provides geographic queries; `pg_trgm` supports fuzzy text matching; `unaccent` is installed by the database creation script.
- Environment variables are loaded through `dotenv`.

Relevant package dependencies include `express`, `pg`, `bcryptjs`, `jsonwebtoken`, `passport`, `passport-google-oauth20`, `multer`, `sharp`, `stripe`, `@aws-sdk/client-sesv2`, `nodemailer`, `html-to-text`, `express-rate-limit`, `cors`, `cookie-parser`, and `typescript`.

### Request lifecycle

`server.js` creates an HTTP server from the Express application exported by `rest.js`.

`rest.js` installs the following application-wide middleware, in order:

1. `bodyParser.json()`
2. `express.json()`
3. `express.text({ type: "text/plain" })`
4. `cookie-parser`
5. `trust proxy` set to `2` (the source comment says Cloudflare/CDN plus Traefik)
6. CORS with an explicit allow-list of local development and Deglazd production origins, credentials enabled, and GET/POST/PUT/DELETE/OPTIONS methods
7. `responseFormatter`

The response formatter wraps `res.json` and recursively rewrites string values beginning with `/uploads/` into absolute URLs using `BACKEND_URL`. It applies to JSON responses, not arbitrary `res.send` responses or XML sitemap output.

Mounted route prefixes:

| Prefix | Router |
|---|---|
| `/reviews` | `routes/reviews.ts` |
| `/restaurants` | `routes/restaurant.ts` |
| `/auth` | `routes/auth.ts` |
| `/users` | `routes/users.ts` |
| `/notifications` | `routes/notifications.ts` |
| `/friends` | `routes/friends.ts` |
| `/bookmarks` | `routes/bookmarks.ts` |
| `/favourites` | `routes/favourites.ts` |
| `/lists` | `routes/lists.ts` |
| `/reports` | `routes/reports.ts` |
| `/contacts` | `routes/contacts.ts` |
| `/categories` | `routes/categories.ts` |
| `/uploads` | Express static file serving from `uploads/` |
| `/webhooks` | `routes/webhooks.ts` |
| `/health` | Inline health endpoint |
| `/sitemap.xml` | `routes/sitemap-index.ts` |
| `/` | `routes/sitemap-page.ts` |

There is no global error handler. Instead there are endpoint-specific handlers that catch their own database/runtime errors. Express default error handling therefore only applies to errors that escape route/middleware handlers.

### Authentication and permissions

`middleware/authenticate.ts` accepts a session token from either:
- The `session` cookie; or
- The `Authorization` header using the `Bearer <token>` form (the token is only for dev testing and is not used in production)

The cookie takes precedence if both are supplied. The middleware verifies the JWT using `SECRET_KEY`, then checks that the token and decoded `userId` have a matching row in `sessions`. On success it attaches:
- `req.user`: decoded JWT payload, normally including `userId`, `email`, and `name`
- `req.token`: the accepted token

Authentication responses:
- `401`: no token supplied.
- `403`: session row missing, or JWT invalid/expired/not yet valid. Invalid JWT sessions are best-effort deleted from `sessions`.
- `500`: unexpected verification/database failure.

`middleware/requirePermission.ts` is normally used after authentication. It reads the current `users.permissions` value. Its default required permission is `user`.
- `admin` passes every permission requirement.
- `moderator` passes `moderator` and `user`.
- `user` passes `user`.
- `banned`, missing/unsupported permissions, or insufficient role returns `403`.
- Missing user returns `404`.
- Database/helper failure returns `500`.

Important: The route middlewares: `authenticate` and `requirePermission` can terminate the request before the endpoint handler runs.

## 2. Database

### Connection

`utils/db.js` creates one `pg.Pool` using `process.env.DATABASE_URL`. At module load it runs `connectWithRetry()`, which repeatedly executes `SELECT 1` until the database responds, sleeping five seconds between failures.

The module exports:
- `query(text, params)`: runs a parameterized query using the pool.
- `connect()`: checks out a client for explicit transactions.

### Schema bootstrap

The schema is defined in the repository-level `db-init/000-Create-DB.sql` rather than inside `backend/database/`. It enables:
- `postgis`
- `pg_trgm`
- `unaccent`

See `backend/database/database-reference.md` for more details.

### Data import and geographic data

Data is imported from a Open Street Maps export. Lua and Python is used to normalize and clean up the data. Restaurant records use externally sourced IDs and are connected to normalized `locations` rows.

The restaurant search endpoint joins `restaurants`, `locations`, `restaurant_cats`, and `categories`, using PostGIS geography operations.

## 3. Utilities

### `utils/db.js`

Shared PostgreSQL pool described above. All route modules import this wrapper rather than creating independent pools. Does allow for transactions by exposing ability for same connection.

### `utils/util.ts`

Exports:
- `getUserId(username, res)`: Given a username gets the corresponding `users.id`. Sends `404 { message: "User not found" }` if absent; sends `500 { message: "Error retrieving user data" }` on query failure; otherwise returns the numeric ID.
- `deleteImage(picture)`: deletes only paths under `/uploads/`; ignores empty paths and `/assets/placeholder-avatar.png`; logs missing files and suppresses ENOENT.
- `maxString(str, max)`: returns no value for empty input; otherwise truncates to the maximum length.
- `isEmail(email)`: validates a basic email address using a regular expression.
- `getUserPermissions(id)`: Given a `user.id` will return `users.permissions`; returns null for no user; rethrows query errors.
- `isBanned(permission)`: true only for `banned`.
- `isValidUsername(username)`: allows only ASCII letters, digits, hyphen, and underscore.
- `generateUniqueToken()`: generates a six-character token using `crypto.randomInt` from a Safe Alphabet (removing 'I' and 'O' since both can look like numbers).
- `isNumeric(value)`: accepts finite numbers or non-empty numeric strings.

## 4. Middleware and supporting services

### `authenticate.ts`

JWT plus database-session authentication. See Authentication and permissions above. The database session check means a correctly signed JWT is not sufficient by itself; its token must also exist in `sessions`.

### `requirePermission.ts`

Permission gate. Routes normally call `requirePermission()` for a regular user action, or `requirePermission('moderator')` for moderator-only operations. Admins pass all checks.

### `createNotification.js`

Internal helper, not an HTTP route. Signature:

`createNotification(userIDs, title, body, url)`

It accepts a non-empty array of user IDs, creates one unread notification per user with a single parameterized INSERT, and logs database errors instead of throwing them back to the caller. An empty or invalid ID array is ignored.

### `responseFormatter.js`

Wraps `res.json` and recursively prefixes `/uploads/...` values with `BACKEND_URL`. This is why API image paths may be absolute even when database values are relative.

### `upload.js`

Multer memory-storage upload middleware:
- Expects one multipart file field named `picture`.
- Maximum file size is 5 MB.
- Accepts JPEG, PNG, and GIF MIME types.
- Uses `sharp` to resize/crop to 512 by 512 and save JPEG at quality 90.
- Chooses a destination based on `req.baseUrl`: users, restaurants, items, or misc.
- Creates the destination directory if needed.
- Names files using authenticated user ID and current timestamp.
- Sets `req.file.filename` and `req.filePath`.

Upload errors:
- `400` for size limit, unexpected field, unsupported MIME type, or other Multer/file validation errors.
- `500` for image processing failure.

The users route uses this middleware at `POST /users/upload`.

### `oauth.js`

Configures Passport Google OAuth 2.0:
- Finds an existing account by `google_id`.
- If absent, checks for an existing account by email and links the Google ID.
- Otherwise creates a user with a generated temporary username, Google name/picture, notifications enabled, and `pro=false`.
- The generated username is based on the email local-part plus a random four-digit suffix.
- The auth router imports this module to register the strategy.

### `sendEmail.js`

Uses Nodemailer with AWS SES v2. Converts HTML to text when no text body is supplied. Before sending, it normalizes the recipient email and checks `email_suppression`:
- No suppression row: sending is allowed.
- `complained` or `bounced`: sending is blocked.
- `temporary`: retry is allowed only while retry count is below four and at least ten minutes have elapsed since the last update.

The helper throws when suppression prevents sending or when the mail transport fails.

### Environment configuration

Environment variable names include:
- `DATABASE_URL`
- `SECRET_KEY`
- `STATUS`
- `BACKEND_URL`
- `FRONTEND_URL`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `STRIPE_SECRET_KEY`
- `AWS_REGION`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`

Deployment environment must provide the appropriate values.

## 5. Routes and endpoint reference

Conventions:
- All paths below are absolute API paths, including their mount prefix.
- `None` means no endpoint-specific middleware is attached. Application-wide middleware still runs.
- Request inputs are separated into path parameters, query parameters, and JSON body or multipart fields.
- `Required` reflects explicit handler validation or the SQL/API contract where apparent. `Optional` means the handler accepts omission or uses a default.
- `200`, `400`, and `500` are documented separately as requested. Other meaningful statuses actually returned by the code (for example 201, 401, 403, 404, and 409) are also recorded.
- The code does not have a universal error schema. Some endpoints use JSON objects; others use plain text or a JSON array.
- Where a `500` is listed as possible, it means a caught database, filesystem, provider, or other unexpected runtime error in that handler. Exact message bodies are shown when the source specifies them.
- No endpoint should be assumed to return a `400` if it does not explicitly do so.

### 5.1 Authentication: `/auth`

#### `POST /auth/register`

- Middleware: None.
- Inputs (JSON):
  - `email` (string, required): valid email format.
  - `password` (string, required): hashed with bcrypt cost 10.
  - `username` (string, required): only letters, digits, `-`, `_`; must not be in banned username list.
  - `bio` (string, optional).
  - `notifications` (boolean, optional; database expression defaults to true).
  - `acceptTerms` (boolean, required and must be truthy).
  - `ageConsent` (boolean, required and must be truthy).
- Success: `201 { message, user }`; `user` contains `username`, `email`.
- `400`: missing required fields, terms not accepted, age consent missing, invalid email, invalid field types, invalid username format, or banned username.
- `409`: if email or username violates a unique constraint.
- `500`: registration/database/notification path throws; `{ message: "Error registering user" }`.

#### `POST /auth/login`

- Middleware: None.
- Inputs (JSON):
  - `email` (string, required).
  - `password` (string, required).
- Success: `200 { message: "Login successful", token, username, name, email, picture, permissions }`. token is only included if it is test enviroment. id and password is always removed before response. Also sets an HTTP-only `session` cookie with a seven-day max age.
- `400`: email or password missing.
- `401`: for unknown email or bad password. `{ message: "Email or password incorrect" }`
- `500`: query, bcrypt, JWT, session insert, or other failure; `{ message: "Error logging in" }`.

#### `POST /auth/logout`

- Middleware: `authenticate`.
- Inputs: session cookie or Bearer token; no body fields.
- Success: `200 { message: "Logout successful" }`; deletes token from `sessions` and clears cookie.
- `401` if no token (authenticate handles this for us).
- `500`: delete/session failure; `{ message: "Error logging out" }`.

#### `GET /auth/me`

- Middleware: `authenticate`.
- Inputs: authenticated session; no query/body.
- Success: `200` user object with `name`, `username`, `email`, `picture`, `bio`, `setup`, `permissions`, and computed `oauth`.
- `404 { message: "User not found" }`: if user row no longer exists.
- `500`: `{ message: "Internal server error" }`.

#### `GET /auth/username/:username`

- Middleware: None.
- Inputs:
  - Path `username` (string, required).
- Success: `200 { message: "valid username" }`.
- `400`: if username is missing
- `401`: username already exists, is banned, or fails allowed-character validation.
- `500`: `{ message: "Internal server error" }`.

#### `POST /auth/forgot-password`

- Middleware: `forgotLimiter` (100 requests per 15 minutes per IP).
- Inputs (JSON):
  - `email` (string, required).
- Success: no successful `200` path is currently active. The email-sending call is commented out.
- `400`: not used.
- Other: `401` if email is missing; `404` if account does not exist or is a Google OAuth account.
- `500`: after creating a reset token, current implementation commits and returns `500 { message: "Email sending is not setup" }`; also returned for token generation exhaustion or unexpected errors. The generated token may remain in `sessions` because the code commits before returning the setup error.

#### `POST /auth/reset-password`

- Middleware: `forgotLimiter` (100 requests per 15 minutes per IP).
- Inputs (JSON):
  - `email` (string, required).
  - `otc` (string, required): six-character one-time code from `sessions`.
  - `password` (string, required): new password; hashed with bcrypt cost 10.
- Success: `200 { message: "Password updated successfully." }`; updates password and deletes all sessions for that user.
- `400`: missing email, invalid/missing token, email does not match token owner, or token older than 15 minutes. Error: `{ error: "Account not found, or invalid token." }`.
- `500`: unexpected database/hash/transaction failure; `{ error: "Internal Server Error" }`.

#### `GET /auth/google`

- Middleware: `passport.authenticate('google', { scope: ['profile', 'email'] })`.
- Inputs: none from the application client; initiates the Google OAuth redirect.
- Success: redirects to Google; no JSON `200` response is expected.
- `400`: not explicitly handled by this route.
- `500`: not explicitly handled by this route; Passport/provider errors use Passport/Express behavior.

#### `GET /auth/google/callback`

- Middleware: `passport.authenticate('google', { session: false })`.
- Inputs: OAuth callback query parameters managed by Passport/Google; no application JSON body.
- Success: creates a seven-day JWT session and cookie, then redirects to `${FRONTEND_URL}/complete-profile` if `user.setup` is false, otherwise `${FRONTEND_URL}/home`.
- `400`: not explicitly handled.
- `500`: caught callback/session failure redirects to `${FRONTEND_URL}/login?error=oauth`. Passport authentication failures may be handled before the callback handler.

### 5.2 Users: `/users`

#### `GET /users/`
- Get logged in users profile
- Middleware: `authenticate`.
- Inputs: authenticated session.
- Success: `200 { user }`, with username, email, name, bio, picture, pro, setup, notifications, permissions, created, updated.
- `404`: if no user row.
- `500`: `{ message: "Error retrieving user data" }`.

#### `PUT /users/`
- Update logged in users profile
- Middleware: `authenticate`, `requirePermission()`.
- Inputs (JSON; all optional update fields):
  - `email` (string, optional; must be valid if non-empty; changing it requires current password).
  - `name` (string, optional; truncated to 50 characters).
  - `password` (string, optional; current password, required when changing email or password).
  - `newPassword` (string, optional; new password, requires existing password).
  - `bio` (string, optional; truncated to 200 characters).
  - `notifications` (boolean, optional).
- Success: `200 { message: "Profile updated", user }`; returned user has id, email, name, picture, bio, notifications, created, updated.
- `400`: invalid field types, invalid email, or current password missing when changing email/password.
- `403`: incorrect current password; 
- `404`: user missing; 
- `409`: duplicate email.
- `500`: `{ message: "Error updating user profile" }`.

#### `PUT /users/complete`
- This route is to complete the profile and change the username of a Oauth User, this allows them to set their name and other preferences.
- Middleware: `authenticate`, `requirePermission()`.
- Inputs (JSON):
  - `username` (string, required by validation/username rules).
  - `password` (string, expected; hashed before update).
- Success: `200 { message: "Profile updated", user }`; returned user includes username, email, name, picture, bio, notifications, created, updated.
- `400`: invalid username type/format or invalid password type.
- `403`: if setup is already true; 
- `404`: user missing; 
- `409`: if unique constraint fails (message currently says email already in use).
- `500`: `{ message: "Error updating user profile" }`.

#### `POST /users/delete`
- Delete the logged in users account
- Middleware: `authenticate`.
- Inputs (JSON):
  - `password` (string, required).
- Success: `200 { message: "Account deleted successfully" }`; deletes profile image, cancels Stripe subscription if applicable, then deletes user.
- `400`: password missing.
- `403`: incorrect password. 
- `404`: user missing.
- `500`: `{ message: "Error deleting account" }`.

#### `GET /users/recent`
- Gets a supplied users most recently reviewed/rated restaurants
- Middleware: None.
- Inputs (query):
  - `username` (string, required).
  - `page` (number, optional; default 1).
  - `pageSize` (number, optional; default 10, capped at 100).
- Success: `200 { recents, totalrecents }`. Each recent item (restaurant): `{ id, slug, name, pictures, type }`.
- `400`: username missing.
- `404`: if username not found (from `getUserId`).
- `200 { message: "No recents" }`: on empty result.
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /users/search`
- Search though the DB with fuzzy search for a user that matches either the username or the name
- Middleware: None.
- Inputs (query):
  - `q` (string, optional): fuzzy search against username and name.
  - `page` (number, optional; default 1).
  - `pageSize` (number, optional; default 10, capped at 100).
- Success: `200 { page, pageSize, totalUsers, users }`.
- Each `users[]` item includes `username`, `name`, `picture`, and `total_count` (the no-query estimate or window count).
- `500`: plain text `Internal Server Error`.

#### `GET /users/:username`
- get specific user profile by username
- Middleware: None.
- Inputs:
  - Path `username` (string, required).
- Success: `200 { user, favourites, recents, reviews, totalReviews }`.
  - `user`: username, name, bio, picture, notifications, pro, permissions, created, updated.
  - `favourites[]`: `{ id, name, pictures, type, slug }`, limited to four.
  - `recents[]`: `{ id, name, pictures, type, slug }`, limited to ten latest review-associated restaurants.
  - `reviews[]`: review fields `id`, `restaurant_id`, `liked`, `visited`, `score`, `description`, `updated`, `created`, restaurant metadata `restaurant_name`, `pictures`, `type`, `slug`, `total_count`, and user `username`, `name`, `picture`.
- `400`: missing username.
- `404`: if user not found.
- `500`: `{ message: "Error retrieving user data" }`.

#### `POST /users/upload`
- upload logged in users new profile picture 
- Middleware: `authenticate`, `requirePermission()`, `uploadPicture`.
- Inputs:
  - Authenticated session.
  - Multipart form file field `picture` (optional at middleware level but required by route; image/jpeg, image/png, image/gif; max 5 MB).
- Success: `200 { message: "Profile picture updated!", imageUrl }`. The `imageUrl` is built from `BACKEND_URL` and saved upload path.
- `400`: no file uploaded; Multer size/field/MIME validation errors.
- `500`: image processing or database failure; `{ message: "Internal Server Error" }`.

### 5.3 Friends: `/friends`

#### `GET /friends/`
- get all friends of logged in user
- Middleware: `authenticate`.
- Inputs: authenticated session.
- `200 { user: friends[] }`: Success.
- Each item: `{ username, name, picture, status, created, direction }`; `direction` is `sent` or `received`.
- `200 { message: "no friends found" }`: Empty result.
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /friends/:username`
- get all friends of specific user by username
- Middleware: None.
- Inputs: path `username` (string, required).
- Success: `200 { user: friends[] }`, restricted to accepted friendships (status = 'accepted').
- Each item: `{ username, name, picture, status, created }`.
- `400`: missing username.
- `404`: if username target or authorized user not found.
- `500`: `{ message: "Error retrieving user data" }`.

#### `POST /friends/:username`
- Add a friendship request from logged in user (sender) to provided user (reciever)
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `username` (string, required), authenticated user is requester.
- `200`: Success, also creates a notification for the receiver.
- `400`: missing username.
- `401`: if friendship already exists or user tries to friend self; 
- `404`: if receiver/requester does not exist; 
- `409 { message: "Friend is already added" }`: for a unique-constraint conflict.
- `500`: `{ error: "Internal Server Error" }`.

#### `POST /friends/:username/accept`
- Accept a friendship request from provided user
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `username` (string, required), authenticated user is the recipient of initial friend request.
- `200`: success response after pending request is changed to accepted.
- `400`: missing username.
- `404` if the username lookup fails or there is no pending request from that user to the current user.
- `500`: `{ error: "Internal Server Error" }`.

#### `POST /friends/:username/deny`
- Reject a friendship request from provided user
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `username` (string, required), authenticated user is the recipient of initial friend request.
- `200`: success response after the pending friend request is denied/removed
- `400`: missing username.
- `404`: if the username lookup fails or there is no pending request from that user to the current user.
- `500`: `{ error: "Internal Server Error" }`.

#### `DELETE /friends/:username`
- Remove a friend (provided username)
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `username` (string, required).
- `200`: success response after removing friend.
- `400`: missing username or delete operation returns no rows.
- `404`: if friendship entry does not exist.
- `500`: `{ error: "Internal Server Error" }`.

### 5.4 Lists: `/lists`

#### `GET /lists/`
- Get logged in users lists
- Middleware: `authenticate`.
- Inputs (query): `page` number optional default 1; `pageSize` number optional default 10, capped at 100.
- Success: `200 { lists, totalLists, page, pageSize }`.
- Each list item: `{ id, name, description, created, owner_name, owner_username, total_count }`.
- Empty result: `200 { message: "No lists" }`.
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /lists/recommended`
- Get recommended lists (currently not doing any recommended logic/ranking)
- Middleware: None.
- Inputs: `page` and `pageSize` query numbers, optional; defaults 1 and 10, page size capped at 100.
- Success: `200 { id, name, description, created, owner_name, owner_username, total_count }`.
- Empty result: `200 { message: "No lists" }`.
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /lists/users/:username`
- Get provided users lists
- Middleware: None.
- Inputs: path `username` required; query `page` optional default 1; `pageSize` optional default 10, capped at 100.
- Success: `200 { id, name, description, created, owner_name, owner_username, total_count }`.
- Empty result: `200 { message: "No lists" }`.
- `400`: missing username.
- `404`: if username not found.
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /lists/search`
- Search though the DB with fuzzy search for a list that matches either the name or description
- Middleware: None.
- Inputs (query): `q` optional fuzzy query against list name/description; `page` optional default 1; `pageSize` optional default 10, capped at 100.
- Success: `200 { lists, totalLists, page, pageSize }`; each list item includes `{ id, name, description, created, owner_name, owner_username, total_count, sim }` with `sim` for fuzzy results.
- `500`: plain text `Internal Server Error`.

#### `GET /lists/:id`
- Get specific list entry
- Middleware: None.
- Inputs: path `id` (list ID; required).
- Success: `200 { lists, restaurants }`.
  - `lists` is an array containing the list row `{ id, name, description, created, owner_name, owner_username }`.
  - `restaurants[]`: `{ id, name, pictures, type, slug }`.
- `404 { message: "List not found" }`: if list not found.
- `500`: `{ message: "Error retrieving user data" }`.

#### `POST /lists/`
- Create a List
- Middleware: `authenticate`, `requirePermission()`.
- Inputs (JSON):
  - `name` (string, required).
  - `description` (string, optional; truncated to 200 characters).
- Success: `200 { list, message: "success" }`; list contains `{ id, name, description, created, owner_name, owner_username }`
- `400`: name missing.
- `404`: if insert returns no row.
- `500`: `{ error: "Internal Server Error" }`.

#### `PUT /lists/:list_id`
- Edit a list
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `list_id` (integer expected); JSON `name` (string, optional; max 50), `description` (string, optional; max 200).
- Success: `200 { list, message: "success" }`;  list contains `{ id, name, description, created }`
- `400`: if name or description is not supplied.
- `403`: if authenticated user does not own list; 
- `404`: if no list is found.
- `500`: `{ error: "Internal Server Error" }`.

#### `POST /lists/:list_id/:restaurant_id`
- Add restaurant to a list
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `list_id` and `restaurant_id` (integer IDs).
- Success: `200 "success"`.
- `403` if user does not own list; 
- `404`: if insert returns no row; 
- `409`: if restaurant already belongs to list.
- `500`: `{ error: "Internal Server Error" }`.

#### `DELETE /lists/:list_id/:restaurant_id`
- Remove restaurant from a list
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `list_id`, `restaurant_id` (integer IDs).
- Success: `200 "success"`.
- `403`: if user does not own list.
- `404`: if the membership could not be found. 
- `500`: `{ error: "Internal Server Error" }`.

#### `DELETE /lists/:list_id`
- Delete a list
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `list_id` (integer expected).
- Success: `200 "success"` (JSON string).
- `400`: not explicitly returned.
- `403`: if user does not own list.
- `404`: if the list could not be found.
- `500`: `{ error: "Internal Server Error" }`.
- Deleting the list cascades to `listed_restaurants`.

### 5.5 Reviews: `/reviews`

#### `GET /reviews/`
- Get logged in users reviews
- Middleware: `authenticate`.
- Inputs (query): `page` optional number default 1; `pageSize` optional number default 10, capped at 100.
- Success: `200 { page, pageSize, totalReviews, reviews }`.
- Each `reviews[]`: `{ id, restaurant_id, liked, visited, score, description, updated, created, name, username, picture }`.
- `500`: plain text `Internal Server Error`.

#### `GET /reviews/:username`
- Get provided users reviews
- Middleware: None.
- Inputs: path `username` required; query `restaurant` optional restaurant ID; `page` optional default 1; `pageSize` optional default 10, capped at 100.
- Success: `200 { page, pageSize, totalReviews, reviews }`.
Each `reviews[]`: `{ id, restaurant_id, liked, visited, score, description, updated, created, name, username, picture }`.
- When `restaurant` is supplied, review rows also include: `restaurant_name, pictures, type, slug`
- Other: `404 { message: "User not found" }`.
- `500`: plain text `Internal Server Error`.

#### `GET /reviews/restaurants/:restaurantId`
- Get all restaurants reviews
- Middleware: None.
- Inputs: path `restaurantId` required; query `page` optional default 1; `pageSize` optional default 10, capped at 100.
- Success: `200 { page, pageSize, totalReviews, reviews }`; 
- Each `reviews[]`: `{ id, restaurant_id, liked, visited, score, description, updated, created, name, username, picture }`. Endpoint only returns reviews where `visited=true`.
- `500`: plain text `Internal Server Error`.

#### `POST /reviews/`
- Create a review
- Middleware: `authenticate`, `requirePermission()`.
- Inputs (JSON):
  - `restaurant_id` (number/integer, required).
  - `score` (number or numeric string representing integer 0-10, required by validation).
  - `liked` (boolean, optional; defaults false in SQL).
  - `visited` (boolean, optional; defaults false in SQL).
  - `description` (string, optional).
- Success: `200` with an array containing the inserted review row (`id, restaurant_id, liked, visited, score, description, updated`).
- `400`: missing `restaurant_id`, or score missing, non-numeric, non-integer, or outside 0-10, or visited, liked or visited is not the right type.
- `500`: plain text `Internal Server Error`.
- Note: no validation of the optional boolean/string types is visible in this handler.

### 5.6 Restaurants: `/restaurants`

#### `GET /restaurants/`
- get restaurants
- Middleware: None.
- Inputs (query):
  - `page` number optional default 1.
  - `pageSize` number optional default 10, capped at 100.
  - `amount` number optional; `1` returns full restaurant rows, other values return compact rows.
- Success: `200 { restaurants, totalRestaurants, page, pageSize }`.
- Compact `restaurants[]`: `{ id, name, pictures, type, slug, total_count }`.
- Full rows include all restaurant table columns plus `total_count`.
- `500`: plain text `Internal Server Error`.

#### `GET /restaurants/search`
- Search though the DB with fuzzy search for a restaurant that matches the name, is nearby, or has the right tag
- Middleware: None.
- Inputs (query):
  - `q` string optional: fuzzy restaurant name term.
  - `lat` number optional.
  - `lng` number optional.
  - `rad` number optional, radius in kilometers; default 10 km (converted to meters).
  - `tags` string or repeated string array optional: category slugs.
  - `page` number optional default 1.
  - `pageSize` number optional default 10, capped at 100.
- Success: `200 { restaurants, totalRestaurants, page, pageSize }`; each item `{ id, name, pictures, type, slug, total_count }`.
- `400`: radius less than one meter after conversion/defaulting; plain text `radiusInMeters must be a positive number`.
- `500`: plain text `Internal Server Error`.
- Search behavior: when no q, tags, or both coordinate parameters are supplied, it uses a fast estimated total query. Otherwise it joins location/category tables and applies fuzzy name, geographic radius, and category filters. Coordinates are treated as a pair; incomplete coordinates disable distance filtering.

#### `GET /restaurants/popular`
- Get the top popular restaurants (to be fully implimented later)
- Middleware: None.
- Inputs: none.
- Success: `200 { restaurants, totalRestaurants }`; each item `{ id, name, pictures, type, slug, priority }`.
- `500`: plain text `Internal Server Error`.

#### `GET /restaurants/:restaurantId`
- Get individual restaurant & reviews 
- Middleware: None.
- Inputs: path `restaurantId` (integer, required).
- Success: `200 { restaurants, reviews }`.
  - `restaurants`: one restaurant object with all restaurant columns, address/location fields (`housenumber`, `addr`, `city`, `province`, `country`, `postalcode`, `lat`, `lon`), and `categories[]` objects `{ id, name, slug }`.
  - `reviews[]`: up to 20 visited reviews, each with review columns and user `name`, `username`, `picture`.
- `400`: invalid/non-integer restaurantId; `{ error: "Invalid restaurantId" }`.
- `404`: if restaurant is not found.
- `500`: plain text `Internal Server Error`.

#### `POST /restaurants/`
- Create a restaurant
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: no fields are read.
- Success: `200 { message: "Post submitted" }`.
- `400`: not used.
- `500`: plain text `Internal Server Error`.
- This is a placeholder handler; it does not yet insert a restaurant.

#### `PUT /restaurants/:restaurantId`
- Update individual restaurant 
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: path `restaurantId` (integer, required).
- Success: `200 { restaurants, reviews }`.
  - `restaurants`: one restaurant object with all restaurant columns, address/location fields (`housenumber`, `addr`, `city`, `province`, `country`, `postalcode`, `lat`, `lon`), and `categories[]` objects `{ id, name, slug }`.
- `400`: invalid/non-integer restaurantId; `{ error: "Invalid restaurantId" }`.
- `404`: if restaurant is not found.
- `500`: plain text `Internal Server Error`.

#### `DELETE /restaurants/:restaurantId`
- Update individual restaurant 
- Middleware: `authenticate`, `requirePermission('admin')`.
- Inputs: path `restaurantId` (integer, required).
- Success: `200 { success }`.
- `400`: invalid/non-integer restaurantId; `{ error: "Invalid restaurantId" }`.
- `404`: if restaurant is not found.
- `500`: plain text `Internal Server Error`.


### 5.7 Categories: `/categories`

#### `GET /categories/`
- get all the categories
- Middleware: None.
- Inputs: none.
- Success: `200 { categories: categories[] }`; each item `{ id, name, slug }`.
- `404 { error: "categories not found." }`: if table is empty.
- `500`: `{ error: "Internal Server Error" }`.

#### `GET /categories/:categoryId`
- get specific category
- Middleware: None.
- Inputs: path `categoryId` (integer expected; parsed with `parseInt`).
- Success: `200 { categories: category }`; category is the full selected row.
- `400`: malformed categoryId
- `404 { error: "category not found." }`: if category not found.
- `500`: `{ error: "Internal Server Error" }`.

#### `POST /categories/`
- Create category
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs (JSON):
  - `name` (string, required).
  - `description` (string, required).
- Success: `201 { message: "category created successfully", category }`; category is the inserted row.
- `400`: either required field missing.
- `401`: if insert failed. 
- `409 { error: "Category already exists" }:` on unique violation.
- `500`: `{ error: "Internal Server Error" }`.

#### `DELETE /categories/:categoryId`
- Create category
- Middleware: `authenticate`, `requirePermission('admin')`.
- Inputs: path `categoryId` (integer expected; parsed with `parseInt`).
- Success: `200 { message: "Category deleted successfully" }`; category is the deleted.
- `401`: if insert failed. 
- `404`: if category not found. 
- `500`: `{ error: "Internal Server Error" }`.

### 5.8 Favourites: `/favourites`

#### `GET /favourites/`
- Get logged in users favourite restaurants
- Middleware: `authenticate`.
- Inputs: authenticated session.
- Success: `200 { favourites, totalFavourites }`; each item `{ id, name, pictures, type, slug }`.
- Empty result: `200 { message: "No favourited restaurants" }`.
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /favourites/restaurants/:restaurant_id`
- see if logged in user favouited a specific restaurant
- Middleware: `authenticate`.
- Inputs: path `restaurant_id` (restaurant ID).
- Success: `200 { favourites, totalFavourites }`; array contains zero or one restaurant object `{ id, name, pictures, type, slug }`.
- Empty result: `200 { message: "No favourited restaurants" }`.
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /favourites/:username`
- get supplied users favourite restaurants
- Middleware: None.
- Inputs: path `username` required.
- Success: `200 { favourites, totalFavourites }`; each item `{ id, name, pictures, type, slug }`.
- Empty result: `200 { message: "No favourites" }`.
- `400`: missing username.
- `404`: if username not found.
- `500`: `{ message: "Error retrieving user data" }`.

#### `POST /favourites/:restaurant_id`
- add a restaurant to favourites
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `restaurant_id` (integer expected).
- Success: `201 "success"`.
- `400`: user already has four favourites; `{ error: "only 4 favourites allowed." }`.
- `404`: if insert returns no row;
- `409`: if restaurant is already favourited.
- `500`: `{ error: "Internal Server Error" }`.

#### `DELETE /favourites/:restaurant_id`
- remove a restaurant from favourites
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `restaurant_id`.
- Success: `200 "success"` (JSON string).
- `500`: `{ error: "Internal Server Error" }`.
- Note: Deleting a non-existent favourite still returns success. Since either way it is the same outcome.

### 5.9 Bookmarks: `/bookmarks`

#### `GET /bookmarks/`
- get logged in users bookmarked restaurants
- Middleware: `authenticate`.
- Inputs: authenticated session; optional query `restaurant` to restrict to one restaurant.
- Success: `200 { bookmarked, totalBookmarked }`; each item `{ id, name, pictures, type, slug }`.
- Empty result: `200 { message: "No bookmarked restaurants" }`.
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /bookmarks/:username`
- get provided users bookmarked restaurants
- Middleware: None.
- Inputs: path `username` required; query `page` optional default 1; `pageSize` optional default 10, capped at 100.
- Success: `200 { bookmarked, totalBookmarked }`; each item `{ id, name, pictures, type, slug }`.
- Empty result: `200 { message: "No bookmarked restaurants" }`.
- `400`: missing username.
- `404`: if username not found.
- `500`: `{ message: "Error retrieving user data" }`.

#### `POST /bookmarks/:restaurant_id`
- Add a bookmarked restaurant to logged in user
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `restaurant_id` (integer expected).
- Success: `200 "success"` (JSON string).
- `400`: not used.
- `404`: if insert returns no row; 
- `409`: if already bookmarked.
- `500`: `{ error: "Internal Server Error" }`.

#### `DELETE /bookmarks/:restaurant_id`
- Remove a bookmarked restaurant from logged in user
- Middleware: `authenticate`, `requirePermission()`.
- Inputs: path `restaurant_id`.
- Success: `200 "success"`
- `500`: `{ error: "Internal Server Error" }`.
- Deleting a non-existent bookmark still returns success.

### 5.10 Notifications: `/notifications`

#### `GET /notifications/`
- get all logged in users notifications
- Middleware: `authenticate`.
- Inputs (query): `page` optional number default 1; `pageSize` optional number default 10, capped at 100.
- Success: `200 { notifications }`.
- Each `notifications[]`: `{ id, title, body, url, is_read, created }`.
- `500`: `{ error: "Internal Server Error" }`.

#### `PUT /notifications/:id`
- update notification as read.
- Middleware: `authenticate`.
- Inputs: path `id` (notification ID); JSON `is_read` (boolean, required).
- Success: `200 { message: "notification updated successfully.", notifications }`; `notifications` is an array containing the updated row `{ id, body, url, is_read, created }`.
- `400`: `is_read` missing or not boolean.
- `403`: if notification does not belong to current user; 
- `404`: if update returns no row.
- `500`: `{ error: "Internal Server Error" }`.

#### `DELETE /notifications/:id`
- Delete Notification
- Middleware: `authenticate`.
- Inputs: path `id` (notification ID).
- Success: `200 { message: "notification deleted successfully." }`.
- `403`: if notification does not belong to current user.
- `404`: if no notification found.
- `500`: `{ error: "Internal Server Error" }`.
- Note: the handler checks ownership before deleting but does not check delete row count.

### 5.11 Reports: `/reports`

#### `GET /reports/`
- get all pending reports (limit of 50)
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: none.
- Success: `200 { reports }`; each item `{ target_type, target_id, report_count, last_reported_at, reason }`. Groups pending/reviewed reports, maximum 50, ordered by count and latest report.
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /reports/review/:reviewId`
- get specific reports along with the review itself
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: path `reviewId`.
- Success: `200 { reports, review }`.
  - `reports[]`: `{ reason, description, created, reporter }`.
  - `review`: review details including id, restaurant_id, liked, visited, score, description, updated, created, user name/username/picture, report_count.
- `404`: if report or review is not found
- `500`: `{ message: "Error retrieving user data" }`.

#### `GET /reports/user/:userReportId`
- get specific reports along with the user itself
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: path `userReportId` (user ID).
- Success: `200 { reports, user }`.
  - `reports[]`: `{ reason, description, created, reporter }`.
  - `user`: `{ username, name, bio, picture, report_count }`.
- `404`: if report or user is not found
- `500`: `{ message: "Error retrieving user data" }`.

#### `POST /reports/:type/:id/dismiss`
- dismiss a report of any type
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: path `type` (string, required; one of `review`, `user`, `list`); path `id` (target ID).
- Success: `200 { message: "success" }`; updates pending reports to dismissed and records reviewer/time.
- `400`: invalid/missing type; `{ error: "Invalid type" }`.
- `500`: `{ message: "Error retrieving user data" }`.

#### `POST /reports/review/:id/remove`
- Delete a review and mark report as resolved
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: path `id` (review ID).
- Success: `200 { message: "success" }`; transaction deletes review and marks its reports resolved.
- `400`: transaction failure; `{ message: "Error deleting review" }`.
- `500`: outer connection/setup failure; `{ message: "Error retrieving user data" }`.

#### `POST /reports/user/:username/ban`
- Ban user and mark report as resolved
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: path `username` (username).
- Success: `200 { message: "success" }`; changes target permission to banned, replaces display name/bio, resolves reports, and deletes profile image.
- `400`: cannot ban admin; moderator can only be banned by admin; transaction failure `{ message: "Error banning user" }`.
- `404 { message: "User cannot be found" }`: if user not found.
- `500`: `{ message: "Error retrieving user data" }`.

#### `POST /reports/`
- create a report on a target and a given id.
- Middleware: `authenticate`.
- Inputs (JSON):
  - `target_type` (string, required; `review`, `user`, or `list`).
  - `target_id` (string or number, required; for users expects a username string, for reviews/lists an ID).
  - `reason` (string, required; `spam`, `harassment`, `hate`, `nudity`, `violence`, `misinformation`, `other`).
  - `description` (string, optional).
- Success: `201 { message: "Report submitted" }`. Duplicate reporter/target submissions are ignored by `ON CONFLICT DO NOTHING` but still return success.
- `400`: invalid target type or reason; self-reporting a user.
- `404 { error: "Target not found" }`.
- `500`: `{ error: "Server error" }`.

### 5.12 Contacts: `/contacts`

#### `GET /contacts/`
- Get all pending contacts (max 50)
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: none.
- Success: `200 { contacts }`; each item is a full contacts row, maximum 50, pending/reviewed, newest first.
- `500`: `{ message: "Error retrieving contacts" }`.

#### `GET /contacts/:contactId`
- get specific contact message and mark as read.
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: path `contactId`.
- Success: `200 { contacts }`; `contacts` is an array containing the matching full contact row. The route also changes the row status to reviewed and records reviewer/time.
- `404`: contact not found
- `500`: `{ message: "Error retrieving user data" }`.

#### `POST /contacts/:id/dismiss`
- dismiss contact message
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: path `id` (contact ID).
- Success: `200 { message: "success" }`; status becomes dismissed.
- `404`: Contact not found.
- `500`: `{ message: "Error Dissmissing contact message" }`.

#### `POST /contacts/:id/resolve`
- resolve contact message
- Middleware: `authenticate`, `requirePermission('moderator')`.
- Inputs: path `id` (contact ID).
- Success: `200 { message: "success" }`; status becomes resolved.
- `404`: Contact not found.s
- `500`: `{ message: "Error Resolving contact message" }`.

#### `POST /contacts/`
- create a contact messsage
- Middleware: None.
- Inputs (JSON):
  - `subject` (string, optional).
  - `message` (string, expected by database; required at schema level).
  - `reason` (string, required; one of `general`, `account`, `bug`, `owner`, `feature`, `report`, `billing`, `partnership`, `other`).
  - `email` (string, expected by database; required at schema level; validated if provided).
  - `website` (string, optional honeypot; non-empty value triggers fake success without insert).
- Success: `201 { message: "Message submitted" }`.
- `400`: invalid email or invalid reason.
- `500`: `{ error: "Server error" }` for database constraint/insert failures.

### 5.13 Webhooks: `/webhooks`

#### `POST /webhooks/ses`
- Handle SES errors from emails/ email servers
- Middleware: None.
- Inputs: SNS/SES webhook payload. The body may be text/plain (parsed as JSON) or an already parsed JSON object.
  - `Type` may be `SubscriptionConfirmation`, with `SubscribeURL`.
  - Otherwise `Message` is expected to be a JSON string containing SES event data.
  - Bounce event fields: `eventType` or `notificationType` equals `Bounce`, `bounce.bouncedRecipients[]`, `bounce.bounceType`.
  - Complaint event fields: `eventType` or `notificationType` equals `Complaint`, `complaint.complainedRecipients[]`.
- Success: `200` empty response for subscription confirmation, bounce, complaint, or other valid/ignored event.
- `400`: empty/missing SNS payload.
- `500`: empty response when parsing, URL validation, fetch, or database processing fails.
- Subscription confirmation URL must have a hostname ending in `amazonaws.com`. Bounce recipients are added/updated in `email_suppression`; permanent bounce becomes `bounced`, other bounce becomes `temporary`. Complaints become `complained`.

### 5.14 Health and sitemaps

#### `GET /health`
- Verify Express is running
- Middleware: application-wide middleware only.
- Inputs: none.
- Success: `200 "OK"`.

#### `GET /sitemap.xml`
- dynamically generated sitemap
- Router: `sitemap-index.ts` mounted at `/sitemap.xml`.
- Middleware: None.
- Inputs: none.
- Success: `200` XML sitemap index. Counts restaurants, divides into pages of 50,000, and emits `${BACKEND_URL}/sitemap-N.xml` entries.
- `500`: `{ error: "Server error" }` for database constraint/insert failures.

#### `GET /sitemap-:page.xml`
- dynamically generated sitemap
- Router: `sitemap-page.ts` mounted at `/`.
- Middleware: None.
- Inputs: path `page` (integer-like page number; defaults to 1 if parse fails).
- Success: `200` XML urlset containing up to 50,000 restaurant URLs. Each URL uses `${FRONTEND_URL}/restaurant/${slug}-${id}`, lastmod, weekly changefreq, and priority 0.8.
- `500`: `{ error: "Server error" }` for database constraint/insert failures.

## 6. Implemented behavior versus older README

`backend/README.md` contains a minimal endpoint inventory, it is not guaranteed to be correct. Always consult the actual code as the source of truth.

## 7. Important implementation notes

These are observations about current code behavior, not changes made by this document:

1. `GET /users/:username` is registered after `/users/recent` and `/users/search`; the explicit routes therefore take precedence for those paths.
2. `GET /lists/:id` follows `/lists/recommended`, `/lists/users/:username`, and `/lists/search`; the more specific routes are declared first.
3. In `restaurants/search`, radius is calculated as `Number(rad) * 1000 || 10000`. A missing, zero, or NaN radius becomes 10,000 meters. Negative values remain negative and trigger the 400 check.
4. Several paginated endpoints cap `pageSize` at 100 but do not validate negative values or invalid page values.
5. Several list/favourite/bookmark delete handlers return success even when no row was deleted.
6. `requirePermission` treats admins as able to pass every permission requirement. 
7. The registration route's success status is 201, not 200.
8. The upload middleware accepts GIF MIME type but always converts the saved file to JPEG.
9. `createNotification` catches and logs its own database errors, so notification failure does not fail the route that called it.
10. The backend uses both CommonJS (`require`/`module.exports`) and ES module-style TypeScript imports/exports. The build configuration and runtime compilation need to remain consistent with this mixed style.
11. `GET /auth/username/:username` uses 401 for invalid/occupied usernames rather than the more usual 400 or 409.
12. The password reset token is stored in the same `sessions` table as JWTs. Successful password reset deletes every session for that user.