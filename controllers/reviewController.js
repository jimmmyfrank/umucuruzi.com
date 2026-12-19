// controllers/reviewController.js
const {
  Review,
  Product,
  User,
  TraderProfile,
  Notification,
} = require('../models');
const { Op } = require('sequelize');

/* ─── Helper: create an in-app notification ───────────────────── */
const createNotification = async (userId, title, message, extra = {}) => {
  try {
    await Notification.create({
      user_id: userId,
      type: 'push',
      title,
      message,
      is_read: false,
      ...extra,
    });
  } catch (err) {
    console.error('[notify] failed:', err?.message || err);
  }
};

/* ─── Helper: short display name for a reviewer ───────────────── */
const reviewerName = (user) => {
  if (!user) return 'A customer';
  return user.full_name || user.username || 'A customer';
};

/* ═══════════════════════════════════════════════════════════════════
   LIST reviews for a target  (product | trader)
   GET /reviews?target_type=product&target_id=12
   ═══════════════════════════════════════════════════════════════════ */
exports.getReviews = async (req, res) => {
  try {
    const { target_type, target_id } = req.query;

    const where = {};
    if (target_type) where.target_type = target_type;
    if (target_id) where.target_id = target_id;

    const reviews = await Review.findAll({
      where,
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['id', 'full_name', 'username', 'profile_image'],
        },
      ],
      order: [['created_at', 'DESC']],
    });

    res.json(reviews);
  } catch (err) {
    console.error('getReviews error:', err);
    res.status(500).json({ error: err.message });
  }
};

/* ═══════════════════════════════════════════════════════════════════
   CREATE review  (product only in this version)
   POST /reviews
   body: { target_type: 'product', target_id, rating, comment }
   ═══════════════════════════════════════════════════════════════════ */
exports.createReview = async (req, res) => {
  try {
    const { target_type, target_id, rating, comment } = req.body;

    if (!target_type || !target_id || !rating) {
      return res
        .status(400)
        .json({ error: 'target_type, target_id and rating are required' });
    }
    if (rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Rating must be between 1 and 5' });
    }

    /* One review per customer per target */
    const existing = await Review.findOne({
      where: {
        user_id: req.user.id,
        target_type,
        target_id,
      },
    });
    if (existing) {
      return res.status(409).json({
        error: 'You have already reviewed this item',
      });
    }

    /* ── Create the review ── */
    const review = await Review.create({
      user_id: req.user.id,
      target_type,
      target_id,
      rating: Number(rating),
      comment: comment?.trim() || null,
    });

    /* ── Notify the trader (shop owner) ── */
    try {
      if (target_type === 'product') {
        const product = await Product.findByPk(target_id, {
          include: [
            {
              model: User,
              as: 'trader',
              attributes: ['id', 'full_name', 'username'],
            },
          ],
        });

        if (product && product.trader) {
          const traderId = product.trader.id;
          const traderName = product.trader.full_name || product.trader.username || 'Trader';
          const customer = await User.findByPk(req.user.id, {
            attributes: ['full_name', 'username'],
          });

          await createNotification(
            traderId,
            '⭐ New product review',
            `${reviewerName(customer)} rated "${product.name}" ${rating} star${rating > 1 ? 's' : ''}${
              comment?.trim() ? ` — "${comment.trim().slice(0, 80)}"` : ''
            }`,
          );
        }
      }
    } catch (notifyErr) {
      console.warn('[review] trader notification failed:', notifyErr?.message);
    }

    /* ── Also notify previous reviewers of the same product ── */
    try {
      if (target_type === 'product') {
        const priorReviewers = await Review.findAll({
          where: {
            target_type: 'product',
            target_id,
            user_id: { [Op.ne]: req.user.id },
          },
          attributes: ['user_id'],
        });

        const reviewerIds = [...new Set(priorReviewers.map((r) => r.user_id))];
        const product = await Product.findByPk(target_id, {
          attributes: ['name'],
        });

        await Promise.all(
          reviewerIds.map((uid) =>
            createNotification(
              uid,
              '💬 New review on a product you reviewed',
              `Someone just reviewed "${product?.name || 'a product'}" you also reviewed.`,
            ),
          ),
        );
      }
    } catch (notifyErr) {
      console.warn('[review] co-reviewer notification failed:', notifyErr?.message);
    }

    res.status(201).json({ message: 'Review created', review });
  } catch (err) {
    console.error('createReview error:', err);
    res.status(500).json({ error: err.message });
  }
};

/* ═══════════════════════════════════════════════════════════════════
   UPDATE own review (optional — matches your edit-profile flow)
   PUT /reviews/:id
   ═══════════════════════════════════════════════════════════════════ */
exports.updateReview = async (req, res) => {
  try {
    const review = await Review.findOne({
      where: { id: req.params.id, user_id: req.user.id },
    });
    if (!review) return res.status(404).json({ error: 'Review not found' });

    const { rating, comment } = req.body;
    if (rating !== undefined) {
      if (rating < 1 || rating > 5) {
        return res.status(400).json({ error: 'Rating must be between 1 and 5' });
      }
      review.rating = Number(rating);
    }
    if (comment !== undefined) {
      review.comment = comment?.trim() || null;
    }
    await review.save();

    res.json({ message: 'Review updated', review });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/* ═══════════════════════════════════════════════════════════════════
   DELETE own review
   DELETE /reviews/:id
   ═══════════════════════════════════════════════════════════════════ */
exports.deleteReview = async (req, res) => {
  try {
    const review = await Review.findOne({
      where: { id: req.params.id, user_id: req.user.id },
    });
    if (!review) return res.status(404).json({ error: 'Review not found' });

    await review.destroy();
    res.json({ message: 'Review deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/* ═══════════════════════════════════════════════════════════════════
   CREATE trader review (used by trader/[id].tsx)
   POST /reviews/trader/:traderId
   ═══════════════════════════════════════════════════════════════════ */
exports.createTraderReview = async (req, res) => {
  try {
    const traderId = req.params.traderId || req.params.id;
    const { rating, comment } = req.body;

    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Rating must be between 1 and 5' });
    }

    /* Prevent self-review */
    if (String(req.user.id) === String(traderId)) {
      return res.status(400).json({ error: 'You cannot review your own shop' });
    }

    const existing = await Review.findOne({
      where: {
        user_id: req.user.id,
        target_type: 'trader',
        target_id: traderId,
      },
    });

    let review;
    if (existing) {
      existing.rating = Number(rating);
      existing.comment = comment?.trim() || null;
      await existing.save();
      review = existing;
    } else {
      review = await Review.create({
        user_id: req.user.id,
        target_type: 'trader',
        target_id: traderId,
        rating: Number(rating),
        comment: comment?.trim() || null,
      });

      /* Notify the trader */
      try {
        const customer = await User.findByPk(req.user.id, {
          attributes: ['full_name', 'username'],
        });
        await createNotification(
          traderId,
          '⭐ New shop review',
          `${reviewerName(customer)} rated your shop ${rating} star${rating > 1 ? 's' : ''}${
            comment?.trim() ? ` — "${comment.trim().slice(0, 80)}"` : ''
          }`,
        );
      } catch (notifyErr) {
        console.warn('[review] trader-shop notify failed:', notifyErr?.message);
      }
    }

    res.json({ message: 'Review saved', review });
  } catch (err) {
    console.error('createTraderReview error:', err);
    res.status(500).json({ error: err.message });
  }
};

/* ═══════════════════════════════════════════════════════════════════
   LIST trader reviews
   GET /reviews/trader/:traderId
   ═══════════════════════════════════════════════════════════════════ */
exports.getTraderReviews = async (req, res) => {
  try {
    const traderId = req.params.traderId || req.params.id;
    const reviews = await Review.findAll({
      where: { target_type: 'trader', target_id: traderId },
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['id', 'full_name', 'username', 'profile_image'],
        },
      ],
      order: [['created_at', 'DESC']],
    });
    res.json(reviews);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/* ═══════════════════════════════════════════════════════════════════
   DELETE trader review
   DELETE /reviews/trader/:id
   ═══════════════════════════════════════════════════════════════════ */
exports.deleteTraderReview = async (req, res) => {
  try {
    const review = await Review.findOne({
      where: {
        id: req.params.id,
        user_id: req.user.id,
        target_type: 'trader',
      },
    });
    if (!review) return res.status(404).json({ error: 'Review not found' });
    await review.destroy();
    res.json({ message: 'Review deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
