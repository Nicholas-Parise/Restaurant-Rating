import express from "express";
import db from "../utils/db";
import authenticate from "../middleware/authenticate";
import { getUserId } from "../utils/util";
import requirePermission from "../middleware/requirePermission";

const router = express.Router();

// amount = fast 0 or full 1
// localhost:3000/restaurants?page=1&pageSize=10?amount=0
router.get('/', async (req, res, next) => {

  const page = Number(req.query.page) || 1;
  let pageSize = Number(req.query.pageSize) || 10;
  const amount = req.query.amount !== undefined ? Number(req.query.amount): 0;

  if (pageSize && pageSize > 100) {
    pageSize = 100;
  }
  const offset = (page - 1) * pageSize;
  
  let result;

  try {
    if (amount == 1) {
      result = await db.query(
        `SELECT *, COUNT(*) OVER() AS total_count 
        FROM (
          SELECT * FROM restaurants 
        ) sub
        LIMIT $1 OFFSET $2;`, [pageSize, offset]);

    } else {
      result = await db.query(
        `SELECT *, COUNT(*) OVER() AS total_count 
        FROM (
          SELECT id, name, pictures, type, slug FROM restaurants 
        ) sub
        LIMIT $1 OFFSET $2;`, [pageSize, offset]);
    }

    const restaurants = result.rows;
    const totalRestaurants = restaurants[0]?.total_count ?? 0;

    res.json({
      restaurants,
      totalRestaurants,
      page,
      pageSize
    });


  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
});


// Search though the DB with fuzzy search for a restaurant that matches the name, is nearby, or has the right tag
router.get('/search', async (req, res, next) => {

  const searchTerm = req.query.q;
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radiusInMeters = Number(req.query.rad) * 1000 || 10000;

  const hasLat = req.query.lat !== undefined;
  const hasLng = req.query.lng !== undefined;

  const page = Number(req.query.page) || 1;
  let pageSize = Number(req.query.pageSize) || 10;
  
  if (pageSize && pageSize > 100) {
    pageSize = 100;
  }

  const offset = (page - 1) * pageSize;

  const tags = req.query.tags;

  const selectedTags = Array.isArray(tags)
    ? tags
    : tags
      ? [tags]
      : [];
  const hasTags = selectedTags.length > 0;

  var result;


  if(radiusInMeters <1){
    return res.status(400).send('radiusInMeters must be a positive number');
  }


  try {
    /*
        if (searchTerm) {
          if (lat && lng) {
            result = await db.query(`
            SELECT *, COUNT(*) OVER() AS total_count 
            FROM (
              SELECT r.id, r.name, r.pictures, r.type, r.slug, similarity(r.name, $4) AS sim,
            ST_Distance(
              l.geom::geography,
              ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
            ) AS dist
            FROM locations l
            JOIN restaurants r ON l.id = r.location_id
            WHERE ST_DWithin(
              l.geom::geography,
              ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
              $3
            )
            AND r.name % $4
            ) sub
            ORDER BY dist ASC, sim DESC
            LIMIT $5 OFFSET $6;
          `, [lng, lat, radiusInMeters, searchTerm, pageSize, offset]);
    
    
          } else {
            result = await db.query(
              `SELECT *, COUNT(*) OVER() AS total_count 
              FROM (
              SELECT  r.id, r.name, r.pictures, r.type, r.slug, similarity(r.name, $1) AS sim
              FROM restaurants r
              WHERE r.name % $1
              ) sub
              ORDER BY sim DESC
              LIMIT $2 OFFSET $3;`, [searchTerm, pageSize, offset]);
          }
    
        } else {
    
          if (lat && lng) {
            result = await db.query(`
            SELECT *, COUNT(*) OVER() AS total_count 
              FROM (
            SELECT r.id, r.name, r.pictures, r.type, r.slug, 
            ST_Distance(
              l.geom::geography,
              ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
            ) AS dist
            FROM locations l
            JOIN restaurants r ON l.id = r.location_id
            WHERE ST_DWithin(
              l.geom::geography,
              ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
              $3
            )
            ) sub
            ORDER BY dist ASC
            LIMIT $4 OFFSET $5;
          `, [lng, lat, radiusInMeters, pageSize, offset]);
    
          } else {
            result = await db.query(`
              WITH count_estimate AS (
                SELECT reltuples::bigint AS total_count
                FROM pg_class
                WHERE oid = 'restaurants'::regclass
              )
              SELECT r.id, r.name, r.pictures, r.type, r.slug, c.total_count
              FROM restaurants r, count_estimate c
              LIMIT $1 OFFSET $2;`, [pageSize, offset]);
    
    
          }
        }
        */

    if (!searchTerm && !hasTags && !(hasLat && hasLng)) {
      result = await db.query(`
          WITH count_estimate AS (
            SELECT reltuples::bigint AS total_count
            FROM pg_class
            WHERE oid = 'restaurants'::regclass
          )
          SELECT r.id, r.name, r.pictures, r.type, r.slug, c.total_count
          FROM restaurants r, count_estimate c
          LIMIT $1 OFFSET $2;`, [pageSize, offset]);
    } else {
      // require both lng and lat, or no location is calcualted at all, no fall back.

      const latVal = hasLat ? Number(req.query.lat) : null;
      const lngVal = hasLng ? Number(req.query.lng) : null;
      const tags = selectedTags?.length ? selectedTags : null;
      const searchVal = searchTerm ? searchTerm : null;

      result = await db.query(`
      SELECT r.id, r.name, r.pictures, r.type, r.slug, COUNT(*) OVER() AS total_count
      FROM restaurants r
      JOIN locations l ON l.id = r.location_id
      LEFT JOIN restaurant_cats rc ON rc.restaurant_id = r.id
      LEFT JOIN categories c ON c.id = rc.category_id
      WHERE 1=1
      AND
        ($4::text IS NULL OR r.name % $4)
      AND
        ($1::float IS NULL OR $2::float IS NULL OR
        ST_DWithin(
          l.geom::geography, 
          ST_SetSRID(
            ST_MakePoint($1,$2),
            4326
            )::geography, 
          $3))
      AND
        ($5::text[] IS NULL OR c.slug = ANY($5))
      GROUP BY r.id, l.id
      ORDER BY
        CASE 
          WHEN $1 IS NOT NULL THEN 
            ST_Distance(
              l.geom::geography,
              ST_SetSRID(ST_MakePoint($1,$2),4326)::geography)
          ELSE 
            0 
        END,
        similarity(r.name, $4) DESC
      LIMIT $6 OFFSET $7;
      `, [lngVal, latVal, radiusInMeters, searchVal, tags, pageSize, offset]);
    }


    const restaurants = result.rows;

    const totalRestaurants = restaurants[0]?.total_count ?? 0;

    return res.json({
      restaurants,
      totalRestaurants,
      page,
      pageSize
    });

  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
});


// get the top popular restaurants (to be fully implimented later)
router.get('/popular', async (req, res, next) => {

  try {

    const result = await db.query(
      `SELECT r.id, r.name, r.pictures, r.type, r.slug, p.priority 
       FROM restaurants r
       JOIN popular p ON r.id = p.restaurant_id;`, []);

    const restaurants = result.rows;
    const totalRestaurants = restaurants.length;

    res.json({
      restaurants,
      totalRestaurants
    });

  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
});


// localhost:3000/restaurants
// Get individual restaurants
router.get('/:restaurantId', async (req, res, next) => {

  try {
    const restaurantId = Number(req.params.restaurantId);

    if (Number.isNaN(restaurantId) || !Number.isInteger(restaurantId)) {
      return res.status(400).json({ error: "Invalid restaurantId" });
    }

    const[
    restaurantResult, 
    reviewResult
    ] = await Promise.all([
      db.query(
        `SELECT r.*, l.housenumber, l.addr, l.city, l.province, l.country, l.postalcode, l.lat, l.lon,
        json_agg(
          json_build_object(
            'id', c.id,
            'name', c.name,
            'slug', c.slug
          )
        ) FILTER (WHERE c.id IS NOT NULL) AS categories
        FROM restaurants r
        JOIN locations l ON l.id = r.location_id
        LEFT JOIN restaurant_cats rc ON rc.restaurant_id = r.id
        LEFT JOIN categories c ON c.id = rc.category_id 
        WHERE r.id = $1
        GROUP BY r.id, l.id;`, [restaurantId]),
      db.query(`
            SELECT r.*, u.name, u.username, u.picture 
            FROM reviews r 
            LEFT JOIN users u ON r.user_id = u.id
            WHERE r.restaurant_id = $1 AND r.visited = TRUE
            ORDER BY r.created DESC
            LIMIT 20 OFFSET 0;`, [restaurantId])
    ]);

    if (restaurantResult.rows.length === 0) {
      return res.status(404).json({ message: 'restaurant not found' });
    }

    const restaurants = restaurantResult.rows[0];
    const reviews = reviewResult.rows;

    res.json({
      restaurants,
      reviews
    });

  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
});

router.post('/', authenticate, requirePermission('moderator'), async (req, res) => {
  try {

    const x = 'x';

     const restaurantResult = await db.query(
        `SELECT 1;`, [x]);

    res.status(200).json({
      message: 'Post submitted'
    });

  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
});


// update individual restaurants
// not implimented yet
router.put('/:restaurantId',  authenticate, requirePermission('moderator'), async (req, res, next) => {

  try {
    const restaurantId = Number(req.params.restaurantId);

    if (Number.isNaN(restaurantId) || !Number.isInteger(restaurantId)) {
      return res.status(400).json({ error: "Invalid restaurantId" });
    }

    const restaurantResult = await db.query(
        `SELECT 1 FROM restaurants WHERE id = $1;`, [restaurantId]);

    if (restaurantResult.rows.length === 0) {
      return res.status(404).json({ message: 'restaurant not found' });
    }

    const restaurants = restaurantResult.rows[0];

    res.status(400).json({restaurants});

  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
});


// Delete individual restaurant
// not implimented yet
router.delete('/:restaurantId',  authenticate, requirePermission('admin'), async (req, res, next) => {

  try {
    const restaurantId = Number(req.params.restaurantId);

    if (Number.isNaN(restaurantId) || !Number.isInteger(restaurantId)) {
      return res.status(400).json({ error: "Invalid restaurantId" });
    }

    const restaurantResult = await db.query(
      `SELECT 1 FROM restaurants WHERE id = $1;`, [restaurantId]);

    if (restaurantResult.rows.length === 0) {
      return res.status(404).json({ message: 'restaurant not found' });
    }

    res.status(400).json({
      message: 'restaurant not deleted'
    });

  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
});

//module.exports = router;
export default router;