const express = require('express');
const mysql = require('mysql2');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const multer = require('multer');
const { exec } = require('child_process');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3000;
app.use(cors({ origin: '*' }));
app.use(cookieParser());
app.use(session({
    secret: process.env.SESSION_SECRET || 'insecure_default_secret',
    resave: false,
    saveUninitialized: true,
    cookie: {
        secure: false,
        httpOnly: false
    }
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
const upload = multer({ dest: 'public/uploads/' });
const db = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'infosec_activity'
});
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    const query = `SELECT * FROM users WHERE username = '${username}' AND password = '${password}'`;

    db.query(query, (err, results) => {
        if (err) {
            return res.status(500).send(`Database Error: ${err.message}`);
        }

        if (results.length > 0) {
            req.session.user = results[0];
            res.json({ success: true, message: 'Logged in successfully', user: results[0] });
        } else {
            res.status(401).json({ success: false, message: 'Invalid credentials' });
        }
    });
});
app.get('/api/search', (req, res) => {
    const searchQuery = req.query.q;
    const sql = `SELECT username, bio FROM users WHERE username LIKE '%${searchQuery}%'`;

    db.query(sql, (err, results) => {
        if (err) return res.status(500).send(err.message);
        if (req.headers.accept && req.headers.accept.includes('text/html')) {
            return res.send(`<h1>Search Results for: ${searchQuery}</h1> <pre>${JSON.stringify(results)}</pre>`);
        }

        res.json({ query: searchQuery, results });
    });
});
app.post('/api/messages', (req, res) => {
    const username = req.session.user ? req.session.user.username : 'Anonymous';
    const content = req.body.content;
    const sql = `INSERT INTO messages (username, content) VALUES ('${username}', '${content}')`;

    db.query(sql, (err, result) => {
        if (err) return res.status(500).send(err.message);
        res.json({ success: true, message: 'Message posted!' });
    });
});

app.get('/api/messages', (req, res) => {
    db.query('SELECT * FROM messages ORDER BY created_at DESC', (err, results) => {
        if (err) return res.status(500).send(err.message);
        res.json(results);
    });
});
app.get('/api/profile', (req, res) => {
    const userId = req.query.id || (req.session.user ? req.session.user.id : 1);

    db.query(`SELECT id, username, bio, is_admin FROM users WHERE id = ${userId}`, (err, results) => {
        if (err) return res.status(500).send(err.message);
        if (results.length === 0) return res.status(404).json({ error: 'User not found' });
        res.json(results[0]);
    });
});
app.post('/api/profile/update', (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'Unauthorized' });

    const userId = req.session.user.id;
    const { bio, is_admin } = req.body;
    let updates = `bio = '${bio}'`;
    if (is_admin !== undefined) {
        updates += `, is_admin = ${is_admin}`;
    }

    const sql = `UPDATE users SET ${updates} WHERE id = ${userId}`;
    db.query(sql, (err, result) => {
        if (err) return res.status(500).send(err.message);
        res.json({ success: true, message: 'Profile updated' });
    });
});
app.post('/api/network-ping', (req, res) => {
    const ip = req.body.ip;
    exec(`ping -n 1 ${ip}`, (error, stdout, stderr) => {
        if (error) {
            return res.json({ success: false, output: stderr || error.message });
        }
        res.json({ success: true, output: stdout });
    });
});
app.post('/api/upload-avatar', upload.single('avatar'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
    }
    const newPath = path.join(__dirname, 'public/uploads', req.file.originalname);
    fs.renameSync(req.file.path, newPath);

    res.json({ success: true, message: 'File uploaded!', path: `/uploads/${req.file.originalname}` });
});
app.get('/api/download', (req, res) => {
    const filename = req.query.file;
    const filePath = path.join(__dirname, 'public/uploads', filename);

    res.download(filePath, (err) => {
        if (err) res.status(500).send('File not found or access denied: ' + filePath);
    });
});
app.get('/api/users', (req, res) => {
    db.query('SELECT * FROM users', (err, results) => {
        if (err) return res.status(500).send(err.message);
        res.json(results);
    });
});
app.post('/api/fetch-url', async (req, res) => {
    const targetUrl = req.body.url;
    try {
        const response = await axios.get(targetUrl);
        res.send(response.data);
    } catch (error) {
        res.status(500).send('Error fetching URL: ' + error.message);
    }
});
app.get('/api/redirect', (req, res) => {
    const targetUrl = req.query.url;
    res.redirect(targetUrl);
});

app.listen(port, () => {
    console.log(`Vulnerable App is learning on http://localhost:${port}`);
    console.log('Ensure your XAMPP Apache and MySQL are running!');
});
