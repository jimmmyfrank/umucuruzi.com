const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
const fs = require('fs');
const { sequelize } = require('./models');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

/* ═══════════════════════════════════════════════════════════════
   Middleware
   ═══════════════════════════════════════════════════════════════ */
app.use(cors({
  origin: '*',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(morgan('dev'));

/* ═══════════════════════════════════════════════════════════════
   Debug endpoint
   ═══════════════════════════════════════════════════════════════ */
const { User } = require('./models');
const bcrypt = require('bcryptjs');

app.post('/api/debug-login', async (req, res) => {
  const { username, password } = req.body;
  console.log('Debug attempt received:', username);

  const user = await User.findOne({ where: { username } });
  if (!user) return res.json({ message: '❌ User not found in DB', userFound: false });

  const valid = await bcrypt.compare(password, user.password_hash);
  res.json({
    userFound: true,
    role: user.role,
    passwordMatches: valid,
    activeStatus: user.is_active,
  });
});

/* ═══════════════════════════════════════════════════════════════
   Uploads
   ═══════════════════════════════════════════════════════════════ */
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

app.use('/uploads', (req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
}, express.static(path.join(__dirname, 'uploads')));

/* ═══════════════════════════════════════════════════════════════
   ROUTES — all mounted with /api prefix (client expects /api)
   ═══════════════════════════════════════════════════════════════ */
app.use('/api/categories', require('./routes/categoryRoutes'));
app.use('/api/ads', require('./routes/adRoutes'));
app.use('/api/users', require('./routes/userRoutes'));
app.use('/api/markets', require('./routes/marketRoutes'));
app.use('/api/loyalty', require('./routes/loyaltyRoutes'));
app.use('/api/search', require('./routes/searchRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));

/* ── PUBLIC trader endpoints — mounted directly here to bypass any
      routing in routes/index.js. No auth. ── */
try {
  const traderController = require('./controllers/traderController');
  const publicTradersRouter = express.Router();

  if (typeof traderController.getNearbyTraders === 'function') {
    publicTradersRouter.get('/nearby', traderController.getNearbyTraders);
  } else {
    console.error('[server] traderController.getNearbyTraders is NOT a function');
  }

  if (typeof traderController.getBusinessCategories === 'function') {
    publicTradersRouter.get('/business-categories', traderController.getBusinessCategories);
  } else {
    console.error('[server] traderController.getBusinessCategories is NOT a function');
  }

  app.use('/api/traders', publicTradersRouter);
  console.log('✅ /api/traders/nearby — public');
  console.log('✅ /api/traders/business-categories — public');
} catch (e) {
  console.error('[server] failed to load traderController:', e.message);
}

/* ── Generic /api router — LAST ── */
app.use('/api', require('./routes'));

/* ═══════════════════════════════════════════════════════════════
   Root + error handling
   ═══════════════════════════════════════════════════════════════ */
app.get('/', (req, res) => res.send('Umucuruzi API is running'));

app.use((err, req, res, next) => {
  console.error('Error:', err);
  if (err.name === 'MulterError') {
    return res.status(400).json({ error: err.message });
  }
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

/* ═══════════════════════════════════════════════════════════════
   Boot
   ═══════════════════════════════════════════════════════════════ */
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📁 Uploads directory: ${uploadDir}`);
});

sequelize.sync({ alter: false })
  .then(() => console.log('Database connected and synced successfully 🎉'))
  .catch(err => console.error('DB connection failed:', err));
