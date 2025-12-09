require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const fetch = require('node-fetch');

const app = express();
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// ===== Env vars =====
const PORT = process.env.PORT || 3000;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN;
const ACCESS_TOKEN = process.env.ACCESS_TOKEN;
const GRAPH_VERSION = process.env.GRAPH_API_VERSION || 'v21.0';

// ===== Basic middleware to see ALL incoming requests =====
app.use((req, res, next) => {
  console.log('Incoming:', req.method, req.url);
  next();
});

// ===== Helper to send WhatsApp messages =====
async function sendMessage(phoneNumberId, to, bodyText) {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`;

  const payload = {
    messaging_product: "whatsapp",
    to,
    type: "text",
    text: { body: bodyText }
  };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${ACCESS_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (!res.ok) {
      console.error('sendMessage failed:', res.status, data);
    } else {
      console.log('sendMessage ok:', data);
    }
    return data;
  } catch (err) {
    console.error('sendMessage error:', err);
  }
}

// ===== GET /webhook (Verification from Meta) =====
app.get('/webhook', (req, res) => {
  console.log('--- GET /webhook called ---');
  console.log('Query params:', req.query);
  console.log('ENV VERIFY_TOKEN:', JSON.stringify(VERIFY_TOKEN));

  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('WEBHOOK_VERIFIED ✅');
    return res.status(200).send(challenge);
  } else {
    console.log('Webhook verification failed ❌');
    console.log('mode:', mode, 'token:', token);
    return res.sendStatus(403);
  }
});

// ===== POST /webhook (incoming WhatsApp messages) =====
app.post('/webhook', async (req, res) => {
  console.log('--- POST /webhook called ---');
  console.log('INCOMING BODY:', JSON.stringify(req.body, null, 2));

  try {
    const body = req.body;
    // Always respond 200 to Meta quickly
    if (!body || !body.entry) {
      console.log('No entry in body');
      return res.sendStatus(200);
    }

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const val = change.value;
        if (!val || !val.messages) continue;

        const phoneNumberId = process.env.PHONE_NUMBER_ID;
        if (!phoneNumberId) {
          console.log('No phone_number_id found in metadata');
          continue;
        }

        for (const message of val.messages) {
          const from = message.from;
          const text = (message.text && message.text.body) ? message.text.body.trim() : '';

          console.log('Message from', from, '->', text);

          // Very simple logic for now
          if (/^(start|hi|hello|hey)$/i.test(text)) {
            await sendMessage(phoneNumberId, from, "Q1: What's your full name?");
          } else {
            await sendMessage(phoneNumberId, from, `You said: "${text}" ✅`);
          }
        }
      }
    }

    return res.sendStatus(200);
  } catch (err) {
    console.error('Webhook handler error:', err);
    return res.sendStatus(500);
  }
});

// ===== Health check (optional) =====
app.get('/', (req, res) => {
  res.send('WhatsApp bot server is running');
});

// ===== Start server =====
app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
  console.log('Make sure your Meta callback URL is:');
  console.log(`https://<your-ngrok-domain>/webhook`);
});
