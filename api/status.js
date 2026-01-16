const https = require('https');

const SYNC_API_BASE = 'https://api.syncpayments.com.br';
const CLIENT_ID = 'b90bdcb5-9e04-4d0b-9eff-d23ae686f187';
const CLIENT_SECRET = process.env.SYNC_CLIENT_SECRET || 'b802f521-7485-4e16-909b-020e51fc7383';

let authToken = null;
let tokenExpiresAt = 0;

function makeRequest(method, path, data = null, headers = {}) {
    return new Promise((resolve, reject) => {
        const url = new URL(path, SYNC_API_BASE);
        const options = {
            method: method,
            headers: { 'Content-Type': 'application/json', ...headers }
        };
        const req = https.request(url, options, (res) => {
            let body = '';
            res.on('data', c => body += c);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try { resolve(JSON.parse(body)); } catch (e) { resolve(body); }
                } else {
                    reject({ status: res.statusCode, body: body });
                }
            });
        });
        req.on('error', e => reject(e));
        if (data) req.write(JSON.stringify(data));
        req.end();
    });
}

async function getAuthToken() {
    if (authToken && Date.now() < tokenExpiresAt) return authToken;
    const response = await makeRequest('POST', '/api/partner/v1/auth-token', {
        client_id: CLIENT_ID, client_secret: CLIENT_SECRET
    });
    authToken = response.access_token;
    tokenExpiresAt = Date.now() + (response.expires_in ? response.expires_in * 1000 : 3600000) - 60000;
    return authToken;
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') { res.status(204).end(); return; }

    const { id } = req.query;

    if (!id) {
        return res.status(400).json({ error: 'Missing id query parameter' });
    }

    try {
        const token = await getAuthToken();
        const statusData = await makeRequest('GET', `/api/partner/v1/transaction/${id}`, null, {
            'Authorization': `Bearer ${token}`
        });
        res.status(200).json(statusData);
    } catch (err) {
        res.status(500).json({ error: err.message || JSON.stringify(err) });
    }
};
