const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = 3334;
const SYNC_API_BASE = 'https://api.syncpayments.com.br';
const CLIENT_ID = 'b90bdcb5-9e04-4d0b-9eff-d23ae686f187';
const CLIENT_SECRET = 'b802f521-7485-4e16-909b-020e51fc7383';

// Cache token
let authToken = null;
let tokenExpiresAt = 0;

// Helper to make HTTPS requests
function makeRequest(method, path, data = null, headers = {}) {
    return new Promise((resolve, reject) => {
        const url = new URL(path, SYNC_API_BASE);
        const options = {
            method: method,
            headers: {
                'Content-Type': 'application/json',
                ...headers
            }
        };

        const req = https.request(url, options, (res) => {
            let body = '';
            res.on('data', (chunk) => body += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try {
                        resolve(JSON.parse(body));
                    } catch (e) {
                        // Some endpoints might return empty body
                        resolve(body);
                    }
                } else {
                    reject({ status: res.statusCode, body: body });
                }
            });
        });

        req.on('error', (e) => reject(e));

        if (data) {
            req.write(JSON.stringify(data));
        }
        req.end();
    });
}

// Auth Flow
async function getAuthToken() {
    // Check if valid
    if (authToken && Date.now() < tokenExpiresAt) {
        return authToken;
    }

    console.log('Refreshing Auth Token...');
    try {
        const response = await makeRequest('POST', '/api/partner/v1/auth-token', {
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET
        });

        // Response structure: { access_token, token_type, expires_in, expires_at }
        authToken = response.access_token;
        // expires_in is seconds, remove 60s for safety
        if (response.expires_in) {
            tokenExpiresAt = Date.now() + (response.expires_in * 1000) - 60000;
        } else {
            tokenExpiresAt = Date.now() + 3600 * 1000; // Default 1h
        }

        return authToken;
    } catch (error) {
        console.error('Auth Failed:', error);
        throw error; // Propagate
    }
}

// Generate valid CPF for defaults (Simple valid generator)
function generateCPF() {
    const rnd = (n) => Math.round(Math.random() * n);
    const mod = (dividend, divisor) => Math.round(dividend - (Math.floor(dividend / divisor) * divisor));
    const n = 9;
    const n1 = rnd(n);
    const n2 = rnd(n);
    const n3 = rnd(n);
    const n4 = rnd(n);
    const n5 = rnd(n);
    const n6 = rnd(n);
    const n7 = rnd(n);
    const n8 = rnd(n);
    const n9 = rnd(n);
    let d1 = n9 * 2 + n8 * 3 + n7 * 4 + n6 * 5 + n5 * 6 + n4 * 7 + n3 * 8 + n2 * 9 + n1 * 10;
    d1 = 11 - (mod(d1, 11));
    if (d1 >= 10) d1 = 0;
    let d2 = d1 * 2 + n9 * 3 + n8 * 4 + n7 * 5 + n6 * 6 + n5 * 7 + n4 * 8 + n3 * 9 + n2 * 10 + n1 * 11;
    d2 = 11 - (mod(d2, 11));
    if (d2 >= 10) d2 = 0;
    return `${n1}${n2}${n3}${n4}${n5}${n6}${n7}${n8}${n9}${d1}${d2}`;
}

const mimeTypes = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
};

const server = http.createServer(async (req, res) => {
    // Enable CORS for local testing if needed (though we serve same origin)
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;

    // API ENDPOINTS
    if (pathname === '/api/create-pix' && req.method === 'POST') {
        let bodyStr = '';
        req.on('data', chunk => bodyStr += chunk);
        req.on('end', async () => {
            try {
                const body = JSON.parse(bodyStr);
                // { email, planPrice, planName }
                const token = await getAuthToken();

                const payload = {
                    amount: parseFloat(body.planPrice),
                    description: body.planName || 'Assinatura',
                    webhook_url: 'https://example.com/webhook', // Dummy, required
                    client: {
                        name: 'Cliente Visitante', // Use fixed or extracted
                        cpf: generateCPF(), // Fixed/Generated
                        email: body.email,
                        phone: '11999999999' // Fixed
                    }
                };

                console.log('Creating Charge:', payload.amount, payload.client.email);
                const pixData = await makeRequest('POST', '/api/partner/v1/cash-in', payload, {
                    'Authorization': `Bearer ${token}`
                });

                // Expect: { message, pix_code, identifier }
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(pixData));

            } catch (err) {
                console.error('API Error:', err);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message || err.body || 'Internal Error' }));
            }
        });
        return;
    }

    if (pathname.startsWith('/api/status/') && req.method === 'GET') {
        const id = pathname.split('/').pop();
        try {
            const token = await getAuthToken();
            const statusData = await makeRequest('GET', `/api/partner/v1/transaction/${id}`, null, {
                'Authorization': `Bearer ${token}`
            });
            // Expect: { data: { status: 'completed' | 'pending' ... } }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(statusData));
        } catch (err) {
            console.error('Status Error:', err);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(err));
        }
        return;
    }

    // STATIC FILE SERVING
    let filePath = path.join(__dirname, pathname === '/' ? 'index.html' : pathname);
    let extname = String(path.extname(filePath)).toLowerCase();

    // Check if it's the injected script we are about to create
    if (pathname === '/js/payment-logic.js') {
        // We will serve this from the file system, make sure it maps correctly
    }

    const serve = (fPath, cType) => {
        fs.readFile(fPath, (err, content) => {
            if (err) {
                if (err.code == 'ENOENT') {
                    // Try 404
                    fs.readFile(path.join(__dirname, '404.html'), (e, c) => {
                        res.writeHead(404, { 'Content-Type': 'text/html' });
                        res.end(c || '404', 'utf-8');
                    });
                } else {
                    res.writeHead(500);
                    res.end('Server Error: ' + err.code);
                }
            } else {
                res.writeHead(200, { 'Content-Type': cType });
                res.end(content, 'utf-8');
            }
        });
    };

    if (!extname && !pathname.endsWith('/')) {
        // Try adding .html
        const htmlPath = filePath + '.html';
        fs.access(htmlPath, fs.constants.F_OK, (err) => {
            if (!err) serve(htmlPath, 'text/html');
            else serve(filePath, 'application/octet-stream');
        });
    } else {
        serve(filePath, mimeTypes[extname] || 'application/octet-stream');
    }

});

server.listen(PORT, () => {
    console.log(`OnlyFlix Server running at http://localhost:${PORT}`);
});
