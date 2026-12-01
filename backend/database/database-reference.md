# Database Reference

## Connection

`utils/db.js` creates one `pg.Pool` using `process.env.DATABASE_URL`. At module load it runs `connectWithRetry()`, which repeatedly executes `SELECT 1` until the database responds, sleeping five seconds between failures.

The module exports:
- `query(text, params)`: runs a parameterized query using the pool.
- `connect()`: checks out a client for explicit transactions.

## Schema

The schema is defined in the repository-level `db-init/000-Create-DB.sql` rather than inside `backend/database/`. It enables:
- `postgis`
- `pg_trgm`
- `unaccent`

The backend uses the following tables:

#### locations

| Column | Type / behavior |
|---|---|
| `id` | BIGINT identity primary key |
| `housenumber`, `addr`, `city`, `province`, `country`, `postalcode` | TEXT |
| `lat`, `lon` | DOUBLE PRECISION |
| `geom` | GEOMETRY(Point, 4326) |
| `geocode_attempted` | BOOLEAN, default false |
| `updated` | TIMESTAMP |

A GiST index is created on `geom::geography`. Restaurant search uses this geometry for radius and distance filtering.

#### restaurants

| Column | Type / behavior |
|---|---|
| `id` | BIGINT primary key (source/import identifier) |
| `location_id` | BIGINT, required FK to `locations` |
| `name`, `description`, `pictures`, `type`, `cuisine`, `phone`, `brand`, `opening_hours`, `website`, `wikipedia`, `facebook`, `instagram`, `twitter`, `slug` | TEXT |
| `takeaway`, `internet_access`, `wheelchair`, `outdoor_seating`, `drive_through`, `air_conditioning`, `delivery`, `cash`, `visa`, `mastercard`, `vegetarian`, `smoking`, `toilets`, `breakfast`, `lunch`, `dinner`, `indoor_seating` | BOOLEAN |
| `updated`, `created` | TIMESTAMP; `created` defaults to NOW() |
| `score_histogram` | JSONB, default empty object. |

Indexes support trigram name matching, location lookup, and slug lookup. Restaurants are referenced by reviews, favourites, bookmarks, lists, and popular entries.

`score_histogram` is in the following shape where each number corresponds to sum of scores.
```json 
{"1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6": 0, "7": 0, "8": 0, "9": 0, "10": 0} 
```

#### categories
| Column | Type / behavior |
|---|---|
| `id` | SERIAL primary key |
| `name`, `description`, `slug` | TEXT; unique required `name`, optional `description`, unique `slug` |
| `created` | TIMESTAMP; defaults NOW() |

#### category_aliases, and restaurant_cats
- `category_aliases`: `alias` primary key and `canonical_category_id` FK to categories with cascade delete.
- `restaurant_cats`: many-to-many relation between restaurants and categories. Composite primary key `(restaurant_id, category_id)`; both FKs cascade on delete.

#### menuItems
Note: not currently being used.
| Column | Type / behavior |
|---|---|
| `id` | SERIAL primary key |
| `restaurant_id` | FK to restaurants with cascade delete |
| `name`, `description`,`pictures` | Text |
| `price` | Real |
| `updated` | TIMESTAMP |

#### popular
| Column | Type / behavior |
|---|---|
| `id` | SERIAL primary key |
| `restaurant_id` | FK to restaurants with cascade delete |
| `priority` | Integer |
| `created` | TIMESTAMP; defaults NOW() |


#### users

| Column | Type / behavior |
|---|---|
| `id` | SERIAL primary key |
| `location_id` | INTEGER FK to locations |
| `username`, `email` | TEXT, unique and required |
| `password` | TEXT; nullable for OAuth-created accounts |
| `name`, `picture`, `bio` | TEXT |
| `pro`, `setup`, `notifications` | BOOLEAN; `setup` defaults false |
| `permissions` | TEXT check: `banned`, `user`, `moderator`, `admin`; default `user` |
| `provider`, `google_id` | TEXT; `google_id` unique; For Oauth users  |
| `stripe_customer_id`, `stripe_subscription_id`, `subscription_status`, `subscription_plan` | TEXT; all fields are for stripe integration |
| `subscription_ends` | TIMESTAMP; When stripe subscription ends |
| `created`, `updated` | TIMESTAMP; `created` defaults NOW() |

Indexes cover username and trigram matching for name/username. User deletion cascades through user-owned social/content rows where configured.

#### friends

| Column | Type / behavior |
|---|---|
| `user_id`, `friend_id` | INTEGER FKs to users with cascade delete |
| `status` | TEXT constrained to `pending`, `accepted`, or `declined`; default `pending`.|
| `created`, `updated` | TIMESTAMP; `created` defaults NOW() |

- Composite primary key `(user_id, friend_id)`.
- Check constraint prevents self-friendship.
- Indexes support status/requester and status/addressee lookups.

A friendship request is directional. The API must check both directions for existing entries.

#### sessions
| Column | Type / behavior |
|---|---|
| `user_id` | INTEGER FK to users with cascade delete. |
| `token` | TEXT unique. |
| `created` | TIMESTAMP; `created` defaults NOW() |

- Composite primary key `(user_id, token)`.

This table stores both JWT login sessions and short-lived password-reset codes. The reset flow distinguishes its six-character code by the token supplied to the reset endpoint and its creation time.

#### notifications
| Column | Type / behavior |
|---|---|
| `id` | SERIAL primary key |
| `user_id` | required INTEGER FK to users with cascade delete. |
| `title`, `body`, `url` | TEXT |
| `is_read` | BOOL |
| `created` | TIMESTAMP; `created` defaults NOW() |

#### reviews

- Serial `id`.
- `restaurant_id`: required BIGINT FK to restaurants with cascade delete.
- `user_id`: required BIGINT FK to users with cascade delete.
- `liked`, `visited`: BOOLEAN.
- `score`: INT constrained from 0 through 10.
- `description`: TEXT.
- `updated`, `created` (created defaults NOW()).

Indexes cover `user_id` and `restaurant_id`.

#### favorite_restaurant and bookmarked_restaurant

Both are user-to-restaurant join tables with composite primary key `(restaurant_id, user_id)`, FKs cascading on deletion, and `created` timestamp. `favorite_restaurant` additionally has `sequence`.

The favourites API enforces a maximum of four favourites per user in application logic, using an advisory transaction lock to prevent concurrent requests from exceeding the limit.

#### lists and listed_restaurants

- `lists`: serial `id`, required `user_id` FK to users with cascade delete, required `name`, optional `description`, `updated`, and `created`.
- `listed_restaurants`: `restaurant_id` FK to restaurants, `list_id` FK to lists with cascade delete, `priority`, `created`, composite primary key `(restaurant_id, list_id)`.

#### reports

- Serial `id`.
- `reporter_id` FK to users with cascade delete.
- `target_type`: constrained to `review`, `user`, or `list`.
- `target_id`: BIGINT. This is a polymorphic identifier, not a conventional FK.
- Unique `(reporter_id, target_type, target_id)` prevents duplicate reports by the same reporter for the same target.
- `reason`: constrained to `spam`, `harassment`, `hate`, `nudity`, `violence`, `misinformation`, `other`.
- Optional `description`.
- `status`: constrained to `pending`, `reviewed`, `resolved`, `dismissed`; default `pending`.
- `reviewed_by` FK to users, `reviewed_at`, `created`.
- Indexes cover target and status.

#### contacts

Serial `id`, optional `subject`, required `email` and `message`, required `reason` constrained to `general`, `account`, `bug`, `owner`, `feature`, `report`, `billing`, `partnership`, `other`, status constrained to `pending`, `reviewed`, `resolved`, `dismissed` (default `pending`), optional reviewer FK and review timestamp, and `created`.

#### email_suppression

- `email`: TEXT primary key.
- `status`: constrained to `bounced`, `complained`, or `temporary`.
- `retry_count`: INTEGER default 0.
- `updated`: TIMESTAMP default NOW().
- Index on status.

This table is maintained by the SES webhook and consulted before sending email.
