import express from "express";
import db from "../utils/db";
import * as dotenv from 'dotenv';
dotenv.config();

const router = express.Router();

router.get('/sitemap-:page.xml', async (req, res) => {

  const page = parseInt(req.params.page, 10) || 1;
  const limit = 50000;
  const offset = (page - 1) * limit;

  try {
    const result = await db.query(`
      SELECT id, slug, COALESCE(updated, created) AS updated_at
      FROM restaurants ORDER BY id
      LIMIT $1 OFFSET $2;
    `, [limit, offset]);

    const baseUrl = process.env.FRONTEND_URL;

    const urls = result.rows.map(row => {
      return `
        <url>
          <loc>${baseUrl}/restaurant/${row.slug}-${row.id}</loc>
          <lastmod>${new Date(row.updated_at).toISOString()}</lastmod>
          <changefreq>weekly</changefreq>
          <priority>0.8</priority>
        </url>
      `;
    }).join('');

    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        ${urls}
      </urlset>`;

    res.header('Content-Type', 'application/xml');
    res.send(sitemap);

  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
});

export default router;