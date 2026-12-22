// models/TraderProfile.js
const { DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  const TraderProfile = sequelize.define(
    'TraderProfile',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      user_id: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true,
      },
      shop_name: {
        type: DataTypes.STRING(100),
        allowNull: false,
      },
      district: { type: DataTypes.STRING(50), allowNull: true },
      sector:   { type: DataTypes.STRING(50), allowNull: true },
      cell:     { type: DataTypes.STRING(50), allowNull: true },
      village:  { type: DataTypes.STRING(50), allowNull: true },

      // Legacy "lat, lng" string — kept for backwards compatibility.
      coordinates: { type: DataTypes.STRING(100), allowNull: true },

      // NEW — real decimal coordinates used by the nearby feature.
      latitude: {
        type: DataTypes.DECIMAL(10, 7),
        allowNull: true,
      },
      longitude: {
        type: DataTypes.DECIMAL(10, 7),
        allowNull: true,
      },
      location_updated_at: {
        type: DataTypes.DATE,
        allowNull: true,
      },

      description: { type: DataTypes.TEXT, allowNull: true },
      business_category: { type: DataTypes.STRING(100), allowNull: true },
      payment_code:  { type: DataTypes.STRING(50), allowNull: true },
      payment_phone: { type: DataTypes.STRING(20), allowNull: true },
      is_paid: {
        type: DataTypes.BOOLEAN,
        allowNull: true,
        defaultValue: true,
      },
      rating_avg: {
        type: DataTypes.DECIMAL(2, 1),
        allowNull: true,
        defaultValue: 0.0,
      },
      logo_image: { type: DataTypes.STRING(255), allowNull: true },
    },
    {
      tableName: 'trader_profiles',
      underscored: true,
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    }
  );

  return TraderProfile;
};
