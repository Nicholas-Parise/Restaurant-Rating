import express from "express";
import fs from "fs";
import * as path from "path";

import db from "../utils/db";
import authenticate from "../middleware/authenticate";
import createNotification from "../middleware/createNotification";

import { isNumeric, maxString } from "../utils/util";

const router = express.Router();

import * as dotenv from 'dotenv';
import requirePermission from "../middleware/requirePermission";
dotenv.config();


// get logged in users reviews
router.get('/', authenticate, async (req, res, next) => {

  const userId = req.user.userId; // Get user ID from authenticated token

  const page = Number(req.query.page) || 1;
  var pageSize = Number(req.query.pageSize) || 10;
  if (pageSize && pageSize > 100) {
    pageSize = 100;
  }
  const offset = (page - 1) * pageSize;

  try {
    
    const[
      reviewResult, 
      countResult
    ] = await Promise.all([
      db.query(`
        SELECT r.id, r.restaurant_id, r.liked, r.visited, r.score, r.description, r.updated, r.created, u.name, u.username, u.picture 
        FROM reviews r 
        LEFT JOIN users u ON r.user_id = u.id
        WHERE r.user_id = $1
        ORDER BY r.created DESC
        LIMIT $2 OFFSET $3;`, [userId, pageSize, offset]),
      db.query(`
        SELECT COUNT(*) AS total 
        FROM reviews 
        WHERE user_id = $1;`, [userId])
    ]);

    const totalReviews = parseInt(countResult.rows[0].total, 10);

    res.json({
      page, pageSize, totalReviews, reviews: reviewResult.rows,
    });

  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
})


// get provided users reviews
router.get('/:username', async (req, res, next) => {

  const username = req.params.username;

  const restaurantId = req.query.restaurant || null;
  const page = Number(req.query.page) || 1;
  var pageSize = Number(req.query.pageSize) || 10;
  if (pageSize && pageSize > 100) {
    pageSize = 100;
  }
  const offset = (page - 1) * pageSize;

  try {

    const userResult = await db.query(`
      SELECT id 
      FROM users 
      WHERE username = $1;`, [username]);

    if (userResult.rows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    const userId = userResult.rows[0].id;

    let reviewResult;
    let countResult;

    if (restaurantId) {

      [
        reviewResult, 
        countResult
      ] = await Promise.all([
      db.query(`
        SELECT r.id, r.restaurant_id, r.liked, r.visited, r.score, r.description, r.updated, r.created, u.name, u.username, u.picture
        FROM reviews r 
        LEFT JOIN users u ON r.user_id = u.id
        WHERE r.user_id = $1 AND r.restaurant_id = $2
        ORDER BY r.created DESC
        LIMIT $3 OFFSET $4;`, [userId, restaurantId, pageSize, offset]),
      db.query(`
        SELECT COUNT(*) AS total 
        FROM reviews 
        WHERE user_id = $1 AND restaurant_id = $2;`, [userId, restaurantId])
      ]);

    } else {
      
      [
        reviewResult, 
        countResult
      ] = await Promise.all([
      db.query(`
        SELECT r.id, r.restaurant_id, r.liked, r.visited, r.score, r.description, r.updated, r.created, u.name, u.username, u.picture, res.name AS restaurant_name, res.pictures, res.type, res.slug
        FROM reviews r 
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN restaurants res ON r.restaurant_id = res.id 
        WHERE r.user_id = $1 
        ORDER BY r.created DESC
        LIMIT $2 OFFSET $3;`, [userId, pageSize, offset]),
      db.query(`
        SELECT COUNT(*) AS total 
        FROM reviews 
        WHERE user_id = $1;`, [userId])
      ]);

    }

    const totalReviews = parseInt(countResult.rows[0].total, 10);

    res.json({
      page, pageSize, totalReviews, reviews: reviewResult.rows,
    });

  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
})


// Get all restaurants reviews
router.get('/restaurants/:restaurantId', async (req, res, next) => {
  const restaurantId = req.params.restaurantId;
  const page = Number(req.query.page) || 1;
  var pageSize = Number(req.query.pageSize) || 10;
  if (pageSize && pageSize > 100) {
    pageSize = 100;
  }
  const offset = (page - 1) * pageSize;

  try {

    const[
      reviewResult, 
      countResult
    ] = await Promise.all([
      db.query(`
        SELECT r.id, r.restaurant_id, r.liked, r.visited, r.score, r.description, r.updated, r.created, u.name, u.username, u.picture 
        FROM reviews r 
        LEFT JOIN users u ON r.user_id = u.id
        WHERE r.restaurant_id = $1 AND r.visited = TRUE
        ORDER BY r.created DESC
        LIMIT $2 OFFSET $3;`, [restaurantId, pageSize, offset]),
      db.query(`
        SELECT COUNT(*) AS total 
        FROM reviews 
        WHERE restaurant_id = $1 AND visited = TRUE`, [restaurantId])
      ]);
    
    const totalReviews = parseInt(countResult.rows[0].total, 10);

    res.json({
      page, pageSize, totalReviews, reviews: reviewResult.rows,
    });

  } catch (err) {
    console.error(err);
    res.status(500).send('Internal Server Error');
  }
});

// create a review
router.post('/', authenticate, requirePermission(), async (req, res) => {

  const { restaurant_id, liked, visited, score } = req.body;
  let {description} = req.body;
  const userId = req.user.userId; // Get user ID from authenticated token

  if (!restaurant_id) {
    return res.status(400).json({ message: "restaurant_id is required" });
  }
  
  // make sure score is within bounds
  if(!isNumeric(score) || !Number.isInteger(Number(score)) || Number(score) < 0 || Number(score) > 10)
    return res.status(400).json({ message: "Score must be an integer between 0 and 10" });

  // Type checking
  if (description !== undefined && typeof description !== "string") {
    return res.status(400).json({ error: "description must be a string" });
  }

  if (liked !== undefined && typeof liked !== "boolean") {
    return res.status(400).json({ error: "liked must be a boolean" });
  }

  if (visited !== undefined && typeof visited !== "boolean") {
    return res.status(400).json({ error: "visited must be a boolean" });
  }

  description = maxString(description, 512);

  try {

    const result = await db.query(
      `INSERT INTO reviews (restaurant_id, user_id, liked, visited, score, description) 
                VALUES ($1, $2, COALESCE($3, false), COALESCE($4, false), COALESCE($5, 0), $6) RETURNING id, restaurant_id, liked, visited, score, description, updated;`,
      [restaurant_id, userId, liked, visited, score, description]
    );

    return res.status(200).json(result.rows);
  } catch (error) {
    console.error("Error creating review:", error);
    res.status(500).send('Internal Server Error');
  }

});


//module.exports = router;
export default router;