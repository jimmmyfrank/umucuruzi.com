// controllers/marketController.js
const {
  Market,
  MarketMembership,
  User,
  TraderProfile,
  Product,
  Category,
  Loyalty,
  Notification,
  sequelize,
} = require('../models');
const { Op } = require('sequelize');

/* ────────────────────────────────────────────────────────────────
   Helper: create an in-app notification (matches your DB schema)
   notifications: { user_id, type, title, message, related_type, related_id }
   ──────────────────────────────────────────────────────────────── */
const createNotification = async (
  userId,
  title,
  message,
  relatedType = null,
  relatedId = null,
) => {
  try {
    await Notification.create({
      user_id: userId,
      type: 'push',
      title,
      message,
      related_type: relatedType,
      related_id: relatedId,
      is_read: false,
    });
  } catch (err) {
    console.error('[notify] failed:', err?.message || err);
  }
};

/* ────────────────────────────────────────────────────────────────
   GET /markets  — list all active markets
   ──────────────────────────────────────────────────────────────── */
exports.getAllMarkets = async (req, res) => {
  try {
    const markets = await Market.findAll({
      where: { is_active: true },
      order: [['name', 'ASC']],
    });
    res.json(markets);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

/* ────────────────────────────────────────────────────────────────
   GET /markets/:id  — one market with members + products
   ──────────────────────────────────────────────────────────────── */
exports.getMarketById = async (req, res) => {
  try {
    const market = await Market.findOne({
      where: { id: req.params.id, is_active: true },
      include: [
        {
          model: MarketMembership,
          required: false,
          where: { is_active: true },
          include: [
            {
              model: User,
              attributes: ['id', 'full_name', 'username', 'profile_image', 'is_active'],
              include: [
                { model: TraderProfile, attributes: ['shop_name', 'description'] },
                {
                  model: Product,
                  where: { is_active: true },
                  required: false,
                  include: [{ model: Category }],
                },
              ],
            },
          ],
        },
      ],
    });
    if (!market) return res.status(404).json({ error: 'Market not found' });
    res.json(market);
  } catch (err) {
    console.error('Error in getMarketById:', err);
    res.status(500).json({ error: err.message });
  }
};

/* ────────────────────────────────────────────────────────────────
   GET /markets/my  — markets the logged-in trader is a member of
   ──────────────────────────────────────────────────────────────── */
exports.getMyMarkets = async (req, res) => {
  try {
    const memberships = await MarketMembership.findAll({
      where: { trader_id: req.user.id },
      include: [{ model: Market, where: { is_active: true } }],
      order: [['joined_at', 'DESC']],
    });
    res.json(memberships);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/* ────────────────────────────────────────────────────────────────
   POST /markets  — create a market
   ──────────────────────────────────────────────────────────────── */
exports.createMarket = async (req, res) => {
  try {
    const {
      name,
      district,
      sector,
      cell,
      village,
      coordinates,
      description,
      days_active,
      logo_image,
      banner_image,
    } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Market name is required' });
    }

    const market = await Market.create({
      name: name.trim(),
      district,
      sector,
      cell,
      village,
      coordinates,
      description,
      days_active: days_active || [],
      logo_image,
      banner_image,
      created_by: req.user.id,
    });
    res.status(201).json(market);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/* ────────────────────────────────────────────────────────────────
   PUT /markets/:id  — update a market
   ──────────────────────────────────────────────────────────────── */
exports.updateMarket = async (req, res) => {
  try {
    const market = await Market.findByPk(req.params.id);
    if (!market) return res.status(404).json({ error: 'Market not found' });

    if (market.created_by !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not authorized' });
    }

    await market.update(req.body);
    res.json(market);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/* ═══════════════════════════════════════════════════════════════
   POST /markets/:id/join  — trader joins a market
   ✅ New: loyal customers of the trader get notified
   ✅ New: other active members of the market get notified
   ═══════════════════════════════════════════════════════════════ */
exports.joinMarket = async (req, res) => {
  const transaction = await sequelize.transaction();
  try {
    const marketId = req.params.id;
    const traderId = req.user.id;

    /* ── 1. Validate the market ── */
    const market = await Market.findByPk(marketId, { transaction });
    if (!market || !market.is_active) {
      await transaction.rollback();
      return res.status(404).json({ error: 'Market not found' });
    }

    /* ── 2. Check for existing membership ── */
    const existing = await MarketMembership.findOne({
      where: { market_id: marketId, trader_id: traderId },
      transaction,
    });

    let membership;
    let isNewJoin = false;

    if (existing) {
      if (existing.is_active) {
        await transaction.rollback();
        return res.status(400).json({ error: 'Already joined' });
      }
      /* Re-join: flip back to active */
      await existing.update({ is_active: true }, { transaction });
      membership = existing;
      isNewJoin = true;
    } else {
      membership = await MarketMembership.create(
        {
          market_id: marketId,
          trader_id: traderId,
          is_active: true,
        },
        { transaction },
      );
      isNewJoin = true;
    }

    await transaction.commit();

    /* ── 3. Notifications (outside transaction so they don't block) ── */
    if (isNewJoin) {
      try {
        /* 3a. Trader's profile for the display name */
        const traderProfile = await TraderProfile.findOne({
          where: { user_id: traderId },
          attributes: ['shop_name'],
        });
        const traderName =
          traderProfile?.shop_name || req.user.full_name || 'A trader';

        /* 3b. Find all loyal customers of this trader */
        const loyalities = await Loyalty.findAll({
          where: { trader_id: traderId },
          attributes: ['customer_id', 'points'],
        });

        const loyalCustomerIds = [
          ...new Set(loyalities.map((l) => l.customer_id).filter(Boolean)),
        ];

        /* 3c. Notify each loyal customer */
        await Promise.all(
          loyalCustomerIds.map((customerId) =>
            createNotification(
              customerId,
              `🛍️ ${traderName} joined ${market.name}`,
              `${traderName} is now selling at ${market.name} (${
                market.district || 'near you'
              }). Check out their shop in the market!`,
              'market',
              market.id,
            ),
          ),
        );

        /* 3d. Notify other active members of the same market */
        const otherMembers = await MarketMembership.findAll({
          where: {
            market_id: marketId,
            is_active: true,
            trader_id: { [Op.ne]: traderId },
          },
          attributes: ['trader_id'],
        });

        const otherMemberIds = [
          ...new Set(otherMembers.map((m) => m.trader_id).filter(Boolean)),
        ];

        await Promise.all(
          otherMemberIds.map((memberId) =>
            createNotification(
              memberId,
              `🏪 New seller at ${market.name}`,
              `${traderName} just joined ${market.name}. Say hi!`,
              'market',
              market.id,
            ),
          ),
        );

        console.log(
          `[market:join] notified ${loyalCustomerIds.length} loyal customers + ${otherMemberIds.length} fellow members for market #${marketId}`,
        );
      } catch (notifyErr) {
        console.warn('[market:join] notification failed:', notifyErr?.message);
      }
    }

    /* ── 4. Respond ── */
    if (existing) {
      return res.json({ message: 'Rejoined market', membership });
    }
    res.status(201).json(membership);
  } catch (err) {
    await transaction.rollback();
    console.error('[market:join] error:', err);
    res.status(500).json({ error: err.message });
  }
};

/* ────────────────────────────────────────────────────────────────
   DELETE /markets/leave/:id  — leave a market (deactivate membership)
   ──────────────────────────────────────────────────────────────── */
exports.leaveMarket = async (req, res) => {
  try {
    console.log('🔍 Leave market with membership ID:', req.params.id);
    const membership = await MarketMembership.findOne({
      where: { id: req.params.id, trader_id: req.user.id },
    });
    if (!membership) {
      console.log('❌ Membership not found');
      return res.status(404).json({ error: 'Membership not found' });
    }
    await membership.update({ is_active: false });
    console.log('✅ Membership deactivated');
    res.json({ message: 'Left market' });
  } catch (err) {
    console.error('❌ LeaveMarket error:', err);
    res.status(500).json({ error: err.message });
  }
};

/* ────────────────────────────────────────────────────────────────
   Nearby markets (haversine)
   ──────────────────────────────────────────────────────────────── */
const getDistanceKm = (lat1, lon1, lat2, lon2) => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

exports.getNearbyMarkets = async (req, res) => {
  try {
    const { lat, lng, radius = 50, sort = 'distance' } = req.query;

    if (!lat || !lng) {
      return res.status(400).json({ error: 'lat and lng are required' });
    }

    const userLat = parseFloat(lat);
    const userLng = parseFloat(lng);
    const maxRadius = parseFloat(radius);

    const markets = await Market.findAll({
      where: { is_active: true },
    });

    const withDistance = markets.map((m) => {
      const plain = m.toJSON();
      const coords = plain.coordinates;
      let distance = null;
      if (coords && typeof coords === 'string') {
        const [latStr, lngStr] = coords.split(',').map((s) => s.trim());
        const pLat = parseFloat(latStr);
        const pLng = parseFloat(lngStr);
        if (!isNaN(pLat) && !isNaN(pLng)) {
          distance = getDistanceKm(userLat, userLng, pLat, pLng);
        }
      }
      return {
        ...plain,
        distance,
        withinRadius: distance !== null && distance <= maxRadius,
      };
    });

    if (sort === 'distance') {
      withDistance.sort((a, b) => {
        const da = a.distance === null ? Infinity : a.distance;
        const db = b.distance === null ? Infinity : b.distance;
        return da - db;
      });
    } else if (sort === 'name') {
      withDistance.sort((a, b) =>
        String(a.name || '').localeCompare(String(b.name || '')),
      );
    }

    res.json(withDistance);
  } catch (err) {
    console.error('getNearbyMarkets error:', err);
    res.status(500).json({ error: err.message });
  }
};

// controllers/marketController.js  → append
exports.getNearbyMarkets = async (req, res) => {
  try {
    const { lat, lng, radius = 5, q, limit = 50 } = req.query;
    if (lat === undefined || lng === undefined) {
      return res.status(400).json({ error: "lat and lng are required" });
    }
    const userLat = parseFloat(lat);
    const userLng = parseFloat(lng);
    const maxRadiusKm = parseFloat(radius) || 5;
    const maxLimit = Math.min(parseInt(limit, 10) || 50, 200);

    const markets = await Market.findAll({ where: { is_active: true } });

    const toRad = (d) => (d * Math.PI) / 180;
    const distKm = (a, b, c, d) => {
      const R = 6371;
      const dLat = toRad(c - a);
      const dLon = toRad(d - b);
      const x =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(dLon / 2) ** 2;
      return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
    };

    let out = markets
      .map((m) => {
        const plain = m.toJSON();
        let mLat = null, mLng = null;
        if (typeof plain.coordinates === "string") {
          const [a, b] = plain.coordinates.split(",").map((s) => s.trim());
          const n1 = parseFloat(a), n2 = parseFloat(b);
          if (!isNaN(n1) && !isNaN(n2)) { mLat = n1; mLng = n2; }
        }
        const distanceKm =
          mLat != null && mLng != null ? distKm(userLat, userLng, mLat, mLng) : null;
        return {
          ...plain,
          latitude: mLat,
          longitude: mLng,
          distance: distanceKm,
          distance_km: distanceKm,
          distance_m: distanceKm != null ? Math.round(distanceKm * 1000) : null,
          withinRadius: distanceKm != null && distanceKm <= maxRadiusKm,
        };
      })
      .filter((m) => m.withinRadius);

    if (q) {
      const needle = String(q).toLowerCase().trim();
      out = out.filter((m) =>
        [m.name, m.description, m.district, m.sector, m.cell]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(needle),
      );
    }

    out.sort((a, b) => {
      const da = a.distance_km == null ? Infinity : a.distance_km;
      const db = b.distance_km == null ? Infinity : b.distance_km;
      return da - db;
    });

    res.json({
      markets: out.slice(0, maxLimit),
      radius_km: maxRadiusKm,
      center: { lat: userLat, lng: userLng },
      total_in_radius: out.length,
    });
  } catch (err) {
    console.error("getNearbyMarkets error:", err);
    res.status(500).json({ error: err.message });
  }
};
