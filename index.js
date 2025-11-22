const express = require('express');
const cors = require('cors');
require('dotenv').config();
const jwt = require('jsonwebtoken')
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const app = express();
const port = process.env.PORT || 3000;

const admin = require("firebase-admin");

const serviceAccount = require("./smart-deals_firebase-adminsdk.json");

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});


//Middleware
app.use(cors());
app.use(express.json());

const logger = (req, res, next) =>{
    console.log('logging info')
    next();
}

const verifyFireBaseToken = async(req, res, next) =>{
    console.log('in the verify middleware', req.headers.authorization)
    if(!req.headers.authorization){
        // do not allow to go
        return res.status(401).send({message: 'unauthorized access'})
    }
    const token = req.headers.authorization.split(' ')[1]
    if(!token){
        return res.status(401).send({message: 'unauthorized access'})
    }

    // verify id token
    try{
        const userInfo = await admin.auth().verifyIdToken(token);
        req.token_email= userInfo.email;
        console.log("after token validation",userInfo);
        next();
    }
    catch{
        return res.status(401).send({message: 'unauthorized access'})
    }
}

const verifyJWTToken = (req, res, next) =>{
    // console.log('in middleware',req.headers)
    const authorization = req.headers.authorization;
    if(!authorization){
        return res.status(401).send({message: 'unauthorized access'})
    }
    const token = authorization.split(' ')[1]
    if(!token){
        return res.status(401).send({message: 'unauthorized access'})
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) =>{
        if(err){
            return res.status(401).send({message: 'unauthorized access'})
        }
        // put it in the right place
        console.log('after decoded', decoded)
        req.token_email = decoded.email;
        next();
    })
}


const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.5grmxkk.mongodb.net/?appName=Cluster0`;

const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

app.get('/', (req, res) => {
    res.send('Smart server is running');
});

async function run() {
    try {
        await client.connect();

        const db = client.db('smart_db');
        const productsCollection = db.collection('products');
        const bidsCollection = db.collection('bids');
        const usersCollection = db.collection('users');

        // --------------------------
        // JWT API
        // --------------------------
        app.post('/getToken', (req, res) =>{
            const loggedUser = req.body;
            const token = jwt.sign(loggedUser, process.env.JWT_SECRET, {expiresIn: '1h'})
            res.send({ token: token})
        })

        // --------------------------
        // USERS API
        // --------------------------
        app.post('/users', async (req, res) => {
            const newUser = req.body;
            const query = { email: newUser.email };

            const existingUser = await usersCollection.findOne(query);
            if (existingUser) {
                return res.send({ message: 'User already exists' });
            }

            const result = await usersCollection.insertOne(newUser);
            res.send(result);
        });

        // --------------------------
        // PRODUCTS API
        // --------------------------

        app.get('/products', async (req, res) => {
            const email = req.query.email;
            const query = {};

            if (email) query.email = email;

            const result = await productsCollection.find(query).toArray();
            res.send(result);
        });

        app.get('/latest-product', async (req, res) => {
            const result = await productsCollection
                .find()
                .sort({ created_at: -1 })
                .limit(6)
                .toArray();
            res.send(result);
        });

        app.get('/products/:id', async (req, res) => {
            const id = req.params.id;
            const result = await productsCollection.findOne({ _id: new ObjectId(id) });
            res.send(result);
        });

        app.post('/products', async (req, res) => {
            const newProduct = req.body;
            const result = await productsCollection.insertOne(newProduct);
            res.send(result);
        });

        app.patch('/products/:id', async (req, res) => {
            const id = req.params.id;
            const update = req.body;

            const result = await productsCollection.updateOne(
                { _id: new ObjectId(id) },
                { $set: update }
            );

            res.send(result);
        });

        app.delete('/products/:id', async (req, res) => {
            const id = req.params.id;
            const result = await productsCollection.deleteOne({ _id: new ObjectId(id) });
            res.send(result);
        });

        // --------------------------
        // BIDS API
        // --------------------------
        app.get('/bids', verifyJWTToken, async (req, res) => {
            console.log( 'inside the api', req.headers)
            const email = req.query.email;
            const query = {}
            if(email){
                query.buyer_email = email
            }


            //verify user
            if(email !== req.token_email){
                return res.status(403).send({message: 'forbidden access'})
            }

            const cursor = bidsCollection.find(query)
            const result = await cursor.toArray()
            res.send(result);
        })
        // Get all bids OR bids by email
        // app.get('/bids', logger, verifyFireBaseToken, async (req, res) => {
        //     console.log('headers',req.headers)
        //     const email = req.query.email;
        //     const query = {};

        //     if (email) {
        //         if (email !== req.token_email){
        //             return res.status(403).send({message: 'forbidden access'})
        //         }
        //         query.buyer_email = email;
        //     } 
                

        //     const result = await bidsCollection.find(query).toArray();
        //     res.send(result);
        // });

        // Get bids for a specific product
        app.get('/products/bids/:productId', verifyFireBaseToken, async (req, res) => {
            const productId = req.params.productId;

            const result = await bidsCollection
                .find({ product: productId })
                .sort({ bid_price: -1 })
                .toArray();

            res.send(result);
        });

        // FIXED: Correct POST /bids (used for placing a bid)
        app.post('/bids', async (req, res) => {
            const newBid = req.body;

            // Ensure bid_price is number
            newBid.bid_price = Number(newBid.bid_price);

            const result = await bidsCollection.insertOne(newBid);
            res.send(result);
        });

        // Delete a bid
        app.delete('/bids/:id', async (req, res) => {
            const id = req.params.id;
            const result = await bidsCollection.deleteOne({ _id: new ObjectId(id) });
            res.send(result);
        });

        // MongoDB connection success test
        await client.db("admin").command({ ping: 1 });
        console.log("Connected to MongoDB successfully!");

    } finally {

    }
}

run().catch(console.dir);

app.listen(port, () => {
    console.log(`Smart server is running on port: ${port}`);
});
