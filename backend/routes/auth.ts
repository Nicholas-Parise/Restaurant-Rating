import express from "express";
import { rateLimit } from 'express-rate-limit';
import bcrypt from "bcryptjs";
import * as jwt from "jsonwebtoken";
import crypto from "crypto"
import fs from "fs";
import * as path from "path";
import passport from "passport";

import db from "../utils/db";
import * as banned from '../banned-username-list.json';
import createNotification from "../middleware/createNotification";
import sendEmail from "../middleware/sendEmail";

import '../middleware/oauth';
import authenticate from "../middleware/authenticate";

const router = express.Router();


import * as dotenv from 'dotenv';
import { generateUniqueToken, isEmail, isValidUsername } from "../utils/util";
dotenv.config();

// forgot-password and reset-password limiter
const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 100, // Limit each IP to 100 requests per window
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});


// localhost:3000/auth/register
// register account
router.post('/register', async (req, res, next) => {
    const { email, password, username, bio, notifications, acceptTerms, ageConsent } = req.body;

    if (!email || !password || !username) {
        return res.status(400).json({ message: "email, password and username are required" });
    }

    if (!acceptTerms) {
        return res.status(400).json({ message: "Must accept Terms and conditions to register account" });
    }

    if (!ageConsent) {
        return res.status(400).json({ message: "Must be 13 years or older to register account" });
    }


    if (email && !isEmail(email)) {
        return res.status(400).json({ error: "invalid email" });
    }

    // Type checking
    if (password !== undefined && typeof password !== "string") {
        return res.status(400).json({ error: "password must be a string" });
    }
    if (username !== undefined && typeof username !== "string") {
        return res.status(400).json({ error: "username must be a string" });
    }

    if (bio !== undefined && typeof bio !== "string") {
        return res.status(400).json({ error: "bio must be a string" });
    }

    if(!isValidUsername(username)){
         return res.status(400).json({ error: "username can only contain Letters, Numbers, - and _" })
    }

    // check if the username is in the banned list
    if (banned.Banned.some(item => item === username)) {
        return res.status(400).json({ message: "invalid username" });
    }

    // default picture
    const picture = "/assets/placeholder-avatar.png";

    try {
        const hashedPassword = await bcrypt.hash(password, 10);

        const result = await db.query(
            `INSERT INTO users (username, password, email, picture, bio, notifications, pro, setup) 
            VALUES ($1, $2, $3, $4, $5, COALESCE($6, true), false, true) RETURNING id, username, email, notifications`,
            [username, hashedPassword, email, picture, bio, notifications]
        );

        // send notification if allowed  
        if (result.rows[0].notifications) {
            await createNotification([result.rows[0].id], "Welcome to Deglazd!", "Hello from the Deglazd team! we are so excited to welcome you to this platform.", "/home");
            //Emails are not needed right now. TODO 
            //await welcomeEmail(email, username);
        }

        const returnUser = result.rows[0];

        delete returnUser["id"];
        delete returnUser["notifications"];

        res.status(201).json({ message: "User registered successfully", user: returnUser });
    } catch (error: any) {
        console.error(error);

        // Handle duplicate email error
        // error code 23505 means unique constraint violated.
        if (error.code === "23505") {
            return res.status(409).json({ message: "Email or username is already in use" });
        }

        return res.status(500).json({ message: "Error registering user" });
    }

})

// localhost:3000/auth/login
// log in user and return token/cookie
router.post('/login', async (req, res, next) => {

    const { email, password } = req.body;

    const isProd = process.env.STATUS === "PROD";

    if (!email || !password) {
        return res.status(400).json({ message: "email and password are required" });
    }

    try {
        const user = await db.query("SELECT id,password,username,name,email,picture,permissions FROM users WHERE email = $1", [email]);

        if (user.rows.length === 0) {
            return res.status(401).json({ message: "Email or password incorrect" });
        }

        const validPassword = await bcrypt.compare(password, user.rows[0].password);
        if (!validPassword) {
            return res.status(401).json({ message: "Email or password incorrect" });
        }

        const token = jwt.sign(
            { userId: user.rows[0].id, email: user.rows[0].email, name: user.rows[0].name },
            process.env.SECRET_KEY,
            { expiresIn: "7d" });

        await db.query("INSERT INTO sessions (user_id, token) VALUES ($1, $2)", [user.rows[0].id, token]);

        console.log(token)

        const returnUser = user.rows[0];

        delete returnUser["password"];
        delete returnUser["id"];

        res.cookie('session', token, {
            httpOnly: true,
            secure: isProd,
            sameSite: 'lax',
            domain: '.deglazd.com',
            maxAge: 7 * 24 * 60 * 60 * 1000
        });
        if(isProd){
            return res.status(200).json({ message: "Login successful", ...returnUser });
        }else{
            return res.status(200).json({ message: "Login successful", token, ...returnUser });
        }
        
    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Error logging in" });
    }
});


// localhost:3000/auth/logout
// log user out and invalidate token
router.post('/logout', authenticate, async (req, res, next) => {

    const token = req.token;

    try {
        const isProd = process.env.STATUS === "PROD";

        await db.query("DELETE FROM sessions WHERE token = $1", [token]);

        res.clearCookie('session', {
            httpOnly: true,
            secure: isProd,
            sameSite: 'lax',
            domain: '.deglazd.com',
            maxAge: 0
        });

        return res.status(200).json({ message: "Logout successful" });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Error logging out" });
    }
});


// localhost:3000/auth/me
// get user info 
router.get('/me', authenticate, async (req, res, next) => {

    const userId = req.user.userId; // Get user ID from authenticated token

    try {
        const user = await db.query("SELECT name, username, email, picture, bio, setup, permissions, (google_id IS NOT NULL) AS oauth FROM users WHERE id = $1", [userId]);

        if (user.rows.length === 0) { // If a user gets removed but the token is still active 
            return res.status(404).json({ message: "User not found" });
        }

        return res.status(200).json(user.rows[0]);
    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Internal server error" });
    }

});


// localhost:3000/auth/username
// check if a username exists
router.get('/username/:username', async (req, res, next) => {

    const username = req.params.username;

    if (!username) {
        return res.status(400).json({ message: "username required" });
    }

    try {
        const user = await db.query("SELECT 1 FROM users WHERE username = $1", [username]);

        if (!(user.rows.length === 0)) {
            return res.status(401).json({ message: "username exists" });
        }

        if (banned.Banned.some(item => item === username)) {
            return res.status(401).json({ message: "invalid username" });
        }

        if(!isValidUsername(username)){
         return res.status(401).json({ message: "username can only contain Letters, Numbers, - and _" })
        }


        return res.status(200).json({ message: "valid username" });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Internal server error" });
    }

});



// localhost:3000/auth/forgot-password
// start the account recovery process, 
// send an email with recovery code to provided email if there is an account linked to it.
router.post('/forgot-password', forgotLimiter, async (req, res, next) => {

    const { email } = req.body;

    if (!email) {
        return res.status(400).json({ message: "email required" });
    }

    try {
        // Check if user exists
        const userCheck = await db.query("SELECT id, name, google_id FROM users WHERE email = $1", [email]);

        if (userCheck.rows.length === 0) {
            return res.status(404).json({ message: "No account with that email exists. Or password cannot be changed for this account." });
        }

        if (userCheck.rows[0].google_id) {
            return res.status(404).json({ message: "No account with that email exists. Or password cannot be changed for this account." });
        }

        const userId = userCheck.rows[0].id;
        const user_name = userCheck.rows[0].name;
       
        const url = process.env.FRONTEND_URL;
        let resetLink: string;

        const client = await db.connect();

        let inserted = false;

        try {
             // BEGIN a transaction
            await client.query('BEGIN');

            for(let i = 0; i< 1000; i++){
                try{
                // try to set token. We need to ensure a unique token, don't want a crash.
                // This token is only 6 characters, but it is a one time code and is supposed to be easily coppied from an email.
                const resetToken = generateUniqueToken(); 
                resetLink = `${url}/recover/${resetToken}`;
                await client.query("INSERT INTO sessions (user_id, token, created) VALUES ($1, $2, NOW())", [userId, resetToken]);
                inserted = true;
                break;
                }catch(error : any){
                    // Handle duplicate token error
                    // error code 23505 means unique constraint violated.
                    if (error.code === "23505") {
                        continue;
                    }else{
                         throw error;
                    }
                }
            }

            if(!inserted){
                // after 1000 tries it still couldn't get a token.
                 return res.status(500).json({ message: "Internal Server Error" });
            }

            // disabled while awaiting AWS provisioning.
            //await forgotEmail(email, user_name, resetLink, resetToken, 1);

            //console.log(resetLink);

            await client.query("COMMIT"); // Commit the transaction

            return res.status(500).json({ message: "Email sending is not setup" });

            //return res.status(200).json({ message: "email sent successfully" });
        } catch (error) {
            // if we can't send an email we want to Rollback
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }

    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Internal Server Error" });
    }
});



// localhost:3000/auth/reset-password
// given one time code, email and password reset password
// This endpoint will atomically update the password of a given user.
router.post("/reset-password", forgotLimiter, async (req, res) => {
    const { email, otc, password } = req.body;

    if (!email || !otc || !password) {
        return res.status(401).json({ message: "email, otc and password required" });
    }

    try {

   

        const client = await db.connect();

        try {
             // BEGIN a transaction
            await client.query('BEGIN');

            // Fetch session with token
            const tokenQuery = await client.query(
                `SELECT user_id, created FROM sessions WHERE token = $1 FOR UPDATE;`, [otc]
            );

            if (tokenQuery.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(400).json({ error: "Account not found, or invalid token." });
            }

            const { user_id, created } = tokenQuery.rows[0];

            // Verify that the email matches the user_id
            const emailCheck = await client.query(
                `SELECT id FROM users WHERE id = $1 AND email = $2`,
                [user_id, email]
            );

            if (emailCheck.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(400).json({ error: "Account not found, or invalid token." });
            }

            // Check if token is expired (15 minute limit)
            const expiryTime = 900000; // 15 minutes in milliseconds
            if (Date.now() - new Date(created).getTime() > expiryTime) {
                // delete the expired token to clean up space.
                await client.query("DELETE FROM sessions WHERE token = $1", [otc]);
                await client.query("COMMIT"); // Commit the transaction
                return res.status(400).json({ error: "Account not found, or invalid token." });
            }

            // Hash new password
            const hashedPassword = await bcrypt.hash(password, 10);

            // Update password
            await client.query("UPDATE users SET password = $1 WHERE id = $2", [hashedPassword, user_id]);

            // Delete all existing sessions
            await client.query("DELETE FROM sessions WHERE user_id  = $1", [user_id]);

            await client.query("COMMIT"); // Commit the transaction

            return res.status(200).json({ message: "Password updated successfully." });
        } catch (error) {
            // if we can't send an email we want to Rollback
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Internal Server Error" });
    }
});



// Route to start Google OAuth
router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'] }));


// Callback route Google redirects to after auth, returns token
router.get('/google/callback', passport.authenticate('google', { session: false }), async (req, res) => {

    const isProd = process.env.STATUS === "PROD";

    try {
        const user = req.user;

        const token = jwt.sign(
            { userId: user.id, email: user.email, name: user.name },
            process.env.SECRET_KEY,
            { expiresIn: "7d" });

        await db.query("INSERT INTO sessions (user_id, token) VALUES ($1, $2)", [user.id, token]);

        res.cookie('session', token, {
            httpOnly: true,
            secure: isProd,
            sameSite: 'lax',
            domain: '.deglazd.com',
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        if (!user.setup) {
            return res.redirect(`${process.env.FRONTEND_URL}/complete-profile`);
        } else {
            return res.redirect(`${process.env.FRONTEND_URL}/home`);
        }

    } catch (err) {
        console.error('OAuth callback error:', err);
        return res.redirect(`${process.env.FRONTEND_URL}/login?error=oauth`);
    }
});


// Can throw error
async function forgotEmail(to: string, first_name: string, reset_link: string, resetToken, expiry_time) {

        const filePath = path.join(process.cwd(), 'emailtemplates','ForgetPassword.html');
        let htmlTemplate: string = fs.readFileSync(filePath, 'utf8');

        const currentYear: number = new Date().getFullYear();

        htmlTemplate = htmlTemplate
            .replace(/{{first_name}}/g, first_name)
            .replace(/{{reset_link}}/g, reset_link)
            .replace(/{{reset_token}}/g, resetToken)
            .replace(/{{expiry_time}}/g, expiry_time)
            .replace(/{{current_year}}/g, currentYear.toString());

        await sendEmail(to, "Password Reset Request", null, htmlTemplate);
}

// will NOT throw error
async function welcomeEmail(to: string, first_name: string) {

    try {
        const filePath = path.join(process.cwd(), 'emailtemplates','CreateAccount.html');

        let htmlTemplate: string = fs.readFileSync(filePath, 'utf8');

        const currentYear: number = new Date().getFullYear();

        htmlTemplate = htmlTemplate
            .replace(/{{first_name}}/g, first_name)
            .replace(/{{email}}/g, to)
            .replace(/{{creation_date}}/g, new Date().toISOString().split('T')[0])
            .replace(/{{current_year}}/g, currentYear.toString());

        await sendEmail(to, "Welcome to Deglazd!", null, htmlTemplate);
    } catch (error) {
        // Handle potential errors (e.g., file not found)
        console.error('Error reading file:', error);
    }

}



//module.exports = router;
export default router;