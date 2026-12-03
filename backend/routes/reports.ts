import express from "express";
import db from "../utils/db";
import authenticate from "../middleware/authenticate";
import createNotification from "../middleware/createNotification";

import { isBanned, deleteImage, getUserPermissions, getUserId } from "../utils/util";

const router = express.Router();

import * as dotenv from 'dotenv';
import requirePermission from "../middleware/requirePermission";
dotenv.config();

// get reports
router.get('/', authenticate, requirePermission('moderator'), async (req, res, next) => {
  try {
    const userId = req.user.userId; // Get user ID from authenticated token

    // TODO add average reason so it is easier to know what to expect
    const result = await db.query(`
      SELECT 
        target_type,
        target_id,
        COUNT(*) AS report_count,
        MAX(created) AS last_reported_at,
        MODE() WITHIN GROUP (ORDER BY reason) AS reason
      FROM reports
      WHERE (status = 'pending' or status = 'reviewed')
      GROUP BY target_type, target_id
      ORDER BY report_count DESC, last_reported_at DESC
      LIMIT 50;`);

    var reports = result.rows;

    res.status(200).json({ reports });
  } catch (error) {
    console.error("Error fetching reports:", error);
    res.status(500).json({ message: 'Error retrieving user data' });
  }
});


//Get full details for one reported review
//Get all report messages for that review
router.get('/review/:reviewId', authenticate, requirePermission('moderator'), async (req, res, next) => {
  try {
    const userId = req.user.userId; // Get user ID from authenticated token
    const reviewId = req.params.reviewId;

     const[
      result, 
      result2
    ] = await Promise.all([
    db.query(`
      SELECT 
          rep.reason,
          rep.description,
          rep.created,
          u.username AS reporter
      FROM reports rep
      JOIN users u ON rep.reporter_id = u.id
      WHERE rep.target_type = 'review'
        AND rep.target_id = $1
      ORDER BY rep.created DESC;`, [reviewId]),
    db.query(
      `SELECT 
        r.id, 
        r.restaurant_id, 
        r.liked, 
        r.visited, 
        r.score, 
        r.description, 
        r.updated, 
        r.created, 
        u.name, 
        u.username, 
        u.picture,
        COUNT(rep.id) AS report_count
      FROM reviews r
      JOIN users u ON r.user_id = u.id
      LEFT JOIN reports rep 
          ON rep.target_type = 'review' 
          AND rep.target_id = r.id
      WHERE r.id = $1
      GROUP BY r.id, u.id;`, [reviewId])
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "report not found." });
    }

    if (result2.rows.length === 0) {
      return res.status(404).json({ error: "review not found." });
    }

    const reports = result.rows;
    const review = result2.rows[0];

    res.status(200).json({ reports, review });
  } catch (error) {
    console.error("Error fetching reports:", error);
    res.status(500).json({ message: 'Error retrieving user data' });
  }
});


//Get full details for one reported user
//Get all report messages for that user
router.get('/user/:userReportId', authenticate, requirePermission('moderator'), async (req, res, next) => {
  try {
    const userId = req.user.userId; // Get user ID from authenticated token
    const userReportId = req.params.userReportId;

    const[
      result, 
      result2
    ] = await Promise.all([
    db.query(`
      SELECT 
          rep.reason,
          rep.description,
          rep.created,
          u.username AS reporter
      FROM reports rep
      JOIN users u ON rep.reporter_id = u.id
      WHERE rep.target_type = 'user'
        AND rep.target_id = $1
      ORDER BY rep.created DESC;`, [userReportId]),
    db.query(
      `SELECT 
          u.username,
          u.name,
          u.bio,
          u.picture,
          COUNT(rep.id) AS report_count
      FROM users u
      LEFT JOIN reports rep 
          ON rep.target_type = 'user' 
          AND rep.target_id = u.id
      WHERE u.id = $1
      GROUP BY u.id, u.id;`, [userReportId])
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "report not found." });
    }

    if (result2.rows.length === 0) {
      return res.status(404).json({ error: "user not found." });
    }

    const reports = result.rows;
    const user = result2.rows[0];

    res.status(200).json({ reports, user });
  } catch (error) {
    console.error("Error fetching reports:", error);
    res.status(500).json({ message: 'Error retrieving user data' });
  }
});

//Dismiss reports
router.post('/:type/:id/dismiss', authenticate, requirePermission('moderator'), async (req, res, next) => {
  try {
    const userId = req.user.userId; // Get user ID from authenticated token
    const type = req.params.type;
    const id = req.params.id;

    // Validate target_type
    if (!type || !['review', 'user', 'list'].includes(type)) {
      return res.status(400).json({ error: 'Invalid type' });
    }

    const result = await db.query(`
    UPDATE reports
      SET status = 'dismissed',
          reviewed_by = $1,
          reviewed_at = NOW()
      WHERE target_type = $2
        AND target_id = $3
        AND status = 'pending';`, [userId, type, id]);

    return res.status(200).json({ message: "success" });
  } catch (error) {
    console.error("Error fetching reports:", error);
    res.status(500).json({ message: 'Error retrieving user data' });
  }
});


// Remove review (and resolve reports)
router.post('/review/:id/remove', authenticate, requirePermission('moderator'), async (req, res, next) => {
  try {
    const userId = req.user.userId; // Get user ID from authenticated token
    const id = req.params.id;

    const client = await db.connect();

    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM reviews WHERE id = $1;', [id]);
      await client.query(`UPDATE reports
                      SET status = 'resolved',
                        reviewed_by = $2,
                        reviewed_at = NOW()
                      WHERE target_type = 'review'
                        AND target_id = $1;`, [id, userId]);
      await client.query('COMMIT');
      
      return res.status(200).json({ message: "success" });
    } catch (err) {
      await client.query('ROLLBACK');
      console.log(err);
      return res.status(400).json({ message: "Error deleting review" });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Error fetching reports:", error);
    res.status(500).json({ message: 'Error retrieving user data' });
  }
});


/**
 * Ban / restrict a user
 * only a moderator or admin can use this endpoint.
 * a admin cannot be banned at all.
 * a moderator can only be banned by an admin.
 */
router.post('/user/:username/ban', authenticate, requirePermission('moderator'), async (req, res, next) => {
  try {
    const userId = req.user.userId; // Get user ID from authenticated token
    const username = req.params.username;

    const id = await getUserId(username, res);
    
    if(!id){
      return res.status(404).json({ message: "User not found" });
    }

    const banneePermission = await getUserPermissions(id);
    const bannerPermission = await getUserPermissions(userId);

    // null check if either is null then either they don't exist or there was an error finding the id.
    if(!banneePermission || !bannerPermission){
        return res.status(404).json({ message: "User cannot be found" });
    }

    if(banneePermission === 'admin')
       return res.status(400).json({ message: "Admin cannot be banned" });

    if(banneePermission === 'moderator' && bannerPermission != 'admin')
      return res.status(400).json({ message: "Only admin can ban a moderator" });

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await client.query(`UPDATE users
                        SET 
                          permissions = 'banned',
                          name = 'Banned User',
                          bio = 'Your account has been temporarily banned for breaking TOS',
                          updated = NOW()
                        WHERE id = $1;`, [id]);
        await client.query(`UPDATE reports
                        SET status = 'resolved',
                            reviewed_by = $2,
                            reviewed_at = NOW()
                        WHERE target_type = 'user'
                          AND target_id = $1;`, [id, userId]);
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK');
        console.log(err);
        return res.status(400).json({ message: "Error banning user" });
    } finally {
        client.release();
    }

    const user = await db.query("SELECT picture FROM users WHERE id = $1", [id]);
    const picture = user.rows[0].picture;
    await deleteImage(picture);

    return res.status(200).json({ message: "success" });
  } catch (error) {
    console.error("Error fetching reports:", error);
    res.status(500).json({ message: 'Error retrieving user data' });
  }
});


router.post('/', authenticate, async (req, res) => {
  const userId = req.user.userId; // Get user ID from authenticated token
  const { target_type, target_id, reason, description } = req.body;

  // Validate target_type
  if (!target_type || !['review', 'user', 'list'].includes(target_type)) {
    return res.status(400).json({ error: 'Invalid target_type' });
  }

  // Validate reason
  const validReasons = [
    'spam', 'harassment', 'hate', 'nudity',
    'violence', 'misinformation', 'other'
  ];

  if (!validReasons.includes(reason)) {
    return res.status(400).json({ error: 'Invalid reason' });
  }

  try {
  
    // Check target exists
    let existsQuery;
    if (target_type === 'review') {
      // for review the supplied 'target_id' is the review id
      existsQuery = await db.query(
        'SELECT id FROM reviews WHERE id = $1;',
        [target_id]
      );
    } else if (target_type === 'user'){
      // for user the supplied 'target_id' is actually the string username
      existsQuery = await db.query(
        'SELECT id FROM users WHERE username = $1;',
        [target_id]
      );
    }else if (target_type === 'list'){
      // for lists the supplied 'target_id' is the list id
      existsQuery = await db.query(
        'SELECT id FROM lists WHERE id = $1;',
        [target_id]
      );
    }

    // if exists is null or there are no rows then the item must not exist
    if (!existsQuery || existsQuery.rowCount === 0) {
      return res.status(404).json({ error: 'Target not found' });
    }

    const new_target_id = existsQuery.rows[0].id;

    // Prevent self-reporting cus why would you do that bruh
    if (target_type === 'user' && new_target_id === userId) {
      return res.status(400).json({ error: 'Cannot report yourself' });
    }


    // Insert report (handles duplicate via constraint)
    await db.query(
      `INSERT INTO reports 
       (reporter_id, target_type, target_id, reason, description)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING`,
      [userId, target_type, new_target_id, reason, description || null]
    );

    return res.status(201).json({ message: 'Report submitted' });

  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
});




//module.exports = router;
export default router;