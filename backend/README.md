# Backend

# Endpoints

## /auth
**POST /register -> Create a new user
POST /login -> Authenticate a user and generate a session token
POST /logout -> Invalidate the session token
GET /me -> Get logged in user info
GET /username/:username -> Check whether a username is available
POST /forgot-password -> Begin the account recovery process
POST /reset-password -> Reset password using a one-time code
GET /google -> Start Google OAuth process
GET /google/callback -> Finish Google OAuth process**


## /categories
**GET / → Get all categories   
GET /:id → Get category details  
POST / → Create a new category
DELETE /:id → DELETE a category**  


## /restaurants
**GET / -> Get a collection of restaurants
GET /search -> Search for restaurants given a query and/or position data
GET /popular -> Get popular restaurants
GET /:restaurantId -> Get a restaurant by its ID
POST / -> Create a restaurant
PUT /:restaurantId -> Update a restaurant
DELETE /:restaurantId -> delete a restaurant**


## /reviews
**GET / -> Get logged in user's reviews
GET /:username -> Get reviews from a specific user
GET /restaurants/:restaurantId -> Get reviews for a restaurant
POST / -> Create a new review for a given restaurant**


## /notifications
**GET / → Get all notifications from logged in user  
PUT /:id → Edit a notifications (ex: is_read)   
DELETE /:id → Delete a notifications**  


## /reports
**GET / → Get all reports  
GET /review/:reviewId → Get all reports on a review
GET /user/:userReportId → Get all reports on a user   
POST / → Add a new report     
POST /:type/:id/dismiss → Dismiss a report     
POST /review/:id/remove → Remove a review
POST /user/:username/ban → Ban a user**  


## /payments
GET /subscription → Get current users subscription status  
POST /create-subscription-session → Get link to launch a checkout page  
POST /create-portal-session → Get link to launch a manage subscription page  
POST /reactivate-subscription → Reactivate subscription renewal  
POST /cancel-subscription → Deactivate subscription renewal  
POST /webhook → Performs actions depending on what stripe sends  


## /health
GET / → Get API status


## /users
**GET / -> Get the logged in user's profile
PUT / -> Update the logged in user's profile
PUT /complete -> Complete initial OAuth user profile setup
POST /delete -> Delete the logged in user's account
GET /recent -> Get a user's recently reviewed restaurants
GET /search -> Search for users given a query
GET /:username -> Get a specific user's profile and related restaurant/review data
POST /upload -> Upload a profile picturey**


## /favourites
**GET / → get all favourited restaurants from logged in user  
GET /restaurants/:restaurant_id → get logged in user entry for specific restaurant  
GET /:username → get all favourited restaurants from user  
POST /:restaurant_id' → Add a favourites restaurant to logged in user  
DELETE /favourites/:restaurant_id → remove a favourites restaurant from logged in user**


## /bookmarks
**GET / -> Get bookmarked restaurants for the logged in user
GET /:username -> Get bookmarked restaurants from a specific user
POST /:restaurant_id -> Add a bookmarked restaurant for the logged in user
DELETE /:restaurant_id -> Remove a bookmarked restaurant from the logged in user**


## /friends
**GET / → get all friends of logged in user  
GET /:username → get all friends of specific user by username  
POST /:username → Add a friendship request from logged in user to provided user  
POST /:username/accept → Accept a friendship request from provided user  
POST /:username/deny → Deny a friendship request from provided user  
DELETE /:username → Remove a friend**


## /lists
**GET / -> Get all lists belonging to the logged in user
GET /recommended -> Get recommended lists
GET /users/:username -> Get all lists belonging to a specific user
GET /search -> Search for lists given a query
GET /:id -> Get a specific list
POST / -> Create a list
PUT /:list_id -> Edit a list
POST /:list_id/:restaurant_id -> Add a restaurant to a list
DELETE /:list_id/:restaurant_id -> Remove a restaurant from a list
DELETE /:list_id -> Delete a list**


## /contacts
**GET / -> Get contacts
GET /:contactId -> Get a specific contact
POST / -> Create a contact
POST /:id/dismiss -> Dismiss a contact
POST /:id/resolve -> Resolve a contact**


## /sitemap.xml
**GET / -> Get the sitemap index**


## /
**GET /sitemap-:page.xml -> Get a page of the restaurant sitemap**


## Static files
**GET /uploads/ -> Serve uploaded files**


# Server Architecture
![Screenshot of Server Architecture.](server-architecture.png)


# Database
![Screenshot of database UML.](database/DATABASE-UML.png)
