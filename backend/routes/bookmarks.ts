import express from "express";
import db from "../utils/db";
import createNotification from "../middleware/createNotification";
import authenticate from "../middleware/authenticate";
import { getUserId } from "../utils/util";
import requirePermission from "../middleware/requirePermission";

const router = express.Router();

// localhost:3000/users
// get logged in users bookmarked restaurant
router.get('/', authenticate, async (req, res, next) => {
  try {
    const userId = req.user.userId; // Get user ID from authenticated token
    const restaurant = req.query.restaurant;

    let result;

    if (restaurant) {
      result = await db.query(
        `SELECT r.id, r.name, r.pictures, r.type, r.slug 
        FROM bookmarked_restaurant br
        JOIN restaurants r ON br.restaurant_id = r.id
          WHERE br.user_id = $1 AND br.restaurant_id = $2`, [userId, restaurant]);
    } else {
      result = await db.query(
        `SELECT r.id, r.name, r.pictures, r.type, r.slug 
        FROM bookmarked_restaurant br
        JOIN restaurants r ON br.restaurant_id = r.id
        WHERE br.user_id = $1`, [userId]);
    }


    if (result.rows.length === 0) {
      return res.status(200).json({ message: 'No bookmarked restaurants' });
    }

    res.status(200).json({ bookmarked: result.rows, totalBookmarked: result.rows.length });
  } catch (error) {
    console.error("Error fetching user:", error);
    res.status(500).json({ message: 'Error retrieving user data' });
  }
});


// localhost:3000/users
// get provided users bookmarked restaurant
router.get('/:username', async (req, res, next) => {
  try {

    const username = req.params.username;
    const page = Number(req.query.page) || 1;
    var pageSize = Number(req.query.pageSize) || 10;
    if (pageSize && pageSize > 100) {
    pageSize = 100;
    }

    const offset = (page - 1) * pageSize;

    if (!username) {
      return res.status(400).json({ message: "username is required to get bookmarks" });
    }

    const userId = await getUserId(username, res);
    if (!userId) return;

    const result = await db.query(
      `SELECT *, COUNT(*) OVER() AS totalBookmarked 
        FROM (
          SELECT r.id, r.name, r.pictures, r.type, r.slug 
          FROM bookmarked_restaurant br
          JOIN restaurants r ON br.restaurant_id = r.id
          WHERE br.user_id = $1
        ) sub
      LIMIT $2 OFFSET $3;`, [userId, pageSize, offset]);

    if (result.rows.length === 0) {
      return res.status(200).json({ message: 'No bookmarked restaurants' });
    }

    const bookmarked = result.rows;
    const totalBookmarked = bookmarked[0]?.totalBookmarked ?? 0;

    res.status(200).json({ bookmarked, totalBookmarked});
  } catch (error) {
    console.error("Error fetching user:", error);
    res.status(500).json({ message: 'Error retrieving user data' });
  }
});



// Add a bookmarked restaurant to logged in user
router.post('/:restaurant_id', authenticate, requirePermission(), async (req, res, next) => {

  const userId = req.user.userId; // Get user ID from authenticated token

  try {
    const restaurantId = parseInt(req.params.restaurant_id);

    const result = await db.query(`
        INSERT INTO bookmarked_restaurant 
        (user_id, restaurant_id)
        VALUES ($1, $2) RETURNING restaurant_id;`, [userId, restaurantId]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "restaurant not found." });
    }

    res.status(200).json("success");

  } catch (error: any) {
    // Handle duplicate restaurantId error
    if (error.code === "23505") {
      return res.status(409).json({ message: "Restaurant is already added" });
    }

    console.error("Error adding restaurant:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});


// remove a bookmarked restaurant to logged in user
router.delete('/:restaurant_id', authenticate, requirePermission(), async (req, res, next) => {

  const userId = req.user.userId; // Get user ID from authenticated token

  try {
    const restaurantId = parseInt(req.params.restaurant_id);

    await db.query("DELETE FROM bookmarked_restaurant WHERE user_id = $1 AND restaurant_id = $2", [userId, restaurantId]);

    res.status(200).json("success");

  } catch (error) {
    console.error("Error removing restaurant:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

//module.exports = router;
export default router;
