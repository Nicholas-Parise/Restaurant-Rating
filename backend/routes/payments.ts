import express from "express";
import fs from "fs";
import * as path from "path";

const bodyParser = require('body-parser');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

import db from "../utils/db";
import * as banned from '../banned-username-list.json';
import createNotification from "../middleware/createNotification";
import sendEmail from "../middleware/sendEmail";

import '../middleware/oauth';
import authenticate from "../middleware/authenticate";

const router = express.Router();

import * as dotenv from 'dotenv';
import Stripe from "stripe";
import { isDateInPast } from "../utils/util";
dotenv.config();


router.post('/create-subscription-session', express.json(), authenticate, async (req, res) => {
    try {
        const { priceId } = req.body;

        if (!priceId) {
            return res.status(400).json({ error: 'priceId is required' });
        }

          // Validate priceId
          // TODO: priceId to be determined at later date
        if (!['x','y','z'].includes(priceId)) {
            return res.status(400).json({ error: 'Invalid priceId' });
        }

        // determine if subscription is still active
        const stripeOutput = await stripeSubscription(req.user.userId);
        if(stripeOutput != null){
            if(stripeOutput.status_flag.isCurrentlySubscribed || stripeOutput.status_flag.isScheduledToCancel){
                return res.status(400).json({ error: 'User already has a subscription' });
            }
        }

        const session = await stripe.checkout.sessions.create({
            mode: 'subscription',
            payment_method_types: ['card'],
            line_items: [{ price: priceId, quantity: 1 }],
            customer_email: req.user.email,
            success_url: `${process.env.FRONTEND_URL}/success?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${process.env.FRONTEND_URL}/cancel`,
            metadata: {
                userId: String(req.user.userId)
            }
        });

        return res.json({ url: session.url, sessionId: session.id });
        //return res.redirect(session.url);
    } catch (error) {
        console.error('Error creating Stripe session:', error);
        res.status(500).json({ error: 'Unable to create checkout session' });
    }
});



router.post('/create-portal-session', authenticate, async (req, res) => {
    try {
        const userId = req.user.userId;

        const user = await db.query(
            `SELECT stripe_customer_id FROM users WHERE id = $1;`, [userId]
        );

        if (user.rows.length === 0 || !user.rows[0].stripe_customer_id) {
            return res.status(400).json({ error: 'No Stripe customer ID found for user.' });
        }

        console.log(user.rows[0].stripe_customer_id);

        const session = await stripe.billingPortal.sessions.create({
            customer: user.rows[0].stripe_customer_id,
            return_url: 'https://Deglazd.com/manage-subscription', // redirect after managing
        });

        res.json({ url: session.url });
    } catch (error) {
        console.error('Error creating billing portal session:', error);
        res.status(500).json({ error: 'Something went wrong' });
    }
});

router.post('/reactivate-subscription', authenticate, async (req, res) => {
    try {
        const userId = req.user.userId;

        const user = await db.query(
            `SELECT stripe_subscription_id FROM users WHERE id = $1;`, [userId]
        );

        if (user.rows.length === 0 || !user.rows[0].stripe_subscription_id) {
            return res.status(400).json({ error: 'No active subscription found.' });
        }

        console.log(user.rows[0].stripe_subscription_id);

        const subscription = await stripe.subscriptions.update(user.rows[0].stripe_subscription_id, {
            cancel_at_period_end: false,
        });

        if (!subscription) {
            return res.json({ status: 'none' });
        }

        await db.query(`
            UPDATE users
            SET 
                subscription_status = 'active',
                subscription_ends = to_timestamp($1),
                updated = NOW()
            WHERE id = $2;
            `, [Math.floor(new Date(subscription.items.data[0].current_period_end * 1000).getTime() / 1000),req.user.userId]);

        res.json({ message: 'Subscription reactivated.', subscription });
    } catch (err) {
        console.error('Error reactivating subscription:', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});


router.post('/webhook', bodyParser.raw({ type: 'application/json' }), async (req, res) => {
    let event;
    try {
        event = stripe.webhooks.constructEvent(
            req.body,
            req.headers['stripe-signature'],
            process.env.STRIPE_WEBHOOK_SECRET);
    } catch (err: any) {
        console.error('Webhook Error:', err.message);
        return res.sendStatus(400);
    }


    // Handle different event types
    switch (event.type) {
        case 'checkout.session.completed':
            // Handle getting subscription 

            try {
                const session = event.data.object;

                if (!session.customer_email || !session.customer || !session.subscription) {
                    console.error("Missing required session fields:", {
                        email: session.customer_email,
                        customer: session.customer,
                        subscription: session.subscription,
                    });
                    return res.status(400).send("Missing required session fields.");
                }

                const email = session.customer_email;
                const user_id = session.metadata.userId;
                const customerId = session.customer;
                const subscriptionId = session.subscription;

                const subscription = await stripe.subscriptions.retrieve(subscriptionId);

                if (!subscription) {
                    return res.json({ status: 'none' });
                }

                const user = await db.query(`
                UPDATE users
                SET 
                    stripe_customer_id = $1,
                    stripe_subscription_id = $2,
                    subscription_status = $3,
                    subscription_ends = to_timestamp($4),
                    subscription_plan = $5,
                    updated = NOW(),
                    pro = TRUE
                WHERE id = $6
                RETURNING *;
                `, [customerId,
                    subscriptionId,
                    subscription.status,
                    subscription.items.data[0].current_period_end,
                    subscription.items.data[0].price.id,
                    user_id]);

                await createNotification([user_id],
                    "You're a pro!", 
                    "Welcome to Deglazd Pro! You can now view and manage your subscription.", 
                    "/manage-subscription");

                await proEmail(email, user.rows[0].name, user.rows[0].subscription_ends);

                console.log(`Subscription completed and updated for email: ${email}`);
                return res.json({ received: true });
            } catch (err: any) {
                console.error('Failed to update user after checkout.session.completed:', err.message);
                return res.status(500).json({ error: "Internal Server Error" });
            }
        case 'customer.subscription.deleted':
        //case 'invoice.payment_failed':
            // Handle subscription cancellation
            const subscription = event.data.object;
            const stripecustomerId = subscription.customer;

            try {
                await db.query(`
                UPDATE users
                SET 
                    subscription_status = 'canceled',
                    stripe_subscription_id = NULL,
                    subscription_ends = NOW(),
                    pro = FALSE,
                    updated = NOW()
                WHERE stripe_customer_id  = $1;
                `, [stripecustomerId]);
                
                console.log(`Subscription canceled for customer: ${stripecustomerId}`);
                return res.json({ received: true });
            } catch (err : any) {
                console.error('Failed to update user after subscription.deleted:', err.message);
                return res.status(500).json({ error: "Internal Server Error" });
            }
    }

    res.json({ received: true });
});


router.get('/subscription', authenticate, async (req, res) => {
    try {

        const stripeOutput = stripeSubscription(req.user.userId);

        if(!stripeOutput){
            return res.json({ status: 'none' });
        }
        return res.json(stripeOutput);
    } catch (error) {
        console.error('Error fetching subscription:', error);
        res.status(500).json({ error: 'Could not fetch subscription' });
    }
});

/** 
 * Cancel the users pro subscription
*/
router.post('/cancel-subscription', authenticate, async (req, res) => {
    try {

        const { subscriptionId } = await getSubscriptionForUser(req.user.userId);

        if (!subscriptionId) {
            return res.json({ status: 'none' });
        }

        const updatedSub = await stripe.subscriptions.update(subscriptionId, {
            cancel_at_period_end: true,
        });

        if (!updatedSub) {
            return res.status(404).json({ status: 'subscription not found' });
        }

        await db.query(`
            UPDATE users
            SET 
                subscription_status = 'canceling',
                subscription_ends = to_timestamp($1),
                updated = NOW()
            WHERE id = $2;
            `, [Math.floor(new Date(updatedSub.items.data[0].current_period_end * 1000).getTime() / 1000),req.user.userId]);

        res.json({ canceled: true, status: updatedSub.status, cancel_at: updatedSub.items.data[0].current_period_end });
    } catch (error) {
        console.error('Error canceling subscription:', error);
        res.status(500).json({ error: 'Failed to cancel subscription' });
    }
});


async function getSubscriptionForUser(userId : string|number) : Promise<StripeUser>{
    try {
        const result = await db.query(
            `
        SELECT 
          stripe_customer_id, 
          stripe_subscription_id,
          subscription_status
        FROM users
        WHERE id = $1;`,
            [userId]
        );

        if (result.rows.length === 0) {
            throw new Error("User not found");
        }

        const user = result.rows[0];

        if (!user.stripe_customer_id || !user.stripe_subscription_id) {
            return {
                subscribed: false,
                subscriptionId: user.stripe_subscription_id,
                status: user.subscription_status,
                reason: 'No Stripe subscription linked to this account',
            };
        }

        return {
            subscribed: user.subscription_status === 'active',
            subscriptionId: user.stripe_subscription_id,
            status: user.subscription_status,
        };
    } catch (error) {
        console.error('Error fetching subscription info:', error);
        throw new Error("Failed to retrieve subscription status.");
    }
}


async function stripeSubscription(userId: string|number): Promise<StripeOutput|null>{
    try {
        // Check if they have something in the db
        const { subscriptionId } = await getSubscriptionForUser(userId);

        if (!subscriptionId) {
            return null;
        }

        const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
            expand: ['default_payment_method','items.data.price.product']
        });

        if (!subscription) {
            return null;
        }

        const price = subscription.items.data[0].price;
        const product:Stripe.Product = price.product;
        const productName = product.name;

        return {
            status: subscription.status,
            cancelAt: subscription.cancel_at ? new Date(subscription.cancel_at * 1000) : null,
            currentPeriodEnd: new Date(subscription.items.data[0].current_period_end * 1000),
            since: new Date(subscription.items.data[0].current_period_start * 1000),
            plan: productName,
            price: {
                amount: (price.unit_amount / 100).toFixed(2),
                currency: price.currency.toUpperCase(),
                interval: price.recurring.interval,
            },
            status_flag: {
                isCanceled: subscription.status === 'canceled',
                isScheduledToCancel: subscription.cancel_at_period_end || Boolean(subscription.cancel_at),
                isCurrentlySubscribed: ['active', 'trialing'].includes(subscription.status),
            }
        };
    } catch (error) {
        console.error('Error fetching subscription:', error);
        throw error;
    }
}

interface StripeUser{
    subscribed: boolean;
    subscriptionId: string,
    status: string;
    reason?: string;
}

interface StripeOutput{
    status: string;
    cancelAt: Date|null;
    currentPeriodEnd: Date;
    since: Date;
    plan: string;
    price: {
        amount: string|number;
        currency: string;
        interval: any;
    };
    status_flag: {
        isCanceled: Boolean;
        isScheduledToCancel: Boolean;
        isCurrentlySubscribed: Boolean;
    };
}


async function proEmail(to: string, first_name: string, next_billing_date){

     const filePath = path.join(process.cwd(), 'emailtemplates','ProAccount.html');
    let htmlTemplate: string = fs.readFileSync(filePath, 'utf8');
    
    const currentYear: number = new Date().getFullYear();
    
    htmlTemplate = htmlTemplate
    .replace(/{{first_name}}/g, first_name)
    .replace(/{{next_billing_date}}/g, next_billing_date)
    .replace(/{{current_year}}/g, currentYear.toString());    

    await sendEmail(to,"Welcome to Deglazd Pro!",null,htmlTemplate);
}

export default router;