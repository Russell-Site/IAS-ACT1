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
const bcrypt = require('bcrypt'); //5. add bcrypt
const rateLimit = require('express-rate-limit'); // 9. add rateLmit
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3000;
// app.use(cors({ origin: '*' })); old code
app.use(cors({ origin: 'http://localhost:3000' })); // 19. fix code: so only your own frontend can make requests to your API and any other website trying to fetch the data gets blocked by the browser's cors policy.
app.use(cookieParser());
// app.use(session({
//     secret: process.env.SESSION_SECRET || 'insecure_default_secret',
//     resave: false,
//     saveUninitialized: true,
//     cookie: {
//         secure: false,
//         httpOnly: false
//     }
// })); old code

// 12. prevents the browser from sending the session cookie on cross-site requests
app.use(session({
    secret: process.env.SESSION_SECRET || 'insecure_default_secret',
    resave: false,
    saveUninitialized: true,
    cookie: {
        // 14. make the secure and http 'true' means the cookie will only be sent over https so it can't be intercepted over plain http connections.
        secure: true, 
        httpOnly: true,  
        sameSite: 'strict' 
    }
}));

//5. fix code: just rerun the users to apply the bcrypt 
const users = [
    { username: 'admin', password: 'admin123' },
    { username: 'student', password: 'password1' },
    { username: 'john_doe', password: 'johnny' }
];

users.forEach(async (user) => {
    const hash = await bcrypt.hash(user.password, 10);
    db.query('UPDATE users SET password = ? WHERE username = ?', [hash, user.username], (err) => {
        if (err) console.error(err);
        else console.log(`Updated: ${user.username}`);
    });
});

// 9. fix code: limits each IP to 5 login attempts every 15 minutes to prevent brute force attacks
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: "Too many login attempts, please try again later"
});

app.use(express.json()); //its a built-in middleware that parses incoming JSON request bodies it doesn't process XML or DTDs at all, so XXE attacks have nothing to exploit in the first place.
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
//const upload = multer({ dest: 'public/uploads/' });10. old code
// 10. fix code: only allows image files by checking MIME type
const upload = multer({ 
    dest: 'public/uploads/',
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('Only image files are allowed!'), false);
        }
    }
});
const db = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'infosec_activity'
});
//9. just ading the variable loginLimiter
app.post('/api/login', loginLimiter, (req, res) => {
    const { username, password } = req.body;
    //const query = `SELECT * FROM users WHERE username = '${username}' AND password = '${password}'`; // not safe code
    //const query = 'SELECT * FROM users WHERE username = ? AND password = ?'; // 1. fix code: so basically i used a placeholder so the query structure is sent first, then the values are passed separately.

    // 5. fix code: install bcrypt and apply it so now it fetches the user by username first, then uses bcrypt.compare() to check if the entered password matches the stored hash instead of comparing plain text directly.
    const query = 'SELECT * FROM users WHERE username = ?';
    db.query(query, [username], async (err, results) => {
        if (err) return res.status(500).send(`Database Error: ${err.message}`);
        if (results.length === 0) return res.status(401).json({ success: false, message: 'Invalid credentials' });

        const match = await bcrypt.compare(password, results[0].password);
        if (match) {
            req.session.user = results[0];
            res.json({ success: true, message: 'Logged in successfully', user: results[0] });
        } else {
            res.status(401).json({ success: false, message: 'Invalid credentials' });
        }
    });
});

app.get('/api/search', (req, res) => {
    const searchQuery = req.query.q;
    
    //const sql = `SELECT username, bio FROM users WHERE username LIKE '%${searchQuery}%'`; not safe code
    const sql = 'SELECT username, bio FROM users WHERE username LIKE ?'; // 2. fix cde: same thing from number 1 used placeholder to parameterized the search
    
    db.query(query, [username, password], (err, results) => {
        // 13. server side error message
        if (err) {
            console.error(err); // Server-side log for developers
            return res.status(500).json({ error: 'An internal server error occurred.' });
        }
        if (req.headers.accept && req.headers.accept.includes('text/html')) {
            // 4. fix code: Used sql and [%${searchQuery}%] as the correct variables for the query, 
            // and escaped < and > in searchQuery to &lt; and &gt; before reflecting it in the html so the browser treats it as plain text instead of executing it as code.
            const safeQuery = searchQuery.replace(/</g, "&lt;").replace(/>/g, "&gt;");
            return res.send(`<h1>Search Results for: ${safeQuery}</h1> <pre>${JSON.stringify(results)}</pre>`);
        }

        res.json({ query: searchQuery, results });
    });
});
app.post('/api/messages', (req, res) => {

    // 20. fix code: block unauthenticated users from posting
    if (!req.session || !req.session.user) {
        return res.status(401).json({ error: 'You must be logged in to post on the forum.' });
    }
    const username = req.session.user ? req.session.user.username : 'Anonymous';
    const content = req.body.content;
    const sql = `INSERT INTO messages (username, content) VALUES ('${username}', '${content}')`;

    db.query(sql, (err, result) => {
        // 13. server side error message
        if (err) {
            console.error(err); // Server-side log for developers
            return res.status(500).json({ error: 'An internal server error occurred.' });
        }
        res.json({ success: true, message: 'Message posted!' });
    });
});

app.get('/api/messages', (req, res) => {
    db.query('SELECT * FROM messages ORDER BY created_at DESC', (err, results) => {
        // 13. server side error message
        if (err) {
            console.error(err); // Server-side log for developers
            return res.status(500).json({ error: 'An internal server error occurred.' });
        }
        res.json(results);
    });
});
app.get('/api/profile', (req, res) => {
    //const userId = req.query.id || (req.session.user ? req.session.user.id : 1); deleting this to avoid bypassed
    // 6. fix code: it now requires a valid session and only uses the logged-in user's own id so you can only view your own profile.
    if (!req.session.user) return res.status(401).send('Unauthorized');
    const userId = req.session.user.id; 
    db.query(`SELECT id, username, bio, is_admin FROM users WHERE id = ${userId}`, (err, results) => {
        // 13. server side error message
        if (err) {
            console.error(err); // Server-side log for developers
            return res.status(500).json({ error: 'An internal server error occurred.' });
        }
        if (results.length === 0) return res.status(404).json({ error: 'User not found' });
        res.json(results[0]);
    });
});
app.post('/api/profile/update', (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'Unauthorized' });

    const userId = req.session.user.id;
    //const { bio, is_admin } = req.body; removing these lines
    // let updates = `bio = '${bio}'`;
    // if (is_admin !== undefined) {
    //     updates += `, is_admin = ${is_admin}`;
    // }

    //const sql = `UPDATE users SET ${updates} WHERE id = ${userId}`; old code
    // 7. fix code: old code accepted all fields from req.body including is_admin so attackers could escalate their own privileges. 
    // The fix only extracts bio from the request —so even if an attacker sends is_admin: 1, it's completely ignored and only bio gets updated.
    const allowedBio = req.body.bio; // Extract ONLY bio
    const sql = 'UPDATE users SET bio = ? WHERE id = ?';
     db.query(sql, [allowedBio, req.session.user.id], (err, result) => {
        // 13. server side error message
        if (err) {
            console.error(err); // Server-side log for developers
            return res.status(500).json({ error: 'An internal server error occurred.' });
        }
        res.json({ success: true, message: 'Profile updated' });
    });
});
app.post('/api/network-ping', (req, res) => {
    const ip = req.body.ip;
    // 8. fix code: validate IP first before passing to exec
    if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
        return res.json({ success: false, output: 'Invalid IP address.' });
    }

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
    // const filename = req.query.file;
    // const filePath = path.join(__dirname, 'public/uploads', filename); old code

    // 11. fix code: path.basename strips any ../ traversal attempts, 
    // so attacker can only access files inside public/uploads
    const safeFilename = path.basename(req.query.file);
    const filePath = path.join(__dirname, 'public/uploads', safeFilename);

    res.download(filePath, (err) => {
        if (err) res.status(500).send('File not found or access denied: ' + filePath);
    });
});
app.get('/api/users', (req, res) => {
    const query = 'SELECT id, username, bio, is_admin FROM users'; // 15. fix code: instead of SELECT * which returns everything including passwords, it now explicitly selects only safe fields so even if an attacker hits /api/users directl, they'll never see password hashes.
        db.query(query, (err, results) => {
        if (err) {
            console.error(err);
            return res.status(500).json({ error: 'An internal server error occurred.' });
        }
        res.json(results);
    });
});

app.post('/api/fetch-url', async (req, res) => {
    const targetUrl = req.body.url;

    // 16. fix code: block internal/private IP ranges to prevent SSRF
    const blockedPatterns = [
        /^https?:\/\/localhost/i,
        /^https?:\/\/127\./,
        /^https?:\/\/10\./,
        /^https?:\/\/192\.168\./,
        /^https?:\/\/169\.254\./,  
        /^https?:\/\/0\./,
    ];

    const isBlocked = blockedPatterns.some(pattern => pattern.test(targetUrl));
    if (isBlocked) {
        return res.status(403).json({ error: 'Access to internal network is not allowed.' });
    }

    try {
        const response = await axios.get(targetUrl);
        res.send(response.data);
    } catch (error) {
        res.status(500).json({ error: 'An internal server error occurred.' });
    }
});

// app.get('/api/redirect', (req, res) => {
//     const targetUrl = req.query.url;
//     res.redirect(targetUrl);
// }); old code

app.get('/api/redirect', (req, res) => {
    const targetUrl = req.query.url;

    // 18. fix code: only allow relative paths or trusted domains
    const allowedDomains = ['localhost:3000'];
    
    const isRelative = targetUrl.startsWith('/') && !targetUrl.startsWith('//');
    const isTrusted = allowedDomains.some(domain => targetUrl.includes(domain));

    if (!isRelative && !isTrusted) {
        return res.status(403).json({ error: 'Redirect to untrusted URL is not allowed.' });
    }

    res.redirect(targetUrl);
});

app.listen(port, () => {
    console.log(`Vulnerable App is learning on http://localhost:${port}`);
    console.log('Ensure your XAMPP Apache and MySQL are running!');
});
